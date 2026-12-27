// Calendrier éditorial : la production d'un abonnement se prépare mois par mois, semaine par semaine.
// 1. Le community manager prépare le calendrier du mois (pré-rempli avec les quantités de la formule).
// 2. Il l'envoie au client, qui le valide ou demande une modification (l'équipe peut aussi valider pour lui,
//    quand le client a donné son accord par téléphone ou WhatsApp).
// 3. À la validation, chaque contenu devient une tâche pour le graphiste (ou le photographe), avec l'échéance de sa semaine.
const router = require('express').Router();
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { q, one } = require('../db');
const { PRODUCTION, CC_STANDBY } = require('../auth');
const { notify, notifyRole, ymd, isWorkday, wrap, HttpError } = require('../util');
const { assertActive } = require('../suspension');
const { addReport } = require('./journal');
const { reopenDossier, logDossier } = require('../flow');

const TYPES = { conception: 'Post', story: 'Story', reel: 'Reel', photo: 'Photo', video: 'Vidéo' };
const EDITORS = ['admin', 'community_manager', 'responsable_communication', 'charge_clientele'];
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const OPEN = ['a_faire', 'en_cours', 'modification_demandee'];

// Semaines du mois : 1-7, 8-14, 15-21, 22 à la fin
const lastDay = (month) => new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
function weekRange(month, week) {
  const start = (week - 1) * 7 + 1;
  const end = week === 4 ? lastDay(month) : week * 7;
  return [`${month}-${String(start).padStart(2, '0')}`, `${month}-${String(end).padStart(2, '0')}`];
}
// Échéance de production : 2 jours avant la publication prévue, sinon le dernier jour ouvré de la semaine ;
// jamais dans le passé, et jamais un vendredi ou un samedi
function dueDate(month, week, publishDate) {
  let d = publishDate ? new Date(`${publishDate}T12:00:00`) : new Date(`${weekRange(month, week)[1]}T12:00:00`);
  if (publishDate) d.setDate(d.getDate() - 2);
  while (!isWorkday(d)) d.setDate(d.getDate() - 1);
  const today = new Date(`${ymd()}T12:00:00`);
  if (d < today) { d = today; while (!isWorkday(d)) d.setDate(d.getDate() + 1); }
  return ymd(d);
}

async function getCalendar(id) {
  const c = await one(
    `SELECT c.*, p.name AS client_name, p.client_user_id, p.brand_primary, p.brand_accent, p.brand_tagline, d.title AS dossier_title FROM editorial_calendars c
     JOIN prospects p ON p.id=c.prospect_id JOIN dossiers d ON d.id=c.dossier_id WHERE c.id=?`, [id]);
  if (!c) throw new HttpError(404, 'Calendrier introuvable');
  return c;
}

// Accès : le client à son calendrier ; l'équipe qui suit le client ; les responsables et la direction
async function canSee(user, prospectId) {
  if (user.role === 'client') return !!(await one('SELECT id FROM prospects WHERE id=? AND client_user_id=?', [prospectId, user.id]));
  if (['admin', 'responsable_communication', 'responsable_commercial', 'responsable_technique'].includes(user.role)) return true;
  return !!(await one('SELECT 1 AS ok FROM client_assignments WHERE prospect_id=? AND user_id=?', [prospectId, user.id]));
}
async function canEdit(user, prospectId) {
  return EDITORS.includes(user.role) && (await canSee(user, prospectId));
}
// Graphiste, photographe, développeur, media buyer : ils ajustent et complètent le calendrier de leurs clients.
// Retirer un contenu, l'envoyer au client et le valider restent au community manager et aux responsables.
async function canAdjust(user, prospectId) {
  return (EDITORS.includes(user.role) || PRODUCTION.includes(user.role)) && (await canSee(user, prospectId));
}

const weekNotes = (v) => { let a = []; try { a = JSON.parse(v || '[]'); } catch { /* texte illisible : ignoré */ } return [0, 1, 2, 3].map((k) => String(a?.[k] || '')); };

