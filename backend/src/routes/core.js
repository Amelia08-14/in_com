// Auth · Utilisateurs · Notifications · Tableau de bord · Public (landing page)
const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { q, one } = require('../db');
const { sign, auth, allow, rolesOf, ROLES } = require('../auth');
const { notify, wrap, HttpError, limit, ymd } = require('../util');
const { newLead, ensureClientAccount } = require('../flow');
const { ACTIVITIES } = require('../catalog');
const { lateSummary, billingFor } = require('../billing');
const { daily } = require('../jobs');

// ───────── Public ─────────
router.get('/public/activities', (req, res) => res.json(ACTIVITIES));
// Formules affichées sur le site, dans l'ordre et avec les textes choisis par l'administrateur
router.get('/public/offers', wrap(async (req, res) => {
  const rows = await q('SELECT code, name, tagline, price_month, pitch, objective, items, gift, featured FROM offers WHERE active=1 AND custom_dossier_id IS NULL ORDER BY sort_order, price_month');
  res.json(rows.map((o) => ({ ...o, items: String(o.items || '').split('\n').map((l) => l.trim()).filter(Boolean), featured: !!o.featured })));
}));

router.post('/public/contact', wrap(async (req, res) => {
  const { name, company, phone, email, offer, message } = req.body;
  if (!name || (!phone && !email)) throw new HttpError(400, 'Nom et téléphone ou e-mail obligatoires');
  // Le formulaire du site alimente directement l'Univers (pipeline « site »)
  const p = await q("INSERT INTO prospects (name, contact_name, phone, email, source) VALUES (?,?,?,?, 'site')", [company || name, name, phone, email]);
  // Un commercial responsable reçoit « À rappeler sous 24 h »
  await newLead({ prospectId: p.insertId, name, company, phone, email, offer, message, origin: 'formulaire du site' });
  res.json({ ok: true });
}));

// Inscription d'un client depuis le site (particulier ou entreprise).
// Le compte est obligatoire pour envoyer un panier ou une demande de devis.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
router.post('/auth/register', limit(10, 60 * 60 * 1000), wrap(async (req, res) => {
  const b = req.body || {};
  const type = b.account_type === 'entreprise' ? 'entreprise' : 'particulier';
  const name = String(b.name || '').trim().slice(0, 120);
  const company = type === 'entreprise' ? String(b.company || '').trim().slice(0, 160) : '';
  const email = String(b.email || '').toLowerCase().trim();
  const phone = String(b.phone || '').trim().slice(0, 40);
  const password = String(b.password || '');
  const activity = type === 'entreprise' ? String(b.activity || '').trim() : 'Particulier';
  if (name.length < 2) throw new HttpError(400, 'Indiquez votre nom et prénom');
  if (type === 'entreprise' && company.length < 2) throw new HttpError(400, 'Indiquez le nom de votre entreprise');
  if (!ACTIVITIES.includes(activity)) throw new HttpError(400, 'Choisissez votre secteur d’activité');
  if (!EMAIL_RE.test(email) || email.length > 160) throw new HttpError(400, 'Adresse e-mail invalide');
  if (phone.replace(/\D/g, '').length < 9) throw new HttpError(400, 'Numéro de téléphone invalide');
  if (password.length < 8) throw new HttpError(400, 'Mot de passe trop court : 8 caractères minimum');
  if (await one('SELECT id FROM users WHERE email=?', [email])) throw new HttpError(409, 'Un compte existe déjà avec cet e-mail. Connectez-vous.');

  let r;
  try {
    r = await q("INSERT INTO users (name, email, password_hash, role, account_type, company, activity, phone) VALUES (?,?,?, 'client', ?,?,?,?)",
      [name, email, await bcrypt.hash(password, 10), type, company || null, activity, phone]);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'Un compte existe déjà avec cet e-mail. Connectez-vous.');
    throw e;
  }
  // Fiche dans l'Univers, rattachée au compte : les commerciaux voient ce nouveau contact
  const p = await q("INSERT INTO prospects (name, contact_name, specialty, phone, email, source, client_user_id) VALUES (?,?,?,?,?, 'site', ?)",
    [company || name, name, activity, phone, email, r.insertId]);
  await newLead({ prospectId: p.insertId, name, company, phone, email, offer: 'inscription', message: `Compte ${type} créé sur le site · ${activity}`, origin: `nouveau compte ${type}` });
  const user = { id: r.insertId, name, role: 'client', email };
  res.json({ token: sign(user), user });
}));

// Connexion : seuls les échecs sont comptés, par adresse IP et par e-mail. Toute une équipe derrière
// la même connexion internet du bureau peut donc se connecter sans se bloquer mutuellement.
const failures = new Map();
const LOGIN_WINDOW = 15 * 60 * 1000;
router.post('/auth/login', wrap(async (req, res) => {
  const email = String(req.body?.email || '').toLowerCase().trim();
  const key = `${req.ip}|${email}`;
  const now = Date.now();
  const recent = (failures.get(key) || []).filter((t) => now - t < LOGIN_WINDOW);
  if (recent.length >= 8) throw new HttpError(429, 'Trop d’essais avec cet e-mail. Réessayez dans 15 minutes ou demandez à la direction de réinitialiser le mot de passe.');
  const u = await one('SELECT * FROM users WHERE email=?', [email]);
  if (!u || !(await bcrypt.compare(String(req.body?.password || ''), u.password_hash))) {
    failures.set(key, [...recent, now]);
    if (failures.size > 10000) failures.clear();
    throw new HttpError(401, 'E-mail ou mot de passe incorrect');
  }
  if (!u.active) throw new HttpError(403, 'Ce compte est désactivé. Contactez la direction.');
  failures.delete(key);
  await q('UPDATE users SET last_login_at=NOW() WHERE id=?', [u.id]);
  res.json({ token: sign(u), user: { id: u.id, name: u.name, role: u.role, email: u.email, roles: rolesOf(u), must_change_password: !!u.must_change_password } });
}));

// ───────── Authentifié ─────────
router.use(auth);

router.get('/auth/me', wrap(async (req, res) => {
  const u = await one('SELECT id, name, email, role, extra_roles, phone, account_type, company, active, must_change_password FROM users WHERE id=?', [req.user.id]);
  if (!u || !u.active) throw new HttpError(401, 'Compte désactivé');
  const roles = rolesOf(u);
  // Rôle actif : celui du jeton s'il est toujours attribué, sinon le rôle principal
  const role = roles.includes(req.user.role) ? req.user.role : u.role;
  res.json({ id: u.id, name: u.name, email: u.email, phone: u.phone, account_type: u.account_type, company: u.company, role, roles, primary_role: u.role, role_label: ROLES[role], must_change_password: !!u.must_change_password });
}));

