// Flux client partagé par toutes les routes :
// 1. Demande → un commercial responsable   2. Signature → dossier unique   3. Paiement → production
// 4. Production terminée → dossier livré   5. Extra payé → tâche de production
// Chaque étape prévient la personne qui doit agir ensuite, avec ce qu'elle doit faire.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { q, one } = require('./db');
const { notify, notifyRole, ymd, HttpError } = require('./util');
const { sendAccessEmail } = require('./mailer');
const { CC_STANDBY } = require('./auth');

const OPEN_TASKS = ['a_faire', 'en_cours', 'validation_technique', 'validation_client', 'modification_demandee'];
const SERVICE_TYPES = ['abonnement', 'graphisme', 'photo_video', 'developpement', 'media_buying', 'evenementiel'];
const fmt = (n) => `${Number(n || 0).toLocaleString('fr-FR')} DA`;

// ───────── 1. Demandes : toujours un commercial responsable ─────────
// Le commercial qui connaît déjà la fiche, sinon le sédentaire le moins chargé, sinon le responsable commercial.
async function pickCommercial(prospectId) {
  if (prospectId) {
    const known = await one(
      `SELECT u.id, u.name FROM reports r JOIN users u ON u.id=r.user_id AND u.active=1
       WHERE r.prospect_id=? AND u.role IN ('commercial_sedentaire','commercial_terrain','responsable_commercial')
       ORDER BY r.created_at DESC LIMIT 1`, [prospectId]);
    if (known) return known;
  }
  const free = await one(
    `SELECT u.id, u.name,
       (SELECT COUNT(*) FROM contact_requests r WHERE r.assigned_to=u.id AND r.handled_at IS NULL)
       + (SELECT COUNT(*) FROM carts c WHERE c.assigned_to=u.id AND c.status IN ('recue','contactee','devis_envoye')) AS charge
     FROM users u WHERE u.active=1 AND (u.role='commercial_sedentaire' OR FIND_IN_SET('commercial_sedentaire', u.extra_roles))
     ORDER BY charge, u.id LIMIT 1`);
  if (free) return free;
  return one("SELECT id, name FROM users WHERE active=1 AND (role='responsable_commercial' OR FIND_IN_SET('responsable_commercial', extra_roles)) ORDER BY id LIMIT 1");
}

// Toute nouvelle demande (formulaire, inscription, panier) : une ligne dans « Demandes » et un commercial responsable
async function newLead({ prospectId, name, company, phone, email, offer = null, message = null, origin, link = '/dashboard/demandes' }) {
  const who = await pickCommercial(prospectId);
  await q('INSERT INTO contact_requests (name, company, phone, email, offer, message, prospect_id, assigned_to) VALUES (?,?,?,?,?,?,?,?)',
    [name, company || null, phone || null, email || null, offer, message, prospectId || null, who?.id || null]);
  const label = company || name;
  if (who) {
    await notify(who.id, `À rappeler sous 24 h : ${label}${phone ? ` (${phone})` : ''} · ${origin}. Déclarez ensuite l’appel dans Reporting.`, link);
  } else {
    await notifyRole(['responsable_commercial', 'admin'], `${origin} : ${label}, aucun commercial disponible. Attribuez la demande.`, '/dashboard/demandes');
  }
  return who;
}

// Une demande est traitée dès qu'un appel ou une visite est déclaré sur la fiche
async function markLeadHandled(prospectId) {
  if (prospectId) await q('UPDATE contact_requests SET handled_at=NOW() WHERE prospect_id=? AND handled_at IS NULL', [prospectId]);
}

// Le panier (devis) suit son dossier : le client voit sur sa page de suivi l'étape réelle
async function cartStep(dossierId, status, note) {
  const carts = await q("SELECT id FROM carts WHERE dossier_id=? AND status NOT IN ('livree','annulee') AND status<>?", [dossierId, status]);
  for (const c of carts) {
    await q('UPDATE carts SET status=? WHERE id=?', [status, c.id]);
    await q('INSERT INTO cart_events (cart_id, status, note) VALUES (?,?,?)', [c.id, status, note]);
  }
}

async function logDossier(dossierId, userId, status, note = null) {
  await q('INSERT INTO dossier_history (dossier_id, user_id, status, note) VALUES (?,?,?,?)', [dossierId, userId, status, note]);
}

