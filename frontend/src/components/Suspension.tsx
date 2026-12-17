'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Suspendre un client à la main (pas de réponse, contenus non reçus).
// Client suspendu : le réactiver (avec un délai s'il doit de l'argent), ou annuler le contrat.
// Contrat annulé : le rétablir. Contrat en cours : bouton d'annulation.
import { useState } from 'react';
import { Modal, useAction } from '@/components/ui';
import { api, fmtDate } from '@/lib/api';
import { dayStr } from '@/components/Journal';

const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return dayStr(d); };

// Mêmes motifs que WHY dans backend/src/suspension.js (changer les deux ensemble)
const CLIENT_READS: Record<string, string> = {
  'Ne répond pas': 'Nous n’avons pas eu de réponse à nos messages. Répondez-nous depuis Support ou par téléphone.',
  'N’a pas envoyé ses contenus': 'Nous n’avons pas encore reçu vos contenus (photos, vidéos, textes…). Déposez-les dans « Mes documents », puis prévenez-nous.',
};
const REASONS = ['Ne répond pas', 'N’a pas envoyé ses contenus'];

export function SuspendClient({ client, onClose, onDone }: { client: { id: number; name: string }; onClose: () => void; onDone: () => void }) {
  const run = useAction();
  const [pick, setPick] = useState('');
  const [other, setOther] = useState('');
  const [busy, setBusy] = useState(false);
  const reason = pick === 'autre' ? other.trim() : pick;
  async function save() {
    setBusy(true);
    const ok = await run(() => api(`/dossiers/clients/${client.id}/suspend`, { body: { reason } }), `${client.name} est suspendu`, () => { onClose(); onDone(); });
    if (!ok) setBusy(false);
  }
  return (
    <Modal title={`Suspendre ${client.name}`} onClose={onClose}
      footer={<><button type="button" className="btn btn-ghost" onClick={onClose}>Retour</button><button type="button" className="btn btn-danger" disabled={busy || reason.length < 3} onClick={save}>Suspendre</button></>}>
      <div className="suspend-bar">
        <div className="field"><span>Pourquoi ?</span><div className="reason-list" role="radiogroup" aria-label="Motif de la suspension">
          {[...REASONS.map((r) => [r, r]), ['autre', 'Autre raison']].map(([k, l]) => <button type="button" key={k} role="radio" aria-checked={pick === k} className={`chip-btn ${pick === k ? 'on' : ''}`} onClick={() => setPick(k)}>{l}</button>)}
        </div></div>
        {pick === 'autre' && <label className="field"><span>Votre raison (le client lira cette phrase)</span><input className="input" maxLength={300} value={other} onChange={(e) => setOther(e.target.value)} placeholder="Ex. : Nous attendons votre accord sur la charte" autoFocus /></label>}
        {reason.length >= 3 && <div className="split-preview"><div><b>Le client lira</b><span>Votre production est en pause. {CLIENT_READS[reason] || `${reason}${/[.!?…]$/.test(reason) ? '' : '.'} Contactez-nous depuis Support ou par téléphone.`}</span></div></div>}
        <small>Toutes ses prestations sont mises en pause et ses tâches quittent les listes, jusqu’à ce que vous cliquiez sur « Réactiver le client ». Ses échéances de paiement continuent. L’équipe est prévenue.</small>
      </div>
    </Modal>
  );
}

export default function SuspendBar({ d, onDone }: { d: any; onDone: () => void }) {
  const run = useAction();
  const cancelled = d.status === 'annule';
  // Suspendu à la main et rien en retard : aucune date limite de paiement à fixer
  const free = !cancelled && !!d.suspend_reason && !d.billing?.late_amount;
  const [mode, setMode] = useState<'' | 'on' | 'off'>('');
  const [until, setUntil] = useState(inDays(7));
  const [reason, setReason] = useState('');
  const close = () => setMode('');
  return (
    <div className="suspend-bar">
      {mode === '' && <div className="suspend-actions">
        {(d.suspended_at || cancelled) && <button type="button" className="btn btn-primary btn-sm" onClick={() => setMode('on')}>{cancelled ? 'Rétablir le contrat' : 'Réactiver le client'}</button>}
        {!cancelled && <button type="button" className="btn btn-ghost btn-sm danger-text" onClick={() => setMode('off')}>Annuler le contrat</button>}
      </div>}
      {mode === 'on' && <>
        {!free && <label className="field"><span>Le client doit régler son retard avant le</span><input className="input" type="date" min={inDays(1)} max={inDays(90)} value={until} onChange={(e) => setUntil(e.target.value)} /></label>}
        <small>{cancelled ? 'Ses tâches reviennent dans les listes.' : 'Toutes ses tâches reviennent, avec leurs échéances décalées de la durée de la suspension.'}{!free && ' S’il n’a toujours pas payé après cette date, il est suspendu de nouveau.'}</small>
        <div className="suspend-actions"><button type="button" className="btn btn-ghost btn-sm" onClick={close}>Retour</button>
          <button type="button" className="btn btn-primary btn-sm" disabled={!free && !until} onClick={() => run(() => api(`/dossiers/${d.id}/reactivate`, { body: free ? {} : { until } }), cancelled ? 'Contrat rétabli' : free ? 'Client réactivé' : `Client réactivé, à régler avant le ${fmtDate(until)}`, () => { close(); onDone(); })}>{cancelled ? 'Rétablir' : 'Réactiver'}</button></div>
      </>}
      {mode === 'off' && <>
        <label className="field"><span>Pourquoi ce contrat est-il annulé ?</span><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex. : le client ne souhaite pas continuer" autoFocus /></label>
        <small>Ses tâches quittent les listes et ses échéances ne sont plus réclamées. L’historique et les encaissements restent, et le contrat peut être rétabli.</small>
        <div className="suspend-actions"><button type="button" className="btn btn-ghost btn-sm" onClick={close}>Retour</button>
          <button type="button" className="btn btn-danger btn-sm" disabled={reason.trim().length < 3} onClick={() => run(() => api(`/dossiers/${d.id}/cancel`, { body: { reason } }), 'Contrat annulé', () => { close(); onDone(); })}>Annuler ce contrat</button></div>
      </>}
    </div>
  );
}
