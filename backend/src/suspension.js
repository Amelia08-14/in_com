// Suspension pour retard de paiement : au-delà de 7 jours de retard sur une échéance, le client est suspendu
// et toutes ses tâches sont gelées. Il repart dès que le retard est réglé, ou quand un responsable le réactive
// (avec une date limite de paiement). Un contrat annulé garde son historique, ses tâches restent gelées.
const { q, one } = require('./db');
const { notify, notifyRole, ymd, isWorkday, HttpError } = require('./util');
const { BILLING_COLS, billing } = require('./billing');

const LIMIT_DAYS = 7;
const DAY_MS = 864e5;
const noon = (s) => new Date(`${String(s).slice(0, 10)}T12:00:00`);
const fr = (s) => String(s).slice(0, 10).split('-').reverse().join('/');
const addDays = (s, n) => { const d = noon(s); d.setDate(d.getDate() + n); return ymd(d); };
const log = (dossierId, userId, status, note) => q('INSERT INTO dossier_history (dossier_id, user_id, status, note) VALUES (?,?,?,?)', [dossierId, userId, status, note]);

// Contrats dont une échéance est impayée depuis plus de 7 jours
async function overdue(prospectId = null, today = ymd()) {
  const rows = await q(
    `SELECT ${BILLING_COLS}, d.prospect_id, d.title, d.signed_by, p.name AS client_name, p.suspended_at, p.suspend_grace_until
     FROM dossiers d LEFT JOIN offers o ON o.id=d.offer_id JOIN prospects p ON p.id=d.prospect_id
     WHERE d.payment_confirmed_at IS NOT NULL AND d.status NOT IN ('signe','annule') ${prospectId ? 'AND d.prospect_id=?' : ''}`, prospectId ? [prospectId] : []);
  return rows.map((d) => {
    const b = billing(d, today);
    const first = b.items.find((e) => e.status === 'en_retard');
    return { ...d, late_amount: b.late_amount, since: first?.due_date, days: first ? Math.round((noon(today) - noon(first.due_date)) / DAY_MS) : 0 };
  }).filter((d) => d.days > LIMIT_DAYS);
}

// Une tâche est gelée si son client est suspendu ou si son contrat est annulé
async function syncPaused(prospectId) {
  await q(
    `UPDATE tasks t JOIN prospects p ON p.id=t.prospect_id LEFT JOIN dossiers d ON d.id=t.dossier_id
     SET t.paused=(t.status<>'publiee' AND (p.suspended_at IS NOT NULL OR COALESCE(d.status='annule', 0))), t.updated_at=t.updated_at WHERE t.prospect_id=?`, [prospectId]);
}

// Équipe du client et intervenants qui ont une tâche en cours chez lui
async function teamOf(prospectId) {
  return (await q(
    `SELECT user_id AS id FROM client_assignments WHERE prospect_id=? UNION SELECT assigned_to FROM tasks WHERE prospect_id=? AND status NOT IN ('validee','publiee')`, [prospectId, prospectId])).map((r) => r.id);
}

// Chaque jour (jobs.js)
async function suspendLate(today = ymd()) {
  const byClient = {};
  for (const d of await overdue(null, today)) (byClient[d.prospect_id] ||= []).push(d);
  let n = 0;
  for (const [pid, list] of Object.entries(byClient)) {
    const c = list[0];
    if (c.suspended_at || (c.suspend_grace_until && String(c.suspend_grace_until).slice(0, 10) >= today)) continue;
    const r = await q('UPDATE prospects SET suspended_at=?, suspend_grace_until=NULL WHERE id=? AND suspended_at IS NULL', [`${today} ${new Date().toTimeString().slice(0, 8)}`, pid]);
    if (!r.affectedRows) continue;
    n++;
    await syncPaused(pid);
    const amount = list.reduce((s, d) => s + d.late_amount, 0).toLocaleString('fr-FR');
    const since = list.map((d) => d.since).sort()[0];
    for (const d of list) await log(d.id, null, d.dossier_status, `Client suspendu : ${d.late_amount.toLocaleString('fr-FR')} DA impayés depuis le ${fr(d.since)}. Ses tâches sont gelées.`);
    const bosses = `${c.client_name} est suspendu : ${amount} DA impayés depuis le ${fr(since)}. Encaissez, réactivez ou annulez le contrat.`;
    await notifyRole(['responsable_communication', 'recouvrement', 'admin'], bosses, '/dashboard/dossiers?status=suspendu');
    await notify(list.map((d) => d.signed_by), bosses, '/dashboard/dossiers');
    await notify(await teamOf(pid), `${c.client_name} est suspendu : mettez ses tâches en pause, elles reviendront à sa réactivation.`, '/dashboard/taches');
  }
  // Retard réglé ou plan de paiement corrigé entre-temps
  for (const p of await q('SELECT id FROM prospects WHERE suspended_at IS NOT NULL')) await review(p.id, null, today);
  return n;
}