// Formule sur mesure : quotas mensuels sur mesure (posts, stories, reels, prix) et services choisis avec leur nombre.
// Elle est enregistrée comme une formule propre au dossier, jamais affichée sur le site.
const int = (v, max = 100000000) => Math.min(max, Math.max(0, parseInt(v, 10) || 0));
// Services choisis avec leur nombre (catalogue ou libres) : lignes propres et prix recalculés
async function parseItems(raw) {
  const items = [];
  for (const it of (Array.isArray(raw) ? raw : []).slice(0, 40)) {
    const qty = Math.max(1, int(it.quantity, 999));
    const sv = it.service_id ? await one('SELECT id, name, price FROM services WHERE id=?', [it.service_id]) : null;
    const label = String(sv?.name || it.label || '').trim().slice(0, 160);
    if (!label) continue;
    const unit = it.unit_price !== undefined && it.unit_price !== '' ? int(it.unit_price) : (sv?.price || 0);
    items.push({ service_id: sv?.id || null, label, quantity: qty, unit_price: unit, total: unit * qty });
  }
  return items;
}

// Remplace les services du dossier ; renvoie les lignes nouvelles (pour créer leurs tâches si la production a démarré)
async function saveItems(dossierId, items) {
  // Comparé par nom : changer le nombre ou le prix d'un service ne recrée pas sa tâche
  const before = await q('SELECT label FROM dossier_items WHERE dossier_id=?', [dossierId]);
  const pool = before.map((i) => i.label);
  const added = items.filter((i) => { const k = pool.indexOf(i.label); if (k >= 0) { pool.splice(k, 1); return false; } return true; });
  await q('DELETE FROM dossier_items WHERE dossier_id=?', [dossierId]);
  for (const i of items) {
    await q('INSERT INTO dossier_items (dossier_id, service_id, label, quantity, unit_price, total) VALUES (?,?,?,?,?,?)', [dossierId, i.service_id, i.label, i.quantity, i.unit_price, i.total]);
  }
  return added;
}

// Réseaux sociaux proposés dans une formule sur mesure (liste fermée, dans cet ordre)
const NETWORKS = ['Facebook', 'Instagram', 'TikTok', 'LinkedIn', 'YouTube', 'Snapchat', 'X (Twitter)', 'Google Business'];
function cleanNetworks(v) {
  const list = Array.isArray(v) ? v : String(v || '').split(',');
  const wanted = list.map((x) => String(x).trim().toLowerCase());
  return NETWORKS.filter((n) => wanted.includes(n.toLowerCase())).join(', ') || null;
}

async function saveCustomOffer(d, c = {}) {
  const posts = int(c.posts_month, 999), stories = int(c.stories_month, 999), reels = int(c.reels_month, 999);
  const price = int(c.price_month);
  const items = await parseItems(c.items);
  if (!posts && !stories && !reels && !items.length) throw new HttpError(400, 'Formule sur mesure vide : indiquez des quotas mensuels ou des services');
  const networks = cleanNetworks(c.networks);
  const features = [posts && `${posts} posts`, stories && `${stories} stories`, reels && `${reels} reels`, ...items.map((i) => `${i.quantity} × ${i.label}`), networks && `Réseaux : ${networks}`].filter(Boolean).join(' · ');
  const existing = await one('SELECT id FROM offers WHERE custom_dossier_id=?', [d.id]);
  let offerId = existing?.id;
  if (offerId) {
    await q('UPDATE offers SET price_month=?, posts_month=?, stories_month=?, reels_month=?, networks=?, features=? WHERE id=?', [price, posts, stories, reels, networks, features, offerId]);
  } else {
    const r = await q(
      `INSERT INTO offers (code, name, price_month, posts_month, stories_month, reels_month, networks, features, active, sort_order, custom_dossier_id)
       VALUES (?, 'Formule sur mesure', ?, ?, ?, ?, ?, ?, 0, 999, ?)`,
      [`perso-${d.id}-${Date.now().toString(36)}`.slice(0, 30), price, posts, stories, reels, networks, features, d.id]);
    offerId = r.insertId;
  }
  const added = await saveItems(d.id, items);
  return { offerId, price, once: items.reduce((sum, i) => sum + i.total, 0), added };
}

// Une formule sur mesure a-t-elle un contenu (quotas ou services) ?
const hasCustom = (c) => !!c && (int(c.posts_month) + int(c.stories_month) + int(c.reels_month) > 0 || (Array.isArray(c.items) && c.items.some((i) => i.service_id || String(i.label || '').trim())));

