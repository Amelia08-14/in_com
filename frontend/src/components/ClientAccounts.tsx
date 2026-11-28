'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Accès des clients signés avant la création automatique : tous d'un coup pour ceux dont l'e-mail est connu,
// un par un (e-mail saisi ici) pour les autres. Les mots de passe temporaires s'affichent une seule fois.
import { useState } from 'react';
import { Modal, useData, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { accessMessage } from '@/components/ClientAccess';

function ResultRow({ r }: { r: any }) {
  const toast = useToast();
  const msg = r.password ? accessMessage(r.email, r.password) : '';
  const phone = String(r.phone || '').replace(/\D/g, '').replace(/^0/, '213');
  return (
    <tr>
      <td><b>{r.name}</b><span className="sub">{r.email || '—'}</span></td>
      <td>{r.password ? <code className="pw-code">{r.password}</code>
        : <span className="sub">{{ exists: 'avait déjà un accès', linked: 'compte existant rattaché', no_email: 'e-mail manquant' }[r.status as string] || r.error || r.status}</span>}</td>
      <td className="row-actions">
        {r.password && <>
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => navigator.clipboard?.writeText(msg).then(() => toast('Message copié'), () => toast('Copie impossible', true))}>Copier</button>
          <a className="btn btn-ghost btn-xs" href={`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noreferrer">WhatsApp</a>
          {r.emailed && <span className="badge ok">E-mail envoyé</span>}
        </>}
      </td>
    </tr>
  );
}

export default function ClientAccounts({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const { data, reload } = useData<any>('/clients/accounts');
  const [results, setResults] = useState<any[]>([]);
  const [emails, setEmails] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const send = async (items?: any[]) => {
    setBusy(true);
    try {
      const r = await api<any[]>('/clients/accounts', { body: items ? { items } : {} });
      setResults((prev) => [...r, ...prev]);
      const made = r.filter((x) => x.password).length;
      toast(made ? `${made} accès créé${made > 1 ? 's' : ''}` : 'Aucun accès créé');
      reload();
    } catch (e: any) { toast(e.message, true); }
    setBusy(false);
  };

  return (
    <Modal wide title="Accès des clients à leur espace" onClose={onClose}>
      {!data ? <p>Chargement…</p> : <>
        <p className="progress-line" style={{ margin: 0 }}>
          {data.total} clients signés · <b>{data.with_account}</b> ont déjà leur accès · <b>{data.ready.length}</b> prêts (e-mail connu) · <b>{data.no_email.length}</b> sans e-mail.
          Chaque client reçoit un mot de passe temporaire, à changer à sa première connexion.
        </p>

        {data.ready.length > 0 && (
          <div className="access-card">
            <div className="files-head">
              <div><h3>Prêts à recevoir leur accès</h3><p>{data.ready.map((c: any) => c.name).join(', ')}</p></div>
              <button type="button" className="btn btn-primary btn-sm" disabled={busy}
                onClick={() => confirm(`Créer l’accès de ${data.ready.length} client${data.ready.length > 1 ? 's' : ''} ? Les mots de passe s’afficheront une seule fois.`) && send()}>
                Créer les {data.ready.length} accès
              </button>
            </div>
          </div>
        )}

        {results.length > 0 && (
          <div className="card">
            <h2>Accès créés</h2>
            <p className="access-sub" style={{ margin: '-6px 0 10px' }}>Transmettez-les maintenant (copie ou WhatsApp) : ces mots de passe ne s’afficheront plus. Sans e-mail configuré sur le serveur, rien n’est parti par e-mail.</p>
            <div className="table-wrap"><table className="t"><tbody>{results.map((r, i) => <ResultRow key={`${r.id}-${i}`} r={r} />)}</tbody></table></div>
          </div>
        )}

        {data.no_email.length > 0 && (
          <div className="access-card">
            <div className="files-head"><div><h3>Sans e-mail ({data.no_email.length})</h3><p>Saisissez l’e-mail du client pour lui créer son accès.</p></div></div>
            <div className="table-wrap"><table className="t"><tbody>
              {data.no_email.map((c: any) => (
                <tr key={c.id}>
                  <td><b>{c.name}</b><span className="sub">{c.phone || 'sans téléphone'}</span></td>
                  <td style={{ minWidth: 220 }}><input className="input" type="email" placeholder="e-mail du client" value={emails[c.id] || ''} onChange={(e) => setEmails({ ...emails, [c.id]: e.target.value })} /></td>
                  <td className="row-actions"><button type="button" className="btn btn-dark btn-xs" disabled={busy || !emails[c.id]} onClick={() => send([{ id: c.id, email: emails[c.id] }])}>Créer l’accès</button></td>
                </tr>
              ))}
            </tbody></table></div>
          </div>
        )}
        {data.ready.length === 0 && data.no_email.length === 0 && <p className="access-note ok">Tous les clients signés ont leur accès.</p>}
      </>}
    </Modal>
  );
}
