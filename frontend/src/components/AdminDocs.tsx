'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Dossier administratif du client : chaque pièce attendue (registre de commerce, NIF, NIS, article d'imposition,
// pièce d'identité…) avec son état. Le client la dépose depuis son profil après la signature ;
// l'équipe voit ce qui est déposé et ce qui manque (et peut déposer pour lui).
import { useRef, useState } from 'react';
import { useData, useToast } from '@/components/ui';
import { api, fmtDate, openFile, uploadFile, type FileRow } from '@/lib/api';

export default function AdminDocs({ prospectId, title = 'Dossier administratif', requireSigned }: { prospectId?: number | null; title?: string; requireSigned?: boolean }) {
  const toast = useToast();
  const q = prospectId ? `?prospect_id=${prospectId}` : '';
  const { data: st, reload } = useData<any>(`/files/admin${q}`, [prospectId]);
  const { data: files, reload: reloadFiles } = useData<FileRow[]>(`/files${q}`, [prospectId]);
  const input = useRef<HTMLInputElement>(null);
  const [slot, setSlot] = useState('');
  const [busy, setBusy] = useState('');
  // Côté client : le dossier administratif se dépose une fois le contrat signé
  if (!st || (requireSigned && !st.signed)) return null;
  const done = () => { reload(); reloadFiles(); };
  const pick = (k: string) => { setSlot(k); input.current?.click(); };
  async function send(list: FileList | null) {
    if (!list?.length || !slot) return;
    setBusy(slot);
    let ok = 0;
    for (const f of Array.from(list)) {
      try { await uploadFile(f, { prospect_id: prospectId, category: 'administratif', doc_type: slot }); ok++; } catch (e) { toast((e as Error).message, true); }
    }
    setBusy('');
    if (ok) toast(`${st.labels[slot]} déposé${ok > 1 ? 's' : ''}`);
    if (input.current) input.current.value = '';
    done();
  }
  const optional = ['statuts', 'autre'].filter((k) => !st.required.includes(k));
  const row = (k: string, needed: boolean) => {
    const mine = (files || []).filter((f) => f.category === 'administratif' && (f.doc_type || 'autre') === k);
    return (
      <li key={k} className={`admin-doc ${mine.length ? 'ok' : needed ? 'missing' : ''}`}>
        <div>
          <b>{st.labels[k]}</b>{needed ? '' : <small> · facultatif</small>}
          {mine.length ? mine.map((f) => (
            <button key={f.id} type="button" className="link admin-doc-file" onClick={() => openFile(f).catch((e) => toast(e.message, true))}>{f.name}<small> · {fmtDate(f.created_at)}</small></button>
          )) : <small className="admin-doc-state">{needed ? 'À déposer' : 'Rien de déposé'}</small>}
        </div>
        <button type="button" className={`btn btn-sm ${mine.length ? 'btn-ghost' : 'btn-dark'}`} disabled={busy === k} onClick={() => pick(k)}>
          {busy === k ? 'Envoi…' : mine.length ? 'Ajouter' : 'Déposer'}
        </button>
      </li>
    );
  };
  return (
    <div className="card profile-card admin-docs">
      <h2>{title}</h2>
      <p style={{ margin: '0 0 12px', fontSize: 13.5, color: 'var(--muted)' }}>
        {st.missing.length
          ? `Pièces à déposer : ${st.missing.length} sur ${st.required.length}. Photo ou PDF, 25 Mo maximum par fichier.`
          : 'Dossier complet : merci, toutes les pièces demandées sont déposées.'}
      </p>
      <ul className="admin-doc-list">
        {st.required.map((k: string) => row(k, true))}
        {optional.map((k) => row(k, false))}
      </ul>
      <input ref={input} type="file" multiple accept="image/*,application/pdf" hidden onChange={(e) => send(e.target.files)} />
    </div>
  );
}
