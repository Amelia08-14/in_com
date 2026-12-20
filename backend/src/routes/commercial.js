// Univers · Reporting · Deals · Calendrier — workflows commercial sédentaire & terrain
const router = require('express').Router();
const { q, one } = require('../db');
const { allow, COMMERCIAL } = require('../auth');
const { notify, notifyRole, wrap, HttpError } = require('../util');
const { signClient, markLeadHandled, nextContractNo, changeClientEmail } = require('../flow');

const MANAGERS = ['admin', 'responsable_commercial'];
const isManager = (u) => MANAGERS.includes(u.role);

async function userSectorIds(userId) {
  return (await q('SELECT sector_id FROM user_sectors WHERE user_id=?', [userId])).map((r) => r.sector_id);
}

// Le commercial terrain travaille d'abord sur ses secteurs, mais il n'est jamais bloqué :
// il voit aussi les fiches sans secteur et celles qu'il a créées ou déjà visitées, et il peut
// toujours déclarer une visite sur une fiche existante (même suivie par un sédentaire).
async function terrainScope(userId) {
  const s = await userSectorIds(userId);
  if (!s.length) return { sql: '1=1', params: [] }; // aucun secteur attribué : toutes les fiches
  return {
    sql: '(p.sector_id IN (?) OR p.sector_id IS NULL OR p.created_by=? OR EXISTS (SELECT 1 FROM reports rr WHERE rr.prospect_id=p.id AND rr.user_id=?))',
    params: [s, userId, userId],
  };
}

async function scopeProspect(user, prospectId) {
  const p = await one('SELECT * FROM prospects WHERE id=?', [prospectId]);
  if (!p) throw new HttpError(404, 'Fiche introuvable');
  return p;
}

// Raisons d'appel ou de visite, et leur effet sur la fiche
const REASONS = [
  'prospect', 'interesse', 'devis_demande', 'rappel', 'injoignable', 'absent', 'reflexion',
  'relance_sedentaire', 'relance_terrain', 'relance_visite', 'deal_terrain', 'deal_bureau', 'promesse',
  'pas_interesse', 'deja_prestataire', 'budget', 'mauvais_numero', 'ferme', 'a_eviter', 'signe',
];
// Ces raisons montrent un vrai intérêt : un prospect passe en Qualifié
const QUALIFYING = ['interesse', 'devis_demande', 'reflexion', 'deal_terrain', 'deal_bureau'];
// Ces raisons fixent elles-mêmes le label (pas de passage automatique en Qualifié)
const FINAL = ['promesse', 'a_eviter', 'signe', 'mauvais_numero', 'ferme'];

const PROSPECT_STATS = `
  (SELECT COUNT(*) FROM reports r WHERE r.prospect_id=p.id AND r.channel='visite') AS visits,
  (SELECT COUNT(*) FROM reports r WHERE r.prospect_id=p.id AND r.reason LIKE 'relance%') AS relances,
  (SELECT COUNT(*) FROM deals d WHERE d.prospect_id=p.id) AS deals_count,
  (SELECT MAX(r.created_at) FROM reports r WHERE r.prospect_id=p.id) AS last_contact,
  (SELECT MAX(d.contract_no) FROM dossiers d WHERE d.prospect_id=p.id) AS contract_no`;

// ───────── Univers ─────────
router.get('/prospects', allow(...COMMERCIAL, 'responsable_communication', 'charge_clientele', 'responsable_technique'), wrap(async (req, res) => {
  const { label, sector_id, search, source } = req.query;
  const where = ['1=1'];
  const params = [];
  if (req.user.role === 'commercial_terrain') {
    const t = await terrainScope(req.user.id);
    where.push(t.sql);
    params.push(...t.params);
  }
  if (label) { where.push('p.label=?'); params.push(label); }
  if (sector_id) { where.push('p.sector_id=?'); params.push(sector_id); }
  if (source) { where.push('p.source=?'); params.push(source); }
  if (search) { where.push('(p.name LIKE ? OR p.phone LIKE ? OR p.specialty LIKE ?)'); params.push(`%${search}%`, `%${search}%`, `%${search}%`); }
  const rows = await q(
    `SELECT p.*, s.name AS sector, o.name AS offer, ${PROSPECT_STATS}
     FROM prospects p LEFT JOIN sectors s ON s.id=p.sector_id LEFT JOIN offers o ON o.id=p.offer_id
     WHERE ${where.join(' AND ')} ORDER BY ${req.query.sort === 'contract' ? 'contract_no IS NULL, contract_no DESC,' : ''} p.updated_at DESC LIMIT 500`, params);
  res.json(rows);
}));

