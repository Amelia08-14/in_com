// Passage au calendrier éditorial pour le mois en cours (à lancer une fois, après la migration 015).
// Les abonnements en production avaient des tâches créées jour par jour : pour chacun, ce script
//   1. crée le calendrier du mois, déjà validé (le mois en cours est considéré comme validé avec le client) ;
//   2. y range les tâches déjà créées ce mois-ci, et remet les tâches non terminées à l'échéance de leur semaine ;
//   3. complète les quantités de la formule qui n'ont pas encore de tâche, réparties sur les semaines restantes.
// Les mois suivants passent par le circuit normal : calendrier préparé par le CM, puis validé par le client.
//
// Simulation (rien n'est modifié) :  node src/convertir-hebdo.js
// Application :                      node src/convertir-hebdo.js --appliquer
// Autre mois :                       node src/convertir-hebdo.js --mois=2026-12 --appliquer
// Client lancé en fin de mois précédent (paiement à partir du 22) : l'ancienne génération lui a créé tout le quota
// avec une échéance immédiate ; ces tâches encore ouvertes sont la production de ce mois-ci et sont réparties sur ses semaines.
// Sans compléter les quantités (seulement ranger et remettre à la semaine les tâches existantes) : ajouter --sans-ajout
require('dotenv').config();
const { q, one, pool } = require('./db');
const { notify, ymd } = require('./util');
const { reopenDossier } = require('./flow');
const { weekRange, dueDate, monthLabel } = require('./routes/editorial');

const APPLY = process.argv.includes('--appliquer');
const NO_ADD = process.argv.includes('--sans-ajout');
const month = (process.argv.find((a) => a.startsWith('--mois=')) || '').slice(7) || ymd().slice(0, 7);
const LABEL = { conception: 'Post', story: 'Story', reel: 'Reel' };
const PLURAL = { conception: 'posts', story: 'stories', reel: 'reels' };
const OPEN = ['a_faire', 'en_cours', 'modification_demandee'];
const weekOf = (date) => { const d = Number(String(date).slice(8, 10)); return Math.min(4, Math.floor((d - 1) / 7) + 1); };

