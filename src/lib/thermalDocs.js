// The shop's documents laid out for the direct thermal route (lib/escpos.js, lib/thermalText.js).
//
// One design for all of them: a masthead and one black bar for the figure that matters (both drawn
// as pictures, lib/thermalBlocks.js), a black title bar, and everything else in the printer's own
// letters on its 48-character grid. The small letter (64 to a line) carries fine print only.
//
// Pure: PrintView hands over the figures it has ALREADY worked out for the screen (previous balance,
// enriched items, pack split), so the paper cannot disagree with the preview. Nothing is computed
// here that the preview computes differently; tools/ui-preview/direct-check.mjs compares the two.
import { wrap, twoCol, padL, padR } from './thermalText';
import { scanTarget } from './mapLink';

export const COLS = 48;
export const SMALL_COLS = 64;

const num = (v) => Number(v) || 0;
const fig = (v) => num(v).toLocaleString('en-US');
const rs = (v) => `Rs. ${fig(v)}`;
const less = (v) => `- Rs. ${fig(v)}`;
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
    // The customer's name, drawn in heavy letters; the printer's own bold where it cannot be drawn.
    name: (text) => {
      const t = String(text || 'Unknown');
      ops.push({ block: { kind: 'name', text: t }, fallback: wrap(t, COLS).map(l => ({ text: l, bold: true })) });
    },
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

const meta = (m, c) => {
  const d = c.data;
  m.kv(`No: ${d.id || '-'}`, c.fmtDate(d.date), { bold: true });
  m.name(d.customerName);
  if (c.docType === 'invoice' && d.salespersonName) m.add(`By: ${c.salesperson || d.salespersonName}`);
};

const itemTable = (m, c) => {
  const items = c.items;
  m.rule();
  m.add(padR('Item', NAME_W) + padL('Qty', QTY_W) + padL('Rate', RATE_W) + padL('Amount', AMT_W), { bold: true });
  m.rule();
  if (!items.length) m.add('No items');
  items.forEach(it => {
    const bonus = !!it?.isBonus;
    const name = wrap(`${it?.name || '-'}${bonus ? ' (Bonus)' : ''}`, NAME_W);
    m.segs([
      { text: padR(name[0], NAME_W) },
      { text: padL(String(it?.quantity || 0), QTY_W), bold: true },
      { text: padL(bonus ? 'Free' : fig(it?.price), RATE_W) },
      { text: padL(bonus ? '-' : fig(num(it?.price) * num(it?.quantity)), AMT_W), bold: true },
    ]);
    name.slice(1).forEach(l => m.add(l));
  });
  m.rule();
};

const finePrint = (m, heading, text) => { m.add(''); m.add(heading, { bold: true }); m.small(text); };

const returnPolicy = (m, c) => {
  m.add('');
  m.add('"No" Return / Exchange Policy on Some Items', { bold: true });
  m.small('To ensure "Reliable, Authentic & Storage Maintained" Vet. Medical Supplies, there is a No Return / No Exchange policy for the following items:');
  m.small('1. Vaccines   2. Sprays   3. Imported Products   4. Surgical Items');
  m.small('5. Items with <6 Months Expiry   6. Damaged / Soiled Package');
  if (c.showBizName) m.small(plain(`${c.bizName}${c.bizTagline ? ` - ${c.bizTagline}` : ''}`));
};

const notes = (m, c) => { if (c.data?.notes) { m.add(''); m.add('Notes / Remarks', { bold: true }); m.para(c.data.notes); } };

