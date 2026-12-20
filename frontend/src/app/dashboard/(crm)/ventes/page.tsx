'use client';
// Ventes : demandes à rappeler, paniers et devis, commandes des clients, réunis en onglets
import { useEffect, useState } from 'react';
import { PageHead, Tabs } from '@/components/ui';
import { useMe } from '@/lib/me';
import Demandes from '../demandes/page';
import Paniers from '../paniers/page';
import Commandes from '../commandes/page';

const ALL: [string, string, string[]][] = [
  ['demandes', 'Demandes à rappeler', ['admin', 'responsable_commercial', 'commercial_sedentaire']],
  ['paniers', 'Paniers et devis', ['admin', 'responsable_commercial', 'commercial_sedentaire', 'commercial_terrain', 'responsable_communication']],
  ['commandes', 'Commandes client', ['admin', 'responsable_commercial', 'commercial_sedentaire', 'recouvrement']],
];

export default function Ventes() {
  const me = useMe();
  const items = ALL.filter(([, , roles]) => roles.includes(me.role)).map(([k, l]) => [k, l] as [string, string]);
  const [tab, setTab] = useState(items[0]?.[0] || 'paniers');
  // Lien direct vers un onglet : /dashboard/ventes?onglet=paniers
  useEffect(() => { const o = new URLSearchParams(window.location.search).get('onglet'); if (o && items.some(([k]) => k === o)) setTab(o); }, [items.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <PageHead title="Ventes" sub="Les demandes à rappeler, les paniers et devis, et les commandes des clients au même endroit." />
      {items.length > 1 && <Tabs value={tab} onChange={setTab} items={items} />}
      <div className="embedded">{tab === 'demandes' ? <Demandes /> : tab === 'commandes' ? <Commandes /> : <Paniers />}</div>
    </>
  );
}
