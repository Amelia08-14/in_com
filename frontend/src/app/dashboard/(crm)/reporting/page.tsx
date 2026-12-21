'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useState } from 'react';
import { Badge, Modal, PageHead, useAction, useData, useToast, Empty } from '@/components/ui';
import { api, qs, fmtDate } from '@/lib/api';
import { useMe } from '@/lib/me';
import { DEAL_STATUS, PROSPECT_LABEL, REASON_LABEL } from '@/lib/labels';
import SignFields, { EMPTY_SIGN, SignedResult, signBody, signReady, type Sign } from '@/components/SignFields';

// Raisons proposées : appel (sédentaire) ou visite (terrain). Le responsable commercial a les deux listes.
const CALL = ['prospect', 'interesse', 'devis_demande', 'rappel', 'injoignable', 'reflexion', 'relance_sedentaire', 'relance_terrain', 'relance_visite',
  'deal_terrain', 'deal_bureau', 'promesse', 'pas_interesse', 'deja_prestataire', 'budget', 'mauvais_numero', 'a_eviter', 'signe'];
const VISIT = ['prospect', 'interesse', 'devis_demande', 'absent', 'reflexion', 'relance_visite', 'deal_bureau', 'promesse',
  'pas_interesse', 'deja_prestataire', 'budget', 'ferme', 'a_eviter', 'signe'];
// Regroupement dans la liste, pour trouver la bonne raison d'un coup d'œil
const GROUPS: [string, string[]][] = [
  ['Premier contact', ['prospect']],
  ['Intérêt', ['interesse', 'devis_demande', 'reflexion', 'promesse']],
  ['À reprendre', ['rappel', 'injoignable', 'absent', 'relance_sedentaire', 'relance_terrain', 'relance_visite']],
  ['Rendez-vous', ['deal_terrain', 'deal_bureau']],
  ['Refus ou problème', ['pas_interesse', 'deja_prestataire', 'budget', 'mauvais_numero', 'ferme', 'a_eviter']],
  ['Signature', ['signe']],
];

const RULES: Record<string, string> = {
  prospect: 'Premier contact enregistré. Si un autre commercial l’a déjà contacté, ou dès la 2e visite, la fiche passe en Qualifié.',
  interesse: 'La fiche passe en Qualifié. Prévoyez la relance.',
  devis_demande: 'La fiche passe en Qualifié. Créez ensuite sa demande de devis dans « Paniers et devis ».',
  rappel: 'Enregistré dans l’historique : rappelez-le à la date convenue (précisez-la dans les notes).',
  injoignable: 'Enregistré dans l’historique : réessayez à un autre moment.',
  absent: 'Enregistré dans l’historique : repassez quand le responsable est présent.',
  reflexion: 'La fiche passe en Qualifié. Relancez-le dans quelques jours.',
  relance_sedentaire: 'Enregistrée dans l’historique de la fiche.',
  relance_terrain: 'Enregistrée dans l’historique de la fiche.',
  relance_visite: 'Enregistrée dans le reporting et dans l’historique de la fiche.',
  deal_terrain: 'Ajouté à Deals puis transmis au responsable, qui l’attribue au commercial terrain.',
  deal_bureau: 'Ajouté à Deals et attribué automatiquement à vous : à programmer.',
  promesse: 'La fiche passe en Promesse de signature.',
  pas_interesse: 'Enregistré dans l’historique : la fiche reste dans l’Univers pour une relance plus tard.',
  deja_prestataire: 'Enregistré dans l’historique : notez le nom de l’agence actuelle dans les notes.',
  budget: 'Enregistré dans l’historique : proposez plus tard une offre plus petite ou un service à la carte.',
  mauvais_numero: 'Noté sur la fiche : corrigez le numéro si vous le trouvez.',
  ferme: 'Noté sur la fiche : vérifiez l’adresse avant de repasser.',
  a_eviter: 'La fiche passe en À éviter.',
  signe: 'Client signé : formule et engagement obligatoires, contrat et documents à ajouter maintenant ou plus tard. Le dossier est créé et part au recouvrement pour encaisser.',
};

