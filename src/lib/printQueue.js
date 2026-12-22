// "Print at shop": a phone cannot reach the USB thermal printer, so it saves the printer job in the database and
// the shop computer, which can, prints it. Pure: the database functions are handed in, so all of it is testable.
//
//   phone    sendToShop   writes a 'queued' job and watches it
//   station  claimJob     queued -> printing, in a transaction, so two open tabs cannot both print it
//   station  finishJob    -> done | failed; the phone reads the result and deletes the job
//
// A job nobody picks up is cancelled by the phone after WAIT_MS, and a station never prints one older than
// JOB_TTL_MS, so a slip cannot come out hours later by surprise.

export const COLLECTION = 'printJobs';
export const WAIT_MS = 20000;
export const JOB_TTL_MS = 10 * 60 * 1000;
export const MAX_DATA = 900000;            // a Firestore document holds about 1 MB

export const toBase64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.slice(i, i + 0x8000));
  return btoa(s);
};
export const fromBase64 = (data) => Uint8Array.from(atob(data), c => c.charCodeAt(0));

export const isStale = (job, now = Date.now()) => !(now - Number(job?.createdAt) < JOB_TTL_MS);

const within = (promise, ms) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);

const why = (e) => (e?.code === 'permission-denied'
  ? 'Printing from the phone is not set up yet: the new database rules have not been published.'
  : 'Could not reach the server. Check the internet connection and try again.');

// Take the job back if no one has started on it. True when it was cancelled.
const cancelIfQueued = (fs, db, ref) => fs.runTransaction(db, async (tx) => {
  const snap = await tx.get(ref);
  if (!snap.exists() || snap.data().status !== 'queued') return false;
  tx.delete(ref);
  return true;
});

/** @returns {Promise<{ok: boolean, error?: string}>} never throws */
export const sendToShop = async ({ fs, db, bytes, title, uid, byName, online = true, waitMs = WAIT_MS, now = Date.now(), id }) => {
  if (!online) return { ok: false, error: 'This phone is offline. Connect to the internet and try again.' };
  if (!bytes || !bytes.length) return { ok: false, error: 'Nothing to print.' };
  const data = toBase64(bytes);
  if (data.length > MAX_DATA) return { ok: false, error: 'This document is too long to send from the phone.' };
  const ref = fs.doc(db, COLLECTION, id || `${now}-${Math.random().toString(36).slice(2, 8)}`);
  try {
    await within(fs.setDoc(ref, { status: 'queued', data, title: String(title || ''), uid: String(uid || ''), byName: String(byName || ''), createdAt: now }), waitMs);
  } catch (e) {
    // A write left in the phone's queue would print whenever the phone reconnected: withdraw it.
    try { await within(fs.deleteDoc(ref), 2000); } catch { /* queued behind the write, so it cancels it */ }
    return { ok: false, error: why(e) };
  }

  return new Promise((resolve) => {
    let done = false, timer = null, stop = null;
    const finish = (result) => {
      if (done) return;
      done = true; clearTimeout(timer); if (stop) stop();
      resolve(result);
    };
    const giveUp = async () => {
      let cancelled = false;
      try { cancelled = await cancelIfQueued(fs, db, ref); } catch { /* left for the station's age limit */ }
      if (done) return;
      if (cancelled) finish({ ok: false, error: 'The shop computer did not answer, so nothing was printed. Check that the app is open there and the print switch is on.' });
      else timer = setTimeout(() => finish({ ok: false, error: 'The shop computer took the job but has not confirmed it. Check the printer before printing again.' }), waitMs);
    };
    stop = fs.onSnapshot(ref, (snap) => {
      if (!snap.exists()) return;
      const job = snap.data();
      if (job.status !== 'done' && job.status !== 'failed') return;
      finish(job.status === 'done' ? { ok: true } : { ok: false, error: `The shop printer did not print: ${job.error || 'unknown error'}` });
      Promise.resolve(fs.deleteDoc(ref)).catch(() => {});
    }, (e) => finish({ ok: false, error: why(e) }));
    if (done && stop) stop();
    else timer = setTimeout(giveUp, waitMs);
  });
};

/** Station side. Returns the job when this computer is the one to print it, otherwise null. */
export const claimJob = async ({ fs, db, id, now = Date.now() }) => {
  const ref = fs.doc(db, COLLECTION, id);
  return fs.runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists() || snap.data().status !== 'queued') return null;
    const job = snap.data();
    if (isStale(job, now)) { tx.delete(ref); return null; }
    tx.set(ref, { ...job, status: 'printing' });
    return job;
  });
};

export const finishJob = ({ fs, db, id, job, result }) => fs.setDoc(fs.doc(db, COLLECTION, id), {
  ...job, data: '', status: result.ok ? 'done' : 'failed', error: result.ok ? '' : String(result.error || ''),
});

/** Claim, print, report. `print(bytes)` is the helper call on this computer. */
export const runJob = async ({ fs, db, id, print, now }) => {
  const job = await claimJob({ fs, db, id, now });
  if (!job) return null;
  let result;
  try { result = await print(fromBase64(job.data)); }
  catch { result = { ok: false, error: 'Could not send it to the printer.' }; }
  await finishJob({ fs, db, id, job, result });
  return { job, result };
};
