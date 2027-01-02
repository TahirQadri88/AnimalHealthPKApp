import React, { useState, useRef, useEffect } from 'react';
import { FileDown, Printer, Share2, X, MessageCircle, Image, FileText } from 'lucide-react';
import { formatDateDisp, getLocalDateStr, APP_NAME } from '../helpers';
import { splitDispatchLine } from '../lib/packaging';
import { isCashSale } from '../lib/cashCustomer';
import { YELLOW, PASTURE, isBlockBackground } from './printTheme';
import { preloadDocFonts, getDocFontCss, DOC_FONT_STACK, DOC_FONT_STACK_LIVE } from '../lib/docFonts';
import { buildPdf, pageBreaks } from '../lib/pdfFile';
import { isIOS } from '../lib/platform';
import { staffPrintName } from '../lib/staffNames';
import { buildShareCaption } from '../lib/shareCaption';
import { scanTarget, dispatchMap, qrPath, qrSvgMarkup } from '../lib/mapLink';
import { buildThermalDoc, hasThermalDoc, encodeDoc } from '../lib/thermalDocs';
import { drawBlock, loadBlockFonts } from '../lib/thermalBlocks';
import { bridgePrint, loadDirectSettings } from '../lib/printBridge';
import { contactName } from '../lib/dispatchLayout';
import { billLines, closeLabel } from '../lib/accountLayout';
import { docImage, docStrips, docImageKey, hasDocImage } from '../lib/docImage';

// Format: 'thermal' | 'a5' | 'a4'
//
// ⚠️  THERMAL PRINT GEOMETRY — read CLAUDE.md ("Thermal receipt printing") before changing
//     any width, padding, @page size or viewport below. Those rules were established by
//     measurement after a long run of wrong fixes, and several look redundant but are not.
//
//     The three that cost the most:
//       • The BC-85AC head reaches ~68mm, NOT the 72mm its driver advertises.
//       • Size everything as a % of the page box. Absolute mm are silently rescaled by the
//         print pipeline (0.75x–1.0x observed), so mm-based fixes appear to do nothing.
//       • Never pin a px viewport on the popup — it stacks a second scale factor.
//
//     To re-measure on another printer: print tools/thermal-calibration.html.
// A4/A5 Image of a document longer than a page: 'separate' shares one page-shaped image per page,
// 'long' one tall image of all the pages. Either way pages are cut between rows, never through one.
const IMAGE_PAGES = 'separate';

