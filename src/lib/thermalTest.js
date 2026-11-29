// Test prints for the direct thermal route: a calibration strip that MEASURES the printer, and a
// sample receipt. Nothing here is guessed from the printer's manual: CLAUDE.md records that this
// printer's driver claimed 72mm and reached 68mm, so the strip prints its own numbers and the
// person reads which ones reached the paper.
import { escpos } from './escpos';

// 3x5 digits for the ruler's centimetre labels, drawn straight into the dot rows.
const DIGITS = { 0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001', 5: '111100111001111', 6: '111100111101111', 7: '111001001001001', 8: '111101111101111', 9: '111101111001111' };

/**
 * A ruler across the full head: a tick every millimetre (8 dots), taller every 5mm, tallest and
 * numbered every 10mm. Pure: returns packed bits, so it is tested without a printer.
 */
export const rulerBits = (widthDots = 576) => {
  const H = 64, wb = Math.ceil(widthDots / 8);
  const bits = new Uint8Array(wb * H);
  const set = (x, y) => { if (x >= 0 && x < widthDots && y >= 0 && y < H) bits[y * wb + (x >> 3)] |= 0x80 >> (x & 7); };
  for (let x = 0; x < widthDots; x++) { set(x, 0); set(x, 1); }                       // the base line, edge to edge
  for (let x = 0; x < widthDots; x += 8) {
    const tall = x % 80 === 0 ? 30 : x % 40 === 0 ? 20 : 10;
    for (let y = 0; y < tall; y++) { set(x, y); set(x + 1, y); }
  }
  for (let cm = 0; cm * 80 < widthDots; cm++) {                                       // 0, 1, 2 ... under each long tick
    const glyph = DIGITS[cm % 10], S = 4, x0 = cm * 80 + 5, y0 = 36;
    for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if (glyph[r * 3 + c] === '1')
      for (let dy = 0; dy < S; dy++) for (let dx = 0; dx < S; dx++) set(x0 + c * S + dx, y0 + r * S + dy);
  }
  return { bits, width: widthDots, height: H };
};

/** A line of exactly `n` characters that ends in its own length: "-----...-46". */
export const widthLine = (n) => '-'.repeat(n - String(n).length) + String(n);

/** The calibration job. No print area is set: the point is to see what the bare printer does. */
export const calibrationJob = () => {
  const r = rulerBits(576);
  const job = escpos().init().font('A').align('left')
    .bold(true).line('KHYBER PRINT BRIDGE - CALIBRATION').bold(false)
    .line('1. Ruler: the last number you can see')
    .line('   is the width in cm.')
    .raster(r.bits, r.width, r.height).feed(1)
    .line('2. Each line ends in its own length.')
    .line('   Note the BIGGEST number that is on')
    .line('   one line and not cut off.');
  [48, 47, 46, 45, 44, 43, 42, 40, 36, 32].forEach(n => job.line(widthLine(n)));
  job.feed(1).line('3. Sharpness of the printer letters:')
    .line('Normal: Trifas Suspension 1 Litre 2,850')
    .bold(true).line('Bold:   Trifas Suspension 1 Litre 2,850').bold(false)
    .size(1, 2).line('Tall:   NET BALANCE  Rs. 105,730').size(1, 1)
    .size(2, 2).line('BIG: KHYBER').size(1, 1)
    .font('B').line('Small letter (font B): MILK POWDER 20KG 26-28% Milk Fat 34% Protein').font('A')
    .feed(3).cut();
  return job.bytes();
};

export const SAMPLE_RECEIPT = {
  biz: { name: 'Khyber Traders', tagline: 'Wholesale Veterinary Pharmacy - Karachi', lines: ['0335 2999006'] },
  title: 'Invoice (sample)', ref: 'INV-0000', date: 'Test print', by: 'Print test',
  customer: { name: 'Abdul Qadir Shan Cattle', lines: ['0300-1234567'] },
  items: [
    { name: 'Trifas Suspension 1 Litre', qty: 2, rate: 2850, amount: 5700 },
    { name: 'MILK POWDER 20KG (26-28% Milk Fat with 34% Protein) Imported Calf Milk Replacer', qty: 12, rate: 2400, amount: 28800 },
    { name: 'Oxytetracycline 20% 100ml', qty: 10, rate: 520, amount: 5200 },
    { name: 'Hepta Sef 1g Injection', qty: 3, rate: 0, amount: 0, bonus: true },
  ],
  summary: { skus: 4, units: 27 },
  totals: [
    { label: 'Items subtotal', value: 'Rs. 39,700' }, { label: 'Delivery', value: 'Rs. 400' },
    { label: 'Current bill', value: 'Rs. 40,100' }, { label: 'Previous balance', value: 'Rs. 75,250' },
    { rule: true }, { label: 'NET BALANCE', value: 'Rs. 115,350', strong: true },
  ],
  footer: ['This is a test print', 'Software generated'],
};

/**
 * The same receipt drawn by the app at one pixel per printer dot, for the "exact-dot picture" mode.
 * Browser only (needs a canvas). Returns the canvas; lib/escpos.packBits turns it into dots.
 */
export const drawReceiptCanvas = (m, widthDots = 576, doc = document) => {
  const W = widthDots, PAD = 8;
  const font = (px, weight = 400) => `${weight} ${px}px Arial, Helvetica, sans-serif`;
  const measure = doc.createElement('canvas').getContext('2d');
  const wrapPx = (text, px, weight, maxW) => {
    measure.font = font(px, weight);
    const out = []; let cur = '';
    String(text).split(/\s+/).forEach(w => {
      const t = cur ? cur + ' ' + w : w;
      if (measure.measureText(t).width <= maxW || !cur) cur = t; else { out.push(cur); cur = w; }
    });
    if (cur) out.push(cur);
    return out;
  };
  const steps = [];                                   // each: (ctx, y) => height used
  const textLine = (s, px, { weight = 400, align = 'left', color = '#000' } = {}) => steps.push((ctx, y) => {
    ctx.font = font(px, weight); ctx.fillStyle = color; ctx.textBaseline = 'top'; ctx.textAlign = align;
    ctx.fillText(s, align === 'center' ? W / 2 : align === 'right' ? W - PAD : PAD, y);
    return Math.round(px * 1.3);
  });
  const rule = (h = 2) => steps.push((ctx, y) => { ctx.fillStyle = '#000'; ctx.fillRect(PAD, y + 4, W - 2 * PAD, h); return h + 10; });
  const pair = (l, r, px, weight = 400) => steps.push((ctx, y) => {
    ctx.font = font(px, weight); ctx.fillStyle = '#000'; ctx.textBaseline = 'top';
    ctx.textAlign = 'left'; ctx.fillText(l, PAD, y); ctx.textAlign = 'right'; ctx.fillText(r, W - PAD, y);
    return Math.round(px * 1.35);
  });
  // Masthead: a black bar with the name in white.
  steps.push((ctx, y) => {
    ctx.fillStyle = '#000'; ctx.fillRect(0, y, W, 78);
    ctx.fillStyle = '#fff'; ctx.font = font(46, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(m.biz?.name || '').toUpperCase(), W / 2, y + 41);
    return 86;
  });
  if (m.biz?.tagline) textLine(m.biz.tagline, 22, { weight: 700, align: 'center' });
  (m.biz?.lines || []).forEach(l => textLine(l, 22, { align: 'center' }));
  if (m.title) textLine(m.title.toUpperCase(), 26, { weight: 900, align: 'center' });
  rule();
  pair(m.ref ? `No: ${m.ref}` : '', m.date || '', 24, 700);
  if (m.customer?.name) wrapPx(`To: ${m.customer.name}`, 24, 700, W - 2 * PAD).forEach(l => textLine(l, 24, { weight: 700 }));
  (m.customer?.lines || []).forEach(l => textLine(l, 22));
  rule();
  const QX = W - 250, RX = W - 130, AX = W - PAD, NAMEW = QX - 60 - PAD;
  const row = (name, q, r, a, weight) => {
    const lines = wrapPx(name, 23, weight, NAMEW);
    steps.push((ctx, y) => {
      ctx.font = font(23, weight); ctx.fillStyle = '#000'; ctx.textBaseline = 'top';
      ctx.textAlign = 'left'; lines.forEach((l, i) => ctx.fillText(l, PAD, y + i * 29));
      ctx.textAlign = 'right'; ctx.fillText(q, QX, y); ctx.fillText(r, RX, y); ctx.fillText(a, AX, y);
      return lines.length * 29 + 5;
    });
  };
  row('Item', 'Qty', 'Rate', 'Amount', 900);
  rule(1);
  (m.items || []).forEach(it => row(it.name + (it.bonus ? ' (Bonus)' : ''), String(it.qty), it.bonus ? 'Free' : Math.round(it.rate).toLocaleString('en-US'), it.bonus ? '-' : Math.round(it.amount).toLocaleString('en-US'), 700));
  rule();
  if (m.summary) pair(`Items: ${m.summary.skus}`, `Units: ${m.summary.units}`, 22);
  (m.totals || []).forEach(t => {
    if (t.rule) return rule();
    if (t.strong) return steps.push((ctx, y) => {
      ctx.fillStyle = '#000'; ctx.fillRect(0, y, W, 50);
      ctx.fillStyle = '#fff'; ctx.font = font(30, 900); ctx.textBaseline = 'middle';
      ctx.textAlign = 'left'; ctx.fillText(t.label, PAD + 4, y + 26); ctx.textAlign = 'right'; ctx.fillText(t.value, W - PAD - 4, y + 26);
      return 58;
    });
    return pair(t.label, t.value, 24, 700);
  });
  (m.footer || []).forEach(f => textLine(f, 20, { align: 'center' }));

  // Two passes: measure the height, then draw on a canvas of exactly that size.
  const dry = { font: '', fillStyle: '', textAlign: '', textBaseline: '', fillText() {}, fillRect() {} };
  let H = 12; steps.forEach(s => { H += s(dry, H); }); H += 8;
  const canvas = doc.createElement('canvas'); canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  let y = 12; steps.forEach(s => { y += s(ctx, y); });
  return canvas;
};
