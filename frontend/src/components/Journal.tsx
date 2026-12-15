'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Suivi au jour le jour : déplacer une tâche (avec la raison), noter l'avancement et les échanges avec le client.
import { useState } from 'react';
import { Badge, Modal, useData, useToast } from '@/components/ui';
import { api, fmtDate, qs } from '@/lib/api';

const pad = (n: number) => String(n).padStart(2, '0');
export const dayStr = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const CHANNELS: [string, string][] = [['appel', 'Appel'], ['whatsapp', 'WhatsApp'], ['email', 'E-mail'], ['reunion', 'Réunion'], ['autre', 'Autre']];
export const KIND: Record<string, [string, string]> = {
  deplacement: ['Tâche déplacée', 'warn'], avancement: ['Avancement', 'info'], echange: ['Échange client', 'accent'],
  journee: ['Rapport du jour', 'ok'], calendrier: ['Calendrier modifié', 'neutral'], auto: ['Activité', 'neutral'],
};
const REASONS = ['J’attends une réponse ou des éléments du client', 'Une urgence est passée avant', 'Le travail prend plus de temps que prévu', 'Le client a changé sa demande', 'J’attends un collègue', 'J’avance cette tâche'];

// Nouveau jour + raison : la raison part au responsable communication
export function MoveModal({ tasks, date, onClose, onDone }: { tasks: any[]; date?: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [to, setTo] = useState(date || '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      const r = await api('/journal/move', { body: { task_ids: tasks.map((t) => t.id), to_date: to, reason } });
      if (r.after_publication?.length) toast(`Tâche déplacée, mais après la publication prévue : ${r.after_publication.join(', ')}`, true);
      else toast(r.moved ? 'Tâche déplacée' : 'La tâche est déjà à cette date');
      onDone(); onClose();
    } catch (e: any) { toast(e.message, true); setBusy(false); }
  }
  return (
    <Modal title={tasks.length > 1 ? `Déplacer ${tasks.length} tâches` : 'Déplacer la tâche'} onClose={onClose}
      footer={<><button className="btn btn-ghost" onClick={onClose}>Annuler</button><button className="btn btn-primary" disabled={busy || !to || reason.trim().length < 3} onClick={save}>Déplacer</button></>}>
      {tasks.length === 1 && <p style={{ margin: 0 }}><b>{tasks[0].theme}</b><br /><span style={{ color: 'var(--muted)', fontSize: 14 }}>Prévue le {fmtDate(tasks[0].due_date)}</span></p>}
      <label className="field"><span>Nouveau jour</span><input className="input" type="date" min={dayStr(new Date())} value={to} onChange={(e) => setTo(e.target.value)} /></label>
      <div className="field"><span>Pourquoi ?</span>
        <div className="reason-list">{REASONS.map((r) => <button type="button" key={r} className={`chip-btn ${reason === r ? 'on' : ''}`} onClick={() => setReason(r)}>{r}</button>)}</div>
      </div>
      <label className="field"><span>Raison (visible par les responsables)</span><textarea className="textarea" rows={2} maxLength={450} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
    </Modal>
  );
}

// Une ligne de rapport
export function ReportRow({ r, showUser = true, onRemove }: { r: any; showUser?: boolean; onRemove?: () => void }) {
  return (
    <li className="report-row">
      <div className="report-head">
        {r.kind === 'auto' ? <span className="badge neutral">{r.label}</span> : <Badge map={KIND} value={r.kind} />}
        {r.channel_label && <span className="badge neutral">{r.channel_label}</span>}
        {r.progress != null && <b>{r.progress} %</b>}
        <small>{fmtDate(r.created_at, true)}</small>
      </div>
      <p>{showUser && <b>{r.user_name || 'CRM'}</b>}{showUser && (r.client_name || r.theme) ? ' · ' : ''}{[r.client_name, r.theme].filter(Boolean).join(' · ')}</p>
      {r.kind === 'deplacement' && <p>{fmtDate(r.from_date)} → <b>{fmtDate(r.to_date)}</b></p>}
      {r.note && <p className="report-note">{r.note}</p>}
      {!!r.removable && onRemove && <button type="button" className="link-btn" onClick={onRemove}>Retirer</button>}
    </li>
  );
}

