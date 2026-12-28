// Finance : ce que chaque client doit, ce qu'il a versé et comment, et les commissions du personnel affecté.
// Réservé à la finance, à la responsable communication et à la direction. Les commissions, factures et décharges se font ici ;
// les encaissements restent enregistrés dans le dossier.
const router = require('express').Router();
const { pool, q, one } = require('../db');
const { allow, ROLES, CC_STANDBY } = require('../auth');
const { ymd, wrap, HttpError } = require('../util');
const { BILLING_COLS, billing } = require('../billing');
const { financePdf } = require('../financePdf');
const { COMPANY } = require('../emailing/layout');

router.use(allow('finance', 'responsable_communication'));

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const MODES = { bureau: 'Au bureau', terrain: 'Sur le terrain', virement: 'Virement' };
const PLANS = { complet: 'en une fois', mensuel: 'chaque mois', acompte: 'acompte puis solde' };
const STATES = { a_jour: 'À jour', a_payer: 'Échéance aujourd’hui', en_retard: 'En retard', solde: 'Soldé', non_demarre: 'Premier paiement attendu', annule: 'Annulé' };
const sum = (list, f) => list.reduce((s, x) => s + (Number(f(x)) || 0), 0);
const uniq = (list) => [...new Set(list.filter(Boolean))];
const group = (rows, key) => rows.reduce((o, r) => { (o[r[key]] ||= []).push(r); return o; }, {});

// Taux en vigueur le mois d'un paiement : le plus récent déjà commencé. Changer un taux ne touche donc pas les mois passés.
function rateFor(list, month) {
  return list.filter((c) => c.kind === 'pourcentage' && c.month <= month).sort((a, b) => b.month.localeCompare(a.month))[0] || null;
}
// Commission d'une personne chez un client, sur un mois ou depuis le début
function commissionOf(list, payments, month = null) {
  const inMonth = (m) => !month || m === month;
  const taken = payments.filter((p) => inMonth(p.month)).map((p) => ({ p, rate: rateFor(list, p.month) })).filter((x) => x.rate && x.rate.value > 0);
  const percent = Math.round(sum(taken, (x) => (x.p.amount * x.rate.value) / 100));
  const fixed = Math.round(sum(list.filter((c) => c.kind === 'fixe' && inMonth(c.month)), (c) => c.value));
  return { base: sum(taken, (x) => x.p.amount), percent, fixed, total: percent + fixed, rates: uniq(taken.map((x) => x.rate.value)) };
}

