// Factures et décharges en PDF, aux couleurs d'IN COMMUNICATION. Tout vient du document figé : le réimprimer donne le même contenu.
const fs = require('fs');
const PDFDocument = require('pdfkit');
const { clean: base, LOGO, INK, ORANGE, TEXT, MUTED, LINE, PAPER } = require('./quotePdf');

const L = 48, R = 547, W = R - L, BOTTOM = 770;
// Un montant ne se coupe jamais en fin de ligne
const clean = (v) => base(v).replace(/(\d) (?=\d{3}(?!\d)|DA\b)/g, '$1\u00a0');
const money = (n) => { const [a, b] = Math.abs(Number(n) || 0).toFixed(2).split('.'); return `${Number(n) < 0 ? '-' : ''}${a.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')},${b}`; };
const day = (d) => new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const PAY = { especes: 'Espèces', virement: 'Virement bancaire', cheque: 'Chèque' };

// ───────── Montant en toutes lettres ─────────
const UNITS = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
const TENS = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre-vingt', 'quatre-vingt'];
// final : le nombre termine le groupe et peut prendre le « s » de « cents » et « quatre-vingts » (jamais devant « mille »)
function below100(n, final) {
  if (n < 20) return UNITS[n];
  const t = Math.floor(n / 10);
  const u = n - t * 10 + (t === 7 || t === 9 ? 10 : 0);
  if (!u) return TENS[t] + (t === 8 && final ? 's' : '');
  return `${TENS[t]}${(u === 1 || u === 11) && t < 8 ? ' et ' : '-'}${UNITS[u]}`;
}
function below1000(n, final) {
  const h = Math.floor(n / 100), rest = n % 100;
  if (!h) return below100(n, final);
  const head = h === 1 ? 'cent' : `${UNITS[h]} cent${!rest && final ? 's' : ''}`;
  return rest ? `${head} ${below100(rest, final)}` : head;
}
function words(n) {
  if (!n) return 'zéro';
  const out = [];
  for (const [size, name] of [[1e9, 'milliard'], [1e6, 'million']]) {
    const k = Math.floor(n / size);
    if (k) out.push(`${k >= 1000 ? words(k) : below1000(k, true)} ${name}${k > 1 ? 's' : ''}`);
    n %= size;
  }
  const k = Math.floor(n / 1000);
  if (k) out.push(k === 1 ? 'mille' : `${below1000(k, false)} mille`);
  if (n % 1000) out.push(below1000(n % 1000, true));
  return out.join(' ');
}
function amountWords(v) {
  const c = Math.round(Number(v) * 100), n = Math.floor(c / 100), rest = c % 100;
  const link = n >= 1e6 && n % 1e6 === 0 ? 'de ' : '';
  return `${words(n)} ${link}dinar${n > 1 ? 's' : ''} algérien${n > 1 ? 's' : ''}${rest ? ` et ${words(rest)} centime${rest > 1 ? 's' : ''}` : ''}`;
}

