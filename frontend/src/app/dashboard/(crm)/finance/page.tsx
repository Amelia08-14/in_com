'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Finance : ce que chaque client doit, ce qu'il a versé et comment ; commissions du personnel affecté ; factures et décharges.
import { useEffect, useState } from 'react';
import { Empty, Kpi, Modal, PageHead, Tabs, useAction, useData, useToast } from '@/components/ui';
import { DocRow, DocsTab, InvoiceModal, ReceiptModal, download, exportDocs } from '@/components/FinanceDocs';
import { api, fmtDA, qs } from '@/lib/api';

const STATE: Record<string, string> = { a_jour: 'ok', solde: 'ok', en_retard: 'danger', a_payer: 'warn', non_demarre: 'warn', annule: 'neutral' };
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const monthLabel = (m: string) => new Date(`${m}-01T12:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
const fmtDate = (d: string) => String(d).slice(0, 10).split('-').reverse().join('/'); // toujours avec l'année
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const total = (rows: any[], k: string) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
const pct = (n: number) => `${String(n).replace('.', ',')} %`;
const comLabel = (c: any) => (c.kind === 'pourcentage' ? `${pct(c.value)} dès ${monthLabel(c.month)}` : `${fmtDA(c.value)} · ${monthLabel(c.month)}`);

// Choix du mois en liste : le sélecteur de mois du navigateur n'existe pas partout (Safari, Firefox)
function MonthSelect({ value, onChange, ahead = 0, label }: { value: string; onChange: (m: string) => void; ahead?: number; label?: string }) {
  const now = new Date();
  const months = Array.from({ length: 36 + ahead }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() + ahead - i, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
  return <select className="select" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>{!value && <option value="">Depuis le début</option>}{months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</select>;
}

// Une personne affectée au client : ses commissions, et de quoi en ajouter une
function Member({ m, prospectId, onDone }: { m: any; prospectId: number; onDone: () => void }) {
  const run = useAction();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ kind: 'pourcentage', value: '', month: thisMonth() });
  return (
    <div className="fin-member">
      <div className="fin-member-head">
        <div><b>{m.name}</b>{!m.active && <span className="badge neutral">Compte désactivé</span>}<span className="sub">{m.roles.join(', ')}</span></div>
        <div className="fin-amount"><b>{fmtDA(m.total)}</b><span className="sub">depuis le début</span></div>
      </div>
      {m.commissions.map((c: any) => (
        <div key={c.id} className="fin-com"><span>{comLabel(c)}</span>
          <button className="btn btn-ghost btn-xs" onClick={() => confirm(`Supprimer la commission de ${m.name} (${comLabel(c)}) ?`) && run(() => api(`/finance/commissions/${c.id}`, { method: 'DELETE' }), 'Commission supprimée', onDone)}>Supprimer</button>
        </div>
      ))}
      {!open ? <div><button className="btn btn-dark btn-xs" onClick={() => setOpen(true)}>{m.commissions.length ? 'Ajouter ou changer' : 'Mettre une commission'}</button></div> : (
        <div className="fin-form">
          <label className="field"><span>Commission</span>
            <select className="select" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="pourcentage">% des paiements du client</option><option value="fixe">Montant fixe</option></select></label>
          <label className="field"><span>{f.kind === 'pourcentage' ? 'Taux (%)' : 'Montant (DA)'}</span>
            <input className="input" inputMode="decimal" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} placeholder={f.kind === 'pourcentage' ? '10' : '5000'} /></label>
          <label className="field"><span>{f.kind === 'pourcentage' ? 'À partir de' : 'Pour le mois de'}</span>
            <MonthSelect value={f.month} onChange={(m) => setF({ ...f, month: m })} ahead={3} /></label>
          <p className="sub">{f.kind === 'pourcentage' ? 'Le taux s’applique aux paiements reçus à partir de ce mois. Pour l’arrêter plus tard, ajoutez 0 % à partir du mois voulu.' : 'Compté une seule fois, pour ce mois.'}</p>
          <div className="fin-form-actions"><button className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>Annuler</button>
            <button className="btn btn-primary btn-sm" onClick={() => run(() => api('/finance/commissions', { method: 'POST', body: { ...f, prospect_id: prospectId, user_id: m.user_id } }), 'Commission enregistrée', () => { setOpen(false); setF({ ...f, value: '' }); onDone(); })}>Enregistrer</button></div>
        </div>
      )}
    </div>
  );
}

function ClientModal({ c, onClose, onDone }: { c: any; onClose: () => void; onDone: () => void }) {
  const [make, setMake] = useState<any>(null); // 'facture', ou le paiement dont on fait la décharge
  if (make === 'facture') return <InvoiceModal client={c} onClose={() => setMake(null)} onDone={onDone} />;
  if (make) return <ReceiptModal client={c} payment={make} onClose={() => setMake(null)} onDone={onDone} />;
  return (
    <Modal wide title={c.name} onClose={onClose} footer={<button className="btn btn-ghost" onClick={onClose}>Fermer</button>}>
      <div className="fin-sum">
        <div><span>Total</span><b>{fmtDA(c.total)}</b></div>
        <div><span>Versé</span><b>{fmtDA(c.paid)}</b></div>
        <div className={c.rest ? 'due' : ''}><span>Reste dû par le client</span><b>{fmtDA(c.rest)}</b>{c.late > 0 && <small>dont {fmtDA(c.late)} en retard</small>}</div>
        {c.over > 0 && <div><span>Trop versé, à lui rendre ou à déduire</span><b>{fmtDA(c.over)}</b></div>}
      </div>
      <section className="fin-sec"><h2>Contrats</h2>
        {c.contracts.map((d: any) => (
          <div key={d.id} className="fin-line">
            <div><b>{d.contract_no ? `N° ${d.contract_no} · ` : ''}{d.offer || d.title}</b> <span className={`badge ${STATE[d.state] || 'neutral'}`}>{d.state_label}</span>
              <span className="sub">{[d.months && `${d.months} mois`, d.mode && `paiement ${d.mode.toLowerCase()}`, d.plan].filter(Boolean).join(' · ')}</span>
              {d.next && <span className="sub">Prochaine échéance : {fmtDA(d.next.amount)} le {fmtDate(d.next.due_date)}</span>}</div>
            <div className="fin-amount"><b>{fmtDA(d.paid)}</b><span className="sub">versés sur {fmtDA(d.total)}</span></div>
          </div>
        ))}
        {c.extras.map((o: any) => <div key={`o${o.id}`} className="fin-line"><div><b>Extra : {o.label}</b> <span className={`badge ${o.paid ? 'ok' : 'warn'}`}>{o.paid ? 'Payé' : 'À payer'}</span></div><div className="fin-amount"><b>{fmtDA(o.price)}</b></div></div>)}
      </section>
      <section className="fin-sec"><h2>Paiements reçus</h2>
        {!c.payments.length && <p className="muted-line">Aucun paiement reçu pour l’instant.</p>}
        {c.payments.map((x: any) => (
          <div key={x.key} className="fin-line"><div><b>{fmtDate(x.date)}</b><span className="sub">{[x.label, x.contract_no && `contrat N° ${x.contract_no}`, x.by_name && `enregistré par ${x.by_name}`].filter(Boolean).join(' · ')}</span></div>
            <div className="fin-amount"><b>{fmtDA(x.amount)}</b><span className="sub">{x.mode || 'mode non précisé'}</span>
              {x.receipt ? <span className="sub">Décharge {x.receipt.number}</span> : x.mode !== 'Virement' && x.amount > 0 && <button className="btn btn-ghost btn-xs" onClick={() => setMake(x)}>Faire la décharge</button>}</div></div>
        ))}
      </section>
      <section className="fin-sec"><div className="fin-member-head"><h2>Factures et décharges</h2><button className="btn btn-primary btn-sm" onClick={() => setMake('facture')}>Nouvelle facture</button></div>
        {!c.docs.length && <p className="muted-line">Aucun document pour l’instant. La décharge se fait depuis un paiement reçu en espèces, juste au-dessus.</p>}
        {c.docs.map((d: any) => <DocRow key={d.id} d={d} onDone={onDone} />)}
      </section>
      <section className="fin-sec"><h2>Personnel affecté et commissions</h2>
        {!c.team.length && <p className="muted-line">Personne n’est encore affecté à ce client. L’équipe est attribuée au premier paiement.</p>}
        {c.team.map((m: any) => <Member key={m.user_id} m={m} prospectId={c.id} onDone={onDone} />)}
      </section>
    </Modal>
  );
}

function Clients() {
  const { data, error, reload } = useData<any[]>('/finance/clients');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('tous');
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => { if (new URLSearchParams(window.location.search).get('filtre') === 'retard') setFilter('retard'); }, []);
  if (error) return <Empty>{error}</Empty>;
  if (!data) return null;
  const found = data.filter((c) => plain([c.name, c.contact_name, c.phone, ...c.contracts.map((d: any) => `n°${d.contract_no || ''}`)].join(' ')).includes(plain(search.trim())));
  const rows = found.filter((c) => (filter === 'retard' ? c.late > 0 : filter === 'du' ? c.rest > 0 : filter === 'solde' ? c.rest === 0 : true));
  const current = data.find((c) => c.id === open);
  return (
    <>
      <div className="filters">
        <input className="input dossier-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Rechercher un client" placeholder="Rechercher : client, téléphone, n° de contrat…" />
        <select className="select" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Situation">
          <option value="tous">Tous les clients</option><option value="du">Il reste à payer</option><option value="retard">En retard</option><option value="solde">Tout est payé</option></select>
      </div>
      <div className="kpis">
        <Kpi label="Total des contrats" value={fmtDA(total(rows, 'total'))} hint={`${rows.length} client${rows.length > 1 ? 's' : ''}`} />
        <Kpi label="Versé" value={fmtDA(total(rows, 'paid'))} />
        <Kpi label="Reste dû par les clients" value={fmtDA(total(rows, 'rest'))} tone="accent" />
        <Kpi label="Dont en retard" value={fmtDA(total(rows, 'late'))} tone={total(rows, 'late') ? 'warn' : null} />
      </div>
      {!rows.length ? <Empty>Aucun client ne correspond.</Empty> : (
        <div className="table-wrap"><table className="t fin-table">
          <thead><tr><th>Client</th><th className="num">Total</th><th className="num">Versé</th><th className="num">Reste dû</th><th>Mode de paiement</th><th>Personnel affecté</th></tr></thead>
          <tbody>{rows.map((c) => (
            <tr key={c.id} className="click" onClick={() => setOpen(c.id)}>
              <td data-l="Client"><button type="button" className="fin-open">{c.name}</button>{c.suspended && <span className="badge danger">Suspendu</span>}<span className="sub">{c.contracts.map((d: any) => (d.contract_no ? `N° ${d.contract_no}` : d.offer || 'Contrat')).join(', ')}</span></td>
              <td data-l="Total" className="num">{fmtDA(c.total)}</td>
              <td data-l="Versé" className="num">{fmtDA(c.paid)}{c.over > 0 && <span className="sub">{fmtDA(c.over)} de trop</span>}</td>
              <td data-l="Reste dû" className="num"><b>{fmtDA(c.rest)}</b>{c.late > 0 && <span className="sub" style={{ color: 'var(--danger)' }}>{fmtDA(c.late)} en retard</span>}</td>
              <td data-l="Mode de paiement">{c.modes.join(', ') || '—'}{c.mode_planned && c.modes.length > 0 && ' (prévu)'}<span className="sub">{c.plans.join(', ')}</span></td>
              <td data-l="Personnel affecté">{c.team.length ? c.team.map((m: any) => m.name).join(', ') : '—'}<span className="sub">{c.team.length > 0 && `${c.team.filter((m: any) => m.commissions.length).length} sur ${c.team.length} avec commission`}</span></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {current && <ClientModal c={current} onClose={() => setOpen(null)} onDone={reload} />}
    </>
  );
}

function Commissions({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  const { data, error } = useData<any[]>(`/finance/commissions${qs({ month })}`);
  const people = Object.values((data || []).reduce((o: any, r) => { (o[r.user_id] ||= { id: r.user_id, name: r.name, rows: [] }).rows.push(r); return o; }, {})).sort((a: any, b: any) => a.name.localeCompare(b.name)) as any[];
  return (
    <>
      <div className="filters">
        <MonthSelect value={month} onChange={setMonth} label="Mois" />
        <button className={`btn btn-sm ${month ? 'btn-ghost' : 'btn-dark'}`} onClick={() => setMonth(month ? '' : thisMonth())}>{month ? 'Voir depuis le début' : 'Revenir au mois en cours'}</button>
      </div>
      {error ? <Empty>{error}</Empty> : !data ? null : !people.length ? <Empty>Aucune commission {month ? `en ${monthLabel(month)}` : 'enregistrée'}. Ouvrez un client dans l’onglet « Clients » pour en mettre une.</Empty> : (
        <>
          <div className="kpis"><Kpi label={month ? `Commissions · ${monthLabel(month)}` : 'Commissions depuis le début'} value={fmtDA(total(data, 'total'))} hint={`${people.length} personne${people.length > 1 ? 's' : ''}`} tone="accent" /></div>
          {people.map((p) => (
            <div key={p.id} className="card">
              <div className="fin-member-head"><h2>{p.name}</h2><b className="fin-big">{fmtDA(total(p.rows, 'total'))}</b></div>
              {p.rows.map((r: any) => (
                <div key={r.prospect_id} className="fin-line"><div><b>{r.client}</b><span className="sub">{[r.percent > 0 && `${r.rates.map(pct).join(' puis ')} de ${fmtDA(r.base)} versés`, r.fixed > 0 && `montant fixe ${fmtDA(r.fixed)}`].filter(Boolean).join(' + ') || 'Aucun paiement concerné pour l’instant'}</span></div>
                  <div className="fin-amount"><b>{fmtDA(r.total)}</b></div></div>
              ))}
            </div>
          ))}
        </>
      )}
    </>
  );
}

export default function Finance() {
  const toast = useToast();
  const [tab, setTab] = useState('clients');
  const [month, setMonth] = useState(thisMonth());
  const [kind, setKind] = useState('');
  useEffect(() => { const t = new URLSearchParams(window.location.search).get('onglet'); if (t === 'commissions' || t === 'documents') setTab(t); }, []);
  const exporter = () => (tab === 'documents' ? exportDocs(kind) : tab === 'clients' ? download('/finance/export/clients', `finance-clients-${thisMonth()}.csv`) : download(`/finance/export/commissions${qs({ month })}`, `commissions-${month || 'total'}.csv`)).catch((e) => toast(e.message, true));
  return (
    <>
      <PageHead title="Finance" sub={tab === 'clients' ? 'Ce que chaque client doit, ce qu’il a versé et comment. Cliquez sur un client pour voir ses paiements, faire une facture ou une décharge et mettre les commissions.' : tab === 'documents' ? 'Tous les documents créés, avec leur PDF. Un document ne se modifie pas : en cas d’erreur, annulez-le et refaites-le.' : 'Ce que gagne chaque personne, client par client. Les pourcentages sont calculés sur l’argent réellement versé.'}
        actions={<button className="btn btn-primary" onClick={exporter}>Exporter (Excel)</button>} />
      <Tabs value={tab} onChange={setTab} items={[['clients', 'Clients'], ['documents', 'Factures et décharges'], ['commissions', 'Commissions']]} />
      {tab === 'clients' ? <Clients /> : tab === 'documents' ? <DocsTab kind={kind} setKind={setKind} /> : <Commissions month={month} setMonth={setMonth} />}
    </>
  );
}