// Tous les clients avec un contrat (ou un extra commandé) : argent, paiements reçus, équipe et commissions
async function loadClients() {
  const dossiers = await q(
    `SELECT d.prospect_id, d.title, d.payment_mode, d.signed_by, d.service_type, o.name AS offer, o.custom_dossier_id, ${BILLING_COLS}
     FROM dossiers d LEFT JOIN offers o ON o.id=d.offer_id ORDER BY d.contract_no IS NULL, d.contract_no, d.id`);
  const orders = await q(
    `SELECT o.id, o.prospect_id, o.price, o.quantity, o.status, s.name AS service, COALESCE(t.created_at, o.created_at) AS paid_at
     FROM orders o JOIN services s ON s.id=o.service_id LEFT JOIN tasks t ON t.id=o.task_id WHERE o.status IN ('validee','recouvrement','payee') ORDER BY o.id`);
  const ids = uniq([...dossiers, ...orders].map((r) => r.prospect_id));
  if (!ids.length) return [];
  const prospects = await q('SELECT id, name, contact_name, phone, email, suspended_at FROM prospects WHERE id IN (?) ORDER BY name', [ids]);
  const payments = await q(
    `SELECT dp.id, dp.dossier_id, dp.amount, dp.mode, dp.note, dp.paid_at, d.prospect_id, d.contract_no, u.name AS by_name
     FROM dossier_payments dp JOIN dossiers d ON d.id=dp.dossier_id LEFT JOIN users u ON u.id=dp.created_by ORDER BY dp.paid_at DESC, dp.id DESC`);
  const assigned = await q(
    `SELECT ca.prospect_id, ca.user_id, ca.role, u.name, u.active FROM client_assignments ca JOIN users u ON u.id=ca.user_id ${CC_STANDBY ? "WHERE ca.role<>'charge_clientele'" : ''} ORDER BY u.name`);
  const people = Object.fromEntries((await q("SELECT id, name, role, active FROM users WHERE role<>'client'")).map((u) => [u.id, u]));
  const commissions = (await q('SELECT * FROM commissions ORDER BY month DESC, id DESC')).map((c) => ({ ...c, value: Number(c.value) }));
  const by = { dossiers: group(dossiers, 'prospect_id'), orders: group(orders, 'prospect_id'), payments: group(payments, 'prospect_id'), team: group(assigned, 'prospect_id'), commissions: group(commissions, 'prospect_id') };

  return prospects.map((p) => {
    const contracts = (by.dossiers[p.id] || []).map((d) => {
      const b = billing(d);
      const cancelled = d.dossier_status === 'annule';
      const paid = Number(d.paid_sum) || 0;
      const price = Number(d.price_month) * (Number(d.engagement_months) || 1) + Number(d.items_total);
      // Contrat annulé : seul ce qui a été versé compte, plus rien n'est réclamé
      const total = cancelled ? paid : price;
      return {
        id: d.id, contract_no: d.contract_no, title: d.title, offer: d.offer ? (d.custom_dossier_id ? 'Formule sur mesure' : d.offer) : null, months: d.engagement_months,
        cancelled, total, paid, rest: Math.max(0, total - paid), over: Math.max(0, paid - total), state: b.state, state_label: STATES[b.state],
        late: b.late_amount, due_now: b.due_now, next: b.next && !cancelled ? { due_date: b.next.due_date, amount: b.next.rest } : null,
        schedule: b.items.filter((e) => e.status !== 'annulee').map((e) => ({ seq: e.seq, label: e.label, due_date: e.due_date, amount: e.amount, paid: e.status === 'payee' })),
        mode: MODES[d.payment_mode] || null, plan: d.payment_confirmed_at ? PLANS[d.payment_plan] || (Number(d.engagement_months) > 1 ? PLANS.mensuel : PLANS.complet) : null,
      };
    });
    const extras = (by.orders[p.id] || []).map((o) => ({ id: o.id, label: `${o.quantity > 1 ? `${o.quantity} × ` : ''}${o.service}`, price: Number(o.price), paid: o.status === 'payee', paid_at: o.status === 'payee' ? o.paid_at : null }));
    const paidExtras = extras.filter((o) => o.paid);
    const received = [
      ...(by.payments[p.id] || []).map((x) => ({ key: `p${x.id}`, amount: Number(x.amount), date: String(x.paid_at).slice(0, 10), mode: MODES[x.mode] || null, label: x.note || 'Encaissement', dossier_id: x.dossier_id, contract_no: x.contract_no, by_name: x.by_name })),
      ...paidExtras.map((o) => ({ key: `o${o.id}`, amount: o.price, date: String(o.paid_at).slice(0, 10), mode: null, label: `Extra : ${o.label}`, contract_no: null, by_name: null })),
    ].map((x) => ({ ...x, month: x.date.slice(0, 7) })).sort((a, b) => b.date.localeCompare(a.date));

    // Personnel affecté : l'équipe du client, qui a signé ses contrats, et toute personne qui a déjà une commission ici
    const team = {};
    const add = (id, role) => { if (id && people[id]) { const m = team[id] ||= { user_id: id, name: people[id].name, active: !!people[id].active, roles: [] }; if (role && !m.roles.includes(role)) m.roles.push(role); } };
    for (const a of by.team[p.id] || []) if (a.active) add(a.user_id, ROLES[a.role] || a.role);
    for (const d of by.dossiers[p.id] || []) add(d.signed_by, 'A signé le contrat');
    const mine = by.commissions[p.id] || [];
    for (const c of mine) add(c.user_id, null);
    const members = Object.values(team).map((m) => {
      const list = mine.filter((c) => c.user_id === m.user_id).map(({ id, kind, value, month }) => ({ id, kind, value, month }));
      return { ...m, roles: m.roles.length ? m.roles : [ROLES[people[m.user_id].role]], commissions: list };
    });

    const live = contracts.filter((c) => !c.cancelled);
    // Modes réellement utilisés ; à défaut, celui prévu à la signature
    const used = uniq(received.map((x) => x.mode));
    return {
      id: p.id, name: p.name, contact_name: p.contact_name, phone: p.phone, email: p.email, suspended: !!p.suspended_at,
      contracts, extras, payments: received, team: members,
      total: sum(contracts, (c) => c.total) + sum(extras, (o) => o.price), paid: sum(received, (x) => x.amount),
      rest: sum(contracts, (c) => c.rest) + sum(extras.filter((o) => !o.paid), (o) => o.price), over: sum(contracts, (c) => c.over),
      late: sum(contracts, (c) => c.late),
      modes: used.length ? used : uniq(live.map((c) => c.mode)), mode_planned: !used.length, plans: uniq(live.map((c) => c.plan)),
      last_payment: received[0]?.date || null,
    };
  });
}