// ───────── Numéro de contrat ─────────
// Un seul compteur pour toute l'équipe (bureau et terrain) : dernier numéro + 1. Le commercial peut saisir
// le numéro écrit sur le contrat papier ; s'il est déjà pris, le CRM le refuse et donne le prochain libre.
async function nextContractNo() {
  const r = await one('SELECT MAX(contract_no) n FROM dossiers');
  return (Number(r?.n) || 0) + 1;
}

async function setContractNo(dossierId, wanted = null) {
  if (wanted !== null && wanted !== undefined && String(wanted).trim() !== '') {
    const n = parseInt(wanted, 10);
    if (!(n > 0)) throw new HttpError(400, 'Numéro de contrat invalide');
    const taken = await one('SELECT d.id, p.name FROM dossiers d JOIN prospects p ON p.id=d.prospect_id WHERE d.contract_no=? AND d.id<>?', [n, dossierId]);
    if (taken) throw new HttpError(409, `Le contrat N° ${n} est déjà attribué à ${taken.name}. Prochain numéro libre : ${await nextContractNo()}.`);
    await q('UPDATE dossiers SET contract_no=? WHERE id=?', [n, dossierId]);
    return n;
  }
  const cur = await one('SELECT contract_no FROM dossiers WHERE id=?', [dossierId]);
  if (cur?.contract_no) return cur.contract_no;
  // Deux signatures au même instant : le second prend le numéro suivant
  for (let i = 0; i < 5; i++) {
    const n = await nextContractNo();
    try {
      await q('UPDATE dossiers SET contract_no=? WHERE id=? AND contract_no IS NULL', [n, dossierId]);
      return n;
    } catch (e) { if (e.code !== 'ER_DUP_ENTRY') throw e; }
  }
  throw new HttpError(409, 'Numéro de contrat indisponible, réessayez');
}

// ───────── Accès client ─────────
// À la signature, le client reçoit son compte (espace client) avec un mot de passe temporaire,
// à changer à la première connexion. Il suit ses projets, valide ses contenus, voit ses factures et dépose ses documents.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
function tempPassword() {
  const b = crypto.randomBytes(10);
  return Array.from(b, (x) => ALPHABET[x % ALPHABET.length]).join('');
}

// E-mail du client corrigé (faute de frappe) : sa fiche et l'identifiant de son espace client changent ensemble
async function changeClientEmail(prospectId, raw) {
  const email = String(raw || '').toLowerCase().trim();
  if (!EMAIL_RE.test(email) || email.length > 160) throw new HttpError(400, 'Adresse e-mail invalide');
  const p = await one('SELECT id, email, client_user_id FROM prospects WHERE id=?', [prospectId]);
  if (!p) throw new HttpError(404, 'Fiche introuvable');
  if (p.client_user_id) {
    const other = await one('SELECT id, role FROM users WHERE email=? AND id<>?', [email, p.client_user_id]);
    if (other) throw new HttpError(409, other.role === 'client' ? 'Cet e-mail est déjà l’identifiant d’un autre client' : 'Cet e-mail appartient à un membre de l’équipe');
    await q('UPDATE users SET email=? WHERE id=?', [email, p.client_user_id]);
  }
  await q('UPDATE prospects SET email=? WHERE id=?', [email, p.id]);
  return { email, before: p.email, account: !!p.client_user_id };
}

