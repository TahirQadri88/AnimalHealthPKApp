import { describe, it, expect } from 'vitest';
import jsQR from 'jsqr';
import { scanTarget, dispatchMap, qrMatrix, qrCell, qrPath, qrSvgMarkup } from './mapLink';

const LONG = 'https://maps.google.com?q=24.9279444,67.1239722&entry=gps&lucs=,94284475,94224825,94227247,94227248,94231188,47071704,47069508,94218641,94282134,94203019,47084304&g_st=ipc';

describe('the map link a rider scans', () => {
  it('cuts a share link down to its coordinates', () => {
    expect(scanTarget(LONG)).toBe('https://maps.google.com/?q=24.9279444,67.1239722');
    expect(scanTarget('https://www.google.com/maps/place/Shop/@24.86,67.01,17z/data=!3m1')).toBe('https://maps.google.com/?q=24.86,67.01');
    expect(scanTarget('https://www.google.com/maps/place/X/data=!3d24.9!4d67.1')).toBe('https://maps.google.com/?q=24.9,67.1');
    expect(scanTarget(' https://maps.google.com/?q=-33.86,151.2 ')).toBe('https://maps.google.com/?q=-33.86,151.2');
  });
  it('carries a short link without coordinates as it is', () => {
    expect(scanTarget('https://maps.app.goo.gl/AbCdEf123')).toBe('https://maps.app.goo.gl/AbCdEf123');
    expect(scanTarget('https://maps.google.com/?q=Saddar+Karachi')).toBe('https://maps.google.com/?q=Saddar+Karachi');
  });
  it('gives nothing for what is not a web link, is absurdly long, or is not a place on earth', () => {
    ['', null, undefined, 'Near the big mosque', 'maps.example/abc', 'javascript:alert(1)', 'https://x.test/a b'].forEach(v => expect(scanTarget(v)).toBe(''));
    expect(scanTarget(`https://x.test/${'a'.repeat(500)}`)).toBe('');
    expect(scanTarget('https://x.test/?q=124.5,67.1')).toBe('https://x.test/?q=124.5,67.1');   // not coordinates: carried as a plain link
  });

  it('finds a Google Maps link among words, without its https://, or as bare coordinates', () => {
    const at = 'https://maps.google.com/?q=24.927,67.123';
    ['Dropped pin https://maps.google.com/?q=24.927,67.123', 'maps.google.com/?q=24.927,67.123', '24.927, 67.123', '(24.927,67.123)', 'Shop\nhttps://www.google.com/maps/@24.927,67.123,17z'].forEach(v => expect(scanTarget(v), v).toBe(at));
    expect(scanTarget('Location: https://maps.app.goo.gl/AbC12.')).toBe('https://maps.app.goo.gl/AbC12');
    expect(scanTarget('maps.app.goo.gl/AbC12')).toBe('https://maps.app.goo.gl/AbC12');
    ['see https://x.test/a', 'maps.google.com.x.test/a', 'notgoogle.com/maps', 'google.com/mail', '12, 14', '0300, 1234567', '124.927, 67.123'].forEach(v => expect(scanTarget(v), v).toBe(''));
  });

  it('a dispatch note: the bill first, then the customer as saved today, never for a changed address', () => {
    const A = 'https://maps.app.goo.gl/A', B = 'https://maps.app.goo.gl/B';
    const bill = (cd, more) => ({ customerId: 7, customerDetails: { address1: 'Shop 1, Sample Road', address2: 'Farm 2', ...cd }, ...more });
    const cust = (c) => [{ id: '7', address1: 'Shop 1,  sample road ', address2: 'Farm 2', ...c }];
    expect(dispatchMap(bill({ map1: A }), cust({ map1: B }))).toBe(A);
    expect(dispatchMap(bill({}), cust({ map1: B }))).toBe(B);
    expect(dispatchMap(bill({ address1: `Shop 1 ${A}` }), cust({ map1: B }))).toBe(A);
    expect(dispatchMap(bill({}), cust({ address1: `Shop 1, Sample Road ${B}` }))).toBe(B);
    expect(dispatchMap(bill({}), cust({ address1: 'Shop 9, Other Road', map1: B }))).toBe('');
    expect(dispatchMap(bill({}, { deliveryAddressKey: 'address2' }), cust({ map1: A }))).toBe('');
    expect(dispatchMap(bill({}, { deliveryAddressKey: 'address2' }), cust({ map1: A, map2: B }))).toBe(B);
    expect(dispatchMap(bill({}), [])).toBe('');
    expect(dispatchMap(undefined, undefined)).toBe('');
  });

  // The proof that matters: draw the code the way the printer block does (black squares on white, a
  // quiet margin) and read it back with a scanner.
  const scan = (text) => {
    const m = qrMatrix(text), cell = qrCell(m.size), pad = 4 * cell, W = m.size * cell + pad * 2;
    const px = new Uint8ClampedArray(W * W * 4).fill(255);
    for (let r = 0; r < m.size; r++) for (let c = 0; c < m.size; c++) if (m.dark(r, c))
      for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) { const i = ((pad + r * cell + y) * W + pad + c * cell + x) * 4; px[i] = px[i + 1] = px[i + 2] = 0; }
    return { read: jsQR(px, W, W)?.data, dots: m.size * cell, cell };
  };
  it('a scanner reads back exactly what was encoded, at the size it prints', () => {
    const short = scan(scanTarget(LONG));
    expect(short.read).toBe('https://maps.google.com/?q=24.9279444,67.1239722');
    expect(short.cell).toBe(6);
    expect(short.dots).toBeLessThanOrEqual(240);            // about 25 to 30mm on the paper
    const long = scan(`https://maps.app.goo.gl/${'Ab1'.repeat(60)}`);
    expect(long.read).toBe(`https://maps.app.goo.gl/${'Ab1'.repeat(60)}`);
    expect(long.cell).toBeGreaterThanOrEqual(3);
    expect(long.dots).toBeLessThanOrEqual(576 - 24);        // always inside the head
  });

  it('the drawn code (documents and shared images) has one square per dark module and a quiet margin', () => {
    const text = 'https://maps.google.com/?q=24.9279444,67.1239722';
    const m = qrMatrix(text), q = qrPath(text);
    let dark = 0; for (let r = 0; r < m.size; r++) for (let c = 0; c < m.size; c++) if (m.dark(r, c)) dark++;
    expect((q.d.match(/M/g) || []).length).toBe(dark);
    expect(q.box).toBe(`-2 -2 ${m.size + 4} ${m.size + 4}`);
    const svg = qrSvgMarkup(text, 84);
    expect(svg).toMatch(/^<svg [^>]*width="84" height="84"[^>]*>/);
    expect(svg).toContain('fill="#000"');
    expect(svg).not.toContain('maps.google');               // the address is in the squares, never in letters
    expect(qrSvgMarkup('', 84)).toBe('');
    expect(qrPath(null)).toBe(null);
  });
});
