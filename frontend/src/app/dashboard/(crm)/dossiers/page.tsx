'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react';
import { Badge, Modal, PageHead, Tabs, useAction, useData, useToast, Empty } from '@/components/ui';
import { API_URL, api, fmtDA, fmtDate, getToken } from '@/lib/api';
import { useMe } from '@/lib/me';
import NewClient, { NEW_CLIENT_ROLES } from '@/components/NewClient';
import { CC_STANDBY, DOSSIER_FLOW, DOSSIER_STATUS, PAYMENT_STATUS, ROLE_LABELS, SERVICE_TYPE, TASK_STATUS, SOURCE_LABEL } from '@/lib/labels';
import NextStep, { type Step } from '@/components/NextStep';
import EditorialCalendar from '@/components/EditorialCalendar';
import AdminDocs from '@/components/AdminDocs';
import JournalBox, { dayStr } from '@/components/Journal';
import { AddPrestation, SplitCard } from '@/components/Prestation';
import SuspendBar, { SuspendClient } from '@/components/Suspension';
import CustomOffer, { ServiceLines, toNetworks } from '@/components/CustomOffer';
import ClientFiles from '@/components/ClientFiles';
import ClientAccess from '@/components/ClientAccess';

const PROD_ROLES = ['graphiste', 'community_manager', 'photographe', 'developpeur', 'media_buyer'];

