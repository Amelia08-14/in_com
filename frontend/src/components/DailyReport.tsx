'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Rapport du jour : chacun coche ce qu'il a fait et commente en face ; les responsables lisent le rapport de chacun.
import { useEffect, useState } from 'react';
import { Empty, useAction, useData, useToast } from './ui';
import TaskModal from './TaskModal';
import { dayStr } from './Journal';
import { api, fmtDate } from '@/lib/api';
import { useMe } from '@/lib/me';
import { ROLE_LABELS } from '@/lib/labels';

type Draft = { done: Record<string, boolean>; note: Record<string, string>; others: { label: string; note: string }[] };

export function MyDay() {
  const me = useMe();
  const run = useAction();
  const { data, reload } = useData<any>('/journal/today');
  const [d, setD] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [tried, setTried] = useState(false);
  const key = data ? `rapport-${me.id}-${data.day}` : '';
  // Les cases cochées dans la journée sont gardées sur cet appareil jusqu'à l'envoi du rapport
  useEffect(() => {
    if (!data || d) return;
    let kept: Draft | null = null;
    try { kept = JSON.parse(localStorage.getItem(key) || 'null'); } catch { /* brouillon illisible : on repart du rapport envoyé */ }
    if (kept) { setD(kept); setDirty(true); return; }
    const x: Draft = { done: {}, note: {}, others: [] };
    for (const c of data.checks) {
      if (c.task_id) { x.done[c.task_id] = !!c.done; x.note[c.task_id] = c.note || ''; } else x.others.push({ label: c.label, note: c.note || '' });
    }
    setD(x);
  }, [data, d, key]);
  if (!data || !d) return null;
  const change = (n: Draft) => { setD(n); setDirty(true); try { localStorage.setItem(key, JSON.stringify(n)); } catch { /* stockage indisponible */ } };
  const isDone = (t: any) => t.rendered || !!d.done[t.id];
  const needs = (t: any) => t.late && !isDone(t) && !d.note[t.id]?.trim();
  const groups = [...new Map(data.tasks.map((t: any) => [t.client_name, t])).values()] as any[];
  const done = data.tasks.filter(isDone).length;
  const missing = data.tasks.filter(needs).length;
  const send = () => {
    setTried(true);
    return run(() => api('/journal/today', { body: { tasks: data.tasks.map((t: any) => ({ id: t.id, done: isDone(t), note: d.note[t.id] || '' })), others: d.others } }),
      'Rapport du jour envoyé', () => { try { localStorage.removeItem(key); } catch { /* rien à effacer */ } setDirty(false); setTried(false); reload(); });
  };
  return (
    <div className="day-report">
      <div className="day-head"><div><b>{fmtDate(data.day)} · {done} sur {data.tasks.length} fait{done > 1 ? 's' : ''}</b>
        <span className="sub">Cochez ce que vous avez fait. Si une tâche est en retard, expliquez pourquoi en face.</span></div>
        {data.sent_at && <span className={`badge ${dirty ? 'warn' : 'ok'}`}>{dirty ? 'Modifié, à renvoyer' : `Envoyé à ${String(data.sent_at).slice(11, 16)}`}</span>}</div>
      {!data.tasks.length && <Empty>Aucune tâche prévue aujourd’hui. Notez ci-dessous ce que vous avez fait.</Empty>}
      {groups.map((g) => (
        <section key={g.client_name} className="day-client">
          <h2>{g.client_name} {g.client_priority === 1 ? <span className="badge accent">Prioritaire</span> : g.client_priority === 3 ? <span className="badge neutral">Priorité basse</span> : null}</h2>
          {data.tasks.filter((t: any) => t.client_name === g.client_name).map((t: any) => (
            <div key={t.id} className={`day-line ${isDone(t) ? 'is-done' : ''}`}>
              <label className="day-check"><input type="checkbox" checked={isDone(t)} disabled={t.rendered} onChange={(e) => change({ ...d, done: { ...d.done, [t.id]: e.target.checked } })} />
                <span><b>{t.label}</b>
                  <span className="sub">{t.rendered ? 'Déjà rendue dans le CRM' : t.late ? <span className="danger-text">En retard, prévue le {fmtDate(t.due_date)}</span> : 'Prévue aujourd’hui'}</span></span></label>
              <div className="day-note">
                <input className={`input ${tried && needs(t) ? 'invalid' : ''}`} value={d.note[t.id] || ''} maxLength={500} aria-label={`Commentaire : ${t.label}`} aria-invalid={tried && needs(t)}
                  placeholder={t.late && !isDone(t) ? 'Pourquoi est-elle en retard ?' : 'Commentaire (facultatif)'} onChange={(e) => change({ ...d, note: { ...d.note, [t.id]: e.target.value } })} />
                {!t.rendered && isDone(t) && <span className="sub">Pas encore rendue dans le CRM. <button type="button" className="link-btn" onClick={() => setOpen(t.id)}>Ouvrir la tâche</button></span>}
              </div>
            </div>
          ))}
        </section>
      ))}
      <section className="day-client"><h2>Autre chose de fait aujourd’hui</h2>
        {d.others.map((o, i) => {
          const set = (v: any) => change({ ...d, others: d.others.map((x, j) => (j === i ? { ...x, ...v } : x)) });
          return <div key={i} className="day-line"><input className="input" value={o.label} maxLength={200} aria-label="Ce que vous avez fait" placeholder="Ce que vous avez fait : appel, réunion, tournage…" onChange={(e) => set({ label: e.target.value })} />
            <div className="day-other"><input className="input" value={o.note} maxLength={500} aria-label="Commentaire" placeholder="Commentaire (facultatif)" onChange={(e) => set({ note: e.target.value })} />
              <button type="button" className="icon-btn" aria-label="Retirer cette ligne" onClick={() => change({ ...d, others: d.others.filter((_, j) => j !== i) })}>×</button></div></div>;
        })}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => change({ ...d, others: [...d.others, { label: '', note: '' }] })}>+ Ajouter une ligne</button>
      </section>
      <div className="day-send">
        {missing > 0 && <span className="danger-text">{missing} retard{missing > 1 ? 's' : ''} à expliquer</span>}
        <button className="btn btn-primary" onClick={send}>{data.sent_at ? 'Mettre à jour mon rapport' : 'Envoyer mon rapport'}</button>
      </div>
      {open && <TaskModal id={open} onClose={() => setOpen(null)} onDone={reload} />}
    </div>
  );
}

