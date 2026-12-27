// Couleurs d'une présentation à partir de la charte du client. Sans charte : celle d'IN COM (marine et orange).
// Les textes restent toujours lisibles : une couleur trop claire est foncée juste ce qu'il faut.
export const INCOM = { primary: '#001042', accent: '#fd5816' };
type RGB = [number, number, number];
const rgb = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
const hex = (c: RGB) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const mix = (a: string, b: string, t: number) => { const x = rgb(a); const y = rgb(b); return hex(x.map((v, i) => v * t + y[i] * (1 - t)) as RGB); };
const lum = (h: string) => { const [r, g, b] = rgb(h).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
function readable(color: string, on: string, min: number) {
  let c = color;
  for (let i = 0; i < 24 && contrast(c, on) < min; i++) c = mix(c, '#000000', 0.88);
  return c;
}
export function brandVars(primary?: string | null, accent?: string | null): Record<string, string> {
  const ok = (v?: string | null) => (v && /^#[0-9a-f]{6}$/i.test(v) ? v : null);
  const p = ok(primary) || INCOM.primary;
  const a = ok(primary) ? ok(accent) || p : INCOM.accent;
  const paper = mix(a, '#ffffff', 0.05);
  return { '--b-paper': paper, '--b-soft': mix(a, '#ffffff', 0.13), '--b-line': mix(p, '#ffffff', 0.18), '--b-ink': readable(p, paper, 7), '--b-accent': a, '--b-accent-ink': readable(a, mix(a, '#ffffff', 0.13), 4.6) };
}

// Couleurs dominantes d'un logo, pour remplir la charte en un clic (blanc, noir et gris passent après les vraies couleurs)
export async function colorsOf(src: string): Promise<string[]> {
  const img = new Image();
  await new Promise((ok, ko) => { img.onload = ok; img.onerror = () => ko(new Error('Logo illisible')); img.src = src; });
  const c = document.createElement('canvas');
  c.width = 90; c.height = 90;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.drawImage(img, 0, 0, 90, 90);
  const px = x.getImageData(0, 0, 90, 90).data;
  const seen = new Map<string, { n: number; s: RGB }>();
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 200) continue;
    const v: RGB = [px[i], px[i + 1], px[i + 2]];
    if (Math.min(...v) > 235) continue;
    const k = v.map((n) => n >> 5).join();
    const e = seen.get(k) || { n: 0, s: [0, 0, 0] as RGB };
    e.n++; v.forEach((n, j) => { e.s[j] += n; }); seen.set(k, e);
  }
  const list = [...seen.values()].map((e) => { const v = e.s.map((n) => n / e.n) as RGB; const sat = Math.max(...v) - Math.min(...v); return { v, w: e.n * (sat < 25 ? 0.15 : 1) }; }).sort((a, b) => b.w - a.w);
  const out: RGB[] = [];
  for (const { v } of list) { if (out.every((o) => o.reduce((s, n, i) => s + Math.abs(n - v[i]), 0) > 90)) out.push(v); if (out.length === 2) break; }
  return out.map(hex);
}