// Passer d'un rôle à un autre (personne avec plusieurs rôles) : nouveau jeton avec ce rôle actif
router.post('/auth/switch-role', wrap(async (req, res) => {
  const u = await one('SELECT * FROM users WHERE id=? AND active=1', [req.user.id]);
  if (!u) throw new HttpError(401, 'Compte désactivé');
  const role = String(req.body?.role || '');
  if (!rolesOf(u).includes(role)) throw new HttpError(403, 'Ce rôle ne vous est pas attribué');
  res.json({ token: sign(u, role), user: { id: u.id, name: u.name, role, email: u.email, roles: rolesOf(u) } });
}));

// ───────── Mon profil (espace client et équipe) ─────────
const PROFILE_COLS = 'id, name, email, role, phone, account_type, company, activity, city, address, website, social_url, nif, rc';
// Ce qui manque pour que le conseiller puisse préparer un devis (vide = profil complet)
function missingFields(u) {
  if (u.role !== 'client') return [];
  const m = [];
  if (!u.phone) m.push('téléphone');
  if (!u.city) m.push('ville');
  if (u.account_type === 'entreprise') {
    if (!u.company) m.push('nom de l’entreprise');
    if (!u.activity || u.activity === 'Particulier') m.push('secteur d’activité');
    if (!u.address) m.push('adresse');
  }
  return m;
}

router.get('/me/profile', wrap(async (req, res) => {
  const u = await one(`SELECT ${PROFILE_COLS} FROM users WHERE id=?`, [req.user.id]);
  // Dossier Drive de références partagé par l'équipe (espace client)
  const p = u.role === 'client' ? await one('SELECT drive_url FROM prospects WHERE client_user_id=? AND drive_url IS NOT NULL ORDER BY id LIMIT 1', [u.id]) : null;
  res.json({ ...u, drive_url: p?.drive_url || null, missing: missingFields(u), activities: ACTIVITIES });
}));

