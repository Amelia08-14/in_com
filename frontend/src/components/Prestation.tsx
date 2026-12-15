'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Une commande = un dossier. Ajouter une prestation à un client en cours (service ponctuel ou abonnement),
// ou séparer un service déjà mélangé à une autre prestation : contrats, paiements et tâches ne se cumulent jamais.
import { useState } from 'react';
import { Modal, useData, useToast } from '@/components/ui';
import CustomOffer, { EMPTY_CUSTOM, ServiceLines, lineTotal, type ServiceLine } from '@/components/CustomOffer';
import { api, fmtDA, fmtDate } from '@/lib/api';
import { SERVICE_TYPE } from '@/lib/labels';

const MODES: [string, string][] = [['bureau', 'Au bureau'], ['terrain', 'Sur le terrain'], ['virement', 'Virement']];
const ONE_OFF = Object.entries(SERVICE_TYPE).filter(([k]) => k !== 'abonnement');

export function AddPrestation({ client, onClose, onDone }: { client?: { id: number; name: string }; onClose: () => void; onDone: (id: number) => void }) {
  const toast = useToast();
  const { data: clients } = useData<any[]>(client ? null : '/clients');
  const { data: offers } = useData<any[]>('/offers');
  const [prospect, setProspect] = useState<any>(client?.id || '');
  const [kind, setKind] = useState<'service' | 'abonnement'>('service');
  const [type, setType] = useState('graphisme');
  const [lines, setLines] = useState<ServiceLine[]>([]);
  const [offerId, setOfferId] = useState('');
  const [custom, setCustom] = useState<any>(EMPTY_CUSTOM);
  const [months, setMonths] = useState(3);
  const [launch, setLaunch] = useState('');
  const [plan, setPlan] = useState('');
  const [amount, setAmount] = useState<any>('');
  const [mode, setMode] = useState('bureau');
  const [busy, setBusy] = useState(false);
  const abo = kind === 'abonnement';
  const { data: found } = useData<any[]>(abo && prospect ? `/dossiers/abonnements-en-cours?prospect_id=${prospect}` : null);
  const running = abo && prospect ? found || [] : [];
  const [second, setSecond] = useState(false);
  const monthly = offerId === 'custom' ? Number(custom.price_month) || 0 : Number(offers?.find((o) => String(o.id) === offerId)?.price_month) || 0;
  const total = abo ? monthly * months + (offerId === 'custom' ? lineTotal(custom.items) : 0) : lineTotal(lines);
  const due = plan === 'complet' ? total : plan === 'mensuel' ? monthly : Number(amount) || 0;
  const plans: [string, string][] = [['', 'Pas encore payé'], ['complet', 'Tout payé'], ...(abo && months > 1 ? [['mensuel', 'Premier mois payé'] as [string, string]] : []), ['acompte', 'Une partie payée']];
  const ready = !!prospect && (!running.length || second) && total > 0 && (!plan || (due > 0 && due <= total)) && (abo ? !!offerId : lines.every((l) => l.label.trim()));
  const pickKind = (k: 'service' | 'abonnement') => { setKind(k); setPlan(''); };
  async function save() {
    setBusy(true);
    try {
      const r = await api('/dossiers/prestation', { body: {
        prospect_id: prospect, kind, launch_date: launch || null,
        ...(abo ? { offer_id: offerId, engagement_months: months, second_subscription: second, ...(offerId === 'custom' ? { custom } : {}) } : { service_type: type, items: lines }),
        pay: plan ? { plan, amount: due, payment_mode: mode } : null,
      } });
      toast(`Prestation ajoutée · contrat N° ${r.contract_no}${plan ? ' · paiement enregistré' : ' · à encaisser'}`);
      onClose(); onDone(r.id);
    } catch (e: any) { toast(e.message, true); setBusy(false); }
  }
  return (
    <Modal title={client ? `Nouvelle prestation · ${client.name}` : 'Nouvelle prestation'} onClose={onClose} wide
      footer={<><button className="btn btn-ghost" onClick={onClose}>Annuler</button><button className="btn btn-primary" disabled={!ready || busy} onClick={save}>Ajouter</button></>}>
      {!client && <label className="field"><span>Client</span><select className="select" value={prospect} onChange={(e) => { setProspect(e.target.value); setSecond(false); }}><option value="">Choisir…</option>{clients?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
      <div className="plan-choice" role="radiogroup" aria-label="Type de prestation">
        <button type="button" role="radio" aria-checked={!abo} className={abo ? '' : 'on'} onClick={() => pickKind('service')}><b>Service ponctuel</b><small>Logo, site, shooting, reel…</small></button>
        <button type="button" role="radio" aria-checked={abo} className={abo ? 'on' : ''} onClick={() => pickKind('abonnement')}><b>Abonnement</b><small>Une offre chaque mois</small></button>
      </div>
      {running.length > 0 && <div className="dup-alert" role="alert">
        <b>Ce client a déjà un abonnement en cours</b>
        {running.map((r) => <div key={r.id} className="dup-line">
          <span>{r.contract_no ? `N° ${r.contract_no} · ` : ''}{r.offer || r.title}{r.engagement_months ? ` · ${r.engagement_months} mois` : ''}{r.engagement_end ? ` · jusqu’au ${fmtDate(r.engagement_end)}` : ''}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { onClose(); onDone(r.id); }}>Ouvrir ce dossier</button>
        </div>)}
        <small>{running.some((r) => r.mixed) ? 'Il est mélangé à un service : utilisez « Séparer » dans ce dossier, sans recréer l’abonnement.' : 'Pour un paiement, une date de lancement ou une correction, modifiez ce dossier. En créer un autre ferait payer le client deux fois.'}</small>
        <label className="split-line"><input type="checkbox" checked={second} onChange={(e) => setSecond(e.target.checked)} /> C’est bien un deuxième abonnement, en plus du premier</label>
      </div>}
      {abo ? <>
        <div className="grid-2">
          <label className="field"><span>Offre</span><select className="select" value={offerId} onChange={(e) => setOfferId(e.target.value)}>
            <option value="">Choisir…</option>{offers?.filter((o) => o.active !== 0).map((o) => <option key={o.id} value={o.id}>{o.name} · {fmtDA(o.price_month)} / mois</option>)}<option value="custom">Formule sur mesure</option>
          </select></label>
          <label className="field"><span>Durée</span><select className="select" value={months} onChange={(e) => { setMonths(Number(e.target.value)); setPlan(''); }}>{[1, 3, 6, 12].map((m) => <option key={m} value={m}>{m} mois</option>)}</select></label>
        </div>
        {offerId === 'custom' && <CustomOffer c={custom} setC={setCustom} />}
      </> : <>
        <label className="field"><span>Métier</span><select className="select" value={type} onChange={(e) => setType(e.target.value)}>{ONE_OFF.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <ServiceLines title="Que commande le client ?" lines={lines} setLines={setLines} />
      </>}
      <label className="field"><span>Lancement souhaité (laissez vide pour démarrer tout de suite)</span><input className="input" type="date" value={launch} onChange={(e) => setLaunch(e.target.value)} /></label>
      {total > 0 && <>
        <p style={{ margin: 0 }}>Montant de cette prestation : <b>{fmtDA(total)}</b>{abo && ` (${months} mois × ${fmtDA(monthly)})`}</p>
        <div className="reason-list" role="radiogroup" aria-label="Paiement">{plans.map(([k, l]) => <button type="button" key={k} role="radio" aria-checked={plan === k} className={`chip-btn ${plan === k ? 'on' : ''}`} onClick={() => setPlan(k)}>{l}</button>)}</div>
        {plan && <div className="grid-2">
          <label className="field"><span>Montant encaissé (DA)</span><input className="input" type="number" min={1} max={total} value={plan === 'acompte' ? amount : due} disabled={plan !== 'acompte'} onChange={(e) => setAmount(e.target.value)} /></label>
          <label className="field"><span>Mode</span><select className="select" value={mode} onChange={(e) => setMode(e.target.value)}>{MODES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div>}
      </>}
    </Modal>
  );
}

// Dossier où un service ponctuel et un abonnement sont mélangés : on les sépare sans rien perdre
export function SplitCard({ d, onDone }: { d: any; onDone: (id: number) => void }) {
  const toast = useToast();
  const abo = Number(d.offer?.price_month) > 0;
  const months = Number(d.engagement_months) || 1;
  const paid = Number(d.paid_total) || 0;
  const [open, setOpen] = useState(false);
  const [ids, setIds] = useState<number[]>(abo ? d.items.map((i: any) => i.id) : []);
  const total = d.items.filter((i: any) => ids.includes(i.id)).reduce((s: number, i: any) => s + i.total, 0);
  const [typed, setTyped] = useState<string | null>(null);
  const moved = typed === null ? Math.min(total, paid) : Number(typed) || 0;
  const [plan, setPlan] = useState(abo && months > 1 ? 'mensuel' : d.payment_plan || 'complet');
  const [busy, setBusy] = useState(false);
  const restTotal = Number(d.contract_total) - total;
  async function split() {
    setBusy(true);
    try {
      const r = await api(`/dossiers/${d.id}/split`, { body: { item_ids: ids, paid_amount: moved, rest_plan: plan } });
      toast('Prestations séparées : chacune a son contrat, ses paiements et ses tâches');
      onDone(r.id);
    } catch (e: any) { toast(e.message, true); setBusy(false); }
  }
  return (
    <div className="card">
      <h2>Deux commandes dans ce dossier ?</h2>
      <p className="progress-line" style={{ margin: '0 0 10px' }}>Si {d.items.map((i: any) => i.label).join(', ')} et {abo ? 'l’abonnement' : 'les autres services'} sont des achats différents, séparez-les : leurs paiements et leurs tâches ne se mélangeront plus.</p>
      {!open ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(true)}>Séparer</button> : (
        <div className="report-form">
          <div className="field"><span>À mettre dans un dossier à part</span>
            {d.items.map((i: any) => <label key={i.id} className="split-line"><input type="checkbox" checked={ids.includes(i.id)} onChange={() => { setIds(ids.includes(i.id) ? ids.filter((x) => x !== i.id) : [...ids, i.id]); setTyped(null); }} /> {i.quantity > 1 ? `${i.quantity} × ` : ''}{i.label} · {fmtDA(i.total)}</label>)}
          </div>
          <div className="grid-2">
            <label className="field"><span>Déjà payé pour ces services (DA)</span><input className="input" type="number" min={0} max={Math.min(total, paid)} value={moved} onChange={(e) => setTyped(e.target.value)} /></label>
            <label className="field"><span>Paiement du reste</span><select className="select" value={plan} onChange={(e) => setPlan(e.target.value)}>{abo && months > 1 && <option value="mensuel">Chaque mois</option>}<option value="complet">En une fois</option><option value="acompte">Acompte puis solde</option></select></label>
          </div>
          <div className="split-preview">
            <div><b>Dossier à part</b><span>{fmtDA(total)} · payé {fmtDA(moved)}{total > moved ? ` · reste ${fmtDA(total - moved)}` : ' · soldé'}</span></div>
            <div><b>{abo ? `${d.offer.name}, ${months} mois` : 'Ce dossier'}</b><span>{fmtDA(restTotal)} · payé {fmtDA(paid - moved)}{restTotal > paid - moved ? ` · reste ${fmtDA(restTotal - paid + moved)}` : ' · soldé'}</span></div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}><button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>Annuler</button><button type="button" className="btn btn-primary btn-sm" disabled={busy || !ids.length || moved > total || moved > paid || (!abo && ids.length === d.items.length)} onClick={split}>Séparer ces commandes</button></div>
        </div>
      )}
      {d.payments?.length > 0 && open && <small style={{ color: 'var(--muted)' }}>Encaissements actuels : {d.payments.map((p: any) => `${fmtDA(p.amount)} le ${fmtDate(p.paid_at)}`).join(' · ')}. Le total encaissé ne change pas.</small>}
    </div>
  );
}