// Recherche rapide par nom (formulaire de reporting)
router.get('/prospects/lookup', allow(...COMMERCIAL, 'responsable_communication'), wrap(async (req, res) => {
  const name = (req.query.name || '').trim();
  if (name.length < 2) return res.json([]);
  const rows = await q(
    `SELECT p.id, p.name, p.phone, p.email, p.label, s.name AS sector, p.sector_id, ${PROSPECT_STATS}
     FROM prospects p LEFT JOIN sectors s ON s.id=p.sector_id WHERE p.name LIKE ? ORDER BY p.name LIMIT 8`, [`%${name}%`]);
  res.json(rows);
}));

router.get('/prospects/:id', allow(...COMMERCIAL, 'responsable_communication', 'charge_clientele', 'responsable_technique'), wrap(async (req, res) => {
  await scopeProspect(req.user, req.params.id);
  const p = await one(
    `SELECT p.*, s.name AS sector, o.name AS offer, ${PROSPECT_STATS}
     FROM prospects p LEFT JOIN sectors s ON s.id=p.sector_id LEFT JOIN offers o ON o.id=p.offer_id WHERE p.id=?`, [req.params.id]);
  const history = await q(
    `SELECT r.*, u.name AS user_name, u.role AS user_role FROM reports r JOIN users u ON u.id=r.user_id
     WHERE r.prospect_id=? ORDER BY r.created_at DESC`, [req.params.id]);
  const deals = await q(
    `SELECT d.*, c.name AS created_by_name, a.name AS assigned_name FROM deals d
     JOIN users c ON c.id=d.created_by LEFT JOIN users a ON a.id=d.assigned_to WHERE d.prospect_id=? ORDER BY d.created_at DESC`, [req.params.id]);
  const team = await q(
    `SELECT ca.role, u.id, u.name FROM client_assignments ca JOIN users u ON u.id=ca.user_id WHERE ca.prospect_id=?`, [req.params.id]);
  res.json({ ...p, history, deals, team });
}));

// Modification d'une fiche : le commercial ne touche ni au statut, ni à l'offre, ni aux documents.
// La responsable communication corrige les coordonnées et la provenance des clients qu'elle suit.
const SOURCES = ['cold_mailing', 'ads', 'sedentaire', 'terrain', 'site', 'recommandation', 'reseau', 'direction', 'autre'];
router.patch('/prospects/:id', allow(...COMMERCIAL, 'responsable_communication'), wrap(async (req, res) => {
  await scopeProspect(req.user, req.params.id);
  const com = req.user.role === 'responsable_communication';
  const editable = com ? ['name', 'contact_name', 'specialty', 'phone', 'email', 'maps_url', 'address', 'source', 'source_detail']
    : ['name', 'contact_name', 'specialty', 'phone', 'email', 'maps_url', 'address', 'sector_id', 'priority', 'drive_url'];
  if (isManager(req.user)) editable.push('label', 'offer_id', 'documents_url', 'source', 'source_detail');
  if (req.body.source !== undefined && !SOURCES.includes(req.body.source)) throw new HttpError(400, 'Provenance inconnue');
  for (const [k, n] of [['name', 160], ['contact_name', 120], ['specialty', 120], ['phone', 40], ['address', 255], ['source_detail', 160], ['maps_url', 500]]) {
    if (typeof req.body[k] === 'string') req.body[k] = req.body[k].trim().slice(0, n) || (k === 'name' ? '' : null);
  }
  const fields = Object.keys(req.body).filter((k) => editable.includes(k));
  if (!fields.length) throw new HttpError(400, 'Aucun champ modifiable');
  if (fields.includes('name') && !String(req.body.name || '').trim()) throw new HttpError(400, 'Le nom est obligatoire');
  const val = (f) => (req.body[f] === '' && ['sector_id', 'offer_id'].includes(f) ? null : req.body[f]);
  // Un e-mail corrigé change aussi l'identifiant de l'espace client (vérifié avant tout enregistrement)
  if (fields.includes('email') && String(req.body.email || '').trim()) await changeClientEmail(req.params.id, req.body.email);
  const rest = fields.filter((f) => f !== 'email' || !String(req.body.email || '').trim());
  if (rest.length) await q(`UPDATE prospects SET ${rest.map((f) => `${f}=?`).join(', ')} WHERE id=?`, [...rest.map(val), req.params.id]);
  res.json({ ok: true });
}));

