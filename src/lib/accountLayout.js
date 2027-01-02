// What the estimate, credit note, receipt and account statement say, as lists of parts for lib/boxDraw.js to draw.
// Pure, like lib/invoiceLayout.js: the balances are the ones the screen has already worked out.
import { billRows, closeGroups, num, fig, rs, less } from './invoiceLayout';

const noteLines = (v) => String(v ?? '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
const withNotes = (parts, d) => { const text = noteLines(d.notes); return text.length ? [...parts, { part: 'gap' }, { part: 'notes', text }] : parts; };
const title = (c, date = c.fmtDate(c.data.date)) => ({ part: 'title', title: c.docLabel, ref: String(c.data.id || ''), date });
const who = (c) => String(c.data.customerName || 'Unknown');
// A bonus line costs nothing, so it adds nothing: the screen's own sum.
const itemsTotal = (items) => items.reduce((s, i) => s + (i?.isBonus ? 0 : num(i?.price) * num(i?.quantity)), 0);
const sums = (list) => closeGroups(list).map(s => ({ part: 'sum', ...s }));

export const estimateParts = (c) => {
  const d = c.data, sub = itemsTotal(c.items), delivery = num(d.deliveryBilled);
  return withNotes([
    title(c), { part: 'party', label: 'Estimate for', name: who(c) }, { part: 'gap' },
    ...billRows(c.items), { part: 'gap' },
    ...sums([{ label: 'Items Subtotal', value: rs(sub) }, delivery > 0 && { label: 'Delivery', value: rs(delivery) }]),
    { part: 'due', label: 'ESTIMATED TOTAL', value: rs(sub + delivery) },
  ], d);
};

export const creditParts = (c) => {
  const d = c.data, sub = itemsTotal(c.items), { prevBalance, newBalance } = c.creditLedger;
  const details = [d.originalInvoiceId && { text: `Ref Invoice: ${d.originalInvoiceId}` }, d.reason && { text: `Reason: ${d.reason}` }].filter(Boolean);
  return withNotes([
    title(c), { part: 'party', label: 'Credit to', name: who(c), details }, { part: 'gap' },
    ...billRows(c.items), { part: 'gap' },
    ...sums([{ label: 'Items Subtotal', value: rs(sub) }, { label: 'Previous Balance', value: rs(prevBalance), rule: true }, { label: 'Credit Note', value: less(sub), bold: true }]),
    { part: 'due', label: 'BALANCE AFTER RETURN', value: rs(newBalance) },
  ], d);
};

export const receiptParts = (c) => {
  const d = c.data, disc = num(d.discount);
  return [
    title(c), { part: 'party', label: 'Received from', name: who(c) }, { part: 'gap' },
    { part: 'amount', label: 'Amount received', value: rs(d.receivedAmount), text: [disc > 0 && `+ Round-off Discount: ${rs(disc)}`, ...noteLines(d.note)].filter(Boolean) },
    { part: 'gap' },
    ...sums([
      { label: 'Previous Balance', value: rs(d.prevBalance) }, { label: 'Cash / Cheque Received', value: less(d.receivedAmount) },
      disc > 0 && { label: 'Round-off Discount', value: less(disc) }, disc > 0 && { label: 'Total Credited', value: less(d.totalCredit || d.receivedAmount), bold: true },
    ]),
    { part: 'due', label: 'REMAINING BALANCE', value: rs(d.newBalance) },
  ];
};

export const closeLabel = (r) => (r.isCreditNote ? 'Return Total' : 'Bill Total');

// What a bill on the detailed statement was for, every size. A bill's discount is not on the ledger entry, but it is what
// is left between the items and the amount charged; without it the lines do not add up to the Dr beside them.
export const billLines = (r) => {
  const items = r.lineItems || [], delivery = num(r.deliveryBilled);
  const off = num(r.debit) > 0 && items.length ? items.reduce((s, li) => s + num(li.subtotal), delivery) - num(r.debit) : 0;
  return [
    ...items.map(li => ({ name: String(li.name || '-'), qty: String(li.qty || 0), rate: li.isBonus ? '' : fig(li.price), amount: li.isBonus ? 'Free' : fig(li.subtotal) })),
    ...(delivery > 0 ? [{ name: 'Delivery', qty: '', rate: '', amount: fig(delivery) }] : []),
    ...(off >= 1 ? [{ name: 'Discount', qty: '', rate: '', amount: `- ${fig(off)}` }] : []),
  ];
};

// Five columns, as on the A4 statement: Date, Particulars, Dr, Cr, Balance. The year is left off the dates when
// every entry falls in one year (the period above carries it), which lets "Payment Received" stay on one line.
export const ledgerParts = (c) => {
  const d = c.data, rows = c.rows, simple = (d.ledgerMode || 'simple') === 'simple';
  const closing = num(d.openingBal) + num(d.totalDebit) - num(d.totalCredit);
  const dates = rows.map(r => c.fmtDate(r.date));
  const oneYear = dates.every(x => /-\d\d$/.test(x)) && new Set(dates.map(x => x.slice(-2))).size === 1;
  const list = rows.map((r, i) => ({
    date: oneYear ? dates[i].replace(/-\d\d$/, '') : dates[i], desc: `${r.desc || '-'}${!simple && r.ref ? ` ${r.ref}` : ''}`,
    dr: num(r.debit) > 0 ? fig(r.debit) : '', cr: num(r.credit) > 0 ? fig(r.credit) : '', bal: fig(r.balance),
  }));
  const total = { dr: fig(d.totalDebit), cr: fig(d.totalCredit), bal: fig(closing) };
  const table = { dates: list.map(r => r.date), drs: [...list.map(r => r.dr), total.dr], crs: [...list.map(r => r.cr), total.cr], bals: [...list.map(r => r.bal), total.bal] };
  const inside = rows.map(r => (simple ? [] : billLines(r)));
  table.qtys = inside.flat().map(u => u.qty); table.rates = inside.flat().map(u => u.rate); table.sums = inside.flat().map(u => u.amount);
  return [
    { part: 'title', title: c.docLabel, ref: '', date: '' },
    { part: 'party', label: 'Account holder', name: who(c), by: c.today ? `Printed ${c.today}` : '',
      details: [d.phone && { text: String(d.phone), bold: true }, { text: `Period: ${c.fmtDate(d.dateRange?.start)} - ${c.fmtDate(d.dateRange?.end)}` }].filter(Boolean) },
    { part: 'gap' },
    ...sums([{ label: 'Opening', value: rs(d.openingBal) }, { label: 'Debit (Dr)', value: rs(d.totalDebit) }, { label: 'Credit (Cr)', value: rs(d.totalCredit) }, { label: 'Balance', value: rs(closing), bold: true, rule: true, last: true }]),
    { part: 'gap' },
    ...(simple ? [{ part: 'ledgerHead', table }, ...list.map(r => ({ part: 'ledgerRow', table, ...r }))]
      // Detailed: ONE table, the invoice's own (Item, Qty, Rate, Amount), and every figure on its one right edge. A bill reads
      // as a sum: its lines, its total, the balance it leaves. Dr, Cr and Balance columns as well made two grids on one roll.
      : [{ part: 'ledgerItemHead', table }, ...list.flatMap((r, i) => [
        { part: 'ledgerOpen', date: r.date, desc: r.desc },
        ...inside[i].map((u, k) => ({ part: 'ledgerItem', table, ...u, first: k === 0 })),
        ...[[r.dr, 'Dr'], [r.cr, 'Cr']].filter(([v]) => v).map(([v, side]) => ({ part: 'ledgerSum', rule: inside[i].length > 0, bold: true,
          label: `${inside[i].length ? closeLabel(rows[i]) : side === 'Dr' ? 'Debit' : 'Credit'} (${side})`, value: side === 'Cr' ? `- ${v}` : v })),
        { part: 'ledgerSum', label: 'Balance', value: r.bal, end: true },
      ])]),
    ...(list.length ? [] : [{ part: 'ledgerNone', text: 'No transactions in this period' }]),
    ...(simple ? [{ part: 'ledgerTotal', table, ...total }] : []),      // detailed: the same totals stand in the box above
    { part: 'due', label: 'CLOSING BALANCE', value: rs(closing) },
  ];
};
