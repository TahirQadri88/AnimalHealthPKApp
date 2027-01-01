// The dispatch note in boxes: one design, drawn once, for both the 80mm paper and the shared image.
//
//   dispatchParts(c)           the note as a list of parts (title, deliver, carrier, table rows, notes ...)
//   drawPart(g, part, theme)   draws one part on a canvas and returns its height; with paint=false it only measures
//
// On paper every part is its own picture (lib/thermalBlocks.js), one unit per printer dot, sent one straight
// after the other so the box lines join; a long list is then many short pictures, never one huge one. The image
// (lib/dispatchImage.js) stacks the same parts on one canvas in the brand's colours. Because both come from here,
// they cannot drift apart.
//
// The grid: every box is the full width, all text starts on L, and every figure, the code to scan and the
// phone end on R. Four type sizes, one padding, one gap.
import { qrMatrix, qrCell, scanTarget } from './mapLink';

export const WIDTH = 576;
const PAD = 16, GAP = 12, L = PAD, R = WIDTH - PAD;
const NAME = [38, 42], ITEM = [26, 32], TEXT = [24, 31], LABEL = [18, 26];   // [size, line height]

/** A contact worth printing: a blank, a dash or a typed "N/A" tells a rider nothing. */
export const contactName = (v) => {
  const s = String(v ?? '').trim();
  return /^(n\s*[/.\\]?\s*a\.?|nil|none|null|[-.]+)$/i.test(s) ? '' : s;
};