// Suppression d'une fiche (direction, responsable commercial) : historique, deals et dossiers liés partent avec
router.delete('/prospects/:id', allow('responsable_commercial'), wrap(async (req, res) => {
  const p = await one('SELECT id, client_user_id FROM prospects WHERE id=?', [req.params.id]);
  if (!p) throw new HttpError(404, 'Fiche introuvable');
  await q('DELETE FROM prospects WHERE id=?', [p.id]);
  res.json({ ok: true });
}));

// Reprise des dossiers d'un ancien commercial sur un secteur (resp. commercial)
router.post('/sectors/assign', allow('responsable_commercial'), wrap(async (req, res) => {
  const { user_id, sector_ids } = req.body;
  await q('DELETE FROM user_sectors WHERE user_id=?', [user_id]);
  for (const s of sector_ids || []) await q('INSERT INTO user_sectors VALUES (?,?)', [user_id, s]);
  res.json({ ok: true });
}));

router.get('/sectors', wrap(async (req, res) => {
  res.json(await q('SELECT * FROM sectors ORDER BY name'));
}));

// ───────── Reporting quotidien ─────────
// Une déclaration à la fois par commercial : deux envois simultanés (double appui, réseau lent) passent l'un après l'autre,
// et le second est reconnu comme doublon (un seul processus API, voir ecosystem.config.js)
// ───────── Ajouter un client directement ─────────
// Un client peut arriver par le site, par un commercial, ou par une autre personne (recommandation, réseau IN GROUP,
// la direction…). La direction, la responsable communication et le responsable commercial créent alors sa fiche
// eux-mêmes, en notant d'où il vient ; ensuite ils lui font un devis ou déclarent directement la signature.
const DIRECT_SOURCES = ['site', 'sedentaire', 'terrain', 'recommandation', 'reseau', 'direction', 'autre', 'ads', 'cold_mailing'];
const NEEDS_DETAIL = ['recommandation', 'reseau', 'autre'];
router.post('/clients/new', allow('responsable_communication', 'responsable_commercial'), wrap(async (req, res) => {
  const b = req.body || {};
  const p = b.prospect || {};
  const clean = (v, n) => String(v ?? '').trim().slice(0, n);
  const name = clean(p.name, 160);
  const phone = clean(p.phone, 40);
  const email = clean(p.email, 160).toLowerCase();
  if (name.length < 2) throw new HttpError(400, 'Indiquez le nom de l’entreprise ou du client');
  if (!phone && !email) throw new HttpError(400, 'Indiquez au moins un téléphone ou un e-mail');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Adresse e-mail invalide');
  const source = DIRECT_SOURCES.includes(b.source) ? b.source : null;
  if (!source) throw new HttpError(400, 'Indiquez d’où vient ce client');
  const detail = clean(b.source_detail, 160);
  if (NEEDS_DETAIL.includes(source) && detail.length < 2) throw new HttpError(400, 'Précisez qui a apporté ce client');
  const sign = b.next === 'signe';
  if (sign) {
    const hasDocs = !!clean(b.documents_url, 500) || (Array.isArray(b.file_ids) && b.file_ids.length > 0);
    if (!hasDocs) throw new HttpError(400, 'Ajoutez la photo ou le PDF du contrat signé');
    if (!b.offer_id) throw new HttpError(400, 'Choisissez la formule signée : un pack ou une formule sur mesure');
  }
  // Doublon : même nom, même téléphone ou même e-mail. On prévient, sauf si l'utilisateur confirme que c'est un autre client.
  if (!b.force) {
    const dup = await one(
      `SELECT name, label FROM prospects WHERE name=? OR (?<>'' AND phone=?) OR (?<>'' AND email=?) ORDER BY id LIMIT 1`, [name, phone, phone, email, email]);
    if (dup) throw new HttpError(409, `${dup.name} est déjà dans le CRM. Cherchez sa fiche dans Univers, ou confirmez qu’il s’agit d’un autre client.`);
  }
  const r = await q(
    "INSERT INTO prospects (name, contact_name, specialty, phone, email, address, source, source_detail, label, created_by) VALUES (?,?,?,?,?,?,?,?, 'qualifie', ?)",
    [name, clean(p.contact_name, 120) || null, clean(p.specialty, 120) || null, phone || null, email || null, clean(p.address, 255) || null, source, detail || null, req.user.id]);
  const pid = r.insertId;
  let signed = null;
  if (sign) {
    signed = await signClient(pid, req.user.id, { documents_url: b.documents_url, offer_id: b.offer_id, service_type: b.service_type, custom: b.custom, extras: b.extras,
      engagement_months: b.engagement_months, file_ids: b.file_ids, contract_no: b.contract_no, client_email: b.client_email || email || null });
  }
  res.json({ ok: true, prospect_id: pid, prospect: { id: pid, name, phone, email }, signed });
}));

