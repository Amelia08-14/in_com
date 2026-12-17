// Documents du client déposés directement dans le CRM (remplace les liens Drive, souvent refusés faute d'accès) :
// contrat signé, charte graphique, logos, photos et autres documents.
// Qui dépose : le client depuis son espace, et toute l'équipe qui travaille sur le client (commercial, responsables,
// chargé de clientèle, graphiste, community manager…). Plus besoin de passer par un seul compte.
const router = require('express').Router();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { q, one } = require('../db');
const { COMMERCIAL } = require('../auth');
const { notify, wrap, HttpError } = require('../util');
const { ADMIN_DOCS, adminDocsState } = require('../flow');

const DIR = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '../../uploads'));
// Un lien (Drive, WeTransfer, Instagram…) est une ligne de client_files : ce type, et l'adresse à la place du fichier
const LINK = 'text/uri-list';
const CATEGORIES = ['contrat', 'administratif', 'charte', 'logo', 'photo', 'document'];
// Rôles qui voient tous les clients (et donc tous leurs documents)
const ALL = ['admin', 'responsable_communication', 'responsable_commercial', 'responsable_technique', 'recouvrement', ...COMMERCIAL];
// Affichés directement dans le navigateur ; tout le reste est téléchargé
const INLINE = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf'];

async function canAccess(user, prospectId) {
  if (!prospectId) return false;
  if (user.role === 'client') return !!(await one('SELECT id FROM prospects WHERE id=? AND client_user_id=?', [prospectId, user.id]));
  if (ALL.includes(user.role)) return true;
  return !!(await one(
    `SELECT 1 AS ok FROM client_assignments WHERE prospect_id=? AND user_id=?
     UNION SELECT 1 FROM dossiers WHERE prospect_id=? AND (cc_id=? OR signed_by=?) LIMIT 1`,
    [prospectId, user.id, prospectId, user.id, user.id]));
}

const safeName = (n) => String(n || 'document').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().slice(0, 200) || 'document';

// Dépôt : le fichier brut dans le corps (application/octet-stream), nom et catégorie dans l'adresse.
// Sans client (prospect_id absent) : déposé pendant une signature, rattaché au dossier à l'enregistrement.
router.post('/', wrap(async (req, res) => {
  const body = req.body;
  if (!Buffer.isBuffer(body) || !body.length) throw new HttpError(400, 'Fichier vide ou trop volumineux (25 Mo maximum)');
  let prospectId = req.query.prospect_id ? Number(req.query.prospect_id) : null;
  // Le client dépose dans sa propre fiche, sans avoir à la désigner
  if (!prospectId && req.user.role === 'client') prospectId = (await one('SELECT id FROM prospects WHERE client_user_id=? ORDER BY id LIMIT 1', [req.user.id]))?.id || null;
  if (prospectId) {
    if (!(await canAccess(req.user, prospectId))) throw new HttpError(403, 'Vous ne suivez pas ce client');
  } else if (!ALL.includes(req.user.role)) {
    throw new HttpError(400, 'Client manquant');
  }
  let dossierId = req.query.dossier_id ? Number(req.query.dossier_id) : null;
  if (dossierId && !(await one('SELECT id FROM dossiers WHERE id=? AND prospect_id=?', [dossierId, prospectId]))) dossierId = null;
  const category = CATEGORIES.includes(req.query.category) ? req.query.category : 'document';
  // Pièce du dossier administratif : son type précis (registre de commerce, NIF…)
  const docType = category === 'administratif' && ADMIN_DOCS[req.query.doc_type] ? req.query.doc_type : (category === 'administratif' ? 'autre' : null);
  const name = safeName(req.query.name);
  const ext = path.extname(name).toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 8);
  const now = new Date();
  const rel = path.join(String(now.getFullYear()), String(now.getMonth() + 1).padStart(2, '0'), `${crypto.randomBytes(16).toString('hex')}${ext}`);
  fs.mkdirSync(path.dirname(path.join(DIR, rel)), { recursive: true });
  fs.writeFileSync(path.join(DIR, rel), body);
  const type = String(req.query.type || '').slice(0, 120);
  const mime = type && type !== LINK ? type : 'application/octet-stream';
  const r = await q('INSERT INTO client_files (prospect_id, dossier_id, category, doc_type, name, mime, size, path, uploaded_by) VALUES (?,?,?,?,?,?,?,?,?)',
    [prospectId, dossierId, category, docType, name, mime, body.length, rel, req.user.id]);

  // Le client a déposé des documents : son équipe est prévenue
  if (prospectId && req.user.role === 'client') {
    const team = await q('SELECT DISTINCT user_id FROM client_assignments WHERE prospect_id=?', [prospectId]);
    const p = await one('SELECT name FROM prospects WHERE id=?', [prospectId]);
    const what = docType ? `une pièce administrative (${ADMIN_DOCS[docType]})` : `un document (${category})`;
    await notify(team.map((t) => t.user_id), `${p?.name} a déposé ${what} : ${name}`, '/dashboard/clients');
    // Pièces administratives : le responsable communication suit les dossiers complets
    if (docType) {
      const st = await adminDocsState(prospectId);
      if (!st.missing.length) {
        const { notifyRole } = require('../util');
        await notifyRole('responsable_communication', `Dossier administratif complet pour ${p?.name}.`, '/dashboard/dossiers');
      }
    }
  }
  res.json({ id: r.insertId, name, category, doc_type: docType, size: body.length, mime });
}));

