'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Semaine & rapports : chacun organise ses tâches jour par jour et fait son rapport ;
// les responsables suivent toute l'équipe (semaine, rapports, synthèse par personne, export).
import { useEffect, useState } from 'react';
import Planning from '../planning/page';
import EquipeGd from '../equipe-gd/page';
import MonReporting from '../mon-reporting/page';
import { Empty, PageHead, Tabs, useData, useToast } from '@/components/ui';
import TaskModal from '@/components/TaskModal';
import { MyDay, TeamDay } from '@/components/DailyReport';
import { MoveModal, ReportForm, ReportRow, dayStr } from '@/components/Journal';
import { API_URL, api, fmtDate, getToken, qs } from '@/lib/api';
import { useMe } from '@/lib/me';
import { CC_STANDBY, ROLE_LABELS, TASK_STATUS } from '@/lib/labels';

async function download(path: string, name: string) {
  const res = await fetch(`${API_URL}${path}`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new Error('Export impossible');
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

const MANAGERS = ['admin', 'responsable_communication', 'responsable_technique'];
const OPEN = ['a_faire', 'en_cours', 'modification_demandee'];
const weekStart = (shift: number) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - d.getDay() + shift * 7); return d; };
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const dayName = (s: string) => new Date(`${s}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' });

function Week({ filter, manager }: { filter: any; manager: boolean }) {
  const toast = useToast();
  const [shift, setShift] = useState(0);
  const start = weekStart(shift);
  const days = Array.from({ length: 7 }, (_, i) => dayStr(addDays(start, i)));
  const { data, reload } = useData<any[]>(`/journal/week${qs({ from: days[0], to: days[6], user_id: filter.user_id, prospect_id: filter.prospect_id })}`, [days[0], filter.user_id, filter.prospect_id]);
  const [drag, setDrag] = useState<any>(null);
  const [over, setOver] = useState('');
  const [move, setMove] = useState<{ tasks: any[]; date?: string } | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const today = dayStr(new Date());
  const rows = data || [];
  const inWeek = (t: any) => days.includes(String(t.due_date).slice(0, 10));
  const late = rows.filter((t) => !inWeek(t));
  const canDrop = (d: string) => !!drag && d >= today && String(drag.due_date).slice(0, 10) !== d;
  // Vendredi et samedi (repos) : affichés seulement s'il y a quelque chose
  const cols = days.filter((d, i) => i < 5 || rows.some((t) => String(t.due_date).slice(0, 10) === d));
  const card = (t: any) => {
    const movable = OPEN.includes(t.status);
    const pct = movable ? Number(t.progress) || 0 : 100;
    return (
      <div key={t.id} className={`tcard ${t.late ? 'late' : ''} ${drag?.id === t.id ? 'dragging' : ''}`} draggable={movable}
        onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(t.id)); setDrag(t); }} onDragEnd={() => { setDrag(null); setOver(''); }}>
        <button type="button" className="week-open" onClick={() => setOpen(t.id)}><b>{t.theme || t.client_name}</b></button>
        <div className="meta"><span>{t.client_name}</span></div>
        {(manager || filter.showWho) && <div className="meta"><span>{t.assigned_name}</span></div>}
        <div className="progress" title={`${pct} %`}><div style={{ width: `${pct}%` }} /></div>
        <div className="week-foot">
          <span className={`badge ${TASK_STATUS[t.status]?.[1] || 'neutral'}`}>{TASK_STATUS[t.status]?.[0] || t.status}</span>
          {Number(t.moves) > 0 && <span className="badge warn">déplacée {t.moves} fois</span>}
          {movable && <button type="button" className="link-btn" onClick={() => setMove({ tasks: [t] })}>Déplacer</button>}
        </div>
      </div>
    );
  };
  return (
    <>
      <div className="week-nav">
        <button className="btn btn-ghost btn-sm" onClick={() => setShift(shift - 1)}>← Précédente</button>
        <b>Du {fmtDate(days[0])} au {fmtDate(days[6])}</b>
        <button className="btn btn-ghost btn-sm" onClick={() => setShift(shift + 1)}>Suivante →</button>
        {shift !== 0 && <button className="btn btn-ghost btn-sm" onClick={() => setShift(0)}>Cette semaine</button>}
      </div>
      <p className="progress-line" style={{ margin: '0 0 12px' }}>Glissez une tâche vers un autre jour, ou appuyez sur « Déplacer ». La raison est demandée à chaque fois.</p>
      <div className="week-board">
        {late.length > 0 && <div className="col week-late"><h3><span>En retard</span><span>{late.length}</span></h3>{late.map(card)}</div>}
        {cols.map((d) => {
          const list = rows.filter((t) => String(t.due_date).slice(0, 10) === d);
          return (
            <div key={d} className={`col ${d === today ? 'is-today' : ''} ${drag ? (canDrop(d) ? 'drop-ok' : 'drop-no') : ''} ${over === d && canDrop(d) ? 'drop-over' : ''}`}
              onDragOver={(e) => { if (canDrop(d)) { e.preventDefault(); setOver(d); } }} onDragLeave={() => setOver((o) => (o === d ? '' : o))}
              onDrop={(e) => { e.preventDefault(); if (!drag) return; if (canDrop(d)) setMove({ tasks: [drag], date: d }); else toast('Choisissez aujourd’hui ou un jour à venir', true); setDrag(null); setOver(''); }}>
              <h3><span>{dayName(d)}{d === today ? ' · aujourd’hui' : ''}</span><span>{list.length}</span></h3>
              {list.map(card)}
            </div>
          );
        })}
      </div>
      {data && rows.length === 0 && <Empty>Aucune tâche cette semaine.</Empty>}
      {move && <MoveModal {...move} onClose={() => setMove(null)} onDone={reload} />}
      {open && <TaskModal id={open} onClose={() => setOpen(null)} onDone={reload} />}
    </>
  );
}

function Reports({ filter, range, manager, clients }: { filter: any; range: { from: string; to: string }; manager: boolean; clients: any[] }) {
  const toast = useToast();
  const [kind, setKind] = useState('');
  const { data, reload } = useData<any[]>(`/journal${qs({ ...range, user_id: filter.user_id, prospect_id: filter.prospect_id, kind })}`, [range.from, range.to, filter.user_id, filter.prospect_id, kind]);
  async function exportCsv() {
    try { await download(`/journal/export${qs({ ...range, user_id: filter.user_id, prospect_id: filter.prospect_id, kind })}`, `rapports-${range.from}-${range.to}.csv`); } catch (e: any) { toast(e.message, true); }
  }
  return (
    <>
      <div className="card" style={{ marginBottom: 16 }}><h2>{manager ? 'Faire un rapport' : 'Noter un échange avec un client'}</h2><ReportForm kinds={manager ? ['journee', 'echange'] : ['echange']} clients={clients} onDone={reload} /></div>
      <div className="filters">
        <select className="select" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type de rapport">
          <option value="">Tous les rapports</option><option value="journee">Rapports du jour</option><option value="echange">Échanges client</option><option value="avancement">Avancements</option>
          <option value="deplacement">Tâches déplacées</option><option value="calendrier">Calendriers modifiés</option><option value="auto">Rendus et validations</option>
        </select>
        {manager && <button className="btn btn-ghost btn-sm" onClick={exportCsv}>Exporter (Excel)</button>}
      </div>
      {data && data.length === 0 ? <Empty>Aucun rapport sur cette période.</Empty>
        : <ul className="report-list">{data?.map((r) => <ReportRow key={r.key} r={r} showUser={manager || !!filter.prospect_id} onRemove={() => api(`/journal/${r.id}`, { method: 'DELETE' }).then(reload).catch((e) => toast(e.message, true))} />)}</ul>}
    </>
  );
}

function TeamView({ range, onPick }: { range: { from: string; to: string }; onPick: (id: string) => void }) {
  const { data } = useData<any[]>(`/journal/summary${qs(range)}`, [range.from, range.to]);
  if (!data) return null;
  const missing = data.filter((p) => !p.reported_today);
  return (
    <>
      <p className="progress-line" style={{ margin: '0 0 12px' }}>{missing.length ? `Pas encore de rapport aujourd’hui : ${missing.map((p) => p.name).join(', ')}.` : 'Toute l’équipe a fait son rapport aujourd’hui.'}</p>
      <div className="team-grid">
        {data.map((p) => (
          <button type="button" key={p.id} className="team-card" onClick={() => onPick(String(p.id))}>
            <span className="team-top"><span><b>{p.name}</b><small>{ROLE_LABELS[p.role] || p.role}</small></span><span className={`badge ${p.reported_today ? 'ok' : 'warn'}`}>{p.reported_today ? 'Rapport fait' : 'Rapport attendu'}</span></span>
            <span className="progress"><span style={{ width: `${p.planned ? Math.round((p.done / p.planned) * 100) : 0}%` }} /></span>
            <small>{p.planned ? `${p.done} / ${p.planned} tâches rendues` : 'Aucune tâche sur la période'}{p.doing ? ` · ${p.doing} en cours` : ''}</small>
            <small>{p.late ? <b className="danger-text">{p.late} en retard</b> : 'Aucun retard'} · {p.moves} déplacée{p.moves > 1 ? 's' : ''} · {p.exchanges} échange{p.exchanges > 1 ? 's' : ''} client</small>
            <small>{p.last_at ? `Dernier suivi : ${fmtDate(p.last_at, true)}` : 'Aucun suivi sur la période'}</small>
          </button>
        ))}
      </div>
    </>
  );
}

// Par client : ce qui avance, ce qui bloque et chez qui (retours du client, contenus en attente, échanges)
const CAL: Record<string, [string, string]> = { absent: ['À préparer', 'danger'], brouillon: ['En préparation', 'neutral'], a_valider: ['Chez le client', 'warn'], modifier: ['À corriger', 'danger'], valide: ['Validé', 'ok'] };
function ClientsView({ range, onPick }: { range: { from: string; to: string }; onPick: (id: string) => void }) {
  const toast = useToast();
  const [only, setOnly] = useState(false);
  const { data } = useData<any[]>(`/journal/clients${qs(range)}`, [range.from, range.to]);
  if (!data) return null;
  const rows = only ? data.filter((c) => c.alerts.length) : data;
  const toFix = data.filter((c) => c.alerts.length).length;
  return (
    <>
      <div className="filters">
        <p className="progress-line" style={{ margin: 0, flex: '1 1 260px' }}>{data.length} client{data.length > 1 ? 's' : ''} suivi{data.length > 1 ? 's' : ''} · {toFix ? <b className="danger-text">{toFix} à traiter</b> : 'rien à signaler'}. Les clients qui demandent une action sont en premier.</p>
        <label className="check-line"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Seulement ceux à traiter</label>
        <button className="btn btn-ghost btn-sm" onClick={() => download(`/journal/export${qs({ ...range, view: 'clients' })}`, `rapport-clients-${range.from}-${range.to}.csv`).catch((e) => toast(e.message, true))}>Exporter (Excel)</button>
      </div>
      {!rows.length ? <Empty>{only ? 'Aucun client à traiter sur cette période.' : 'Aucun client en production.'}</Empty> : (
        <div className="team-grid">
          {rows.map((c) => (
            <button type="button" key={c.id} className={`team-card client-card ${c.alerts.length ? 'alert' : ''}`} onClick={() => onPick(String(c.id))}>
              <span className="team-top"><span><b>{c.name}</b><small>{c.team.length ? c.team.map((m: any) => m.name).join(', ') : 'Équipe à attribuer'}</small></span>
                <span className={`badge ${c.alerts.length ? 'danger' : 'ok'}`}>{c.alerts.length ? `${c.alerts.length} à traiter` : 'À jour'}</span></span>
              <span className="progress"><span style={{ width: `${c.planned ? Math.round((c.done / c.planned) * 100) : 0}%` }} /></span>
              <small>{c.planned ? `${c.done} / ${c.planned} contenus rendus` : 'Aucune tâche sur la période'}{c.waiting ? ` · ${c.waiting} chez le client` : ''}</small>
              <small>Retours : <b>{c.client_returns}</b> du client · {c.team_returns} en interne · {c.validated} validé{c.validated > 1 ? 's' : ''}</small>
              {c.last_return && <small className="client-quote">Dernier retour du client : « {c.last_return} »</small>}
              <small>{c.last_exchange ? `Dernier échange : ${fmtDate(c.last_exchange, true)}` : 'Aucun échange enregistré'}{c.calendar ? <> · Calendrier : <span className={`badge ${CAL[c.calendar]?.[1] || 'neutral'}`}>{CAL[c.calendar]?.[0] || c.calendar}</span></> : null}</small>
              {c.alerts.length > 0 && <ul className="client-alerts">{c.alerts.map((a: string) => <li key={a}>{a}</li>)}</ul>}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

// Toute l'équipe (direction, responsable communication) : ce que chacun a fait sur la période, quel que soit son rôle
function PeopleView({ range }: { range: { from: string; to: string } }) {
  const { data } = useData<any[]>(`/pilotage/equipe${qs(range)}`, [range.from, range.to]);
  if (!data) return null;
  const roles = (p: any) => p.roles.map((r: string) => ROLE_LABELS[r] || r).join(' · ');
  function exportCsv() {
    const cell = (v: any) => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const head = ['Personne', 'Rôles', 'Appels et visites', 'Signatures', 'Fiches créées', 'Devis', 'Deals gagnés', 'Contenus rendus', 'Validations', 'Retours demandés', 'Publications', 'Encaissements (DA)', 'Échanges client', 'Rapports du jour', 'Tâches ouvertes', 'En retard', 'À surveiller'];
    const lines = [head, ...(data || []).map((p) => [p.name, roles(p), p.calls, p.signed, p.new_clients, p.quotes, p.won, p.delivered, p.validated, p.refused, p.published, p.cashed, p.exchanges, p.day_reports, p.open, p.late, p.alerts.join(' · ')])];
    const url = URL.createObjectURL(new Blob([`\uFEFF${lines.map((l) => l.map(cell).join(';')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = `equipe-${range.from}-${range.to}.csv`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  return (
    <>
      <div className="filters"><p className="progress-line" style={{ margin: 0, flex: '1 1 260px' }}>Ce que chaque personne a fait sur la période, quel que soit son rôle. Les personnes à surveiller sont en premier.</p>
        <button className="btn btn-ghost btn-sm" onClick={exportCsv}>Exporter (Excel)</button></div>
      <div className="team-grid">
        {data.map((p) => (
          <div key={p.id} className={`team-card ${p.alerts.length ? 'client-card alert' : ''}`} style={{ cursor: 'default' }}>
            <span className="team-top"><span><b>{p.name}</b><small>{roles(p)}</small></span>
              <span className={`badge ${p.late ? 'danger' : p.alerts.length ? 'warn' : 'ok'}`}>{p.late ? `${p.late} en retard` : p.alerts.length ? 'À surveiller' : 'À jour'}</span></span>
            {p.done.length ? <span className="people-done">{p.done.map((d: string) => <span key={d}>· {d}</span>)}</span> : null}
            <small>{p.open ? `${p.open} tâche${p.open > 1 ? 's' : ''} ouverte${p.open > 1 ? 's' : ''}` : 'Aucune tâche ouverte'}{p.last_at ? ` · dernière activité : ${fmtDate(p.last_at, true)}` : ''}</small>
            {p.alerts.length > 0 && <ul className="client-alerts">{p.alerts.map((a: string) => <li key={a}>{a}</li>)}</ul>}
          </div>
        ))}
      </div>
    </>
  );
}

export default function Suivi() {
  const me = useMe();
  const manager = MANAGERS.includes(me.role);
  const [tab, setTab] = useState(manager ? (['admin', 'responsable_communication'].includes(me.role) ? 'toute' : 'equipe') : 'jour');
  // Lien direct vers un onglet : /dashboard/suivi?onglet=clients
  useEffect(() => { const o = new URLSearchParams(window.location.search).get('onglet'); if (o) setTab(o); }, []);
  const stats = ['graphiste', 'photographe'].includes(me.role);
  const items: [string, string][] = manager
    ? [...(['admin', 'responsable_communication'].includes(me.role) ? [['toute', 'Toute l’équipe'] as [string, string]] : []), ['jour', 'Rapport du jour'], ['equipe', 'Production'], ['clients', 'Par client'], ['semaine', 'Semaine'], ['rapports', 'Rapports'], ['bilan', 'Bilan'], ['graphistes', 'Graphistes']]
    : [['jour', 'Mon rapport du jour'], ['semaine', 'Ma semaine'], ['rapports', 'Mes rapports'], ['bilan', 'Bilan'], ...(stats ? [['chiffres', 'Mes chiffres'] as [string, string]] : [])];
  const embedded = ['bilan', 'graphistes', 'chiffres'].includes(tab);
  const [user, setUser] = useState('');
  const [client, setClient] = useState('');
  const [range, setRange] = useState({ from: dayStr(weekStart(0)), to: dayStr(new Date()) });
  const { data: people } = useData<any[]>(manager ? `/users?role=graphiste,photographe,developpeur,community_manager,media_buyer${CC_STANDBY ? '' : ',charge_clientele'}` : null);
  // Un collaborateur ne choisit que parmi ses clients
  const { data: allClients } = useData<any[]>(manager ? '/clients' : null);
  const { data: dossiers } = useData<any[]>(manager ? null : '/dossiers');
  const clients = manager ? allClients || [] : [...new Map((dossiers || []).map((d) => [d.prospect_id, { id: d.prospect_id, name: d.client_name }])).values()];
  const filter = { user_id: user, prospect_id: client };
  return (
    <>
      <PageHead title="Rapports"
        sub={manager ? 'Toute l’équipe et tous les clients au même endroit : qui fait quoi, ce qui est en retard, les retours des clients et les échanges.' : 'Organisez vos tâches jour par jour, notez votre avancement, vos échanges avec le client et votre rapport du jour.'} />
      <Tabs value={tab} onChange={setTab} items={items} />
      {!embedded && tab !== 'jour' && <div className="filters">
        {manager && !['equipe', 'clients', 'toute'].includes(tab) && <select className="select" value={user} onChange={(e) => setUser(e.target.value)} aria-label="Collaborateur"><option value="">Toute l’équipe</option>{people?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
        {!['equipe', 'clients', 'toute'].includes(tab) && <select className="select" value={client} onChange={(e) => setClient(e.target.value)} aria-label="Client"><option value="">Tous les clients</option>{clients.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
        {tab !== 'semaine' && <>
          <input className="input" type="date" value={range.from} max={range.to} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} aria-label="Du" />
          <input className="input" type="date" value={range.to} min={range.from} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} aria-label="Au" />
        </>}
      </div>}
      {tab === 'jour' && (manager ? <TeamDay onExport={(day) => download(`/journal/export${qs({ from: day, to: day, view: 'jour' })}`, `rapport-du-jour-${day}.csv`)} /> : <MyDay />)}
      {tab === 'toute' && manager && <PeopleView range={range} />}
      {tab === 'clients' && manager && <ClientsView range={range} onPick={(id) => { setClient(id); setTab('rapports'); }} />}
      {embedded && <div className="embedded">{tab === 'bilan' ? <Planning /> : tab === 'graphistes' ? <EquipeGd /> : <MonReporting />}</div>}
      {tab === 'equipe' && manager && <TeamView range={range} onPick={(id) => { setUser(id); setTab('rapports'); }} />}
      {tab === 'semaine' && <Week filter={{ ...filter, showWho: ['community_manager', 'charge_clientele'].includes(me.role) }} manager={manager} />}
      {tab === 'rapports' && <Reports filter={filter} range={range} manager={manager} clients={clients} />}
    </>
  );
}
