// Campagnes e-mailing (repris d'IN NETWORK, 20/12/2026). Une campagne part d'un modèle, se modifie tant qu'elle est
// en brouillon, puis s'envoie aux destinataires affichés avant l'envoi. L'envoi est espacé (un e-mail toutes les
// 3 secondes) pour ne pas passer pour du spam, reprend après un redémarrage du serveur, et s'arrête de lui-même
// après plusieurs échecs de suite. Chaque e-mail porte un lien de désinscription.
const crypto = require('crypto');
const { q, one } = require('../db');
const { HttpError } = require('../util');
const { isEmailConfigured, sendRawEmail } = require('../mailer');
const { escapeHtml, renderEmail, site, COMPANY } = require('./layout');
const { parseBlocks, renderBlocks, renderHero, renderSubject } = require('./blocks');
const { BUILT_IN_TEMPLATES } = require('./builtins');
const { AUDIENCES, AUDIENCE_KEYS, normalizeEmail, buildRecipients, audienceCounts } = require('./audience');

const DELAY_MS = Number(process.env.EMAILING_DELAY_MS || 3000);
const MAX_CONSECUTIVE_FAILURES = 5;
const SECRET = process.env.JWT_SECRET || 'dev-secret-a-changer';
const splitList = (v) => String(v || '').split(/[\n,]+/).map((s) => s.trim()).filter(Boolean);

// ───────── Désinscription ─────────
const unsubscribeToken = (email) => crypto.createHmac('sha256', SECRET).update(`unsubscribe:${normalizeEmail(email)}`).digest('hex').slice(0, 32);
const unsubscribeUrl = (email) => `${site()}/api/emailing/unsubscribe?e=${encodeURIComponent(normalizeEmail(email))}&t=${unsubscribeToken(email)}`;
async function unsubscribe(email, token) {
  const address = normalizeEmail(email);
  const expected = unsubscribeToken(address);
  if (!token || token.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected))) return false;
  await q('INSERT IGNORE INTO email_unsubscribes (email) VALUES (?)', [address]);
  await q("UPDATE email_campaign_recipients SET status='ignore', error='Désinscrit' WHERE email=? AND status='attente'", [address]);
  return true;
}

// ───────── Rendu ─────────
function renderFor({ subject, blocks }, values) {
  const footer = values.email
    ? `<p style="margin:28px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:12px;line-height:1.5;color:#6B7290;">Vous ne souhaitez plus recevoir nos e-mails d’information ? <a href="${escapeHtml(unsubscribeUrl(values.email))}" style="color:#6B7290;font-weight:normal;">Se désinscrire</a>.</p>`
    : '';
  const subj = renderSubject(subject, values) || 'IN COMMUNICATION';
  const [first, ...rest] = blocks;
  const hero = first?.type === 'hero' ? renderHero(first, values) : undefined;
  return { subject: subj, html: renderEmail({ subject: subj, hero, html: renderBlocks(hero ? rest : blocks, values) + footer }) };
}
const SAMPLE = { nom: 'Samia Benali', entreprise: 'Maison Jasmin', email: 'samia@exemple.dz' };
const preview = (content) => renderFor(content, SAMPLE);

