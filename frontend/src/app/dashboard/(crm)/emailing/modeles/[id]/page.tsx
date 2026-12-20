'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Modifier un modèle d'e-mail : nom, objet, blocs ; un modèle fourni se rétablit, une copie se supprime
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { PageHead, useData, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import BlocksEditor, { FormattingHelp } from '@/components/emailing/BlocksEditor';
import EmailPreview from '@/components/emailing/EmailPreview';

export default function Template() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const { data: t, reload } = useData<any>(`/emailing/templates/${id}`, [id]);
  const [f, setF] = useState<any>(null);
  const [dirty, setDirty] = useState(false);
  useEffect(() => { if (t) { setF({ name: t.name, description: t.description || '', subject: t.subject, blocks: t.blocks }); setDirty(false); } }, [t]);
  if (!t || !f) return null;
  const edit = (p: any) => { setF({ ...f, ...p }); setDirty(true); };
  const run = async (fn: () => Promise<any>, ok: string) => { try { const r = await fn(); toast(ok); return r; } catch (e: any) { toast(e.message, true); } };
  return (
    <>
      <Link href="/dashboard/emailing" className="link" style={{ fontSize: 14 }}>← Emailing</Link>
      <PageHead title={`Modèle · ${t.name}`} sub={t.built_in ? 'Modèle fourni avec le CRM : vos modifications servent aux prochaines campagnes. Vous pouvez le rétablir à tout moment.' : 'Modèle créé par l’équipe.'}
        actions={<>
          {t.built_in ? <button className="btn btn-ghost" onClick={() => window.confirm('Rétablir le modèle d’origine ? Vos modifications seront perdues.') && run(() => api(`/emailing/templates/${id}/restore`, { body: {} }), 'Modèle rétabli').then(reload)}>Rétablir l’original</button>
            : <button className="btn btn-ghost" onClick={() => window.confirm('Supprimer ce modèle ?') && run(() => api(`/emailing/templates/${id}`, { method: 'DELETE' }), 'Modèle supprimé').then(() => router.push('/dashboard/emailing'))}>Supprimer</button>}
          <button className="btn btn-ghost" onClick={() => run(() => api('/emailing/templates', { body: { from_id: t.id } }), 'Copie créée').then((r) => r && router.push(`/dashboard/emailing/modeles/${r.id}`))}>Dupliquer</button>
          <button className="btn btn-dark" disabled={!dirty} onClick={() => run(() => api(`/emailing/templates/${id}`, { method: 'PATCH', body: f }), 'Modèle enregistré').then(reload)}>Enregistrer</button>
          <button className="btn btn-primary" onClick={() => run(async () => { if (dirty) await api(`/emailing/templates/${id}`, { method: 'PATCH', body: f }); return api('/emailing', { body: { template_id: t.id } }); }, 'Campagne créée').then((c) => c && router.push(`/dashboard/emailing/${c.id}`))}>Créer une campagne</button>
        </>} />
      <div className="mail-editor">
        <div className="mail-editor-left">
          <div className="card">
            <label className="field"><span>Nom du modèle</span><input className="input" value={f.name} onChange={(e) => edit({ name: e.target.value })} /></label>
            <label className="field"><span>Description (pour l’équipe)</span><input className="input" value={f.description} onChange={(e) => edit({ description: e.target.value })} /></label>
            <label className="field"><span>Objet de l’e-mail</span><input className="input" value={f.subject} onChange={(e) => edit({ subject: e.target.value })} /></label>
            <FormattingHelp />
          </div>
          <BlocksEditor blocks={f.blocks} onChange={(blocks) => edit({ blocks })} />
        </div>
        <div className="mail-editor-right"><EmailPreview subject={f.subject} blocks={f.blocks} /></div>
      </div>
    </>
  );
}
