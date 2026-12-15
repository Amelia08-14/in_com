// Échéancier des contrats : une facture par mois, à la même date que le premier paiement.
// Le retard se calcule toujours à partir de ce qui a réellement été encaissé : les encaissements
// soldent les échéances dans l'ordre (la plus ancienne d'abord). Un client qui a réglé sa mensualité
// n'est donc jamais signalé en retard ; seule une échéance passée et non couverte l'est.
const { q, one } = require('./db');
const { notify, notifyRole, ymd } = require('./util');

const fmt = (n) => `${Number(n || 0).toLocaleString('fr-FR')} DA`;

// Même jour du mois, k mois plus tard (31 janvier + 1 mois → 28 ou 29 février)
function addMonths(day, k) {
  const [y, m, d] = String(day).slice(0, 10).split('-').map(Number);
  const last = new Date(y, m - 1 + k + 1, 0).getDate();
  return ymd(new Date(y, m - 1 + k, Math.min(d, last)));
}

// Colonnes nécessaires au calcul (à joindre avec « dossiers d LEFT JOIN offers o »)
const BILLING_COLS = `d.id, d.contract_no, d.payment_confirmed_at, d.payment_plan, d.engagement_months, d.status AS dossier_status,
  COALESCE(o.price_month, 0) AS price_month,
  COALESCE((SELECT SUM(i.total) FROM dossier_items i WHERE i.dossier_id=d.id), 0) AS items_total,
  COALESCE((SELECT SUM(dp.amount) FROM dossier_payments dp WHERE dp.dossier_id=d.id), 0) AS paid_sum,
  (SELECT dp.amount FROM dossier_payments dp WHERE dp.dossier_id=d.id ORDER BY dp.paid_at, dp.id LIMIT 1) AS first_paid`;

const invoiceNo = (d, seq) => `F-${d.contract_no ? String(d.contract_no).padStart(4, '0') : `D${d.id}`}-${String(seq).padStart(2, '0')}`;

// Échéances prévues du contrat, selon le plan choisi au premier paiement
function schedule(d) {
  if (!d.payment_confirmed_at) return [];
  const start = String(d.payment_confirmed_at).slice(0, 10);
  const months = Math.max(1, Number(d.engagement_months) || 1);
  const monthly = Number(d.price_month) || 0;
  const items = Number(d.items_total) || 0;
  const total = monthly * months + items;
  // Dossiers payés avant le choix du plan : un engagement de plusieurs mois se paie au mois
  const plan = d.payment_plan || (months > 1 ? 'mensuel' : 'complet');
  const out = [];
  if (plan === 'mensuel' && months > 1) {
    for (let k = 0; k < months; k++) {
      out.push({ seq: k + 1, due_date: addMonths(start, k), amount: monthly + (k === 0 ? items : 0), label: `Mensualité ${k + 1}/${months}${k === 0 && items ? ' + services' : ''}` });
    }
  } else if (plan === 'acompte' && Number(d.first_paid) > 0 && Number(d.first_paid) < total) {
    out.push({ seq: 1, due_date: start, amount: Number(d.first_paid), label: 'Acompte' });
    out.push({ seq: 2, due_date: addMonths(start, 1), amount: total - Number(d.first_paid), label: 'Solde du contrat' });
  } else {
    out.push({ seq: 1, due_date: start, amount: total || Number(d.first_paid) || 0, label: months > 1 ? `Contrat de ${months} mois` : 'Contrat' });
  }
  return out.map((e) => ({ ...e, number: invoiceNo(d, e.seq) }));
}

