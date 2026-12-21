'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Ajouter un client directement : pour les clients qui n'arrivent ni par le site ni par les commerciaux
// (recommandation, réseau IN GROUP, direction…). On note d'où il vient, puis on lui fait un devis ou on déclare la signature.
import { useState } from 'react';
import { Modal, useToast } from '@/components/ui';
import SignFields, { EMPTY_SIGN, SignedResult, signBody, signReady, type Sign } from '@/components/SignFields';
import NewQuote from '@/components/NewQuote';
import { api } from '@/lib/api';

export const NEW_CLIENT_ROLES = ['admin', 'responsable_communication', 'responsable_commercial'];
const SOURCES: [string, string][] = [['recommandation', 'Recommandation'], ['reseau', 'Réseau IN GROUP'], ['direction', 'Direction'], ['site', 'Site web'], ['sedentaire', 'Un commercial'], ['autre', 'Autre']];
const DETAIL: Record<string, string> = { recommandation: 'Recommandé par', reseau: 'Quelle société du groupe ?', autre: 'Précisez', direction: 'Qui ? (facultatif)', site: 'Précisez (facultatif)', sedentaire: 'Quel commercial ? (facultatif)' };
const NEXT: [string, string, string][] = [
  ['devis', 'Lui faire un devis', 'La fiche est créée, puis le devis s’ouvre.'],
  ['signe', 'Il a déjà signé', 'Choisissez la formule : le dossier est créé, à encaisser. Contrat et documents peuvent attendre.'],
  ['fiche', 'Enregistrer la fiche', 'À recontacter plus tard.'],
];

export default function NewClient({ onClose, onDone }: { onClose: () => void; onDone: (prospectId?: number) => void }) {
  const toast = useToast();
  const [f, setF] = useState({ name: '', contact_name: '', phone: '', email: '', specialty: '', address: '' });
  const [source, setSource] = useState('');
  const [detail, setDetail] = useState('');
  const [next, setNext] = useState('devis');
  const [sign, setSign] = useState<Sign>(EMPTY_SIGN);
  const [busy, setBusy] = useState(false);
  const [dup, setDup] = useState('');
  const [quoteFor, setQuoteFor] = useState<any>(null);
  const [signed, setSigned] = useState<any>(null);
  const set = (k: string) => (e: any) => { setF({ ...f, [k]: e.target.value }); setDup(''); };
  const needDetail = ['recommandation', 'reseau', 'autre'].includes(source);
  const ready = f.name.trim().length >= 2 && !!(f.phone.trim() || f.email.trim()) && !!source && (!needDetail || detail.trim().length >= 2) && (next !== 'signe' || signReady(sign));

  async function save(force = false) {
    setBusy(true);
    try {
      const r = await api('/clients/new', { body: { prospect: f, source, source_detail: detail, next: next === 'signe' ? 'signe' : 'fiche', force, ...(next === 'signe' ? signBody(sign) : {}) } });
      if (next === 'devis') { toast(`Fiche de ${f.name} créée`); setQuoteFor(r.prospect); }
      else if (next === 'signe') { toast(`${f.name} est client : contrat N° ${r.signed?.contractNo}`); setSigned(r.signed); onDone(r.prospect_id); }
      else { toast(`Fiche de ${f.name} créée`); onDone(r.prospect_id); onClose(); }
    } catch (e: any) {
      if (/déjà dans le CRM/.test(e.message)) setDup(e.message); else toast(e.message, true);
    } finally { setBusy(false); }
  }

  if (quoteFor) return <NewQuote initial={quoteFor} onClose={() => { onDone(quoteFor.id); onClose(); }} onDone={() => onDone(quoteFor.id)} />;
  return (
    <Modal wide title="Nouveau client" onClose={onClose}
      footer={signed ? <button className="btn btn-dark" onClick={onClose}>Fermer</button> : <>
        <button className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button className="btn btn-primary" disabled={!ready || busy} onClick={() => save(false)}>{busy ? 'Enregistrement…' : next === 'devis' ? 'Créer et faire le devis' : next === 'signe' ? 'Créer le client signé' : 'Enregistrer la fiche'}</button>
      </>}>
      {signed ? <SignedResult signed={signed} /> : <>
        <p className="progress-line" style={{ margin: 0 }}>Pour un client qui n’arrive ni par le site ni par un commercial : recommandation, réseau du groupe, direction…</p>
        <div className="grid-2">
          <label className="field"><span>Entreprise ou client *</span><input className="input" value={f.name} onChange={set('name')} autoFocus /></label>
          <label className="field"><span>Personne à contacter</span><input className="input" value={f.contact_name} onChange={set('contact_name')} /></label>
          <label className="field"><span>Téléphone</span><input className="input" type="tel" value={f.phone} onChange={set('phone')} placeholder="05 / 06 / 07…" /></label>
          <label className="field"><span>E-mail</span><input className="input" type="email" value={f.email} onChange={set('email')} /></label>
          <label className="field"><span>Activité</span><input className="input" value={f.specialty} onChange={set('specialty')} placeholder="Ex. : restaurant, clinique…" /></label>
          <label className="field"><span>Adresse</span><input className="input" value={f.address} onChange={set('address')} /></label>
        </div>
        <small className="sub">Un téléphone ou un e-mail est obligatoire.</small>
        <div className="field"><span>D’où vient ce client ? *</span>
          <div className="reason-list" role="radiogroup" aria-label="Provenance du client">
            {SOURCES.map(([k, l]) => <button type="button" key={k} role="radio" aria-checked={source === k} className={`chip-btn ${source === k ? 'on' : ''}`} onClick={() => setSource(k)}>{l}</button>)}
          </div>
        </div>
        {source && <label className="field"><span>{DETAIL[source]}{needDetail ? ' *' : ''}</span><input className="input" value={detail} maxLength={160} onChange={(e) => setDetail(e.target.value)} placeholder={source === 'reseau' ? 'Ex. : IN ACADEMY' : source === 'recommandation' ? 'Ex. : M. Benali, client depuis 2025' : ''} /></label>}
        <div className="field"><span>Et ensuite ?</span>
          <div className="next-list" role="radiogroup" aria-label="Étape suivante">
            {NEXT.map(([k, l, d]) => <button type="button" key={k} role="radio" aria-checked={next === k} className={`chip-btn ${next === k ? 'on' : ''}`} onClick={() => setNext(k)}><b>{l}</b><small>{d}</small></button>)}
          </div>
        </div>
        {next === 'signe' && <SignFields value={sign} onChange={setSign} email={f.email || null} />}
        {dup && <div className="dup-alert" role="alert"><p>{dup}</p><button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => save(true)}>C’est un autre client : créer quand même</button></div>}
      </>}
    </Modal>
  );
}
