'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react';
import { Badge, Empty, Modal, PageHead, Tabs, useAction, useData } from '@/components/ui';
import { api, API_URL, fmtDA, fmtDate } from '@/lib/api';
import { useMe } from '@/lib/me';
import { CART_STATUS } from '@/lib/labels';
import NextStep, { type Step } from '@/components/NextStep';
import SignFields, { EMPTY_SIGN, SignedResult, signBody, signReady, type Sign } from '@/components/SignFields';
import { EMPTY_CUSTOM, toNetworks } from '@/components/CustomOffer';
import QuoteSend from '@/components/QuoteSend';
import NewQuote from '@/components/NewQuote';

const FORMULA = ['offer', 'custom'];

const NEXT: Record<string, string[]> = {
  recue: ['contactee', 'annulee'],
  contactee: ['devis_envoye', 'annulee'],
  devis_envoye: ['annulee'],
};

function cartStep(c: any): Step {
  const who = c.company || c.name;
  switch (c.status) {
    case 'recue': if (String(c.events?.at(-1)?.note || '').startsWith('Demande modifiée par le client')) return { title: 'Refaire le devis', you: `${who} a modifié sa demande : le détail est dans l’historique. Vérifiez les lignes et les prix, puis renvoyez le devis.`, then: 'le client reçoit le nouveau devis.' };
      return { title: 'Appeler le client', you: `Appelez ${who}${c.phone ? ` au ${c.phone}` : ''} sous 24 h, puis passez à « Client contacté ».`, then: 'le client voit l’étape sur sa page de suivi.' };
    case 'contactee': return { title: 'Envoyer le devis', you: 'Envoyez le devis au client par e-mail ou WhatsApp : il passe à « Devis envoyé ». S’il accepte tout de suite, cliquez « Client signé ».', then: 'le client est prévenu que son devis est prêt.' };
    case 'devis_envoye': return { title: 'Obtenir la signature', you: 'Relancez le client. Quand il accepte, cliquez « Client signé » avec la formule et les documents.', then: 'le dossier est créé et le recouvrement reçoit « Encaisser ».' };
    case 'confirmee': return { tone: 'wait', title: 'Paiement attendu', you: 'Le recouvrement encaisse et confirme le paiement dans le dossier. Rien à faire sur ce devis.', then: 'l’équipe est attribuée, la production démarre et ce devis passe « En production » tout seul.' };
    case 'en_production': return { tone: 'wait', title: 'En production', you: 'L’équipe produit ; le client valide chaque contenu.', then: 'quand tout est produit, le devis passe « Livrée » et vous êtes prévenu.' };
    case 'livree': return { tone: 'done', title: 'Livré', you: 'Appelez le client pour son avis et proposez la suite (extra, renouvellement).' };
    default: return { tone: 'done', title: 'Devis clôturé' };
  }
}

