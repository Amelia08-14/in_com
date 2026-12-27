// Paniers du site : le visiteur compose son panier (formule, services, prestations sur devis),
// l'envoie, reçoit un code de suivi (IC-XXXXXX) et suit l'avancement sur /suivi/<code>.
// Les prix sont recalculés ici depuis la base : le navigateur n'envoie que des références.
const crypto = require('crypto');
const { q, one } = require('../db');
const { auth, allow } = require('../auth');
const { notify, notifyRole, wrap, HttpError } = require('../util');
const { quotePdf } = require('../quotePdf');
const { isEmailConfigured, sendRawEmail } = require('../mailer');
const { renderEmail, emailButton, emailPanel, escapeHtml, site } = require('../emailing/layout');
const { newLead, markLeadHandled, signClient, cleanNetworks } = require('../flow');

// Prestations sur devis (pas de prix public)
const DEVIS = {
  strategie: 'Stratégie marketing',
  media_physique: 'Media buying physique',
  identite: 'Design et identité visuelle',
  audiovisuel: 'Production audiovisuelle',
  evenementiel: 'Événementiel et grands spectacles',
  meta_ads: 'Campagnes Meta Ads (gestion mensuelle)',
};

const STATUS = ['recue', 'contactee', 'devis_envoye', 'confirmee', 'en_production', 'livree', 'annulee'];
// Devis : l'équipe commerciale, et aussi la responsable communication pour les clients qu'elle suit elle-même
const STAFF = ['admin', 'responsable_commercial', 'commercial_sedentaire', 'commercial_terrain', 'responsable_communication'];

// Code lisible au téléphone : pas de 0/O ni de 1/I
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() {
  const b = crypto.randomBytes(6);
  return 'IC-' + [...b].map((x) => ALPHA[x % ALPHA.length]).join('');
}

