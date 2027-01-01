import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import PrintView from './PrintView';

const html = (format, contactPerson, customers = [], details = {}) => renderToStaticMarkup(<PrintView
  printConfig={{ docType: 'dispatch', format, data: { id: 'INV-1', date: '2027-01-01', customerId: 1, customerName: 'Sample Dairy', vehicle: 'Rider', total: 0, items: [], customerDetails: { contactPerson, phone: '0300-1234567', ...details } } }}
  setPrintConfig={() => {}} products={[]} customers={customers} getCustomerLedger={() => ({ rows: [] })} getCustomerBalance={() => 0} showToast={() => {}} appSettings={{}} />);

describe('dispatch note with no contact person', () => {
  ['a4', 'a5'].forEach(f => it(`${f}: the phone stands alone, without "N/A"`, () => {
    ['', undefined, 'N/A'].forEach(v => { expect(html(f, v)).toContain('0300-1234567'); expect(html(f, v)).not.toContain('N/A'); });
    expect(html(f, 'Abdul')).toMatch(/Abdul.*· 0300-1234567/);
  }));
});

describe('the map code on a dispatch note', () => {
  const late = [{ id: 1, address1: 'Shop 1', map1: 'maps.google.com/?q=24.927,67.123' }], HINT = 'No map QR: add Google Maps Link 1 to this client.';
  const paper = (s) => s.slice(s.indexOf('id="print-document"'));
  ['a4', 'a5'].forEach(f => it(`${f}: a link added to the client after the bill, and no web address in letters`, () => {
    const h = html(f, '', late, { address1: 'Shop 1' });
    expect(h).toContain('data-map-qr="1"'); expect(h).not.toContain(HINT);
    const inside = paper(html(f, '', [], { address1: 'Shop 1 https://maps.app.goo.gl/AbC' }));
    expect(inside).toContain('data-map-qr="1"'); expect(inside).not.toContain('goo.gl');
  }));
  it('without a link the screen says why, and the document does not', () => {
    ['a4', 'a5', 'thermal'].forEach(f => { const h = html(f, ''); expect(h).toContain(HINT); expect(paper(h)).not.toContain('No map QR'); });
    expect(html('thermal', '', late, { address1: 'Shop 1' })).not.toContain(HINT);
  });
});
