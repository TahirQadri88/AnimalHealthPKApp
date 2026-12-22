/* global window, Storage */
// "Print at shop", end to end: one page stands for the phone, one for the shop computer with its switch on, and
// a stand-in for the print helper receives the bytes. Run with the preview server on port 5174.
import fs from 'node:fs';
import { Buffer } from 'node:buffer';
import { createRequire } from 'node:module';
const { chromium } = await import('playwright').catch(() => createRequire(import.meta.url)('playwright'));
const out = process.argv[2] || '';
const BASE = 'http://localhost:5174/tools/ui-preview/app.html';
const KEY = 'kt.thermal.direct';
const browser = await chromium.launch();
let failures = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failures++; };

const open = async (ctx, settings, width = 390) => {
  const page = await ctx.newPage(); await page.setViewportSize({ width, height: 844 });
  page.errors = []; page.on('pageerror', e => page.errors.push(e.message));
  // The two pages share one browser storage, so each is told its own computer's print settings.
  await page.addInitScript(([key, value]) => {
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function getItem(k) { return k === key ? value : get.call(this, k); };
    window.__popups = 0; window.open = () => { window.__popups++; return null; };
  }, [KEY, settings ? JSON.stringify(settings) : null]);
  await page.goto(BASE, { waitUntil: 'networkidle' });
  return page;
};
const openDocument = async (page) => {
  await page.click('[data-sidenav="billing"] >> visible=true'); await page.waitForTimeout(500);
  await page.locator('button[title="Dispatch Note"] >> visible=true').first().click(); await page.waitForTimeout(600);
  const thermal = page.locator('button[aria-pressed]:has-text("Thermal")');
  if (await thermal.getAttribute('aria-pressed') !== 'true') { await thermal.click(); await page.waitForTimeout(400); }
};
const run = async (stationOn) => {
  const ctx = await browser.newContext();
  const jobs = [];
  await ctx.route('http://127.0.0.1:17777/**', async (route) => {
    const req = route.request();
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Content-Type': 'application/json' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const body = req.postDataBuffer() || Buffer.alloc(0); jobs.push({ body, url: req.url() });
    return route.fulfill({ status: 200, headers, body: JSON.stringify({ ok: true, bytes: body.length }) });
  });
  const station = await open(ctx, stationOn ? { station: true, printer: 'BC-85AC' } : {}, 1280);
  const phone = await open(ctx, null);
  await openDocument(phone);
  const button = phone.locator('[data-shop-print]');
  check(await button.count() === 1, 'the phone shows "Print at shop" on a thermal dispatch note');
  if (out && stationOn) await phone.screenshot({ path: `${out}/phone.png` });
  await button.click();
  await phone.waitForSelector('text=/Printed at the shop|did not answer/', { timeout: 40000 });
  const toast = await phone.locator('[role=status]').innerText();
  if (stationOn) {
    check(/Printed at the shop/.test(toast), `phone is told it printed (${toast})`);
    check(jobs.length === 1, `the helper received one job (${jobs.length})`);
    check(jobs[0]?.body.length > 2000 && jobs[0]?.body[0] === 0x1b && jobs[0]?.body[1] === 0x40, `it is a printer job (${jobs[0]?.body.length} bytes)`);
    check(/printer=BC-85AC/.test(jobs[0]?.url || ''), 'sent to the shop computer\'s own printer');
    if (out) fs.writeFileSync(`${out}/shop-job.bin`, jobs[0].body);
  } else {
    check(/nothing was printed/.test(toast), `with the switch off the phone is told nothing printed (${toast})`);
    check(jobs.length === 0, 'nothing reached the printer');
  }
  check(await phone.evaluate(() => window.__popups) === 0, 'the phone opened no print window');
  check(!phone.errors.length && !station.errors.length, `no page errors ${[...phone.errors, ...station.errors].join('; ')}`);
  await ctx.close();
};
await run(true);
await run(false);
await browser.close();
console.log(failures ? `\n${failures} failure(s)` : '\nall passed');
process.exit(failures ? 1 : 0);
