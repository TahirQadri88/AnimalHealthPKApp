// The account statement on A4 and A5. A bill's items stand in a table of their own, so a rate is never read as a debit.
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import PrintView from './PrintView';

const rows = [
  { id: 'INV-1', date: '2026-10-20', desc: 'Sales Invoice', ref: 'INV-1', debit: 337900, credit: 0, balance: 337900, deliveryBilled: 500,
    lineItems: [{ name: 'Sample Feed 25 Kg', qty: 25, price: 13500, subtotal: 337500 }, { name: 'Sample Vial', qty: 3, price: 0, subtotal: 0, isBonus: true }] },
  { id: 'REC-1', date: '2026-10-28', desc: 'Payment Received', ref: 'REC-1', debit: 0, credit: 30000, balance: 307900 },
];
const render = (format, ledgerMode) => renderToStaticMarkup(
  <PrintView
    printConfig={{ docType: 'ledger', format, data: { customerName: 'Sample Dairy', rows, ledgerMode, openingBal: 0, totalDebit: 337900, totalCredit: 30000, dateRange: { start: '2026-10-01', end: '2026-10-31' } } }}
    setPrintConfig={() => {}} products={[]} customers={[]} getCustomerLedger={() => null} getCustomerBalance={() => 0} showToast={() => {}} appSettings={{}}
  />
);
const count = (html, s) => html.split(s).length - 1;

describe('the account statement on A4 and A5', () => {
  ['a4', 'a5'].forEach(format => {
    it(`${format} detailed: items in their own table, adding up to the bill, with no rate under Dr or Cr`, () => {
      const html = render(format, 'detailed'), from = html.indexOf('<table data-bill-items'), inner = html.slice(from, html.indexOf('</table>', from));
      expect(count(html, 'data-bill-items')).toBe(1);                       // the bill has one, the receipt none
      ['Item', 'Qty', 'Rate', 'Amount', 'Sample Feed 25 Kg', '13,500', '337,500', 'Free', 'Delivery', 'Discount', '- 100'].forEach(s => expect(inner, s).toContain(`>${s}<`));
      const statement = html.replace(inner, '');
      ['13,500', '337,500'].forEach(s => expect(statement).not.toContain(s));
      ['>337,900<', '>30,000<', '>307,900<', 'CLOSING BALANCE', 'Rs. 307,900'].forEach(s => expect(statement).toContain(s));
      expect(html.indexOf('Bill Total')).toBeGreaterThan(from); expect(html.indexOf('>337,900<', html.indexOf('<tbody'))).toBeGreaterThan(html.indexOf('Bill Total'));   // items first, then the sum
      expect(html).not.toMatch(/undefined|NaN|🎁/);
    });
    it(`${format} simple: one line an entry, and the totals once (a tfoot repeats under every printed page)`, () => {
      const html = render(format, 'simple');
      expect(html).not.toContain('data-bill-items'); expect(html).not.toContain('Sample Feed'); expect(html).not.toContain('<tfoot');
      expect(count(html, '>Totals<')).toBe(1);
    });
  });
});
