// Publics des campagnes : à qui écrire. Une adresse n'apparaît qu'une fois ; les désinscrits et les fiches
// « À éviter » ne reçoivent jamais rien.
const { q } = require('../db');

const AUDIENCES = {
  clients_actifs: { label: 'Clients en cours', hint: 'Clients avec au moins un contrat qui n’est pas annulé.' },
  clients_sans_connexion: { label: 'Clients jamais connectés', hint: 'Clients dont l’espace client existe mais qui ne s’y sont jamais connectés : idéal pour la vidéo.' },
  clients_tous: { label: 'Tous les clients', hint: 'Toutes les fiches clientes, anciennes comprises.' },
  prospects: { label: 'Prospects', hint: 'Prospects, qualifiés et promesses de signature qui ont un e-mail.' },
};
const AUDIENCE_KEYS = Object.keys(AUDIENCES);
const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]{2,}$/;
const normalizeEmail = (v) => String(v || '').trim().toLowerCase();

const BASE = `SELECT p.id prospect_id, p.name company, COALESCE(NULLIF(p.contact_name,''), u.name) name, COALESCE(NULLIF(p.email,''), u.email) email
  FROM prospects p LEFT JOIN users u ON u.id=p.client_user_id`;
const SQL = {
  clients_actifs: `${BASE} WHERE p.label='client' AND EXISTS (SELECT 1 FROM dossiers d WHERE d.prospect_id=p.id AND d.status<>'annule')`,
  clients_sans_connexion: `${BASE} WHERE p.label='client' AND u.id IS NOT NULL AND u.active=1 AND u.last_login_at IS NULL`,
  clients_tous: `${BASE} WHERE p.label='client'`,
  prospects: `${BASE} WHERE p.label IN ('prospect','qualifie','promesse')`,
};

async function audienceRecipients(key) {
  const rows = await q(`${SQL[key]} ORDER BY p.name`);
  return rows.filter((r) => EMAIL.test(String(r.email || '').trim())).map((r) => ({ email: normalizeEmail(r.email), name: r.name || null, company: r.company || null, prospect_id: r.prospect_id, source: AUDIENCES[key].label }));
}

// « Nom <adresse> », « adresse ; adresse » ou une par ligne
function parseExtraEmails(raw) {
  const recipients = []; const invalid = [];
  for (const part of String(raw || '').split(/[\n;,]+/).map((s) => s.trim()).filter(Boolean)) {
    const m = part.match(/^(.*)<([^>]+)>$/);
    const email = normalizeEmail(m ? m[2] : part);
    if (EMAIL.test(email)) recipients.push({ email, name: m ? m[1].trim().replace(/^"|"$/g, '') || null : null, company: null, prospect_id: null, source: 'Ajoutée à la main' });
    else invalid.push(part);
  }
  return { recipients, invalid };
}

// Destinataires d'une campagne : publics + adresses ajoutées, sans doublon ; décochés et désinscrits à part
async function buildRecipients({ audiences, extraEmails, excludedEmails }) {
  const seen = new Map();
  for (const key of audiences.filter((k) => AUDIENCE_KEYS.includes(k))) for (const r of await audienceRecipients(key)) if (!seen.has(r.email)) seen.set(r.email, r);
  const extra = parseExtraEmails(extraEmails);
  for (const r of extra.recipients) if (!seen.has(r.email)) seen.set(r.email, r);
  const blocked = new Set((await q("SELECT LOWER(p.email) e FROM prospects p WHERE p.label='a_eviter' AND p.email<>''")).map((r) => r.e));
  const unsub = new Set((await q('SELECT email FROM email_unsubscribes')).map((r) => r.email));
  const excluded = new Set((excludedEmails || []).map(normalizeEmail));
  const skipped = []; const recipients = [];
  for (const r of seen.values()) {
    if (unsub.has(r.email)) skipped.push({ email: r.email, reason: 'Désinscrit' });
    else if (blocked.has(r.email)) skipped.push({ email: r.email, reason: 'Fiche « À éviter »' });
    else recipients.push({ ...r, excluded: excluded.has(r.email) });
  }
  return { recipients, selected: recipients.filter((r) => !r.excluded), invalid: extra.invalid, skipped };
}

async function audienceCounts() {
  const out = {};
  for (const k of AUDIENCE_KEYS) out[k] = new Set((await audienceRecipients(k)).map((r) => r.email)).size;
  return out;
}

module.exports = { AUDIENCES, AUDIENCE_KEYS, EMAIL, normalizeEmail, buildRecipients, audienceCounts };