const queues = new Map();
function oneAtATime(key, fn) {
  const next = (queues.get(key) || Promise.resolve()).catch(() => {}).then(fn);
  queues.set(key, next);
  next.finally(() => { if (queues.get(key) === next) queues.delete(key); }).catch(() => {});
  return next;
}

router.post('/reports', allow('commercial_sedentaire', 'commercial_terrain', 'responsable_commercial'), wrap((req, res) => oneAtATime(`report-${req.user.id}`, async () => {
  const u = req.user;
  const { prospect_id, prospect, reason, notes, documents_url } = req.body;
  // Le responsable commercial (et la direction) déclare des appels comme des visites
  const channel = u.role === 'commercial_terrain' ? 'visite'
    : isManager(u) && ['appel', 'visite'].includes(req.body.channel) ? req.body.channel : 'appel';
  if (!reason) throw new HttpError(400, 'Raison obligatoire');
  if (!REASONS.includes(reason)) throw new HttpError(400, 'Raison inconnue');
  // « Client signé » : formule et documents exigés avant tout enregistrement
  const hasDocs = !!documents_url || (Array.isArray(req.body.file_ids) && req.body.file_ids.length > 0);
  if (reason === 'signe' && (!hasDocs || !req.body.offer_id)) {
    throw new HttpError(400, !hasDocs ? 'Documents obligatoires pour un client signé : ajoutez la photo ou le PDF du contrat'
      : 'Choisissez la formule signée : un pack ou une formule sur mesure');
  }

  let pid = prospect_id;
  let isNew = false;
  // Envoi en double (connexion lente, double appui, nouvel essai) : la même déclaration reçue dans les 3 minutes
  // n'est enregistrée qu'une fois, et un nouveau prospect n'est pas créé deux fois.
  if (!pid && prospect?.name) {
    const same = await one('SELECT id FROM prospects WHERE created_by=? AND name=? AND created_at >= NOW() - INTERVAL 3 MINUTE ORDER BY id DESC LIMIT 1',
      [u.id, String(prospect.name).trim()]);
    if (same) pid = same.id;
  }
  if (pid) {
    const dup = await one(
      `SELECT id FROM reports WHERE user_id=? AND prospect_id=? AND reason=? AND channel=? AND COALESCE(notes,'')=?
       AND created_at >= NOW() - INTERVAL 3 MINUTE LIMIT 1`, [u.id, pid, reason, channel, String(notes || '')]);
    if (dup) return res.json({ ok: true, duplicate: true, prospect_id: pid, effects: ['Déjà enregistré : cette déclaration était bien arrivée au premier envoi.'] });
  }
  if (!pid) {
    // Nouveau prospect : le commercial remplit les informations nécessaires
    if (!prospect?.name) throw new HttpError(400, 'Nom du prospect obligatoire');
    const r = await q(
      'INSERT INTO prospects (name, contact_name, specialty, phone, maps_url, address, sector_id, source, created_by) VALUES (?,?,?,?,?,?,?,?,?)',
      [prospect.name, prospect.contact_name, prospect.specialty, prospect.phone, prospect.maps_url, prospect.address, prospect.sector_id || null,
        channel === 'visite' ? 'terrain' : (prospect.source || 'sedentaire'), u.id]);
    pid = r.insertId;
    isNew = true;
  } else {
    await scopeProspect(u, pid);
  }

  const before = await one('SELECT * FROM prospects WHERE id=?', [pid]);
  const priorByOthers = await one('SELECT COUNT(*) n FROM reports WHERE prospect_id=? AND user_id<>?', [pid, u.id]);

  await q('INSERT INTO reports (user_id, prospect_id, channel, reason, notes, documents_url) VALUES (?,?,?,?,?,?)',
    [u.id, pid, channel, reason, notes || null, documents_url || null]);
  // Le premier appel ou la première visite clôt la demande « à rappeler »
  await markLeadHandled(pid);

  const effects = [];
  let signed = null;
  // Règles automatiques du CRM
  // Passage automatique en Qualifié (une seule fois, tant que la fiche est encore « Prospect »)
  const visits = await one("SELECT COUNT(*) n FROM reports WHERE prospect_id=? AND channel='visite'", [pid]);
  let why = null;
  if (!FINAL.includes(reason) && before.label === 'prospect') {
    if (QUALIFYING.includes(reason)) why = 'Intérêt confirmé : passé en Qualifié';
    else if (!isNew && priorByOthers.n > 0) why = 'Déjà contacté par un autre commercial : passé en Qualifié';
    else if (visits.n >= 2) why = `${visits.n}e visite : passé en Qualifié`;
  }
  if (why) {
    await q("UPDATE prospects SET label='qualifie' WHERE id=?", [pid]);
    effects.push(why);
  }
  if (reason === 'devis_demande') effects.push('Créez sa demande de devis dans « Paniers et devis » pour lui envoyer le devis.');
  if (['mauvais_numero', 'ferme'].includes(reason)) effects.push('Noté sur la fiche : vérifiez les coordonnées avant de relancer.');
  if (reason === 'promesse') { await q("UPDATE prospects SET label='promesse' WHERE id=?", [pid]); effects.push('Label : Promesse de signature'); }
  if (reason === 'a_eviter') { await q("UPDATE prospects SET label='a_eviter' WHERE id=?", [pid]); effects.push('Label : À éviter'); }
  if (reason === 'deal_terrain') {
    const d = await q("INSERT INTO deals (prospect_id, type, created_by, status, notes) VALUES (?, 'terrain', ?, 'a_attribuer', ?)", [pid, u.id, notes || null]);
    await q("INSERT INTO deal_history (deal_id, user_id, action) VALUES (?,?, 'creation')", [d.insertId, u.id]);
    await notifyRole('responsable_commercial', `Deal terrain à attribuer : ${before.name}. Choisissez le commercial terrain dans Deals.`, '/dashboard/deals');
    effects.push('Deal terrain créé : transmis au responsable pour attribution');
  }
  if (reason === 'deal_bureau') {
    const d = await q("INSERT INTO deals (prospect_id, type, created_by, assigned_to, status, kind, notes) VALUES (?, 'bureau', ?, ?, 'attribue', 'passage_bureau', ?)", [pid, u.id, u.id, notes || null]);
    await q("INSERT INTO deal_history (deal_id, user_id, action) VALUES (?,?, 'creation')", [d.insertId, u.id]);
    effects.push('Deal bureau créé et attribué : à programmer');
  }
  if (reason === 'signe') {
    signed = await signClient(pid, u.id, { documents_url, offer_id: req.body.offer_id, service_type: req.body.service_type, custom: req.body.custom, extras: req.body.extras, engagement_months: req.body.engagement_months, file_ids: req.body.file_ids, contract_no: req.body.contract_no, client_email: req.body.client_email });
    effects.push(`Client signé : contrat N° ${signed.contractNo}, dossier créé. Le recouvrement confirme le paiement, puis la production démarre toute seule. Vous serez prévenu.`);
  }
  res.json({ ok: true, prospect_id: pid, effects, signed });
})));

