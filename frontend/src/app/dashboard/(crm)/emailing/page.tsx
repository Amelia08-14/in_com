'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Emailing : campagnes envoyées aux clients et prospects, à partir de modèles aux couleurs d'IN COM (repris d'IN NETWORK)
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Badge, Empty, Modal, PageHead, Tabs, useData, useToast } from '@/components/ui';
import { api, fmtDate } from '@/lib/api';
import { AUDIENCE_LABEL, CAMPAIGN_STATUS } from '@/components/emailing/labels';

function NewCampaign({ templates, onClose }: { templates: any[]; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function pick(id: number) {
    setBusy(true);
    try { const c = await api('/emailing', { body: { template_id: id } }); router.push(`/dashboard/emailing/${c.id}`); } catch (e: any) { toast(e.message, true); setBusy(false); }
  }
  return (
    <Modal wide title="Nouvelle campagne : choisissez un modèle" onClose={onClose}>
      <div className="mail-templates">
        {templates.map((t) => (
          <button key={t.id} type="button" className="mail-template" disabled={busy} onClick={() => pick(t.id)}>
            <b>{t.name}</b><span>{t.description || t.subject}</span>{t.built_in === 'video-espace' && <span className="badge accent">Avec la vidéo de l’espace client</span>}
          </button>
        ))}
      </div>
    </Modal>
  );
}

export default function Emailing() {
  const [tab, setTab] = useState('campagnes');
  const [creating, setCreating] = useState(false);
  const { data: campaigns } = useData<any[]>('/emailing');
  const { data: templates } = useData<any[]>('/emailing/templates');
  return (
    <>
      <PageHead title="Emailing" sub="Envoyez des campagnes à vos clients et prospects, à partir de modèles prêts à l’emploi, dont la vidéo de l’espace client. Chaque e-mail contient un lien de désinscription."
        actions={<button className="btn btn-primary" disabled={!templates} onClick={() => setCreating(true)}>+ Nouvelle campagne</button>} />
      <Tabs value={tab} onChange={setTab} items={[['campagnes', 'Campagnes', campaigns?.length], ['modeles', 'Modèles', templates?.length]]} />
      {tab === 'campagnes' && (campaigns && !campaigns.length ? <Empty>Aucune campagne pour l’instant. Commencez par « Votre espace client en vidéo ».</Empty> : (
        <div className="table-wrap"><table className="t">
          <thead><tr><th>Campagne</th><th>Statut</th><th>Public</th><th>Envoyés</th><th>Date</th></tr></thead>
          <tbody>{campaigns?.map((c) => (
            <tr key={c.id}>
              <td><Link href={`/dashboard/emailing/${c.id}`} className="link"><b>{c.name}</b></Link><span className="sub">{c.subject}</span></td>
              <td><Badge map={CAMPAIGN_STATUS} value={c.status} /></td>
              <td>{c.audiences.map((a: string) => AUDIENCE_LABEL[a] || a).join(', ') || '—'}</td>
              <td>{c.stats.total ? `${c.stats.sent} / ${c.stats.total}` : '—'}{c.stats.failed > 0 && <span className="sub danger-text">{c.stats.failed} échec{c.stats.failed > 1 ? 's' : ''}</span>}</td>
              <td>{fmtDate(c.started_at || c.created_at)}{c.sent_by_name && <span className="sub">par {c.sent_by_name}</span>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      ))}
      {tab === 'modeles' && (
        <div className="mail-templates">
          {templates?.map((t) => (
            <div key={t.id} className="mail-template static">
              <b>{t.name}</b><span>{t.description || t.subject}</span>
              <span className="mail-template-actions"><Link href={`/dashboard/emailing/modeles/${t.id}`} className="btn btn-ghost btn-sm">Modifier</Link>{t.built_in ? <span className="sub">Fourni avec le CRM</span> : null}</span>
            </div>
          ))}
        </div>
      )}
      {creating && templates && <NewCampaign templates={templates} onClose={() => setCreating(false)} />}
    </>
  );
}