const clean = (v, max) => { const t = String(v ?? '').trim().slice(0, max); return t || null; };
const url = (v) => { const t = clean(v, 255); return t && !/^https?:\/\//i.test(t) ? `https://${t}` : t; };

router.patch('/me/profile', wrap(async (req, res) => {
  const b = req.body || {};
  const me = await one(`SELECT ${PROFILE_COLS} FROM users WHERE id=?`, [req.user.id]);
  const name = clean(b.name, 120);
  const phone = clean(b.phone, 40);
  if (!name || name.length < 2) throw new HttpError(400, 'Indiquez votre nom et prénom');
  if (phone && phone.replace(/\D/g, '').length < 9) throw new HttpError(400, 'Numéro de téléphone invalide');

  if (me.role !== 'client') {
    await q('UPDATE users SET name=?, phone=? WHERE id=?', [name, phone, me.id]);
    return res.json({ ok: true });
  }
  const type = b.account_type === 'particulier' ? 'particulier' : 'entreprise';
  const company = type === 'entreprise' ? clean(b.company, 160) : null;
  const activity = type === 'entreprise' ? clean(b.activity, 80) : 'Particulier';
  if (type === 'entreprise' && (!company || company.length < 2)) throw new HttpError(400, 'Indiquez le nom de votre entreprise');
  if (type === 'entreprise' && (!activity || !ACTIVITIES.includes(activity) || activity === 'Particulier')) throw new HttpError(400, 'Choisissez votre secteur d’activité');
  if (!phone) throw new HttpError(400, 'Le téléphone est obligatoire');
  const f = {
    account_type: type, company, activity, name, phone,
    city: clean(b.city, 80), address: clean(b.address, 255), website: url(b.website), social_url: url(b.social_url),
    nif: type === 'entreprise' ? clean(b.nif, 40) : null, rc: type === 'entreprise' ? clean(b.rc, 40) : null,
  };
  await q(`UPDATE users SET ${Object.keys(f).map((k) => `${k}=?`).join(', ')} WHERE id=?`, [...Object.values(f), me.id]);
  // La fiche Univers du client suit son profil : l'équipe voit toujours des informations à jour
  await q('UPDATE prospects SET name=?, contact_name=?, specialty=?, phone=?, address=? WHERE client_user_id=?',
    [company || name, name, activity, phone, [f.address, f.city].filter(Boolean).join(', ') || null, me.id]);
  const u = await one(`SELECT ${PROFILE_COLS} FROM users WHERE id=?`, [me.id]);
  res.json({ ...u, missing: missingFields(u) });
}));

// Préférences d'affichage (JSON libre, 4 Ko au plus), suivent l'utilisateur sur tous ses appareils
router.get('/me/preferences', wrap(async (req, res) => {
  const u = await one('SELECT preferences FROM users WHERE id=?', [req.user.id]);
  try { res.json(JSON.parse(u?.preferences || '{}')); } catch { res.json({}); }
}));

router.put('/me/preferences', wrap(async (req, res) => {
  const cur = await one('SELECT preferences FROM users WHERE id=?', [req.user.id]);
  let prefs = {};
  try { prefs = JSON.parse(cur?.preferences || '{}'); } catch { prefs = {}; }
  const next = JSON.stringify({ ...prefs, ...(req.body || {}) });
  if (next.length > 4000) throw new HttpError(400, 'Préférences trop volumineuses');
  await q('UPDATE users SET preferences=? WHERE id=?', [next, req.user.id]);
  res.json(JSON.parse(next));
}));

router.post('/me/password', limit(10, 15 * 60 * 1000), wrap(async (req, res) => {
  const { current, password } = req.body || {};
  const u = await one('SELECT id, password_hash FROM users WHERE id=?', [req.user.id]);
  if (!(await bcrypt.compare(String(current || ''), u.password_hash))) throw new HttpError(400, 'Mot de passe actuel incorrect');
  if (String(password || '').length < 8) throw new HttpError(400, 'Nouveau mot de passe trop court : 8 caractères minimum');
  if (password === current) throw new HttpError(400, 'Choisissez un mot de passe différent de l’actuel');
  await q('UPDATE users SET password_hash=?, must_change_password=0 WHERE id=?', [await bcrypt.hash(String(password), 10), u.id]);
  res.json({ ok: true });
}));

router.get('/roles', (req, res) => res.json(ROLES));

// Annuaire des collaborateurs : nom, rôle, e-mail et téléphone, visible par toute l'équipe
router.get('/team', wrap(async (req, res) => {
  if (req.user.role === 'client') throw new HttpError(403, 'Accès refusé');
  res.json(await q("SELECT id, name, email, phone, role FROM users WHERE role<>'client' AND active=1 ORDER BY name"));
}));

router.get('/users', wrap(async (req, res) => {
  if (req.user.role === 'client') throw new HttpError(403, 'Accès refusé');
  const { role } = req.query;
  const roles = role ? String(role).split(',') : null;
  // Une personne apparaît aussi pour ses rôles supplémentaires (ex. : graphiste et community manager)
  const rows = await q(
    `SELECT u.id, u.name, u.email, u.role, u.extra_roles, u.phone, u.daily_capacity, u.active,
       (SELECT GROUP_CONCAT(s.name SEPARATOR ', ') FROM user_sectors us JOIN sectors s ON s.id=us.sector_id WHERE us.user_id=u.id) AS sectors
     FROM users u WHERE ${roles ? `(u.role IN (?) OR ${roles.map(() => 'FIND_IN_SET(?, u.extra_roles)').join(' OR ')})` : "u.role<>'client'"} ORDER BY u.role, u.name`,
    roles ? [roles, ...roles] : []);
  // Avec un filtre de rôle, « role » vaut le rôle demandé que la personne occupe (listes d'attribution)
  if (roles) for (const r of rows) if (!roles.includes(r.role)) r.role = roles.find((x) => rolesOf(r).includes(x)) || r.role;
  res.json(rows);
}));

// Rôles supplémentaires valides : ni client, ni direction, ni le rôle principal lui-même
function cleanExtra(list, primary) {
  if (primary === 'client') return null;
  const arr = [].concat(list || []).map(String).filter((r) => ROLES[r] && !['client', 'admin', primary].includes(r));
  return [...new Set(arr)].join(',') || null;
}

// Comptes de l'équipe : la direction, et la responsable communication qui gère l'agence au quotidien.
// La responsable communication ne crée ni ne modifie aucun compte Direction, ni compte client (ils ont leur propre circuit).
const USER_ADMINS = ['responsable_communication'];
const OFF_LIMITS = ['admin', 'client'];
async function guardUser(req, targetId = null, role = null) {
  if (req.user.role === 'admin') return;
  if (role && OFF_LIMITS.includes(role)) throw new HttpError(403, role === 'admin' ? 'Seule la direction peut donner le rôle Direction' : 'Les comptes clients se créent depuis le dossier du client');
  if (targetId) {
    const t = await one('SELECT role FROM users WHERE id=?', [targetId]);
    if (!t) throw new HttpError(404, 'Compte introuvable');
    if (OFF_LIMITS.includes(t.role)) throw new HttpError(403, t.role === 'admin' ? 'Seule la direction modifie un compte Direction' : 'Les comptes clients se gèrent depuis le dossier du client');
    if (Number(targetId) === req.user.id && role && role !== req.user.role) throw new HttpError(400, 'Vous ne pouvez pas changer votre propre rôle');
  }
}

router.post('/users', allow(...USER_ADMINS), wrap(async (req, res) => {
  const { name, email, password, role, phone, daily_capacity, prospect_id } = req.body;
  if (!name || !email || !password || !ROLES[role]) throw new HttpError(400, 'Champs obligatoires manquants');
  await guardUser(req, null, role);
  if (!EMAIL_RE.test(String(email).trim())) throw new HttpError(400, 'Adresse e-mail invalide');
  if (String(password).length < 8) throw new HttpError(400, 'Mot de passe initial : 8 caractères minimum');
  if (await one('SELECT id FROM users WHERE email=?', [email.toLowerCase().trim()])) throw new HttpError(409, 'Un compte existe déjà avec cet e-mail');
  const r = await q('INSERT INTO users (name, email, password_hash, role, extra_roles, phone, daily_capacity) VALUES (?,?,?,?,?,?,?)',
    [String(name).trim(), email.toLowerCase().trim(), await bcrypt.hash(String(password), 10), role, cleanExtra(req.body.extra_roles, role), phone || null, daily_capacity || 6]);
  if (role === 'client' && prospect_id) await q('UPDATE prospects SET client_user_id=? WHERE id=?', [r.insertId, prospect_id]);
  res.json({ id: r.insertId });
}));

router.patch('/users/:id', allow(...USER_ADMINS), wrap(async (req, res) => {
  const { name, role, phone, daily_capacity, active, password } = req.body;
  await guardUser(req, req.params.id, role || null);
  const email = req.body.email ? String(req.body.email).toLowerCase().trim() : null;
  if (role && !ROLES[role]) throw new HttpError(400, 'Rôle inconnu');
  if (email) {
    if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Adresse e-mail invalide');
    if (await one('SELECT id FROM users WHERE email=? AND id<>?', [email, req.params.id])) throw new HttpError(409, 'Cet e-mail est déjà utilisé');
  }
  if (Number(req.params.id) === req.user.id && (active === 0 || (role && role !== req.user.role))) throw new HttpError(400, 'Vous ne pouvez pas retirer vos propres droits');
  await q('UPDATE users SET name=COALESCE(?,name), email=COALESCE(?,email), role=COALESCE(?,role), phone=COALESCE(?,phone), daily_capacity=COALESCE(?,daily_capacity), active=COALESCE(?,active) WHERE id=?',
    [name ?? null, email, role ?? null, phone ?? null, daily_capacity ?? null, active ?? null, req.params.id]);
  if (req.body.extra_roles !== undefined) {
    const cur = await one('SELECT role FROM users WHERE id=?', [req.params.id]);
    await q('UPDATE users SET extra_roles=? WHERE id=?', [cleanExtra(req.body.extra_roles, cur.role), req.params.id]);
  }
  if (password) {
    if (String(password).length < 8) throw new HttpError(400, 'Mot de passe : 8 caractères minimum');
    await q('UPDATE users SET password_hash=? WHERE id=?', [await bcrypt.hash(String(password), 10), req.params.id]);
    for (const k of failures.keys()) if (email && k.endsWith(`|${email}`)) failures.delete(k);
  }
  res.json({ ok: true });
}));

// Un compte de l'équipe n'est jamais supprimé : il est désactivé, et tout son historique (reporting, clients,
// dossiers signés, tâches) reste en place. Seul un compte client sans historique peut être supprimé.
router.delete('/users/:id', allow(...USER_ADMINS), wrap(async (req, res) => {
  if (Number(req.params.id) === req.user.id) throw new HttpError(400, 'Vous ne pouvez pas supprimer votre propre compte');
  await guardUser(req, req.params.id);
  const target = await one('SELECT role FROM users WHERE id=?', [req.params.id]);
  if (!target) throw new HttpError(404, 'Compte introuvable');
  if (target.role !== 'client') {
    await q('UPDATE users SET active=0 WHERE id=?', [req.params.id]);
    return res.json({ deleted: false, deactivated: true });
  }
  try {
    await q('DELETE FROM users WHERE id=?', [req.params.id]);
    res.json({ deleted: true });
  } catch (e) {
    if (e.code !== 'ER_ROW_IS_REFERENCED_2') throw e;
    await q('UPDATE users SET active=0 WHERE id=?', [req.params.id]);
    res.json({ deleted: false, deactivated: true });
  }
}));

// ───────── Site web : formules et services affichés (direction) ─────────
router.get('/site/offers', allow(), wrap(async (req, res) => res.json(await q('SELECT * FROM offers WHERE custom_dossier_id IS NULL ORDER BY sort_order, price_month'))));

const offerFields = (b) => ({
  name: String(b.name || '').trim().slice(0, 80),
  price_month: Math.max(0, parseInt(b.price_month, 10) || 0),
  posts_month: Math.max(0, parseInt(b.posts_month, 10) || 0),
  stories_month: Math.max(0, parseInt(b.stories_month, 10) || 0),
  reels_month: Math.max(0, parseInt(b.reels_month, 10) || 0),
  tagline: String(b.tagline || '').trim().slice(0, 160) || null,
  pitch: String(b.pitch || '').trim().slice(0, 255) || null,
  objective: String(b.objective || '').trim().replace(/^objectif\s*:\s*/i, '').slice(0, 255) || null,
  items: String(b.items || '').split('\n').map((l) => l.trim()).filter(Boolean).join('\n') || null,
  gift: String(b.gift || '').trim().slice(0, 255) || null,
  featured: b.featured ? 1 : 0,
  active: b.active === undefined ? 1 : (b.active ? 1 : 0),
  sort_order: parseInt(b.sort_order, 10) || 0,
});

router.post('/site/offers', allow(), wrap(async (req, res) => {
  const f = offerFields(req.body || {});
  if (!f.name || !f.price_month) throw new HttpError(400, 'Nom et prix mensuel obligatoires');
  const code = (String(req.body.code || f.name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'offre').slice(0, 30);
  if (await one('SELECT id FROM offers WHERE code=?', [code])) throw new HttpError(409, 'Une formule porte déjà ce nom');
  const r = await q(`INSERT INTO offers (code, ${Object.keys(f).join(', ')}) VALUES (?, ${Object.keys(f).map(() => '?').join(', ')})`, [code, ...Object.values(f)]);
  res.json({ id: r.insertId });
}));

router.put('/site/offers/:id', allow(), wrap(async (req, res) => {
  const f = offerFields(req.body || {});
  if (!f.name || !f.price_month) throw new HttpError(400, 'Nom et prix mensuel obligatoires');
  await q(`UPDATE offers SET ${Object.keys(f).map((k) => `${k}=?`).join(', ')} WHERE id=?`, [...Object.values(f), req.params.id]);
  res.json({ ok: true });
}));

// Une formule déjà souscrite par des clients est masquée du site au lieu d'être supprimée
router.delete('/site/offers/:id', allow(), wrap(async (req, res) => {
  const used = await one('SELECT (SELECT COUNT(*) FROM prospects WHERE offer_id=?) + (SELECT COUNT(*) FROM dossiers WHERE offer_id=?) AS n', [req.params.id, req.params.id]);
  if (used.n > 0) {
    await q('UPDATE offers SET active=0 WHERE id=?', [req.params.id]);
    return res.json({ deleted: false, hidden: true });
  }
  await q('DELETE FROM offers WHERE id=?', [req.params.id]);
  res.json({ deleted: true });
}));

router.get('/site/services', allow(), wrap(async (req, res) => res.json(await q('SELECT * FROM services ORDER BY sort_order, name'))));

const serviceFields = (b) => ({
  name: String(b.name || '').trim().slice(0, 160),
  price: Math.max(0, parseInt(b.price, 10) || 0),
  unit: String(b.unit || 'unité').trim().slice(0, 40) || 'unité',
  active: b.active === undefined ? 1 : (b.active ? 1 : 0),
  sort_order: parseInt(b.sort_order, 10) || 0,
});

router.post('/site/services', allow(), wrap(async (req, res) => {
  const f = serviceFields(req.body || {});
  if (!f.name || !f.price) throw new HttpError(400, 'Nom et prix obligatoires');
  const r = await q(`INSERT INTO services (${Object.keys(f).join(', ')}) VALUES (${Object.keys(f).map(() => '?').join(', ')})`, Object.values(f));
  res.json({ id: r.insertId });
}));

router.put('/site/services/:id', allow(), wrap(async (req, res) => {
  const f = serviceFields(req.body || {});
  if (!f.name || !f.price) throw new HttpError(400, 'Nom et prix obligatoires');
  await q(`UPDATE services SET ${Object.keys(f).map((k) => `${k}=?`).join(', ')} WHERE id=?`, [...Object.values(f), req.params.id]);
  res.json({ ok: true });
}));

router.delete('/site/services/:id', allow(), wrap(async (req, res) => {
  try {
    await q('DELETE FROM services WHERE id=?', [req.params.id]);
    res.json({ deleted: true });
  } catch (e) {
    if (e.code !== 'ER_ROW_IS_REFERENCED_2') throw e;
    await q('UPDATE services SET active=0 WHERE id=?', [req.params.id]);
    res.json({ deleted: false, hidden: true });
  }
}));

router.get('/offers', wrap(async (req, res) => res.json(await q('SELECT * FROM offers WHERE custom_dossier_id IS NULL ORDER BY sort_order, price_month'))));

router.get('/clients', wrap(async (req, res) => {
  res.json(await q("SELECT p.id, p.name, o.name AS offer FROM prospects p LEFT JOIN offers o ON o.id=p.offer_id WHERE p.label='client' ORDER BY p.name"));
}));

// ───────── Accès des clients déjà signés (avant la création automatique à la signature) ─────────
// E-mail du client : celui de sa fiche, sinon celui de son dernier panier ou de sa dernière demande
const CLIENT_EMAIL = `COALESCE(NULLIF(p.email, ''),
  (SELECT c.email FROM carts c WHERE c.prospect_id=p.id AND c.email IS NOT NULL AND c.email<>'' ORDER BY c.id DESC LIMIT 1),
  (SELECT r.email FROM contact_requests r WHERE r.prospect_id=p.id AND r.email IS NOT NULL AND r.email<>'' ORDER BY r.id DESC LIMIT 1))`;
const ACCESS_ROLES = ['responsable_communication', 'responsable_commercial'];

router.get('/clients/accounts', allow(...ACCESS_ROLES), wrap(async (req, res) => {
  const rows = await q(
    `SELECT p.id, p.name, p.phone, ${CLIENT_EMAIL} AS email, p.client_user_id,
       (SELECT MAX(d.id) FROM dossiers d WHERE d.prospect_id=p.id) AS dossier_id
     FROM prospects p WHERE p.label='client' ORDER BY p.name`);
  const valid = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || '').trim());
  res.json({
    total: rows.length,
    with_account: rows.filter((r) => r.client_user_id).length,
    ready: rows.filter((r) => !r.client_user_id && valid(r.email)).map(({ id, name, email, phone }) => ({ id, name, email, phone })),
    no_email: rows.filter((r) => !r.client_user_id && !valid(r.email)).map(({ id, name, phone, dossier_id }) => ({ id, name, phone, dossier_id })),
  });
}));