const invoice = (m, c) => {
  const d = c.data, items = c.items;
  meta(m, c); itemTable(m, c);
  if (items.length) m.kv(`Total SKUs: ${items.length}`, `${items.reduce((s, i) => s + (i.quantity || 0), 0)} units`);
  const { prevBalance, received, netBalance } = c.invoiceLedger;
  const discount = num(d.discount);
  const savings = items.reduce((s, i) => s + (i?.isBonus ? num(i?.originalPrice) * num(i?.quantity) : 0), 0);
  m.kv('Items Subtotal', rs(num(d.total) - num(d.deliveryBilled) + discount));
  if (num(d.deliveryBilled) > 0) m.kv(`Delivery (${d.vehicle || ''})`, rs(d.deliveryBilled));
  if (discount > 0) m.kv('Discount', less(discount));
  m.kv('Current Bill', rs(d.total), { bold: true });
  if (c.showPrevBal) { m.kv('Previous Balance', rs(prevBalance)); m.kv('Subtotal', rs(prevBalance + num(d.total)), { bold: true }); }
  if (received > 0) m.kv('Payment Received', less(received));
  m.bar('NET BALANCE', rs(c.showPrevBal ? netBalance : num(d.total) - received));
  if (savings > 0) m.kv('Bonus Savings', rs(savings));
  notes(m, c); returnPolicy(m, c);
};

const estimate = (m, c) => {
  const d = c.data;
  meta(m, c); itemTable(m, c);
  const sub = c.items.reduce((s, i) => s + (i?.isBonus ? 0 : num(i?.price) * num(i?.quantity)), 0);
  m.kv('Items Subtotal', rs(sub));
  if (num(d.deliveryBilled) > 0) m.kv('Delivery', rs(d.deliveryBilled));
  m.bar('ESTIMATED TOTAL', rs(sub + num(d.deliveryBilled)));
  notes(m, c);
  finePrint(m, 'Important Notice - Rates & Availability', 'Rates and availability can change anytime without prior notice. This estimate is for reference purposes only and does not constitute a final invoice. Final pricing will be confirmed at the time of order.');
};

const creditnote = (m, c) => {
  const d = c.data;
  meta(m, c); itemTable(m, c);
  const sub = c.items.reduce((s, i) => s + (i?.isBonus ? 0 : num(i?.price) * num(i?.quantity)), 0);
  const { prevBalance, newBalance } = c.creditLedger;
  m.kv('Items Subtotal', rs(sub));
  m.kv('Credit Note', less(sub), { bold: true });
  m.kv('Previous Balance', rs(prevBalance));
  m.bar('BALANCE AFTER RETURN', rs(newBalance));
  if (d.originalInvoiceId) m.add(`Ref Invoice: ${d.originalInvoiceId}`);
  if (d.reason) m.para(`Reason: ${d.reason}`);
  notes(m, c);
  finePrint(m, 'Credit Note Acknowledgement', "This credit note reduces the customer's outstanding balance by the amount shown above. The returned goods have been accepted subject to inspection and verification.");
};