// Lien déposé par le client ou par l'équipe : dossier Drive (vidéos, fichiers lourds), page ou publication Instagram…
const linkName = (host) => (/(^|\.)(drive|docs)\.google\.com$/.test(host) ? 'Dossier Google Drive' : /(^|\.)instagram\.com$/.test(host) ? 'Lien Instagram'
  : /(^|\.)(facebook\.com|fb\.watch)$/.test(host) ? 'Lien Facebook' : /(^|\.)(wetransfer\.com|we\.tl)$/.test(host) ? 'Envoi WeTransfer' : `Lien ${host.replace(/^www\./, '')}`);
router.post('/links', wrap(async (req, res) => {
  let prospectId = Number(req.body?.prospect_id) || null;
  if (req.user.role === 'client') prospectId = (await one('SELECT id FROM prospects WHERE client_user_id=? ORDER BY id LIMIT 1', [req.user.id]))?.id || null;
  if (!prospectId) throw new HttpError(400, 'Client manquant');
  if (!(await canAccess(req.user, prospectId))) throw new HttpError(403, 'Vous ne suivez pas ce client');
  let raw = String(req.body?.url || '').trim();
  if (raw && !/^[a-z][a-z0-9+.-]*:/i.test(raw)) raw = `https://${raw}`;
  let u = null;
  try { u = new URL(raw); } catch { /* adresse illisible : refusée ci-dessous */ }
  if (!u || !['http:', 'https:'].includes(u.protocol) || !/\.[a-z]{2,}$/i.test(u.hostname) || u.username) throw new HttpError(400, 'Collez un lien complet, par exemple https://drive.google.com/…');
  if (u.href.length > 255) throw new HttpError(400, 'Ce lien est trop long : copiez le lien de partage court');
  if (await one('SELECT id FROM client_files WHERE prospect_id=? AND mime=? AND path=?', [prospectId, LINK, u.href])) throw new HttpError(409, 'Ce lien est déjà dans vos documents');
  const name = String(req.body?.name || '').trim().slice(0, 120) || linkName(u.hostname.toLowerCase());
  const r = await q("INSERT INTO client_files (prospect_id, category, name, mime, size, path, uploaded_by) VALUES (?, 'lien', ?, ?, 0, ?, ?)", [prospectId, name, LINK, u.href, req.user.id]);
  if (req.user.role === 'client') {
    const team = await q('SELECT DISTINCT user_id FROM client_assignments WHERE prospect_id=?', [prospectId]);
    const p = await one('SELECT name FROM prospects WHERE id=?', [prospectId]);
    await notify(team.map((t) => t.user_id), `${p?.name} a ajouté un lien : ${name}`, '/dashboard/clients');
  }
  res.json({ id: r.insertId, name, url: u.href });
}));

