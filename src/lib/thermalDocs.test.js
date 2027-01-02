import { describe, it, expect } from 'vitest';
import { buildThermalDoc, hasThermalDoc, encodeDoc, COLS, SMALL_COLS } from './thermalDocs';
import { previewReceipt, encodeReceipt } from './thermalText';
import { splitDispatchLine } from './packaging';

const LONG = 'MILK POWDER 20KG (26-28% Milk Fat with 34% Protein) Imported Calf Milk Replacer';
const items = [
  { name: 'Trifas Suspension 1 Litre', quantity: 2, price: 2850, unit: 'Bottle', unitsInBox: 12 },
  { name: LONG, quantity: 12, price: 2400, unit: 'Bag' },
  { name: 'Hepta Sef 1g Injection', quantity: 30, price: 0, isBonus: true, originalPrice: 150, unit: 'Vial', unitsInBox: 12 },
];
const base = {
  docLabel: 'Invoice', showBizName: true, bizName: 'Khyber Traders', bizTagline: 'Wholesale Veterinary Pharmacy · Karachi', bizContact: '0335 2999006  ·  Karachi',
  items, rows: [], showPrevBal: true, today: '30-Nov-26', fmtDate: (s) => String(s || ''),
  getDispatchParts: (it) => splitDispatchLine({ quantity: it.quantity, unitsInBox: it.unitsInBox, unit: it.unit, name: it.name }),
  unitLabelOf: (it) => it.unit || '',
};
const inv = { id: 'INV-8812', date: '03-Nov-26', customerName: 'Abdul Qadir Shan Cattle', salespersonName: 'Ghousia', vehicle: 'Rider', deliveryBilled: 400, discount: 100, total: 34800, receivedAmount: 20000, notes: 'Deliver before noon' };
const doc = (over) => buildThermalDoc({ ...base, docType: 'invoice', data: inv, invoiceLedger: { prevBalance: 75250, received: 20000, netBalance: 90050 }, ...over });
const text = (ops) => previewReceipt(ops).join('\n');
// Every line as it is sent, with the width its letter allows.
const flat = (ops) => ops.flatMap(o => (o.block ? flat(o.fallback) : [o]));
const tooWide = (ops) => flat(ops).filter(o => {
  const t = o.segs ? o.segs.map(x => x.text).join('') : o.text;
  return t.length * (o.w || 1) > (o.small ? SMALL_COLS : COLS);
});

const ALL = {
  invoice: () => doc(),
  estimate: () => doc({ docType: 'estimate', docLabel: 'Price Estimate / Quotation' }),
  creditnote: () => doc({ docType: 'creditnote', docLabel: 'Sales Return / Credit Note', data: { ...inv, id: 'CN-0042', total: 34500, originalInvoiceId: 'INV-8812', reason: 'Damaged in transit' }, creditLedger: { prevBalance: 90050, newBalance: 55550 } }),
  dispatch: () => doc({ docType: 'dispatch', docLabel: 'Dispatch Note', data: { ...inv, driverName: 'Ali Raza', driverPhone: '0345-1112222', customerDetails: { contactPerson: 'Abdul Qadir', phone: '0300-1234567', address1: 'Shop 12, Main Bazaar, Landhi Industrial Area, Karachi', map1: 'maps.example/abc' } } }),
  receipt: () => doc({ docType: 'receipt', docLabel: 'Payment Receipt', data: { id: 'REC-0101', date: '28-Oct-26', customerName: 'Abdul Qadir Shan Cattle', receivedAmount: 30000, discount: 250, totalCredit: 30250, prevBalance: 105500, newBalance: 75250, note: 'Cash' } }),
  ledger: (ledgerMode = 'detailed') => doc({ docType: 'ledger', docLabel: 'Account Statement', rows: [
    { id: 'INV-8801', date: '20-Oct-26', desc: 'Sales Invoice', ref: 'INV-8801', debit: 47000, credit: 0, balance: 105250, deliveryBilled: 400, lineItems: [{ name: LONG, qty: 12, price: 2400, subtotal: 28800 }, { name: 'Hepta Sef', qty: 3, isBonus: true }] },
    { id: 'REC-0101', date: '28-Oct-26', desc: 'Payment Received', debit: 0, credit: 30000, balance: 75250 },
  ], data: { customerName: 'Abdul Qadir Shan Cattle', phone: '0300-1234567', dateRange: { start: '01-Oct-26', end: '05-Nov-26' }, openingBal: 58250, totalDebit: 47000, totalCredit: 30000, ledgerMode } }),
  aging: () => doc({ docType: 'report', docLabel: 'Receivables Aging', isAging: true, agingBuckets: [{ key: 'b0', label: 'Current (0-30)' }, { key: 'b90', label: '90+ days' }],
    aging: { customerCount: 2, grandTotal: 125000, totals: { b0: 6500, b90: 118500 }, rows: [{ name: `${LONG} Dairy Farm`, totalOutstanding: 118500, oldestAgeDays: 182, lastPayment: { date: '12-Nov-26', amount: 20000 }, phone: '0300-1234567', buckets: { b90: 118500 } }, { name: 'Al Shaheer Poultry', totalOutstanding: 6500, oldestAgeDays: 12, buckets: { b0: 6500 } }] },
    data: { title: 'Receivables Aging', view: 'Aging', dateFilter: 'As at 05-Nov-26', generatedOn: '05-Nov-26', appliedFilters: { scope: 'All buckets' } } }),
};

