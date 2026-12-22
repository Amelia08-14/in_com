// Dossiers clients : Signé → En production → Livré.
// Le paiement confirmé lance la production ; la validation se fait conception par conception (tâches) ;
// le dossier passe tout seul en Livré quand le mois (abonnement) ou le projet est produit (voir flow.js).
const router = require('express').Router();
const { q, one, pool } = require('../db');
const { allow, CC_STANDBY } = require('../auth');
const { notify, notifyRole, ymd, wrap, HttpError } = require('../util');
const { launchProduction } = require('./tasks');
const { saveCustomOffer, parseItems, saveItems, createServiceTask, setContractNo, ensureClientAccount, changeClientEmail, ADMIN_DOCS, requiredDocs, adminDocsState } = require('../flow');
const { BILLING_COLS, billing, billingFor, syncInvoices } = require('../billing');
const { LIMIT_DAYS, addDays, overdue, syncPaused, suspendByHand, pauseFor, release, review } = require('../suspension');

async function log(dossierId, userId, status, note = null) {
  await q('INSERT INTO dossier_history (dossier_id, user_id, status, note) VALUES (?,?,?,?)', [dossierId, userId, status, note]);
}

async function getDossier(id) {
  const d = await one(
    `SELECT d.*, p.name AS client_name, p.client_user_id, p.suspended_at, p.suspend_reason, p.suspend_grace_until, s.name AS signed_by_name
     FROM dossiers d JOIN prospects p ON p.id=d.prospect_id LEFT JOIN users s ON s.id=d.signed_by WHERE d.id=?`, [id]);
  if (!d) throw new HttpError(404, 'Dossier introuvable');
  return d;
}

// Le recouvrement voit tous les dossiers : c'est lui qui encaisse et confirme les paiements
const FULL_ACCESS = ['admin', 'responsable_communication', 'responsable_commercial', 'responsable_technique', 'recouvrement'];
// Qui corrige un dossier (formule, paiement, étape) et qui enregistre les encaissements
const EDITORS = ['responsable_communication', 'responsable_commercial', 'responsable_technique'];
const CASHIERS = ['recouvrement', 'responsable_communication', 'responsable_commercial'];
// Montant du contrat : mensualité × engagement + services ponctuels ; encaissé : somme des encaissements
const MONEY = `
  (COALESCE(o.price_month, 0) * COALESCE(d.engagement_months, 1) + COALESCE((SELECT SUM(i.total) FROM dossier_items i WHERE i.dossier_id=d.id), 0)) AS contract_total,
  COALESCE((SELECT SUM(dp.amount) FROM dossier_payments dp WHERE dp.dossier_id=d.id), 0) AS paid_total`;
// MySQL renvoie les sommes en texte : on les remet en nombres
const money = (r) => r && Object.assign(r, { contract_total: Number(r.contract_total) || 0, paid_total: Number(r.paid_total) || 0 });

// Interlocuteur du client : la responsable communication tant que le poste de chargé de clientèle est en veille
async function withContact(rows) {
  if (!CC_STANDBY) return rows;
  const names = (await q("SELECT name FROM users WHERE active=1 AND (role='responsable_communication' OR FIND_IN_SET('responsable_communication', extra_roles)) ORDER BY id")).map((u) => u.name).join(', ');
  return rows.map((r) => Object.assign(r, { cc_name: names || null }));
}

router.get('/', wrap(async (req, res) => {
  const u = req.user;
  const where = ['1=1'];
  const params = [];
  if (u.role === 'charge_clientele') { where.push('d.cc_id=?'); params.push(u.id); }
  else if (['commercial_sedentaire', 'commercial_terrain'].includes(u.role)) { where.push('d.signed_by=?'); params.push(u.id); }
  else if (u.role === 'client') { where.push('p.client_user_id=?'); params.push(u.id); }
  else if (!FULL_ACCESS.includes(u.role)) {
    where.push('EXISTS (SELECT 1 FROM client_assignments ca WHERE ca.prospect_id=d.prospect_id AND ca.user_id=?)'); params.push(u.id);
  }
  if (req.query.status && req.query.status !== 'retard') { where.push('d.status=?'); params.push(req.query.status); }
  const rows = await q(
    `SELECT d.*, p.name AS client_name, p.contact_name AS client_contact, p.phone AS client_phone, p.client_user_id, p.suspended_at, p.suspend_reason, o.name AS offer, s.name AS signed_by_name, c.name AS cc_name, ${MONEY},
       (SELECT GROUP_CONCAT(IF(i.quantity>1, CONCAT(i.quantity, ' × ', i.label), i.label) ORDER BY i.id SEPARATOR ', ') FROM dossier_items i WHERE i.dossier_id=d.id) AS items_label,
       ${BILLING_COLS.replace('d.id, d.contract_no, ', '')}
     FROM dossiers d JOIN prospects p ON p.id=d.prospect_id LEFT JOIN offers o ON o.id=d.offer_id
     LEFT JOIN users s ON s.id=d.signed_by LEFT JOIN users c ON c.id=d.cc_id
     WHERE ${where.join(' AND ')} ORDER BY d.updated_at DESC`, params);
  await withContact(rows);
  // État des échéances de chaque dossier : à jour, en retard (avec le montant), soldé
  const out = rows.map((r) => {
    const b = billing(r);
    if (u.role === 'client') { r.pause = pauseFor(r); delete r.suspend_reason; }
    return { ...money(r), billing: { state: b.state, late_count: b.late_count, late_amount: b.late_amount, next: b.next && { due_date: b.next.due_date, amount: b.next.rest } } };
  });
  res.json(req.query.status === 'retard' ? out.filter((r) => r.billing.state === 'en_retard') : out);
}));

