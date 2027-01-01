// ESC/POS: the language a thermal receipt printer speaks.
//
// Why this exists. A browser can only hand Windows a drawn page; the driver then turns smooth web
// letters into coarse dots, resizing on the way, and a receipt comes out soft. Text sent in this
// language is drawn by the PRINTER, with its own built-in letters, made dot for dot for its 203 dpi
// head. That is how the shop's old software printed, and why it was crisp.
//
// Pure and dependency-free: every command is a few bytes, so the whole thing is tested byte for
// byte. Nothing here talks to a printer; lib/printBridge.js carries the bytes there.

const ESC = 0x1b, GS = 0x1d, LF = 0x0a;

// The printer's letters are one byte each (code page 437). Anything else would print as a stray
// symbol, so the few characters documents really use are mapped and the rest become '?'.
const MAP = { '–': '-', '—': '-', '‑': '-', '·': '.', '•': '*', '‘': "'", '’': "'", '“': '"', '”': '"', '×': 'x', '−': '-', '…': '...', ' ': ' ' };
export const toPrinterText = (s) => String(s ?? '').replace(/[^\x20-\x7e]/g, (c) => (c in MAP ? MAP[c] : '?'));

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(n) || 0)));
const lo = (n) => n & 0xff, hi = (n) => (n >> 8) & 0xff;

/** A chainable job builder. `bytes()` returns the Uint8Array to send. */
export const escpos = () => {
  const out = [];
  const push = (...b) => { out.push(...b); return api; };
  const api = {
    /** Reset the printer to its defaults; always first. */
    init: () => push(ESC, 0x40),
    /** 'left' | 'center' | 'right' */
    align: (a) => push(ESC, 0x61, a === 'center' ? 1 : a === 'right' ? 2 : 0),
    bold: (on) => push(ESC, 0x45, on ? 1 : 0),
    /** Letter size as whole multiples, 1 to 8 each way: size(2, 2) is double width and height. */
    size: (w = 1, h = 1) => push(GS, 0x21, ((clamp(w, 1, 8) - 1) << 4) | (clamp(h, 1, 8) - 1)),
    /** 'A' is the normal letter (12 x 24 dots); 'B' is the small one (9 x 17). */
    font: (f) => push(ESC, 0x4d, f === 'B' ? 1 : 0),
    /** White on black, for a bar. */
    invert: (on) => push(GS, 0x42, on ? 1 : 0),
    /** Left margin and printable width, in dots: keeps ink inside what the head really reaches. */
    area: (left, width) => push(GS, 0x4c, lo(clamp(left, 0, 65535)), hi(clamp(left, 0, 65535)), GS, 0x57, lo(clamp(width, 8, 65535)), hi(clamp(width, 8, 65535))),
    /** Positions below are counted in dots (1/203 inch), whatever the printer's own default unit is. */
    dots: () => push(GS, 0x50, 203, 203),
    /** Move along the line to a dot, so a column can start anywhere, not only on a letter's edge. */
    at: (x) => push(ESC, 0x24, lo(clamp(x, 0, 65535)), hi(clamp(x, 0, 65535))),
    /** Dots from one line to the next; 0 puts the printer's default back. */
    pitch: (n = 0) => (n > 0 ? push(ESC, 0x33, clamp(n, 1, 255)) : push(ESC, 0x32)),
    /** A black line 24 dots tall and `w` wide, on the same line as text: the side of a box or a column. */
    upright: (w = 1) => { push(ESC, 0x2a, 33, lo(w), hi(w)); for (let i = 0; i < w * 3; i++) out.push(0xff); return api; },
    /** Text without a line end. */
    text: (s) => { for (const ch of toPrinterText(s)) out.push(ch.charCodeAt(0)); return api; },
    /** Text and a line end. */
    line: (s = '') => api.text(s).feed(1),
    /** n line ends. */
    feed: (n = 1) => { for (let i = 0; i < clamp(n, 0, 255); i++) out.push(LF); return api; },
    /** Feed past the cutter and cut. */
    cut: () => push(GS, 0x56, 0x42, 0x00),
    /**
     * A 1-bit picture, one printer dot per bit, sent in bands so a tall picture never overruns the
     * printer's buffer. `bits` is rows of packed bytes, MSB first, 1 = black; width in dots.
     */
    raster: (bits, widthDots, heightDots, band = 96) => {
      const wb = Math.ceil(widthDots / 8);
      for (let y = 0; y < heightDots; y += band) {
        const h = Math.min(band, heightDots - y);
        out.push(GS, 0x76, 0x30, 0x00, lo(wb), hi(wb), lo(h), hi(h));
        const slice = bits.subarray(y * wb, (y + h) * wb);
        for (let i = 0; i < slice.length; i++) out.push(slice[i]);
      }
      return api;
    },
    bytes: () => Uint8Array.from(out),
  };
  return api;
};

/**
 * RGBA pixels to packed 1-bit rows. A pixel darker than `threshold` (0 to 255 luminance) prints.
 * No greys and no dithering: every dot is fully on or off, which is what keeps edges sharp.
 */
export const packBits = (rgba, width, height, threshold = 150) => {
  const wb = Math.ceil(width / 8);
  const bits = new Uint8Array(wb * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const a = rgba[i + 3] / 255;
      const lum = (0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]) * a + 255 * (1 - a);
      if (lum < threshold) bits[y * wb + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return bits;
};
