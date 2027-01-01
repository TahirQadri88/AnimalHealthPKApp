// One strip of paper that settles which letters a bill's table should use: the same rows printed four ways.
// Drawn letters (the boxes of lib/boxDraw.js) against the printer's own, in the same box. Settings > Sharp
// thermal printing prints it; nothing else uses it.
import { escpos } from './escpos';

const W = 576, L = 16, R = W - 16, COL = 11;
const ROWS = [
  { name: 'Trifas Suspension 1 Litre', qty: '2', rate: '2,850', amount: '5,700' },
  { name: 'MILK POWDER 20KG (26-28% Milk Fat with 34% Protein) Imported', qty: '12', rate: '24,500', amount: '294,000' },
  { name: 'Oxytetracycline 20% 100ml', qty: '100', rate: '520', amount: '52,000' },
];
const TABLE = { qtys: ROWS.map(r => r.qty), rates: ROWS.map(r => r.rate), amounts: ROWS.map(r => r.amount) };

/** A few dot rows of the box: its uprights, with a line across the top when asked. */
export const boxStrip = (rules, height, line = 0) => {
  const wb = W / 8, bits = new Uint8Array(wb * height);
  const set = (x, y) => { bits[y * wb + (x >> 3)] |= 0x80 >> (x & 7); };
  for (let y = 0; y < height; y++) {
    if (y < line) for (let x = 0; x < W; x++) set(x, y);
    rules.forEach(({ x, w }) => { for (let i = 0; i < w; i++) set(x + i, y); });
  }
  return bits;
};

/** The table in the printer's own letters: `cell` is the letter's width, 12 (normal) or 9 (small). */
export const printerTable = (job, { small = false, bold = false } = {}) => {
  const cell = small ? 9 : 12, wide = (a, head) => Math.max(head.length, ...a.map(s => s.length)) * cell;
  const amt = R - wide(TABLE.amounts, 'AMOUNT') - COL, rate = amt - wide(TABLE.rates, 'RATE') - 2 * COL, qty = rate - wide(TABLE.qtys, 'QTY') - 2 * COL;
  const sides = [{ x: 0, w: 2 }, { x: W - 2, w: 2 }], rules = [sides[0], ...[qty, rate, amt].map(x => ({ x, w: 1 })), sides[1]];
  const ends = [rate - COL, amt - COL, R], room = Math.floor((qty - L - COL) / cell);
  const wrap = (s) => s.split(' ').reduce((o, w) => { const t = o[o.length - 1]; if (t && t.length + 1 + w.length <= room) o[o.length - 1] = `${t} ${w}`; else o.push(w); return o; }, []);
  const strip = (h, line) => job.raster(boxStrip(rules, h, line), W, h);
  // Everything on a line goes left to right, each piece at its own dot.
  const line = (name, figs, heavy) => {
    const put = [...rules.map(r => ({ x: r.x, w: r.w })), { x: L, s: name, b: heavy }, ...figs.map((s, i) => ({ x: ends[i] - s.length * cell, s, b: heavy || i !== 1 }))].filter(p => p.w || p.s).sort((a, b) => a.x - b.x);
    put.forEach(p => { job.at(p.x); if (p.w) job.upright(p.w); else job.bold(!!p.b).text(p.s); });
    job.feed(1);
  };
  job.font(small ? 'B' : 'A').pitch(24);
  strip(7, 2); line('ITEM', ['QTY', 'RATE', 'AMOUNT'], true); strip(6, 0);
  ROWS.forEach(r => {
    strip(7, 1);
    wrap(r.name).forEach((n, i) => { if (i) strip(3, 0); line(n, i ? [] : [r.qty, r.rate, r.amount], bold); });
    strip(6, 0);
  });
  job.raster(boxStrip([], 2, 2), W, 2).pitch(0).bold(false).font('A');
};

/** @param {(block) => {bits, width, height}|null} drawBlock lib/thermalBlocks.js */
export const fontSampleJob = (drawBlock) => {
  const job = escpos().init().dots().align('left').bold(true).line('WHICH TABLE READS BEST?').bold(false).line('Same rows, four kinds of letter.');
  const title = (s) => job.feed(1).bold(true).line(s).bold(false);
  const drawn = (heavy) => [{ part: 'billHead' }, ...ROWS.map(r => ({ part: 'billItem', ...r })), { part: 'rule' }]
    .forEach(p => { const pic = drawBlock({ kind: 'note', heavy, note: { table: TABLE, ...p } }); if (pic) job.raster(pic.bits, pic.width, pic.height); });
  title('1. App letters (as now)'); drawn(false);
  title('2. App letters, all bold'); drawn(true);
  title('3. Printer letters, normal'); printerTable(job);
  title('4. Printer letters, small and bold'); printerTable(job, { small: true, bold: true });
  return job.feed(3).cut().bytes();
};