// reset : nouveau mot de passe temporaire pour un compte existant (client qui l'a perdu ou jamais reçu)
async function ensureClientAccount(prospectId, { email: given = null, reset = false } = {}) {
  const p = await one('SELECT * FROM prospects WHERE id=?', [prospectId]);
  if (!p) throw new HttpError(404, 'Fiche introuvable');
  let email = String(given || '').toLowerCase().trim();
  if (email && !EMAIL_RE.test(email)) throw new HttpError(400, 'Adresse e-mail du client invalide');
  if (email && email !== p.email) await q('UPDATE prospects SET email=? WHERE id=?', [email, p.id]);
  let user = p.client_user_id ? await one('SELECT id, name, email, role, last_login_at FROM users WHERE id=?', [p.client_user_id]) : null;
  if (user && !reset) return { status: 'exists', email: user.email };
  if (!email) email = user?.email || String(p.email || '').toLowerCase().trim();
  if (!EMAIL_RE.test(email)) return { status: 'no_email' };
  if (!user) {
    const same = await one('SELECT id, name, email, role FROM users WHERE email=?', [email]);
    if (same && same.role !== 'client') throw new HttpError(409, 'Cet e-mail appartient à un membre de l’équipe : indiquez l’e-mail du client');
    if (same) {
      // Le client avait déjà un compte (inscrit sur le site) : on le rattache simplement à sa fiche
      await q('UPDATE prospects SET client_user_id=? WHERE id=?', [same.id, p.id]);
      if (!reset) return { status: 'linked', email };
      user = same;
    }
  }
  const password = tempPassword();
  const hash = await bcrypt.hash(password, 10);
  let status = 'reset';
  if (!user) {
    const r = await q(
      "INSERT INTO users (name, email, password_hash, must_change_password, role, account_type, company, phone, address) VALUES (?,?,?,1,'client','entreprise',?,?,?)",
      [String(p.contact_name || p.name).slice(0, 120), email, hash, p.name, p.phone || null, p.address || null]);
    await q('UPDATE prospects SET client_user_id=? WHERE id=?', [r.insertId, p.id]);
    user = { id: r.insertId, name: p.contact_name || p.name, email };
    status = 'created';
  } else {
    await q('UPDATE users SET password_hash=?, must_change_password=1, active=1 WHERE id=?', [hash, user.id]);
  }
  const emailed = await sendAccessEmail({ name: user.name, email }, password);
  return { status, email, password, emailed };
}

