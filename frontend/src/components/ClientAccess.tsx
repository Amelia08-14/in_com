'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Accès du client à son espace (/espace-client) : créé automatiquement à la signature.
// Le mot de passe temporaire s'affiche une seule fois, pour le transmettre au client (WhatsApp, SMS) ;
// il part aussi par e-mail quand l'envoi d'e-mails est configuré. Le client choisit son mot de passe à la 1re connexion.
import { useState } from 'react';
import { useToast } from '@/components/ui';
import { api, fmtDate } from '@/lib/api';

const site = () => (typeof window !== 'undefined' ? window.location.origin : '');

// Message prêt à envoyer au client
export const accessMessage = (email: string, password: string) =>
  `Bonjour, votre espace client IN COMMUNICATION est prêt : suivez vos projets, validez vos contenus et déposez vos logos.\n`
  + `Connexion : ${site()}/espace-client/connexion\nIdentifiant : ${email}\nMot de passe temporaire : ${password}\n`
  + 'Vous choisirez votre propre mot de passe à la première connexion.';

// Résultat d'une création d'accès : identifiants à transmettre
export function AccessResult({ r }: { r: any }) {
  const toast = useToast();
  if (!r) return null;
  if (r.status === 'exists' || r.status === 'linked') return <p className="access-note ok">Le client a déjà son accès à l’espace client ({r.email}).</p>;
  if (r.status === 'no_email') return <p className="access-note warn">Pas d’e-mail client : ajoutez-le dans le dossier pour lui créer son accès à l’espace client.</p>;
  if (r.status === 'error') return <p className="access-note warn">Accès client non créé : {r.error}</p>;
  if (!r.password) return null;
  const msg = accessMessage(r.email, r.password);
  const copy = () => navigator.clipboard?.writeText(msg).then(() => toast('Message copié : collez-le dans WhatsApp ou un SMS'), () => toast('Copie impossible', true));
  return (
    <div className="access-result">
      <b>{r.status === 'created' ? 'Accès client créé' : 'Nouvel accès temporaire'}</b>
      <p>Identifiant : <code>{r.email}</code><br />Mot de passe temporaire : <code className="pw-code">{r.password}</code></p>
      <p className="access-sub">{r.emailed ? 'Envoyé au client par e-mail. ' : 'L’e-mail n’est pas configuré : transmettez ces accès au client. '}Ce mot de passe ne s’affichera plus ; le client en choisit un nouveau à la première connexion.</p>
      <div className="row-actions" style={{ justifyContent: 'flex-start' }}>
        <button type="button" className="btn btn-dark btn-sm" onClick={copy}>Copier le message</button>
        <a className="btn btn-ghost btn-sm" href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noreferrer">Envoyer par WhatsApp</a>
      </div>
    </div>
  );
}

// Carte du dossier : état de l'accès, création ou nouveau mot de passe temporaire
export default function ClientAccess({ d, canManage, onDone }: { d: any; canManage: boolean; onDone: () => void }) {
  const toast = useToast();
  const acc = d.account;
  const [email, setEmail] = useState(acc?.email || d.client?.email || d.client?.account_email || '');
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [newEmail, setNewEmail] = useState(acc?.email || '');
  // E-mail corrigé (faute de frappe) : fiche + identifiant de connexion du client
  const saveEmail = async () => {
    setBusy(true);
    try {
      const r = await api(`/dossiers/${d.id}/client-email`, { method: 'PUT', body: { email: newEmail } });
      toast(r.account ? 'E-mail corrigé : c’est maintenant l’identifiant du client. Renvoyez-lui un accès temporaire.' : 'E-mail corrigé');
      setEditing(false); onDone();
    } catch (e: any) { toast(e.message, true); }
    setBusy(false);
  };
  const run = async (reset: boolean) => {
    if (reset && !confirm('Créer un nouveau mot de passe temporaire ? L’ancien ne fonctionnera plus.')) return;
    setBusy(true);
    try { const r = await api(`/dossiers/${d.id}/client-access`, { body: { email, reset } }); setResult(r); onDone(); } catch (e: any) { toast(e.message, true); }
    setBusy(false);
  };
  const state = !acc ? ['Pas encore d’accès', 'warn'] : acc.must_change_password ? [acc.last_login_at ? 'Mot de passe temporaire en cours' : 'Accès envoyé, jamais connecté', 'warn'] : ['Actif', 'ok'];
  return (
    <div className="access-card">
      <div className="files-head">
        <div>
          <h3>Accès du client à son espace <span className={`badge ${state[1]}`}>{state[0]}</span></h3>
          <p>{acc ? <>Identifiant {acc.email}{acc.last_login_at ? ` · dernière connexion ${fmtDate(acc.last_login_at, true)}` : ''}</> : 'Le client suit ses projets, valide ses contenus, voit ses échéances et dépose ses documents.'}</p>
        </div>
      </div>
      {canManage && acc && editing && (
        <div className="files-add">
          <input className="input" type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="nouvel e-mail du client" autoFocus />
          <button type="button" className="btn btn-primary btn-sm" disabled={busy || !newEmail || newEmail === acc.email} onClick={saveEmail}>Enregistrer</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setEditing(false); setNewEmail(acc.email); }}>Annuler</button>
        </div>
      )}
      {canManage && !result && !editing && (
        acc ? (
          <div className="files-add">
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => run(true)}>Générer un nouveau mot de passe temporaire</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(true)}>Modifier l’e-mail</button>
          </div>
        ) : (
          <div className="files-add">
            <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="e-mail du client" />
            <button type="button" className="btn btn-primary btn-sm" disabled={busy || !email} onClick={() => run(false)}>Créer l’accès</button>
          </div>
        )
      )}
      <AccessResult r={result} />
    </div>
  );
}
