'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Factures et décharges : création, liste, annulation et informations de l'agence.
import { useEffect, useState } from 'react';
import { Empty, Modal, useAction, useData, useToast } from '@/components/ui';
import { API_URL, api, fmtDA, getToken, qs } from '@/lib/api';

const fmtDate = (d: string) => String(d).slice(0, 10).split('-').reverse().join('/');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const num = (v: any) => Number(String(v ?? '').replace(/\s/g, '').replace(',', '.')) || 0;
const money = (n: number) => `${n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} DA`;
const KIND: Record<string, string> = { facture: 'Facture', decharge: 'Décharge' };

export async function download(path: string, name: string) {
  const res = await fetch(`${API_URL}${path}`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new Error('Téléchargement impossible, réessayez');
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
const pdf = (d: any) => download(`/finance/docs/${d.id}/pdf`, `${d.number}.pdf`);

// ───────── Informations de l'agence ─────────
export function CompanyModal({ onClose, onDone }: { onClose: () => void; onDone?: () => void }) {
  const run = useAction();
  const { data } = useData<any>('/finance/settings');
  const [f, setF] = useState<any>(null);
  useEffect(() => { if (data) setF({ ...data, vat: data.vat ?? '', start: data.start?.year === new Date().getFullYear() ? data.start : {} }); }, [data]);
  if (!f) return null;
  const field = (k: string, label: string, ph = '') => <label className="field"><span>{label}</span><input className="input" value={f[k] || ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} placeholder={ph} /></label>;
  const start = (k: string, label: string) => <label className="field"><span>{label}</span><input className="input" inputMode="numeric" value={f.start[k] || ''} onChange={(e) => setF({ ...f, start: { ...f.start, [k]: e.target.value.replace(/\D/g, '') } })} placeholder="1" /></label>;
  return (
    <Modal wide title="Informations de l’agence" onClose={onClose} footer={<><button className="btn btn-ghost" onClick={onClose}>Annuler</button>
      <button className="btn btn-primary" onClick={() => run(() => api('/finance/settings', { method: 'PUT', body: f }), 'Informations enregistrées', () => { onDone?.(); onClose(); })}>Enregistrer</button></>}>
      <p className="muted-line">Elles sont imprimées sur les prochaines factures et décharges. Les documents déjà créés ne changent pas.</p>
      <div className="doc-grid">
        {field('name', 'Raison sociale')}{field('address', 'Adresse complète')}{field('phone', 'Téléphone')}{field('email', 'E-mail')}
        {field('rc', 'RC')}{field('nif', 'NIF')}{field('nis', 'NIS')}{field('ai', 'Article d’imposition (AI)')}
        <label className="field"><span>TVA habituelle</span><select className="select" value={f.vat} onChange={(e) => setF({ ...f, vat: e.target.value })}><option value="">À choisir</option><option value="19">19 %</option><option value="9">9 %</option><option value="0">Sans TVA (0 %)</option></select></label>
        {field('rib', 'RIB, pour les virements')}{field('signatory', 'Nom du signataire')}
        <label className="field full"><span>Mention en bas des factures (conditions de paiement, exonération…)</span><textarea className="textarea" rows={2} value={f.note || ''} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      </div>
      <h2 className="doc-h">Numérotation {new Date().getFullYear()}</h2>
      <p className="muted-line">Si vous avez déjà fait des documents ailleurs cette année, indiquez le prochain numéro à utiliser. Sinon, laissez vide.</p>
      <div className="doc-grid">{start('facture', 'Prochaine facture')}{start('decharge', 'Prochaine décharge')}</div>
    </Modal>
  );
}

// ───────── Nouvelle facture ─────────
export function InvoiceModal({ client, onClose, onDone }: { client: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { data, reload } = useData<any>(`/finance/docs/prepare/${client.id}`);
  const [f, setF] = useState<any>(null);
  const [company, setCompany] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!data) return;
    setF((x: any) => x ? { ...x, vat: x.vat === '' ? data.company.vat ?? '' : x.vat } : { client: data.client, lines: [], vat: data.company.vat ?? '', vat_included: false, payment: 'virement', stamp: '', date: today() });
  }, [data]);
  if (company) return <CompanyModal onClose={() => setCompany(false)} onDone={reload} />;
  if (!data || !f) return null;
  const set = (o: any) => setF({ ...f, ...o });
  const line = (i: number, o: any) => set({ lines: f.lines.map((l: any, k: number) => (k === i ? { ...l, ...o } : l)) });
  const toggle = (it: any) => set({ lines: f.lines.some((l: any) => l.source === it.key) ? f.lines.filter((l: any) => l.source !== it.key) : [...f.lines, { source: it.key, label: it.label, quantity: 1, price: String(it.amount) }] });
  const rate = Number(f.vat) / 100;
  // Même calcul que le serveur : au centime, ligne par ligne
  const cents = f.lines.map((l: any) => Math.round(num(l.price) * 100) * (Number(l.quantity) || 0));
  const gross = cents.reduce((s: number, x: number) => s + x, 0);
  const ht = f.vat_included ? cents.reduce((s: number, x: number) => s + Math.round(x / (1 + rate)), 0) : gross;
  const tax = f.vat_included ? gross - ht : Math.round(ht * rate);
  const stamp = f.payment === 'especes' ? Math.round(num(f.stamp) * 100) : 0;
  const field = (k: string, label: string, ph = '') => <label className="field"><span>{label}</span><input className="input" value={f.client[k] || ''} onChange={(e) => set({ client: { ...f.client, [k]: e.target.value } })} placeholder={ph} /></label>;
  const create = async () => {
    if (!confirm(`Créer cette facture de ${money((ht + tax + stamp) / 100)} ? Elle ne pourra plus être modifiée, seulement annulée.`)) return;
    setBusy(true);
    try {
      const d = await api('/finance/docs', { method: 'POST', body: { ...f, kind: 'facture', prospect_id: client.id } });
      toast(`Facture ${d.number} créée`); onDone(); onClose();
      pdf(d).catch((e) => toast(e.message, true));
    } catch (e: any) { toast(e.message, true); setBusy(false); }
  };
  return (
    <Modal wide title={`Nouvelle facture · ${client.name}`} onClose={onClose} footer={<><button className="btn btn-ghost" onClick={onClose}>Annuler</button>
      <button className="btn btn-primary" disabled={busy || !f.lines.length || data.company.missing.length > 0} onClick={create}>Créer la facture</button></>}>
      {data.company.missing.length > 0 && <div className="doc-warn"><p>Avant la première facture, complétez les informations de l’agence : {data.company.missing.join(', ')}.</p><button className="btn btn-dark btn-sm" onClick={() => setCompany(true)}>Compléter</button></div>}
      <section><h2 className="doc-h">1. Que voulez-vous facturer ?</h2>
        {!data.items.length && <p className="muted-line">Aucune échéance prévue. Ajoutez une ligne à la main.</p>}
        <div className="doc-items">{data.items.map((it: any) => (
          <label key={it.key} className={it.invoice ? 'off' : ''}><input type="checkbox" disabled={!!it.invoice} checked={f.lines.some((l: any) => l.source === it.key)} onChange={() => toggle(it)} />
            <span><b>{it.label}</b><small>{[it.due_date && `échéance du ${fmtDate(it.due_date)}`, it.paid ? 'déjà payé' : 'pas encore payé', it.invoice && `facturé : ${it.invoice}`].filter(Boolean).join(' · ')}</small></span><b>{fmtDA(it.amount)}</b></label>
        ))}</div>
        {f.lines.length > 0 && <div className="doc-lines">{f.lines.map((l: any, i: number) => (
          <div key={i}><label className="field"><span>Désignation</span><input className="input" value={l.label} onChange={(e) => line(i, { label: e.target.value })} /></label>
            <label className="field"><span>Quantité</span><input className="input" inputMode="numeric" value={l.quantity} onChange={(e) => line(i, { quantity: e.target.value.replace(/\D/g, '') })} /></label>
            <label className="field"><span>Prix (DA)</span><input className="input" inputMode="decimal" value={l.price} onChange={(e) => line(i, { price: e.target.value })} /></label>
            <button className="btn btn-ghost btn-xs" onClick={() => set({ lines: f.lines.filter((_: any, k: number) => k !== i) })}>Retirer</button></div>
        ))}</div>}
        <button className="btn btn-ghost btn-sm" onClick={() => set({ lines: [...f.lines, { label: '', quantity: 1, price: '' }] })}>+ Ajouter une ligne à la main</button>
      </section>
      <section><h2 className="doc-h">2. Taxe et règlement</h2>
        <div className="doc-grid">
          <label className="field"><span>TVA</span><select className="select" value={f.vat} onChange={(e) => set({ vat: e.target.value })}><option value="">À choisir</option><option value="19">19 %</option><option value="9">9 %</option><option value="0">Sans TVA (0 %)</option></select></label>
          <label className="field"><span>Les prix ci-dessus sont</span><select className="select" value={f.vat_included ? '1' : ''} onChange={(e) => set({ vat_included: !!e.target.value })}><option value="">Hors taxes : la TVA s’ajoute</option><option value="1">TTC : la TVA est déjà dedans</option></select></label>
          <label className="field"><span>Mode de règlement</span><select className="select" value={f.payment} onChange={(e) => set({ payment: e.target.value })}><option value="virement">Virement</option><option value="cheque">Chèque</option><option value="especes">Espèces</option></select></label>
          <label className="field"><span>Date de la facture</span><input className="input" type="date" max={today()} value={f.date} onChange={(e) => set({ date: e.target.value })} /></label>
          {f.payment === 'especes' && <label className="field"><span>Droit de timbre (DA), si dû</span><input className="input" inputMode="decimal" value={f.stamp} onChange={(e) => set({ stamp: e.target.value })} /></label>}
        </div>
      </section>
      <section><h2 className="doc-h">3. Client</h2>
        <div className="doc-grid">{field('name', 'Nom ou raison sociale')}{field('address', 'Adresse')}{field('nif', 'NIF')}{field('rc', 'RC')}{field('nis', 'NIS')}{field('ai', 'Article d’imposition (AI)')}</div>
        <p className="muted-line">Pour une entreprise, demandez-lui ces numéros : son comptable en a besoin. Ils seront repris sur ses prochaines factures.</p>
      </section>
      <div className="doc-total"><span>Total HT <b>{money(ht / 100)}</b></span><span>TVA <b>{f.vat === '' ? 'à choisir' : money(tax / 100)}</b></span>{stamp > 0 && <span>Timbre <b>{money(stamp / 100)}</b></span>}<strong>{f.vat === '' ? '—' : money((ht + tax + stamp) / 100)}</strong></div>
    </Modal>
  );
}

