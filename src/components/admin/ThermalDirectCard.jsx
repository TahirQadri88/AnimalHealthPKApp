// Settings card for sharp thermal printing: finds the helper on this computer, picks the printer,
// and prints the test pieces (calibration strip, then the same sample receipt two ways).
//
// Step 1 of the direct route: nothing here changes how receipts print today. It exists to measure
// the real printer before the Print button is pointed at it.
import { useState, useEffect } from 'react';
import { Printer, RefreshCw, Download, CheckCircle2, AlertTriangle } from 'lucide-react';
import { bridgeStatus, bridgePrint, loadDirectSettings, saveDirectSettings } from '../../lib/printBridge';
import { calibrationJob, SAMPLE_RECEIPT, drawReceiptCanvas } from '../../lib/thermalTest';
import { layoutReceipt, encodeReceipt } from '../../lib/thermalText';
import { escpos, packBits } from '../../lib/escpos';
import { fontSampleJob } from '../../lib/fontSamples';
import { drawBlock, loadBlockFonts } from '../../lib/thermalBlocks';

// A likely receipt printer by name, so the right one is usually chosen already.
const looksThermal = (name) => /bc[- ]?8|black ?copper|pos|thermal|receipt|80mm|58mm|xp-|tm-t/i.test(name || '');

