// The designed blocks of a direct thermal receipt, drawn at exactly one pixel per printer dot
// and sent as a picture: the masthead, the customer's name, and the black bar that carries the figure that matters.
// Everything else on the receipt is the printer's own letters (lib/thermalDocs.js).
//
// Browser only (it needs a canvas). Where it cannot draw, encodeReceipt prints the block's plain
// fallback lines instead, so a receipt never fails for want of a picture.
import { packBits } from './escpos';
import { qrMatrix, qrCell } from './mapLink';
import { drawPart } from './boxDraw';
import sans500 from '@fontsource/dm-sans/files/dm-sans-latin-500-normal.woff2?url';
import sans700 from '@fontsource/dm-sans/files/dm-sans-latin-700-normal.woff2?url';
import serif700 from '@fontsource/eb-garamond/files/eb-garamond-latin-700-normal.woff2?url';

export const HEAD_DOTS = 576;   // the BC-85AC's full head, proven by the calibration strip (48 letters x 12 dots)

// The brand's faces: EB Garamond for the shop's name, DM Sans for every other drawn word. Bold cuts,
// because a 203 dpi one-bit head has no greys: a thin stroke prints broken, a heavy one prints solid.
// They are loaded here under names of their own, straight from the font files, and NOT through the
// app's stylesheet: a new @font-face there would be copied into every A4/A5 Print window. Arial
// stands behind each, so a receipt still prints if a file cannot be fetched.
export const SANS = '"KT Thermal Sans", Arial, Helvetica, sans-serif';
export const SERIF = '"KT Thermal Serif", Georgia, "Times New Roman", serif';
const FILES = [['KT Thermal Sans', '500', sans500], ['KT Thermal Sans', '700', sans700], ['KT Thermal Serif', '700', serif700]];
let fontsReady = null;
/** Fetch the faces once. Resolves true when all are usable; never rejects. Call before drawBlock. */
export const loadBlockFonts = (doc = typeof document !== 'undefined' ? document : null) => {
  const FontFace = globalThis.FontFace;
  if (!doc || !FontFace || !doc.fonts) return Promise.resolve(false);
  if (!fontsReady) {
    fontsReady = Promise.all(FILES.map(async ([family, weight, url]) => {
      const face = new FontFace(family, `url(${url})`, { weight, style: 'normal' });
      await face.load(); doc.fonts.add(face);
    })).then(() => true).catch(() => { fontsReady = null; return false; });   // try again on the next print
  }
  return fontsReady;
};
// Air between capitals, where the canvas supports it.
const track = (g, px) => { try { g.letterSpacing = `${px}px`; } catch { /* older canvas: no tracking */ } };

// The largest size, from maxPx down to minPx, at which `text` fits `maxWidth`.
const fit = (g, text, weight, maxWidth, maxPx, minPx, face = SANS) => {
  let px = maxPx;
  for (; px > minPx; px--) { g.font = `${weight} ${px}px ${face}`; if (g.measureText(text).width <= maxWidth) break; }
  g.font = `${weight} ${px}px ${face}`;
  return px;
};

// Break `text` into lines that fit, preferring the separators the contact line is joined with.
const breakToFit = (g, text, maxWidth) => {
  const parts = String(text).split(/\s{2,}·\s{2,}|\s+·\s+/).filter(Boolean);
  const lines = []; let cur = '';
  parts.forEach(p => {
    const next = cur ? `${cur}  ·  ${p}` : p;
    if (cur && g.measureText(next).width > maxWidth) { lines.push(cur); cur = p; } else cur = next;
  });
  if (cur) lines.push(cur);
  return lines;
};

const drawMasthead = (g, b, W, measureOnly) => {
  const name = String(b.name || '').toUpperCase();
  track(g, 2);
  const namePx = fit(g, name, '700', W - 36, 60, 22, SERIF);
  const barH = namePx + 22;
  let y = 0;
  if (!measureOnly) {
    g.fillStyle = '#000'; g.fillRect(0, 0, W, barH);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `700 ${namePx}px ${SERIF}`; g.fillText(name, W / 2 + 1, barH / 2 + 2);
  }
  track(g, 0);
  y = barH + 8;
  g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'top';
  if (b.tagline) {
    const px = fit(g, b.tagline, '700', W - 8, 23, 15);
    if (!measureOnly) g.fillText(b.tagline, W / 2, y);
    y += px + 6;
  }
  if (b.contact) {
    g.font = `500 20px ${SANS}`;
    breakToFit(g, b.contact, W - 8).forEach(line => {
      const px = fit(g, line, '500', W - 8, 20, 14);
      if (!measureOnly) g.fillText(line, W / 2, y);
      y += px + 5;
    });
  }
  return y + 6;
};

const drawBar = (g, b, W, measureOnly) => {
  const H = 72, pad = 14;
  if (measureOnly) return H + 4;
  g.fillStyle = '#000'; g.fillRect(0, 2, W, H);
  g.fillStyle = '#fff'; g.textBaseline = 'middle';
  const value = String(b.value || ''), label = String(b.label || '');
  const valuePx = fit(g, value, '700', W * 0.56, 40, 22);
  const valueW = g.measureText(value).width;
  g.textAlign = 'right'; g.fillText(value, W - pad, 2 + H / 2 + 2);
  fit(g, label, '700', W - valueW - pad * 3, Math.min(27, valuePx), 14);
  g.textAlign = 'left'; g.fillText(label, pad, 2 + H / 2 + 2);
  return H + 4;
};

