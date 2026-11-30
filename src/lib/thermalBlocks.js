// The designed blocks of a direct thermal receipt, drawn at exactly one pixel per printer dot
// and sent as a picture: the masthead, the customer's name, and the black bar that carries the figure that matters.
// Everything else on the receipt is the printer's own letters (lib/thermalDocs.js).
//
// Browser only (it needs a canvas). Where it cannot draw, encodeReceipt prints the block's plain
// fallback lines instead, so a receipt never fails for want of a picture.
import { packBits } from './escpos';

export const HEAD_DOTS = 576;   // the BC-85AC's full head, proven by the calibration strip (48 letters x 12 dots)
const FACE = 'Arial, Helvetica, sans-serif';

// The largest size, from maxPx down to minPx, at which `text` fits `maxWidth`.
const fit = (g, text, weight, maxWidth, maxPx, minPx) => {
  let px = maxPx;
  for (; px > minPx; px--) { g.font = `${weight} ${px}px ${FACE}`; if (g.measureText(text).width <= maxWidth) break; }
  g.font = `${weight} ${px}px ${FACE}`;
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
  const namePx = fit(g, name, 'bold', W - 32, 54, 22);
  const barH = namePx + 26;
  let y = 0;
  if (!measureOnly) {
    g.fillStyle = '#000'; g.fillRect(0, 0, W, barH);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `bold ${namePx}px ${FACE}`; g.fillText(name, W / 2, barH / 2 + 2);
  }
  y = barH + 8;
  g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'top';
  if (b.tagline) {
    const px = fit(g, b.tagline, 'bold', W - 8, 23, 15);
    if (!measureOnly) g.fillText(b.tagline, W / 2, y);
    y += px + 6;
  }
  if (b.contact) {
    g.font = `20px ${FACE}`;
    breakToFit(g, b.contact, W - 8).forEach(line => {
      const px = fit(g, line, 'normal', W - 8, 20, 14);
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
  const valuePx = fit(g, value, 'bold', W * 0.56, 40, 22);
  const valueW = g.measureText(value).width;
  g.textAlign = 'right'; g.fillText(value, W - pad, 2 + H / 2 + 2);
  fit(g, label, 'bold', W - valueW - pad * 3, Math.min(28, valuePx), 14);
  g.textAlign = 'left'; g.fillText(label, pad, 2 + H / 2 + 2);
  return H + 4;
};

// The customer's name: heavy letters at normal proportions, on up to three lines.
const drawName = (g, b, W, measureOnly) => {
  const PX = 34, LINE = 40;
  g.font = `bold ${PX}px ${FACE}`;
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
      fit(g, line, 'bold', W - 4, PX, 16);
      g.fillText(line, 0, 4 + i * LINE);
    });
  }
  return 4 + shown.length * LINE + 2;
};

// The document's title: spaced capitals between two rules, in the masthead's face.
const drawTitle = (g, b, W, measureOnly) => {
  const H = 48;
  if (measureOnly) return H;
  const text = String(b.text || '').split('').join('\u200A');   // hair spaces: a little air between capitals
  g.fillStyle = '#000'; g.fillRect(0, 2, W, 3); g.fillRect(0, H - 5, W, 3);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  fit(g, text, 'bold', W - 16, 28, 16);
  g.fillText(text, W / 2, H / 2 + 1);
  return H;
};

// One large figure under a small label, centred (the amount on a payment receipt).
const drawAmount = (g, b, W, measureOnly) => {
  const H = 96;
  if (measureOnly) return H;
  g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'top';
  g.font = `bold 22px ${FACE}`; g.fillText(String(b.label || ''), W / 2, 6);
  fit(g, String(b.value || ''), 'bold', W - 24, 56, 28);
  g.fillText(String(b.value || ''), W / 2, 34);
  return H;
};

const DRAW = { masthead: drawMasthead, bar: drawBar, name: drawName, title: drawTitle, amount: drawAmount };

/** @returns {{bits: Uint8Array, width: number, height: number}|null} */
export const drawBlock = (block, width = HEAD_DOTS, doc = typeof document !== 'undefined' ? document : null) => {
  const draw = DRAW[block?.kind];
  if (!draw || !doc) return null;
  const probe = doc.createElement('canvas').getContext('2d');
  const height = Math.ceil(draw(probe, block, width, true));
  const canvas = doc.createElement('canvas'); canvas.width = width; canvas.height = height;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, width, height);
  draw(g, block, width, false);
  const px = g.getImageData(0, 0, width, height).data;
  return { bits: packBits(px, width, height), width, height };
};