describe('direct thermal documents', () => {
  Object.entries(ALL).forEach(([name, make]) => {
    it(`${name}: fits the printer's grid, says nothing broken, and encodes`, () => {
      const ops = make();
      expect(tooWide(ops)).toEqual([]);
      expect(text(ops)).not.toMatch(/undefined|NaN|\[object|null/);
      expect(text(ops)).not.toMatch(/[^\x20-\x7e\n]/);
      const bytes = encodeReceipt(ops);
      expect(bytes.length).toBeGreaterThan(200);
      expect([...bytes.slice(-4)]).toEqual([0x1d, 0x56, 0x42, 0x00]);
    });
  });

  it('invoice: the rows and figures of the screen document, in its order', () => {
    const t = text(doc());
    const order = ['Items Subtotal', 'Delivery (Rider)', 'Discount', 'Current Bill', 'Previous Balance', 'Subtotal', 'Payment Received', 'NET BALANCE', 'Bonus Savings'];
    const at = order.map(l => t.search(new RegExp(`^ ?${l.replace(/[()]/g, '\\$&')}`, 'm')));
    expect(at.every(i => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    ['Rs. 34,500', 'Rs. 400', '- Rs. 100', 'Rs. 34,800', 'Rs. 75,250', 'Rs. 110,050', '- Rs. 20,000', 'Rs. 90,050', 'Rs. 4,500'].forEach(f => expect(t).toContain(f));
    expect(t).toMatch(/^3 items\s+44 units$/m);
    expect(t).toMatch(/Hepta Sef 1g Injection\s+30\s+Free\s+-/);
    expect(t).toContain('By: Ghousia');
    // the label from Settings, when PrintView hands one over
    expect(text(doc({ salesperson: 'Ghousia Bibi' }))).toContain('By: Ghousia Bibi');
    expect(t).toContain('Deliver before noon');
  });

  it('invoice on Bill Only: no previous balance, and the bar is bill less cash', () => {
    const t = text(doc({ showPrevBal: false }));
    expect(t).not.toContain('Previous Balance');
    expect(t).toContain('Rs. 14,800');
    expect(t).not.toContain('Rs. 90,050');
  });

  it('the long product name wraps under itself and keeps its figures on the first line', () => {
    const lines = previewReceipt(doc());
    const first = lines.findIndex(l => l.startsWith('MILK POWDER 20KG'));
    expect(lines[first]).toMatch(/12\s+2,400\s+28,800$/);
    expect(lines.slice(first, first + 5).join(' ')).toContain('Calf Milk Replacer');
  });

  it('business name hidden: no masthead, and the name appears nowhere', () => {
    const ops = doc({ showBizName: false });
    expect(ops.some(o => o.block?.kind === 'masthead')).toBe(false);
    expect(text(ops)).not.toContain('Khyber');
  });

  it('the masthead and the balance are picture blocks with plain lines behind them', () => {
    const ops = doc();
    const blocks = ops.filter(o => o.block);
    const note = (part) => blocks.find(b => b.block.note?.part === part);
    expect(blocks[0].block.kind).toBe('masthead');
    expect(note('title').block.note).toMatchObject({ title: 'Invoice', ref: 'INV-8812', date: '03-Nov-26' });
    expect(note('party').block.note).toMatchObject({ name: 'Abdul Qadir Shan Cattle', by: 'By: Ghousia' });
    expect(note('party').fallback[0]).toEqual({ text: 'Abdul Qadir Shan Cattle', bold: true });
    expect(note('due').block.note).toMatchObject({ label: 'NET BALANCE', value: 'Rs. 90,050' });
    blocks.filter(b => b.block.note?.part !== 'gap').forEach(b => expect(b.fallback.length).toBeGreaterThan(0));
    // drawn when the browser can, plain letters when it cannot
    const drawn = encodeReceipt(ops, { drawBlock: () => ({ bits: new Uint8Array(72 * 8), width: 576, height: 8 }) });
    expect(drawn.join(',')).toContain([0x1d, 0x76, 0x30, 0x00, 72, 0, 8, 0].join(','));
    expect(encodeReceipt(ops, { drawBlock: () => { throw new Error('no canvas'); } }).length).toBe(encodeReceipt(ops).length);
  });

  it('dispatch: item, quantity and unit in their own columns, no prices, packs under the line, totals add up', () => {
    const ops = ALL.dispatch();
    const lines = previewReceipt(ops), t = lines.join('\n');
    expect(t).not.toMatch(/Rs\.|2,850|2,400|Amount|Rate/);
    const head = lines.find(l => l.startsWith('Item'));
    const qtyEnd = head.indexOf('Qty') + 3;                       // every quantity ends on this letter
    expect(head.slice(qtyEnd)).toBe(' Unit');
    const row = (start) => lines.find(l => l.startsWith(start));
    expect(row('Trifas').slice(0, qtyEnd)).toMatch(/ 2$/);
    expect(row('Trifas').slice(qtyEnd)).toBe(' Bottle');
    expect(row('Hepta Sef').slice(0, qtyEnd)).toMatch(/ 30$/);
    expect(row('MILK POWDER').slice(0, qtyEnd)).toMatch(/ 12$/);
    expect(t).toMatch(/2 Packs \+ 6 Loose$/m);                    // 30 vials in boxes of 12
    expect(t).toContain('Calf Milk Replacer');                    // the long name still wraps in full
    expect(t).toMatch(/^3 items\s+44 units$/m);
    expect(t).toMatch(/2 Packs\s+\+\s+12 Bags\s+\+\s+8 Loose$/m);           // 2 loose bottles + 6 loose vials
    expect(t).toMatch(/^Rider$/m);
    expect(t).toMatch(/^Ali Raza\s+0345-1112222$/m);
    expect(t).toContain('Shop 12, Main Bazaar, Landhi');
    expect(t).not.toContain('Consignment');
    // nothing in the printer's tall letters, and no web address
    expect(ops.filter(o => !o.block && (o.h === 2 || (o.segs || []).some(x => x.h === 2)))).toEqual([]);
    expect(t).not.toMatch(/maps\.|https?:|www\./i);
  });

  it('dispatch: a unit that starts with a number never runs into the quantity; no unit leaves the column empty', () => {
    const own = [
      { name: 'Enroqine Forte 50ml China', quantity: 2, unit: '50ml Vial' },
      { name: 'PestDoll S 100 with Diluent', quantity: 1, unit: '1 Set' },
      { name: 'Dalmazene 10ml', quantity: 3, unit: '' },
      { name: 'Sulpha Star', quantity: 4, unit: 'A very long unit description' },
    ];
    const lines = previewReceipt(buildThermalDoc({ ...base, docType: 'dispatch', docLabel: 'Dispatch Note', items: own, data: { ...inv } }));
    const qtyEnd = lines.find(l => l.startsWith('Item')).indexOf('Qty') + 3;
    const cut = (start) => { const l = lines.find(x => x.startsWith(start)); return [l.slice(0, qtyEnd).trimEnd().split(/\s+/).pop(), l.slice(qtyEnd)]; };
    expect(cut('Enroqine')).toEqual(['2', ' 50ml Vial']);
    expect(cut('PestDoll')).toEqual(['1', ' 1 Set']);
    expect(cut('Dalmazene')).toEqual(['3', '']);
    expect(cut('Sulpha')).toEqual(['4', ' A very long ']);          // the unit is cut, never the quantity
    lines.forEach(l => expect(l.length).toBeLessThanOrEqual(64));
  });

  it('dispatch: a saved map link becomes a code to scan, never letters; no link, no code', () => {
    const withMap = (map1) => buildThermalDoc({ ...base, docType: 'dispatch', docLabel: 'Dispatch Note', data: { ...inv, customerDetails: { address1: 'A-75 Gulistan-e-Jauhar', map1 } } });
    const ops = withMap('https://maps.google.com?q=24.9279444,67.1239722&entry=gps&lucs=,94284475,94224825&g_st=ipc');
    const scanOf = (list) => list.find(o => o.block?.note?.part === 'deliver').block.note.scan;
    expect(scanOf(ops)).toBe('https://maps.google.com/?q=24.9279444,67.1239722');
    expect(text(ops)).not.toMatch(/maps\.|https?:|94284475/i);
    ['', undefined, 'Near the big mosque'].forEach(v => expect(scanOf(withMap(v))).toBe(''));
    // the second address carries its own link
    const second = buildThermalDoc({ ...base, docType: 'dispatch', docLabel: 'Dispatch Note', data: { ...inv, deliveryAddressKey: 'address2', customerDetails: { address1: 'A', map1: 'https://a.test/?q=1.5,2.5', address2: 'B', map2: 'https://b.test/?q=3.5,4.5' } } });
    expect(scanOf(second)).toBe('https://maps.google.com/?q=3.5,4.5');
  });

  it('dispatch by courier: the consignment number and who booked it', () => {
    const d = ALL.dispatch();
    const t = text(buildThermalDoc({ ...base, docType: 'dispatch', docLabel: 'Dispatch Note', data: { ...inv, vehicle: 'Daewoo Cargo', transportCompany: 'Daewoo', biltyNumber: 'BL-99812', driverName: 'Ali' } }));
    expect(d.length).toBeGreaterThan(10);
    expect(t).toMatch(/Daewoo\s+Consignment BL-99812/);
    expect(t).toMatch(/Booked by Ali/);
  });

  const led = (rows, data = {}) => previewReceipt(buildThermalDoc({ ...base, docType: 'ledger', docLabel: 'Account Statement', rows, data: { customerName: 'A', openingBal: 0, totalDebit: 0, totalCredit: 0, ...data } }));
  // Where a column ends, from the heading line: every figure below must end on the same letter.
  const ends = (lines) => { const h = lines.find(l => l.startsWith('Date')); return ['Dr', 'Cr', 'Balance'].map(k => h.indexOf(k) + k.length); };

  it('ledger: five columns, Dr, Cr and Balance each ending under their heading', () => {
    const lines = previewReceipt(ALL.ledger('simple'));
    const [dr, cr, bal] = ends(lines);
    expect(bal).toBe(48);
    const inv = lines.find(l => l.startsWith('20-Oct'));
    const pay = lines.find(l => l.startsWith('28-Oct'));
    expect(inv.slice(0, dr)).toMatch(/Sales Invoice\s+47,000$/);
    expect(inv.slice(dr, cr).trim()).toBe('');                    // nothing in Cr for a debit
    expect(inv.slice(cr)).toMatch(/^\s+105,250$/);
    expect(pay).toMatch(/^28-Oct Payment Received\s+30,000\s+75,250$/);
    expect(pay.slice(0, dr).trim()).toBe('28-Oct Payment Received');   // nothing in Dr for a credit
    expect(pay.slice(0, cr)).toMatch(/30,000$/);
    const totals = lines.find(l => l.startsWith('Totals'));
    expect(totals.slice(0, dr)).toMatch(/47,000$/);
    expect(totals.slice(0, cr)).toMatch(/30,000$/);
    expect(totals).toMatch(/75,250$/);
    const t = lines.join('\n');
    expect(t).toContain('Rs. 75,250');
    expect(t).not.toMatch(/\d (Dr|Cr)\b/);                       // no amount carries a Dr / Cr mark: the column says it
  });

  it('ledger: simple mode has no item lines; an entry with both amounts shows both, each in its column', () => {
    const lines = led([
      { date: '01-Nov-26', desc: 'Adjustment', debit: 1200, credit: 300, balance: 900, lineItems: [{ name: 'X', qty: 1, price: 5, subtotal: 5 }] },
      { date: '02-Nov-26', desc: 'Opening note', balance: 900 },
    ], { totalDebit: 1200, totalCredit: 300 });
    expect(lines.join('\n')).not.toMatch(/1 x 5/);
    expect(lines.find(l => l.startsWith('01-Nov'))).toMatch(/^01-Nov Adjustment\s+1,200\s+300\s+900$/);
    expect(lines.find(l => l.startsWith('02-Nov'))).toMatch(/^02-Nov Opening note\s+900$/);
  });

  it('ledger: the year stays on the date when the entries span two years', () => {
    const lines = led([
      { date: '28-Dec-26', desc: 'Sales Invoice', debit: 5000, balance: 5000 },
      { date: '03-Jan-27', desc: 'Payment Received', credit: 5000, balance: 0 },
    ], { totalDebit: 5000, totalCredit: 5000 });
    expect(lines.find(l => l.startsWith('28-Dec-26 Sales'))).toMatch(/5,000\s+5,000$/);
    const pay = lines.findIndex(l => l.startsWith('03-Jan-27 Payment'));
    expect(lines[pay]).toMatch(/5,000\s+0$/);
    expect(lines[pay + 1]).toMatch(/^\s{10}Received$/);
  });

  it('ledger: long particulars wrap under themselves, and million-plus figures keep their columns apart', () => {
    const lines = led([
      { date: '01-Nov-26', desc: 'Credit Note / Sales Return - Damaged in transit', credit: 2850, balance: 1250300 },
      { date: '02-Nov-26', desc: 'Sales Invoice', debit: 9999999, balance: 11250299 },
    ], { openingBal: 1253150, totalDebit: 9999999, totalCredit: 2850 });
    const [dr, cr] = ends(lines);
    const first = lines.findIndex(l => l.startsWith('01-Nov'));
    expect(lines[first]).toMatch(/2,850 {2}1,250,300$/);
    expect(lines[first + 1]).toMatch(/^\s{7}\S/);
    const inv = lines.find(l => l.startsWith('02-Nov'));
    expect(inv.slice(0, dr)).toMatch(/ 9,999,999$/);
    expect(inv.slice(cr)).toMatch(/^ 11,250,299$/);
    lines.forEach(l => expect(l.length).toBeLessThanOrEqual(64));
  });

  it('receipt and aging carry their figures', () => {
    const r = text(ALL.receipt());
    expect(ALL.receipt().find(o => o.block?.note?.part === 'amount').block.note).toMatchObject({ value: 'Rs. 30,000', text: ['+ Round-off Discount: Rs. 250', 'Cash'] });
    // no line is printed white on black any more: on paper the printer's reversed letters were cramped and streaky
    Object.values(ALL).forEach(make => expect(flat(make()).filter(o => o.invert || (o.segs || []).some(x => x.invert)).every(o => o.h === 2)).toBe(true));
    ['Rs. 30,000', 'Rs. 105,500', '- Rs. 250', '- Rs. 30,250', 'Rs. 75,250'].forEach(f => expect(r).toContain(f));
    const a = text(ALL.aging());
    ['Rs.118,500', 'Rs.125,000', 'TOTAL OUTSTANDING (2)', 'Last paid 12-Nov-26, Rs. 20,000', 'No payment yet'].forEach(f => expect(a).toContain(f));
    expect(a.match(/Receivables Aging/gi).length).toBe(1);
  });

  it('ledger, detailed: each entry reads down as a sum on one right edge: items, total, the balance it leaves', () => {
    const lines = previewReceipt(ALL.ledger()).map(l => l.trimEnd()), t = lines.join('\n');
    expect(t).toMatch(/20-Oct Sales Invoice INV-8801\n[^]*12 x 2,400\s+28,800\n[^]*Hepta Sef\s+3\s+Free\n[^]*Bill Total \(Dr\)\s+47,000\nBalance\s+105,250\n/);
    expect(t).toMatch(/28-Oct Payment Received\nCredit \(Cr\)\s+- 30,000\nBalance\s+75,250\n/);
    lines.filter(l => /^(Bill Total|Credit \(Cr\)\s+-|Balance )/.test(l)).forEach(l => expect(l.length).toBe(48));
  });

  it('only documents the thermal roll offers have a direct layout', () => {
    expect(hasThermalDoc('invoice')).toBe(true);
    expect(hasThermalDoc('report', true)).toBe(true);
    expect(hasThermalDoc('report', false)).toBe(false);
    expect(buildThermalDoc({ ...base, docType: 'report', isAging: false, data: {} })).toBe(null);
    expect(buildThermalDoc({ ...base, docType: 'invoice', data: null })).toBe(null);
  });
});

describe('a statement too long to draw', () => {
  it('prints its table in the printer\'s letters and keeps the boxes round it; a short one is all drawn', () => {
    const asked = [], drawBlock = (b) => { asked.push(b.note?.part || b.kind); return { bits: new Uint8Array(72 * 8), width: 576, height: 8 }; };
    const ops = ALL.ledger(), all = encodeDoc(ops, { drawBlock });
    expect(asked).toContain('ledgerSum');
    const light = encodeDoc(ops, { drawBlock }, all.length - 1);
    const said = String.fromCharCode(...light);
    expect(said).toMatch(/20-Oct Sales Invoice/);
    expect(said).not.toContain('CLOSING BALANCE');                 // still a picture
    expect(String.fromCharCode(...all)).not.toContain('Sales Invoice');
  });
});

describe('the receivables slip for the 80mm roll', () => {
  const row = (name, total, days, lastPayment = null) => ({ name, phone: '0300-1234567', totalOutstanding: total, oldestAgeDays: days, lastPayment, buckets: {} });
  const slip = (rows) => previewReceipt(doc({ docType: 'report', docLabel: 'Receivables Aging', isAging: true, agingBuckets: [{ key: 'b90', label: '90+ days' }],
    aging: { rows, totals: { b90: 1 }, grandTotal: rows.reduce((s, r) => s + r.totalOutstanding, 0), customerCount: rows.length },
    data: { title: 'Receivables Aging', view: 'Aging', dateFilter: 'As at 22-Dec-26', generatedOn: '22-Dec-26', appliedFilters: { scope: 'All buckets' } } }));

  it('lists the biggest debt first, one line a customer and one for the last payment', () => {
    const lines = slip([row('Small', 500, 90), row('Big', 250000, 10, { date: '1-Dec-26', amount: 5000 }), row('Middle', 6500, 45)]);
    const big = lines.findIndex(l => /^1\s+Big\s+10\s+250,000$/.test(l));
    expect(big).toBeGreaterThan(0);
    expect(lines[big + 1]).toBe('   Last paid 1-Dec-26, Rs. 5,000');
    expect(lines[big + 2]).toMatch(/^2\s+Middle\s+45\s+6,500$/);
    expect(lines[big + 3]).toBe('   No payment yet');
    expect(lines[big + 4]).toMatch(/^3\s+Small\s+90\s+500$/);
    expect(lines.join('\n')).not.toContain('0300-1234567');   // phone numbers were not asked for
  });

  it('wraps a long name under itself and keeps the figures on the first line; nothing over 48 letters', () => {
    const lines = slip([row(`${LONG} Dairy Farm`, 12345678, 4000), ...Array.from({ length: 11 }, (_, i) => row(`C${i}`, 100 - i, 5))]);
    const i = lines.findIndex(l => l.startsWith('1 '));
    expect(lines[i]).toMatch(/\s4000\s+12,345,678$/);
    expect(lines[i + 1]).toMatch(/^\s{4}\S/);
    expect(lines.filter(l => l.length > 48 && !/SOFTWARE|Software/.test(l) && !/^[A-Z] /.test(l))).toEqual([]);
  });
});
