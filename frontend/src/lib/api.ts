export const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';

export type User = { id: number; name: string; role: string; email: string; roles?: string[]; must_change_password?: boolean };

export function getToken() {
  if (typeof window === 'undefined') return null;
  try { return localStorage.getItem('incom_token'); } catch { return null; }
}

export function setSession(token: string, user: User) {
  localStorage.setItem('incom_token', token);
  localStorage.setItem('incom_user', JSON.stringify(user));
}

export function getUser(): User | null {
  try { return JSON.parse(localStorage.getItem('incom_user') || 'null'); } catch { return null; }
}

export function clearSession() {
  try { localStorage.removeItem('incom_token'); localStorage.removeItem('incom_user'); } catch { /* stockage indisponible */ }
}

// Deux espaces séparés : /dashboard pour l'équipe, /espace-client pour les clients
export const CLIENT_HOME = '/espace-client';
export const TEAM_HOME = '/dashboard';
export const loginPathFor = (pathname: string) =>
  pathname.startsWith(CLIENT_HOME) || pathname === '/' ? `${CLIENT_HOME}/connexion` : `${TEAM_HOME}/connexion`;

// Où aller après connexion : chaque rôle dans son espace, en respectant le retour demandé s'il lui correspond
export function homeAfterLogin(role: string, next: string | null | undefined) {
  const n = next && next.startsWith('/') && !next.startsWith('//') ? next : '';
  if (role === 'client') return n && !n.startsWith(TEAM_HOME) ? n : CLIENT_HOME;
  return n.startsWith(TEAM_HOME) ? n : TEAM_HOME;
}

export function logout() {
  const to = loginPathFor(window.location.pathname);
  clearSession();
  window.location.href = to;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(API_URL + path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && typeof window !== 'undefined' && !path.startsWith('/auth/login') && !path.startsWith('/auth/register')) {
    logout();
  }
  if (!res.ok) throw new Error(data.error || 'Erreur réseau');
  return data as T;
}

export const qs = (o: Record<string, unknown>) => {
  const p = Object.entries(o).filter(([, v]) => v !== '' && v != null && v !== undefined);
  return p.length ? '?' + new URLSearchParams(p.map(([k, v]) => [k, String(v)])).toString() : '';
};

export const fmtDate = (s?: string | null, withTime = false) => {
  if (!s) return '—';
  const d = new Date(s.replace(' ', 'T'));
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}) });
};

export const fmtDA = (n?: number | null) => (n == null ? '—' : `${Number(n).toLocaleString('fr-FR')} DA`);

// ───────── Documents du client (fichiers déposés dans le CRM) ─────────
export type FileRow = { id: number; name: string; category: string; doc_type?: string | null; mime?: string; size: number; url?: string | null; created_at?: string; uploaded_by?: number; uploaded_by_name?: string; uploaded_by_role?: string };

// Dépôt d'un fichier : envoyé tel quel, son nom et sa catégorie dans l'adresse (25 Mo maximum)
export async function uploadFile(file: File, o: { prospect_id?: number | null; dossier_id?: number | null; category?: string; doc_type?: string } = {}): Promise<FileRow> {
  if (file.size > 25 * 1024 * 1024) throw new Error(`${file.name} : fichier trop volumineux (25 Mo maximum)`);
  const token = getToken();
  const res = await fetch(`${API_URL}/files${qs({ prospect_id: o.prospect_id, dossier_id: o.dossier_id, category: o.category || 'document', doc_type: o.doc_type, name: file.name, type: file.type })}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: file,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || (res.status === 413 ? 'Fichier trop volumineux' : 'Envoi impossible'));
  return data;
}

// Ouverture d'un document : téléchargé avec la session, puis affiché (images, PDF) ou enregistré
export async function openFile(f: FileRow) {
  if (f.url) { window.open(f.url, '_blank', 'noopener,noreferrer'); return; }
  const w = typeof window !== 'undefined' && /image|pdf/.test(f.mime || '') ? window.open('', '_blank') : null;
  const res = await fetch(`${API_URL}/files/${f.id}/download`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) { w?.close(); throw new Error((await res.json().catch(() => ({}))).error || 'Document indisponible'); }
  const url = URL.createObjectURL(await res.blob());
  if (w) { w.location.href = url; } else {
    const a = document.createElement('a');
    a.href = url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export const fmtSize = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} Mo` : `${Math.max(1, Math.round(n / 1024))} Ko`);
