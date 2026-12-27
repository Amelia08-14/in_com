'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Dans le calendrier éditorial : ouvrir la présentation interactive, l'envoyer au client, régler sa charte et ses textes.
import { useState } from 'react';
import { Modal, useToast } from '@/components/ui';
import { api, API_URL, getToken, type FileRow } from '@/lib/api';
import { brandVars, colorsOf, INCOM } from '@/lib/brand';

export default function CalendarPresent({ cal, client, isClient, canEdit, monthLabel, dirty, onDone }: { cal: any; client: string; isClient: boolean; canEdit: boolean; monthLabel: string; dirty: boolean; onDone: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const url = typeof window === 'undefined' ? '' : `${window.location.origin}/calendrier/${cal.share_token}`;
  const copy = async () => { try { await navigator.clipboard.writeText(url); toast('Lien copié : envoyez-le au client'); } catch { window.prompt('Copiez ce lien :', url); } };
  const text = `Bonjour, voici votre calendrier éditorial de ${monthLabel} : ${url}`;
  return (
    <div className="editorial-import">
      <a className="btn btn-primary btn-sm" href={`/calendrier/${cal.share_token}`} target="_blank" rel="noopener">Voir la présentation</a>
      {!isClient && <>
        <button type="button" className="btn btn-ghost btn-sm" onClick={copy}>Copier le lien</button>
        <a className="btn btn-ghost btn-sm" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">Envoyer sur WhatsApp</a>
        {canEdit && <button type="button" className="btn btn-ghost btn-sm" disabled={dirty} onClick={() => setOpen(true)}>Charte et textes</button>}
        <small>{dirty ? 'Enregistrez d’abord vos changements pour les voir dans la présentation et régler la charte.' : cal.brand_primary ? 'Présentée aux couleurs du client. Le lien s’ouvre sans connexion.' : 'Présentée à la charte IN COM tant que les couleurs du client ne sont pas saisies. Le lien s’ouvre sans connexion.'}</small>
      </>}
      {isClient && <small>Tout votre mois sur une page : touchez un contenu pour lire sa fiche et sa légende.</small>}
      {open && <Brand cal={cal} client={client} onClose={() => setOpen(false)} onDone={() => { setOpen(false); onDone(); }} />}
    </div>
  );
}

function Brand({ cal, client, onClose, onDone }: { cal: any; client: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [own, setOwn] = useState(!!cal.brand_primary);
  const [f, setF] = useState({ brand_primary: cal.brand_primary || INCOM.primary, brand_accent: cal.brand_accent || cal.brand_primary || INCOM.accent, brand_tagline: cal.brand_tagline || '', intro: cal.intro || '', week_notes: cal.week_notes as string[] });
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  // Couleurs lues dans le logo déposé dans les documents du client
  async function fromLogo() {
    setBusy(true);
    let url = '';
    try {
      const files = await api<FileRow[]>(`/files?prospect_id=${cal.prospect_id}`);
      const logo = files.find((x) => x.category === 'logo' && /^image\/(png|jpeg|webp|gif)$/.test(x.mime || ''));
      if (!logo) throw new Error('Aucun logo en image (PNG ou JPG) dans les documents de ce client : déposez-le dans la catégorie « Logo »');
      const r = await fetch(`${API_URL}/files/${logo.id}/download`, { headers: { Authorization: `Bearer ${getToken()}` } });
      if (!r.ok) throw new Error('Logo indisponible');
      url = URL.createObjectURL(await r.blob());
      const [a, b] = await colorsOf(url);
      if (!a) throw new Error('Aucune couleur trouvée dans ce logo : choisissez-les à la main');
      setOwn(true); set({ brand_primary: a, brand_accent: b || a });
      toast('Couleurs du logo reprises : vérifiez-les, puis enregistrez');
    } catch (e: any) { toast(e.message, true); } finally { if (url) URL.revokeObjectURL(url); setBusy(false); }
  }
  async function save() {
    setBusy(true);
    try {
      await api(`/editorial/${cal.id}/presentation`, { method: 'PUT', body: { ...f, brand_primary: own ? f.brand_primary : null, brand_accent: own ? f.brand_accent : null } });
      toast('Présentation enregistrée'); onDone();
    } catch (e: any) { toast(e.message, true); setBusy(false); }
  }
  const v = brandVars(own ? f.brand_primary : null, f.brand_accent);
  const color = (k: 'brand_primary' | 'brand_accent', label: string) => (
    <label className="field"><span>{label}</span><span className="brand-color"><input type="color" value={/^#[0-9a-f]{6}$/i.test(f[k]) ? f[k] : '#000000'} onChange={(e) => set({ [k]: e.target.value })} aria-label={`${label}, choisir`} />
      <input className="input" value={f[k]} maxLength={7} onChange={(e) => set({ [k]: e.target.value.trim() })} placeholder="#5a2440" /></span></label>
  );
  return (
    <Modal title="Charte et textes de la présentation" onClose={onClose} wide footer={<><button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button><button type="button" className="btn btn-primary" disabled={busy} onClick={save}>Enregistrer</button></>}>
      <div className="seg brand-seg"><button type="button" className={own ? '' : 'on'} onClick={() => setOwn(false)}>Charte IN COM</button><button type="button" className={own ? 'on' : ''} onClick={() => setOwn(true)}>Charte du client</button></div>
      {own && <div className="grid-2">{color('brand_primary', 'Couleur principale')}{color('brand_accent', 'Couleur secondaire')}</div>}
      <div><button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={fromLogo}>Reprendre les couleurs du logo</button></div>
      <div className="brand-preview" style={{ background: v['--b-paper'], color: v['--b-ink'], borderColor: v['--b-line'] }}><b>{client}</b><span style={{ color: v['--b-accent-ink'] }}>Post 01</span><i style={{ background: v['--b-ink'] }}>Bouton</i><em style={{ background: v['--b-accent'] }} /></div>
      <small className="field-hint">Les couleurs et la signature servent pour tous les mois de ce client. Son logo vient de ses documents, catégorie « Logo ».</small>
      <label className="field"><span>Signature de la marque (facultatif)</span><input className="input" value={f.brand_tagline} maxLength={160} onChange={(e) => set({ brand_tagline: e.target.value })} /></label>
      <label className="field"><span>Texte d’ouverture du mois (facultatif)</span><textarea className="textarea" rows={3} value={f.intro} maxLength={1500} onChange={(e) => set({ intro: e.target.value })} /></label>
      <div className="grid-2">{[0, 1, 2, 3].map((k) => <label className="field" key={k}><span>Fil conducteur, semaine {k + 1}</span><input className="input" value={f.week_notes[k]} maxLength={200} onChange={(e) => set({ week_notes: f.week_notes.map((x, j) => (j === k ? e.target.value : x)) })} /></label>)}</div>
    </Modal>
  );
}