// Création des accès : tous les clients prêts d'un coup, ou un client avec l'e-mail saisi ({ items: [{ id, email }] }).
// Chaque client reçoit un mot de passe temporaire (e-mail si le SMTP est configuré) à changer à la première connexion.
router.post('/clients/accounts', allow(...ACCESS_ROLES), wrap(async (req, res) => {
  let items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 500) : null;
  if (!items) {
    items = (await q(`SELECT p.id, ${CLIENT_EMAIL} AS email FROM prospects p WHERE p.label='client' AND p.client_user_id IS NULL`))
      .filter((r) => r.email).map((r) => ({ id: r.id, email: r.email }));
  }
  const out = [];
  for (const it of items) {
    const p = await one('SELECT id, name, phone FROM prospects WHERE id=? AND label=\'client\'', [it.id]);
    if (!p) continue;
    try {
      const r = await ensureClientAccount(p.id, { email: it.email || null });
      out.push({ id: p.id, name: p.name, phone: p.phone, ...r });
    } catch (e) {
      out.push({ id: p.id, name: p.name, status: 'error', error: e.message });
    }
  }
  res.json(out);
}));

router.get('/notifications', wrap(async (req, res) => {
  res.json(await q('SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 50', [req.user.id]));
}));

router.post('/notifications/read', wrap(async (req, res) => {
  await q('UPDATE notifications SET read_at=NOW() WHERE user_id=? AND read_at IS NULL', [req.user.id]);
  res.json({ ok: true });
}));

