import { describe, it, expect } from 'vitest';
import { contactName, dispatchParts } from './dispatchLayout';
import { invoiceParts } from './invoiceLayout';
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

  it('wrapping loses no letters, even in one word wider than the line', () => {
    const { g } = canvas(); g.font = '500 20px a';
    const word = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    const out = wrapPx(g, `to ${word} end`, 120);
    expect(out.join('').replace(/\s/g, '')).toBe(`to${word}end`);
    out.forEach(l => expect(g.measureText(l).width).toBeLessThanOrEqual(120));
  });
});
