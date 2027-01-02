// Documents in boxes: one design, drawn once, for both the 80mm paper and the shared image.
// The parts come from lib/dispatchLayout.js, lib/invoiceLayout.js and lib/accountLayout.js.
//
//   drawPart(g, part, theme)   draws one part on a canvas and returns its height; with paint=false it only measures
//
// On paper every part is its own picture (lib/thermalBlocks.js), one unit per printer dot, sent one straight
// after the other so the box lines join; a long list is then many short pictures, never one huge one. The image
// (lib/docImage.js) stacks the same parts on one canvas in the brand's colours. Because both come from here,
// they cannot drift apart.
//
// The grid: every box is the full width, all text starts on L, and every figure, the code to scan and the
// phone end on R. Four type sizes, one padding, one gap.
import { qrMatrix, qrCell } from './mapLink';

export const WIDTH = 576;
const PAD = 16, GAP = 12, L = PAD, R = WIDTH - PAD;
const NAME = [38, 42], ITEM = [26, 32], TEXT = [24, 31], LABEL = [18, 26];   // [size, line height]

// ── Drawing ───────────────────────────────────────────────────────────────

// BODY is the weight of everything that is read rather than summed: names, figures, addresses, notes. The theme sets it.
const BODY = 'body';
const font = (g, t, weight, px, serif) => { g.font = `${weight === BODY ? t.body : weight} ${px}px ${serif ? t.serif : t.sans}`; };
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
  font(g, t, BODY, TEXT[0]);
  const unit = table.units.length ? Math.min(150, Math.max(84, widest(table.units, 'UNIT') + 2 * PAD)) : 0;
  const qtyX = WIDTH - qty;
  return { qtyX, unitX: qtyX - unit, unit };
};
const colLines = (g, color, k, h) => { g.fillStyle = color; if (k.unit) g.fillRect(k.unitX, 0, 1, h); g.fillRect(k.qtyX, 0, 1, h); };

// The bill's columns, each as wide as its widest figure: where the dividing lines fall and where figures end.
const BILL = [23, 29], COL = 8;
const billColumns = (g, t, table) => {
  const wide = (arr, head, weight) => {
    font(g, t, 700, LABEL[0]); const h = g.measureText(head).width;
    font(g, t, weight, BILL[0]); return Math.ceil(Math.max(h, ...arr.map(s => g.measureText(s).width)));
  };
  const amt = R - wide(table.amounts, 'AMOUNT', 700) - COL, rate = amt - wide(table.rates, 'RATE', BODY) - 2 * COL, qty = rate - wide(table.qtys, 'QTY', 700) - 2 * COL;
  return { lines: [qty, rate, amt], ends: [rate - COL, amt - COL, R] };
};

// The statement's columns: dates, particulars, Dr, Cr, balance, measured from every figure in it. The letters step down
// a size or two if that keeps "Payment Received", the commonest entry, on one line, and further only when very long
// figures would squeeze the particulars. Kept per table: it is asked for once a row.
const COMMON = 'Payment Received', WORDS_MIN = 132, kept = new WeakMap();
const ledgerColumnsAt = (g, t, table, px) => {
  const wide = (arr, head, weight) => {
    font(g, t, 700, LABEL[0]); const h = g.measureText(head).width;
    font(g, t, weight, px); return Math.ceil(Math.max(h, ...arr.map(s => g.measureText(s).width)));
  };
  const gap = px > 17 ? 7 : 5;
  const date = L + wide(table.dates, 'DATE', BODY) + gap;
  const bal = R - wide(table.bals, 'BALANCE', 700) - gap, cr = bal - wide(table.crs, 'CR', 700) - 2 * gap, dr = cr - wide(table.drs, 'DR', 700) - 2 * gap;
  const room = dr - date - 2 * gap;
  font(g, t, BODY, px);
  return { size: [px, px + 6], lines: [date, dr, cr, bal], ends: [cr - gap, bal - gap, R], words: date + gap, room, fits: room >= g.measureText(COMMON).width };
};
const ledgerColumns = (g, t, table) => {
  const seen = kept.get(table);
  if (seen?.t === t) return seen.k;
  const sizes = [21, 20, 19, 18, 17, 16, 15, 14].map(px => ledgerColumnsAt(g, t, table, px));
  const k = sizes.slice(0, 3).find(x => x.fits) || sizes.find(x => x.room >= WORDS_MIN) || sizes[sizes.length - 1];
  kept.set(table, { t, k });
  return k;
};
const uprights = (g, t, k, h) => { g.fillStyle = t.hair; k.lines.forEach(x => g.fillRect(x, 0, 1, h)); };