export function TeamDay({ onExport }: { onExport: (day: string) => Promise<void> }) {
  const toast = useToast();
  const [day, setDay] = useState(dayStr(new Date()));
  const { data, error } = useData<any[]>(`/journal/daily?day=${day}`, [day]);
  const sent = (data || []).filter((p) => p.sent_at);
  const waiting = (data || []).filter((p) => !p.sent_at);
  return (
    <>
      <div className="filters">
        <input className="input" type="date" value={day} max={dayStr(new Date())} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Jour" />
        <button className="btn btn-ghost btn-sm" onClick={() => onExport(day).catch((e) => toast(e.message, true))}>Exporter (Excel)</button>
      </div>
      {error && <Empty>{error}</Empty>}
      {data && <p className="progress-line" style={{ margin: '0 0 12px' }}>{sent.length} rapport{sent.length > 1 ? 's' : ''} reçu{sent.length > 1 ? 's' : ''} sur {data.length}.{waiting.length > 0 && ` Pas encore reçu : ${waiting.map((p) => p.name).join(', ')}.`}</p>}
      {sent.map((p) => {
        const done = p.lines.filter((l: any) => l.done).length;
        const late = p.lines.filter((l: any) => l.late && !l.done).length;
        return (
          <div key={p.id} className="card">
            <div className="fin-member-head"><div><h2 style={{ margin: 0 }}>{p.name}</h2><span className="sub">{ROLE_LABELS[p.role] || p.role} · envoyé à {String(p.sent_at).slice(11, 16)}</span></div>
              {p.lines.length > 0 && <span className={`badge ${late ? 'danger' : done === p.lines.length ? 'ok' : 'warn'}`}>{done} / {p.lines.length} fait{done > 1 ? 's' : ''}{late ? ` · ${late} en retard` : ''}</span>}</div>
            {p.text.map((t: string, i: number) => <p key={i} style={{ margin: '10px 0 0' }}>{t}</p>)}
            {p.lines.map((l: any) => (
              <div key={l.id} className="team-line"><span className={`tick ${l.done ? 'yes' : 'no'}`} role="img" aria-label={l.done ? 'Fait' : 'Pas fait'}>{l.done ? '✓' : '✕'}</span>
                <div><b>{l.label}</b><span className="sub">{[l.client_name || 'Ajouté par la personne', !l.done && l.late && 'en retard', l.done && l.task_id && !l.rendered && 'coché, pas rendu dans le CRM au moment du rapport'].filter(Boolean).join(' · ')}</span></div>
                <div className="team-note">{l.note || ''}</div></div>
            ))}
          </div>
        );
      })}
    </>
  );
}
