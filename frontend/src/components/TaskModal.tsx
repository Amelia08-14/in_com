'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react';
import { Badge, Modal, useAction, useData } from '@/components/ui';
import { api, fmtDate } from '@/lib/api';
import { useMe } from '@/lib/me';
import { TASK_STATUS } from '@/lib/labels';
import NextStep, { type Step } from '@/components/NextStep';
import ClientFiles from '@/components/ClientFiles';
import JournalBox, { MoveModal } from '@/components/Journal';
import { HOW } from '@/components/ApproveForClient';

const ACTION_LABEL: Record<string, string> = {
  generation: 'Tâche générée par le CRM', ouverture: 'Ouverte', creation: 'Conception ajoutée', modification: 'Modification terminée',
  validation_technique: 'Validée en interne', refus_technique: 'Refusée par le responsable technique', refus_cc: 'Modification demandée par le CC',
  refus_client: 'Modification demandée par le client', refus_cm: 'Modification demandée par le community manager', refus_com: 'Modification demandée par le responsable communication', validation_client: 'Validée', publication: 'Publiée', reattribution: 'Réattribuée', creation_manuelle: 'Créée', lien_corrige: 'Lien corrigé', echeance: 'Échéance modifiée', deplacement: 'Déplacée', modification_calendrier: 'Modifiée dans le calendrier',
};

// Prochaine étape de la tâche, dite à la personne qui l'ouvre
function taskStep(t: any, me: any): Step {
  const mine = t.assigned_to === me.id;
  const by = t.assigned_name || 'le créateur';
  if (t.paused) return { tone: 'wait', title: 'Tâche gelée', you: 'Le client est suspendu (retard de paiement, pas de réponse ou contenus non reçus), ou son contrat est annulé.', then: 'elle reprend quand un responsable réactive le client dans son dossier.' };
  switch (t.status) {
    case 'a_faire': case 'en_cours':
      return mine ? { title: 'Réaliser et envoyer', you: 'Réalisez le contenu, puis collez le lien du fichier et cliquez « Ajouter ».', then: 'le responsable technique valide ou demande une modification.' }
        : { tone: 'wait', title: 'En réalisation', you: `${by} réalise ce contenu.` };
    case 'modification_demandee':
      return mine ? { title: 'Corriger', you: `Corrigez selon la note${t.last_note ? ` : « ${t.last_note} »` : ''}, puis déposez la nouvelle version.`, then: 'elle repart en validation technique.' }
        : { tone: 'wait', title: 'Modification en cours', you: `${by} corrige le contenu.` };
    case 'validation_technique':
      return me.role === 'responsable_technique' && !mine ? { title: 'Valider en interne', you: 'Ouvrez la version, puis validez ou demandez une modification avec une note précise.', then: 'validé, le contenu part chez le client ; refusé, il revient au créateur.' }
        : { tone: 'wait', title: 'En validation technique', you: 'Le responsable technique vérifie le contenu.' };
    case 'validation_client':
      return ['client', 'charge_clientele', 'responsable_communication', 'community_manager'].includes(me.role) ? { title: me.role === 'client' ? 'Votre avis' : 'Valider le travail', you: me.role === 'client' ? 'Ouvrez la version, puis validez ou demandez une modification.' : 'Ouvrez la version (montrez-la au client si besoin), puis validez ou demandez une modification avec une note.', then: 'validé, le contenu part en publication ; sinon, il revient au créateur avec la note.' }
        : { tone: 'wait', title: 'Chez le client', you: 'Le client valide ou demande une modification ; le responsable communication ou le community manager peut le faire pour lui.' };
    case 'validee':
      return me.role === 'community_manager' ? { title: 'Publier', you: 'Programmez ou publiez le contenu, puis cliquez « Marquer comme publiée ».', then: 'quand tout le mois est validé et publié, le dossier passe « Livré ».' }
        : { tone: 'done', title: 'Validée par le client', you: t.type === 'dev' ? 'Livraison faite.' : 'Le community manager la publie.' };
    default: return { tone: 'done', title: 'Publiée' };
  }
}

