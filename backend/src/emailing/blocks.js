// Contenu d'un e-mail de campagne : une suite de blocs simples, modifiables sans connaître le HTML,
// toujours mis en page dans la charte IN COM (layout.js). Dans les textes :
//   **gras**, [texte du lien](https://…), une ligne vide = un nouveau paragraphe,
//   {{nom}}, {{entreprise}}, {{email}} = remplacés pour chaque destinataire.
// Liens et images commençant par « / » : pages et fichiers du site (in-com-dz.com).
// Repris d'IN NETWORK (blocks.ts), sans zod : nettoyage à la main.
const { HttpError } = require('../util');
const { BRAND, FONT_BODY, FONT_HEADING, site, escapeHtml, emailButton, emailPanel } = require('./layout');

const ICONS = ['services', 'documents', 'reservation', 'message', 'compte', 'cle', 'courrier', 'cadeau', 'equipe', 'reseau', 'graphique', 'etoile'];
const TYPES = ['hero', 'heading', 'cards', 'steps', 'banner', 'text', 'list', 'image', 'button', 'panel', 'divider'];
const str = (v, max) => String(v ?? '').trim().slice(0, max);

// Bloc reçu du navigateur → bloc propre (champs connus, longueurs bornées). Un type inconnu est refusé.
function cleanBlock(b) {
  if (!b || !TYPES.includes(b.type)) throw new HttpError(400, 'Bloc inconnu dans le message');
  switch (b.type) {
    case 'hero': return { type: 'hero', title: str(b.title, 120), accent: str(b.accent, 120), text: str(b.text, 600), label: str(b.label, 80), url: str(b.url, 2000), image: str(b.image, 2000), alt: str(b.alt, 300) };
    case 'heading': return { type: 'heading', text: str(b.text, 200), align: b.align === 'center' ? 'center' : 'left', subtitle: str(b.subtitle, 300) };
    case 'cards': return { type: 'cards', items: (Array.isArray(b.items) ? b.items : []).slice(0, 8).map((i) => ({ icon: ICONS.includes(i?.icon) ? i.icon : 'etoile', title: str(i?.title, 100), text: str(i?.text, 400), label: str(i?.label, 60), url: str(i?.url, 2000) })) };
    case 'steps': return { type: 'steps', items: (Array.isArray(b.items) ? b.items : []).slice(0, 8).map((i) => ({ title: str(i?.title, 120), text: str(i?.text, 600) })) };
    case 'banner': return { type: 'banner', tone: b.tone === 'light' ? 'light' : 'dark', title: str(b.title, 150), text: str(b.text, 600), label: str(b.label, 60), url: str(b.url, 2000) };
    case 'text': return { type: 'text', text: str(b.text, 8000) };
    case 'list': return { type: 'list', items: (Array.isArray(b.items) ? b.items : []).slice(0, 30).map((i) => str(i, 500)) };
    case 'image': return { type: 'image', url: str(b.url, 2000), alt: str(b.alt, 300), caption: str(b.caption, 500) };
    case 'button': return { type: 'button', label: str(b.label, 80), url: str(b.url, 2000) };
    case 'panel': return { type: 'panel', highlight: str(b.highlight, 40), text: str(b.text, 2000) };
    default: return { type: 'divider' };
  }
}
function cleanBlocks(raw) {
  if (!Array.isArray(raw)) throw new HttpError(400, 'Message invalide');
  if (raw.length > 60) throw new HttpError(400, 'Message trop long : 60 blocs au plus');
  return raw.map(cleanBlock);
}
// Lecture depuis la base (JSON) : jamais d'erreur, un contenu illisible devient vide
function parseBlocks(value) {
  try { return cleanBlocks(typeof value === 'string' ? JSON.parse(value) : value); } catch { return []; }
}

// « /guide » → « https://in-com-dz.com/guide » ; adresses complètes, mailto: et tel: inchangés
const absoluteUrl = (v) => (String(v).startsWith('/') ? `${site()}${v}` : String(v));
const safeHref = (v) => { const h = absoluteUrl(String(v).trim()); return /^(https?:|mailto:|tel:)/i.test(h) ? h : '#'; };
const merge = (escaped, values) => escaped.replace(/\{\{\s*(nom|entreprise|email)\s*\}\}/gi, (_m, k) => escapeHtml(values[k.toLowerCase()] ?? ''));

// Texte saisi → HTML sûr : échappement, variables, **gras**, [liens](url), retours à la ligne
function inline(value, values) {
  let html = merge(escapeHtml(value), values);
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, href) => `<a href="${escapeHtml(safeHref(href.replace(/&amp;/g, '&')))}">${label}</a>`);
  html = html.replace(/ +,/g, ',');
  html = html.replace(/ ([?!:;»])/g, '&nbsp;$1').replace(/« /g, '«&nbsp;').replace(/IN COM/g, 'IN&nbsp;COM');
  return html.replace(/\n/g, '<br>');
}
const paragraphs = (value, values) => value.split(/\n\s*\n/).map((c) => c.trim()).filter(Boolean).map((c) => `<p>${inline(c, values)}</p>`).join('');

