'use client';
/* eslint-disable @typescript-eslint/no-explicit-any, @next/next/no-img-element */
// Éditeur par blocs des e-mails de campagne (repris d'IN NETWORK) : pas de HTML à écrire, la mise en page
// aux couleurs d'IN COM est faite par le serveur. Chaque bloc se modifie, se déplace et se supprime.
import { useState } from 'react';

export const ICONS: Record<string, string> = { services: 'Services', documents: 'Documents', reservation: 'Calendrier', message: 'Message', compte: 'Compte', cle: 'Clé', courrier: 'Courrier', cadeau: 'Cadeau', equipe: 'Assistance', reseau: 'Réseau', graphique: 'Graphique', etoile: 'Étoile' };
export const BLOCK_TYPES: { type: string; label: string; make: () => any }[] = [
  { type: 'hero', label: 'Grande en-tête', make: () => ({ type: 'hero', title: 'Votre titre', accent: '', text: '', label: 'Voir la vidéo', url: '/guide', image: '/emails/guide-espace-client.jpg', alt: '' }) },
  { type: 'cards', label: 'Cartes à icône', make: () => ({ type: 'cards', items: [{ icon: 'services', title: '' }, { icon: 'message', title: '' }] }) },
  { type: 'steps', label: 'Étapes numérotées', make: () => ({ type: 'steps', items: [{ title: '' }, { title: '' }] }) },
  { type: 'banner', label: 'Bandeau', make: () => ({ type: 'banner', tone: 'dark', title: '', text: '', label: '', url: '' }) },
  { type: 'heading', label: 'Titre', make: () => ({ type: 'heading', text: '' }) },
  { type: 'text', label: 'Texte', make: () => ({ type: 'text', text: '' }) },
  { type: 'list', label: 'Liste à puces', make: () => ({ type: 'list', items: [''] }) },
  { type: 'image', label: 'Image', make: () => ({ type: 'image', url: '', alt: '', caption: '' }) },
  { type: 'button', label: 'Bouton', make: () => ({ type: 'button', label: 'En savoir plus', url: '/#offres' }) },
  { type: 'panel', label: 'Encadré (offre, code…)', make: () => ({ type: 'panel', highlight: '−10 %', text: '' }) },
  { type: 'divider', label: 'Séparateur', make: () => ({ type: 'divider' }) },
];
const LABEL = Object.fromEntries(BLOCK_TYPES.map((b) => [b.type, b.label]));