// ───────── 2. Signature : un seul geste, depuis le reporting, un deal ou un devis ─────────
// Exige la formule et les documents ; un dossier déjà signé et pas encore payé est réutilisé (pas de doublon).
async function signClient(prospectId, userId, { documents_url, offer_id, service_type, custom = null, extras = null, cartId = null, engagement_months = null, file_ids = null, contract_no = null, client_email = null } = {}) {
  const docs = String(documents_url || '').trim();
  const files = [].concat(file_ids || []).map(Number).filter(Boolean);
  // Contrat et documents : facultatifs à la signature, on complète le dossier après (rappel au signataire et à la Direction)
  const noDocs = !docs && !files.length;
  if (contract_no && String(contract_no).trim()) {
    // Numéro déjà pris : refusé avant tout enregistrement
    const n = parseInt(contract_no, 10);
    if (!(n > 0)) throw new HttpError(400, 'Numéro de contrat invalide');
    const taken = await one("SELECT p.name FROM dossiers d JOIN prospects p ON p.id=d.prospect_id WHERE d.contract_no=? AND NOT (d.prospect_id=? AND d.status='signe')", [n, prospectId]);
    if (taken) throw new HttpError(409, `Le contrat N° ${n} est déjà attribué à ${taken.name}. Prochain numéro libre : ${await nextContractNo()}.`);
  }
  if (!offer_id) throw new HttpError(400, 'Choisissez la formule signée : un pack ou une formule sur mesure');
  const p = await one('SELECT * FROM prospects WHERE id=?', [prospectId]);
  if (!p) throw new HttpError(404, 'Fiche introuvable');
  let offer = null;
  if (offer_id !== 'custom') {
    offer = await one('SELECT * FROM offers WHERE id=? AND custom_dossier_id IS NULL', [offer_id]);
    if (!offer) throw new HttpError(400, 'Formule inconnue');
  }
  // Prestation précisée à la signature ; sinon abonnement (et inchangée si le dossier existe déjà)
  const given = SERVICE_TYPES.includes(service_type) ? service_type : null;
  const type = given || 'abonnement';
  const signer = await one('SELECT name, role FROM users WHERE id=?', [userId]);
  const cart = cartId ? await one('SELECT * FROM carts WHERE id=?', [cartId]) : null;
  // Période d'engagement : choisie à la signature, sinon reprise du devis (durée de la formule)
  const cartMonths = cart ? (await one("SELECT months FROM cart_items WHERE cart_id=? AND kind IN ('offer','custom') LIMIT 1", [cart.id]))?.months : null;
  const engagement = [1, 3, 6, 12].includes(Number(engagement_months)) ? Number(engagement_months) : (cartMonths || null);
  const services = cart ? await q("SELECT ref, label, quantity, unit_price, total FROM cart_items WHERE cart_id=? AND kind='service'", [cart.id]) : [];
  // Formule sur mesure définie dès la signature : quotas, services et prix choisis par le commercial
  const sur = !offer && hasCustom(custom);
  // Pack + services en plus choisis par le commercial (en plus de ceux du devis)
  const extraItems = offer ? await parseItems(extras) : [];
  const once = sur ? 0 : services.reduce((s, i) => s + i.total, 0) + extraItems.reduce((s, i) => s + i.total, 0);
  const amount = (offer ? offer.price_month : 0) + once;

  await q("UPDATE prospects SET label='client', documents_url=COALESCE(NULLIF(?, ''), documents_url), offer_id=COALESCE(?, offer_id) WHERE id=?", [docs, type === 'abonnement' ? offer?.id || null : null, prospectId]);
  const title = `${p.name} · ${offer ? `Formule ${offer.name}` : 'Formule sur mesure'}`;
  // Même commande signée une seconde fois (même n° de contrat, ou même type de prestation) : on complète son dossier.
  // Une autre commande pas encore payée (un logo, puis un abonnement) garde le sien : rien ne se cumule.
  const wantedNo = parseInt(contract_no, 10) || 0;
  const existing = await one(
    `SELECT id FROM dossiers d WHERE prospect_id=? AND status='signe' AND (COALESCE(contract_no, -1)=?
       OR (NOT (offer_id IS NULL AND EXISTS (SELECT 1 FROM dossier_items i WHERE i.dossier_id=d.id)) AND (? IS NULL OR offer_id IS NULL OR service_type=?)))
     ORDER BY COALESCE(contract_no, -1)=? DESC, id DESC LIMIT 1`, [prospectId, wantedNo, given, given, wantedNo]);
  let dossierId;
  if (existing) {
    dossierId = existing.id;
    await q('UPDATE dossiers SET offer_id=COALESCE(?, offer_id), service_type=COALESCE(?, service_type), title=?, amount=GREATEST(amount, ?), engagement_months=COALESCE(?, engagement_months) WHERE id=?', [offer?.id || null, given, title, amount, engagement, dossierId]);
    await logDossier(dossierId, userId, 'signe', cart ? `Devis ${cart.code} confirmé` : 'Signature confirmée');
  } else {
    const r = await q(
      "INSERT INTO dossiers (prospect_id, offer_id, title, service_type, signed_by, status, amount, engagement_months, payment_mode) VALUES (?,?,?,?,?, 'signe', ?, ?, ?)",
      [prospectId, offer?.id || null, title, type, userId, amount, engagement, signer?.role === 'commercial_terrain' ? 'terrain' : 'bureau']);
    dossierId = r.insertId;
    await logDossier(dossierId, userId, 'signe', cart ? `Signature commerciale · devis ${cart.code}` : 'Signature commerciale');
  }
  const contractNo = await setContractNo(dossierId, contract_no);
  // Photos et PDF du contrat déposés pendant la signature : rattachés au client et à son dossier
  const { attachPending } = require('./routes/files');
  await attachPending(files, prospectId, dossierId, userId);
  let customAmount = 0;
  if (sur) {
    // La formule sur mesure devient la formule du dossier (ses services sont enregistrés avec elle)
    const saved = await saveCustomOffer({ id: dossierId }, custom);
    customAmount = saved.price + saved.once;
    await q('UPDATE dossiers SET offer_id=?, amount=? WHERE id=?', [saved.offerId, customAmount, dossierId]);
    if (type === 'abonnement') await q('UPDATE prospects SET offer_id=? WHERE id=?', [saved.offerId, prospectId]);
  }
  // Services ponctuels du devis (avec une formule du catalogue) : ils deviennent des tâches au paiement
  for (const s of sur ? [] : services) {
    await q('INSERT INTO dossier_items (dossier_id, service_id, label, quantity, unit_price, total) VALUES (?,?,?,?,?,?)',
      [dossierId, Number(s.ref) || null, s.label, s.quantity, s.unit_price, s.total]);
  }
  for (const i of extraItems) {
    await q('INSERT INTO dossier_items (dossier_id, service_id, label, quantity, unit_price, total) VALUES (?,?,?,?,?,?)',
      [dossierId, i.service_id, i.label, i.quantity, i.unit_price, i.total]);
  }
  if (cart) {
    await q("UPDATE carts SET status='confirmee', dossier_id=?, assigned_to=COALESCE(assigned_to, ?) WHERE id=?", [dossierId, userId, cart.id]);
    await q("INSERT INTO cart_events (cart_id, status, note, user_id) VALUES (?, 'confirmee', 'Devis confirmé : votre dossier est ouvert, la production démarre dès réception du paiement', ?)", [cart.id, userId]);
  } else {
    // Un devis en cours pour ce client est confirmé par la même signature
    const open = await one("SELECT id, code FROM carts WHERE prospect_id=? AND status IN ('recue','contactee','devis_envoye') ORDER BY id DESC LIMIT 1", [prospectId]);
    if (open) {
      await q("UPDATE carts SET status='confirmee', dossier_id=? WHERE id=?", [dossierId, open.id]);
      await q("INSERT INTO cart_events (cart_id, status, note, user_id) VALUES (?, 'confirmee', 'Devis confirmé : la production démarre dès réception du paiement', ?)", [open.id, userId]);
    }
  }
  await markLeadHandled(prospectId);
  if (noDocs) {
    await logDossier(dossierId, userId, 'signe', 'Signé sans contrat ni documents : à compléter');
    await notify(userId, `${p.name} : ajoutez le contrat signé et les documents dans son dossier (N° ${contractNo}).`, '/dashboard/dossiers');
  }
  // Accès à l'espace client : créé tout de suite, envoyé par e-mail (et affiché au commercial pour le transmettre)
  let access = null;
  try { access = await ensureClientAccount(prospectId, { email: client_email }); } catch (e) { access = { status: 'error', error: e.message }; }
  if (access.status === 'no_email') {
    await notify(userId, `${p.name} : ajoutez l’e-mail du client dans son dossier pour lui créer son accès à l’espace client.`, '/dashboard/dossiers');
  }
  if (offer || sur) {
    await notifyRole(['recouvrement', 'responsable_communication'],
      `Encaisser : ${p.name}, ${offer ? `formule ${offer.name}` : 'formule sur mesure'}, ${fmt(sur ? customAmount : amount)}. Confirmez le paiement dans le dossier : la production démarre aussitôt.`, '/dashboard/dossiers');
  } else {
    await notifyRole('responsable_communication',
      `Signé : ${p.name}, formule sur mesure. Définissez-la dans le dossier (quotas, services, prix), puis le paiement pourra être confirmé.`, '/dashboard/dossiers');
  }
  return { dossierId, contractNo, access };
}

