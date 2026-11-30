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

/** What the code should say for this saved link, or '' when there is nothing worth scanning. */
export const scanTarget = (link) => {
  const url = String(link ?? '').trim();
  if (!/^https?:\/\/\S+$/i.test(url)) return '';
  for (const re of COORDS) {
    const m = url.match(re);
    if (m && Math.abs(Number(m[1])) <= 90 && Math.abs(Number(m[2])) <= 180) return `https://maps.google.com/?q=${m[1]},${m[2]}`;
  }
  return url.length <= MAX ? url : '';
};

/** The code as a grid: { size, dark(row, col) }, or null when the text cannot be encoded. */
export const qrMatrix = (text) => {
  try {
    const qr = qrcode(0, 'M');   // smallest version that fits; M survives a creased or faintly printed slip
    qr.addData(String(text));
    qr.make();
    return { size: qr.getModuleCount(), dark: (r, c) => qr.isDark(r, c) };
  } catch { return null; }
};

/** Dots per module for a printed code about 25mm across: big enough for any phone, never under 3 dots. */
export const qrCell = (size) => Math.max(3, Math.min(6, Math.floor(200 / size)));