// ───────── Modèles ─────────
async function ensureBuiltInTemplates() {
  const have = new Set((await q('SELECT built_in FROM email_templates WHERE built_in IS NOT NULL')).map((r) => r.built_in));
  for (const t of BUILT_IN_TEMPLATES) {
    if (!have.has(t.key)) await q('INSERT IGNORE INTO email_templates (built_in, name, description, subject, blocks) VALUES (?,?,?,?,?)', [t.key, t.name, t.description, t.subject, JSON.stringify(t.blocks)]);
  }
}
const ORDER = BUILT_IN_TEMPLATES.map((t) => t.key);
const asTemplate = (t) => ({ ...t, blocks: parseBlocks(t.blocks) });
async function listTemplates() {
  await ensureBuiltInTemplates();
  const rows = (await q('SELECT * FROM email_templates ORDER BY name')).map(asTemplate);
  return rows.sort((a, b) => (a.built_in && b.built_in ? ORDER.indexOf(a.built_in) - ORDER.indexOf(b.built_in) : a.built_in ? -1 : b.built_in ? 1 : 0));
}
async function getTemplate(id) {
  const t = await one('SELECT * FROM email_templates WHERE id=?', [id]);
  if (!t) throw new HttpError(404, 'Modèle introuvable');
  return asTemplate(t);
}
async function createTemplate({ name, description, subject, blocks, from_id }, userId) {
  const src = from_id ? await getTemplate(from_id) : null;
  const r = await q('INSERT INTO email_templates (name, description, subject, blocks, updated_by) VALUES (?,?,?,?,?)',
    [name || (src ? `${src.name} (copie)` : 'Nouveau modèle'), description ?? src?.description ?? null, subject || src?.subject || 'Des nouvelles d’IN COMMUNICATION', JSON.stringify(blocks || src?.blocks || []), userId]);
  return getTemplate(r.insertId);
}
async function updateTemplate(id, patch, userId) {
  await getTemplate(id);
  const f = []; const p = [];
  for (const k of ['name', 'description', 'subject']) if (patch[k] !== undefined) { f.push(`${k}=?`); p.push(patch[k]); }
  if (patch.blocks !== undefined) { f.push('blocks=?'); p.push(JSON.stringify(patch.blocks)); }
  if (f.length) await q(`UPDATE email_templates SET ${f.join(', ')}, updated_by=? WHERE id=?`, [...p, userId, id]);
  return getTemplate(id);
}
async function restoreTemplate(id, userId) {
  const t = await getTemplate(id);
  const src = BUILT_IN_TEMPLATES.find((b) => b.key === t.built_in);
  if (!src) throw new HttpError(400, 'Seul un modèle fourni peut être rétabli');
  await q('UPDATE email_templates SET name=?, description=?, subject=?, blocks=?, updated_by=? WHERE id=?', [src.name, src.description, src.subject, JSON.stringify(src.blocks), userId, id]);
  return getTemplate(id);
}
async function deleteTemplate(id) {
  const t = await getTemplate(id);
  if (t.built_in) throw new HttpError(400, 'Ce modèle est fourni avec le CRM : il peut être modifié, pas supprimé');
  await q('DELETE FROM email_templates WHERE id=?', [id]);
}

