import { useEffect, useState } from 'react';
import { loadDirectSettings, bridgePrint, DIRECT_CHANGED } from '../lib/printBridge';
import { COLLECTION, runJob } from '../lib/printQueue';

// Runs on the shop computer only: while its "prints jobs sent from phones" switch is on, watch the queued jobs
// and print them on its own printer. The query holds queued jobs only, so it costs next to nothing when idle.
export const usePrintStation = ({ fs, db, uid, showToast }) => {
  const [cfg, setCfg] = useState(() => loadDirectSettings());
  useEffect(() => {
    const reload = () => setCfg(loadDirectSettings());
    window.addEventListener(DIRECT_CHANGED, reload);
    window.addEventListener('storage', reload);
    return () => { window.removeEventListener(DIRECT_CHANGED, reload); window.removeEventListener('storage', reload); };
  }, []);
  const on = !!(uid && cfg.station && cfg.printer);
  useEffect(() => {
    if (!on) return undefined;
    let chain = Promise.resolve();              // one at a time, in the order they were sent
    const seen = new Set();
    return fs.onSnapshot(fs.query(fs.collection(db, COLLECTION), fs.where('status', '==', 'queued')), (snap) => {
      const queued = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(j => j.status === 'queued' && !seen.has(j.id));
      queued.sort((a, b) => a.createdAt - b.createdAt).forEach(({ id }) => {
        seen.add(id);
        chain = chain.then(async () => {
          const done = await runJob({ fs, db, id, print: (bytes) => bridgePrint(bytes, loadDirectSettings().printer) });
          if (!done) return;
          if (done.result.ok) showToast(`Printed ${done.job.title} for ${done.job.byName || 'a phone'}`);
          else showToast(`Could not print ${done.job.title}: ${done.result.error}`, 'error');
          // The phone deletes its job once it has read the result; this clears one whose phone went away.
          setTimeout(() => Promise.resolve(fs.deleteDoc(fs.doc(db, COLLECTION, id))).catch(() => {}), 60000);
        }).catch(() => { seen.delete(id); });
      });
    }, () => showToast('This computer cannot receive phone prints: publish the new database rules.', 'error'));
  }, [on]);
};