// ───────── 5. Tâche de production pour un service ponctuel (devis, formule sur mesure, extra) ─────────
// Le métier est déduit du nom du service ; le responsable technique peut réattribuer.
function serviceJob(label) {
  const s = String(label).toLowerCase();
  if (/shooting|photo/.test(s)) return { role: 'photographe', type: 'photo' };
  if (/vid[ée]o|tournage|montage/.test(s)) return { role: 'photographe', type: 'video' };
  if (/reel/.test(s)) return { role: 'graphiste', type: 'reel' };
  if (/site|page|web|boutique|application|automatisation|whatsapp|google/.test(s)) return { role: 'developpeur', type: 'dev' };
  return { role: 'graphiste', type: 'conception' };
}

async function createServiceTask({ prospectId, dossierId, label, quantity = 1, byUserId = null, origin = 'Service', due = null, description = '' }) {
  const job = serviceJob(label);
  const p = await one('SELECT name FROM prospects WHERE id=?', [prospectId]);
  let who = await one(
    `SELECT u.id, u.name FROM client_assignments ca JOIN users u ON u.id=ca.user_id AND u.active=1
     WHERE ca.prospect_id=? AND ca.role=? LIMIT 1`, [prospectId, job.role]);
  if (!who) {
    who = await one(
      `SELECT u.id, u.name FROM users u WHERE u.active=1 AND (u.role=? OR FIND_IN_SET(?, u.extra_roles))
       ORDER BY (SELECT COUNT(*) FROM tasks t WHERE t.assigned_to=u.id AND t.status IN (?)), u.id LIMIT 1`, [job.role, job.role, OPEN_TASKS]);
    if (who) await q('INSERT IGNORE INTO client_assignments (prospect_id, user_id, role, assigned_by) VALUES (?,?,?,?)', [prospectId, who.id, job.role, byUserId]);
  }
  if (!who) {
    await notifyRole(['responsable_technique', 'admin'], `${origin} à produire pour ${p?.name} : ${label}. Aucun ${job.role} disponible, créez la tâche à la main.`, '/dashboard/taches');
    return null;
  }
  const theme = `${quantity > 1 ? `${quantity} × ` : ''}${label} · ${p?.name}`.slice(0, 200);
  const r = await q(
    `INSERT INTO tasks (prospect_id, dossier_id, assigned_to, type, theme, brief, priority, due_date) VALUES (?,?,?,?,?,?,1,?)`,
    [prospectId, dossierId || null, who.id, job.type, theme, `${description ? `${description}\n\n` : ''}${origin} payé par le client. Réalisez-le puis déposez le lien : il part en validation.`, due && due > ymd() ? due : ymd()]);
  await q("INSERT INTO task_history (task_id, user_id, action, status, note) VALUES (?,?, 'creation_manuelle', 'a_faire', ?)", [r.insertId, byUserId, origin]);
  await notify(who.id, `Nouvelle tâche (${p?.name}) : ${theme}. Réalisez-la puis déposez le lien dans Mes tâches.`, '/dashboard/taches');
  await require('./suspension').syncPaused(prospectId);
  return r.insertId;
}

