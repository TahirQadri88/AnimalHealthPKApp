// The shared image of a thermal dispatch note or invoice: the boxes of lib/boxDraw.js in the app's navy and yellow. Drawn
// straight onto a canvas, so it is sharp at any size and needs no screen capture. Browser only.
import { drawPart, WIDTH } from './boxDraw';
import { dispatchParts } from './dispatchLayout';
import { invoiceParts } from './invoiceLayout';
import { POLICY } from './returnPolicy';
import { SANS, SERIF, loadBlockFonts } from './thermalBlocks';
import { PASTURE } from '../components/printTheme';

const MARGIN = 24;
const THEME = {
  sans: SANS, serif: SERIF, body: 500, ink: '#142339', label: '#55607a', edge: PASTURE.fill, hair: '#cbd2de',
  headFill: PASTURE.fill, headInk: PASTURE.ink, headMuted: PASTURE.inkMuted, totalFill: '#f3f5f9',
  barFill: PASTURE.fill, barInk: PASTURE.ink,
};

const PARTS = { dispatch: dispatchParts, invoice: invoiceParts };
export const hasDocImage = (docType) => !!PARTS[docType];

export const docImage = async (c, maxPixels = 16000000) => {
  await loadBlockFonts();
  const parts = [
    ...(c.showBizName ? [{ part: 'masthead', name: String(c.bizName).toUpperCase(), tagline: c.bizTagline, contact: c.bizContact }] : []),
    ...PARTS[c.docType](c), { part: 'gap' },
    { part: 'fine', ...POLICY },
    { part: 'foot', text: ['Software generated', c.showBizName && c.bizName, c.today].filter(Boolean).join('  ·  ') },
  ];
  const probe = document.createElement('canvas').getContext('2d');
  const heights = parts.map(p => drawPart(probe, p, THEME, false));
  const w = WIDTH + 2 * MARGIN, h = heights.reduce((a, b) => a + b, 0) + 2 * MARGIN;
  const scale = Math.min(2, Math.sqrt(maxPixels / (w * h)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(w * scale); canvas.height = Math.floor(h * scale);
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
  let y = MARGIN;
  parts.forEach((p, i) => {
    g.setTransform(scale, 0, 0, scale, MARGIN * scale, y * scale);
    drawPart(g, p, THEME); y += heights[i];
  });
  return canvas;
};
