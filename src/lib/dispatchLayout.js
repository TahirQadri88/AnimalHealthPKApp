// What a dispatch note says, as a list of parts for lib/boxDraw.js to draw: title, deliver, carrier, the
// table's rows, total, notes. Pure; the paper and the shared image are both drawn from this list.
import { dispatchMap } from './mapLink';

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
  const scan = dispatchMap(d, c.customers);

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
  // When every unit is a bag, "3 units" and "3 Bags" are one fact: say it once, as bags.
  const allBags = bags > 0 && bags === units && !packs && !loose;
  const split = !allBags && (packs > 0 || bags > 0)
    ? [packs > 0 && count(packs, 'Pack', 'Packs'), bags > 0 && count(bags, 'Bag', 'Bags'), loose > 0 && `${loose} Loose`].filter(Boolean).join('  +  ') : '';
  const table = { qtys: list.map(i => i.qty), units: list.map(i => i.unit).filter(Boolean) };

  const parts = [
    { part: 'title', title: c.docLabel, ref: String(d.id || ''), date: c.fmtDate(d.date) },
    { part: 'deliver', name: String(d.customerName || 'Unknown'), details, scan },
    { part: 'carrier', label, rows: rows.map(r => r.map(String)) },
    { part: 'gap' },
    { part: 'head', table },
    ...(list.length ? list.map(i => ({ part: 'item', table, ...i })) : [{ part: 'item', table, name: 'No items', qty: '', unit: '', pack: '' }]),
    { part: 'total', left: count(list.length, 'item', 'items'), right: allBags ? count(bags, 'Bag', 'Bags') : count(units, 'unit', 'units'), split },
  ];
  const note = lines(d.notes);
  if (note.length) parts.push({ part: 'gap' }, { part: 'notes', text: note });
  return parts;
};
