// A customer's map link, as something a rider can scan from the dispatch note.
//
// The link itself is not printed: Google's share links run to three lines of small letters, nobody
// can type one from paper, and it is a web address on a document. A QR code carries it instead.
//
// A scan is only as easy as the code is coarse, and the code grows with the text. Most saved links
// hold the coordinates somewhere among a hundred letters of tracking, so they are cut down to the
// coordinates alone; anything else is carried as it is, if it is a web link and not absurdly long.
import qrcode from 'qrcode-generator';

const MAX = 400;
const COORDS = [
  /[?&](?:q|query|ll|destination|daddr)=(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/i,
  /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/,
  /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
];

const PLAIN = /^\(?\s*(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})\s*\)?$/;
// A Google Maps link with words around it ("Dropped pin https://...") or without its https://. Only Google's
// own map addresses are picked out like this; any other link has to stand alone.
const GOOGLE = /(?:^|[\s(:"'])((?:https?:\/\/)?(?:maps\.app\.goo\.gl\/|goo\.gl\/maps\/|(?:www\.)?google\.(?:com?\.)?[a-z]{2,3}\/maps|maps\.google\.(?:com?\.)?[a-z]{2,3}(?=[/?]))\S*)/i;

/** What the code should say for this saved link, or '' when there is nothing worth scanning. */
export const scanTarget = (link) => {
  let url = String(link ?? '').trim();
  const at = url.match(PLAIN);
  if (at) url = `https://maps.google.com/?q=${at[1]},${at[2]}`;
  else if (!/^https?:\/\/\S+$/i.test(url)) {
    url = (url.match(GOOGLE)?.[1] || '').replace(/[.,;:)"']+$/, '');
    if (url && !/^https?:/i.test(url)) url = `https://${url}`;
  }
  if (!/^https?:\/\/\S+$/i.test(url)) return '';
  for (const re of COORDS) {
    const m = url.match(re);
    if (m && Math.abs(Number(m[1])) <= 90 && Math.abs(Number(m[2])) <= 180) return `https://maps.google.com/?q=${m[1]},${m[2]}`;
  }
  return url.length <= MAX ? url : '';
};

const LINK = /https?:\/\/\S+/gi;
const firstLink = (v) => (String(v ?? '').match(LINK) || [])[0];
const sameText = (v) => String(v ?? '').replace(LINK, '').replace(/[\s,]+/g, ' ').trim().toLowerCase();

/**
 * The map for a dispatch note: the link saved on the bill, or one pasted into its address. A bill keeps the
 * customer's details as they were when it was saved, so a link added to the customer later is used too, but
 * only while the address is still the one on the bill: another address is another place.
 */
export const dispatchMap = (data, customers) => {
  const n = data?.deliveryAddressKey === 'address2' ? 2 : 1, cd = data?.customerDetails || {};
  const own = scanTarget(cd[`map${n}`]) || scanTarget(firstLink(cd[`address${n}`]));
  if (own) return own;
  const now = data?.customerId ? (customers || []).find(x => String(x?.id) === String(data.customerId)) : null;
  const addr = now && (now[`address${n}`] || (n === 1 ? now.address : ''));
  if (!now || sameText(addr) !== sameText(cd[`address${n}`])) return '';
  return scanTarget(now[`map${n}`]) || scanTarget(firstLink(addr));
};

/** The code as a grid: { size, dark(row, col) }, or null when the text cannot be encoded. */
export const qrMatrix = (text) => {
  // Nothing to say is not a code. The encoder would happily draw one for an empty text, which put an
  // empty code beside a map note that was not a link at all ("Behind the big mosque").
  if (!String(text ?? '').trim()) return null;
  try {
    const qr = qrcode(0, 'M');   // smallest version that fits; M survives a creased or faintly printed slip
    qr.addData(String(text));
    qr.make();
    return { size: qr.getModuleCount(), dark: (r, c) => qr.isDark(r, c) };
  } catch { return null; }
};

/** Dots per module for a printed code about 25mm across: big enough for any phone, never under 3 dots. */
export const qrCell = (size) => Math.max(3, Math.min(6, Math.floor(200 / size)));

/**
 * The code as one SVG path on a grid of 1 unit per square, with a 2-square quiet margin: for the
 * documents on screen and in shared images, where it is drawn by the browser, not as printer dots.
 * @returns {{d: string, box: string}|null} the path and the viewBox to draw it in
 */
export const qrPath = (text) => {
  const m = qrMatrix(text);
  if (!m) return null;
  let d = '';
  for (let r = 0; r < m.size; r++) for (let c = 0; c < m.size; c++) if (m.dark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  return { d, box: `-2 -2 ${m.size + 4} ${m.size + 4}` };
};

/** The same as markup, for a copy of the document that is built outside React (the image capture). */
export const qrSvgMarkup = (text, px) => {
  const q = qrPath(text);
  return q ? `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="${q.box}" shape-rendering="crispEdges" style="flex-shrink:0;background:#fff;display:block"><path d="${q.d}" fill="#000"/></svg>` : '';
};
