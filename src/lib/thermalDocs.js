// The shop's documents laid out for the direct thermal route (lib/escpos.js, lib/thermalText.js).
//
// Every document but the receivables slip is a list of parts (lib/dispatchLayout.js, lib/invoiceLayout.js,
// lib/accountLayout.js) drawn in boxes (lib/boxDraw.js), each part carrying the plain printer lines that stand in
// for it. The slip is the printer's own letters on its 48-character grid. The small letter is for fine print.
//
// Pure: PrintView hands over the figures it has ALREADY worked out for the screen (previous balance,
// enriched items, pack split), so the paper cannot disagree with the preview. Nothing is computed
// here that the preview computes differently; tools/ui-preview/direct-check.mjs compares the two.
import { wrap, twoCol, padL, padR, encodeReceipt } from './thermalText';
import { dispatchParts } from './dispatchLayout';
import { invoiceParts } from './invoiceLayout';
import { estimateParts, creditParts, receiptParts, ledgerParts } from './accountLayout';
import { POLICY, ESTIMATE_NOTICE, CREDIT_NOTICE } from './returnPolicy';

export const COLS = 48;
export const SMALL_COLS = 64;

const num = (v) => Number(v) || 0;
// The printer has no middle dot; the app joins phrases with one, so they become dashes on paper.
const plain = (t) => String(t ?? '').replace(/\s*·\s*/g, ' - ');
const centre = (t, w = COLS) => { const s = String(t).slice(0, w); const l = Math.floor((w - s.length) / 2); return padR(' '.repeat(l) + s, w); };

const NAME_W = 25, QTY_W = 5, RATE_W = 8, AMT_W = 10;       // invoice, estimate, credit note
// Dispatch note: item | quantity | unit. The quantity has a column to itself, because units like
// "100ml Vial" or "1 Set" begin with a number and "1 100ml Vial" read as nonsense on paper.
const DNAME_W = 30, DQTY_W = 5, DUNIT_W = COLS - 30 - 5 - 1;

const maker = () => {
  const ops = [];
  const add = (text = '', style = {}) => { ops.push({ text, ...style }); };
  return {
    ops, add,
    rule: (ch = '-') => add(ch.repeat(COLS)),
    para: (text, style = {}, width = COLS) => wrap(text, width).forEach(l => add(l, style)),
    kv: (label, value, style = {}) => add(twoCol(label, value, COLS), style),
    small: (text, style = {}) => wrap(text, SMALL_COLS).forEach(l => add(l, { small: true, ...style })),
    segs: (segs, style = {}) => { ops.push({ segs, ...style }); },
    // The figure the reader is looking for, as a full-width black bar.
    bar: (label, value) => {
      ops.push({ block: { kind: 'bar', label, value }, fallback: [{ text: twoCol(` ${label}`, `${value} `, COLS), bold: true, h: 2, invert: true }] });
    },
  };
};

const masthead = (m, c) => {
  if (!c.showBizName) return;
  const fallback = [];
  wrap(String(c.bizName).toUpperCase(), COLS / 2).forEach(l => fallback.push({ text: l, align: 'center', bold: true, w: 2, h: 2 }));
  if (c.bizTagline) wrap(plain(c.bizTagline), COLS).forEach(l => fallback.push({ text: l, align: 'center' }));
  if (c.bizContact) wrap(plain(c.bizContact), COLS).forEach(l => fallback.push({ text: l, align: 'center' }));
  m.ops.push({ block: { kind: 'masthead', name: c.bizName, tagline: c.bizTagline || '', contact: c.bizContact || '' }, fallback });
};

// The document's title, drawn in the masthead's face between two rules. It was the printer's own
// letters reversed out of a black bar: on paper those came out cramped and streaky, and a second
// black bar straight under the masthead's fought with it.
const title = (m, c) => {
  const text = String(c.docLabel).toUpperCase();
  m.ops.push({ block: { kind: 'title', text }, fallback: [{ text: '='.repeat(COLS) }, { text: centre(text), bold: true }, { text: '='.repeat(COLS) }] });
};