const URL = /https?:\/\/\S+/gi;
const lines = (v) => String(v ?? '').replace(URL, '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
const num = (v) => Number(v) || 0;
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** How one line splits into packs, in words, or ''. */
export const packText = (p) => (p.uib > 1 && p.boxes > 0 ? `${count(p.boxes, 'Pack', 'Packs')}${p.loose > 0 ? ` + ${p.loose} Loose` : ''}` : '');

/** @param {object} c the same context buildThermalDoc is given */
export const dispatchParts = (c) => {
  const d = c.data || {}, cd = d.customerDetails || {}, items = c.items || [];
  const second = (d.deliveryAddressKey || 'address1') === 'address2';
  const addr = second ? cd.address2 : cd.address1;
  const contact = contactName(cd.contactPerson);
  const details = [];
  if (contact && contact.toLowerCase() !== String(d.customerName || '').trim().toLowerCase()) details.push({ text: contact });
  if (cd.phone) details.push({ text: String(cd.phone), bold: true });
  lines(addr).forEach(text => details.push({ text }));
  // The link is never printed as letters: a code carries it, or nothing does.
  const scan = scanTarget(second ? cd.map2 : cd.map1) || scanTarget((String(addr || '').match(URL) || [])[0]);

  const vehicle = String(d.vehicle || '').trim();
  const rows = [];
  if (d.transportCompany) rows.push([d.transportCompany, d.biltyNumber ? `Consignment ${d.biltyNumber}` : '']);
  if (d.driverName || d.driverPhone) rows.push([`${d.transportCompany ? 'Booked by ' : ''}${d.driverName || ''}`.trim(), d.driverPhone || '']);
  const label = /^rider$/i.test(vehicle) && rows.length ? 'Rider' : vehicle && rows.length ? `Delivery by ${vehicle}` : 'Delivery';
  if (!rows.length) rows.push([vehicle || '-', '']);

  let units = 0, packs = 0, bags = 0, loose = 0;
  const list = items.map(it => {
    const p = c.getDispatchParts(it);
    units += num(it.quantity); packs += p.boxes; bags += p.bags; loose += p.loose;
    return { name: `${it?.name || '-'}${it?.isBonus ? ' (Bonus)' : ''}`, qty: String(p.qty), unit: String(c.unitLabelOf(it) || ''), pack: packText(p) };
  });
  const split = packs > 0 || bags > 0
    ? [packs > 0 && count(packs, 'Pack', 'Packs'), bags > 0 && count(bags, 'Bag', 'Bags'), loose > 0 && `${loose} Loose`].filter(Boolean).join('  +  ') : '';
  const table = { qtys: list.map(i => i.qty), units: list.map(i => i.unit).filter(Boolean) };

  const parts = [
    { part: 'title', title: c.docLabel, ref: String(d.id || ''), date: c.fmtDate(d.date) },
    { part: 'deliver', name: String(d.customerName || 'Unknown'), details, scan },
    { part: 'carrier', label, rows: rows.map(r => r.map(String)) },
    { part: 'gap' },
    { part: 'head', table },
    ...(list.length ? list.map(i => ({ part: 'item', table, ...i })) : [{ part: 'item', table, name: 'No items', qty: '', unit: '', pack: '' }]),
    { part: 'total', left: count(list.length, 'item', 'items'), right: count(units, 'unit', 'units'), split },
  ];
  const note = lines(d.notes);
  if (note.length) parts.push({ part: 'gap' }, { part: 'notes', text: note });
  return parts;
};

// ── Drawing ───────────────────────────────────────────────────────────────

const font = (g, t, weight, px, serif) => { g.font = `${weight} ${px}px ${serif ? t.serif : t.sans}`; };
const track = (g, px) => { try { g.letterSpacing = `${px}px`; } catch { /* older canvas: no tracking */ } };
// Centres the capitals in the line, so the padding above and below a line is equal to the eye.
const base = (y, [px, lh]) => Math.round(y + (lh + px * 0.7) / 2);

/** Break text to a width in px with the font already set; a word longer than the line is split, never lost. */
export const wrapPx = (g, text, width) => {
  const out = []; let cur = '';
  String(text).split(/\s+/).filter(Boolean).forEach(word => {
    let w = word;
    const next = cur ? `${cur} ${w}` : w;
    if (g.measureText(next).width <= width) { cur = next; return; }
    if (cur) out.push(cur);
    while (w.length > 1 && g.measureText(w).width > width) {
      let n = w.length - 1;
      while (n > 1 && g.measureText(w.slice(0, n)).width > width) n--;
      out.push(w.slice(0, n)); w = w.slice(n);
    }
    cur = w;
  });
  if (cur) out.push(cur);
  return out.length ? out : [''];
};

const say = (g, text, x, y, size, color, align = 'left') => {
  g.fillStyle = color; g.textAlign = align; g.textBaseline = 'alphabetic'; g.fillText(text, x, base(y, size));
};
// Box lines. Each part draws its own sides and top, and the last one of a box its bottom, so stacked parts join.
const box = (g, t, h, { top = 2, bottom = 0 } = {}) => {
  g.fillStyle = t.edge;
  g.fillRect(0, 0, 2, h); g.fillRect(WIDTH - 2, 0, 2, h);
  if (top === 2) g.fillRect(0, 0, WIDTH, 2);
  if (top === 1) { g.fillStyle = t.hair; g.fillRect(2, 0, WIDTH - 4, 1); g.fillStyle = t.edge; }
  if (bottom) g.fillRect(0, h - 2, WIDTH, 2);
};
const label = (g, t, text, y) => { font(g, t, 700, LABEL[0]); track(g, 1.5); say(g, text.toUpperCase(), L, y, LABEL, t.label); track(g, 0); };

// Column edges of the items table, from the widest figure and unit in the whole list.
const columns = (g, t, table) => {
  const widest = (arr, head) => Math.ceil(Math.max(0, ...[head, ...arr].map(s => g.measureText(s).width)));
  font(g, t, 700, ITEM[0]);
  const qty = Math.max(84, widest(table.qtys, 'QTY') + 2 * PAD);
  font(g, t, 500, TEXT[0]);
  const unit = table.units.length ? Math.min(150, Math.max(84, widest(table.units, 'UNIT') + 2 * PAD)) : 0;
  const qtyX = WIDTH - qty;
  return { qtyX, unitX: qtyX - unit, unit };
};
const colLines = (g, color, k, h) => { g.fillStyle = color; if (k.unit) g.fillRect(k.unitX, 0, 1, h); g.fillRect(k.qtyX, 0, 1, h); };

const DRAW = {
  gap: () => GAP,

  title: (g, p, t, paint) => {
    const H = 48;
    if (paint) {
      font(g, t, 700, ITEM[0]); track(g, 1);
      say(g, String(p.title).toUpperCase(), L, 8, ITEM, t.ink); track(g, 0);
      font(g, t, 500, TEXT[0]); say(g, p.date, R, 8, ITEM, t.ink, 'right');
      const w = g.measureText(p.date).width;
      font(g, t, 700, TEXT[0]); say(g, p.ref, R - w - PAD, 8, ITEM, t.ink, 'right');
    }
    return H;
  },

  deliver: (g, p, t, paint) => {
    let y = PAD;
    const qr = p.scan ? qrMatrix(p.scan) : null;
    const cell = qr ? qrCell(qr.size) : 0, side = qr ? qr.size * cell : 0;
    const labelY = y; y += LABEL[1] + 2;
    font(g, t, 700, NAME[0], true);
    const names = wrapPx(g, p.name, R - L), nameY = y;
    y += names.length * NAME[1] + (qr ? 14 : 6);   // clear space above the code, or it scans badly
    const bodyY = y, room = R - L - (qr ? side + 2 * PAD : 0);
    const rows = p.details.flatMap(d => { font(g, t, d.bold ? 700 : 500, TEXT[0]); return wrapPx(g, d.text, room).map(text => ({ text, bold: d.bold })); });
    const textH = rows.length * TEXT[1];
    // The code sits level with the details, its foot level with its caption.
    const bodyH = Math.max(textH + (qr ? LABEL[1] + 8 : 0), side);
    const H = bodyY + bodyH + PAD;
    if (paint) {
      if (t.card) { g.fillStyle = t.card; g.fillRect(0, 0, WIDTH, H); }
      box(g, t, H);
      label(g, t, 'Deliver to', labelY);
      font(g, t, 700, NAME[0], true); names.forEach((n, i) => say(g, n, L, nameY + i * NAME[1], NAME, t.ink));
      rows.forEach((r, i) => { font(g, t, r.bold ? 700 : 500, TEXT[0]); say(g, r.text, L, bodyY + i * TEXT[1], TEXT, t.ink); });
      if (qr) {
        const x0 = R - side;
        g.fillStyle = '#fff'; g.fillRect(x0 - 2 * cell, bodyY - 2 * cell, side + 4 * cell - 2, side + 4 * cell - 2);
        g.fillStyle = '#000';
        for (let r = 0; r < qr.size; r++) for (let c = 0; c < qr.size; c++) if (qr.dark(r, c)) g.fillRect(x0 + c * cell, bodyY + r * cell, cell, cell);
        font(g, t, 700, LABEL[0]); say(g, 'Scan for map location', L, bodyY + bodyH - LABEL[1] + 6, LABEL, t.label);
      }
    }
    return H;
  },

  carrier: (g, p, t, paint) => {
    let y = PAD - 2;
    const labelY = y; y += LABEL[1] + 2;
    const out = [];
    p.rows.forEach(([left, right]) => {
      font(g, t, 700, TEXT[0]);
      const rw = right ? g.measureText(right).width : 0;
      font(g, t, 500, TEXT[0]);
      const beside = rw <= (R - L) * 0.5;      // a very long number takes a line of its own
      wrapPx(g, left, R - L - (right && beside ? rw + PAD : 0)).forEach((text, i) => { out.push({ y, text, right: i === 0 && beside ? right : '' }); y += TEXT[1]; });
      if (right && !beside) { font(g, t, 700, TEXT[0]); wrapPx(g, right, R - L).forEach(text => { out.push({ y, text, bold: true }); y += TEXT[1]; }); }
    });
    const H = y + PAD - 2;
    if (paint) {
      if (t.card) { g.fillStyle = t.card; g.fillRect(0, 0, WIDTH, H); }
      box(g, t, H, { bottom: 1 });
      label(g, t, p.label, labelY);
      out.forEach(o => {
        font(g, t, o.bold ? 700 : 500, TEXT[0]); say(g, o.text, L, o.y, TEXT, t.ink);
        if (o.right) { font(g, t, 700, TEXT[0]); say(g, o.right, R, o.y, TEXT, t.ink, 'right'); }
      });
    }
    return H;
  },

  head: (g, p, t, paint) => {
    const H = 40;
    if (paint) {
      const k = columns(g, t, p.table);
      if (t.headFill) { g.fillStyle = t.headFill; g.fillRect(0, 0, WIDTH, H); }
      box(g, t, H); if (!t.headFill) colLines(g, t.hair, k, H);
      font(g, t, 700, LABEL[0]); track(g, 1.5);
      say(g, 'ITEM', L, 8, LABEL, t.headInk);
      if (k.unit) say(g, 'UNIT', k.unitX + PAD, 8, LABEL, t.headInk);
      track(g, 0); say(g, 'QTY', R, 8, LABEL, t.headInk, 'right');
    }
    return H;
  },

  item: (g, p, t, paint) => {
    const k = columns(g, t, p.table), top = 9;
    font(g, t, 500, ITEM[0]);
    const names = wrapPx(g, p.name, k.unitX - L - PAD);
    font(g, t, 500, TEXT[0]);
    const unit = p.unit ? wrapPx(g, p.unit, k.unit - 2 * PAD + 4) : [];
    const H = top + Math.max(names.length * ITEM[1] + (p.pack ? LABEL[1] : 0), unit.length * ITEM[1]) + top;
    if (paint) {
      box(g, t, H, { top: 1 }); colLines(g, t.hair, k, H);
      font(g, t, 500, ITEM[0]); names.forEach((n, i) => say(g, n, L, top + i * ITEM[1], ITEM, t.ink));
      if (p.pack) { font(g, t, 700, LABEL[0]); say(g, p.pack, L, top + names.length * ITEM[1], LABEL, t.label); }
      font(g, t, 500, TEXT[0]); unit.forEach((u, i) => say(g, u, k.unitX + PAD, top + i * ITEM[1], ITEM, t.ink));
      font(g, t, 700, ITEM[0]); say(g, p.qty, R, top, ITEM, t.ink, 'right');
    }
    return H;
  },

  total: (g, p, t, paint) => {
    const H = 10 + ITEM[1] + (p.split ? LABEL[1] + 2 : 0) + 10;
    if (paint) {
      if (t.totalFill) { g.fillStyle = t.totalFill; g.fillRect(0, 0, WIDTH, H); }
      box(g, t, H, { bottom: 1 });
      font(g, t, 700, ITEM[0]); say(g, p.left, L, 10, ITEM, t.ink); say(g, p.right, R, 10, ITEM, t.ink, 'right');
      if (p.split) { font(g, t, 700, LABEL[0]); say(g, p.split, R, 10 + ITEM[1] + 2, LABEL, t.label, 'right'); }
    }
    return H;
  },

  notes: (g, p, t, paint) => {
    font(g, t, 500, TEXT[0]);
    const rows = p.text.flatMap(s => wrapPx(g, s, R - L)), y = PAD - 2 + LABEL[1] + 2;
    const H = y + rows.length * TEXT[1] + PAD - 2;
    if (paint) {
      box(g, t, H, { bottom: 1 }); label(g, t, 'Notes', PAD - 2);
      font(g, t, 500, TEXT[0]); rows.forEach((s, i) => say(g, s, L, y + i * TEXT[1], TEXT, t.ink));
    }
    return H;
  },

  // The image only: on paper the masthead is the receipt family's own block, and the fine print the printer's letters.
  masthead: (g, p, t, paint) => {
    font(g, t, 700, 54, true); track(g, 2);
    let px = 54; while (px > 24 && g.measureText(p.name).width > R - L) font(g, t, 700, --px, true);
    track(g, 0); font(g, t, 500, 20);
    const sub = [p.tagline, p.contact].filter(Boolean).flatMap(s => wrapPx(g, s, R - L));
    const H = 20 + px + 12 + sub.length * 28 + 18;
    if (paint) {
      g.fillStyle = t.headFill; g.fillRect(0, 0, WIDTH, H);
      font(g, t, 700, px, true); track(g, 2); say(g, p.name, WIDTH / 2 + 1, 20, [px, px], t.headInk, 'center'); track(g, 0);
      font(g, t, 500, 20); sub.forEach((s, i) => say(g, s, WIDTH / 2, 20 + px + 12 + i * 28, [20, 28], t.headMuted, 'center'));
    }
    return H;
  },

  fine: (g, p, t, paint) => {
    const S = [17, 25];
    font(g, t, 500, S[0]);
    const text = wrapPx(g, p.text, R - L), half = Math.ceil(p.list.length / 2);
    const H = 14 + LABEL[1] + 4 + (text.length + half) * S[1] + 8 + 14;
    if (paint) {
      box(g, t, H, { bottom: 1 });
      font(g, t, 700, LABEL[0]); say(g, p.title, L, 14, LABEL, t.ink);
      let y = 14 + LABEL[1] + 4;
      font(g, t, 500, S[0]); text.forEach(s => { say(g, s, L, y, S, t.label); y += S[1]; });
      y += 8;
      font(g, t, 700, S[0]); p.list.forEach((s, i) => say(g, s, i % 2 ? WIDTH / 2 : L, y + Math.floor(i / 2) * S[1], S, t.ink));
    }
    return H;
  },

  foot: (g, p, t, paint) => {
    font(g, t, 500, 17);
    if (paint) say(g, p.text, WIDTH / 2, 12, [17, 24], t.label, 'center');
    return 36;
  },
};

/** Draw (or with paint=false only measure) one part at the canvas origin. Returns its height. */
export const drawPart = (g, part, theme, paint = true) => Math.ceil(DRAW[part.part](g, part, theme, paint));
