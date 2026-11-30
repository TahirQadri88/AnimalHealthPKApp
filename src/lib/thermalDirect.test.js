import { describe, it, expect } from 'vitest';
import { escpos, toPrinterText, packBits } from './escpos';
import { layoutReceipt, previewReceipt, encodeReceipt, wrap, twoCol, money } from './thermalText';

const MILK = 'MILK POWDER 20KG (26-28% Milk Fat with 34% Protein) Imported Calf Milk Replacer';
const model = {
  biz: { name: 'Khyber Traders', tagline: 'Wholesale Veterinary Pharmacy - Karachi', lines: ['0335 2999006'] },
  title: 'Invoice', ref: 'INV-8812', date: '03-Nov-26', by: 'Ghousia',
  customer: { name: 'Abdul Qadir Shan Cattle', lines: ['0300-1234567'] },
  items: [
    { name: 'Trifas Suspension 1 Litre', qty: 2, rate: 640, amount: 1280 },
    { name: MILK, qty: 12, rate: 2400, amount: 28800 },
    { name: 'Hepta Sef 1g Injection', qty: 3, rate: 0, amount: 0, bonus: true },
  ],
  summary: { skus: 3, units: 17 },
  totals: [
    { label: 'Items subtotal', value: 'Rs. 30,080' }, { label: 'Delivery', value: 'Rs. 400' },
    { label: 'Current bill', value: 'Rs. 30,480' }, { label: 'Previous balance', value: 'Rs. 75,250' },
    { rule: true }, { label: 'NET BALANCE', value: 'Rs. 105,730', strong: true },
  ],
  footer: ['Thank you', 'Software generated - 03-Nov-26'],
};

describe('escpos encoder, byte for byte', () => {
  it('basic commands', () => {
    expect([...escpos().init().bytes()]).toEqual([0x1b, 0x40]);
    expect([...escpos().align('center').align('right').align('left').bytes()]).toEqual([0x1b, 0x61, 1, 0x1b, 0x61, 2, 0x1b, 0x61, 0]);
    expect([...escpos().bold(true).bold(false).bytes()]).toEqual([0x1b, 0x45, 1, 0x1b, 0x45, 0]);
    expect([...escpos().size(2, 2).size(1, 2).size(1, 1).bytes()]).toEqual([0x1d, 0x21, 0x11, 0x1d, 0x21, 0x01, 0x1d, 0x21, 0x00]);
    expect([...escpos().font('B').font('A').bytes()]).toEqual([0x1b, 0x4d, 1, 0x1b, 0x4d, 0]);
    expect([...escpos().cut().bytes()]).toEqual([0x1d, 0x56, 0x42, 0x00]);
    expect([...escpos().line('Hi').bytes()]).toEqual([0x48, 0x69, 0x0a]);
  });
  it('print area: left margin and width in dots, low byte first', () => {
    expect([...escpos().area(16, 544).bytes()]).toEqual([0x1d, 0x4c, 16, 0, 0x1d, 0x57, 0x20, 0x02]);
  });
  it('only sends characters the printer has', () => {
    expect(toPrinterText('Rs. 1,280 – · “ok” اردو')).toBe('Rs. 1,280 - . "ok" ????');
    expect(toPrinterText(undefined)).toBe('');
  });
  it('a picture goes in bands, each with its own header', () => {
    const bits = new Uint8Array(2 * 5).fill(0xff);                 // 16 dots wide, 5 rows
    const b = [...escpos().raster(bits, 16, 5, 4).bytes()];
    expect(b.slice(0, 8)).toEqual([0x1d, 0x76, 0x30, 0, 2, 0, 4, 0]);
    expect(b.slice(16, 24)).toEqual([0x1d, 0x76, 0x30, 0, 2, 0, 1, 0]);
    expect(b.length).toBe(8 + 8 + 8 + 2);
  });
  it('packBits: dark pixels print, light and transparent do not, no greys', () => {
    const px = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 100, 100, 100, 255, 0, 0, 0, 0, 200, 200, 200, 255, 0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255, 0, 0, 0, 255]);
    expect([...packBits(px, 9, 1)]).toEqual([0b10100101, 0b10000000]);
  });
});

