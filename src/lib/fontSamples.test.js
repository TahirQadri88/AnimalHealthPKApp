import { describe, it, expect } from 'vitest';
import { escpos } from './escpos';
import { boxStrip, printerTable, fontSampleJob } from './fontSamples';

// Reads a job back as lines of pieces, each at its dot.
const read = (bytes) => {
  const lines = [[]]; let x = 0, cell = 12, i = 0, piece = null;
  const two = (k) => bytes[k] + 256 * bytes[k + 1];
  while (i < bytes.length) {
    const b = bytes[i], n = bytes[i + 1];
    if (b === 0x0a) { lines.push([]); x = 0; piece = null; i++; }
    else if (b === 0x1b && n === 0x24) { x = two(i + 2); piece = null; i += 4; }
    else if (b === 0x1b && n === 0x2a) { const w = two(i + 3); lines.at(-1).push({ x, end: x + w, bar: true }); x += w; i += 5 + w * 3; }
    else if (b === 0x1b && n === 0x4d) { cell = bytes[i + 2] ? 9 : 12; i += 3; }
    else if (b === 0x1b && n === 0x32) i += 2;
    else if (b === 0x1b) i += 3;
    else if (b === 0x1d && n === 0x76) i += 8 + two(i + 4) * two(i + 6);
    else if (b >= 0x20 && b < 0x7f) { if (!piece) { piece = { x, text: '', end: x }; lines.at(-1).push(piece); } piece.text += String.fromCharCode(b); x += cell; piece.end = x; i++; }
    else throw new Error(`byte ${b} at ${i}`);
  }
  return lines.filter(l => l.length);
};

describe('the font comparison strip', () => {
  [false, true].forEach(small => it(`printer letters (${small ? 'small' : 'normal'}): inside the head, clear of every line, figures ending together`, () => {
    const job = escpos(); printerTable(job, { small, bold: small });
    const lines = read(job.bytes()), ends = new Set();
    lines.forEach(l => {
      expect(l.filter(p => p.bar)).toHaveLength(5);
      l.forEach((p, i) => { expect(p.end).toBeLessThanOrEqual(576); if (i) expect(p.x).toBeGreaterThanOrEqual(l[i - 1].end); });
      const fig = l.filter(p => !p.bar).at(-1); if (/^[\d,]+$|AMOUNT/.test(fig.text)) ends.add(fig.end);
    });
    expect([...ends]).toEqual([560]);
    expect(lines.flat().filter(p => !p.bar).map(p => p.text).join(' ')).toContain('294,000');
  }));
  it('a strip carries its uprights on every dot row and its line on the first', () => {
    const b = boxStrip([{ x: 0, w: 2 }, { x: 575, w: 1 }], 3, 1);
    expect([...b.slice(0, 72)].every(v => v === 0xff)).toBe(true);
    expect([b[72], b[143], b[144], b[215], b[100]]).toEqual([0xc0, 1, 0xc0, 1, 0]);
  });
  it('prints all four, and the printer ones even where pictures cannot be drawn', () => {
    const t = String.fromCharCode(...fontSampleJob(() => null));
    ['1. App letters', '2. App letters', '3. Printer letters', '4. Printer letters'].forEach(s => expect(t).toContain(s));
  });
});
