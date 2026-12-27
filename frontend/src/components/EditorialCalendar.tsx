'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Calendrier éditorial d'un abonnement : le mois découpé en 4 semaines.
// Le community manager (ou un responsable) prépare les contenus, l'envoie au client ; le client valide ou demande
// une modification. À la validation, chaque contenu devient une tâche avec l'échéance de sa semaine.
import { useEffect, useRef, useState } from 'react';
import { useData, useToast } from '@/components/ui';
import { api, fmtDate } from '@/lib/api';
import CalendarPresent from '@/components/CalendarPresent';
import { useMe } from '@/lib/me';
import { TASK_STATUS } from '@/lib/labels';
import { downloadCsv, readSheet } from '@/lib/sheet';

// ───── Import Excel : une ligne par contenu (Semaine · Type · Sujet · Consigne · Date de publication) ─────
const COLS = ['Semaine', 'Type', 'Sujet', 'Consigne', 'Date de publication', 'Légende', 'Pilier', 'Objectif', 'Appel à l’action'];
const norm = (s: string) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
function typeOf(v: string) {
  const s = norm(v);
  if (/stor/.test(s)) return 'story';
  if (/reel/.test(s)) return 'reel';
  if (/video|tournage/.test(s)) return 'video';
  if (/photo|shooting/.test(s)) return 'photo';
  return 'conception'; // post, publication, visuel, carrousel…
}
// Date : 2026-12-10, 10/12/2026, 10/12 ou numéro de date Excel
function dateOf(v: string, month: string) {
  const s = String(v || '').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/);
  if (m) return `${m[3] ? (m[3].length === 2 ? `20${m[3]}` : m[3]) : month.slice(0, 4)}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  if (/^\d{5}(\.\d+)?$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86400000).toISOString().slice(0, 10);
  return '';
}
function rowsToItems(rows: string[][], month: string): { items: Item[]; skipped: number } {
  const head = rows[0]?.map(norm) || [];
  const hasHead = head.some((h) => /semaine|type|sujet|theme|consigne|date|titre/.test(h));
  const find = (re: RegExp, fallback: number) => { const k = head.findIndex((h) => re.test(h)); return hasHead ? k : fallback; };
  const c = { week: find(/semaine|week|^s$/, 0), type: find(/type|format/, 1), theme: find(/sujet|theme|titre|idee/, 2), brief: find(/consigne|brief|description|detail/, 3), date: find(/date|publication|jour/, 4), caption: find(/legende|caption/, 5), pillar: find(/pilier/, 6), goal: find(/objectif/, 7), cta: find(/appel|cta/, 8) };
  const items: Item[] = [];
  let skipped = 0;
  for (const r of hasHead ? rows.slice(1) : rows) {
    const get = (k: number) => (k >= 0 ? String(r[k] ?? '').trim() : '');
    if (!get(c.type) && !get(c.theme) && !get(c.brief)) { skipped++; continue; }
    let date = dateOf(get(c.date), month);
    if (date && !date.startsWith(month)) date = '';
    const w = parseInt(get(c.week).replace(/\D/g, ''), 10);
    // La date de publication décide de la semaine ; sinon la colonne Semaine, sinon la semaine 1
    const week = date ? Math.min(4, Math.floor((Number(date.slice(8)) - 1) / 7) + 1) : w >= 1 && w <= 4 ? w : 1;
    items.push({ week, type: typeOf(get(c.type)), theme: get(c.theme).slice(0, 200), brief: get(c.brief), caption: get(c.caption), pillar: get(c.pillar), goal: get(c.goal), cta: get(c.cta), publish_date: date });
  }
  return { items, skipped };
}

const TYPES: [string, string][] = [['conception', 'Post'], ['story', 'Story'], ['reel', 'Reel'], ['photo', 'Photo'], ['video', 'Vidéo']];
const TYPE = Object.fromEntries(TYPES);
const PLURAL: Record<string, string> = { Post: 'posts', Story: 'stories', Reel: 'reels', Photo: 'photos', Vidéo: 'vidéos' };
const STATUS: Record<string, [string, string]> = {
  brouillon: ['En préparation', 'neutral'], a_valider: ['Chez le client', 'warn'], modifier: ['Modification demandée', 'danger'], valide: ['Validé', 'ok'],
};
const EDITORS = ['admin', 'community_manager', 'responsable_communication', 'charge_clientele'];
// Ils ajustent et complètent le calendrier ; retirer, envoyer et valider restent aux EDITORS
const HELPERS = ['graphiste', 'photographe', 'developpeur', 'media_buyer'];
const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const monthLabel = (m: string) => new Date(`${m}-15T12:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

