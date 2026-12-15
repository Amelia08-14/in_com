'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Client suspendu pour retard de paiement : le réactiver avec un délai, ou annuler le contrat.
// Contrat annulé : le rétablir. Contrat en cours : bouton d'annulation.
import { useState } from 'react';
import { useAction } from '@/components/ui';
import { api, fmtDate } from '@/lib/api';
import { dayStr } from '@/components/Journal';

const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return dayStr(d); };

export default function SuspendBar({ d, onDone }: { d: any; onDone: () => void }) {
  const run = useAction();
  const cancelled = d.status === 'annule';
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
        <label className="field"><span>Le client doit régler son retard avant le</span><input className="input" type="date" min={inDays(1)} max={inDays(90)} value={until} onChange={(e) => setUntil(e.target.value)} /></label>
        <small>{cancelled ? 'Ses tâches reviennent dans les listes.' : 'Toutes ses tâches reviennent, avec leurs échéances décalées de la durée de la suspension.'} S’il n’a toujours pas payé après cette date, il est suspendu de nouveau.</small>
        <div className="suspend-actions"><button type="button" className="btn btn-ghost btn-sm" onClick={close}>Retour</button>
          <button type="button" className="btn btn-primary btn-sm" disabled={!until} onClick={() => run(() => api(`/dossiers/${d.id}/reactivate`, { body: { until } }), cancelled ? 'Contrat rétabli' : `Client réactivé, à régler avant le ${fmtDate(until)}`, () => { close(); onDone(); })}>{cancelled ? 'Rétablir' : 'Réactiver'}</button></div>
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
