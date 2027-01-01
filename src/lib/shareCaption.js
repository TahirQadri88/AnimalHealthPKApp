// The caption that goes with a shared image or file (the share sheet's "text"; WhatsApp shows it under
// the picture).
//
// It was one run-on line per document ("Invoice #INV-1 for Name — Rs. 1 | 30-Nov-26"), with dashes,
// pipes and, on the dispatch note, an emoji. It is now laid out like the WhatsApp text message
// (PrintView's generateShareText), but short: who it is from, what it is and when, the customer, and
// the one or two figures a person looks for, the one that matters in bold. Four or five lines, no
// blank ones. The picture carries the detail; the caption says what the picture is. A first, longer
// version listed every row of the totals and the owner asked for it to be concise.
//
// Pure. PrintView hands over the figures it already worked out for the screen, so the caption cannot
// disagree with the document it is sent with.
import { dispatchMap } from './mapLink';
import { contactName } from './dispatchLayout';

const num = (v) => Number(v) || 0;
const rs = (v) => `Rs. ${num(v).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// An address as typed can hold line breaks and a pasted link; the caption wants one clean line.
const cleanAddress = (a) => String(a || '').replace(/https?:\/\/\S+/gi, '').replace(/[\r\n]+/g, ', ').replace(/\s{2,}/g, ' ').replace(/,\s*,/g, ',').replace(/[,\s]+$/, '').trim();

/**
 * @param {object} c docType, data, heading (the business or app name), fmtDate(str), showPrevBal,
 *   invoiceLedger {prevBalance, received, netBalance}, creditLedger {prevBalance, newBalance},
 *   dispatchTotals {skus, units, packs, bags, loose}, isAging, aging, fallback (the file's name)
 * @returns {string}
 */
export const buildShareCaption = (c) => {
  const d = c?.data;
  if (!d) return String(c?.fallback || '');
  const date = (v) => (c.fmtDate ? c.fmtDate(v) : String(v || ''));
  const lines = [];
  const add = (...l) => lines.push(...l.filter(Boolean));
  // "*Invoice INV-1* (30-Nov-26)": what it is and when, on one line.
  const head = (title, when) => { if (c.heading) add(`*${c.heading}*`); add(`*${title.trim()}*${when ? ` (${when})` : ''}`); };
  const who = () => add(d.customerName || 'Unknown');
  const items = d.items || [];

  if (c.docType === 'invoice') {
    const { received = 0, netBalance = 0 } = c.invoiceLedger || {};
    const total = num(d.total);
    head(`Invoice ${d.id || ''}`, date(d.date));
    who();
    // The bill, and what is owed after it when that is a different figure.
    if (c.showPrevBal || received > 0) add(`Bill: ${rs(total)}`, `*Balance due: ${rs(c.showPrevBal ? netBalance : total - received)}*`);
    else add(`*Bill: ${rs(total)}*`);

  } else if (c.docType === 'estimate') {
    const sub = items.reduce((s, i) => s + (i?.isBonus ? 0 : num(i?.price) * num(i?.quantity)), 0);
    head(`Price estimate ${d.id || ''}`, date(d.date));
    who();
    add(`*Estimated total: ${rs(sub + num(d.deliveryBilled))}*`, '_Not a final invoice. Rates can change._');

  } else if (c.docType === 'creditnote') {
    const sub = items.reduce((s, i) => s + (i?.isBonus ? 0 : num(i?.price) * num(i?.quantity)), 0);
    head(`Credit note ${d.id || ''}`, date(d.date));
    who();
    add(`*Credit: ${rs(sub)}*${d.originalInvoiceId ? ` (against ${d.originalInvoiceId})` : ''}`);
    if (c.creditLedger) add(`Balance now: ${rs(c.creditLedger.newBalance)}`);

  } else if (c.docType === 'dispatch') {
    const cd = d.customerDetails || {};
    const second = (d.deliveryAddressKey || 'address1') === 'address2';
    const rawAddr = second ? cd.address2 : cd.address1;
    // The link saved for the address, or one pasted into the address itself. Cut down to its
    // coordinates where it has them: a short link is one a rider can see is a map.
    const rawMap = (second ? cd.map2 : cd.map1) || (String(rawAddr || '').match(/https?:\/\/\S+/i) || [])[0] || '';
    const map = dispatchMap(d, c.customers) || String(rawMap).trim();
    const t = c.dispatchTotals || {};
    head(`Dispatch note ${d.id || ''}`, date(d.date));
    who();
    add([contactName(cd.contactPerson), cd.phone].filter(Boolean).join(', '), cleanAddress(rawAddr), map);
    // How it travels: the courier and its consignment number, or the rider.
    const person = d.driverName ? `${d.driverName}${d.driverPhone ? `, ${d.driverPhone}` : ''}` : '';
    if (d.transportCompany || d.biltyNumber) add(`${d.transportCompany || d.vehicle || 'Courier'}${d.biltyNumber ? `, consignment ${d.biltyNumber}` : ''}`);
    else add(`${d.vehicle || 'Delivery'}${person ? `: ${person}` : ''}`);
    if (items.length) add(`${plural(t.skus ?? items.length, 'item', 'items')}, ${plural(num(t.units), 'unit', 'units')}`);

  } else if (c.docType === 'receipt') {
    // The note is how the money came ("Meezan", "Cash"). A receipt saved without one carries the
    // ledger's own wording, which says nothing about the mode.
    const mode = d.note && !/^payment received$/i.test(String(d.note).trim()) ? ` (${String(d.note).trim()})` : '';
    head(`Payment receipt ${d.id || ''}`, date(d.date));
    who();
    add(`*Received: ${rs(d.receivedAmount)}*${mode}`, `Balance now: ${rs(d.newBalance)}`);

  } else if (c.docType === 'ledger') {
    const closing = num(d.openingBal) + num(d.totalDebit) - num(d.totalCredit);
    head('Account statement', `${date(d.dateRange?.start)} to ${date(d.dateRange?.end)}`);
    who();
    add(`*Closing balance: ${rs(closing)}*`);

  } else if (c.docType === 'report' && c.isAging) {
    const a = c.aging || {};
    head(d.title || 'Receivables aging', d.dateFilter || '');
    add(`*Outstanding: ${rs(Math.round(num(a.grandTotal)))}* (${plural(a.customerCount ?? (a.rows || []).length, 'customer', 'customers')})`);

  } else if (c.docType === 'report') {
    head(d.title || 'Analytics report', d.dateFilter || 'All time');

  } else {
    return String(c.fallback || '');
  }
  return lines.join('\n');
};
