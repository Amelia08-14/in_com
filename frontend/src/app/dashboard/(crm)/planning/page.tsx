'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Agenda & bilan : tâches, rendez-vous et échéances de paiement au même endroit,
// avec ce qui était prévu, ce qui a été réalisé et ce qui est en retard (état des lieux par période et par personne).
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Badge, Empty, PageHead, useData } from '@/components/ui';
import { fmtDA, qs } from '@/lib/api';
import { useMe } from '@/lib/me';
import { ROLE_LABELS } from '@/lib/labels';

const pad = (n: number) => String(n).padStart(2, '0');
const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function range(kind: string): [string, string] {
  const t = new Date();
  if (kind === 'jour') return [day(t), day(t)];
  if (kind === 'hier') { t.setDate(t.getDate() - 1); return [day(t), day(t)]; }
  if (kind === 'semaine') {
    // Semaine de travail : du dimanche au samedi
    const s = new Date(t); s.setDate(t.getDate() - t.getDay());
    const e = new Date(s); e.setDate(s.getDate() + 6);
    return [day(s), day(e)];
  }
  if (kind === 'mois') return [day(new Date(t.getFullYear(), t.getMonth(), 1)), day(new Date(t.getFullYear(), t.getMonth() + 1, 0))];
  if (kind === 'mois_dernier') return [day(new Date(t.getFullYear(), t.getMonth() - 1, 1)), day(new Date(t.getFullYear(), t.getMonth(), 0))];
  return [day(t), day(t)];
}
const PERIODS: [string, string][] = [['jour', 'Aujourd’hui'], ['hier', 'Hier'], ['semaine', 'Cette semaine'], ['mois', 'Ce mois'], ['mois_dernier', 'Mois dernier']];
const KIND: Record<string, [string, string]> = { tache: ['Tâche', 'T'], rdv: ['Rendez-vous', 'R'], echeance: ['Échéance', '€'] };
const STATUS: Record<string, [string, string]> = { realise: ['Réalisé', 'ok'], prevu: ['Prévu', 'neutral'], en_retard: ['En retard', 'danger'] };
const fmtDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, (c) => c.toUpperCase());
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

function SumCard({ title, s, unit, money }: { title: string; s: any; unit: string; money?: boolean }) {
  return (
    <div className="plan-sum">
      <span>{title}</span>
      <b>{s.realise}<small> / {s.total} {unit}</small></b>
      <div className="progress"><div style={{ width: `${pct(s.realise, s.total)}%`, background: s.en_retard ? 'var(--orange)' : 'var(--ok)' }} /></div>
      <small>{s.total ? `${pct(s.realise, s.total)} % réalisé` : 'Rien de prévu'}{s.en_retard ? ` · ${s.en_retard} en retard` : ''}{s.prevu ? ` · ${s.prevu} à venir` : ''}</small>
      {money && s.total > 0 && <small>{fmtDA(s.paid)} encaissés sur {fmtDA(s.amount)}</small>}
    </div>
  );
}

