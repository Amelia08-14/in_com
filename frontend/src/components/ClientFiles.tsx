'use client';
// Documents du client, déposés dans le CRM (plus de lien Drive) : contrat, charte graphique, logos, photos.
// Le client les dépose depuis son espace ; toute l'équipe qui suit le client peut en ajouter et les ouvrir.
import { useRef, useState } from 'react';
import { Badge, useData, useToast } from '@/components/ui';
import { TASK_STATUS } from '@/lib/labels';
import { api, fmtDate, fmtSize, openFile, uploadFile, type FileRow } from '@/lib/api';
import { useMe } from '@/lib/me';

export const FILE_CATEGORIES: [string, string][] = [
  ['charte', 'Charte graphique'], ['logo', 'Logos'], ['photo', 'Photos et visuels'], ['contrat', 'Contrat et documents officiels'],
  ['administratif', 'Dossier administratif'], ['document', 'Autres documents'],
];
const LABEL: Record<string, string> = { ...Object.fromEntries(FILE_CATEGORIES), lien: 'Liens (Drive, Instagram…)' };

function FileItem({ f, canDelete, onDelete }: { f: FileRow; canDelete: boolean; onDelete: () => void }) {
  const toast = useToast();
  const icon = f.url ? 'LIEN' : /image/.test(f.mime || '') ? 'IMG' : /pdf/.test(f.mime || '') ? 'PDF' : (f.name.split('.').pop() || 'DOC').slice(0, 4).toUpperCase();
  return (
    <li className="file-item">
      <button type="button" className="file-open" onClick={() => openFile(f).catch((e) => toast(e.message, true))}>
        <span className="file-ico" aria-hidden="true">{icon}</span>
        <span className="file-name"><b>{f.name}</b><small>{f.url ? f.url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 40) : fmtSize(f.size)}{f.created_at ? ` · ${fmtDate(f.created_at)}` : ''}{f.uploaded_by_name ? ` · ${f.uploaded_by_role === 'client' ? 'déposé par le client' : f.uploaded_by_name}` : ''}</small></span>
      </button>
      {canDelete && <button type="button" className="btn btn-ghost btn-xs danger-text" onClick={onDelete}>Retirer</button>}
    </li>
  );
}

