'use client';
/* eslint-disable @typescript-eslint/no-explicit-any, @next/next/no-img-element */
// Présentation interactive du calendrier éditorial, ouverte par lien, sans connexion et en lecture seule.
// Aux couleurs du client (charte saisie dans le calendrier, logo de ses documents), sinon à celles d'IN COM.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { API_URL } from '@/lib/api';
import { brandVars } from '@/lib/brand';
import './calendar-show.css';

const TYPE: Record<string, [string, string]> = { conception: ['Post', 'posts'], story: ['Story', 'stories'], reel: ['Reel', 'reels'], photo: ['Photo', 'photos'], video: ['Vidéo', 'vidéos'] };
const DAYS = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
const day = (d: string, o: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' }) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', o);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export default function CalendarShow({ token }: { token: string }) {
  const [c, setC] = useState<any>(null);
  const [error, setError] = useState('');
  const [view, setView] = useState<'semaines' | 'mois'>('semaines');
  const [type, setType] = useState('');
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    fetch(`${API_URL}/public/editorial/${encodeURIComponent(token)}`)
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Calendrier indisponible'); return j; })
      .then(setC).catch((e) => setError(e.message));
  }, [token]);

  // Chaque contenu porte son numéro dans le mois : Post 01, Reel 02…
  const items: any[] = useMemo(() => {
    const n: Record<string, number> = {};
    return (c?.items || []).map((i: any) => { n[i.type] = (n[i.type] || 0) + 1; return { ...i, ref: `${TYPE[i.type]?.[0] || 'Post'} ${String(n[i.type]).padStart(2, '0')}` }; });
  }, [c]);
  const list = items.filter((i) => !type || i.type === type);
  const close = useCallback(() => setOpen(null), []);

  if (error) return <main className="cs cs-msg" style={brandVars() as any}><img src="/brand/logo.png" alt="IN COMMUNICATION" height={64} /><p>{error}</p></main>;
  if (!c) return <main className="cs cs-msg" style={brandVars() as any}><p>Chargement du calendrier…</p></main>;

  const month = cap(day(`${c.month}-15`, { month: 'long', year: 'numeric' }));
  const counts = Object.keys(TYPE).map((k) => [k, items.filter((i) => i.type === k).length] as const).filter(([, n]) => n);
  const withPillar = items.filter((i) => i.pillar);
  const pillars = [...new Set(withPillar.map((i) => i.pillar as string))].map((p) => [p, withPillar.filter((i) => i.pillar === p).length] as const).sort((a, b) => b[1] - a[1]);
  const logo = c.logo ? `${API_URL}/public/editorial/${token}/logo?v=${c.logo}` : null;
  const first = new Date(`${c.month}-01T12:00:00`).getDay();
  const last = new Date(Number(c.month.slice(0, 4)), Number(c.month.slice(5)), 0).getDate();
  const undated = list.filter((i) => !i.publish_date);
  const at = list.findIndex((i) => i.id === open);

  return (
    <main className="cs" style={brandVars(c.primary, c.accent) as any}>
      <header className="cs-top">
        <a href="#accueil" className="cs-mark">{logo && <img src={logo} alt="" />}<b>{c.client_name}</b></a>
        <nav aria-label="Sommaire">
          <a href="#mois">Le mois</a>{pillars.length > 0 && <a href="#piliers">Les piliers</a>}<a href="#calendrier">Calendrier</a>
        </nav>
      </header>

      <section className="cs-hero" id="accueil">
        {logo ? <img className="cs-logo" src={logo} alt={c.client_name} /> : !c.primary && <img className="cs-logo" src="/brand/logo.png" alt="IN COMMUNICATION" />}
        <p className="cs-over">Calendrier éditorial</p>
        <div className="cs-hero-row">
          <h1>{c.client_name}<span>{month}</span></h1>
          <div>{c.tagline && <p className="cs-tag">{c.tagline}</p>}
            <p className="cs-intro">{c.intro || `Voici le programme de vos contenus pour ${month.toLowerCase()}, semaine par semaine. Touchez un contenu pour ouvrir sa fiche.`}</p></div>
        </div>
        <div className="cs-by"><span>Présenté par IN COMMUNICATION{c.networks ? ` · ${c.networks}` : ''}</span>
          {c.status === 'valide' ? <b>Calendrier validé</b> : c.status === 'brouillon' ? <b>Version en préparation</b> : c.status === 'modifier' ? <b>Modification en cours</b> : c.account ? <a className="cs-btn" href="/espace-client/projets">Valider dans mon espace</a> : <b>En attente de votre accord</b>}</div>
      </section>

      <section id="mois" className="cs-counts" aria-label="Le mois en chiffres">
        {counts.map(([k, n]) => <button type="button" key={k} onClick={() => { setType(k); document.getElementById('calendrier')?.scrollIntoView({ behavior: 'smooth' }); }}><b>{n}</b><span>{n > 1 ? TYPE[k][1] : TYPE[k][0].toLowerCase()}</span></button>)}
      </section>

      {pillars.length > 0 && (
        <section id="piliers" className="cs-pillars">
          <h2>Les piliers du mois</h2>
          <div>{pillars.map(([p, n]) => { const pct = Math.round((n * 100) / withPillar.length); return <div key={p}><b>{pct} %</b><span>{p}</span><small>{n} contenu{n > 1 ? 's' : ''}</small><i style={{ width: `${pct}%` }} /></div>; })}</div>
        </section>
      )}

      <section id="calendrier" className="cs-cal">
        <h2>Le planning du mois</h2>
        <div className="cs-tools">
          <div className="cs-seg" role="group" aria-label="Affichage">
            <button type="button" aria-pressed={view === 'semaines'} onClick={() => setView('semaines')}>Par semaine</button>
            <button type="button" aria-pressed={view === 'mois'} onClick={() => setView('mois')}>Vue du mois</button>
          </div>
          <div className="cs-filters" role="group" aria-label="Type de contenu">
            <button type="button" aria-pressed={!type} onClick={() => setType('')}>Tout</button>
            {counts.map(([k]) => <button type="button" key={k} aria-pressed={type === k} onClick={() => setType(type === k ? '' : k)}>{cap(TYPE[k][1])}</button>)}
          </div>
        </div>

        {view === 'semaines' && [1, 2, 3, 4].map((w) => {
          const l = list.filter((i) => i.week === w);
          if (!l.length && !c.week_notes[w - 1]) return null;
          return (
            <div className="cs-week" key={w}>
              <div className="cs-week-head"><h3><small>{String(w).padStart(2, '0')}</small>Semaine {w}</h3><p>{c.week_notes[w - 1] || `Du ${day(c.weeks[w - 1][0], { day: 'numeric' })} au ${day(c.weeks[w - 1][1], { day: 'numeric', month: 'long' })}`}</p></div>
              <div className="cs-cards">{l.map((i) => <Card key={i.id} i={i} onOpen={setOpen} />)}{!l.length && <p>Aucun contenu de ce type cette semaine.</p>}</div>
            </div>
          );
        })}

        {view === 'mois' && <>
          <div className="cs-month">
            {DAYS.map((d) => <span className="cs-dow" key={d}>{d}</span>)}
            {Array.from({ length: first }, (_, k) => <div className="cs-day out" key={`v${k}`} />)}
            {Array.from({ length: last }, (_, k) => {
              const d = `${c.month}-${String(k + 1).padStart(2, '0')}`;
              const l = list.filter((i) => i.publish_date === d);
              return <div className={`cs-day ${l.length ? '' : 'empty'}`} key={d}><span className="cs-num">{k + 1}<em> {day(d, { weekday: 'long' })}</em></span>
                {l.map((i) => <button type="button" key={i.id} className={i.type} onClick={() => setOpen(i.id)}><small>{i.ref}</small>{i.theme || i.ref}</button>)}</div>;
            })}
            {Array.from({ length: (7 - ((first + last) % 7)) % 7 }, (_, k) => <div className="cs-day out" key={`f${k}`} />)}
          </div>
          {undated.length > 0 && <div className="cs-week"><div className="cs-week-head"><h3>Sans date fixe</h3><p>À placer dans le mois</p></div><div className="cs-cards">{undated.map((i) => <Card key={i.id} i={i} onOpen={setOpen} />)}</div></div>}
        </>}
        {!items.length && <p>Le calendrier est encore vide.</p>}
      </section>

      <footer className="cs-foot"><img src="/brand/logo.png" alt="IN COMMUNICATION" height={56} /><p>Calendrier préparé par IN COMMUNICATION pour {c.client_name}.</p></footer>
      {at >= 0 && <Sheet i={list[at]} prev={list[at - 1]} next={list[at + 1]} go={setOpen} onClose={close} />}
    </main>
  );
}

