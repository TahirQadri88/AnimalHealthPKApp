// What a bill says, as a list of parts for lib/boxDraw.js to draw. Pure: the previous balance, cash received and
// net balance are the ones the screen has already worked out, and the sums are the screen's own.
const num = (v) => Number(v) || 0;
const fig = (v) => num(v).toLocaleString('en-US');
const rs = (v) => `Rs. ${fig(v)}`;
const less = (v) => `- Rs. ${fig(v)}`;
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** @param {object} c the same context buildThermalDoc is given */
export const invoiceParts = (c) => {
  const d = c.data || {}, items = c.items || [];
  const { prevBalance, received, netBalance } = c.invoiceLedger;
  const discount = num(d.discount);
  const savings = items.reduce((s, i) => s + (i?.isBonus ? num(i?.originalPrice) * num(i?.quantity) : 0), 0);
  const units = items.reduce((s, i) => s + num(i?.quantity), 0);
  const list = items.map(it => ({
    name: `${it?.name || '-'}${it?.isBonus ? ' (Bonus)' : ''}`, qty: String(it?.quantity || 0),
    rate: it?.isBonus ? 'Free' : fig(it?.price), amount: it?.isBonus ? '-' : fig(num(it?.price) * num(it?.quantity)),
  }));
  const table = { qtys: list.map(i => i.qty), rates: list.map(i => i.rate), amounts: list.map(i => i.amount) };

  const sums = [{ label: 'Items Subtotal', value: rs(num(d.total) - num(d.deliveryBilled) + discount) }];
  if (num(d.deliveryBilled) > 0) sums.push({ label: d.vehicle ? `Delivery (${d.vehicle})` : 'Delivery', value: rs(d.deliveryBilled) });
  if (discount > 0) sums.push({ label: 'Discount', value: less(discount) });
  sums.push({ label: 'Current Bill', value: rs(d.total), bold: true, rule: true });
  if (c.showPrevBal) {
    sums.push({ label: 'Previous Balance', value: rs(prevBalance), rule: true });
    sums.push({ label: 'Subtotal', value: rs(prevBalance + num(d.total)), bold: true });
  }
  if (received > 0) sums.push({ label: 'Payment Received', value: less(received), rule: !c.showPrevBal });
  sums[0].first = true;
  sums.forEach((s, i) => { if (!sums[i + 1] || sums[i + 1].rule) s.end = true; });   // the same air above a line as below it

  const parts = [
    { part: 'title', title: c.docLabel, ref: String(d.id || ''), date: c.fmtDate(d.date) },
    { part: 'party', label: 'Bill to', name: String(d.customerName || 'Unknown'), by: d.salespersonName ? `By: ${c.salesperson || d.salespersonName}` : '' },
    { part: 'gap' },
    { part: 'billHead', table },
    ...(list.length ? list : [{ name: 'No items', qty: '', rate: '', amount: '' }]).map(i => ({ part: 'billItem', table, ...i })),
    { part: 'total', left: count(list.length, 'item', 'items'), right: count(units, 'unit', 'units'), split: '' },
    { part: 'gap' },
    ...sums.map(s => ({ part: 'sum', ...s })),
    { part: 'due', label: 'NET BALANCE', value: rs(c.showPrevBal ? netBalance : num(d.total) - received) },
  ];
  if (savings > 0) parts.push({ part: 'sum', label: 'Bonus Savings', value: rs(savings), first: true, last: true });
  const note = String(d.notes ?? '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (note.length) parts.push({ part: 'gap' }, { part: 'notes', text: note });
  return parts;
};