// The customer's name, in the same face as the shop's: the two names on a receipt are the serif, every
// label and figure is the sans. A little larger than a sans would need, because Garamond's thin strokes
// are the first thing a one-bit head loses.
const drawName = (g, b, W, measureOnly) => {
  const PX = 40, LINE = 44;
  g.font = `700 ${PX}px ${SERIF}`;
  const words = String(b.text || '').trim().split(/\s+/).filter(Boolean);
  const lines = []; let cur = '';
  words.forEach(w => {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && g.measureText(next).width > W - 4) { lines.push(cur); cur = w; } else cur = next;
  });
  if (cur) lines.push(cur);
  const shown = lines.slice(0, 3);
  if (!measureOnly) {
    g.fillStyle = '#000'; g.textAlign = 'left'; g.textBaseline = 'top';
    shown.forEach((line, i) => {
      // One word wider than the paper is shrunk to fit, never cut.
      fit(g, line, '700', W - 4, PX, 16, SERIF);
      g.fillText(line, 0, 2 + i * LINE);
    });
  }
  return 4 + shown.length * LINE + 2;
};

// The document's title: spaced capitals between two rules, in the masthead's face.
const drawTitle = (g, b, W, measureOnly) => {
  const H = 48;
  if (measureOnly) return H;
  const text = String(b.text || '');
  g.fillStyle = '#000'; g.fillRect(0, 2, W, 3); g.fillRect(0, H - 5, W, 3);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  track(g, 3);
  fit(g, text, '700', W - 16, 28, 16);
  g.fillText(text, W / 2 + 1, H / 2 + 1);
  track(g, 0);
  return H;
};

// One large figure under a small label, centred (the amount on a payment receipt).
const drawAmount = (g, b, W, measureOnly) => {
  const H = 96;
  if (measureOnly) return H;
  g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'top';
  g.font = `700 22px ${SANS}`; g.fillText(String(b.label || ''), W / 2, 6);
  fit(g, String(b.value || ''), '700', W - 24, 56, 28);
  g.fillText(String(b.value || ''), W / 2, 34);
  return H;
};

// A code to scan (the customer's map location on a dispatch note), with what it is for beside it.
// Whole dots only: each square is `cell` printer dots, so every edge lands on a dot.
const drawQr = (g, b, W, measureOnly) => {
  const m = qrMatrix(b.text);
  if (!m) return 0;
  const cell = qrCell(m.size), side = m.size * cell, pad = 2 * cell, x0 = 4 * cell;
  if (!measureOnly) {
    g.fillStyle = '#000';
    for (let r = 0; r < m.size; r++) for (let c = 0; c < m.size; c++) if (m.dark(r, c)) g.fillRect(x0 + c * cell, pad + r * cell, cell, cell);
    const left = x0 + side + 4 * cell + 8, room = W - left - 8;
    if (room >= 140) {
      const words = String(b.caption || '').toUpperCase().split(/\s+/).filter(Boolean);
      g.textAlign = 'left'; g.textBaseline = 'middle'; g.font = `700 26px ${SANS}`;
      const lines = []; let cur = '';
      words.forEach(w => { const next = cur ? `${cur} ${w}` : w; if (cur && g.measureText(next).width > room) { lines.push(cur); cur = w; } else cur = next; });
      if (cur) lines.push(cur);
      const top = pad + side / 2 - (lines.length - 1) * 16;
      lines.forEach((line, i) => g.fillText(line, left, top + i * 32));
    }
  }
  return side + pad * 2;
};

// One part of a boxed document (dispatch note, invoice), at one unit per dot. Black on white: no grey can be printed.
// body 700: chosen on real paper (2027-01-02); the medium weight came out light beside it.
const PAPER = { sans: SANS, serif: SERIF, body: 700, ink: '#000', label: '#000', edge: '#000', hair: '#000', headInk: '#000', barFill: '#000', barInk: '#fff' };
const drawNote = (g, b, W, measureOnly) => drawPart(g, b.note, PAPER, !measureOnly);

const DRAW = { note: drawNote, masthead: drawMasthead, bar: drawBar, name: drawName, title: drawTitle, amount: drawAmount, qr: drawQr };

/** @returns {{bits: Uint8Array, width: number, height: number}|null} */
export const drawBlock = (block, width = HEAD_DOTS, doc = typeof document !== 'undefined' ? document : null) => {
  const draw = DRAW[block?.kind];
  if (!draw || !doc) return null;
  const probe = doc.createElement('canvas').getContext('2d');
  const height = Math.ceil(draw(probe, block, width, true));
  if (!(height > 0)) return null;
  const canvas = doc.createElement('canvas'); canvas.width = width; canvas.height = height;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, width, height);
  draw(g, block, width, false);
  const px = g.getImageData(0, 0, width, height).data;
  return { bits: packBits(px, width, height), width, height };
};