router.get('/reports', allow(...COMMERCIAL), wrap(async (req, res) => {
  const { from, to, reason, entry_type, name, user_id } = req.query;
  const where = ['1=1'];
  const params = [];
  if (isManager(req.user)) { if (user_id) { where.push('r.user_id=?'); params.push(user_id); } }
  else { where.push('r.user_id=?'); params.push(req.user.id); }
  if (from) { where.push('DATE(r.created_at)>=?'); params.push(from); }
  if (to) { where.push('DATE(r.created_at)<=?'); params.push(to); }
  if (reason) { where.push('r.reason=?'); params.push(reason); }
  if (entry_type) { where.push('r.entry_type=?'); params.push(entry_type); }
  if (name) { where.push('p.name LIKE ?'); params.push(`%${name}%`); }
  res.json(await q(
    `SELECT r.*, p.name AS prospect_name, p.label, u.name AS user_name FROM reports r
     JOIN prospects p ON p.id=r.prospect_id JOIN users u ON u.id=r.user_id
     WHERE ${where.join(' AND ')} ORDER BY r.created_at DESC LIMIT 500`, params));
}));

// Suppression d'une déclaration (doublon, erreur de saisie) : par son auteur, ou par la direction et le responsable commercial.
// Les effets déjà produits (label de la fiche, deal, dossier signé) ne sont pas annulés : ils se corrigent sur la fiche ou le dossier.
router.delete('/reports/:id', allow(...COMMERCIAL), wrap(async (req, res) => {
  const r = await one('SELECT id, user_id FROM reports WHERE id=?', [req.params.id]);
  if (!r) throw new HttpError(404, 'Déclaration introuvable');
  if (!isManager(req.user) && r.user_id !== req.user.id) throw new HttpError(403, 'Vous ne pouvez supprimer que vos propres déclarations');
  await q('DELETE FROM reports WHERE id=?', [r.id]);
  res.json({ ok: true });
}));