// Formulaire court : avancement, échange client ou rapport du jour
export function ReportForm({ task, prospectId, clients, kinds, onDone }: { task?: any; prospectId?: number; clients?: any[]; kinds: string[]; onDone: () => void }) {
  const toast = useToast();
  const [kind, setKind] = useState(kinds[0]);
  const [note, setNote] = useState('');
  const [channel, setChannel] = useState('appel');
  const [progress, setProgress] = useState<number>(task?.progress || 0);
  const [client, setClient] = useState('');
  const needClient = kind === 'echange' && !task && !prospectId;
  const LABELS: Record<string, string> = { journee: 'Rapport du jour', avancement: 'Avancement', echange: 'Échange client' };
  const HINT: Record<string, string> = { journee: 'Ce que vous avez fait, ce qui bloque, ce que vous faites demain', avancement: 'Où en êtes-vous ? Qu’est-ce qui reste ?', echange: 'Ce que le client a dit, demandé ou validé' };
  async function send() {
    try {
      await api('/journal', { body: { kind, note, task_id: task?.id, prospect_id: prospectId || client || undefined, channel, ...(kind === 'avancement' ? { progress } : {}) } });
      toast('Rapport enregistré'); setNote(''); onDone();
    } catch (e: any) { toast(e.message, true); }
  }
  return (
    <div className="report-form">
      {kinds.length > 1 && <div className="reason-list">{kinds.map((k) => <button type="button" key={k} className={`chip-btn ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)}>{LABELS[k]}</button>)}</div>}
      {kind === 'avancement' && <label className="field"><span>Avancement : {progress} %</span><input type="range" min={0} max={100} step={10} value={progress} onChange={(e) => setProgress(Number(e.target.value))} /></label>}
      {kind === 'echange' && (
        <div className="grid-2">
          {needClient && <label className="field"><span>Client</span><select className="select" value={client} onChange={(e) => setClient(e.target.value)}><option value="">Choisir…</option>{clients?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
          <label className="field"><span>Par</span><select className="select" value={channel} onChange={(e) => setChannel(e.target.value)}>{CHANNELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div>
      )}
      <label className="field"><span>{LABELS[kind]}</span><textarea className="textarea" rows={3} maxLength={1000} value={note} placeholder={HINT[kind]} onChange={(e) => setNote(e.target.value)} /></label>
      <button type="button" className="btn btn-dark btn-sm" style={{ justifySelf: 'start' }} disabled={!note.trim() || (needClient && !client)} onClick={send}>Enregistrer</button>
    </div>
  );
}

// Bloc dans la fiche tâche ou dossier : saisie et historique des 90 derniers jours
export default function JournalBox({ task, prospectId, canWrite = true, onDone }: { task?: any; prospectId?: number; canWrite?: boolean; onDone?: () => void }) {
  const to = dayStr(new Date());
  const from = dayStr(new Date(Date.now() - 90 * 864e5));
  const { data, reload } = useData<any[]>(`/journal${qs({ from, to, task_id: task?.id, prospect_id: task ? undefined : prospectId })}`, [task?.id, prospectId]);
  const toast = useToast();
  const rows = (data || []).filter((r) => r.kind !== 'auto');
  const done = () => { reload(); onDone?.(); };
  return (
    <div className="card">
      <h2>{task ? 'Avancement et échanges' : 'Suivi et échanges avec le client'}</h2>
      {canWrite && <ReportForm task={task} prospectId={prospectId} kinds={task ? ['avancement', 'echange'] : ['echange']} onDone={done} />}
      {rows.length > 0 && <ul className="report-list">{rows.slice(0, 30).map((r) => (
        <ReportRow key={r.key} r={r} onRemove={() => api(`/journal/${r.id}`, { method: 'DELETE' }).then(done).catch((e) => toast(e.message, true))} />
      ))}</ul>}
      {data && rows.length === 0 && <p className="progress-line" style={{ margin: '10px 0 0' }}>Aucun suivi pour l’instant.</p>}
    </div>
  );
}