// Une ligne par personne et par client, sur un mois (AAAA-MM) ou depuis le début
function commissionRows(clients, month) {
  return clients.flatMap((c) => c.team.filter((m) => m.commissions.length).map((m) => ({
    prospect_id: c.id, client: c.name, user_id: m.user_id, name: m.name, roles: m.roles, ...commissionOf(m.commissions, c.payments, month),
  }))).filter((r) => r.total > 0 || !month).sort((a, b) => a.name.localeCompare(b.name) || a.user_id - b.user_id || a.client.localeCompare(b.client));
}
const monthOf = (v) => { if (!v) return null; if (!MONTH.test(v)) throw new HttpError(400, 'Mois invalide'); return v; };

router.get('/clients', wrap(async (req, res) => {
  const clients = await loadClients();
  const docs = group((await loadDocs()).filter((d) => d.prospect_id), 'prospect_id');
  for (const c of clients) {
    for (const m of c.team) m.total = commissionOf(m.commissions, c.payments).total;
    c.docs = (docs[c.id] || []).map(brief);
    for (const x of c.payments) { const d = (docs[c.id] || []).find((k) => k.kind === 'decharge' && !k.cancelled_at && k.data.source === x.key); x.receipt = d ? { id: d.id, number: d.number } : null; }
  }
  res.json(clients);
}));

router.get('/commissions', wrap(async (req, res) => {
  const month = monthOf(req.query.month);
  res.json(commissionRows(await loadClients(), month));
}));

router.post('/commissions', wrap(async (req, res) => {
  const b = req.body || {};
  if (!['pourcentage', 'fixe'].includes(b.kind)) throw new HttpError(400, 'Choisissez un pourcentage ou un montant fixe');
  const month = String(b.month || ymd().slice(0, 7));
  if (!MONTH.test(month)) throw new HttpError(400, 'Choisissez le mois');
  const raw = String(b.value ?? '').replace(/\s/g, '').replace(',', '.');
  const value = Number(raw);
  if (raw === '' || !Number.isFinite(value) || value < 0) throw new HttpError(400, 'Indiquez la commission');
  if (b.kind === 'pourcentage' && value > 100) throw new HttpError(400, 'Un pourcentage ne dépasse pas 100');
  if (b.kind === 'fixe' && (value < 1 || value > 100000000)) throw new HttpError(400, 'Indiquez un montant en DA');
  const client = (await loadClients()).find((c) => c.id === Number(b.prospect_id));
  if (!client) throw new HttpError(404, 'Client introuvable');
  if (!client.team.some((m) => m.user_id === Number(b.user_id))) throw new HttpError(400, 'Cette personne n’est pas affectée à ce client');
  // Même personne, même client, même mois : la valeur est remplacée
  await q(`INSERT INTO commissions (prospect_id, user_id, kind, value, month, created_by) VALUES (?,?,?,?,?,?)
    ON DUPLICATE KEY UPDATE value=VALUES(value), created_by=VALUES(created_by)`, [client.id, Number(b.user_id), b.kind, b.kind === 'fixe' ? Math.round(value) : value, month, req.user.id]);
  res.json({ ok: true });
}));

