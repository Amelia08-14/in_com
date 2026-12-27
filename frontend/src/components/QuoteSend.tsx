'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Envoyer un devis au client, qu'il ait un compte ou non : PDF à voir ou télécharger, e-mail avec le PDF joint, ou WhatsApp.
import { useEffect, useState } from 'react';
import { useAction, useData } from '@/components/ui';
import { api, API_URL, getToken } from '@/lib/api';

// Numéro au format de WhatsApp : 0661… devient 213661…
const waNumber = (v: string) => {
  const n = v.replace(/\D/g, '').replace(/^00/, '');
  return n.startsWith('0') ? `213${n.slice(1)}` : n;
};

export default function QuoteSend({ id, version = 0, onSent, onEdit }: { id: number; version?: number; onSent?: () => void; onEdit?: () => void }) {
  const run = useAction();
  const { data: c, reload } = useData<any>(`/carts/${id}?v=${version}`);
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (c) { setEmail(c.email || ''); setPhone(c.phone || ''); } }, [c?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!c) return null;

  const openPdf = async (save: boolean) => {
    const w = save ? null : window.open('', '_blank');
    await run(async () => {
      const res = await fetch(`${API_URL}/carts/${id}/devis.pdf`, { headers: { Authorization: `Bearer ${getToken()}` } });
      if (!res.ok) { w?.close(); throw new Error('Le PDF n’a pas pu être créé'); }
      const url = URL.createObjectURL(await res.blob());
      if (w) w.location.href = url;
      else { const a = document.createElement('a'); a.href = url; a.download = `Devis-${c.code}.pdf`; document.body.appendChild(a); a.click(); a.remove(); }
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }, save ? 'Devis téléchargé' : 'Devis ouvert');
  };
  const open = ['recue', 'contactee', 'devis_envoye'].includes(c.status);
  const done = () => { reload(); onSent?.(); };
  const text = `Bonjour ${c.name},\n${message.trim() || 'Voici votre devis IN COMMUNICATION.'}\n${c.pdf_link}`;
  const number = waNumber(phone);

  return (
    <div className="quote-send">
      <div className="quote-send-head">
        <h3>{open ? 'Envoyer le devis au client' : 'Devis du client'}</h3>
        <div>
          {open && onEdit && <button type="button" className="btn btn-dark btn-sm" onClick={onEdit}>Modifier le devis</button>}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => openPdf(false)}>Voir le PDF</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => openPdf(true)}>Télécharger</button>
        </div>
      </div>
      {open && !c.priced && <div className="notice" role="alert">Il manque un prix (formule sur mesure ou prestation « sur devis »). Indiquez-le avec « Modifier le devis » pour pouvoir l’envoyer.</div>}
      {open && c.priced && <>
        <label className="field"><span>Message au client (facultatif)</span><textarea className="textarea" rows={2} value={message} maxLength={2000} onChange={(e) => setMessage(e.target.value)} placeholder="Voici votre devis…" /></label>
        <div className="quote-send-ways">
          <div>
            <label className="field"><span>Par e-mail, avec le PDF joint</span><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="contact@entreprise.dz" /></label>
            <button type="button" className="btn btn-primary" disabled={busy || !c.email_ready || !email.includes('@')} onClick={async () => {
              setBusy(true); await run(() => api(`/carts/${id}/send`, { body: { channel: 'email', email, message } }), `Devis envoyé à ${email}`, done); setBusy(false);
            }}>{busy ? 'Envoi…' : 'Envoyer par e-mail'}</button>
            {!c.email_ready && <small className="field-hint">La messagerie du serveur n’est pas encore configurée.</small>}
          </div>
          <div>
            <label className="field"><span>Par WhatsApp, avec le lien du PDF</span><input className="input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="06 61 00 00 00" /></label>
            {number.length >= 9
              ? <a className="btn btn-ok" href={`https://wa.me/${number}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer"
                onClick={() => { run(() => api(`/carts/${id}/send`, { body: { channel: 'whatsapp' } }), 'WhatsApp ouvert : il reste à appuyer sur Envoyer', done); }}>Ouvrir WhatsApp</a>
              : <button type="button" className="btn btn-ok" disabled>Ouvrir WhatsApp</button>}
          </div>
        </div>
        <small className="field-hint">Le client n’a pas besoin de compte. Le devis passe à « Devis envoyé ».</small>
      </>}
    </div>
  );
}
