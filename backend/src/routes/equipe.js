// Équipe communication : discussion interne (toute l'équipe, ou deux personnes) et avis sur l'utilisation du CRM.
// Une discussion à deux n'est lisible que par ses deux participants, Direction comprise.
const router = require('express').Router();
const { q, one } = require('../db');
const { rolesOf } = require('../auth');
const { notify, notifyRole, wrap, HttpError } = require('../util');

const TEAM = ['admin', 'responsable_communication', 'responsable_technique', 'charge_clientele', 'graphiste', 'community_manager', 'photographe', 'media_buyer', 'developpeur'];
const LEADS = ['admin', 'responsable_communication'];
const inTeam = (u) => !!u && u.role !== 'client' && rolesOf(u).some((r) => TEAM.includes(r));

// Le compte est relu à chaque appel : un compte désactivé ou changé de poste perd l'accès tout de suite
const member = wrap(async (req, res, next) => {
  const u = await one('SELECT id, name, role, extra_roles FROM users WHERE id=? AND active=1', [req.user.id]);
  if (!inTeam(u)) throw new HttpError(403, 'Espace réservé à l’équipe communication');
  req.member = u;
  next();
});
const lead = (u) => rolesOf(u).some((r) => LEADS.includes(r));

// ───────── Discussion ─────────
const dm = (a, b) => `dm:${Math.min(a, b)}-${Math.max(a, b)}`;
// Discussions de la personne : les adresses sont construites avec son numéro, jamais avec ce qu'elle envoie
const mineSql = "(m.conv='equipe' OR m.conv LIKE ? OR m.conv LIKE ?)";
const mine = (id) => [`dm:${id}-%`, `dm:%-${id}`];
const unreadSql = `FROM chat_messages m LEFT JOIN chat_reads r ON r.user_id=? AND r.conv=m.conv
  WHERE ${mineSql} AND m.deleted_at IS NULL AND NOT (m.user_id <=> ?) AND m.id > COALESCE(r.last_id, 0)
    AND m.created_at >= (SELECT created_at FROM users WHERE id=?)`;
const unreadParams = (id) => [id, ...mine(id), id, id];

// conv demandée → l'autre personne (discussion à deux) ou null (toute l'équipe)
async function openConv(req) {
  const conv = String(req.params.conv);
  if (conv === 'equipe') return { conv, other: null };
  const m = conv.match(/^dm:(\d+)-(\d+)$/);
  const ids = m ? [Number(m[1]), Number(m[2])] : [];
  const me = req.member.id;
  if (!ids.includes(me) || ids[0] === ids[1] || conv !== dm(...ids)) throw new HttpError(404, 'Discussion introuvable');
  const other = await one('SELECT id, name, role, extra_roles, active FROM users WHERE id=?', [ids.find((i) => i !== me)]);
  if (!other || other.role === 'client') throw new HttpError(404, 'Discussion introuvable');
  return { conv, other };
}

router.get('/chat/unread', wrap(async (req, res) => {
  const u = await one('SELECT id, role, extra_roles FROM users WHERE id=? AND active=1', [req.user.id]);
  if (!inTeam(u)) return res.json({ n: 0 });
  res.json({ n: Number((await one(`SELECT COUNT(*) AS n ${unreadSql}`, unreadParams(u.id))).n) });
}));

router.get('/chat', member, wrap(async (req, res) => {
  const me = req.member.id;
  const last = await q(
    `SELECT m.conv, m.body, m.deleted_at, m.created_at, m.id, m.user_id, u.name FROM chat_messages m LEFT JOIN users u ON u.id=m.user_id
     WHERE m.id IN (SELECT MAX(m.id) FROM chat_messages m WHERE ${mineSql} GROUP BY m.conv)`, mine(me));
  const unread = Object.fromEntries((await q(`SELECT m.conv, COUNT(*) AS n ${unreadSql} GROUP BY m.conv`, unreadParams(me))).map((r) => [r.conv, Number(r.n)]));
  const users = await q("SELECT id, name, role, extra_roles, active FROM users WHERE role<>'client' AND id<>?", [me]);
  const row = (conv, name, extra) => {
    const l = last.find((x) => x.conv === conv);
    return { conv, name, ...extra, unread: unread[conv] || 0,
      last: l ? { id: l.id, text: l.deleted_at ? 'Message supprimé' : l.body.slice(0, 90), at: l.created_at, by: l.user_id === me ? 'Vous' : l.name || 'Ancien membre' } : null };
  };
  const people = users.map((u) => ({ u, conv: dm(me, u.id) }))
    // Une personne partie reste visible si une discussion existe avec elle
    .filter(({ u, conv }) => (u.active && inTeam(u)) || last.some((x) => x.conv === conv))
    .map(({ u, conv }) => row(conv, u.name, { role: u.role, open: !!u.active && inTeam(u) }))
    .sort((a, b) => (b.last?.id || 0) - (a.last?.id || 0) || a.name.localeCompare(b.name, 'fr'));
  res.json([row('equipe', 'Toute l’équipe', { role: null, open: true }), ...people]);
}));

