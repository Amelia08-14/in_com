'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Avis de l'équipe sur son utilisation du CRM. Chacun voit les siens ; la responsable communication et la Direction voient tout et répondent.
import { useState } from 'react';
import { Badge, Empty, Kpi, PageHead, Tabs, useAction, useData } from '@/components/ui';
import { api, fmtDate } from '@/lib/api';
import { ROLE_LABELS } from '@/lib/labels';
import { useMe } from '@/lib/me';
import { NAV } from '@/lib/nav';

const KINDS: [string, string, string][] = [['probleme', 'Problème', 'Quelque chose ne marche pas'], ['difficulte', 'Difficulté', 'Compliqué ou pas clair'], ['idee', 'Idée', 'Ce qui vous aiderait'], ['positif', 'Point positif', 'Ce qui marche bien']];
const STATUS: Record<string, [string, string]> = { nouveau: ['Nouveau', 'warn'], en_cours: ['En cours', 'info'], fait: ['Fait', 'ok'], non_retenu: ['Non retenu', 'neutral'] };
const EASE = ['', 'Très difficile', 'Difficile', 'Moyen', 'Facile', 'Très facile'];
const EMPTY = { kind: '', page: '', rating: 0, body: '' };

function NewFeedback({ onDone }: { onDone: () => void }) {
  const me = useMe();
  const run = useAction();
  const [f, setF] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const send = async () => { setBusy(true); await run(() => api('/feedback', { body: f }), 'Merci, votre avis est envoyé', () => { setF(EMPTY); onDone(); }); setBusy(false); };
  return (
    <section className="card fb-new">
      <h2>Donner mon avis</h2>
      <div className="field"><span>De quoi s’agit-il ?</span>
        <div className="fb-kinds">{KINDS.map(([k, l, h]) => <button type="button" key={k} aria-pressed={f.kind === k} className={f.kind === k ? 'on' : ''} onClick={() => setF({ ...f, kind: k })}><b>{l}</b><small>{h}</small></button>)}</div></div>
      <div className="grid-2">
        <label className="field"><span>Page concernée</span><select className="select" value={f.page} onChange={(e) => setF({ ...f, page: e.target.value })}>
          <option value="">Le CRM en général</option>{(NAV[me.role] || []).map((n) => <option key={n.href}>{n.label}</option>)}</select></label>
        <div className="field"><span>Facile à utiliser ? (facultatif)</span>
          <div className="fb-rate" role="group" aria-label="Facilité d’utilisation">{[1, 2, 3, 4, 5].map((n) => <button type="button" key={n} aria-pressed={f.rating === n} aria-label={`${n} sur 5, ${EASE[n]}`} className={f.rating === n ? 'on' : ''} onClick={() => setF({ ...f, rating: f.rating === n ? 0 : n })}>{n}</button>)}<small>{EASE[f.rating] || '1 difficile, 5 facile'}</small></div></div>
      </div>
      <label className="field"><span>Votre avis</span><textarea className="textarea" rows={4} maxLength={3000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} placeholder="Ce que vous faisiez, ce qui s’est passé, ce que vous auriez voulu" /></label>
      <div className="fb-send"><small>Lu par la responsable communication et la Direction, avec votre nom.</small><button type="button" className="btn btn-primary" disabled={busy || !f.kind || f.body.trim().length < 5} onClick={send}>Envoyer mon avis</button></div>
    </section>
  );
}

function Item({ r, lead, onDone }: { r: any; lead: boolean; onDone: () => void }) {
  const run = useAction();
  const [edit, setEdit] = useState(false);
  const [status, setStatus] = useState(r.status);
  const [reply, setReply] = useState(r.reply || '');
  const save = () => run(() => api(`/feedback/${r.id}`, { method: 'PUT', body: { status, reply } }), r.mine ? 'Avis mis à jour' : 'Enregistré, la personne est prévenue', () => { setEdit(false); onDone(); });
  return (
    <li className="card fb-item">
      <div className="fb-top"><b>{KINDS.find((k) => k[0] === r.kind)?.[1]}</b><span>{r.page || 'CRM en général'}{r.rating ? ` · ${EASE[r.rating]} (${r.rating}/5)` : ''}</span><Badge map={STATUS} value={r.status} /></div>
      <p>{r.body}</p>
      <small>{lead && `${r.user_name || 'Ancien membre'}${r.user_role ? `, ${ROLE_LABELS[r.user_role]}` : ''} · `}{fmtDate(r.created_at, true)}</small>
      {r.reply && !edit && <div className="fb-reply"><b>Réponse{r.replied_name ? ` de ${r.replied_name}` : ''}</b><p>{r.reply}</p></div>}
      {lead && !edit && <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setStatus(r.status === 'nouveau' ? 'en_cours' : r.status); setReply(r.reply || ''); setEdit(true); }}>{r.reply ? 'Modifier la suite' : 'Répondre'}</button>}
      {edit && <div className="fb-edit">
        <label className="field"><span>Suite donnée</span><select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>{Object.entries(STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="field"><span>Réponse (facultative)</span><textarea className="textarea" rows={3} maxLength={1000} value={reply} onChange={(e) => setReply(e.target.value)} /></label>
        <div><button type="button" className="btn btn-ghost btn-sm" onClick={() => setEdit(false)}>Annuler</button><button type="button" className="btn btn-primary btn-sm" onClick={save}>Enregistrer</button></div>
      </div>}
    </li>
  );
}