const footer = (m, c) => {
  m.add('');
  m.small(`Software Generated${c.showBizName ? ` - ${c.bizName}` : ''} - ${c.today}`, { align: 'center' });
};

// Every document but the receivables slip is drawn in boxes (lib/boxDraw.js), one picture a part. Each part carries
// the plain lines that print where it cannot be drawn, in columns as before the boxes.
const NOTE_LINES = {
  title: (m, p) => { m.add('='.repeat(COLS)); m.add(centre(String(p.title).toUpperCase()), { bold: true }); m.add('='.repeat(COLS)); if (p.ref || p.date) m.kv(`No: ${p.ref || '-'}`, p.date, { bold: true }); },
  // The code to scan has no letters in its place, on purpose: a web address never prints on a document.
  deliver: (m, p) => { m.para(p.name, { bold: true }); p.details.forEach(d => m.para(d.text, { bold: !!d.bold })); },
  carrier: (m, p) => {
    m.rule(); m.add(p.label, { bold: true });
    p.rows.forEach(([l, r]) => { if (l.length + r.length < COLS) m.kv(l, r); else { m.para(l); if (r) m.add(padL(r, COLS)); } });
  },
  gap: () => {},
  head: (m) => { m.rule(); m.add(padR('Item', DNAME_W) + padL('Qty', DQTY_W) + ' Unit', { bold: true }); m.rule(); },
  item: (m, p) => {
    const name = wrap(p.name, DNAME_W), unit = p.unit.slice(0, DUNIT_W);
    m.segs([{ text: padR(name[0], DNAME_W) }, { text: padL(p.qty, DQTY_W), bold: true }, { text: unit ? ` ${unit}` : '' }]);
    name.slice(1).forEach(l => m.add(l));
    if (p.pack) m.add(padL(p.pack, COLS), { bold: true });
  },
  total: (m, p) => { m.rule(); m.kv(p.left, p.right, { bold: true }); if (p.split) m.add(padL(p.split, COLS), { bold: true }); },
  notes: (m, p) => { m.rule(); m.add('Notes', { bold: true }); p.text.forEach(t => m.para(t)); },
  party: (m, p) => { m.para(p.name, { bold: true }); if (p.by) m.add(p.by); (p.details || []).forEach(d => m.para(d.text, { bold: !!d.bold })); },
  billHead: (m) => { m.rule(); m.add(padR('Item', NAME_W) + padL('Qty', QTY_W) + padL('Rate', RATE_W) + padL('Amount', AMT_W), { bold: true }); m.rule(); },
  billItem: (m, p) => {
    const name = wrap(p.name, NAME_W);
    m.segs([{ text: padR(name[0], NAME_W) }, { text: padL(p.qty, QTY_W), bold: true }, { text: padL(p.rate, RATE_W) }, { text: padL(p.amount, AMT_W), bold: true }]);
    name.slice(1).forEach(l => m.add(l));
  },
  sum: (m, p) => m.kv(p.label, p.value, { bold: !!p.bold }),
  due: (m, p) => m.add(twoCol(` ${p.label}`, `${p.value} `, COLS), { bold: true, h: 2, invert: true }),
  amount: (m, p) => {
    m.rule(); m.add(p.label.toUpperCase(), { align: 'center', bold: true }); m.add(p.value, { align: 'center', bold: true, w: 2, h: 2 });
    p.text.forEach(t => m.para(t, { align: 'center' })); m.rule();
  },
  ledgerHead: (m, p) => { const k = grid(p.table); m.rule(); m.add(padR('Date', k.date) + padR('Particulars', k.words) + k.money('Dr', 'Cr', 'Balance'), { bold: true }); m.rule(); },
  ledgerRow: (m, p) => {
    const k = grid(p.table), words = wrap(p.desc, k.words);
    m.segs([{ text: padR(p.date, k.date) + padR(words[0], k.words) + padL(p.dr, k.dr) + padL(p.cr, k.cr) }, { text: padL(p.bal, k.bal), bold: true }]);
    words.slice(1).forEach(l => m.add(' '.repeat(k.date) + l));
  },
  // A long name wraps; the quantity, rate and amount are never the part that is cut.
  ledgerItem: (m, p) => {
    const right = `${p.rate ? `${p.qty} x ${p.rate}` : p.qty}${padL(p.amount, 11)}`, left = wrap(p.name, SMALL_COLS - right.length - 4);
    m.add(twoCol(`  ${left[0]}`, right, SMALL_COLS), { small: true });
    left.slice(1).forEach(l => m.add(`  ${l}`, { small: true }));
  },
  ledgerOpen: (m, p) => m.para(`${p.date}  ${p.desc}`, { bold: true }),
  ledgerClose: (m, p) => { const k = grid(p.table); m.add(padR(p.label, k.date + k.words) + k.money(p.dr, p.cr, p.bal), { bold: true }); },
  ledgerItemHead: () => {},
  ledgerNone: (m, p) => m.add(p.text),
  ledgerTotal: (m, p) => { const k = grid(p.table); m.rule(); m.add(padR('Totals', k.date + k.words) + k.money(p.dr, p.cr, p.bal), { bold: true }); },
};
// The statement's columns in the printer's letters: each figure column one letter wider than its longest figure, so a
// figure never touches the column before it and the particulars have the rest.
const grid = (t) => {
  const longest = (a) => Math.max(0, ...a.map(v => v.length)) + 1;
  const date = Math.max(5, longest(t.dates)), dr = Math.max(8, longest(t.drs)), cr = Math.max(8, longest(t.crs)), bal = Math.max(9, longest(t.bals));
  return { date, dr, cr, bal, words: COLS - date - dr - cr - bal, money: (d, c, b) => padL(d, dr) + padL(c, cr) + padL(b, bal) };
};
const boxed = (parts, fine) => (m, c) => {
  parts(c).forEach(note => {
    const plainLines = maker();
    NOTE_LINES[note.part](plainLines, note);
    m.ops.push({ block: { kind: 'note', note }, fallback: plainLines.ops });
  });
  if (!fine) return;
  // The fine print in the printer's small letter, which stays crisp, started level with the text in the boxes.
  const inset = (text, style) => wrap(text, SMALL_COLS - 4).forEach(l => m.add(`  ${l}`, { small: true, ...style }));
  m.add('');
  inset(fine.title, { bold: true });
  inset(fine.text);
  for (let i = 0; i < fine.list.length; i += 2) m.add(`  ${padR(fine.list[i], 32)}${fine.list[i + 1] || ''}`, { small: true });
};