router.delete('/commissions/:id(\\d+)', wrap(async (req, res) => {
  if (!(await one('SELECT id FROM commissions WHERE id=?', [req.params.id]))) throw new HttpError(404, 'Commission introuvable');
  await q('DELETE FROM commissions WHERE id=?', [req.params.id]);
  res.json({ ok: true });
}));

// ───────── Factures et décharges ─────────
// Un document créé est figé : on ne le modifie pas et on ne le supprime pas, on l'annule. Son numéro reste pris.
const PREFIX = { facture: 'FA', decharge: 'DC' };
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const PAY = ['especes', 'virement', 'cheque'];
const VAT = [0, 9, 19];
const text = (v, max) => String(v ?? '').trim().slice(0, max);
const frDay = (d) => String(d).slice(0, 10).split('-').reverse().join('/');
const cents = (v) => { const raw = String(v ?? '').replace(/\s/g, '').replace(',', '.'); const n = Math.round(Number(raw) * 100); return raw === '' || !Number.isFinite(n) || Math.abs(n) > 1e11 ? null : n; };
const COMPANY_FIELDS = { name: 160, address: 255, phone: 60, email: 160, rc: 60, nif: 60, nis: 60, ai: 60, rib: 120, signatory: 120, note: 500 };
const REQUIRED = { name: 'raison sociale', address: 'adresse', rc: 'RC', nif: 'NIF', nis: 'NIS', ai: 'article d’imposition', vat: 'taux de TVA' };

const loadDocs = () => q('SELECT f.*, u.name AS by_name, x.name AS cancelled_name FROM finance_docs f LEFT JOIN users u ON u.id=f.created_by LEFT JOIN users x ON x.id=f.cancelled_by ORDER BY f.doc_date DESC, f.id DESC');
const brief = (d) => ({
  id: d.id, kind: d.kind, number: d.number, prospect_id: d.prospect_id, client_name: d.client_name, doc_date: d.doc_date, total: Number(d.total),
  label: d.kind === 'facture' ? d.data.lines.map((l) => l.label).join(', ') : d.data.object, by_name: d.by_name,
  cancelled: !!d.cancelled_at, cancel_reason: d.cancel_reason, cancelled_name: d.cancelled_name,
});
async function companyInfo() {
  const saved = (await one('SELECT data FROM finance_settings WHERE id=1'))?.data || {};
  const info = { name: 'IN COMMUNICATION', address: COMPANY.address, email: COMPANY.email, vat: null, start: {}, ...saved };
  return { ...info, missing: Object.keys(REQUIRED).filter((k) => info[k] == null || info[k] === '').map((k) => REQUIRED[k]) };
}

