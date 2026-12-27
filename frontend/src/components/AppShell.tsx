'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Cadre commun aux deux espaces connectés :
// - space="team"   → /dashboard, le CRM de l'équipe (aucun client n'y entre)
// - space="client" → /espace-client, l'espace des clients (aucun membre de l'équipe n'y entre)
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import Logo from '@/components/Logo';
import { ToastProvider } from '@/components/ui';
import { UserCtx } from '@/lib/me';
import { api, fmtDate, getToken, getUser, logout, setSession, User, CLIENT_HOME, TEAM_HOME } from '@/lib/api';
import { CLIENT_NAV, COMM_TEAM, NAV, clientLink } from '@/lib/nav';
import { ROLE_LABELS } from '@/lib/labels';
import { PROFILE_EVENT } from '@/components/ProfilePage';
import '@/app/dashboard/espace.css';

type Space = 'team' | 'client';

function Bell({ space }: { space: Space }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<any[]>([]);
  const load = () => api('/notifications').then(setItems).catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, []);
  const unread = items.filter((n) => !n.read_at).length;
  const href = (link?: string | null) => (space === 'client' ? clientLink(link) : link || TEAM_HOME);
  return (
    <div className="bell">
      <button aria-label="Notifications" onClick={() => { setOpen(!open); if (!open && unread) api('/notifications/read', { method: 'POST' }).then(load); }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 21h4" /></svg>
      </button>
      {unread > 0 && <span className="dot">{unread}</span>}
      {open && (
        <div className="notif-panel">
          {items.length === 0 && <div className="n">Aucune notification</div>}
          {items.map((n) => (
            <Link key={n.id} href={href(n.link)} className={n.read_at ? '' : 'unread'} onClick={() => setOpen(false)}>
              {n.message}<small>{fmtDate(n.created_at, true)}</small>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

// Discussion de l'équipe communication : messages non lus, visibles sur toutes les pages
function ChatButton() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const load = () => { if (!document.hidden) api('/chat/unread').then((r) => setN(r.n)).catch(() => {}); };
    load();
    const t = setInterval(load, 15000);
    window.addEventListener('incom-chat', load);
    document.addEventListener('visibilitychange', load);
    return () => { clearInterval(t); window.removeEventListener('incom-chat', load); document.removeEventListener('visibilitychange', load); };
  }, []);
  return (
    <div className="bell bell-chat">
      <Link href={`${TEAM_HOME}/discussion`} aria-label={n ? `Discussion, ${n} message${n > 1 ? 's' : ''} non lu${n > 1 ? 's' : ''}` : 'Discussion'}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 5h16v11H9l-5 4z" /></svg>
      </Link>
      {n > 0 && <span className="dot">{n > 99 ? '99+' : n}</span>}
    </div>
  );
}

// Accès temporaire (créé à la signature ou renvoyé par l'équipe) : le nouveau mot de passe est exigé avant tout
function FirstPassword({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ current: '', password: '', confirm: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (f.password.length < 8) return setErr('Choisissez au moins 8 caractères.');
    if (f.password !== f.confirm) return setErr('Les deux mots de passe ne sont pas identiques.');
    setBusy(true);
    try { await api('/me/password', { body: { current: f.current, password: f.password } }); onDone(); } catch (x) { setErr((x as Error).message); }
    setBusy(false);
  };
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="modal-backdrop">
      <form className="modal" role="dialog" aria-modal aria-labelledby="first-pw" onSubmit={submit}>
        <div className="modal-head"><h3 id="first-pw">Choisissez votre mot de passe</h3></div>
        <div className="modal-body">
          <p style={{ margin: 0, color: 'var(--muted)' }}>Vous êtes connecté avec un mot de passe temporaire. Choisissez le vôtre pour sécuriser votre espace.</p>
          <label className="field"><span>Mot de passe temporaire reçu</span><input className="input" type="password" autoComplete="current-password" value={f.current} onChange={set('current')} required /></label>
          <label className="field"><span>Nouveau mot de passe (8 caractères minimum)</span><input className="input" type="password" autoComplete="new-password" value={f.password} onChange={set('password')} required /></label>
          <label className="field"><span>Confirmer le nouveau mot de passe</span><input className="input" type="password" autoComplete="new-password" value={f.confirm} onChange={set('confirm')} required /></label>
          {err && <p className="form-err">{err}</p>}
        </div>
        <div className="modal-foot">
          <button type="button" className="btn btn-ghost" onClick={logout}>Se déconnecter</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
        </div>
      </form>
    </div>
  );
}

// Bandeau de l'espace client tant que le profil est incomplet (sauf sur la page profil elle-même)
function ProfileBanner({ path }: { path: string }) {
  const [missing, setMissing] = useState<string[]>([]);
  useEffect(() => {
    const load = () => api('/me/profile').then((p) => setMissing(p.missing || [])).catch(() => {});
    load();
    window.addEventListener(PROFILE_EVENT, load);
    return () => window.removeEventListener(PROFILE_EVENT, load);
  }, []);
  if (!missing.length || path.startsWith(`${CLIENT_HOME}/profil`)) return null;
  return (
    <div className="profile-banner">
      <p><b>Complétez votre profil</b> pour que votre conseiller prépare votre devis : {missing.join(', ')}.</p>
      <Link href={`${CLIENT_HOME}/profil`} className="btn btn-primary btn-sm">Compléter mon profil</Link>
    </div>
  );
}

export default function AppShell({ space, children }: { space: Space; children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [me, setMe] = useState<User | null>(null);
  const home = space === 'client' ? CLIENT_HOME : TEAM_HOME;
  // Menu latéral en tiroir sur mobile : se ferme à chaque changement de page et avec Échap
  const [menu, setMenu] = useState(false);
  useEffect(() => { setMenu(false); }, [path]);
  useEffect(() => {
    if (!menu) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    window.addEventListener('keydown', esc);
    document.body.classList.add('menu-open');
    return () => { window.removeEventListener('keydown', esc); document.body.classList.remove('menu-open'); };
  }, [menu]);

  useEffect(() => {
    if (!getToken()) { router.replace(`${home}/connexion?next=${encodeURIComponent(path + window.location.search)}`); return; }
    // Chacun dans son espace : un client est renvoyé vers /espace-client, l'équipe vers /dashboard
    const check = (u: User | null) => {
      if (!u) return;
      const isClient = u.role === 'client';
      if (space === 'team' && isClient) router.replace(CLIENT_HOME);
      else if (space === 'client' && !isClient) router.replace(TEAM_HOME);
      else setMe(u);
    };
    check(getUser());
    api('/auth/me').then(check).catch(() => {});
  }, [router, space, home, path]);

  if (!me) return null;
  const nav = space === 'client' ? CLIENT_NAV : NAV[me.role] || [];
  const today = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <UserCtx.Provider value={me}>
      <ToastProvider>
        <div className={`app space-${space} ${menu ? 'menu-on' : ''}`}>
          <div className="side-backdrop" onClick={() => setMenu(false)} aria-hidden="true" />
          <aside className="side" id="app-menu" aria-label="Menu principal">
            <button className="side-close" onClick={() => setMenu(false)} aria-label="Fermer le menu">×</button>
            <Link href="/" style={{ padding: '4px 6px' }}><Logo /></Link>
            <div className="who">
              <b>{me.name}</b>
              {space === 'team' && (me.roles?.length || 0) > 1 ? (
                // Plusieurs rôles : la personne choisit le rôle avec lequel elle travaille
                <label className="role-switch">
                  <span className="sr-only">Rôle actif</span>
                  <select value={me.role} onChange={async (e) => {
                    try {
                      const r = await api<{ token: string; user: User }>('/auth/switch-role', { body: { role: e.target.value } });
                      setSession(r.token, r.user);
                      window.location.href = TEAM_HOME;
                    } catch { /* le rôle actif reste inchangé */ }
                  }}>
                    {me.roles!.map((r) => <option key={r} value={r}>{ROLE_LABELS[r] || r}</option>)}
                  </select>
                </label>
              ) : <span>{space === 'client' ? 'Espace client' : ROLE_LABELS[me.role]}</span>}
            </div>
            <nav>
              {nav.map((n) => {
                const on = n.href === home ? path === home : path.startsWith(n.href);
                return (
                  <Link key={n.href} href={n.href} className={on ? 'on' : ''}>
                    <svg viewBox="0 0 24 24"><path d={n.icon} /></svg>{n.label}
                  </Link>
                );
              })}
            </nav>
            <div className="bottom">
              {space === 'team' && <Link href={`${TEAM_HOME}/profil`}>Mon profil</Link>}
              <Link href="/">Voir le site</Link>
              <button onClick={logout}>Se déconnecter</button>
            </div>
          </aside>
          <div className="main">
            <div className="topbar">
              <button className="menu-btn" onClick={() => setMenu(true)} aria-label="Ouvrir le menu" aria-expanded={menu} aria-controls="app-menu">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
              </button>
              <Link href={home} className="topbar-logo" aria-label="Accueil"><Logo light={false} compact /></Link>
              <span className="date">{today}</span>
              {space === 'team' && [me.role, ...(me.roles || [])].some((r) => COMM_TEAM.includes(r)) && <ChatButton />}
              <Bell space={space} />
            </div>
            <div className="content">
              {space === 'client' && <ProfileBanner path={path} />}
              {children}
            </div>
          </div>
        </div>
        {me.must_change_password && <FirstPassword onDone={() => { const u = { ...me, must_change_password: false }; setMe(u); const t = getToken(); if (t) setSession(t, u); }} />}
      </ToastProvider>
    </UserCtx.Provider>
  );
}
