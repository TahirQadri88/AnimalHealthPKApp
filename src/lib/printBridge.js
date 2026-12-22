// Talks to the Khyber Print Bridge, the small helper on the shop's Windows PC that passes receipt
// bytes straight to the thermal printer (public/print-bridge/KhyberPrintBridge-Setup.bat).
//
// A web page cannot reach a USB printer in the printer's own language; the helper can, through
// Windows' RAW spooler mode. It listens on this computer only. Every function here resolves to a
// plain result and never throws, so a missing helper is a state the screen can show, not a crash.
export const BRIDGE_URL = 'http://127.0.0.1:17777';

const withTimeout = (ms) => {
  const AC = globalThis.AbortController;
  if (!AC) return { signal: undefined, done: () => {} };
  const c = new AC();
  const t = setTimeout(() => c.abort(), ms);
  return { signal: c.signal, done: () => clearTimeout(t) };
};

/** @returns {Promise<{ok: boolean, version?: string, printers?: {name: string, isDefault: boolean}[], error?: string}>} */
export const bridgeStatus = async (fetchImpl = fetch, base = BRIDGE_URL) => {
  const t = withTimeout(2500);
  try {
    const r = await fetchImpl(`${base}/status`, { method: 'GET', cache: 'no-store', signal: t.signal });
    const j = await r.json();
    if (!r.ok || !j.ok) return { ok: false, error: j.error || 'The print helper refused the request.' };
    return { ok: true, version: String(j.version || ''), printers: Array.isArray(j.printers) ? j.printers.filter(p => p && p.name) : [] };
  } catch (e) {
    return { ok: false, error: 'The print helper is not running on this computer.' };
  } finally { t.done(); }
};

/**
 * Send one job. Resolves {ok: true} only when the helper confirms every byte reached Windows' spooler.
 * @param {Uint8Array} bytes
 * @param {string} printer the Windows printer name, as listed by bridgeStatus
 */
export const bridgePrint = async (bytes, printer, fetchImpl = fetch, base = BRIDGE_URL) => {
  if (!printer) return { ok: false, error: 'Choose the thermal printer first.' };
  if (!bytes || !bytes.length) return { ok: false, error: 'Nothing to print.' };
  const t = withTimeout(15000);
  try {
    const r = await fetchImpl(`${base}/print?printer=${encodeURIComponent(printer)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes, cache: 'no-store', signal: t.signal,
    });
    let j = {};
    try { j = await r.json(); } catch { /* a helper that died mid-answer */ }
    if (!r.ok || !j.ok) return { ok: false, error: j.error || `The print helper answered ${r.status}.` };
    if (j.bytes !== bytes.length) return { ok: false, error: `Only ${j.bytes} of ${bytes.length} bytes reached the printer.` };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: 'The print helper is not running on this computer.' };
  } finally { t.done(); }
};

// What this device remembers about its own printer. Kept on the device, not in the shop's data: the
// printer belongs to one computer, and a phone has none.
const KEY = 'kt.thermal.direct';
export const DIRECT_CHANGED = 'kt-direct-changed';
export const DEFAULT_DIRECT = { enabled: false, station: false, printer: '', cols: 48, leftDots: 0, widthDots: 0, mode: 'text' };
export const loadDirectSettings = (store = typeof localStorage !== 'undefined' ? localStorage : null) => {
  try { return { ...DEFAULT_DIRECT, ...(JSON.parse(store.getItem(KEY)) || {}) }; } catch { return { ...DEFAULT_DIRECT }; }
};
export const saveDirectSettings = (s, store = typeof localStorage !== 'undefined' ? localStorage : null) => {
  try {
    store.setItem(KEY, JSON.stringify({ ...DEFAULT_DIRECT, ...s }));
    if (typeof window !== 'undefined' && window.dispatchEvent) window.dispatchEvent(new window.Event(DIRECT_CHANGED));
    return true;
  } catch { return false; }
};