// ───────── Nouvelle décharge ─────────
export function ReceiptModal({ client, payment, onClose, onDone }: { client: any; payment: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ payer: client.contact_name || client.name, payer_id: '', receiver: payment.by_name || '', object: [payment.label, payment.contract_no && `contrat N° ${payment.contract_no}`].filter(Boolean).join(' · '), date: today() });
  const field = (k: keyof typeof f, label: string) => <label className="field"><span>{label}</span><input className="input" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>;
  const create = async () => {
    setBusy(true);
    try {
      const d = await api('/finance/docs', { method: 'POST', body: { ...f, kind: 'decharge', prospect_id: client.id, source: payment.key } });
      toast(`Décharge ${d.number} créée`); onDone(); onClose();
      pdf(d).catch((e) => toast(e.message, true));
    } catch (e: any) { toast(e.message, true); setBusy(false); }
  };
  return (
    <Modal wide title={`Décharge · ${client.name}`} onClose={onClose} footer={<><button className="btn btn-ghost" onClick={onClose}>Annuler</button><button className="btn btn-primary" disabled={busy} onClick={create}>Créer la décharge</button></>}>
      <div className="fin-sum"><div><span>Reçu en espèces</span><b>{fmtDA(payment.amount)}</b></div><div><span>Date du paiement</span><b>{fmtDate(payment.date)}</b></div></div>
      <div className="doc-grid">{field('payer', 'Argent versé par')}{field('payer_id', 'N° de sa pièce d’identité (facultatif)')}{field('receiver', 'Argent reçu par')}
        <label className="field"><span>Date de la décharge</span><input className="input" type="date" max={today()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
        <div className="full">{field('object', 'Motif')}</div></div>
      <p className="muted-line">Imprimez-la en deux exemplaires et faites signer les deux personnes. À utiliser seulement si l’argent a été reçu en espèces.</p>
    </Modal>
  );
}