const agingReport = (m, c) => {
  const d = c.data, a = c.aging || {}, rows = a.rows || [], buckets = c.agingBuckets || [];
  const money = (n) => `Rs.${Math.round(num(n)).toLocaleString('en-US')}`;
  // The title bar already says what this is; a different title (a custom report name) still prints.
  if (d.title && String(d.title).toLowerCase() !== String(c.docLabel).toLowerCase()) m.para(d.title, { bold: true, h: 2 });
  // One date line: the report's own "As at ..." already says when; a second "Generated" date only repeated it.
  m.add(d.dateFilter || `As at ${c.fmtDate(d.generatedOn) || c.today}`);
  const f = d.appliedFilters || {};
  [['Brand', f.companies || f.company], ['Client', f.customers || f.customer], ['Staff', f.salespersons || f.salesperson], ['Showing', f.scope]]
    .filter(x => x[1]).forEach(([k, v]) => m.para(`${k}: ${v}`));
  if (f.customStart) m.add(`From: ${c.fmtDate(f.customStart)} To: ${c.fmtDate(f.customEnd)}`);
  m.rule();
  buckets.forEach(b => m.kv(b.label, money(a.totals?.[b.key])));
  m.rule('=');
  // A collection list: one line a customer (name, age of the oldest unpaid bill, amount due) and one under it for
  // their last payment, the biggest debt first.
  if (!rows.length) m.add('Nothing outstanding.');
  else {
    const list = [...rows].sort((x, y) => num(y.totalOutstanding) - num(x.totalOutstanding));
    const due = (r) => Math.round(num(r.totalOutstanding)).toLocaleString('en-US');
    const numW = String(list.length).length + 2, daysW = 5, dueW = Math.max(11, ...list.map(r => due(r).length + 1));
    const nameW = COLS - numW - daysW - dueW;
    m.add(padR('#', numW) + padR('Customer', nameW) + padL('Days', daysW) + padL('Due', dueW), { bold: true });
    m.rule();
    list.forEach((r, i) => {
      const name = wrap(r.name, nameW);
      m.segs([{ text: padR(String(i + 1), numW) }, { text: padR(name[0], nameW), bold: true },
        { text: padL(String(r.oldestAgeDays), daysW) }, { text: padL(due(r), dueW), bold: true }]);
      name.slice(1).forEach(l => m.add(' '.repeat(numW) + l, { bold: true }));
      const p = r.lastPayment;
      m.add(' '.repeat(numW) + (p ? `Last paid ${c.fmtDate(p.date)}, Rs. ${Math.round(num(p.amount)).toLocaleString('en-US')}` : 'No payment yet'));
    });
  }
  m.bar(`TOTAL OUTSTANDING (${a.customerCount ?? rows.length})`, money(a.grandTotal));
};