// ───────── Deals ─────────
router.get('/deals', allow(...COMMERCIAL), wrap(async (req, res) => {
  const { status, type } = req.query;
  const where = ['1=1'];
  const params = [];
  if (!isManager(req.user)) {
    // Deals attribués + deals à relancer qui reviennent chez le créateur ;
    // le commercial sédentaire suit aussi tous les deals terrain (lecture seule : l'issue reste au commercial terrain)
    const followTerrain = req.user.role === 'commercial_sedentaire' ? " OR d.type='terrain'" : '';
    where.push(`(d.assigned_to=? OR (d.created_by=? AND d.status='a_relancer')${followTerrain})`);
    params.push(req.user.id, req.user.id);
  }
  if (status) { where.push('d.status=?'); params.push(status); }
  if (type) { where.push('d.type=?'); params.push(type); }
  res.json(await q(
    `SELECT d.*, p.name AS prospect_name, p.phone, p.maps_url, p.address, s.name AS sector,
      c.name AS created_by_name, a.name AS assigned_name,
      (SELECT COUNT(*) FROM reports r WHERE r.prospect_id=p.id AND r.channel='visite') AS visits
     FROM deals d JOIN prospects p ON p.id=d.prospect_id LEFT JOIN sectors s ON s.id=p.sector_id
     JOIN users c ON c.id=d.created_by LEFT JOIN users a ON a.id=d.assigned_to
     WHERE ${where.join(' AND ')} ORDER BY FIELD(d.status,'a_attribuer','attribue','a_relancer','programme','gagne','perdu'), d.created_at DESC`, params));
}));

// Attribution : à un commercial de l'équipe, ou à soi-même pour le gérer comme un commercial
router.post('/deals/:id/assign', allow('responsable_commercial'), wrap(async (req, res) => {
  const deal = await one('SELECT d.*, p.name FROM deals d JOIN prospects p ON p.id=d.prospect_id WHERE d.id=?', [req.params.id]);
  if (!deal) throw new HttpError(404, 'Deal introuvable');
  const target = await one(
    `SELECT id, name FROM users WHERE id=? AND active=1 AND (role IN ('admin', ?) OR ${COMMERCIAL.map(() => 'FIND_IN_SET(?, extra_roles)').join(' OR ')})`,
    [req.body.user_id, COMMERCIAL, ...COMMERCIAL]);
  if (!target) throw new HttpError(400, 'Commercial invalide');
  const status = ['a_attribuer', 'a_relancer'].includes(deal.status) ? 'attribue' : deal.status;
  await q('UPDATE deals SET assigned_to=?, status=? WHERE id=?', [target.id, status, deal.id]);
  await q("INSERT INTO deal_history (deal_id, user_id, action, detail) VALUES (?,?, 'attribution', ?)", [deal.id, req.user.id, `→ ${target.name}`]);
  if (target.id !== req.user.id) await notify(target.id, `Nouveau deal : ${deal.name}. Appelez le prospect et programmez le rendez-vous dans Deals.`, '/dashboard/deals');
  res.json({ ok: true });
}));