export default function ClientFiles({ prospectId, dossierId, title = 'Documents du client', hint, compact }: { prospectId?: number | null; dossierId?: number | null; title?: string; hint?: string; compact?: boolean }) {
  const me = useMe();
  const toast = useToast();
  const isClient = me.role === 'client';
  const path = isClient ? '/files' : prospectId ? `/files?prospect_id=${prospectId}` : null;
  const { data: files, reload } = useData<FileRow[]>(path, [prospectId]);
  // Fichiers d'avant : liens (signature, Drive, reporting) et conceptions déjà envoyées au client
  const { data: history, reload: reloadHistory } = useData<{ links: any[]; deliverables: any[] }>(isClient ? '/files/history' : prospectId ? `/files/history?prospect_id=${prospectId}` : null, [prospectId]);
  const [allSent, setAllSent] = useState(false);
  const sent = history?.deliverables || [];
  // Lien saisi par erreur : l'équipe le corrige ou le retire
  const [linkEdit, setLinkEdit] = useState<{ key: string; url: string } | null>(null);
  const saveLink = (l: any, url: string) => {
    if (!url && !confirm('Retirer ce lien ?')) return;
    api('/files/links', { method: 'PATCH', body: { prospect_id: prospectId, kind: l.kind, report_id: l.report_id, url } })
      .then(() => { toast(url ? 'Lien corrigé' : 'Lien retiré'); setLinkEdit(null); reloadHistory(); }).catch((e) => toast(e.message, true));
  };
  const [category, setCategory] = useState(isClient ? 'logo' : 'charte');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const manager = ['admin', 'responsable_communication', 'responsable_commercial', 'responsable_technique'].includes(me.role);

  const send = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    let ok = 0;
    for (const file of Array.from(list)) {
      try { await uploadFile(file, { prospect_id: isClient ? undefined : prospectId, dossier_id: dossierId, category }); ok++; } catch (e) { toast((e as Error).message, true); }
    }
    setBusy(false);
    if (input.current) input.current.value = '';
    if (ok) { toast(ok > 1 ? `${ok} documents ajoutés` : 'Document ajouté'); reload(); }
  };
  const remove = (f: FileRow) => {
    if (!confirm(`Retirer « ${f.name} » ?`)) return;
    api(`/files/${f.id}`, { method: 'DELETE' }).then(() => { toast('Document retiré'); reload(); }).catch((e) => toast(e.message, true));
  };
  // Le client dépose ses documents ; côté équipe, il faut connaître la fiche du client
  const canUpload = isClient || !!prospectId;
  const [link, setLink] = useState('');
  const [linkName, setLinkName] = useState('');
  const [linking, setLinking] = useState(false);
  const sendLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setLinking(true);
    try {
      await api('/files/links', { body: { prospect_id: isClient ? undefined : prospectId, url: link, name: linkName } });
      toast('Lien ajouté'); setLink(''); setLinkName(''); reload();
    } catch (err) { toast((err as Error).message, true); }
    setLinking(false);
  };
  const groups = Object.keys(LABEL).map((k) => [k, (files || []).filter((f) => f.category === k)] as const).filter(([, l]) => l.length);

  return (
    <div className={`files-card ${compact ? 'compact' : ''}`}>
      <div className="files-head">
        <div><h3>{title}</h3>{hint && <p>{hint}</p>}</div>
        {canUpload && (
          <div className="files-add">
            <select className="select" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Type de document">
              {FILE_CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <label className={`btn btn-dark btn-sm ${busy ? 'disabled' : ''}`}>
              {busy ? 'Envoi…' : '+ Ajouter'}
              <input ref={input} type="file" multiple hidden disabled={busy} onChange={(e) => send(e.target.files)}
                accept="image/*,application/pdf,.ai,.psd,.eps,.svg,.zip,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt" />
            </label>
          </div>
        )}
      </div>
      {canUpload && (
        <form className="files-link" onSubmit={sendLink}>
          <b>Ajouter un lien</b>
          <small>Google Drive, WeTransfer, Instagram… Pratique pour vos vidéos et vos fichiers de plus de 25 Mo. Sur Drive, choisissez « Tous les utilisateurs disposant du lien ».</small>
          <div className="files-add">
            <input className="input" type="text" inputMode="url" autoCapitalize="none" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Collez votre lien ici" aria-label="Lien" />
            <input className="input" value={linkName} maxLength={120} onChange={(e) => setLinkName(e.target.value)} placeholder="Nom (facultatif)" aria-label="Nom du lien" />
            <button className="btn btn-dark btn-sm" disabled={linking || !link.trim()}>{linking ? 'Envoi…' : 'Ajouter le lien'}</button>
          </div>
        </form>
      )}
      {!path ? <p className="muted-line">Les documents s’ajoutent une fois la fiche du client créée.</p> : !files ? <p className="muted-line">Chargement…</p> : files.length === 0 ? (
        <p className="muted-line">{isClient ? 'Aucun document déposé pour l’instant. Ajoutez vos logos, votre charte graphique et vos photos : votre équipe les retrouve aussitôt.' : 'Aucun document déposé ici pour l’instant. Le client peut aussi les déposer depuis son espace.'}</p>
      ) : groups.map(([k, list]) => (
        <div key={k} className="files-group">
          <small>{LABEL[k]}</small>
          <ul>{list.map((f) => <FileItem key={f.id} f={f} canDelete={f.uploaded_by === me.id || manager} onDelete={() => remove(f)} />)}</ul>
        </div>
      ))}
      {sent.length > 0 && (
        <div className="files-group">
          <small>{isClient ? 'Contenus qui vous ont été présentés' : 'Conceptions envoyées'} ({sent.length})</small>
          <ul>{(allSent ? sent : sent.slice(0, 6)).map((d: any) => (
            <li key={d.task_id} className="file-item">
              <a className="file-open" href={d.file_url} target="_blank" rel="noreferrer">
                <span className="file-ico" aria-hidden="true">V{d.version}</span>
                <span className="file-name"><b>{d.theme || d.type}</b><small>{fmtDate(d.created_at)}{d.author ? ` · ${d.author}` : ''}</small></span>
              </a>
              <Badge map={TASK_STATUS} value={d.status} />
            </li>
          ))}</ul>
          {sent.length > 6 && <button type="button" className="link-btn" style={{ fontSize: 13 }} onClick={() => setAllSent(!allSent)}>{allSent ? 'Voir moins' : `Voir les ${sent.length}`}</button>}
        </div>
      )}
      {(history?.links?.length || 0) > 0 && (
        <div className="files-group">
          <small>Liens d’avant le CRM</small>
          <ul>{history!.links.map((l: any) => {
            const key = `${l.kind}-${l.report_id || ''}`;
            return linkEdit?.key === key ? (
              <li key={l.url} className="files-add">
                <input className="input" value={linkEdit.url} onChange={(e) => setLinkEdit({ key, url: e.target.value })} autoFocus placeholder="https://drive.google.com/…" />
                <button type="button" className="btn btn-primary btn-xs" disabled={!linkEdit.url.trim()} onClick={() => saveLink(l, linkEdit.url.trim())}>Enregistrer</button>
                <button type="button" className="btn btn-ghost btn-xs danger-text" onClick={() => saveLink(l, '')}>Retirer</button>
                <button type="button" className="btn btn-ghost btn-xs" onClick={() => setLinkEdit(null)}>Annuler</button>
              </li>
            ) : (
              <li key={l.url} className="file-item">
                <a className="file-open" href={l.url} target="_blank" rel="noreferrer">
                  <span className="file-ico" aria-hidden="true">LIEN</span>
                  <span className="file-name"><b>{l.label}</b><small>{l.url.replace(/^https?:\/\//, '').slice(0, 60)}{l.date ? ` · ${fmtDate(l.date)}` : ''}{l.who ? ` · ${l.who}` : ''}</small></span>
                </a>
                {!isClient && l.kind && <button type="button" className="btn btn-ghost btn-xs" onClick={() => setLinkEdit({ key, url: l.url })}>Modifier</button>}
              </li>
            );
          })}</ul>
          <p className="muted-line" style={{ fontSize: 12.5 }}>Liens externes (Drive, WeTransfer…) : ils peuvent demander un accès. Pour les garder sans souci, téléchargez-les puis ajoutez-les ici.</p>
        </div>
      )}
    </div>
  );
}

// Pièces jointes d'une signature : déposées avant que le dossier existe, rattachées à l'enregistrement
export function PendingFiles({ value, onChange }: { value: FileRow[]; onChange: (v: FileRow[]) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const send = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    const added: FileRow[] = [];
    for (const file of Array.from(list)) {
      try { added.push(await uploadFile(file, { category: 'contrat' })); } catch (e) { toast((e as Error).message, true); }
    }
    setBusy(false);
    onChange([...value, ...added]);
  };
  return (
    <div className="pending-files">
      <label className={`btn btn-ghost btn-sm ${busy ? 'disabled' : ''}`}>
        {busy ? 'Envoi…' : value.length ? '+ Ajouter une photo ou un PDF' : 'Prendre en photo ou joindre le contrat'}
        <input type="file" multiple hidden disabled={busy} accept="image/*,application/pdf" onChange={(e) => { send(e.target.files); e.target.value = ''; }} />
      </label>
      {value.length > 0 && (
        <ul>{value.map((f) => (
          <li key={f.id}><span>✓ {f.name} <small>{fmtSize(f.size)}</small></span>
            <button type="button" className="btn btn-ghost btn-xs" onClick={() => { api(`/files/${f.id}`, { method: 'DELETE' }).catch(() => {}); onChange(value.filter((x) => x.id !== f.id)); }}>Retirer</button></li>
        ))}</ul>
      )}
    </div>
  );
}