const TABLE = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';
const onDark = (html) => html.replace(/<strong>/g, '<strong style="color:#ffffff;">').replace(/<a href/g, '<a style="color:#ffffff;" href');
const solidButton = (label, url, color, size = 15) =>
  `<table ${TABLE} style="margin:0 auto;"><tr><td style="border-radius:10px;background:${color};"><a href="${escapeHtml(safeHref(url))}" style="display:inline-block;padding:${size > 14 ? '15px 28px' : '11px 16px'};font-family:${FONT_BODY};font-size:${size}px;font-weight:bold;line-height:1.1;color:#ffffff;text-decoration:none;border-radius:10px;">${label}&nbsp;&rarr;</a></td></tr></table>`;

// Grande en-tête (premier bloc) : pleine largeur sous le logo. Une image cliquable mène au lien du bouton (ex. la vidéo).
function renderHero(b, values = {}) {
  const accent = b.accent ? `<br><span style="color:#FF8A57;">${inline(b.accent, values)}</span>` : '';
  const intro = b.text ? `<p style="margin:16px auto 0;max-width:440px;font-family:${FONT_BODY};font-size:16px;line-height:1.6;color:#D5DAE8;">${onDark(inline(b.text, values))}</p>` : '';
  const button = b.label && b.url ? `<div style="padding-top:24px;">${solidButton(escapeHtml(b.label), b.url, BRAND.orange)}</div>` : '';
  let image = b.image ? `<img src="${escapeHtml(absoluteUrl(b.image))}" width="600" alt="${escapeHtml(b.alt)}" style="display:block;width:100%;max-width:600px;height:auto;border:0;font-family:${FONT_BODY};font-size:14px;color:#D5DAE8;">` : '';
  if (image && b.url) image = `<a href="${escapeHtml(safeHref(b.url))}" style="display:block;">${image}</a>`;
  return `<tr><td align="center" style="background:${BRAND.ink};padding:0;text-align:center;"><div style="padding:14px 28px 30px;"><h1 class="hero-title" style="margin:0;font-family:${FONT_HEADING};font-size:38px;line-height:1.18;font-weight:bold;color:#ffffff;">${inline(b.title, values)}${accent}</h1>${intro}${button}</div>${image}</td></tr>`;
}

