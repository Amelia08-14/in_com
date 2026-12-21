'use client';
// Valider un ou plusieurs contenus pour le client (client qui ne valide pas, accord donné par téléphone…).
// La façon dont le client a donné son accord est obligatoire : elle est notée dans l'historique de chaque contenu.
import { useState } from 'react';
import { Modal, useToast } from '@/components/ui';
import { api } from '@/lib/api';

export const HOW: [string, string][] = [['telephone', 'Par téléphone'], ['whatsapp', 'Sur WhatsApp'], ['email', 'Par e-mail'], ['reunion', 'En réunion'], ['sans_reponse', 'Pas de réponse du client']];

export default function ApproveForClient({ ids, onClose, onDone }: { ids: number[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [how, setHow] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      const r = await api<{ done: number; skipped: { error: string }[] }>('/tasks/validate-for-client', { body: { ids, how, note } });
      toast(r.skipped.length ? `${r.done} validé${r.done > 1 ? 's' : ''} · ${r.skipped.length} non validé${r.skipped.length > 1 ? 's' : ''} : ${r.skipped[0].error}` : `${r.done} contenu${r.done > 1 ? 's' : ''} validé${r.done > 1 ? 's' : ''} pour le client`, !!r.skipped.length && !r.done);
      onDone(); onClose();
    } catch (e: unknown) { toast((e as Error).message, true); setBusy(false); }
  }
  return (
    <Modal title={ids.length > 1 ? `Valider ${ids.length} contenus pour le client` : 'Valider pour le client'} onClose={onClose}
      footer={<><button className="btn btn-ghost" onClick={onClose}>Annuler</button><button className="btn btn-ok" disabled={!how || busy} onClick={save}>{busy ? 'Validation…' : 'Valider pour le client'}</button></>}>
      <div className="field"><span>Comment le client a-t-il donné son accord ? *</span>
        <div className="reason-list" role="radiogroup" aria-label="Accord du client">
          {HOW.map(([k, l]) => <button type="button" key={k} role="radio" aria-checked={how === k} className={`chip-btn ${how === k ? 'on' : ''}`} onClick={() => setHow(k)}>{l}</button>)}
        </div>
      </div>
      <label className="field"><span>Précision (facultatif)</span><input className="input" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Ex. : validé par Mme Benali au téléphone le 21/12" /></label>
      <small className="sub">Les contenus passent en « Validée » : le graphiste est prévenu, et le community manager peut les publier. C’est noté dans l’historique de chaque contenu.</small>
    </Modal>
  );
}