router.get('/', wrap(async (req, res) => {
  let prospectId = Number(req.query.prospect_id) || null;
  // Le client voit ses propres documents sans connaître l'identifiant de sa fiche
  if (!prospectId && req.user.role === 'client') prospectId = (await one('SELECT id FROM prospects WHERE client_user_id=? ORDER BY id LIMIT 1', [req.user.id]))?.id;
  if (!prospectId) return res.json([]);
  if (!(await canAccess(req.user, prospectId))) throw new HttpError(403, 'Vous ne suivez pas ce client');
  res.json(await q(
    `SELECT f.id, f.category, f.doc_type, f.name, f.mime, f.size, IF(f.mime='text/uri-list', f.path, NULL) AS url, f.dossier_id, f.created_at, u.name AS uploaded_by_name, u.role AS uploaded_by_role, f.uploaded_by
     FROM client_files f LEFT JOIN users u ON u.id=f.uploaded_by WHERE f.prospect_id=? ORDER BY FIELD(f.category,'contrat','administratif','charte','logo','photo','document','lien'), f.created_at DESC`, [prospectId]));
}));

// Dossier administratif : pièces attendues (selon entreprise ou particulier), déposées et manquantes
router.get('/admin', wrap(async (req, res) => {
  let prospectId = Number(req.query.prospect_id) || null;
  if (!prospectId && req.user.role === 'client') prospectId = (await one('SELECT id FROM prospects WHERE client_user_id=? ORDER BY id LIMIT 1', [req.user.id]))?.id;
  if (!prospectId) return res.json(null);
  if (!(await canAccess(req.user, prospectId))) throw new HttpError(403, 'Vous ne suivez pas ce client');
  const signed = await one('SELECT id FROM dossiers WHERE prospect_id=? LIMIT 1', [prospectId]);
  res.json({ ...(await adminDocsState(prospectId)), signed: !!signed, labels: ADMIN_DOCS });
}));

