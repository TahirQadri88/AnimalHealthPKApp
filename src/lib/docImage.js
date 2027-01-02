// A thermal document as a picture, for the preview on screen, the shared image and the iPhone's PDF: the boxes of lib/boxDraw.js in the app's navy and yellow. Drawn
// straight onto a canvas, so it is sharp at any size and needs no screen capture. Browser only.
import { drawPart, WIDTH } from './boxDraw';
import { dispatchParts } from './dispatchLayout';
import { invoiceParts } from './invoiceLayout';
import { estimateParts, creditParts, receiptParts, ledgerParts } from './accountLayout';
import { POLICY, ESTIMATE_NOTICE, CREDIT_NOTICE } from './returnPolicy';
import { SANS, SERIF, PAPER, loadBlockFonts } from './thermalBlocks';
import { PASTURE } from '../components/printTheme';

const MARGIN = 24;
const THEME = {
  sans: SANS, serif: SERIF, body: 500, ink: '#142339', label: '#55607a', edge: PASTURE.fill, hair: '#cbd2de',
  headFill: PASTURE.fill, headInk: PASTURE.ink, headMuted: PASTURE.inkMuted, totalFill: '#f3f5f9',
  barFill: PASTURE.fill, barInk: PASTURE.ink,
};

const PARTS = { dispatch: dispatchParts, invoice: invoiceParts, estimate: estimateParts, creditnote: creditParts, receipt: receiptParts, ledger: ledgerParts };
const FINE = { dispatch: POLICY, invoice: POLICY, estimate: ESTIMATE_NOTICE, creditnote: CREDIT_NOTICE };
const MAX_SIDE = 16000;   // a phone's browser draws nothing at all on a taller canvas
export const hasDocImage = (docType) => !!PARTS[docType];

const partsOf = (c) => [
  ...(c.showBizName ? [{ part: 'masthead', name: String(c.bizName).toUpperCase(), tagline: c.bizTagline, contact: c.bizContact }] : []),
  ...PARTS[c.docType](c),
  ...(FINE[c.docType] ? [{ part: 'gap' }, { part: 'fine', ...FINE[c.docType] }] : []),
  { part: 'foot', text: ['Software generated', c.showBizName && c.bizName, c.today].filter(Boolean).join('  ·  ') },
];

// Everything the picture shows, as text: a changed key means it has to be drawn again. (`table` is every row again.)
export const docImageKey = (c) => JSON.stringify(partsOf(c), (k, v) => (k === 'table' ? undefined : v));

const canvasOf = (parts, heights, theme, scale, top, bottom) => {
  const w = WIDTH + 2 * MARGIN, h = heights.reduce((a, b) => a + b, 0) + top + bottom;
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(w * scale); canvas.height = Math.floor(h * scale);
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
  let y = top;
  parts.forEach((p, i) => {
    g.setTransform(scale, 0, 0, scale, MARGIN * scale, y * scale);
    drawPart(g, p, theme); y += heights[i];
  });
  return canvas;
};
const measured = async (c, theme) => {
  await loadBlockFonts();
  const parts = partsOf(c), probe = document.createElement('canvas').getContext('2d');
  const heights = parts.map(p => drawPart(probe, p, theme, false));
  return { parts, heights, w: WIDTH + 2 * MARGIN, h: heights.reduce((a, b) => a + b, 0) + 2 * MARGIN };
};

// One picture, to share.
export const docImage = async (c, maxPixels = 16000000) => {
  const { parts, heights, w, h } = await measured(c, THEME);
  return canvasOf(parts, heights, THEME, Math.min(2, Math.sqrt(maxPixels / (w * h)), MAX_SIDE / h), MARGIN, MARGIN);
};

// The same picture in strips to be stacked, for the preview and the iPhone's PDF: a year's statement squeezed into one
// canvas is too small to read. Cut between rows, at whole dots so no seam shows. `paper`: black on white, as printed.
const STRIP = 4000, STRIPS_PIXELS = 24000000;
export const docStrips = async (c, paper = false) => {
  const theme = paper ? PAPER : THEME;
  const { parts, heights, w, h } = await measured(c, theme);
  const fit = Math.min(2, Math.sqrt(STRIPS_PIXELS / (w * h))), scale = fit >= 1 ? Math.floor(fit * 4) / 4 : fit;
  const out = [];
  for (let i = 0; i < parts.length;) {
    let j = i, tall = 0;
    while (j < parts.length && (j === i || tall + heights[j] <= STRIP)) tall += heights[j++];
    out.push(canvasOf(parts.slice(i, j), heights.slice(i, j), theme, scale, i ? 0 : MARGIN, j < parts.length ? 0 : MARGIN));
    i = j;
  }
  return out;
};
