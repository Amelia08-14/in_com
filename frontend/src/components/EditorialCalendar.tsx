'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Calendrier éditorial d'un abonnement : le mois découpé en 4 semaines.
// Le community manager (ou un responsable) prépare les contenus, l'envoie au client ; le client valide ou demande
// une modification. À la validation, chaque contenu devient une tâche avec l'échéance de sa semaine.
import { useEffect, useState } from 'react';
import { useData, useToast } from '@/components/ui';
import { api, fmtDate } from '@/lib/api';
import { useMe } from '@/lib/me';
import { TASK_STATUS } from '@/lib/labels';

const TYPES: [string, string][] = [['conception', 'Post'], ['story', 'Story'], ['reel', 'Reel'], ['photo', 'Photo'], ['video', 'Vidéo']];
const TYPE = Object.fromEntries(TYPES);
const PLURAL: Record<string, string> = { Post: 'posts', Story: 'stories', Reel: 'reels', Photo: 'photos', Vidéo: 'vidéos' };
const STATUS: Record<string, [string, string]> = {
  brouillon: ['En préparation', 'neutral'], a_valider: ['Chez le client', 'warn'], modifier: ['Modification demandée', 'danger'], valide: ['Validé', 'ok'],
};
const EDITORS = ['admin', 'community_manager', 'responsable_communication', 'charge_clientele'];
const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const monthLabel = (m: string) => new Date(`${m}-15T12:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

type Item = { id?: number; week: number; type: string; theme: string; brief: string; publish_date: string; task_status?: string; assigned_name?: string };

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
    setItems((cal?.items || []).map((i: any) => ({ id: i.id, week: i.week, type: i.type, theme: i.theme || '', brief: i.brief || '', publish_date: i.publish_date || '', task_status: i.task_status, assigned_name: i.assigned_name })));
    setDirty(false);
  }, [cal]);

  const done = () => { reload(); onDone(); };
  const call = async (fn: () => Promise<any>, ok: string) => {
    try { await fn(); toast(ok); done(); return true; } catch (e: any) { toast(e.message, true); return false; }
  };
  const create = (m: string) => call(async () => { await api('/editorial', { body: { dossier_id: d.id, month: m } }); setMonth(m); }, `Calendrier de ${monthLabel(m)} préparé avec les quantités de la formule`);
  const save = () => call(() => api(`/editorial/${cal.id}`, { method: 'PUT', body: { items } }), 'Calendrier enregistré');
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
  const add = (week: number) => { setItems([...items, { week, type: 'conception', theme: '', brief: '', publish_date: '' }]); setDirty(true); };
  const remove = (k: number) => { setItems(items.filter((_, i) => i !== k)); setDirty(true); };

  if (!cals) return null;
  const editable = canEdit && cal && cal.status !== 'valide';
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
        </div>
      </div>

      {!cal && <p style={{ margin: 0, color: 'var(--muted)', fontSize: 14 }}>
        {isClient ? 'Votre community manager prépare votre calendrier : vous serez prévenu pour le valider.'
          : d.status === 'signe' ? 'Le calendrier se prépare une fois le paiement confirmé.' : 'Aucun calendrier pour l’instant : préparez celui du mois.'}
      </p>}

      {cal && (
        <>
          {cal.status === 'modifier' && cal.note && <div className="notice">Le client demande : « {cal.note} »</div>}
          {counts.length > 0 && <p className="progress-line" style={{ margin: 0 }}>{monthLabel(cal.month)} : {counts.map(([l, n]) => `${n} ${n > 1 ? PLURAL[l] : l.toLowerCase()}`).join(' · ')}</p>}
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
                        <button type="button" className="btn btn-ghost btn-xs" onClick={() => remove(k)} aria-label="Retirer ce contenu">✕</button>
                      </div>
                      <input className="input" value={it.theme} placeholder="Sujet (ex. promo de fin d’année)" onChange={(e) => setItem(k, { theme: e.target.value })} />
                      <textarea className="textarea" value={it.brief} placeholder="Consigne pour le graphiste" rows={2} onChange={(e) => setItem(k, { brief: e.target.value })} />
                      <label className="editorial-date"><span>Publication</span><input className="input" type="date" value={it.publish_date} min={from} max={to.slice(0, 8) + '31'} onChange={(e) => setItem(k, { publish_date: e.target.value })} /></label>
                    </div>
                  ) : (
                    <div className="editorial-item" key={k}>
                      <span className="badge neutral">{TYPE[it.type]}</span>
                      <b>{it.theme || TYPE[it.type]}</b>
                      {it.brief && <small>{it.brief}</small>}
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
              <button type="button" className="btn btn-ghost" disabled={!dirty} onClick={save}>Enregistrer</button>
              <button type="button" className="btn btn-dark" disabled={!items.length} onClick={submit}>{cal.status === 'a_valider' ? 'Renvoyer au client' : 'Envoyer au client pour validation'}</button>
              <button type="button" className="btn btn-ok" disabled={!items.length} onClick={() => decide('valider')}>Valider pour le client</button>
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