const BUILDERS = {
  invoice: boxed(invoiceParts, POLICY), dispatch: boxed(dispatchParts, POLICY), estimate: boxed(estimateParts, ESTIMATE_NOTICE),
  creditnote: boxed(creditParts, CREDIT_NOTICE), receipt: boxed(receiptParts), ledger: boxed(ledgerParts),
};

/** Whether this document has a direct layout. Reports other than Aging are not offered on thermal. */
export const hasThermalDoc = (docType, isAging) => !!BUILDERS[docType] || (docType === 'report' && !!isAging);

/**
 * @param {object} c what PrintView already holds for the document on screen:
 *   docType, docLabel, data, items (safeItems), rows (safeRows), showBizName, bizName, bizTagline, bizContact,
 *   showPrevBal, invoiceLedger, creditLedger, getDispatchParts(item), unitLabelOf(item), isAging, aging,
 *   agingBuckets, fmtDate(str), today (already formatted)
 * @returns {object[]} lines for encodeReceipt / previewReceipt, or null when the type has no direct layout
 */
export const buildThermalDoc = (c) => {
  if (!c?.data || !hasThermalDoc(c.docType, c.isAging)) return null;
  const m = maker();
  const ctx = { items: [], rows: [], fmtDate: (s) => String(s || ''), today: '', unitLabelOf: () => '', getDispatchParts: () => ({ qty: 0, uib: 1, boxes: 0, loose: 0, bags: 0 }), invoiceLedger: { prevBalance: 0, received: 0, netBalance: 0 }, creditLedger: { prevBalance: 0, newBalance: 0 }, ...c };
  masthead(m, ctx);
  if (ctx.docType === 'report') title(m, ctx);   // a boxed document's title shares a line with its number and date
  (ctx.docType === 'report' ? agingReport : BUILDERS[ctx.docType])(m, ctx);
  footer(m, ctx);
  return m.ops;
};

// The statement's table as plain lines costs a few dozen bytes a row, drawn a few thousand.
const TABLE = new Set(['ledgerHead', 'ledgerRow', 'ledgerOpen', 'ledgerClose', 'ledgerItemHead', 'ledgerItem', 'ledgerTotal']);
export const MAX_JOB = 600000;       // a phone's job travels inside a 1 MB database record (lib/printQueue.js)
/** Encode with every box drawn; a statement too long for that keeps its boxes but prints its table in the printer's letters. */
export const encodeDoc = (ops, { drawBlock, ...opts }, max = MAX_JOB) => {
  const bytes = encodeReceipt(ops, { ...opts, drawBlock });
  if (bytes.length <= max || !ops.some(o => TABLE.has(o.block?.note?.part))) return bytes;
  return encodeReceipt(ops, { ...opts, drawBlock: (b) => (TABLE.has(b.note?.part) ? null : drawBlock(b)) });
};