export default function TaskModal({ id, onClose, onDone }: { id: number; onClose: () => void; onDone: () => void }) {
  const me = useMe();
  const run = useAction();
  const { data: t, reload, error } = useData<any>(`/tasks/${id}`);
  // Le responsable technique valide en interne et réattribue
  const isResp = me.role === 'responsable_technique';
  const [file, setFile] = useState('');
  const [note, setNote] = useState('');
  const [how, setHow] = useState('');
  const [to, setTo] = useState('');
  // Correction du lien d'une version (mauvais lien Drive, Canva…)
  const [fix, setFix] = useState<{ version: number; url: string } | null>(null);
  // Échéance fixée par un responsable
  const canDue = ['admin', 'responsable_technique', 'responsable_communication'].includes(me.role);
  const [due, setDue] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const { data: gds } = useData<any[]>(isResp ? '/users?role=graphiste' : null);
  const done = () => { reload(); onDone(); };
  const act = (path: string, body: any, msg: string, close = true) => run(() => api(`/tasks/${id}/${path}`, { body }), msg, () => { done(); if (close) onClose(); });

  // Ouvrir la tâche → En cours
  useEffect(() => {
    if (t && !t.paused && t.assigned_to === me.id && t.status === 'a_faire') api(`/tasks/${id}/open`, { method: 'POST' }).then(done).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t?.status]);

  if (!t) return <Modal title="Tâche" onClose={onClose}>{error ? <p className="form-err">Impossible d’ouvrir la tâche : {error}</p> : <p>Chargement…</p>}</Modal>;
  const mine = t.assigned_to === me.id;
  const live = !t.paused;
  const open = live && ['a_faire', 'en_cours', 'modification_demandee'].includes(t.status);
  const last = t.versions[0];

  return (
    <Modal title={t.theme || 'Tâche'} onClose={onClose} wide>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <Badge map={TASK_STATUS} value={t.status} />
        {t.paused ? <span className="badge danger">Gelée</span> : null}
        <span className="badge neutral">{t.type}</span>
        <span className="badge neutral">{t.part === 'modification' ? 'Modification' : 'Création'}</span>
        {t.modif_count > 0 && <span className="badge danger">{t.modif_count} modif.</span>}
        {due !== null ? (
          <span className="files-add">
            <input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} autoFocus />
            <button className="btn btn-primary btn-xs" disabled={!due} onClick={() => run(() => api('/tasks/due', { body: { ids: [id], due_date: due } }), 'Échéance modifiée', () => { setDue(null); done(); })}>Enregistrer</button>
            <button className="btn btn-ghost btn-xs" onClick={() => setDue(null)}>Annuler</button>
          </span>
        ) : <>
          <span style={{ color: 'var(--muted)', fontSize: 13 }}>Échéance {fmtDate(t.due_date)}</span>
          {canDue && live && !['validee', 'publiee'].includes(t.status) && <button className="link-btn" style={{ fontSize: 13 }} onClick={() => setDue(String(t.due_date).slice(0, 10))}>Modifier</button>}
          {!canDue && open && (mine || ['community_manager', 'charge_clientele'].includes(me.role)) && <button className="link-btn" style={{ fontSize: 13 }} onClick={() => setMoving(true)}>Déplacer</button>}
        </>}
      </div>
      <NextStep step={taskStep(t, me)} />
      <dl className="kv">
        <dt>Client</dt><dd>{t.client?.name} · formule {t.client?.offer || '—'}</dd>
        <dt>Brief</dt><dd style={{ whiteSpace: 'pre-line' }}>{t.brief || '—'}</dd>
        {t.last_note && <><dt>Dernière note</dt><dd><div className="notice">{t.last_note}</div></dd></>}
        {last && <><dt>Version actuelle</dt><dd>
          {fix?.version === last.version ? (
            <span className="files-add">
              <input className="input" value={fix!.url} onChange={(e) => setFix({ version: last.version, url: e.target.value })} autoFocus placeholder="https://" />
              <button className="btn btn-primary btn-xs" disabled={!fix!.url.trim()} onClick={() => run(() => api(`/tasks/${id}/versions/${last.version}`, { method: 'PATCH', body: { file_url: fix!.url.trim() } }), 'Lien corrigé', () => { setFix(null); done(); })}>Enregistrer</button>
              <button className="btn btn-ghost btn-xs" onClick={() => setFix(null)}>Annuler</button>
            </span>
          ) : <>
            <a href={last.file_url} target="_blank" rel="noreferrer" style={{ color: 'var(--blue)', fontWeight: 600 }}>V{last.version} — ouvrir</a> <span style={{ color: 'var(--muted)' }}>· {fmtDate(last.created_at, true)}</span>
            {(mine || last.created_by === me.id || ['admin', 'responsable_technique', 'responsable_communication'].includes(me.role)) && me.role !== 'client' && (
              <button className="link-btn" style={{ marginLeft: 10, fontSize: 13 }} onClick={() => setFix({ version: last.version, url: last.file_url })}>Corriger le lien</button>
            )}
          </>}
        </dd></>}
      </dl>
      {moving && <MoveModal tasks={[t]} onClose={() => setMoving(false)} onDone={done} />}
      {me.role !== 'client' && t.client?.id && <ClientFiles prospectId={t.client.id} title="Charte, logos et documents du client" compact />}

      {mine && open && (
        <div className="card">
          <h2>{t.part === 'modification' ? 'Déposer la version corrigée' : 'Ajouter la conception'}</h2>
          <label className="field"><span>Lien du fichier (Drive, Canva, Figma…)</span><input className="input" value={file} onChange={(e) => setFile(e.target.value)} placeholder="https://" /></label>
          <label className="field" style={{ marginTop: 10 }}><span>Commentaire</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <button className="btn btn-primary" style={{ marginTop: 12 }} disabled={!file} onClick={() => act('submit', { file_url: file, comment: note }, t.part === 'modification' ? 'Modification terminée — en validation technique' : 'Conception ajoutée — en validation technique')}>
            {t.part === 'modification' ? 'Modification terminée' : 'Ajouter'}
          </button>
        </div>
      )}

      {live && (mine || canDue || ['community_manager', 'charge_clientele'].includes(me.role)) && <JournalBox task={t} onDone={done} />}

      {live && isResp && !mine && t.status === 'validation_technique' && (
        <div className="card">
          <h2>Validation technique</h2>
          <label className="field"><span>Note (obligatoire en cas de refus)</span><textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
            <button className="btn btn-ok" onClick={() => act('tech-review', { decision: 'valider', note }, 'Envoyée en validation client')}>Valider</button>
            <button className="btn btn-danger" disabled={!note} onClick={() => act('tech-review', { decision: 'refuser', note }, 'Renvoyée au graphiste')}>Refuser</button>
          </div>
        </div>
      )}

      {live && me.role === 'client' && t.status === 'validation_client' && (
        <div className="card">
          <h2>Validation de votre contenu</h2>
          <label className="field"><span>Note (obligatoire pour une modification)</span><textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
            <button className="btn btn-ok" onClick={() => act('client-review', { decision: 'valider', note }, 'Conception validée')}>Valider</button>
            <button className="btn btn-danger" disabled={!note} onClick={() => act('client-review', { decision: 'modifier', note }, 'Modification demandée')}>Demander une modification</button>
          </div>
        </div>
      )}

      {/* L'équipe valide pour le client (accord donné par téléphone, client qui ne répond pas…) ; la responsable
          communication peut aussi valider directement un contenu encore en validation technique */}
      {live && ((['charge_clientele', 'responsable_communication', 'community_manager', 'admin'].includes(me.role) && t.status === 'validation_client')
        || (['responsable_communication', 'admin'].includes(me.role) && t.status === 'validation_technique' && !mine)) && (
        <div className="card">
          <h2>{t.status === 'validation_technique' ? 'Valider directement pour le client' : 'Validation pour le client'}</h2>
          {t.status === 'validation_technique' && <p className="progress-line" style={{ margin: 0 }}>Ce contenu n’est pas encore passé par la validation technique : en le validant ici, les deux étapes sont validées d’un coup.</p>}
          <div className="field"><span>Comment le client a-t-il donné son accord ?</span>
            <div className="reason-list" role="radiogroup" aria-label="Accord du client">
              {HOW.map(([k, l]) => <button type="button" key={k} role="radio" aria-checked={how === k} className={`chip-btn ${how === k ? 'on' : ''}`} onClick={() => setHow(k)}>{l}</button>)}
            </div>
          </div>
          <label className="field"><span>Note (obligatoire pour une modification, facultative pour une validation)</span><textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <div style={{ display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
            <button className="btn btn-ok" disabled={!how} onClick={() => act('client-review', { decision: 'valider', how, note }, 'Validé pour le client')}>Valider pour le client</button>
            {t.status === 'validation_client' && <button className="btn btn-danger" disabled={!note} onClick={() => act('client-review', { decision: 'modifier', note }, 'Modification demandée')}>Demander une modification</button>}
          </div>
        </div>
      )}

      {live && me.role === 'community_manager' && t.status === 'validee' && (
        <button className="btn btn-primary" style={{ justifySelf: 'start' }} onClick={() => act('publish', {}, 'Publiée')}>Marquer comme publiée</button>
      )}

      {isResp && open && (
        <div className="card">
          <h2>Réattribuer (cas critique de retard)</h2>
          <div style={{ display: 'flex', gap: 10 }}>
            <select className="select" value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">Choisir un graphiste…</option>
              {gds?.filter((g) => g.id !== t.assigned_to).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
            <button className="btn btn-dark" disabled={!to} onClick={() => act('reassign', { user_id: to }, 'Tâche réattribuée')}>Réattribuer</button>
          </div>
        </div>
      )}

      {t.versions.length > 1 && (
        <div>
          <h4 style={{ fontSize: 15, marginBottom: 8 }}>Versions</h4>
          {t.versions.map((v: any) => <div key={v.id} style={{ fontSize: 14 }}><a href={v.file_url} target="_blank" rel="noreferrer" style={{ color: 'var(--blue)' }}>V{v.version}</a> · {v.author} · {fmtDate(v.created_at, true)}{v.comment ? ` · ${v.comment}` : ''}</div>)}
        </div>
      )}
      <div>
        <h4 style={{ fontSize: 15, marginBottom: 10 }}>Historique</h4>
        <div className="timeline">
          {t.history.map((h: any) => (
            <div key={h.id}><div><b>{ACTION_LABEL[h.action] || h.action}</b>{h.user_name ? ` — ${h.user_name}` : ''}<small>{fmtDate(h.created_at, true)}{h.note ? ` · ${h.note}` : ''}</small></div></div>
          ))}
        </div>
      </div>
      {me.role === 'admin' && (
        <button className="btn btn-ghost btn-sm danger-text" style={{ justifySelf: 'start' }}
          onClick={() => confirm(`Supprimer la tâche « ${t.theme || t.type} » ? Son historique et ses versions seront aussi supprimés.`)
            && run(() => api(`/tasks/${id}`, { method: 'DELETE' }), 'Tâche supprimée', () => { onDone(); onClose(); })}>
          Supprimer la tâche
        </button>
      )}
    </Modal>
  );
}