export default function Planning() {
  const me = useMe();
  const [period, setPeriod] = useState('semaine');
  const [custom, setCustom] = useState<[string, string] | null>(null);
  const [from, to] = custom || range(period);
  const [person, setPerson] = useState('');
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState('');
  const { data, loading, error } = useData<any>(`/planning${qs({ from, to, user_id: person })}`, [from, to, person]);
  const { data: staff } = useData<any[]>(data?.manager ? '/team' : null, [data?.manager]);

  const items = useMemo(() => (data?.items || []).filter((i: any) => (!kind || i.kind === kind) && (!status || i.status === status)), [data, kind, status]);
  const byDay = useMemo(() => {
    const m: Record<string, any[]> = {};
    for (const i of items) (m[i.date] ||= []).push(i);
    return Object.entries(m);
  }, [items]);

  return (
    <>
      <PageHead title="Agenda & bilan"
        sub={data?.manager ? 'Tout ce qui est prévu pour l’équipe : tâches, rendez-vous et échéances de paiement, avec ce qui a été réalisé.' : 'Vos tâches, rendez-vous et échéances, avec ce qui a été réalisé.'}
        actions={<button className="btn btn-ghost" onClick={() => window.print()}>Imprimer le bilan</button>} />

      <div className="plan-tools">
        <div className="tabs" role="tablist" aria-label="Période">
          {PERIODS.map(([k, l]) => <button key={k} className={!custom && period === k ? 'on' : ''} onClick={() => { setCustom(null); setPeriod(k); }}>{l}</button>)}
        </div>
        <div className="filters">
          <label className="field"><span>Du</span><input className="input" type="date" value={from} onChange={(e) => setCustom([e.target.value, to < e.target.value ? e.target.value : to])} /></label>
          <label className="field"><span>Au</span><input className="input" type="date" value={to} min={from} onChange={(e) => setCustom([from, e.target.value])} /></label>
          {data?.manager && (
            <label className="field"><span>Personne</span>
              <select className="select" value={person} onChange={(e) => setPerson(e.target.value)}>
                <option value="">Toute l’équipe</option>
                {staff?.map((u) => <option key={u.id} value={u.id}>{u.name} · {ROLE_LABELS[u.role] || u.role}</option>)}
              </select>
            </label>
          )}
        </div>
      </div>

      {error && <p className="form-err">{error}</p>}
      {loading && !data ? <div className="dash-skeleton" style={{ height: 300 }} /> : data && (
        <>
          <div className="plan-sums">
            {data.summary.tache.total > 0 || !data.summary.rdv.total ? <SumCard title="Tâches rendues" s={data.summary.tache} unit="tâches" /> : null}
            {data.summary.rdv.total > 0 && <SumCard title="Rendez-vous tenus" s={data.summary.rdv} unit="RDV" />}
            {data.summary.echeance.total > 0 && <SumCard title="Échéances payées" s={data.summary.echeance} unit="échéances" money />}
          </div>

          {data.manager && data.people.length > 0 && (
            <div className="card">
              <h2>Bilan par personne</h2>
              <div className="table-wrap"><table className="t">
                <thead><tr><th>Personne</th><th>Tâches rendues</th><th>En retard</th><th>RDV tenus</th><th>Appels et visites</th><th>Signatures</th></tr></thead>
                <tbody>{data.people.map((p: any) => (
                  <tr key={p.id} className="click" onClick={() => setPerson(String(p.id))}>
                    <td><b>{p.name}</b></td>
                    <td>{p.tache.total ? `${p.tache.realise} / ${p.tache.total}` : '—'}</td>
                    <td>{p.tache.en_retard + p.rdv.en_retard ? <span className="badge danger">{p.tache.en_retard + p.rdv.en_retard}</span> : '—'}</td>
                    <td>{p.rdv.total ? `${p.rdv.realise} / ${p.rdv.total}` : '—'}</td>
                    <td>{p.reports ?? '—'}</td>
                    <td>{p.signed || '—'}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            </div>
          )}

          <div className="plan-filters">
            <div className="chips" role="group" aria-label="Type">
              {[['', 'Tout'], ['tache', 'Tâches'], ['rdv', 'Rendez-vous'], ['echeance', 'Échéances']].map(([k, l]) => (
                <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{l}</button>
              ))}
            </div>
            <div className="chips" role="group" aria-label="État">
              {[['', 'Tous'], ['en_retard', 'En retard'], ['prevu', 'Prévu'], ['realise', 'Réalisé']].map(([k, l]) => (
                <button key={k} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>{l}</button>
              ))}
            </div>
          </div>

          {byDay.length === 0 ? <Empty>Rien sur cette période.</Empty> : byDay.map(([d, list]) => (
            <section key={d} className="plan-day">
              <h3>{fmtDay(d)}{d === data.today && <span className="badge accent">Aujourd’hui</span>}<small>{list.filter((i) => i.status === 'realise').length} / {list.length} réalisés</small></h3>
              <ul>
                {list.map((i: any) => (
                  <li key={`${i.kind}-${i.id}-${i.title}`} className={`plan-item s-${i.status}`}>
                    <span className={`plan-ico k-${i.kind}`} aria-hidden="true">{KIND[i.kind][1]}</span>
                    <Link href={i.link} className="plan-main">
                      <b>{i.time ? `${i.time} · ` : ''}{i.title}</b>
                      <small>{KIND[i.kind][0]} · {i.client}{i.who ? ` · ${i.who}` : ''}{i.kind === 'echeance' ? ` · ${fmtDA(i.amount)}${i.rest && i.rest < i.amount ? ` (reste ${fmtDA(i.rest)})` : ''}` : ''}</small>
                    </Link>
                    <Badge map={STATUS} value={i.status} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {me.role !== 'admin' && !data.manager && <p className="muted-line">Une tâche est « réalisée » dès qu’elle est rendue (envoyée en validation) ; un rendez-vous dès que son issue est donnée ; une échéance dès qu’elle est payée.</p>}
        </>
      )}
    </>
  );
}