// Fichiers d'avant les documents du CRM : liens donnés à la signature ou au reporting, dossier Drive partagé,
// et conceptions envoyées au client (dernière version de chaque tâche). Rien n'est perdu au passage au nouvel espace.
router.get('/history', wrap(async (req, res) => {
  let prospectId = Number(req.query.prospect_id) || null;
  const isClient = req.user.role === 'client';
  if (!prospectId && isClient) prospectId = (await one('SELECT id FROM prospects WHERE client_user_id=? ORDER BY id LIMIT 1', [req.user.id]))?.id;
  if (!prospectId) return res.json({ links: [], deliverables: [] });
  if (!(await canAccess(req.user, prospectId))) throw new HttpError(403, 'Vous ne suivez pas ce client');
  const p = await one('SELECT documents_url, drive_url, updated_at FROM prospects WHERE id=?', [prospectId]);
  const links = [];
  const seen = new Set();
  const add = (url, label, date = null, who = null, kind = null, reportId = null) => {
    const u = String(url || '').trim();
    if (!/^https?:\/\//i.test(u) || seen.has(u)) return;
    seen.add(u);
    links.push({ url: u, label, date, who, kind, report_id: reportId });
  };
  if (!isClient) add(p?.documents_url, 'Documents donnés à la signature', null, null, 'documents');
  add(p?.drive_url, 'Dossier Drive partagé avec le client', null, null, 'drive');
  if (!isClient) {
    const reps = await q(
      `SELECT r.id, r.documents_url, r.created_at, u.name FROM reports r LEFT JOIN users u ON u.id=r.user_id
       WHERE r.prospect_id=? AND r.documents_url IS NOT NULL AND r.documents_url<>'' ORDER BY r.created_at DESC LIMIT 50`, [prospectId]);
    for (const r of reps) add(r.documents_url, 'Lien joint au reporting', r.created_at, r.name, 'report', r.id);
  }
  // Conceptions envoyées : la dernière version de chaque tâche ; le client ne voit que ce qui lui a été présenté
  const deliverables = await q(
    `SELECT t.id AS task_id, t.theme, t.type, t.status, v.version, v.file_url, v.created_at, u.name AS author
     FROM tasks t JOIN task_versions v ON v.task_id=t.id AND v.version=(SELECT MAX(x.version) FROM task_versions x WHERE x.task_id=t.id)
     LEFT JOIN users u ON u.id=v.created_by
     WHERE t.prospect_id=? ${isClient ? "AND t.status IN ('validation_client','validee','publiee')" : ''}
     ORDER BY v.created_at DESC LIMIT 200`, [prospectId]);
  res.json({ links, deliverables });
}));

// Lien Drive saisi par erreur : corrigé ou retiré par l'équipe qui suit le client (url vide = retiré)
router.patch('/links', wrap(async (req, res) => {
  if (req.user.role === 'client') throw new HttpError(403, 'Accès refusé');
  const { prospect_id: prospectId, kind, report_id: reportId } = req.body || {};
  if (!(await canAccess(req.user, Number(prospectId)))) throw new HttpError(403, 'Vous ne suivez pas ce client');
  let url = String(req.body?.url || '').trim().slice(0, 500);
  if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
  if (url && !/^https:\/\/[^\s]+\.[^\s]+/.test(url)) throw new HttpError(400, 'Lien invalide');
  if (kind === 'documents' || kind === 'drive') {
    await q(`UPDATE prospects SET ${kind === 'drive' ? 'drive_url' : 'documents_url'}=? WHERE id=?`, [url || null, prospectId]);
  } else if (kind === 'report') {
    const r = await q('UPDATE reports SET documents_url=? WHERE id=? AND prospect_id=?', [url || null, reportId, prospectId]);
    if (!r.affectedRows) throw new HttpError(404, 'Déclaration introuvable');
  } else throw new HttpError(400, 'Lien inconnu');
  res.json({ ok: true, url: url || null });
}));

router.get('/:id/download', wrap(async (req, res) => {
  const f = await one('SELECT * FROM client_files WHERE id=?', [req.params.id]);
  if (!f) throw new HttpError(404, 'Document introuvable');
  const mine = !f.prospect_id && f.uploaded_by === req.user.id;
  if (!mine && !(await canAccess(req.user, f.prospect_id))) throw new HttpError(403, 'Accès refusé');
  if (f.mime === LINK) throw new HttpError(400, 'Ceci est un lien : ouvrez-le directement');
  const full = path.join(DIR, f.path);
  if (!full.startsWith(DIR) || !fs.existsSync(full)) throw new HttpError(404, 'Fichier absent du serveur');
  const inline = INLINE.includes(f.mime);
  res.setHeader('Content-Type', inline ? f.mime : 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`);
  fs.createReadStream(full).pipe(res);
}));

// Suppression : la personne qui l'a déposé, ou un responsable
router.delete('/:id', wrap(async (req, res) => {
  const f = await one('SELECT * FROM client_files WHERE id=?', [req.params.id]);
  if (!f) throw new HttpError(404, 'Document introuvable');
  const manager = ['admin', 'responsable_communication', 'responsable_commercial', 'responsable_technique'].includes(req.user.role);
  if (f.uploaded_by !== req.user.id && !manager) throw new HttpError(403, 'Seule la personne qui l’a déposé, ou un responsable, peut le supprimer');
  await q('DELETE FROM client_files WHERE id=?', [f.id]);
  if (f.mime !== LINK) fs.rm(path.join(DIR, f.path), { force: true }, () => {});
  res.json({ ok: true });
}));

// Documents déposés pendant une signature : rattachés au client et au dossier créés
async function attachPending(fileIds, prospectId, dossierId, userId) {
  const ids = [].concat(fileIds || []).map(Number).filter(Boolean);
  if (!ids.length) return 0;
  const r = await q('UPDATE client_files SET prospect_id=?, dossier_id=? WHERE id IN (?) AND prospect_id IS NULL AND uploaded_by=?', [prospectId, dossierId, ids, userId]);
  return r.affectedRows;
}

module.exports = router;
module.exports.attachPending = attachPending;
