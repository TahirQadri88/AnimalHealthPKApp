// Document-layout regressions, rendered through the real PrintView.
//
// Two jobs:
//   1. Lock the THERMAL layouts. The 68mm receipt geometry was established by measurement
//      after a long run of wrong fixes (see CLAUDE.md). Anything added to a document for
//      paper must stay off the roll, because an extra column is exactly what pushed
//      right-aligned figures past the last dot before.
//   2. Cover what paper gained: rates on credit notes, a handover block on dispatch notes.
//
// useEffect does not run under SSR, so no DOM stub is needed.
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import PrintView from './PrintView';

const items = [
  { productId: 1, name: 'HeptaSef Liver Tonic 5 Litres', quantity: 3, price: 2750 },
  { productId: 2, name: 'Ratava Spray', quantity: 2, price: 1000 },
];
const LEDGER = { rows: [{ id: 'INV-8447', balance: 105600 }], openingBal: 58250, closingBal: 105600 };

const DATA = {
  invoice: { id: 'INV-8447', date: '2026-08-31', customerId: 12, customerName: 'Ahsan Nazimabad', vehicle: 'Rider', deliveryBilled: 400, total: 10250, items },
  creditnote: { id: 'CN-0009', date: '2026-08-31', customerId: 12, customerName: 'Ahsan Nazimabad', originalInvoiceId: 'INV-8447', reason: 'Damaged in transit', total: 10250, items },
  dispatch: { id: 'INV-8447', date: '2026-08-31', customerId: 12, customerName: 'Ahsan Nazimabad', driverName: 'Ali Raza', driverPhone: '0345-1112222', vehicle: 'Rider', items,
              customerDetails: { contactPerson: 'Ahsan Ali', phone: '0300-1234567', address1: 'Shop 12, Nazimabad, Karachi' } },
};

const render = (docType, format) => renderToStaticMarkup(
  <PrintView
    printConfig={{ docType, format, data: DATA[docType] }}
    setPrintConfig={() => {}} products={[]} customers={[]}
    getCustomerLedger={() => LEDGER} getCustomerBalance={() => 105600}
    showToast={() => {}} appSettings={{}}
  />
);

// The header cells are the honest count — a `width:` style is only emitted for columns
// that actually render.
const columnHeaders = (html) => (html.match(/<th[^>]*>\s*([A-Za-z /]+?)\s*<\/th>/g) || [])
  .map(th => th.replace(/<[^>]+>/g, '').trim());

describe('credit note shows what each returned line was worth', () => {
  it('carries Rate and Amount on A4 and A5', () => {
    ['a4', 'a5'].forEach(format => {
      const heads = columnHeaders(render('creditnote', format));
      expect(heads).toContain('Rate');
      expect(heads).toContain('Amount');
    });
  });

  it('prints the line amount, not just the quantity', () => {
    // 3 × Rs.2,750 — the figure a customer checks the total against.
    expect(render('creditnote', 'a4')).toContain('Rs. 8,250');
  });

  it('leaves the thermal credit note at two columns', () => {
    const heads = columnHeaders(render('creditnote', 'thermal'));
    expect(heads).toEqual(['Description', 'Qty']);
  });
});

describe('the thermal roll keeps the column counts it was measured for', () => {
  it('invoice: Description, Qty, Rate — and no Amount column', () => {
    const heads = columnHeaders(render('invoice', 'thermal'));
    expect(heads).toEqual(['Description', 'Qty', 'Rate']);
  });

  it('invoice on paper gains the Amount column', () => {
    expect(columnHeaders(render('invoice', 'a4'))).toEqual(['Description', 'Qty', 'Rate', 'Amount']);
  });

  it('dispatch: Description and Qty / Pack only, on every size', () => {
    ['thermal', 'a5', 'a4'].forEach(format => {
      expect(columnHeaders(render('dispatch', format))).toEqual(['Description', 'Qty / Pack']);
    });
  });
});

describe('dispatch note can be signed for', () => {
  it('has a handover block on A4 and A5', () => {
    ['a4', 'a5'].forEach(format => {
      const html = render('dispatch', format);
      expect(html).toContain('Delivered By');
      expect(html).toContain('Received By');
      expect(html).toContain('Signature &amp; Date');
    });
  });

  it('pre-fills the rider the document already knows', () => {
    const html = render('dispatch', 'a4');
    expect(html).toContain('Ali Raza · 0345-1112222');
  });

  it('is absent from the thermal slip — that geometry is left alone', () => {
    expect(render('dispatch', 'thermal')).not.toContain('Received By');
  });

  it('does not appear on documents that are not handed over', () => {
    expect(render('invoice', 'a4')).not.toContain('Received By');
    expect(render('creditnote', 'a4')).not.toContain('Received By');
  });
});