// Un document dans une liste : le télécharger ou l'annuler
export function DocRow({ d, onDone, withClient }: { d: any; onDone: () => void; withClient?: boolean }) {
  const run = useAction(); const toast = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  return (
    <div className={`doc-row ${d.cancelled ? 'off' : ''}`}>
      <div className="fin-line">
        <div><b>{KIND[d.kind]} {d.number}</b> {d.cancelled && <span className="badge danger">Annulée</span>}{withClient && <span className="doc-client">{d.client_name}</span>}
          <span className="sub">{[fmtDate(d.doc_date), d.label, d.by_name && `par ${d.by_name}`].filter(Boolean).join(' · ')}</span>
          {d.cancelled && <span className="sub">Motif : {d.cancel_reason}{d.cancelled_name && ` (${d.cancelled_name})`}</span>}</div>
        <div className="fin-amount"><b>{fmtDA(d.total)}</b></div>
      </div>
      <div className="doc-actions"><button className="btn btn-dark btn-xs" onClick={() => pdf(d).catch((e) => toast(e.message, true))}>Télécharger le PDF</button>
        {!d.cancelled && !open && <button className="btn btn-ghost btn-xs" onClick={() => setOpen(true)}>Annuler ce document</button>}</div>
      {open && !d.cancelled && <div className="doc-cancel"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Motif de l’annulation" placeholder="Pourquoi l’annuler ? Ex. erreur de montant" />
        <button className="btn btn-primary btn-sm" onClick={() => run(() => api(`/finance/docs/${d.id}/cancel`, { method: 'PUT', body: { reason } }), 'Document annulé', () => { setOpen(false); onDone(); })}>Confirmer</button>
        <button className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>Garder</button></div>}
    </div>
  );
}