type Item = { id?: number; week: number; type: string; theme: string; brief: string; caption: string; pillar: string; goal: string; cta: string; publish_date: string; task_status?: string; assigned_name?: string };

export default function EditorialCalendar({ d, onDone }: { d: any; onDone: () => void }) {
  const me = useMe();
  const toast = useToast();
  const isClient = me.role === 'client';
  const canEdit = EDITORS.includes(me.role);
  const { data: cals, reload } = useData<any[]>(`/editorial?dossier_id=${d.id}`, [d.id]);
  const now = new Date();
  const cur = ym(now);
  const next = ym(new Date(now.getFullYear(), now.getMonth() + 1, 1));
  const [month, setMonth] = useState('');
  const cal = cals?.find((c) => c.month === month) || null;
  const [items, setItems] = useState<Item[]>([]);
  const [dirty, setDirty] = useState(false);
  const [note, setNote] = useState('');

  // Mois affiché : celui en cours s'il existe, sinon le plus récent
  useEffect(() => {
    if (!cals || month) return;
    setMonth(cals.find((c) => c.month === cur)?.month || cals[0]?.month || '');
  }, [cals, month, cur]);
  useEffect(() => {
    setItems((cal?.items || []).map((i: any) => ({ id: i.id, week: i.week, type: i.type, theme: i.theme || '', brief: i.brief || '', caption: i.caption || '', pillar: i.pillar || '', goal: i.goal || '', cta: i.cta || '', publish_date: i.publish_date || '', task_status: i.task_status, assigned_name: i.assigned_name })));
    setDirty(false);
  }, [cal]);

  const done = () => { reload(); onDone(); };
  const call = async (fn: () => Promise<any>, ok: string) => {
    try { await fn(); toast(ok); done(); return true; } catch (e: any) { toast(e.message, true); return false; }
  };
  const create = (m: string) => call(async () => { await api('/editorial', { body: { dossier_id: d.id, month: m } }); setMonth(m); }, `Calendrier de ${monthLabel(m)} préparé avec les quantités de la formule`);
  // Calendrier validé : chaque changement met à jour les tâches (le bilan s'affiche)
  const save = async () => {
    try {
      const r = await api(`/editorial/${cal.id}`, { method: 'PUT', body: { items } });
      const b = r.report;
      const parts = b ? [b.added && `${b.added} tâche(s) créée(s)`, b.updated && `${b.updated} mise(s) à jour`, b.removed && `${b.removed} retirée(s)`, b.kept && `${b.kept} déjà commencée(s), gardée(s)`].filter(Boolean) : [];
      toast(parts.length ? `Calendrier enregistré : ${parts.join(', ')}` : 'Calendrier enregistré');
      done();
      return true;
    } catch (e: any) { toast(e.message, true); return false; }
  };
  const submit = async () => {
    if (dirty && !(await save())) return;
    call(() => api(`/editorial/${cal.id}/submit`, { method: 'POST' }), 'Calendrier envoyé au client pour validation');
  };
  const decide = async (decision: string) => {
    if (decision === 'valider' && dirty && !(await save())) return;
    if (decision === 'valider' && !isClient && !confirm('Le client a donné son accord ? Les tâches du mois seront créées pour le graphiste, semaine par semaine.')) return;
    call(() => api(`/editorial/${cal.id}/decision`, { body: { decision, note } }), decision === 'valider' ? 'Calendrier validé : tâches créées pour chaque semaine' : 'Modification demandée');
    setNote('');
  };
  const setItem = (k: number, patch: Partial<Item>) => { setItems(items.map((it, i) => (i === k ? { ...it, ...patch } : it))); setDirty(true); };
  const add = (week: number) => { setItems([...items, { week, type: 'conception', theme: '', brief: '', caption: '', pillar: '', goal: '', cta: '', publish_date: '' }]); setDirty(true); };
  const remove = (k: number) => {
    const it = items[k];
    if (it.task_status && it.task_status !== 'a_faire' && !confirm('Ce contenu est déjà commencé par le graphiste : il sort du calendrier mais sa tâche est gardée. Continuer ?')) return;
    setItems(items.filter((_, i) => i !== k)); setDirty(true);
  };
  const [otherMonth, setOtherMonth] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  // Le fichier Excel remplace le contenu affiché ; rien n'est enregistré avant « Enregistrer »
  async function importFile(file?: File | null) {
    if (!file || !cal) return;
    try {
      const { items: rows, skipped } = rowsToItems(await readSheet(file), cal.month);
      if (!rows.length) { toast('Aucun contenu trouvé dans ce fichier : une ligne par contenu (Semaine, Type, Sujet, Consigne, Date)', true); return; }
      if (cal.status === 'valide' || helper) {
        // Calendrier validé : le fichier s'ajoute (les tâches existantes ne sont pas touchées)
        if (!confirm(cal.status === 'valide' ? `Ajouter les ${rows.length} contenus du fichier au calendrier validé ? Leurs tâches seront créées à l’enregistrement.` : `Ajouter les ${rows.length} contenus du fichier au calendrier ?`)) return;
        setItems([...items, ...rows]);
      } else {
        if (items.length && !confirm(`Remplacer les ${items.length} contenus affichés par les ${rows.length} du fichier ?`)) return;
        setItems(rows);
      }
      setDirty(true);
      toast(`${rows.length} contenus importés${skipped ? ` (${skipped} ligne${skipped > 1 ? 's' : ''} vide${skipped > 1 ? 's' : ''} ignorée${skipped > 1 ? 's' : ''})` : ''} : vérifiez puis cliquez « Enregistrer »`);
    } catch (e: any) { toast(e.message || 'Fichier illisible', true); }
    finally { if (fileInput.current) fileInput.current.value = ''; }
  }
  // Modèle Excel : le calendrier affiché (à compléter dans Excel puis réimporter)
  const exportTemplate = () => {
    const rows = items.length ? items.map((it) => [it.week, TYPE[it.type], it.theme, it.brief, it.publish_date ? it.publish_date.split('-').reverse().join('/') : '', it.caption, it.pillar, it.goal, it.cta])
      : [[1, 'Post', 'Exemple : promo de la semaine', 'Couleurs de la marque, logo en bas', '', 'Texte à publier sous le visuel', 'Offres', 'Ventes', 'Écrivez-nous'], [2, 'Story', '', '', ''], [3, 'Reel', '', '', '']];
    downloadCsv(`calendrier-${d.client_name || 'client'}-${cal.month}.csv`.replace(/[^\w.-]+/g, '-'), [COLS, ...rows]);
  };

  if (!cals) return null;
  // L'équipe garde la main sur tous les calendriers, validés compris (les tâches suivent)
  const helper = HELPERS.includes(me.role);
  const editable = (canEdit || helper) && cal;
  const missing = [cur, next].filter((m) => !cals.some((c) => c.month === m));
  const counts = TYPES.map(([k, l]) => [l, items.filter((i) => i.type === k).length] as const).filter(([, n]) => n);

  return (
    <div className="card editorial">
      <div className="editorial-head">
        <div>
          <h2>Calendrier éditorial</h2>
          <p className="progress-line" style={{ margin: 0 }}>
            {isClient ? 'Le programme de vos contenus du mois, semaine par semaine. Validez-le pour lancer la production.'
              : 'Préparez le mois semaine par semaine et faites-le valider par le client : les tâches du graphiste sont créées à la validation.'}
          </p>
        </div>
        <div className="editorial-months">
          {cals.map((c) => (
            <button key={c.month} type="button" className={`chip ${c.month === month ? 'on' : ''}`} onClick={() => setMonth(c.month)}>
              <span className="chip-month">{monthLabel(c.month)}</span> <span className={`badge ${STATUS[c.status][1]}`}>{STATUS[c.status][0]}</span>
            </button>
          ))}
          {canEdit && d.status !== 'signe' && missing.map((m) => (
            <button key={m} type="button" className="btn btn-ghost btn-sm" onClick={() => create(m)}>+ Préparer {monthLabel(m)}</button>
          ))}
          {canEdit && d.status !== 'signe' && (
            // N'importe quel mois : client arrivé en cours de mois, mois passé à reprendre…
            <span className="editorial-other">
              <input className="input" type="month" value={otherMonth} onChange={(e) => setOtherMonth(e.target.value)} aria-label="Autre mois" />
              <button type="button" className="btn btn-ghost btn-sm" disabled={!otherMonth} onClick={() => {
                if (cals.some((c) => c.month === otherMonth)) { setMonth(otherMonth); return; }
                create(otherMonth);
              }}>{otherMonth && cals.some((c) => c.month === otherMonth) ? 'Ouvrir' : '+ Préparer ce mois'}</button>
            </span>
          )}
        </div>
      </div>

      {!cal && <p style={{ margin: 0, color: 'var(--muted)', fontSize: 14 }}>
        {isClient ? 'Votre community manager prépare votre calendrier : vous serez prévenu pour le valider.'
          : d.status === 'signe' ? 'Le calendrier se prépare une fois le paiement confirmé.' : 'Aucun calendrier pour l’instant : préparez celui du mois.'}
      </p>}

      {cal && (
        <>
          {cal.status === 'modifier' && cal.note && <div className="notice">Le client demande : « {cal.note} »</div>}
          <CalendarPresent key={cal.id} cal={cal} client={d.client_name || ''} isClient={isClient} canEdit={!!editable} monthLabel={monthLabel(cal.month)} dirty={dirty} onDone={reload} />
          {editable && (
            <div className="editorial-import">
              <button type="button" className="btn btn-dark btn-sm" onClick={() => fileInput.current?.click()}>Importer un fichier Excel</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={exportTemplate}>{items.length ? 'Télécharger en Excel' : 'Télécharger le modèle'}</button>
              <small>Une ligne par contenu : Semaine (1 à 4), Type (post, story, reel, photo, vidéo), Sujet, Consigne, Date de publication, Légende, Pilier, Objectif, Appel à l’action. Fichier .xlsx ou .csv.</small>
              <input ref={fileInput} type="file" hidden accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => importFile(e.target.files?.[0])} />
            </div>
          )}
          {counts.length > 0 && <p className="progress-line" style={{ margin: 0 }}>{monthLabel(cal.month)} : {counts.map(([l, n]) => `${n} ${n > 1 ? PLURAL[l] : l.toLowerCase()}`).join(' · ')}</p>}
          <datalist id="editorial-pillars">{[...new Set(items.map((i) => i.pillar).filter(Boolean))].map((x) => <option key={x} value={x} />)}</datalist>
          <div className="editorial-weeks">
            {[1, 2, 3, 4].map((w) => {
              const [from, to] = cal.weeks[w - 1];
              const list = items.map((it, k) => [it, k] as const).filter(([it]) => it.week === w);
              return (
                <div className="editorial-week" key={w}>
                  <h3>Semaine {w}<small>{dayLabel(from)} → {dayLabel(to)}</small></h3>
                  {list.length === 0 && <p className="editorial-empty">Aucun contenu</p>}
                  {list.map(([it, k]) => editable ? (
                    <div className="editorial-item edit" key={k}>
                      <div className="editorial-item-row">
                        <select className="select" value={it.type} onChange={(e) => setItem(k, { type: e.target.value })} aria-label="Type">{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                        <select className="select" value={it.week} onChange={(e) => setItem(k, { week: Number(e.target.value) })} aria-label="Semaine">{[1, 2, 3, 4].map((x) => <option key={x} value={x}>S{x}</option>)}</select>
                        {(canEdit || !it.id) && <button type="button" className="btn btn-ghost btn-xs" onClick={() => remove(k)} aria-label="Retirer ce contenu">✕</button>}
                      </div>
                      {it.task_status && <small><span className={`badge ${TASK_STATUS[it.task_status]?.[1] || 'neutral'}`}>{TASK_STATUS[it.task_status]?.[0]}</span>{it.assigned_name ? ` · ${it.assigned_name}` : ''}</small>}
                      <input className="input" value={it.theme} placeholder="Sujet (ex. promo de fin d’année)" onChange={(e) => setItem(k, { theme: e.target.value })} />
                      <textarea className="textarea" value={it.brief} placeholder="Consigne (visible par le client)" rows={2} onChange={(e) => setItem(k, { brief: e.target.value })} />
                      <details className="editorial-more">
                        <summary>Légende et détails{it.caption ? ' ✓' : ''}</summary>
                        <textarea className="textarea" rows={4} value={it.caption} maxLength={4000} placeholder="Légende prête à publier" aria-label="Légende" onChange={(e) => setItem(k, { caption: e.target.value })} />
                        <input className="input" list="editorial-pillars" value={it.pillar} maxLength={80} placeholder="Pilier (ex. Expertise)" aria-label="Pilier" onChange={(e) => setItem(k, { pillar: e.target.value })} />
                        <input className="input" value={it.goal} maxLength={80} placeholder="Objectif (ex. Notoriété)" aria-label="Objectif" onChange={(e) => setItem(k, { goal: e.target.value })} />
                        <input className="input" value={it.cta} maxLength={160} placeholder="Appel à l’action (ex. Réservez)" aria-label="Appel à l’action" onChange={(e) => setItem(k, { cta: e.target.value })} />
                      </details>
                      <label className="editorial-date"><span>Publication</span><input className="input" type="date" value={it.publish_date} min={from} max={to.slice(0, 8) + '31'} onChange={(e) => setItem(k, { publish_date: e.target.value })} /></label>
                    </div>
                  ) : (
                    <div className="editorial-item" key={k}>
                      <span className="badge neutral">{TYPE[it.type]}</span>
                      <b>{it.theme || TYPE[it.type]}</b>
                      {it.brief && <small>{it.brief}</small>}
                      {it.caption && <details className="editorial-more"><summary>Lire la légende</summary><small style={{ whiteSpace: 'pre-line' }}>{it.caption}</small></details>}
                      {it.publish_date && <small>Publication le {fmtDate(it.publish_date)}</small>}
                      {it.task_status && !isClient && <small><span className={`badge ${TASK_STATUS[it.task_status]?.[1] || 'neutral'}`}>{TASK_STATUS[it.task_status]?.[0]}</span>{it.assigned_name ? ` · ${it.assigned_name}` : ''}</small>}
                    </div>
                  ))}
                  {editable && <button type="button" className="btn btn-ghost btn-xs" onClick={() => add(w)}>+ Contenu</button>}
                </div>
              );
            })}
          </div>

          {editable && (
            <div className="editorial-actions">
              {helper && cal.status !== 'valide' ? <>
                <small className="editorial-hint">Vos changements sont enregistrés dans le calendrier ; le community manager l’envoie ensuite au client.</small>
                <button type="button" className="btn btn-primary" disabled={!dirty} onClick={save}>Enregistrer les changements</button>
              </> : cal.status === 'valide' ? <>
                <small className="editorial-hint">Calendrier validé : un contenu ajouté crée sa tâche, un contenu modifié met sa tâche à jour, un contenu retiré supprime sa tâche si elle n’est pas commencée.</small>
                <button type="button" className="btn btn-primary" disabled={!dirty} onClick={save}>Enregistrer les changements</button>
              </> : <>
                <button type="button" className="btn btn-ghost" disabled={!dirty} onClick={save}>Enregistrer</button>
                <button type="button" className="btn btn-dark" disabled={!items.length} onClick={submit}>{cal.status === 'a_valider' ? 'Renvoyer au client' : 'Envoyer au client pour validation'}</button>
                <button type="button" className="btn btn-ok" disabled={!items.length} onClick={() => decide('valider')}>Valider pour le client</button>
              </>}
            </div>
          )}
          {isClient && cal.status === 'a_valider' && (
            <div className="editorial-actions">
              <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ce que vous voulez changer (pour une modification)" />
              <button type="button" className="btn btn-danger" disabled={!note.trim()} onClick={() => decide('modifier')}>Demander une modification</button>
              <button type="button" className="btn btn-ok" onClick={() => decide('valider')}>Valider le calendrier</button>
            </div>
          )}
          {cal.status === 'valide' && <p className="progress-line" style={{ margin: 0 }}>Validé le {fmtDate(cal.validated_at, true)} : chaque contenu est une tâche avec l’échéance de sa semaine.</p>}
        </>
      )}
    </div>
  );
}