// The masthead box is full-bleed, so the name has to be sized to the box. Measured fill of
// the business name against the box's inner width was 69% on thermal, 46% on A5 and 38% on
// A4 — the box was never too wide, the name was too small.
describe('masthead name is sized to the box', () => {
  const titlePx = (html) => {
    const m = html.match(/<div (?:class="doc-serif" )?style="font-size:([\d.]+)px;font-weight:900;letter-spacing:1px/);
    return m ? parseFloat(m[1]) : null;
  };
  const render2 = (format, businessName) => renderToStaticMarkup(
    <PrintView printConfig={{ docType: 'invoice', format, data: DATA.invoice }}
      setPrintConfig={() => {}} products={[]} customers={[]}
      getCustomerLedger={() => LEDGER} getCustomerBalance={() => 105600}
      showToast={() => {}} appSettings={businessName ? { businessName } : {}} />
  );

  it('sets the default name large enough to fill A4 and A5', () => {
    expect(titlePx(render2('a5'))).toBe(30);
    expect(titlePx(render2('a4'))).toBe(42);
  });

  it('leaves thermal at the size that was settled by printing', () => {
    expect(titlePx(render2('thermal'))).toBe(16);
    expect(titlePx(render2('thermal', 'Khyber Traders & Sons Veterinary Distributors'))).toBe(16);
  });

  // The box has to hold whatever is in settings, and today's size is the floor — this may
  // only ever enlarge the name, never shrink it below what already ships.
  it('steps a long name back down rather than blowing the box apart', () => {
    const long = 'Khyber Traders & Sons Veterinary Distributors';
    expect(titlePx(render2('a5', long))).toBe(20);
    expect(titlePx(render2('a4', long))).toBe(24);
  });

  it('never goes below the size it had before', () => {
    const huge = 'X'.repeat(200);
    expect(titlePx(render2('a5', huge))).toBeGreaterThanOrEqual(20);
    expect(titlePx(render2('a4', huge))).toBeGreaterThanOrEqual(24);
  });
});

// Settings has two independent toggles and one renderer. "Show on Reports" governed
// nothing at all until it was wired up — the flag was read and never used.
describe('the two business-name toggles govern what their labels say', () => {
  const withSettings = (docType, appSettings, data) => renderToStaticMarkup(
    <PrintView printConfig={{ docType, format: 'a4', data: data || DATA[docType] }}
      setPrintConfig={() => {}} products={[]} customers={[]}
      getCustomerLedger={() => LEDGER} getCustomerBalance={() => 105600}
      showToast={() => {}} appSettings={appSettings} />
  );
  const REPORT = { title: 'Receivables Aging', dateFilter: 'As at 30-Aug-26', view: 'Aging', generatedOn: '2026-08-30',
    aging: { buckets: [{ key: 'current', label: 'Current (0-30)' }], rows: [], totals: { current: 0 }, grandTotal: 0, customerCount: 0 } };

  it('both on by default — an unset setting must not blank the masthead', () => {
    expect(withSettings('invoice', {})).toContain('Khyber Traders');
    expect(withSettings('report', {}, REPORT)).toContain('Khyber Traders');
  });

  it('"Show on Reports" off hides the name on a report and nowhere else', () => {
    const off = { showBusinessNameOnReports: false };
    expect(withSettings('report', off, REPORT)).not.toContain('Khyber Traders');
    expect(withSettings('invoice', off)).toContain('Khyber Traders');
  });

  it('"Show on Invoices & Documents" off hides the name on documents and not on reports', () => {
    const off = { showBusinessNameOnDocs: false };
    expect(withSettings('invoice', off)).not.toContain('Khyber Traders');
    expect(withSettings('dispatch', off)).not.toContain('Khyber Traders');
    expect(withSettings('report', off, REPORT)).toContain('Khyber Traders');
  });

  it('a custom name follows the same toggle', () => {
    expect(withSettings('invoice', { businessName: 'Peshawar Vet Supply' })).toContain('Peshawar Vet Supply');
    expect(withSettings('invoice', { businessName: 'Peshawar Vet Supply', showBusinessNameOnDocs: false }))
      .not.toContain('Peshawar Vet Supply');
  });
});

// Phone / Email / Address are Settings fields whose own heading promises they are "used on
// invoices, receipts, and all generated documents". Nothing read them.
describe('business contact details reach the page', () => {
  const CONTACT = { phone: '0300-1234567', email: 'info@khybertraders.pk', address: 'Shop 4, Jodia Bazar, Karachi' };
  const withSettings = (appSettings, format = 'a4', docType = 'invoice') => renderToStaticMarkup(
    <PrintView printConfig={{ docType, format, data: DATA[docType] }}
      setPrintConfig={() => {}} products={[]} customers={[]}
      getCustomerLedger={() => LEDGER} getCustomerBalance={() => 105600}
      showToast={() => {}} appSettings={appSettings} />
  );

  it('prints all three on every paper size', () => {
    ['thermal', 'a5', 'a4'].forEach(format => {
      const html = withSettings(CONTACT, format);
      expect(html).toContain('0300-1234567');
      expect(html).toContain('info@khybertraders.pk');
      expect(html).toContain('Shop 4, Jodia Bazar, Karachi');
    });
  });

  it('shows only the fields that are filled in, with no dangling separator', () => {
    const html = withSettings({ phone: '0300-1234567' });
    expect(html).toContain('0300-1234567');
    expect(html).not.toContain('0300-1234567  ·');
    expect(html).not.toContain('·  0300-1234567');
  });

  it('adds nothing when the fields are blank — the default today', () => {
    // Whitespace must count as blank, or a stray space in Settings prints an empty strip.
    expect(withSettings({})).not.toContain('letter-spacing:0.3px');
    expect(withSettings({ phone: '   ', email: '', address: null })).not.toContain('letter-spacing:0.3px');
  });

  it('goes away with the business name, since it is part of the letterhead', () => {
    expect(withSettings({ ...CONTACT, showBusinessNameOnDocs: false })).not.toContain('0300-1234567');
  });
});

describe('no document leaks a missing value onto paper', () => {
  ['invoice', 'creditnote', 'dispatch'].forEach(docType => {
    ['thermal', 'a5', 'a4'].forEach(format => {
      it(`${docType} @ ${format}`, () => {
        expect(render(docType, format)).not.toMatch(/undefined|NaN/);
      });
    });
  });
});

// Settings > "Names printed on invoices". A setting that nothing reads is a lie to the user
// (CLAUDE.md), so both directions are pinned, on every paper size.
describe('the name printed after "by"', () => {
  const draw = (format, appSettings, salespersonName = 'animalhealthpk@gmail.com') => renderToStaticMarkup(
    <PrintView
      printConfig={{ docType: 'invoice', format, data: { ...DATA.invoice, salespersonName } }}
      setPrintConfig={() => {}} products={[]} customers={[]}
      getCustomerLedger={() => LEDGER} getCustomerBalance={() => 105600}
      showToast={() => {}} appSettings={appSettings}
    />
  );
  const doc = (html) => html.slice(html.indexOf('id="print-document"'));
  const SET = { staffPrintNames: [{ login: 'animalhealthpk@gmail.com', name: 'Tahir' }] };

  ['thermal', 'a5', 'a4'].forEach(format => {
    it(`${format}: the label replaces the sign-in name`, () => {
      const html = doc(draw(format, SET));
      expect(html).toContain('by Tahir');
      expect(html).not.toContain('animalhealthpk@gmail.com');
    });
    it(`${format}: with no label the sign-in name prints, exactly as before`, () => {
      expect(doc(draw(format, {}))).toContain('by animalhealthpk@gmail.com');
      expect(doc(draw(format, { staffPrintNames: [{ login: 'animalhealthpk@gmail.com', name: '  ' }] }))).toBe(doc(draw(format, {})));
      expect(doc(draw(format, SET, 'Ghousia'))).toContain('by Ghousia');
    });
  });
});

// A customer's map link on a dispatch note: a code to scan on A4 and A5, never a line of web address.
// The thermal receipt's markup is locked, so its line stays; its image and iPhone PDF swap it on a copy.
describe('dispatch note: the map link', () => {
  const LONG = 'https://maps.google.com?q=24.9279444,67.1239722&entry=gps&lucs=,94284475,94224825&g_st=ipc';
  const draw = (format, customerDetails) => {
    const html = renderToStaticMarkup(
      <PrintView
        printConfig={{ docType: 'dispatch', format, data: { ...DATA.dispatch, customerDetails: { ...DATA.dispatch.customerDetails, ...customerDetails } } }}
        setPrintConfig={() => {}} products={[]} customers={[]}
        getCustomerLedger={() => LEDGER} getCustomerBalance={() => 105600}
        showToast={() => {}} appSettings={{}}
      />);
    return html.slice(html.indexOf('id="print-document"'));
  };
  ['a5', 'a4'].forEach(format => {
    it(`${format}: draws the code and prints no web address`, () => {
      const doc = draw(format, { map1: LONG });
      expect(doc).toContain('data-map-qr="1"');
      expect(doc).toMatch(/<svg[^>]*shape-rendering="crispEdges"[^>]*><path d="M/);
      expect(doc).toContain('Scan for map location');
      expect(doc).not.toMatch(/maps\.google|https?:|94284475/);
    });
    it(`${format}: no link, no code; something that is not a web link stays as written`, () => {
      expect(draw(format, {})).not.toContain('data-map-qr');
      const note = draw(format, { map1: 'Behind the big mosque' });
      expect(note).not.toContain('data-map-qr');
      expect(note).toContain('Behind the big mosque');
    });
    it(`${format}: the second address carries its own code`, () => {
      const html = renderToStaticMarkup(
        <PrintView printConfig={{ docType: 'dispatch', format, data: { ...DATA.dispatch, deliveryAddressKey: 'address2', customerDetails: { address1: 'A', address2: 'B', map2: LONG } } }}
          setPrintConfig={() => {}} products={[]} customers={[]} getCustomerLedger={() => LEDGER} getCustomerBalance={() => 0} showToast={() => {}} appSettings={{}} />);
      expect(html).toContain('data-map-qr="1"');
    });
  });
  it('thermal: the locked markup is untouched (the line stays; copies made for sharing swap it)', () => {
    const doc = draw('thermal', { map1: LONG });
    expect(doc).not.toContain('data-map-qr');
    expect(doc).toContain('94284475');
  });
});
