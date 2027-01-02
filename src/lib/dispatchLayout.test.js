import { describe, it, expect } from 'vitest';
import { contactName, dispatchParts } from './dispatchLayout';
import { invoiceParts } from './invoiceLayout';
import { estimateParts, creditParts, receiptParts, ledgerParts } from './accountLayout';
import { drawPart, wrapPx, WIDTH } from './boxDraw';
import { splitDispatchLine } from './packaging';

const LONG = 'MILK POWDER 20KG (26-28% Milk Fat with 34% Protein) Imported Calf Milk Replacer';
const MAP = 'https://maps.google.com?q=24.9279444,67.1239722&entry=gps&g_st=ipc';
const items = [{ name: 'FMD Russia 25 Dose', quantity: 8, unit: '' }, { name: LONG, quantity: 120, unit: '20kg Bag' }, { name: 'Hepta Sef', quantity: 30, unit: 'A very long unit description', unitsInBox: 12, isBonus: true }];
const make = (data = {}, over = {}) => dispatchParts({
  docLabel: 'Dispatch Note', items, fmtDate: (s) => s, unitLabelOf: (i) => i.unit,
  getDispatchParts: (i) => splitDispatchLine({ quantity: i.quantity, unitsInBox: i.unitsInBox, unit: i.unit, name: i.name }),
  data: { id: 'INV-0001', date: '01-Jan-27', customerName: 'Sample Dairy c/o Test Farm', vehicle: 'Rider', driverName: 'Ali c/o Sample Rider', driverPhone: '0345-1112222', customerDetails: { contactPerson: '', phone: '0300-1234567', address1: 'Shop 12, Landhi', map1: MAP }, ...data }, ...over });
const part = (parts, name) => parts.find(p => p.part === name);

// A canvas that records what is drawn, each letter 0.6 of its size wide.
const canvas = () => {
  const drawn = [];
  const g = { font: '', textAlign: 'left', fillRect: (x, y, w, h) => drawn.push({ x, y, w, h }), fillText: (text, x, y) => { const w = g.measureText(text).width; drawn.push({ text, x: g.textAlign === 'right' ? x - w : g.textAlign === 'center' ? x - w / 2 : x, y, w, h: 0 }); } };
  g.measureText = (s) => ({ width: String(s).length * Number(g.font.match(/(\d+)px/)[1]) * 0.6 });
  return { g, drawn };
};
const THEME = { sans: 'a', serif: 'b', ink: '#000', label: '#000', edge: '#000', hair: '#000', headInk: '#000', barFill: '#000', barInk: '#fff' };

