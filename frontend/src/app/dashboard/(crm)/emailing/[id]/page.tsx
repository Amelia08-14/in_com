'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Une campagne : contenu (blocs + aperçu), destinataires, envoi de test, envoi espacé et son suivi
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Badge, Modal, PageHead, useData, useToast } from '@/components/ui';
import { api, fmtDate } from '@/lib/api';
import BlocksEditor, { FormattingHelp } from '@/components/emailing/BlocksEditor';
import EmailPreview from '@/components/emailing/EmailPreview';
import { CAMPAIGN_STATUS, RECIPIENT_STATUS, plural } from '@/components/emailing/labels';

function Recipients({ c, onChanged }: { c: any; onChanged: () => void }) {
  const toast = useToast();
  const { data, reload } = useData<any>(`/emailing/${c.id}/recipients`, [c.audiences.join(','), c.extra_emails, c.excluded_emails.join(',')]);
  const [extra, setExtra] = useState(c.extra_emails || '');
  const [filter, setFilter] = useState('');
  const excluded = useMemo(() => new Set(c.excluded_emails), [c.excluded_emails]);
  const patch = (body: any) => api(`/emailing/${c.id}`, { method: 'PATCH', body }).then(() => { onChanged(); reload(); }).catch((e) => toast(e.message, true));
  const toggleAudience = (k: string) => patch({ audiences: c.audiences.includes(k) ? c.audiences.filter((a: string) => a !== k) : [...c.audiences, k] });
  const toggleEmail = (e: string) => { const n = new Set(excluded); if (n.has(e)) n.delete(e); else n.add(e); patch({ excluded_emails: [...n] }); };
  const list = (data?.recipients || []).filter((r: any) => !filter || `${r.email} ${r.name || ''} ${r.company || ''}`.toLowerCase().includes(filter.toLowerCase()));
  return (
    <div className="card">
      <h2>Destinataires <span className="badge info">{data ? plural(data.selected_count, 'destinataire') : '…'}</span></h2>
      <div className="mail-audiences">
        {data?.audiences.map((a: any) => (
          <label key={a.key} className={`mail-audience ${c.audiences.includes(a.key) ? 'on' : ''}`}>
            <input type="checkbox" checked={c.audiences.includes(a.key)} onChange={() => toggleAudience(a.key)} />
            <span><b>{a.label}</b> <small>· {plural(a.count, 'adresse')}</small><small className="sub">{a.hint}</small></span>
          </label>
        ))}
      </div>
      <label className="field"><span>Autres adresses (une par ligne, ou « Nom &lt;adresse@exemple.dz&gt; »)</span>
        <textarea className="textarea" rows={3} value={extra} onChange={(e) => setExtra(e.target.value)} onBlur={() => extra !== (c.extra_emails || '') && patch({ extra_emails: extra })} placeholder={'contact@entreprise.dz\nAmina Saidi <amina@entreprise.dz>'} />
      </label>
      {data?.invalid?.length > 0 && <p className="dup-alert" style={{ margin: 0 }}>Adresses non reconnues, ignorées : {data.invalid.join(', ')}</p>}
      {data?.skipped?.length > 0 && <small className="sub">{plural(data.skipped.length, 'adresse ignorée', 'adresses ignorées')} (désinscrites ou fiches « À éviter ») : elles ne recevront rien.</small>}
      <details className="mail-list" open={!!data && data.recipients.length <= 30}>
        <summary>Voir la liste</summary>
        <input className="input" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Chercher un nom, une société, une adresse" />
        <small className="sub">Décochez une adresse pour ne pas lui écrire.</small>
        <ul>
          {list.map((r: any) => (
            <li key={r.email}><input type="checkbox" checked={!r.excluded} onChange={() => toggleEmail(r.email)} aria-label={`Écrire à ${r.email}`} />
              <span className={r.excluded ? 'off' : ''}><b>{r.company || r.name || r.email}</b>{r.company && r.name && <> · {r.name}</>}<small>{r.email} · {r.source}</small></span></li>
          ))}
          {!list.length && <li>Aucun destinataire.</li>}
        </ul>
      </details>
    </div>
  );
}

