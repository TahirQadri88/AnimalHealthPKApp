# AnimalHealthPKApp

React + Vite + Firebase Firestore. Wholesale veterinary pharmacy management for Khyber
Traders, Karachi. Deployed from `main` (and `claude/**` branches) via GitHub Actions.

`src/components/PrintView.jsx` renders seven document types — invoice, estimate, dispatch
note, credit note, payment receipt, ledger, report — across three paper formats: A4, A5 and
80mm thermal.

---

## ⚠️ Thermal receipt printing — read this before touching print geometry

This cost many rounds of trial and error and several wrong diagnoses. The rules below are
each paid for. Do not "simplify" them away.

### 1. Trust the paper, not the driver

The Black Copper BC-85AC reports `Paper(80(72) x 3276mm)` in its Windows driver. **Its head
actually reaches ~68mm, not 72mm.** Sizing the page to the advertised 72mm put the content's
right edge past the last dot, and every receipt lost the final character of every
right-aligned figure.

Printer specs are a starting hypothesis. Measure with `tools/thermal-calibration.html`.

### 2. The page box must equal the head's real reach

```js
const pageSize   = isThermal ? '68mm auto' : ...   // measured, not advertised
const thermalCap = '68mm';
```

Browsers scale the page box to fit the printable area. Match the two and the ratio is 1.0,
so a millimetre is a millimetre — and the printer stops resampling the raster, which also
costs sharpness.

### 3. Size everything as a percentage of the page box, never in absolute mm

This is the load-bearing rule. The print pipeline applies scale factors you do not control
(browser page-fitting, driver fit-to-printable, the dialog's scale setting). Measurements on
this printer landed anywhere from 0.75× to 1.0× depending on page size.

Absolute mm values do not survive that trip. Percentages do: content at 100% of the page box
maps onto 100% of the printable area whatever the factor. Most of the failed attempts here
were absolute-mm fixes that were silently rescaled before reaching paper — which is why
"make it 2mm narrower" repeatedly produced *no visible change*.

### 4. Never pin a px viewport in the print popup

`<meta viewport width=272>` makes the browser lay out at 272px and then stretch that to the
paper — a second scale factor stacked on the first. Use `width=device-width` and let the
layout width come from the `@page` box.

### 5. Do not inject the app's stylesheets into a thermal popup

`handlePrint` copies `document.styleSheets` into the popup for A4/A5, which need the
page-break helpers (`.keep-together`, thead/tfoot grouping). **Thermal must not get them.**
They carry `@page{size:auto}` and `table{width:100%!important}` written for A4, which
override the receipt geometry and make the popup's final layout impossible to reason about.

### 6. Arial, not Arial Black

At 203 dpi on a 1-bit head an ultra-heavy face at 8–9px smears: strokes merge and the
antialiased grey edge pixels get dithered into fuzz. Arial has real Regular and Bold faces,
so `fontWeight: 700–900` resolves to true Bold with no synthesis. Forcing `font-weight:900`
on top of Arial Black triggers faux-bold synthesis and is worse still.

### 7. Close every overflow path, not just the obvious one

Right-edge clipping had several independent causes; fixing one at a time never sufficed.
The thermal stylesheet in `buildHtmlDoc` must keep:

- `#doc *{min-width:0}` — flex and grid items default to `min-width:auto`, so a long
  `Rs. 118,500` refuses to shrink and spills out instead of wrapping. Covers the totals
  rows and the ledger's 4-column summary grid.
- `#doc td,#doc th{white-space:normal!important;overflow-wrap:anywhere}` — `nowrap` cells in
  a `table-layout:fixed` table overflow their column rather than wrapping.
- `#doc table{width:100%!important;max-width:100%!important}` — the report table uses auto
  layout and would otherwise size itself past the container.
- The 3mm gutter (`thermalPadX`) keeps ink clear of the edge. The `@media print` rule must
  not zero `padding-left/right`; both derive from `thermalPadX` so they cannot drift apart.

### 8. `@media print` colour overrides are unreliable across browsers

Colours are baked directly onto the clone's inline styles in `buildHtmlDoc` when
`screenHide` is set, rather than relying on the print cascade. `data-dk="1"` marks
dark-background elements so they can be restored to black-with-white-text after the
monochrome pass. Keep both mechanisms — the CSS is the fallback, the inline baking is what
actually works.

### 9. The receipt is locked: two golden-master checks

Anything that shares `PrintView.jsx` can silently reach the 80mm roll, and a column-count test will
not notice a 1px padding. So the thermal output is pinned byte for byte, twice:

- `src/components/PrintView.thermal.lock.test.jsx` (runs in `npm test`, and in CI before every
  deploy): the markup of nine thermal documents against `src/components/__thermal_lock__/`.
- `npm run lock:thermal` (needs the preview server up): what the Print popup and Save / Share
  actually write for thermal, against `tools/ui-preview/golden/`. This covers `buildHtmlDoc`, the
  path that reaches the printer, which no unit test can render.

Both were generated from the version that printed correctly and proven identical to the output from
before the A4/A5 redesign. Both were proven to discriminate: a 1px thermal change fails them, an
A4-only change does not. **If one fails, a change reached the receipt. Never `-u` / `--update` to
make it pass**: gate the change behind `!isThermal`, or print it on the real printer first.

One deliberate exception: the thermal **Save / Share** file keeps its on-screen colours (it used to clear
every light background, so it opened as outlines on white while the preview was yellow). Printing that file
is pixel-identical to before (its `@media print` rules force white), and the Print popup is byte-identical;
only `golden/thermal-share.html` was updated, on purpose.

The thermal receipt wears the app's ink and yellow **on screen only**, as a skin from outside: `data-skin="ink"` on the
wrapper around the document (preview) or on the capture's clone (Image), with the rule in `index.css`; the shared
file gets the same as a `@media screen` block. Never in the receipt's own markup, which the SSR lock pins. Print
popup byte-identical; printing the shared file pixel-identical. Only `golden/thermal-share.html` moved, on purpose.

**iPhone printing.** iOS only opens the print sheet when `print()` is called directly inside a tap, never from a
timer, and the popup used to hide its page on screen and call `print()` from `setTimeout`, so Print and PDF did nothing
on an iPhone. The A4/A5 popups (Print and PDF) now carry a Print button and a Close button of their own (`popupBar`,
hidden when printing) and show the page; the thermal roll's popup is untouched (it prints from a computer).
Verified here by tapping the button in the real popup page and by pixel-comparing the printed pages; **not** verified
on a real iPhone, which this environment cannot run.

**Test on the shop's real data, not tidy sample data.** A product named "MILK POWDER 20KG (26-28% Milk Fat
with 34% Protein) Imported Calf Milk Replacer" stretched a grid column 313px past a 360px phone and nobody
saw it, because the sample names were short. `tools/ui-preview/sample-data.js` now carries that name, and
`layout.mjs` should be run at 360px as well as 390px (small Android phones are 360 wide).

---

## Sharp thermal printing: a second, direct route beside the browser's

Browser thermal prints are soft because of the route, not the CSS: the browser hands Windows a drawn page and the
driver turns grey-edged web letters into coarse dots, resizing on the way. The shop's old software sent the printer
its own language (ESC/POS), so the printer drew every letter with its built-in 12x24-dot font. This route does the same.