// Ce qui peut être facturé : chaque échéance, le contrat entier s'il n'est pas encore démarré, et les extras
function billables(c, docs) {
  const taken = docs.filter((d) => d.kind === 'facture' && !d.cancelled_at).flatMap((d) => d.data.lines.filter((l) => l.source).map((l) => ({ source: l.source, number: d.number })));
  const list = c.contracts.flatMap((d) => {
    const name = `${d.offer || d.title}${d.contract_no ? ` (contrat N° ${d.contract_no})` : ''}`;
    if (d.schedule.length) return d.schedule.map((e) => ({ key: `e${d.id}-${e.seq}`, label: `${name} · ${e.label}`, due_date: e.due_date, amount: e.amount, paid: e.paid }));
    return d.cancelled || !d.total ? [] : [{ key: `d${d.id}`, label: `${name}${d.months > 1 ? ` · ${d.months} mois` : ''}`, due_date: null, amount: d.total, paid: false }];
  });
  for (const o of c.extras) list.push({ key: `o${o.id}`, label: o.label, due_date: null, amount: o.price, paid: o.paid });
  // Un contrat facturé en entier avant son démarrage couvre toutes ses échéances
  return list.map((x) => ({ ...x, invoice: taken.find((t) => t.source === x.key || (x.key[0] === 'e' && t.source === `d${x.key.slice(1).split('-')[0]}`))?.number || null }));
}
const clientOf = async (id) => { const c = (await loadClients()).find((x) => x.id === Number(id)); if (!c) throw new HttpError(404, 'Client introuvable'); return c; };

router.get('/settings', wrap(async (req, res) => res.json(await companyInfo())));
router.put('/settings', wrap(async (req, res) => {
  const b = req.body || {};
  const data = Object.fromEntries(Object.entries(COMPANY_FIELDS).map(([k, max]) => [k, text(b[k], max)]));
  if (!data.name) throw new HttpError(400, 'Indiquez la raison sociale');
  data.vat = b.vat === '' || b.vat == null ? null : Number(b.vat);
  if (data.vat !== null && !VAT.includes(data.vat)) throw new HttpError(400, 'Taux de TVA invalide');
  // Pour continuer une numérotation commencée ailleurs, sur l'année en cours
  const start = (v) => { const n = Number(v || 0); if (!Number.isInteger(n) || n < 0 || n > 999999) throw new HttpError(400, 'Numéro de départ invalide'); return n; };
  data.start = { year: Number(ymd().slice(0, 4)), facture: start(b.start?.facture), decharge: start(b.start?.decharge) };
  await q('INSERT INTO finance_settings (id, data, updated_by) VALUES (1,?,?) ON DUPLICATE KEY UPDATE data=VALUES(data), updated_by=VALUES(updated_by)', [JSON.stringify(data), req.user.id]);
  res.json(await companyInfo());
}));

router.get('/docs', wrap(async (req, res) => res.json((await loadDocs()).map(brief))));

// De quoi préremplir une facture ou une décharge
router.get('/docs/prepare/:id(\\d+)', wrap(async (req, res) => {
  const c = await clientOf(req.params.id);
  const docs = (await loadDocs()).filter((d) => d.prospect_id === c.id);
  const p = await one('SELECT p.address, u.company, u.address AS u_address, u.city, u.nif, u.rc FROM prospects p LEFT JOIN users u ON u.id=p.client_user_id WHERE p.id=?', [c.id]);
  const last = docs.find((d) => d.kind === 'facture')?.data.client;
  res.json({
    company: await companyInfo(), items: billables(c, docs),
    client: last || { name: p.company || c.name, address: [p.u_address || p.address, p.city].filter(Boolean).join(', '), nif: p.nif || '', rc: p.rc || '', nis: '', ai: '' },
  });
}));