function financePdf(f) {
  return new Promise((resolve, reject) => {
    const x = f.data, co = x.company, invoice = f.kind === 'facture';
    const title = invoice ? 'FACTURE' : 'DÉCHARGE';
    const doc = new PDFDocument({ size: 'A4', margins: { top: 48, left: L, right: 48, bottom: 20 }, bufferPages: true, info: { Title: `${title} ${f.number}`, Author: clean(co.name) } });
    const chunks = [];
    doc.on('data', (b) => chunks.push(b)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    const put = (s, px, py, o = {}) => doc.font(o.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(o.size || 10).fillColor(o.color || TEXT).text(clean(s), px, py, { width: o.width, align: o.align, lineGap: o.gap ?? 1.5 });
    const height = (s, width, size, bold, gap = 1.5) => doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).heightOfString(clean(s), { width, lineGap: gap });
    const ids = (o) => [['RC', o.rc], ['NIF', o.nif], ['NIS', o.nis], ['AI', o.ai]].filter(([, v]) => v).map(([k, v]) => `${k} : ${v}`);

    if (fs.existsSync(LOGO)) doc.image(LOGO, L, 44, { height: 62 });
    put(title, 250, 46, { bold: true, size: 24, color: INK, width: R - 250, align: 'right' });
    put(`N° ${f.number}`, 250, 76, { bold: true, size: 11, color: ORANGE, width: R - 250, align: 'right' });
    put(`Le ${day(f.doc_date)}`, 250, 92, { color: MUTED, width: R - 250, align: 'right' });
    doc.rect(L, 122, W, 3).fill(ORANGE);
    let y = 144;
    const room = (h) => { if (y + h > BOTTOM) { doc.addPage(); y = 48; return true; } return false; };

    if (invoice) {
      const half = W / 2 - 10;
      const block = (head, name, lines, px) => {
        put(head, px, 144, { size: 8.5, color: MUTED });
        put(name, px, 157, { bold: true, size: 12, color: INK, width: half });
        put(lines.filter(Boolean).join('\n'), px, doc.y + 2, { width: half, size: 9.5 });
        return doc.y;
      };
      const a = block('ÉMETTEUR', co.name, [co.address, co.phone && `Tél. : ${co.phone}`, co.email, ...ids(co)], L);
      const b = block('CLIENT', x.client.name, [x.client.address, ...ids(x.client)], L + W / 2 + 10);
      y = Math.max(a, b) + 22;

      const col = { label: L + 10, qty: 322, unit: 366, total: 458 };
      const head = () => {
        doc.rect(L, y, W, 24).fill(INK);
        const o = { bold: true, size: 8.5, color: '#ffffff' };
        put('DÉSIGNATION', col.label, y + 8, o); put('QTÉ', col.qty, y + 8, { ...o, width: 40, align: 'center' });
        put('PRIX UNIT. HT', col.unit, y + 8, { ...o, width: 84, align: 'right' }); put('TOTAL HT', col.total, y + 8, { ...o, width: R - col.total - 10, align: 'right' });
        y += 24;
      };
      head();
      for (const l of x.lines) {
        const h = height(l.label, 258, 10) + 18;
        if (room(h)) head();
        put(l.label, col.label, y + 9, { color: INK, width: 258 });
        put(l.quantity, col.qty, y + 9, { width: 40, align: 'center' });
        put(money(l.unit), col.unit, y + 9, { size: 9.5, width: 84, align: 'right' });
        put(money(l.total), col.total, y + 9, { bold: true, size: 9.5, width: R - col.total - 10, align: 'right' });
        y += h;
        doc.moveTo(L, y).lineTo(R, y).lineWidth(0.7).strokeColor(LINE).stroke();
      }
      const sums = [['Total HT', x.ht], [`TVA ${x.vat} %`, x.tax], ...(x.stamp ? [['Droit de timbre', x.stamp]] : [])];
      room(sums.length * 20 + 70); y += 14;
      for (const [k, v] of sums) { put(k, 254, y, { width: 150, color: MUTED }); put(`${money(v)} DA`, 400, y, { width: R - 410, align: 'right' }); y += 20; }
      doc.roundedRect(240, y, R - 240, 34, 6).fill(PAPER);
      put(x.vat ? 'TOTAL TTC' : 'TOTAL À PAYER', 254, y + 12, { bold: true, color: INK, size: 11 });
      put(`${money(x.total)} DA`, 360, y + 10, { bold: true, color: INK, size: 14, width: R - 370, align: 'right' });
      y += 52;
      const sentence = `Arrêtée la présente facture à la somme de : ${amountWords(x.total)}.`;
      let h = height(sentence, W, 10, true); room(h + 10);
      put(sentence, L, y, { bold: true, color: INK, width: W }); y += h + 10;
      const info = [`Mode de règlement : ${PAY[x.payment]}`, x.payment === 'virement' && co.rib && `RIB : ${co.rib}`, co.note].filter(Boolean).join('\n');
      h = height(info, W, 9.5); room(h + 12);
      put(info, L, y, { size: 9.5, width: W }); y += h + 14;
      room(96);
      doc.roundedRect(300, y, R - 300, 92, 6).lineWidth(0.8).strokeColor(LINE).stroke();
      put('Cachet et signature', 312, y + 10, { bold: true, color: INK });
      put(co.signatory || co.name, 312, y + 25, { size: 9, color: MUTED, width: R - 324 });
    } else {
      put(co.name, L, y, { bold: true, size: 12, color: INK, width: W });
      put([co.address, co.phone && `Tél. : ${co.phone}`, co.email].filter(Boolean).join(' · '), L, doc.y + 2, { size: 9.5, color: MUTED, width: W });
      y = doc.y + 22;
      doc.roundedRect(L, y, W, 58, 8).fill(PAPER);
      put('MONTANT REÇU EN ESPÈCES', L + 16, y + 24, { size: 9, bold: true, color: MUTED });
      put(`${money(x.total)} DA`, L + 200, y + 18, { bold: true, size: 20, color: INK, width: W - 216, align: 'right' });
      y += 80;
      const body = `Je soussigné(e), ${x.receiver}, agissant pour ${co.name}, reconnais avoir reçu en espèces de ${x.payer}${x.payer_id ? ` (pièce d’identité N° ${x.payer_id})` : ''}${x.payer === x.client.name ? '' : `, pour le client ${x.client.name}`}, la somme de ${money(x.total)} DA, soit ${amountWords(x.total)}, le ${day(x.paid_on)}.`;
      put(body, L, y, { size: 11.5, width: W, gap: 5 }); y = doc.y + 18;
      const rows = [['Motif', x.object], x.contract_no && ['Contrat', `N° ${x.contract_no}`], x.rest != null && [`Reste à payer sur ce contrat au ${day(f.created_at || f.doc_date)}`, `${money(x.rest)} DA`]].filter(Boolean);
      for (const [k, v] of rows) {
        const h = Math.max(height(k, 200, 10), height(v, W - 220, 10, true)) + 14;
        put(k, L, y + 7, { color: MUTED, width: 200 }); put(v, L + 220, y + 7, { bold: true, color: INK, width: W - 220 });
        y += h; doc.moveTo(L, y).lineTo(R, y).lineWidth(0.7).strokeColor(LINE).stroke();
      }
      y += 22;
      const text = 'Fait en deux exemplaires, un pour chaque partie.';
      put(text, L, y, { width: W, size: 9.5, color: MUTED }); y += 24;
      const w = W / 2 - 8;
      room(120);
      for (const [px, head, name] of [[L, 'Reçu par', x.receiver], [L + w + 16, 'Versé par', x.payer]]) {
        doc.roundedRect(px, y, w, 116, 6).lineWidth(0.8).strokeColor(LINE).stroke();
        put(head, px + 12, y + 10, { bold: true, color: INK }); put(name, px + 12, y + 25, { width: w - 24 });
        put('Signature', px + 12, y + 96, { size: 8.5, color: MUTED });
      }
    }

    const { count } = doc.bufferedPageRange();
    for (let p = 0; p < count; p++) {
      doc.switchToPage(p);
      if (f.cancelled_at) {
        doc.save().rotate(-35, { origin: [297, 420] }).fillOpacity(0.16);
        put('ANNULÉE', 47, 370, { bold: true, size: 100, color: '#c62828', width: 500, align: 'center' });
        doc.restore();
      }
      put(`${title} ${f.number} · ${co.name}${count > 1 ? ` · Page ${p + 1} / ${count}` : ''}`, L, 800, { size: 8, color: MUTED, width: W, align: 'center' });
    }
    doc.end();
  });
}

module.exports = { financePdf, amountWords };
