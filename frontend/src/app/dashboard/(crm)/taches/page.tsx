'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from 'react';
import { Badge, Modal, PageHead, Progress, Tabs, useAction, useData, useToast, Empty } from '@/components/ui';
import TaskModal from '@/components/TaskModal';
import { api, qs, fmtDate } from '@/lib/api';
import { useMe } from '@/lib/me';
import { TASK_STATUS } from '@/lib/labels';

// Nom des types de tâches, au pluriel pour les boutons de filtre
const TYPE_LABEL: Record<string, string> = { conception: 'Conceptions', story: 'Stories', reel: 'Reels', photo: 'Photos', video: 'Vidéos', dev: 'Développement' };
const TYPE_ONE: Record<string, string> = { conception: 'Conception', story: 'Story', reel: 'Reel', photo: 'Photo', video: 'Vidéo', dev: 'Développement' };

const PROD = ['graphiste', 'photographe', 'developpeur', 'community_manager', 'media_buyer'];

function NewTask({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const run = useAction();
  const { data: clients } = useData<any[]>('/clients');
  const { data: staff } = useData<any[]>('/users?role=graphiste,photographe,developpeur,media_buyer,community_manager');
  const [f, setF] = useState<any>({ type: 'conception', priority: 2, due_date: new Date().toISOString().slice(0, 10) });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title="Nouvelle tâche" onClose={onClose}
      footer={<><button className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button className="btn btn-primary" disabled={!f.prospect_id || !f.assigned_to} onClick={() => run(() => api('/tasks', { body: f }), 'Tâche créée', () => { onDone(); onClose(); })}>Créer</button></>}>
      <div className="grid-2">
        <label className="field"><span>Client</span><select className="select" onChange={set('prospect_id')}><option value="">—</option>{clients?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="field"><span>Intervenant</span><select className="select" onChange={set('assigned_to')}><option value="">—</option>{staff?.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
        <label className="field"><span>Type</span>
          <select className="select" value={f.type} onChange={set('type')}>{['conception', 'story', 'reel', 'photo', 'video', 'dev'].map((t) => <option key={t}>{t}</option>)}</select>
        </label>
        <label className="field"><span>Deadline</span><input type="date" className="input" value={f.due_date} onChange={set('due_date')} /></label>
      </div>
      <label className="field"><span>Thématique</span><input className="input" onChange={set('theme')} /></label>
      <label className="field"><span>Brief</span><textarea className="textarea" onChange={set('brief')} /></label>
    </Modal>
  );
}

function MyTasks() {
  const [part, setPart] = useState('creation');
  // Filtres : la période change ce que le serveur renvoie, le reste filtre la liste reçue
  const [f, setF] = useState({ scope: '', q: '', client: '', type: '', status: '', due: '' });
  const setFilter = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const { data: rows, reload } = useData<any[]>(`/tasks${f.scope ? '?scope=all' : ''}`, [f.scope]);
  const { data: stats, reload: reloadStats } = useData<any>('/tasks/stats/me');
  const [open, setOpen] = useState<number | null>(null);
  const today = new Date().toISOString().slice(0, 10);
  const dueOf = (t: any) => String(t.due_date || '').slice(0, 10);
  const matches = (t: any) => {
    if (f.q && !`${t.theme || ''} ${t.brief || ''} ${t.client_name || ''}`.toLowerCase().includes(f.q.toLowerCase())) return false;
    if (f.client && t.client_name !== f.client) return false;
    if (f.type && t.type !== f.type) return false;
    if (f.status && t.status !== f.status) return false;
    if (f.due === 'retard' && !t.late) return false;
    if (f.due === 'jour' && dueOf(t) !== today) return false;
    if (f.due === 'avenir' && !(dueOf(t) > today)) return false;
    if (f.due === 'haute' && t.priority !== 1) return false;
    return true;
  };
  const filtered = (rows || []).filter(matches);
  const list = filtered.filter((t) => t.part === part);
  const clientsList = Array.from(new Set((rows || []).map((t) => t.client_name))).sort();
  const typesList = Array.from(new Set((rows || []).map((t) => t.type))).sort();
  const active = Object.entries(f).some(([k, v]) => k !== 'scope' && v);
  const byClient = list.reduce((acc: Record<string, number>, t) => { acc[t.client_name] = (acc[t.client_name] || 0) + 1; return acc; }, {});

  return (
    <>
      <PageHead title="Mes tâches du jour" sub="Vous choisissez l’ordre : l’essentiel est de tout terminer. Vos clients prioritaires sont en premier, puis les retards et les échéances." />
      {stats && (
        <div className="card" style={{ marginBottom: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10, flexWrap: 'wrap', gap: 10 }}>
            <b>Progression du jour : {Math.round(stats.today.progress * 100)} %</b>
            <span style={{ color: 'var(--muted)', fontSize: 14 }}>{stats.today.done} / {stats.today.planned} tâches · {stats.today.late} en retard</span>
          </div>
          <Progress value={stats.today.progress} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
            {Object.entries(byClient).map(([c, n]) => (
              <button key={c} type="button" className={`badge ${f.client === c ? 'accent' : 'neutral'} badge-btn`} title="Filtrer sur ce client"
                onClick={() => setF({ ...f, client: f.client === c ? '' : c })}>{c} : {n} {part === 'creation' ? 'conception(s)' : 'modif.'}</button>
            ))}
          </div>
        </div>
      )}
      <div className="filters">
        <input className="input" type="search" placeholder="Rechercher une tâche…" value={f.q} onChange={setFilter('q')} aria-label="Rechercher une tâche" />
        <select className="select" value={f.scope} onChange={setFilter('scope')} aria-label="Période">
          <option value="">Aujourd’hui et en retard</option><option value="all">Toutes mes tâches (à venir, terminées)</option>
        </select>
        <select className="select" value={f.client} onChange={setFilter('client')} aria-label="Client"><option value="">Tous les clients</option>{clientsList.map((c) => <option key={c} value={c}>{c}</option>)}</select>
        <select className="select" value={f.status} onChange={setFilter('status')} aria-label="Statut"><option value="">Tous les statuts</option>{Object.entries(TASK_STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
        <select className="select" value={f.due} onChange={setFilter('due')} aria-label="Échéance">
          <option value="">Toutes les échéances</option><option value="retard">En retard</option><option value="jour">Pour aujourd’hui</option><option value="avenir">À venir</option><option value="haute">Priorité haute</option>
        </select>
        {active && <button className="btn btn-ghost btn-sm" onClick={() => setF({ scope: f.scope, q: '', client: '', type: '', status: '', due: '' })}>Effacer les filtres</button>}
      </div>
      {typesList.length > 1 && (
        <div className="type-chips" role="group" aria-label="Type de tâche">
          {['', ...typesList].map((t) => {
            const n = (rows || []).filter((x) => x.part === part && (!t || x.type === t)).length;
            return <button key={t || 'all'} type="button" className={f.type === t ? 'on' : ''} aria-pressed={f.type === t} onClick={() => setF({ ...f, type: t })}>
              {t ? (TYPE_LABEL[t] || t) : 'Tout'} <span>{n}</span></button>;
          })}
        </div>
      )}
      <Tabs value={part} onChange={setPart} items={[
        ['creation', 'Création / conception', filtered.filter((t) => t.part === 'creation').length],
        ['modification', 'Modification', filtered.filter((t) => t.part === 'modification').length],
      ]} />
      {list.length === 0 ? <Empty>{active ? 'Aucune tâche ne correspond à ces filtres.' : 'Rien à faire ici. Bravo !'}</Empty> : (
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Tâche</th><th>Client</th><th>Type</th><th>Priorité</th><th>Deadline</th><th>Statut</th></tr></thead>
            <tbody>
              {list.map((t) => (
                <tr key={t.id} className="click" onClick={() => setOpen(t.id)}>
                  <td><b>{t.theme}</b>{t.last_note && part === 'modification' && <span className="sub">« {t.last_note} »</span>}</td>
                  <td>{t.client_name}{Number(t.client_priority) === 1 && <span className="sub"><span className="badge accent">Client prioritaire</span></span>}</td>
                  <td>{TYPE_ONE[t.type] || t.type}</td>
                  <td>{t.priority === 1 ? <span className="badge accent">Haute</span> : 'Normale'}</td>
                  <td>{fmtDate(t.due_date)} {t.late ? <span className="badge danger">En retard</span> : null}</td>
                  <td><Badge map={TASK_STATUS} value={t.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <TaskModal id={open} onClose={() => setOpen(null)} onDone={() => { reload(); reloadStats(); }} />}
    </>
  );
}

function AllTasks() {
  const run = useAction();
  const toast = useToast();
  const me = useMe();
  const [f, setF] = useState({ status: '', assigned_to: '', client_id: '', part: '' });
  const { data: rows, reload } = useData<any[]>(`/tasks${qs(f)}`, [f]);
  const { data: staff } = useData<any[]>('/users?role=graphiste,photographe,developpeur,media_buyer');
  const { data: clients } = useData<any[]>('/clients');
  const [open, setOpen] = useState<number | null>(null);
  const [create, setCreate] = useState(false);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  // Échéances : les responsables cochent une ou plusieurs tâches et leur donnent une nouvelle date
  const canDue = ['admin', 'responsable_technique', 'responsable_communication'].includes(me.role);
  const [picked, setPicked] = useState<number[]>([]);
  const [due, setDue] = useState(new Date().toISOString().slice(0, 10));
  const visible = (rows || []).filter((t) => !t.paused && !['validee', 'publiee'].includes(t.status));
  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const allOn = visible.length > 0 && visible.every((t) => picked.includes(t.id));
  const applyDue = () => run(() => api('/tasks/due', { body: { ids: picked, due_date: due } }),
    `Échéance du ${due.split('-').reverse().join('/')} pour ${picked.length} tâche${picked.length > 1 ? 's' : ''}`, () => { setPicked([]); reload(); });

  return (
    <>
      <PageHead title="Tâches de production" sub="Les tâches viennent du calendrier éditorial de chaque client, validé par le client : une échéance par semaine (jours ouvrés dimanche → jeudi)."
        actions={<>
          <button className="btn btn-primary" onClick={() => setCreate(true)}>+ Nouvelle tâche</button>
        </>} />
      <div className="filters">
        <select className="select" value={f.status} onChange={set('status')}><option value="">Tous les statuts</option>{Object.entries(TASK_STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
        <select className="select" value={f.assigned_to} onChange={set('assigned_to')}><option value="">Tous les intervenants</option>{staff?.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        <select className="select" value={f.client_id} onChange={set('client_id')}><option value="">Tous les clients</option>{clients?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select className="select" value={f.part} onChange={set('part')}><option value="">Création et modification</option><option value="creation">Création</option><option value="modification">Modification</option></select>
      </div>
      {canDue && picked.length > 0 && (
        <div className="due-bar">
          <b>{picked.length} tâche{picked.length > 1 ? 's' : ''} sélectionnée{picked.length > 1 ? 's' : ''}</b>
          <label className="field"><span>Nouvelle échéance</span><input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
          <button className="btn btn-primary btn-sm" disabled={!due} onClick={applyDue}>Appliquer</button>
          <button className="btn btn-ghost btn-sm" onClick={() => setPicked([])}>Désélectionner</button>
        </div>
      )}
      {rows?.length === 0 ? <Empty>Aucune tâche.</Empty> : (
        <div className="table-wrap">
          <table className="t">
            <thead><tr>
              {canDue && <th style={{ width: 36 }}><input type="checkbox" aria-label="Tout sélectionner" checked={allOn} onChange={() => setPicked(allOn ? [] : visible.map((t) => t.id))} /></th>}
              <th>Tâche</th><th>Client</th><th>Intervenant</th><th>Échéance</th><th>Modif.</th><th>Statut</th>
            </tr></thead>
            <tbody>
              {rows?.map((t) => (
                <tr key={t.id} className={`click ${picked.includes(t.id) ? 'row-picked' : ''}`} onClick={() => setOpen(t.id)}>
                  {canDue && <td onClick={(e) => e.stopPropagation()}>{!t.paused && !['validee', 'publiee'].includes(t.status) && <input type="checkbox" aria-label={`Sélectionner ${t.theme}`} checked={picked.includes(t.id)} onChange={() => toggle(t.id)} />}</td>}
                  <td><b>{t.theme}</b><span className="sub">{t.type} · {t.part}</span></td>
                  <td>{t.client_name}</td>
                  <td>{t.assigned_name}</td>
                  <td>{fmtDate(t.due_date)} {t.late ? <span className="badge danger">Retard</span> : null}</td>
                  <td>{t.modif_count}</td>
                  <td>{t.paused ? <span className="badge danger">Gelée</span> : <Badge map={TASK_STATUS} value={t.status} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <TaskModal id={open} onClose={() => setOpen(null)} onDone={reload} />}
      {create && <NewTask onClose={() => setCreate(false)} onDone={reload} />}
    </>
  );
}

export default function Taches() {
  const me = useMe();
  return PROD.includes(me.role) ? <MyTasks /> : <AllTasks />;
}