export function DocsTab({ kind, setKind }: { kind: string; setKind: (k: string) => void }) {
  const { data, error, reload } = useData<any[]>('/finance/docs');
  const [search, setSearch] = useState('');
  const [company, setCompany] = useState(false);
  if (error) return <Empty>{error}</Empty>;
  if (!data) return null;
  const rows = data.filter((d) => (!kind || d.kind === kind) && plain(`${d.number} ${d.client_name} ${d.label}`).includes(plain(search.trim())));
  return (
    <>
      <div className="filters">
        <input className="input dossier-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Rechercher un document" placeholder="Rechercher : numéro, client…" />
        <select className="select" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type de document"><option value="">Factures et décharges</option><option value="facture">Factures</option><option value="decharge">Décharges</option></select>
        <button className="btn btn-ghost btn-sm" onClick={() => setCompany(true)}>Informations de l’agence</button>
      </div>
      {!rows.length ? <Empty>{data.length ? 'Aucun document ne correspond.' : 'Aucun document pour l’instant. Ouvrez un client dans l’onglet « Clients » pour faire une facture ou une décharge.'}</Empty>
        : <div className="card">{rows.map((d) => <DocRow key={d.id} d={d} withClient onDone={reload} />)}</div>}
      {company && <CompanyModal onClose={() => setCompany(false)} />}
    </>
  );
}
export const exportDocs = (kind: string) => download(`/finance/export/docs${qs({ kind })}`, 'factures-decharges.csv');