async function withItems(c) {
  const items = await q(
    `SELECT i.*, t.status AS task_status, u.name AS assigned_name FROM editorial_items i
     LEFT JOIN tasks t ON t.id=i.task_id LEFT JOIN users u ON u.id=t.assigned_to
     WHERE i.calendar_id=? ORDER BY i.week, i.sort, i.id`, [c.id]);
  // Lien de la présentation interactive : créé à la première lecture, il ne change plus
  if (!c.share_token) {
    await q('UPDATE editorial_calendars SET share_token=?, updated_at=updated_at WHERE id=? AND share_token IS NULL', [crypto.randomBytes(16).toString('hex'), c.id]);
    c.share_token = (await one('SELECT share_token FROM editorial_calendars WHERE id=?', [c.id])).share_token;
  }
  return { ...c, week_notes: weekNotes(c.week_notes), items, weeks: [1, 2, 3, 4].map((w) => weekRange(c.month, w)) };
}

// Calendriers d'un dossier (le client : ceux qui lui ont été envoyés)
router.get('/', wrap(async (req, res) => {
  const d = await one('SELECT id, prospect_id FROM dossiers WHERE id=?', [req.query.dossier_id]);
  if (!d) throw new HttpError(404, 'Dossier introuvable');
  if (!(await canSee(req.user, d.prospect_id))) throw new HttpError(403, 'Accès refusé');
  const rows = await q(
    `SELECT c.*, p.brand_primary, p.brand_accent, p.brand_tagline FROM editorial_calendars c JOIN prospects p ON p.id=c.prospect_id
     WHERE c.dossier_id=? ${req.user.role === 'client' ? "AND c.status<>'brouillon'" : ''} ORDER BY c.month DESC`, [d.id]);
  res.json(await Promise.all(rows.map(withItems)));
}));

// Nouveau calendrier du mois, pré-rempli avec les quantités de la formule réparties sur les 4 semaines
router.post('/', wrap(async (req, res) => {
  const month = String(req.body.month || '');
  if (!MONTH.test(month)) throw new HttpError(400, 'Mois invalide');
  const d = await one(
    `SELECT d.*, o.posts_month, o.stories_month, o.reels_month FROM dossiers d LEFT JOIN offers o ON o.id=d.offer_id WHERE d.id=?`, [req.body.dossier_id]);
  if (!d) throw new HttpError(404, 'Dossier introuvable');
  if (!(await canEdit(req.user, d.prospect_id))) throw new HttpError(403, 'Seuls le community manager du client et les responsables préparent le calendrier');
  await assertActive(d.prospect_id, d.id);
  if (d.status === 'signe') throw new HttpError(400, 'Le calendrier se prépare une fois le paiement confirmé');
  const exists = await one('SELECT id FROM editorial_calendars WHERE dossier_id=? AND month=?', [d.id, month]);
  if (exists) return res.json(await withItems(await getCalendar(exists.id)));
  const r = await q('INSERT INTO editorial_calendars (dossier_id, prospect_id, month, created_by) VALUES (?,?,?,?)', [d.id, d.prospect_id, month, req.user.id]);
  let sort = 0;
  for (const [type, n] of [['conception', d.posts_month], ['story', d.stories_month], ['reel', d.reels_month]]) {
    for (let k = 0; k < (Number(n) || 0); k++) {
      const week = Math.min(4, Math.floor((k * 4) / n) + 1);
      await q('INSERT INTO editorial_items (calendar_id, week, type, theme, sort) VALUES (?,?,?,?,?)',
        [r.insertId, week, type, `${TYPES[type]} ${k + 1}`, sort++]);
    }
  }
  res.json(await withItems(await getCalendar(r.insertId)));
}));