function invoiceData(b, company) {
  if (company.missing.length) throw new HttpError(400, `Complétez d’abord les informations de l’agence : ${company.missing.join(', ')}`);
  const client = Object.fromEntries(Object.entries({ name: 200, address: 255, nif: 60, rc: 60, nis: 60, ai: 60 }).map(([k, max]) => [k, text(b.client?.[k], max)]));
  if (!client.name) throw new HttpError(400, 'Indiquez le nom du client');
  if (!client.address) throw new HttpError(400, 'Indiquez l’adresse du client');
  const vat = b.vat === '' || b.vat == null ? NaN : Number(b.vat);
  if (!VAT.includes(vat)) throw new HttpError(400, 'Choisissez le taux de TVA');
  if (!PAY.includes(b.payment)) throw new HttpError(400, 'Choisissez le mode de règlement');
  if (!Array.isArray(b.lines) || !b.lines.length) throw new HttpError(400, 'Ajoutez au moins une ligne');
  if (b.lines.length > 60) throw new HttpError(400, 'Trop de lignes');
  const incl = !!b.vat_included;
  let gross = 0, ht = 0;
  const lines = b.lines.map((l) => {
    const label = text(l.label, 300), quantity = Number(l.quantity), price = cents(l.price);
    if (!label) throw new HttpError(400, 'Chaque ligne doit avoir une désignation');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999) throw new HttpError(400, `Quantité invalide : ${label}`);
    if (price === null || price === 0) throw new HttpError(400, `Indiquez le prix : ${label}`);
    const line = price * quantity;
    const net = incl ? Math.round(line / (1 + vat / 100)) : line;
    gross += line; ht += net;
    return { label, quantity, unit: net / quantity / 100, total: net / 100, source: text(l.source, 40) || null };
  });
  const tax = incl ? gross - ht : Math.round((ht * vat) / 100);
  const stamp = b.payment === 'especes' && b.stamp ? cents(b.stamp) : 0;
  if (stamp === null || stamp < 0) throw new HttpError(400, 'Droit de timbre invalide');
  const total = ht + tax + stamp;
  if (ht <= 0) throw new HttpError(400, 'Le total de la facture doit être positif');
  if (total > 1e13) throw new HttpError(400, 'Montant trop élevé');
  return { name: client.name, total: total / 100, data: { client, lines, ht: ht / 100, vat, tax: tax / 100, stamp: stamp / 100, total: total / 100, payment: b.payment } };
}

function receiptData(b, c) {
  const p = c.payments.find((x) => x.key === b.source);
  if (!p) throw new HttpError(400, 'Choisissez un paiement reçu');
  if (p.mode === MODES.virement) throw new HttpError(400, 'Une décharge concerne un paiement en espèces : celui-ci est un virement');
  if (p.amount <= 0) throw new HttpError(400, 'Ce paiement n’a pas de montant');
  const payer = text(b.payer, 160), receiver = text(b.receiver, 120), object = text(b.object, 300);
  if (!payer) throw new HttpError(400, 'Indiquez qui a versé l’argent');
  if (!receiver) throw new HttpError(400, 'Indiquez qui a reçu l’argent');
  if (!object) throw new HttpError(400, 'Indiquez le motif du paiement');
  const contract = c.contracts.find((d) => d.id === p.dossier_id && !d.cancelled);
  return { name: c.name, total: p.amount, data: { source: p.key, client: { name: c.name }, payer, payer_id: text(b.payer_id, 60), receiver, object, paid_on: p.date, contract_no: p.contract_no, rest: contract ? contract.rest : null, total: p.amount } };
}