router.get('/contact-requests', allow('responsable_commercial', 'commercial_sedentaire'), wrap(async (req, res) => {
  const mine = !['admin', 'responsable_commercial'].includes(req.user.role);
  res.json(await q(
    `SELECT r.*, u.name AS assigned_name, p.label FROM contact_requests r LEFT JOIN users u ON u.id=r.assigned_to LEFT JOIN prospects p ON p.id=r.prospect_id
     ${mine ? 'WHERE r.assigned_to=?' : ''} ORDER BY r.handled_at IS NULL DESC, r.created_at DESC LIMIT 300`, mine ? [req.user.id] : []));
}));

router.post('/contact-requests/:id/assign', allow('responsable_commercial'), wrap(async (req, res) => {
  const r = await one('SELECT * FROM contact_requests WHERE id=?', [req.params.id]);
  if (!r) throw new HttpError(404, 'Demande introuvable');
  const u = await one(`SELECT id FROM users WHERE id=? AND active=1 AND (role IN ('commercial_sedentaire','commercial_terrain','responsable_commercial','admin') OR extra_roles REGEXP 'commercial')`, [req.body.user_id]);
  if (!u) throw new HttpError(400, 'Commercial invalide');
  await q('UPDATE contact_requests SET assigned_to=? WHERE id=?', [u.id, r.id]);
  if (u.id !== req.user.id) await notify(u.id, `À rappeler sous 24 h : ${r.company || r.name}${r.phone ? ` (${r.phone})` : ''}. Déclarez ensuite l’appel dans Reporting.`, '/dashboard/demandes');
  res.json({ ok: true });
}));

// ───────── Tableau de bord par rôle ─────────
const count = async (sql, p = []) => Number((await one(sql, p))?.n || 0);

// Tâches réellement validées (par le client ou pour lui) sur une période : date de la validation dans l'historique,
// et non date de dernière modification de la tâche (qui bouge à la publication et faussait les chiffres).
// Date de validation d'une tâche : celle de l'historique, sinon (anciennes tâches) sa dernière mise à jour
const VALIDATED_AT = "COALESCE((SELECT MAX(h.created_at) FROM task_history h WHERE h.task_id=t.id AND h.action='validation_client'), t.updated_at)";
const VALIDATED = (period, user = false) => `SELECT COUNT(*) n FROM tasks t
  WHERE t.status IN ('validee','publiee') AND ${period(VALIDATED_AT)}${user ? ' AND t.assigned_to=?' : ''}`;
const THIS_MONTH = (col) => `${col} >= DATE_FORMAT(CURDATE(), '%Y-%m-01')`;
const LATE_TASKS = "t.paused=0 AND t.due_date<CURDATE() AND t.status IN ('a_faire','en_cours','modification_demandee')";

// Charge de chaque collaborateur de la production : à faire aujourd'hui, en retard, en validation, validées sur la période
async function productionLoad(days = 30, range = null) {
  return q(
    `SELECT u.id, u.name, u.role,
       SUM(t.paused=0 AND t.due_date=CURDATE() AND t.status IN ('a_faire','en_cours','modification_demandee')) today,
       SUM(${LATE_TASKS}) late,
       SUM(t.paused=0 AND t.status IN ('validation_technique','validation_client')) in_review,
       SUM(t.status IN ('validee','publiee') AND ${range ? range(VALIDATED_AT) : `${VALIDATED_AT} >= CURDATE() - INTERVAL ${days - 1} DAY`}) done
     FROM users u LEFT JOIN tasks t ON t.assigned_to=u.id
     WHERE u.active=1 AND (u.role IN ('graphiste','community_manager','photographe','developpeur','media_buyer')
       OR u.extra_roles REGEXP 'graphiste|community_manager|photographe|developpeur|media_buyer')
     GROUP BY u.id ORDER BY late DESC, today DESC`);
}