// Contenus du calendrier, à tout moment (même validé) : l'équipe garde la main sur tout le mois.
// Avant validation : la liste est simplement remplacée.
// Calendrier validé : chaque contenu garde sa tâche ; une modification met à jour la tâche (si elle n'est pas
// encore rendue), un contenu ajouté crée sa tâche aussitôt, un contenu retiré supprime sa tâche si personne
// ne l'a commencée (une tâche commencée est gardée).
const cleanItem = (it, month) => ({
  id: Number(it.id) || null,
  week: Math.min(4, Math.max(1, parseInt(it.week, 10) || 1)),
  type: TYPES[it.type] ? it.type : 'conception',
  theme: String(it.theme || '').slice(0, 200) || null,
  brief: String(it.brief || '').slice(0, 4000) || null,
  caption: String(it.caption || '').trim().slice(0, 4000) || null,
  pillar: String(it.pillar || '').trim().slice(0, 80) || null,
  goal: String(it.goal || '').trim().slice(0, 80) || null,
  cta: String(it.cta || '').trim().slice(0, 160) || null,
  publish_date: /^\d{4}-\d{2}-\d{2}$/.test(it.publish_date || '') && String(it.publish_date).startsWith(month) ? it.publish_date : null,
});
// Consigne de la tâche : la consigne, la légende à publier, l'appel à l'action et la date
const taskBrief = (it) => [it.brief, it.caption && `Légende :\n${it.caption}`, it.cta && `Appel à l’action : ${it.cta}`,
  it.publish_date && `Publication prévue le ${it.publish_date.split('-').reverse().join('/')}`].filter(Boolean).join('\n') || null;