// ───────── Campagnes ─────────
const ST = { brouillon: 'brouillon', envoi: 'envoi', envoyee: 'envoyee', arretee: 'arretee' };
async function stats(ids) {
  const out = Object.fromEntries(ids.map((id) => [id, { total: 0, sent: 0, failed: 0, pending: 0, skipped: 0 }]));
  if (!ids.length) return out;
  for (const r of await q('SELECT campaign_id, status, COUNT(*) n FROM email_campaign_recipients WHERE campaign_id IN (?) GROUP BY campaign_id, status', [ids])) {
    const e = out[r.campaign_id]; const n = Number(r.n); e.total += n;
    if (r.status === 'envoye') e.sent += n; if (r.status === 'echec') e.failed += n; if (r.status === 'attente') e.pending += n; if (r.status === 'ignore') e.skipped += n;
  }
  return out;
}
const shape = (c) => ({ ...c, blocks: parseBlocks(c.blocks), audiences: splitList(c.audiences).filter((a) => AUDIENCE_KEYS.includes(a)), excluded_emails: splitList(c.excluded_emails) });
async function listCampaigns() {
  const rows = await q(`SELECT c.id, c.name, c.subject, c.status, c.audiences, c.created_at, c.started_at, c.finished_at, t.name template_name, cu.name created_by_name, su.name sent_by_name
    FROM email_campaigns c LEFT JOIN email_templates t ON t.id=c.template_id LEFT JOIN users cu ON cu.id=c.created_by LEFT JOIN users su ON su.id=c.sent_by ORDER BY c.created_at DESC, c.id DESC`);
  const s = await stats(rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, audiences: splitList(r.audiences), stats: s[r.id] }));
}
async function getCampaign(id) {
  const c = await one(`SELECT c.*, t.name template_name, cu.name created_by_name, su.name sent_by_name FROM email_campaigns c
    LEFT JOIN email_templates t ON t.id=c.template_id LEFT JOIN users cu ON cu.id=c.created_by LEFT JOIN users su ON su.id=c.sent_by WHERE c.id=?`, [id]);
  if (!c) throw new HttpError(404, 'Campagne introuvable');
  const recipients = c.status === ST.brouillon ? [] : await q("SELECT * FROM email_campaign_recipients WHERE campaign_id=? ORDER BY FIELD(status,'echec','attente','envoye','ignore'), email", [id]);
  return { ...shape(c), stats: (await stats([c.id]))[c.id], recipients, email_configured: isEmailConfigured() };
}
async function createCampaign({ template_id, name }, userId) {
  await ensureBuiltInTemplates();
  const t = template_id ? await getTemplate(template_id) : asTemplate(await one("SELECT * FROM email_templates WHERE built_in='standard'"));
  const date = new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  const r = await q('INSERT INTO email_campaigns (name, subject, blocks, template_id, audiences, created_by) VALUES (?,?,?,?,?,?)',
    [String(name || '').trim().slice(0, 150) || `${t.name} — ${date}`, t.subject, JSON.stringify(t.blocks), t.id, t.built_in === 'video-espace' ? 'clients_sans_connexion' : 'clients_actifs', userId]);
  return getCampaign(r.insertId);
}
async function draft(id) {
  const c = await one('SELECT * FROM email_campaigns WHERE id=?', [id]);
  if (!c) throw new HttpError(404, 'Campagne introuvable');
  if (c.status !== ST.brouillon) throw new HttpError(409, 'Cette campagne est déjà partie : dupliquez-la pour en préparer une nouvelle');
  return c;
}
async function updateCampaign(id, patch) {
  await draft(id);
  const f = []; const p = [];
  if (patch.name !== undefined) { f.push('name=?'); p.push(patch.name); }
  if (patch.subject !== undefined) { f.push('subject=?'); p.push(patch.subject); }
  if (patch.blocks !== undefined) { f.push('blocks=?'); p.push(JSON.stringify(patch.blocks)); }
  if (patch.audiences !== undefined) { f.push('audiences=?'); p.push(patch.audiences.join(',')); }
  if (patch.extra_emails !== undefined) { f.push('extra_emails=?'); p.push(patch.extra_emails || null); }
  if (patch.excluded_emails !== undefined) { f.push('excluded_emails=?'); p.push(patch.excluded_emails.map(normalizeEmail).join('\n') || null); }
  if (f.length) await q(`UPDATE email_campaigns SET ${f.join(', ')} WHERE id=?`, [...p, id]);
  return getCampaign(id);
}
async function deleteCampaign(id) { await draft(id); await q('DELETE FROM email_campaigns WHERE id=?', [id]); }
async function duplicateCampaign(id, userId) {
  const s = await one('SELECT * FROM email_campaigns WHERE id=?', [id]);
  if (!s) throw new HttpError(404, 'Campagne introuvable');
  const r = await q('INSERT INTO email_campaigns (name, subject, blocks, template_id, audiences, extra_emails, created_by) VALUES (?,?,?,?,?,?,?)',
    [`${s.name} (copie)`.slice(0, 150), s.subject, typeof s.blocks === 'string' ? s.blocks : JSON.stringify(s.blocks), s.template_id, s.audiences, s.extra_emails, userId]);
  return getCampaign(r.insertId);
}
async function campaignRecipients(id) {
  const c = await one('SELECT * FROM email_campaigns WHERE id=?', [id]);
  if (!c) throw new HttpError(404, 'Campagne introuvable');
  const s = shape(c);
  const built = await buildRecipients({ audiences: s.audiences, extraEmails: c.extra_emails, excludedEmails: s.excluded_emails });
  const sizes = await audienceCounts();
  return { audiences: AUDIENCE_KEYS.map((key) => ({ key, ...AUDIENCES[key], count: sizes[key] })), recipients: built.recipients, selected_count: built.selected.length, invalid: built.invalid, skipped: built.skipped };
}
async function sendTest(content, user) {
  const u = await one('SELECT email, name FROM users WHERE id=?', [user.id]);
  const mail = renderFor(content, { nom: u.name, entreprise: SAMPLE.entreprise, email: u.email });
  await sendRawEmail({ to: u.email, subject: `[Test] ${mail.subject}`, html: mail.html, replyTo: COMPANY.email });
  return { to: u.email };
}
async function startCampaign(id, userId) {
  const c = await draft(id);
  const s = shape(c);
  if (!String(c.subject).trim()) throw new HttpError(400, 'Ajoutez un objet à l’e-mail');
  if (!s.blocks.length) throw new HttpError(400, 'Le message est vide');
  if (!isEmailConfigured()) throw new HttpError(400, 'Aucune messagerie n’est configurée sur le serveur (SMTP) : rien n’a été envoyé');
  if (/\/\/(localhost|127\.0\.0\.1)/.test(site()) && process.env.NODE_ENV === 'production') throw new HttpError(400, 'L’adresse du site (SITE_URL) n’est pas configurée sur le serveur : rien n’a été envoyé');
  const { selected } = await buildRecipients({ audiences: s.audiences, extraEmails: c.extra_emails, excludedEmails: s.excluded_emails });
  if (!selected.length) throw new HttpError(400, 'Aucun destinataire : choisissez un public ou ajoutez des adresses');
  const r = await q("UPDATE email_campaigns SET status='envoi', sent_by=?, started_at=NOW() WHERE id=? AND status='brouillon'", [userId, id]);
  if (!r.affectedRows) throw new HttpError(409, 'Cette campagne est déjà en cours d’envoi');
  for (let i = 0; i < selected.length; i += 200) {
    const part = selected.slice(i, i + 200);
    await q('INSERT IGNORE INTO email_campaign_recipients (campaign_id, email, name, company, prospect_id) VALUES ?', [part.map((x) => [id, x.email, x.name, x.company, x.prospect_id])]);
  }
  kick();
  return getCampaign(id);
}
async function stopCampaign(id, userId) {
  const u = await one('SELECT name FROM users WHERE id=?', [userId]);
  const r = await q("UPDATE email_campaigns SET status='arretee', stopped_reason=? WHERE id=? AND status='envoi'", [`Arrêtée par ${u?.name || 'un membre de l’équipe'} le ${new Date().toLocaleString('fr-FR')}.`, id]);
  if (!r.affectedRows) throw new HttpError(409, 'Cette campagne n’est pas en cours d’envoi');
  return getCampaign(id);
}
// Reprendre : les adresses déjà servies ne reçoivent rien de plus ; les échecs sont retentés
async function resumeCampaign(id) {
  if (!isEmailConfigured()) throw new HttpError(400, 'Aucune messagerie n’est configurée sur le serveur (SMTP)');
  await q("UPDATE email_campaign_recipients SET status='attente', error=NULL WHERE campaign_id=? AND status='echec'", [id]);
  const r = await q("UPDATE email_campaigns SET status='envoi', stopped_reason=NULL, finished_at=NULL WHERE id=? AND status IN ('arretee','envoyee')", [id]);
  if (!r.affectedRows) throw new HttpError(409, 'Cette campagne ne peut pas être reprise');
  kick();
  return getCampaign(id);
}