function Card({ i, onOpen }: { i: any; onOpen: (id: number) => void }) {
  return (
    <button type="button" className={`cs-card ${i.type}`} onClick={() => onOpen(i.id)}>
      <span className="cs-ref">{i.ref}{i.publish_date && <em>{day(i.publish_date, { weekday: 'short', day: 'numeric', month: 'short' })}</em>}</span>
      <strong>{i.theme || i.ref}</strong>
      {i.brief && <span className="cs-brief">{i.brief}</span>}
      <span className="cs-card-foot"><span>{i.pillar || i.step}</span><span>{i.goal}</span></span>
    </button>
  );
}

function Sheet({ i, prev, next, go, onClose }: { i: any; prev?: any; next?: any; go: (id: number) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState('');
  // Ouverture : la page derrière ne défile plus ; fermeture : retour sur la carte ouverte
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    const old = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = old; from?.focus?.(); };
  }, []);
  useEffect(() => { setCopied(''); box.current?.focus(); box.current?.querySelector('.cs-sheet-body')?.scrollTo(0, 0); }, [i.id]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && prev) go(prev.id);
      if (e.key === 'ArrowRight' && next) go(next.id);
      if (e.key === 'Tab') {
        const f = [...(box.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') || [])];
        const [a, z] = [f[0], f[f.length - 1]];
        if (e.shiftKey && (document.activeElement === a || document.activeElement === box.current)) { e.preventDefault(); z?.focus(); }
        else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a?.focus(); }
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [prev, next, go, onClose]);
  const copy = async () => { try { await navigator.clipboard.writeText(i.caption); setCopied('Légende copiée'); } catch { setCopied('Copie refusée : sélectionnez le texte'); } };
  const facts = [['Publication', i.publish_date ? cap(day(i.publish_date)) : `Semaine ${i.week}`], ['Avancement', i.step], ['Pilier éditorial', i.pillar], ['Objectif', i.goal], ['Appel à l’action', i.cta]].filter(([, v]) => v);
  return (
    <div className="cs-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="cs-sheet" role="dialog" aria-modal aria-label={i.theme || i.ref} ref={box} tabIndex={-1}>
        <div className="cs-sheet-head"><span>{i.ref} · Semaine {i.week}</span><button type="button" onClick={onClose} aria-label="Fermer">×</button></div>
        <div className="cs-sheet-body">
          <h2>{i.theme || i.ref}</h2>
          <dl>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          {i.brief && <div className="cs-text"><h3>Direction créative</h3><p>{i.brief}</p></div>}
          {i.caption && <div className="cs-caption"><div><h3>Légende</h3><button type="button" className="cs-btn" onClick={copy}>{copied || 'Copier la légende'}</button></div><p>{i.caption}</p></div>}
        </div>
        <div className="cs-sheet-foot">
          <button type="button" disabled={!prev} onClick={() => prev && go(prev.id)}>← {prev?.ref || 'Précédent'}</button>
          <button type="button" disabled={!next} onClick={() => next && go(next.id)}>{next?.ref || 'Suivant'} →</button>
        </div>
      </div>
    </div>
  );
}
