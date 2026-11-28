'use client';
import { useEffect, useRef, useState } from 'react';
import { AddButton, fmt } from './cart';
import { API_URL } from '@/lib/api';

type Plan = { code: string; name: string; tagline?: string | null; price: number; pitch?: string | null; objective?: string | null; items: string[]; gift?: string | null; featured?: boolean };

// Affichage immédiat avant la réponse de l'API. Les formules réellement affichées viennent du CRM
// (menu « Site web » de la direction) : nom, sous-titre, description, objectif, prix, cadeau, ordre, formules masquées.
const FALLBACK: Plan[] = [
  {
    code: 'essentiel', name: 'Visibilité', tagline: 'Faire connaître son entreprise', price: 15000,
    pitch: 'Être présent sur les réseaux sociaux, développer sa visibilité et donner une image professionnelle à son activité.',
    objective: 'Exister et être visible auprès de ses prospects.',
    items: ['8 posts sur Facebook et Instagram', '15 stories', 'Calendrier éditorial', 'Rapport de performance'],
    gift: null,
  },
  {
    code: 'pro', name: 'Fidélisation', tagline: 'Créer une relation durable avec ses clients', price: 35000,
    pitch: 'Animer sa communauté, maintenir le contact, renforcer la confiance et inciter les clients à revenir.',
    objective: 'Transformer son audience en clientèle fidèle.',
    items: ['12 posts sur Facebook et Instagram', '24 stories', '2 reels', 'Assistant IA 24h/24 sur 1 canal', '1 campagne publicitaire', 'Rapport mensuel détaillé'],
    gift: 'Certification de votre fiche Google offerte',
  },
  {
    code: 'premium', name: 'Croissance', tagline: 'Développer son chiffre d’affaires', price: 70000, featured: true,
    pitch: 'Déployer une stratégie de communication et d’acquisition pour attirer de nouveaux clients, générer des opportunités et développer les ventes.',
    objective: 'Transformer la communication en levier de croissance.',
    items: ['16 posts sur Facebook et Instagram', 'Stories quotidiennes', '4 à 6 reels', '1 shooting photo et vidéo par mois, chez vous', 'Site vitrine de 4 à 6 pages inclus', 'IA avancée sur Instagram, Facebook et WhatsApp', 'Publicités continues'],
    gift: 'Fiche Google certifiée et 1 mois offert',
  },
];

// Nombre qui roule vers sa nouvelle valeur
function Rolling({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current, t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / 600);
      const v = start + (value - start) * (1 - Math.pow(1 - k, 3));
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step); else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{fmt(Math.round(shown / 10) * 10)}</>;
}

export default function Pricing() {
  const [months, setMonths] = useState(6);
  const [plans, setPlans] = useState<Plan[]>(FALLBACK);
  useEffect(() => {
    fetch(`${API_URL}/public/offers`).then((r) => (r.ok ? r.json() : null)).then((rows) => {
      if (Array.isArray(rows) && rows.length) {
        setPlans(rows.map((o) => ({ code: o.code, name: o.name, tagline: o.tagline, price: o.price_month, pitch: o.pitch, objective: o.objective, items: o.items, gift: o.gift, featured: o.featured })));
      }
    }).catch(() => {});
  }, []);
  return (
    <>
      <div className="seg" role="tablist" aria-label="Durée d’engagement" data-on={months}>
        <span className="seg-pill" aria-hidden="true" />
        <button type="button" role="tab" aria-selected={months === 3} onClick={() => setMonths(3)}>3 mois</button>
        <button type="button" role="tab" aria-selected={months === 6} onClick={() => setMonths(6)}>6 mois, recommandé</button>
      </div>
      <div className="plans">
        {plans.map((p, i) => (
          <article key={p.code} className={`plan plan-${(i % 3) + 1} ${p.featured ? 'featured' : ''}`} data-reveal style={{ ['--i' as string]: i }}>
            <div className="plan-glow" aria-hidden="true" />
            <div className="plan-head">
              <span className="offer-tag">Offre {i + 1}</span>
              {p.featured && <span className="ribbon-tag">Meilleure valeur</span>}
            </div>
            <h3 className="offer-name">{p.name}</h3>
            {p.tagline && <p className="offer-tagline">{p.tagline}</p>}
            {p.pitch && <p className="pitch">{p.pitch}</p>}
            {p.objective && <p className="offer-goal">Objectif : {p.objective.replace(/^./, (c) => c.toLowerCase())}</p>}
            <p className="price"><Rolling value={p.price} /><span>DA / mois HT</span></p>
            <p className="per">Soit <b><Rolling value={p.price * months} /> DA</b> sur {months} mois, environ {fmt(Math.round(p.price / 30))} DA par jour</p>
            <ul>{p.items.map((it) => <li key={it}>{it}</li>)}</ul>
            {p.gift && <p className="gift"><span aria-hidden="true">✦</span> {p.gift}</p>}
            <AddButton
              item={{ kind: 'offer', ref: p.code, label: `Formule ${p.name}`, months, unit_price: p.price }}
              label={`Choisir ${p.name}`}
              className={`btn ${p.featured ? 'btn-accent' : 'btn-primary'} btn-block`}
            />
          </article>
        ))}
      </div>
    </>
  );
}
