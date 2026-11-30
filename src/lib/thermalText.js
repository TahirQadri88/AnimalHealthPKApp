// A receipt laid out on the printer's character grid, for printing in the printer's own letters.
//
// The printer's normal letter is 12 dots wide, so a line holds a fixed number of characters (48 on
// a full 72mm head; fewer if the head's real reach is less, which the calibration strip measures).
// Everything is therefore plain text arithmetic: pad, wrap, right-align. `layoutReceipt` turns a
// plain receipt model into a list of lines with their style; `encodeReceipt` turns those into
// printer bytes; `previewReceipt` renders the same lines as text, for tests and for looking at a
// layout without paper.
import { escpos, toPrinterText } from './escpos';

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
export const money = (v) => Math.round(num(v)).toLocaleString('en-US');
export const padR = (s, w) => (s.length >= w ? s.slice(0, w) : s + ' '.repeat(w - s.length));
export const padL = (s, w) => (s.length >= w ? s.slice(-w) : ' '.repeat(w - s.length) + s);

/** Break text into lines of at most `width` characters, on spaces where it can. */
export const wrap = (text, width) => {
  const words = toPrinterText(text).trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (let w of words) {
    while (w.length > width) {                       // a single word longer than the line is cut hard
      if (cur) { lines.push(cur); cur = ''; }
      lines.push(w.slice(0, width)); w = w.slice(width);
    }
    if (!cur) cur = w;
    else if (cur.length + 1 + w.length <= width) cur += ' ' + w;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
};

/** "left ........ right" on one line; the left side is cut if the two cannot both fit. */
export const twoCol = (left, right, cols) => {
  const r = toPrinterText(right), l = toPrinterText(left);
  const room = Math.max(0, cols - r.length - 1);
  return padR(l.length > room ? l.slice(0, room) : l, cols - r.length) + r;
};

// Item columns: name | qty | rate | amount. The three figure columns are fixed; the name takes the rest.
const QTY_W = 5, RATE_W = 9, AMT_W = 11;
const itemLines = (item, cols) => {
  const nameW = cols - QTY_W - RATE_W - AMT_W;
  const name = wrap(item.name + (item.bonus ? ' (Bonus)' : ''), nameW);
  const first = padR(name[0], nameW) + padL(String(item.qty ?? ''), QTY_W)
    + padL(item.bonus ? 'Free' : money(item.rate), RATE_W) + padL(item.bonus ? '-' : money(item.amount), AMT_W);
  return [first, ...name.slice(1).map(n => padR(n, cols))];
};

/**
 * @param {object} m receipt model:
 *   { biz: {name, tagline, lines[]}, title, ref, date, by, customer: {name, lines[]},
 *     items: [{name, qty, rate, amount, bonus}], summary: {skus, units},
 *     totals: [{label, value, strong}], notes: [], footer: [] }
 * @param {number} cols characters per line in the normal letter
 * @returns {{text: string, align?: string, bold?: boolean, w?: number, h?: number, invert?: boolean}[]}
 */
export const layoutReceipt = (m, cols = 48) => {
  const ops = [];
  const add = (text, style = {}) => ops.push({ text, ...style });
  const rule = (ch = '-') => add(ch.repeat(cols));
  const centred = (text, style = {}, width = cols) => wrap(text, width).forEach(l => add(l, { align: 'center', ...style }));

  // Masthead: the shop's name in double-size letters, so half as many fit on a line.
  if (m.biz?.name) centred(String(m.biz.name).toUpperCase(), { bold: true, w: 2, h: 2 }, Math.floor(cols / 2));
  if (m.biz?.tagline) centred(m.biz.tagline, {});
  (m.biz?.lines || []).filter(Boolean).forEach(l => centred(l));
  if (m.title) { add(''); add(padR(' '.repeat(Math.max(0, Math.floor((cols - m.title.length) / 2))) + m.title.toUpperCase(), cols), { bold: true, invert: true }); }
  add('');

  // Who and what.
  if (m.ref || m.date) add(twoCol(m.ref ? `No: ${m.ref}` : '', m.date || '', cols), { bold: true });
  if (m.customer?.name) wrap(`To: ${m.customer.name}`, cols).forEach(l => add(l, { bold: true }));
  (m.customer?.lines || []).filter(Boolean).forEach(l => wrap(l, cols).forEach(x => add(x)));
  if (m.by) add(`By: ${m.by}`);

  // Items.
  if (m.items?.length) {
    const nameW = cols - QTY_W - RATE_W - AMT_W;
    rule();
    add(padR('Item', nameW) + padL('Qty', QTY_W) + padL('Rate', RATE_W) + padL('Amount', AMT_W), { bold: true });
    rule();
    m.items.forEach(it => itemLines(it, cols).forEach(l => add(l)));
    rule();
    if (m.summary) add(twoCol(`Items: ${m.summary.skus}`, `Units: ${m.summary.units}`, cols));
  }

  // Totals; the strong one (the balance) in double-height letters.
  (m.totals || []).forEach(t => {
    if (t.rule) { rule(); return; }
    add(twoCol(t.label, t.value, cols), t.strong ? { bold: true, h: 2 } : {});
  });

  (m.notes || []).filter(Boolean).forEach((n, i) => { if (i === 0) rule(); wrap(n, cols).forEach(l => add(l)); });
  if (m.footer?.length) { rule(); m.footer.filter(Boolean).forEach(f => centred(f)); }
  return ops;
};

// A line is one of:
//   { text, align, bold, w, h, invert, small }   one style for the whole line
//   { segs: [{ text, bold, h, invert }], small }  several styles on one line (a bold figure after a plain name)
//   { block: {...}, fallback: [lines] }           a designed block the browser draws as a picture;
//                                                 where it cannot be drawn, the fallback lines print instead
// `small` is the printer's small letter (9 dots wide, 64 to a line): fine print only.
const lineText = (o) => toPrinterText(o.segs ? o.segs.map(x => x.text).join('') : o.text);

/** The same lines as plain text (double-width lines shown spaced out), for tests and previews. */
export const previewReceipt = (ops) => ops.flatMap(o => {
  if (o.block) return previewReceipt(o.fallback || []);
  const t = lineText(o);
  return [(o.w || 1) > 1 ? t.split('').join(' ') : t];
});

/**
 * Lines to printer bytes.
 * @param {{leftDots?: number, widthDots?: number, cut?: boolean, drawBlock?: Function}} cfg the printable
 *   area in dots, when calibrated; drawBlock(block) returns { bits, width, height } or null
 */
export const encodeReceipt = (ops, { leftDots = 0, widthDots = 0, cut = true, drawBlock = null } = {}) => {
  const job = escpos().init();
  if (widthDots > 0) job.area(leftDots, widthDots);
  job.font('A');
  const put = (o) => {
    if (o.block) {
      let pic = null;
      try { pic = drawBlock ? drawBlock(o.block) : null; } catch { pic = null; }
      if (!pic) { (o.fallback || []).forEach(put); return; }
      job.align('left').bold(false).size(1, 1).invert(false).raster(pic.bits, pic.width, pic.height);
      return;
    }
    job.font(o.small ? 'B' : 'A').align(o.align || 'left');
    if (o.segs) {
      o.segs.forEach(x => job.bold(!!x.bold).size(1, x.h || 1).invert(!!x.invert).text(x.text));
      job.feed(1);
    } else {
      job.bold(!!o.bold).size(o.w || 1, o.h || 1).invert(!!o.invert).line(o.text);
    }
  };
  ops.forEach(put);
  job.font('A').align('left').bold(false).size(1, 1).invert(false).feed(3);
  if (cut) job.cut();
  return job.bytes();
};