const dispatch = (m, c) => {
  const d = c.data, items = c.items, cd = d.customerDetails;
  meta(m, c);
  if (cd) {
    if (cd.contactPerson || cd.phone) m.para(`${cd.contactPerson || 'N/A'}${cd.phone ? ` - ${cd.phone}` : ''}`);
    const second = (d.deliveryAddressKey || 'address1') === 'address2';
    // The map link is never printed as letters: three lines nobody can type from paper, and a web
    // address on a document. It goes as a code the rider scans. It has no plain-letter fallback on
    // purpose: where the code cannot be drawn, nothing prints in its place.
    const addr = second ? cd.address2 : cd.address1;
    if (addr) m.para(addr, { bold: true });
    const scan = scanTarget(second ? cd.map2 : cd.map1);
    if (scan) m.ops.push({ block: { kind: 'qr', text: scan, caption: 'Scan for map location' }, fallback: [] });
  }
  m.rule();
  m.kv('Method', d.vehicle || 'N/A', { bold: true });
  if (d.transportCompany) {
    m.kv('Transport Co', d.transportCompany);
    if (d.biltyNumber) m.kv('Consignment No', d.biltyNumber, { bold: true });
  }
  if (d.driverName) {
    m.kv(d.transportCompany ? 'Booked By' : 'Rider / Driver', d.driverName);
    if (d.driverPhone) m.kv('Phone', d.driverPhone);
  }
  m.rule();
  m.add(padR('Item', DNAME_W) + padL('Qty', DQTY_W) + ' Unit', { bold: true });
  m.rule();
  if (!items.length) m.add('No items');
  let units = 0, packs = 0, bags = 0, loose = 0;
  items.forEach(it => {
    const p = c.getDispatchParts(it);
    units += num(it.quantity); packs += p.boxes; bags += p.bags; loose += p.loose;
    const unit = String(c.unitLabelOf(it) || '').slice(0, DUNIT_W);
    const name = wrap(`${it?.name || '-'}${it?.isBonus ? ' (Bonus)' : ''}`, DNAME_W);
    // Everything at normal height. The printer's tall letters came out thin and stretched on paper
    // and left each name sitting low beside its quantity.
    m.segs([{ text: padR(name[0], DNAME_W) }, { text: padL(String(p.qty), DQTY_W), bold: true }, { text: unit ? ` ${unit}` : '' }]);
    const rest = name.slice(1);
    const pack = p.uib > 1 && p.boxes > 0 ? `${p.boxes} ${p.boxes === 1 ? 'Pack' : 'Packs'}${p.loose > 0 ? ` + ${p.loose} Loose` : ''}` : '';
    if (pack) {
      // The pack split goes under the quantity, beside the name's next line when there is room for both.
      const left = rest[0] || '';
      if (left.length + 1 + pack.length <= COLS) { rest.shift(); m.segs([{ text: padR(left, COLS - pack.length) }, { text: pack, bold: true }]); }
      else m.add(padL(pack, COLS), { bold: true });
    }
    rest.forEach(l => m.add(l));
  });
  m.rule();
  if (items.length) {
    m.kv(`Total SKUs: ${items.length}`, `${units} units total`, { bold: true });
    if (packs > 0 || bags > 0) {
      const parts = [];
      if (packs > 0) parts.push(`${packs} ${packs === 1 ? 'Pack' : 'Packs'}`);
      if (bags > 0) parts.push(`${bags} ${bags === 1 ? 'Bag' : 'Bags'}`);
      if (loose > 0) parts.push(`${loose} Loose`);
      m.add(padL(parts.join('   '), COLS), { bold: true });
    }
  }
  notes(m, c); returnPolicy(m, c);
};

const receipt = (m, c) => {
  const d = c.data, disc = num(d.discount);
  meta(m, c);
  m.rule();
  // The amount, drawn large: the printer's doubled letters are blocky at this size.
  m.ops.push({ block: { kind: 'amount', label: 'AMOUNT RECEIVED', value: rs(d.receivedAmount) }, fallback: [
    { text: 'AMOUNT RECEIVED', align: 'center', bold: true },
    { text: rs(d.receivedAmount), align: 'center', bold: true, w: 2, h: 2 },
  ] });
  if (disc > 0) m.add(`+ Round-off Discount: ${rs(disc)}`, { align: 'center' });
  if (d.note) wrap(d.note, COLS).forEach(l => m.add(l, { align: 'center' }));
  m.rule();
  m.kv('Previous Balance', rs(d.prevBalance));
  m.kv('Cash / Cheque Received', less(d.receivedAmount));
  if (disc > 0) { m.kv('Round-off Discount', less(disc)); m.kv('Total Credited', less(d.totalCredit || d.receivedAmount), { bold: true }); }
  m.bar('REMAINING BALANCE', rs(d.newBalance));
};

