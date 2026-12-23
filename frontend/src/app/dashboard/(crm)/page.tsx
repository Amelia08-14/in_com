'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Kpi, useData, Empty } from '@/components/ui';
import { useMe } from '@/lib/me';
import { fmtDate } from '@/lib/api';
import { DOSSIER_STATUS, ROLE_LABELS } from '@/lib/labels';
import NextStep from '@/components/NextStep';
import AdminDashboard from '@/components/AdminDashboard';


const QUICK: Record<string, [string, string][]> = {
  commercial_sedentaire: [['/dashboard/reporting?new=1', 'Déclarer un appel'], ['/dashboard/deals', 'Mes deals'], ['/dashboard/ventes?onglet=commandes', 'Commandes à valider']],
  commercial_terrain: [['/dashboard/reporting?new=1', 'Déclarer une visite'], ['/dashboard/calendrier', 'Mes RDV'], ['/dashboard/univers', 'Mon secteur']],
  responsable_commercial: [['/dashboard/deals?status=a_attribuer', 'Attribuer les deals'], ['/dashboard/reporting', 'Reporting équipe'], ['/dashboard/ventes?onglet=demandes', 'Demandes du site']],
  responsable_communication: [['/dashboard/dossiers?status=signe', 'Vérifier les paiements'], ['/dashboard/suivi?onglet=clients', 'Rapport par client'], ['/dashboard/dossiers?status=retard', 'Paiements en retard'], ['/dashboard/suivi?onglet=jour', 'Rapport du jour'], ['/dashboard/suivi', 'Rapport par personne']],
  responsable_technique: [['/dashboard/validation', 'Valider les conceptions'], ['/dashboard/suivi?onglet=clients', 'Rapport par client'], ['/dashboard/suivi?onglet=graphistes', 'Statistiques équipe'], ['/dashboard/clients', 'Attribuer les clients']],
  charge_clientele: [['/dashboard/validation', 'Présenter aux clients'], ['/dashboard/dossiers', 'Mes dossiers'], ['/dashboard/sav', 'SAV']],
  graphiste: [['/dashboard/taches', 'Mes tâches du jour'], ['/dashboard/suivi?onglet=jour', 'Mon rapport du jour'], ['/dashboard/suivi?onglet=chiffres', 'Ma progression']],
  community_manager: [['/dashboard/validation', 'Contenus à publier'], ['/dashboard/suivi?onglet=jour', 'Mon rapport du jour']],
  client: [['/#offres', 'Demander un devis'], ['/espace-client/demandes', 'Mes demandes'], ['/espace-client/a-valider', 'Valider mes contenus'], ['/espace-client/support', 'Contacter le support']],
  recouvrement: [['/dashboard/ventes?onglet=commandes', 'Commandes à encaisser']],
  finance: [['/dashboard/finance', 'Paiements des clients'], ['/dashboard/finance?onglet=commissions', 'Commissions de l’équipe']],
};