// Correction d'un deal par la direction ou le responsable commercial
router.patch('/deals/:id', allow('responsable_commercial'), wrap(async (req, res) => {
  const deal = await one('SELECT * FROM deals WHERE id=?', [req.params.id]);
  if (!deal) throw new HttpError(404, 'Deal introuvable');
  const b = req.body || {};
  const STATUSES = ['a_attribuer', 'attribue', 'programme', 'gagne', 'perdu', 'a_relancer'];
  if (b.status && !STATUSES.includes(b.status)) throw new HttpError(400, 'Statut invalide');
  if (b.type && !['terrain', 'bureau'].includes(b.type)) throw new HttpError(400, 'Type invalide');
  await q(`UPDATE deals SET status=COALESCE(?, status), type=COALESCE(?, type), notes=?, scheduled_at=? WHERE id=?`,
    [b.status || null, b.type || null, b.notes ?? deal.notes, b.scheduled_at === '' ? null : (b.scheduled_at ? String(b.scheduled_at).replace('T', ' ') : deal.scheduled_at), deal.id]);
  await q("INSERT INTO deal_history (deal_id, user_id, action, detail) VALUES (?,?, 'modification', ?)", [deal.id, req.user.id, b.status || null]);
  res.json({ ok: true });
}));

router.delete('/deals/:id', allow('responsable_commercial'), wrap(async (req, res) => {
  await q('DELETE FROM deals WHERE id=?', [req.params.id]);
  res.json({ ok: true });
}));

router.post('/deals/:id/schedule', allow(...COMMERCIAL), wrap(async (req, res) => {
  const { scheduled_at, kind } = req.body;
  if (!scheduled_at) throw new HttpError(400, 'Date obligatoire');
  const deal = await one('SELECT * FROM deals WHERE id=?', [req.params.id]);
  if (!deal) throw new HttpError(404, 'Deal introuvable');
  if (!isManager(req.user) && deal.assigned_to !== req.user.id && deal.created_by !== req.user.id) throw new HttpError(403, 'Deal non attribué');
  await q("UPDATE deals SET scheduled_at=?, status='programme', assigned_to=COALESCE(assigned_to, ?), kind=COALESCE(?, kind) WHERE id=?",
    [scheduled_at.replace('T', ' '), req.user.id, kind || null, deal.id]);
  await q("INSERT INTO deal_history (deal_id, user_id, action, detail) VALUES (?,?, 'programmation', ?)", [deal.id, req.user.id, scheduled_at]);
  res.json({ ok: true });
}));