function CartModal({ id, onClose, onDone }: { id: number; onClose: () => void; onDone: () => void }) {
  const run = useAction();
  const { data: c, reload } = useData<any>(`/carts/${id}`);
  const { data: offers } = useData<any[]>('/offers');
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState(false);
  const [version, setVersion] = useState(0);
  const [signing, setSigning] = useState(false);
  const [sign, setSign] = useState<Sign>(EMPTY_SIGN);
  const [signed, setSigned] = useState<any>(null);
  const move = (status: string) =>
    run(() => api(`/carts/${id}/status`, { body: { status, note } }), `Statut : ${CART_STATUS[status][0]}`, () => { setNote(''); reload(); onDone(); });
  const startSign = () => {
    // La formule du devis est reprise d'office : pack, ou formule sur mesure avec ses quotas et ses services
    const sur = c?.items.find((i: any) => i.kind === 'custom');
    if (sur) {
      setSign({ ...EMPTY_SIGN, offer_id: 'custom', engagement_months: String(sur.months || 6), custom: {
        ...EMPTY_CUSTOM, posts_month: sur.posts_month || 0, stories_month: sur.stories_month || 0, reels_month: sur.reels_month || 0, price_month: sur.unit_price, networks: toNetworks(sur.networks),
        items: c.items.filter((i: any) => i.kind === 'service').map((i: any) => ({ service_id: i.ref === 'libre' ? '' : i.ref, label: i.label, quantity: i.quantity, unit_price: i.unit_price })),
      } });
    } else if (!c?.items.some((i: any) => i.kind === 'offer') && c?.items.some((i: any) => i.kind === 'service')) {
      // Devis sans abonnement (logo, vidéo…) : ses services et leurs prix deviennent la commande signée
      setSign({ ...EMPTY_SIGN, offer_id: 'custom', service_type: 'graphisme', custom: {
        ...EMPTY_CUSTOM, items: c.items.filter((i: any) => i.kind === 'service').map((i: any) => ({ service_id: i.ref === 'libre' ? '' : i.ref, label: i.label, quantity: i.quantity, unit_price: i.unit_price })) } });
    } else {
      const pack = c?.items.find((i: any) => i.kind === 'offer');
      const o = offers?.find((x) => x.code === pack?.ref);
      setSign({ ...EMPTY_SIGN, offer_id: o ? String(o.id) : '', engagement_months: String(pack?.months || 6) });
    }
    setSigning(true);
  };
  if (editing && c) return <NewQuote edit={c} onClose={() => setEditing(false)} onDone={() => { reload(); setVersion(version + 1); onDone(); }} />;
  return (
    <Modal wide title={c ? `Panier ${c.code}` : 'Panier'} onClose={onClose}>
      {c && (
        <div style={{ display: 'grid', gap: 18 }}>
          <div className="grid-2">
            <div><b>{c.name}</b>{c.company && <> · {c.company}</>}<span className="sub" style={{ display: "block" }}>{[c.phone, c.email].filter(Boolean).join(' · ')}</span></div>
            <div style={{ textAlign: 'right' }}><Badge map={CART_STATUS} value={c.status} /><span className="sub" style={{ display: "block" }}>{c.assigned_name ? `Conseiller : ${c.assigned_name}` : 'Pas encore de conseiller'}</span></div>
          </div>
          {(c.client_type || c.client_activity) && (
            <dl className="kv">
              <dt>Compte</dt><dd>{c.client_type === 'entreprise' ? 'Entreprise' : 'Particulier'}{c.client_activity && c.client_activity !== 'Particulier' && ` · ${c.client_activity}`}</dd>
              {(c.client_address || c.client_city) && <><dt>Adresse</dt><dd>{[c.client_address, c.client_city].filter(Boolean).join(', ')}</dd></>}
              {(c.client_website || c.client_social) && <><dt>En ligne</dt><dd>{[c.client_website, c.client_social].filter(Boolean).map((l: string) => <a key={l} className="link" href={l} target="_blank" rel="noreferrer" style={{ marginRight: 10 }}>{l.replace(/^https?:\/\//, '')}</a>)}</dd></>}
              {(c.client_nif || c.client_rc) && <><dt>NIF / RC</dt><dd>{[c.client_nif, c.client_rc].filter(Boolean).join(' · ')}</dd></>}
            </dl>
          )}
          {c.message && <p style={{ color: 'var(--muted)', margin: 0 }}>« {c.message} »</p>}
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Article</th><th>Qté</th><th>Prix</th><th>Total</th></tr></thead>
              <tbody>
                {c.items.map((i: any) => (
                  <tr key={i.id}>
                    <td><b>{i.label}</b><span className="sub">{i.kind === 'offer' ? 'Offre' : i.kind === 'custom' ? 'Formule sur mesure' : i.kind === 'devis' ? 'Sur devis' : 'Service'}</span>{i.description && <span className="sub item-desc">{i.description}</span>}</td>
                    <td>{i.quantity}</td>
                    <td>{i.kind === 'devis' || !i.unit_price ? 'Sur devis' : FORMULA.includes(i.kind) ? `${fmtDA(i.unit_price)} / mois` : fmtDA(i.unit_price)}</td>
                    <td>{i.kind === 'devis' || !i.unit_price ? '—' : fmtDA(i.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {c.status !== 'annulee' && !signing && <QuoteSend id={id} version={version} onSent={() => { reload(); onDone(); }} onEdit={() => setEditing(true)} />}
          <div>
            <h4 style={{ margin: '0 0 8px' }}>Historique, visible par le client sur sa page de suivi</h4>
            <ol style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>
              {c.events.map((e: any, k: number) => (
                <li key={k}><Badge map={CART_STATUS} value={e.status} /> <span style={{ color: 'var(--muted)', fontSize: 13 }}>{fmtDate(e.created_at, true)}{e.user_name && ` · ${e.user_name}`}</span>{e.note && <div style={{ fontSize: 14 }}>{e.note}</div>}</li>
              ))}
            </ol>
          </div>
          <NextStep step={cartStep(c)}>
            {['recue', 'contactee', 'devis_envoye'].includes(c.status) && !signing && !c.items.some((i: any) => i.kind === 'custom' && !i.unit_price) && <button className="btn btn-ok btn-sm" onClick={startSign}>Client signé</button>}
          </NextStep>
          {signing && (
            <div style={{ display: 'grid', gap: 10 }}>
              <SignFields value={sign} onChange={setSign} email={c.email} />
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-ghost" onClick={() => setSigning(false)}>Annuler</button>
                <button className="btn btn-primary" disabled={!signReady(sign)} onClick={() => run(async () => { const r = await api(`/carts/${id}/sign`, { body: signBody(sign) }); setSigned(r.signed); },
                  'Client signé : dossier créé, le recouvrement encaisse', () => { setSigning(false); reload(); onDone(); })}>Enregistrer la signature</button>
              </div>
            </div>
          )}
          <SignedResult signed={signed} />
          {NEXT[c.status] && !signing && (
            <div style={{ display: 'grid', gap: 10 }}>
              <label className="field"><span>Note pour le client (facultative)</span>
                <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex. : devis envoyé par e-mail, rendez-vous fixé mardi à 10 h" />
              </label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {NEXT[c.status].map((s) => (
                  <button key={s} className={`btn ${s === 'annulee' ? 'btn-ghost' : 'btn-primary'}`} onClick={() => move(s)}>
                    {s === 'annulee' ? 'Annuler le panier' : `Passer à « ${CART_STATUS[s][0]} »`}
                  </button>
                ))}
              </div>
            </div>
          )}
          <p style={{ fontSize: 13, color: 'var(--muted)', margin: 0 }}>Lien de suivi du client : <a className="link" href={`/suivi/${c.code}`} target="_blank" rel="noreferrer">/suivi/{c.code}</a></p>
        </div>
      )}
    </Modal>
  );
}

export default function Paniers() {
  const me = useMe();
  const run = useAction();
  const [quote, setQuote] = useState(false);
  const [tab, setTab] = useState('actifs');
  const { data: rows, reload } = useData<any[]>('/carts');
  const [open, setOpen] = useState<number | null>(null);
  const active = rows?.filter((r) => !['livree', 'annulee'].includes(r.status)) || [];
  const shown = tab === 'actifs' ? active : rows?.filter((r) => ['livree', 'annulee'].includes(r.status)) || [];
  return (
    <>
      <PageHead title="Paniers et devis" sub="Paniers envoyés depuis le site et demandes de devis saisies par l’équipe. Chaque changement de statut est visible par le client sur sa page de suivi."
        actions={<button className="btn btn-primary" onClick={() => setQuote(true)}>+ Demande de devis</button>} />
      <Tabs value={tab} onChange={setTab} items={[['actifs', 'En cours', active.length], ['clos', 'Clôturés']]} />
      {rows && shown.length === 0 ? <Empty>Aucun panier ici.</Empty> : (
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Code</th><th>Client</th><th>Contenu</th><th>Mensuel</th><th>Ponctuel</th><th>Statut</th><th>Reçu le</th>{me.role === 'admin' && <th />}</tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} onClick={() => setOpen(r.id)} style={{ cursor: 'pointer' }}>
                  <td><b style={{ fontFamily: 'var(--font-mono, monospace)' }}>{r.code}</b></td>
                  <td>{r.company || r.name}<span className="sub">{r.phone}{r.created_by_name ? ` · saisi par ${r.created_by_name}` : ' · site'}</span></td>
                  <td style={{ maxWidth: 340, fontSize: 13.5, color: 'var(--muted)' }}>{r.summary}</td>
                  <td>{r.total_monthly ? fmtDA(r.total_monthly) : '—'}</td>
                  <td>{r.total_once ? fmtDA(r.total_once) : '—'}</td>
                  <td><Badge map={CART_STATUS} value={r.status} />{Number(r.client_edited) === 1 && <> <span className="badge warn">Modifiée par le client</span></>}{r.assigned_name && <span className="sub">{r.assigned_name}</span>}</td>
                  <td>{fmtDate(r.created_at, true)}</td>
                  {me.role === 'admin' && <td onClick={(e) => e.stopPropagation()}>
                    <button className="btn btn-ghost btn-xs danger-text" onClick={() => confirm(`Supprimer le panier ${r.code} ? Le client ne pourra plus le suivre.`) && run(() => api(`/carts/${r.id}`, { method: 'DELETE' }), 'Panier supprimé', reload)}>Supprimer</button>
                  </td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <CartModal id={open} onClose={() => setOpen(null)} onDone={reload} />}
      {quote && <NewQuote onClose={() => setQuote(false)} onDone={reload} />}
    </>
  );
}