export default function Avis() {
  const { data, reload } = useData<any>('/feedback');
  const [tab, setTab] = useState('ouverts');
  const [kind, setKind] = useState('');
  const [who, setWho] = useState('');
  const [form, setForm] = useState(false);
  if (!data) return <PageHead title="Avis sur le CRM" />;
  const { lead, rows } = data;
  const isOpen = (r: any) => ['nouveau', 'en_cours'].includes(r.status);
  const people = [...new Set<string>(rows.map((r: any) => r.user_name).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  const base = rows.filter((r: any) => (!kind || r.kind === kind) && (!who || r.user_name === who));
  const shown = !lead || tab === 'tous' ? base : base.filter((r: any) => isOpen(r) === (tab === 'ouverts'));
  const rated = rows.filter((r: any) => r.rating);
  const pages = Object.entries(rows.filter((r: any) => r.kind === 'probleme' || r.kind === 'difficulte').reduce((o: any, r: any) => { const p = r.page || 'CRM en général'; o[p] = (o[p] || 0) + 1; return o; }, {})).sort((a: any, b: any) => b[1] - a[1]) as [string, number][];
  return (
    <>
      <PageHead title="Avis sur le CRM" sub={lead ? 'Ce que l’équipe communication pense du CRM au quotidien. La personne est prévenue quand vous répondez.' : 'Dites ce qui marche, ce qui bloque et ce qui vous aiderait. Vous recevez une notification à chaque réponse.'}
        actions={lead ? <button type="button" className="btn btn-ghost" aria-expanded={form} onClick={() => setForm(!form)}>{form ? 'Fermer' : 'Donner mon avis'}</button> : undefined} />
      {(!lead || form) && <NewFeedback onDone={() => { setForm(false); reload(); }} />}
      {lead && rows.length > 0 && <div className="kpis">
        <Kpi label="À traiter" value={rows.filter((r: any) => r.status === 'nouveau').length} hint={`${rows.filter((r: any) => r.status === 'en_cours').length} en cours`} />
        <Kpi label="Facilité d’utilisation" value={rated.length ? `${(rated.reduce((s: number, r: any) => s + r.rating, 0) / rated.length).toFixed(1).replace('.', ',')} / 5` : '—'} hint={`${rated.length} note${rated.length > 1 ? 's' : ''}`} />
        <Kpi label="Page qui bloque le plus" value={<span style={{ fontSize: 18 }}>{pages[0]?.[0] || '—'}</span>} hint={pages[0] ? `${pages[0][1]} signalement${pages[0][1] > 1 ? 's' : ''}` : null} />
      </div>}
      {lead ? <>
        <Tabs value={tab} onChange={setTab} items={[['ouverts', 'À traiter', base.filter(isOpen).length], ['clos', 'Terminés', base.filter((r: any) => !isOpen(r)).length], ['tous', 'Tous', base.length]]} />
        <div className="filters">
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type d’avis"><option value="">Tous les types</option>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <select className="select" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Personne"><option value="">Toute l’équipe</option>{people.map((p) => <option key={p}>{p}</option>)}</select>
        </div>
      </> : <h2 style={{ margin: '26px 0 12px', fontSize: 18 }}>Mes avis</h2>}
      {shown.length === 0 ? <Empty>{lead ? 'Aucun avis ici.' : 'Vous n’avez pas encore donné d’avis.'}</Empty>
        : <ul className="fb-list">{shown.map((r: any) => <Item key={r.id} r={r} lead={lead} onDone={reload} />)}</ul>}
    </>
  );
}