(async () => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Mois invalide : --mois=AAAA-MM');
  const [from] = weekRange(month, 1);
  const to = weekRange(month, 4)[1];
  const today = ymd();
  const prev = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 2, 1);
  const lateFrom = weekRange(ymd(prev).slice(0, 7), 4)[0];
  // Semaine en cours (ou 1 si le mois n'a pas commencé) : les contenus manquants ne vont pas dans les semaines passées
  const firstWeek = today.startsWith(month) ? weekOf(today) : 1;
  console.log(`${APPLY ? 'APPLICATION' : 'SIMULATION (rien n’est modifié)'} · ${monthLabel(month)} · contenus manquants répartis à partir de la semaine ${firstWeek}\n`);

  const dossiers = await q(
    `SELECT d.id, d.prospect_id, d.payment_confirmed_at, p.name, p.priority, o.posts_month, o.stories_month, o.reels_month
     FROM dossiers d JOIN prospects p ON p.id=d.prospect_id LEFT JOIN offers o ON o.id=d.offer_id
     WHERE d.service_type='abonnement' AND d.status IN ('creation_en_cours','livre') AND d.payment_status<>'non_paye'
     ORDER BY p.name`);
  let calendars = 0, moved = 0, added = 0;
  const perPerson = {};
  for (const d of dossiers) {
    if (await one('SELECT id FROM editorial_calendars WHERE dossier_id=? AND month=?', [d.id, month])) { console.log(`= ${d.name} : calendrier déjà présent, ignoré`); continue; }
    // Un seul dossier d'abonnement par client compte (le plus récent)
    const latest = await one("SELECT id FROM dossiers WHERE prospect_id=? AND service_type='abonnement' AND status IN ('creation_en_cours','livre') ORDER BY id DESC LIMIT 1", [d.prospect_id]);
    if (latest.id !== d.id) { console.log(`= ${d.name} : dossier ${d.id} ancien, ignoré (le dossier ${latest.id} est utilisé)`); continue; }
    const gd = await one(
      `SELECT u.id, u.name FROM client_assignments ca JOIN users u ON u.id=ca.user_id AND u.active=1 WHERE ca.prospect_id=? AND ca.role='graphiste' LIMIT 1`, [d.prospect_id]);
    // Tâches de contenus du mois déjà créées (échéance ou création dans le mois)
    const tasks = await q(
      `SELECT id, type, theme, status, due_date FROM tasks WHERE prospect_id=? AND type IN ('conception','story','reel')
       AND ((due_date BETWEEN ? AND ?) OR (created_at >= ? AND created_at < ? + INTERVAL 1 DAY)) ORDER BY due_date, id`, [d.prospect_id, from, to, from, to]);
    // Lancé en fin de mois précédent : ses tâches ouvertes hors calendrier comptent pour ce mois-ci
    const paid = String(d.payment_confirmed_at || '').slice(0, 10);
    const carried = paid >= lateFrom && paid < from ? await q(
      `SELECT t.id, t.type, t.theme, t.status, t.due_date FROM tasks t LEFT JOIN editorial_items i ON i.task_id=t.id
       WHERE t.prospect_id=? AND t.type IN ('conception','story','reel') AND t.status IN (?) AND t.due_date < ? AND t.created_at < ?
       AND i.id IS NULL ORDER BY t.id`, [d.prospect_id, OPEN, from, from]) : [];
    // Réparties régulièrement, type par type, sur les semaines restantes
    const weeks = [1, 2, 3, 4].filter((w) => w >= firstWeek);
    const spread = (n, k) => weeks[Math.min(weeks.length - 1, Math.floor((k * weeks.length) / n))];
    for (const type of ['conception', 'story', 'reel']) {
      const list = carried.filter((t) => t.type === type);
      list.forEach((t, k) => { t.week = spread(list.length, k); });
    }
    tasks.push(...carried);
    const quota = { conception: d.posts_month || 0, story: d.stories_month || 0, reel: d.reels_month || 0 };
    const missing = Object.entries(quota).map(([type, n]) => [type, NO_ADD ? 0 : Math.max(0, n - tasks.filter((t) => t.type === type).length)]);
    const toAdd = missing.reduce((s, [, n]) => s + n, 0);
    if (!tasks.length && !toAdd) { console.log(`= ${d.name} : ni tâche ni quota, ignoré`); continue; }
    if (toAdd && !gd) { console.log(`! ${d.name} : ${toAdd} contenus à créer mais aucun graphiste attribué, ignoré (attribuez-en un puis relancez)`); continue; }

    const reschedule = tasks.filter((t) => OPEN.includes(t.status) && (t.week || String(t.due_date) >= from));
    console.log(`+ ${d.name} : ${tasks.length} tâche(s) existante(s) rangée(s) dans le calendrier${carried.length ? ` (dont ${carried.length} du lancement du ${paid.slice(8, 10)}/${paid.slice(5, 7)})` : ''}, ${reschedule.length} remise(s) à l’échéance de leur semaine, ${toAdd} à créer${toAdd ? ` (${missing.filter(([, n]) => n).map(([t, n]) => `${n} ${n > 1 ? PLURAL[t] : LABEL[t].toLowerCase()}`).join(', ')})` : ''}${gd ? ` · graphiste : ${gd.name}` : ''}`);
    calendars++; moved += reschedule.length; added += toAdd;
    if (!APPLY) continue;

    const c = await q("INSERT INTO editorial_calendars (dossier_id, prospect_id, month, status, validated_at, submitted_at) VALUES (?,?,?, 'valide', NOW(), NOW())", [d.id, d.prospect_id, month]);
    let sort = 0;
    for (const t of tasks) {
      const week = t.week || (String(t.due_date) >= from ? weekOf(t.due_date) : 1);
      await q('INSERT INTO editorial_items (calendar_id, week, type, theme, task_id, sort) VALUES (?,?,?,?,?,?)', [c.insertId, week, t.type, String(t.theme || '').split(' — ')[0].slice(0, 200), t.id, sort++]);
      if (reschedule.includes(t)) await q('UPDATE tasks SET due_date=? WHERE id=?', [dueDate(month, week, null), t.id]);
    }
    // Contenus manquants : répartis régulièrement sur les semaines restantes
    for (const [type, n] of missing) {
      const done = tasks.filter((t) => t.type === type).length;
      for (let k = 0; k < n; k++) {
        const week = spread(n, k);
        const theme = `${LABEL[type]} ${done + k + 1}/${quota[type]} · S${week} — ${d.name}`.slice(0, 200);
        const r = await q(
          `INSERT INTO tasks (prospect_id, dossier_id, assigned_to, type, part, theme, priority, due_date, status) VALUES (?,?,?,?, 'creation', ?, ?, ?, 'a_faire')`,
          [d.prospect_id, d.id, gd.id, type, theme, d.priority || 2, dueDate(month, week, null)]);
        await q("INSERT INTO task_history (task_id, user_id, action, status, note) VALUES (?, NULL, 'generation', 'a_faire', 'Calendrier du mois (passage à l’hebdomadaire)')", [r.insertId]);
        await q('INSERT INTO editorial_items (calendar_id, week, type, theme, task_id, sort) VALUES (?,?,?,?,?,?)', [c.insertId, week, type, `${LABEL[type]} ${done + k + 1}`, r.insertId, sort++]);
      }
    }
    // Un dossier marqué « Livré » reçoit la production du mois : il repasse en production
    if (toAdd) await reopenDossier(d.id, `Calendrier de ${monthLabel(month)} (passage aux tâches hebdomadaires)`);
    await q('INSERT INTO dossier_history (dossier_id, user_id, status, note) VALUES (?, NULL, ?, ?)',
      [d.id, 'creation_en_cours', `Calendrier de ${monthLabel(month)} validé (passage aux tâches hebdomadaires) : ${tasks.length + toAdd} contenus`]);
    if (gd) perPerson[gd.id] = (perPerson[gd.id] || 0) + tasks.length + toAdd;
  }
  if (APPLY) {
    for (const [id, n] of Object.entries(perPerson)) {
      await notify(Number(id), `Vos tâches de ${monthLabel(month)} sont maintenant hebdomadaires : ${n} contenus, avec une échéance en fin de semaine dans « Mes tâches ».`, '/dashboard/taches');
    }
  }
  console.log(`\n${calendars} calendrier(s) · ${moved} tâche(s) remise(s) à l’échéance de leur semaine · ${added} tâche(s) ajoutée(s)${APPLY ? '' : '\nRien n’a été modifié. Relancez avec --appliquer pour enregistrer.'}`);
  await pool.end();
})().catch(async (e) => { console.error('Erreur :', e.message); await pool.end(); process.exit(1); });