function renderBlocks(blocks, values = {}) {
  return blocks.map((b) => {
    switch (b.type) {
      case 'hero': return `<table ${TABLE} width="100%" style="margin:0 0 24px;border-radius:14px;overflow:hidden;">${renderHero(b, values)}</table>`;
      case 'heading': {
        if (!b.text) return '';
        const center = b.align === 'center';
        const sub = b.subtitle ? `<p style="margin:0 0 22px;font-family:${FONT_BODY};font-size:15px;line-height:1.6;color:${BRAND.text};${center ? 'text-align:center;' : ''}">${inline(b.subtitle, values)}</p>` : '';
        return `<h2 style="margin:${center ? '16px' : '0'} 0 ${sub ? '8px' : center ? '22px' : '14px'};font-family:${FONT_HEADING};font-size:${center ? 24 : 20}px;line-height:1.3;color:${BRAND.ink};${center ? 'text-align:center;' : ''}">${inline(b.text, values)}</h2>${sub}`;
      }
      case 'cards': {
        const items = b.items.filter((i) => i.title || i.text);
        const card = (i) => `<td class="col" width="48%" valign="top" align="center" style="padding:24px 18px;border:1px solid ${BRAND.line};border-radius:16px;text-align:center;"><img src="${site()}/emails/icones/${i.icon}.png" width="56" height="56" alt="" style="display:block;margin:0 auto 14px;border:0;"><p style="margin:0 0 8px;font-family:${FONT_HEADING};font-size:16px;line-height:1.35;font-weight:bold;color:${BRAND.ink};">${inline(i.title, values)}</p>${i.text ? `<p style="margin:0 0 16px;font-family:${FONT_BODY};font-size:14px;line-height:1.55;color:${BRAND.text};">${inline(i.text, values)}</p>` : ''}${i.label && i.url ? solidButton(escapeHtml(i.label), i.url, BRAND.ink, 13) : ''}</td>`;
        const gap = '<td class="gap" width="4%" style="font-size:0;line-height:0;">&nbsp;</td>';
        let rows = '';
        for (let k = 0; k < items.length; k += 2) rows += `<table ${TABLE} width="100%" style="margin:0 0 14px;border-collapse:separate;"><tr>${card(items[k])}${gap}${items[k + 1] ? card(items[k + 1]) : '<td class="col" width="48%"></td>'}</tr></table>`;
        return rows ? `<div style="margin:0 0 26px;">${rows}</div>` : '';
      }
      case 'steps': {
        const items = b.items.filter((i) => i.title || i.text);
        return items.length ? `<table ${TABLE} width="100%" style="margin:0 0 26px;">${items.map((i, k) => {
          const last = k === items.length - 1;
          return `<tr><td width="52" valign="top" style="padding:0 16px 0 0;"><table ${TABLE}><tr><td width="36" height="36" align="center" valign="middle" style="width:36px;height:36px;border-radius:18px;background:${BRAND.orange};font-family:${FONT_HEADING};font-size:16px;font-weight:bold;color:#ffffff;">${k + 1}</td></tr></table>${last ? '' : '<div style="width:0;height:44px;margin:6px 0 6px 17px;border-left:2px dashed #F5C3AE;font-size:0;">&nbsp;</div>'}</td><td valign="top" style="padding:6px 0 ${last ? 0 : 18}px;"><p style="margin:0 0 5px;font-family:${FONT_HEADING};font-size:17px;line-height:1.35;font-weight:bold;color:${BRAND.ink};">${inline(i.title, values)}</p>${i.text ? `<p style="margin:0;font-family:${FONT_BODY};font-size:15px;line-height:1.6;color:${BRAND.text};">${inline(i.text, values)}</p>` : ''}</td></tr>`;
        }).join('')}</table>` : '';
      }
      case 'banner': {
        if (!b.title && !b.text) return '';
        const dark = b.tone === 'dark';
        const body = b.text ? inline(b.text, values) : '';
        return `<table ${TABLE} width="100%" style="margin:0 0 20px;border-collapse:separate;"><tr><td align="center" style="padding:${dark ? '30px 26px' : '22px 24px'};border-radius:16px;background:${dark ? BRAND.ink : BRAND.paper};text-align:center;"><p style="margin:0 0 8px;font-family:${FONT_HEADING};font-size:${dark ? 21 : 17}px;line-height:1.35;font-weight:bold;color:${dark ? '#ffffff' : BRAND.ink};">${inline(b.title, values)}</p>${body ? `<p style="margin:0;font-family:${FONT_BODY};font-size:15px;line-height:1.6;color:${dark ? '#D5DAE8' : BRAND.text};">${dark ? onDark(body) : body}</p>` : ''}${b.label && b.url ? `<div style="padding-top:18px;">${solidButton(escapeHtml(b.label), b.url, dark ? BRAND.orange : BRAND.ink, dark ? 15 : 13)}</div>` : ''}</td></tr></table>`;
      }
      case 'text': return paragraphs(b.text, values);
      case 'list': { const items = b.items.filter((i) => i.trim()); return items.length ? `<ul>${items.map((i) => `<li>${inline(i, values)}</li>`).join('')}</ul>` : ''; }
      case 'image': {
        if (!b.url) return '';
        const caption = b.caption ? `<p style="margin:8px 0 0;font-family:${FONT_BODY};font-size:13px;line-height:1.5;color:${BRAND.muted};text-align:center;">${inline(b.caption, values)}</p>` : '';
        return `<div style="margin:8px 0 22px;"><img src="${escapeHtml(absoluteUrl(b.url))}" alt="${escapeHtml(b.alt)}" width="528" style="display:block;width:100%;max-width:528px;height:auto;border:1px solid ${BRAND.line};border-radius:12px;">${caption}</div>`;
      }
      case 'button': return b.label && b.url ? emailButton(escapeHtml(b.label), safeHref(b.url)) : '';
      case 'panel': {
        const hl = b.highlight ? `<p style="margin:0 0 6px;font-size:34px;line-height:1.1;font-weight:bold;color:${BRAND.orange};">${inline(b.highlight, values)}</p>` : '';
        return emailPanel(`${hl}<p style="margin:0;">${inline(b.text, values)}</p>`);
      }
      case 'divider': return `<div style="margin:24px 0;border-top:1px solid ${BRAND.line};line-height:0;font-size:0;">&nbsp;</div>`;
      default: return '';
    }
  }).join('');
}

// Objet du message : variables remplacées ; « , votre espace… » sans nom → « Votre espace… »
function renderSubject(subject, values) {
  const m = String(subject).replace(/\{\{\s*(nom|entreprise|email)\s*\}\}/gi, (_m, k) => values[k.toLowerCase()] ?? '')
    .replace(/ +,/g, ',').replace(/\s+/g, ' ').replace(/^[\s,]+/, '').trim();
  return m.charAt(0).toUpperCase() + m.slice(1);
}

module.exports = { ICONS, cleanBlocks, parseBlocks, renderHero, renderBlocks, renderSubject, absoluteUrl };
