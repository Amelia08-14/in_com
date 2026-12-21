// Pilotage de la direction :
// - « chaîne » : tout ce qui attend une décision, étape par étape (vente → encaissement → production → client → argent → équipe),
//   avec ce qu'il faut faire, qui s'en occupe d'habitude, et le lien direct ;
// - « équipe » : ce que chaque personne a fait sur la période, quel que soit son rôle.
const router = require('express').Router();
const { q, one } = require('../db');
const { allow, ROLES, PRODUCTION, CC_STANDBY } = require('../auth');
const { ymd, wrap, HttpError } = require('../util');
const { lateSummary } = require('../billing');

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const OPEN = ['a_faire', 'en_cours', 'modification_demandee'];
const n = (v) => Number(v || 0);
const count = async (sql, p = []) => n((await one(sql, p))?.n);

router.get('/chaine', allow(), wrap(async (req, res) => {
  const month = ymd().slice(0, 7);
  const billing = await lateSummary();
  const noReport = await q(
    `SELECT u.name FROM users u WHERE u.active=1 AND u.role IN (?) AND NOT EXISTS
       (SELECT 1 FROM team_reports r WHERE r.user_id=u.id AND r.kind='journee' AND r.created_at >= CURDATE()) ORDER BY u.name`, [PRODUCTION]);
  const steps = [
    { key: 'vente', title: 'Vente', items: [
      { label: 'Demandes du site à rappeler', n: await count('SELECT COUNT(*) n FROM contact_requests WHERE handled_at IS NULL'), who: 'Commerciaux',
        todo: 'Vérifiez que chaque demande a un commercial ; réattribuez celles qui attendent.', link: '/dashboard/ventes?onglet=demandes' },
      { label: 'Paniers et devis reçus, pas encore traités', n: await count("SELECT COUNT(*) n FROM carts WHERE status='recue'"), who: 'Responsable commercial',
        todo: 'Appelez le client, envoyez le devis, puis passez-le en « Devis envoyé ».', link: '/dashboard/ventes?onglet=paniers' },
      { label: 'Deals à attribuer', n: await count("SELECT COUNT(*) n FROM deals WHERE status='a_attribuer'"), who: 'Responsable commercial',
        todo: 'Choisissez le commercial de chaque deal.', link: '/dashboard/deals?status=a_attribuer' },
    ] },
    { key: 'encaissement', title: 'Signature et encaissement', items: [
      { label: 'Contrats signés à encaisser', n: await count("SELECT COUNT(*) n FROM dossiers WHERE status='signe'"), who: 'Recouvrement',
        todo: 'Confirmez le premier paiement : l’équipe et les tâches sont attribuées toutes seules.', link: '/dashboard/dossiers?status=signe' },
      { label: 'Dossiers signés sans contrat ni documents', n: await count(
        `SELECT COUNT(*) n FROM dossiers d JOIN prospects p ON p.id=d.prospect_id WHERE d.status<>'annule'
         AND COALESCE(p.documents_url, '')='' AND NOT EXISTS (SELECT 1 FROM client_files f WHERE f.dossier_id=d.id OR f.prospect_id=d.prospect_id)`), who: 'Celui qui a signé, ou la responsable communication',
        todo: 'Ajoutez la photo ou le PDF du contrat signé dans le dossier du client.', link: '/dashboard/dossiers' },
      { label: 'Commandes d’extras à valider ou à encaisser', n: await count("SELECT COUNT(*) n FROM orders WHERE status IN ('en_attente','validee','recouvrement')"), who: 'Commercial puis recouvrement',
        todo: 'Validez la commande, puis marquez-la encaissée : sa tâche est créée.', link: '/dashboard/ventes?onglet=commandes' },
    ] },
    { key: 'production', title: 'Lancement et production', items: [
      { label: 'Calendriers du mois à préparer', n: await count(
        `SELECT COUNT(*) n FROM dossiers d WHERE d.service_type='abonnement' AND d.status NOT IN ('signe','annule')
         AND NOT EXISTS (SELECT 1 FROM editorial_calendars c WHERE c.dossier_id=d.id AND c.month=? AND c.status<>'brouillon')`, [month]), who: 'Community manager',
        todo: 'Préparez le calendrier éditorial et envoyez-le au client.', link: '/dashboard/dossiers?status=creation_en_cours' },
      { label: 'Calendriers à corriger après le retour du client', n: await count("SELECT COUNT(*) n FROM editorial_calendars WHERE status='modifier'"), who: 'Community manager',
        todo: 'Corrigez selon la note du client, puis renvoyez-le.', link: '/dashboard/dossiers?status=creation_en_cours' },
      { label: 'Conceptions à valider avant le client', n: await count("SELECT COUNT(*) n FROM tasks WHERE paused=0 AND status='validation_technique'"), who: 'Responsable technique',
        todo: 'Validez ou refusez avec une note claire.', link: '/dashboard/validation' },
      { label: 'Tâches en retard', n: await count("SELECT COUNT(*) n FROM tasks WHERE paused=0 AND due_date<CURDATE() AND status IN (?)", [OPEN]), who: 'Responsable communication',
        todo: 'Voyez avec la personne : nouvelle date avec la raison, ou réattribution.', link: '/dashboard/suivi' },
    ] },
    { key: 'client', title: 'Validation par le client', items: [
      { label: 'Contenus chez le client depuis plus de 3 jours', n: await count("SELECT COUNT(*) n FROM tasks WHERE paused=0 AND status='validation_client' AND updated_at < NOW() - INTERVAL 3 DAY"), who: 'Community manager',
        todo: 'Relancez le client, ou validez pour lui s’il a donné son accord par téléphone.', link: '/dashboard/suivi?onglet=clients' },
      { label: 'Calendriers chez le client', n: await count("SELECT COUNT(*) n FROM editorial_calendars WHERE status='a_valider'"), who: 'Community manager',
        todo: 'Relancez le client pour qu’il valide son calendrier du mois.', link: '/dashboard/suivi?onglet=clients' },
      { label: 'Demandes des clients au support', n: await count("SELECT COUNT(*) n FROM tickets WHERE status<>'resolu'"), who: 'Selon le service',
        todo: 'Chaque demande doit être prise en charge, puis résolue.', link: '/dashboard/sav' },
    ] },
    { key: 'argent', title: 'Paiements', items: [
      { label: 'Paiements en retard', n: billing.late_count, amount: billing.late_amount, who: 'Recouvrement',
        todo: 'Relancez, encaissez, ou corrigez le mode de paiement s’il paie chaque mois.', link: '/dashboard/dossiers?status=retard' },
      { label: 'Clients suspendus', n: await count('SELECT COUNT(*) n FROM prospects WHERE suspended_at IS NOT NULL'), who: 'Direction',
        todo: 'Décidez : réactiver (avec une date limite) ou annuler le contrat.', link: '/dashboard/dossiers?status=suspendu' },
    ] },
    { key: 'equipe', title: 'Équipe', items: [
      { label: 'Rapports du jour pas encore faits', n: noReport.length, names: noReport.map((u) => u.name), who: 'Chacun',
        todo: 'Chaque personne de la production fait son rapport avant de partir.', link: '/dashboard/suivi' },
    ] },
  ];
  for (const s of steps) s.total = s.items.reduce((t, i) => t + i.n, 0);
  res.json({ steps, total: steps.reduce((t, s) => t + s.total, 0) });
}));