// Réactivation : les échéances des tâches non rendues sont décalées de la durée de la suspension
async function release(prospectId, userId, { until = null, why, today = ymd() }) {
  const p = await one('SELECT id, name, suspended_at FROM prospects WHERE id=?', [prospectId]);
  if (!p?.suspended_at) return false;
  const r = await q('UPDATE prospects SET suspended_at=NULL, suspend_grace_until=? WHERE id=? AND suspended_at IS NOT NULL', [until, p.id]);
  if (!r.affectedRows) return false;
  const gap = Math.max(0, Math.round((noon(today) - noon(p.suspended_at)) / DAY_MS));
  if (gap) {
    for (const t of await q(
      `SELECT t.id, t.due_date FROM tasks t LEFT JOIN dossiers d ON d.id=t.dossier_id
       WHERE t.prospect_id=? AND t.status IN ('a_faire','en_cours','modification_demandee') AND COALESCE(d.status,'')<>'annule'`, [p.id])) {
      let due = addDays(t.due_date, gap);
      while (!isWorkday(noon(due))) due = addDays(due, 1);
      await q('UPDATE tasks SET due_date=? WHERE id=?', [due, t.id]);
    }
  }
  await syncPaused(p.id);
  const note = `Client réactivé : ${why}${until ? ` · à régler avant le ${fr(until)}` : ''}${gap ? ` · échéances des tâches décalées de ${gap} jour${gap > 1 ? 's' : ''}` : ''}`;
  for (const d of await q("SELECT id, status FROM dossiers WHERE prospect_id=? AND status NOT IN ('signe','annule')", [p.id])) await log(d.id, userId, d.status, note);
  await notifyRole(['responsable_communication', 'recouvrement'], `${p.name} est réactivé : ${why}${until ? `, à régler avant le ${fr(until)}` : ''}.`, '/dashboard/dossiers');
  await notify(await teamOf(p.id), `${p.name} est réactivé : ses tâches sont de nouveau dans votre liste.`, '/dashboard/taches');
  return true;
}

// Après un encaissement ou une correction : plus aucun retard de plus de 7 jours → le client repart tout seul
async function review(prospectId, userId = null, today = ymd()) {
  await syncPaused(prospectId);
  const p = await one('SELECT suspended_at FROM prospects WHERE id=?', [prospectId]);
  if (!p?.suspended_at || (await overdue(prospectId, today)).length) return false;
  return release(prospectId, userId, { why: 'plus de retard de paiement', today });
}

// Refuse une action de production sur un client suspendu ou un contrat annulé
async function assertActive(prospectId, dossierId = null) {
  const p = await one('SELECT name, suspended_at FROM prospects WHERE id=?', [prospectId]);
  if (p?.suspended_at) throw new HttpError(409, `${p.name} est suspendu pour retard de paiement : réactivez-le d’abord dans son dossier`);
  if (dossierId && (await one("SELECT id FROM dossiers WHERE id=? AND status='annule'", [dossierId]))) throw new HttpError(409, 'Ce contrat est annulé : rétablissez-le d’abord dans son dossier');
}

module.exports = { LIMIT_DAYS, addDays, overdue, syncPaused, suspendLate, release, review, assertActive };