// Description d'une prestation, écrite par l'équipe et lue par le client (retours à la ligne gardés)
function cleanDescription(v) {
  const text = String(v || '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (text.length > 1000 || text.split('\n').length > 25) throw new HttpError(400, 'Description trop longue : 1 000 caractères et 25 lignes maximum par prestation');
  return text || null;
}

const qty999 = (v) => Math.min(999, Math.max(0, parseInt(v, 10) || 0));

// allowCustom : saisie par l'équipe, qui choisit les prix et les descriptions.
// Le client peut composer une formule sur mesure (quotas, réseaux, durée), mais sans prix : l'équipe la chiffre avant l'envoi.
async function priceItems(raw, { allowCustom = false } = {}) {
  if (!Array.isArray(raw) || raw.length === 0) throw new HttpError(400, 'Le panier est vide');
  if (raw.length > 30) throw new HttpError(400, 'Panier trop volumineux');
  const items = [];
  for (const it of raw) {
    const qty = Math.min(50, Math.max(1, parseInt(it.quantity, 10) || 1));
    const description = allowCustom ? cleanDescription(it.description) : null;
    if (it.kind === 'offer') {
      const o = await one('SELECT * FROM offers WHERE code=? AND active=1', [String(it.ref)]);
      if (!o) throw new HttpError(400, 'Formule inconnue');
      const months = [3, 6].includes(Number(it.months)) ? Number(it.months) : 6;
      items.push({ kind: 'offer', ref: o.code, label: `Formule ${o.name}, ${months} mois`, months, quantity: 1, unit_price: o.price_month, total: o.price_month * months });
    } else if (it.kind === 'service' && it.ref === 'libre') {
      // Service écrit à la main par l'équipe (hors catalogue) : nom, nombre et prix choisis
      if (!allowCustom) throw new HttpError(400, 'Service inconnu');
      const label = String(it.label || '').trim().replace(/\s+/g, ' ').slice(0, 160);
      const price = Math.min(100000000, Math.max(0, parseInt(it.unit_price, 10) || 0));
      if (label.length < 2) throw new HttpError(400, 'Service écrit à la main : indiquez son nom');
      if (!price) throw new HttpError(400, `Service « ${label} » : indiquez son prix`);
      items.push({ kind: 'service', ref: 'libre', label, description, months: null, quantity: qty, unit_price: price, total: price * qty });
    } else if (it.kind === 'service') {
      const s = await one('SELECT * FROM services WHERE id=? AND active=1', [Number(it.ref)]);
      if (!s) throw new HttpError(400, 'Service inconnu');
      items.push({ kind: 'service', ref: String(s.id), label: s.name, description, months: null, quantity: qty, unit_price: s.price, total: s.price * qty });
    } else if (it.kind === 'custom') {
      // Formule sur mesure : nombre de posts, stories et reels par mois, réseaux et durée ; prix mensuel fixé par l'équipe seulement
      const posts = qty999(it.posts_month), stories = qty999(it.stories_month), reels = qty999(it.reels_month);
      const price = allowCustom ? Math.min(100000000, Math.max(0, parseInt(it.unit_price, 10) || 0)) : 0;
      if (!posts && !stories && !reels) throw new HttpError(400, 'Formule sur mesure : indiquez au moins un nombre de posts, stories ou reels');
      if (allowCustom && !price) throw new HttpError(400, 'Formule sur mesure : indiquez le prix mensuel');
      const months = [1, 3, 6, 12].includes(Number(it.months)) ? Number(it.months) : 6;
      const parts = [posts && `${posts} post${posts > 1 ? 's' : ''}`, stories && `${stories} ${stories > 1 ? 'stories' : 'story'}`, reels && `${reels} reel${reels > 1 ? 's' : ''}`].filter(Boolean).join(' · ');
      const networks = cleanNetworks(it.networks);
      items.push({ kind: 'custom', ref: 'custom', label: `Formule sur mesure : ${parts}${networks ? ` (${networks})` : ''}, ${months} mois`.slice(0, 160), months, quantity: 1, unit_price: price, total: price * months,
        description, posts_month: posts, stories_month: stories, reels_month: reels, networks });
    } else if (it.kind === 'devis') {
      if (!DEVIS[it.ref]) throw new HttpError(400, 'Prestation inconnue');
      // Chiffrée par l'équipe : elle devient un service au prix saisi, compté dans le total et repris à la signature
      const price = allowCustom ? Math.min(100000000, Math.max(0, parseInt(it.unit_price, 10) || 0)) : 0;
      const label = (allowCustom && String(it.label || '').trim().replace(/\s+/g, ' ').slice(0, 160)) || DEVIS[it.ref];
      if (price) {
        items.push({ kind: 'service', ref: 'libre', label, description, months: null, quantity: qty, unit_price: price, total: price * qty });
        continue;
      }
      items.push({ kind: 'devis', ref: it.ref, label, description, months: null, quantity: allowCustom ? qty : 1, unit_price: 0, total: 0 });
    } else throw new HttpError(400, 'Article invalide');
  }
  if (items.filter((i) => ['offer', 'custom'].includes(i.kind)).length > 1) throw new HttpError(400, 'Une seule formule par panier : un pack ou une formule sur mesure');
  return items;
}

async function insertItems(cartId, items) {
  for (const i of items) {
    await q('INSERT INTO cart_items (cart_id, kind, ref, label, description, months, quantity, unit_price, total, posts_month, stories_month, reels_month, networks) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [cartId, i.kind, i.ref, i.label, i.description ?? null, i.months, i.quantity, i.unit_price, i.total, i.posts_month ?? null, i.stories_month ?? null, i.reels_month ?? null, i.networks ?? null]);
  }
}

async function cartDetail(where, params) {
  const c = await one(
    `SELECT c.*, u.name AS assigned_name, u.phone AS assigned_phone,
       cu.account_type AS client_type, cu.activity AS client_activity, cu.city AS client_city, cu.address AS client_address,
       cu.website AS client_website, cu.social_url AS client_social, cu.nif AS client_nif, cu.rc AS client_rc,
       pr.address AS prospect_address, pr.source
     FROM carts c LEFT JOIN prospects pr ON pr.id=c.prospect_id LEFT JOIN users u ON u.id=c.assigned_to LEFT JOIN users cu ON cu.id=c.user_id WHERE ${where}`, params);
  if (!c) return null;
  c.items = await q('SELECT * FROM cart_items WHERE cart_id=? ORDER BY id', [c.id]);
  c.events = await q(
    `SELECT e.status, e.note, e.created_at, u.name AS user_name FROM cart_events e
     LEFT JOIN users u ON u.id=e.user_id WHERE e.cart_id=? ORDER BY e.created_at, e.id`, [c.id]);
  return c;
}

// Devis prêt à être envoyé : toutes les lignes ont un prix
const priced = (c) => c.items.length > 0 && !c.items.some((i) => i.kind === 'devis' || (i.kind === 'custom' && !i.unit_price));
// Le client n'ouvre le PDF qu'une fois le devis envoyé
const SENT = ['devis_envoye', 'confirmee', 'en_production', 'livree'];
const pdfLink = (code) => `${site()}/api/public/carts/${code}/devis.pdf`;
async function sendPdf(res, c) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="Devis-${c.code}.pdf"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(await makePdf(c));
}
async function makePdf(c) {
  const codes = c.items.filter((i) => i.kind === 'offer').map((i) => i.ref);
  const offers = codes.length ? await q('SELECT code, items FROM offers WHERE code IN (?)', [codes]) : [];
  return quotePdf(c, Object.fromEntries(offers.map((o) => [o.code, String(o.items || '').split('\n').map((x) => x.trim()).filter(Boolean)])));
}

// ───────── Public ─────────
const pub = require('express').Router();

pub.get('/public/services', wrap(async (req, res) => res.json(await q('SELECT id, name, price, unit FROM services WHERE active=1 ORDER BY sort_order, price'))));
pub.get('/public/devis', (req, res) => res.json(Object.entries(DEVIS).map(([ref, label]) => ({ ref, label }))));

// Envoi du panier : réservé aux comptes clients (inscription sur /dashboard/inscription).
// Nom, entreprise, téléphone et e-mail viennent du compte, pas du formulaire.
pub.post('/public/carts', auth, wrap(async (req, res) => {
  const u = await one('SELECT id, name, email, phone, company, role FROM users WHERE id=? AND active=1', [req.user.id]);
  if (!u) throw new HttpError(401, 'Session expirée');
  if (u.role !== 'client') throw new HttpError(403, 'Les demandes de devis se font avec un compte client');
  const { name, company, phone, email } = u;
  const message = req.body?.message ? String(req.body.message).slice(0, 2000) : null;
  const items = await priceItems(req.body?.items);
  const once = items.filter((i) => i.kind === 'service').reduce((s, i) => s + i.total, 0);
  const offer = items.find((i) => i.kind === 'offer');
  const monthly = offer ? offer.unit_price : 0;

  // Le panier alimente l'Univers (source « site ») : on réutilise la fiche du compte si elle existe
  const o = offer ? await one('SELECT id FROM offers WHERE code=?', [offer.ref]) : null;
  let p = await one('SELECT id FROM prospects WHERE client_user_id=? ORDER BY id LIMIT 1', [u.id]);
  if (p) {
    if (o) await q('UPDATE prospects SET offer_id=? WHERE id=?', [o.id, p.id]);
    p = { insertId: p.id };
  } else {
    p = await q("INSERT INTO prospects (name, contact_name, phone, email, source, offer_id, client_user_id) VALUES (?,?,?,?, 'site', ?, ?)",
      [company || name, name, phone || null, email || null, o ? o.id : null, u.id]);
  }

  let code;
  for (let i = 0; i < 5; i++) {
    code = newCode();
    if (!(await one('SELECT id FROM carts WHERE code=?', [code]))) break;
  }
  const r = await q(
    'INSERT INTO carts (code, name, company, phone, email, message, prospect_id, user_id, total_once, total_monthly) VALUES (?,?,?,?,?,?,?,?,?,?)',
    [code, name, company || null, phone || null, email || null, message, p.insertId, u.id, once, monthly]);
  await insertItems(r.insertId, items);
  await q("INSERT INTO cart_events (cart_id, status, note) VALUES (?, 'recue', 'Panier envoyé depuis le site')", [r.insertId]);
  // Un commercial responsable dès l'arrivée : il devient le conseiller du client
  const who = await newLead({
    prospectId: p.insertId, name, company, phone, email, offer: offer ? offer.ref : 'panier', origin: `panier ${code}`, link: '/dashboard/paniers',
    message: `Panier ${code} : ${items.map((i) => i.label).join(', ')}${message ? `\n${message}` : ''}`,
  });
  if (who) await q('UPDATE carts SET assigned_to=? WHERE id=?', [who.id, r.insertId]);
  res.json({ code });
}));

// Les demandes du client connecté (page « Mes demandes de devis » de son espace)
pub.get('/my/carts', auth, wrap(async (req, res) => {
  res.json(await q(
    `SELECT c.id, c.code, c.status, c.total_once, c.total_monthly, c.created_at, c.updated_at,
       (SELECT GROUP_CONCAT(label ORDER BY id SEPARATOR ' · ') FROM cart_items WHERE cart_id=c.id) AS summary
     FROM carts c WHERE c.user_id=? ORDER BY c.created_at DESC`, [req.user.id]));
}));

// Le client modifie sa demande tant que rien n'est signé, puis redemande un devis.
// Les lignes gardées le sont par leur numéro : prix et description écrits par l'équipe restent ceux de la base,
// le client ne choisit que les quantités, la formule du catalogue et les prestations. Les nouvelles lignes sont au prix public.
const OPEN_CART = ['recue', 'contactee', 'devis_envoye'];
async function myCart(req) {
  const c = await cartDetail('c.code=? AND c.user_id=?', [String(req.params.code).toUpperCase(), req.user.id]);
  if (!c) throw new HttpError(404, 'Demande introuvable dans votre compte');
  if (!OPEN_CART.includes(c.status)) throw new HttpError(400, 'Cette demande est déjà confirmée ou clôturée : contactez votre conseiller pour la modifier');
  return c;
}
pub.get('/my/carts/:code', auth, wrap(async (req, res) => {
  const c = await myCart(req);
  res.json({ code: c.code, status: c.status, message: c.message, items: c.items.map(({ id, kind, ref, label, description, months, quantity, unit_price, total, posts_month, stories_month, reels_month, networks }) => ({ id, kind, ref, label, description, months, quantity, unit_price, total, posts_month, stories_month, reels_month, networks })) });
}));
pub.put('/my/carts/:code', auth, wrap(async (req, res) => {
  const c = await myCart(req);
  const raw = Array.isArray(req.body?.items) ? req.body.items : [];
  if (!raw.length) throw new HttpError(400, 'Gardez au moins une formule ou une prestation dans votre demande');
  if (raw.length > 30) throw new HttpError(400, 'Demande trop volumineuse');
  const items = [];
  const used = new Set();
  for (const it of raw) {
    if (!it?.id) { items.push(...await priceItems([it])); continue; }
    const old = c.items.find((x) => x.id === Number(it.id));
    if (!old || used.has(old.id)) throw new HttpError(409, 'Votre conseiller vient de modifier cette demande : rechargez la page');
    used.add(old.id);
    const quantity = old.kind === 'service' ? Math.min(999, Math.max(1, parseInt(it.quantity, 10) || old.quantity)) : old.quantity;
    items.push({ ...old, quantity, total: old.kind === 'service' ? old.unit_price * quantity : old.total });
  }
  if (items.filter((i) => ['offer', 'custom'].includes(i.kind)).length > 1) throw new HttpError(400, 'Une seule formule par demande');
  const message = String(req.body.message ?? '').trim().slice(0, 2000) || null;

  // Ce qui change, écrit dans l'historique et envoyé à l'équipe
  const name = (i) => `${i.label}${i.quantity > 1 ? ` × ${i.quantity}` : ''}`;
  const added = items.filter((i) => !c.items.some((x) => x.label === i.label)).map(name);
  const removed = c.items.filter((x) => !items.some((i) => i.label === x.label)).map(name);
  const counts = items.flatMap((i) => { const x = c.items.find((y) => y.label === i.label); return x && x.quantity !== i.quantity ? [`${i.label} : ${x.quantity} → ${i.quantity}`] : []; });
  const parts = [added.length && `ajouté ${added.join(', ')}`, removed.length && `retiré ${removed.join(', ')}`, counts.length && `nombre changé ${counts.join(', ')}`, message !== (c.message || null) && 'précisions mises à jour'].filter(Boolean);
  if (!parts.length) throw new HttpError(400, 'Vous n’avez rien changé dans votre demande');
  const what = parts.join(' ; ').slice(0, 400);

  const formula = items.find((i) => ['offer', 'custom'].includes(i.kind));
  // Retour à la première étape : l'ancien devis n'est plus valable, l'équipe en renvoie un nouveau
  const r = await q(`UPDATE carts SET status='recue', total_once=?, total_monthly=?, message=? WHERE id=? AND status IN (?)`,
    [items.filter((i) => i.kind === 'service').reduce((s, i) => s + i.total, 0), formula ? formula.unit_price : 0, message, c.id, OPEN_CART]);
  if (!r.affectedRows) throw new HttpError(409, 'Cette demande vient d’être confirmée : contactez votre conseiller');
  await q('DELETE FROM cart_items WHERE cart_id=?', [c.id]);
  await insertItems(c.id, items);
  await q("INSERT INTO cart_events (cart_id, status, note, user_id) VALUES (?, 'recue', ?, ?)", [c.id, `Demande modifiée par le client : ${what}`, req.user.id]);
  if (formula?.kind === 'offer' && c.prospect_id) {
    const o = await one('SELECT id FROM offers WHERE code=?', [formula.ref]);
    if (o) await q('UPDATE prospects SET offer_id=? WHERE id=?', [o.id, c.prospect_id]);
  }
  const msg = `${c.company || c.name} a modifié sa demande ${c.code} et attend un nouveau devis : ${what}.`;
  const resp = await q("SELECT id FROM users WHERE active=1 AND (role='responsable_communication' OR FIND_IN_SET('responsable_communication', extra_roles))");
  if (c.assigned_to) await notify([c.assigned_to, ...resp.map((u) => u.id)], msg, '/dashboard/paniers');
  else await notifyRole(['responsable_commercial', 'responsable_communication'], msg, '/dashboard/paniers');
  res.json({ ok: true, code: c.code });
}));

// Suivi public : le code fait office de clé, on ne renvoie que ce qui est utile au client
pub.get('/public/carts/:code', wrap(async (req, res) => {
  const c = await cartDetail('c.code=?', [String(req.params.code).toUpperCase()]);
  if (!c) throw new HttpError(404, 'Aucune commande ne correspond à ce code');
  res.json({
    code: c.code, status: c.status, editable: !!c.user_id && OPEN_CART.includes(c.status), pdf: SENT.includes(c.status) && priced(c), created_at: c.created_at, updated_at: c.updated_at,
    first_name: String(c.name).split(' ')[0], company: c.company,
    total_once: c.total_once, total_monthly: c.total_monthly,
    conseiller: c.assigned_name ? String(c.assigned_name).split(' ')[0] : null,
    items: c.items.map(({ kind, label, description, months, quantity, unit_price, total }) => ({ kind, label, description, months, quantity, unit_price, total })),
    events: c.events.map(({ status, note, created_at }) => ({ status, note, created_at })),
  });
}));

pub.get('/public/carts/:code/devis.pdf', wrap(async (req, res) => {
  const c = await cartDetail('c.code=?', [String(req.params.code).toUpperCase()]);
  if (!c || !SENT.includes(c.status) || !priced(c)) throw new HttpError(404, 'Ce devis n’est pas disponible');
  await sendPdf(res, c);
}));

// ───────── CRM ─────────
const crm = require('express').Router();
crm.use('/carts', auth, allow(...STAFF));

// Demande de devis saisie par l'équipe commerciale pour un prospect ou un client de l'Univers.
// Elle suit le même circuit que les paniers du site et donne au client un code de suivi.
crm.post('/carts', wrap(async (req, res) => {
  const b = req.body || {};
  const p = await one('SELECT * FROM prospects WHERE id=?', [b.prospect_id]);
  if (!p) throw new HttpError(400, 'Choisissez la fiche du prospect ou du client');
  const items = await priceItems(b.items, { allowCustom: true });
  const once = items.filter((i) => i.kind === 'service').reduce((sum, i) => sum + i.total, 0);
  const offer = items.find((i) => i.kind === 'offer');
  const sur = items.find((i) => i.kind === 'custom');
  if (offer) {
    const o = await one('SELECT id FROM offers WHERE code=?', [offer.ref]);
    await q('UPDATE prospects SET offer_id=? WHERE id=?', [o.id, p.id]);
  }
  const cu = p.client_user_id ? await one('SELECT email, phone FROM users WHERE id=?', [p.client_user_id]) : null;
  let code;
  for (let i = 0; i < 5; i++) {
    code = newCode();
    if (!(await one('SELECT id FROM carts WHERE code=?', [code]))) break;
  }
  const message = b.message ? String(b.message).slice(0, 2000) : null;
  const r = await q(
    `INSERT INTO carts (code, name, company, phone, email, message, prospect_id, user_id, created_by, assigned_to, total_once, total_monthly)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [code, p.contact_name || p.name, p.contact_name ? p.name : null, p.phone || cu?.phone || null, p.email || cu?.email || null, message,
      p.id, p.client_user_id || null, req.user.id, req.user.id, once, (offer || sur) ? (offer || sur).unit_price : 0]);
  await insertItems(r.insertId, items);
  await q("INSERT INTO cart_events (cart_id, status, note, user_id) VALUES (?, 'recue', 'Demande de devis saisie par votre conseiller', ?)", [r.insertId, req.user.id]);
  if (p.client_user_id) await notify(p.client_user_id, `Votre demande de devis ${code} est enregistrée : votre conseiller vous recontacte.`, '/espace-client/demandes');
  await markLeadHandled(p.id);
  res.json({ code, id: r.insertId });
}));

crm.delete('/carts/:id', allow(), wrap(async (req, res) => {
  await q('DELETE FROM carts WHERE id=?', [req.params.id]);
  res.json({ ok: true });
}));

crm.get('/carts', wrap(async (req, res) => {
  const where = ['1=1'];
  const params = [];
  if (req.query.status) { where.push('c.status=?'); params.push(req.query.status); }
  res.json(await q(
    `SELECT c.*, u.name AS assigned_name, cb.name AS created_by_name,
       (SELECT GROUP_CONCAT(label ORDER BY id SEPARATOR ' · ') FROM cart_items WHERE cart_id=c.id) AS summary,
       (SELECT e.note LIKE 'Demande modifiée par le client%' FROM cart_events e WHERE e.cart_id=c.id ORDER BY e.id DESC LIMIT 1) AS client_edited
     FROM carts c LEFT JOIN users u ON u.id=c.assigned_to LEFT JOIN users cb ON cb.id=c.created_by
     WHERE ${where.join(' AND ')} ORDER BY c.created_at DESC`, params));
}));

crm.get('/carts/:id', wrap(async (req, res) => {
  const c = await cartDetail('c.id=?', [req.params.id]);
  if (!c) throw new HttpError(404, 'Panier introuvable');
  res.json({ ...c, priced: priced(c), pdf_link: pdfLink(c.code), email_ready: isEmailConfigured() });
}));

// Devis pas encore signé : l'équipe corrige les lignes et chiffre les prestations « sur devis »
crm.put('/carts/:id/items', wrap(async (req, res) => {
  const c = await one('SELECT * FROM carts WHERE id=?', [req.params.id]);
  if (!c) throw new HttpError(404, 'Panier introuvable');
  if (!OPEN_CART.includes(c.status)) throw new HttpError(400, 'Ce devis est signé ou clôturé : il ne se modifie plus');
  const items = await priceItems(req.body?.items, { allowCustom: true });
  const formula = items.find((i) => ['offer', 'custom'].includes(i.kind));
  const once = items.filter((i) => i.kind === 'service').reduce((s, i) => s + i.total, 0);
  await q('DELETE FROM cart_items WHERE cart_id=?', [c.id]);
  await insertItems(c.id, items);
  await q('UPDATE carts SET total_once=?, total_monthly=?, message=?, assigned_to=COALESCE(assigned_to, ?) WHERE id=?',
    [once, formula ? formula.unit_price : 0, req.body.message !== undefined ? String(req.body.message || '').slice(0, 2000) || null : c.message, req.user.id, c.id]);
  res.json({ ok: true, code: c.code, id: c.id });
}));

crm.get('/carts/:id/devis.pdf', wrap(async (req, res) => {
  const c = await cartDetail('c.id=?', [req.params.id]);
  if (!c) throw new HttpError(404, 'Panier introuvable');
  await sendPdf(res, c);
}));

// Envoi au client, sans compte nécessaire : e-mail avec le PDF joint, ou lien partagé sur WhatsApp
crm.post('/carts/:id/send', wrap(async (req, res) => {
  const c = await cartDetail('c.id=?', [req.params.id]);
  if (!c) throw new HttpError(404, 'Panier introuvable');
  if (!OPEN_CART.includes(c.status)) throw new HttpError(400, 'Ce devis est déjà signé ou clôturé');
  if (!priced(c)) throw new HttpError(400, 'Indiquez le prix de la formule sur mesure et des prestations « sur devis » avant d’envoyer le devis');
  const { channel } = req.body || {};
  if (!['email', 'whatsapp'].includes(channel)) throw new HttpError(400, 'Moyen d’envoi inconnu');
  if (channel === 'email') {
    const to = String(req.body.email || '').trim();
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to)) throw new HttpError(400, 'E-mail du client invalide');
    if (!isEmailConfigured()) throw new HttpError(400, 'La messagerie du serveur n’est pas configurée : envoyez le devis par WhatsApp, ou téléchargez le PDF');
    const word = String(req.body.message || '').trim().slice(0, 2000);
    const subject = `Votre devis IN COMMUNICATION · ${c.code}`;
    const intro = word || 'Voici votre devis, en pièce jointe. Nous restons à votre disposition pour toute question.';
    const html = renderEmail({ subject, html: `<p>Bonjour ${escapeHtml(c.name)},</p><p>${escapeHtml(intro).replace(/\n/g, '<br>')}</p>`
      + emailPanel(c.items.map((i) => escapeHtml(i.label)).join('<br>')) + emailButton('Voir mon devis', `${site()}/suivi/${c.code}`)
      + (c.assigned_name ? `<p>Votre conseiller : <strong>${escapeHtml(c.assigned_name)}</strong>${c.assigned_phone ? ` · ${escapeHtml(c.assigned_phone)}` : ''}</p>` : '') });
    const me = await one('SELECT email FROM users WHERE id=?', [req.user.id]);
    try {
      await sendRawEmail({ to, subject, html, text: `Bonjour ${c.name},\n\n${intro}\n\n${site()}/suivi/${c.code}`, replyTo: me?.email || undefined,
        attachments: [{ filename: `Devis-${c.code}.pdf`, content: await makePdf(c), contentType: 'application/pdf' }] });
    } catch (e) {
      console.error('Devis non envoyé :', e.message);
      throw new HttpError(502, 'L’e-mail n’est pas parti : vérifiez l’adresse, ou envoyez le devis par WhatsApp');
    }
    if (to !== c.email) await q('UPDATE carts SET email=? WHERE id=?', [to, c.id]);
  }
  await q("UPDATE carts SET status='devis_envoye', assigned_to=COALESCE(assigned_to, ?) WHERE id=?", [req.user.id, c.id]);
  await q("INSERT INTO cart_events (cart_id, status, note, user_id) VALUES (?, 'devis_envoye', ?, ?)", [c.id, channel === 'email' ? 'Devis envoyé par e-mail' : 'Devis envoyé par WhatsApp', req.user.id]);
  await markLeadHandled(c.prospect_id);
  if (c.prospect_id) await q("UPDATE prospects SET label='qualifie' WHERE id=? AND label='prospect'", [c.prospect_id]);
  if (c.user_id) await notify(c.user_id, `Votre devis est prêt : votre conseiller vous l’a envoyé (${c.code}).`, '/espace-client/demandes');
  res.json({ ok: true });
}));

// Étapes posées à la main avant la signature. « Confirmée », « En production » et « Livrée »
// suivent le dossier : « Client signé » crée le dossier, le paiement lance la production, la livraison clôt le devis.
const MANUAL = ['recue', 'contactee', 'devis_envoye', 'annulee'];
crm.post('/carts/:id/status', wrap(async (req, res) => {
  const { status, note } = req.body || {};
  if (!MANUAL.includes(status)) throw new HttpError(400, 'Cette étape suit le dossier : utilisez « Client signé »');
  const c = await one('SELECT * FROM carts WHERE id=?', [req.params.id]);
  if (!c) throw new HttpError(404, 'Panier introuvable');
  if (!['recue', 'contactee', 'devis_envoye'].includes(c.status)) throw new HttpError(400, 'Ce devis suit déjà son dossier');
  // Le premier commercial qui fait avancer le panier en devient le conseiller
  await q('UPDATE carts SET status=?, assigned_to=COALESCE(assigned_to, ?) WHERE id=?', [status, req.user.id, c.id]);
  await q('INSERT INTO cart_events (cart_id, status, note, user_id) VALUES (?,?,?,?)', [c.id, status, note || null, req.user.id]);
  await markLeadHandled(c.prospect_id);
  if (status === 'devis_envoye' && c.prospect_id) {
    await q("UPDATE prospects SET label='qualifie' WHERE id=? AND label='prospect'", [c.prospect_id]);
  }
  if (c.user_id && status !== 'recue') {
    const msg = { contactee: 'Votre conseiller a pris en charge votre demande', devis_envoye: 'Votre devis est prêt : votre conseiller vous l’a envoyé', annulee: 'Votre demande a été clôturée' }[status];
    await notify(c.user_id, `${msg} (${c.code}).`, '/espace-client/demandes');
  }
  res.json({ ok: true });
}));

// « Client signé » depuis le devis : formule exigée (contrat et documents à compléter après si besoin), dossier créé, le devis suit ensuite le dossier
crm.post('/carts/:id/sign', wrap(async (req, res) => {
  const c = await one('SELECT * FROM carts WHERE id=?', [req.params.id]);
  if (!c) throw new HttpError(404, 'Panier introuvable');
  if (!['recue', 'contactee', 'devis_envoye'].includes(c.status)) throw new HttpError(400, 'Ce devis est déjà signé ou clôturé');
  if (!c.prospect_id) throw new HttpError(400, 'Ce devis n’est rattaché à aucune fiche client');
  const b = req.body || {};
  const signed = await signClient(c.prospect_id, req.user.id, { documents_url: b.documents_url, offer_id: b.offer_id, service_type: b.service_type, custom: b.custom, extras: b.extras, engagement_months: b.engagement_months, cartId: c.id, file_ids: b.file_ids, contract_no: b.contract_no, client_email: b.client_email });
  await q("INSERT INTO reports (user_id, prospect_id, channel, reason, notes, documents_url) VALUES (?,?, 'appel', 'signe', ?, ?)",
    [req.user.id, c.prospect_id, `Devis ${c.code} signé · contrat N° ${signed.contractNo}`, b.documents_url || null]);
  res.json({ ok: true, dossier_id: signed.dossierId, signed });
}));

crm.post('/carts/:id/assign', allow('admin', 'responsable_commercial'), wrap(async (req, res) => {
  const u = await one(`SELECT id FROM users WHERE id=? AND active=1 AND (role IN ('commercial_sedentaire','commercial_terrain','responsable_commercial','admin') OR extra_roles REGEXP 'commercial')`, [req.body.user_id]);
  if (!u) throw new HttpError(400, 'Commercial invalide');
  const c = await one('SELECT code FROM carts WHERE id=?', [req.params.id]);
  await q('UPDATE carts SET assigned_to=? WHERE id=?', [u.id, req.params.id]);
  await notify(u.id, `Panier ${c.code} vous est attribué : appelez le client sous 24 h.`, '/dashboard/paniers');
  res.json({ ok: true });
}));

module.exports = { pub, crm, STATUS };