- **Measured on the shop's BC-85AC (2026-11-30):** by this route the head prints the full **48 characters / 576 dots**,
  wider than the 68mm the driver route reaches. The small letter (font B, 64 to a line) is readable but small: fine print only.
- `public/print-bridge/KhyberPrintBridge-Setup.bat`: one file, a batch header plus an embedded PowerShell helper. It
  installs to `%LOCALAPPDATA%\KhyberPrintBridge`, starts with Windows, listens on `127.0.0.1:17777` only, answers only
  the app's origins, and passes bytes to an installed printer through the RAW spooler. Proven on the owner's PC, never
  run here. Bump `$Version` and the `?v=` on the download link together. `public/sw.js` must keep skipping its address.
- `lib/escpos.js` (bytes), `lib/thermalText.js` (lines: one style, mixed `segs`, `small`, or a picture `block` with
  plain `fallback` lines), `lib/thermalDocs.js` (every thermal document on the 48-letter grid), `lib/thermalBlocks.js`
  (the two picture blocks: masthead and the black balance bar, one pixel per dot), `lib/printBridge.js` (the helper;
  settings in localStorage, per computer).
- **`PrintView` changed in `handlePrint` only.** With the switch on (Admin > Settings, off by default) thermal Print
  calls `printDirect`; on any failure it falls through to `printInBrowser`, the old body unchanged. The document's
  markup and `buildHtmlDoc` take no part, so both thermal locks stay identical. `thermalDocs` computes no figure of its
  own that the preview computes differently: PrintView hands over `getInvoiceLedger()`, `safeItems`, `getDispatchParts`.
- **`node tools/ui-preview/direct-check.mjs [outDir]`** presses the real Print button for every thermal document with a
  stand-in helper and fails when a figure on screen is missing from the paper, a line is wider than the head, Print
  sends anything but one job, or a stopped helper does not fall back. Proven by leaving Previous Balance off (3 failures).
  `node tools/ui-preview/escpos-preview.mjs job.bin out.png` draws a job dot for dot: layout is exact, letter shapes are
  a stand-in, red letters are past the print area.