export default function Dashboard() {
  const me = useMe();
  const [period, setPeriod] = useState(30);
  // Période libre (du … au …) ; null = 7, 30 ou 90 derniers jours
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  // La direction et le responsable commercial ont le même tableau de bord complet
  const isAdmin = ['admin', 'responsable_commercial'].includes(me.role);
  const path = isAdmin ? (range ? `/dashboard?from=${range.from}&to=${range.to}` : `/dashboard?period=${period}`) : '/dashboard';
  const { data, reload } = useData<any>(path, [path]);
  // Toujours à jour : rechargé chaque minute et à chaque retour sur l'onglet ou l'application (téléphone)
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') reload(); }, 60000);
    const back = () => { if (document.visibilityState === 'visible') reload(); };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', back); window.removeEventListener('focus', back); };
  }, [reload]);
  if (isAdmin) return <AdminDashboard data={data?.admin ? data : null} period={period} setPeriod={setPeriod} range={range} setRange={setRange} name={me.name} roleLabel={me.role === 'admin' ? 'Direction' : ROLE_LABELS[me.role]} />;
  const quick = QUICK[me.role] || QUICK.graphiste;
  const hour = new Date().getHours();

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">{ROLE_LABELS[me.role]}</div>
          <h1 style={{ marginTop: 6 }}>{hour < 18 ? 'Bonjour' : 'Bonsoir'}, {me.name.split(' ')[0]}.</h1>
        </div>
        <div className="page-actions">
          {quick.map(([href, label], i) => (
            <Link key={href} href={href} className={`btn ${i === 0 ? 'btn-primary' : 'btn-ghost'}`}>{label}</Link>
          ))}
        </div>
      </div>

      {data?.pause && (
        <div style={{ marginBottom: 18 }}><NextStep step={{ title: 'Votre production est en pause', you: `${data.pause.why} ${data.pause.todo}`, then: 'nous relançons votre production.' }}>
          <Link className="btn btn-primary btn-sm" href="/espace-client/support">Nous répondre</Link>
          <Link className="btn btn-ghost btn-sm" href={data.pause.manual ? '/espace-client/documents' : '/espace-client/projets'}>{data.pause.manual ? 'Mes documents' : 'Voir mes échéances'}</Link>
        </NextStep></div>
      )}
      {data?.kpis && (
        <div className="kpis">
          {data.kpis.map((k: any) => k.link
            ? <Link key={k.label} href={k.link} className="kpi-a"><Kpi {...k} /></Link>
            : <Kpi key={k.label} {...k} />)}
        </div>
      )}
      {data?.refreshed_at && <p className="refreshed" style={{ margin: '-10px 0 16px' }}>Mis à jour à {new Date(data.refreshed_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} · actualisé automatiquement</p>}

      {data?.production && (
        <div className="card">
          <h2>Charge de la production</h2>
          <p className="progress-line" style={{ margin: '-6px 0 12px' }}>À faire aujourd’hui, en retard, rendues en attente de validation, et validées sur 30 jours.</p>
          <div className="prod-grid">
            {data.production.map((t: any) => (
              <Link key={t.id} href="/dashboard/planning" className={`prod-card ${Number(t.late) ? 'late' : ''}`}>
                <span className="avatar" aria-hidden="true">{t.name.split(' ').map((x: string) => x[0]).slice(0, 2).join('').toUpperCase()}</span>
                <div className="prod-who"><b>{t.name}</b><small>{ROLE_LABELS[t.role]}</small></div>
                <div className="prod-stats">
                  <span><b>{Number(t.today) || 0}</b> aujourd’hui</span>
                  <span className={Number(t.late) ? 'warn' : ''}><b>{Number(t.late) || 0}</b> en retard</span>
                  <span><b>{Number(t.in_review) || 0}</b> en validation</span>
                  <span><b>{Number(t.done) || 0}</b> validées</span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}

      {data?.today && (
        <div className="card">
          <h2>Programme du jour</h2>
          {data.today.length === 0 ? <Empty>Aucun rendez-vous programmé aujourd’hui.</Empty> : (
            <div className="table-scroll">
              <table className="t">
                <tbody>
                  {data.today.map((d: any) => (
                    <tr key={d.id}>
                      <td style={{ width: 90 }}><b>{d.scheduled_at.slice(11, 16)}</b></td>
                      <td><b>{d.prospect_name}</b><span className="sub">{d.address}</span></td>
                      <td>{d.kind === 'passage_bureau' ? 'Passage bureau' : d.kind === 'appel' ? 'Appel' : 'RDV terrain'}</td>
                      <td><a href={`tel:${d.phone}`} className="btn btn-ghost btn-xs">{d.phone}</a></td>
                      <td className="row-actions"><Link href="/dashboard/calendrier" className="btn btn-dark btn-xs">Donner l’issue</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {data?.pipeline && (
        <div className="card">
          <h2>Pipeline des dossiers</h2>
          <div className="pipeline">
            {Object.entries(DOSSIER_STATUS).map(([k, [label]]) => {
              const n = data.pipeline.find((p: any) => p.status === k)?.n || 0;
              return (
                <Link href={`/dashboard/dossiers?status=${k}`} key={k} style={{ flex: 1, minWidth: 120 }}>
                  <span style={{ display: 'block' }} className={n ? 'done' : ''}>
                    <b style={{ display: 'block', fontFamily: 'var(--font-slab)', fontSize: 24, color: 'var(--navy)' }}>{n}</b>{label}
                  </span>
                </Link>
              );
            })}
          </div>
          <p style={{ color: 'var(--muted)', fontSize: 13, margin: '14px 0 0' }}>
            Règle : aucune production ne démarre sans paiement confirmé, et aucun dossier ne reste en attente de validation sans date de relance.
          </p>
        </div>
      )}


      {data?.team && (
        <div className="card">
          <h2>Activité de l’équipe commerciale</h2>
          <div className="table-scroll">
            <table className="t">
              <thead><tr><th>Commercial</th><th>Rôle</th><th>Aujourd’hui</th><th>Ce mois</th></tr></thead>
              <tbody>
                {data.team.map((t: any) => (
                  <tr key={t.name}><td><b>{t.name}</b></td><td>{ROLE_LABELS[t.role]}</td><td>{t.today || 0}</td><td>{t.month}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {data?.client && (
        <div className="card">
          <h2>{data.client.name}</h2>
          <dl className="kv">
            <dt>Formule</dt><dd>{data.client.offer}</dd>
            <dt>Client depuis</dt><dd>{fmtDate(data.client.created_at)}</dd>
          </dl>
        </div>
      )}
    </>
  );
}