// A customer's map link on a dispatch note is a code to scan, never a line of web address: Google's
// share links run to three lines nobody can read off a picture, let alone type.
//  - A4 and A5 draw the code in the document itself (see MAP_CAPTION below), so the preview, print, PDF
//    and image all agree.
//  - The thermal receipt's markup is locked byte for byte, so there the swap is made on the throwaway
//    COPY that an image or an iPhone PDF is captured from: the element that carries the link (it opens
//    with a map sign) is emptied and given the code. Nothing reaches the receipt's own markup or the
//    route to the printer.
const MAP_CAPTION = 'Scan for map location';
const swapMapLinkForQr = (root, px = 84) => {
  const el = [...root.querySelectorAll('div')].find(d => d.children.length === 0 && d.textContent.trim().startsWith('\u{1F5FA}'));
  if (!el) return false;
  const target = scanTarget(el.textContent.trim().replace(/^\u{1F5FA}\uFE0F?\s*/u, ''));
  const svg = target ? qrSvgMarkup(target, px) : '';
  if (!svg) return false;
  el.textContent = '';
  el.setAttribute('data-map-qr', '1');
  Object.assign(el.style, { display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px', wordBreak: 'normal', color: '#0f172a', fontSize: '9px', fontWeight: '800', letterSpacing: '0.6px', textTransform: 'uppercase', lineHeight: '1.3' });
  el.innerHTML = svg;
  const label = document.createElement('span'); label.textContent = MAP_CAPTION; el.appendChild(label);
  return true;
};

function PrintView({ printConfig, setPrintConfig, products, customers, getCustomerLedger, getCustomerBalance, showToast, appSettings, onPrintAtShop }) {
const { docType, format, data } = printConfig;
const biz = appSettings || {};
const bizName = biz.businessName || 'Khyber Traders';
const bizAppName = biz.appName || APP_NAME;
const bizTagline = biz.tagline || 'Wholesale Veterinary Pharmacy · Karachi';
const showOnDocs = biz.showBusinessNameOnDocs !== false;
const showOnReports = biz.showBusinessNameOnReports !== false;
// Settings offers two toggles — "Show on Invoices & Documents" and "Show on Reports" — but
// one renderer draws both, so the choice is made here. The reports flag used to be read
// into a variable and never used, which left that toggle doing nothing at all.
const showBizName = docType === 'report' ? showOnReports : showOnDocs;
// Phone, email and address are Settings fields under a heading that reads "Used on
// invoices, receipts, and all generated documents" — and nothing read them, so a customer
// holding an invoice had no way to call back or find the shop. Joined into one line, with
// only the fields that are filled in, so an unset field leaves no dangling separator.
const bizContact = [biz.phone, biz.email, biz.address]
  .map(v => String(v || '').trim())
  .filter(Boolean)
  .join('  ·  ');
// After "by": the label set for that login in Settings, else the login as the invoice stored it.
const byName = staffPrintName(biz, data?.salespersonName);
const isThermal = format === 'thermal';
const isA5 = format === 'a5';
// A4/A5 blocks are the app's green and yellow; the thermal roll keeps its measured yellow.
const BLK = isThermal ? YELLOW : PASTURE;
// The receivables aging report is a report, but it is a name-and-amount list rather than an
// analytics table, so it gets its own layout and is allowed onto the thermal roll.
const isAging = docType === 'report' && data?.view === 'Aging';
const aging = isAging ? (data.aging || {}) : null;
const agingBuckets = (aging && aging.buckets) || [];
const printRef = useRef(null);
// A counter sale is settled on the spot and handed over, so it opens on Bill Only: a
// running ledger on a walk-in account shows a balance that belongs to no one customer in
// particular. Everything else opens on the full ledger, as before. The toggle still
// decides — this is only where it starts, and it is re-evaluated per document because
// PrintView unmounts between them.
const [showPrevBal, setShowPrevBal] = useState(() => !isCashSale(printConfig?.data, customers));
// Keyboard: Escape closes the print view
useEffect(() => {
  const onKey = (e) => { if (e.key === 'Escape') setPrintConfig(null); };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}, []);
// The screen preview of an A4/A5 page is laid out at the page's real width and scaled down to fit a
// narrow screen. It used to reflow to the screen's width instead, so on a phone the preview was a
// different layout from the PDF and the image, which are always captured at 794px (A4) / 559px (A5).
// A wrapper does the scaling, never the document element: the print path and both captures read
// #print-document, and a zoom on it would travel into them.
// Have the typeface ready for the shared file before anyone taps Save / Share.
useEffect(() => { preloadDocFonts(); }, []);
const [viewW, setViewW] = useState(() => (typeof window === 'undefined' ? 1024 : window.innerWidth));
useEffect(() => {
  const onResize = () => setViewW(window.innerWidth);
  window.addEventListener('resize', onResize);
  return () => window.removeEventListener('resize', onResize);
}, []);
const pageW = isA5 ? 559 : 794;
const previewScale = !isThermal && viewW - 16 < pageW ? (viewW - 16) / pageW : 1;

// ── Helpers ───────────────────────────────────────────────────────────────
// Pre-built maps for fast, reliable product lookup (rebuilt each render when products change)
const _prodById   = new Map(products.map(p => [String(p.id), p]));
const _prodByName = new Map(products.map(p => [(p.name || '').toLowerCase().trim(), p]));
const _prodByWord = (() => {
  const m = new Map();
  products.forEach(p => {
    const w = (p.name || '').toLowerCase().trim().split(/\s+/)[0];
    if (w && w.length > 2 && !m.has(w)) m.set(w, p);
  });
  return m;
})();

const findProductUncached = (item) => {
  if (!item) return null;
  const idStr   = String(item.productId || '');
  const uidStr  = String(item.uniqueId  || '');
  const nameLower = (item.name || '').toLowerCase().trim();
  // 1. exact ID / uniqueId
  let p = (idStr  && _prodById.get(idStr))  || (uidStr && _prodById.get(uidStr)) || null;
  // 2. exact name (case-insensitive)
  if (!p && nameLower) p = _prodByName.get(nameLower) || null;
  // 3. prefix: product name starts with item name prefix (up to 10 chars)
  if (!p && nameLower) p = products.find(q => q.name?.toLowerCase().trim().startsWith(nameLower.slice(0, 10))) || null;
  // 4. first word match (most resilient for "Rexavil" ↔ "Rexavil 10ml" etc.)
  if (!p && nameLower) {
    const fw = nameLower.split(/\s+/)[0];
    if (fw && fw.length > 2) p = _prodByWord.get(fw) || null;
  }
  // 5. item name starts with product name prefix (reverse prefix)
  if (!p && nameLower) p = products.find(q => { const qn = (q.name||'').toLowerCase().trim(); return qn && nameLower.startsWith(qn.slice(0,10)); }) || null;
  if (!p && nameLower) console.warn('[PrintView] No product match:', item.name, '| id:', item.productId, '| pool:', products.length);
  return p;
};

// Memoised for the life of one render, keyed by the item object itself.
//
// getDispatchParts asks for the product on every call now, and the footer alone calls it
// three times per line. For a line that matches, that is three map lookups and harmless.
// For a line whose product has been deleted it is two full scans of the catalogue AND a
// console warning — five times per row, on every render, for as long as the note is open.
// The cache is rebuilt each render, so a product edited in another tab still lands.
const _prodCache = new Map();
const findProduct = (item) => {
  if (!item) return null;
  if (_prodCache.has(item)) return _prodCache.get(item);
  const p = findProductUncached(item);
  _prodCache.set(item, p);
  return p;
};
// The PRODUCT decides how it is packed, not the invoice.
//
// saveInvoice snapshots unit and unitsInBox onto every line, and this used to prefer that
// snapshot — so a line billed at ten per carton stayed at ten however the product was
// corrected afterwards, and there was no route for the correction to reach it. Neither the
// render-time enrichment below nor the Fix Invoice Units button helped: both only fill in a
// MISSING unit, never a stale one.
//
// Inverted, because these two fields are display-only. They decide the Packs / Bags / Loose
// split and the label beside a quantity, and touch no money at all — not price, not total,
// not the ledger, not the P&L. And a dispatch note is a picking document: it tells whoever
// is loading the vehicle what to put on it NOW, so the carton size the product has now is
// the right answer every time. A stale one misdirects the person doing the work.
//
// Price and costPrice stay snapshotted on the line, as they must — those are the terms of
// the sale and may never move.
//
// The snapshot remains the fallback, for a product that has been deleted or renamed beyond
// matching.
const getDispatchParts = (item) => {
  if (!item) return { qty: 0, uib: 1, boxes: 0, loose: 0, bags: 0 };
  const prod = findProduct(item);
  return splitDispatchLine({
    quantity: item.quantity,
    unitsInBox: prod?.unitsInBox || item.unitsInBox,
    unit: prod?.unit || item.unit,
    name: item.name,
  });
};

// Where a dispatch note's map code points, or ''. One answer for the document, the paper, the image and the messages.
const mapTarget = docType === 'dispatch' ? dispatchMap(data, customers) : '';
const withoutLinks = (s) => String(s || '').replace(/https?:\/\/\S+/gi, '').trim();

const safeStr = (s) => String(s ?? '').replace(/[^a-zA-Z0-9_\-]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');

const getFileName = () => {
  const custName = safeStr(data?.customerName || data?.title || 'Doc');
  const ref = safeStr(data?.id || '');
  const dateStr = (data?.date || getLocalDateStr()).replace(/-/g, '');
  const labels = { invoice: 'Invoice', dispatch: 'DispatchNote', receipt: 'Receipt', ledger: 'Ledger', report: 'Report', estimate: 'Estimate', creditnote: 'CreditNote' };
  const label = labels[docType] || 'Document';
  if (docType === 'ledger') {
    const start = (data?.dateRange?.start || '').replace(/-/g, '');
    const end = (data?.dateRange?.end || '').replace(/-/g, '');
    return `${label}_${custName}_${start}_${end}.pdf`;
  }
  if (docType === 'report') {
    const viewStr = safeStr(data?.view || 'Overview');
    const periodStr = data?.dateFilter === 'Custom' && data?.appliedFilters?.customStart
      ? `${(data.appliedFilters.customStart||'').replace(/-/g,'')}to${(data.appliedFilters.customEnd||'').replace(/-/g,'')}`
      : safeStr(data?.dateFilter || 'All');
    return `${label}_${viewStr}_${periodStr}.pdf`;
  }
  return `${label}_${ref}_${custName}_${dateStr}.pdf`;
};

// ── Caption for the native share sheet (WhatsApp shows it under a shared image) ──────────
// Laid out in lib/shareCaption.js from the figures already on screen.
const getShareCaption = () => {
  const dItems = docType === 'dispatch' ? safeItems : [];
  const parts = dItems.map(getDispatchParts);
  return buildShareCaption({
    docType, data, customers, heading: showBizName ? bizName : bizAppName, fmtDate: (v) => formatDateDisp(v) || '',
    showPrevBal, invoiceLedger: getInvoiceLedger(), creditLedger: docType === 'creditnote' ? getCreditNoteLedger() : null,
    dispatchTotals: {
      skus: dItems.length, units: dItems.reduce((s, i) => s + (Number(i.quantity) || 0), 0),
      packs: parts.reduce((s, x) => s + x.boxes, 0), bags: parts.reduce((s, x) => s + x.bags, 0), loose: parts.reduce((s, x) => s + x.loose, 0),
    },
    isAging, aging, fallback: getFileName().replace(/\.[^.]+$/, ''),
  });
};

// ── WhatsApp share text ────────────────────────────────────────────────────
const generateShareText = () => {
  if (!data) return '';
  // Plain WhatsApp text: bold for what a person looks for, blank lines between parts, no rules or
  // emoji. It used to open with the app's name, repeat a 28-character rule, and (for reports) read
  // fields that do not exist, so every name came out empty.
  const rs = (n) => `Rs. ${(Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  const d = (v) => formatDateDisp(v);
  const items = data.items || [];
  const lines = [];
  const add = (...l) => lines.push(...l);
  const head = (title) => add(`*${showBizName ? bizName : bizAppName}*`, `*${title}*`);
  const itemLine = (i, n, withRate = true) => {
    const qty = i.quantity || 0;
    if (i.isBonus) return `${n}. ${i.name} – ${qty} (free)`;
    return withRate ? `${n}. ${i.name} – ${qty} × ${rs(i.price)} = ${rs((i.price || 0) * qty)}` : `${n}. ${i.name} – ${qty}`;
  };

  if (docType === 'invoice') {
    const ledger = data.customerId ? getCustomerLedger(data.customerId) : null;
    let prevBal = 0;
    if (ledger && ledger.rows) {
      const idx = ledger.rows.findIndex(r => r.id === data.id);
      if (idx > 0) prevBal = ledger.rows[idx - 1]?.balance || 0;
      else if (idx === 0) prevBal = ledger.openingBal || 0;
      else prevBal = ledger.closingBal || 0;
    }
    const received = data.receivedAmount || 0;
    const total = data.total || 0;
    const delivery = Number(data.deliveryBilled) || 0;
    const discount = Number(data.discount) || 0;
    const savings = items.reduce((sum, i) => sum + (i.isBonus ? (i.originalPrice || 0) * (i.quantity || 0) : 0), 0);
    head(`Invoice ${data.id}`);
    add(d(data.date), '', `Customer: *${data.customerName}*`, '', '*Items*');
    items.forEach((i, k) => add(itemLine(i, k + 1)));
    add('');
    if (delivery > 0 || discount > 0) add(`Items: ${rs(total - delivery + discount)}`);
    if (delivery > 0) add(`Delivery: ${rs(delivery)}`);
    if (discount > 0) add(`Discount: -${rs(discount)}`);
    add(`*Current bill: ${rs(total)}*`);
    if (savings > 0) add(`You saved: ${rs(savings)}`);
    if (showPrevBal) {
      add('', `Previous balance: ${rs(prevBal)}`);
      if (received > 0) add(`Payment received: ${rs(received)}`);
      add(`*Balance due: ${rs(prevBal + total - received)}*`);
    } else if (received > 0) {
      add(`Payment received: ${rs(received)}`, `*Balance due: ${rs(total - received)}*`);
    }

  } else if (docType === 'estimate') {
    const itemsTotal = items.reduce((sum, i) => sum + (i?.isBonus ? 0 : (i?.price || 0) * (i?.quantity || 0)), 0);
    head('Price estimate');
    add(`Ref: ${data.id}`, d(data.date), '', `For: *${data.customerName}*`, '', '*Items*');
    items.forEach((i, k) => add(itemLine(i, k + 1)));
    add('');
    if ((data.deliveryBilled || 0) > 0) add(`Delivery: ${rs(data.deliveryBilled)}`);
    add(`*Estimated total: ${rs(itemsTotal + (data.deliveryBilled || 0))}*`, '',
      '_Rates and availability can change without notice. This estimate is for reference only and is not a final invoice._');

  } else if (docType === 'creditnote') {
    head('Credit note');
    add(`Ref: ${data.id}`, d(data.date), '', `Customer: *${data.customerName}*`);
    if (data.originalInvoiceId) add(`Original invoice: ${data.originalInvoiceId}`);
    add('', '*Items returned*');
    items.forEach((i, k) => add(`${k + 1}. ${i.name} – ${i.quantity || 0} × ${rs(i.price)} = ${rs((i.price || 0) * (i.quantity || 0))}`));
    add('', `*Total credit: ${rs(data.total)}*`);
    if (data.reason) add(`Reason: ${data.reason}`);
    add('', 'This amount has been credited to your account.');

  } else if (docType === 'dispatch') {
    head(`Dispatch note ${data.id}`);
    add(d(data.date), '', `Customer: *${data.customerName}*`);
    const cd = data.customerDetails || {};
    const contact = [contactName(cd.contactPerson), cd.phone].filter(Boolean).join(' · ');
    if (contact) add(contact);
    const _addrKey = data.deliveryAddressKey || 'address1';
    const _addr = _addrKey === 'address2' ? cd.address2 : cd.address1;
    const _map = mapTarget || (_addrKey === 'address2' ? cd.map2 : cd.map1);
    if (_addr) add(mapTarget ? withoutLinks(_addr) : _addr);
    if (_map) add(_map);
    add('', `Delivery by: *${data.vehicle || 'N/A'}*`);
    // Driven by what the invoice actually holds, not by hardcoded method names: a custom courier type
    // would otherwise lose its company, consignment number and booking person from the message.
    if (data.transportCompany || data.biltyNumber) add(`Transport: ${data.transportCompany || '-'}`, `Consignment no.: ${data.biltyNumber || '-'}`);
    if (data.driverName) add(`${data.transportCompany ? 'Booked by' : 'Rider / driver'}: ${data.driverName}${data.driverPhone ? ` (${data.driverPhone})` : ''}`);
    add('', '*Items to deliver*');
    items.forEach((i, k) => {
      const { qty: dQty, uib: dUib, boxes: dBoxes, loose: dLoose } = getDispatchParts(i);
      const dQtyStr = dUib <= 1 ? `${dQty}` : dBoxes > 0 && dLoose > 0 ? `${dQty} (${dBoxes} ${dBoxes===1?'Box':'Boxes'}, ${dLoose} Loose)` : dBoxes > 0 ? `${dQty} (${dBoxes} ${dBoxes===1?'Box':'Boxes'})` : `${dQty} (${dLoose} Loose)`;
      add(`${k + 1}. ${i.name}${i.isBonus ? ' (bonus)' : ''} – ${dQtyStr}`);
    });
    add('', `Total items: ${items.length}`, 'Please confirm receipt on delivery.');

  } else if (docType === 'receipt') {
    head('Payment receipt');
    add(`Ref: ${data.id}`, d(data.date), '', `Customer: *${data.customerName}*`, '',
      `*Amount received: ${rs(data.receivedAmount)}*`);
    if (data.note) add(`Mode: ${data.note}`);
    add(`Previous balance: ${rs(data.prevBalance)}`, `*Remaining balance: ${rs(data.newBalance)}*`, '', 'Thank you for your business.');

  } else if (docType === 'ledger') {
    const periodClosingBal = (data.openingBal || 0) + (data.totalDebit || 0) - (data.totalCredit || 0);
    head('Account statement');
    add(`Customer: *${data.customerName}*`);
    if (data.phone) add(data.phone);
    add(`Period: ${d(data.dateRange?.start)} to ${d(data.dateRange?.end)}`, '',
      `Opening balance: ${rs(data.openingBal)}`, `Total debits: ${rs(data.totalDebit)}`, `Total credits: ${rs(data.totalCredit)}`,
      `*Closing balance: ${rs(periodClosingBal)}*`);
    if (periodClosingBal > 0) add('', 'Please arrange payment at your earliest convenience.');

  } else if (isAging) {
    // A collection list read off a phone: worst debt first, buckets under each name, and the bucket
    // summary at the end so the total is the last thing on screen.
    const money = (n) => rs(Math.round(Number(n) || 0));
    head(data.title || 'Receivables aging');
    if (data.dateFilter) add(data.dateFilter);
    add('');
    const agingRows = aging.rows || [];
    agingRows.slice(0, 25).forEach((r, i) => {
      add(`${i + 1}. *${r.name}* – ${money(r.totalOutstanding)}`);
      const detail = [
        `oldest ${r.oldestAgeDays} days`,
        ...agingBuckets.filter(b => (r.buckets?.[b.key] || 0) > 0).map(b => `${b.label}: ${money(r.buckets[b.key])}`),
      ].join(' · ');
      add(`   ${detail}`);
      if (r.phone) add(`   Phone: ${r.phone}`);
    });
    if (agingRows.length > 25) add(`…and ${agingRows.length - 25} more`);
    add('');
    agingBuckets.forEach(b => add(`${b.label}: ${money(aging.totals?.[b.key])}`));
    add(`*Total outstanding: ${money(aging.grandTotal)}* (${aging.customerCount || agingRows.length} customers)`);

  } else if (docType === 'report') {
    head(data.title || 'Analytics report');
    add(`Period: ${data.dateFilter || 'All time'}`, '');
    if (data.view === 'Overview') {
      const st = data.stats || {};
      add('*Financial summary*', `Product sales: ${rs(st.productRevenue)}`, `Cost of goods: ${rs(st.totalCOGS)}`,
        `Gross margin: ${rs(st.grossMargin)}`, `Delivery billed: ${rs(st.deliveryBilled)}`, `Transport expenses: ${rs(st.transportExpense)}`,
        `Operational expenses: ${rs(st.totalExpenses)}`, `*Net profit: ${rs(st.netProfit)}*`);
    } else {
      add(`*${data.view}*`);
      const rows = data.rows || [];
      rows.slice(0, 10).forEach((r, i) => {
        const name = r['Product Name'] || r['Brand Name'] || r['Customer Name'] || r['Staff Name'] || r.Name || '–';
        const brand = r.Brand || r.Company || '';
        const qty = r['Qty Sold'] ?? r.Qty;
        const rev = r['Revenue (Rs)'] ?? r.Revenue;
        const gp = r['Gross Profit (Rs)'] ?? r['Outstanding (Rs)'] ?? r.GrossProfit ?? r.Amount;
        add(`${i + 1}. *${name}*${brand ? ` (${brand})` : ''}`);
        add(`   ${[qty !== undefined ? `Qty ${Number(qty).toLocaleString('en-US')}` : '', rev !== undefined ? `Revenue ${rs(rev)}` : '', gp !== undefined ? `${rev !== undefined ? 'Profit' : 'Amount'} ${rs(gp)}` : ''].filter(Boolean).join(' · ')}`);
      });
      if (rows.length > 10) add(`…and ${rows.length - 10} more`);
    }
  }

  // The letterhead's phone goes away with the business name, as on the document itself.
  if (showBizName && biz.phone) add('', `${bizName} · ${biz.phone}`);
  return encodeURIComponent(lines.join('\n'));
};

// ── Build standalone HTML doc (shared by print + share) ──────────────────
const buildHtmlDoc = (screenHide = false, colour = false) => {
  const element = document.getElementById('print-document');
  if (!element) return null;
  const clone = element.cloneNode(true);
  clone.removeAttribute('class');
  clone.removeAttribute('id'); // prevent injected app-CSS rules targeting #print-document from applying

  // THERMAL: pin dark backgrounds with inline !important so print CSS can
  // safely blanket-white everything else; clear light inline backgrounds
  // so they also get stripped to white by the print rule below.
  if (isThermal) {
    const parseRgb = s => { const m = (s || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/); return m ? [+m[1], +m[2], +m[3]] : null; };
    const lum = ([r, g, b]) => (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    clone.querySelectorAll('*').forEach(el => {
      const bg = el.style.background || el.style.backgroundColor;
      const rgb = parseRgb(bg);
      if (rgb && lum(rgb) < 0.45) {
        el.setAttribute('data-dk', '1');
        // inline !important beats any stylesheet !important — preserves dark bg
        el.style.setProperty('background-color', `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`, 'important');
        el.style.background = '';
      } else if (screenHide) {
        // Clear light inline backgrounds; print CSS rule will force white.
        // Only for the Print popup. The shared file is a screen document too: clearing these stripped
        // every yellow block from it, so it opened as outlines on white while the preview was yellow.
        // Printing that file is still black and white, because its @media print rules force white.
        el.style.background = '';
        el.style.backgroundColor = '';
      }
    });
  } else if (screenHide) {
    // A4/A5 print: tag the same dark slabs so the monochrome pass below can restore them
    // as black bars. Only six elements carry data-dk in the JSX, so without this every
    // table header — invoice items, ledger, report, aging — printed as plain text with no
    // bar, while the PDF (which clones the live document) kept it. Same document, two
    // different looks.
    //
    // Tagging ONLY. The thermal branch above is left exactly as it was: it additionally
    // pins backgrounds with !important because the receipt stylesheet blanket-whites
    // everything, and it keeps its own local colour maths so that this change cannot
    // reach the 68mm path at all.
    clone.querySelectorAll('*').forEach(el => {
      if (isBlockBackground(el.style.background || el.style.backgroundColor)) {
        el.setAttribute('data-dk', '1');
      }
    });
  }
  const paperW  = isThermal ? '80mm' : isA5 ? '148mm' : '210mm';
  // Thermal: 4mm side padding is a deliberate ink-free gutter, not decoration. Empirically
  // the container's right edge lands a millimetre or two past the print head, so anything
  // sitting flush against it loses its last character — the Net Balance box survived only
  // because its own 8px padding held the figure back. Insetting the contents means the
  // clipping eats blank padding instead of digits.
  const thermalPadX = '3mm';
  const padding = isThermal ? `0 ${thermalPadX}` : isA5 ? '20px' : '28px';
  // Thermal font: plain Arial, NOT Arial Black. On a 203 dpi 1-bit thermal head an
  // ultra-heavy face at 8–9px turns into a smear — strokes merge and the antialiased
  // grey edge pixels get dithered. Arial has real Regular + Bold faces, so the existing
  // fontWeight:700–900 styles map to the true Bold face (no synthesis) and print crisp.
  const printFont = isThermal
    ? 'Arial,Helvetica,sans-serif'
    : 'system-ui,-apple-system,sans-serif';
  // The shared file (screenHide false) is a screen document: A4/A5 in the brand typeface, embedded
  // below. Print (screenHide true) and the thermal roll keep exactly what they had.
  const docFontCss = !screenHide && !isThermal ? getDocFontCss() : '';
  const useDocFont = !!docFontCss;   // only claim the typeface when the file really carries it
  const docFont = useDocFont ? DOC_FONT_STACK : printFont;
  // Thermal width MUST be adaptive, never a fixed mm value. A fixed 72mm clone overflows
  // the printable window the moment anything introduces a left offset (browser default
  // page margin, driver origin) — that is exactly the "wide left margin + right cut"
  // symptom. width:100% makes the clone shrink to whatever content box actually exists,
  // so overflow is structurally impossible. The 72mm cap matches the BC-85AC's printable
  // window, and the 4mm padding above keeps actual ink 4mm clear of each edge — so the box
  // fills the paper and looks balanced while the content still has slack on both sides.
  const thermalCap = '68mm';
  const widthCss = isThermal
    ? `width:100%;max-width:${thermalCap}`
    : `width:100%;max-width:${paperW}`;
  clone.style.cssText = [
    widthCss, 'margin:0', `padding:${padding}`, 'background:white',
    `font-family:${docFont}`,
    `font-size:${isThermal ? '9px' : isA5 ? '11px' : '12px'}`,
    'line-height:1.5', 'box-sizing:border-box',
  ].join(';');

  // For print popup: bake monochrome directly into inline styles so iOS Safari
  // print preview shows correct colours without relying on @media print cascade.
  if (screenHide) {
    clone.querySelectorAll('*').forEach(el => {
      el.style.color = 'black';
      el.style.backgroundColor = 'white';
      el.style.backgroundImage = 'none';
      el.style.boxShadow = 'none';
      el.style.textShadow = 'none';
      if (isThermal) {
        el.style.fontFamily = printFont;
      }
    });
    clone.querySelectorAll('[data-dk]').forEach(dk => {
      dk.style.backgroundColor = 'black';
      dk.style.borderColor = 'black';
      dk.style.color = 'white';
      dk.querySelectorAll('*').forEach(child => {
        child.style.backgroundColor = 'transparent';
        child.style.color = 'white';
      });
    });
  }

  // Thermal page box = 68mm, the head's MEASURED reach — not the 72mm the BC-85AC driver
  // advertises in its Paper(80(72)) string. A calibration slip printed bars ending at known
  // widths with the number set at each bar's tip: 68 printed, 72 did not. Trusting the
  // driver's 72mm put the clone's right edge past the last dot, which is why the table
  // header bar, the Net Balance box and every right-aligned figure were all being cut at
  // one identical x. Everything here is sized as a percentage of this box, so the layout
  // follows the head wherever it actually ends rather than depending on absolute mm
  // surviving the browser's page-fitting.
  const pageSize   = isThermal ? '68mm auto' : isA5 ? 'A5 portrait' : 'A4 portrait';
  const pageMargin = isThermal ? '0' : '10mm';
  // A4/A5 margins belong to EVERY printed page, so they sit on @page. They used to be body padding with
  // @page{margin:0}: page 1 got a top margin, the last page a bottom one, and every page between ran to
  // the paper's edge, rows cut at the very top and bottom (captured in Chromium's Save as PDF). Thermal
  // keeps margin:0, byte for byte.
  const pageBoxMargin = isThermal ? '0' : isA5 ? '8mm 8mm 9mm' : '10mm 10mm 12mm';
  const bodyPad    = isThermal ? '0' : '16px';
  const docTitle   = getFileName().replace(/\.[^.]+$/, '');
  // Paper is black and white: this block whitens everything and restores the [data-dk] bars as black.
  const monoPrintCss = `    @media print{
      #doc *{
        color:black!important;
        background-color:white!important;
        background-image:none!important;
        border-color:#ccc!important;
        box-shadow:none!important;
        text-shadow:none!important;
      }
      #doc [data-dk]{background-color:black!important;border-color:black!important;}
      #doc [data-dk] *{background-color:transparent!important;}
      #doc [data-dk],#doc [data-dk] *{color:white!important;}
    }
`;
  // A colour PDF (A4/A5, "Save as PDF" in the print window) keeps the document as it looks on screen and
  // only needs the page-break helpers the app's stylesheets give the normal print popup. The footer is a
  // plain row group so "Total SKUs" prints once, at the end, not at the bottom of every page.
  const colourPrintCss = `    @media print{
      .keep-together{break-inside:avoid;page-break-inside:avoid;}
      thead{display:table-header-group;}
      tfoot{display:table-row-group;}
      tr{break-inside:avoid;page-break-inside:avoid;}
    }
`;
  // The Print and PDF windows (A4/A5) carry their own controls, hidden when printing. Two reasons:
  // on a phone the window can be full screen with nothing around it, and iOS only opens the print
  // sheet when print() is called directly inside a tap, never from a timer, so the tap has to happen
  // in this window. The thermal roll's window is not touched: it prints from a computer.
  const popupBar = !isThermal && (colour || screenHide) ? `<style>
.pdf-bar{position:sticky;top:0;z-index:10;display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:10px 12px;background:#142339;color:#fff;font:500 14px 'DM Sans',system-ui,sans-serif;margin:-16px -16px 14px}
.pdf-bar button{min-height:44px;padding:0 16px;border-radius:8px;border:1px solid rgba(255,255,255,.35);background:transparent;color:#fff;font:600 14px 'DM Sans',system-ui,sans-serif}
.pdf-bar button.main{background:#FFF200;color:#142339;border-color:#FFF200}
.pdf-bar span{flex:1 1 100%;font-size:12px;opacity:.85}
@media print{.pdf-bar{display:none!important}}
</style>
<script>function closePdf(){try{window.close()}catch(e){}setTimeout(function(){if(!window.closed)location.href=${JSON.stringify(window.location.href)}},200)}</script>
<div class="pdf-bar"><button class="main" onclick="window.print()">${colour ? 'Print / Save as PDF' : 'Print'}</button><button onclick="closePdf()">Close</button><span>${colour ? 'In the print window, choose Save as PDF as the printer.' : 'Tap Print to open the print window.'}</span><span id="ios-tip" style="display:none">iPhone: tap Print, then the Share icon in the preview, then Save to Files for a PDF.</span></div>
<script>if(/iPhone|iPad|iPod/.test(navigator.userAgent)){document.getElementById('ios-tip').style.display='block'}</script>
` : '';
  // The shared thermal file is a screen document: the app's ink and yellow, like A4/A5. Screen only, so
  // printing that file is unchanged (its @media print rules below force black and white).
  const thermalShareSkin = '@media screen{#doc [data-dk]{background-color:#142339!important;color:#FFF200!important}#doc [data-dk] *{color:#FFF200!important}}';
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <!-- Never pin a px viewport width here. Doing so makes the browser lay the document
       out at that width and then stretch it to fill the paper: a 272px (72mm) viewport
       on 80mm paper scales everything by 80/72 = 1.11x, so every mm below is silently
       inflated and right-aligned figures overrun the 72mm head. Letting the layout width
       come from the @page box keeps mm values meaning millimetres. -->
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>${docTitle}</title>
  <style>${docFontCss}
    *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;-webkit-text-size-adjust:none;text-size-adjust:none;}
    body{margin:0;padding:${bodyPad};background:white;font-family:${docFont};${isThermal ? 'overflow-x:hidden;' : ''}}
    @page{size:${pageSize};margin:${pageBoxMargin};}
    ${isThermal ? `
    /* Belt-and-braces against right-edge clipping on the 72mm head.
       min-width:0 — flex rows (the totals lines) default to min-width:auto, so a long
       "Rs. 118,500" refuses to shrink and spills past the container instead of wrapping.
       white-space:normal — nowrap cells in a table-layout:fixed table overflow their
       column rather than wrapping, which is what clipped the Rate/Amount figures. */
    #doc *{min-width:0;}
    #doc td,#doc th{white-space:normal!important;overflow-wrap:anywhere;}
    /* The report table has no table-layout:fixed, so auto layout can size it past the
       container. Cap it; overflow-wrap above drops min-content to a character so it
       can always comply. Kept as auto layout — forcing fixed would even out the report's
       columns and starve the product-name column. */
    #doc table{width:100%!important;max-width:100%!important;}
    /* Defeat any centring: the receipt must be hard left-aligned in the page box. */
    #doc{margin:0;padding:0;width:100%;}
    #doc>*{margin-left:0!important;margin-right:auto!important;}` : ''}
    ${screenHide ? (isThermal ? '@media screen{body{background:white;}#doc{visibility:hidden;}}' : '@media screen{body{background:white;}}') : (isThermal ? thermalShareSkin : '')}
    @media print{body{padding:${isThermal ? pageMargin : '0'};background:white;}#doc>*{width:100%!important;max-width:${isThermal ? thermalCap : 'none'}!important;min-width:0!important;padding-left:${isThermal ? thermalPadX : '0'}!important;padding-right:${isThermal ? thermalPadX : '0'}!important;${isThermal ? '' : 'padding-top:0!important;padding-bottom:0!important;'}}${isThermal ? '' : '#doc>*>div:last-child{margin-top:10px!important;padding-top:6px!important;}'}}
${colour ? colourPrintCss : monoPrintCss}  </style>
</head>
<body>
${popupBar}<div id="doc">${clone.outerHTML}</div>
</body>
</html>`;
  return { html, docTitle };
};

// ── Print — CSS injection for all formats → native browser print at full DPI ─
  // ── iPhone / iPad: Print and PDF as a file, through the share sheet ─────────────────────────────
// A web page cannot reliably open the print sheet on iOS, and in the home-screen app it cannot at all
// (no pop-up windows). Safari's own print also adds the page address in the footer and its own margins.
// So on iOS the document is turned into a PDF here and handed to the share sheet, which offers Print,
// Save to Files and WhatsApp. Print is black and white (paper), PDF keeps the colours.
const isIOSDevice = () => typeof navigator !== 'undefined' && isIOS(navigator);

const handleIosPdf = async (mono) => {
  const element = document.getElementById('print-document');
  if (!element) { showToast('Document not found', 'error'); return; }
  showToast(mono ? 'Preparing for print…' : 'Preparing PDF…');
  let clone = null;
  try {
    const targetW = isThermal ? 302 : isA5 ? 559 : 794;   // the receipt at the width the Image button captures it
    let canvas = null, strips = null, scale, totalH, marks = [], tableOpts = {}, headerTop = 0, headerBottom = 0;
    if (isThermal && hasDocImage(docType)) {              // drawn in the boxes the paper and the preview have; else captured below
      try { strips = await docStrips(layoutContext(), mono); scale = strips[0].width / targetW; totalH = strips.reduce((h, s) => h + s.height, 0) / scale; }
      catch (e) { strips = null; console.warn('[pdf] could not draw the document, capturing the receipt instead', e); }
    }
    if (!strips) {
    if (!window.htmlToImage) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('CDN timeout')), 10000);
        const sc = document.createElement('script');
        sc.src = 'https://cdn.jsdelivr.net/npm/html-to-image@1.11.11/dist/html-to-image.js';
        sc.onload = () => { clearTimeout(timer); resolve(); };
        sc.onerror = () => { clearTimeout(timer); reject(new Error('CDN error')); };
        document.head.appendChild(sc);
      });
    }
    clone = element.cloneNode(true);
    Object.assign(clone.style, {
      position: 'fixed', top: '0', left: '0', width: targetW + 'px', maxWidth: targetW + 'px', minWidth: targetW + 'px',
      margin: '0', boxShadow: 'none', zIndex: '-1', background: 'white', overflow: 'visible', border: 'none', borderRadius: '0',
    });
    // Navy blocks print as black bars and yellow text as white. Built from parts so Tailwind, which scans source
    // text for class names, does not mint an unused utility rule that the Print popup would then copy.
    if (mono && !isThermal) clone.style.filter = ['gray', 'scale(1) contr', 'ast(1.8)'].join('');
    if (!mono && isThermal) clone.setAttribute('data-skin', 'ink');   // in colour the receipt wears the app's skin, as its image does
    swapMapLinkForQr(clone);                                          // thermal: the map link becomes a code to scan
    document.body.appendChild(clone);
    await new Promise(r => setTimeout(r, 400));
    if (mono && isThermal) {
      // The receipt on paper: black bars with white lettering, everything else black on white, as it
      // prints from a computer. The grey filter used for A4/A5 would turn the receipt's yellow blocks
      // white and leave no bars at all. Done on this throwaway copy; the document's markup is not touched.
      // Read every colour first, then write: a block is a marked one (data-dk) or a dark coloured bar
      // (the estimate and credit-note notices), exactly the two things the print window keeps as bars.
      const all = [clone, ...clone.querySelectorAll('*')];
      const dark = new Set(all.filter(el => el.hasAttribute('data-dk') || isBlockBackground(window.getComputedStyle(el).backgroundColor)));
      all.forEach(el => {
        if (dark.has(el)) { el.style.setProperty('background', '#000', 'important'); el.style.setProperty('color', '#fff', 'important'); return; }
        const inBar = el.parentElement && el.parentElement.closest && [...dark].some(d => d !== el && d.contains(el));
        el.style.setProperty('background', 'transparent', 'important');
        el.style.setProperty('color', inBar ? '#fff' : '#000', 'important');
        if (!inBar) el.style.setProperty('border-color', '#000', 'important');
      });
      clone.style.setProperty('background', '#fff', 'important');
    }
    totalH = clone.scrollHeight;
    const top = clone.getBoundingClientRect().top;
    const at = (e) => e.getBoundingClientRect();
    // Cuts may fall after a body row, a footer row or a whole block, never after the header row itself.
    marks = [...clone.querySelectorAll('tbody tr:not([data-with-next]), tfoot tr, .keep-together')].map(e => Math.round(at(e).bottom - top));
    const thead = clone.querySelector('thead');
    const tbl = thead && thead.closest('table');
    headerTop = thead ? Math.round(at(thead).top - top) : 0;
    headerBottom = thead ? Math.round(at(thead).bottom - top) : 0;
    tableOpts = thead ? { headerH: headerBottom - headerTop, tableStart: headerBottom, tableEnd: Math.round(at(tbl).bottom - top) } : {};
    // Canvas budget: Safari refuses a canvas over ~16.7M pixels.
    scale = Math.max(2, Math.min(isThermal ? 4 : 3, Math.floor(Math.sqrt(16000000 / (targetW * totalH)) * 4) / 4));
    canvas = await window.htmlToImage.toCanvas(clone, { pixelRatio: scale, backgroundColor: '#ffffff', height: totalH });
    document.body.removeChild(clone); clone = null;
    }

    // Thermal is a roll, not pages: one page 80mm wide and as long as the receipt, no cuts, no page numbers.
    const pageW = isThermal ? 226.77 : isA5 ? 419.53 : 595.28, margin = isThermal ? 10 : 24;   // points; 24pt is about 8.5mm
    const ptPerPx = pageW / targetW;
    const pageH = isThermal ? Math.ceil(totalH * ptPerPx + 2 * margin) : isA5 ? 595.28 : 841.89;
    const usable = Math.floor((pageH - 2 * margin) / ptPerPx);                            // css px one page holds
    const jpegOf = async (cv) => new Uint8Array(await (await new Promise((res, rej) => cv.toBlob(bl => bl ? res(bl) : rej(new Error('jpeg')), 'image/jpeg', 0.92))).arrayBuffer());
    const slice = async (a, b) => {
      const sh = Math.max(1, Math.round((b - a) * scale));
      const out = document.createElement('canvas');
      out.width = canvas.width; out.height = sh;
      const ctx = out.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, out.width, sh);
      ctx.drawImage(canvas, 0, Math.round(a * scale), canvas.width, sh, 0, 0, out.width, sh);
      return { jpeg: await jpegOf(out), pxW: out.width, pxH: sh };
    };
    // What the footer names: the document's own number where it has one (invoice, estimate, credit note, dispatch
    // note, receipt); for a ledger or a report, whom or what it is about. Its `id` is an internal key, a long
    // timestamp, which read as "1773230565823 - Page 1 of 3".
    const hasRef = ['invoice', 'estimate', 'creditnote', 'dispatch', 'receipt'].includes(docType);
    const footerRef = (hasRef ? data?.id : (data?.customerName || data?.title)) || docLabel;
    const cuts = strips ? [] : isThermal ? [[0, totalH, false]] : pageBreaks(totalH, usable, marks, tableOpts);
    const pages = [];
    if (strips) {
      const images = []; let y = pageH - margin;
      for (const s of strips) { const h = s.height / scale * ptPerPx; y -= h; images.push({ jpeg: await jpegOf(s), pxW: s.width, pxH: s.height, x: 0, y, w: pageW, h }); }
      pages.push({ images, footer: '' });
    }
    for (let i = 0; i < cuts.length; i++) {
      const [a, b, repeat] = cuts[i];
      const images = [];
      let y = pageH - margin;
      if (repeat) {                                   // a page that starts inside the table gets its header row again
        const hh = (headerBottom - headerTop) * ptPerPx;
        y -= hh; images.push({ ...(await slice(headerTop, headerBottom)), x: 0, y, w: pageW, h: hh });
      }
      const bh = (b - a) * ptPerPx;
      y -= bh; images.push({ ...(await slice(a, b)), x: 0, y, w: pageW, h: bh });
      pages.push({ images, footer: cuts.length > 1 ? `${footerRef}  -  Page ${i + 1} of ${cuts.length}` : '' });
    }
    const name = getFileName().replace(/\.[^.]+$/, '') + '.pdf';
    const file = new File([buildPdf(pages, { pageW, pageH })], name, { type: 'application/pdf' });
    const shareNow = () => navigator.share({ files: [file], title: name.replace(/\.pdf$/, '') });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await shareNow(); return; } catch (e) { if (e.name === 'AbortError') return; }
      // iOS lets a share start only from a tap, and preparing the PDF took long enough to lose it:
      // ask for one more tap, which carries the file already built.
      const sheet = document.createElement('div');
      sheet.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483000;padding:16px;background:#142339;display:flex;gap:8px;font:600 15px system-ui,sans-serif';
      const go = document.createElement('button'); go.textContent = mono ? 'Share to print or save' : 'Share or save PDF';
      go.style.cssText = 'flex:1;min-height:48px;border-radius:10px;border:0;background:#FFF200;color:#142339;font:inherit';
      go.onclick = () => { shareNow().catch(() => {}); sheet.remove(); };
      const no = document.createElement('button'); no.textContent = 'Cancel';
      no.style.cssText = 'min-height:48px;padding:0 16px;border-radius:10px;border:1px solid rgba(255,255,255,.4);background:transparent;color:#fff;font:inherit';
      no.onclick = () => sheet.remove();
      sheet.append(go, no); document.body.appendChild(sheet);
      return;
    }
    const url = URL.createObjectURL(file);                       // no share sheet for files: download it
    const a = document.createElement('a'); a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    showToast('PDF saved');
  } catch (e) {
    if (clone && document.body.contains(clone)) document.body.removeChild(clone);
    showToast('Could not prepare the PDF. Check your connection and try again.', 'error');
  }
};

// ── Sharp thermal printing: straight to the printer, in its own letters ─────────────────
// A second route beside the browser's, used only when it is switched on for THIS computer
// (Admin > Settings) and the helper answers. The receipt is laid out afresh on the printer's
// character grid from the figures already on screen (lib/thermalDocs.js); nothing in the
// document's markup or in buildHtmlDoc takes part, so the measured browser route below is
// untouched and remains the fallback for any failure.
const directBusy = useRef(false);
const contactShown = isThermal ? (data?.customerDetails?.contactPerson || (data?.customerDetails?.phone ? 'N/A' : '')) : contactName(data?.customerDetails?.contactPerson);

// Everything the drawn layouts need, exactly as the document on screen has worked it out.
const layoutContext = () => {
  const rawUnit = (item) => findProduct(item)?.unit || item?.unit || '';
  return {
    docType, docLabel, data, customers, items: safeItems, rows: safeRows,
    showBizName, bizName, bizTagline, bizContact, showPrevBal,
    invoiceLedger: getInvoiceLedger(), creditLedger: getCreditNoteLedger(),
    getDispatchParts, unitLabelOf: (item) => (isValidUnit(rawUnit(item)) ? rawUnit(item) : ''),
    isAging, aging, agingBuckets, salesperson: byName,
    fmtDate: (s) => formatDateDisp(s) || '', today: formatDateDisp(getLocalDateStr()),
    };
};

// The printer job for this document: used by this computer's own helper, and by "Print at shop" from a phone.
const buildJob = async (cfg) => {
  const ops = buildThermalDoc(layoutContext());
  if (!ops) return null;
  // The words inside the two picture blocks cannot be read back from the bytes, so the measuring
  // tool (tools/ui-preview/direct-check.mjs) asks for the lines themselves. Unset in the app.
  if (typeof window.__ktDirectLines === 'function') window.__ktDirectLines(ops);
  await loadBlockFonts();   // the brand's faces for the drawn blocks; Arial if they cannot be fetched
  return encodeDoc(ops, { leftDots: cfg.leftDots, widthDots: cfg.widthDots, drawBlock: (b) => drawBlock(b) });
};

const printDirect = async () => {
  const cfg = loadDirectSettings();
  const bytes = await buildJob(cfg);
  if (!bytes) return false;
  const r = await bridgePrint(bytes, cfg.printer);
  if (r.ok) { showToast('Sent to the thermal printer'); return true; }
  showToast(`Sharp printing did not work (${r.error}) Printing the usual way.`, 'error');
  return false;
};

// The preview of a thermal document is the picture the Image button shares, so the screen, the image and the paper agree.
// The locked receipt markup stays on the page, out of sight: the browser's print and Save / Share are made from it. If the
// picture cannot be drawn, that markup is shown as it always was.
const boxed = isThermal && hasDocImage(docType);
const [boxedState, setBoxedState] = useState('drawing');   // 'drawing' | 'ready' | 'failed'
const boxedRef = useRef(null);
const boxedKey = useRef('');
useEffect(() => {
  if (!boxed) { boxedKey.current = ''; return; }
  const fail = (e) => { console.warn('[preview] could not draw the document, showing the plain receipt', e); setBoxedState('failed'); };
  let key;
  try { key = docImageKey(layoutContext()); } catch (e) { if (boxedState !== 'failed') fail(e); return; }
  if (key === boxedKey.current) return;                     // runs after every render; draws only when something shown has changed
  boxedKey.current = key;
  docStrips(layoutContext()).then((strips) => {
    if (boxedKey.current !== key || !boxedRef.current) return;   // a newer one is on its way, or the document was closed
    strips.forEach(s => Object.assign(s.style, { display: 'block', width: '100%', height: 'auto' }));
    boxedRef.current.replaceChildren(...strips); setBoxedState('ready');
  }).catch((e) => { if (boxedKey.current === key) fail(e); });
});

const [sendingToShop, setSendingToShop] = useState(false);
const handleShopPrint = async () => {
  if (directBusy.current) return;
  directBusy.current = true; setSendingToShop(true);
  try {
    showToast('Sending to the shop printer…');
    // Built with the printer's full width: this phone has no calibration of its own.
    const bytes = await buildJob({ leftDots: 0, widthDots: 0 });
    const title = [docLabel, data?.id && docType !== 'ledger' ? data.id : data?.customerName].filter(Boolean).join(' ');
    const r = await onPrintAtShop(bytes, title);
    showToast(r.ok ? 'Printed at the shop' : r.error, r.ok ? 'success' : 'error');
  } catch {
    showToast('Could not prepare this for the printer.', 'error');
  }
  directBusy.current = false; setSendingToShop(false);
};

const handlePrint = () => {
  // Every size, the thermal roll included. Thermal used to fall through to the browser's print window
  // below, which an iPhone cannot use: iOS ignores a print() that does not come straight from a tap,
  // the receipt is hidden on screen in that window, and in the home-screen app the blank white page
  // that opens has no way back. Reported as "a blank page, every time, on any document".
  if (isIOSDevice()) { handleIosPdf(true); return; }
  if (isThermal && hasThermalDoc(docType, isAging)) {
    const cfg = loadDirectSettings();
    if (cfg.enabled && cfg.printer) {
      if (directBusy.current) return;
      directBusy.current = true;
      printDirect().catch(() => false).then((ok) => { directBusy.current = false; if (!ok) printInBrowser(); });
      return;
    }
  }
  printInBrowser();
};

const printInBrowser = () => {
  const result = buildHtmlDoc(true);
  if (!result) { showToast('Document not found', 'error'); return; }
  const { html, docTitle } = result;

  // Never inject the app's stylesheets into a thermal popup. The clone is fully
  // inline-styled, so it needs none of them, and they carry print rules that actively
  // fight the receipt geometry — @page{size:auto} overriding the 80mm page, and
  // table{width:100%!important}. On a 72mm head those are the difference between a
  // clean receipt and a clipped one. A4/A5 still get them: those layouts rely on the
  // page-break helpers (.keep-together, thead/tfoot grouping) that live in app CSS.
  let appCss = '';
  if (!isThermal) {
    try {
      appCss = Array.from(document.styleSheets)
        .flatMap(sheet => { try { return Array.from(sheet.cssRules).map(r => r.cssText); } catch(e) { return []; } })
        .join('\n');
    } catch(e) {}
  }
  const augmented = appCss ? html.replace('<title>', `<style>${appCss}</style>\n  <title>`) : html;

  const newWin = window.open('', '_blank');
  if (!newWin) { showToast('Allow popups to enable printing', 'error'); return; }
  newWin.document.open(); newWin.document.write(augmented); newWin.document.close();
  newWin.document.title = docTitle;
  const closeAfterPrint = () => { try { newWin.close(); } catch(e) {} };
  newWin.onafterprint = closeAfterPrint;
  const tid = setTimeout(() => { try { newWin.focus(); newWin.print(); } catch(e){} }, 900);
  newWin.onload = () => { clearTimeout(tid); newWin.focus(); newWin.print(); };
};

// ── Colour PDF — the same popup, kept in colour, saved as a PDF from the print window ─
// A real PDF (vector text, sharp at any zoom, a few tens of KB), not a picture of the page. A4/A5
// only: the thermal roll is paper, never a PDF. No app stylesheets are injected here: they carry the
// app-wide Inter rule, and the file brings its own fonts and page-break helpers.
const handlePdf = () => {
  if (isThermal) return;
  if (isIOSDevice()) { handleIosPdf(false); return; }
  const result = buildHtmlDoc(false, true);
  if (!result) { showToast('Document not found', 'error'); return; }
  const { html, docTitle } = result;
  const newWin = window.open('', '_blank');
  if (!newWin) { showToast('Allow popups to save the PDF', 'error'); return; }
  newWin.document.open(); newWin.document.write(html); newWin.document.close();
  newWin.document.title = docTitle;
  showToast('In the print window, choose "Save as PDF"');
  const tid = setTimeout(() => { try { newWin.focus(); newWin.print(); } catch(e){} }, 1200);
  newWin.onload = () => { clearTimeout(tid); setTimeout(() => { newWin.focus(); newWin.print(); }, 400); };
};

// ── HTML Share / Download ─────────────────────────────────────────────────
const handleShareHTML = () => {
  const result = buildHtmlDoc();
  if (!result) { showToast('Document not found', 'error'); return; }
  const { html, docTitle } = result;
  const blob     = new Blob([html], { type: 'text/html;charset=utf-8' });
  const fileName = docTitle + '.html';

  const downloadFallback = () => {
    const url = URL.createObjectURL(blob);
    const a   = document.createElement('a');
    a.href = url; a.download = fileName;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    showToast('Downloaded! Open in browser to share or print');
  };

  // Native share sheet: iOS 15+, Android Chrome 86+ — must call synchronously
  // within the user-gesture to keep the activation context alive
  if (navigator.canShare) {
    const file = new File([blob], fileName, { type: 'text/html' });
    if (navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: docTitle, text: getShareCaption() })
        .catch(e => { if (e.name !== 'AbortError') downloadFallback(); });
      return;
    }
  }

  // HTML files not shareable on most Android — fall back to text-only share
  // which still opens the native share card (WhatsApp, etc.)
  if (navigator.share) {
    navigator.share({ title: docTitle, text: getShareCaption() })
      .catch(e => { if (e.name !== 'AbortError') downloadFallback(); });
    return;
  }

  // Desktop / tablets without share API: open in new tab
  const newWin = window.open('', '_blank');
  if (newWin) {
    newWin.document.open();
    newWin.document.write(html);
    newWin.document.close();
    return;
  }

  // Final fallback: download
  downloadFallback();
};

// ── PDF download ──────────────────────────────────────────────────────────
const handlePDF = () => {
  const element = document.getElementById('print-document');
  if (!element) { showToast('Print element not found', 'error'); return; }

  const printRoot = document.getElementById('print-root');
  if (printRoot) printRoot.scrollTop = 0;

  showToast('Generating PDF…');

  setTimeout(() => {
    const fixedW = isThermal ? 302 : (isA5 ? 559 : 794);

    // Clone the element off-screen at exact target width — html2pdf captures the clone,
    // so there is no coordinate offset from centering/mx-auto on the live element
    const clone = element.cloneNode(true);
    Object.assign(clone.style, {
      position: 'fixed',
      left: '-9999px',
      top: '0',
      width: fixedW + 'px',
      maxWidth: fixedW + 'px',
      minWidth: fixedW + 'px',
      margin: '0',
      boxShadow: 'none',
      zIndex: '-1',
    });
    document.body.appendChild(clone);
    const elH = clone.scrollHeight;

    const cleanup = () => { if (document.body.contains(clone)) document.body.removeChild(clone); };

    if (isThermal) {
      const pdfW = 80;
      const margins = [3, 3, 3, 3];
      const contentWmm = pdfW - margins[1] - margins[3];
      const pdfH = Math.ceil((elH / fixedW) * contentWmm) + margins[0] + margins[2] + 20;
      html2pdf().set({
        margin: margins, filename: getFileName(),
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 3, useCORS: true, logging: false, letterRendering: true, scrollY: 0, scrollX: 0, width: fixedW, windowWidth: fixedW },
        jsPDF: { unit: 'mm', format: [pdfW, pdfH], orientation: 'portrait' },
        pagebreak: { mode: 'avoid-all' },
      }).from(clone).save()
        .then(() => { cleanup(); showToast('PDF saved!'); })
        .catch(() => { cleanup(); showToast('PDF failed — use Print instead', 'error'); });
    } else {
      const pdfW = isA5 ? 148 : 210;
      const pdfH = isA5 ? 210 : 297;   // standard A5 / A4 page height — enables true multi-page PDF
      const margins = isA5 ? [8, 8, 12, 8] : [10, 10, 15, 10];
      html2pdf().set({
        margin: margins, filename: getFileName(),
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 3, useCORS: true, logging: false, letterRendering: true, scrollY: 0, scrollX: 0, width: fixedW, windowWidth: fixedW },
        jsPDF: { unit: 'mm', format: [pdfW, pdfH], orientation: 'portrait' },
        // allow natural page breaks; .keep-together blocks (header, summary) won't be split
        pagebreak: { mode: ['css', 'legacy'], avoid: ['.keep-together'] },
      }).from(clone).save()
        .then(() => { cleanup(); showToast('PDF saved!'); })
        .catch(() => { cleanup(); showToast('PDF failed — use Print instead', 'error'); });
    }
  }, 300);
};

// ── Image Share ───────────────────────────────────────────────────────────
const handleImageShare = async () => {
  const element = document.getElementById('print-document');
  if (!element) { showToast('Document not found', 'error'); return; }
  showToast('Generating image…');

  const targetW    = isThermal ? 302 : isA5 ? 559 : 794;
  // The file's extension follows what is actually written: PNG (lossless, so text and the coloured
  // blocks stay crisp) unless the image is too large to share comfortably, then high-quality JPEG.
  const imgBaseName = getFileName().replace(/\.[^.]+$/, '');
  const imgNameFor = (blob) => imgBaseName + (blob.type === 'image/png' ? '.png' : '.jpg');

  // How sharp, within what a phone can draw. Safari refuses a canvas over ~16.7 million pixels, so the
  // scale is the highest of 4x (about 380 dpi across A4) that keeps the whole capture inside 16M:
  // a one-page invoice gets the full 4x, a long one steps down but never below 2x. It used to be a
  // fixed 3x, which a three-page invoice already pushed past that limit.
  const MAX_CANVAS_PX = 16000000;
  const pickScale = (cssW, cssH) => Math.max(2, Math.min(4, Math.floor(Math.sqrt(MAX_CANVAS_PX / (cssW * cssH)) * 4) / 4));

  const withTimeout = (promise, ms) => Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Rendering timed out')), ms)),
  ]);

  const shareBlob = async (blob) => {
    const imgFileName = imgNameFor(blob);
    const file = new File([blob], imgFileName, { type: blob.type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: imgBaseName, text: getShareCaption() })
        .catch(e => { if (e.name !== 'AbortError') downloadImageFallback(blob, imgFileName); });
    } else {
      downloadImageFallback(blob, imgFileName);
    }
  };

  const encode = (canvas, type, quality) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('toBlob timeout')), 20000);
    canvas.toBlob(blob => { clearTimeout(timer); blob ? resolve(blob) : reject(new Error('toBlob null')); }, type, quality);
  });
  // Lossless first; fall back to near-lossless JPEG only if the PNG is too big to share.
  const toBlob = async (canvas) => {
    const png = await encode(canvas, 'image/png');
    if (png.size <= 8 * 1024 * 1024) return png;
    return encode(canvas, 'image/jpeg', 0.97);
  };

  // Every thermal document but the receivables slip has its image drawn in the same boxes as the paper (lib/boxDraw.js), not captured
  // from the locked receipt markup. If it cannot be drawn, the capture below still makes an image.
  if (isThermal && hasDocImage(docType)) {
    try { await shareBlob(await toBlob(await docImage(layoutContext(), MAX_CANVAS_PX))); return; }
    catch (e) { console.warn('[image] could not draw the document, capturing the preview instead', e); }
  }

  // ── html-to-image (SVG foreignObject) — ALL formats ──────────────────────
  // html-to-image must see the element at position:fixed in-viewport;
  // position:left:-9999px causes blank output in SVG foreignObject rendering.
  // html2canvas/html2pdf was tried for thermal but produced blank canvases on
  // mobile — this in-viewport approach is the verified working solution.
  if (!window.htmlToImage) {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CDN timeout')), 10000);
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/html-to-image@1.11.11/dist/html-to-image.js';
      s.onload = () => { clearTimeout(timer); resolve(); };
      s.onerror = () => { clearTimeout(timer); reject(new Error('CDN error')); };
      document.head.appendChild(s);
    }).catch(() => { showToast('Image library failed to load. Check internet connection.', 'error'); });
    if (!window.htmlToImage) return;
  }

  // Read height from the already-rendered original BEFORE cloning.
  // clone.scrollHeight can be 0 when the clone hasn't finished layout yet.
  const originalH = element.scrollHeight;
  const clone = element.cloneNode(true);
  if (isThermal) clone.setAttribute('data-skin', 'ink');   // the receipt's image takes the app's ink and yellow too
  swapMapLinkForQr(clone);                                  // thermal: the map link becomes a code to scan (A4/A5 already carry one)
  Object.assign(clone.style, {
    position: 'fixed', top: '0', left: '0',
    width: targetW + 'px', maxWidth: targetW + 'px', minWidth: targetW + 'px',
    margin: '0', boxShadow: 'none', zIndex: '-1', background: 'white', overflow: 'visible',
  });
  document.body.appendChild(clone);
  await new Promise(r => setTimeout(r, 400));
  const captureH = clone.scrollHeight > 0 ? clone.scrollHeight : originalH;

  try {
    // Thermal: single tall JPEG — continuous roll, no page slicing needed
    if (isThermal) {
      const roll = await withTimeout(window.htmlToImage.toCanvas(clone, {
        pixelRatio: pickScale(targetW, captureH), backgroundColor: '#ffffff', height: captureH,
      }), 30000);
      if (document.body.contains(clone)) document.body.removeChild(clone);
      shareBlob(await toBlob(roll));
      return;
    }

    const PIXEL_RATIO = pickScale(targetW, captureH);
    // Pages are cut where the iPhone PDF cuts them (pageBreaks): after a row or a whole block, never
    // through a line, with the table's heading repeated on a page that starts inside the table. The image
    // used to be sliced every 297/210 x its width, straight through a product row.
    const top = clone.getBoundingClientRect().top;
    const at = (e) => e.getBoundingClientRect();
    const marks = [...clone.querySelectorAll('tbody tr:not([data-with-next]), tfoot tr, .keep-together')].map(e => Math.round(at(e).bottom - top));
    const thead = clone.querySelector('thead');
    const tbl = thead && thead.closest('table');
    const headerTop = thead ? Math.round(at(thead).top - top) : 0;
    const headerBottom = thead ? Math.round(at(thead).bottom - top) : 0;
    const tableOpts = thead ? { headerH: headerBottom - headerTop, tableStart: headerBottom, tableEnd: Math.round(at(tbl).bottom - top) } : {};
    const pageCss = Math.round((isA5 ? 210 / 148 : 297 / 210) * targetW);   // one page, in css px
    const PAD = 28;                                                          // top and bottom margin of each page
    const FOOT = 18;                                                         // room for the page number
    const cuts = pageBreaks(captureH, pageCss - 2 * PAD - FOOT, marks, tableOpts);

    const srcCanvas = await withTimeout(window.htmlToImage.toCanvas(clone, {
      pixelRatio: PIXEL_RATIO, backgroundColor: '#ffffff', height: captureH,
    }), 30000);
    if (document.body.contains(clone)) document.body.removeChild(clone);

    if (cuts.length <= 1) {
      shareBlob(await toBlob(srcCanvas));
      return;
    }

    const R = PIXEL_RATIO, W = srcCanvas.width;
    const hasRef = ['invoice', 'estimate', 'creditnote', 'dispatch', 'receipt'].includes(docType);
    const footerRef = (hasRef ? data?.id : (data?.customerName || data?.title)) || docLabel;
    const pageNumber = (ctx, i, yBase) => {
      ctx.fillStyle = '#6b675c'; ctx.textAlign = 'center';
      ctx.font = `${Math.round(11 * R)}px 'DM Sans', system-ui, sans-serif`;
      ctx.fillText(`${footerRef}  -  Page ${i + 1} of ${cuts.length}`, W / 2, yBase);
    };
    // Each page's height: a full page, except the last in the long image, which is trimmed to what it holds.
    const contentH = ([a, b, repeat]) => (b - a) + (repeat ? headerBottom - headerTop : 0);
    const pages = cuts.map((cut, i) => {
      const [a, b, repeat] = cut;
      const trim = IMAGE_PAGES === 'long' && i === cuts.length - 1;
      const page = document.createElement('canvas');
      page.width = W; page.height = Math.round((trim ? contentH(cut) + 2 * PAD + FOOT : pageCss) * R);
      const ctx = page.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, page.height);
      let y = Math.round(PAD * R);
      if (repeat) {
        const hh = Math.round((headerBottom - headerTop) * R);
        ctx.drawImage(srcCanvas, 0, Math.round(headerTop * R), W, hh, 0, y, W, hh); y += hh;
      }
      const bh = Math.round((b - a) * R);
      ctx.drawImage(srcCanvas, 0, Math.round(a * R), W, bh, 0, y, W, bh);
      pageNumber(ctx, i, page.height - Math.round(14 * R));
      return page;
    });

    if (IMAGE_PAGES === 'separate') {
      // One page-shaped image per page: each reads well on its own in WhatsApp.
      const blobs = await Promise.all(pages.map(pg => toBlob(pg)));
      const files = blobs.map((bl, i) => new File([bl], imgNameFor(bl).replace(/(\.[a-z]+)$/, `-p${i + 1}$1`), { type: bl.type }));
      if (navigator.canShare && navigator.canShare({ files })) {
        navigator.share({ files, title: imgBaseName, text: getShareCaption() })
          .catch(e => { if (e.name !== 'AbortError') files.forEach((f, i) => downloadImageFallback(blobs[i], f.name)); });
      } else files.forEach((f, i) => downloadImageFallback(blobs[i], f.name));
      return;
    }
    // One tall image: the pages one under another with a grey gap between them.
    const GAP = Math.round(20 * R);
    const out = document.createElement('canvas');
    out.width = W; out.height = pages.reduce((h, pg) => h + pg.height, 0) + GAP * (pages.length - 1);
    const octx = out.getContext('2d');
    octx.fillStyle = '#e2e8f0'; octx.fillRect(0, 0, W, out.height);
    let oy = 0;
    pages.forEach(pg => { octx.drawImage(pg, 0, oy); oy += pg.height + GAP; });
    shareBlob(await toBlob(out));

  } catch (e) {
    if (document.body.contains(clone)) document.body.removeChild(clone);
    showToast('Image failed — use Print instead', 'error');
  }
};

const downloadImageFallback = (blob, fileName) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = fileName;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  showToast('Image saved! Share via gallery or WhatsApp');
};

// ── Layout helpers ────────────────────────────────────────────────────────
// A unit value is only valid if it's a non-numeric string longer than 1 char (e.g. "Vial", not "6" or "1")
const isValidUnit = (u) => !!u && isNaN(u) && String(u).trim().length > 1;

// Enrich items: fill in missing/invalid unit from product master at render time
const safeItems = (data?.items || []).map(item => {
  if (isValidUnit(item.unit)) return item;
  const prod = findProduct(item);
  if (!prod) return item;
  return { ...item, unit: prod.unit || '', unitsInBox: item.unitsInBox || prod.unitsInBox || 1 };
});
const safeRows  = data?.rows  || [];

const docWidth = isThermal
  ? 'w-[80mm] min-w-[80mm] max-w-[80mm]'
  : isA5
    ? 'w-full max-w-[148mm]'
    : 'w-full max-w-[210mm]';

// Which format buttons to show per doc type
const showA5     = true;
const showA4     = docType !== 'receipt';
// Analytics tables are four columns wide and unreadable at 68mm; the aging list is two.
const showThermal = docType !== 'report' || isAging;

// Doc type display labels
const docLabel = {
  invoice: 'Invoice',
  dispatch: 'Dispatch Note',
  receipt: 'Payment Receipt',
  ledger: 'Account Statement',
  report: isAging ? 'Receivables Aging' : 'Analytics Report',
  estimate: 'Price Estimate / Quotation',
  creditnote: 'Sales Return / Credit Note',
}[docType] || 'Document';

// Sizing helpers
const sz = (thermal, a5, a4) => isThermal ? thermal : isA5 ? a5 : a4;
const pad = sz('p-3', 'p-5', 'p-7');

// Rate / Amount columns on the items table.
//
// Credit notes get them so the customer can check the arithmetic on a document that
// reduces what they owe — with four returned lines and only a grand total, they cannot.
// NOT on thermal: those column widths were measured against the 68mm head, and a fourth
// column is exactly the kind of change that pushed right-aligned figures past the last dot.
// The thermal credit note stays Description + Qty, unchanged.
const showRateCol   = docType === 'invoice' || docType === 'estimate' || (docType === 'creditnote' && !isThermal);
const showAmountCol = !isThermal && (docType === 'invoice' || docType === 'estimate' || docType === 'creditnote');
const itemColSpan   = 2 + (showRateCol ? 1 : 0) + (showAmountCol ? 1 : 0);

// Masthead sizing.
//
// The navy box is the full width of the document, which is correct for a masthead — the
// complaint that it looked "too wide" was really that the name inside it was too small.
// Measured fill of the business name against the box's inner width:
//
//     thermal  69%   <- the one that looks right
//     A5       46%
//     A4       38%
//
// So this raises the paper sizes to roughly the thermal ratio rather than narrowing the
// box. Thermal returns its existing 16px unchanged: that layout was settled by printing,
// not by measuring on screen, and nothing here may reach it.
//
// The size is derived from the name's length rather than fixed, because the box has to
// hold whatever business name is in settings. `max` is tuned so a 14-character name (the
// default, "Khyber Traders") fills about two thirds; a longer name steps down. The floor
// is today's size, so this can only ever enlarge the name, never shrink it.
const mastheadFontPx = (() => {
  if (isThermal) return 16;
  const min = isA5 ? 20 : 24;
  const max = isA5 ? 30 : 42;
  const chars = Math.max((bizName || '').length, 1);
  return Math.round(Math.max(min, Math.min(max, (max * 14) / chars)));
})();
// The tagline follows the name up, but at a capped rate — it is a subtitle, and matching
// the heading's growth would have it competing for the same attention.
const mastheadScale = mastheadFontPx / sz(16, 20, 24);
const taglineFontPx = +(sz(7, 8, 9) * Math.min(mastheadScale, 1.35)).toFixed(1);

// Ledger totals for credit note
const getCreditNoteLedger = () => {
  if (docType !== 'creditnote' || !data?.customerId) return { prevBalance: 0, newBalance: 0 };
  const ledger = getCustomerLedger(data.customerId);
  let prevBalance = 0;
  if (ledger && ledger.rows) {
    const idx = ledger.rows.findIndex(r => r.id === data.id);
    if (idx > 0) prevBalance = ledger.rows[idx - 1]?.balance || 0;
    else if (idx === 0) prevBalance = ledger.openingBal || 0;
    else prevBalance = ledger.closingBal || 0;
  }
  return { prevBalance, newBalance: prevBalance - (data.total || 0) };
};

// Ledger totals for invoice
const getInvoiceLedger = () => {
  if (docType !== 'invoice' || !data?.customerId) return { prevBalance: 0, received: 0, netBalance: data?.total || 0 };
  const ledger = getCustomerLedger(data.customerId);
  let prevBalance = 0;
  if (ledger && ledger.rows) {
    const idx = ledger.rows.findIndex(r => r.id === data.id);
    if (idx > 0) prevBalance = ledger.rows[idx - 1]?.balance || 0;
    else if (idx === 0) prevBalance = ledger.openingBal || 0;
    else prevBalance = ledger.closingBal || 0;
  }
  const received = data.receivedAmount || 0;
  return { prevBalance, received, netBalance: prevBalance + (data.total || 0) - received };
};

// ── Render ────────────────────────────────────────────────────────────────
return (
<div className="fixed inset-0 bg-white z-[100] overflow-y-auto overflow-x-hidden" id="print-root">

  {/* ── Control bar (hidden on print) ──
      The screen around the document, in the app's own look. It sits outside #print-document, so
      nothing here reaches a printed page, a PDF or an image. `font-ui` because the global rule
      keeps everything else in this overlay in Inter, which is right for the document and not
      for the app's own controls. Every control is 44px on a phone. */}
  <div className="no-print font-ui sticky top-0 z-50 bg-kt-band text-white shadow-md">
    <div className="max-w-[900px] mx-auto px-3 py-2 space-y-2">

      {/* Title (larger screens), paper size, close — one row, so a phone loses as little height as possible */}
      <div className="flex items-center gap-2">
        <div className="hidden sm:block min-w-0 flex-1">
          <p className="font-display text-xl leading-tight truncate">{docLabel}</p>
          <p className="text-xs text-white/70 truncate">{getFileName()}</p>
        </div>
        <div role="group" aria-label="Paper size" className="flex flex-1 sm:flex-none gap-1 rounded-lg bg-white/10 p-1">
          {[
            showThermal && ['thermal', 'Thermal', isThermal],
            showA5 && ['a5', 'A5', isA5],
            showA4 && ['a4', 'A4', !isThermal && !isA5],
          ].filter(Boolean).map(([f, label, on]) => (
            <button
              key={f}
              onClick={() => setPrintConfig({ ...printConfig, format: f })}
              aria-pressed={on}
              className={`flex-1 sm:flex-none sm:px-5 h-11 sm:h-8 rounded-md text-sm font-medium transition-colors ${on ? 'bg-kt-yellow text-kt-ink' : 'text-white/80 hover:bg-white/10'}`}
            >{label}</button>
          ))}
        </div>
        <button
          onClick={() => setPrintConfig(null)}
          aria-label="Close"
          title="Close (Esc)"
          className="inline-flex items-center justify-center w-11 h-11 sm:w-9 sm:h-9 shrink-0 rounded-lg border border-white/25 text-white hover:bg-white/10 transition-colors"
        ><X size={18} strokeWidth={1.5}/></button>
      </div>

      {/* Actions: the two that matter first, then the rest */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
        <div className="flex gap-2">
          <button
            onClick={handleShareHTML}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 h-11 sm:h-9 rounded-lg bg-kt-yellow text-kt-ink text-sm font-medium whitespace-nowrap"
          ><FileDown size={16} strokeWidth={1.5}/> Save / Share</button>
          <button
            onClick={handlePrint}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 h-11 sm:h-9 rounded-lg bg-white text-kt-band text-sm font-medium whitespace-nowrap"
          ><Printer size={16} strokeWidth={1.5}/> Print</button>
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleImageShare}
            title="Share as Image (PNG/JPG) — works with WhatsApp"
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 h-11 sm:h-9 rounded-lg border border-white/25 text-white text-sm font-medium whitespace-nowrap hover:bg-white/10 transition-colors"
          ><Image size={16} strokeWidth={1.5} className="hidden sm:block"/> Image</button>
          {/* A phone cannot reach the thermal printer; the shop computer prints it for them. */}
          {isThermal && onPrintAtShop && hasThermalDoc(docType, isAging) && !(loadDirectSettings().enabled && loadDirectSettings().printer) && (
            <button
              onClick={handleShopPrint}
              disabled={sendingToShop}
              data-shop-print="1"
              title="Send to the shop computer, which prints it on the thermal printer"
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 h-11 sm:h-9 rounded-lg border border-white/25 text-white text-sm font-medium whitespace-nowrap hover:bg-white/10 transition-colors disabled:opacity-60"
            >{sendingToShop ? 'Sending…' : 'Print at shop'}</button>
          )}
          {!isThermal && (
            <button
              onClick={handlePdf}
              title="Colour PDF: in the print window choose Save as PDF (sharp at any zoom)"
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 h-11 sm:h-9 rounded-lg border border-white/25 text-white text-sm font-medium whitespace-nowrap hover:bg-white/10 transition-colors"
            ><FileText size={16} strokeWidth={1.5} className="hidden sm:block"/> PDF</button>
          )}
          <a
            href={`https://wa.me/?text=${generateShareText()}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="WhatsApp"
            title="Send the summary on WhatsApp"
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-2 sm:px-3 h-11 sm:h-9 rounded-lg border border-white/25 text-white text-sm font-medium whitespace-nowrap hover:bg-white/10 transition-colors"
          ><MessageCircle size={16} strokeWidth={1.5} className="hidden sm:block"/>WhatsApp</a>
        </div>
      </div>

      {/* One look on every screen, one on paper: preview, Save / Share, PDF and Image are the same
          document, yellow blocks; Print bakes monochrome in buildHtmlDoc(screenHide). */}
      <p className="hidden sm:block text-xs text-white/70">Preview, Save / Share, PDF and Image are in colour · Print is black &amp; white</p>
    </div>
  </div>

  {/* The ledger switch is a setting of the document, not an action, so it sits above the page and
      scrolls away instead of costing the sticky bar a row on a phone. It shows the mode it is IN. */}
  {docType === 'invoice' && (
    <div className="no-print font-ui flex justify-center px-3 pt-3">
      <button
        onClick={() => setShowPrevBal(v => !v)}
        aria-pressed={!showPrevBal}
        title="Toggle previous balance visibility on invoice"
        className={`inline-flex items-center justify-center px-4 h-11 sm:h-9 rounded-lg border text-sm font-medium whitespace-nowrap transition-colors ${showPrevBal ? 'border-kt-line bg-white text-kt-ink hover:bg-kt-raised' : 'border-kt-ink bg-kt-band text-kt-yellow'}`}
      >{showPrevBal ? 'Full Ledger' : 'Bill Only'}</button>
    </div>
  )}

  {/* A note without a map code says why, here and never on the document. */}
  {docType === 'dispatch' && !mapTarget && (
    <p className="no-print font-ui text-sm text-kt-sub text-center px-3 pt-3">No map QR: add Google Maps Link {data?.deliveryAddressKey === 'address2' ? 2 : 1} to this client.</p>
  )}

  {/* If the browser itself prints this screen (Safari's Share > Print, Ctrl+P), it adds its own header and footer,
      including the page address, which no page can switch off on an iPhone. So the screen prints as a short
      notice instead of a document; the app's own Print and PDF buttons are the way to get one. */}
  <div className="print-guard" aria-hidden="true">
    <p style={{ font: '600 16px system-ui, sans-serif', margin: '0 0 6px' }}>This screen is not for browser printing.</p>
    <p style={{ font: '400 14px system-ui, sans-serif', margin: 0 }}>Go back to the app and use the Print or PDF button on the document.</p>
  </div>

  {/* ── Document ── */}
  {boxed && boxedState !== 'failed' && (
    <div className="no-print px-2 pt-3 pb-6">
      {/* Hidden from screen readers: the receipt below says the same in real text. */}
      <div ref={boxedRef} data-boxed-preview={boxedState} aria-hidden="true" className="mx-auto w-full max-w-[420px] min-h-[60vh] bg-white" />
    </div>
  )}
  <div className={previewScale < 1 ? 'px-2 pb-6' : undefined} data-skin={isThermal ? 'ink' : undefined} style={boxed && boxedState !== 'failed' ? { position: 'fixed', left: '-9999px', top: 0 } : undefined}>
  <div style={previewScale < 1 ? { width: pageW, zoom: previewScale } : undefined}>
  <div
    id="print-document"
    ref={printRef}
    className={`bg-white mx-auto ${docWidth} ${pad}${isThermal ? '' : ' font-doc'}`}
    style={{ fontFamily: isThermal ? "'Inter', system-ui, sans-serif" : DOC_FONT_STACK_LIVE, ...(isThermal ? {} : { fontVariantNumeric: 'lining-nums tabular-nums' }), lineHeight: isThermal ? 1.5 : 1.4, fontSize: isThermal ? '10px' : isA5 ? '11px' : '12px', border: isThermal ? 'none' : '1px solid #cbd5e1', borderRadius: isThermal ? '0' : sz('','8px','10px'), overflow: 'hidden' }}
  >

    {/* ── Header ── */}
    <div className="keep-together" style={{ textAlign: 'center', marginBottom: sz('14px','12px','14px'), borderRadius: isThermal ? '0' : sz('','6px 6px 0 0','8px 8px 0 0'), overflow: 'hidden', border: '2px solid #0f172a' }}>
      {showBizName && (
        <div data-dk="1" style={{ background: BLK.fill, padding: sz('12px 10px','10px 16px','12px 20px') }}>
          <div className={isThermal ? undefined : 'doc-serif'} style={{ fontSize: `${mastheadFontPx}px`, fontWeight: 900, letterSpacing: '1px', textTransform: 'uppercase', color: BLK.ink, lineHeight: isThermal ? 1.2 : 1.1 }}>
            {bizName}
          </div>
          {bizTagline && <div style={{ fontSize: `${taglineFontPx}px`, textTransform: 'uppercase', letterSpacing: '2px', fontWeight: 600, color: BLK.inkMuted, marginTop: isThermal ? '4px' : '2px' }}>
            {bizTagline}
          </div>}
          {/* Contact line. Brighter than the tagline because it is the actionable part —
              a phone number someone squints at, not decoration. overflowWrap keeps a long
              address inside the 68mm box instead of overrunning the head. */}
          {bizContact && <div style={{ fontSize: `${taglineFontPx}px`, letterSpacing: '0.3px', fontWeight: 600, color: BLK.inkMuted, marginTop: isThermal ? '3px' : '1px', lineHeight: isThermal ? 1.5 : 1.35, overflowWrap: 'anywhere' }}>
            {bizContact}
          </div>}
          {!isThermal && (
            <div style={{ marginTop: sz('', '6px', '8px') }}>
              <span style={{ display: 'inline-block', background: BLK.ink, color: BLK.fill, padding: sz('', '2px 14px', '3px 18px'), borderRadius: '4px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '2.5px', fontSize: sz('', '8.5px', '9.5px'), lineHeight: 1.5 }}>{docLabel}</span>
            </div>
          )}
        </div>
      )}
      {(isThermal || !showBizName) && (
      <div style={{ textAlign: 'center', padding: sz('5px 8px','7px 10px','8px 12px'), background: 'white' }}>
        <span data-dk="1" style={{
          display: 'inline-block',
          background: BLK.fill,
          color: BLK.ink,
          padding: sz('3px 12px','4px 16px','5px 20px'),
          borderRadius: '4px',
          fontWeight: 800,
          textTransform: 'uppercase',
          letterSpacing: '2.5px',
          fontSize: sz('7px','8.5px','9.5px'),
          lineHeight: 1.5,
        }}>
          {docLabel}
        </span>
      </div>
      )}
    </div>

    {/* ── Customer / Doc Meta ── */}
    {docType !== 'report' && data && (
      <div className="keep-together" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: sz('14px','16px','20px'), gap: '8px', background: '#f8fafc', borderRadius: sz('6px','7px','8px'), borderLeft: `3px solid #0f172a`, padding: sz('8px 6px','8px 12px 8px 9px','10px 14px 10px 11px') }}>
        {/* Left: customer */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: sz('7px','8.5px','9px'), textTransform: 'uppercase', fontWeight: 700, letterSpacing: '1.2px', color: '#1d4ed8', marginBottom: '3px' }}>
            {docType === 'ledger' ? 'Account Holder' : 'Customer'}
          </div>
          <div style={{ fontSize: sz('12px','15px','18px'), fontWeight: 900, lineHeight: 1.2, wordBreak: 'break-word', color: '#0f172a' }}>
            {data.customerName || 'Unknown'}
          </div>
          {docType === 'dispatch' && data.customerDetails && (
            <div style={{ marginTop: '6px', fontSize: sz('8.5px','10px','11px'), color: '#1e3a5f', background: '#dbeafe', padding: '8px 10px', borderRadius: '6px', border: '1px solid #93c5fd', lineHeight: 1.7, display: 'flex', flexDirection: 'column', gap: sz('4px','5px','6px') }}>
              {/* No contact person: the phone alone. Thermal keeps the line it always had, because its markup is locked;
                  the sharp print and the image, drawn from lib/dispatchLayout.js, never show "N/A". */}
              {(contactShown || data.customerDetails.phone) && (
                <div style={{ fontWeight: 700 }}>
                  {contactShown}
                  {data.customerDetails.phone && <span style={{ fontWeight: 400, color: '#1e3a5f' }}>{contactShown ? ' · ' : ''}{data.customerDetails.phone}</span>}
                </div>
              )}
              {(() => {
                const useKey = data.deliveryAddressKey || 'address1';
                const rawAddr = useKey === 'address2' ? data.customerDetails.address2 : data.customerDetails.address1;
                const onPaper = !isThermal && mapTarget;   // thermal's markup is locked: only what the bill itself holds
                const addr = onPaper ? withoutLinks(rawAddr) : rawAddr;
                const mapLink = onPaper || (useKey === 'address2' ? data.customerDetails.map2 : data.customerDetails.map1);
                return (<>
                  {addr && <div style={{ color: '#1e3a5f' }}>{addr}</div>}
                  {mapLink && (() => {
                    // A4/A5: the code, drawn in the document. Thermal keeps its line as it was (its
                    // markup is locked); its image and iPhone PDF swap the line for the code on their copy.
                    const qr = !isThermal ? qrPath(scanTarget(mapLink)) : null;
                    if (qr) return (
                      <div data-map-qr="1" style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '8px' }}>
                        <svg width={sz(0, 76, 84)} height={sz(0, 76, 84)} viewBox={qr.box} shapeRendering="crispEdges" style={{ flexShrink: 0, background: '#fff', display: 'block' }}><path d={qr.d} fill="#000" /></svg>
                        <span style={{ fontSize: sz('8px', '9px', '10px'), fontWeight: 800, letterSpacing: '0.8px', textTransform: 'uppercase', color: '#1e3a5f', lineHeight: 1.3 }}>{MAP_CAPTION}</span>
                      </div>
                    );
                    return (
                    <div style={{ fontSize: sz('7.5px','8.5px','9px'), color: '#6366f1', wordBreak: 'break-all', lineHeight: 1.6 }}>
                      🗺 {mapLink}
                    </div>
                    );
                  })()}
                </>);
              })()}
            </div>
          )}
          {docType === 'ledger' && data.phone && (
            <div style={{ fontSize: '9px', color: '#334155', marginTop: '2px' }}>{data.phone}</div>
          )}
        </div>

        {/* Right: ref + date */}
        <div style={{ textAlign: 'right', flexShrink: 0, paddingLeft: '6px', minWidth: 0 }}>
          {docType !== 'ledger' && (
            <>
              <div style={{ fontSize: sz('7px','8.5px','9px'), textTransform: 'uppercase', fontWeight: 700, letterSpacing: '1px', color: '#1d4ed8', marginBottom: '4px' }}>Ref #</div>
              <div style={{ fontWeight: 800, fontSize: sz('11px','13px','14px'), color: '#0f172a', fontFamily: 'monospace', letterSpacing: '0.5px' }}>{data.id || '—'}</div>
              {isThermal ? (
                <>
                  <div style={{ color: '#475569', fontSize: sz('9px','10px','11px'), marginTop: sz('3px','4px','5px'), fontWeight: 600 }}>{formatDateDisp(data.date)}</div>
                  {docType === 'invoice' && data.salespersonName && (
                    <div style={{ fontSize: sz('7px','8px','9px'), color: '#64748b', marginTop: sz('3px','4px','5px'), fontWeight: 500 }}>by {byName}</div>
                  )}
                </>
              ) : (
                <div style={{ color: '#475569', fontSize: sz('', '10px', '11px'), marginTop: '3px', fontWeight: 600 }}>
                  {formatDateDisp(data.date)}{docType === 'invoice' && data.salespersonName && <span style={{ color: '#64748b', fontWeight: 500 }}> · by {byName}</span>}
                </div>
              )}
            </>
          )}
          {docType === 'ledger' && (
            <>
              <div style={{ fontSize: '7px', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '1px', color: '#1d4ed8', marginBottom: '2px' }}>Printed</div>
              <div style={{ fontWeight: 700, fontSize: sz('8px','9px','10px') }}>{formatDateDisp(getLocalDateStr())}</div>
              <div style={{ fontSize: sz('7.5px','8px','9px'), color: '#334155', marginTop: '2px', fontWeight: 600 }}>
                {formatDateDisp(data.dateRange?.start)} – {formatDateDisp(data.dateRange?.end)}
              </div>
            </>
          )}
        </div>
      </div>
    )}

    {/* ── Dispatch Logistics ── */}
    {docType === 'dispatch' && data && (
      <div className="keep-together" style={{ marginBottom: sz('14px','12px','14px'), background: '#f8fafc', padding: sz('8px','12px','14px'), borderRadius: sz('6px','7px','8px'), borderLeft: '3px solid #0f172a', fontSize: sz('9.5px','11px','11.5px'), color: '#1e293b' }}>
        <div style={{ fontWeight: 800, textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '5px', fontSize: sz('7.5px','9.5px','10px'), color: '#1d4ed8' }}>
          Logistics / Delivery
        </div>
        <div><strong>Method:</strong> {data.vehicle || 'N/A'}</div>
        {data.transportCompany && (
          <div style={{ marginTop: '3px' }}>
            <strong>Transport Co:</strong> {data.transportCompany} &nbsp; {data.biltyNumber && <><strong>Consignment No:</strong> {data.biltyNumber}</>}
          </div>
        )}
        {data.driverName && (
          <div style={{ marginTop: '3px' }}>
            <strong>{data.transportCompany ? 'Booked By' : 'Rider / Driver'}:</strong> {data.driverName} &nbsp; {data.driverPhone && <><strong>Phone:</strong> {data.driverPhone}</>}
          </div>
        )}
      </div>
    )}

    {/* ── Report Content ── */}
    {docType === 'report' && data && (
      <div style={{ color: '#1e293b' }}>
        <div className="keep-together" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: sz('6px','10px','12px'), borderBottom: '2px solid #1e293b', paddingBottom: '8px', flexWrap: 'wrap', gap: '6px' }}>
          <div>
            <div style={{ fontSize: sz('14px','18px','22px'), fontWeight: 900, lineHeight: 1.2 }}>{data.title || 'Report'}</div>
            <div style={{ fontSize: '9px', color: '#334155', marginTop: '3px' }}>Generated {formatDateDisp(data.generatedOn || getLocalDateStr())}</div>
          </div>
          <div style={{ textAlign: 'right', background: '#f1f5f9', padding: '6px 12px', borderRadius: '8px', flexShrink: 0 }}>
            <div style={{ fontSize: '7.5px', fontWeight: 700, color: '#1d4ed8', textTransform: 'uppercase', letterSpacing: '1px' }}>Period</div>
            <div style={{ fontWeight: 800, color: '#1e293b', fontSize: '11px' }}>{data.dateFilter || 'All Time'}</div>
          </div>
        </div>

        {/* Criteria box */}
        {(data.appliedFilters?.companies || data.appliedFilters?.company || data.appliedFilters?.customers || data.appliedFilters?.customer || data.appliedFilters?.salespersons || data.appliedFilters?.salesperson || data.appliedFilters?.customStart || data.appliedFilters?.scope) && (
          <div className="keep-together" style={{ marginBottom: sz('8px','12px','14px'), padding: sz('6px 8px','8px 12px','10px 14px'), background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '8px', fontSize: sz('7px','8px','9px') }}>
            <div style={{ fontWeight: 800, color: '#0369a1', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '5px', fontSize: sz('6px','7px','7.5px') }}>
              Filters Applied
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', color: '#0c4a6e' }}>
              {(data.appliedFilters.companies || data.appliedFilters.company) && <span><strong>Brand:</strong> {data.appliedFilters.companies || data.appliedFilters.company}</span>}
              {(data.appliedFilters.customers || data.appliedFilters.customer) && <span><strong>Client:</strong> {data.appliedFilters.customers || data.appliedFilters.customer}</span>}
              {(data.appliedFilters.salespersons || data.appliedFilters.salesperson) && <span><strong>Staff:</strong> {data.appliedFilters.salespersons || data.appliedFilters.salesperson}</span>}
              {data.appliedFilters.customStart && <span><strong>From:</strong> {formatDateDisp(data.appliedFilters.customStart)} <strong>To:</strong> {formatDateDisp(data.appliedFilters.customEnd)}</span>}
              {data.appliedFilters.scope && <span><strong>Showing:</strong> {data.appliedFilters.scope}</span>}
            </div>
          </div>
        )}

        {isAging ? (() => {
          const rows = aging.rows || [];
          const money = (n) => 'Rs.' + Math.round(Number(n) || 0).toLocaleString('en-US');
          // Past 60 days is the reason this sheet exists; colour follows the screen.
          const tone = (d) => d > 90 ? '#be123c' : d > 60 ? '#b45309' : '#1e293b';

          // Four boxes side by side need ~17mm each; at 68mm the labels wrap to shreds, so
          // the roll gets the same figures stacked as label-and-amount rows instead.
          const summary = isThermal ? (
            <div className="keep-together" style={{ marginBottom: '6px', border: '1px solid #cbd5e1', borderRadius: '6px', padding: '4px 6px', background: '#f8fafc' }}>
              {agingBuckets.map(b => (
                <div key={b.key} style={{ display: 'flex', justifyContent: 'space-between', gap: '4px', fontSize: '8px', fontWeight: 700, padding: '1px 0' }}>
                  <span style={{ overflowWrap: 'anywhere', color: '#475569' }}>{b.label}</span>
                  <span style={{ overflowWrap: 'anywhere', textAlign: 'right', color: b.key === 'd90plus' ? '#be123c' : '#1e293b' }}>{money(aging.totals?.[b.key])}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="keep-together" style={{
              display: 'flex', flexWrap: 'wrap', gap: sz('4px','6px','8px'),
              marginBottom: sz('8px','12px','14px'),
            }}>
              {agingBuckets.map(b => (
                <div key={b.key} style={{
                  flex: '1 1 0', minWidth: 0,
                  border: '1px solid #e2e8f0', borderRadius: '8px',
                  padding: sz('4px 5px','6px 8px','8px 10px'), background: '#f8fafc',
                }}>
                  <div style={{ fontSize: sz('6px','7px','7.5px'), fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.5px', color: '#64748b' }}>{b.label}</div>
                  <div style={{ fontSize: sz('8px','10px','11px'), fontWeight: 900, color: b.key === 'd90plus' ? '#be123c' : '#1e293b', overflowWrap: 'anywhere' }}>
                    {money(aging.totals?.[b.key])}
                  </div>
                </div>
              ))}
            </div>
          );

          const grandTotal = (
            <div className="keep-together" style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px',
              background: BLK.fill, color: BLK.ink, borderRadius: '8px',
              padding: sz('6px 8px','8px 12px','10px 14px'), marginTop: sz('8px','10px','12px'),
              fontWeight: 900, fontSize: sz('9px','12px','14px'),
            }} data-dk="1">
              <span>TOTAL OUTSTANDING ({aging.customerCount ?? rows.length})</span>
              <span style={{ overflowWrap: 'anywhere' }}>{money(aging.grandTotal)}</span>
            </div>
          );

          if (rows.length === 0) {
            return <div>{summary}<div style={{ padding: '16px', textAlign: 'center', color: '#64748b', fontSize: sz('8px','9px','10px') }}>Nothing outstanding.</div>{grandTotal}</div>;
          }

          // Thermal: seven columns cannot fit 68mm, so the roll carries a collection list: the biggest debt first,
          // one line a customer (name, age of the oldest unpaid bill, amount due) and one for their last payment.
          // The sharp printer route (lib/thermalDocs.js) lays out the same list. All widths stay percentage-based
          // and every amount is allowed to wrap (CLAUDE.md).
          if (isThermal) {
            const list = [...rows].sort((a, b) => (Number(b.totalOutstanding) || 0) - (Number(a.totalOutstanding) || 0));
            const cols = (number, name, days, due, extra = {}) => (
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '3px', ...extra }}>
                <span style={{ width: '8%', flexShrink: 0 }}>{number}</span>
                <span style={{ flex: '1 1 0', overflowWrap: 'anywhere' }}>{name}</span>
                <span style={{ width: '13%', flexShrink: 0, textAlign: 'right' }}>{days}</span>
                <span style={{ width: '27%', flexShrink: 0, textAlign: 'right', overflowWrap: 'anywhere' }}>{due}</span>
              </div>
            );
            return (
              <div>
                {summary}
                {cols('#', 'Customer', 'Days', 'Due', { fontSize: '8px', fontWeight: 900, textTransform: 'uppercase', borderTop: '1.5px solid #1e293b', borderBottom: '1.5px solid #1e293b', padding: '2px 0' })}
                {list.map((r, i) => (
                  <div key={i} className="keep-together" style={{ borderBottom: '1px solid #cbd5e1', padding: '3px 0' }}>
                    {cols(i + 1, <strong>{r.name}</strong>, <span style={{ color: tone(r.oldestAgeDays), fontWeight: 700 }}>{r.oldestAgeDays}</span>,
                      <strong>{Math.round(Number(r.totalOutstanding) || 0).toLocaleString('en-US')}</strong>, { fontSize: '9px' })}
                    <div style={{ fontSize: '7.5px', paddingLeft: '9%', color: '#475569' }}>
                      {r.lastPayment ? `Last paid ${formatDateDisp(r.lastPayment.date)}, Rs. ${Math.round(Number(r.lastPayment.amount) || 0).toLocaleString('en-US')}` : 'No payment yet'}
                    </div>
                  </div>
                ))}
                {grandTotal}
              </div>
            );
          }

          return (
            <div>
              {summary}
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: sz('8px','8.5px','10px') }}>
                <thead>
                  <tr data-dk="1" style={{ background: BLK.fill, color: BLK.ink }}>
                    <th style={{ padding: sz('5px 4px','6px 5px 6px 12px','8px 8px 8px 14px'), textAlign: 'left', fontWeight: 800 }}>Customer</th>
                    <th style={{ padding: sz('5px 4px','6px 5px','8px 8px'), textAlign: 'center', fontWeight: 800, whiteSpace: 'nowrap' }}>Oldest</th>
                    {agingBuckets.map(b => (
                      <th key={b.key} style={{ padding: sz('5px 4px','6px 5px','8px 8px'), textAlign: 'right', fontWeight: 800 }}>{b.label}</th>
                    ))}
                    <th style={{ padding: sz('5px 4px','6px 12px 6px 5px','8px 14px 8px 8px'), textAlign: 'right', fontWeight: 800 }}>Total Due</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i} style={{ borderBottom: '1px solid #f1f5f9', background: i % 2 === 0 ? '#fff' : '#f8fafc', pageBreakInside: 'avoid', breakInside: 'avoid' }}>
                      <td style={{ padding: sz('6px 4px','7px 5px 7px 12px','9px 8px 9px 14px'), fontWeight: 600, wordBreak: 'break-word', lineHeight: sz('1.5','1.35','1.35') }}>
                        {r.name}
                        {r.phone ? <span style={{ fontSize: '7.5px', color: '#64748b', display: 'block' }}>{r.phone}</span> : null}
                      </td>
                      <td style={{ padding: sz('6px 4px','7px 5px','9px 8px'), textAlign: 'center', whiteSpace: 'nowrap', fontWeight: 800, color: tone(r.oldestAgeDays) }}>
                        {r.oldestAgeDays}d
                      </td>
                      {agingBuckets.map(b => (
                        <td key={b.key} style={{ padding: sz('6px 4px','7px 5px','9px 8px'), textAlign: 'right', color: b.key === 'd90plus' && (r.buckets?.[b.key] || 0) > 0 ? '#be123c' : '#334155' }}>
                          {(r.buckets?.[b.key] || 0) > 0 ? money(r.buckets[b.key]) : '—'}
                        </td>
                      ))}
                      <td style={{ padding: sz('6px 4px','7px 12px 7px 5px','9px 14px 9px 8px'), textAlign: 'right', fontWeight: 800 }}>{money(r.totalOutstanding)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr data-dk="1" style={{ background: BLK.fill, color: BLK.ink, fontWeight: 900 }}>
                    <td style={{ padding: sz('6px 4px','7px 5px 7px 12px','9px 8px 9px 14px') }}>TOTAL ({aging.customerCount ?? rows.length})</td>
                    <td />
                    {agingBuckets.map(b => (
                      <td key={b.key} style={{ padding: sz('6px 4px','7px 5px','9px 8px'), textAlign: 'right' }}>{money(aging.totals?.[b.key])}</td>
                    ))}
                    <td style={{ padding: sz('6px 4px','7px 12px 7px 5px','9px 14px 9px 8px'), textAlign: 'right' }}>{money(aging.grandTotal)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          );
        })() : data.view === 'Overview' ? (
          <div className="keep-together" style={{ border: '1px solid #e2e8f0', borderRadius: '12px', overflow: 'hidden' }}>
            <div data-dk="1" style={{ background: BLK.fill, color: BLK.ink, padding: sz('8px 12px','10px 16px','12px 20px'), fontSize: sz('9px','10px','11px'), fontWeight: 800, letterSpacing: '1px', textTransform: 'uppercase' }}>
              Profit & Loss Summary
            </div>
            <div style={{ padding: sz('12px','16px','20px') }}>
              {[
                { label: 'Gross Product Sales', val: data.stats?.productRevenue || 0, color: '#1e293b' },
                { label: 'Total COGS', val: data.stats?.totalCOGS || 0, neg: true, color: '#dc2626' },
                { label: 'Gross Margin', val: data.stats?.grossMargin || 0, bold: true, divider: true },
                { label: 'Delivery Billed (+)', val: data.stats?.deliveryBilled || 0, color: '#0369a1', small: true },
                { label: 'Transport Expenses (−)', val: data.stats?.transportExpense || 0, neg: true, color: '#dc2626', small: true },
                { label: 'Operational Expenses (−)', val: data.stats?.totalExpenses || 0, neg: true, color: '#dc2626', small: true },
              ].map((row, i) => (
                <div key={i} style={{
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  padding: sz('4px 0','5px 0','6px 0'),
                  borderTop: row.divider ? '1px solid #e2e8f0' : 'none',
                  marginTop: row.divider ? sz('6px','8px','10px') : 0,
                  paddingTop: row.divider ? sz('8px','10px','12px') : sz('4px','5px','6px'),
                  fontWeight: row.bold ? 800 : 500,
                  fontSize: row.small ? sz('8px','9px','10px') : sz('9px','10px','11px'),
                }}>
                  <span style={{ color: '#1e293b' }}>{row.label}:</span>
                  <span style={{ color: row.color || '#1e293b' }}>
                    {row.neg ? '− ' : ''}Rs. {Math.abs(row.val).toLocaleString('en-US')}
                  </span>
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '2.5px solid #1e293b', marginTop: sz('8px','10px','12px'), paddingTop: sz('8px','10px','12px'), fontWeight: 900, fontSize: sz('14px','18px','22px') }}>
                <span>Net Profit:</span>
                <span style={{ color: (data.stats?.netProfit || 0) >= 0 ? '#059669' : '#dc2626' }}>
                  Rs. {(data.stats?.netProfit || 0).toLocaleString('en-US')}
                </span>
              </div>
            </div>
          </div>
        ) : data.view === 'Insights' ? (
          <div className="keep-together" style={{ border: '1px solid #e2e8f0', borderRadius: '12px', overflow: 'hidden' }}>
            <div data-dk="1" style={{ background: BLK.fill, color: BLK.ink, padding: sz('8px 12px','10px 16px','12px 20px'), fontSize: sz('9px','10px','11px'), fontWeight: 800, letterSpacing: '1px', textTransform: 'uppercase' }}>
              P&L Insights Report
            </div>
            <div style={{ padding: sz('12px','16px','20px') }}>
              {(data.rows || []).map((row, i) => {
                const item = row['P&L Item'] || '';
                const amt = row['Amount (Rs)'];
                const note = row['Notes'] || '';
                const isNetProfit = item === 'Net Profit';
                const isGrossProfit = item === 'Gross Profit';
                const isHeader = isNetProfit || isGrossProfit;
                const hasAmt = amt !== '' && amt !== undefined && amt !== null;
                return (
                  <div key={i} style={{
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    padding: sz('4px 0','5px 0','6px 0'),
                    borderTop: isNetProfit ? '2.5px solid #1e293b' : isGrossProfit ? '1px solid #e2e8f0' : 'none',
                    marginTop: isHeader ? sz('4px','6px','8px') : 0,
                    paddingTop: isHeader ? sz('6px','8px','10px') : sz('4px','5px','6px'),
                    fontWeight: isHeader ? 800 : 500,
                    fontSize: isNetProfit ? sz('11px','13px','15px') : sz('8.5px','9.5px','10.5px'),
                    borderBottom: '1px solid #f8fafc',
                  }}>
                    <span style={{ color: '#1e293b' }}>{item}</span>
                    <div style={{ textAlign: 'right' }}>
                      {hasAmt && (
                        <span style={{ color: isNetProfit ? (Number(amt) >= 0 ? '#059669' : '#dc2626') : isGrossProfit ? '#4f46e5' : Number(amt) < 0 ? '#dc2626' : '#1e293b', fontWeight: isHeader ? 900 : 600 }}>
                          {Number(amt) < 0 ? '− ' : ''}Rs.{Math.abs(Number(amt)).toLocaleString('en-US')}
                        </span>
                      )}
                      {note && <span style={{ fontSize: sz('7px','7.5px','8px'), color: '#1e293b', marginLeft: '6px' }}>{note}</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: sz('8px','9px','10px') }}>
            <thead>
              <tr data-dk="1" style={{ background: BLK.fill, color: BLK.ink }}>
                <th style={{ padding: sz('5px 4px','7px 6px 7px 12px','8px 8px 8px 14px'), textAlign: 'left', fontWeight: 800 }}>Name</th>
                {data.view !== 'Receivables' && <th style={{ padding: sz('5px 4px','7px 6px','8px 8px'), textAlign: 'center', fontWeight: 800 }}>Qty</th>}
                {data.view !== 'Receivables' && <th style={{ padding: sz('5px 4px','7px 6px','8px 8px'), textAlign: 'right', fontWeight: 800 }}>Revenue</th>}
                <th style={{ padding: sz('5px 4px','7px 12px 7px 6px','8px 14px 8px 8px'), textAlign: 'right', fontWeight: 800 }}>
                  {data.view === 'Receivables' ? 'Balance' : 'Gross Profit'}
                </th>
              </tr>
            </thead>
            <tbody>
              {safeRows.map((r, i) => {
                const rName = r['Product Name'] || r['Brand Name'] || r['Customer Name'] || r['Staff Name'] || r.Name || '—';
                const rBrand = r['Brand'] || r.Company || '';
                const rQty = r['Qty Sold'] || r.Qty || 0;
                const rRev = r['Revenue (Rs)'] || r.Revenue || 0;
                const rGP = r['Gross Profit (Rs)'] || r['Outstanding (Rs)'] || r.GrossProfit || r.Amount || 0;
                return (
                <tr key={i} style={{ borderBottom: '1px solid #f1f5f9', background: i % 2 === 0 ? '#fff' : '#f8fafc', pageBreakInside: 'avoid', breakInside: 'avoid' }}>
                  <td style={{ padding: sz('6px','8px 8px 8px 12px','9px 9px 9px 14px'), fontWeight: 600, wordBreak: 'break-word', lineHeight: sz('1.5','1.35','1.35') }}>
                    {rName}
                    {rBrand ? <span style={{ fontSize: '7.5px', color: '#1e293b', display: 'block' }}>{rBrand}</span> : null}
                  </td>
                  {data.view !== 'Receivables' && <td style={{ padding: sz('6px','8px','9px'), textAlign: 'center', whiteSpace: 'nowrap' }}>{Number(rQty).toLocaleString('en-US')}</td>}
                  {data.view !== 'Receivables' && <td style={{ padding: sz('6px','8px','9px'), textAlign: 'right', whiteSpace: 'nowrap' }}>Rs.{Number(rRev).toLocaleString('en-US')}</td>}
                  <td style={{ padding: sz('6px','8px 12px 8px 8px','9px 14px 9px 9px'), textAlign: 'right', fontWeight: 800, color: '#059669', whiteSpace: 'nowrap' }}>
                    Rs.{Number(rGP).toLocaleString('en-US')}
                  </td>
                </tr>
                );
              })}
              {safeRows.length === 0 && (
                <tr><td colSpan={data.view === 'Receivables' ? 2 : 4} style={{ padding: '16px', textAlign: 'center', color: '#1e293b' }}>No data</td></tr>
              )}
            </tbody>
            {safeRows.length > 0 && (() => {
              const totalQty = safeRows.reduce((s,r) => s + (Number(r['Qty Sold']||r.Qty)||0), 0);
              const totalRev = safeRows.reduce((s,r) => s + (Number(r['Revenue (Rs)']||r.Revenue)||0), 0);
              const totalGP = safeRows.reduce((s,r) => s + (Number(r['Gross Profit (Rs)']||r['Outstanding (Rs)']||r.GrossProfit||r.Amount)||0), 0);
              return (
                <tfoot>
                  <tr data-dk="1" style={{ background: BLK.fill, color: BLK.ink, fontWeight: 900, fontSize: sz('8px','9px','10px') }}>
                    <td style={{ padding: sz('6px 4px','8px 6px 8px 12px','9px 8px 9px 14px') }}>TOTAL ({safeRows.length})</td>
                    {data.view !== 'Receivables' && <td style={{ padding: sz('6px','8px','9px'), textAlign: 'center', whiteSpace: 'nowrap' }}>{totalQty.toLocaleString('en-US')}</td>}
                    {data.view !== 'Receivables' && <td style={{ padding: sz('6px','8px','9px'), textAlign: 'right', whiteSpace: 'nowrap' }}>Rs.{totalRev.toLocaleString('en-US')}</td>}
                    <td style={{ padding: sz('6px','8px 12px 8px 8px','9px 14px 9px 9px'), textAlign: 'right', whiteSpace: 'nowrap' }}>Rs.{totalGP.toLocaleString('en-US')}</td>
                  </tr>
                </tfoot>
              );
            })()}
          </table>
        )}
      </div>
    )}

    {/* ── Invoice / Dispatch / Credit Note Items Table ── */}
    {(docType === 'invoice' || docType === 'dispatch' || docType === 'estimate' || docType === 'creditnote') && (
      <>
        <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', marginBottom: sz('16px','20px','24px'), fontSize: sz('9.5px','11px','12px') }}>
          <thead>
            <tr data-dk="1" style={{ background: BLK.fill }}>
              <th style={{ padding: sz('6px 2px 6px 0','5px 4px 5px 12px','5px 6px 5px 14px'), textAlign: 'left', fontWeight: 800, color: BLK.ink, textTransform: 'uppercase', fontSize: sz('7.5px','8.5px','9px'), letterSpacing: '0.5px', width: isThermal ? (docType === 'dispatch' ? '65%' : '48%') : (docType === 'dispatch' ? '65%' : '50%') }}>
                Description
              </th>
              <th style={{ padding: sz('6px 2px','5px 4px','5px 6px'), textAlign: 'center', fontWeight: 800, color: BLK.ink, textTransform: 'uppercase', fontSize: sz('7.5px','8.5px','9px'), letterSpacing: '0.5px', whiteSpace: 'nowrap', width: isThermal ? (docType === 'dispatch' ? '35%' : '10%') : (docType === 'dispatch' ? '35%' : '9%') }}>
                {docType === 'dispatch' ? 'Qty / Pack' : 'Qty'}
              </th>
              {showRateCol && (
                <th style={{ padding: sz('6px 2px','5px 4px','5px 6px'), textAlign: 'right', fontWeight: 800, color: BLK.ink, textTransform: 'uppercase', fontSize: sz('7.5px','8.5px','9px'), letterSpacing: '0.5px', whiteSpace: 'nowrap', width: isThermal ? '42%' : '17%' }}>
                  Rate
                </th>
              )}
              {showAmountCol && (
                <th style={{ padding: sz('','5px 12px 5px 4px','5px 14px 5px 4px'), textAlign: 'right', fontWeight: 800, color: BLK.ink, textTransform: 'uppercase', fontSize: sz('','8.5px','9px'), letterSpacing: '0.5px', whiteSpace: 'nowrap', width: '24%' }}>
                  Amount
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {safeItems.map((item, idx) => (
              <tr key={idx} style={{ borderBottom: '1px solid #f1f5f9', pageBreakInside: 'avoid', breakInside: 'avoid', background: idx % 2 === 1 ? '#f8fafc' : '#ffffff' }}>
                <td style={{ padding: sz('6px 2px 6px 0','5px 4px 5px 12px','5px 6px 5px 14px'), fontWeight: 600, wordBreak: 'break-word', lineHeight: sz('1.5','1.35','1.35'), color: '#1e293b' }}>
                  {item?.name || '—'}
                  {item?.isBonus && (
                    <span style={{ marginLeft: '5px', padding: '1px 5px', background: '#d1fae5', color: '#059669', fontSize: '6.5px', fontWeight: 800, borderRadius: '4px', textTransform: 'uppercase', border: '1px solid #a7f3d0', letterSpacing: '0.5px' }}>
                      Bonus
                    </span>
                  )}
                </td>
                <td style={{ padding: sz('6px 2px','5px 4px','5px 6px'), textAlign: docType === 'dispatch' ? 'left' : 'center', fontWeight: 600, lineHeight: sz('1.5','1.35','1.35'), color: '#334155', whiteSpace: docType === 'dispatch' ? 'normal' : 'nowrap' }}>
                  {docType === 'dispatch' ? (() => {
                    const { qty, uib, boxes, loose } = getDispatchParts(item);
                    // Product first, for the same reason getDispatchParts reads it first:
                    // correcting a product must reach the notes already raised.
                    const rawUnit = findProduct(item)?.unit || item?.unit || '';
                    const unitLabel = rawUnit && isNaN(rawUnit) && String(rawUnit).trim().length > 1 ? rawUnit : '';
                    if (uib <= 1) return <span style={{ fontWeight: 800, color: '#1e293b' }}>{qty}{unitLabel && <span style={{ fontWeight: 500, color: '#334155', fontSize: sz('7.5px','8px','8.5px'), marginLeft: '3px' }}>{unitLabel}</span>}</span>;
                    return (
                      <div>
                        <div style={{ fontWeight: 800, color: '#1e293b', fontSize: sz('9.5px','10px','11px') }}>
                          {qty}{unitLabel && <span style={{ fontWeight: 500, color: '#334155', fontSize: sz('7.5px','8px','8.5px'), marginLeft: '3px' }}>{unitLabel}</span>}
                        </div>
                        {boxes > 0 && (
                          <div style={{ marginTop: '2px', display: 'flex', flexWrap: 'wrap', gap: '2px' }}>
                            <span style={{ background: '#e0f2fe', color: '#0369a1', borderRadius: '3px', padding: '1px 4px', fontWeight: 700, fontSize: sz('7px','7.5px','8px') }}>
                              {boxes} {boxes === 1 ? 'Pack' : 'Packs'}
                            </span>
                            {loose > 0 && (
                              <span style={{ background: '#fef3c7', color: '#92400e', borderRadius: '3px', padding: '1px 4px', fontWeight: 700, fontSize: sz('7px','7.5px','8px') }}>
                                {loose} Loose
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })() : (item?.quantity || 0)}
                </td>
                {showRateCol && (
                  <td style={{ padding: sz('6px 2px','5px 4px','5px 6px'), textAlign: 'right', color: '#1e293b', whiteSpace: 'nowrap' }}>
                    {item?.isBonus ? (
                      <span style={{ color: '#059669', fontWeight: 800, fontSize: sz('7px','8px','9px'), textTransform: 'uppercase' }}>Free</span>
                    ) : (
                      <>
                        <span>Rs.{(item?.price || 0).toLocaleString('en-US')}</span>
                        {isThermal && (
                          <span style={{ display: 'block', fontWeight: 800, marginTop: '2px', paddingTop: '1px', borderTop: '1px dotted #e2e8f0', fontSize: '9px', color: '#1e293b' }}>
                            = {((item?.price || 0) * (item?.quantity || 0)).toLocaleString('en-US')}
                          </span>
                        )}
                      </>
                    )}
                    {item?.isBonus && item?.originalPrice && (
                      <span style={{ display: 'block', fontSize: '7px', textDecoration: 'line-through', color: '#1e293b', marginTop: '1px' }}>
                        Rs.{item.originalPrice}
                      </span>
                    )}
                  </td>
                )}
                {showAmountCol && (
                  <td style={{ padding: sz('','5px 12px 5px 4px','5px 14px 5px 4px'), textAlign: 'right', fontWeight: 800, color: '#1e293b', whiteSpace: 'nowrap' }}>
                    {item?.isBonus
                      ? <span style={{ color: '#059669' }}>Rs. 0</span>
                      : `Rs. ${((item?.price || 0) * (item?.quantity || 0)).toLocaleString('en-US')}`}
                  </td>
                )}
              </tr>
            ))}
            {safeItems.length === 0 && (
              <tr>
                <td colSpan={itemColSpan} style={{ padding: '16px', textAlign: 'center', color: '#1e293b' }}>
                  No items
                </td>
              </tr>
            )}
          </tbody>
          {docType === 'dispatch' && safeItems.length > 0 && (() => {
            const totalUnits = safeItems.reduce((s, i) => s + (Number(i.quantity) || 0), 0);
            const totalPacks = safeItems.reduce((s, i) => s + getDispatchParts(i).boxes, 0);
            // A sealed bag is one whole thing somebody carries, not broken stock, so it is
            // counted on its own rather than swept in with the loose vials.
            const totalBags = safeItems.reduce((s, i) => s + getDispatchParts(i).bags, 0);
            // Every unit is either in a pack or it is loose. The old `uib > 1 ? loose : 0`
            // dropped every line that has no box size, so a 25kg bag, a drum or anything
            // else sold as a single thing appeared in "units total" and in neither column —
            // a note reading "80 units · 3 Packs · 35 Loose" where 3 packs of twelve is 36,
            // leaving nine units the person loading the vehicle could not account for.
            // getDispatchParts already returns loose = qty for an unboxed line; the guard
            // was throwing that away.
            const totalLoose = safeItems.reduce((s, i) => s + getDispatchParts(i).loose, 0);
            return (
              <tfoot>
                <tr style={{ borderTop: '2px solid #1e293b' }}>
                  <td style={{ padding: sz('6px 2px','5px 4px 5px 12px','5px 6px 5px 14px'), fontWeight: 700, fontSize: sz('8px','9px','10px'), color: '#1e293b' }}>
                    Total SKUs: <strong style={{ color: '#1e293b' }}>{safeItems.length}</strong>
                  </td>
                  <td colSpan={1} style={{ padding: sz('6px','8px','9px'), textAlign: 'left', fontWeight: 800, color: '#1e293b' }}>
                    <div style={{ fontSize: sz('8.5px','9.5px','10.5px'), fontWeight: 800, color: '#1e293b', marginBottom: (totalPacks > 0 || totalBags > 0) ? '3px' : 0 }}>
                      {totalUnits} units total
                    </div>
                    {(totalPacks > 0 || totalBags > 0) && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '3px' }}>
                        {totalPacks > 0 && (
                          <span style={{ background: '#e0f2fe', color: '#0369a1', borderRadius: '3px', padding: '1px 4px', fontWeight: 700, fontSize: sz('7px','7.5px','8px') }}>
                            {totalPacks} {totalPacks === 1 ? 'Pack' : 'Packs'}
                          </span>
                        )}
                        {totalBags > 0 && (
                          <span style={{ background: '#dcfce7', color: '#166534', borderRadius: '3px', padding: '1px 4px', fontWeight: 700, fontSize: sz('7px','7.5px','8px') }}>
                            {totalBags} {totalBags === 1 ? 'Bag' : 'Bags'}
                          </span>
                        )}
                        {totalLoose > 0 && (
                          <span style={{ background: '#fef3c7', color: '#92400e', borderRadius: '3px', padding: '1px 4px', fontWeight: 700, fontSize: sz('7px','7.5px','8px') }}>
                            {totalLoose} Loose
                          </span>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              </tfoot>
            );
          })()}
          {docType === 'invoice' && safeItems.length > 0 && (
            <tfoot>
              <tr style={{ borderTop: '2px solid #1e293b' }}>
                <td style={{ padding: sz('6px 2px','5px 4px 5px 12px','5px 6px 5px 14px'), fontWeight: 700, fontSize: sz('8px','9px','10px'), color: '#1e293b' }}>
                  Total SKUs: <strong style={{ color: '#1e293b' }}>{safeItems.length}</strong>
                </td>
                <td style={{ padding: sz('6px 2px','5px 4px','5px 6px'), textAlign: 'center', fontWeight: 800, color: '#1e293b', fontSize: sz('8px','9px','10px') }}>
                  {safeItems.reduce((s, i) => s + (i.quantity || 0), 0)} units
                </td>
                <td colSpan={isThermal ? 1 : 2} />
              </tr>
            </tfoot>
          )}
        </table>

        {/* Proof of handover.
            The dispatch note is the one document that physically changes hands, and it was
            the only one with nowhere to record that it did. A4/A5 only — the thermal slip's
            geometry is measured against the 68mm head and is left exactly as it is. */}
        {docType === 'dispatch' && !isThermal && (
          <div className="keep-together" style={{ display: 'flex', gap: sz('','10px','14px'), marginBottom: sz('','16px','20px') }}>
            {[
              { label: 'Delivered By', filled: [data.driverName, data.driverPhone].filter(Boolean).join(' · '), hint: 'Rider / Driver' },
              { label: 'Received By', filled: '', hint: 'Name & CNIC' },
              { label: 'Signature & Date', filled: '', hint: '' },
            ].map((box, i) => (
              <div key={i} style={{ flex: '1 1 0', minWidth: 0, border: '1px solid #cbd5e1', borderRadius: sz('','7px','8px'), padding: sz('','8px 10px','10px 12px') }}>
                <div style={{ fontSize: sz('','7px','7.5px'), fontWeight: 800, textTransform: 'uppercase', letterSpacing: '1px', color: '#1d4ed8' }}>
                  {box.label}
                </div>
                {/* Pre-filled where the document already knows the answer; blank to sign otherwise. */}
                <div style={{ fontSize: sz('','9px','10px'), fontWeight: 700, color: '#1e293b', marginTop: '4px', minHeight: sz('','13px','15px'), wordBreak: 'break-word' }}>
                  {box.filled || '\u00A0'}
                </div>
                <div style={{ borderBottom: '1px dashed #94a3b8', marginTop: sz('','12px','16px') }} />
                {box.hint && <div style={{ fontSize: sz('','6.5px','7px'), color: '#64748b', marginTop: '3px' }}>{box.hint}</div>}
              </div>
            ))}
          </div>
        )}

        {/* Estimate Totals */}
        {docType === 'estimate' && data && (() => {
          const estimateSubtotal = safeItems.reduce((s, i) => s + (i?.isBonus ? 0 : (i?.price || 0) * (i?.quantity || 0)), 0);
          const estimateGrandTotal = estimateSubtotal + (Number(data.deliveryBilled) || 0);
          return (
            <div className="keep-together" style={{ marginLeft: 'auto', width: isThermal ? '100%' : sz('','240px','280px'), borderTop: '2px solid #7c3aed', paddingTop: sz('8px','10px','12px') }}>
              {[
                { label: 'Items Subtotal', val: `Rs. ${estimateSubtotal.toLocaleString('en-US')}` },
                (data.deliveryBilled || 0) > 0 && { label: 'Delivery', val: `Rs. ${Number(data.deliveryBilled).toLocaleString('en-US')}`, muted: true },
                { label: 'Estimated Total', val: `Rs. ${estimateGrandTotal.toLocaleString('en-US')}`, bold: true, large: true, divider: true },
              ].filter(Boolean).map((row, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: sz('3px','4px','5px'), paddingRight: sz('','12px','14px'), borderTop: row.divider ? '1px solid #e2e8f0' : 'none', paddingTop: row.divider ? sz('4px','5px','7px') : 0, marginTop: row.divider ? sz('3px','4px','5px') : 0, fontWeight: row.bold ? 800 : 500, fontSize: row.large ? sz('10px','12px','13px') : sz('8px','9px','10px'), fontVariantNumeric: 'tabular-nums' }}>
                  <span style={{ color: row.muted ? '#1e293b' : '#1e293b' }}>{row.label}:</span>
                  <span style={{ color: row.bold ? '#7c3aed' : '#1e293b' }}>{row.val}</span>
                </div>
              ))}
            </div>
          );
        })()}

        {/* Invoice Totals */}
        {docType === 'invoice' && data && (() => {
          const { prevBalance, received, netBalance } = getInvoiceLedger();
          const totalSavings = safeItems.reduce((s, i) => s + (i?.isBonus ? (i?.originalPrice || 0) * (i?.quantity || 0) : 0), 0);
          const invoiceDiscount = Number(data.discount || 0);
          const itemsSubtotal = (data.total || 0) - (data.deliveryBilled || 0) + invoiceDiscount;

          return (
            <div className="keep-together" style={{ marginLeft: 'auto', width: isThermal ? '100%' : sz('','240px','280px'), borderTop: '2px solid #0f172a', paddingTop: sz('8px','10px','12px') }}>
              {[
                { label: 'Items Subtotal', val: `Rs. ${itemsSubtotal.toLocaleString('en-US')}` },
                (data.deliveryBilled || 0) > 0 && { label: `Delivery (${data.vehicle || ''})`, val: `Rs. ${Number(data.deliveryBilled).toLocaleString('en-US')}`, muted: true },
                invoiceDiscount > 0 && { label: 'Discount', val: `− Rs. ${invoiceDiscount.toLocaleString('en-US')}`, color: '#b45309' },
                { label: 'Current Bill', val: `Rs. ${(data.total || 0).toLocaleString('en-US')}`, bold: true, large: true, divider: true },
                showPrevBal && { label: 'Previous Balance', val: `Rs. ${prevBalance.toLocaleString('en-US')}`, top: true },
                showPrevBal && { label: 'Subtotal', val: `Rs. ${(prevBalance + (data.total || 0)).toLocaleString('en-US')}`, bold: true },
                received > 0 && { label: 'Payment Received', val: `− Rs. ${received.toLocaleString('en-US')}`, color: '#15803d' },
              ].filter(Boolean).map((row, i) => row && (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: sz('3px','4px','5px'), paddingRight: sz('','12px','14px'), borderTop: row.divider || row.top ? '1px solid #e2e8f0' : 'none', paddingTop: row.divider || row.top ? sz('4px','5px','7px') : 0, marginTop: row.divider || row.top ? sz('3px','4px','5px') : 0, fontWeight: row.bold ? 800 : 500, fontSize: row.large ? sz('10px','12px','13px') : sz('8px','9px','10px') }}>
                  <span style={{ color: '#334155' }}>{row.label}:</span>
                  <span style={{ color: row.color || '#0f172a', fontVariantNumeric: 'tabular-nums' }}>{row.val}</span>
                </div>
              ))}
              <div data-dk="1" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: BLK.fill, borderRadius: sz('4px','5px','6px'), marginTop: sz('6px','8px','10px'), padding: sz('6px 8px','8px 12px','10px 14px'), fontWeight: 900, fontSize: sz('12px','13px','15px'), color: BLK.ink, fontVariantNumeric: 'tabular-nums' }}>
                <span>Net Balance:</span>
                <span>Rs. {(showPrevBal ? netBalance : ((data.total || 0) - received)).toLocaleString('en-US')}</span>
              </div>
              {totalSavings > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: sz('6px','8px','10px'), padding: sz('5px 8px','6px 10px','8px 12px'), background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: '8px', fontWeight: 800, fontSize: sz('8px','9px','10px'), color: '#065f46' }}>
                  <span>Bonus Savings:</span>
                  <span>Rs. {totalSavings.toLocaleString('en-US')}</span>
                </div>
              )}
            </div>
          );
        })()}
        {/* Credit Note Totals */}
        {docType === 'creditnote' && data && (() => {
          const cnSubtotal = safeItems.reduce((s, i) => s + (i?.isBonus ? 0 : (i?.price || 0) * (i?.quantity || 0)), 0);
          const { prevBalance, newBalance } = getCreditNoteLedger();
          return (
            <div className="keep-together" style={{ marginLeft: 'auto', width: isThermal ? '100%' : sz('','240px','280px'), borderTop: '2px solid #e11d48', paddingTop: sz('8px','10px','12px') }}>
              {[
                { label: 'Items Subtotal', val: `Rs. ${cnSubtotal.toLocaleString('en-US')}` },
                { label: 'Credit Note', val: `− Rs. ${cnSubtotal.toLocaleString('en-US')}`, bold: true, large: true, divider: true, color: '#e11d48' },
                { label: 'Previous Balance', val: `Rs. ${prevBalance.toLocaleString('en-US')}`, top: true },
                { label: 'Balance After Return', val: `Rs. ${newBalance.toLocaleString('en-US')}`, bold: true, color: newBalance <= 0 ? '#059669' : '#1e293b' },
              ].map((row, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: sz('3px','4px','5px'), paddingRight: sz('','12px','14px'), borderTop: row.divider || row.top ? '1px solid #e2e8f0' : 'none', paddingTop: row.divider || row.top ? sz('4px','5px','7px') : 0, marginTop: row.divider || row.top ? sz('3px','4px','5px') : 0, fontWeight: row.bold ? 800 : 500, fontSize: row.large ? sz('10px','12px','13px') : sz('8px','9px','10px'), fontVariantNumeric: 'tabular-nums' }}>
                  <span style={{ color: '#1e293b' }}>{row.label}:</span>
                  <span style={{ color: row.color || '#1e293b' }}>{row.val}</span>
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '2px solid #e11d48', marginTop: sz('4px','5px','6px'), paddingTop: sz('5px','6px','8px'), fontWeight: 900, fontSize: sz('12px','13px','15px'), color: '#e11d48', fontVariantNumeric: 'tabular-nums' }}>
                <span>Net Balance:</span>
                <span>Rs. {newBalance.toLocaleString('en-US')}</span>
              </div>
              {(data.originalInvoiceId || data.reason) && (
                <div style={{ marginTop: sz('6px','8px','10px'), fontSize: sz('7px','8px','9px'), color: '#334155', lineHeight: 1.6 }}>
                  {data.originalInvoiceId && <div><strong>Ref Invoice:</strong> {data.originalInvoiceId}</div>}
                  {data.reason && <div><strong>Reason:</strong> {data.reason}</div>}
                </div>
              )}
            </div>
          );
        })()}

        <div style={{ clear: 'both' }}></div>

        {/* ── Invoice Notes ── */}
        {data?.notes && (
          <div className="keep-together" style={{ marginTop: sz('10px','14px','18px'), padding: sz('8px 10px','10px 14px','12px 16px'), background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '8px', fontSize: sz('8px','9px','10px'), color: '#78350f' }}>
            <div style={{ fontWeight: 800, textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '4px', fontSize: sz('7px','7.5px','8px'), color: '#92400e' }}>Notes / Remarks</div>
            <div style={{ lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{data.notes}</div>
          </div>
        )}

        {/* ── Estimate Disclaimer ── */}
        {docType === 'estimate' && (
          <div className="keep-together" style={{ marginTop: sz('12px','16px','20px'), border: '1.5px solid #7c3aed', borderRadius: '8px', fontSize: sz('6.5px','7.5px','8.5px') }}>
            <div style={{ background: '#7c3aed', color: 'white', padding: sz('4px 8px','5px 12px','6px 14px'), fontWeight: 900, textAlign: 'center', letterSpacing: '0.5px', textTransform: 'uppercase', fontSize: sz('6.5px','7px','8px'), borderRadius: '6px 6px 0 0' }}>
              Important Notice — Rates &amp; Availability
            </div>
            <div style={{ padding: sz('6px 8px','8px 12px','10px 14px'), background: '#faf5ff', color: '#4c1d95', lineHeight: 1.7, fontWeight: 600, fontSize: sz('7px','8px','9px'), borderRadius: '0 0 6px 6px' }}>
              ⚠ Rates and availability can change anytime without prior notice. This estimate is for reference purposes only and does <strong>not</strong> constitute a final invoice. Final pricing will be confirmed at the time of order.
            </div>
          </div>
        )}

        {/* ── Credit Note Acknowledgement ── */}
        {docType === 'creditnote' && (
          <div className="keep-together" style={{ marginTop: sz('12px','16px','20px'), border: '1.5px solid #e11d48', borderRadius: '8px', fontSize: sz('6.5px','7.5px','8.5px') }}>
            <div style={{ background: '#e11d48', color: 'white', padding: sz('4px 8px','5px 12px','6px 14px'), fontWeight: 900, textAlign: 'center', letterSpacing: '0.5px', textTransform: 'uppercase', fontSize: sz('6.5px','7px','8px'), borderRadius: '6px 6px 0 0' }}>
              Credit Note Acknowledgement
            </div>
            <div style={{ padding: sz('6px 8px','8px 12px','10px 14px'), background: '#fff1f2', color: '#881337', lineHeight: 1.7, fontWeight: 600, fontSize: sz('7px','8px','9px'), borderRadius: '0 0 6px 6px' }}>
              This credit note reduces the customer's outstanding balance by the amount shown above. The returned goods have been accepted subject to inspection and verification.
            </div>
          </div>
        )}

        {/* ── Return / Exchange Policy ── */}
        {docType !== 'estimate' && docType !== 'creditnote' && <div className="keep-together" style={{ marginTop: sz('12px','12px','14px'), border: '1.5px solid #1e293b', borderRadius: '8px', fontSize: sz('6.5px','8.5px','9.5px') }}>
          <div data-dk="1" style={{ background: BLK.fill, color: BLK.ink, padding: sz('4px 8px','5px 12px','6px 14px'), fontWeight: 900, textAlign: 'center', letterSpacing: '0.5px', textTransform: 'uppercase', fontSize: sz('6.5px','7px','8px'), borderRadius: '6px 6px 0 0' }}>
            "No" Return / Exchange Policy on Some Items
          </div>
          <div style={{ padding: sz('6px 8px','6px 10.5px','8px 12.5px'), background: '#f8fafc', borderRadius: '0 0 6px 6px' }}>
            <div style={{ color: '#334155', lineHeight: sz('1.7','1.45','1.45'), marginBottom: sz('4px','4px','5px') }}>
              To ensure <strong>"Reliable, Authentic &amp; Storage Maintained"</strong> Vet. Medical Supplies, there is a <strong>No Return / No Exchange</strong> policy for the following items:
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: sz('1px','2px','3px'), color: '#1e293b', fontWeight: 700 }}>
              {['1. Vaccines','2. Sprays','3. Imported Products','4. Surgical Items','5. Items with <6 Months Expiry','6. Damaged / Soiled Package'].map((item, i) => (
                <div key={i} style={{ padding: sz('1.5px 0','1px 0','1.5px 0') }}>{item}</div>
              ))}
            </div>
            <div style={{ marginTop: sz('4px','6px','8px'), textAlign: 'center', fontWeight: 800, color: '#1e293b', textTransform: 'uppercase', letterSpacing: '1px', fontSize: sz('6px','7px','7.5px'), borderTop: '1px dashed #cbd5e1', paddingTop: sz('4px','5px','6px') }}>
              {showBizName ? `${bizName}${bizTagline ? ` · ${bizTagline}` : ''}` : ''}
            </div>
          </div>
        </div>}
      </>
    )}

    {/* ── Receipt Content ── */}
    {docType === 'receipt' && data && (
      <div className="keep-together">
        <div style={{ background: '#f0fdf4', padding: sz('16px 12px','24px 20px','32px 24px'), border: '2px solid #bbf7d0', borderRadius: sz('10px','14px','16px'), textAlign: 'center', marginBottom: sz('14px','12px','14px') }}>
          <div style={{ fontSize: sz('7.5px','8.5px','9px'), fontWeight: 700, color: '#15803d', textTransform: 'uppercase', letterSpacing: '2px' }}>
            Amount Received
          </div>
          <div style={{ fontSize: sz('26px','32px','40px'), fontWeight: 900, color: '#059669', marginTop: sz('4px','6px','8px'), lineHeight: 1.3, fontVariantNumeric: 'tabular-nums' }}>
            Rs. {(data.receivedAmount || 0).toLocaleString('en-US')}
          </div>
          {(data.discount || 0) > 0 && (
            <div style={{ marginTop: sz('4px','6px','8px'), fontSize: sz('8px','9px','10px'), fontWeight: 700, color: '#92400e', background: '#fef3c7', borderRadius: '6px', padding: sz('3px 8px','4px 10px','5px 12px'), display: 'inline-block' }}>
              + Round-off Discount: Rs. {Number(data.discount).toLocaleString('en-US')}
            </div>
          )}
          {data.note && (
            <div style={{ marginTop: sz('6px','8px','10px'), fontSize: sz('9px','10px','11px'), fontWeight: 700, color: '#15803d', lineHeight: 1.4 }}>
              {data.note}
            </div>
          )}
        </div>
        <div style={{ borderTop: '2px solid #1e293b', paddingTop: sz('10px','14px','16px') }}>
          {[
            { label: 'Previous Balance', val: `Rs. ${(data.prevBalance || 0).toLocaleString('en-US')}`, color: '#334155' },
            { label: 'Cash / Cheque Received', val: `− Rs. ${(data.receivedAmount || 0).toLocaleString('en-US')}`, color: '#059669' },
            (data.discount || 0) > 0 && { label: 'Round-off Discount', val: `− Rs. ${Number(data.discount).toLocaleString('en-US')}`, color: '#d97706' },
            (data.discount || 0) > 0 && { label: 'Total Credited', val: `− Rs. ${(data.totalCredit || data.receivedAmount || 0).toLocaleString('en-US')}`, color: '#059669', bold: true },
          ].filter(Boolean).map((r, i) => (
            <div key={i} style={{ display: 'flex', justifyContent: 'space-between', marginBottom: sz('5px','7px','8px'), fontWeight: r.bold ? 800 : 600, fontSize: sz('10px','11px','12px'), color: r.color }}>
              <span>{r.label}:</span><span>{r.val}</span>
            </div>
          ))}
          <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900, fontSize: sz('11px','14px','16px'), color: '#1e293b', borderTop: '1px solid #e2e8f0', paddingTop: sz('6px','8px','10px'), marginTop: sz('4px','5px','6px'), fontVariantNumeric: 'tabular-nums' }}>
            <span>Remaining Balance:</span>
            <span>Rs. {(data.newBalance || 0).toLocaleString('en-US')}</span>
          </div>
        </div>
      </div>
    )}

    {/* ── Ledger Content ── */}
    {docType === 'ledger' && data && (() => {
      const isSimple = (data.ledgerMode || 'simple') === 'simple';
      const closingBal = (data.openingBal || 0) + (data.totalDebit || 0) - (data.totalCredit || 0);
      if (!isThermal) {
        // A4/A5 in the boxes of the drawn documents (lib/boxDraw.js): ruled columns, ink only. A bill reads as a
        // sum: its items in a small table of their own, then its total under Dr, so no rate ever stands in Dr or Cr. The thermal markup below is locked.
        const INK = '#142339', HAIR = '#cbd2de', TINT = '#f3f5f9', edge = sz('', '12px', '14px'), fs = sz('', '10px', '11px'), small = sz('', '9px', '10px');
        const n = (v) => (v || 0).toLocaleString('en-US');
        const cell = (i, over) => ({ padding: `${sz('', '5px', '6px')} ${i === 4 ? edge : '8px'} ${sz('', '5px', '6px')} ${i === 0 ? edge : '8px'}`, textAlign: i > 1 ? 'right' : 'left', verticalAlign: 'top', borderLeft: i ? `1px solid ${HAIR}` : 'none', fontVariantNumeric: 'tabular-nums', ...(i === 1 ? { overflowWrap: 'anywhere' } : { whiteSpace: 'nowrap' }), ...over });
        const inner = (i, last, over) => ({ padding: `${sz('', '2px', '2.5px')} 8px ${last ? '5px' : sz('', '2px', '2.5px')}`, textAlign: i ? 'right' : 'left', verticalAlign: 'top', borderLeft: i ? `1px solid ${HAIR}` : 'none', fontVariantNumeric: 'tabular-nums', ...(i ? { whiteSpace: 'nowrap' } : { overflowWrap: 'anywhere' }), ...over });
        const innerW = sz('', [undefined, '13%', '20%', '23%'], [undefined, '10%', '17%', '19%']);
        const figures = (row, over) => [(row.debit || 0) > 0 ? n(row.debit) : '', (row.credit || 0) > 0 ? n(row.credit) : '', n(row.balance)].map((v, i) => <td key={i} style={cell(i + 2, { fontWeight: i === 2 ? 800 : 700, ...over })}>{v}</td>);
        return (
        <div style={{ color: INK, fontSize: fs, padding: '0 2px' }}>
          <div className="keep-together" style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', border: `1.5px solid ${INK}`, marginBottom: sz('', '12px', '14px') }}>
            {[['Opening', data.openingBal], ['Debit (Dr)', data.totalDebit], ['Credit (Cr)', data.totalCredit], ['Balance', closingBal]].map(([label, val], i) => (
              <div key={label} style={{ padding: `${sz('', '6px', '8px')} ${edge}`, borderLeft: i ? `1px solid ${HAIR}` : 'none', background: i === 3 ? TINT : '#fff' }}>
                <div style={{ fontSize: small, fontWeight: 500 }}>{label}</div>
                <div style={{ fontSize: sz('', '12px', '14px'), fontWeight: i === 3 ? 800 : 600, fontVariantNumeric: 'tabular-nums' }}>Rs. {n(val)}</div>
              </div>
            ))}
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', border: `1.5px solid ${INK}` }}>
            <thead>
              <tr data-dk="1" style={{ background: BLK.fill, color: BLK.ink }}>
                {['Date', 'Particulars', 'Dr', 'Cr', 'Balance'].map((h, i) => (
                  <th key={h} style={{ ...cell(i, { borderLeft: 'none' }), fontSize: small, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px', width: sz('', ['15%', undefined, '15%', '15%', '18%'][i], ['13%', undefined, '14%', '14%', '16%'][i]) }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {safeRows.map((row, r) => {
                const lines = isSimple ? [] : billLines(row), top = { borderTop: `1.5px solid ${INK}` }, more = lines.length > 0;
                return (
                  <React.Fragment key={row.id || r}>
                    <tr data-with-next={more ? '1' : undefined} style={{ ...(isSimple ? { borderTop: `1px solid ${HAIR}` } : top), background: isSimple ? '#fff' : TINT, breakInside: 'avoid', pageBreakInside: 'avoid', ...(more ? { breakAfter: 'avoid', pageBreakAfter: 'avoid' } : {}) }}>
                      <td style={cell(0)}>{formatDateDisp(row.date)}</td>
                      <td style={cell(1, { fontWeight: 600 })}>{row.desc || '-'}{!isSimple && row.ref ? <span style={{ fontWeight: 500 }}>{' '}{row.ref}</span> : null}</td>
                      {more ? [2, 3, 4].map(i => <td key={i} style={cell(i)} />) : figures(row)}
                    </tr>
                    {more && (
                      <tr data-with-next="1" style={{ breakInside: 'auto', pageBreakInside: 'auto' }}>
                        <td colSpan={2} style={{ padding: `6px 8px 6px ${edge}` }}>
                          <table data-bill-items="1" style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', border: `1px solid ${HAIR}`, fontSize: small }}>
                            <tbody>
                              <tr data-with-next="1" style={{ background: TINT, borderBottom: `1px solid ${HAIR}` }}>
                                {['Item', 'Qty', 'Rate', 'Amount'].map((h, i) => <td key={h} style={{ ...inner(i, false, { fontWeight: 600 }), color: '#55607a', width: innerW[i] }}>{h}</td>)}
                              </tr>
                              {lines.map((li, k) => (
                                <tr key={k} data-with-next={k === lines.length - 1 ? '1' : undefined} style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}>
                                  {[li.name, li.qty, li.rate, li.amount].map((v, i) => <td key={i} style={inner(i, k === lines.length - 1)}>{v}</td>)}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </td>
                        {[2, 3, 4].map(i => <td key={i} style={cell(i)} />)}
                      </tr>
                    )}
                    {more && (
                      <tr style={{ breakInside: 'avoid', pageBreakInside: 'avoid', breakBefore: 'avoid', pageBreakBefore: 'avoid' }}>
                        <td colSpan={2} style={cell(0, { textAlign: 'right', fontWeight: 700, paddingTop: 0, paddingRight: '16px' })}>{closeLabel(row)}</td>
                        {figures(row, { paddingTop: 0 })}
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
              {safeRows.length === 0 && <tr><td colSpan={5} style={{ padding: '12px', textAlign: 'center' }}>No transactions in this period</td></tr>}
              {/* In the body, not a tfoot: Print repeats a tfoot under every page, and the grand total belongs at the end only. */}
              <tr style={{ breakInside: 'avoid', pageBreakInside: 'avoid', background: TINT, borderTop: `1.5px solid ${INK}` }}>
                <td colSpan={2} style={cell(0, { fontWeight: 800 })}>Totals</td>
                {[data.totalDebit, data.totalCredit, closingBal].map((v, i) => <td key={i} style={cell(i + 2, { fontWeight: 800 })}>{n(v)}</td>)}
              </tr>
            </tbody>
          </table>
          <div data-dk="1" className="keep-together" style={{ background: BLK.fill, color: BLK.ink, display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '12px', padding: `${sz('', '8px', '10px')} ${edge}` }}>
            <span style={{ fontWeight: 700, fontSize: sz('', '12px', '14px') }}>CLOSING BALANCE</span>
            <span style={{ fontWeight: 800, fontSize: sz('', '18px', '22px'), fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>Rs. {n(closingBal)}</span>
          </div>
        </div>
        );
      }
      return (
      <>
        {/* Compact summary bar — 4 figures inline, smaller for thermal */}
        <div className="keep-together" style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: sz('4px','6px','8px'), marginBottom: sz('12px','14px','16px') }}>
          {[
            { label: 'Opening', val: data.openingBal || 0, color: '#1e293b', bg: '#f8fafc', border: '#e2e8f0' },
            { label: 'Debit (Dr)', val: data.totalDebit || 0, color: '#4338ca', bg: '#eef2ff', border: '#c7d2fe' },
            { label: 'Credit (Cr)', val: data.totalCredit || 0, color: '#059669', bg: '#f0fdf4', border: '#bbf7d0' },
            { label: 'Balance', val: closingBal, color: closingBal > 0 ? '#be123c' : '#065f46', bg: closingBal > 0 ? '#fff1f2' : '#f0fdf4', border: closingBal > 0 ? '#fecdd3' : '#bbf7d0' },
          ].map((item, i) => (
            <div key={i} style={{ background: item.bg, border: `1px solid ${item.border}`, borderRadius: sz('6px','7px','8px'), padding: sz('4px 4px','5px 6px','6px 8px'), textAlign: 'center' }}>
              <div style={{ fontSize: sz('5.5px','6.5px','7px'), fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px', color: '#1e293b', marginBottom: '2px', whiteSpace: 'nowrap' }}>{item.label}</div>
              <div style={{ fontSize: sz('8px','10px','11px'), fontWeight: 900, color: item.color, fontVariantNumeric: 'tabular-nums', lineHeight: 1.2, wordBreak: 'break-all' }}>Rs.{item.val.toLocaleString('en-US')}</div>
            </div>
          ))}
        </div>

        {/* Ledger table */}
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: sz('8.5px','9px','10px'), tableLayout: 'fixed' }}>
          <thead>
            <tr data-dk="1" style={{ background: BLK.fill, color: BLK.ink }}>
              <th style={{ padding: sz('6px 2px','5px 4px 5px 12px','5px 6px 5px 14px'), textAlign: 'left', fontWeight: 800, textTransform: 'uppercase', fontSize: sz('6.5px','7px','7.5px'), letterSpacing: '0.5px', width: isThermal ? '14%' : '13%' }}>Date</th>
              <th style={{ padding: sz('6px 2px','5px 4px','5px 6px'), textAlign: 'left', fontWeight: 800, textTransform: 'uppercase', fontSize: sz('6.5px','7px','7.5px'), letterSpacing: '0.5px' }}>Particulars</th>
              <th style={{ padding: sz('6px 2px','5px 4px','5px 6px'), textAlign: 'right', fontWeight: 800, textTransform: 'uppercase', fontSize: sz('6.5px','7px','7.5px'), letterSpacing: '0.5px', whiteSpace: 'nowrap', width: isThermal ? '15%' : '15%' }}>Dr</th>
              <th style={{ padding: sz('6px 2px','5px 4px','5px 6px'), textAlign: 'right', fontWeight: 800, textTransform: 'uppercase', fontSize: sz('6.5px','7px','7.5px'), letterSpacing: '0.5px', whiteSpace: 'nowrap', width: isThermal ? '15%' : '15%' }}>Cr</th>
              <th style={{ padding: sz('6px 2px','5px 12px 5px 4px','5px 14px 5px 6px'), textAlign: 'right', fontWeight: 800, textTransform: 'uppercase', fontSize: sz('6.5px','7px','7.5px'), letterSpacing: '0.5px', whiteSpace: 'nowrap', width: isThermal ? '16%' : '17%' }}>Bal</th>
            </tr>
          </thead>
          <tbody>
            {safeRows.map((row, i) => (
              <tr key={row.id || i} style={{ borderBottom: '1px solid #f1f5f9', background: i % 2 === 0 ? '#fff' : '#f8fafc', pageBreakInside: 'avoid', breakInside: 'avoid' }}>
                <td style={{ padding: sz('5px 2px','7px 4px 7px 12px','8px 6px 8px 14px'), color: '#334155', whiteSpace: 'nowrap', fontSize: sz('6.5px','8px','9px') }}>
                  {formatDateDisp(row.date)}
                </td>
                <td style={{ padding: sz('5px 2px','7px 4px','8px 6px'), wordBreak: 'break-word' }}>
                  <span style={{ fontWeight: 700, display: 'block', lineHeight: sz('1.5','1.35','1.35'), color: row.isCreditNote ? '#be123c' : '#1e293b', fontSize: sz('7px','8.5px','9.5px') }}>{row.desc || '—'}</span>
                  {!isSimple && <span style={{ fontSize: sz('6px','7px','7.5px'), color: '#1e293b', fontWeight: 500, display: 'block', marginTop: '1px', wordBreak: 'break-all' }}>{row.ref || ''}</span>}
                  {!isSimple && (row.lineItems || []).length > 0 && (row.lineItems || []).map((li, idx) => (
                    <div key={idx} style={{ fontSize: sz('6px','7px','7.5px'), color: '#1e293b', display: 'flex', justifyContent: 'space-between', marginTop: '2px', paddingLeft: '6px' }}>
                      <span style={{ flex: 1 }}>{li.isBonus ? '🎁 ' : '• '}{li.name} ×{li.qty}{!li.isBonus && ` @ Rs.${(li.price||0).toLocaleString('en-US')}`}</span>
                      <span style={{ fontWeight: 700, marginLeft: '6px', flexShrink: 0 }}>{li.isBonus ? 'FREE' : `Rs.${(li.subtotal||0).toLocaleString('en-US')}`}</span>
                    </div>
                  ))}
                  {!isSimple && (row.deliveryBilled || 0) > 0 && (
                    <div style={{ fontSize: sz('6px','7px','7.5px'), color: '#1e293b', display: 'flex', justifyContent: 'space-between', paddingLeft: '6px', marginTop: '1px' }}>
                      <span>+ Delivery</span><span>Rs.{(row.deliveryBilled||0).toLocaleString('en-US')}</span>
                    </div>
                  )}
                </td>
                <td style={{ padding: sz('5px 2px','7px 4px','8px 6px'), textAlign: 'right', fontWeight: 800, color: '#4338ca', fontVariantNumeric: 'tabular-nums', fontSize: sz('7px','8.5px','9.5px'), whiteSpace: 'nowrap' }}>
                  {(row.debit || 0) > 0 ? (row.debit || 0).toLocaleString('en-US') : '—'}
                </td>
                <td style={{ padding: sz('5px 2px','7px 4px','8px 6px'), textAlign: 'right', fontWeight: 800, color: '#059669', fontVariantNumeric: 'tabular-nums', fontSize: sz('7px','8.5px','9.5px'), whiteSpace: 'nowrap' }}>
                  {(row.credit || 0) > 0 ? (row.credit || 0).toLocaleString('en-US') : '—'}
                </td>
                <td style={{ padding: sz('5px 2px','7px 12px 7px 4px','8px 14px 8px 6px'), textAlign: 'right', fontWeight: 900, color: (row.balance || 0) > 0 ? '#be123c' : '#065f46', fontVariantNumeric: 'tabular-nums', fontSize: sz('7px','8.5px','9.5px'), whiteSpace: 'nowrap' }}>
                  {(row.balance || 0).toLocaleString('en-US')}
                </td>
              </tr>
            ))}
            {safeRows.length === 0 && (
              <tr><td colSpan={5} style={{ padding: '12px', textAlign: 'center', color: '#1e293b' }}>No transactions in this period</td></tr>
            )}
          </tbody>
          <tfoot>
            <tr data-dk="1" style={{ background: BLK.fill, color: BLK.ink }}>
              <td colSpan={2} style={{ padding: sz('6px 2px','5px 4px','5px 6px'), textAlign: 'right', fontWeight: 700, textTransform: 'uppercase', fontSize: sz('6.5px','7px','7.5px'), letterSpacing: '0.5px' }}>
                Totals:
              </td>
              <td style={{ padding: sz('6px 2px','5px 4px','5px 6px'), textAlign: 'right', fontWeight: 900, fontVariantNumeric: 'tabular-nums', fontSize: sz('7px','8.5px','9.5px'), whiteSpace: 'nowrap' }}>{(data.totalDebit || 0).toLocaleString('en-US')}</td>
              <td style={{ padding: sz('6px 2px','5px 4px','5px 6px'), textAlign: 'right', fontWeight: 900, fontVariantNumeric: 'tabular-nums', fontSize: sz('7px','8.5px','9.5px'), whiteSpace: 'nowrap' }}>{(data.totalCredit || 0).toLocaleString('en-US')}</td>
              <td style={{ padding: sz('6px 2px','5px 12px 5px 4px','5px 14px 5px 6px'), textAlign: 'right', fontWeight: 900, fontVariantNumeric: 'tabular-nums', fontSize: sz('7px','8.5px','9.5px'), whiteSpace: 'nowrap' }}>{closingBal.toLocaleString('en-US')}</td>
            </tr>
          </tfoot>
        </table>
      </>
      );
    })()}

    {/* ── Footer ── */}
    <div style={{
      marginTop: sz('20px','28px','36px'),
      textAlign: 'center',
      fontSize: sz('7px','7.5px','8px'),
      color: '#64748b',
      fontWeight: 500,
      textTransform: 'uppercase',
      letterSpacing: '1.5px',
      paddingTop: sz('10px','12px','14px'),
      borderTop: '1px dashed #e2e8f0',
    }}>
      Software Generated{showBizName ? ` · ${bizName}` : ''} · {formatDateDisp(getLocalDateStr())}
    </div>
  </div>
  </div>
  </div>

  {/* ── Print/PDF styles ── */}
  <style>{`
    #print-document {
      box-shadow: 0 4px 40px rgba(0,0,0,0.08);
      min-height: 200px;
      margin-top: 16px;
      margin-bottom: 40px;
    }
    @media print {
      @page { margin: 0; size: auto; }
      html, body { height: auto !important; overflow: visible !important; }
      #print-root { display: block !important; position: relative !important; overflow: visible !important; }
      .no-print { display: none !important; }
      #print-document {
        box-shadow: none !important;
        width: 100% !important;
        max-width: none !important;
        min-width: unset !important;
        margin: 0 !important;
        padding: 6mm !important;
        font-size: 10pt !important;
        position: relative !important;
        page-break-after: auto !important;
      }
      /* Keep header/summary blocks together; tables flow across pages */
      .keep-together { page-break-inside: avoid !important; break-inside: avoid !important; }
      /* Tables spanning multiple pages: header repeats, footer on last page only */
      table { page-break-inside: auto !important; width: 100% !important; border-collapse: collapse !important; }
      thead { display: table-header-group !important; }
      tfoot { display: table-footer-group !important; }
      tbody tr { page-break-inside: avoid !important; break-inside: avoid !important; }
      /* Ensure every td/th has its background colour on print */
      * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; color-adjust: exact !important; }
      /* Tabular numbers stay aligned across pages */
      .tabular-nums { font-variant-numeric: tabular-nums !important; }
    }
  `}</style>
</div>
);
}

export default PrintView;