// Issue : reprogrammer · gagne · perdu · a_relancer — crée une copie dans le reporting du jour marquée « deal »
router.post('/deals/:id/outcome', allow(...COMMERCIAL), wrap(async (req, res) => {
  const { outcome, scheduled_at, notes, documents_url } = req.body;
  const deal = await one('SELECT * FROM deals WHERE id=?', [req.params.id]);
  if (!deal) throw new HttpError(404, 'Deal introuvable');
  if (!isManager(req.user) && deal.assigned_to !== req.user.id) throw new HttpError(403, 'Deal non attribué');
  if (!['reprogrammer', 'gagne', 'perdu', 'a_relancer'].includes(outcome)) throw new HttpError(400, 'Issue invalide');
  const hasDocs = !!documents_url || (Array.isArray(req.body.file_ids) && req.body.file_ids.length > 0);
  if (outcome === 'gagne' && (!hasDocs || !req.body.offer_id)) {
    throw new HttpError(400, !hasDocs ? 'Documents obligatoires pour un client signé : ajoutez la photo ou le PDF du contrat' : 'Choisissez la formule signée : un pack ou une formule sur mesure');
  }
  // Même issue renvoyée dans les 3 minutes (connexion lente) : déjà enregistrée
  const dupOutcome = await one(
    "SELECT id FROM reports WHERE user_id=? AND prospect_id=? AND reason='issue_deal' AND outcome=? AND created_at >= NOW() - INTERVAL 3 MINUTE LIMIT 1",
    [req.user.id, deal.prospect_id, outcome]);
  if (dupOutcome) return res.json({ ok: true, duplicate: true });
  if (outcome === 'reprogrammer') {
    if (!scheduled_at) throw new HttpError(400, 'Nouvelle date obligatoire');
    await q("UPDATE deals SET scheduled_at=?, status='programme' WHERE id=?", [scheduled_at.replace('T', ' '), deal.id]);
  } else {
    await q('UPDATE deals SET status=? WHERE id=?', [outcome, deal.id]);
  }
  await q("INSERT INTO deal_history (deal_id, user_id, action, detail) VALUES (?,?, 'issue', ?)", [deal.id, req.user.id, outcome]);
  const channel = req.user.role === 'commercial_terrain' ? 'visite' : 'appel';
  await q("INSERT INTO reports (user_id, prospect_id, channel, reason, entry_type, outcome, notes, documents_url) VALUES (?,?,?, 'issue_deal', 'deal', ?, ?, ?)",
    [req.user.id, deal.prospect_id, channel, outcome, notes || null, documents_url || null]);
  await markLeadHandled(deal.prospect_id);
  const signed = outcome === 'gagne' ? await signClient(deal.prospect_id, req.user.id, { documents_url, offer_id: req.body.offer_id, service_type: req.body.service_type, custom: req.body.custom, extras: req.body.extras, engagement_months: req.body.engagement_months, file_ids: req.body.file_ids, contract_no: req.body.contract_no, client_email: req.body.client_email }) : null;
  if (outcome === 'a_relancer' && deal.created_by !== req.user.id) {
    const p = await one('SELECT name FROM prospects WHERE id=?', [deal.prospect_id]);
    await notify(deal.created_by, `Deal à relancer : ${p?.name}. Rappelez le prospect et programmez une nouvelle date dans Deals.`, '/dashboard/deals');
  }
  res.json({ ok: true, signed });
}));

// ───────── Numéros de contrat ─────────
// Le dernier contrat signé et le prochain numéro libre : le commercial sur le terrain sait quel numéro écrire
// sur le contrat papier, et le CRM le reprend tout seul à la déclaration de la signature.
router.get('/contracts/last', wrap(async (req, res) => {
  if (req.user.role === 'client') throw new HttpError(403, 'Accès refusé');
  const recent = await q(
    `SELECT d.contract_no, d.id AS dossier_id, d.created_at, p.name AS client_name, u.name AS signed_by_name
     FROM dossiers d JOIN prospects p ON p.id=d.prospect_id LEFT JOIN users u ON u.id=d.signed_by
     WHERE d.contract_no IS NOT NULL ORDER BY d.contract_no DESC LIMIT 5`);
  res.json({ last: recent[0] || null, recent, next: await nextContractNo() });
}));

// ───────── Calendrier ─────────
router.get('/calendar', allow(...COMMERCIAL), wrap(async (req, res) => {
  const { from, to } = req.query;
  const where = ['d.scheduled_at IS NOT NULL'];
  const params = [];
  if (!isManager(req.user)) {
    // Le commercial sédentaire voit aussi les rendez-vous terrain, pour les suivre
    where.push(req.user.role === 'commercial_sedentaire' ? "(d.assigned_to=? OR d.type='terrain')" : 'd.assigned_to=?'); params.push(req.user.id);
  }
  if (from) { where.push('DATE(d.scheduled_at)>=?'); params.push(from); }
  if (to) { where.push('DATE(d.scheduled_at)<=?'); params.push(to); }
  res.json(await q(
    `SELECT d.*, p.name AS prospect_name, p.phone, p.address, p.maps_url, a.name AS assigned_name
     FROM deals d JOIN prospects p ON p.id=d.prospect_id LEFT JOIN users a ON a.id=d.assigned_to
     WHERE ${where.join(' AND ')} ORDER BY d.scheduled_at`, params));
}));

module.exports = router;