export function FormattingHelp() {
  return (
    <p className="mail-help">
      Dans les textes : <code>**gras**</code>, <code>[texte du lien](https://…)</code>, une ligne vide pour un nouveau paragraphe.
      Remplacés pour chaque destinataire : <code>{'{{nom}}'}</code>, <code>{'{{entreprise}}'}</code>, <code>{'{{email}}'}</code>.
      Un lien qui commence par « / » mène au site : <code>/guide</code> (la vidéo de l’espace client), <code>/espace-client/connexion</code>, <code>/#offres</code>.
    </p>
  );
}

const In = ({ v, on, ph, d }: { v?: string; on: (s: string) => void; ph: string; d?: boolean }) => <input className="input" value={v ?? ''} onChange={(e) => on(e.target.value)} placeholder={ph} disabled={d} aria-label={ph} />;
const Ta = ({ v, on, ph, d, rows = 3 }: { v?: string; on: (s: string) => void; ph: string; d?: boolean; rows?: number }) => <textarea className="textarea" rows={rows} value={v ?? ''} onChange={(e) => on(e.target.value)} placeholder={ph} disabled={d} aria-label={ph} />;
function LinkFields({ b, on, d }: { b: any; on: (p: any) => void; d?: boolean }) {
  return <div className="mail-two"><In v={b.label} on={(label) => on({ label })} ph="Texte du bouton (facultatif)" d={d} /><In v={b.url} on={(url) => on({ url })} ph="/guide ou https://…" d={d} /></div>;
}
function Items({ items, on, make, add, name, d, children }: { items: any[]; on: (i: any[]) => void; make: () => any; add: string; name: string; d?: boolean; children: (it: any, patch: (p: any) => void) => React.ReactNode }) {
  return (
    <div className="mail-items">
      {items.map((it, i) => (
        <div key={i} className="mail-item">
          <div className="mail-item-head">{name} {i + 1}{!d && <button type="button" className="link-btn danger-text" onClick={() => on(items.filter((_, j) => j !== i))}>Retirer</button>}</div>
          {children(it, (p) => on(items.map((x, j) => (j === i ? { ...x, ...p } : x))))}
        </div>
      ))}
      {!d && items.length < 8 && <button type="button" className="link-btn" onClick={() => on([...items, make()])}>+ {add}</button>}
    </div>
  );
}

function Fields({ b, on, d }: { b: any; on: (b: any) => void; d?: boolean }) {
  const set = (p: any) => on({ ...b, ...p });
  switch (b.type) {
    case 'hero': return <div className="mail-fields"><In v={b.title} on={(title) => set({ title })} ph="Titre" d={d} /><In v={b.accent} on={(accent) => set({ accent })} ph="Suite du titre, en orange (facultatif)" d={d} /><Ta v={b.text} on={(text) => set({ text })} ph="Phrase d’introduction (facultatif)" d={d} /><LinkFields b={b} on={set} d={d} /><In v={b.image} on={(image) => set({ image })} ph="Image : /emails/guide-espace-client.jpg ou https://…" d={d} />{b.image && <img src={b.image} alt="" className="mail-thumb" />}<In v={b.alt} on={(alt) => set({ alt })} ph="Description de l’image" d={d} /><small className="sub">En premier bloc, elle occupe toute la largeur sous le logo. L’image est cliquable et mène au lien du bouton.</small></div>;
    case 'cards': return <Items items={b.items} on={(items) => set({ items })} make={() => ({ icon: 'etoile', title: '' })} add="Ajouter une carte" name="Carte" d={d}>{(it, p) => <><div className="mail-icon-line"><img src={`/emails/icones/${it.icon}.png`} alt="" /><select className="select" value={it.icon} onChange={(e) => p({ icon: e.target.value })} disabled={d} aria-label="Icône">{Object.entries(ICONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><In v={it.title} on={(title) => p({ title })} ph="Titre" d={d} /></div><Ta v={it.text} on={(text) => p({ text })} ph="Texte" rows={2} d={d} /><LinkFields b={it} on={p} d={d} /></>}</Items>;
    case 'steps': return <Items items={b.items} on={(items) => set({ items })} make={() => ({ title: '' })} add="Ajouter une étape" name="Étape" d={d}>{(it, p) => <><In v={it.title} on={(title) => p({ title })} ph="Titre" d={d} /><Ta v={it.text} on={(text) => p({ text })} ph="Texte" rows={2} d={d} /></>}</Items>;
    case 'banner': return <div className="mail-fields"><select className="select" value={b.tone || 'dark'} onChange={(e) => set({ tone: e.target.value })} disabled={d} aria-label="Couleur"><option value="dark">Bleu nuit</option><option value="light">Clair</option></select><In v={b.title} on={(title) => set({ title })} ph="Titre" d={d} /><Ta v={b.text} on={(text) => set({ text })} ph="Texte (facultatif)" rows={2} d={d} /><LinkFields b={b} on={set} d={d} /></div>;
    case 'heading': return <div className="mail-fields"><In v={b.text} on={(text) => set({ text })} ph="Titre" d={d} /><label className="check-line"><input type="checkbox" checked={b.align === 'center'} onChange={(e) => set({ align: e.target.checked ? 'center' : 'left' })} disabled={d} /> Centrer et agrandir</label></div>;
    case 'text': return <Ta v={b.text} on={(text) => set({ text })} ph="Votre texte…" rows={Math.min(14, Math.max(4, String(b.text || '').split('\n').length + 1))} d={d} />;
    case 'list': return <Ta v={(b.items || []).join('\n')} on={(v) => set({ items: v.split('\n') })} ph="Un point par ligne" rows={Math.max(3, (b.items || []).length + 1)} d={d} />;
    case 'image': return <div className="mail-fields"><In v={b.url} on={(url) => set({ url })} ph="Adresse de l’image : /emails/… ou https://…" d={d} />{b.url && <img src={b.url} alt="" className="mail-thumb" />}<In v={b.caption} on={(caption) => set({ caption })} ph="Légende (facultatif)" d={d} /><In v={b.alt} on={(alt) => set({ alt })} ph="Description de l’image" d={d} /></div>;
    case 'button': return <LinkFields b={b} on={set} d={d} />;
    case 'panel': return <div className="mail-fields"><In v={b.highlight} on={(highlight) => set({ highlight })} ph="En grand (ex. −10 %), facultatif" d={d} /><Ta v={b.text} on={(text) => set({ text })} ph="Texte de l’encadré" d={d} /></div>;
    default: return <small className="sub">Un trait horizontal pour séparer deux parties du message.</small>;
  }
}

function AddMenu({ at, adding, setAdding, insert, d }: { at: number; adding: number | null; setAdding: (n: number | null) => void; insert: (at: number, b: any) => void; d?: boolean }) {
  if (d) return null;
  if (adding === at) return (
    <div className="mail-add-menu">
      {BLOCK_TYPES.map((t) => <button key={t.type} type="button" className="chip-btn" onClick={() => insert(at, t.make())}>{t.label}</button>)}
      <button type="button" className="link-btn" onClick={() => setAdding(null)}>Annuler</button>
    </div>
  );
  return <button type="button" className="mail-add" onClick={() => setAdding(at)}><span />+ Ajouter un bloc<span /></button>;
}

export default function BlocksEditor({ blocks, onChange, disabled }: { blocks: any[]; onChange: (b: any[]) => void; disabled?: boolean }) {
  const [adding, setAdding] = useState<number | null>(null);
  const move = (i: number, delta: number) => { const n = [...blocks]; const [x] = n.splice(i, 1); n.splice(i + delta, 0, x); onChange(n); };
  const insert = (i: number, b: any) => { const n = [...blocks]; n.splice(i, 0, b); onChange(n); setAdding(null); };
  return (
    <div className="mail-blocks">
      <AddMenu at={0} adding={adding} setAdding={setAdding} insert={insert} d={disabled} />
      {blocks.map((b, i) => (
        <div key={i}>
          <div className="mail-block">
            <div className="mail-block-head"><b>{LABEL[b.type] || b.type}</b>
              {!disabled && <span className="mail-block-tools">
                <button type="button" aria-label="Monter" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                <button type="button" aria-label="Descendre" disabled={i === blocks.length - 1} onClick={() => move(i, 1)}>↓</button>
                <button type="button" aria-label="Supprimer le bloc" className="danger-text" onClick={() => onChange(blocks.filter((_, j) => j !== i))}>✕</button>
              </span>}
            </div>
            <Fields b={b} on={(nb) => onChange(blocks.map((x, j) => (j === i ? nb : x)))} d={disabled} />
          </div>
          <AddMenu at={i + 1} adding={adding} setAdding={setAdding} insert={insert} d={disabled} />
        </div>
      ))}
    </div>
  );
}