// Ce que chaque personne a fait sur la période, tous rôles confondus
router.get('/equipe', allow('responsable_communication'), wrap(async (req, res) => {
  const from = DAY.test(req.query.from || '') ? req.query.from : ymd();
  const to = DAY.test(req.query.to || '') ? req.query.to : from;
  if (to < from) throw new HttpError(400, 'Période invalide');
  const range = [from, to];
  const IN = (col) => `${col} >= ? AND ${col} < ? + INTERVAL 1 DAY`;
  const by = async (sql, p) => Object.fromEntries((await q(sql, p)).map((r) => [r.uid, r]));
  const people = await q(`SELECT id, name, role, extra_roles FROM users WHERE active=1 AND role<>'client' ${CC_STANDBY ? "AND role<>'charge_clientele'" : ''} ORDER BY name`);
  const calls = await by(`SELECT user_id uid, COUNT(*) n, SUM(reason='signe') signed, MAX(created_at) last FROM reports WHERE ${IN('created_at')} GROUP BY user_id`, range);
  const newClients = await by(`SELECT created_by uid, COUNT(*) n FROM prospects WHERE created_by IS NOT NULL AND ${IN('created_at')} GROUP BY created_by`, range);
  const quotes = await by(`SELECT created_by uid, COUNT(*) n, MAX(created_at) last FROM carts WHERE created_by IS NOT NULL AND ${IN('created_at')} GROUP BY created_by`, range);
  const won = await by(`SELECT assigned_to uid, COUNT(*) n FROM deals WHERE status='gagne' AND assigned_to IS NOT NULL AND ${IN('updated_at')} GROUP BY assigned_to`, range);
  const work = await by(
    `SELECT user_id uid, SUM(action IN ('creation','modification')) delivered, SUM(action IN ('validation_technique','validation_client')) validated,
       SUM(action LIKE 'refus\\_%') refused, SUM(action='publication') published, MAX(created_at) last
     FROM task_history WHERE user_id IS NOT NULL AND ${IN('created_at')} GROUP BY user_id`, range);
  const cash = await by(`SELECT created_by uid, COUNT(*) n, SUM(amount) amount, MAX(paid_at) last FROM dossier_payments WHERE created_by IS NOT NULL AND ${IN('paid_at')} GROUP BY created_by`, range);
  const notes = await by(
    `SELECT user_id uid, SUM(kind='journee') days, SUM(kind='echange') exchanges, MAX(created_at) last FROM team_reports WHERE user_id IS NOT NULL AND ${IN('created_at')} GROUP BY user_id`, range);
  const today = await by("SELECT user_id uid, COUNT(*) n FROM team_reports WHERE kind='journee' AND user_id IS NOT NULL AND created_at >= CURDATE() GROUP BY user_id", []);
  const load = await by(`SELECT assigned_to uid, SUM(status IN (?)) open, SUM(due_date<CURDATE() AND status IN (?)) late FROM tasks WHERE paused=0 GROUP BY assigned_to`, [OPEN, OPEN]);
  const rows = people.map((p) => {
    const roles = [p.role, ...String(p.extra_roles || '').split(',').filter((r) => r && ROLES[r])];
    const c = calls[p.id] || {}; const w = work[p.id] || {}; const m = cash[p.id] || {}; const t = notes[p.id] || {}; const l = load[p.id] || {};
    const r = {
      id: p.id, name: p.name, role: p.role, roles,
      calls: n(c.n), signed: n(c.signed), new_clients: n(newClients[p.id]?.n), quotes: n(quotes[p.id]?.n), won: n(won[p.id]?.n),
      delivered: n(w.delivered), validated: n(w.validated), refused: n(w.refused), published: n(w.published),
      payments: n(m.n), cashed: n(m.amount), day_reports: n(t.days), exchanges: n(t.exchanges), reported_today: !!today[p.id],
      open: n(l.open), late: n(l.late),
      last_at: [c.last, w.last, m.last, t.last, quotes[p.id]?.last].filter(Boolean).sort().pop() || null,
    };
    // Résumé lisible, avec seulement ce que la personne a fait
    const fr = (v, one, many) => `${v} ${v > 1 ? many : one}`;
    r.done = [
      r.calls && fr(r.calls, 'appel ou visite', 'appels ou visites'), r.signed && fr(r.signed, 'signature', 'signatures'), r.new_clients && fr(r.new_clients, 'fiche créée', 'fiches créées'),
      r.quotes && fr(r.quotes, 'devis', 'devis'), r.won && fr(r.won, 'deal gagné', 'deals gagnés'), r.delivered && fr(r.delivered, 'contenu rendu', 'contenus rendus'),
      r.validated && fr(r.validated, 'validation', 'validations'), r.refused && fr(r.refused, 'retour demandé', 'retours demandés'), r.published && fr(r.published, 'publication', 'publications'),
      r.payments && `${fr(r.payments, 'encaissement', 'encaissements')} (${r.cashed.toLocaleString('fr-FR')} DA)`, r.exchanges && fr(r.exchanges, 'échange client', 'échanges client'),
      r.day_reports && fr(r.day_reports, 'rapport du jour', 'rapports du jour'),
    ].filter(Boolean);
    r.alerts = [r.late && `${r.late} tâche${r.late > 1 ? 's' : ''} en retard`, PRODUCTION.some((x) => roles.includes(x)) && !r.reported_today && 'Rapport du jour pas encore fait', !r.done.length && 'Aucune activité enregistrée sur la période'].filter(Boolean);
    return r;
  });
  res.json(rows.sort((a, b) => b.alerts.length - a.alerts.length || a.name.localeCompare(b.name, 'fr')));
}));

module.exports = router;
