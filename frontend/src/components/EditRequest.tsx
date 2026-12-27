'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Espace client : modifier une demande de devis déjà envoyée, puis redemander un devis.
// Les lignes déjà là repartent avec leur numéro : le serveur garde leur prix. Les nouvelles sont au prix du site.
import { useEffect, useState } from 'react';
import { Modal, useToast } from '@/components/ui';
import { NetworkPicker, toNetworks } from '@/components/CustomOffer';
import { api, fmtDA } from '@/lib/api';

const QUOTAS = [['posts_month', 'Posts par mois'], ['stories_month', 'Stories par mois'], ['reels_month', 'Reels par mois']] as const;

export default function EditRequest({ code, onClose, onDone }: { code: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [d, setD] = useState<{ cart: any; offers: any[]; services: any[]; devis: any[] } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [formula, setFormula] = useState(''); // '' aucune, 'custom' formule sur mesure, sinon code du pack
  const [mine, setMine] = useState<any>({ posts_month: 0, stories_month: 0, reels_month: 0, networks: [] }); // formule composée par le client, chiffrée par l'équipe
  const [months, setMonths] = useState(6);
  const [qty, setQty] = useState<Record<string, number>>({}); // services du site, par numéro
  const [on, setOn] = useState<Record<string, boolean>>({}); // prestations sur devis
  const [kept, setKept] = useState<Record<number, boolean>>({}); // lignes écrites par l'équipe
  const [message, setMessage] = useState('');

  useEffect(() => {
    Promise.all([api(`/my/carts/${encodeURIComponent(code)}`), api<any[]>('/public/offers'), api<any[]>('/public/services'), api<any[]>('/public/devis')]).then(([cart, offers, services, devis]) => {
      const f = cart.items.find((i: any) => ['offer', 'custom'].includes(i.kind));
      setFormula(f ? (f.kind === 'custom' ? 'custom' : f.ref) : '');
      if (f?.months) setMonths(f.months);
      if (f?.kind === 'custom') setMine({ posts_month: f.posts_month || 0, stories_month: f.stories_month || 0, reels_month: f.reels_month || 0, networks: toNetworks(f.networks) });
      setQty(Object.fromEntries(cart.items.filter((i: any) => i.kind === 'service' && i.ref !== 'libre').map((i: any) => [i.ref, i.quantity])));
      setOn(Object.fromEntries(cart.items.filter((i: any) => i.kind === 'devis').map((i: any) => [i.ref, true])));
      setKept(Object.fromEntries(cart.items.map((i: any) => [i.id, true])));
      setMessage(cart.message || '');
      setD({ cart, offers, services, devis });
    }).catch((e) => setError(e.message));
  }, [code]);

  if (!d) return <Modal title={`Modifier ma demande ${code}`} onClose={onClose}><p style={{ margin: 0 }}>{error || 'Chargement…'}</p></Modal>;
  const { cart, offers, services, devis } = d;
  const items: any[] = cart.items;
  const custom = items.find((i) => i.kind === 'custom');
  const oldOffer = items.find((i) => i.kind === 'offer');
  // Lignes hors catalogue : écrites par le conseiller, ou service retiré du site depuis
  const own = items.filter((i) => i.kind === 'service' && (i.ref === 'libre' || !services.some((s) => String(s.id) === i.ref)));
  const inCart = (kind: string, ref: string) => items.find((i) => i.kind === kind && i.ref === ref);
  const priceOf = (s: any) => inCart('service', String(s.id))?.unit_price ?? s.price;

  const lines: any[] = [];
  // Formule sur mesure inchangée : elle garde le prix fixé par l'équipe. Modifiée : elle repart sans prix.
  const same = !!custom && custom.months === months && QUOTAS.every(([k]) => (custom[k] || 0) === mine[k]) && toNetworks(custom.networks).sort().join() === [...mine.networks].sort().join();
  const empty = formula === 'custom' && !QUOTAS.some(([k]) => mine[k] > 0);
  if (formula === 'custom') lines.push(same ? { id: custom.id } : { kind: 'custom', months, ...mine });
  else if (formula) lines.push(oldOffer?.ref === formula && oldOffer.months === months ? { id: oldOffer.id } : { kind: 'offer', ref: formula, months });
  for (const s of services) { const n = qty[s.id] || 0; const old = inCart('service', String(s.id)); if (n) lines.push(old ? { id: old.id, quantity: n } : { kind: 'service', ref: s.id, quantity: n }); }
  for (const i of own) if (kept[i.id]) lines.push({ id: i.id });
  for (const x of devis) if (on[x.ref]) { const old = inCart('devis', x.ref); lines.push(old ? { id: old.id } : { kind: 'devis', ref: x.ref }); }

  const pack = offers.find((o) => o.code === formula);
  const monthly = formula === 'custom' ? (same && custom.unit_price) || 0 : formula && oldOffer?.ref === formula && oldOffer.months === months ? oldOffer.unit_price : pack?.price_month || 0;
  const once = services.reduce((s, x) => s + (qty[x.id] || 0) * priceOf(x), 0) + own.reduce((s, i) => s + (kept[i.id] ? i.total : 0), 0);
  const quote = devis.some((x) => on[x.ref]);

  async function send() {
    setBusy(true);
    try { await api(`/my/carts/${encodeURIComponent(code)}`, { method: 'PUT', body: { items: lines, message } }); toast('Demande modifiée : votre conseiller vous prépare un nouveau devis'); onDone(); }
    catch (e: any) { toast(e.message, true); setBusy(false); }
  }
  return (
    <Modal title={`Modifier ma demande ${code}`} onClose={onClose} wide footer={<>
      <span className="req-total">{[monthly > 0 && `${fmtDA(monthly)} / mois`, once > 0 && `${fmtDA(once)} ponctuel`, formula === 'custom' && !monthly && 'formule sur mesure à chiffrer', quote && 'prestations sur devis'].filter(Boolean).join(' + ') || 'Demande vide'}<small>Montants HT, confirmés par votre conseiller</small></span>
      <button type="button" className="btn btn-primary" disabled={busy || !lines.length || empty} onClick={send}>Demander un nouveau devis</button></>}>
      {cart.status === 'devis_envoye' && <div className="notice">Le devis déjà reçu sera remplacé par un nouveau.</div>}
      <div className="grid-2">
        <label className="field"><span>Formule</span><select className="select" value={formula} onChange={(e) => { setFormula(e.target.value); if (e.target.value !== 'custom' && ![3, 6].includes(months)) setMonths(6); }}>
          <option value="">Sans formule</option>
          {oldOffer && !offers.some((o) => o.code === oldOffer.ref) && <option value={oldOffer.ref}>{oldOffer.label}</option>}
          {offers.map((o) => <option key={o.code} value={o.code}>{o.name} · {fmtDA(o.price_month)} / mois</option>)}
          <option value="custom">Sur mesure : je compose ma formule</option>
        </select></label>
        {formula && <label className="field"><span>Durée</span><select className="select" value={months} onChange={(e) => setMonths(Number(e.target.value))}>{formula === 'custom' && <option value={1}>1 mois</option>}<option value={3}>3 mois</option><option value={6}>6 mois</option>{formula === 'custom' && <option value={12}>12 mois</option>}</select></label>}
      </div>
      {formula === 'custom' && <div className="req-mine">
        <div className="req-quotas">{QUOTAS.map(([k, label]) => { const set = (v: number) => setMine({ ...mine, [k]: Math.max(0, Math.min(200, v || 0)) }); return (
          <div key={k} className="field"><span>{label}</span><span className="req-qty"><button type="button" disabled={!mine[k]} onClick={() => set(mine[k] - 1)} aria-label={`Moins : ${label}`}>−</button>
            <input className="input" type="number" inputMode="numeric" min={0} max={200} value={mine[k] || ''} placeholder="0" aria-label={label} onChange={(e) => set(parseInt(e.target.value, 10))} />
            <button type="button" onClick={() => set(mine[k] + 1)} aria-label={`Plus : ${label}`}>+</button></span></div>); })}</div>
        <NetworkPicker value={mine.networks} onChange={(networks) => setMine({ ...mine, networks })} />
        <small>{empty ? 'Indiquez au moins un nombre de posts, de stories ou de reels.' : same && custom.unit_price ? `Prix proposé par votre conseiller : ${fmtDA(custom.unit_price)} / mois.` : 'Votre conseiller fixe le prix de cette formule dans le nouveau devis. Ajoutez ci-dessous un shooting, un site ou un autre service si besoin.'}</small>
      </div>}
      {own.length > 0 && <fieldset className="req-list"><legend>Proposé par votre conseiller</legend>
        {own.map((i) => <label key={i.id}><input type="checkbox" checked={!!kept[i.id]} onChange={(e) => setKept({ ...kept, [i.id]: e.target.checked })} /><span>{i.label}{i.quantity > 1 && ` × ${i.quantity}`}<small>{fmtDA(i.total)}</small></span></label>)}</fieldset>}
      <fieldset className="req-list"><legend>Services à la carte</legend>
        {services.map((s) => { const n = qty[s.id] || 0; const set = (v: number) => setQty({ ...qty, [s.id]: Math.max(0, Math.min(50, v)) }); return (
          <div key={s.id} className={n ? 'on' : ''}><span>{s.name}<small>{fmtDA(priceOf(s))}{s.unit ? ` / ${s.unit}` : ''}</small></span>
            <span className="req-qty" role="group" aria-label={`Quantité, ${s.name}`}><button type="button" disabled={!n} onClick={() => set(n - 1)} aria-label={`Retirer un ${s.name}`}>−</button><output>{n}</output><button type="button" onClick={() => set(n + 1)} aria-label={`Ajouter un ${s.name}`}>+</button></span></div>); })}</fieldset>
      <fieldset className="req-list"><legend>Prestations sur devis</legend>
        {devis.map((x) => <label key={x.ref}><input type="checkbox" checked={!!on[x.ref]} onChange={(e) => setOn({ ...on, [x.ref]: e.target.checked })} /><span>{x.label}</span></label>)}</fieldset>
      <label className="field"><span>Vos précisions</span><textarea className="textarea" rows={3} maxLength={2000} value={message} placeholder="Ce que vous voulez améliorer, vos délais, vos questions" onChange={(e) => setMessage(e.target.value)} /></label>
    </Modal>
  );
}