function ReportForm({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const me = useMe();
  const toast = useToast();
  const [name, setName] = useState('');
  const [matches, setMatches] = useState<any[]>([]);
  const [picked, setPicked] = useState<any | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [np, setNp] = useState<any>({ sector_id: '', source: 'sedentaire' });
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [sign, setSign] = useState<Sign>(EMPTY_SIGN);
  const [effects, setEffects] = useState<string[] | null>(null);
  const [signed, setSigned] = useState<any>(null);
  // Un seul envoi à la fois : avec une connexion lente, un deuxième appui ne crée pas de doublon
  const [busy, setBusy] = useState(false);
  const { data: sectors } = useData<any[]>('/sectors');
  // Le responsable commercial (et la direction) déclare un appel ou une visite, comme les deux équipes
  const manager = ['admin', 'responsable_commercial'].includes(me.role);
  const [mode, setMode] = useState<'appel' | 'visite'>(me.role === 'commercial_terrain' ? 'visite' : 'appel');
  const isVisit = mode === 'visite';
  const reasons = isVisit ? VISIT : CALL;

  useEffect(() => {
    if (picked || name.length < 2) { setMatches([]); return; }
    const t = setTimeout(() => api(`/prospects/lookup?name=${encodeURIComponent(name)}`).then(setMatches).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [name, picked]);

  async function submit() {
    if (busy) return;
    setBusy(true);
    try {
      const body: any = { reason, notes, channel: mode, ...(reason === 'signe' ? signBody(sign) : {}) };
      if (picked) body.prospect_id = picked.id;
      else body.prospect = { ...np, name };
      const r = await api('/reports', { body });
      setEffects(r.effects.length ? r.effects : ['Enregistré dans votre reporting du jour.']);
      setSigned(r.signed);
      onDone();
    } catch (e: any) { toast(e.message === 'Erreur réseau' ? 'Connexion perdue : vérifiez votre réseau puis réessayez (un deuxième envoi ne crée pas de doublon).' : e.message, true); }
    setBusy(false);
  }

  const canSubmit = reason && (picked || (isNew && name)) && (reason !== 'signe' || signReady(sign));

  return (
    <Modal
      title={isVisit ? 'Déclarer une visite' : 'Déclarer un appel'}
      onClose={onClose}
      wide={reason === 'signe'}
      footer={effects ? <button className="btn btn-dark" onClick={onClose}>Fermer</button> : <>
        <button className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button className="btn btn-primary" disabled={!canSubmit || busy} onClick={submit}>{busy ? 'Envoi…' : 'Enregistrer'}</button>
      </>}
    >
      {effects ? (
        <>
          <div className="effects">{effects.map((e) => <div key={e}>✓ {e}</div>)}</div>
          <SignedResult signed={signed} />
        </>
      ) : (
        <>
          {manager && (
            <div className="mode-switch" role="tablist" aria-label="Type de déclaration">
              <button type="button" className={!isVisit ? 'on' : ''} onClick={() => { setMode('appel'); setReason(''); }}>Appel (sédentaire)</button>
              <button type="button" className={isVisit ? 'on' : ''} onClick={() => { setMode('visite'); setReason(''); }}>Visite (terrain)</button>
            </div>
          )}
          <label className="field">
            <span>Nom du {isVisit ? 'prospect' : 'client'}</span>
            <input className="input" value={name} autoFocus onChange={(e) => { setName(e.target.value); setPicked(null); setIsNew(false); }} placeholder="Commencez à taper…" />
          </label>
          {!picked && matches.length > 0 && (
            <div className="table-wrap rep-matches">
              <table className="t"><tbody>
                {matches.map((m) => (
                  <tr key={m.id} className="click" onClick={() => { setPicked(m); setName(m.name); }}>
                    <td><b>{m.name}</b><span className="sub">{m.sector} · {m.phone}</span></td>
                    <td><Badge map={PROSPECT_LABEL} value={m.label} /></td>
                    <td style={{ fontSize: 12.5, color: 'var(--muted)' }}>{m.visits} visites · {m.relances} relances · {m.deals_count} deals</td>
                  </tr>
                ))}
              </tbody></table>
            </div>
          )}
          {picked && (
            <div className="notice" style={{ background: 'var(--info-soft)', color: 'var(--navy)' }}>
              Fiche existante : <b>{picked.name}</b> — <Badge map={PROSPECT_LABEL} value={picked.label} /> · {picked.visits} visites · {picked.relances} relances · {picked.deals_count} deals
            </div>
          )}
          {!picked && name.length >= 2 && !isNew && (
            <button className="btn btn-ghost btn-sm" style={{ justifySelf: 'start' }} onClick={() => setIsNew(true)}>+ Nouveau prospect « {name} »</button>
          )}
          {isNew && (
            <>
              <div className="grid-2">
                <label className="field"><span>Spécialité</span><input className="input" onChange={(e) => setNp({ ...np, specialty: e.target.value })} /></label>
                <label className="field"><span>Téléphone</span><input className="input" onChange={(e) => setNp({ ...np, phone: e.target.value })} /></label>
                <label className="field"><span>Nom du contact</span><input className="input" onChange={(e) => setNp({ ...np, contact_name: e.target.value })} /></label>
                <label className="field"><span>Secteur</span>
                  <select className="select" value={np.sector_id} onChange={(e) => setNp({ ...np, sector_id: e.target.value })}>
                    <option value="">—</option>{sectors?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </label>
              </div>
              <div className="grid-2">
                <label className="field"><span>Lien Google Maps</span><input className="input" onChange={(e) => setNp({ ...np, maps_url: e.target.value })} /></label>
                {!isVisit ? (
                  <label className="field"><span>Pipeline d’origine</span>
                    <select className="select" value={np.source} onChange={(e) => setNp({ ...np, source: e.target.value })}>
                      <option value="cold_mailing">Cold mailing</option><option value="ads">Sponsoring / Ads</option><option value="sedentaire">Prospection sédentaire</option>
                    </select>
                  </label>
                ) : <label className="field"><span>Adresse</span><input className="input" onChange={(e) => setNp({ ...np, address: e.target.value })} /></label>}
              </div>
            </>
          )}
          <label className="field">
            <span>{isVisit ? 'Statut de la visite' : 'Raison de l’appel'}</span>
            <select className="select" value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="">Choisir…</option>
              {GROUPS.map(([g, list]) => {
                const shown = list.filter((r) => reasons.includes(r));
                return shown.length ? <optgroup key={g} label={g}>{shown.map((r) => <option key={r} value={r}>{REASON_LABEL[r]}</option>)}</optgroup> : null;
              })}
            </select>
          </label>
          {reason && <div className="notice">{RULES[reason]}</div>}
          {reason === 'signe' && <SignFields value={sign} onChange={setSign} email={picked?.email} />}
          <label className="field"><span>Notes</span><textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        </>
      )}
    </Modal>
  );
}

// Doublon probable : même commercial, même fiche, même raison et mêmes notes, moins de 10 minutes après une première déclaration
function duplicates(rows: any[]) {
  const out = new Set<number>();
  const seen: Record<string, any[]> = {};
  for (const r of [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id)) {
    const k = [r.user_id, r.prospect_id, r.reason, r.outcome || '', (r.notes || '').trim()].join('|');
    const t = new Date(r.created_at.replace(' ', 'T')).getTime();
    if ((seen[k] || []).some((x) => t - x < 10 * 60000)) out.add(r.id);
    (seen[k] ||= []).push(t);
  }
  return out;
}

const dayLabel = (d: string, today: string) => {
  if (d === today) return 'Aujourd’hui';
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (d === y.toISOString().slice(0, 10)) return 'Hier';
  return new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, (c) => c.toUpperCase());
};

export default function Reporting() {
  const me = useMe();
  const run = useAction();
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({ from: '', to: '', reason: '', entry_type: '', name: '', user_id: '' });
  const [period, setPeriod] = useState('');
  const { data: rows, reload } = useData<any[]>(`/reports${qs(f)}`, [f]);
  const isManager = ['admin', 'responsable_commercial'].includes(me.role);
  const { data: team } = useData<any[]>(isManager ? '/users?role=commercial_sedentaire,commercial_terrain,responsable_commercial' : null);
  const [form, setForm] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  useEffect(() => { if (window.location.search.includes('new=1')) setForm(true); }, []);

  const setPeriodF = (p: string) => {
    setPeriod(p);
    const d = new Date();
    if (p === 'jour') setF({ ...f, from: today, to: today });
    else if (p === 'semaine') { d.setDate(d.getDate() - 6); setF({ ...f, from: d.toISOString().slice(0, 10), to: today }); }
    else if (p === 'mois') { d.setDate(1); setF({ ...f, from: d.toISOString().slice(0, 10), to: today }); }
    else setF({ ...f, from: '', to: '' });
  };
  const todayCount = rows?.filter((r) => r.created_at.startsWith(today)).length ?? 0;
  const dups = useMemo(() => duplicates(rows || []), [rows]);
  const canDelete = (r: any) => isManager || r.user_id === me.id;
  const remove = (r: any) => {
    if (!confirm(`Supprimer cette déclaration (${r.prospect_name}, ${REASON_LABEL[r.reason] || r.reason}) ?${dups.has(r.id) ? '' : ' La fiche, le deal ou le dossier qu’elle a pu créer restent en place.'}`)) return;
    run(() => api(`/reports/${r.id}`, { method: 'DELETE' }), 'Déclaration supprimée', reload);
  };
  const activeFilters = [period, f.reason, f.entry_type, f.user_id, f.name].filter(Boolean).length;
  const byDay = useMemo(() => {
    const m: Record<string, any[]> = {};
    for (const r of rows || []) (m[r.created_at.slice(0, 10)] ||= []).push(r);
    return Object.entries(m);
  }, [rows]);
  const label = me.role === 'commercial_terrain' ? 'Déclarer une visite' : isManager ? 'Déclarer un appel ou une visite' : 'Déclarer un appel';

  return (
    <>
      <PageHead
        title={isManager ? 'Reporting de l’équipe' : 'Mon reporting'}
        sub={isManager ? 'Tout ce que les commerciaux déclarent, jour après jour.' : `Tout ce que vous avez déclaré depuis votre intégration · ${todayCount} aujourd’hui.`}
        actions={<button className="btn btn-primary rep-new" onClick={() => setForm(true)}>+ {label}</button>}
      />
      {dups.size > 0 && (
        <div className="notice rep-dup-note">{dups.size} doublon{dups.size > 1 ? 's' : ''} probable{dups.size > 1 ? 's' : ''} (même fiche, même raison, envoyé{dups.size > 1 ? 's' : ''} deux fois) : repérez « Doublon » et supprimez-le.</div>
      )}
      <button type="button" className="btn btn-ghost btn-sm rep-filter-toggle" onClick={() => setShowFilters(!showFilters)} aria-expanded={showFilters}>
        Filtres{activeFilters ? ` · ${activeFilters}` : ''} {showFilters ? '▴' : '▾'}
      </button>
      <div className={`filters rep-filters ${showFilters ? 'open' : ''}`}>
        <select className="select" value={period} onChange={(e) => setPeriodF(e.target.value)}>
          <option value="">Toute la période</option><option value="jour">Aujourd’hui</option><option value="semaine">7 derniers jours</option><option value="mois">Ce mois</option>
        </select>
        <select className="select" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })}>
          <option value="">Toutes les raisons</option>
          {Object.entries(REASON_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select className="select" value={f.entry_type} onChange={(e) => setF({ ...f, entry_type: e.target.value })}>
          <option value="">Prospects et deals</option><option value="prospect">Prospects</option><option value="deal">Deals</option>
        </select>
        {isManager && (
          <select className="select" value={f.user_id} onChange={(e) => setF({ ...f, user_id: e.target.value })}>
            <option value="">Tous les commerciaux</option>{team?.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        )}
        <input className="input" placeholder="Nom du client" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      </div>
      {rows?.length === 0 ? <Empty>Aucune déclaration sur cette période.</Empty> : (
        <>
          <div className="table-wrap rep-table">
            <table className="t">
              <thead><tr><th>Date</th><th>Client / prospect</th><th>Type</th><th>Raison</th>{isManager && <th>Commercial</th>}<th>Notes</th><th /></tr></thead>
              <tbody>
                {rows?.map((r) => (
                  <tr key={r.id} className={dups.has(r.id) ? 'rep-dup' : ''}>
                    <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(r.created_at, true)}{dups.has(r.id) && <span className="sub"><span className="badge danger">Doublon</span></span>}</td>
                    <td><b>{r.prospect_name}</b><span className="sub"><Badge map={PROSPECT_LABEL} value={r.label} /></span></td>
                    <td>{r.channel === 'visite' ? 'Visite' : 'Appel'}{r.entry_type === 'deal' && <span className="badge navy" style={{ marginLeft: 6 }}>deal</span>}</td>
                    <td>{REASON_LABEL[r.reason]}{r.outcome && <> · <Badge map={DEAL_STATUS} value={r.outcome === 'reprogrammer' ? 'programme' : r.outcome} /></>}</td>
                    {isManager && <td>{r.user_name}</td>}
                    <td style={{ color: 'var(--muted)', fontSize: 13, maxWidth: 300 }}>{r.notes}</td>
                    <td className="row-actions">{canDelete(r) && <button className={`btn btn-xs ${dups.has(r.id) ? 'btn-danger' : 'btn-ghost danger-text'}`} onClick={() => remove(r)}>Supprimer</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Téléphone : une carte par déclaration, regroupées par jour */}
          <div className="rep-cards">
            {byDay.map(([d, list]) => (
              <section key={d}>
                <h3 className="rep-day">{dayLabel(d, today)}<small>{list.length} déclaration{list.length > 1 ? 's' : ''}</small></h3>
                {list.map((r: any) => (
                  <article key={r.id} className={`rep-card ${dups.has(r.id) ? 'rep-dup' : ''}`}>
                    <div className="rep-card-top">
                      <span className="rep-time">{r.created_at.slice(11, 16)}</span>
                      <span className={`badge ${r.channel === 'visite' ? 'accent' : ''}`}>{r.channel === 'visite' ? 'Visite' : 'Appel'}</span>
                      {r.entry_type === 'deal' && <span className="badge navy">deal</span>}
                      {dups.has(r.id) && <span className="badge danger">Doublon</span>}
                    </div>
                    <b className="rep-name">{r.prospect_name}</b>
                    <div className="rep-reason">{REASON_LABEL[r.reason]}{r.outcome && <> · <Badge map={DEAL_STATUS} value={r.outcome === 'reprogrammer' ? 'programme' : r.outcome} /></>} <Badge map={PROSPECT_LABEL} value={r.label} /></div>
                    {r.notes && <p className="rep-notes">{r.notes}</p>}
                    <div className="rep-card-foot">
                      <span>{isManager ? r.user_name : ''}</span>
                      {canDelete(r) && <button className={`btn btn-xs ${dups.has(r.id) ? 'btn-danger' : 'btn-ghost danger-text'}`} onClick={() => remove(r)}>Supprimer</button>}
                    </div>
                  </article>
                ))}
              </section>
            ))}
          </div>
        </>
      )}
      {/* Téléphone : bouton de déclaration toujours à portée du pouce */}
      <button type="button" className="rep-fab" onClick={() => setForm(true)} aria-label={label}>+</button>
      {form && <ReportForm onClose={() => setForm(false)} onDone={reload} />}
    </>
  );
}