describe('the dispatch note in boxes', () => {
  it('no "N/A": a missing or meaningless contact leaves the phone alone', () => {
    ['', undefined, null, 'N/A', 'n/a', 'NA', ' N / A ', '-', '--'].forEach(v => expect(contactName(v)).toBe(''));
    ['Nadia', 'Naeem', 'N. Ahmed', 'Anna'].forEach(v => expect(contactName(v)).toBe(v));
    const all = JSON.stringify(make({ customerDetails: { contactPerson: 'N/A', phone: '0321' } }));
    expect(all).not.toMatch(/N\/A|undefined|NaN/);
  });

  it('carries everything: who, where, the code, the rider, every item and the totals', () => {
    const p = make({ notes: 'Call first\nKeep cold' });
    expect(part(p, 'title')).toMatchObject({ ref: 'INV-0001', date: '01-Jan-27' });
    expect(part(p, 'deliver')).toMatchObject({ details: [{ text: '0300-1234567', bold: true }, { text: 'Shop 12, Landhi' }], scan: 'https://maps.google.com/?q=24.9279444,67.1239722' });
    expect(part(p, 'carrier')).toMatchObject({ label: 'Rider', rows: [['Ali c/o Sample Rider', '0345-1112222']] });
    expect(p.filter(x => x.part === 'item').map(x => [x.name, x.qty, x.pack])).toEqual([['FMD Russia 25 Dose', '8', ''], [LONG, '120', ''], ['Hepta Sef (Bonus)', '30', '2 Packs + 6 Loose']]);
    expect(part(p, 'total')).toMatchObject({ left: '3 items', right: '158 units' });
    expect(part(p, 'notes').text).toEqual(['Call first', 'Keep cold']);
  });

  it('a link pasted into the address becomes the code, never letters', () => {
    const d = part(make({ customerDetails: { address1: `Shop 4\n${MAP}` } }), 'deliver');
    expect(d.details).toEqual([{ text: 'Shop 4' }]);
    expect(d.scan).toContain('24.9279444');
  });

  it('by courier, and with no carrier at all', () => {
    expect(part(make({ vehicle: 'Transport', transportCompany: 'Daewoo', biltyNumber: 'BL-9' }), 'carrier'))
      .toMatchObject({ label: 'Delivery by Transport', rows: [['Daewoo', 'Consignment BL-9'], ['Booked by Ali c/o Sample Rider', '0345-1112222']] });
    expect(part(make({ vehicle: 'Self Pickup', driverName: '', driverPhone: '' }), 'carrier')).toMatchObject({ label: 'Delivery', rows: [['Self Pickup', '']] });
  });

  it('nothing is drawn past its box, and quantities all end on one line', () => {
    const parts = make({ customerName: `${LONG} ${'X'.repeat(70)}`, driverPhone: '0345-1112222 / 0300-1234567 / 0345-7654321', notes: LONG });
    const ends = [];
    parts.forEach(p => {
      const { g, drawn } = canvas();
      const h = drawPart(g, p, THEME);
      expect(drawPart(g, p, THEME, false)).toBe(h);                     // measuring and drawing agree
      drawn.forEach(d => {
        expect(d.x, `${p.part} ${d.text || ''}`).toBeGreaterThanOrEqual(0);
        expect(d.x + d.w, `${p.part} ${d.text || ''}`).toBeLessThanOrEqual(WIDTH + 0.01);
        expect(d.y + d.h).toBeLessThanOrEqual(h + 0.01);
      });
      if (p.part === 'item') { const q = drawn.find(d => d.text === p.qty); ends.push(Math.round(q.x + q.w)); }
    });
    expect(new Set(ends).size).toBe(1);
  });

  it('the bill: a credit balance, seven-figure sums and a long name stay in their boxes and columns', () => {
    const parts = invoiceParts({ docLabel: 'Invoice', fmtDate: (s) => s, showPrevBal: true, salesperson: 'Ghousia Bibi',
      items: [{ name: LONG, quantity: 1200, price: 24500 }, { name: 'Hepta Sef', quantity: 3, price: 0, originalPrice: 150, isBonus: true }],
      invoiceLedger: { prevBalance: -30000000, received: 1000000, netBalance: -1599700 },
      data: { id: 'INV-0001', date: '01-Jan-27', customerName: LONG, salespersonName: 'x', vehicle: 'Rider', deliveryBilled: 400, discount: 100, total: 29400300, notes: LONG } });
    const ends = { qty: new Set(), rate: new Set(), amount: new Set(), value: new Set() };
    parts.forEach(p => {
      const { g, drawn } = canvas(), h = drawPart(g, p, THEME);
      expect(drawPart(g, p, THEME, false)).toBe(h);
      const texts = drawn.filter(d => d.text);
      drawn.forEach(d => { expect(d.x, `${p.part} ${d.text}`).toBeGreaterThanOrEqual(0); expect(d.x + d.w).toBeLessThanOrEqual(WIDTH + 0.01); expect(d.y + d.h).toBeLessThanOrEqual(h + 0.01); });
      // No two words on one line may touch.
      texts.forEach((a, i) => texts.slice(i + 1).filter(b => b.y === a.y).forEach(b => expect(Math.max(a.x, b.x), `${a.text} | ${b.text}`).toBeGreaterThan(Math.min(a.x + a.w, b.x + b.w))));
      Object.keys(ends).filter(k => p[k]).forEach(k => { const d = texts.find(x => x.text === p[k]); ends[k].add(Math.round(d.x + d.w)); });
    });
    Object.values(ends).forEach(s => expect(s.size).toBe(1));
    expect(parts.filter(p => p.part === 'sum').map(p => [p.label, p.value])).toEqual([
      ['Items Subtotal', 'Rs. 29,400,000'], ['Delivery (Rider)', 'Rs. 400'], ['Discount', '- Rs. 100'], ['Current Bill', 'Rs. 29,400,300'],
      ['Previous Balance', 'Rs. -30,000,000'], ['Subtotal', 'Rs. -599,700'], ['Payment Received', '- Rs. 1,000,000'], ['Bonus Savings', 'Rs. 450']]);
    expect(part(parts, 'party').by).toBe('By: Ghousia Bibi');
  });

  it('all bags: the count is said once, as bags; mixed stock still says both', () => {
    const total = (items) => part(make({}, { items }), 'total');
    expect(total([{ name: 'Megatox 25 Kg', quantity: 3, unit: 'Bag' }])).toMatchObject({ left: '1 item', right: '3 Bags', split: '' });
    expect(total([{ name: 'Megatox 25 Kg', quantity: 1, unit: 'Bag' }])).toMatchObject({ right: '1 Bag', split: '' });
    const mixed = total([{ name: 'Megatox 25 Kg', quantity: 3, unit: 'Bag' }, { name: 'Vial', quantity: 2, unit: 'Vial' }]);
    expect(mixed.right).toBe('5 units'); expect(mixed.split).toMatch(/3 Bags/);
  });

  it('the estimate, credit note, receipt and statement: nothing leaves its box, nothing touches, every figure is there', () => {
    const base = { fmtDate: (s) => s, today: '02-Jan-27', items: [{ name: LONG, quantity: 1200, price: 24500 }, { name: 'Hepta Sef', quantity: 3, price: 0, isBonus: true }], creditLedger: { prevBalance: 30000000, newBalance: 600000 } };
    const data = { id: 'CN-0042-LONG', date: '01-Jan-27', customerName: LONG, notes: LONG, deliveryBilled: 400, originalInvoiceId: 'INV-1', reason: LONG, receivedAmount: 1234567, discount: 250, totalCredit: 1234817, prevBalance: 2234817, newBalance: 1000000, note: LONG };
    const rows = (n) => [{ date: '28-Dec-26', desc: 'Sales Invoice', ref: 'INV-1', debit: n, credit: n, balance: -n, deliveryBilled: 400, lineItems: [{ name: LONG, qty: 12, price: 24500, subtotal: 294000 }, { name: 'X', qty: 1, isBonus: true }] }, { date: '03-Jan-27', desc: 'W'.repeat(40), debit: 5, balance: 1 }];
    const led = (n, over = {}) => ledgerParts({ ...base, docLabel: 'Account Statement', rows: rows(n), data: { customerName: LONG, phone: '0300', dateRange: { start: 'a', end: 'b' }, openingBal: n, totalDebit: n, totalCredit: n, ledgerMode: 'detailed', ...over } });
    const docs = {
      estimate: [estimateParts({ ...base, docLabel: 'Price Estimate / Quotation', data }), ['Rs. 29,400,000', 'Rs. 29,400,400']],
      credit: [creditParts({ ...base, docLabel: 'Sales Return / Credit Note', data }), ['- Rs. 29,400,000', 'Rs. 30,000,000', 'Rs. 600,000', 'Ref Invoice: INV-1']],
      receipt: [receiptParts({ ...base, docLabel: 'Payment Receipt', data }), ['Rs. 1,234,567', '- Rs. 1,234,817', 'Rs. 1,000,000', '- Rs. 250']],
      ledger: [led(47000), ['47,000', '-47,000', '294,000', '12', '24,500', 'Free', 'QTY', 'AMOUNT', 'Bill Total (Dr)', 'Period: a - b']],
      ledgerHuge: [led(123456789), ['123,456,789', '-123,456,789']],
      ledgerEmpty: [ledgerParts({ ...base, docLabel: 'Account Statement', rows: [], data: { customerName: 'A', dateRange: { start: 'a', end: 'b' } } }), ['No transactions in this period']],
    };
    Object.entries(docs).forEach(([name, [parts, want]]) => {
      const said = [];
      parts.forEach(p => {
        const { g, drawn } = canvas(), h = drawPart(g, p, THEME), at = `${name} ${p.part}`;
        expect(drawPart(g, p, THEME, false), at).toBe(h);
        const texts = drawn.filter(d => d.text); said.push(...texts.map(d => d.text));
        drawn.forEach(d => { expect(d.x, `${at} ${d.text}`).toBeGreaterThanOrEqual(0); expect(d.x + d.w, `${at} ${d.text}`).toBeLessThanOrEqual(WIDTH + 0.01); expect(d.y + d.h, at).toBeLessThanOrEqual(h + 0.01); });
        texts.forEach((a, i) => texts.slice(i + 1).filter(b => b.y === a.y).forEach(b => expect(Math.max(a.x, b.x), `${at}: ${a.text} | ${b.text}`).toBeGreaterThan(Math.min(a.x + a.w, b.x + b.w))));
      });
      want.forEach(w => expect(said, `${name} ${w}`).toContain(w));
      expect(JSON.stringify(parts), name).not.toMatch(/undefined|NaN/);
    });
  });

  it('the detailed statement: a bill\'s lines add up to its Dr, the discount said where there was one', () => {
    const items = [{ name: 'A', qty: 2, price: 500, subtotal: 1000 }, { name: 'B', qty: 1, isBonus: true, subtotal: 0 }];
    const lines = (row, mode = 'detailed') => ledgerParts({ docLabel: 'Account Statement', fmtDate: (s) => s, rows: [{ date: '01-Jan-27', desc: 'x', balance: 0, lineItems: items, ...row }], data: { customerName: 'A', dateRange: {}, ledgerMode: mode } })
      .filter(p => p.part === 'ledgerItem').map(p => [p.name, p.rate ? `${p.qty} x ${p.rate}` : p.qty, p.amount]);
    expect(lines({ debit: 1300, deliveryBilled: 400 })).toEqual([['A', '2 x 500', '1,000'], ['B', '1', 'Free'], ['Delivery', '', '400'], ['Discount', '', '- 100']]);
    expect(lines({ debit: 1400, deliveryBilled: 400 }).map(l => l[0])).toEqual(['A', 'B', 'Delivery']);
    expect(lines({ credit: 900 }).map(l => l[0])).toEqual(['A', 'B']);        // a return: no discount is claimed
    expect(lines({ debit: 1300 }, 'simple')).toEqual([]);
  });

  it('the detailed statement: every figure ends on the edge of its own column, however long the prices', () => {
    [[25, 9980], [250, 13500], [12, 1245000], [3, 5]].forEach(([qty, price]) => {
      const sum = qty * price;
      const parts = ledgerParts({ docLabel: 'Account Statement', fmtDate: (s) => s, rows: [{ date: '01-Jan-27', desc: 'Sales Invoice', debit: sum, balance: sum, lineItems: [{ name: LONG, qty, price, subtotal: sum }] }], data: { customerName: 'A', dateRange: {}, ledgerMode: 'detailed' } });
      expect(parts.filter(p => /^ledger(Open|Item|Sum)$/.test(p.part)).map(p => p.label || p.part)).toEqual(['ledgerOpen', 'ledgerItem', 'Bill Total (Dr)', 'Balance']);   // the total after its lines
      const ends = (p) => { const { g, drawn } = canvas(); drawPart(g, p, THEME); return drawn.filter(d => d.text).map(d => [d.text, Math.round(d.x + d.w)]); };
      const end = (list, s) => list.find(([text]) => text === s)[1], head = ends(part(parts, 'ledgerItemHead')), item = ends(part(parts, 'ledgerItem')), f = (v) => v.toLocaleString('en-US');
      expect([f(qty), f(price), f(sum)].map(s => end(item, s))).toEqual(['QTY', 'RATE', 'AMOUNT'].map(s => end(head, s)));
      parts.filter(p => p.part === 'ledgerSum').forEach(p => expect(end(ends(p), p.value)).toBe(end(head, 'AMOUNT')));
    });
  });

  it('wrapping loses no letters, even in one word wider than the line', () => {
    const { g } = canvas(); g.font = '500 20px a';
    const word = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    const out = wrapPx(g, `to ${word} end`, 120);
    expect(out.join('').replace(/\s/g, '')).toBe(`to${word}end`);
    out.forEach(l => expect(g.measureText(l).width).toBeLessThanOrEqual(120));
  });
});