function Report({ c }: { c: any }) {
  const s = c.stats; const done = s.sent + s.failed + s.skipped; const pct = s.total ? Math.round((done / s.total) * 100) : 0;
  return (
    <div className="card">
      <h2>Suivi de l’envoi</h2>
      <p className="progress-line" style={{ margin: 0 }}>{c.started_at && `Lancée le ${fmtDate(c.started_at, true)}`}{c.sent_by_name && ` par ${c.sent_by_name}`}{c.finished_at && ` · terminée le ${fmtDate(c.finished_at, true)}`}</p>
      <div className="progress"><div style={{ width: `${pct}%`, background: c.status === 'arretee' ? 'var(--orange)' : 'var(--ok)' }} /></div>
      <p style={{ margin: 0, fontSize: 14 }}><b>{s.sent}</b> envoyé{s.sent > 1 ? 's' : ''} · <b>{s.pending}</b> en attente{s.failed > 0 && <b className="danger-text"> · {s.failed} échec{s.failed > 1 ? 's' : ''}</b>}{s.skipped > 0 && ` · ${s.skipped} ignoré${s.skipped > 1 ? 's' : ''} (désinscrits)`} · sur {s.total}</p>
      {c.status === 'envoi' && <small className="sub">Un e-mail toutes les 3 secondes environ, pour ne pas être classé en spam. Vous pouvez quitter cette page : l’envoi continue.</small>}
      {c.stopped_reason && <p className="dup-alert" style={{ margin: 0 }}>{c.stopped_reason}</p>}
      <div className="table-wrap"><table className="t"><tbody>
        {c.recipients.map((r: any) => (
          <tr key={r.id}><td><b>{r.company || r.name || r.email}</b><span className="sub">{r.email}</span>{r.error && <span className="sub danger-text">{r.error}</span>}</td>
            <td style={{ textAlign: 'right' }}><Badge map={RECIPIENT_STATUS} value={r.status} />{r.sent_at && <span className="sub">{fmtDate(r.sent_at, true)}</span>}</td></tr>
        ))}
      </tbody></table></div>
    </div>
  );
}