describe('receipt layout on the character grid', () => {
  for (const cols of [48, 45, 42, 32]) {
    it(`no line is wider than ${cols} characters, and nothing leaks`, () => {
      const ops = layoutReceipt(model, cols);
      ops.forEach(o => expect(o.text.length * (o.w || 1), o.text).toBeLessThanOrEqual(cols));
      const text = previewReceipt(ops).join('\n');
      expect(text).not.toMatch(/undefined|NaN|\[object/);
    });
  }
  it('figures are right-aligned in their columns and the long name wraps under itself', () => {
    const lines = previewReceipt(layoutReceipt(model, 48));
    const row = lines.find(l => l.startsWith('Trifas'));
    expect(row).toBe('Trifas Suspension 1    ' + '    2' + '      640' + '      1,280');
    expect(lines.find(l => l.startsWith('MILK POWDER'))).toMatch(/12 {4}2,400 {5}28,800$/);
    expect(lines.some(l => l.trim() === 'Imported Calf Milk' || l.includes('Replacer'))).toBe(true);
    expect(lines.find(l => l.includes('(Bonus)') || l.includes('Free'))).toBeTruthy();
  });
  it('totals sit on the right edge; the balance is bold and double height', () => {
    const ops = layoutReceipt(model, 48);
    const net = ops.find(o => o.text.startsWith('NET BALANCE'));
    expect(net).toMatchObject({ bold: true, h: 2 });
    expect(net.text.endsWith('Rs. 105,730')).toBe(true);
    expect(net.text.length).toBe(48);
  });
  it('the shop name is double size, centred, and wraps at half the line', () => {
    const ops = layoutReceipt({ ...model, biz: { name: 'A Very Long Business Name Indeed Traders' } }, 32);
    const big = ops.filter(o => o.w === 2);
    expect(big.length).toBeGreaterThan(1);
    big.forEach(o => expect(o.text.length).toBeLessThanOrEqual(16));
  });
  it('helpers', () => {
    expect(wrap('aaa bbb ccc', 7)).toEqual(['aaa bbb', 'ccc']);
    expect(wrap('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
    expect(twoCol('Left', 'Right', 12)).toBe('Left   Right');
    expect(twoCol('A very long left side', 'R', 10)).toBe('A very l R');
    expect(money(1234567.4)).toBe('1,234,567');
  });
});

describe('encodeReceipt', () => {
  it('starts with a reset, sets the measured area, and ends with a feed and a cut', () => {
    const b = [...encodeReceipt(layoutReceipt(model, 45), { leftDots: 8, widthDots: 544 })];
    expect(b.slice(0, 2)).toEqual([0x1b, 0x40]);
    expect(b.slice(2, 10)).toEqual([0x1d, 0x4c, 8, 0, 0x1d, 0x57, 0x20, 0x02]);
    expect(b.slice(-4)).toEqual([0x1d, 0x56, 0x42, 0x00]);
    expect(b.every(x => x >= 0 && x <= 255)).toBe(true);
  });
  it('sends no area command until one is measured, and no cut when asked not to', () => {
    const b = [...encodeReceipt(layoutReceipt(model, 48), { cut: false })];
    expect(b.slice(2, 5)).toEqual([0x1b, 0x4d, 0]);
    expect(b.slice(-3)).toEqual([0x0a, 0x0a, 0x0a]);
  });
});

import { rulerBits, widthLine, calibrationJob } from './thermalTest';
describe('calibration strip', () => {
  it('every width line is exactly as long as the number it ends in', () => {
    [48, 45, 42, 32].forEach(n => { expect(widthLine(n).length).toBe(n); expect(widthLine(n).endsWith(String(n))).toBe(true); });
  });
  it('the ruler spans the head: a base line edge to edge and a tick every 8 dots', () => {
    const r = rulerBits(576);
    expect(r.bits.length).toBe(72 * 64);
    expect([...r.bits.subarray(0, 72)].every(b => b === 0xff)).toBe(true);          // row 0: all 576 dots on
    const row5 = r.bits.subarray(5 * 72, 6 * 72);
    expect([...row5].every(b => b === 0b11000000)).toBe(true);                      // ticks 2 dots wide, 8 apart
  });
  it('the job resets first, sets no print area, and cuts last', () => {
    const b = [...calibrationJob()];
    expect(b.slice(0, 2)).toEqual([0x1b, 0x40]);
    expect(b.slice(-4)).toEqual([0x1d, 0x56, 0x42, 0x00]);
    const hasArea = b.some((x, i) => x === 0x1d && b[i + 1] === 0x57);
    expect(hasArea).toBe(false);
  });
});
