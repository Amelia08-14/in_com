'use client';
// Aperçu de l'e-mail tel qu'il partira (rendu par le serveur), recalculé peu après chaque modification
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

export default function EmailPreview({ subject, blocks }: { subject: string; blocks: unknown[] }) {
  const [mail, setMail] = useState<{ subject: string; html: string } | null>(null);
  const [width, setWidth] = useState<'pc' | 'tel'>('pc');
  useEffect(() => {
    const t = setTimeout(() => { api<{ subject: string; html: string }>('/emailing/preview', { body: { subject, blocks } }).then(setMail).catch(() => {}); }, 400);
    return () => clearTimeout(t);
  }, [subject, blocks]);
  return (
    <div className="mail-preview">
      <div className="mail-preview-head">
        <span><small>Objet</small><b>{mail?.subject || '…'}</b></span>
        <span className="mail-width" role="group" aria-label="Largeur de l’aperçu">
          <button type="button" className={width === 'pc' ? 'on' : ''} onClick={() => setWidth('pc')}>Ordinateur</button>
          <button type="button" className={width === 'tel' ? 'on' : ''} onClick={() => setWidth('tel')}>Téléphone</button>
        </span>
      </div>
      <div className="mail-frame-wrap"><iframe title="Aperçu de l’e-mail" sandbox="" srcDoc={mail?.html || ''} className={`mail-frame ${width}`} /></div>
      <small className="sub">Exemple avec « Samia Benali, Maison Jasmin ». Chaque destinataire voit son nom.</small>
    </div>
  );
}
