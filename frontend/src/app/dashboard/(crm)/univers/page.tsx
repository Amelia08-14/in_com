'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from 'react';
import { Badge, PageHead, useData, Empty } from '@/components/ui';
import ProspectDrawer from '@/components/ProspectDrawer';
import { qs, fmtDate } from '@/lib/api';
import { useMe } from '@/lib/me';
import { PROSPECT_LABEL, SOURCE_LABEL } from '@/lib/labels';
import NewClient, { NEW_CLIENT_ROLES } from '@/components/NewClient';

export default function Univers() {
  const me = useMe();
  const [f, setF] = useState({ search: '', label: '', sector_id: '', source: '' });
  // Filtre « Clients » : classés par numéro de contrat, le dernier signé en premier
  const { data: rows, loading, reload } = useData<any[]>(`/prospects${qs({ ...f, sort: f.label === 'client' ? 'contract' : '' })}`, [f]);
  const { data: contracts } = useData<any>('/contracts/last');
  const { data: sectors } = useData<any[]>('/sectors');
  const [open, setOpen] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });

  return (
    <>
      <PageHead
        title="Univers"
        sub={me.role === 'commercial_terrain' ? 'Les prospects de vos secteurs, les fiches sans secteur et celles que vous avez déjà visitées, avec tout leur historique.' : 'Tous les prospects et clients, tous secteurs confondus.'}
        actions={NEW_CLIENT_ROLES.includes(me.role) ? <button className="btn btn-primary" onClick={() => setAdding(true)}>+ Nouveau client</button> : undefined}
      />
      {adding && <NewClient onClose={() => setAdding(false)} onDone={(id) => { reload(); if (id) setOpen(id); }} />}
      {contracts && (
        <div className="contract-strip">
          <div className="next">N° {contracts.next}<small>prochain numéro de contrat</small></div>
          <div style={{ flex: '1 1 260px' }}>
            {contracts.last ? <>Dernier contrat signé : <b>N° {contracts.last.contract_no}</b> · {contracts.last.client_name}, le {fmtDate(contracts.last.created_at)}{contracts.last.signed_by_name ? ` par ${contracts.last.signed_by_name}` : ''}.</> : 'Aucun contrat numéroté pour l’instant.'}
            <span className="sub" style={{ display: 'block', color: 'var(--muted)', fontSize: 13 }}>Écrivez ce numéro sur le contrat papier : le CRM le reprend tout seul quand vous déclarez la signature.</span>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={() => setF({ ...f, label: 'client' })}>Voir les clients par contrat</button>
        </div>
      )}
      <div className="filters">
        <input className="input" placeholder="Rechercher un nom, téléphone, spécialité…" value={f.search} onChange={set('search')} style={{ minWidth: 280 }} />
        <select className="select" value={f.label} onChange={set('label')}>
          <option value="">Tous les labels</option>
          {Object.entries(PROSPECT_LABEL).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select className="select" value={f.sector_id} onChange={set('sector_id')}>
          <option value="">Tous les secteurs</option>
          {sectors?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <select className="select" value={f.source} onChange={set('source')}>
          <option value="">Toutes les sources</option>
          <option value="hors_commerciaux">Hors commerciaux (site, recommandation…)</option>
          {Object.entries(SOURCE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <span style={{ color: 'var(--muted)', fontSize: 13 }}>{rows?.length ?? 0} fiches</span>
      </div>
      {!loading && rows?.length === 0 ? <Empty>Aucune fiche ne correspond.</Empty> : (
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Prospect</th><th>Contrat</th><th>Label</th><th>Secteur</th><th>Source</th><th>Visites</th><th>Relances</th><th>Deals</th><th>Dernier contact</th></tr></thead>
            <tbody>
              {rows?.map((p) => (
                <tr key={p.id} className="click" onClick={() => setOpen(p.id)}>
                  <td><b>{p.name}</b><span className="sub">{p.specialty} · {p.phone}</span></td>
                  <td>{p.contract_no ? <b>N° {p.contract_no}</b> : '—'}</td>
                  <td><Badge map={PROSPECT_LABEL} value={p.label} /></td>
                  <td>{p.sector || '—'}</td>
                  <td>{SOURCE_LABEL[p.source]}{p.source_detail && <span className="sub">{p.source_detail}</span>}</td>
                  <td>{p.visits}</td><td>{p.relances}</td><td>{p.deals_count}</td>
                  <td>{fmtDate(p.last_contact)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <ProspectDrawer id={open} onClose={() => setOpen(null)} onChanged={reload} />}
    </>
  );
}