// Les 60 derniers messages, ou les 60 précédents (before)
router.get('/chat/:conv', member, wrap(async (req, res) => {
  const { conv } = await openConv(req);
  const before = parseInt(req.query.before, 10) || 0;
  const rows = await q(
    `SELECT m.id, m.user_id, IF(m.deleted_at IS NULL, m.body, NULL) AS body, m.created_at, u.name, u.role
     FROM chat_messages m LEFT JOIN users u ON u.id=m.user_id WHERE m.conv=? ${before ? 'AND m.id<?' : ''} ORDER BY m.id DESC LIMIT 61`, before ? [conv, before] : [conv]);
  res.json({ more: rows.length > 60, messages: rows.slice(0, 60).reverse().map(({ user_id, ...m }) => ({ ...m, name: m.name || 'Ancien membre', mine: user_id === req.member.id })) });
}));

router.post('/chat/:conv', member, wrap(async (req, res) => {
  const { conv, other } = await openConv(req);
  if (other && !(other.active && inTeam(other))) throw new HttpError(400, `${other.name} n’est plus dans l’équipe communication`);
  const body = String(req.body?.body || '').replace(/\r\n?/g, '\n').trim();
  if (!body) throw new HttpError(400, 'Écrivez un message');
  if (body.length > 3000) throw new HttpError(400, 'Message trop long : 3 000 caractères maximum');
  const r = await q('INSERT INTO chat_messages (conv, user_id, body) VALUES (?,?,?)', [conv, req.member.id, body]);
  res.json({ ok: true, id: r.insertId });
}));

router.post('/chat/:conv/read', member, wrap(async (req, res) => {
  const { conv } = await openConv(req);
  const max = (await one('SELECT COALESCE(MAX(id), 0) AS id FROM chat_messages WHERE conv=?', [conv])).id;
  const id = Math.min(max, Math.max(0, parseInt(req.body?.last_id, 10) || 0));
  await q('INSERT INTO chat_reads (user_id, conv, last_id) VALUES (?,?,?) ON DUPLICATE KEY UPDATE last_id=GREATEST(last_id, VALUES(last_id))', [req.member.id, conv, id]);
  res.json({ ok: true });
}));

// Chacun peut supprimer ses propres messages : le texte est réellement effacé
router.delete('/chat/message/:id', member, wrap(async (req, res) => {
  const r = await q("UPDATE chat_messages SET body='', deleted_at=NOW() WHERE id=? AND user_id=? AND deleted_at IS NULL", [req.params.id, req.member.id]);
  if (!r.affectedRows) throw new HttpError(404, 'Message introuvable');
  res.json({ ok: true });
}));

// ───────── Avis sur le CRM ─────────
const KINDS = { probleme: 'Problème', difficulte: 'Difficulté', idee: 'Idée', positif: 'Point positif' };
const STATUS = { nouveau: 'nouveau', en_cours: 'en cours', fait: 'fait', non_retenu: 'non retenu' };

router.get('/feedback', member, wrap(async (req, res) => {
  const all = lead(req.member);
  const rows = await q(
    `SELECT f.*, u.name AS user_name, u.role AS user_role, r.name AS replied_name FROM crm_feedback f
     LEFT JOIN users u ON u.id=f.user_id LEFT JOIN users r ON r.id=f.replied_by
     ${all ? '' : 'WHERE f.user_id=?'} ORDER BY f.created_at DESC, f.id DESC LIMIT 500`, all ? [] : [req.member.id]);
  res.json({ lead: all, rows: rows.map((r) => ({ ...r, mine: r.user_id === req.member.id })) });
}));

router.post('/feedback', member, wrap(async (req, res) => {
  const b = req.body || {};
  if (!Object.hasOwn(KINDS, b.kind)) throw new HttpError(400, 'Choisissez le type d’avis');
  const body = String(b.body || '').trim();
  if (body.length < 5) throw new HttpError(400, 'Expliquez votre avis en quelques mots');
  if (body.length > 3000) throw new HttpError(400, 'Avis trop long : 3 000 caractères maximum');
  const rating = [1, 2, 3, 4, 5].includes(Number(b.rating)) ? Number(b.rating) : null;
  const page = String(b.page || '').trim().slice(0, 80) || null;
  await q('INSERT INTO crm_feedback (user_id, kind, page, rating, body) VALUES (?,?,?,?,?)', [req.member.id, b.kind, page, rating, body]);
  if (!lead(req.member)) await notifyRole(LEADS, `Avis sur le CRM de ${req.member.name} : ${KINDS[b.kind].toLowerCase()}${page ? ` (${page})` : ''}.`, '/dashboard/avis');
  res.json({ ok: true });
}));

router.put('/feedback/:id', member, wrap(async (req, res) => {
  if (!lead(req.member)) throw new HttpError(403, 'Seules la responsable communication et la Direction répondent aux avis');
  const f = await one('SELECT * FROM crm_feedback WHERE id=?', [req.params.id]);
  if (!f) throw new HttpError(404, 'Avis introuvable');
  const status = Object.hasOwn(STATUS, req.body?.status) ? req.body.status : f.status;
  const reply = req.body?.reply === undefined ? f.reply : String(req.body.reply || '').trim().slice(0, 1000) || null;
  if (status === f.status && reply === f.reply) return res.json({ ok: true });
  await q('UPDATE crm_feedback SET status=?, reply=?, replied_by=?, replied_at=NOW() WHERE id=?', [status, reply, req.member.id, f.id]);
  if (f.user_id && f.user_id !== req.member.id) {
    await notify(f.user_id, `Votre avis sur le CRM : ${STATUS[status]}${reply && reply !== f.reply ? `. Réponse de ${req.member.name} : ${reply}` : '.'}`, '/dashboard/avis');
  }
  res.json({ ok: true });
}));

module.exports = router;
