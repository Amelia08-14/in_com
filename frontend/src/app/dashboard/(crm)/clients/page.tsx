'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from 'react';
import { Modal, PageHead, Progress, useAction, useData, Empty } from '@/components/ui';
import ClientFiles from '@/components/ClientFiles';
import { SuspendClient } from '@/components/Suspension';
import Link from 'next/link';
import ClientPriorities from '@/components/ClientPriorities';
import ClientAccounts from '@/components/ClientAccounts';
import { ROLE_LABELS } from '@/lib/labels';
import { api } from '@/lib/api';
import { useMe } from '@/lib/me';

export default function Clients() {
  const me = useMe();
  const run = useAction();
  const { data: rows, reload } = useData<any[]>('/tasks/quotas');
  const canAssign = ['responsable_technique', 'responsable_communication', 'admin'].includes(me.role);
  const [docs, setDocs] = useState<any>(null);
  const [suspend, setSuspend] = useState<any>(null);
  const [accounts, setAccounts] = useState(false);
  const [prio, setPrio] = useState(false);
  const canAccess = ['admin', 'responsable_communication', 'responsable_commercial'].includes(me.role);
  // Rôles lisibles dans la colonne Équipe (« graphiste » → « Graphiste »)
  const team = (t: string) => t.replace(/\(([a-z_]+)\)/g, (_, r) => `(${ROLE_LABELS[r] || r})`);
  const { data: gds } = useData<any[]>(canAssign ? '/users?role=graphiste' : null);

  return (
    <>
      <PageHead
        title={canAssign ? 'Clients & quotas' : 'Mes clients'}
        sub="Offre souscrite, quota mensuel de conceptions et de stories, réalisé et restant ce mois-ci."
        actions={<>{canAssign && <button className="btn btn-primary" onClick={() => setPrio(true)}>Priorités par personne</button>}{canAccess && <button className="btn btn-dark" onClick={() => setAccounts(true)}>Accès des clients à leur espace</button>}</>}
      />
      {rows?.length === 0 ? <Empty>Aucun client attribué.</Empty> : (
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Client</th><th>Formule</th><th style={{ minWidth: 180 }}>Conceptions</th><th style={{ minWidth: 180 }}>Stories</th><th>Équipe</th>{canAssign && <th>Graphiste</th>}</tr></thead>
            <tbody>
              {rows?.map((c) => (
                <tr key={c.id}>
                  <td><b>{c.name}</b>{c.suspended_at && <span className="badge danger" style={{ marginLeft: 6 }}>Suspendu</span>}{c.priority === 1 && <span className="badge accent" style={{ marginLeft: 6 }}>Prioritaire</span>}{!canAssign && c.priority === 3 && <span className="badge neutral" style={{ marginLeft: 6 }}>Priorité basse</span>}
                    {c.contract_no && <span className="sub">Contrat N° {c.contract_no}</span>}
                    <span className="sub"><button type="button" className="link-btn" onClick={() => setDocs(c)}>Charte, logos & documents{Number(c.files_count) ? ` (${c.files_count})` : ''}</button></span>
                    {c.suspended_at ? <span className="sub">{c.suspend_reason || 'Retard de paiement'}{canAssign && <> · <Link className="link-btn" href="/dashboard/dossiers?status=suspendu">Réactiver</Link></>}</span>
                      : canAssign && c.running > 0 && <span className="sub"><button type="button" className="link-btn danger-text" onClick={() => setSuspend(c)}>Suspendre le client</button></span>}</td>
                  <td>{c.offer || '—'}</td>
                  <td>{c.posts_month ? <><Progress value={c.posts_done / c.posts_month} /><span className="sub">{c.posts_done} / {c.posts_month} · reste {Math.max(0, c.posts_month - c.posts_done)}</span></> : '—'}</td>
                  <td>{c.stories_month ? <><Progress value={c.stories_done / c.stories_month} tone="var(--blue)" /><span className="sub">{c.stories_done} / {c.stories_month} · reste {Math.max(0, c.stories_month - c.stories_done)}</span></> : '—'}</td>
                  <td style={{ fontSize: 13, color: 'var(--muted)', maxWidth: 280 }}>{c.team ? team(c.team) : '—'}</td>
                  {canAssign && (
                    <td>
                      <select className="select" style={{ height: 32 }} defaultValue=""
                        onChange={(e) => e.target.value && run(() => api(`/tasks/clients/${c.id}/assign`, { body: { user_id: e.target.value, role: 'graphiste' } }), 'Graphiste attribué', reload)}>
                        <option value="">Attribuer…</option>{gds?.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                      </select>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {suspend && <SuspendClient client={suspend} onClose={() => setSuspend(null)} onDone={reload} />}
      {prio && <ClientPriorities onClose={() => setPrio(false)} />}
      {accounts && <ClientAccounts onClose={() => setAccounts(false)} />}
      {docs && (
        <Modal title={`Documents · ${docs.name}`} onClose={() => { setDocs(null); reload(); }} wide>
          <ClientFiles prospectId={docs.id} title="Charte, logos et documents" hint="Déposés dans le CRM par l’équipe ou par le client depuis son espace : ils s’ouvrent directement, sans demande d’accès." />
        </Modal>
      )}
    </>
  );
}
