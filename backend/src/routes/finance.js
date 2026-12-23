// Finance : ce que chaque client doit, ce qu'il a versé et comment, et les commissions du personnel affecté.
// Réservé à la finance, à la responsable communication et à la direction. Lecture seule, sauf les commissions :
// les encaissements restent enregistrés dans le dossier.
const router = require('express').Router();
const { q, one } = require('../db');
const { allow, ROLES, CC_STANDBY } = require('../auth');
const { ymd, wrap, HttpError } = require('../util');
const { BILLING_COLS, billing } = require('../billing');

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
        mode: MODES[d.payment_mode] || null, plan: d.payment_confirmed_at ? PLANS[d.payment_plan] || (Number(d.engagement_months) > 1 ? PLANS.mensuel : PLANS.complet) : null,
      };
    });
    const extras = (by.orders[p.id] || []).map((o) => ({ id: o.id, label: `${o.quantity > 1 ? `${o.quantity} × ` : ''}${o.service}`, price: Number(o.price), paid: o.status === 'payee', paid_at: o.status === 'payee' ? o.paid_at : null }));
    const paidExtras = extras.filter((o) => o.paid);
    const received = [
      ...(by.payments[p.id] || []).map((x) => ({ key: `p${x.id}`, amount: Number(x.amount), date: String(x.paid_at).slice(0, 10), mode: MODES[x.mode] || null, label: x.note || 'Encaissement', contract_no: x.contract_no, by_name: x.by_name })),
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
  for (const c of clients) for (const m of c.team) m.total = commissionOf(m.commissions, c.payments).total;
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

module.exports = { router, loadClients };