router.put('/:id', wrap(async (req, res) => {
  const c = await getCalendar(req.params.id);
  await assertActive(c.prospect_id, c.dossier_id);
  if (!(await canAdjust(req.user, c.prospect_id))) throw new HttpError(403, 'Accès refusé');
  const items = (Array.isArray(req.body.items) ? req.body.items : []).slice(0, 300).map((it) => cleanItem(it, c.month));
  const restricted = !EDITORS.includes(req.user.role);
  if (restricted) {
    const ids = (await q('SELECT id FROM editorial_items WHERE calendar_id=?', [c.id])).map((i) => i.id);
    if (ids.some((id) => !items.some((i) => i.id === id))) throw new HttpError(403, 'Seuls le community manager et les responsables retirent un contenu du calendrier. Rechargez la page si le calendrier vient de changer.');
  }
  // Chaque modification apparaît dans le suivi du responsable communication
  const journal = (what) => addReport({ userId: req.user.id, prospectId: c.prospect_id, kind: 'calendrier', note: `Calendrier de ${monthLabel(c.month)} : ${what}` });
  if (c.status !== 'valide') {
    await q('DELETE FROM editorial_items WHERE calendar_id=?', [c.id]);
    let sort = 0;
    for (const it of items) {
      await q('INSERT INTO editorial_items (calendar_id, week, type, theme, brief, caption, pillar, goal, cta, publish_date, sort) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        [c.id, it.week, it.type, it.theme, it.brief, it.caption, it.pillar, it.goal, it.cta, it.publish_date, sort++]);
    }
    await journal(`contenus enregistrés (${items.length})`);
    return res.json(await withItems(await getCalendar(c.id)));
  }

  const p = await one('SELECT name FROM prospects WHERE id=?', [c.prospect_id]);
  const before = await q('SELECT i.*, t.status AS task_status, t.assigned_to FROM editorial_items i LEFT JOIN tasks t ON t.id=i.task_id WHERE i.calendar_id=?', [c.id]);
  const keep = new Set(items.filter((i) => i.id).map((i) => i.id));
  const report = { updated: 0, added: 0, removed: 0, kept: 0 };
  const touched = {};
  // Retirés : tâche supprimée si personne ne l'a commencée, sinon gardée (le contenu sort seulement du calendrier)
  for (const old of before.filter((o) => !keep.has(o.id))) {
    await q('DELETE FROM editorial_items WHERE id=?', [old.id]);
    if (old.task_id && old.task_status === 'a_faire') {
      await q('DELETE FROM tasks WHERE id=?', [old.task_id]);
      touched[old.assigned_to] = (touched[old.assigned_to] || 0) + 1;
      report.removed++;
    } else if (old.task_id) report.kept++;
    else report.removed++;
  }
  let sort = 0;
  for (const it of items) {
    const old = it.id && before.find((o) => o.id === it.id);
    if (old) {
      const changed = old.week !== it.week || old.type !== it.type || (old.theme || null) !== it.theme || (old.brief || null) !== it.brief || (old.caption || null) !== it.caption || (old.pillar || null) !== it.pillar || (old.goal || null) !== it.goal || (old.cta || null) !== it.cta || (old.publish_date || null) !== it.publish_date;
      await q('UPDATE editorial_items SET week=?, type=?, theme=?, brief=?, caption=?, pillar=?, goal=?, cta=?, publish_date=?, sort=? WHERE id=?', [it.week, it.type, it.theme, it.brief, it.caption, it.pillar, it.goal, it.cta, it.publish_date, sort++, it.id]);
      // La tâche suit le contenu tant qu'elle n'est pas rendue (pas d'échéance ni de consigne changée sous les pieds d'une validation)
      if (changed && old.task_id && OPEN.includes(old.task_status)) {
        const brief = taskBrief(it);
        await q('UPDATE tasks SET type=?, theme=?, brief=?, due_date=? WHERE id=?',
          [it.type, `${it.theme || TYPES[it.type]} · S${it.week} — ${p.name}`.slice(0, 200), brief, dueDate(c.month, it.week, it.publish_date), old.task_id]);
        await q("INSERT INTO task_history (task_id, user_id, action, status, note) VALUES (?,?, 'modification_calendrier', ?, 'Contenu modifié dans le calendrier éditorial')", [old.task_id, req.user.id, old.task_status]);
        touched[old.assigned_to] = (touched[old.assigned_to] || 0) + 1;
      }
      if (changed) report.updated++;
    } else {
      // Ajouté : sa tâche est créée tout de suite (createTasks prend les contenus sans tâche)
      await q('INSERT INTO editorial_items (calendar_id, week, type, theme, brief, caption, pillar, goal, cta, publish_date, sort) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        [c.id, it.week, it.type, it.theme, it.brief, it.caption, it.pillar, it.goal, it.cta, it.publish_date, sort++]);
      report.added++;
    }
  }
  if (report.added) await createTasks(c, req.user);
  const label = monthLabel(c.month);
  for (const [id, n] of Object.entries(touched)) {
    if (Number(id)) await notify(Number(id), `Calendrier de ${label} modifié pour ${p.name} : ${n} tâche${n > 1 ? 's' : ''} mise${n > 1 ? 's' : ''} à jour ou retirée${n > 1 ? 's' : ''}. Voir « Mes tâches ».`, '/dashboard/taches');
  }
  const parts = [report.added && `${report.added} ajouté(s)`, report.updated && `${report.updated} modifié(s)`, report.removed && `${report.removed} retiré(s)`, report.kept && `${report.kept} retiré(s) du calendrier, tâche déjà commencée gardée`].filter(Boolean);
  if (parts.length) await journal(parts.join(', '));
  if (parts.length) await logDossier(c.dossier_id, req.user.id, 'creation_en_cours', `Calendrier de ${label} modifié après validation : ${parts.join(', ')}`);
  res.json({ ...(await withItems(await getCalendar(c.id))), report });
}));

// Présentation interactive : charte du client (couleurs, signature) et textes du mois
router.put('/:id/presentation', wrap(async (req, res) => {
  const c = await getCalendar(req.params.id);
  if (!(await canAdjust(req.user, c.prospect_id))) throw new HttpError(403, 'Accès refusé');
  const color = (v) => {
    if (!v) return null;
    if (!/^#[0-9a-f]{6}$/i.test(v)) throw new HttpError(400, 'Couleur invalide : utilisez un code comme #5a2440');
    return v.toLowerCase();
  };
  const b = req.body || {};
  const primary = color(b.brand_primary);
  await q('UPDATE prospects SET brand_primary=?, brand_accent=?, brand_tagline=? WHERE id=?',
    [primary, primary ? color(b.brand_accent) : null, String(b.brand_tagline || '').trim().slice(0, 160) || null, c.prospect_id]);
  const notes = [0, 1, 2, 3].map((k) => String(b.week_notes?.[k] || '').trim().slice(0, 200));
  await q('UPDATE editorial_calendars SET intro=?, week_notes=? WHERE id=?', [String(b.intro || '').trim().slice(0, 1500) || null, JSON.stringify(notes), c.id]);
  res.json({ ok: true });
}));

// Envoi au client pour validation
router.post('/:id/submit', wrap(async (req, res) => {
  const c = await getCalendar(req.params.id);
  await assertActive(c.prospect_id, c.dossier_id);
  if (!(await canEdit(req.user, c.prospect_id))) throw new HttpError(403, 'Accès refusé');
  if (c.status === 'valide') throw new HttpError(400, 'Calendrier déjà validé');
  const n = await one('SELECT COUNT(*) n FROM editorial_items WHERE calendar_id=?', [c.id]);
  if (!Number(n.n)) throw new HttpError(400, 'Le calendrier est vide');
  await q("UPDATE editorial_calendars SET status='a_valider', submitted_at=NOW(), note=NULL WHERE id=?", [c.id]);
  const label = monthLabel(c.month);
  if (c.client_user_id) await notify(c.client_user_id, `Votre calendrier éditorial de ${label} est prêt : validez-le ou demandez une modification dans « Mes projets ».`, '/espace-client/projets');
  await logDossier(c.dossier_id, req.user.id, 'creation_en_cours', `Calendrier éditorial de ${label} envoyé au client (${n.n} contenus)`);
  res.json({ ok: true });
}));

const monthLabel = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });

// Décision : le client (ou l'équipe pour lui) valide, ou demande une modification avec une note
router.post('/:id/decision', wrap(async (req, res) => {
  const c = await getCalendar(req.params.id);
  await assertActive(c.prospect_id, c.dossier_id);
  const isClient = req.user.role === 'client';
  if (isClient ? !(await canSee(req.user, c.prospect_id)) : !(await canEdit(req.user, c.prospect_id))) throw new HttpError(403, 'Accès refusé');
  if (c.status === 'valide') throw new HttpError(400, 'Calendrier déjà validé');
  if (isClient && c.status !== 'a_valider') throw new HttpError(400, 'Ce calendrier ne vous a pas encore été envoyé');
  const label = monthLabel(c.month);
  const team = await q(`SELECT user_id, role FROM client_assignments WHERE prospect_id=? AND role IN (${CC_STANDBY ? "'community_manager'" : "'community_manager','charge_clientele'"})`, [c.prospect_id]);
  const tell = async (msg) => {
    await notify(team.map((t) => t.user_id), msg, '/dashboard/dossiers');
    if (CC_STANDBY) await notifyRole('responsable_communication', msg, '/dashboard/dossiers');
  };
  if (req.body.decision === 'modifier') {
    const note = String(req.body.note || '').trim().slice(0, 500);
    if (!note) throw new HttpError(400, 'Indiquez ce qu’il faut modifier');
    await q("UPDATE editorial_calendars SET status='modifier', note=? WHERE id=?", [note, c.id]);
    await tell(`${c.client_name} demande une modification du calendrier de ${label} : ${note}`);
    return res.json({ ok: true });
  }
  if (req.body.decision !== 'valider') throw new HttpError(400, 'Décision invalide');
  const created = await createTasks(c, req.user);
  await q("UPDATE editorial_calendars SET status='valide', validated_by=?, validated_at=NOW(), note=NULL WHERE id=?", [req.user.id, c.id]);
  await logDossier(c.dossier_id, req.user.id, 'creation_en_cours',
    `Calendrier éditorial de ${label} validé${isClient ? ' par le client' : ' pour le client (accord donné à l’équipe)'} : ${created} tâches créées`);
  await tell(`Calendrier de ${label} validé pour ${c.client_name} : ${created} tâches réparties par semaine.`);
  if (!isClient && c.client_user_id) await notify(c.client_user_id, `Votre calendrier éditorial de ${label} est validé : la production démarre.`, '/espace-client/projets');
  res.json({ ok: true, created });
}));

// Une tâche par contenu, pour le graphiste du client (le photographe pour les photos et vidéos)
async function createTasks(c, user) {
  const items = await q('SELECT * FROM editorial_items WHERE calendar_id=? AND task_id IS NULL ORDER BY week, sort, id', [c.id]);
  const p = await one('SELECT name, priority FROM prospects WHERE id=?', [c.prospect_id]);
  const who = {};
  // Le photographe n'est attribué au client que si le calendrier prévoit des photos ou des vidéos
  const roles = ['graphiste', ...(items.some((i) => ['photo', 'video'].includes(i.type)) ? ['photographe'] : [])];
  for (const role of roles) {
    who[role] = (await one(
      `SELECT u.id FROM client_assignments ca JOIN users u ON u.id=ca.user_id AND u.active=1 WHERE ca.prospect_id=? AND ca.role=? LIMIT 1`, [c.prospect_id, role]))?.id
      || (await one(
        `SELECT u.id FROM users u WHERE u.active=1 AND (u.role=? OR FIND_IN_SET(?, u.extra_roles))
         ORDER BY (SELECT COUNT(*) FROM tasks t WHERE t.assigned_to=u.id AND t.status IN (?)), u.id LIMIT 1`, [role, role, OPEN]))?.id;
    if (who[role]) await q('INSERT IGNORE INTO client_assignments (prospect_id, user_id, role, assigned_by) VALUES (?,?,?,?)', [c.prospect_id, who[role], role, user.id]);
  }
  if (items.length && !who.graphiste) throw new HttpError(400, 'Aucun graphiste disponible : attribuez-en un dans l’équipe du client avant de valider');
  const byPerson = {};
  for (const it of items) {
    const assignee = ['photo', 'video'].includes(it.type) ? (who.photographe || who.graphiste) : who.graphiste;
    const [from] = weekRange(c.month, it.week);
    const theme = `${it.theme || TYPES[it.type]} · S${it.week} — ${p.name}`.slice(0, 200);
    const brief = taskBrief(it);
    const r = await q(
      `INSERT INTO tasks (prospect_id, dossier_id, assigned_to, type, part, theme, brief, priority, due_date, status)
       VALUES (?,?,?,?, 'creation', ?, ?, ?, ?, 'a_faire')`,
      [c.prospect_id, c.dossier_id, assignee, it.type, theme, brief, p.priority || 2, dueDate(c.month, it.week, it.publish_date)]);
    await q("INSERT INTO task_history (task_id, user_id, action, status, note) VALUES (?,?, 'generation', 'a_faire', ?)", [r.insertId, user.id, `Calendrier éditorial, semaine du ${from.slice(8)}`]);
    await q('UPDATE editorial_items SET task_id=? WHERE id=?', [r.insertId, it.id]);
    byPerson[assignee] = (byPerson[assignee] || 0) + 1;
  }
  const label = monthLabel(c.month);
  for (const [id, n] of Object.entries(byPerson)) {
    await notify(Number(id), `Calendrier de ${label} validé pour ${p.name} : ${n} tâche${n > 1 ? 's' : ''}, réparties semaine par semaine dans « Mes tâches ».`, '/dashboard/taches');
  }
  if (items.length) await reopenDossier(c.dossier_id, `Calendrier éditorial de ${label} validé`);
  return items.length;
}

// Rappel quotidien (jobs.js) : abonnements en production sans calendrier validé pour le mois en cours,
// ou dès le 22 sans calendrier pour le mois suivant. Le community manager du client est prévenu une fois par jour.
async function remindCalendars() {
  const now = new Date();
  const cur = ymd(now).slice(0, 7);
  const next = ymd(new Date(now.getFullYear(), now.getMonth() + 1, 1)).slice(0, 7);
  const months = now.getDate() >= 22 ? [cur, next] : [cur];
  const rows = await q(
    `SELECT d.id, d.prospect_id, p.name, d.launch_date, DATEDIFF(d.launch_date, CURDATE()) AS launch_in FROM dossiers d JOIN prospects p ON p.id=d.prospect_id
     WHERE d.service_type='abonnement' AND d.status IN ('creation_en_cours','livre') AND p.suspended_at IS NULL`);
  for (const d of rows) {
    // Lancement demandé plus tard : pas de rappel avant les 10 jours qui précèdent
    if (d.launch_date && d.launch_in > 10) continue;
    for (const m of months) {
      if (d.launch_date && m < String(d.launch_date).slice(0, 7)) continue;
      const c = await one('SELECT status FROM editorial_calendars WHERE dossier_id=? AND month=?', [d.id, m]);
      if (c?.status === 'valide' || c?.status === 'a_valider') continue;
      const msg = `Calendrier éditorial de ${monthLabel(m)} à ${c ? 'terminer' : 'préparer'} pour ${d.name}, puis à faire valider par le client.`;
      if (await one('SELECT id FROM notifications WHERE message=? AND DATE(created_at)=CURDATE()', [msg])) continue;
      const cms = await q("SELECT user_id FROM client_assignments WHERE prospect_id=? AND role='community_manager'", [d.prospect_id]);
      if (cms.length) await notify(cms.map((x) => x.user_id), msg, '/dashboard/dossiers');
      else await notifyRole('responsable_communication', msg, '/dashboard/dossiers');
    }
  }
}

// ───────── Présentation publique (lien secret, sans connexion, lecture seule) ─────────
const pub = require('express').Router();
const UPLOADS = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '../../uploads'));
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml'];
const STEP = { a_faire: 'À produire', en_cours: 'En création', modification_demandee: 'En création', validation_technique: 'En création', validation_client: 'À valider', validee: 'Validé', publiee: 'Publié' };
async function shared(token) {
  const c = /^[0-9a-f]{32}$/.test(token) && await one(
    `SELECT c.*, p.name AS client_name, p.client_user_id, p.brand_primary, p.brand_accent, p.brand_tagline, o.networks FROM editorial_calendars c
     JOIN prospects p ON p.id=c.prospect_id JOIN dossiers d ON d.id=c.dossier_id LEFT JOIN offers o ON o.id=d.offer_id WHERE c.share_token=?`, [token]);
  if (!c) throw new HttpError(404, 'Ce calendrier est introuvable : demandez un nouveau lien à votre interlocuteur');
  return c;
}
// Logo du client : la dernière image déposée dans ses documents, catégorie « Logo »
const logoOf = (prospectId) => one("SELECT id, mime, path FROM client_files WHERE prospect_id=? AND category='logo' AND mime IN (?) ORDER BY (mime='image/jpeg'), id DESC LIMIT 1", [prospectId, LOGO_TYPES]);
pub.get('/:token', wrap(async (req, res) => {
  const c = await shared(req.params.token);
  const logo = await logoOf(c.prospect_id);
  const items = await q('SELECT i.id, i.week, i.type, i.theme, i.brief, i.caption, i.pillar, i.goal, i.cta, i.publish_date, t.status AS task_status FROM editorial_items i LEFT JOIN tasks t ON t.id=i.task_id WHERE i.calendar_id=? ORDER BY i.week, i.publish_date IS NULL, i.publish_date, i.sort, i.id', [c.id]);
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    client_name: c.client_name, month: c.month, status: c.status, intro: c.intro, week_notes: weekNotes(c.week_notes), networks: c.networks,
    primary: c.brand_primary, accent: c.brand_accent, tagline: c.brand_tagline, logo: logo?.id || null, account: !!c.client_user_id,
    weeks: [1, 2, 3, 4].map((w) => weekRange(c.month, w)),
    items: items.map(({ task_status: st, ...i }) => ({ ...i, step: STEP[st] || 'À produire' })),
  });
}));
pub.get('/:token/logo', wrap(async (req, res) => {
  const f = await logoOf((await shared(req.params.token)).prospect_id);
  const full = f && path.join(UPLOADS, f.path);
  if (!full || !full.startsWith(UPLOADS) || !fs.existsSync(full)) throw new HttpError(404, 'Logo absent');
  res.setHeader('Content-Type', f.mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // Un SVG ne peut lancer aucun script, même ouvert directement
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox");
  res.setHeader('Cache-Control', 'private, max-age=300');
  fs.createReadStream(full).pipe(res);
}));

module.exports = router;
module.exports.pub = pub;
module.exports.remindCalendars = remindCalendars;
module.exports.monthLabel = monthLabel;
module.exports.weekRange = weekRange;
module.exports.dueDate = dueDate;