export default function Campaign() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const { data: c, reload } = useData<any>(`/emailing/${id}`, [id]);
  const [content, setContent] = useState<any>(null);
  const [dirty, setDirty] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState('');
  useEffect(() => { if (c && (!content || !dirty)) setContent({ name: c.name, subject: c.subject, blocks: c.blocks }); }, [c]); // eslint-disable-line react-hooks/exhaustive-deps
  // Pendant l'envoi : le suivi se met à jour toutes les 3 secondes
  useEffect(() => { if (c?.status !== 'envoi') return; const t = setInterval(reload, 3000); return () => clearInterval(t); }, [c?.status, reload]);
  if (!c || !content) return null;
  const draft = c.status === 'brouillon';
  const edit = (p: any) => { setContent({ ...content, ...p }); setDirty(true); };
  const save = () => api(`/emailing/${id}`, { method: 'PATCH', body: content }).then(() => setDirty(false));
  const act = async (key: string, fn: () => Promise<any>, ok?: string) => {
    setBusy(key);
    try { const r = await fn(); if (ok) toast(typeof ok === 'string' ? ok : ''); await reload(); return r; } catch (e: any) { toast(e.message, true); } finally { setBusy(''); }
  };
  return (
    <>
      <Link href="/dashboard/emailing" className="link" style={{ fontSize: 14 }}>← Campagnes</Link>
      <PageHead title={c.name} sub={c.template_name ? `À partir du modèle « ${c.template_name} »` : undefined}
        actions={draft ? <>
          <button className="btn btn-ghost" disabled={!!busy} onClick={() => window.confirm('Supprimer ce brouillon ?') && act('del', () => api(`/emailing/${id}`, { method: 'DELETE' })).then(() => router.push('/dashboard/emailing'))}>Supprimer</button>
          <button className="btn btn-ghost" disabled={!!busy} onClick={() => act('test', () => api('/emailing/test', { body: { subject: content.subject, blocks: content.blocks } }).then((r) => toast(`E-mail de test envoyé à ${r.to}`)))}>Envoyer un test</button>
          <button className="btn btn-dark" disabled={!dirty || !!busy} onClick={() => act('save', save, 'Campagne enregistrée')}>Enregistrer</button>
          <button className="btn btn-primary" disabled={!!busy} onClick={() => setConfirm(true)}>Envoyer…</button>
        </> : <>
          {c.status === 'envoi' && <button className="btn btn-ghost" disabled={!!busy} onClick={() => act('stop', () => api(`/emailing/${id}/stop`, { body: {} }), 'Envoi arrêté')}>Arrêter l’envoi</button>}
          {c.status === 'arretee' && <button className="btn btn-primary" disabled={!!busy} onClick={() => act('resume', () => api(`/emailing/${id}/resume`, { body: {} }), 'Envoi repris')}>Reprendre l’envoi</button>}
          <button className="btn btn-ghost" disabled={!!busy} onClick={() => act('dup', () => api(`/emailing/${id}/duplicate`, { body: {} })).then((r) => r && router.push(`/dashboard/emailing/${r.id}`))}>Dupliquer</button>
        </>} />
      <div className="badges-line"><Badge map={CAMPAIGN_STATUS} value={c.status} />{!c.email_configured && <span className="badge danger">Messagerie (SMTP) non configurée sur le serveur : l’envoi est impossible</span>}</div>
      {!draft && <Report c={c} />}
      <div className="mail-editor">
        <div className="mail-editor-left">
          <div className="card">
            <label className="field"><span>Nom de la campagne (pour l’équipe)</span><input className="input" value={content.name} disabled={!draft} onChange={(e) => edit({ name: e.target.value })} /></label>
            <label className="field"><span>Objet de l’e-mail</span><input className="input" value={content.subject} disabled={!draft} onChange={(e) => edit({ subject: e.target.value })} /></label>
            <FormattingHelp />
          </div>
          <BlocksEditor blocks={content.blocks} onChange={(blocks) => edit({ blocks })} disabled={!draft} />
          {draft && <Recipients c={c} onChanged={reload} />}
        </div>
        <div className="mail-editor-right"><EmailPreview subject={content.subject} blocks={content.blocks} /></div>
      </div>
      {confirm && <ConfirmSend c={c} onClose={() => setConfirm(false)} onSend={() => act('send', async () => { if (dirty) await save(); await api(`/emailing/${id}/send`, { body: {} }); }, 'Envoi lancé').then(() => setConfirm(false))} busy={busy === 'send'} />}
    </>
  );
}

function ConfirmSend({ c, onClose, onSend, busy }: { c: any; onClose: () => void; onSend: () => void; busy: boolean }) {
  const { data } = useData<any>(`/emailing/${c.id}/recipients`);
  const n = data?.selected_count || 0;
  return (
    <Modal title="Envoyer la campagne ?" onClose={onClose}
      footer={<><button className="btn btn-ghost" onClick={onClose}>Annuler</button><button className="btn btn-primary" disabled={busy || !n} onClick={onSend}>{busy ? 'Envoi…' : `Envoyer à ${plural(n, 'destinataire')}`}</button></>}>
      <p style={{ margin: 0 }}>« {c.name} » va partir à <b>{plural(n, 'destinataire')}</b>, à raison d’un e-mail toutes les 3 secondes environ (comptez {Math.max(1, Math.ceil((n * 3) / 60))} min).</p>
      <p style={{ margin: 0 }}>Une fois partie, la campagne ne se modifie plus. Vous pourrez arrêter l’envoi à tout moment.</p>
      {!c.email_configured && <p className="dup-alert" style={{ margin: 0 }}>La messagerie (SMTP) n’est pas configurée sur le serveur : l’envoi sera refusé.</p>}
    </Modal>
  );
}
