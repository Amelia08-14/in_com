// Devis en PDF, aux couleurs d'IN COMMUNICATION : envoyé en pièce jointe, ou ouvert par le client avec son lien.
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const { COMPANY, site } = require('./emailing/layout');

const INK = '#001042', ORANGE = '#fd5816', TEXT = '#2B3352', MUTED = '#6B7290', LINE = '#E4E0D8', PAPER = '#F7F5F1';
const LOGO = path.join(__dirname, '../../frontend/public/brand/logo.png');
const L = 48, R = 547, W = R - L, BOTTOM = 770;

// Les polices standard du PDF ne connaissent ni les espaces fines ni les emojis
const clean = (v) => String(v ?? '').replace(/[\u202f\u00a0\u2009]/g, ' ').replace(/[^\n\u0020-\u007e\u00a1-\u00ff\u0152\u0153\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u20ac]/g, '');
const da = (n) => `${String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} DA`;
const day = (d) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const MONTHLY = ['offer', 'custom'];

// c : le devis et ses lignes (cartDetail) ; details : contenu des packs, par code de formule
function quotePdf(c, details = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: 48, left: L, right: 48, bottom: 20 }, bufferPages: true,
      info: { Title: `Devis ${c.code}`, Author: 'IN COMMUNICATION' } });
    const chunks = [];
    doc.on('data', (b) => chunks.push(b)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    const put = (s, x, y, o = {}) => doc.font(o.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(o.size || 10).fillColor(o.color || TEXT).text(clean(s), x, y, { width: o.width, align: o.align, lineGap: o.gap ?? 1.5 });
    const height = (s, width, size, bold) => doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).heightOfString(clean(s), { width, lineGap: 1.5 });

    // Date du dernier envoi au client ; avant l'envoi, la date du jour
    const sentAt = [...(c.events || [])].reverse().find((e) => e.status === 'devis_envoye')?.created_at;
    // En-tête
    if (fs.existsSync(LOGO)) doc.image(LOGO, L, 44, { height: 62 });
    put('DEVIS', 300, 46, { bold: true, size: 24, color: INK, width: R - 300, align: 'right' });
    put(`N° ${c.code}`, 300, 76, { bold: true, size: 11, color: ORANGE, width: R - 300, align: 'right' });
    put(`Le ${day(sentAt ? String(sentAt).replace(' ', 'T') : new Date())}`, 300, 92, { color: MUTED, width: R - 300, align: 'right' });
    doc.rect(L, 122, W, 3).fill(ORANGE);

    // Agence et client
    const half = W / 2 - 10;
    const block = (title, name, lines, x) => {
      put(title, x, 144, { size: 8.5, color: MUTED });
      put(name, x, 157, { bold: true, size: 12, color: INK, width: half });
      put(lines.filter(Boolean).join('\n'), x, doc.y + 2, { width: half });
      return doc.y;
    };
    const a = block('DE', 'IN COMMUNICATION', ['Filiale de IN GROUP', COMPANY.address, COMPANY.email, site().replace(/^https?:\/\//, ''),
      c.assigned_name && `Votre conseiller : ${c.assigned_name}${c.assigned_phone ? ` · ${c.assigned_phone}` : ''}`], L);
    const b = block('POUR', c.company || c.name, [c.company && c.name !== c.company && c.name, [c.client_address || c.prospect_address, c.client_city].filter(Boolean).join(', '),
      c.phone, c.email, c.client_nif && `NIF : ${c.client_nif}`, c.client_rc && `RC : ${c.client_rc}`], L + W / 2 + 10);
    let y = Math.max(a, b) + 24;

    // Lignes du devis
    const col = { label: L + 10, qty: 318, unit: 374, total: 462 };
    const head = () => {
      doc.rect(L, y, W, 24).fill(INK);
      const o = { bold: true, size: 8.5, color: '#ffffff' };
      put('DÉSIGNATION', col.label, y + 8, o); put('QTÉ', col.qty, y + 8, { ...o, width: 48, align: 'center' });
      put('PRIX HT', col.unit, y + 8, { ...o, width: 80, align: 'right' }); put('TOTAL HT', col.total, y + 8, { ...o, width: R - col.total - 10, align: 'right' });
      y += 24;
    };
    const room = (h) => { if (y + h > BOTTOM) { doc.addPage(); y = 48; return true; } return false; };
    head();
    for (const i of c.items) {
      const todo = i.kind === 'devis' || (i.kind === 'custom' && !i.unit_price); // prix pas encore fixé
      const monthly = MONTHLY.includes(i.kind);
      const more = i.kind === 'offer' ? (details[i.ref] || []).map((x) => `• ${x}`).join('\n') : i.description || '';
      const h1 = height(i.label, 255, 10.5, true);
      const h = h1 + (more ? height(more, 255, 9) + 4 : 0) + 20;
      if (room(h)) head();
      put(i.label, col.label, y + 10, { bold: true, size: 10.5, color: INK, width: 255 });
      if (more) put(more, col.label, y + 14 + h1, { size: 9, color: MUTED, width: 255 });
      put(monthly ? `${i.months} mois` : i.quantity, col.qty, y + 10, { width: 48, align: 'center' });
      put(todo ? '—' : da(i.unit_price) + (monthly ? ' / mois' : ''), col.unit - 12, y + 10, { size: 9.5, width: 92, align: 'right' });
      put(todo ? 'À chiffrer' : da(i.total), col.total, y + 10, { bold: true, width: R - col.total - 10, align: 'right' });
      y += h;
      doc.moveTo(L, y).lineTo(R, y).lineWidth(0.7).strokeColor(LINE).stroke();
    }

    // Totaux
    const formula = c.items.find((i) => MONTHLY.includes(i.kind) && i.unit_price);
    const once = c.items.filter((i) => i.kind === 'service').reduce((s, i) => s + i.total, 0);
    const sums = [formula && [`Abonnement (${da(formula.unit_price)} × ${formula.months} mois)`, da(formula.total)], formula && once && ['Services ponctuels', da(once)]].filter(Boolean);
    room(sums.length * 20 + 70); y += 16;
    for (const [k, v] of sums) { put(k, 250, y, { width: 190, color: MUTED }); put(v, 440, y, { width: R - 450, align: 'right' }); y += 20; }
    doc.roundedRect(240, y, R - 240, 34, 6).fill(PAPER);
    put('TOTAL HT', 254, y + 12, { bold: true, color: INK, size: 11 });
    put(da((formula ? formula.total : 0) + once), 380, y + 10, { bold: true, color: INK, size: 14, width: R - 390, align: 'right' });
    y += 58;

    // Accord du client
    room(94);
    put('Montants exprimés en dinars algériens, hors taxes.', L, y, { size: 9, color: MUTED, width: 190 });
    doc.roundedRect(300, y, R - 300, 92, 6).lineWidth(0.8).strokeColor(LINE).stroke();
    put('Bon pour accord', 312, y + 10, { bold: true, color: INK });
    put('Date, nom, cachet et signature du client', 312, y + 25, { size: 8.5, color: MUTED });

    // Pied de chaque page
    const { count } = doc.bufferedPageRange();
    for (let p = 0; p < count; p++) {
      doc.switchToPage(p);
      put(`IN COMMUNICATION · Filiale de IN GROUP · ${COMPANY.email} · ${site().replace(/^https?:\/\//, '')}${count > 1 ? ` · Page ${p + 1} / ${count}` : ''}`, L, 800, { size: 8, color: MUTED, width: W, align: 'center' });
    }
    doc.end();
  });
}

module.exports = { quotePdf, clean, LOGO, INK, ORANGE, TEXT, MUTED, LINE, PAPER };
