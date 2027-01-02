/* global document, localStorage, window -- used inside page.evaluate, which runs in the browser */
// The direct thermal route against the preview it is printed from, for every thermal document.
//
//   npx vite --config tools/ui-preview/vite.config.mjs --port 5174
//   node tools/ui-preview/direct-check.mjs [outDir]
//
// With sharp printing switched on and a stand-in for the helper, it presses the real Print button
// and reads the bytes that would reach the printer. It fails when:
//   - a figure on the on-screen receipt (anything with a thousands comma) is missing from the paper,
//   - a line is wider than the printer's grid, or the job says undefined / NaN,
//   - Print opens the browser's window as well, or sends anything but one job;
// and, with the helper stopped, when Print does not fall back to the browser's window.
// With an outDir it also saves each job (.bin) for escpos-preview.mjs to draw.
import fs from 'node:fs';
import { Buffer } from 'node:buffer';
import { createRequire } from 'node:module';
const { chromium } = await import('playwright').catch(() => createRequire(import.meta.url)('playwright'));

const outDir = process.argv[2] || '';
const DOCS = [['invoice', 4], ['invoice', 10], ['invoice', 30], ['estimate', 4], ['creditnote', 3], ['dispatch', 6], ['receipt', 0], ['ledger', 0], ['ledger&detailed=1', 0], ['aging', 0]];
const BASE = 'http://localhost:5174/tools/ui-preview/docs.html';

// Bytes to the text lines the printer would print (pictures and commands dropped), with each line's width in dots.
const decode = (b) => {
  const lines = []; let cur = '', dots = 0, cw = 12, w = 1, i = 0;
  while (i < b.length) {
    const c = b[i], n = b[i + 1];
    if (c === 0x0a) { lines.push({ text: cur, dots }); cur = ''; dots = 0; i++; }
    else if (c === 0x1b && n === 0x40) i += 2;
    else if (c === 0x1b && n === 0x4d) { cw = b[i + 2] ? 9 : 12; i += 3; }
    else if (c === 0x1d && n === 0x21) { w = (b[i + 2] >> 4) + 1; i += 3; }
    else if (c === 0x1b || (c === 0x1d && (n === 0x42))) i += 3;
    else if (c === 0x1d && (n === 0x4c || n === 0x57 || n === 0x56)) i += 4;
    else if (c === 0x1d && n === 0x76) { i += 8 + (b[i + 4] + 256 * b[i + 5]) * (b[i + 6] + 256 * b[i + 7]); lines.push({ text: '[picture]', dots: 0 }); }
    else { cur += String.fromCharCode(c); dots += cw * w; i++; }
  }
  return lines;
};

const browser = await chromium.launch();
let failures = 0;
const fail = (doc, msg) => { failures++; console.log(`  FAIL ${doc}: ${msg}`); };

const open = async (type, items, helperUp) => {
  const page = await browser.newPage({ viewport: { width: 900, height: 1000 } });
  const jobs = [];
  await page.route('http://127.0.0.1:17777/**', async (route) => {
    if (!helperUp) return route.abort('connectionrefused');
    const req = route.request();
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Content-Type': 'application/json' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const body = req.postDataBuffer() || Buffer.alloc(0);
    jobs.push(body);
    return route.fulfill({ status: 200, headers, body: JSON.stringify({ ok: true, bytes: body.length }) });
  });
  await page.addInitScript(() => {
    localStorage.setItem('kt.thermal.direct', JSON.stringify({ enabled: true, printer: 'BC-85AC', cols: 48 }));
    window.__popups = 0; window.__blocks = [];
    // What the picture blocks say (masthead, balance bar): they reach the printer as dots, not letters.
    window.__ktDirectLines = (ops) => { window.__blocks = ops.filter(o => o.block).map(o => (o.block.note ? JSON.stringify(o.block.note) : Object.values(o.block).join(' '))); };
    window.open = () => { window.__popups++; return { document: { open() {}, write() {}, close() {} }, focus() {}, print() {}, close() {} }; };
  });
  await page.goto(`${BASE}?type=${type}&format=thermal&items=${items}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  return { page, jobs };
};
const pressPrint = async (page) => { await page.locator('button:has-text("Print") >> visible=true').first().click(); await page.waitForTimeout(900); };

for (const [type, items] of DOCS) {
  const name = `${type.replace(/\W+/g, '-')}${items ? `-${items}` : ''}`;
  const { page, jobs } = await open(type, items, true);
  const screen = await page.evaluate(() => document.getElementById('print-document')?.innerText || '');
  await pressPrint(page);
  const popups = await page.evaluate(() => window.__popups);
  if (jobs.length !== 1) fail(name, `${jobs.length} jobs sent, expected 1`);
  if (popups !== 0) fail(name, 'the browser print window opened as well');
  if (jobs.length) {
    const lines = decode(jobs[0]);
    const blocks = await page.evaluate(() => window.__blocks);
    const text = [...lines.map(l => l.text), ...blocks.map(b => `[picture says] ${b}`)].join('\n');
    if (/undefined|NaN|\[object/.test(text)) fail(name, 'undefined / NaN on paper');
    lines.filter(l => l.dots > 576).forEach(l => fail(name, `line wider than the head (${l.dots} dots): "${l.text}"`));
    const missing = [...new Set(screen.match(/\d{1,3}(?:,\d{3})+/g) || [])].filter(f => !text.includes(f));
    if (missing.length) fail(name, `figures on screen but not on paper: ${missing.join('  ')}`);
    // The dispatch note, invoice and estimate are drawn: every row on screen must be a drawn row with the same name and quantity.
    if (type === 'dispatch' || type === 'invoice' || type === 'estimate') {
      const rows = await page.evaluate(() => [...document.querySelectorAll('#print-document tbody tr')].map(tr => [...tr.cells].map(td => td.innerText.trim())));
      const drawn = blocks.filter(b => b.startsWith('{')).map(b => JSON.parse(b)).filter(n => n.part === 'item' || n.part === 'billItem');
      const lost = rows.filter(([item, qty], i) => !drawn[i] || !item.startsWith(drawn[i].name.replace(' (Bonus)', '')) || parseFloat(qty) !== Number(drawn[i].qty));
      if (!rows.length || rows.length !== drawn.length || lost.length) fail(name, `rows that differ from the screen (${rows.length} on screen, ${drawn.length} drawn): ${JSON.stringify(lost)}`);
    }
    const pictures = lines.filter(l => l.text === '[picture]').length;
    console.log(`${name}: ${lines.length} lines, ${pictures} picture rows, ${jobs[0].length} bytes, ${(screen.match(/\d{1,3}(?:,\d{3})+/g) || []).length} figures checked`);
    if (outDir) { fs.mkdirSync(outDir, { recursive: true }); fs.writeFileSync(`${outDir}/${name}.bin`, jobs[0]); fs.writeFileSync(`${outDir}/${name}.txt`, text); }
  }
  await page.close();
}

// Helper stopped: Print must still print, the usual way.
{
  const { page, jobs } = await open('invoice', 4, false);
  await pressPrint(page);
  const popups = await page.evaluate(() => window.__popups);
  if (popups !== 1 || jobs.length) fail('fallback', `helper stopped: ${popups} browser windows, ${jobs.length} jobs (expected 1 and 0)`);
  else console.log('fallback: helper stopped, the browser print window opened once');
  await page.close();
}
await browser.close();
console.log(failures ? `\n${failures} failure(s)` : '\nall documents reconcile');
process.exit(failures ? 1 : 0);