// Un dossier livré qui reçoit du nouveau travail repasse en production
async function reopenDossier(dossierId, note) {
  const r = await q("UPDATE dossiers SET status='creation_en_cours' WHERE id=? AND status='livre'", [dossierId]);
  if (r.affectedRows) await logDossier(dossierId, null, 'creation_en_cours', note);
}

// ───────── Lancement à une date choisie par le client ─────────
// Rappels au responsable communication, à la direction et au community manager : 7, 3 et 1 jours avant, puis le jour même.
async function remindLaunches(today = ymd()) {
  const rows = await q(
    `SELECT d.id, d.prospect_id, d.title, d.launch_date, d.status, d.payment_status, DATEDIFF(d.launch_date, ?) AS days FROM dossiers d
     WHERE d.launch_date IS NOT NULL AND d.status<>'annule' AND NOT EXISTS (SELECT 1 FROM prospects p WHERE p.id=d.prospect_id AND p.suspended_at IS NOT NULL) AND DATEDIFF(d.launch_date, ?) IN (7,3,1,0)`, [today, today]);
  for (const d of rows) {
    const when = d.days === 0 ? 'aujourd’hui' : d.days === 1 ? 'demain' : `dans ${d.days} jours`;
    const msg = `Lancement ${when} (${String(d.launch_date).slice(0, 10).split('-').reverse().join('/')}) : ${d.title}.${d.payment_status === 'paye' ? ' Vérifiez que tout est prêt.' : ' Attention, le paiement n’est pas encore confirmé.'}`;
    if (await one('SELECT id FROM notifications WHERE message=? LIMIT 1', [msg])) continue;
    const cms = await q("SELECT user_id FROM client_assignments WHERE prospect_id=? AND role='community_manager'", [d.prospect_id]);
    const bosses = await q("SELECT id FROM users WHERE active=1 AND (role IN ('responsable_communication','admin') OR FIND_IN_SET('responsable_communication', extra_roles))");
    await notify([...bosses.map((u) => u.id), ...cms.map((c) => c.user_id)], msg, '/dashboard/dossiers');
  }
}

