import { describe, it, expect, vi } from 'vitest';
import { sendToShop, claimJob, runJob, toBase64, fromBase64, isStale, JOB_TTL_MS } from './printQueue';

// A tiny database: one map of documents, listeners told after every change.
const makeFs = ({ deny = false } = {}) => {
  const docs = new Map(); const listeners = new Map();
  const snap = (ref) => ({ exists: () => docs.has(ref.id), data: () => docs.get(ref.id) });
  const tell = (id) => (listeners.get(id) || []).forEach(f => Promise.resolve().then(() => f(snap({ id }))));
  const fs = {
    docs,
    doc: (_db, _c, id) => ({ id }),
    setDoc: async (ref, v) => { if (deny) { const e = new Error('no'); e.code = 'permission-denied'; throw e; } docs.set(ref.id, v); tell(ref.id); },
    deleteDoc: async (ref) => { docs.delete(ref.id); tell(ref.id); },
    onSnapshot: (ref, f) => { listeners.set(ref.id, [...(listeners.get(ref.id) || []), f]); Promise.resolve().then(() => f(snap(ref))); return () => listeners.delete(ref.id); },
    runTransaction: async (_db, fn) => fn({ get: async (r) => snap(r), set: (r, v) => fs.setDoc(r, v), delete: (r) => fs.deleteDoc(r) }),
  };
  return fs;
};
const bytes = Uint8Array.from({ length: 70000 }, (_, i) => i % 256);
const send = (fs, over = {}) => sendToShop({ fs, db: {}, bytes, title: 'Invoice INV-1', uid: 'u1', byName: 'Ali', id: 'j1', now: 1000, waitMs: 60, ...over });

describe('print at shop', () => {
  it('bytes survive the trip to text and back', () => {
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
  });

  it('the station prints exactly what the phone sent, once, and the phone hears it', async () => {
    const fs = makeFs(); const print = vi.fn(async () => ({ ok: true }));
    const phone = send(fs, { waitMs: 500 });
    await new Promise(r => setTimeout(r, 10));
    const [a, b] = await Promise.all([runJob({ fs, db: {}, id: 'j1', print, now: 1100 }), runJob({ fs, db: {}, id: 'j1', print, now: 1100 })]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    expect(print).toHaveBeenCalledTimes(1);
    expect(print.mock.calls[0][0]).toEqual(bytes);
    expect(await phone).toEqual({ ok: true });
    await new Promise(r => setTimeout(r, 10));
    expect(fs.docs.size).toBe(0);                       // the phone clears its own job
  });

  it('a printer fault reaches the phone', async () => {
    const fs = makeFs(); const phone = send(fs, { waitMs: 500 });
    await new Promise(r => setTimeout(r, 10));
    await runJob({ fs, db: {}, id: 'j1', print: async () => ({ ok: false, error: 'Out of paper.' }), now: 1100 });
    expect(await phone).toEqual({ ok: false, error: 'The shop printer did not print: Out of paper.' });
  });

  it('nobody answering cancels the job, so it can never print later', async () => {
    const fs = makeFs();
    const r = await send(fs);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/did not answer, so nothing was printed/);
    expect(fs.docs.size).toBe(0);
    expect(await claimJob({ fs, db: {}, id: 'j1', now: 1100 })).toBe(null);
  });

  it('a job older than the limit is thrown away, not printed', async () => {
    const fs = makeFs(); fs.docs.set('old', { status: 'queued', data: '', createdAt: 0 });
    expect(isStale(fs.docs.get('old'), JOB_TTL_MS + 1)).toBe(true);
    expect(await claimJob({ fs, db: {}, id: 'old', now: JOB_TTL_MS + 1 })).toBe(null);
    expect(fs.docs.has('old')).toBe(false);
  });

  it('refuses when offline, empty or too long, and explains unpublished rules', async () => {
    expect((await send(makeFs(), { online: false })).error).toMatch(/offline/);
    expect((await send(makeFs(), { bytes: new Uint8Array(0) })).error).toBe('Nothing to print.');
    expect((await send(makeFs(), { bytes: new Uint8Array(800000) })).error).toMatch(/too long/);
    expect((await send(makeFs({ deny: true }))).error).toMatch(/database rules have not been published/);
  });
});
