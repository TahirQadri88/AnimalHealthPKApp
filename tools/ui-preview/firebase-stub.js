// Stands in for src/firebase.js in the full-app preview. Same exports, backed by the sample
// data in memory: listeners fire with it, writes land in it and notify, so screens behave
// as they would against Firestore. Nothing reaches a network or a real database.
import * as data from './sample-data';
import { loginSlug, authEmailFor } from '../../src/lib/loginNames';

const store = {};
for (const [name, rows] of Object.entries(data)) if (Array.isArray(rows)) store[name] = new Map(rows.map(r => [String(r.id), r]));
const listeners = {};
const col = (n) => (store[n] ||= new Map());
const snapshotOf = (n) => {
  const docs = [...col(n)].map(([id, v]) => ({ id: String(id), data: () => v, metadata: { hasPendingWrites: false } }));
  return { metadata: { fromCache: false, hasPendingWrites: false }, docChanges: () => docs, forEach: (f) => docs.forEach(f), docs, size: docs.length, empty: !docs.length };
};
const notify = (n) => (listeners[n] || []).forEach(cb => cb(snapshotOf(n)));

export const db = { preview: true };
export const app = {};
export const firebaseConfig = {};
const user = { uid: new URLSearchParams(location.search).get('as') === 'staff' ? 'uid-staff' : 'uid-admin' };
export const auth = { currentUser: user };
export const collection = (_db, name) => ({ collection: name });
export const doc = (_db, name, id) => ({ collection: name, id: String(id) });
export const query = (ref) => ref;
export const where = () => null;
export const orderBy = () => null;
export const limit = () => null;
export const onSnapshot = (ref, opts, cb) => {
  const g = typeof opts === 'function' ? opts : cb;
  // A single document (ref.id) reports itself each time its collection changes.
  const f = ref.id ? () => g(docSnap(ref)) : g;
  (listeners[ref.collection] ||= []).push(f);
  setTimeout(() => f(snapshotOf(ref.collection)), 0);
  return () => { listeners[ref.collection] = listeners[ref.collection].filter(x => x !== f); };
};
const docSnap = (ref) => { const v = col(ref.collection).get(ref.id); return { id: ref.id, exists: () => !!v, data: () => v }; };
export const getDoc = async (ref) => docSnap(ref);
export const getDocs = async (ref) => snapshotOf(ref.collection);
// Every write is recorded on window.__writes for scripts (billing-flow.mjs counts them), and
// ?slow=<ms> delays each one, so a double tap has the time it would have on a real connection.
const slowMs = Number(new URLSearchParams(location.search).get('slow')) || 0;
const wire = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('kt-stub-printJobs') : null;
const share = (id) => { if (wire) wire.postMessage({ id, value: col('printJobs').get(id) || null }); };
export const setDoc = async (ref, value, opts = {}) => {
  (window.__writes ||= []).push({ collection: ref.collection, id: ref.id, value });
  if (slowMs) await new Promise(r => setTimeout(r, slowMs));
  const prev = col(ref.collection).get(ref.id);
  col(ref.collection).set(ref.id, opts.merge ? { ...prev, ...value } : value);
  notify(ref.collection);
  if (ref.collection === 'printJobs') share(ref.id);
};
export const deleteDoc = async (ref) => { col(ref.collection).delete(ref.id); notify(ref.collection); if (ref.collection === 'printJobs') share(ref.id); };
if (wire) wire.onmessage = ({ data }) => {
  if (data.value) col('printJobs').set(data.id, data.value); else col('printJobs').delete(data.id);
  notify('printJobs');
};
export const runTransaction = async (_db, fn) => fn({
  get: async (ref) => docSnap(ref),
  set: (ref, v) => setDoc(ref, v),
  update: (ref, v) => setDoc(ref, v, { merge: true }),
  delete: (ref) => deleteDoc(ref),
});
export const onAuthStateChanged = (_auth, cb) => { setTimeout(() => cb(user), 0); return () => {}; };
export const signOut = async () => {};
// Scripts steer sign-in from the page: window.__signInMs delays it (a real connection takes time, and a
// double press needs that time), window.__signInFail makes it refuse with a Firebase error code, and every
// attempt is counted on window.__signIns. Without them it signs in at once, as before.
export const signInWithEmailAndPassword = async () => {
  window.__signIns = (window.__signIns || 0) + 1;
  if (window.__signInMs) await new Promise(r => setTimeout(r, window.__signInMs));
  if (window.__signInFail) { const e = new Error('refused'); e.code = window.__signInFail; throw e; }
  return { user };
};
export const createUserWithEmailAndPassword = async () => ({ user: { uid: `uid-${Date.now()}` } });
export const getAuth = () => auth;
export const initializeApp = () => ({});
export const deleteApp = async () => {};
export { loginSlug, authEmailFor };