// Export des dossiers clients et de leur état (CSV lisible par Excel) : responsables, direction, recouvrement
const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
router.get('/export', allow('responsable_communication', 'responsable_commercial', 'responsable_technique', 'recouvrement'), wrap(async (req, res) => {
  const where = ['1=1'];
  const params = [];
  if (req.query.status && req.query.status !== 'retard') { where.push('d.status=?'); params.push(req.query.status); }
  const rows = await q(
    `SELECT d.*, p.name AS client_name, p.phone AS client_phone, p.email AS client_email, p.id AS pid, cu.account_type,
       o.name AS offer, o.custom_dossier_id, s.name AS signed_by_name, c.name AS cc_name, ${MONEY},
       ${BILLING_COLS.replace('d.id, d.contract_no, ', '')},
       (SELECT GROUP_CONCAT(i.label ORDER BY i.id SEPARATOR ', ') FROM dossier_items i WHERE i.dossier_id=d.id) AS items_label,
       (SELECT GROUP_CONCAT(CONCAT(u.name, ' (', ca.role, ')') ORDER BY ca.role SEPARATOR ', ') FROM client_assignments ca JOIN users u ON u.id=ca.user_id WHERE ca.prospect_id=d.prospect_id) AS team,
       (SELECT status FROM editorial_calendars ec WHERE ec.dossier_id=d.id AND ec.month=DATE_FORMAT(CURDATE(),'%Y-%m')) AS calendar_status,
       (SELECT COUNT(*) FROM tasks t WHERE t.prospect_id=d.prospect_id AND DATE_FORMAT(t.due_date,'%Y-%m')=DATE_FORMAT(CURDATE(),'%Y-%m')) AS month_tasks,
       (SELECT COUNT(*) FROM tasks t WHERE t.prospect_id=d.prospect_id AND DATE_FORMAT(t.due_date,'%Y-%m')=DATE_FORMAT(CURDATE(),'%Y-%m') AND t.status IN ('validee','publiee')) AS month_done,
       (SELECT GROUP_CONCAT(DISTINCT f.doc_type) FROM client_files f WHERE f.prospect_id=d.prospect_id AND f.category='administratif') AS admin_docs
     FROM dossiers d JOIN prospects p ON p.id=d.prospect_id LEFT JOIN users cu ON cu.id=p.client_user_id LEFT JOIN offers o ON o.id=d.offer_id
     LEFT JOIN users s ON s.id=d.signed_by LEFT JOIN users c ON c.id=d.cc_id
     WHERE ${where.join(' AND ')} ORDER BY d.contract_no IS NULL, d.contract_no, d.id`, params);
  await withContact(rows);
  const STEP = { signe: 'Signé · à encaisser', creation_en_cours: 'En production', livre: 'Livré' };
  const PAY = { en_attente: 'En attente', paye: 'Payé', non_paye: 'Non payé' };
  const CAL = { brouillon: 'En préparation', a_valider: 'Chez le client', modifier: 'Modification demandée', valide: 'Validé' };
  const BILL = { a_jour: 'À jour', en_retard: 'En retard', solde: 'Soldé' };
  const head = ['N° contrat', 'Client', 'Téléphone', 'E-mail', 'Formule', 'Prestation', 'Engagement (mois)', 'Étape', 'Paiement',
    'Contrat (DA)', 'Encaissé (DA)', 'Reste (DA)', 'Échéances', 'Retard (DA)', 'Prochaine échéance', 'Signé par', 'Signé le', 'Payé le',
    'Lancement prévu le', 'Interlocuteur du client', 'Équipe', 'Calendrier du mois', 'Contenus du mois validés', 'Dossier administratif', 'Mis à jour'];
  const lines = [head.map(csvCell).join(';')];
  for (const r of rows) {
    money(r);
    const b = billing(r);
    const missing = requiredDocs(r.account_type).filter((k) => !String(r.admin_docs || '').split(',').includes(k));
    const date = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '');
    lines.push([
      r.contract_no || '', r.client_name, r.client_phone, r.client_email, r.offer ? (r.custom_dossier_id ? 'Sur mesure' : r.offer) : r.items_label || 'À choisir',
      r.service_type, r.engagement_months || '', STEP[r.status] || r.status, PAY[r.payment_status] || r.payment_status,
      r.contract_total, r.paid_total, Math.max(0, r.contract_total - r.paid_total), BILL[b.state] || b.state || '', b.late_amount || '',
      b.next ? `${date(b.next.due_date)} · ${b.next.rest} DA` : '', r.signed_by_name, date(r.created_at), date(r.payment_confirmed_at),
      date(r.launch_date), r.cc_name, r.team, CAL[r.calendar_status] || (r.service_type === 'abonnement' && r.status !== 'signe' ? 'À préparer' : ''),
      r.month_tasks ? `${r.month_done} / ${r.month_tasks}` : '', missing.length ? `Manque : ${missing.map((k) => ADMIN_DOCS[k]).join(', ')}` : 'Complet',
      date(r.updated_at),
    ].map(csvCell).join(';'));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="dossiers-clients-${new Date().toISOString().slice(0, 10)}.csv"`);
  // BOM : Excel lit correctement les accents
  res.send(`\uFEFF${lines.join('\r\n')}`);
}));

router.get('/abonnements-en-cours', allow(...EDITORS), wrap(async (req, res) => {
  res.json(await runningSubscriptions(Number(req.query.prospect_id) || 0));
}));

router.get('/:id', wrap(async (req, res) => {
  const d = await getDossier(req.params.id);
  const u = req.user;
  if (u.role === 'client' && d.client_user_id !== u.id) throw new HttpError(403, 'Accès refusé');
  const team = await q('SELECT ca.role, u.id, u.name, u.email, u.phone FROM client_assignments ca JOIN users u ON u.id=ca.user_id WHERE ca.prospect_id=?', [d.prospect_id]);
  if (u.role !== 'client' && !FULL_ACCESS.includes(u.role) && d.signed_by !== u.id && d.cc_id !== u.id && !team.some((t) => t.id === u.id)) {
    throw new HttpError(403, 'Dossier non attribué');
  }
  const history = await q('SELECT h.*, u.name AS user_name FROM dossier_history h LEFT JOIN users u ON u.id=h.user_id WHERE dossier_id=? ORDER BY h.created_at DESC, h.id DESC', [d.id]);
  const offer = d.offer_id ? await one('SELECT id, name, price_month, posts_month, stories_month, reels_month, networks, custom_dossier_id FROM offers WHERE id=?', [d.offer_id]) : null;
  const items = await q('SELECT id, service_id, label, quantity, unit_price, total FROM dossier_items WHERE dossier_id=? ORDER BY id', [d.id]);
  // Avancement du mois (abonnement) ou du projet : de quoi dire à chacun où en est la production
  const monthly = d.service_type === 'abonnement';
  const progress = await one(
    `SELECT COUNT(*) total, SUM(status IN ('validee','publiee')) done, SUM(status='publiee') published,
       SUM(status IN ('validation_technique','validation_client')) in_review, SUM(status IN ('a_faire','en_cours','modification_demandee')) todo
     FROM tasks WHERE prospect_id=? ${monthly ? "AND DATE_FORMAT(due_date,'%Y-%m')=DATE_FORMAT(CURDATE(),'%Y-%m') AND (dossier_id=? OR dossier_id IS NULL)" : 'AND (dossier_id=? OR (dossier_id IS NULL AND created_at>=?))'}`,
    monthly ? [d.prospect_id, d.id] : [d.prospect_id, d.id, d.created_at]);
  const quota = offer ? (offer.posts_month || 0) + (offer.stories_month || 0) + (offer.reels_month || 0) : 0;
  // Coordonnées du client : l'équipe attribuée le contacte directement
  const client = u.role === 'client' ? null : await one(
    `SELECT p.id, p.name, p.contact_name, p.phone, p.email, p.address, p.maps_url, p.specialty, p.documents_url, p.drive_url, p.source, p.source_detail,
       cu.email AS account_email, cu.phone AS account_phone, cu.company, cu.activity, cu.city, cu.website, cu.social_url, cu.nif, cu.rc
     FROM prospects p LEFT JOIN users cu ON cu.id=p.client_user_id WHERE p.id=?`, [d.prospect_id]);
  const tasks = u.role === 'client' ? [] : await q(
    `SELECT t.id, t.type, t.theme, t.brief, t.status, t.paused, t.due_date, u.name AS assigned_name FROM tasks t JOIN users u ON u.id=t.assigned_to
     WHERE t.prospect_id=? AND (t.dossier_id=? OR t.dossier_id IS NULL) ORDER BY t.due_date DESC, t.id DESC LIMIT 50`, [d.prospect_id, d.id]);
  // Les autres prestations du même client, chacune avec son contrat et ses paiements
  const siblings = await q(
    `SELECT d.id, d.title, d.service_type, d.status, d.contract_no, o.name AS offer, (SELECT GROUP_CONCAT(i.label ORDER BY i.id SEPARATOR ', ') FROM dossier_items i WHERE i.dossier_id=d.id) AS items_label
     FROM dossiers d LEFT JOIN offers o ON o.id=d.offer_id WHERE d.prospect_id=? AND d.id<>? ORDER BY d.id DESC`, [d.prospect_id, d.id]);
  const carts = u.role === 'client' ? [] : await q('SELECT id, code, status FROM carts WHERE dossier_id=?', [d.id]);
  const totals = money(await one(`SELECT ${MONEY} FROM dossiers d LEFT JOIN offers o ON o.id=d.offer_id WHERE d.id=?`, [d.id]));
  const payments = await q('SELECT dp.*, u.name AS user_name FROM dossier_payments dp LEFT JOIN users u ON u.id=dp.created_by WHERE dp.dossier_id=? ORDER BY dp.paid_at, dp.id', [d.id]);
  // Échéancier (factures mensuelles) et accès du client à son espace
  const bill = await billingFor(d.id);
  const account = d.client_user_id ? await one('SELECT id, email, last_login_at, must_change_password, active FROM users WHERE id=?', [d.client_user_id]) : null;
  const files = await one('SELECT COUNT(*) n FROM client_files WHERE prospect_id=?', [d.prospect_id]);
  // Calendrier éditorial du mois et pièces administratives : pour l'encadré « Prochaine étape »
  const editorial = await one("SELECT id, month, status, note FROM editorial_calendars WHERE dossier_id=? AND month=DATE_FORMAT(CURDATE(),'%Y-%m')", [d.id]);
  const adminDocs = await adminDocsState(d.prospect_id);
  // Le client lit pourquoi sa production est en pause et quoi faire, dans des mots qui lui sont adressés
  if (u.role === 'client') {
    d.pause = pauseFor(d);
    delete d.suspend_reason;
    for (const h of history) if (/^Client (suspendu|réactivé)/.test(h.note || '')) h.note = h.note.startsWith('Client suspendu') ? 'Production en pause' : 'Production reprise';
  }
  res.json({ ...d, ...totals, siblings, editorial, admin_docs: adminDocs, payments, billing: bill, account: u.role === 'client' ? null : account, files_count: Number(files?.n) || 0,
    offer, items, history, team, client, tasks, carts, progress: { ...progress, quota, monthly } });
}));

// Correction d'un dossier (direction, responsable communication) : formule, montant, paiement,
// prestation et statut, y compris retour à une étape précédente. Chaque changement de statut est historisé.
const STATUSES = ['signe', 'creation_en_cours', 'livre'];
// Date de lancement souhaitée : vide pour un démarrage immédiat
function launchDate(v) {
  const s = String(v || '').slice(0, 10);
  if (!s) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(new Date(`${s}T12:00:00`).getTime())) throw new HttpError(400, 'Date de lancement invalide');
  return s;
}
const frDay = (s) => String(s).slice(0, 10).split('-').reverse().join('/');
const hasItems = async (id) => !!(await one('SELECT id FROM dossier_items WHERE dossier_id=? LIMIT 1', [id]));
router.patch('/:id', allow(...EDITORS), wrap(async (req, res) => {
  const d = await getDossier(req.params.id);
  if (d.status === 'annule') throw new HttpError(400, 'Contrat annulé : rétablissez-le avant de le modifier');
  const b = req.body || {};
  const f = {};
  let custom = null;
  let addedItems = [];
  if (b.offer_id !== undefined) {
    // La formule est obligatoire : un pack ou une formule sur mesure
    if (!b.offer_id) throw new HttpError(400, 'Choisissez la formule : un pack ou une formule sur mesure');
    if (b.offer_id === 'none') {
      // Achat ponctuel : des services, sans formule mensuelle
      const list = await parseItems(b.items);
      if (!list.length) throw new HttpError(400, 'Ajoutez au moins un service');
      addedItems = await saveItems(d.id, list);
      f.offer_id = null;
      if (!b.amount) f.amount = list.reduce((s, i) => s + i.total, 0);
    } else if (b.offer_id === 'custom') {
      custom = await saveCustomOffer(d, b.custom);
      f.offer_id = custom.offerId;
    } else {
      const o = await one('SELECT id FROM offers WHERE id=? AND (custom_dossier_id IS NULL OR custom_dossier_id=?)', [b.offer_id, d.id]);
      if (!o) throw new HttpError(400, 'Formule inconnue');
      f.offer_id = o.id;
    }
    // La formule du dossier devient celle de la fiche client : c'est elle qui fixe les quotas de production
    // (abonnements seulement : un achat ponctuel n'y touche pas)
    if (f.offer_id && (b.service_type || d.service_type) === 'abonnement') await q('UPDATE prospects SET offer_id=? WHERE id=?', [f.offer_id, d.prospect_id]);
    if (b.offer_id === 'none') await q('UPDATE dossiers SET offer_id=NULL WHERE id=?', [d.id]);
    if (!custom && b.offer_id !== 'none') {
      // Pack choisi : la formule sur mesure de ce dossier est supprimée ; ses services deviennent ceux envoyés
      await q('DELETE FROM offers WHERE custom_dossier_id=? AND id<>?', [d.id, f.offer_id]);
      if (b.items !== undefined) addedItems = await saveItems(d.id, await parseItems(b.items));
    } else if (custom) addedItems = custom.added;
  }
  if (b.amount !== undefined) f.amount = Math.max(0, parseInt(b.amount, 10) || 0);
  if (custom && !f.amount) f.amount = custom.price;
  // Formule choisie sans montant : le montant mensuel de la formule est repris
  if (f.offer_id && !f.amount && !Number(d.amount)) f.amount = (await one('SELECT price_month FROM offers WHERE id=?', [f.offer_id])).price_month;
  // Pas de production sans formule : « payé » exige une formule choisie
  if (b.payment_status === 'paye' && d.payment_status !== 'paye' && !(f.offer_id || d.offer_id) && !(await hasItems(d.id))) {
    throw new HttpError(400, 'Choisissez la formule du client (pack ou formule sur mesure) avant de le marquer payé');
  }
  if (b.payment_mode && ['bureau', 'terrain', 'virement'].includes(b.payment_mode)) f.payment_mode = b.payment_mode;
  if (b.payment_status && ['en_attente', 'paye', 'non_paye'].includes(b.payment_status)) {
    f.payment_status = b.payment_status;
    if (b.payment_status === 'paye' && !d.payment_confirmed_at) f.payment_confirmed_at = new Date();
  }
  if (b.service_type) f.service_type = b.service_type;
  if (b.engagement_months !== undefined) f.engagement_months = [1, 3, 6, 12].includes(Number(b.engagement_months)) ? Number(b.engagement_months) : null;
  if (b.launch_date !== undefined) {
    const next = launchDate(b.launch_date);
    const before = d.launch_date ? String(d.launch_date).slice(0, 10) : null;
    if (next !== before) {
      f.launch_date = next;
      await log(d.id, req.user.id, d.status, next ? `Lancement prévu le ${frDay(next)}${before ? ` (avant : ${frDay(before)})` : ''}` : 'Date de lancement retirée');
    }
  }
  if (b.title) f.title = String(b.title).slice(0, 200);
  // Numéro du contrat papier (dossiers signés avant la numérotation automatique, ou correction)
  if (b.contract_no !== undefined && String(b.contract_no ?? '') !== String(d.contract_no ?? '')) {
    if (String(b.contract_no ?? '').trim() === '') await q('UPDATE dossiers SET contract_no=NULL WHERE id=?', [d.id]);
    else await setContractNo(d.id, b.contract_no);
    await log(d.id, req.user.id, d.status, `Numéro de contrat : ${String(b.contract_no ?? '').trim() || 'retiré'}${d.contract_no ? ` (avant : ${d.contract_no})` : ''}`);
  }
  if (b.status && b.status !== d.status) {
    if (!STATUSES.includes(b.status)) throw new HttpError(400, 'Statut invalide');
    f.status = b.status;
  }
  const keys = Object.keys(f);
  if (!keys.length && b.contract_no === undefined) throw new HttpError(400, 'Aucune modification');
  if (keys.length) await q(`UPDATE dossiers SET ${keys.map((k) => `${k}=?`).join(', ')} WHERE id=?`, [...keys.map((k) => f[k]), d.id]);
  if (f.status) await log(d.id, req.user.id, f.status, b.note || `Statut corrigé (avant : ${d.status})`);
  let launch = null;
  if (f.payment_status && f.payment_status !== d.payment_status) {
    const label = { en_attente: 'en attente', paye: 'payé', non_paye: 'non payé' }[f.payment_status];
    await log(d.id, req.user.id, f.status || d.status, `Paiement : ${label}`);
    // Passé à « payé » avant la production : même lancement automatique que « Confirmer le paiement »
    const status = f.status || d.status;
    if (f.payment_status === 'paye' && ['signe', 'paiement_confirme'].includes(status)) {
      launch = await launchProduction(d.id, req.user.id);
    }
    // Paiement marqué par erreur : annulé, le dossier revient « à encaisser » et la production s'arrête
    if (d.payment_status === 'paye' && f.payment_status !== 'paye') await cancelPayment(d, req.user.id, f.status);
  }
  // Services ajoutés alors que la production a démarré : une tâche chacun, tout de suite
  if (['creation_en_cours', 'livre'].includes(f.status || d.status)) {
    for (const it of addedItems) await createServiceTask({ prospectId: d.prospect_id, dossierId: d.id, label: it.label, quantity: it.quantity, byUserId: req.user.id, origin: 'Service ajouté au dossier' });
  }
  // Formule choisie ou changée sur un dossier déjà en production : l'équipe manquante est attribuée
  // et les tâches du jour sont créées tout de suite (sans attendre le lendemain)
  if (!launch && f.offer_id && (f.status || d.status) === 'creation_en_cours') {
    launch = await launchProduction(d.id, req.user.id);
  }
  await syncInvoices(d.id);
  await review(d.prospect_id, req.user.id);
  res.json({ ok: true, launch });
}));

// Accès du client à son espace : créé à la signature ; ici on le crée s'il manquait (e-mail ajouté après coup)
// ou on génère un nouveau mot de passe temporaire. Le mot de passe s'affiche une seule fois pour être transmis
// au client (WhatsApp, SMS) ; il est aussi envoyé par e-mail quand le serveur d'envoi est configuré.
router.post('/:id/client-access', wrap(async (req, res) => {
  const d = await getDossier(req.params.id);
  const u = req.user;
  const allowed = ['admin', ...EDITORS, ...CASHIERS].includes(u.role) || d.signed_by === u.id || d.cc_id === u.id;
  if (!allowed) throw new HttpError(403, 'Accès refusé');
  const r = await ensureClientAccount(d.prospect_id, { email: req.body?.email || null, reset: !!req.body?.reset });
  if (r.status === 'no_email') throw new HttpError(400, 'Indiquez l’e-mail du client');
  if (r.password) {
    await log(d.id, u.id, d.status, r.status === 'created' ? `Accès client créé (${r.email})` : `Nouvel accès temporaire envoyé (${r.email})`);
    const c = await one('SELECT client_user_id FROM prospects WHERE id=?', [d.prospect_id]);
    if (c?.client_user_id) await notify(c.client_user_id, 'Bienvenue dans votre espace client : suivez vos projets, validez vos contenus et déposez vos documents.', '/espace-client');
  }
  res.json(r);
}));

// E-mail du client corrigé : fiche + identifiant de son espace client (le client est prévenu à la nouvelle adresse
// quand on lui renvoie un accès temporaire)
router.put('/:id/client-email', wrap(async (req, res) => {
  const d = await getDossier(req.params.id);
  const u = req.user;
  if (!(['admin', ...EDITORS, ...CASHIERS].includes(u.role) || d.signed_by === u.id || d.cc_id === u.id)) throw new HttpError(403, 'Accès refusé');
  const r = await changeClientEmail(d.prospect_id, req.body?.email);
  if (r.email !== r.before) await log(d.id, u.id, d.status, `E-mail du client corrigé : ${r.before || '—'} → ${r.email}`);
  res.json(r);
}));

// Annulation d'un paiement enregistré par erreur : encaissements supprimés, retour à « Signé · à encaisser »
// (sauf étape choisie dans la même correction), tâches générées pas encore commencées supprimées, devis remis à « paiement attendu ».
async function cancelPayment(d, userId, chosenStatus) {
  const removed = await one('SELECT COALESCE(SUM(amount),0) n FROM dossier_payments WHERE dossier_id=?', [d.id]);
  await q('DELETE FROM dossier_payments WHERE dossier_id=?', [d.id]);
  await q('UPDATE dossiers SET payment_confirmed_at=NULL, payment_plan=NULL WHERE id=?', [d.id]);
  if (!chosenStatus && d.status !== 'signe') {
    await q("UPDATE dossiers SET status='signe' WHERE id=?", [d.id]);
  }
  const t = await q("DELETE FROM tasks WHERE dossier_id=? AND status='a_faire' AND part='creation'", [d.id]);
  await q('DELETE FROM dossier_invoices WHERE dossier_id=?', [d.id]);
  await q("UPDATE carts SET status='confirmee' WHERE dossier_id=? AND status IN ('en_production','livree')", [d.id]);
  await log(d.id, userId, chosenStatus || 'signe',
    `Paiement annulé (erreur) : ${Number(removed.n).toLocaleString('fr-FR')} DA retirés des encaissements, ${t.affectedRows} tâche(s) non commencée(s) supprimée(s)`);
}

// Encaissement suivant (mensualité, reste après acompte), ou suppression d'un encaissement saisi par erreur
router.post('/:id/payments', allow(...CASHIERS), wrap(async (req, res) => {
  const d = await getDossier(req.params.id);
  if (d.status === 'signe') throw new HttpError(400, 'Confirmez d’abord le premier paiement');
  if (d.status === 'annule') throw new HttpError(400, 'Contrat annulé : rétablissez-le avant d’encaisser');
  const amount = Math.max(0, parseInt(req.body.amount, 10) || 0);
  if (!amount) throw new HttpError(400, 'Indiquez le montant encaissé');
  const mode = ['bureau', 'terrain', 'virement'].includes(req.body.mode) ? req.body.mode : d.payment_mode;
  await q('INSERT INTO dossier_payments (dossier_id, amount, mode, note, created_by) VALUES (?,?,?,?,?)',
    [d.id, amount, mode, String(req.body.note || '').slice(0, 255) || null, req.user.id]);
  await log(d.id, req.user.id, d.status, `Encaissement de ${amount.toLocaleString('fr-FR')} DA`);
  const m = money(await one(`SELECT ${MONEY} FROM dossiers d LEFT JOIN offers o ON o.id=d.offer_id WHERE d.id=?`, [d.id]));
  const rest = Math.max(0, m.contract_total - m.paid_total);
  if (d.signed_by) await notify(d.signed_by, `Encaissement de ${amount.toLocaleString('fr-FR')} DA pour ${d.client_name}${rest ? ` · reste ${rest.toLocaleString('fr-FR')} DA` : ' · contrat soldé'}.`, '/dashboard/dossiers');
  if (d.client_user_id) await notify(d.client_user_id, `Paiement de ${amount.toLocaleString('fr-FR')} DA bien reçu. Merci !`, '/espace-client/projets');
  await syncInvoices(d.id);
  // Retard réglé : le client suspendu repart aussitôt
  const reactivated = await review(d.prospect_id, req.user.id);
  res.json({ ok: true, rest, reactivated, billing: await billingFor(d.id) });
}));

// Un contrat enregistré « en une fois » alors que le client paie chaque mois (ou l'inverse) : seules les dates
// des échéances changent, jamais le prix ni les encaissements.
router.put('/:id/payment-plan', allow(...CASHIERS), wrap(async (req, res) => {
  const d = await getDossier(req.params.id);
  const plan = req.body?.plan;
  if (!['mensuel', 'complet'].includes(plan)) throw new HttpError(400, 'Choisissez un paiement chaque mois ou en une fois');
  if (d.status === 'annule') throw new HttpError(400, 'Contrat annulé : rétablissez-le avant de le modifier');
  if (!d.payment_confirmed_at) throw new HttpError(400, 'Confirmez d’abord le premier paiement');
  const months = Number(d.engagement_months) || 1;
  if (plan === 'mensuel') {
    if (months < 2) throw new HttpError(400, 'Précisez d’abord une période d’engagement de plusieurs mois');
    const o = d.offer_id ? await one('SELECT price_month FROM offers WHERE id=?', [d.offer_id]) : null;
    if (!Number(o?.price_month)) throw new HttpError(400, 'Ce dossier n’a pas de formule mensuelle');
  }
  if (plan === (d.payment_plan || (months > 1 ? 'mensuel' : 'complet'))) return res.json({ ok: true, billing: await billingFor(d.id) });
  await q('UPDATE dossiers SET payment_plan=? WHERE id=?', [plan, d.id]);
  // Les factures suivent le nouvel échéancier
  await q('DELETE FROM dossier_invoices WHERE dossier_id=?', [d.id]);
  await syncInvoices(d.id);
  await log(d.id, req.user.id, d.status, plan === 'mensuel' ? 'Paiement du contrat : chaque mois' : 'Paiement du contrat : en une fois');
  // Le retard venait du plan de paiement : le client suspendu repart aussitôt
  const reactivated = await review(d.prospect_id, req.user.id);
  res.json({ ok: true, reactivated, billing: await billingFor(d.id) });
}));

router.delete('/:id/payments/:pid', allow(...CASHIERS), wrap(async (req, res) => {
  const p = await one('SELECT * FROM dossier_payments WHERE id=? AND dossier_id=?', [req.params.pid, req.params.id]);
  if (!p) throw new HttpError(404, 'Encaissement introuvable');
  await q('DELETE FROM dossier_payments WHERE id=?', [p.id]);
  const d = await getDossier(req.params.id);
  await log(d.id, req.user.id, d.status, `Encaissement de ${p.amount.toLocaleString('fr-FR')} DA supprimé (erreur de saisie)`);
  res.json({ ok: true });
}));

router.delete('/:id', allow(), wrap(async (req, res) => {
  const d = await getDossier(req.params.id);
  // Contrat annulé : ses tâches jamais terminées partent avec lui, sinon elles reviendraient dans les listes
  if (d.status === 'annule') await q("DELETE FROM tasks WHERE dossier_id=? AND status NOT IN ('validee','publiee')", [d.id]);
  await q('DELETE FROM dossiers WHERE id=?', [d.id]);
  await review(d.prospect_id, req.user.id);
  res.json({ ok: true });
}));

// Paiement : un seul geste « Confirmer le paiement » (recouvrement, responsable communication, direction).
// La production démarre aussitôt : équipe attribuée selon la charge, tâches réparties selon la formule.
async function confirmPayment(id, body, userId) {
  const d = await getDossier(id);
  if (!d.offer_id && !(await hasItems(d.id))) throw new HttpError(400, 'Définissez d’abord la formule ou les services de ce dossier');
  if (d.status !== 'signe') throw new HttpError(400, 'Le paiement de ce dossier est déjà confirmé');
  // Plan de paiement : complet (tout le contrat), mensuel (une mensualité) ou acompte (montant libre, le reste plus tard)
  const plan = ['complet', 'mensuel', 'acompte'].includes(body.plan) ? body.plan : 'complet';
  const m = money(await one(`SELECT ${MONEY}, o.price_month FROM dossiers d LEFT JOIN offers o ON o.id=d.offer_id WHERE d.id=?`, [d.id]));
  const typed = body.amount !== undefined && body.amount !== '' ? Math.max(0, parseInt(body.amount, 10) || 0) : null;
  const amount = typed ?? (plan === 'mensuel' ? m.price_month : m.contract_total);
  if (!amount) throw new HttpError(400, 'Indiquez le montant encaissé');
  const mode = ['bureau', 'terrain', 'virement'].includes(body.payment_mode) ? body.payment_mode : null;
  await q("UPDATE dossiers SET payment_status='paye', payment_plan=?, payment_confirmed_at=NOW(), payment_mode=COALESCE(?, payment_mode) WHERE id=?", [plan, mode, d.id]);
  await q('INSERT INTO dossier_payments (dossier_id, amount, mode, note, created_by) VALUES (?,?,?,?,?)',
    [d.id, amount, mode || d.payment_mode, { complet: 'Paiement complet', mensuel: '1re mensualité', acompte: 'Acompte' }[plan], userId]);
  const rest = Math.max(0, m.contract_total - amount);
  await log(d.id, userId, 'paiement_confirme', `${{ complet: 'Paiement complet', mensuel: '1re mensualité', acompte: 'Acompte' }[plan]} : ${amount.toLocaleString('fr-FR')} DA${rest ? ` · reste ${rest.toLocaleString('fr-FR')} DA` : ''}`);
  const launch = await launchProduction(d.id, userId);
  await syncInvoices(d.id);
  return launch;
}
router.post('/:id/confirm-payment', allow(...CASHIERS), wrap(async (req, res) => {
  res.json({ ok: true, launch: await confirmPayment(req.params.id, req.body || {}, req.user.id) });
}));

// ───────── Nouvelle prestation pour un client en cours ─────────
// Un achat = un dossier : son contrat, ses échéances, ses encaissements et ses tâches. Rien ne se cumule avec
// les prestations déjà en cours du client. Deux cas : service(s) ponctuel(s), ou abonnement.
const ONE_OFF = ['graphisme', 'photo_video', 'developpement', 'media_buying', 'evenementiel'];
// Abonnements encore en cours d'un client (contrat non annulé, engagement pas terminé), même mélangés à un service
async function runningSubscriptions(prospectId) {
  const rows = await q(
    `SELECT d.title, d.service_type, o.name AS offer, ${MONEY}, ${BILLING_COLS}
     FROM dossiers d LEFT JOIN offers o ON o.id=d.offer_id
     WHERE d.prospect_id=? AND d.status<>'annule' AND (d.service_type='abonnement' OR o.price_month>0) ORDER BY d.id`, [prospectId]);
  return rows.map((r) => ({ r, b: billing(r) }))
    .filter(({ r, b }) => !b.engagement_over && !(r.dossier_status === 'livre' && !b.engagement_end))
    .map(({ r, b }) => ({ id: r.id, contract_no: r.contract_no, title: r.title, offer: r.offer, engagement_months: r.engagement_months, engagement_end: b.engagement_end, mixed: Number(r.items_total) > 0 }));
}

router.post('/prestation', allow(...EDITORS), wrap(async (req, res) => {
  const b = req.body || {};
  const p = await one('SELECT id, name FROM prospects WHERE id=?', [b.prospect_id]);
  if (!p) throw new HttpError(400, 'Choisissez le client');
  const abo = b.kind === 'abonnement';
  // Deuxième abonnement : seulement s'il est voulu, sinon mensualités et encaissements sont comptés deux fois
  if (abo && b.second_subscription !== true) {
    const running = await runningSubscriptions(p.id);
    if (running.length) throw new HttpError(409, `${p.name} a déjà un abonnement en cours (${running.map((r) => (r.contract_no ? `contrat N° ${r.contract_no}` : r.title)).join(', ')}). Ouvrez ce dossier, ou confirmez que c’est bien un deuxième abonnement.`);
  }
  const items = await parseItems(b.items);
  let offer = null;
  let sur = null;
  if (abo) {
    if (b.offer_id === 'custom') {
      const c = b.custom || {};
      if (!(Number(c.price_month) > 0) || !(Number(c.posts_month) + Number(c.stories_month) + Number(c.reels_month) > 0)) throw new HttpError(400, 'Formule sur mesure : indiquez les quantités et le prix mensuel');
      sur = { ...c, items: b.custom.items || [] };
    } else {
      offer = await one('SELECT * FROM offers WHERE id=? AND custom_dossier_id IS NULL', [b.offer_id || 0]);
      if (!offer) throw new HttpError(400, 'Choisissez la formule de l’abonnement');
    }
  } else if (!items.length) throw new HttpError(400, 'Ajoutez au moins un service');
  if (b.pay && !['complet', 'mensuel', 'acompte'].includes(b.pay.plan)) throw new HttpError(400, 'Plan de paiement invalide');
  if (b.pay && b.pay.amount !== undefined && !(Number(b.pay.amount) > 0)) throw new HttpError(400, 'Indiquez le montant encaissé');
  const type = abo ? 'abonnement' : ONE_OFF.includes(b.service_type) ? b.service_type : 'graphisme';
  const months = abo ? ([1, 3, 6, 12].includes(Number(b.engagement_months)) ? Number(b.engagement_months) : 1) : null;
  const launchOn = launchDate(b.launch_date);
  const title = `${p.name} · ${abo ? (offer ? `Formule ${offer.name}` : 'Formule sur mesure') : items.map((i) => i.label).join(', ')}`.slice(0, 200);
  const once = items.reduce((s, i) => s + i.total, 0);
  const r = await q("INSERT INTO dossiers (prospect_id, offer_id, title, service_type, signed_by, status, amount, engagement_months, payment_mode, launch_date) VALUES (?,?,?,?,?, 'signe', ?, ?, 'bureau', ?)",
    [p.id, offer?.id || null, title, type, req.user.id, abo ? (offer?.price_month || Number(sur.price_month)) : once, months, launchOn]);
  const id = r.insertId;
  if (sur) {
    const saved = await saveCustomOffer({ id }, sur);
    await q('UPDATE dossiers SET offer_id=? WHERE id=?', [saved.offerId, id]);
  } else if (!abo) await saveItems(id, items);
  if (abo) await q('UPDATE prospects SET offer_id=(SELECT offer_id FROM dossiers WHERE id=?) WHERE id=?', [id, p.id]);
  await q("UPDATE prospects SET label='client' WHERE id=?", [p.id]);
  const contractNo = await setContractNo(id);
  await log(id, req.user.id, 'signe', `Nouvelle prestation ajoutée au client${launchOn ? ` · lancement prévu le ${frDay(launchOn)}` : ''}`);
  let launch = null;
  if (b.pay) launch = await confirmPayment(id, b.pay, req.user.id);
  else await notifyRole('recouvrement', `Encaisser : ${title}. Confirmez le paiement dans le dossier : la production démarre aussitôt.`, '/dashboard/dossiers');
  res.json({ id, contract_no: contractNo, launch });
}));

// ───────── Client suspendu : réactiver, ou annuler le contrat ─────────
// La formule du client est celle de son abonnement encore en cours (aucune si tout est annulé)
async function refreshOffer(prospectId) {
  await q("UPDATE prospects SET offer_id=(SELECT d.offer_id FROM dossiers d WHERE d.prospect_id=? AND d.service_type='abonnement' AND d.status<>'annule' AND d.offer_id IS NOT NULL ORDER BY d.id DESC LIMIT 1) WHERE id=?", [prospectId, prospectId]);
}

// Suspendre un client à la main (il ne répond pas, il n'envoie pas ses contenus) : toutes ses prestations sont gelées
router.post('/clients/:pid/suspend', allow(...EDITORS), wrap(async (req, res) => {
  const reason = String(req.body?.reason || '').trim().replace(/\.+$/, '').slice(0, 300);
  if (reason.length < 3) throw new HttpError(400, 'Indiquez pourquoi ce client est suspendu');
  await suspendByHand(Number(req.params.pid), req.user.id, reason);
  res.json({ ok: true });
}));

router.post('/:id/reactivate', allow(...EDITORS), wrap(async (req, res) => {
  const d = await getDossier(req.params.id);
  const today = ymd();
  const cancelled = d.status === 'annule';
  if (!cancelled && !d.suspended_at) throw new HttpError(400, 'Ce client n’est pas suspendu');
  // Suspendu par un responsable et sans retard de paiement : il repart sans date limite
  const until = launchDate(req.body?.until) || (!cancelled && d.suspend_reason && !(await overdue(d.prospect_id)).length ? null : addDays(today, LIMIT_DAYS));
  if (until && (until <= today || until > addDays(today, 90))) throw new HttpError(400, 'Choisissez une date limite de paiement dans les 90 jours à venir');
  if (cancelled) {
    const status = d.payment_confirmed_at ? 'creation_en_cours' : 'signe';
    await q('UPDATE dossiers SET status=? WHERE id=?', [status, d.id]);
    if (status !== 'signe') await q("UPDATE carts SET status='en_production' WHERE dossier_id=? AND status='annulee'", [d.id]);
    if (d.service_type === 'abonnement') await refreshOffer(d.prospect_id);
    await log(d.id, req.user.id, status, 'Contrat rétabli');
    await syncInvoices(d.id);
    // Même délai qu'une réactivation : pas de suspension dès le lendemain
    if (!d.suspended_at && (await overdue(d.prospect_id)).length) await q('UPDATE prospects SET suspend_grace_until=? WHERE id=?', [until, d.prospect_id]);
    await syncPaused(d.prospect_id);
    await notifyRole('responsable_communication', `Contrat rétabli : ${d.title}.`, '/dashboard/dossiers');
  } else {
    await release(d.prospect_id, req.user.id, { until, why: `accord de ${(await one('SELECT name FROM users WHERE id=?', [req.user.id]))?.name || 'la direction'}` });
  }
  res.json({ ok: true, until });
}));

router.post('/:id/cancel', allow(...EDITORS), wrap(async (req, res) => {
  const d = await getDossier(req.params.id);
  if (d.status === 'annule') throw new HttpError(400, 'Ce contrat est déjà annulé');
  const reason = String(req.body?.reason || '').trim().slice(0, 400);
  if (reason.length < 3) throw new HttpError(400, 'Indiquez pourquoi le contrat est annulé');
  await q("UPDATE dossiers SET status='annule' WHERE id=?", [d.id]);
  await q("UPDATE carts SET status='annulee' WHERE dossier_id=? AND status<>'livree'", [d.id]);
  if (d.service_type === 'abonnement') await refreshOffer(d.prospect_id);
  await log(d.id, req.user.id, 'annule', reason);
  const people = (await q("SELECT DISTINCT assigned_to AS id FROM tasks WHERE dossier_id=? AND status NOT IN ('validee','publiee')", [d.id])).map((t) => t.id);
  await syncPaused(d.prospect_id);
  await notifyRole(['responsable_communication', 'recouvrement', 'admin'], `Contrat annulé : ${d.title}. ${reason}`, '/dashboard/dossiers');
  await notify(people, `Contrat annulé : ${d.title}. Ses tâches sont retirées de votre liste.`, '/dashboard/taches');
  // C'était le seul contrat en retard : les autres prestations du client reprennent
  const reactivated = await review(d.prospect_id, req.user.id);
  res.json({ ok: true, reactivated });
}));

// ───────── Séparer un service mélangé à une autre prestation ─────────
// Les services choisis, leurs tâches et la part déjà payée partent dans un dossier à part ; le reste garde son contrat.
// Le total encaissé ne change pas : il est seulement réparti entre les deux dossiers.
router.post('/:id/split', allow(...EDITORS), wrap(async (req, res) => {
  const d = await getDossier(req.params.id);
  const b = req.body || {};
  if (d.status === 'annule') throw new HttpError(400, 'Contrat annulé : rétablissez-le d’abord');
  const offer = d.offer_id ? await one('SELECT * FROM offers WHERE id=?', [d.offer_id]) : null;
  const hasPlan = Number(offer?.price_month) > 0;
  const all = await q('SELECT * FROM dossier_items WHERE dossier_id=?', [d.id]);
  const ids = [].concat(b.item_ids || []).map(Number);
  const items = all.filter((i) => ids.includes(i.id));
  if (!items.length) throw new HttpError(400, 'Choisissez le service à séparer');
  if (!hasPlan && items.length === all.length) throw new HttpError(400, 'Ce dossier ne contient que ces services : il n’y a rien à séparer');
  const total = items.reduce((s, i) => s + i.total, 0);
  const payments = await q('SELECT * FROM dossier_payments WHERE dossier_id=? ORDER BY paid_at, id', [d.id]);
  const paid = payments.reduce((s, x) => s + x.amount, 0);
  const move = b.paid_amount === undefined || b.paid_amount === '' ? Math.min(total, paid) : Math.max(0, parseInt(b.paid_amount, 10) || 0);
  if (move > paid) throw new HttpError(400, `Seulement ${paid.toLocaleString('fr-FR')} DA ont été encaissés sur ce dossier`);
  if (move > total) throw new HttpError(400, `Ces services valent ${total.toLocaleString('fr-FR')} DA : le montant payé ne peut pas dépasser ce prix`);
  const months = Math.max(1, Number(d.engagement_months) || 1);
  const restPlan = ['complet', 'mensuel', 'acompte'].includes(b.rest_plan) ? b.rest_plan : hasPlan && months > 1 ? 'mensuel' : d.payment_plan;
  const type = ONE_OFF.includes(b.service_type) ? b.service_type : ONE_OFF.includes(d.service_type) ? d.service_type : 'graphisme';
  const title = `${d.client_name} · ${items.map((i) => i.label).join(', ')}`.slice(0, 200);

  const conn = await pool.getConnection();
  let newId;
  try {
    await conn.beginTransaction();
    const [ins] = await conn.query("INSERT INTO dossiers (prospect_id, title, service_type, signed_by, cc_id, status, amount, payment_mode, created_at) VALUES (?,?,?,?,?, 'signe', ?, ?, ?)",
      [d.prospect_id, title, type, d.signed_by, d.cc_id, total, d.payment_mode, d.created_at]);
    newId = ins.insertId;
    await conn.query('UPDATE dossier_items SET dossier_id=? WHERE id IN (?)', [newId, items.map((i) => i.id)]);
    // Encaissement du même montant d'abord ; sinon du plus ancien au plus récent, en partageant le dernier
    const exact = payments.find((x) => x.amount === move);
    let left = move;
    for (const pay of exact ? [exact] : payments) {
      if (!left) break;
      if (pay.amount <= left) { await conn.query('UPDATE dossier_payments SET dossier_id=? WHERE id=?', [newId, pay.id]); left -= pay.amount; } else {
        await conn.query('UPDATE dossier_payments SET amount=amount-? WHERE id=?', [left, pay.id]);
        await conn.query('INSERT INTO dossier_payments (dossier_id, amount, mode, note, paid_at, created_by) VALUES (?,?,?,?,?,?)', [newId, left, pay.mode, 'Part séparée d’un encaissement commun', pay.paid_at, pay.created_by]);
        left = 0;
      }
    }
    // Les tâches de ces services (créées avec le nom du service) suivent
    for (const i of items) {
      const like = i.label.replace(/[\\%_]/g, '\\$&');
      await conn.query('UPDATE tasks SET dossier_id=? WHERE dossier_id=? AND (theme LIKE ? OR theme LIKE ?)', [newId, d.id, `${like} · %`, `% × ${like} · %`]);
    }
    const [[t]] = await conn.query("SELECT COUNT(*) n, COALESCE(SUM(status NOT IN ('validee','publiee')),0) open FROM tasks WHERE dossier_id=?", [newId]);
    const [[np]] = await conn.query('SELECT MIN(paid_at) first, COALESCE(SUM(amount),0) s FROM dossier_payments WHERE dossier_id=?', [newId]);
    if (Number(np.s) > 0) {
      await conn.query("UPDATE dossiers SET payment_status='paye', payment_plan=?, payment_confirmed_at=?, status=? WHERE id=?",
        [Number(np.s) >= total ? 'complet' : 'acompte', np.first, Number(t.n) && !Number(t.open) ? 'livre' : 'creation_en_cours', newId]);
    } else if (Number(t.n)) await conn.query("UPDATE dossiers SET status='signe' WHERE id=?", [newId]);
    // Le dossier d'origine repart de son propre premier paiement
    const [[op]] = await conn.query('SELECT MIN(paid_at) first, COALESCE(SUM(amount),0) s FROM dossier_payments WHERE dossier_id=?', [d.id]);
    const oldTitle = hasPlan ? `${d.client_name} · ${offer.custom_dossier_id ? 'Formule sur mesure' : `Formule ${offer.name}`}`.slice(0, 200) : d.title;
    await conn.query('UPDATE dossiers SET title=?, service_type=?, amount=?, payment_plan=?, payment_confirmed_at=?, payment_status=?, status=? WHERE id=?',
      [oldTitle, hasPlan ? 'abonnement' : d.service_type, hasPlan ? offer.price_month : all.filter((i) => !ids.includes(i.id)).reduce((s, i) => s + i.total, 0),
        Number(op.s) > 0 ? restPlan : null, op.first, Number(op.s) > 0 ? 'paye' : 'en_attente', Number(op.s) > 0 ? d.status : 'signe', d.id]);
    if (hasPlan) await conn.query('UPDATE prospects SET offer_id=? WHERE id=?', [d.offer_id, d.prospect_id]);
    // Les échéances sont recalculées pour chacun
    await conn.query('DELETE FROM dossier_invoices WHERE dossier_id=?', [d.id]);
    await conn.commit();
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
  await setContractNo(newId);
  await log(d.id, req.user.id, d.status, `Séparé : ${items.map((i) => i.label).join(', ')} (${total.toLocaleString('fr-FR')} DA, dont ${move.toLocaleString('fr-FR')} DA payés) dans un dossier à part`);
  await log(newId, req.user.id, 'signe', `Prestation séparée du dossier « ${d.title} »`);
  await syncInvoices(d.id);
  await syncInvoices(newId);
  // Devenu un abonnement à part entière : son calendrier éditorial est à préparer
  if (hasPlan && d.service_type !== 'abonnement') {
    const cms = await q("SELECT user_id FROM client_assignments WHERE prospect_id=? AND role='community_manager'", [d.prospect_id]);
    await notify(cms.map((c) => c.user_id), `${d.client_name} : préparez le calendrier éditorial du mois de son abonnement.`, '/dashboard/dossiers');
  }
  await review(d.prospect_id, req.user.id);
  res.json({ ok: true, id: newId });
}));

// Attribuer un CC + répartir les intervenants, puis lancer la production
// Équipe du client : pour chaque rôle envoyé, la personne choisie remplace la précédente
// (ses tâches en cours lui sont transférées) ; une valeur vide retire le rôle.
const TEAM_ROLES = ['charge_clientele', 'graphiste', 'community_manager', 'photographe', 'developpeur', 'media_buyer'];
router.post('/:id/assign', allow('responsable_communication'), wrap(async (req, res) => {
  const d = await getDossier(req.params.id);
  const { service_type } = req.body;
  if (d.status === 'signe') throw new HttpError(400, 'Aucune production sans paiement confirmé');
  // Format actuel : members = { role: user_id | '' } ; ancien format : cc_id + team [{ role, user_id }]
  const members = { ...(req.body.members || {}) };
  if (req.body.cc_id) members.charge_clientele = req.body.cc_id;
  for (const m of req.body.team || []) members[m.role] = m.user_id;

  for (const role of TEAM_ROLES.filter((r) => r in members)) {
    const target = members[role] ? Number(members[role]) : null;
    const current = await q('SELECT user_id FROM client_assignments WHERE prospect_id=? AND role=?', [d.prospect_id, role]);
    const old = current.map((c) => c.user_id).filter((id) => id !== target);
    if (target) {
      const u = await one('SELECT id FROM users WHERE id=? AND active=1', [target]);
      if (!u) throw new HttpError(400, 'Collaborateur invalide');
    }
    if (old.length) {
      await q('DELETE FROM client_assignments WHERE prospect_id=? AND role=? AND user_id IN (?)', [d.prospect_id, role, old]);
      if (target) {
        await q("UPDATE tasks SET assigned_to=? WHERE prospect_id=? AND assigned_to IN (?) AND status IN ('a_faire','en_cours','modification_demandee')",
          [target, d.prospect_id, old]);
      }
    }
    if (target && !current.some((c) => c.user_id === target)) {
      await q('INSERT IGNORE INTO client_assignments (prospect_id, user_id, role, assigned_by) VALUES (?,?,?,?)', [d.prospect_id, target, role, req.user.id]);
      await notify(target, role === 'charge_clientele'
        ? `Nouveau client attribué : ${d.client_name}. Appelez-le sous 24 h pour vous présenter.`
        : `Vous intervenez sur ${d.client_name} : vos tâches arrivent dans Mes tâches.`, role === 'charge_clientele' ? '/dashboard/dossiers' : '/dashboard/taches');
    }
    if (role === 'charge_clientele') await q('UPDATE dossiers SET cc_id=? WHERE id=?', [target, d.id]);
  }
  if (service_type) await q('UPDATE dossiers SET service_type=? WHERE id=?', [service_type, d.id]);
  if (d.status === 'paiement_confirme') {
    await q("UPDATE dossiers SET status='creation_en_cours' WHERE id=?", [d.id]);
    await log(d.id, req.user.id, 'creation_en_cours', 'Tâches réparties');
  }
  res.json({ ok: true, created: 0 });
}));

module.exports = router;