// The table inside a detailed statement's bill, measured from every line of every bill so they all agree.
const IN = 12, INNER = [19, 25], SMALL = [16, 22], keptInner = new WeakMap();
const innerColumns = (g, t, table) => {
  const seen = keptInner.get(table);
  if (seen?.t === t) return seen.k;
  const wide = (arr, head) => {
    font(g, t, 700, SMALL[0]); const h = g.measureText(head).width;
    font(g, t, BODY, INNER[0]); return Math.ceil(Math.max(h, ...arr.map(s => g.measureText(s).width)));
  };
  const end = WIDTH - IN, amt = end - wide(table.sums, 'Amount') - 16, rate = amt - wide(table.rates, 'Rate') - 16, qty = rate - wide(table.qtys, 'Qty') - 16;
  const k = { lines: [qty, rate, amt], ends: [rate - 8, amt - 8, end - 8] };
  keptInner.set(table, { t, k });
  return k;
};
const innerSides = (g, k, y, to) => [IN, ...k.lines, WIDTH - IN - 1].forEach(x => g.fillRect(x, y, 1, to - y));

const DRAW = {
  gap: () => GAP,

  title: (g, p, t, paint) => {
    const text = String(p.title).toUpperCase();
    font(g, t, 700, ITEM[0]); track(g, 1); const tw = g.measureText(text).width; track(g, 0);
    font(g, t, 500, TEXT[0]); const dw = g.measureText(p.date).width;
    font(g, t, 700, TEXT[0]); const rw = g.measureText(p.ref).width;
    // A long title takes the line to itself, and the number and date go under it.
    const two = (p.ref || p.date) && tw + rw + dw + 2 * PAD > R - L, y = two ? 8 + ITEM[1] : 8;
    if (paint) {
      font(g, t, 700, ITEM[0]); track(g, 1);
      say(g, text, L, 8, ITEM, t.ink); track(g, 0);
      font(g, t, 500, TEXT[0]); say(g, p.date, R, y, ITEM, t.ink, 'right');
      font(g, t, 700, TEXT[0]); if (two) say(g, p.ref, L, y, ITEM, t.ink); else say(g, p.ref, R - dw - PAD, y, ITEM, t.ink, 'right');
    }
    return two ? 48 + ITEM[1] : 48;
  },

  // Who the bill is for. Who raised it sits on the label's own line, so it costs no height.
  party: (g, p, t, paint) => {
    const nameY = PAD + LABEL[1];
    font(g, t, 700, NAME[0], true);
    const names = wrapPx(g, p.name, R - L), under = nameY + names.length * NAME[1] + 2;
    const rows = (p.details || []).flatMap(d => { font(g, t, d.bold ? 700 : BODY, TEXT[0]); return wrapPx(g, d.text, R - L).map(text => ({ text, bold: d.bold })); });
    const H = under + rows.length * TEXT[1] + (rows.length ? PAD - 4 : PAD - 6);
    if (paint) {
      box(g, t, H, { bottom: 1 }); label(g, t, p.label, PAD - 2);
      if (p.by) { font(g, t, BODY, LABEL[0] + 2); say(g, p.by, R, PAD - 2, LABEL, t.ink, 'right'); }
      font(g, t, 700, NAME[0], true); names.forEach((n, i) => say(g, n, L, nameY + i * NAME[1], NAME, t.ink));
      rows.forEach((r, i) => { font(g, t, r.bold ? 700 : BODY, TEXT[0]); say(g, r.text, L, under + i * TEXT[1], TEXT, t.ink); });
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
    const rows = p.details.flatMap(d => { font(g, t, d.bold ? 700 : BODY, TEXT[0]); return wrapPx(g, d.text, room).map(text => ({ text, bold: d.bold })); });
    const textH = rows.length * TEXT[1];
    // The code sits level with the details, its foot level with its caption.
    const bodyH = Math.max(textH + (qr ? LABEL[1] + 8 : 0), side);
    const H = bodyY + bodyH + PAD;
    if (paint) {
      if (t.card) { g.fillStyle = t.card; g.fillRect(0, 0, WIDTH, H); }
      box(g, t, H);
      label(g, t, 'Deliver to', labelY);
      font(g, t, 700, NAME[0], true); names.forEach((n, i) => say(g, n, L, nameY + i * NAME[1], NAME, t.ink));
      rows.forEach((r, i) => { font(g, t, r.bold ? 700 : BODY, TEXT[0]); say(g, r.text, L, bodyY + i * TEXT[1], TEXT, t.ink); });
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
      font(g, t, BODY, TEXT[0]);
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
        font(g, t, o.bold ? 700 : BODY, TEXT[0]); say(g, o.text, L, o.y, TEXT, t.ink);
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
    font(g, t, BODY, ITEM[0]);
    const names = wrapPx(g, p.name, k.unitX - L - PAD);
    font(g, t, BODY, TEXT[0]);
    const unit = p.unit ? wrapPx(g, p.unit, k.unit - 2 * PAD + 4) : [];
    const H = top + Math.max(names.length * ITEM[1] + (p.pack ? LABEL[1] : 0), unit.length * ITEM[1]) + top;
    if (paint) {
      box(g, t, H, { top: 1 }); colLines(g, t.hair, k, H);
      font(g, t, BODY, ITEM[0]); names.forEach((n, i) => say(g, n, L, top + i * ITEM[1], ITEM, t.ink));
      if (p.pack) { font(g, t, 700, LABEL[0]); say(g, p.pack, L, top + names.length * ITEM[1], LABEL, t.label); }
      font(g, t, BODY, TEXT[0]); unit.forEach((u, i) => say(g, u, k.unitX + PAD, top + i * ITEM[1], ITEM, t.ink));
      font(g, t, 700, ITEM[0]); say(g, p.qty, R, top, ITEM, t.ink, 'right');
    }
    return H;
  },

  // The bill's table: item, quantity, rate, amount. Rows are closer than the dispatch note's: a bill is longer.
  billHead: (g, p, t, paint) => {
    const H = 38;
    if (paint) {
      const k = billColumns(g, t, p.table);
      if (t.headFill) { g.fillStyle = t.headFill; g.fillRect(0, 0, WIDTH, H); }
      box(g, t, H); if (!t.headFill) k.lines.forEach(x => { g.fillStyle = t.hair; g.fillRect(x, 0, 1, H); });
      font(g, t, 700, LABEL[0]);
      say(g, 'ITEM', L, 7, LABEL, t.headInk);
      ['QTY', 'RATE', 'AMOUNT'].forEach((s, i) => say(g, s, k.ends[i], 7, LABEL, t.headInk, 'right'));
    }
    return H;
  },

  billItem: (g, p, t, paint) => {
    const k = billColumns(g, t, p.table), top = 7;
    font(g, t, BODY, BILL[0]);
    const names = wrapPx(g, p.name, k.lines[0] - L - COL), H = top * 2 + names.length * BILL[1];
    if (paint) {
      box(g, t, H, { top: 1 }); k.lines.forEach(x => { g.fillStyle = t.hair; g.fillRect(x, 0, 1, H); });
      font(g, t, BODY, BILL[0]); names.forEach((n, i) => say(g, n, L, top + i * BILL[1], BILL, t.ink));
      [p.qty, p.rate, p.amount].forEach((s, i) => { font(g, t, i === 1 ? BODY : 700, BILL[0]); say(g, s, k.ends[i], top, BILL, t.ink, 'right'); });
    }
    return H;
  },

  // The statement's table. A row with its items under it (the detailed mode) keeps them in the same box.
  ledgerHead: (g, p, t, paint) => {
    const H = 38;
    if (paint) {
      const k = ledgerColumns(g, t, p.table);
      if (t.headFill) { g.fillStyle = t.headFill; g.fillRect(0, 0, WIDTH, H); }
      box(g, t, H); if (!t.headFill) uprights(g, t, k, H);
      font(g, t, 700, LABEL[0]);
      say(g, 'DATE', L, 7, LABEL, t.headInk); say(g, 'PARTICULARS', k.words, 7, LABEL, t.headInk);
      ['DR', 'CR', 'BALANCE'].forEach((s, i) => say(g, s, k.ends[i], 7, LABEL, t.headInk, 'right'));
    }
    return H;
  },

  ledgerRow: (g, p, t, paint) => {
    const k = ledgerColumns(g, t, p.table), top = 6, lh = k.size[1];
    font(g, t, BODY, k.size[0]);
    const words = wrapPx(g, p.desc, k.room), H = top * 2 + words.length * lh;
    if (paint) {
      if (p.apart && t.totalFill) { g.fillStyle = t.totalFill; g.fillRect(0, 0, WIDTH, H); }
      box(g, t, H, { top: p.apart ? 2 : 1 }); uprights(g, t, k, H);
      font(g, t, BODY, k.size[0]);
      say(g, p.date, L, top, k.size, t.ink); words.forEach((s, i) => say(g, s, k.words, top + i * lh, k.size, t.ink));
      [p.dr, p.cr].forEach((s, i) => say(g, s, k.ends[i], top, k.size, t.ink, 'right'));
      font(g, t, 700, k.size[0]); say(g, p.bal, R, top, k.size, t.ink, 'right');
    }
    return H;
  },

  // The detailed statement's bill: a line saying what it is, what it was for, then its total in the statement's columns.
  ledgerOpen: (g, p, t, paint) => {
    font(g, t, 700, ITEM[0] - 5);
    const size = [ITEM[0] - 5, 27], x = L + Math.ceil(g.measureText(p.date).width) + 14, words = wrapPx(g, p.desc, R - x), H = 12 + words.length * size[1];
    if (paint) {
      if (t.totalFill) { g.fillStyle = t.totalFill; g.fillRect(0, 0, WIDTH, H); }
      box(g, t, H);
      font(g, t, 700, size[0]); say(g, p.date, L, 6, size, t.ink); words.forEach((s, i) => say(g, s, x, 6 + i * size[1], size, t.ink));
    }
    return H;
  },
  ledgerClose: (g, p, t, paint) => {
    const k = ledgerColumns(g, t, p.table), H = 12 + k.size[1];
    if (paint) {
      box(g, t, H, { top: 1 }); g.fillStyle = t.hair; k.lines.slice(1).forEach(x => g.fillRect(x, 0, 1, H));
      font(g, t, 700, k.size[0]); say(g, p.label, k.lines[1] - 10, 6, k.size, t.ink, 'right');
      [p.dr, p.cr, p.bal].forEach((s, i) => say(g, s, k.ends[i], 6, k.size, t.ink, 'right'));
    }
    return H;
  },

  // What a bill was for: a small table of its own, set in from both sides, with its own
  // headings. The statement's columns stop above it. Lined up with them, a rate read as a debit and an amount as a credit.
  ledgerItemHead: (g, p, t, paint) => {
    const k = innerColumns(g, t, p.table), H = 36, top = 8;
    if (paint) {
      box(g, t, H, { top: 0 });
      if (t.totalFill) { g.fillStyle = t.totalFill; g.fillRect(IN, top, WIDTH - 2 * IN, H - top); }
      g.fillStyle = t.hair; g.fillRect(IN, top, WIDTH - 2 * IN, 1); g.fillRect(IN, H - 1, WIDTH - 2 * IN, 1); innerSides(g, k, top, H);
      font(g, t, 700, SMALL[0]); say(g, 'Item', IN + 8, top + 2, SMALL, t.label);
      ['Qty', 'Rate', 'Amount'].forEach((s, i) => say(g, s, k.ends[i], top + 2, SMALL, t.label, 'right'));
    }
    return H;
  },
  ledgerItem: (g, p, t, paint) => {
    const k = innerColumns(g, t, p.table);
    font(g, t, BODY, INNER[0]);
    const words = wrapPx(g, p.name, k.lines[0] - IN - 16), h = 4 + words.length * INNER[1] + (p.end ? 4 : 0), H = h + (p.end ? 10 : 0);
    if (paint) {
      box(g, t, H, { top: 0 });
      g.fillStyle = t.hair; innerSides(g, k, 0, h); if (p.end) g.fillRect(IN, h - 1, WIDTH - 2 * IN, 1);
      font(g, t, BODY, INNER[0]); words.forEach((s, i) => say(g, s, IN + 8, 3 + i * INNER[1], INNER, t.ink));
      [p.qty, p.rate, p.amount].forEach((s, i) => say(g, s, k.ends[i], 3, INNER, t.ink, 'right'));
    }
    return H;
  },

  ledgerNone: (g, p, t, paint) => {
    const H = 44;
    if (paint) { box(g, t, H, { top: 1 }); font(g, t, 500, 21); say(g, p.text, L, 8, [21, 27], t.ink); }
    return H;
  },

  ledgerTotal: (g, p, t, paint) => {
    const k = ledgerColumns(g, t, p.table), H = 16 + k.size[1];
    if (paint) {
      if (t.totalFill) { g.fillStyle = t.totalFill; g.fillRect(0, 0, WIDTH, H); }
      box(g, t, H);
      font(g, t, 700, k.size[0]); say(g, 'Totals', L, 8, k.size, t.ink);
      [p.dr, p.cr, p.bal].forEach((s, i) => say(g, s, k.ends[i], 8, k.size, t.ink, 'right'));
    }
    return H;
  },

  // The amount on a receipt, large, with how it was paid under it.
  amount: (g, p, t, paint) => {
    font(g, t, BODY, TEXT[0]);
    const rows = p.text.flatMap(s => wrapPx(g, s, R - L)), y = PAD + LABEL[1] + 62, H = y + rows.length * TEXT[1] + (rows.length ? PAD : 8);
    if (paint) {
      box(g, t, H, { bottom: 1 });
      font(g, t, 700, LABEL[0]); track(g, 1.5); say(g, p.label.toUpperCase(), WIDTH / 2, PAD, LABEL, t.label, 'center'); track(g, 0);
      let px = 54; font(g, t, 700, px); while (px > 24 && g.measureText(p.value).width > R - L) font(g, t, 700, --px);
      say(g, p.value, WIDTH / 2, PAD + LABEL[1], [px, 60], t.ink, 'center');
      font(g, t, BODY, TEXT[0]); rows.forEach((s, i) => say(g, s, WIDTH / 2, y + i * TEXT[1], TEXT, t.ink, 'center'));
    }
    return H;
  },

  // One line of the sum: what it is on the left, the figure on the right line.
  sum: (g, p, t, paint) => {
    const lh = TEXT[1] + 1, top = p.first ? 8 : p.rule ? 6 : 0, H = top + lh + (p.end || p.last ? 8 : 0);
    if (paint) {
      box(g, t, H, { top: p.first ? 2 : p.rule ? 1 : 0, bottom: p.last ? 1 : 0 });
      font(g, t, p.bold ? 700 : 500, TEXT[0]);
      say(g, p.label, L, top, [TEXT[0], lh], t.ink); say(g, p.value, R, top, [TEXT[0], lh], t.ink, 'right');
    }
    return H;
  },

  // The figure the customer is looking for.
  due: (g, p, t, paint) => {
    const H = 66;
    if (paint) {
      g.fillStyle = t.barFill; g.fillRect(0, 0, WIDTH, H);
      let px = 38; font(g, t, 700, px); while (px > 22 && g.measureText(p.value).width > WIDTH * 0.56) font(g, t, 700, --px);
      const room = R - L - PAD - g.measureText(p.value).width;
      say(g, p.value, R, 0, [px, H], t.barInk, 'right');
      let lp = ITEM[0]; font(g, t, 700, lp); while (lp > 14 && g.measureText(p.label).width > room) font(g, t, 700, --lp);
      say(g, p.label, L, 0, [lp, H], t.barInk);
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
    font(g, t, BODY, TEXT[0]);
    const rows = p.text.flatMap(s => wrapPx(g, s, R - L)), y = PAD - 2 + LABEL[1] + 2;
    const H = y + rows.length * TEXT[1] + PAD - 2;
    if (paint) {
      box(g, t, H, { bottom: 1 }); label(g, t, 'Notes', PAD - 2);
      font(g, t, BODY, TEXT[0]); rows.forEach((s, i) => say(g, s, L, y + i * TEXT[1], TEXT, t.ink));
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
