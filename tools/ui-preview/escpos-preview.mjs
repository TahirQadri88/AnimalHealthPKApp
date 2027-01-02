// Draws an ESC/POS job as a picture, one pixel per printer dot, so a receipt can be looked at
// without paper:  node tools/ui-preview/escpos-preview.mjs job.bin out.png [headDots=576]
// It knows the commands lib/escpos.js writes and stops on any other, so a new command cannot
// pass unseen. The letters are a stand-in monospace face: positions are exact, letter shapes are not.
import fs from 'node:fs';
import { Buffer } from 'node:buffer';
import { createRequire } from 'node:module';
const { chromium } = await import('playwright').catch(() => createRequire(import.meta.url)('playwright'));
const [, , inFile, outFile, head = '576'] = process.argv;
const bytes = [...fs.readFileSync(inFile)];
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
const result = await page.evaluate(({ bytes, HEAD }) => {
  const c = document.createElement('canvas'); c.width = HEAD; c.height = 20000;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.textBaseline = 'top';
  let y = 0, i = 0, align = 0, bold = 0, w = 1, h = 1, inv = 0, left = 0, width = HEAD, cw = 12, ch = 24, line = [], px = null, pitch = 0;
  // Each letter keeps the style it was sent with: one line can mix a plain name and a tall bold figure.
  const flush = () => {
    const lw = line.reduce((s, c) => s + (c.bar || c.cw * c.w), 0);
    const lh = line.reduce((m, c) => Math.max(m, c.bar ? 24 : c.ch * c.h), line.length ? 0 : ch * h);
    let cx = left + (align === 1 ? Math.max(0, (width - lw) / 2) : align === 2 ? Math.max(0, width - lw) : 0);
    line.forEach((c) => {
      if (c.x !== null && c.x !== undefined) cx = left + c.x;
      if (c.bar) { g.fillStyle = '#000'; g.fillRect(cx, y, c.bar, 24); cx += c.bar; return; }
      const cwd = c.cw * c.w, chh = c.ch * c.h, top = y + lh - chh;   // letters sit on the line's bottom
      if (c.inv) { g.fillStyle = '#000'; g.fillRect(cx, top, cwd, chh); }
      g.fillStyle = cx + cwd > left + width + 0.5 ? '#f00' : c.inv ? '#fff' : '#000';   // red = past the print area
      g.save(); g.translate(cx, top); g.scale(c.w, c.h); g.font = `${c.bold ? 'bold ' : ''}${c.ch === 24 ? 20 : 14}px "DejaVu Sans Mono", monospace`; g.fillText(c.s, 0, 2, c.cw); g.restore();
      cx += cwd;
    });
    y += Math.max(lh, pitch); line = []; px = null;
  };
  while (i < bytes.length) {
    const b = bytes[i], n = bytes[i + 1];
    if (b === 0x0a) { flush(); i++; }
    else if (b === 0x1b && n === 0x40) { align = bold = inv = 0; w = h = 1; left = 0; width = HEAD; cw = 12; ch = 24; i += 2; }
    else if (b === 0x1b && n === 0x61) { align = bytes[i + 2]; i += 3; }
    else if (b === 0x1b && n === 0x45) { bold = bytes[i + 2]; i += 3; }
    else if (b === 0x1b && n === 0x4d) { if (bytes[i + 2]) { cw = 9; ch = 17; } else { cw = 12; ch = 24; } i += 3; }
    else if (b === 0x1d && n === 0x50) { i += 4; }
    else if (b === 0x1b && n === 0x24) { px = bytes[i + 2] + 256 * bytes[i + 3]; i += 4; }
    else if (b === 0x1b && n === 0x33) { pitch = bytes[i + 2]; i += 3; }
    else if (b === 0x1b && n === 0x32) { pitch = 0; i += 2; }
    else if (b === 0x1b && n === 0x2a) { const k = bytes[i + 3] + 256 * bytes[i + 4]; line.push({ bar: k, x: px }); px = null; i += 5 + k * 3; }   // the app only sends solid bars
    else if (b === 0x1d && n === 0x21) { w = (bytes[i + 2] >> 4) + 1; h = (bytes[i + 2] & 15) + 1; i += 3; }
    else if (b === 0x1d && n === 0x42) { inv = bytes[i + 2]; i += 3; }
    else if (b === 0x1d && n === 0x4c) { left = bytes[i + 2] + 256 * bytes[i + 3]; i += 4; }
    else if (b === 0x1d && n === 0x57) { width = bytes[i + 2] + 256 * bytes[i + 3]; i += 4; }
    else if (b === 0x1d && n === 0x56) { g.fillStyle = '#888'; g.fillRect(0, y + 4, HEAD, 1); y += 10; i += 4; }
    else if (b === 0x1d && n === 0x76) {
      const wb = bytes[i + 4] + 256 * bytes[i + 5], rh = bytes[i + 6] + 256 * bytes[i + 7]; i += 8;
      const x0 = left + (align === 1 ? Math.max(0, (width - wb * 8) / 2) : 0);
      g.fillStyle = '#000';
      for (let r = 0; r < rh; r++) for (let k = 0; k < wb; k++) { const v = bytes[i++]; for (let bit = 0; bit < 8; bit++) if (v & (0x80 >> bit)) g.fillRect(x0 + k * 8 + bit, y + r, 1, 1); }
      y += rh;
    }
    else if (b >= 0x20 && b < 0x7f) { line.push({ s: String.fromCharCode(b), bold, w, h, inv, cw, ch, x: px }); px = null; i++; }
    else return { error: `unknown byte 0x${b.toString(16)} at ${i}` };
  }
  const out = document.createElement('canvas'); out.width = HEAD; out.height = Math.max(1, y);
  out.getContext('2d').drawImage(c, 0, 0);
  return { png: out.toDataURL('image/png'), height: y };
}, { bytes, HEAD: Number(head) });
await browser.close();
if (result.error) { console.error(result.error); process.exit(1); }
fs.writeFileSync(outFile, Buffer.from(result.png.split(',')[1], 'base64'));
console.log(`${outFile}: ${head} x ${result.height} dots (${(result.height / 8).toFixed(0)}mm of paper)`);
