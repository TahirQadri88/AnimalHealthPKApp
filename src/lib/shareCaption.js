// The caption that goes with a shared image or file (the share sheet's "text"; WhatsApp shows it under
// the picture).
//
// It was one run-on line per document ("Invoice #INV-1 for Name — Rs. 1 | 30-Nov-26"), with dashes,
// pipes and, on the dispatch note, an emoji. It is now laid out like the WhatsApp text message
// (PrintView's generateShareText): who it is from, what it is, then the few figures a person looks
// for, one per line, the one that matters in bold. It stays short on purpose: the picture carries
// the detail, the caption says what the picture is.
//
// Pure. PrintView hands over the figures it already worked out for the screen, so the caption cannot
// disagree with the document it is sent with.
import { scanTarget } from './mapLink';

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
  const add = (...l) => lines.push(...l.filter(x => x !== null && x !== undefined && x !== false));
  const head = (title, when) => { if (c.heading) add(`*${c.heading}*`); add(`*${title}*`); if (when) add(when); };
  const customer = (label = 'Customer') => add('', `${label}: *${d.customerName || 'Unknown'}*`);
  const items = d.items || [];
  const itemCount = () => `Items: ${items.length} (${plural(items.reduce((s, i) => s + num(i?.quantity), 0), 'unit', 'units')})`;

  if (c.docType === 'invoice') {
    const { prevBalance = 0, received = 0, netBalance = 0 } = c.invoiceLedger || {};
    const total = num(d.total);
    head(`Invoice ${d.id || ''}`.trim(), date(d.date));
    customer();
    if (items.length) add(itemCount());
    const closes = c.showPrevBal || received > 0;          // a balance line follows, so the bill is not the last word
    add(closes ? `Bill: ${rs(total)}` : `*Bill: ${rs(total)}*`);
    if (c.showPrevBal) add(`Previous balance: ${rs(prevBalance)}`);
    if (received > 0) add(`Payment received: ${rs(received)}`);
    if (closes) add(`*Balance due: ${rs(c.showPrevBal ? netBalance : total - received)}*`);

  } else if (c.docType === 'estimate') {
    const sub = items.reduce((s, i) => s + (i?.isBonus ? 0 : num(i?.price) * num(i?.quantity)), 0);
    head(`Price estimate ${d.id || ''}`.trim(), date(d.date));
    customer('For');
    if (items.length) add(itemCount());
    add(`*Estimated total: ${rs(sub + num(d.deliveryBilled))}*`, '', '_Rates and availability can change. This is not a final invoice._');

  } else if (c.docType === 'creditnote') {
    const sub = items.reduce((s, i) => s + (i?.isBonus ? 0 : num(i?.price) * num(i?.quantity)), 0);
    head(`Credit note ${d.id || ''}`.trim(), date(d.date));
    customer();
    if (d.originalInvoiceId) add(`Original invoice: ${d.originalInvoiceId}`);
    if (d.reason) add(`Reason: ${d.reason}`);
    add(`*Total credit: ${rs(sub)}*`);
    if (c.creditLedger) add(`Balance after return: ${rs(c.creditLedger.newBalance)}`);

  } else if (c.docType === 'dispatch') {
    const cd = d.customerDetails || {};
    const second = (d.deliveryAddressKey || 'address1') === 'address2';
    const rawAddr = second ? cd.address2 : cd.address1;
    // The link saved for the address, or one pasted into the address itself. Cut down to its
    // coordinates where it has them: a short link is one a rider can see is a map.
    const rawMap = (second ? cd.map2 : cd.map1) || (String(rawAddr || '').match(/https?:\/\/\S+/i) || [])[0] || '';
    const address = cleanAddress(rawAddr), map = scanTarget(rawMap) || String(rawMap).trim();
    const t = c.dispatchTotals || {};
    head(`Dispatch note ${d.id || ''}`.trim(), date(d.date));
    customer();
    const contact = [cd.contactPerson, cd.phone].filter(Boolean).join(', ');
    if (contact) add(`Contact: ${contact}`);
    if (address) add(`Address: ${address}`);
    if (map) add(`Location: ${map}`);
    add('', `Delivery by: *${d.vehicle || 'N/A'}*`);
    if (d.transportCompany || d.biltyNumber) add(`Transport: ${d.transportCompany || '-'}`, `Consignment no.: ${d.biltyNumber || '-'}`);
    if (d.driverName) add(`${d.transportCompany ? 'Booked by' : 'Rider'}: ${d.driverName}${d.driverPhone ? `, ${d.driverPhone}` : ''}`);
    if (items.length) {
      add('', `Items: ${t.skus ?? items.length} (${plural(num(t.units), 'unit', 'units')})`);
      const packs = [num(t.packs) > 0 && plural(t.packs, 'pack', 'packs'), num(t.bags) > 0 && plural(t.bags, 'bag', 'bags'), (num(t.packs) > 0 || num(t.bags) > 0) && num(t.loose) > 0 && `${t.loose} loose`].filter(Boolean);
      if (packs.length) add(`Packing: ${packs.join(', ')}`);
    }

  } else if (c.docType === 'receipt') {
    head(`Payment receipt ${d.id || ''}`.trim(), date(d.date));
    customer('Received from');
    add(`*Amount received: ${rs(d.receivedAmount)}*`);
    // The note is how the money came ("Meezan", "Cash"). A receipt saved without one carries the
    // ledger's own wording, which says nothing about the mode.
    if (d.note && !/^payment received$/i.test(String(d.note).trim())) add(`Mode: ${d.note}`);
    if (num(d.discount) > 0) add(`Round-off discount: ${rs(d.discount)}`);
    add(`Previous balance: ${rs(d.prevBalance)}`, `*Remaining balance: ${rs(d.newBalance)}*`);

  } else if (c.docType === 'ledger') {
    const closing = num(d.openingBal) + num(d.totalDebit) - num(d.totalCredit);
    head('Account statement');
    customer();
    add(`Period: ${date(d.dateRange?.start)} to ${date(d.dateRange?.end)}`, '',
      `Opening balance: ${rs(d.openingBal)}`, `Total debits: ${rs(d.totalDebit)}`, `Total credits: ${rs(d.totalCredit)}`, `*Closing balance: ${rs(closing)}*`);

  } else if (c.docType === 'report' && c.isAging) {
    const a = c.aging || {};
    head(d.title || 'Receivables aging', d.dateFilter || '');
    add('', `Customers owing: ${a.customerCount ?? (a.rows || []).length}`, `*Total outstanding: ${rs(Math.round(num(a.grandTotal)))}*`);

  } else if (c.docType === 'report') {
    head(d.title || 'Analytics report');
    add(`Period: ${d.dateFilter || 'All time'}`);

  } else {
    return String(c.fallback || '');
  }
  // No doubled blank lines, none at either end.
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
};