router.post('/docs', wrap(async (req, res) => {
  const b = req.body || {};
  if (!Object.hasOwn(PREFIX, b.kind)) throw new HttpError(400, 'Type de document invalide');
  const date = String(b.date || ymd());
  if (!DAY.test(date) || ymd(new Date(`${date}T12:00:00`)) !== date) throw new HttpError(400, 'Date invalide');
  if (date > ymd()) throw new HttpError(400, 'La date ne peut pas être dans le futur');
  // Une création à la fois : deux personnes ne peuvent ni prendre le même numéro, ni facturer deux fois la même échéance
  const conn = await pool.getConnection();
  try {
    const [[lock]] = await conn.query("SELECT GET_LOCK('incom_finance_docs', 10) AS ok");
    if (!lock.ok) throw new HttpError(409, 'Un autre document est en cours de création, réessayez');
    const [c, { missing, start, ...info }] = [await clientOf(b.prospect_id), await companyInfo()];
    const docs = await loadDocs();
    const doc = b.kind === 'facture' ? invoiceData(b, { ...info, missing }) : receiptData(b, c);
    if (b.kind === 'facture') {
      const items = billables(c, docs);
      const seen = new Set();
      for (const l of doc.data.lines.filter((x) => x.source)) {
        const it = items.find((x) => x.key === l.source);
        if (!it || seen.has(l.source)) throw new HttpError(400, `Ligne inconnue ou en double : ${l.label}`);
        if (it.invoice) throw new HttpError(409, `Déjà facturé sur ${it.invoice} : ${it.label}`);
        seen.add(l.source);
      }
      for (const s of seen) if (s[0] === 'd' && docs.some((d) => d.kind === 'facture' && !d.cancelled_at && d.data.lines.some((l) => l.source?.startsWith(`e${s.slice(1)}-`)))) throw new HttpError(409, 'Une échéance de ce contrat est déjà facturée');
      // Les numéros suivent l'ordre des dates
      const newer = docs.find((d) => d.kind === 'facture' && d.doc_date > date);
      if (newer) throw new HttpError(400, `La facture ${newer.number} est datée du ${frDay(newer.doc_date)} : choisissez cette date ou une date plus récente`);
    } else {
      const done = docs.find((d) => d.kind === 'decharge' && !d.cancelled_at && d.data.source === doc.data.source);
      if (done) throw new HttpError(409, `Ce paiement a déjà la décharge ${done.number}`);
      if (date < doc.data.paid_on) throw new HttpError(400, `Le paiement a été reçu le ${frDay(doc.data.paid_on)} : la décharge ne peut pas être datée d’avant`);
    }
    const year = Number(date.slice(0, 4));
    const last = Math.max(0, ...docs.filter((d) => d.kind === b.kind && d.year === year).map((d) => d.seq));
    const seq = Math.max(last + 1, start?.year === year ? Number(start[b.kind]) || 0 : 0);
    const number = `${PREFIX[b.kind]}-${year}-${String(seq).padStart(4, '0')}`;
    const r = await q('INSERT INTO finance_docs (kind, year, seq, number, prospect_id, client_name, doc_date, total, data, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [b.kind, year, seq, number, c.id, doc.name, date, doc.total, JSON.stringify({ ...doc.data, company: info }), req.user.id]);
    res.json({ id: r.insertId, number });
  } finally {
    await conn.query("SELECT RELEASE_LOCK('incom_finance_docs')").catch(() => {});
    conn.release();
  }
}));

router.get('/docs/:id(\\d+)/pdf', wrap(async (req, res) => {
  const d = await one('SELECT * FROM finance_docs WHERE id=?', [req.params.id]);
  if (!d) throw new HttpError(404, 'Document introuvable');
  const pdf = await financePdf(d);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${d.number}.pdf"`);
  res.send(pdf);
}));

router.put('/docs/:id(\\d+)/cancel', wrap(async (req, res) => {
  const reason = text(req.body?.reason, 300);
  if (!reason) throw new HttpError(400, 'Indiquez pourquoi ce document est annulé');
  const r = await q('UPDATE finance_docs SET cancelled_at=NOW(), cancelled_by=?, cancel_reason=? WHERE id=? AND cancelled_at IS NULL', [req.user.id, reason, req.params.id]);
  if (!r.affectedRows) throw new HttpError(404, 'Document introuvable ou déjà annulé');
  res.json({ ok: true });
}));

// ───────── Exports (CSV lisible par Excel) ─────────
const cell = (v) => {
  let s = v == null ? '' : String(v);
  // Un nom saisi sur le site ne doit jamais devenir une formule dans Excel
  if (typeof v !== 'number' && /^[=+\-@\t]/.test(s) && !/^\+?[\d\s]+$/.test(s)) s = `'${s}`;
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const dec = (n) => String(n).replace('.', ',');
const day = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '');
function sendCsv(res, name, lines) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}.csv"`);
  res.send(`\uFEFF${lines.map((l) => l.map(cell).join(';')).join('\r\n')}`);
}
const rateText = (c) => (c.kind === 'pourcentage' ? `${dec(c.value)} % dès ${c.month.split('-').reverse().join('/')}` : `${c.value} DA (${c.month.split('-').reverse().join('/')})`);

