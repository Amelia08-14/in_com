// Agenda & bilan : tout ce qui est prévu sur une période, au même endroit, et ce qui a été réalisé.
// - Tâches de production (échéance) : rendue = réalisée ; pas rendue après l'échéance = en retard
// - Rendez-vous commerciaux (deals programmés) : issue donnée = réalisé ; date passée sans issue = en retard
// - Échéances de paiement (factures mensuelles) : payée = réalisée ; date passée non payée = en retard
// Chacun voit son périmètre ; la direction et les responsables voient toute l'équipe et peuvent filtrer par personne.
const router = require('express').Router();
const { q } = require('../db');
const { COMMERCIAL, PRODUCTION } = require('../auth');
const { wrap, ymd, HttpError } = require('../util');
const { BILLING_COLS, billing } = require('../billing');

const MANAGERS = ['admin', 'responsable_communication', 'responsable_commercial', 'responsable_technique'];
const OPEN = ['a_faire', 'en_cours', 'modification_demandee'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

router.get('/', wrap(async (req, res) => {
  const u = req.user;
  if (u.role === 'client') throw new HttpError(403, 'Accès refusé');
  const today = ymd();
  const from = DAY.test(req.query.from) ? req.query.from : today;
  const to = DAY.test(req.query.to) ? req.query.to : from;
  if (to < from) throw new HttpError(400, 'Période invalide');
  const manager = MANAGERS.includes(u.role);
  // Un responsable peut filtrer sur une personne ; les autres voient leur propre travail
  const person = manager ? (Number(req.query.user_id) || null) : u.id;
  const items = [];

  // ───── Tâches ─────
  const seeTasks = manager || PRODUCTION.includes(u.role) || u.role === 'charge_clientele';
  if (seeTasks) {
    const where = ['t.due_date BETWEEN ? AND ?', 't.paused=0'];
    const params = [from, to];
    if (u.role === 'charge_clientele' && !req.query.user_id) {
      where.push('EXISTS (SELECT 1 FROM client_assignments ca WHERE ca.prospect_id=t.prospect_id AND ca.user_id=?)'); params.push(u.id);
    } else if (person) { where.push('t.assigned_to=?'); params.push(person); }
    const rows = await q(
      `SELECT t.id, t.due_date, t.theme, t.type, t.status, t.completed_at, p.name AS client, u.name AS who, u.id AS who_id
       FROM tasks t JOIN prospects p ON p.id=t.prospect_id JOIN users u ON u.id=t.assigned_to
       WHERE ${where.join(' AND ')} ORDER BY t.due_date, t.priority, t.id LIMIT 2000`, params);
    for (const t of rows) {
      const done = !OPEN.includes(t.status);
      items.push({
        kind: 'tache', id: t.id, date: t.due_date, time: null, title: t.theme || t.type, client: t.client, who: t.who, who_id: t.who_id,
        status: done ? 'realise' : t.due_date < today ? 'en_retard' : 'prevu', detail: t.status,
        done_at: t.completed_at, link: manager ? '/dashboard/validation' : '/dashboard/taches',
      });
    }
  }

  // ───── Rendez-vous commerciaux ─────
  const seeRdv = manager || COMMERCIAL.includes(u.role);
  if (seeRdv) {
    const where = ['d.scheduled_at IS NOT NULL', 'DATE(d.scheduled_at) BETWEEN ? AND ?'];
    const params = [from, to];
    if (person) { where.push('d.assigned_to=?'); params.push(person); }
    const rows = await q(
      `SELECT d.id, d.scheduled_at, d.kind, d.status, d.type, p.name AS client, a.name AS who, a.id AS who_id
       FROM deals d JOIN prospects p ON p.id=d.prospect_id LEFT JOIN users a ON a.id=d.assigned_to
       WHERE ${where.join(' AND ')} ORDER BY d.scheduled_at`, params);
    const now = new Date();
    for (const d of rows) {
      const done = ['gagne', 'perdu', 'a_relancer'].includes(d.status);
      const past = new Date(String(d.scheduled_at).replace(' ', 'T')) < now;
      items.push({
        kind: 'rdv', id: d.id, date: String(d.scheduled_at).slice(0, 10), time: String(d.scheduled_at).slice(11, 16),
        title: d.kind === 'passage_bureau' ? 'Passage au bureau' : d.kind === 'appel' ? 'Appel programmé' : 'Rendez-vous terrain',
        client: d.client, who: d.who, who_id: d.who_id,
        status: done ? 'realise' : past ? 'en_retard' : 'prevu', detail: d.status, link: '/dashboard/deals',
      });
    }
  }

  // ───── Échéances de paiement ─────
  const seeMoney = manager || u.role === 'recouvrement' || COMMERCIAL.includes(u.role);
  if (seeMoney) {
    const where = ['d.payment_confirmed_at IS NOT NULL', "d.status<>'annule'"];
    const params = [];
    // Un commercial suit les échéances des contrats qu'il a signés
    if (COMMERCIAL.includes(u.role) && u.role !== 'responsable_commercial') { where.push('d.signed_by=?'); params.push(u.id); }
    else if (manager && person) { where.push('d.signed_by=?'); params.push(person); }
    const rows = await q(
      `SELECT ${BILLING_COLS}, p.name AS client, s.name AS who, s.id AS who_id FROM dossiers d LEFT JOIN offers o ON o.id=d.offer_id
       JOIN prospects p ON p.id=d.prospect_id LEFT JOIN users s ON s.id=d.signed_by WHERE ${where.join(' AND ')}`, params);
    for (const d of rows) {
      for (const e of billing(d, today).items.filter((x) => x.due_date >= from && x.due_date <= to)) {
        items.push({
          kind: 'echeance', id: d.id, date: e.due_date, time: null, title: `${e.label} · ${e.number}`, client: d.client, who: d.who, who_id: d.who_id,
          status: e.status === 'payee' ? 'realise' : e.status === 'en_retard' ? 'en_retard' : 'prevu', detail: e.status,
          amount: e.amount, rest: e.rest, link: '/dashboard/dossiers',
        });
      }
    }
  }

  items.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));

  // ───── Bilan : prévu, réalisé, en retard, par type et par personne ─────
  const sum = (kind) => {
    const list = items.filter((i) => i.kind === kind);
    return { total: list.length, realise: list.filter((i) => i.status === 'realise').length, en_retard: list.filter((i) => i.status === 'en_retard').length, prevu: list.filter((i) => i.status === 'prevu').length };
  };
  const ech = items.filter((i) => i.kind === 'echeance');
  const summary = {
    tache: sum('tache'), rdv: sum('rdv'),
    echeance: { ...sum('echeance'), amount: ech.reduce((s, i) => s + i.amount, 0), paid: ech.reduce((s, i) => s + (i.amount - i.rest), 0) },
  };
  const people = {};
  for (const i of items.filter((x) => x.kind !== 'echeance' && x.who_id)) {
    const p = people[i.who_id] ||= { id: i.who_id, name: i.who, tache: { total: 0, realise: 0, en_retard: 0 }, rdv: { total: 0, realise: 0, en_retard: 0 } };
    p[i.kind].total++;
    if (i.status === 'realise') p[i.kind].realise++;
    if (i.status === 'en_retard') p[i.kind].en_retard++;
  }
  // Appels et visites déclarés sur la période (activité commerciale)
  const reports = seeRdv ? await q(
    `SELECT u.id, u.name, COUNT(r.id) n, SUM(r.reason='signe' OR r.outcome='gagne') signed FROM reports r JOIN users u ON u.id=r.user_id
     WHERE DATE(r.created_at) BETWEEN ? AND ? ${person ? 'AND r.user_id=?' : ''} GROUP BY u.id`, person ? [from, to, person] : [from, to]) : [];
  for (const r of reports) {
    const p = people[r.id] ||= { id: r.id, name: r.name, tache: { total: 0, realise: 0, en_retard: 0 }, rdv: { total: 0, realise: 0, en_retard: 0 } };
    p.reports = Number(r.n); p.signed = Number(r.signed) || 0;
  }
  res.json({ from, to, today, items, summary, people: Object.values(people).sort((a, b) => a.name.localeCompare(b.name)), manager });
}));

module.exports = router;
