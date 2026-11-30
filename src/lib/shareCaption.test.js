import { describe, it, expect } from 'vitest';
import { buildShareCaption } from './shareCaption';

const fmtDate = (s) => String(s || '');
const items = [{ name: 'Trifas', quantity: 2, price: 640 }, { name: 'Hepta', quantity: 3, price: 770 }, { name: 'Free', quantity: 1, price: 0, isBonus: true }];
const inv = { id: 'INV-9038', date: '30-Nov-26', customerName: 'IHS CATTLE - ILMA BAAJI', total: 3990, deliveryBilled: 400, items };
const cap = (over) => buildShareCaption({ docType: 'invoice', data: inv, heading: 'Khyber Traders', fmtDate, showPrevBal: true, invoiceLedger: { prevBalance: 75250, received: 20000, netBalance: 59240 }, ...over });
const LONG_MAP = 'https://maps.google.com?q=24.9279444,67.1239722&entry=gps&lucs=,94284475,94224825&g_st=ipc';

const ALL = {
  invoice: () => cap(),
  estimate: () => cap({ docType: 'estimate', data: { ...inv, id: 'EST-0037' } }),
  creditnote: () => cap({ docType: 'creditnote', data: { ...inv, id: 'CN-0042', originalInvoiceId: 'INV-9038', reason: 'Damaged in transit' }, creditLedger: { prevBalance: 62440, newBalance: 59190 } }),
  dispatch: () => cap({ docType: 'dispatch', dispatchTotals: { skus: 15, units: 37, packs: 2, bags: 0, loose: 13 },
    data: { ...inv, id: 'INV-9036', vehicle: 'Rider', driverName: 'Muzzammil Sheikh', driverPhone: '+92 311 7327490', customerDetails: { contactPerson: 'Ilma Shehryar', phone: '+92 319 4071037', address1: 'A-75 Gulistan-e-Jauhar\nblock 3,', map1: LONG_MAP } } }),
  receipt: () => cap({ docType: 'receipt', data: { id: 'REC-96964', date: '28-Nov-26', customerName: 'IHS CATTLE - ILMA BAAJI', receivedAmount: 50000, prevBalance: 69302, newBalance: 19302, note: 'Meezan' } }),
  ledger: () => cap({ docType: 'ledger', data: { customerName: 'IHS CATTLE - ILMA BAAJI', dateRange: { start: '30-Oct-26', end: '30-Nov-26' }, openingBal: -338, totalDebit: 69640, totalCredit: 50000 } }),
  aging: () => cap({ docType: 'report', isAging: true, aging: { grandTotal: 125000.4, customerCount: 2 }, data: { title: 'Receivables Aging', dateFilter: 'As at 05-Nov-26', view: 'Aging' } }),
  report: () => cap({ docType: 'report', data: { title: 'Product Sales', dateFilter: 'This Month', view: 'By Product' } }),
};

