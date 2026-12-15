// Suivi de l'équipe communication, au jour le jour :
// - chacun déplace ses tâches d'un jour à l'autre en disant pourquoi ;
// - chacun note son avancement, ses échanges avec le client et son rapport du jour ;
// - le responsable communication (et la direction, le responsable technique) voit tout, par personne et par client.
const router = require('express').Router();
const { q, one } = require('../db');
const { allow, PRODUCTION, CC_STANDBY } = require('../auth');
const { notify, notifyRole, ymd, wrap, HttpError } = require('../util');
const { assertActive } = require('../suspension');

const MANAGERS = ['admin', 'responsable_communication', 'responsable_technique'];
const TEAM = [...PRODUCTION, 'charge_clientele'];
// Personnes suivies (rapport du jour attendu) : sans le poste en veille
const FOLLOWED = CC_STANDBY ? PRODUCTION : TEAM;
// Ces rôles suivent le client entier : ils voient et déplacent toutes ses tâches
const FOLLOWERS = ['community_manager', 'charge_clientele'];
const CHANNELS = { appel: 'Appel', whatsapp: 'WhatsApp', email: 'E-mail', reunion: 'Réunion', autre: 'Autre' };
const KINDS = { avancement: 'Avancement', echange: 'Échange client', journee: 'Rapport du jour', deplacement: 'Tâche déplacée', calendrier: 'Calendrier modifié' };
const OPEN = ['a_faire', 'en_cours', 'modification_demandee'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const fr = (d) => String(d).slice(0, 10).split('-').reverse().join('/');
const isManager = (u) => MANAGERS.includes(u.role);
const team = allow(...TEAM, 'responsable_communication', 'responsable_technique');

const follows = async (userId, prospectId) => !!(await one('SELECT 1 AS ok FROM client_assignments WHERE prospect_id=? AND user_id=? LIMIT 1', [prospectId, userId]));
async function canTouch(user, t) {
  return isManager(user) || t.assigned_to === user.id || (FOLLOWERS.includes(user.role) && (await follows(user.id, t.prospect_id)));
}

async function addReport({ userId, prospectId = null, taskId = null, kind, channel = null, progress = null, from = null, to = null, note }) {
  const r = await q('INSERT INTO team_reports (user_id, prospect_id, task_id, kind, channel, progress, from_date, to_date, note) VALUES (?,?,?,?,?,?,?,?,?)',
    [userId, prospectId, taskId, kind, channel, progress, from, to, String(note).slice(0, 1000)]);
  return r.insertId;
}

function period(query) {
  const from = DAY.test(query.from || '') ? query.from : ymd();
  const to = DAY.test(query.to || '') ? query.to : from;
  if (to < from) throw new HttpError(400, 'Période invalide');
  return [from, to];
}

// ───────── Semaine : les tâches jour par jour, plus celles en retard ─────────
router.get('/week', team, wrap(async (req, res) => {
  const [from, to] = period(req.query);
  const u = req.user;
  const where = ['t.paused=0', '((t.due_date BETWEEN ? AND ?) OR (t.due_date < CURDATE() AND t.status IN (?)))'];
  const params = [from, to, OPEN];
  if (!isManager(u)) {
    if (FOLLOWERS.includes(u.role)) {
      where.push('(t.assigned_to=? OR EXISTS (SELECT 1 FROM client_assignments ca WHERE ca.prospect_id=t.prospect_id AND ca.user_id=?))'); params.push(u.id, u.id);
    } else { where.push('t.assigned_to=?'); params.push(u.id); }
  }
  if (Number(req.query.user_id)) { where.push('t.assigned_to=?'); params.push(Number(req.query.user_id)); }
  if (Number(req.query.prospect_id)) { where.push('t.prospect_id=?'); params.push(Number(req.query.prospect_id)); }
  res.json(await q(
    `SELECT t.id, t.theme, t.type, t.status, t.progress, t.due_date, t.assigned_to, t.prospect_id, p.name AS client_name, u.name AS assigned_name,
       (t.due_date < CURDATE() AND t.status IN (?)) AS late, i.publish_date,
       (SELECT COUNT(*) FROM team_reports r WHERE r.task_id=t.id AND r.kind='deplacement') AS moves
     FROM tasks t JOIN prospects p ON p.id=t.prospect_id JOIN users u ON u.id=t.assigned_to LEFT JOIN editorial_items i ON i.task_id=t.id
     WHERE ${where.join(' AND ')} ORDER BY t.due_date, t.priority, t.id LIMIT 1000`, [OPEN, ...params]));
}));

// Déplacer une ou plusieurs tâches vers un autre jour : la raison est obligatoire et part dans le suivi
router.post('/move', team, wrap(async (req, res) => {
  const ids = [].concat(req.body?.task_ids || []).map(Number).filter(Boolean).slice(0, 100);
  const to = String(req.body?.to_date || '');
  const reason = String(req.body?.reason || '').trim().slice(0, 450);
  if (!ids.length) throw new HttpError(400, 'Choisissez au moins une tâche');
  if (!DAY.test(to) || to < ymd()) throw new HttpError(400, 'Choisissez aujourd’hui ou un jour à venir');
  if (reason.length < 3) throw new HttpError(400, 'Indiquez pourquoi la tâche change de jour');
  const rows = await q('SELECT t.*, p.name AS client_name, i.id AS item_id, i.publish_date, c.month FROM tasks t JOIN prospects p ON p.id=t.prospect_id LEFT JOIN editorial_items i ON i.task_id=t.id LEFT JOIN editorial_calendars c ON c.id=i.calendar_id WHERE t.id IN (?)', [ids]);
  // Tout est vérifié avant le premier changement
  for (const t of rows) {
    if (!(await canTouch(req.user, t))) throw new HttpError(403, `« ${t.theme || t.client_name} » n’est pas une de vos tâches`);
    if (t.paused) await assertActive(t.prospect_id, t.dossier_id);
    if (!OPEN.includes(t.status)) throw new HttpError(400, `« ${t.theme || t.client_name} » est déjà rendue : elle ne se déplace plus`);
  }
  const moved = rows.filter((t) => String(t.due_date).slice(0, 10) !== to);
  const after = [];
  for (const t of moved) {
    const from = String(t.due_date).slice(0, 10);
    await q('UPDATE tasks SET due_date=? WHERE id=?', [to, t.id]);
    // Le contenu change aussi de semaine dans le calendrier éditorial
    if (t.item_id && to.startsWith(t.month)) await q('UPDATE editorial_items SET week=? WHERE id=?', [Math.min(4, Math.floor((Number(to.slice(8)) - 1) / 7) + 1), t.item_id]);
    if (t.publish_date && to > t.publish_date) after.push(t.theme || t.client_name);
    await q("INSERT INTO task_history (task_id, user_id, action, status, note) VALUES (?,?, 'deplacement', ?, ?)", [t.id, req.user.id, t.status, `${fr(from)} → ${fr(to)} : ${reason}`]);
    await addReport({ userId: req.user.id, prospectId: t.prospect_id, taskId: t.id, kind: 'deplacement', from, to, note: reason });
  }
  if (moved.length) {
    const me = await one('SELECT name FROM users WHERE id=?', [req.user.id]);
    const what = moved.length === 1 ? `« ${moved[0].theme || moved[0].client_name} »` : `${moved.length} tâches`;
    if (!isManager(req.user)) await notifyRole('responsable_communication', `${me?.name} déplace ${what} au ${fr(to)} : ${reason}`, '/dashboard/suivi');
    const others = [...new Set(moved.map((t) => t.assigned_to))].filter((id) => id !== req.user.id);
    for (const id of others) await notify(id, `${what} : nouvelle date le ${fr(to)} (${reason}).`, '/dashboard/suivi');
  }
  res.json({ ok: true, moved: moved.length, after_publication: after });
}));

// ───────── Avancement, échange client, rapport du jour ─────────
router.post('/', team, wrap(async (req, res) => {
  const b = req.body || {};
  const kind = ['avancement', 'echange', 'journee'].includes(b.kind) ? b.kind : null;
  if (!kind) throw new HttpError(400, 'Type de rapport invalide');
  const note = String(b.note || '').trim();
  let prospectId = Number(b.prospect_id) || null;
  const taskId = kind !== 'journee' && Number(b.task_id) ? Number(b.task_id) : null;
  if (taskId) {
    const t = await one('SELECT * FROM tasks WHERE id=?', [taskId]);
    if (!t) throw new HttpError(404, 'Tâche introuvable');
    if (!(await canTouch(req.user, t))) throw new HttpError(403, 'Cette tâche ne vous est pas confiée');
    if (kind === 'avancement' && t.paused) await assertActive(t.prospect_id, t.dossier_id);
    prospectId = t.prospect_id;
  } else if (prospectId && !isManager(req.user) && !(await follows(req.user.id, prospectId))) throw new HttpError(403, 'Vous ne suivez pas ce client');
  if (kind === 'echange' && !prospectId) throw new HttpError(400, 'Choisissez le client');
  if (kind === 'avancement' && !taskId) throw new HttpError(400, 'Choisissez la tâche');
  if (!note) throw new HttpError(400, kind === 'echange' ? 'Résumez l’échange avec le client' : 'Écrivez quelques mots');
  const progress = kind === 'avancement' && b.progress !== undefined && b.progress !== '' ? Math.min(100, Math.max(0, parseInt(b.progress, 10) || 0)) : null;
  const channel = kind === 'echange' ? (CHANNELS[b.channel] ? b.channel : 'autre') : null;
  if (progress !== null) await q('UPDATE tasks SET progress=? WHERE id=?', [progress, taskId]);
  const id = await addReport({ userId: req.user.id, prospectId, taskId, kind, channel, progress, note });
  res.json({ ok: true, id });
}));

router.delete('/:id(\\d+)', team, wrap(async (req, res) => {
  const r = await one('SELECT *, DATE(created_at)=CURDATE() AS today FROM team_reports WHERE id=?', [req.params.id]);
  if (!r) throw new HttpError(404, 'Rapport introuvable');
  // Chacun corrige ses propres saisies du jour ; les déplacements et modifications de calendrier restent toujours
  if (r.user_id !== req.user.id || !r.today || !['avancement', 'echange', 'journee'].includes(r.kind)) throw new HttpError(403, 'Seul votre rapport du jour peut être retiré');
  await q('DELETE FROM team_reports WHERE id=?', [r.id]);
  res.json({ ok: true });
}));

// ───────── Rapports : saisies de l'équipe et actions enregistrées par le CRM ─────────
const AUTO = { creation: 'Conception rendue', modification: 'Modification rendue', publication: 'Contenu publié', validation_client: 'Contenu validé', refus_client: 'Modification demandée par le client', refus_cm: 'Modification demandée', refus_cc: 'Modification demandée', refus_com: 'Modification demandée', refus_technique: 'Refus technique' };
async function feed(user, query) {
  const [from, to] = period(query);
  const person = isManager(user) ? Number(query.user_id) || null : null;
  const prospect = Number(query.prospect_id) || null;
  const task = Number(query.task_id) || null;
  // Hors responsables : ses propres rapports ; sur un client ou une tâche suivis, ceux de toute l'équipe
  let own = !isManager(user);
  if (own && task) { const t = await one('SELECT * FROM tasks WHERE id=?', [task]); own = !(t && (await canTouch(user, t))); }
  else if (own && prospect) own = !(await follows(user.id, prospect));
  const build = (alias, pcol) => {
    const w = [`${alias}.created_at >= ? AND ${alias}.created_at < ? + INTERVAL 1 DAY`];
    const p = [from, to];
    if (own) { w.push(`${alias}.user_id=?`); p.push(user.id); }
    if (person) { w.push(`${alias}.user_id=?`); p.push(person); }
    if (prospect) { w.push(`${pcol}=?`); p.push(prospect); }
    if (task) { w.push(`${alias}.task_id=?`); p.push(task); }
    return [w.join(' AND '), p];
  };
  const [w1, p1] = build('r', 'r.prospect_id');
  const manual = await q(
    `SELECT r.*, u.name AS user_name, p.name AS client_name, t.theme, (r.user_id=? AND DATE(r.created_at)=CURDATE() AND r.kind IN ('avancement','echange','journee')) AS removable
     FROM team_reports r LEFT JOIN users u ON u.id=r.user_id LEFT JOIN prospects p ON p.id=r.prospect_id LEFT JOIN tasks t ON t.id=r.task_id
     WHERE ${w1} ORDER BY r.created_at DESC, r.id DESC LIMIT 1000`, [user.id, ...p1]);
  const [w2, p2] = build('h', 't.prospect_id');
  const auto = await q(
    `SELECT h.id, h.user_id, h.task_id, h.action, h.note, h.created_at, u.name AS user_name, p.name AS client_name, t.prospect_id, t.theme
     FROM task_history h JOIN tasks t ON t.id=h.task_id JOIN prospects p ON p.id=t.prospect_id LEFT JOIN users u ON u.id=h.user_id
     WHERE h.action IN (?) AND ${w2} ORDER BY h.created_at DESC, h.id DESC LIMIT 1000`, [Object.keys(AUTO), ...p2]);
  const rows = [...manual.map((r) => ({ ...r, key: `r${r.id}`, label: KINDS[r.kind] || r.kind, channel_label: CHANNELS[r.channel] || null })),
    ...auto.map((h) => ({ ...h, key: `h${h.id}`, kind: 'auto', label: AUTO[h.action] }))]
    .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
  return query.kind ? rows.filter((r) => r.kind === query.kind) : rows;
}

router.get('/', team, wrap(async (req, res) => { res.json((await feed(req.user, req.query)).slice(0, 500)); }));

// Synthèse par personne : où en est chacun, et qui n'a pas encore fait son rapport du jour
router.get('/summary', allow('responsable_communication', 'responsable_technique'), wrap(async (req, res) => {
  const [from, to] = period(req.query);
  const people = await q(`SELECT id, name, role, extra_roles FROM users WHERE active=1 AND (role IN (?) OR ${FOLLOWED.map(() => 'FIND_IN_SET(?, extra_roles)').join(' OR ')}) ORDER BY name`, [FOLLOWED, ...FOLLOWED]);
  const by = async (sql, params) => Object.fromEntries((await q(sql, params)).map((r) => [r.uid, r]));
  const tasks = await by(
    `SELECT assigned_to uid, SUM(paused=0 AND due_date BETWEEN ? AND ?) planned, SUM(paused=0 AND due_date BETWEEN ? AND ? AND status NOT IN (?)) done,
       SUM(paused=0 AND due_date<CURDATE() AND status IN (?)) late, SUM(paused=0 AND status='en_cours') doing FROM tasks GROUP BY assigned_to`, [from, to, from, to, OPEN, OPEN]);
  const reps = await by(
    `SELECT user_id uid, SUM(kind='deplacement') moves, SUM(kind='echange') exchanges, SUM(kind='avancement') progress_notes, SUM(kind='journee') days, MAX(created_at) last_at
     FROM team_reports WHERE user_id IS NOT NULL AND created_at >= ? AND created_at < ? + INTERVAL 1 DAY GROUP BY user_id`, [from, to]);
  const today = await by("SELECT user_id uid, COUNT(*) n FROM team_reports WHERE user_id IS NOT NULL AND kind='journee' AND created_at >= CURDATE() GROUP BY user_id", []);
  const n = (v) => Number(v || 0);
  res.json(people.map((p) => {
    const t = tasks[p.id] || {}; const r = reps[p.id] || {};
    return { id: p.id, name: p.name, role: p.role, planned: n(t.planned), done: n(t.done), late: n(t.late), doing: n(t.doing), moves: n(r.moves), exchanges: n(r.exchanges), progress_notes: n(r.progress_notes), days: n(r.days), last_at: r.last_at || null, reported_today: !!today[p.id] };
  }));
}));

// Export des rapports (CSV lisible par Excel). Une cellule commençant par = + - @ est neutralisée.
const cell = (v) => { let s = v == null ? '' : String(v); if (/^[=+\-@]/.test(s)) s = `'${s}`; return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
router.get('/export', allow('responsable_communication', 'responsable_technique'), wrap(async (req, res) => {
  const rows = await feed(req.user, req.query);
  const head = ['Date', 'Heure', 'Collaborateur', 'Client', 'Tâche', 'Type', 'Canal', 'Avancement', 'Ancienne date', 'Nouvelle date', 'Détail'];
  const lines = [head, ...rows.map((r) => [fr(r.created_at), String(r.created_at).slice(11, 16), r.user_name, r.client_name, r.theme, r.label, r.channel_label, r.progress != null ? `${r.progress} %` : '', r.from_date ? fr(r.from_date) : '', r.to_date ? fr(r.to_date) : '', r.note])];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="rapports-equipe.csv"');
  res.send(`﻿${lines.map((l) => l.map(cell).join(';')).join('\r\n')}`);
}));

module.exports = router;
module.exports.addReport = addReport;