- **After the first real prints (2026-11-30):** crisp, complete, bars edge to edge. The customer's name is a drawn
  `name` block (the printer's double-height letters came out thin). Large black bars show faint streaks: the printer's
  heat, not the layout.
- **The ledger is five columns: Date, Particulars, Dr, Cr, Balance** (`ledgerCols`). A single amount column marked
  Dr / Cr was tried and the owner could not read it. To fit 48 letters the year is left off the date when every entry
  is in one year, and each money column is one letter wider than its longest figure.
- **The dispatch note is three columns at normal height: Item, Qty (bold), Unit.** Tall quantities (`h: 2`) printed thin
  and stretched and left each name sitting low. The quantity has a column to itself because real units start with a
  number ("100ml Vial", "1 Set") and "1 100ml Vial" read as nonsense. The map link is not printed: three lines nobody
  can type, and a web address on a document. Nothing on any document uses the printer's tall letters any more.
- **The map link goes as a QR code** (`lib/mapLink.js`, the `qr` block; `qrcode-generator` is the one dependency this
  route added). `scanTarget` cuts a share link down to its coordinates so the code stays coarse (33 squares, 6 dots
  each, about 25mm); the block has NO plain-letter fallback, on purpose. `mapLink.test.js` reads the code back with a
  scanner (`jsqr`, dev only). Drawn as a picture rather than the printer's own QR command, which not every printer has.
- **Drawn blocks use the brand's faces**: EB Garamond 700 for the two NAMES (shop and customer), DM Sans 700 / 500 for every label and figure (figures are never Garamond), loaded by
  `loadBlockFonts` with `FontFace` under names of their own. NOT through the app's stylesheet: an `@font-face` there
  would be copied into every A4/A5 Print window. Arial stands behind them if a file cannot be fetched.
- **Headings are drawn, never the printer's letters reversed.** White-on-black printer text (`invert`) came out cramped
  and streaky on paper, and a title bar straight under the masthead's bar fought with it. The title is a `title` block
  (spaced capitals between two rules) and the receipt's amount an `amount` block, both in the masthead's face. Column
  headings are plain bold between rules. If GitHub's deploy step fails with "No artifacts named github-pages" and a
  re-run then finds two, delete that run's artifacts and re-run it.
- The on-screen thermal preview is the same drawing as the paper (see "drawn in boxes"). A new thermal
  document type needs a builder in `thermalDocs.js`, or it prints the old way (`hasThermalDoc`).
- The helper answers only the live site, so this route cannot be tried on paper from a trial branch: ship behind the
  switch, then print.

---

## The A4/A5 document's look: the app's brand on screen, Inter and black on paper

A4/A5 documents match the rest of the app: Ink navy blocks (`#142339`, the app's band) with Khyber Yellow lettering
(`PASTURE` in `printTheme.js`, name kept from the green days), DM Sans for everything, and EB Garamond for the business name only.
**Figures are DM Sans, never Garamond**: its numerals are thin and small at table sizes and were hard
to read. Thermal keeps `YELLOW` and Inter, byte for byte (`const BLK = isThermal ? YELLOW : PASTURE`).

The document is marked `font-doc`, which the app-wide Inter rule in `App.jsx` excludes; the name carries
`doc-serif`, keyed in `index.css` to `.font-doc` so it only applies on screen. Paper is unchanged in look
on purpose: `buildHtmlDoc` copies the document, drops the root class and resets the root font, so the
print popup gets Inter and the black-bar pass exactly as before. The moved "INVOICE" pill has no
`data-dk` for the same reason (a black pill inside a black bar would vanish on paper).

"Save / Share" is a separate standalone file: `lib/docFonts.js` fetches the faces once when a document
opens and embeds them as data, so it looks right on any device. `?inline` does NOT embed a woff2.

**One text inset on A4/A5** (A4 14px, A5 12px): the first column's left edge and the last column's right edge
of every table (items, ledger, report, aging, totals, Total SKUs) sit on it, so figures line up down the page.
`tools/ui-preview/docs.html?type=&format=&items=` renders any of the eight documents with real ledger data
for looking at and measuring them.

Density: A4/A5 item rows are about 28px (were 38px) at the same 12px/11px type, so about 40% more
lines fit a page. Prove changes here by capturing what Print writes (stub `window.open`) and comparing
thermal byte for byte, then open the shared file on its own and check A4 and A5 for text past its box.

## HD exports: Image, PDF and Print

- **Image** is a lossless PNG at up to 4x (about 380 dpi across A4), stepping down only as far as the
  16-million-pixel canvas Safari will draw allows (`pickScale`), never below 2x. It was a fixed 3x JPEG,
  which a three-page invoice already pushed past that limit. It falls back to 0.97 JPEG only if the PNG
  is over 8MB. Thermal's image gets the same; its print and markup are untouched.
- **PDF** (A4/A5 only) is `buildHtmlDoc(false, true)` in the print popup: the document in colour with
  embedded fonts, saved as a PDF from the print window. Vector text, sharp at any zoom, tens of KB. It is
  not a picture of the page. `colourPrintCss` replaces the monochrome block; the monochrome block is a
  constant (`monoPrintCss`) whose bytes must not change: Print stays identical, proven by capturing what
  it writes before and after.
- **Print** is vector on A4/A5 and the printer's own dots on thermal; there is nothing to raise.
- **Multi-page A4/A5 (2026-11-28):** the margins are on `@page` (A4 10/10/12mm, A5 8/8/9mm, `pageBoxMargin`), with body
  and document padding 0 in print. They were body padding under `@page{margin:0}`, so only page 1 had a top margin and
  every later page ran to the paper's edge (seen in Chromium's Save as PDF of a 45-line invoice). The footer line's
  print spacing is tightened so it does not land alone on an extra page. The **Image** of a long document is cut with
  `pageBreaks`, like the iPhone PDF: between rows, heading repeated, "ref - Page n of N"; `IMAGE_PAGES` picks one image
  per page ('separate') or one tall image ('long'). It used to be sliced every 297/210 x width, through a product row.
  Thermal untouched: both locks identical.
- **iPhone / iPad (any mode, including the home-screen app):** Print and PDF do not open a window at all. A web page
  cannot reliably open the print sheet on iOS, and Safari's own print adds the page address in the footer and its own
  margins. `handleIosPdf` builds a PDF in the app (`lib/pdfFile.js`, a small dependency-free writer: JPEG strips per
  page, cuts on row boundaries only, the table's header row repeated on every page that starts inside the table,
  a "ref - Page n of N" footer when there is more than one page) and hands it to the share sheet, whose Print / Save to Files / WhatsApp do the rest.
  Print is black and white (a filter on the capture), PDF keeps the navy. If iOS has lost the tap by the time the file
  is ready, a bar asks for one more tap. Computers and Android keep the popup paths, byte-identical. Thermal is never
  routed here. Not yet seen on a real iPhone. The filter string is built from parts: Tailwind scans source text for
  class names and would otherwise mint an unused `.grayscale` rule that the A4/A5 Print popup copies.
- **Thermal Print on an iPhone goes to the same in-app PDF (2026-12-01).** It was the one size left on the browser's
  print window "because it prints from a computer", and from the home-screen app that window is a blank white page
  with no way back: reported as the app freezing, every time, on any document. `handlePrint` now sends every size to
  `handleIosPdf` on iOS. For thermal the PDF is ONE page, 80mm wide and as long as the receipt (a roll has no pages),
  and black and white is painted on the throwaway copy (marked `data-dk` blocks and dark status bars black with white
  text, everything else black on white), because the grey filter used for A4/A5 turns the receipt's yellow blocks
  white. Computers and Android unchanged; both thermal locks identical. Checked by a browser posing as an iPhone
  home-screen app (it must be handed `html-to-image` locally, the CDN is blocked here); never seen on a real iPhone.
- **Detecting iOS** (`lib/platform.js`, `isIOS`) uses every signal: the identity string, `navigator.platform`, an iPad posing
  as a Mac (touch screen), and the home-screen app flag. The first version checked only the identity string and an
  iPad signal, so an iPhone showing "Request Desktop Website" or running as the home-screen app looked like a Mac, took
  the print-window route, and Safari printed it with its footer and page address (a real ledger PDF proved it).
- **The browser's own print of the invoice screen** (Safari's Share > Print, Ctrl+P) adds the browser's header and footer,
  page address and date included, and a page cannot switch that off on an iPhone: `@page { margin: 0 }` was already
  there twice and Safari ignores it (a real file proved it). So that print is a short notice (`.print-guard`, rules in
  `index.css`, deliberately not in PrintView's own style block, which the thermal lock pins). The app's Print and PDF
  buttons are the only way to get a document.
- **A dispatch note's map link is a QR code wherever it would have been letters (2026-12-01).** The image shared to
  WhatsApp carried Google's link as three lines of small print. A4 and A5 draw the code in the document itself
  (`qrPath`, an inline SVG), so preview, print, PDF and image agree; print stays black and the code scans from the
  printed page. The thermal receipt's markup is locked, so `swapMapLinkForQr` makes the swap on the throwaway COPY its
  image and iPhone PDF are captured from, finding the line by the map sign it opens with. The on-screen thermal
  preview, the thermal Save / Share file and the browser print route still show the line; the sharp route prints the
  code. The caption keeps the link, on purpose: there it can be tapped. `qrMatrix('')` is null: the encoder draws a
  code for an empty text, which put an empty code beside a map note that was not a link.
- **The caption sent with a shared image or file** (`lib/shareCaption.js`, the share sheet's `text`) is four or five
  lines with no blank ones: business name, `*Invoice INV-1* (date)`, the customer, and the one or two figures that
  matter, the last in bold. It was a single run-on line with dashes, pipes and an emoji; a first rewrite listed every
  total and the owner asked for it to be concise. A map link is cut down to its coordinates. `shareCaption.test.js`
  pins every document line for line.
- The WhatsApp button shares a **text summary**, not a file: plain WhatsApp formatting (bold, blank lines), no rule
  lines or emoji, the business name rather than the app's, the letterhead phone only while the business name is shown.
  `PrintView.share.test.jsx` decodes it for every document type and fails on rules, `%` codes, `undefined`/`NaN`.

## Two looks, not three: screen and paper

Every screen destination shows the same document — **preview, Save / Share, PDF and Image
are identical**, yellow blocks with black lettering. Paper is the only exception:
`buildHtmlDoc(screenHide=true)` bakes monochrome onto the clone's inline styles, and the
print stylesheet carries `#doc [data-dk]{background-color:black!important}` as the belt to
that braces.

It used to be three looks. The blocks were navy with yellow text, and the image share
repainted them on its own clone — which made the image the odd one out against the very
preview it was generated from, and produced a genuinely confusing UI. The colours live in
the document now and there is nothing to repaint.

**Every block MUST carry `data-dk="1"`.** This is the load-bearing rule of the new
arrangement. `buildHtmlDoc` used to find blocks by darkness so print could restore them as
black bars; a yellow block is light, so that test no longer finds one. Fourteen elements
carry the attribute and the print pass reads nothing else. Add a block without it and it
prints as bare text with no bar — which is exactly the regression that had every A4 table
header printing flat before 2026-09-01.

The luminance test (`isBlockBackground`) is still there and still earns its place: it
catches the two **coloured status bars** — the purple estimate notice and the rose credit
note — which keep their own colour on screen because they carry meaning rather than
branding, and are dark enough to be tagged automatically for paper.

Verify a change here by simulating the print pass rather than reading it: render the
document, apply the whiten-then-restore-`[data-dk]` sequence, and count the bars. Fifteen
elements come back black on an invoice, and nothing overflows the 68mm box.

---

## The Khyber Traders look: colours are tokens, and every one is measured

The redesign (trial branch first, `docs/REDESIGN_ROLLOUT.md`) uses `kt-*` colours only:
CSS variables in `src/index.css`, mapped in `tailwind.config.js`. A palette is a set of
variables, so never write a raw hex or a Tailwind hue like `indigo-600` into a redesigned
screen. Fonts are two roles, `font-ui` (DM Sans) and `font-display` (EB Garamond, with
lining tabular figures for money), self-hosted so they work offline.

Check readability by measuring, not by eye: run `npx vite`, then
`node tools/ui-preview/contrast.mjs`. It composites every background layer and fails any
text under WCAG AA. Reading the code passed amber and green chips that measured 4.3:1.

**Four measuring tools, and what each one cannot see** (`tools/ui-preview/`, all against
`npx vite --config tools/ui-preview/vite.config.mjs --port 5174`):
`contrast.mjs` (text readability), `sizes.mjs` (44px tap targets), `layout.mjs` (spill, boxes too
big, out of line, icons off their centre line, controls in a row of different heights, scrolling
rows that start with dead space) and `admin-edges.mjs` (headings against the cards below them).
None of them replaces looking at a screenshot of the screen you changed, at 390, 768 and 1280px.
Passing them is not the same as looking right: on 2026-11-05 a `min-width: 44px` on every
button replaced the flex default `min-width: auto`, squashed the Admin tab labels into each
other, and pinned every icon to the left of its button. Every check was green, because none
measured it. Prove a new check the way these were: plant the fault with `--inject=<css>` and
see it caught. And a `min-width` or `min-height` applied to a whole class of element needs a
look at what that class contains: pills built around a select, rows built to scroll, buttons
whose only child is an icon (Tailwind's `svg {display: block}` leaves it at the left edge).

## A cash sale takes nothing from the last one (2027-01-02)

Picking a customer fills the bill with their last bill's method, rider, courier and charges (`lib/carryOver.js`). The walk-in
account is shared, so that put the previous buyer's delivery charge on the next one. `carryOver` returns empty values for a cash
customer, every field named, so switching from a regular customer clears too. `billing-flow.mjs` bills two in a row.
A cash sale starts at Self-Pickup (if the shop still has that method), also from the client's card. Nobody's old consignment number
is ever carried: a regular customer keeps the courier company only, and a number typed on the bill survives picking the customer.

## Sign-in says what it is doing (2026-12-20)

The login button showed nothing while two network calls ran, so people pressed it again, and a refusal appeared only as a
toast away from the fields. It now turns into a ring (`components/ui/SignInRing.jsx`), closes round a tick for 0.45s when
the password is accepted (no wait under `prefers-reduced-motion`), and writes a refusal under the password field with the
field selected. `signingInRef` is what blocks a second press: state alone is still `'idle'` in the same tick. The form is
cleared once signed in (it used to keep the typed password in state). The shared toast has ONE timer, replaced by each
new toast (a second one used to be cleared early by the first's), and an error stays 5s against 3s. `tools/ui-preview/
login.html` is the signed-out page; `firebase-stub.js` takes `window.__signInMs` / `__signInFail` and counts
`__signIns`, so a double press and a wrong password can be driven. Learned from a soft-UI login reel: the motion and the
feedback, not the pale grey look, whose small labels fail the contrast check. Dark mode was left out: the app has no dark
palette and every screen and contrast check would need one.

## The receivables slip on 80mm is a collection list (2026-12-22)

It printed three to six lines a customer. The owner chose: one line each (name, `Days` = age of the oldest unpaid bill,
amount due), one line for the last payment, the biggest debt first, totals by age above and the total in the bar.
No phone numbers or write-in lines were asked for. Both thermal routes lay it out (`thermalDocs.agingReport` for the
sharp printer, the thermal block in `PrintView` for preview, Image, iPhone PDF and ordinary print); A4, A5, CSV and the
screen are unchanged and stay oldest first. The last payment is `lastPaymentFor` in `receivables.js`, shared with the
customer card (receipts and cash at billing). `ReceivablesView` has a "Thermal slip" button that opens it directly.
The thermal aging markup is not in either thermal lock.

## Thermal documents are drawn in boxes, once, for paper and image (2027-01-01, the rest 2027-01-02)

`lib/dispatchLayout.js` and `lib/invoiceLayout.js` say what each document holds, as a list of parts; `lib/boxDraw.js`
draws each part on a canvas on one grid: text starts on L, and the date, QR, phones and quantities end on R. Paper (`note` blocks in
`thermalBlocks`, one picture a part, black on white) and the shared **Image** (`lib/docImage.js`, navy and yellow,
no screen capture and no CDN) both come from it, so they cannot drift. Each part carries plain printer lines as its
fallback. Unit and quantity stay in separate columns ("1 100ml Vial" reads as nonsense). The policy's words live in
`lib/returnPolicy.js`, with the estimate's and credit note's notices.
**The estimate, credit note, receipt and account statement** are `lib/accountLayout.js`, on the same parts (`billRows` is the one items
table). Only the receivables slip is still printer letters. The statement's columns are measured from its own figures
(`ledgerColumns`) and step down a size to keep "Payment Received" on one line. The DETAILED statement on the roll has no Dr / Cr / Balance columns: it is one
table like the invoice's (Item, Qty, Rate, Amount), and each entry reads down as a sum on one right edge: items, "Bill Total (Dr)", "Balance".
Tried first and refused by the owner: items in the Dr / Cr columns (a rate read as a debit), a bill's amount before its items, and a small
item table inside the five columns (two grids that never line up at 80mm; A4 and A5 have the room and keep it). `billLines` works out the
Discount line, so the items add up to the Dr. A drawn row costs about 2.5KB against 50 bytes, and
a phone's job must fit a 1MB database record, so `encodeDoc` prints the TABLE of a statement over 600KB (about 200 rows) in printer
letters and keeps the boxes round it. The image is capped at 16,000px tall, so a 400-row statement comes out small: use A4 for those.
**The A4/A5 statement has the same boxes** (its own branch in `PrintView`, `!isThermal`; the thermal markup beside it is locked): ruled columns, ink
only, each bill's `billLines` in a table of their own. Totals sit in the body, not a `tfoot`, which Print repeats under every page.
`data-with-next` marks a row no page may end on (Image and iPhone PDF cuts).
When every unit on a dispatch note is a bag, the total says "3 Bags" once, not "3 units" over "3 Bags".
**The boxes' letters were settled on paper (2027-01-02): drawn DM Sans, bold** (`body: 700` in `PAPER`, `BODY` in `boxDraw`; the
image keeps 500, and plain sum lines stay medium so Current Bill stands out). The same table was printed four ways on the BC-85AC.
The printer's own letters lost: no speed difference the owner could feel, no more text at normal size (12 dots a letter against
11.3), M reads as N at the small bold size, and the box sides placed with ESC $ / ESC * came out short of the edge and broken.
**The map QR has one source, `dispatchMap` (`lib/mapLink.js`)**: the bill's link, a link in its address, then the client's
link as saved today if the address is unchanged (a bill copies the client when saved, so a link added later was lost and
the QR silently missing). No usable link: the preview says which field to fill, above the document, never on it.
**"N/A" is never a contact person** (`contactName`): paper, image, A4/A5, caption and WhatsApp text show the phone alone.
**The thermal preview is that same drawing (2027-01-02)**: `docStrips` in `PrintView`, redrawn when `docImageKey` changes, and the
iPhone's thermal PDF is `docStrips` in black on white. Strips, because 400 rows in one canvas came out 184px wide. The locked receipt
markup stays mounted off screen (`position: fixed`, never `display: none`: captures measure it) and is shown if the drawing fails.
Ordinary browser print and the Save / Share file still show the old layout and "N/A", because that markup is locked. So do the
receivables slip and the thermal report, which have no boxed layout. `docs.html?type=dispatch&contact=N/A&courier=1&map=1` renders the variants.
Never put a real customer's name, phone or address in a test or sample: the repository is not private data's home.

## Print at shop: a phone prints on the shop's thermal printer

The printer is on the shop PC's USB cable and the helper answers only that PC, so a phone cannot reach it. A thermal
document now offers **Print at shop** (on any computer without the sharp switch): it builds the same printer job
(`buildJob` in `PrintView`, shared with `printDirect`) and saves it in `printJobs`. The computer with **"This computer
prints jobs sent from phones"** on (`usePrintStation`, per computer, localStorage) claims it in a transaction, prints it
and reports back (`lib/printQueue.js`, pure and tested). Unclaimed after 20s, the phone cancels it; a station never
prints a job over 10 minutes old; so no slip comes out later by surprise. The new `printJobs` rules must be pasted into
the Firebase console by the owner (`npm run test:rules` covers them). `node tools/ui-preview/shop-print.mjs` drives a
phone page and a station page together (the stand-in database shares `printJobs` across tabs).

## A setting that nothing reads is a lie to the user

Four Settings fields shipped doing nothing: `showBusinessNameOnReports` was read into a
variable and never used, and `phone` / `email` / `address` were saved to Firestore, echoed
back into the form, and never rendered — under a heading that reads *"Used on invoices,
receipts, and all generated documents."* Both toggles and all three fields round-tripped
perfectly, so nothing looked broken from the inside.

**Names printed on invoices** (`lib/staffNames.js`, Settings > Business Profile): an invoice stores the LOGIN name of
whoever raised it, and the first admin signs in with an email address, so "by animalhealthpk@gmail.com" printed on
every bill. The login cannot be renamed (it is what is typed to sign in, three records keep it in step, and reports
group by it), so the printed name is a separate optional label in `appSettings.staffPrintNames` (an array: the settings
save with merge, which would keep a removed key in a map). `PrintView` reads it as `byName` on all three sizes and
hands it to the direct thermal route. With no label the markup is byte-identical, so both thermal locks hold. The
form keeps what is typed, as typed: deriving the field from the printed name emptied it the moment a label equalled
the login ("Ali" on the way to "Ali Raza").

`npm run lint` cannot catch this: the config is `no-undef` only, and an unused read is
valid JavaScript. When adding a Settings field, grep for it in `PrintView.jsx` and assert
it in `PrintView.docs.test.jsx` — the tests there now cover every business-profile field
in both directions (present when set, absent when blank).

---

## Sizing type to a box: measure the fill, don't eyeball the box

"The masthead box is too wide" turned out to be the opposite problem. Measuring the
business name's rendered width against the box's inner width gave 69% on thermal, 46% on
A5, 38% on A4 — the box is the document's width, which is right for a masthead; the name
was simply too small on paper. Thermal, sized by printing rather than by eye, was the
reference that already looked correct.

Two things worth keeping from that:

- **Measure the ratio, not the element.** A range over the text node
  (`range.selectNodeContents(el).getBoundingClientRect().width`) against the parent's
  content box answers "is this too wide or too small" in one number. A block-level heading
  reports the full container width, so measuring the element itself tells you nothing.
- **Type sized to a box must be derived from the content.** `mastheadFontPx` scales with
  the business name's length and floors at the previous fixed size, so a short name fills
  the box and a long one degrades to exactly what shipped before. A hard-coded 42px would
  have looked right for "Khyber Traders" and wrapped to three lines for anyone else.

---

## Debugging print output: measure, don't guess

The single biggest time sink here was reasoning about geometry from photographs and
adjusting numbers on a hunch. What actually worked:

1. **Print `tools/thermal-calibration.html`.** Bars of known width with their number at the
   tip give a *discrete* answer — a label either reached the paper or it did not. That beats
   estimating millimetres from a tilted photo, which produced two confidently wrong
   conclusions (including a "1.11× inflation" that was really a shrink).
2. **Prefer discrete evidence over measured pixels.** Perspective in a hand-held photo is
   easily 5–10%, enough to confuse 0.9× with 1.0×.
3. **Watch for a change that alters layout but not the symptom.** When a 4mm gutter visibly
   re-wrapped the text yet recovered no clipped digits, that ruled out a fixed offset and
   pointed at scaling. A fixed offset cannot behave that way.
4. **A standalone calibration file does not test the app.** It has its own `@page`; it
   measures the printer, not the fix. Verify fixes by printing a real document.

## Before pushing: `npm run verify`

`npm run verify` = lint then build. **A green `vite build` does not mean the app runs.**

This was learned the hard way: a helper was inserted above `const PERMS = [`, which looked
like module scope but sits inside a component body. It compiled cleanly, the build passed,
and the deployed app threw `ReferenceError: Can't find variable: isTransportMethod` on
render — every user hit a blank error screen.

- **`npm run lint`** is the guard that catches it. The ESLint config is deliberately narrow:
  `no-undef` only. On the broken file it reported the fault five times, at the exact lines.
  Keep the run clean, so that a clean run means something.
- **`tools/smoke-test.mjs`** loads the built bundle in a headless browser. Useful, but it
  only reaches the login screen — it passed the crash above without complaint, because that
  screen sits behind a login. Do not mistake it for a regression net. Set `CHROMIUM_PATH`
  to pin a browser binary.
- **`src/components/PrintView.docs.test.jsx` locks the thermal layouts.** Anything added to
  a document for paper must stay off the 68mm roll — an extra column is exactly what pushed
  right-aligned figures past the last dot before. It asserts the column count of every
  items table at every size, so a change that reaches thermal fails the run rather than the
  printer. When changing a document, also render it at thermal before and after and diff
  the markup: `renderToStaticMarkup` at `format:'thermal'` on HEAD vs the working tree is a
  byte-exact answer, which beats looking at a photo.
- **Print layouts can be tested without a browser.** `src/components/PrintView.aging.test.jsx`
  renders the real `PrintView` through `react-dom/server` at all three paper sizes and
  asserts the figures reach the page — including that the markup contains no `undefined`
  or `NaN`, which is what a renamed data key looks like on paper. `useEffect` does not run
  under SSR, so no DOM stub is needed. Copy that file's shape for any new document type;
  it is the only automated check that has ever exercised a PrintView layout.
- CI runs `npm run lint` before `npm run build`, so this cannot deploy again.
- Keep `eslint` in **devDependencies**, not installed ad hoc. A guard that isn't in
  package.json doesn't exist on CI or a fresh clone — this one shipped that way once.
- Globals from CDN `<script>` tags in `index.html` (currently `html2pdf`) must be declared
  in the ESLint config, or `no-undef` reports them as faults and the run stops being useful.

When inserting code by matching surrounding text, check the anchor's **scope**, not just
that the text is unique. `const PERMS = [` appears once in the file and is still the wrong
place to hang a module-level helper.

## Declaration order inside components: `npm run lint:scope`

A dependency array is evaluated **during render**, so anything named in one must already be
declared above it:

```js
useEffect(() => {...}, [authUid]);   // reads authUid at render time
const [authUid] = useState();        // ...so this has to come first
```

Getting that backwards shipped a white screen with
`ReferenceError: Cannot access 'f' before initialization`. The effect *body* was fine — it
was the deps that ran early.

`npm run lint:scope` finds these. It is a separate script from `npm run lint` because it
also reports call-time-safe cases (a function referencing a const declared lower down is
fine — it runs later), and that noise would stop the main lint from meaning anything. Run
it after adding or moving a declaration and judge each NEW name it reports:

- use in a **dependency array, JSX, or the top level of a component body** → real crash
- use **inside a function body** → fine

Two crashes now have come from misjudging where a declaration sits relative to its use.
Both were invisible to `vite build` and to the browser smoke test.

## Never erase a field because a lookup failed

`isTransportMethod()` answers "does this method use a courier". It returns false both for
"no" and for "I have never heard of this method". Those are different, and code that
DELETES data must tell them apart — use `isKnownVehicleType()` first.

Vehicle types can be renamed or deleted while invoices deliberately keep the old name, so
unknown methods are normal, not exceptional. `saveInvoice` once blanked
`transportCompany` and `biltyNumber` for any unrecognised method, which silently destroyed
the consignment number of every invoice on a renamed courier type the next time it was
saved — and the logistics block doesn't render for an unknown method, so nothing was
visible on screen either. The form now also keeps that block open when an unknown method
still carries courier details, so orphaned invoices stay editable.

## firestore.rules is executed, not reasoned about: `npm run test:rules`

A mistake in that file locks three people out of their own business data, and it is the one
file in the repo that nothing else checks — editing it here deploys nothing, so a wrong rule
is only discovered by a person who cannot work.

`npm run test:rules` starts the Firestore emulator and runs `tools/firestore-rules.test.mjs`
against the real file, with the cast that actually exists: an admin, a staff member holding
every permission, a staff member holding none, a deactivated account, and a signed-out
visitor. Run it before pasting anything into the console.

It is deliberately **not** part of `npm run verify` — it needs a JVM and a downloaded
emulator jar — so it has its own vitest config, and the main config excludes it.

The habit worth copying: the suite was written against the OLD rules first. Ten tests passed
(what the rules already got right) and six failed (the gap), which is what a gap looks like
when it is measured rather than asserted. After the change, all pass — and reverting just
`firestore.rules` makes eleven fail again, which is the check that the tests discriminate at
all. A test that passes before and after proves nothing.

Two rules details worth keeping:

- **`can()` uses `.get(key, default)`, never `permissions[key]`.** A missing map key is an
  ERROR in rules, not `false`, and an error fails the whole expression. The admin bootstrap
  writes `permissions: {}`, and role documents predate every permission ever added.
- **Ownership compares `resource.data.salespersonId` to `roleDoc().appUserId`.** The mirror
  carries the app_users id for exactly this reason. The two defaults differ in type as well
  as value, so a record with no author never matches a user with no mirrored id.

---

## Dates are date-only, so the ledger's tie-break IS its order

`buildCustomerLedger` sorts by `new Date(row.date).getTime()`. Every entry on a given day
therefore shares a timestamp, and what actually decides the sequence is the tie-break. That
sequence is not cosmetic: **`getInvoiceLedger` in `PrintView` reads `rows[idx - 1].balance`
as the invoice's printed "Previous Balance"**, and three other places do the same.

The original code expressed "invoice, then the cash taken on it, then a receipt, then a
credit note" as +0/+1/+2/+3 nudges on the day's timestamp. Those slots are per-DAY, not
per-invoice, so two bills on one day sorted `INV-8475, INV-8476, INV-8475-PAY`: the row
before the second bill was the *unpaid* first bill. A customer who settled their morning
bill in cash was handed an afternoon bill claiming Rs. 136,000 still outstanding.

Cash taken at billing now shares its invoice's timestamp **and its group**, one slot below
it, so it travels with the invoice wherever that invoice sorts. Standalone receipts still
land after every invoice of the day — a payment carries no invoice id, so there is nothing
better to pair it with.

Two things to keep:

- **Adding an entry type means giving it a `group` and a `slot`, not a new nudge.** A nudge
  orders it against the whole day; a group orders it against the document it belongs to.
- **This class of fault is only visible on paper.** `src/components/PrintView.prevbalance.test.jsx`
  renders the real `PrintView` through the real `buildCustomerLedger` — no stubbed ledger —
  with the reported figures, at all three sizes. Reverting `ledger.js` alone makes it fail
  with the exact figure from the screenshot, which is the check that it discriminates.

## A function that swallows its errors cannot be counted

`saveToFirebase` catches every write failure, toasts, and used to return nothing. That is
right for a form — the person sees the toast and tries again — and wrong for anything that
writes in a loop and reports a total.

The restore button counted its own iterations:

```js
for (const d of docs) { await saveToFirebase(col, d.id, d); count++; }
showToast(`Restore complete! ${count} records written.`);
```

A restore in which **every single write failed** reported every record written. For a safety
net that is the worst available failure: it says the data is back when it is not.

`saveToFirebase` returns `true`/`false` now and takes `silent` so a bulk caller does not
stack one error toast per record. Every existing caller ignores the return, so nothing else
moved. **If you write in a loop, count what came back — never the iterations.**

Three more things the same button got wrong, all of which also ended in a success message:
any JSON at all was accepted (`{}` writes nothing and reports success), `d.id` was never
checked (a record without one writes to a document named `"undefined"`), and any key under
`collections` was written to — including `auditLogs`, `loginIndex`, `userRoles` and
`counters`. `src/services/backup/restore.js` is the pure "before" pass that refuses all of
that, and it is tested; the screen shows what is in the file and offers to download the
current data before overwriting it.

**A backup is only half a safety net.** The Drive and Firebase backups here run weekly and
have run for months; the restore had never once been executed. If you add a backup path,
exercise the restore.

## Voiding, not deleting — and one filter point

Financial records are never removed. `voidRecord` writes `{voided, voidedAt, voidedBy,
voidReason}` and the record stays in Firestore.

Two decisions worth keeping:

- **Void is its own flag, not `status: 'void'`.** The improvement brief asked for the
  latter, but invoices already use `status` for the document TYPE — Billed, Booked,
  CreditNote, Estimate — and nineteen places branch on it. Overwriting it would void a
  credit note by erasing the fact that it ever was one.
- **The filter is applied in exactly one place.** The provider turns `invoicesRaw` /
  `paymentsRaw` / `expensesRaw` into `invoices` / `payments` / `expenses`, and every
  balance, report, export and list downstream reads the filtered arrays. Voiding therefore
  subtracts everywhere at once. Do not add a second filter in the accounting services —
  `src/services/audit/void.integration.test.js` asserts the whole path instead, so dropping
  the filter at the provider fails the test run.

**Document numbering must read the RAW lists.** A voided invoice still owns its number; it
is printed on paper somewhere. `getNextSeqNum(invoicesRaw, …)`, never `invoices`. The
Firestore counter in `claimDocNumber` only moves upward and would normally absorb a low
guess, but it falls back to this client-side scan when the transaction cannot run — which
is exactly when a duplicate number would ship.

**`auditLogs` is append-only and must never get a listener.** It only grows.
`AuditView` reads it once per visit with `orderBy('at','desc')` and `limit(LOG_PAGE)`.
A failed audit write is swallowed: a payment that saved without logging is bad, a payment
refused because the log was unreachable is worse.

---

## A drill-down is the best test a report has

Analytics gained a drill-down from every breakdown row to the transactions behind it. The
capability was the point, but the *requirement* turned out to be the valuable part: a
drill-down must list exactly the documents the figure above it counted, and squaring that
found three faults nobody had spotted by reading the code.

- The brand filter gated the billed loop and not the credit-note loop, so with a brand
  selected another brand's return was subtracted from every breakdown — and invented a row
  for the brand just excluded. `computePnL` was right all along, so the headline P&L and the
  tables beneath it disagreed.
- `byCompany` subtracted a return's money but not its `qty`, while `byProduct` subtracted
  both.
- The city/area/type breakdowns adjusted a return only `if (map[val])`, so a period with
  returns and no sales in a city lost them.

`src/services/analytics/drilldown.test.js` walks every key of every breakdown and asserts the
drill-down totals equal the row — under a brand filter, a period filter and a customer
filter. **Write that test for any new breakdown.** It is a reconciliation, and a
reconciliation catches what an example-based test never will.

Two modules exist purely so the two sides cannot drift:

- **`services/analytics/keys.js`** — `custKey`, `productKey`, `companyKey`, `salespersonKey`,
  `buildCustomerIndex`. One answer to "which customer is this invoice for". Two answers is
  how the aging report ended up disagreeing with the Receivables screen.
- **`services/analytics/periods.js`** — `previousPeriod`. The expense comparison and the
  revenue trend must not mean different things by "vs previous period" on one screen.

**Customers are keyed by ID; the name is a label.** `byCustomer[o.customerName]` merged two
shops that share a name and split one customer's history whenever the rename cascade
half-succeeded. The label comes from the customer record — what they are called today — not
from whichever invoice was seen first.

## Analytics figures compare like with like, and explain themselves

- **Comparisons are like-for-like** (`services/analytics/periods.js`): This Month on the 14th against the
  1st–14th of last month (clamped at month end), the week and year the same way, Today against the same
  weekday last week, Custom against the range just before it, All Time against nothing. Both sides go
  through the same filters and `computePnL` (returns off). It was a 30-day window, unfiltered and gross,
  whatever the period: "Revenue -89.6%" on an ordinary 14 November. Every card names its window ("vs 1–14 Oct").
- **Recovery is two figures:** this period (received ÷ billed in the period, can pass 100% when old debt
  comes in) and of all billing (the old all-time "Collection Rate").
- **Days to pay** settles bills the ledger's way, in date order (`paymentSpeed.js`); it counted days
  to the next payment of any size, so a Rs 500 receipt "paid" a Rs 200,000 bill in a day.
- **Every figure has an ⓘ** (`components/ui/InfoTip.jsx`) reading `services/analytics/metricInfo.js`,
  and the glossary at the foot of Overview lists them all. `metricInfo.test.js` fails on a key the
  screen uses that has no entry. Card labels are kept short enough not to wrap at 360px; the ⓘ carries
  the full meaning. Its 44px tap area overhangs the label on purpose (`data-hitarea`, skipped by layout.mjs).

**Needs attention** (top of Overview, `components/admin/analytics/NeedsAttention.jsx`) answers the owner's
questions from `services/analytics/attention.js`: late over 30 days and debt growing (from the aging
report and the ledger), owing and not paying, stopped buying (3+ bills, silent for more than twice
their usual gap and 30+ days), sold below cost / thin margin under 5%, and rising / falling products
and brands against the like-for-like window. `attention.test.js` reconciles `salesByKey` with the
engine's breakdown tables under brand and client filters, and the late list with the aging report;
dropping the returns from `salesByKey` fails three of its tests.

**Status colour is a fill, not thin text** (`components/admin/analytics/tone.js`): good / watch / bad / info /
neutral, each a light tint with the DARK text token on it (`chip`, `card`), and a solid marker (`bar`) in the
bright `--kt-icon-*` tones, now mapped in Tailwind as `kt-icon-red` etc. Bright tones never carry words: a planted
`text-kt-icon-red` chip measured 3.82:1 and contrast.mjs failed it. Bands live in one place (`marginTone`,
`recoveryTone`, `trendTone`, `daysTone`). Restart the preview server after touching `tailwind.config.js`: the
running one does not mint the new colour classes, and the screen silently loses every tint.

**The headline figures sit on the navy band** (`components/admin/analytics/HeadlineBand.jsx`, first on Overview):
net sales (yellow), gross profit, net profit, recovery, large white type, with ▲/▼ and status as small SOLID
badges. The owner found tinted boxes with coloured text "dull" and hard to read, so `tone.js` chips are now
solid (green/red/blue with white text, orange with black: white on orange measured 3.19:1 and failed),
cards are plain white with dark figures, table margins are dark text with a coloured dot.

**Admin is grouped** (`components/admin/AdminNav.jsx`): Insights (Analytics, Receivables, Activity), Money
(Expenses), Setup (the rest). Desktop has a rail; phones and tablets one button naming the current screen,
opening a sheet with all eleven. The `adminView` keys are unchanged (the Dashboard links into Admin by them).
**Analytics has four sections** (`ANALYTICS_SECTIONS`): Overview (Insights merged in, one P&L), Sales, Money,
Trends, each with a sub-switch over the OLD view names, so exports, drill-downs and `analyticsView` deep links
did not move; `setView('Insights')` lands on Overview. Phones fold Brand/Client/Staff behind "Filters (n)" and
show the breakdown tables as row cards (`data-phone-rows`) with the same figures and drill-down.

## An export that a view cannot reach is a crash waiting for a press

Item Sales computed its rows inside the view's own IIFE. `getSortedExportData` returned
`null` for that tab, and the CSV and WhatsApp buttons stayed on screen — so pressing either
threw on `null.some` / `null.forEach`. No test could reach it: SSR renders the button, it
does not click it.

The rule that follows: **anything a view computes that an export also needs goes in a
service.** `services/analytics/itemSales.js` now, with tests. And both export paths refuse an
empty tab with a toast rather than assuming there is something there.

**The Analytics WhatsApp message is `services/analytics/reportText.js` (2026-12-01).** It was built inline in
`AnalyticsView` with an emoji before every heading, rules of box-drawing characters, pipes and the app's name, and on
WhatsApp for Windows every emoji arrived as "?". It is plain WhatsApp text now, like the other messages: business name,
`*Analytics: tab*`, the period, one figure per line under bold headings. `reportText.test.js` fails any tab whose
layout writes a character outside plain Latin, so an emoji cannot come back. No other message the app sends had one.

## The billing form: one save, one total, nothing lost to Escape

The form's figures live in a pinned bar (`components/billing/InvoiceSummaryBar.jsx`) built by
`lib/billingSummary.js` on the same `invoiceTotals` functions `saveInvoice` stores, so the bar and
the saved total cannot differ. Four faults were real and each has a guard; keep them:

- **A second Ctrl+Enter during the number claim wrote a second invoice.** `savingRef` is set before
  the first await and cleared in `finally`. `tools/ui-preview/billing-flow.mjs` presses it twice and
  counts the writes (`?slow=` in the preview stub gives the race its real-world time); without the
  guard it records INV-0001 and INV-0002.
- **Escape in a search box also closed the form**, because App's window Escape ran after it. The
  search handlers `stopPropagation`; the form's own close (`billingCloseRef`, set by BillingTab)
  asks before discarding a changed draft; and App's Escape chain does nothing while a confirm is
  open, which used to close the form behind the question.
- **Validation runs before `nextDocNumber`** (`lib/invoiceValidation.js`), so a refused bill never
  uses a number. Zero or empty quantity and a paid line with no rate are refused; part quantities are
  allowed, as they always were. Old invoices with such lines must be fixed before they can be re-saved.
- **`paymentStatus` is worked out at save time** (`paymentStatusFor`), not when "received" was typed.

Run `node tools/ui-preview/billing-flow.mjs` after touching the form: keyboard-only billing on
desktop, tapping on 360 and 390px phones, and the bar's position. Its checks were proven by planting
each fault. Hotkeys while the form is open: F2 or `/` product search, F4 customer, Enter add,
Shift+Enter add as Bonus, Ctrl+S save as it is (Draft Order when new), Ctrl+Enter issue.

Desktop width: the content area is capped at 1280px (`lg:max-w-screen-xl`), 1600px from 1536 (it was
896px, which left wide empty margins). Items and Clients cards go two to a row from 1280; the bill's
lines become one row each from 1024 (`lg:contents` dissolves the phone card's wrappers); the form goes
two columns only from 1536, because at 1280 the side column squeezed product names onto six lines.
`layout.mjs` measures a `display: contents` child against the nearest real box and skips grids laid
out in columns on purpose; both were false alarms, and planted faults inside each are still caught.

## Firestore reads cost money — check before adding a listener

The project blew through the 50,000 reads/day free tier on 2026-08-28. `useLiveCollection`
attaches `onSnapshot` to a WHOLE collection: 15 calls × 3 users was exactly the 45 peak
listeners the console showed. Persistent local cache is now enabled, which is what stops
every page reload re-reading everything, and listeners no longer attach before sign-in.

Before adding another `useLiveCollection`, ask whether the screen needs the whole
collection and whether it needs realtime at all. `invoices` and `payments` grow forever and
still stream in full — see `docs/FIRESTORE_READS.md` for why they cannot simply be
date-bounded (the ledger needs full history) and what the proper fix looks like.

## Where the code lives

`src/App.jsx` was 6,033 lines and is now 882 — one component, `App`: the provider, the
fifteen collection subscriptions, the auth and user-account functions, `ctx`, and tab
routing. Everything else moved out over six phases in September 2026, each move proved
byte-identical by `tools/extraction-diff.mjs`. The full account, including the five rules
it produced, is in `docs/APP_EXTRACTION.md`.

```
src/
  App.jsx                 composition root — provider, collections, auth, routing
  context/AppContext.js   the one context; import it from here, never from App.jsx
  hooks/                  useLiveCollection
  lib/                    pure helpers: transport, docNumbers, a11y, constants, loginNames,
                          driveBackup — and claimDocNumber, kept apart because it needs firebase
  services/               the money: ledger, invoiceTotals, costPriceChange, profitAndLoss,
                          receivables, dashboard, reportEngine, audit
  components/ui/          ModalWrapper, ConfirmDialog, ScrollableTabBar, MultiPicker
  components/modals/      nine modals
  components/tabs/        Dashboard, Billing, Customers, Payments, Products, Admin
  components/admin/       eleven admin views
  components/PrintView.jsx    the documents — finished, do not reorganise
```

Two rules carry most of the weight:

- **Nothing may import from `App.jsx`.** That is a cycle, and ESM answers a cycle with an
  `undefined` binding at module-initialisation time — a blank page before React renders,
  which neither lint rule reports.
- **A module that imports `src/firebase.js` cannot be loaded by a test**, because that file
  initialises Auth on import and throws without credentials. Pure helpers live in their own
  module; components take what they need from the context (`claimDocNumber`, `fetchAuditLog`).
  This came up five separate times during the extraction.

---

## Roadmap and known weaknesses

`docs/IMPROVEMENT_BRIEF.md` holds an external review of the app plus my verification of its
claims and a working priority order. Read it before starting improvement work — it is the
running plan, with checkboxes to update.

The short version of what is verified and unfixed:

- **Security is done** (2026-08-28). Firebase Auth for every account, no passwords in
  Firestore, and `firestore.rules` is closed and mirrors what is published. Anything
  touching login, users or roles must keep three records in step — the `app_users` profile,
  the `userRoles/{uid}` mirror the rules read, and the public `loginIndex` sign-in needs
  before authenticating. See `docs/SECURITY_CUTOVER.md`, and `docs/ADMIN_RECOVERY.md` for
  what to do when nobody can administer the app.
- **Granular permissions are enforced for WRITES, not reads** (2026-09-01). `can()` now
  governs `receivePayments`, `addCustomers`, `addEditProducts`, `salesReturns`,
  `editOwnInvoices`, `issueInvoices` and `collectOnBill`. Reads are still UI-only and this
  is a structural limit, not an omission: every screen attaches an unconstrained
  `onSnapshot` to a whole collection, and Firestore evaluates a rule against the QUERY
  rather than the rows, so "only your own invoices" denies the listener outright and the
  app goes blank. `viewAllInvoices` and `viewLedger` cannot be enforced until the client
  query is scoped — which `docs/FIRESTORE_READS.md` wants anyway.
- **Analytics and Reports are done** (2026-09-03). All eight items of
  `docs/ANALYTICS_AUDIT.md` shipped; §5 of that file records what landed and the four things
  left deliberately open.
- **Document numbering is atomic** (`lib/claimDocNumber.js`, a transaction over
  `counters/`), with the client-side `getNextSeqNum` kept only as the seed and the floor.
- **`paymentStatus` is derived** — `paymentStatusById` in `App.jsx` runs `allocateCredits`
  over the real records; the stored field is now only a fallback for a record the
  allocation does not reach.
- **585 tests**, and the money maths all live in `services/`.

Still open, and each for a reason:

- All 15 collections are loaded in full by unconstrained `onSnapshot` listeners, including
  invoices and payments. `docs/FIRESTORE_READS.md` has the audit; the rolling-window plan in
  it would understate every customer balance, so it is parked rather than pending.
- Read permissions cannot be enforced in `firestore.rules` until that query scoping exists —
  Firestore evaluates a rule against the QUERY, not the rows.
- The restore path has never been exercised. See the section above it.

## Deploying

GitHub Actions deploys on push to `main` and `claude/**`. Allow ~3 minutes before testing on
a device, and confirm the deploy landed before concluding a fix did not work — several
"nothing changed" reports here were simply prints taken against the previous build.