describe('the caption sent with a shared image', () => {
  Object.entries(ALL).forEach(([name, make]) => {
    it(`${name}: laid out in lines, clean of clutter`, () => {
      const t = make(), lines = t.split('\n');
      expect(lines[0]).toBe('*Khyber Traders*');
      expect(lines[1]).toMatch(/^\*[A-Z].+\*$/);                         // what the document is, in bold
      expect(lines.length).toBeGreaterThanOrEqual(3);
      expect(t).not.toMatch(/undefined|NaN|null|\[object/);
      expect(t).not.toMatch(/[—–|#]|\p{Extended_Pictographic}/u);         // no dashes used as glue, pipes, hashes or emoji
      expect(t).not.toMatch(/\n{3,}|^\n|\n$| +\n/);                       // single blank lines only, no trailing spaces
      expect((t.match(/\*/g) || []).length % 2).toBe(0);                  // every bold opened is closed
      lines.forEach(l => expect(l.length).toBeLessThanOrEqual(90));       // nothing runs on
    });
  });

  it('invoice: bill, previous balance, payment and the balance due, the last in bold', () => {
    expect(cap()).toBe([
      '*Khyber Traders*', '*Invoice INV-9038*', '30-Nov-26', '',
      'Customer: *IHS CATTLE - ILMA BAAJI*', 'Items: 3 (6 units)', 'Bill: Rs. 3,990', 'Previous balance: Rs. 75,250', 'Payment received: Rs. 20,000', '*Balance due: Rs. 59,240*',
    ].join('\n'));
  });
  it('invoice on Bill Only: the bill is the figure in bold; with cash taken, the balance is', () => {
    const plain = cap({ showPrevBal: false, invoiceLedger: { prevBalance: 75250, received: 0, netBalance: 79240 } });
    expect(plain).toContain('*Bill: Rs. 3,990*');
    expect(plain).not.toMatch(/Previous balance|Balance due|75,250/);
    const paid = cap({ showPrevBal: false, invoiceLedger: { prevBalance: 75250, received: 1000, netBalance: 78240 } });
    expect(paid).toContain('Bill: Rs. 3,990\nPayment received: Rs. 1,000\n*Balance due: Rs. 2,990*');
  });

  it('dispatch: contact, one clean address line, a short map link, delivery and packing', () => {
    expect(ALL.dispatch()).toBe([
      '*Khyber Traders*', '*Dispatch note INV-9036*', '30-Nov-26', '',
      'Customer: *IHS CATTLE - ILMA BAAJI*', 'Contact: Ilma Shehryar, +92 319 4071037', 'Address: A-75 Gulistan-e-Jauhar, block 3',
      'Location: https://maps.google.com/?q=24.9279444,67.1239722', '',
      'Delivery by: *Rider*', 'Rider: Muzzammil Sheikh, +92 311 7327490', '',
      'Items: 15 (37 units)', 'Packing: 2 packs, 13 loose',
    ].join('\n'));
  });
  it('dispatch by courier, with a link pasted into the address and nothing boxed', () => {
    const t = cap({ docType: 'dispatch', dispatchTotals: { skus: 1, units: 1, packs: 0, bags: 0, loose: 1 },
      data: { ...inv, items: [items[0]], vehicle: 'Daewoo Cargo', transportCompany: 'Daewoo', biltyNumber: 'BL-99812', driverName: 'Ali', customerDetails: { address1: 'Shop 12 https://maps.app.goo.gl/AbC123' } } });
    expect(t).toContain('Address: Shop 12\nLocation: https://maps.app.goo.gl/AbC123');
    expect(t).toContain('Transport: Daewoo\nConsignment no.: BL-99812\nBooked by: Ali');
    expect(t).toContain('Items: 1 (1 unit)');
    expect(t).not.toContain('Packing');
  });

  it('the other documents carry their figures', () => {
    expect(ALL.estimate()).toContain('For: *IHS CATTLE - ILMA BAAJI*\nItems: 3 (6 units)\n*Estimated total: Rs. 3,990*');
    expect(ALL.creditnote()).toContain('Original invoice: INV-9038\nReason: Damaged in transit\n*Total credit: Rs. 3,590*\nBalance after return: Rs. 59,190');
    expect(ALL.receipt()).toContain('Received from: *IHS CATTLE - ILMA BAAJI*\n*Amount received: Rs. 50,000*\nMode: Meezan\nPrevious balance: Rs. 69,302\n*Remaining balance: Rs. 19,302*');
    expect(cap({ docType: 'receipt', data: { id: 'REC-1', customerName: 'A', receivedAmount: 5, prevBalance: 5, newBalance: 0, note: 'Payment Received' } })).not.toContain('Mode');
    expect(ALL.ledger()).toContain('Period: 30-Oct-26 to 30-Nov-26\n\nOpening balance: Rs. -338\nTotal debits: Rs. 69,640\nTotal credits: Rs. 50,000\n*Closing balance: Rs. 19,302*');
    expect(ALL.aging()).toContain('As at 05-Nov-26\n\nCustomers owing: 2\n*Total outstanding: Rs. 125,000*');
    expect(ALL.report()).toBe('*Khyber Traders*\n*Product Sales*\nPeriod: This Month');
  });

  it('no data, or a type it does not know: the file name, as before', () => {
    expect(buildShareCaption({ docType: 'invoice', data: null, fallback: 'Invoice_INV-1' })).toBe('Invoice_INV-1');
    expect(buildShareCaption({ docType: 'other', data: {}, fallback: 'Document' })).toBe('Document');
  });
});