// Corriger la fiche du client (nom, contact, coordonnées, provenance) : responsables et direction
const CLIENT_EDITORS = ['admin', 'responsable_communication', 'responsable_commercial'];
function EditClient({ c, onClose, onDone }: { c: any; onClose: () => void; onDone: () => void }) {
  const run = useAction();
  const [f, setF] = useState({ name: c.name || '', contact_name: c.contact_name || '', phone: c.phone || '', email: c.email || '', specialty: c.specialty || '', address: c.address || '', maps_url: c.maps_url || '', source: c.source || 'sedentaire', source_detail: c.source_detail || '' });
  const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const ok = f.name.trim().length >= 2 && !!(f.phone.trim() || f.email.trim());
  async function save() {
    setBusy(true);
    const body: any = { ...f };
    // E-mail vidé : on ne touche pas à l'identifiant de l'espace client
    if (!f.email.trim()) delete body.email;
    if (!(await run(() => api(`/prospects/${c.id}`, { method: 'PATCH', body }), 'Fiche du client mise à jour', () => { onDone(); onClose(); }))) setBusy(false);
  }
  return (
    <Modal wide title={`Modifier la fiche · ${c.name}`} onClose={onClose}
      footer={<><button className="btn btn-ghost" onClick={onClose}>Annuler</button><button className="btn btn-primary" disabled={!ok || busy} onClick={save}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button></>}>
      <div className="grid-2">
        <label className="field"><span>Entreprise ou client *</span><input className="input" value={f.name} maxLength={160} onChange={set('name')} /></label>
        <label className="field"><span>Personne à contacter</span><input className="input" value={f.contact_name} maxLength={120} onChange={set('contact_name')} /></label>
        <label className="field"><span>Téléphone</span><input className="input" type="tel" value={f.phone} maxLength={40} onChange={set('phone')} /></label>
        <label className="field"><span>E-mail</span><input className="input" type="email" value={f.email} maxLength={160} onChange={set('email')} /></label>
        <label className="field"><span>Activité</span><input className="input" value={f.specialty} maxLength={120} onChange={set('specialty')} /></label>
        <label className="field"><span>Adresse</span><input className="input" value={f.address} maxLength={255} onChange={set('address')} /></label>
        <label className="field"><span>Lien Google Maps</span><input className="input" value={f.maps_url} maxLength={500} onChange={set('maps_url')} placeholder="https://maps.app.goo.gl/…" /></label>
        <label className="field"><span>Provenance</span><select className="select" value={f.source} onChange={set('source')}>{Object.entries(SOURCE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      </div>
      <label className="field"><span>Apporté par (recommandation, société du groupe…)</span><input className="input" value={f.source_detail} maxLength={160} onChange={set('source_detail')} /></label>
      {c.email && f.email.trim().toLowerCase() !== String(c.email).toLowerCase() && f.email.trim() && <p className="notice" style={{ margin: 0 }}>Le client se connectera désormais à son espace avec <b>{f.email.trim()}</b>. Son mot de passe ne change pas : prévenez-le.</p>}
      <small className="sub">Un téléphone ou un e-mail est obligatoire. Ce que le client écrit dans son espace (« Mon profil ») reste à part.</small>
    </Modal>
  );
}

// Coordonnées du client : chaque collaborateur attribué peut le joindre directement
function ClientCard({ c, onDone }: { c: any; onDone: () => void }) {
  const me = useMe();
  const [editing, setEditing] = useState(false);
  const phone = c.phone || c.account_phone;
  const email = c.email || c.account_email;
  return (
    <div className="client-card">
      <div className="client-card-head"><h3>Coordonnées du client</h3>{CLIENT_EDITORS.includes(me.role) && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(true)}>Modifier</button>}</div>
      {editing && <EditClient c={c} onClose={() => setEditing(false)} onDone={onDone} />}
      <dl className="kv">
        <dt>Entreprise</dt><dd>{c.name}{c.activity && c.activity !== 'Particulier' ? ` · ${c.activity}` : c.specialty ? ` · ${c.specialty}` : ''}{c.company && c.company !== c.name && <span className="sub">Nom dans son espace : {c.company}</span>}</dd>
        <dt>Provenance</dt><dd>{SOURCE_LABEL[c.source] || '—'}{c.source_detail ? ` · ${c.source_detail}` : ''}</dd>
        <dt>Contact</dt><dd>{c.contact_name || '—'}</dd>
        <dt>Téléphone</dt><dd>{phone ? <a className="link" href={`tel:${phone.replace(/\s/g, '')}`}>{phone}</a> : '—'}</dd>
        <dt>E-mail</dt><dd>{email ? <a className="link" href={`mailto:${email}`}>{email}</a> : '—'}</dd>
        <dt>Adresse</dt><dd>{[c.address, c.city].filter(Boolean).join(', ') || '—'}{c.maps_url && <> · <a className="link" href={c.maps_url} target="_blank" rel="noreferrer">Maps</a></>}</dd>
        {(c.website || c.social_url) && <><dt>En ligne</dt><dd>{[c.website, c.social_url].filter(Boolean).map((l: string) => <a key={l} className="link" href={l} target="_blank" rel="noreferrer" style={{ marginRight: 10 }}>{l.replace(/^https?:\/\//, '')}</a>)}</dd></>}
        {c.documents_url && <><dt>Lien donné à la signature</dt><dd><a className="link" href={c.documents_url} target="_blank" rel="noreferrer" style={{ wordBreak: 'break-all' }}>{c.documents_url.replace(/^https?:\/\//, '').slice(0, 60)}</a><span className="sub">Ancien lien : les documents se déposent maintenant ci-dessous.</span></dd></>}
      </dl>
    </div>
  );
}

// Résumé lisible du lancement automatique de la production après le paiement
function launchText(l: any) {
  if (!l) return '';
  const team = (l.added || []).map((a: any) => `${a.name} (${ROLE_LABELS[a.role] || a.role})`).join(', ');
  return [
    'Production lancée',
    team && `équipe attribuée : ${team}`,
    l.created ? `${l.created} tâche${l.created > 1 ? 's' : ''} créée${l.created > 1 ? 's' : ''} aujourd’hui` : 'les tâches arrivent le prochain jour ouvré',
    l.missing?.length && `à attribuer à la main : ${l.missing.join(', ')}`,
  ].filter(Boolean).join(' · ');
}

// Correction du dossier (direction, responsable communication) : formule, montant, statut
function EditDossier({ d, onDone }: { d: any; onDone: () => void }) {
  const toast = useToast();
  const { data: offers } = useData<any[]>('/offers');
  const isCustom = !!d.offer?.custom_dossier_id;
  const [f, setF] = useState<any>({ contract_no: d.contract_no ?? '', offer_id: isCustom ? 'custom' : (d.offer_id || (d.items?.length ? 'none' : '')), launch_date: d.launch_date ? String(d.launch_date).slice(0, 10) : '', amount: d.amount || 0, engagement_months: d.engagement_months || '', payment_status: d.payment_status || 'en_attente', payment_mode: d.payment_mode || 'bureau', service_type: d.service_type, status: d.status, note: '' });
  // Pack : services en plus du pack (les services du dossier quand ce n'est pas une formule sur mesure)
  const [extras, setExtras] = useState<any[]>(isCustom ? [] : (d.items || []).map((i: any) => ({ service_id: i.service_id ? String(i.service_id) : '', label: i.label, quantity: i.quantity, unit_price: i.unit_price })));
  const [custom, setCustom] = useState<any>({
    posts_month: isCustom ? d.offer.posts_month : 0, stories_month: isCustom ? d.offer.stories_month : 0, reels_month: isCustom ? d.offer.reels_month : 0,
    price_month: isCustom ? d.offer.price_month : 0, networks: isCustom ? toNetworks(d.offer.networks) : [],
    items: (d.items || []).map((i: any) => ({ service_id: i.service_id ? String(i.service_id) : '', label: i.label, quantity: i.quantity, unit_price: i.unit_price })),
  });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const flow = DOSSIER_FLOW.includes(d.status) ? DOSSIER_FLOW : [...DOSSIER_FLOW, d.status];
  return (
    <div className="card">
      <h2>Modifier le dossier</h2>
      <div className="grid-3">
        <label className="field"><span>N° du contrat</span>
          <input className="input" inputMode="numeric" value={f.contract_no} onChange={(e) => setF({ ...f, contract_no: e.target.value.replace(/\D/g, '') })} placeholder="Numéro écrit sur le contrat" />
        </label>
        <label className="field"><span>Formule choisie *</span>
          <select className={`select ${!f.offer_id ? 'required-missing' : ''}`} value={f.offer_id} onChange={(e) => {
            const o = offers?.find((x) => String(x.id) === e.target.value);
            setF({ ...f, offer_id: e.target.value, amount: o && !Number(f.amount) ? o.price_month : f.amount });
          }}>
            <option value="" disabled>Choisir la formule…</option>
            {offers?.map((o) => <option key={o.id} value={o.id}>Offre {o.name} · {fmtDA(o.price_month)} / mois</option>)}
            <option value="custom">Formule sur mesure (posts, stories, reels, services et prix au choix)</option>
            <option value="none">Service ponctuel, sans abonnement (logo, site, shooting…)</option>
          </select>
        </label>
        <label className="field"><span>Lancement souhaité (si plus tard)</span><input className="input" type="date" value={f.launch_date} onChange={set('launch_date')} /></label>
        <label className="field"><span>Montant mensuel (DA)</span><input className="input" type="number" value={f.amount} onChange={set('amount')} /></label>
        <label className="field"><span>Statut du paiement (correction)</span>
          <select className="select" value={f.payment_status} onChange={set('payment_status')}>
            <option value="paye">Payé</option><option value="en_attente">Pas encore payé (annule un paiement saisi par erreur)</option><option value="non_paye">Non payé (impayé)</option>
          </select>
        </label>
        <label className="field"><span>Période d’engagement</span>
          <select className="select" value={f.engagement_months} onChange={set('engagement_months')}>
            <option value="">Non précisée</option>{[1, 3, 6, 12].map((m) => <option key={m} value={m}>{m} mois</option>)}
          </select>
        </label>
        <label className="field"><span>Mode de paiement</span>
          <select className="select" value={f.payment_mode} onChange={set('payment_mode')}><option value="bureau">Au bureau</option><option value="terrain">Sur le terrain</option><option value="virement">Virement</option></select>
        </label>
        <label className="field"><span>Type de prestation</span>
          <select className="select" value={f.service_type} onChange={set('service_type')}>{Object.entries(SERVICE_TYPE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </label>
        <label className="field"><span>Étape du dossier</span>
          <select className="select" value={f.status} onChange={set('status')}>{flow.map((k) => <option key={k} value={k}>{DOSSIER_STATUS[k]?.[0] || k}</option>)}</select>
        </label>
      </div>
      {f.offer_id === 'custom' && <CustomOffer c={custom} setC={setCustom} />}
      {f.offer_id && f.offer_id !== 'custom' && <div style={{ marginTop: 14 }}><ServiceLines title={f.offer_id === 'none' ? 'Services commandés' : 'Services en plus de l’offre'} lines={extras} setLines={setExtras} />
        {d.status !== 'signe' && <p className="progress-line" style={{ margin: '8px 0 0' }}>Le client commande autre chose ? Utilisez plutôt « + Ajouter une prestation » en haut du dossier : elle aura son propre contrat, ses paiements et ses tâches.</p>}</div>}
      {f.status !== d.status && (
        <label className="field" style={{ marginTop: 12 }}><span>Raison du changement d’étape (visible dans l’historique)</span><input className="input" value={f.note} onChange={set('note')} placeholder="Ex. : retour en création, le client a envoyé un nouveau logo" /></label>
      )}
      <button className="btn btn-primary" style={{ marginTop: 14 }} onClick={async () => {
        try {
          if (!f.offer_id) { toast('Choisissez la formule : une offre ou une formule sur mesure', true); return; }
          if (d.payment_status === 'paye' && f.payment_status !== 'paye'
            && !confirm('Annuler le paiement ? Les encaissements sont supprimés, le dossier revient « à encaisser » et les tâches pas encore commencées sont retirées.')) return;
          const body = { ...f, ...(f.offer_id === 'custom' ? { custom, amount: Number(f.amount) || Number(custom.price_month) || 0 } : { items: extras }) };
          const r = await api(`/dossiers/${d.id}`, { method: 'PATCH', body });
          toast(r.launch ? launchText(r.launch) : 'Dossier mis à jour');
          onDone();
        } catch (e: any) { toast(e.message, true); }
      }}>Enregistrer les modifications</button>
    </div>
  );
}

// Tâches précises du dossier : intitulé, consigne et échéance pour un collaborateur
// Les tâches de la formule sont automatiques : on le dit clairement, avec les quantités
function autoText(d: any) {
  const o = d.offer;
  const q = o ? [o.posts_month && `${o.posts_month} posts`, o.stories_month && `${o.stories_month} stories`, o.reels_month && `${o.reels_month} reels`].filter(Boolean).join(', ') : '';
  if (!o && d.items?.length) return 'Chaque service de ce dossier devient une tâche au paiement.';
  if (!o) return 'Tâches automatiques : choisissez d’abord la formule (offre ou sur mesure), le CRM répartira ensuite les tâches tout seul.';
  if (!q) return 'Cette formule n’a pas de quota mensuel : seuls ses services ponctuels deviennent des tâches, au paiement.';
  if (d.service_type === 'abonnement') return `Tâches du calendrier éditorial : ${q} par mois, répartis par le community manager sur les 4 semaines ; elles sont créées dès que le client valide le calendrier. Le formulaire ci-dessus ne sert qu’aux demandes en plus.`;
  if (d.status === 'signe') return `Dès le paiement confirmé, les services du dossier deviennent des tâches.`;
  return 'Les services du dossier sont des tâches ; le formulaire ci-dessus sert aux demandes en plus.';
}

function DossierTasks({ d, canCreate, onDone }: { d: any; canCreate: boolean; onDone: () => void }) {
  const run = useAction();
  const isAdmin = useMe().role === 'admin';
  const [open, setOpen] = useState(false);
  const { data: staff } = useData<any[]>(canCreate ? `/users?role=${PROD_ROLES.join(',')}${CC_STANDBY ? '' : ',charge_clientele'}` : null);
  const empty = { assigned_to: '', type: 'conception', theme: '', brief: '', due_date: new Date().toISOString().slice(0, 10), priority: 2 };
  const [f, setF] = useState<any>(empty);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <h4 style={{ fontSize: 15, margin: 0 }}>Tâches du client</h4>
        {canCreate && !open && <button className="btn btn-ghost btn-sm" onClick={() => setOpen(true)}>+ Tâche ponctuelle (hors formule)</button>}
      </div>
      <p className="progress-line" style={{ margin: '0 0 10px' }}>{autoText(d)}</p>
      {open && (
        <div className="card" style={{ marginBottom: 12 }}>
          <div className="grid-3">
            <label className="field"><span>Collaborateur</span>
              <select className="select" value={f.assigned_to} onChange={set('assigned_to')}>
                <option value="">Choisir…</option>
                {staff?.map((u) => <option key={u.id} value={u.id}>{u.name} · {ROLE_LABELS[u.role]}</option>)}
              </select>
            </label>
            <label className="field"><span>Type</span>
              <select className="select" value={f.type} onChange={set('type')}>
                <option value="conception">Conception</option><option value="story">Story</option><option value="reel">Reel</option>
                <option value="photo">Photo</option><option value="video">Vidéo</option><option value="dev">Développement</option>
              </select>
            </label>
            <label className="field"><span>Échéance</span><input className="input" type="date" value={f.due_date} onChange={set('due_date')} /></label>
          </div>
          <label className="field" style={{ marginTop: 10 }}><span>Intitulé</span><input className="input" value={f.theme} onChange={set('theme')} placeholder="Ex. : 3 posts promo Ramadan" /></label>
          <label className="field" style={{ marginTop: 10 }}><span>Consigne détaillée</span><textarea className="textarea" value={f.brief} onChange={set('brief')} placeholder="Formats, textes, couleurs, références, à qui envoyer…" /></label>
          <div style={{ display: 'flex', gap: 10, marginTop: 12, justifyContent: 'flex-end' }}>
            <button className="btn btn-ghost" onClick={() => setOpen(false)}>Annuler</button>
            <button className="btn btn-primary" disabled={!f.assigned_to || !f.theme} onClick={() => run(() => api('/tasks', { body: { ...f, dossier_id: d.id } }), 'Tâche envoyée au collaborateur', () => { setF(empty); setOpen(false); onDone(); })}>Envoyer la tâche</button>
          </div>
        </div>
      )}
      {d.tasks?.length ? (
        <div className="table-wrap"><table className="t">
          <thead><tr><th>Tâche</th><th>Collaborateur</th><th>Échéance</th><th>Statut</th>{isAdmin && <th />}</tr></thead>
          <tbody>
            {d.tasks.map((t: any) => (
              <tr key={t.id}>
                <td><b>{t.theme || t.type}</b>{t.brief && <span className="sub">{t.brief}</span>}</td>
                <td>{t.assigned_name}</td><td>{fmtDate(t.due_date)}</td>
                <td>{t.paused ? <span className="badge danger">Gelée</span> : <Badge map={TASK_STATUS} value={t.status} />}</td>
                {isAdmin && <td><button className="btn btn-ghost btn-xs danger-text" onClick={() => confirm(`Supprimer la tâche « ${t.theme || t.type} » ?`) && run(() => api(`/tasks/${t.id}`, { method: 'DELETE' }), 'Tâche supprimée', onDone)}>Supprimer</button></td>}
              </tr>
            ))}
          </tbody>
        </table></div>
      ) : <p style={{ color: 'var(--muted)', margin: 0, fontSize: 14 }}>Aucune tâche pour l’instant.{canCreate ? ' Donnez une tâche précise à chaque collaborateur.' : ''}</p>}
    </div>
  );
}

function Flow({ status }: { status: string }) {
  const idx = Math.max(0, DOSSIER_FLOW.indexOf(status));
  const labels: Record<string, string> = { signe: 'Signé · paiement', creation_en_cours: 'En production', livre: 'Livré' };
  return (
    <div className="pipeline">
      {DOSSIER_FLOW.map((s, i) => (
        <span key={s} className={i < idx || status === 'livre' ? 'done' : i === idx ? 'cur' : ''}>{labels[s]}</span>
      ))}
    </div>
  );
}

// Fin de l'engagement : date du paiement + nombre de mois
// Export des dossiers clients et de leur état (fichier CSV ouvert par Excel)
const JOURNAL = ['admin', 'responsable_communication', 'responsable_technique', 'charge_clientele', ...PROD_ROLES];
const EXPORTERS = ['admin', 'responsable_communication', 'responsable_commercial', 'responsable_technique', 'recouvrement'];
async function exportDossiers(tab: string) {
  const status = ['signe', 'creation_en_cours', 'livre', 'retard'].includes(tab) ? `?status=${tab}` : '';
  const res = await fetch(`${API_URL}/dossiers/export${status}`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Export impossible');
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url; a.download = `dossiers-clients-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function engagementEnd(d: any) {
  const t = new Date(String(d.payment_confirmed_at).replace(' ', 'T'));
  t.setMonth(t.getMonth() + Number(d.engagement_months));
  return t.toISOString().slice(0, 10);
}

// Avancement de la production : du mois (abonnement) ou du projet
function progressText(p: any) {
  if (!p) return '';
  const total = Math.max(Number(p.quota) || 0, Number(p.total) || 0);
  if (!total) return p.monthly ? 'Les tâches du mois arrivent chaque jour ouvré.' : 'Aucune tâche pour l’instant.';
  return [`${p.monthly ? 'Ce mois' : 'Projet'} : ${p.done || 0} / ${total} validé${(p.done || 0) > 1 ? 's' : ''}`,
    Number(p.in_review) > 0 && `${p.in_review} en validation`, Number(p.todo) > 0 && `${p.todo} à produire`].filter(Boolean).join(' · ');
}

const PROD = ['graphiste', 'photographe', 'developpeur', 'media_buyer', 'community_manager'];
// Prochaine étape du dossier, dite à la personne qui le regarde
// Ni formule ni service : rien à encaisser ni à produire
const noOffer = (d: any) => !d.offer_id && !d.items?.length;
function dossierStep(d: any, me: any): Step {
  const role = me.role;
  const canPay = CASHIERS.includes(role);
  const isResp = ['responsable_communication', 'admin'].includes(role);
  const signer = d.signed_by_name || 'le commercial';
  if (d.status === 'annule') return { tone: 'done', title: 'Contrat annulé', you: 'Ce contrat est arrêté : plus de tâches ni d’échéances. Son historique et ses encaissements sont conservés.' };
  if (role === 'client' && d.pause?.manual) return { title: 'Votre production est en pause', you: `${d.pause.why} ${d.pause.todo}`, then: 'nous relançons votre production.' };
  if (d.suspended_at && d.suspend_reason) {
    return { title: 'Client suspendu', you: `${d.suspend_reason} : toutes ses tâches sont gelées depuis le ${fmtDate(d.suspended_at).replace(/\.$/, '')}.${d.billing?.late_amount ? ` Il a aussi ${fmtDA(d.billing.late_amount)} en retard de paiement.` : ''}`, then: 'elles reviennent quand un responsable réactive le client.' };
  }
  if (d.suspended_at) {
    const due = d.billing?.late_amount ? `${fmtDA(d.billing.late_amount)} en retard de paiement sur ce contrat` : 'Une autre prestation de ce client est en retard de paiement';
    if (role === 'client') return { title: 'Production en pause', you: `${d.billing?.late_amount ? `Une échéance de ${fmtDA(d.billing.late_amount)} est en retard` : 'Une échéance est en retard'}. Réglez-la ou contactez-nous.`, then: 'votre production reprend aussitôt.' };
    return { title: 'Client suspendu', you: `${due} : toutes ses tâches sont gelées depuis le ${fmtDate(d.suspended_at).replace(/\.$/, '')}.`, then: 'elles reviennent dès que le retard est encaissé, ou si un responsable réactive le client.' };
  }
  if (d.status === 'signe') {
    if (role === 'client') return { tone: 'wait', title: 'Paiement attendu', you: 'Dès réception de votre paiement, votre équipe IN COM est attribuée et la production démarre.' };
    if (noOffer(d)) return isResp
      ? { title: 'Définir la formule du client', you: 'Choisissez la formule dans « Modifier le dossier » : offre ou formule sur mesure.', then: 'le recouvrement pourra confirmer le paiement.' }
      : { tone: 'wait', title: 'Offre à définir', you: 'Le responsable communication définit la formule sur mesure, puis le paiement est encaissé.' };
    if (canPay) return { title: 'Confirmer le paiement', you: `Contrat de ${fmtDA(d.contract_total)}${Number(d.engagement_months) > 1 ? ` sur ${d.engagement_months} mois : choisissez paiement complet, mensuel ou acompte, ` : ' : '}vérifiez le versement et confirmez.`, then: `l’équipe de production est attribuée, les tâches sont créées. Le client et ${signer} sont prévenus.` };
    return { tone: 'wait', title: 'Paiement attendu', you: 'Le recouvrement encaisse et confirme le paiement.', then: 'la production démarre toute seule et vous êtes prévenu.' };
  }
  if (d.status === 'livre') {
    const monthly = d.service_type === 'abonnement';
    return { tone: 'done', title: monthly ? 'Mois livré' : 'Projet livré',
      you: d.signed_by === me.id ? 'Appelez le client pour son avis et proposez la suite (extra, renouvellement).'
        : monthly ? 'La production du mois est terminée. Le dossier repasse en production avec les tâches du mois suivant.' : 'Toutes les tâches sont validées.' };
  }
  // En production sans formule : aucune tâche ne peut être créée
  if (noOffer(d)) return ['responsable_communication', 'admin'].includes(role)
    ? { title: 'Choisir la formule du client', you: 'Ce dossier est en production sans formule : aucune tâche n’est créée. Choisissez une offre ou une formule sur mesure dans « Modifier le dossier ».', then: 'l’équipe manquante est attribuée et les tâches du jour sont créées aussitôt.' }
    : { tone: 'wait', title: 'Formule manquante', you: 'Aucune tâche n’est créée tant que le responsable communication n’a pas choisi la formule (pack ou sur mesure).' };
  // Abonnement : rien ne se produit avant le calendrier éditorial du mois validé
  const cal = d.editorial;
  if (d.service_type === 'abonnement' && cal?.status !== 'valide') {
    const editors = ['community_manager', 'responsable_communication', 'admin', 'charge_clientele'];
    if (role === 'client') return cal?.status === 'a_valider'
      ? { title: 'Valider votre calendrier éditorial', you: 'Votre programme du mois est prêt, semaine par semaine : validez-le ou demandez une modification plus bas.', then: 'la production démarre aussitôt.' }
      : { tone: 'wait', title: 'Calendrier en préparation', you: 'Votre community manager prépare le programme du mois ; vous serez prévenu pour le valider.' };
    if (editors.includes(role)) return cal?.status === 'a_valider'
      ? { tone: 'wait', title: 'Calendrier chez le client', you: 'Relancez le client s’il n’a pas répondu sous 48 h. S’il donne son accord par téléphone, cliquez « Valider pour le client ».', then: 'les tâches du mois sont créées, semaine par semaine.' }
      : { title: cal?.status === 'modifier' ? 'Corriger le calendrier éditorial' : 'Préparer le calendrier éditorial', you: cal?.status === 'modifier' ? `Le client demande : « ${cal.note} ». Corrigez puis renvoyez-le.` : 'Répartissez les contenus du mois sur les 4 semaines (sujets, consignes, dates), puis envoyez-le au client.', then: 'à la validation, chaque contenu devient une tâche pour le graphiste, avec l’échéance de sa semaine.' };
    return { tone: 'wait', title: 'Calendrier éditorial en cours', you: 'Le community manager prépare le calendrier du mois et le fait valider : les tâches arrivent ensuite, semaine par semaine.' };
  }
  const progress = progressText(d.progress);
  if (role === 'client') return { tone: 'wait', title: 'Production en cours', you: progress, then: 'validez chaque contenu dans « À valider ». Le projet passe « Livré » quand tout est produit.' };
  if (['charge_clientele', 'responsable_communication'].includes(role) && Number(d.progress?.in_review) > 0) return { title: 'Faire valider le client', you: `${progress}. Relancez le client si un contenu attend depuis plus de 48 h.`, then: 'chaque contenu validé part au community manager.' };
  if (PROD.includes(role)) return { title: 'Produire', you: `${progress}. Vos tâches sont dans « Mes tâches ».`, then: 'chaque envoi passe en validation technique, puis chez le client.' };
  return { tone: 'wait', title: 'En production', you: progress, then: 'le dossier passe « Livré » tout seul quand tout est validé et publié ; le client et le commercial sont prévenus.' };
}

// Paiement : un seul geste, par le recouvrement ou le responsable communication
const CASHIERS = ['admin', 'recouvrement', 'responsable_communication', 'responsable_commercial'];
const EDITORS = ['admin', 'responsable_communication', 'responsable_commercial', 'responsable_technique'];
const PLANS: [string, string, string][] = [
  ['complet', 'Paiement complet', 'tout le contrat est payé maintenant'],
  ['mensuel', 'Paiement mensuel', 'une mensualité maintenant, les suivantes chaque mois'],
  ['acompte', 'Acompte', 'une partie maintenant, le reste plus tard'],
];

// Premier paiement : complet, mensuel ou acompte. Le montant proposé suit le plan choisi.
function PaymentCard({ d, onDone }: { d: any; onDone: () => void }) {
  const toast = useToast();
  const monthly = Number(d.offer?.price_month) || 0;
  const total = Number(d.contract_total) || 0;
  const months = Number(d.engagement_months) || 1;
  const [plan, setPlan] = useState('');
  const [amount, setAmount] = useState<any>('');
  const [mode, setMode] = useState(d.payment_mode || 'bureau');
  const pick = (p: string) => { setPlan(p); setAmount(p === 'complet' ? total : p === 'mensuel' ? monthly : ''); };
  const rest = Math.max(0, total - (Number(amount) || 0));
  return (
    <div className="card">
      <h2>Encaisser et lancer la production</h2>
      {noOffer(d) && <p className="form-err" style={{ margin: '0 0 10px' }}>Choisissez la formule dans « Modifier le dossier » juste au-dessus, puis cliquez « Enregistrer les modifications » : le plan de paiement s’affiche ici.</p>}
      {!d.engagement_months && d.offer_id && <p className="progress-line" style={{ margin: '0 0 10px', color: 'var(--warn)' }}>Période d’engagement non précisée : le contrat est compté sur 1 mois. Précisez-la dans « Modifier le dossier » juste au-dessus pour payer en plusieurs fois.</p>}
      <p className="progress-line" style={{ margin: '0 0 10px' }}>Contrat : <b>{fmtDA(total)}</b>{d.engagement_months ? ` (${d.engagement_months} mois × ${fmtDA(monthly)}${total > monthly * d.engagement_months ? ' + services' : ''})` : ''}</p>
      {!noOffer(d) && (
        <div className="plan-choice" role="radiogroup" aria-label="Plan de paiement">
          {PLANS.filter(([k]) => k !== 'mensuel' || d.offer_id).map(([k, l, sub]) => (
            <button type="button" key={k} role="radio" aria-checked={plan === k} className={plan === k ? 'on' : ''} onClick={() => pick(k)}>
              <b>{l}</b><small>{k === 'complet' ? `${fmtDA(total)} maintenant` : k === 'mensuel' ? `${fmtDA(monthly)} par mois pendant ${months} mois` : sub}</small>
            </button>
          ))}
        </div>
      )}
      <div className="grid-2">
        <label className="field"><span>Montant encaissé maintenant (DA)</span><input className="input" type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label className="field"><span>Mode de paiement</span>
          <select className="select" value={mode} onChange={(e) => setMode(e.target.value)}><option value="bureau">Au bureau</option><option value="terrain">Sur le terrain</option><option value="virement">Virement</option></select>
        </label>
      </div>
      {plan && Number(amount) > 0 && <p className="progress-line" style={{ margin: '8px 0 0' }}>{rest ? `Reste à encaisser ensuite : ${fmtDA(rest)}` : 'Le contrat sera soldé.'}</p>}
      <button className="btn btn-primary" style={{ marginTop: 12 }} disabled={noOffer(d) || !plan || !Number(amount)} onClick={async () => {
        try { const r = await api(`/dossiers/${d.id}/confirm-payment`, { body: { plan, amount, payment_mode: mode } }); toast(`Paiement confirmé · ${launchText(r.launch)}`); onDone(); } catch (e: any) { toast(e.message, true); }
      }}>Confirmer le paiement</button>
    </div>
  );
}

// État des échéances : à jour, à payer aujourd'hui, en retard, soldé
const BILL_STATE: Record<string, [string, string]> = {
  a_jour: ['À jour', 'ok'], a_payer: ['Échéance aujourd’hui', 'warn'], en_retard: ['En retard', 'danger'], solde: ['Soldé', 'ok'], non_demarre: ['Paiement attendu', 'neutral'], annule: ['Annulé', 'neutral'],
};
const ITEM_STATE: Record<string, [string, string]> = { payee: ['Payée', 'ok'], a_payer: ['À payer aujourd’hui', 'warn'], en_retard: ['En retard', 'danger'], a_venir: ['À venir', 'neutral'], annulee: ['Annulée', 'neutral'] };

// Échéancier : une facture par mois à la même date ; les encaissements soldent les échéances dans l'ordre
function Schedule({ b }: { b: any }) {
  if (!b?.items?.length) return null;
  return (
    <div className="table-wrap"><table className="t">
      <thead><tr><th>Échéance</th><th>Montant</th><th>État</th></tr></thead>
      <tbody>{b.items.map((e: any) => (
        <tr key={e.seq}>
          <td><b>{fmtDate(e.due_date)} · {e.label}</b><span className="sub">Facture {e.number}{e.issued ? '' : ' (émise à cette date)'}</span></td>
          <td>{fmtDA(e.amount)}{e.paid > 0 && e.paid < e.amount && <span className="sub">{fmtDA(e.paid)} payés · reste {fmtDA(e.rest)}</span>}</td>
          <td><Badge map={ITEM_STATE} value={e.status} /></td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}

// Encaissements du contrat : échéancier, déjà payé, et ajout d'une mensualité ou du solde
function PaymentsCard({ d, canCash, onDone }: { d: any; canCash: boolean; onDone: () => void }) {
  const run = useAction();
  const total = Number(d.contract_total) || 0;
  const paid = Number(d.paid_total) || 0;
  const rest = Math.max(0, total - paid);
  const b = d.billing;
  // Montant proposé : ce qui est dû aujourd'hui (retards compris), sinon la prochaine échéance
  const [amount, setAmount] = useState<any>(b?.due_now || b?.next?.rest || rest);
  const [mode, setMode] = useState(d.payment_mode || 'bureau');
  // Contrat de plusieurs mois : payé chaque mois ou en une fois, modifiable si l'équipe s'est trompée au premier paiement
  const months = Number(d.engagement_months) || 1;
  const monthly = Number(d.offer?.price_month) || 0;
  const plan = d.payment_plan || (months > 1 ? 'mensuel' : 'complet');
  const changePlan = (next: 'mensuel' | 'complet') => {
    const text = next === 'mensuel'
      ? `${d.client_name} paie chaque mois ? Le contrat passe à ${months} échéances de ${fmtDA(monthly)}, une par mois depuis le premier paiement (${fmtDate(d.payment_confirmed_at)}). Le prix et les encaissements ne changent pas.`
      : `${d.client_name} paie tout le contrat en une fois ? Le reste (${fmtDA(rest)}) sera dû tout de suite et compté en retard.`;
    if (confirm(text)) run(() => api(`/dossiers/${d.id}/payment-plan`, { method: 'PUT', body: { plan: next } }), next === 'mensuel' ? 'Le client paie chaque mois' : 'Le contrat se paie en une fois', onDone);
  };
  return (
    <div className="card">
      <h2>Échéancier et encaissements {b && <Badge map={BILL_STATE} value={b.state} />}</h2>
      <p style={{ margin: '0 0 10px', fontSize: 14 }}>
        Contrat <b>{fmtDA(total)}</b> · encaissé <b>{fmtDA(paid)}</b>{rest ? <> · reste du contrat {fmtDA(rest)}</> : null}
        {b?.late_count > 0 && <span className="sub" style={{ color: 'var(--danger)' }}>{b.late_count} échéance{b.late_count > 1 ? 's' : ''} en retard : {fmtDA(b.late_amount)} à encaisser</span>}
        {b?.state !== 'en_retard' && b?.next && <span className="sub">Prochaine échéance : {fmtDA(b.next.rest)} le {fmtDate(b.next.due_date)}</span>}
        {b?.engagement_over && <span className="sub" style={{ color: 'var(--warn)' }}>Engagement terminé le {fmtDate(b.engagement_end)} : proposez le renouvellement.</span>}
      </p>
      {canCash && months > 1 && monthly > 0 && rest > 0 && (
        <div className="plan-line">
          <span>Paiement du contrat : <b>{{ mensuel: 'chaque mois', complet: 'en une fois', acompte: 'acompte puis solde' }[plan as string] || plan}</b></span>
          {plan !== 'mensuel' && <button type="button" className={`btn btn-sm ${b?.late_count > 0 ? 'btn-primary' : 'btn-ghost'}`} onClick={() => changePlan('mensuel')}>Passer à un paiement chaque mois</button>}
          {plan === 'mensuel' && <button type="button" className="btn btn-ghost btn-sm" onClick={() => changePlan('complet')}>Passer en une fois</button>}
        </div>
      )}
      <Schedule b={b} />
      {d.payments?.length > 0 && (
        <details style={{ marginTop: 10 }}>
          <summary className="link" style={{ cursor: 'pointer', fontSize: 14 }}>Encaissements enregistrés ({d.payments.length})</summary>
          <div className="table-wrap" style={{ marginTop: 8 }}><table className="t">
            <thead><tr><th>Date</th><th>Montant</th><th>Mode</th><th>Note</th>{canCash && <th />}</tr></thead>
            <tbody>{d.payments.map((p: any) => (
              <tr key={p.id}><td>{fmtDate(p.paid_at, true)}</td><td><b>{fmtDA(p.amount)}</b></td><td>{p.mode || '—'}</td><td>{p.note || '—'}{p.user_name && <span className="sub">{p.user_name}</span>}</td>
                {canCash && <td><button className="btn btn-ghost btn-xs danger-text" onClick={() => confirm(`Supprimer l’encaissement de ${fmtDA(p.amount)} (erreur de saisie) ?`) && run(() => api(`/dossiers/${d.id}/payments/${p.id}`, { method: 'DELETE' }), 'Encaissement supprimé', onDone)}>Supprimer</button></td>}
              </tr>
            ))}</tbody>
          </table></div>
        </details>
      )}
      {canCash && rest > 0 && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end', marginTop: 12 }}>
          <label className="field" style={{ flex: '1 1 160px' }}><span>Nouvel encaissement (DA)</span><input className="input" type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
          <label className="field" style={{ flex: '1 1 140px' }}><span>Mode</span>
            <select className="select" value={mode} onChange={(e) => setMode(e.target.value)}><option value="bureau">Au bureau</option><option value="terrain">Sur le terrain</option><option value="virement">Virement</option></select>
          </label>
          <button className="btn btn-dark" disabled={!Number(amount)} onClick={() => run(() => api(`/dossiers/${d.id}/payments`, { body: { amount, mode } }), 'Encaissement enregistré', onDone)}>Enregistrer l’encaissement</button>
        </div>
      )}
    </div>
  );
}

// Équipe du client : le formulaire part de l'équipe actuelle ; chaque choix remplace la personne
// précédente pour ce rôle (ses tâches en cours lui sont transférées), « — » retire le rôle.
const TEAM_FIELDS = [...(CC_STANDBY ? [] : ['charge_clientele']), 'graphiste', 'community_manager', 'photographe', 'developpeur', 'media_buyer'];
function TeamForm({ d, staff, onDone }: { d: any; staff: any[]; onDone: () => void }) {
  const run = useAction();
  const initial = Object.fromEntries(TEAM_FIELDS.map((r) => [r, String(
    (r === 'charge_clientele' && d.cc_id) || d.team.find((t: any) => t.role === r)?.id || '')]));
  const [members, setMembers] = useState<Record<string, string>>(initial);
  const [service, setService] = useState(d.service_type);
  // Les listes contiennent aussi les personnes qui ont ce rôle en rôle supplémentaire
  const byRole = (r: string) => staff.filter((u) => u.role === r || String(u.extra_roles || '').split(',').includes(r));
  const changed = TEAM_FIELDS.some((r) => members[r] !== initial[r]) || service !== d.service_type;
  return (
    <div className="card">
      <h2>{d.status === 'paiement_confirme' ? 'Attribuer l’équipe et lancer la production' : 'Équipe du client'}</h2>
      <div className="grid-2">
        <label className="field"><span>Type de prestation</span>
          <select className="select" value={service} onChange={(e) => setService(e.target.value)}>
            {Object.entries(SERVICE_TYPE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        {TEAM_FIELDS.map((r) => (
          <label className="field" key={r}><span>{ROLE_LABELS[r]}</span>
            <select className="select" value={members[r]} onChange={(e) => setMembers({ ...members, [r]: e.target.value })}>
              <option value="">— Personne</option>
              {byRole(r).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </label>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 14, flexWrap: 'wrap' }}>
        <button className="btn btn-primary" disabled={!changed && d.status !== 'paiement_confirme'} onClick={() => run(
          () => api(`/dossiers/${d.id}/assign`, { body: { members, service_type: service } }),
          d.status === 'paiement_confirme' ? 'Production lancée' : 'Équipe enregistrée', onDone)}>
          {d.status === 'paiement_confirme' ? 'Lancer la production' : 'Enregistrer l’équipe'}
        </button>
        {changed && <span style={{ fontSize: 13, color: 'var(--muted)' }}>Modifications non enregistrées</span>}
      </div>
    </div>
  );
}

function DossierModal({ id, onClose, onDone, onOpen }: { id: number; onClose: () => void; onDone: () => void; onOpen: (id: number) => void }) {
  const me = useMe();
  const run = useAction();
  const { data: d, reload, error } = useData<any>(`/dossiers/${id}`);
  const isResp = ['responsable_communication', 'admin'].includes(me.role);
  const { data: staff } = useData<any[]>(isResp ? '/users?role=charge_clientele,graphiste,community_manager,photographe,developpeur,media_buyer' : null);
  const done = () => { reload(); onDone(); };
  const [suspending, setSuspending] = useState(false);
  const [adding, setAdding] = useState(false);

  // En cas d'erreur, le message de l'API s'affiche au lieu d'un chargement sans fin
  if (!d) return <Modal title="Dossier" onClose={onClose}>{error ? <p className="form-err">Impossible d’ouvrir le dossier : {error}</p> : <p>Chargement…</p>}</Modal>;
  // La carte de paiement s'affiche dès « Signé », même sans formule (elle dit alors quoi faire)
  const canPay = CASHIERS.includes(me.role) && d.status === 'signe';
  const canEdit = EDITORS.includes(me.role);
  const canTask = ['admin', 'responsable_communication', 'responsable_technique'].includes(me.role);
  // Accès client : créé à la signature ; les responsables, le recouvrement, le commercial signataire et le CC peuvent le renvoyer
  const canAccess = [...EDITORS, ...CASHIERS].includes(me.role) || d.signed_by === me.id || d.cc_id === me.id;
  const removeDossier = () => {
    if (!confirm(`Supprimer le dossier ${d.title} ? Son historique sera perdu${d.status === 'annule' ? ', ainsi que ses tâches non terminées' : ''}.`)) return;
    run(() => api(`/dossiers/${d.id}`, { method: 'DELETE' }), 'Dossier supprimé', () => { onDone(); onClose(); });
  };

  return (
    <Modal title={d.title} onClose={onClose} wide>
      {d.status !== 'annule' && <Flow status={d.status} />}
      <NextStep step={dossierStep(d, me)}>
        {canPay && <button className="btn btn-primary btn-sm" onClick={() => document.getElementById('paiement-dossier')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Aller au paiement</button>}
      </NextStep>
      {(d.suspended_at || d.status === 'annule') && canEdit && <SuspendBar d={d} onDone={done} />}
      {(canEdit || d.siblings?.length > 0) && (
        <div className="presta-bar">
          {canEdit && <button type="button" className="btn btn-dark btn-sm" onClick={() => setAdding(true)}>+ Ajouter une prestation</button>}
          {canEdit && !d.suspended_at && d.status !== 'annule' && <button type="button" className="btn btn-ghost btn-sm danger-text" onClick={() => setSuspending(true)}>Suspendre le client</button>}
          {d.siblings?.length > 0 && <span className="presta-links"><small>Autres prestations de ce client :</small>{d.siblings.map((s: any) => (
            <button type="button" key={s.id} className="chip-btn" onClick={() => onOpen(s.id)}>{s.offer || s.items_label || SERVICE_TYPE[s.service_type]}{s.contract_no && me.role !== 'client' ? ` · N° ${s.contract_no}` : ''}</button>
          ))}</span>}
        </div>
      )}
      {suspending && <SuspendClient client={{ id: d.prospect_id, name: d.client_name }} onClose={() => setSuspending(false)} onDone={done} />}
      {adding && <AddPrestation client={{ id: d.prospect_id, name: d.client_name }} onClose={() => setAdding(false)} onDone={(nid) => { onDone(); onOpen(nid); }} />}
      <dl className="kv">
        <dt>Contrat</dt><dd>{d.contract_no ? <b>N° {d.contract_no}</b> : <span className="badge warn">N° à saisir</span>}</dd>
        <dt>Client</dt><dd>{d.client_name}</dd>
        <dt>Prestation</dt><dd>{SERVICE_TYPE[d.service_type]}</dd>
        <dt>Formule</dt><dd>{d.offer ? <>
          {d.offer.name} · {fmtDA(d.offer.price_month)} / mois
          {d.offer.custom_dossier_id && <span className="sub">{[d.offer.posts_month && `${d.offer.posts_month} posts`, d.offer.stories_month && `${d.offer.stories_month} stories`, d.offer.reels_month && `${d.offer.reels_month} reels`].filter(Boolean).join(', ') || 'Sans quota mensuel'}{d.offer.networks ? ` · ${d.offer.networks}` : ''}</span>}
          {d.items?.length > 0 && <span className="sub">{d.items.map((i: any) => `${i.quantity} × ${i.label}`).join(' · ')} · {fmtDA(d.items.reduce((sum: number, i: any) => sum + i.total, 0))} ponctuel</span>}
        </> : d.items?.length ? <>{d.items.map((i: any) => `${i.quantity} × ${i.label}`).join(' · ')}</> : <span className="badge danger">Formule à choisir</span>}</dd>
        {d.launch_date && <><dt>Lancement</dt><dd><b>{fmtDate(d.launch_date)}</b>{String(d.launch_date).slice(0, 10) >= dayStr(new Date()) && <span className="sub">Rappels envoyés 7, 3 et 1 jours avant, puis le jour même</span>}</dd></>}
        <dt>Paiement</dt><dd>Contrat {fmtDA(d.contract_total)} · encaissé {fmtDA(d.paid_total)}{Number(d.contract_total) > Number(d.paid_total) ? ` · reste ${fmtDA(Number(d.contract_total) - Number(d.paid_total))}` : ''} · {d.billing && d.billing.state !== 'non_demarre' ? <Badge map={BILL_STATE} value={d.billing.state} /> : <Badge map={PAYMENT_STATUS} value={d.payment_status || 'en_attente'} />}</dd>
        {d.offer && <><dt>Engagement</dt><dd>{d.engagement_months ? <>{d.engagement_months} mois{d.payment_confirmed_at && <> · jusqu’au {fmtDate(engagementEnd(d))}</>}</> : <span className="badge warn">À préciser</span>}</dd></>}
        <dt>Paiement confirmé</dt><dd>{fmtDate(d.payment_confirmed_at, true)}</dd>
        <dt>Équipe</dt><dd>{d.team.length ? d.team.filter((t: any) => !(CC_STANDBY && t.role === 'charge_clientele')).map((t: any) => `${t.name} (${ROLE_LABELS[t.role] || t.role})`).join(', ') || '—' : '—'}</dd>
        {d.status !== 'signe' && <><dt>Avancement</dt><dd>{progressText(d.progress)}</dd></>}
        {d.carts?.length > 0 && <><dt>Devis</dt><dd>{d.carts.map((c: any) => c.code).join(', ')} · suit ce dossier</dd></>}
      </dl>
      {d.client && <ClientCard c={{ ...d.client, id: d.prospect_id }} onDone={done} />}
      {d.client && <ClientAccess d={d} canManage={canAccess} onDone={done} key={`${d.account?.id}-${d.account?.must_change_password}`} />}
      {d.client && <ClientFiles prospectId={d.prospect_id} dossierId={d.id} hint="Contrat, charte graphique, logos et photos : déposés ici par l’équipe ou par le client depuis son espace. Plus de lien Drive." />}
      {canEdit && d.status !== 'annule' && <EditDossier d={d} onDone={done} key={`${d.status}-${d.payment_status}-${d.offer_id}`} />}
      {canEdit && !['signe', 'annule'].includes(d.status) && d.items?.length > 0 && (Number(d.offer?.price_month) > 0 || d.items.length > 1) && <SplitCard d={d} onDone={(nid) => { done(); onOpen(nid); }} key={`split-${d.items.length}-${d.paid_total}`} />}
      <div id="paiement-dossier" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 18 }}>
      {canPay && <PaymentCard d={d} onDone={done} key={`${d.contract_total}-${d.engagement_months}`} />}
      {me.role === 'client' && d.billing?.items?.length > 0 && (
        <div className="card">
          <h2>Mes échéances <Badge map={BILL_STATE} value={d.billing.state} /></h2>
          <p className="progress-line" style={{ margin: '0 0 10px' }}>Une facture par mois, à la même date. {d.billing.next ? `Prochaine : ${fmtDA(d.billing.next.rest)} le ${fmtDate(d.billing.next.due_date)}` : 'Tout est réglé, merci !'}</p>
          <Schedule b={d.billing} />
        </div>
      )}
      {d.status !== 'signe' && me.role !== 'client' && <PaymentsCard d={d} canCash={CASHIERS.includes(me.role) && d.status !== 'annule'} onDone={done} key={`${d.paid_total}-${d.contract_total}-${d.payment_plan}`} />}
      </div>

      {isResp && d.status !== 'signe' && (
        <TeamForm d={d} staff={staff || []} onDone={done} key={`${d.cc_id}-${d.team.map((t: any) => `${t.role}:${t.id}`).join(',')}`} />
      )}

      {d.service_type === 'abonnement' && <EditorialCalendar d={d} onDone={done} />}
      {me.role !== 'client' && <AdminDocs prospectId={d.prospect_id} title={d.admin_docs?.missing?.length ? `Dossier administratif · ${d.admin_docs.missing.length} pièce${d.admin_docs.missing.length > 1 ? 's' : ''} à recevoir` : 'Dossier administratif · complet'} />}
      {JOURNAL.includes(me.role) && <JournalBox prospectId={d.prospect_id} />}
      {me.role !== 'client' && <DossierTasks d={d} canCreate={canTask} onDone={done} />}

      <div>
        <h4 style={{ fontSize: 15, marginBottom: 10 }}>Historique</h4>
        <div className="timeline">
          {d.history.map((h: any) => (
            <div key={h.id}><div><b>{{ signe: 'Signé', creation_en_cours: 'En production' }[h.status as string] || DOSSIER_STATUS[h.status]?.[0] || (h.status === 'valide' ? 'Validé par le client' : h.status)}</b> — {h.user_name || 'CRM'}<small>{fmtDate(h.created_at, true)}{h.note ? ` · ${h.note}` : ''}</small></div></div>
          ))}
        </div>
      </div>
      {canEdit && !d.suspended_at && d.status !== 'annule' && <SuspendBar d={d} onDone={done} />}
      {me.role === 'admin' && <button className="btn btn-ghost btn-sm danger-text" style={{ justifySelf: 'start' }} onClick={removeDossier}>Supprimer le dossier</button>}
    </Modal>
  );
}

// Recherche d'un client : sans accents ni majuscules, par nom, contact, n° de contrat, téléphone ou formule
const plain = (v: any) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const digits = (v: any) => String(v ?? '').replace(/\D/g, '').replace(/^(00)?213/, '0');
function findDossier(d: any, search: string) {
  const words = plain(search).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const no = plain(search).trim().match(/^(?:n\s*°?|#)?\s*(\d+)$/);
  if (no && Number(no[1]) === Number(d.contract_no)) return true;
  const tel = /^[\d\s.+()-]+$/.test(search.trim()) ? digits(search) : '';
  if (tel.length >= 4 && digits(d.client_phone).includes(tel)) return true;
  const text = plain([d.client_name, d.client_contact, d.offer, d.items_label, SERVICE_TYPE[d.service_type]].join(' '));
  return words.every((w) => text.includes(w));
}

export default function Dossiers() {
  const me = useMe();
  const { data: all, reload } = useData<any[]>('/dossiers');
  const [search, setSearch] = useState('');
  // Les onglets et leurs compteurs suivent la recherche
  const rows = (all || []).filter((d) => findDossier(d, search));
  const [tab, setTab] = useState('tous');
  const [open, setOpen] = useState<number | null>(null);
  const [newClient, setNewClient] = useState(false);
  const [adding, setAdding] = useState(false);
  const suspended = (d: any) => !!d.suspended_at && d.status !== 'annule';
  const upcoming = (d: any) => !!d.launch_date && String(d.launch_date).slice(0, 10) >= dayStr(new Date());
  useEffect(() => { const s = new URLSearchParams(window.location.search).get('status'); if (s) setTab(s); }, []);
  const list = (rows || []).filter((d) => tab === 'tous' || (tab === 'retard' ? d.billing?.state === 'en_retard' : tab === 'lancement' ? upcoming(d) : tab === 'suspendu' ? suspended(d) : d.status === tab));
  if (tab === 'lancement') list.sort((a, b) => String(a.launch_date).localeCompare(String(b.launch_date)));
  const n = (s: string) => (rows || []).filter((d) => d.status === s).length;
  const late = (rows || []).filter((d) => d.billing?.state === 'en_retard').length;

  return (
    <>
      <PageHead
        title={me.role === 'client' ? 'Mes projets' : 'Dossiers clients'}
        actions={<>{NEW_CLIENT_ROLES.includes(me.role) && <button className="btn btn-primary" onClick={() => setNewClient(true)}>+ Nouveau client</button>}{EDITORS.includes(me.role) && <button className={`btn ${NEW_CLIENT_ROLES.includes(me.role) ? 'btn-dark' : 'btn-primary'}`} onClick={() => setAdding(true)}>+ Ajouter une prestation</button>}{EXPORTERS.includes(me.role) && <button className="btn btn-ghost" onClick={() => exportDossiers(tab).catch((e) => alert(e.message))}>Exporter (Excel)</button>}</>}
        sub={me.role === 'client' ? 'Suivez chaque prestation, de la signature à la livraison. Vous validez chaque contenu dans « À valider ».'
          : 'Signé → paiement confirmé (équipe et tâches attribuées toutes seules) → En production (validation conception par conception) → Livré dès que le mois ou le projet est produit.'}
      />
      {me.role !== 'client' && (
        <div className="filters">
          <input className="input dossier-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Rechercher un client" placeholder="Rechercher : client, n° de contrat, téléphone…" />
          {search.trim() && <span className="sub" role="status">{rows.length} dossier{rows.length > 1 ? 's' : ''} trouvé{rows.length > 1 ? 's' : ''}</span>}
        </div>
      )}
      {me.role !== 'client' && (
        <Tabs value={tab} onChange={setTab} items={[
          ['tous', 'Tous'], ['signe', 'À encaisser', n('signe')], ['retard', 'Paiement en retard', late], ['suspendu', 'Suspendus', (rows || []).filter(suspended).length], ['lancement', 'Lancement à venir', (rows || []).filter(upcoming).length], ['creation_en_cours', 'En production', n('creation_en_cours')], ['livre', 'Livrés', n('livre')], ['annule', 'Annulés', n('annule')],
        ]} />
      )}
      {list.length === 0 ? <Empty>{!search.trim() ? 'Aucun dossier.' : rows.length ? <>Aucun dossier pour « {search.trim()} » dans cet onglet. <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTab('tous')}>Voir dans tous les dossiers ({rows.length})</button></> : <>Aucun dossier pour « {search.trim()} ».</>}</Empty> : (
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>N°</th><th>Dossier</th><th>Statut</th><th>Formule</th><th>Paiement</th><th>Signé par</th><th>Interlocuteur</th><th>Mis à jour</th></tr></thead>
            <tbody>
              {list.map((d) => (
                <tr key={d.id} className="click" onClick={() => setOpen(d.id)}>
                  <td>{d.contract_no ? <b>{d.contract_no}</b> : <span className="sub">—</span>}</td>
                  <td><b>{d.client_name}</b><span className="sub">{SERVICE_TYPE[d.service_type]}</span>{upcoming(d) && <span className="badge info">Lancement le {fmtDate(d.launch_date)}</span>}</td>
                  <td>{suspended(d) ? <><span className="badge danger">{d.pause ? 'En pause' : 'Suspendu'}</span><span className="sub">{d.pause ? d.pause.why : d.suspend_reason || 'Retard de paiement'}</span></> : <Badge map={DOSSIER_STATUS} value={d.status} />}</td>
                  <td>{d.offer || d.items_label || '—'}<span className="sub">{fmtDA(d.amount)}</span></td>
                  <td>{d.status === 'signe' || !d.billing ? <Badge map={PAYMENT_STATUS} value={d.payment_status || 'en_attente'} /> : <Badge map={BILL_STATE} value={d.billing.state} />}
                    {d.billing?.state === 'en_retard' ? <span className="sub" style={{ color: 'var(--danger)' }}>{fmtDA(d.billing.late_amount)} en retard</span>
                      : d.billing?.next ? <span className="sub">prochaine : {fmtDA(d.billing.next.amount)} le {fmtDate(d.billing.next.due_date)}</span> : null}</td>
                  <td>{d.signed_by_name || '—'}</td>
                  <td>{d.cc_name || '—'}</td>
                  <td>{fmtDate(d.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <DossierModal key={open} id={open} onClose={() => setOpen(null)} onDone={reload} onOpen={setOpen} />}
      {adding && <AddPrestation onClose={() => setAdding(false)} onDone={(id) => { reload(); setOpen(id); }} />}
      {newClient && <NewClient onClose={() => setNewClient(false)} onDone={() => reload()} />}
    </>
  );
}