// A ledger entry is one line: date, particulars, the amount marked Dr or Cr, the running balance.
// A ledger entry sits in five columns, as on the A4 statement: Date, Particulars, Dr, Cr, Balance.
// 48 letters are tight for that, so two things flex:
//  - the year is left off the date when every entry falls in the same year (the Period line above
//    carries it), which lets "Payment Received", the commonest entry, stay on one line;
//  - the money columns are 8, 8 and 9 wide, and grow with the longest figure in them.
const ledgerCols = (rows, d, closing, fmtDate) => {
  const dates = rows.map(r => fmtDate(r.date));
  const years = new Set(dates.map(x => (x.match(/-(\d\d)$/) || [])[1]).filter(Boolean));
  const shortDate = rows.length > 0 && years.size === 1 && dates.every(x => /-\d\d$/.test(x));
  // Each money column is one letter wider than its longest figure, so a figure never touches the
  // column before it and the particulars can use their whole width.
  const longest = (vals) => Math.max(0, ...vals.map(v => fig(v).length));
  const dr = Math.max(8, longest([d.totalDebit, d.totalCredit, ...rows.flatMap(r => [r.debit, r.credit])]) + 1);
  const bal = Math.max(9, longest([closing, ...rows.map(r => r.balance)]) + 1);
  const date = shortDate ? 7 : 10;
  return { date, dr, bal, part: COLS - date - dr * 2 - bal, when: (x) => (shortDate ? fmtDate(x).replace(/-\d\d$/, '') : fmtDate(x)) };
};
const ledger = (m, c) => {
  const d = c.data, rows = c.rows;
  const simple = (d.ledgerMode || 'simple') === 'simple';
  const closing = num(d.openingBal) + num(d.totalDebit) - num(d.totalCredit);
  m.kv('Account Holder', c.today ? `Printed ${c.today}` : '');
  m.name(d.customerName);
  if (d.phone) m.add(String(d.phone));
  m.add(`Period: ${c.fmtDate(d.dateRange?.start)} - ${c.fmtDate(d.dateRange?.end)}`);
  m.rule();
  m.kv('Opening', rs(d.openingBal));
  m.kv('Debit (Dr)', rs(d.totalDebit));
  m.kv('Credit (Cr)', rs(d.totalCredit));
  m.kv('Balance', rs(closing), { bold: true });
  const L = ledgerCols(rows, d, closing, c.fmtDate);
  const money = (dr, cr, bal) => padL(dr, L.dr) + padL(cr, L.dr) + padL(bal, L.bal);
  m.rule();
  m.add(padR('Date', L.date) + padR('Particulars', L.part) + money('Dr', 'Cr', 'Balance'), { bold: true });
  m.rule();
  if (!rows.length) m.add('No transactions in this period');
  rows.forEach(r => {
    const desc = wrap(`${r.desc || '-'}${!simple && r.ref ? ` ${r.ref}` : ''}`, L.part);
    desc.forEach((line, i) => {
      if (i > 0) { m.add(' '.repeat(L.date) + line); return; }
      m.segs([
        { text: padR(L.when(r.date), L.date) + padR(line, L.part) + padL(num(r.debit) > 0 ? fig(r.debit) : '', L.dr) + padL(num(r.credit) > 0 ? fig(r.credit) : '', L.dr) },
        { text: padL(fig(r.balance), L.bal), bold: true },
      ]);
    });
    if (!simple) {
      (r.lineItems || []).forEach(li => {
        // A long name wraps; the quantity, rate and subtotal are never the part that is cut.
        const right = li.isBonus ? 'FREE' : `Rs.${fig(li.subtotal)}`;
        const left = wrap(`${li.isBonus ? '+' : '*'} ${li.name} x${li.qty}${li.isBonus ? '' : ` @ Rs.${fig(li.price)}`}`, SMALL_COLS - right.length - 4);
        left.slice(0, -1).forEach(l => m.add(`  ${l}`, { small: true }));
        m.add(twoCol(`  ${left[left.length - 1]}`, right, SMALL_COLS), { small: true });
      });
      if (num(r.deliveryBilled) > 0) m.add(twoCol('  + Delivery', `Rs.${fig(r.deliveryBilled)}`, SMALL_COLS), { small: true });
    }
  });
  m.rule();
  m.add(padR('Totals', L.date + L.part) + money(fig(d.totalDebit), fig(d.totalCredit), fig(closing)), { bold: true });
  m.bar('CLOSING BALANCE', rs(closing));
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

const BUILDERS = { invoice, estimate, creditnote, dispatch, receipt, ledger };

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
  masthead(m, ctx); title(m, ctx);
  (ctx.docType === 'report' ? agingReport : BUILDERS[ctx.docType])(m, ctx);
  footer(m, ctx);
  return m.ops;
};
