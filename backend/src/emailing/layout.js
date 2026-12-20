// Gabarit des e-mails de campagne, aux couleurs d'IN COMMUNICATION (bleu nuit #001042, orange #fd5816).
// Tableaux et styles en ligne : seule façon d'avoir un rendu fiable dans Gmail, Outlook et sur téléphone.
// Repris du module e-mailing d'IN NETWORK (même groupe), adapté à la charte IN COM.
const BRAND = { ink: '#001042', paper: '#F4F2EE', orange: '#fd5816', text: '#2B3352', muted: '#6B7290', line: '#E4E0D8' };
const FONT_BODY = "Helvetica, Arial, 'Segoe UI', sans-serif";
const FONT_HEADING = "'Roboto Slab', Georgia, 'Times New Roman', serif";
const COMPANY = { email: process.env.COMPANY_EMAIL || 'in-com@ingroup-dz.com', address: 'Alger, Algérie' };

const site = () => (process.env.SITE_URL || 'https://in-com-dz.com').replace(/\/$/, '');
const escapeHtml = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function emailButton(label, href) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0;"><tr><td style="border-radius:10px;background:${BRAND.orange};">`
    + `<a href="${escapeHtml(href)}" style="display:inline-block;padding:14px 26px;font-family:${FONT_BODY};font-size:15px;font-weight:bold;line-height:1;color:#ffffff;text-decoration:none;border-radius:10px;">${label}</a></td></tr></table>`;
}
function emailPanel(inner) {
  return `<div style="margin:20px 0;padding:16px 18px;border-radius:12px;background:${BRAND.paper};border:1px solid ${BRAND.line};font-family:${FONT_BODY};font-size:15px;line-height:1.65;color:${BRAND.text};">${inner}</div>`;
}

// Styles en ligne sur les balises simples (<p>, <ul>, <a>…) du contenu
function styleContent(html) {
  const add = (tag, style) => (f) => f.replace(new RegExp(`<${tag}(\\s[^>]*)?>`, 'gi'), (m, attrs) => (attrs && /\sstyle=/i.test(attrs) ? m : `<${tag}${attrs || ''} style="${style}">`));
  return [
    add('p', `margin:0 0 16px;font-family:${FONT_BODY};font-size:15px;line-height:1.65;color:${BRAND.text};`),
    add('ul', `margin:0 0 16px;padding-left:20px;font-family:${FONT_BODY};font-size:15px;line-height:1.65;color:${BRAND.text};`),
    add('li', 'margin:0 0 6px;'),
    add('strong', `color:${BRAND.ink};`),
    add('a', `color:${BRAND.orange};font-weight:bold;text-decoration:underline;`),
  ].reduce((acc, f) => f(acc), html);
}

function renderEmail({ subject, html, hero }) {
  const s = site();
  const label = s.replace(/^https?:\/\//, '');
  const preheader = `${hero || ''} ${html}`.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(subject)}</title>
<style>@media (max-width:620px){.card{padding:28px 22px !important}.wrap{padding:16px 10px !important}.hero-title{font-size:30px !important}
.col{display:block !important;width:100% !important;box-sizing:border-box !important}.gap{display:block !important;width:100% !important;height:14px !important}} a{color:${BRAND.orange};}</style></head>
<body style="margin:0;padding:0;background:${BRAND.paper};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND.paper};"><tr><td class="wrap" align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">
<tr><td align="${hero ? 'center' : 'left'}" style="background:${BRAND.ink};border-radius:18px 18px 0 0;padding:24px 32px${hero ? ' 10px' : ''};">
<a href="${s}" style="text-decoration:none;"><img src="${s}/brand/logo-light.png" width="64" alt="IN COMMUNICATION" style="display:${hero ? 'inline-block' : 'block'};width:64px;height:auto;border:0;font-family:${FONT_HEADING};font-size:20px;font-weight:bold;color:#ffffff;"></a></td></tr>
${hero || `<tr><td style="background:${BRAND.orange};height:4px;line-height:4px;font-size:0;">&nbsp;</td></tr>`}
<tr><td class="card" style="background:#ffffff;padding:36px 36px 28px;border-left:1px solid ${BRAND.line};border-right:1px solid ${BRAND.line};">${styleContent(html)}</td></tr>
<tr><td style="background:${BRAND.ink};border-radius:0 0 18px 18px;padding:24px 32px;font-family:${FONT_BODY};font-size:13px;line-height:1.6;color:#C9CEDF;">
<p style="margin:0 0 6px;font-family:${FONT_HEADING};font-size:15px;font-weight:bold;color:#ffffff;">IN COMMUNICATION <span style="font-family:${FONT_BODY};font-size:12px;font-weight:normal;color:#9AA3C0;">— filiale de IN GROUP</span></p>
<p style="margin:0;">${COMPANY.address}</p>
<p style="margin:0;"><a href="mailto:${COMPANY.email}" style="color:#C9CEDF;text-decoration:none;">${COMPANY.email}</a> · <a href="${s}" style="color:${BRAND.orange};text-decoration:none;font-weight:bold;">${label}</a></p></td></tr>
<tr><td align="center" style="padding:18px 12px 0;font-family:${FONT_BODY};font-size:11px;line-height:1.5;color:${BRAND.muted};">Vous recevez cet e-mail dans le cadre de votre relation avec IN COMMUNICATION. © ${new Date().getFullYear()} IN COMMUNICATION.</td></tr>
</table></td></tr></table></body></html>`;
}

module.exports = { BRAND, FONT_BODY, FONT_HEADING, COMPANY, site, escapeHtml, emailButton, emailPanel, renderEmail };