export const ThermalDirectCard = ({ showToast = () => {} }) => {
  const [status, setStatus] = useState({ checking: true });
  const [cfg, setCfg] = useState(() => loadDirectSettings());
  const [busy, setBusy] = useState('');
  const [last, setLast] = useState(null);

  const update = (patch) => setCfg(prev => { const next = { ...prev, ...patch }; saveDirectSettings(next); return next; });
  const check = async () => {
    setStatus({ checking: true });
    const s = await bridgeStatus();
    setStatus(s);
    if (s.ok && s.printers.length) {
      const names = s.printers.map(p => p.name);
      setCfg(prev => {
        if (prev.printer && names.includes(prev.printer)) return prev;
        const guess = s.printers.find(p => looksThermal(p.name)) || s.printers.find(p => p.isDefault) || s.printers[0];
        const next = { ...prev, printer: guess.name }; saveDirectSettings(next); return next;
      });
    }
  };
  useEffect(() => { check(); }, []);

  const send = async (what, makeBytes) => {
    setBusy(what); setLast(null);
    let r;
    try { r = await bridgePrint(await makeBytes(), cfg.printer); }
    catch (e) { r = { ok: false, error: 'Could not prepare the test print.' }; }
    setBusy(''); setLast({ what, ...r });
    showToast(r.ok ? `${what} sent to the printer` : r.error, r.ok ? 'success' : 'error');
  };
  const printCalibration = () => send('Calibration strip', () => calibrationJob());
  const printLetters = () => send('Sample in printer letters', () => encodeReceipt(layoutReceipt(SAMPLE_RECEIPT, cfg.cols), { leftDots: cfg.leftDots, widthDots: cfg.widthDots }));
  const printFonts = () => send('Font comparison', async () => { await loadBlockFonts(); return fontSampleJob(drawBlock); });
  const printPicture = () => send('Sample as exact-dot picture', () => {
    const W = cfg.widthDots > 0 ? cfg.widthDots : cfg.cols * 12;
    const canvas = drawReceiptCanvas(SAMPLE_RECEIPT, W);
    const px = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    return escpos().init().raster(packBits(px, canvas.width, canvas.height), canvas.width, canvas.height).feed(3).cut().bytes();
  });

  const base = 'h-11 px-4 rounded-lg border text-sm font-medium disabled:opacity-50 flex items-center justify-center gap-2';
  const btn = `${base} border-kt-line bg-white text-kt-ink hover:bg-kt-raised`;
  const primary = `${base} border-kt-primary bg-kt-primary text-white hover:bg-kt-primary/90`;
  return (
    <div data-thermal-direct="1" className="bg-white rounded-xl p-5 border border-kt-line">
      <h3 className="font-semibold text-kt-ink text-base mb-1 flex items-center gap-2"><Printer size={16} strokeWidth={1.5} /> Sharp thermal printing</h3>
      <p className="text-sm text-kt-sub mb-4">
        Prints receipts straight to the thermal printer, in the printer&apos;s own letters, the way the old software did.
        It needs a small helper on the Windows computer the printer is plugged into. Your receipts print as before until you switch it on below.
      </p>

      {status.checking && <p className="text-sm text-kt-sub">Looking for the print helper on this computer…</p>}

      {!status.checking && !status.ok && (
        <div className="space-y-3">
          <p className="text-sm text-kt-ink flex items-start gap-2"><AlertTriangle size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 text-kt-amber" /> The print helper is not running on this computer.</p>
          <ol className="text-sm text-kt-sub list-decimal pl-5 space-y-1">
            <li>On the Windows computer with the thermal printer, open this page in Chrome or Edge.</li>
            <li>Download the helper below. If the browser warns about the file, choose <span className="font-medium text-kt-ink">Keep</span>.</li>
            <li>Double-click the downloaded file. If Windows shows &quot;Windows protected your PC&quot;, choose <span className="font-medium text-kt-ink">More info</span>, then <span className="font-medium text-kt-ink">Run anyway</span>.</li>
            <li>When the black window says &quot;Installed and running&quot;, come back here and press Check again.</li>
            <li>If the browser asks to let this site reach devices or apps on this computer or the local network, choose <span className="font-medium text-kt-ink">Allow</span>.</li>
          </ol>
          <div className="flex flex-wrap gap-2">
            <a href="print-bridge/KhyberPrintBridge-Setup.bat?v=1.0" download className={primary}><Download size={16} strokeWidth={1.5} /> Download the helper</a>
            <button type="button" onClick={check} className={btn}><RefreshCw size={16} strokeWidth={1.5} /> Check again</button>
          </div>
        </div>
      )}

      {!status.checking && status.ok && (
        <div className="space-y-4">
          <p className="text-sm text-kt-ink flex items-center gap-2"><CheckCircle2 size={16} strokeWidth={1.5} className="text-kt-green" /> Print helper found (version {status.version}).</p>
          {status.printers.length === 0 ? <p className="text-sm text-kt-red">Windows reports no printers on this computer.</p> : (
            <>
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="block text-xs font-medium text-kt-sub mb-1.5">Thermal printer</span>
                  <select value={cfg.printer} onChange={e => update({ printer: e.target.value })} className="w-full h-11 px-3 bg-white border border-kt-line rounded-lg text-sm text-kt-ink">
                    {status.printers.map(p => <option key={p.name} value={p.name}>{p.name}{p.isDefault ? ' (default)' : ''}</option>)}
                  </select>
                </label>
                <label className="block">
                  <span className="block text-xs font-medium text-kt-sub mb-1.5">Characters per line (from the calibration strip)</span>
                  <select value={cfg.cols} onChange={e => update({ cols: Number(e.target.value) })} className="w-full h-11 px-3 bg-white border border-kt-line rounded-lg text-sm text-kt-ink">
                    {[48, 47, 46, 45, 44, 43, 42, 40, 36, 32].map(n => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
              </div>
              <div className="grid sm:grid-cols-2 gap-2">
                <button type="button" disabled={!!busy} onClick={printCalibration} className={btn}>1. Calibration strip</button>
                <button type="button" disabled={!!busy} onClick={printLetters} className={btn}>2. Sample: printer letters</button>
                <button type="button" disabled={!!busy} onClick={printPicture} className={btn}>3. Sample: exact-dot picture</button>
                <button type="button" data-font-samples="1" disabled={!!busy} onClick={printFonts} className={btn}>4. Font comparison</button>
              </div>
              <p className="text-xs text-kt-sub">Strip 1 tells the true width the printer can reach; 2 and 3 compare two ways of printing. Number 4 prints one bill table in four kinds of letter: send a clear photo of it with the number you like best.</p>
            </>
          )}
          {status.printers.length > 0 && (
            <label className="flex items-start gap-3 p-3 rounded-lg border border-kt-line bg-kt-raised cursor-pointer">
              <input type="checkbox" data-direct-switch="1" checked={!!cfg.enabled} onChange={e => update({ enabled: e.target.checked })} className="mt-0.5 h-5 w-5 shrink-0 accent-kt-primary" />
              <span className="text-sm text-kt-ink">
                <span className="font-medium block">Use sharp printing for thermal Print on this computer</span>
                <span className="text-kt-sub">When on, the Print button on a thermal document sends the new sharp layout straight to the printer above. If the helper does not answer, it prints the usual way. Turn it off to go back at once.</span>
              </span>
            </label>
          )}
          {status.printers.length > 0 && (
            <label className="flex items-start gap-3 p-3 rounded-lg border border-kt-line bg-kt-raised cursor-pointer">
              <input type="checkbox" data-station-switch="1" checked={!!cfg.station} onChange={e => update({ station: e.target.checked })} className="mt-0.5 h-5 w-5 shrink-0 accent-kt-primary" />
              <span className="text-sm text-kt-ink">
                <span className="font-medium block">This computer prints jobs sent from phones</span>
                <span className="text-kt-sub">Turn on at the shop computer only. A receipt sent with &quot;Print at shop&quot; then comes out of the printer above, while the app is open here.</span>
              </span>
            </label>
          )}
          {busy && <p className="text-sm text-kt-sub">Sending: {busy}…</p>}
          {last && <p className={`text-sm ${last.ok ? 'text-kt-green' : 'text-kt-red'}`}>{last.ok ? `${last.what}: sent to the printer.` : `${last.what}: ${last.error}`}</p>}
          <button type="button" onClick={check} className="text-sm text-kt-sub underline underline-offset-2 min-h-11">Check the helper again</button>
        </div>
      )}
    </div>
  );
};
