// The shared image of a thermal document: the boxes of lib/boxDraw.js in the app's navy and yellow. Drawn
// straight onto a canvas, so it is sharp at any size and needs no screen capture. Browser only.
import { drawPart, WIDTH } from './boxDraw';
import { dispatchParts } from './dispatchLayout';
import { invoiceParts } from './invoiceLayout';
import { estimateParts, creditParts, receiptParts, ledgerParts } from './accountLayout';
import { POLICY, ESTIMATE_NOTICE, CREDIT_NOTICE } from './returnPolicy';
import { SANS, SERIF, loadBlockFonts } from './thermalBlocks';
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

export const docImage = async (c, maxPixels = 16000000) => {
  await loadBlockFonts();
  const parts = [
    ...(c.showBizName ? [{ part: 'masthead', name: String(c.bizName).toUpperCase(), tagline: c.bizTagline, contact: c.bizContact }] : []),
    ...PARTS[c.docType](c),
    ...(FINE[c.docType] ? [{ part: 'gap' }, { part: 'fine', ...FINE[c.docType] }] : []),
    { part: 'foot', text: ['Software generated', c.showBizName && c.bizName, c.today].filter(Boolean).join('  ·  ') },
  ];
  const probe = document.createElement('canvas').getContext('2d');
  const heights = parts.map(p => drawPart(probe, p, THEME, false));
  const w = WIDTH + 2 * MARGIN, h = heights.reduce((a, b) => a + b, 0) + 2 * MARGIN;
  const scale = Math.min(2, Math.sqrt(maxPixels / (w * h)), MAX_SIDE / h);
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