// État de chaque échéance et du dossier. Les encaissements couvrent les échéances dans l'ordre.
function billing(d, today = ymd()) {
  let left = Number(d.paid_sum) || 0;
  const items = schedule(d).map((e) => {
    const paid = Math.min(e.amount, left);
    left -= paid;
    const status = paid >= e.amount ? 'payee' : e.due_date > today ? 'a_venir' : e.due_date === today ? 'a_payer' : 'en_retard';
    return { ...e, paid, rest: e.amount - paid, status, issued: e.due_date <= today };
  });
  // Contrat annulé : plus rien à réclamer, l'échéancier reste pour mémoire
  if (d.dossier_status === 'annule') return { state: 'annule', items: items.map((e) => ({ ...e, status: e.status === 'payee' ? 'payee' : 'annulee' })), next: null, late_count: 0, late_amount: 0, due_now: 0, engagement_end: null, engagement_over: false };
  const late = items.filter((e) => e.status === 'en_retard');
  const open = items.filter((e) => e.status !== 'payee');
  const next = open[0] || null;
  const state = !items.length ? 'non_demarre' : late.length ? 'en_retard' : !open.length ? 'solde' : next.status === 'a_payer' ? 'a_payer' : 'a_jour';
  const end = items.length && Number(d.engagement_months) > 0 ? addMonths(String(d.payment_confirmed_at).slice(0, 10), Number(d.engagement_months)) : null;
  return {
    state, items, next,
    late_count: late.length, late_amount: late.reduce((s, e) => s + e.rest, 0),
    // Montant à encaisser aujourd'hui pour être à jour (retards + échéance du jour)
    due_now: items.filter((e) => e.issued).reduce((s, e) => s + e.rest, 0),
    engagement_end: end, engagement_over: !!end && end <= today,
  };
}

async function billingFor(dossierId) {
  const d = await one(`SELECT ${BILLING_COLS} FROM dossiers d LEFT JOIN offers o ON o.id=d.offer_id WHERE d.id=?`, [dossierId]);
  return d ? billing(d) : null;
}

// Factures du jour : chaque échéance arrivée à sa date devient une facture (une seule fois).
// Le client et le recouvrement sont prévenus ; une échéance déjà couverte par un paiement d'avance est créée payée.
async function syncInvoices(dossierId = null) {
  const rows = await q(
    `SELECT ${BILLING_COLS}, p.name AS client_name, p.client_user_id FROM dossiers d LEFT JOIN offers o ON o.id=d.offer_id JOIN prospects p ON p.id=d.prospect_id
     WHERE d.payment_confirmed_at IS NOT NULL AND d.status<>'annule' ${dossierId ? 'AND d.id=?' : ''}`, dossierId ? [dossierId] : []);
  let created = 0;
  for (const d of rows) {
    const b = billing(d);
    for (const e of b.items.filter((x) => x.issued)) {
      const r = await q('INSERT IGNORE INTO dossier_invoices (dossier_id, seq, number, label, due_date, amount) VALUES (?,?,?,?,?,?)',
        [d.id, e.seq, e.number, e.label, e.due_date, e.amount]);
      if (!r.affectedRows) continue;
      created++;
      // La première facture correspond au paiement confirmé : pas de relance
      if (e.seq === 1 || e.status === 'payee') continue;
      if (d.client_user_id) await notify(d.client_user_id, `Nouvelle facture ${e.number} : ${e.label}, ${fmt(e.amount)}. Merci de régler votre échéance.`, '/espace-client/projets');
      await notifyRole('recouvrement', `Échéance du jour : ${d.client_name}, ${e.label}, ${fmt(e.rest)} à encaisser.`, '/dashboard/dossiers');
    }
  }
  return created;
}

// Résumé des retards de paiement de tous les dossiers (tableaux de bord)
async function lateSummary() {
  const rows = await q(`SELECT ${BILLING_COLS}, p.name AS client_name FROM dossiers d LEFT JOIN offers o ON o.id=d.offer_id JOIN prospects p ON p.id=d.prospect_id WHERE d.payment_confirmed_at IS NOT NULL AND d.status<>'annule'`);
  const all = rows.map((d) => ({ id: d.id, client_name: d.client_name, ...billing(d) }));
  const late = all.filter((b) => b.state === 'en_retard');
  const month = ymd().slice(0, 7);
  const thisMonth = all.flatMap((b) => b.items.filter((e) => e.due_date.slice(0, 7) === month));
  return {
    late_count: late.length,
    late_amount: late.reduce((s, b) => s + b.late_amount, 0),
    late,
    month_due: thisMonth.reduce((s, e) => s + e.amount, 0),
    month_paid: thisMonth.reduce((s, e) => s + e.paid, 0),
  };
}

module.exports = { BILLING_COLS, addMonths, schedule, billing, billingFor, syncInvoices, lateSummary };