router.get('/export/clients', wrap(async (req, res) => {
  const lines = [['Client', 'Contact', 'Téléphone', 'E-mail', 'Contrats', 'Total (DA)', 'Versé (DA)', 'Reste dû (DA)', 'En retard (DA)', 'Trop versé (DA)', 'Mode de paiement', 'Rythme', 'Dernier paiement', 'Personnel affecté', 'Commissions', 'Total commissions (DA)']];
  for (const c of await loadClients()) {
    lines.push([c.name, c.contact_name, c.phone, c.email, c.contracts.map((d) => `${d.contract_no ? `N° ${d.contract_no}` : d.title}${d.cancelled ? ' (annulé)' : ''}`).join(', '),
      c.total, c.paid, c.rest, c.late, c.over, `${c.modes.join(', ')}${c.modes.length && c.mode_planned ? ' (prévu)' : ''}`, c.plans.join(', '), day(c.last_payment),
      c.team.map((m) => `${m.name} (${m.roles.join(', ')})`).join(', '), c.team.filter((m) => m.commissions.length).map((m) => `${m.name} : ${m.commissions.map(rateText).join(' + ')}`).join(' | '),
      sum(c.team, (m) => commissionOf(m.commissions, c.payments).total)]);
  }
  sendCsv(res, `finance-clients-${ymd()}`, lines);
}));

router.get('/export/commissions', wrap(async (req, res) => {
  const month = monthOf(req.query.month);
  const lines = [['Période', 'Personne', 'Rôle', 'Client', 'Paiements du client pris en compte (DA)', 'Taux (%)', 'Commission sur paiements (DA)', 'Montant fixe (DA)', 'Total (DA)']];
  for (const r of commissionRows(await loadClients(), month)) {
    lines.push([month ? month.split('-').reverse().join('/') : 'Depuis le début', r.name, r.roles.join(', '), r.client, r.base, r.rates.map(dec).join(' / '), r.percent, r.fixed, r.total]);
  }
  sendCsv(res, `commissions-${month || 'total'}`, lines);
}));

router.get('/export/docs', wrap(async (req, res) => {
  const month = monthOf(req.query.month);
  const kind = Object.hasOwn(PREFIX, req.query.kind || '') ? req.query.kind : null;
  const n = (v) => (v == null ? '' : dec(Number(v)));
  const lines = [['Numéro', 'Type', 'Date', 'Client', 'NIF', 'RC', 'Désignation', 'Total HT (DA)', 'TVA (%)', 'TVA (DA)', 'Timbre (DA)', 'Total (DA)', 'Règlement', 'État', 'Motif d’annulation', 'Créé par']];
  const rows = (await loadDocs()).filter((d) => (!kind || d.kind === kind) && (!month || d.doc_date.slice(0, 7) === month));
  for (const d of rows.sort((a, b) => a.kind.localeCompare(b.kind) * -1 || a.year - b.year || a.seq - b.seq)) {
    const x = d.data, f = d.kind === 'facture';
    lines.push([d.number, f ? 'Facture' : 'Décharge', day(d.doc_date), d.client_name, x.client.nif, x.client.rc, brief(d).label, f ? n(x.ht) : '', f ? x.vat : '', f ? n(x.tax) : '', f ? n(x.stamp) : '', n(d.total),
      f ? { especes: 'Espèces', virement: 'Virement', cheque: 'Chèque' }[x.payment] : 'Espèces', d.cancelled_at ? 'Annulé' : 'Valide', d.cancel_reason, d.by_name]);
  }
  sendCsv(res, `factures-decharges-${month || ymd()}`, lines);
}));

module.exports = { router, loadClients };
