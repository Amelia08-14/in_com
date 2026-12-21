'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// « Client signé » : les mêmes champs depuis le reporting, un deal gagné ou un devis.
// La formule est un pack du catalogue ou une formule sur mesure (posts, stories, reels, services, prix).
// La formule est obligatoire ; le contrat (photo ou PDF) et les documents peuvent être ajoutés plus tard dans le dossier. Le numéro de contrat est proposé automatiquement
// (dernier numéro + 1) ; l'accès du client à son espace est créé dans la foulée avec son e-mail.
import { useEffect } from 'react';
import { useData } from '@/components/ui';
import CustomOffer, { EMPTY_CUSTOM, ServiceLines, customReady } from '@/components/CustomOffer';
import { PendingFiles } from '@/components/ClientFiles';
import { AccessResult } from '@/components/ClientAccess';
import { fmtDA, fmtDate, type FileRow } from '@/lib/api';
import { SERVICE_TYPE } from '@/lib/labels';

export type Sign = {
  offer_id: string; service_type: string; engagement_months: string; documents_url: string; custom: any; extras: any[];
  contract_no: string; client_email: string; files: FileRow[];
};
export const EMPTY_SIGN: Sign = { offer_id: '', service_type: 'abonnement', engagement_months: '6', documents_url: '', custom: EMPTY_CUSTOM, extras: [], contract_no: '', client_email: '', files: [] };
export const ENGAGEMENTS = [1, 3, 6, 12];
export const signReady = (s: Sign) => !!s.offer_id && (s.offer_id !== 'custom' || customReady(s.custom));
// Corps envoyé à l'API : la formule sur mesure n'est jointe que si elle est choisie
export const signBody = (s: Sign) => ({
  offer_id: s.offer_id, service_type: s.service_type, engagement_months: s.engagement_months, documents_url: s.documents_url,
  contract_no: s.contract_no, client_email: s.client_email, file_ids: s.files.map((f) => f.id),
  ...(s.offer_id === 'custom' ? { custom: s.custom } : { extras: s.extras }),
});

// Après l'enregistrement : numéro de contrat retenu et accès client à transmettre
export function SignedResult({ signed }: { signed: any }) {
  if (!signed) return null;
  return (
    <div className="signed-result">
      <p className="contract-badge">Contrat N° <b>{signed.contractNo}</b></p>
      <AccessResult r={signed.access} />
    </div>
  );
}

export default function SignFields({ value, onChange, email }: { value: Sign; onChange: (s: Sign) => void; email?: string | null }) {
  const { data: offers } = useData<any[]>('/offers');
  const { data: contracts } = useData<any>('/contracts/last');
  const set = (k: keyof Sign) => (e: any) => onChange({ ...value, [k]: e.target.value });
  // Numéro proposé : le prochain libre ; e-mail : celui de la fiche s'il est connu
  useEffect(() => {
    if (contracts?.next && !value.contract_no) onChange({ ...value, contract_no: String(contracts.next), client_email: value.client_email || email || '' });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contracts?.next]);
  return (
    <div className="sign-box">
      <h3>Client signé</h3>
      <div className="grid-2">
        <label className="field"><span>Formule signée *</span>
          <select className={`select ${!value.offer_id ? 'required-missing' : ''}`} value={value.offer_id} onChange={set('offer_id')}>
            <option value="" disabled>Choisir une offre ou le sur mesure…</option>
            {offers?.filter((o) => o.active !== 0).map((o) => <option key={o.id} value={o.id}>Offre {o.name} · {fmtDA(o.price_month)} / mois</option>)}
            <option value="custom">Formule sur mesure (posts, stories, reels, services et prix au choix)</option>
          </select>
        </label>
        <label className="field"><span>Période d’engagement *</span>
          <select className="select" value={value.engagement_months} onChange={set('engagement_months')}>
            {ENGAGEMENTS.map((m) => <option key={m} value={m}>{m} mois</option>)}
          </select>
        </label>
        <label className="field"><span>N° du contrat *</span>
          <input className="input" inputMode="numeric" value={value.contract_no} onChange={(e) => onChange({ ...value, contract_no: e.target.value.replace(/\D/g, '') })} />
          <small className="field-hint">
            {contracts?.last ? <>Dernier contrat : N° {contracts.last.contract_no} ({contracts.last.client_name}, {fmtDate(contracts.last.created_at)}). Prochain libre : <b>N° {contracts.next}</b>.</> : <>Premier contrat numéroté : N° {contracts?.next || 1}.</>}
          </small>
        </label>
        <label className="field"><span>E-mail du client (son accès à l’espace client)</span>
          <input className="input" type="email" value={value.client_email} onChange={set('client_email')} placeholder="contact@entreprise.dz" />
        </label>
        <label className="field"><span>Prestation</span>
          <select className="select" value={value.service_type} onChange={set('service_type')}>
            {Object.entries(SERVICE_TYPE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
      </div>
      {value.offer_id === 'custom' && <CustomOffer c={value.custom} setC={(c) => onChange({ ...value, custom: c })} />}
      {value.offer_id && value.offer_id !== 'custom' && (
        <ServiceLines title="Services en plus de l’offre (facultatif)" lines={value.extras} setLines={(extras) => onChange({ ...value, extras })} />
      )}
      <div className="field">
        <span>Contrat signé et documents (registre de commerce, agrément) · facultatif, vous pourrez les ajouter plus tard dans le dossier</span>
        <PendingFiles value={value.files} onChange={(files) => onChange({ ...value, files })} />
      </div>
      <p className="progress-line" style={{ margin: 0 }}>Le dossier est créé avec ce numéro de contrat, le client reçoit son accès à l’espace client et le recouvrement reçoit « Encaisser ». Dès le paiement confirmé, l’équipe est attribuée et la production démarre.</p>
    </div>
  );
}
