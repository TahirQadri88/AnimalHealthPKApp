import { describe, it, expect } from 'vitest';
import { bridgeStatus, bridgePrint, loadDirectSettings, saveDirectSettings, DEFAULT_DIRECT } from './printBridge';

const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

describe('print bridge client', () => {
  it('reports the helper and its printers', async () => {
    const f = async (url) => { expect(url).toBe('http://127.0.0.1:17777/status'); return res(200, { ok: true, version: '1.0', printers: [{ name: 'BC-85AC', isDefault: true }, null] }); };
    expect(await bridgeStatus(f)).toEqual({ ok: true, version: '1.0', printers: [{ name: 'BC-85AC', isDefault: true }] });
  });
  it('a missing helper is a state, not a crash', async () => {
    const f = async () => { throw new TypeError('Failed to fetch'); };
    expect((await bridgeStatus(f)).ok).toBe(false);
    expect(await bridgePrint(new Uint8Array([1]), 'P', f)).toEqual({ ok: false, error: 'The print helper is not running on this computer.' });
  });
  it('sends the bytes to the named printer and counts what came back', async () => {
    let seen;
    const f = async (url, init) => { seen = { url, init }; return res(200, { ok: true, bytes: 3 }); };
    expect(await bridgePrint(new Uint8Array([27, 64, 10]), 'Black Copper BC-85AC (USB)', f)).toEqual({ ok: true });
    expect(seen.url).toBe('http://127.0.0.1:17777/print?printer=Black%20Copper%20BC-85AC%20(USB)');
    expect(seen.init.method).toBe('POST');
    expect([...seen.init.body]).toEqual([27, 64, 10]);
  });
  it('never reports success for a short or refused job', async () => {
    expect((await bridgePrint(new Uint8Array(5), 'P', async () => res(200, { ok: true, bytes: 4 }))).ok).toBe(false);
    expect(await bridgePrint(new Uint8Array(5), 'P', async () => res(500, { ok: false, error: 'Cannot open the printer (Windows error 1801)' }))).toEqual({ ok: false, error: 'Cannot open the printer (Windows error 1801)' });
    expect((await bridgePrint(new Uint8Array(5), '', async () => res(200, { ok: true, bytes: 5 }))).ok).toBe(false);
    expect((await bridgePrint(new Uint8Array(0), 'P', async () => res(200, { ok: true, bytes: 0 }))).ok).toBe(false);
  });
  it('remembers the printer on this device, and survives no storage', () => {
    const mem = {}; const store = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } };
    expect(loadDirectSettings(store)).toEqual(DEFAULT_DIRECT);
    saveDirectSettings({ printer: 'BC-85AC', cols: 45, enabled: true }, store);
    expect(loadDirectSettings(store)).toMatchObject({ printer: 'BC-85AC', cols: 45, enabled: true, mode: 'text' });
    expect(loadDirectSettings(null)).toEqual(DEFAULT_DIRECT);
    expect(saveDirectSettings({}, null)).toBe(false);
  });
});