router.get('/dashboard', wrap(async (req, res) => {
  // Les tâches du jour et les factures du mois sont créées avant tout calcul : les chiffres sont ceux du jour
  await daily();
  const u = req.user;
  const id = u.id;
  const kpis = [];
  const add = (label, value, hint, tone, link) => kpis.push({ label, value, hint, tone, link });
  const send = (body) => res.json({ ...body, refreshed_at: new Date().toISOString() });

  // Direction et responsable commercial : vue d'ensemble de toute l'activité, sur une période (7, 30 ou 90 jours,
  // ou du … au … choisis), comparée à la période précédente de même durée, avec les séries quotidiennes.
  if (u.role === 'admin' || u.role === 'responsable_commercial') {
    const DAY = /^\d{4}-\d{2}-\d{2}$/;
    const shift = (day, n) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); return ymd(d); };
    let start, end;
    const custom = DAY.test(req.query.from || '') && DAY.test(req.query.to || '') && req.query.from <= req.query.to;
    if (custom) {
      end = req.query.to;
      // Une période d'un an au plus (la fin choisie est gardée)
      start = req.query.from < shift(end, -365) ? shift(end, -365) : req.query.from;
    } else {
      const n = [7, 30, 90].includes(Number(req.query.period)) ? Number(req.query.period) : 30;
      end = ymd();
      start = shift(end, -(n - 1));
    }
    const days = Math.round((Date.parse(`${end}T12:00:00`) - Date.parse(`${start}T12:00:00`)) / 864e5) + 1;
    const prevStart = shift(start, -days);
    // Dates contrôlées par l'expression régulière ci-dessus : insérées telles quelles dans la requête
    const inP = (col) => `${col} >= '${start}' AND ${col} < '${shift(end, 1)}'`;
    const inPrev = (col) => `${col} >= '${prevStart}' AND ${col} < '${start}'`;
    const both = async (table, col = 'created_at', extra = '1=1') => ({
      now: await count(`SELECT COUNT(*) n FROM ${table} WHERE ${extra} AND ${inP(col)}`),
      prev: await count(`SELECT COUNT(*) n FROM ${table} WHERE ${extra} AND ${inPrev(col)}`),
    });
    // Série quotidienne (zéros compris) sur la période
    const daily = async (table, col = 'created_at', extra = '1=1') => {
      const rows = await q(`SELECT DATE_FORMAT(${col}, '%Y-%m-%d') d, COUNT(*) n FROM ${table} WHERE ${extra} AND ${inP(col)} GROUP BY d`);
      const by = Object.fromEntries(rows.map((r) => [r.d, Number(r.n)]));
      return labels.map((d) => by[d] || 0);
    };
    const labels = Array.from({ length: days }, (_, i) => shift(start, i));

    const signed = await both('dossiers');
    const reports = await both('reports');
    const prospects = await both('prospects');
    const carts = await both('carts');
    const accounts = await both('users', 'created_at', "role='client'");
    const mrr = await count("SELECT COALESCE(SUM(o.price_month),0) n FROM prospects p JOIN offers o ON o.id=p.offer_id WHERE p.label='client'");
    const series = {
      labels,
      reports: await daily('reports'),
      prospects: await daily('prospects'),
      carts: await daily('carts'),
      signed: await daily('dossiers'),
    };
    const billing = await lateSummary();
    const headline = [
      { key: 'signed', label: 'Dossiers signés', value: signed.now, prev: signed.prev, spark: series.signed, link: '/dashboard/dossiers' },
      { key: 'reports', label: 'Appels et visites', value: reports.now, prev: reports.prev, spark: series.reports, link: '/dashboard/reporting' },
      { key: 'prospects', label: 'Nouveaux prospects', value: prospects.now, prev: prospects.prev, spark: series.prospects, link: '/dashboard/univers' },
      { key: 'carts', label: 'Paniers et devis reçus', value: carts.now, prev: carts.prev, spark: series.carts, link: '/dashboard/paniers' },
    ];
    const todo = [
      { label: 'Deals à attribuer', n: await count("SELECT COUNT(*) n FROM deals WHERE status='a_attribuer'"), link: '/dashboard/deals?status=a_attribuer' },
      { label: 'Paniers et devis à traiter', n: await count("SELECT COUNT(*) n FROM carts WHERE status='recue'"), link: '/dashboard/paniers' },
      { label: 'Paiements en attente', n: await count("SELECT COUNT(*) n FROM dossiers WHERE payment_status='en_attente' AND status<>'annule'"), link: '/dashboard/dossiers' },
      { label: 'Paiements en retard', n: billing.late_count, link: '/dashboard/dossiers?status=retard', level: 'critical' },
      { label: 'Clients suspendus', n: await count('SELECT COUNT(*) n FROM prospects WHERE suspended_at IS NOT NULL'), link: '/dashboard/dossiers?status=suspendu', level: 'critical' },
      { label: 'Tâches en retard', n: await count(`SELECT COUNT(*) n FROM tasks t WHERE ${LATE_TASKS}`), link: '/dashboard/planning' },
      { label: 'À valider avant le client', n: await count("SELECT COUNT(*) n FROM tasks WHERE paused=0 AND status='validation_technique'"), link: '/dashboard/validation' },
      { label: 'Tickets SAV ouverts', n: await count("SELECT COUNT(*) n FROM tickets WHERE status<>'resolu'"), link: '/dashboard/sav' },
    ];
    const pipe = await q('SELECT status, COUNT(*) n FROM dossiers GROUP BY status');
    const funnel = await q("SELECT label, COUNT(*) n FROM prospects GROUP BY label");
    const byOffer = await q(
      `SELECT IF(o.custom_dossier_id IS NULL, o.name, 'Offres personnalisées') AS name,
         IF(o.custom_dossier_id IS NULL, o.price_month, NULL) AS price_month, MIN(o.sort_order) AS so,
         COUNT(p.id) clients, COALESCE(SUM(IF(p.id IS NULL, 0, o.price_month)), 0) mrr
       FROM offers o LEFT JOIN prospects p ON p.offer_id=o.id AND p.label='client'
       GROUP BY IF(o.custom_dossier_id IS NULL, o.name, 'Offres personnalisées'), IF(o.custom_dossier_id IS NULL, o.price_month, NULL)
       HAVING price_month IS NOT NULL OR clients > 0 ORDER BY so, price_month`);
    const leaderboard = await q(
      `SELECT u.id, u.name, u.role,
         (SELECT COUNT(*) FROM reports r WHERE r.user_id=u.id AND ${inP('r.created_at')}) activity,
         (SELECT COUNT(*) FROM dossiers d WHERE d.signed_by=u.id AND ${inP('d.created_at')}) signed,
         (SELECT COUNT(*) FROM dossiers d WHERE d.signed_by=u.id) signed_total,
         (SELECT COUNT(*) FROM deals d WHERE d.assigned_to=u.id AND d.status IN ('attribue','programme','a_relancer')) open_deals
       FROM users u WHERE u.active=1 AND u.role IN ('responsable_commercial','commercial_sedentaire','commercial_terrain')
       ORDER BY signed DESC, activity DESC`);
    const production = await productionLoad(days, inP);
    const activity = await q(
      `(SELECT h.created_at AS at, 'dossier' AS kind, p.name AS subject, h.status AS detail, u.name AS who
          FROM dossier_history h JOIN dossiers d ON d.id=h.dossier_id JOIN prospects p ON p.id=d.prospect_id LEFT JOIN users u ON u.id=h.user_id)
       UNION ALL (SELECT c.created_at, 'panier', COALESCE(c.company, c.name), c.code, cb.name FROM carts c LEFT JOIN users cb ON cb.id=c.created_by)
       UNION ALL (SELECT r.created_at, 'reporting', p.name, r.reason, u.name FROM reports r JOIN prospects p ON p.id=r.prospect_id JOIN users u ON u.id=r.user_id)
       UNION ALL (SELECT created_at, 'compte', COALESCE(company, name), account_type, NULL FROM users WHERE role='client')
       UNION ALL (SELECT t.created_at, 'ticket', t.subject, t.department, NULL FROM tickets t)
       ORDER BY at DESC LIMIT 12`);
    return send({
      admin: true, days, from: start, to: end, custom, headline, series, todo, pipeline: pipe, funnel, byOffer, leaderboard, production, activity,
      clients: { active: await count("SELECT COUNT(*) n FROM prospects WHERE label='client'"), mrr, accounts },
      payments: { late_count: billing.late_count, late_amount: billing.late_amount, month_due: billing.month_due, month_paid: billing.month_paid },
      firstTime: await firstTimeRate(),
    });
  }
  // Responsable communication : paiements, production, validation et charge de l'équipe
  if (u.role === 'responsable_communication') {
    const pipe = await q('SELECT status, COUNT(*) n FROM dossiers GROUP BY status');
    const by = Object.fromEntries(pipe.map((r) => [r.status, Number(r.n)]));
    const billing = await lateSummary();
    add('À valider avant le client', await count("SELECT COUNT(*) n FROM tasks WHERE paused=0 AND status='validation_technique'"), 'validation interne', 'accent', '/dashboard/validation');
    add('Tâches en retard', await count(`SELECT COUNT(*) n FROM tasks t WHERE ${LATE_TASKS}`), 'échéance dépassée, pas encore rendues', 'warn', '/dashboard/planning');
    add('Chez le client', await count("SELECT COUNT(*) n FROM tasks WHERE paused=0 AND status='validation_client'"), 'relance sous 48 h', null, '/dashboard/validation');
    add('Validées ce mois', await count(VALIDATED(THIS_MONTH)), 'par le client ou pour lui', null, '/dashboard/planning');
    add('Paiements à encaisser', by.signe || 0, 'dossiers signés, production en attente', by.signe ? 'warn' : null, '/dashboard/dossiers?status=signe');
    add('Paiements en retard', billing.late_count, billing.late_count ? `${billing.late_amount.toLocaleString('fr-FR')} DA d’échéances passées` : 'toutes les échéances sont réglées', billing.late_count ? 'warn' : null, '/dashboard/dossiers?status=retard');
    const suspended = await count('SELECT COUNT(*) n FROM prospects WHERE suspended_at IS NOT NULL');
    if (suspended) add('Clients suspendus', suspended, 'à réactiver ou à annuler', 'warn', '/dashboard/dossiers?status=suspendu');
    add('En production', by.creation_en_cours || 0, null, null, '/dashboard/dossiers?status=creation_en_cours');
    add('Revenu récurrent', (await count("SELECT COALESCE(SUM(o.price_month),0) n FROM prospects p JOIN offers o ON o.id=p.offer_id WHERE p.label='client'")).toLocaleString('fr-FR') + ' DA', 'HT / mois');
    add('Validation du 1er coup', await firstTimeRate(), 'sans modification demandée');
    return send({ kpis, pipeline: pipe, production: await productionLoad(30) });
  }
  if (['commercial_sedentaire', 'commercial_terrain'].includes(u.role)) {
    add(u.role === 'commercial_terrain' ? 'Visites du jour' : 'Appels du jour', await count('SELECT COUNT(*) n FROM reports WHERE user_id=? AND DATE(created_at)=CURDATE()', [id]));
    add('RDV aujourd\'hui', await count("SELECT COUNT(*) n FROM deals WHERE assigned_to=? AND status='programme' AND DATE(scheduled_at)=CURDATE()", [id]), null, 'accent');
    add('Deals à programmer', await count("SELECT COUNT(*) n FROM deals WHERE assigned_to=? AND status='attribue'", [id]));
    add('À relancer', await count("SELECT COUNT(*) n FROM deals WHERE (assigned_to=? OR created_by=?) AND status='a_relancer'", [id, id]));
    add('Signés ce mois', await count("SELECT COUNT(*) n FROM dossiers WHERE signed_by=? AND DATE_FORMAT(created_at,'%Y-%m')=DATE_FORMAT(CURDATE(),'%Y-%m')", [id]));
    if (u.role === 'commercial_sedentaire') {
      add('Demandes à rappeler', await count('SELECT COUNT(*) n FROM contact_requests WHERE assigned_to=? AND handled_at IS NULL', [id]), 'sous 24 h', 'warn');
      add('Commandes à valider', await count("SELECT COUNT(*) n FROM orders WHERE status='en_attente'"));
    }
    const today = await q(
      `SELECT d.id, d.scheduled_at, d.kind, p.name AS prospect_name, p.phone, p.address FROM deals d JOIN prospects p ON p.id=d.prospect_id
       WHERE d.assigned_to=? AND d.status='programme' AND DATE(d.scheduled_at)=CURDATE() ORDER BY d.scheduled_at`, [id]);
    return send({ kpis, today });
  }
  if (u.role === 'charge_clientele') {
    add('Clients suivis', await count('SELECT COUNT(DISTINCT prospect_id) n FROM dossiers WHERE cc_id=?', [id]));
    add('À présenter', await count("SELECT COUNT(*) n FROM tasks t WHERE t.paused=0 AND t.status='validation_client' AND EXISTS (SELECT 1 FROM client_assignments ca WHERE ca.prospect_id=t.prospect_id AND ca.user_id=?)", [id]), null, 'accent');
    add('En attente client > 48h', await count("SELECT COUNT(*) n FROM tasks t WHERE t.paused=0 AND t.status='validation_client' AND t.updated_at < NOW()-INTERVAL 48 HOUR AND EXISTS (SELECT 1 FROM client_assignments ca WHERE ca.prospect_id=t.prospect_id AND ca.user_id=?)", [id]), 'relancer par un 2e canal', 'warn');
    add('Modifications en cours', await count("SELECT COUNT(*) n FROM tasks t WHERE t.paused=0 AND t.status='modification_demandee' AND EXISTS (SELECT 1 FROM client_assignments ca WHERE ca.prospect_id=t.prospect_id AND ca.user_id=?)", [id]));
    return send({ kpis });
  }
  if (u.role === 'responsable_technique') {
    add('À valider (technique)', await count("SELECT COUNT(*) n FROM tasks WHERE paused=0 AND status='validation_technique'"), 'avant le client', 'accent', '/dashboard/validation');
    add('Tâches en retard', await count(`SELECT COUNT(*) n FROM tasks t WHERE ${LATE_TASKS}`), 'échéance dépassée, pas encore rendues', 'warn', '/dashboard/planning');
    add('Validées ce mois', await count(VALIDATED(THIS_MONTH)), 'par le client ou pour lui', null, '/dashboard/planning');
    add('Validation du 1er coup', await firstTimeRate());
    return send({ kpis, production: await productionLoad(30) });
  }
  if (u.role === 'community_manager') {
    add('Contenus à publier', await count("SELECT COUNT(*) n FROM tasks t WHERE t.paused=0 AND t.status='validee' AND EXISTS (SELECT 1 FROM client_assignments ca WHERE ca.prospect_id=t.prospect_id AND ca.user_id=?)", [id]), null, 'accent');
    add('Publiés ce mois', await count("SELECT COUNT(*) n FROM task_history WHERE user_id=? AND action='publication' AND DATE_FORMAT(created_at,'%Y-%m')=DATE_FORMAT(CURDATE(),'%Y-%m')", [id]));
    add('Clients gérés', await count('SELECT COUNT(*) n FROM client_assignments WHERE user_id=?', [id]));
    return send({ kpis });
  }
  if (u.role === 'finance') {
    const clients = await require('./finance').loadClients();
    const total = (k) => clients.reduce((s, c) => s + c[k], 0);
    const da = (n) => `${n.toLocaleString('fr-FR')} DA`;
    const nb = (n) => `${n} client${n > 1 ? 's' : ''}`;
    const month = ymd().slice(0, 7);
    add('Reste à recevoir', da(total('rest')), nb(clients.filter((c) => c.rest > 0).length), 'accent', '/dashboard/finance');
    add('En retard', da(total('late')), `${nb(clients.filter((c) => c.late > 0).length)} à relancer`, total('late') ? 'warn' : null, '/dashboard/finance?filtre=retard');
    add('Reçu ce mois', da(clients.flatMap((c) => c.payments).filter((p) => p.month === month).reduce((s, p) => s + p.amount, 0)), null, null, '/dashboard/finance');
    add('Personnes affectées sans commission', clients.reduce((s, c) => s + c.team.filter((m) => m.active && !m.commissions.length).length, 0), 'tous clients confondus', null, '/dashboard/finance');
    return send({ kpis });
  }
  if (u.role === 'recouvrement') {
    add('Dossiers à encaisser', await count("SELECT COUNT(*) n FROM dossiers WHERE status='signe' AND (offer_id IS NOT NULL OR EXISTS (SELECT 1 FROM dossier_items i WHERE i.dossier_id=dossiers.id))"), 'confirmez le paiement : la production démarre', 'warn');
    // Échéancier : retards calculés à partir des encaissements réels, et échéances du mois
    const billing = await lateSummary();
    add('Paiements en retard', billing.late_count, billing.late_count ? `${billing.late_amount.toLocaleString('fr-FR')} DA à relancer` : 'aucune échéance passée impayée', billing.late_count ? 'warn' : null, '/dashboard/dossiers?status=retard');
    const suspended = await count('SELECT COUNT(*) n FROM prospects WHERE suspended_at IS NOT NULL');
    if (suspended) add('Clients suspendus', suspended, 'retard de paiement ou client sans réponse', 'warn', '/dashboard/dossiers?status=suspendu');
    add('Échéances du mois', billing.month_due.toLocaleString('fr-FR') + ' DA', `${billing.month_paid.toLocaleString('fr-FR')} DA déjà encaissés`, 'accent', '/dashboard/planning');
    add('Commandes à encaisser', await count("SELECT COUNT(*) n FROM orders WHERE status='recouvrement'"), null, 'accent');
    add('Montant à encaisser', (await count("SELECT COALESCE(SUM(price),0) n FROM orders WHERE status='recouvrement'")).toLocaleString('fr-FR') + ' DA');
    add('Encaissées ce mois', await count("SELECT COUNT(*) n FROM orders WHERE status='payee' AND DATE_FORMAT(created_at,'%Y-%m')=DATE_FORMAT(CURDATE(),'%Y-%m')"));
    return send({ kpis });
  }
  if (u.role === 'client') {
    const p = await one('SELECT p.*, o.name AS offer FROM prospects p LEFT JOIN offers o ON o.id=p.offer_id WHERE client_user_id=?', [id]);
    if (!p) return send({ kpis });
    add('Formule', p.offer || '—');
    add('À valider', await count("SELECT COUNT(*) n FROM tasks WHERE paused=0 AND prospect_id=? AND status='validation_client'", [p.id]), null, 'accent');
    add('Publiés ce mois', await count("SELECT COUNT(*) n FROM tasks WHERE prospect_id=? AND status='publiee' AND DATE_FORMAT(updated_at,'%Y-%m')=DATE_FORMAT(CURDATE(),'%Y-%m')", [p.id]));
    add('Tickets ouverts', await count("SELECT COUNT(*) n FROM tickets WHERE prospect_id=? AND status<>'resolu'", [p.id]));
    // Échéancier du contrat en cours : prochaine facture ou retard
    const last = await one('SELECT id, contract_no FROM dossiers WHERE prospect_id=? AND payment_confirmed_at IS NOT NULL AND status<>\'annule\' ORDER BY id DESC LIMIT 1', [p.id]);
    const b = last ? await billingFor(last.id) : null;
    if (b) {
      add(b.state === 'en_retard' ? 'Paiement en retard' : 'Prochaine échéance',
        b.state === 'en_retard' ? `${b.late_amount.toLocaleString('fr-FR')} DA` : b.next ? `${b.next.rest.toLocaleString('fr-FR')} DA` : 'Soldé',
        b.next ? `le ${b.next.due_date.split('-').reverse().join('/')}${last.contract_no ? ` · contrat N° ${last.contract_no}` : ''}` : null, b.state === 'en_retard' ? 'warn' : null, '/espace-client/projets');
    }
    const pause = require('../suspension').pauseFor(await one('SELECT suspended_at, suspend_reason FROM prospects WHERE client_user_id=? AND suspended_at IS NOT NULL LIMIT 1', [id]));
    delete p.suspend_reason;
    return send({ kpis, client: p, pause });
  }
  // Production (graphiste, photographe, développeur, media buyer)
  add('À faire aujourd’hui', await count("SELECT COUNT(*) n FROM tasks WHERE paused=0 AND assigned_to=? AND due_date<=CURDATE() AND status IN ('a_faire','en_cours','modification_demandee')", [id]), 'retards compris', 'accent', '/dashboard/taches');
  add('Modifications', await count("SELECT COUNT(*) n FROM tasks WHERE paused=0 AND assigned_to=? AND status='modification_demandee'", [id]), null, 'warn');
  add('En retard', await count(`SELECT COUNT(*) n FROM tasks t WHERE t.assigned_to=? AND ${LATE_TASKS}`, [id]), 'échéance dépassée', null, '/dashboard/taches');
  add('En validation', await count("SELECT COUNT(*) n FROM tasks WHERE paused=0 AND assigned_to=? AND status IN ('validation_technique','validation_client')", [id]), 'rendues, en attente de retour');
  add('Validées ce mois', await count(VALIDATED(THIS_MONTH, true), [id]));
  send({ kpis });
}));

async function firstTimeRate() {
  const r = await one("SELECT COUNT(*) total, SUM(modif_count=0) ok FROM tasks WHERE status IN ('validee','publiee')");
  return r.total ? Math.round((Number(r.ok) / r.total) * 100) + ' %' : '—';
}

module.exports = router;
