'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Demande de devis saisie par l'équipe pour un prospect ou un client de l'Univers (Ventes, ou juste après « Nouveau client »)
import { Fragment, useEffect, useState } from 'react';
import { Modal, useAction, useData } from '@/components/ui';
import { api, API_URL, fmtDA } from '@/lib/api';
import { useMe } from '@/lib/me';
import { BY_SALES } from '@/lib/labels';
import QuoteSend from '@/components/QuoteSend';
import { NetworkPicker, toNetworks } from '@/components/CustomOffer';

// Une formule par devis : un pack du catalogue (offer) ou une formule sur mesure (custom : quotas et prix choisis)
type Line = { kind: 'offer' | 'service' | 'devis' | 'custom'; ref: string; label: string; description?: string; months?: number; quantity: number; price: number;
  posts_month?: number; stories_month?: number; reels_month?: number; networks?: string[] };
const FORMULA = ['offer', 'custom'];

// Demande de devis saisie par un commercial pour un prospect ou un client de l'Univers
// edit : un devis déjà enregistré, dont on corrige les lignes et les prix (tant qu'il n'est pas signé)
export default function NewQuote({ onClose, onDone, initial = null, edit = null }: { onClose: () => void; onDone: () => void; initial?: any; edit?: any }) {
  const run = useAction();
  const me = useMe();
  const [name, setName] = useState(edit ? edit.company || edit.name : initial?.name || '');
  const [matches, setMatches] = useState<any[]>([]);
  const [picked, setPicked] = useState<any>(edit ? { id: edit.prospect_id, name: edit.company || edit.name, phone: edit.phone } : initial);
  const [lines, setLines] = useState<Line[]>(() => (edit?.items || []).map((i: any) => ({
    kind: i.kind, ref: i.ref === 'libre' ? `libre-${i.id}` : i.ref, label: i.kind === 'custom' ? 'Formule sur mesure' : i.kind === 'offer' ? i.label.replace(/, \d+ mois$/, '') : i.label, description: i.description || '', months: i.months || undefined, quantity: i.quantity, price: i.unit_price,
    posts_month: i.posts_month || 0, stories_month: i.stories_month || 0, reels_month: i.reels_month || 0, networks: toNetworks(i.networks),
  })));
  const [message, setMessage] = useState(edit?.message || '');
  // Service écrit à la main (hors catalogue)
  const [free, setFree] = useState({ label: '', quantity: 1, price: 0 });
  const addFree = () => {
    if (free.label.trim().length < 2 || !free.price) return;
    setLines((prev) => [...prev, { kind: 'service', ref: `libre-${Date.now()}`, label: free.label.trim(), quantity: Math.max(1, free.quantity), price: free.price }]);
    setFree({ label: '', quantity: 1, price: 0 });
  };
  const [saved, setSaved] = useState<{ id: number; code: string } | null>(null);
  const { data: offers } = useData<any[]>('/offers');
  const { data: services } = useData<any[]>('/services');
  const [devis, setDevis] = useState<any[]>([]);
  useEffect(() => { fetch(`${API_URL}/public/devis`).then((r) => r.json()).then(setDevis).catch(() => {}); }, []);
  useEffect(() => {
    if (picked || name.length < 2) { setMatches([]); return; }
    const t = setTimeout(() => api(`/prospects/lookup?name=${encodeURIComponent(name)}`).then(setMatches).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [name, picked]);
  const add = (l: Line) => setLines((prev) => {
    const base = FORMULA.includes(l.kind) ? prev.filter((x) => !FORMULA.includes(x.kind)) : prev;
    return base.some((x) => x.kind === l.kind && x.ref === l.ref) ? base : [...base, l];
  });
  const setLine = (i: number, patch: Partial<Line>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const total = lines.filter((l) => l.kind === 'service' || l.kind === 'devis').reduce((sum, l) => sum + l.price * l.quantity, 0);
  const offer = lines.find((l) => FORMULA.includes(l.kind));
  const customOk = !lines.some((l) => (l.kind === 'custom' && (!l.price || !((l.posts_month || 0) + (l.stories_month || 0) + (l.reels_month || 0)))) || (l.ref.startsWith('libre') && (!l.price || l.label.trim().length < 2)) || (l.kind === 'devis' && l.label.trim().length < 2));

  const submit = () => run(async () => {
    const r = await api(edit ? `/carts/${edit.id}/items` : '/carts', { method: edit ? 'PUT' : 'POST', body: { prospect_id: picked.id, message, items: lines.map(({ kind, ref, label, description, months, quantity, price, posts_month, stories_month, reels_month, networks }) => (
      kind === 'custom' ? { kind, ref, description, months, quantity, unit_price: price, posts_month, stories_month, reels_month, networks }
        : ref.startsWith('libre') ? { kind, ref: 'libre', label, description, quantity, unit_price: price } : kind === 'devis' ? { kind, ref, label, description, quantity, unit_price: price } : { kind, ref, description, months, quantity })) } });
    if (edit) onClose(); else setSaved(r);
  }, edit ? 'Devis modifié' : 'Demande de devis enregistrée', onDone);

  return (
    <Modal wide title={edit ? `Modifier le devis ${edit.code}` : 'Nouvelle demande de devis'} onClose={onClose}
      footer={saved ? <button className="btn btn-dark" onClick={onClose}>Fermer</button> : <>
        <button className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button className="btn btn-primary" disabled={!picked || !lines.length || !customOk} onClick={submit}>{edit ? 'Enregistrer les modifications' : 'Enregistrer la demande'}</button>
      </>}>
      {saved ? <>
        <div className="effects">
          <div>✓ Demande enregistrée avec le code <b>{saved.code}</b>.</div>
          <div>Le client suit l’avancement sur <a className="link" href={`/suivi/${saved.code}`} target="_blank" rel="noreferrer">in-com-dz.com/suivi/{saved.code}</a>. Vous en êtes le conseiller.</div>
        </div>
        <QuoteSend id={saved.id} onSent={onDone} />
      </> : <>
        <label className="field"><span>Prospect ou client (fiche de l’Univers)</span>
          <input className="input" value={name} autoFocus={!initial && !edit} disabled={!!edit} placeholder="Commencez à taper le nom…" onChange={(e) => { setName(e.target.value); setPicked(null); }} />
        </label>
        {!picked && matches.length > 0 && (
          <div className="table-wrap"><table className="t"><tbody>
            {matches.map((m) => (
              <tr key={m.id} className="click" onClick={() => { setPicked(m); setName(m.name); }}>
                <td><b>{m.name}</b><span className="sub">{m.sector || '—'} · {m.phone || 'sans téléphone'}</span></td>
              </tr>
            ))}
          </tbody></table></div>
        )}
        {!picked && name.length >= 2 && matches.length === 0 && <p style={{ margin: 0, fontSize: 13.5, color: 'var(--muted)' }}>Aucune fiche à ce nom : créez-la d’abord avec « + Nouveau client » (Dossiers clients), ou en déclarant un appel ou une visite dans Reporting.</p>}
        {picked && <div className="notice" style={{ background: 'var(--info-soft)', color: 'var(--navy)' }}>Demande pour <b>{picked.name}</b>{picked.phone ? ` · ${picked.phone}` : ''}</div>}
        {/* Client apporté par un commercial : on le signale, sans bloquer */}
        {picked && me.role === 'responsable_communication' && BY_SALES.includes(picked.source) && (
          <div className="notice" role="note">Ce client est arrivé par l’équipe commerciale{picked.commercial_name ? <> (<b>{picked.commercial_name}</b>)</> : ''}. Vérifiez qu’un devis n’est pas déjà en cours avec lui.</div>
        )}

        <div className="grid-3">
          <label className="field"><span>Formule : offre ou sur mesure</span>
            <select className="select" value="" onChange={(e) => {
              if (e.target.value === 'custom') { add({ kind: 'custom', ref: 'custom', label: 'Formule sur mesure', months: 6, quantity: 1, price: 0, posts_month: 0, stories_month: 0, reels_month: 0 }); return; }
              const o = offers?.find((x) => x.code === e.target.value);
              if (o) add({ kind: 'offer', ref: o.code, label: `Formule ${o.name}`, months: 6, quantity: 1, price: o.price_month });
            }}><option value="">Ajouter une formule…</option>{offers?.filter((o) => o.active).map((o) => <option key={o.id} value={o.code}>Pack {o.name} · {fmtDA(o.price_month)} / mois</option>)}
              <option value="custom">Formule sur mesure (posts, stories, reels et prix au choix)</option></select>
          </label>
          <label className="field"><span>Service à la carte</span>
            <select className="select" value="" onChange={(e) => {
              const sv = services?.find((x) => String(x.id) === e.target.value);
              if (sv) add({ kind: 'service', ref: String(sv.id), label: sv.name, quantity: 1, price: sv.price });
            }}><option value="">Ajouter un service…</option>{services?.filter((x) => x.active !== 0).map((x) => <option key={x.id} value={x.id}>{x.name} · {fmtDA(x.price)}</option>)}</select>
          </label>
          <label className="field"><span>Prestation sur devis</span>
            <select className="select" value="" onChange={(e) => {
              const d = devis.find((x) => x.ref === e.target.value);
              if (d) add({ kind: 'devis', ref: d.ref, label: d.label, quantity: 1, price: 0 });
            }}><option value="">Ajouter une prestation…</option>{devis.map((d) => <option key={d.ref} value={d.ref}>{d.label}</option>)}</select>
          </label>
        </div>
        <div className="free-line">
          <label className="field"><span>Service écrit à la main (hors catalogue)</span><input className="input" value={free.label} maxLength={160} onChange={(e) => setFree({ ...free, label: e.target.value })} placeholder="Ex. : Création d’un menu imprimé" onKeyDown={(e) => e.key === 'Enter' && addFree()} /></label>
          <label className="field"><span>Nombre</span><input className="input" type="number" min={1} value={free.quantity} onChange={(e) => setFree({ ...free, quantity: Math.max(1, Number(e.target.value) || 1) })} /></label>
          <label className="field"><span>Prix unitaire (DA)</span><input className="input" type="number" min={0} value={free.price || ''} onChange={(e) => setFree({ ...free, price: Math.max(0, Number(e.target.value) || 0) })} onKeyDown={(e) => e.key === 'Enter' && addFree()} /></label>
          <button type="button" className="btn btn-dark" disabled={free.label.trim().length < 2 || !free.price} onClick={addFree}>+ Ajouter</button>
        </div>

        {lines.length > 0 && (
          <div className="table-wrap"><table className="t">
            <thead><tr><th>Article</th><th>Détail</th><th>Montant</th><th></th></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <Fragment key={`${l.kind}-${l.ref}`}>
                <tr className={l.kind === 'offer' ? undefined : 'has-desc'}>
                  <td>{l.kind === 'devis' || l.ref.startsWith('libre')
                    ? <input className="input quote-label" aria-label="Nom de la prestation" value={l.label} maxLength={160} onChange={(e) => setLine(i, { label: e.target.value })} />
                    : <b>{l.label}</b>}</td>
                  <td>
                    {l.kind === 'offer' && <select className="select" style={{ height: 32 }} value={l.months} onChange={(e) => setLine(i, { months: Number(e.target.value) })}><option value={3}>3 mois</option><option value={6}>6 mois</option></select>}
                    {l.kind === 'custom' && (
                      <div className="custom-line">
                        {([['posts_month', 'Posts / mois'], ['stories_month', 'Stories / mois'], ['reels_month', 'Reels / mois']] as const).map(([k, lab]) => (
                          <label key={k}><span>{lab}</span><input className="input" type="number" min={0} value={l[k] || 0} onChange={(e) => setLine(i, { [k]: Math.max(0, Number(e.target.value) || 0) })} /></label>
                        ))}
                        <label><span>Prix / mois (DA)</span><input className="input" type="number" min={0} value={l.price || 0} onChange={(e) => setLine(i, { price: Math.max(0, Number(e.target.value) || 0) })} /></label>
                        <label><span>Durée</span><select className="select" value={l.months} onChange={(e) => setLine(i, { months: Number(e.target.value) })}><option value={1}>1 mois</option><option value={3}>3 mois</option><option value={6}>6 mois</option><option value={12}>12 mois</option></select></label>
                      </div>
                    )}
                    {l.kind === 'custom' && <NetworkPicker value={l.networks || []} onChange={(networks) => setLine(i, { networks })} />}
                    {(l.kind === 'service' || l.kind === 'devis') && <span className="qty-price">
                      <input className="input" style={{ height: 32, width: 72 }} type="number" min={1} aria-label="Nombre" value={l.quantity} onChange={(e) => setLine(i, { quantity: Math.max(1, Number(e.target.value) || 1) })} />
                      {(l.kind === 'devis' || l.ref.startsWith('libre')) && <><span>×</span><input className="input" style={{ height: 32, width: 110 }} type="number" min={0} aria-label="Prix unitaire" placeholder="Prix" value={l.price || ''} onChange={(e) => setLine(i, { price: Math.max(0, Number(e.target.value) || 0) })} /><span>DA</span></>}
                    </span>}
                  </td>
                  <td>{l.kind === 'devis' && !l.price ? 'Prix à indiquer' : FORMULA.includes(l.kind) ? `${fmtDA(l.price)} / mois` : fmtDA(l.price * l.quantity)}</td>
                  <td><button className="btn btn-ghost btn-xs" onClick={() => setLines(lines.filter((_, k) => k !== i))}>Retirer</button></td>
                </tr>
                {l.kind !== 'offer' && <tr><td colSpan={4} className="quote-desc">
                  <label className="field"><span>Description, visible par le client (facultatif)</span>
                    <textarea className="textarea" rows={5} maxLength={1000} value={l.description || ''} onChange={(e) => setLine(i, { description: e.target.value })} placeholder="Ce que comprend la prestation : livrables, nombre de propositions, retouches, formats, délais…" /></label>
                </td></tr>}
                </Fragment>
              ))}
            </tbody>
          </table></div>
        )}
        {lines.some((l) => l.kind === 'custom') && !customOk && <p className="form-err" style={{ margin: 0 }}>Formule sur mesure : indiquez au moins un nombre de posts, stories ou reels, et le prix mensuel.</p>}
        {(offer || total > 0) && <p style={{ margin: 0, fontSize: 14 }}>{offer && <>Abonnement : <b>{fmtDA(offer.price)} / mois</b> sur {offer.months} mois. </>}{total > 0 && <>Services : <b>{fmtDA(total)}</b>.</>} Les prix sont recalculés à l’enregistrement.</p>}
        {lines.some((l) => l.kind === 'devis' && !l.price) && <p style={{ margin: 0, fontSize: 13.5, color: 'var(--muted)' }}>Indiquez le prix de chaque prestation pour pouvoir envoyer le devis. Vous pouvez aussi l’enregistrer maintenant et le chiffrer plus tard.</p>}
        <label className="field"><span>Précisions (visibles par l’équipe)</span><textarea className="textarea" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Besoin du client, délais, budget…" /></label>
      </>}
    </Modal>
  );
}

// Étapes posées à la main avant la signature. Ensuite le devis suit son dossier :
// « Client signé » → paiement confirmé (en production) → livré, sans action sur le panier.