// ───────── 4. Livraison automatique ─────────
// Abonnement : livré quand les quotas du mois sont produits, validés par le client et publiés.
// Autres prestations (logo, site, shooting…) : livré quand toutes les tâches du dossier sont validées.
// Chaque dossier ne compte que ses propres tâches : deux prestations d'un même client ne se mélangent pas.
async function checkDelivery(dossierId) {
  const d = await one(
    `SELECT d.*, p.name AS client_name, p.client_user_id, o.posts_month, o.stories_month, o.reels_month
     FROM dossiers d JOIN prospects p ON p.id=d.prospect_id LEFT JOIN offers o ON o.id=d.offer_id WHERE d.id=?`, [dossierId]);
  if (!d || d.status !== 'creation_en_cours') return false;
  const monthly = d.service_type === 'abonnement';
  const hasCm = await one("SELECT 1 AS x FROM client_assignments WHERE prospect_id=? AND role='community_manager'", [d.prospect_id]);
  const scope = monthly
    ? "AND DATE_FORMAT(t.due_date,'%Y-%m')=DATE_FORMAT(CURDATE(),'%Y-%m') AND (t.dossier_id=? OR t.dossier_id IS NULL)"
    : 'AND (t.dossier_id=? OR (t.dossier_id IS NULL AND t.created_at>=?))';
  const s = await one(
    `SELECT COUNT(*) total, SUM(t.status IN (?)) open, SUM(t.status='validee' AND t.type<>'dev') to_publish,
       SUM(t.type='conception') posts, SUM(t.type='story') stories, SUM(t.type='reel') reels
     FROM tasks t WHERE t.prospect_id=? ${scope}`,
    monthly ? [OPEN_TASKS, d.prospect_id, d.id] : [OPEN_TASKS, d.prospect_id, d.id, d.created_at]);
  if (!Number(s.total) || Number(s.open) > 0) return false;
  if (monthly && hasCm && Number(s.to_publish) > 0) return false;
  if (monthly) {
    // Abonnement : le mois est livré quand tout le calendrier éditorial validé est produit ;
    // sans calendrier validé pour le mois, rien n'est livré
    const cal = await one("SELECT id FROM editorial_calendars WHERE dossier_id=? AND month=DATE_FORMAT(CURDATE(),'%Y-%m') AND status='valide'", [d.id]);
    if (!cal) return false;
    const c = await one(
      `SELECT COUNT(*) n, SUM(t.id IS NULL OR t.status NOT IN ('validee','publiee') OR (? AND t.status='validee' AND t.type<>'dev')) waiting
       FROM editorial_items i LEFT JOIN tasks t ON t.id=i.task_id WHERE i.calendar_id=?`, [hasCm ? 1 : 0, cal.id]);
    if (!Number(c.n) || Number(c.waiting) > 0) return false;
  }

  const month = new Date().toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  await q("UPDATE dossiers SET status='livre' WHERE id=?", [d.id]);
  await logDossier(d.id, null, 'livre', monthly ? `Production de ${month} terminée : ${s.total} contenus validés` : `Toutes les tâches sont validées (${s.total})`);
  await cartStep(d.id, 'livree', monthly ? `Production de ${month} livrée` : 'Prestation livrée');
  if (d.client_user_id) {
    await notify(d.client_user_id, monthly
      ? `Votre production de ${month} est livrée : ${s.total} contenus validés${hasCm ? ' et publiés' : ''}. Merci de votre confiance !`
      : `Votre projet est livré : ${d.title}. Une question ? Écrivez-nous depuis Support.`, '/espace-client/projets');
  }
  if (d.signed_by) {
    await notify(d.signed_by, monthly
      ? `Mois livré pour ${d.client_name} : appelez le client pour son avis et préparez le renouvellement de la formule.`
      : `Projet livré pour ${d.client_name} : appelez le client pour son avis et proposez-lui un extra ou un abonnement.`, '/dashboard/dossiers');
  }
  const delivered = `${d.client_name} : ${monthly ? `production de ${month}` : 'projet'} livré, dossier passé en Livré.`;
  if (CC_STANDBY) await notifyRole('responsable_communication', delivered, '/dashboard/dossiers');
  else if (d.cc_id) await notify(d.cc_id, delivered, '/dashboard/dossiers');
  return true;
}

async function checkDeliveryForProspect(prospectId) {
  const rows = await q("SELECT id FROM dossiers WHERE prospect_id=? AND status='creation_en_cours'", [prospectId]);
  for (const r of rows) await checkDelivery(r.id);
}

// ───────── Dossier administratif du client ─────────
// Pièces déposées par le client depuis son profil après la signature (catégorie « administratif »)
const ADMIN_DOCS = {
  rc: 'Registre de commerce',
  nif: 'NIF (identification fiscale)',
  nis: 'NIS (identification statistique)',
  ai: 'Article d’imposition',
  identite: 'Pièce d’identité du gérant',
  statuts: 'Statuts de la société',
  autre: 'Autre pièce',
};
const requiredDocs = (accountType) => (accountType === 'particulier' ? ['identite'] : ['rc', 'nif', 'nis', 'ai', 'identite']);
async function adminDocsState(prospectId) {
  const p = await one('SELECT u.account_type FROM prospects p LEFT JOIN users u ON u.id=p.client_user_id WHERE p.id=?', [prospectId]);
  const have = (await q("SELECT DISTINCT doc_type FROM client_files WHERE prospect_id=? AND category='administratif' AND doc_type IS NOT NULL", [prospectId])).map((r) => r.doc_type);
  const required = requiredDocs(p?.account_type);
  return { account_type: p?.account_type || 'entreprise', required, have, missing: required.filter((k) => !have.includes(k)) };
}

module.exports = {
  NETWORKS, cleanNetworks,
  ADMIN_DOCS, requiredDocs, adminDocsState,
  OPEN_TASKS, SERVICE_TYPES, fmt, nextContractNo, setContractNo, ensureClientAccount, changeClientEmail, saveCustomOffer, hasCustom, parseItems, saveItems, pickCommercial, newLead, markLeadHandled, cartStep, logDossier,
  remindLaunches, signClient, serviceJob, createServiceTask, reopenDossier, checkDelivery, checkDeliveryForProspect,
};