// ───────── Envoi : un seul à la fois ─────────
let worker = null;
function kick() {
  if (worker) return;
  worker = drain().catch((e) => console.error('[emailing] envoi interrompu', e)).finally(() => { worker = null; });
}
function resumeInterrupted() {
  one("SELECT COUNT(*) n FROM email_campaigns WHERE status='envoi'").then((r) => { if (Number(r?.n)) { console.log(`[emailing] reprise de ${r.n} envoi(s)`); kick(); } }).catch(() => {});
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function drain() {
  for (;;) {
    const c = await one("SELECT id FROM email_campaigns WHERE status='envoi' ORDER BY started_at LIMIT 1");
    if (!c) return;
    await deliver(c.id);
  }
}
async function deliver(id) {
  let consecutive = 0; let first = true;
  for (;;) {
    if (!first) await sleep(DELAY_MS);
    first = false;
    const c = await one('SELECT * FROM email_campaigns WHERE id=?', [id]);
    if (!c || c.status !== ST.envoi) return;
    const r = await one("SELECT * FROM email_campaign_recipients WHERE campaign_id=? AND status='attente' ORDER BY id LIMIT 1", [id]);
    if (!r) { await q("UPDATE email_campaigns SET status='envoyee', finished_at=NOW() WHERE id=? AND status='envoi'", [id]); return; }
    const mail = renderFor({ subject: c.subject, blocks: parseBlocks(c.blocks) }, { nom: r.name, entreprise: r.company, email: r.email });
    try {
      await sendRawEmail({ to: r.email, subject: mail.subject, html: mail.html, replyTo: COMPANY.email,
        headers: { 'List-Unsubscribe': `<${unsubscribeUrl(r.email)}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
      await q("UPDATE email_campaign_recipients SET status='envoye', sent_at=NOW(), error=NULL WHERE id=?", [r.id]);
      consecutive = 0;
    } catch (e) {
      consecutive += 1;
      const msg = String(e?.message || e).slice(0, 1000);
      await q("UPDATE email_campaign_recipients SET status='echec', error=? WHERE id=?", [msg, r.id]);
      if (consecutive >= MAX_CONSECUTIVE_FAILURES) {
        await q("UPDATE email_campaigns SET status='arretee', stopped_reason=? WHERE id=? AND status='envoi'", [`Envoi arrêté après ${MAX_CONSECUTIVE_FAILURES} échecs de suite (dernier : ${msg.slice(0, 300)}). Vérifiez la messagerie, puis reprenez l’envoi.`, id]);
        return;
      }
    }
  }
}

module.exports = { unsubscribe, preview, listTemplates, getTemplate, createTemplate, updateTemplate, restoreTemplate, deleteTemplate,
  listCampaigns, getCampaign, createCampaign, updateCampaign, deleteCampaign, duplicateCampaign, campaignRecipients, sendTest, startCampaign, stopCampaign, resumeCampaign, resumeInterrupted };
