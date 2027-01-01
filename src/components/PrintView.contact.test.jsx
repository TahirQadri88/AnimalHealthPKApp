import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import PrintView from './PrintView';

const html = (format, contactPerson) => renderToStaticMarkup(<PrintView
  printConfig={{ docType: 'dispatch', format, data: { id: 'INV-1', date: '2027-01-01', customerId: 1, customerName: 'Sample Dairy', vehicle: 'Rider', total: 0, items: [], customerDetails: { contactPerson, phone: '0300-1234567' } } }}
  setPrintConfig={() => {}} products={[]} customers={[]} getCustomerLedger={() => ({ rows: [] })} getCustomerBalance={() => 0} showToast={() => {}} appSettings={{}} />);

describe('dispatch note with no contact person', () => {
  ['a4', 'a5'].forEach(f => it(`${f}: the phone stands alone, without "N/A"`, () => {
    ['', undefined, 'N/A'].forEach(v => { expect(html(f, v)).toContain('0300-1234567'); expect(html(f, v)).not.toContain('N/A'); });
    expect(html(f, 'Abdul')).toMatch(/Abdul.*· 0300-1234567/);
  }));
});
