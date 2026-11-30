import { describe, it, expect } from 'vitest';
import { buildShareCaption } from './shareCaption';

const fmtDate = (s) => String(s || '');
const items = [{ name: 'Trifas', quantity: 2, price: 640 }, { name: 'Hepta', quantity: 3, price: 770 }, { name: 'Free', quantity: 1, price: 0, isBonus: true }];
const inv = { id: 'INV-9038', date: '30-Nov-26', customerName: 'IHS CATTLE - ILMA BAAJI', total: 3990, deliveryBilled: 400, items };
const cap = (over) => buildShareCaption({ docType: 'invoice', data: inv, heading: 'Khyber Traders', fmtDate, showPrevBal: true, invoiceLedger: { prevBalance: 75250, received: 20000, netBalance: 59240 }, ...over });
const LONG_MAP = 'https://maps.google.com?q=24.9279444,67.1239722&entry=gps&lucs=,94284475,94224825&g_st=ipc';
const NAME = 'IHS CATTLE - ILMA BAAJI';

const ALL = {
  invoice: () => cap(),
  estimate: () => cap({ docType: 'estimate', data: { ...inv, id: 'EST-0037' } }),
  creditnote: () => cap({ docType: 'creditnote', data: { ...inv, id: 'CN-0042', originalInvoiceId: 'INV-9038', reason: 'Damaged in transit' }, creditLedger: { prevBalance: 62440, newBalance: 59190 } }),
  dispatch: () => cap({ docType: 'dispatch', dispatchTotals: { skus: 15, units: 37, packs: 2, bags: 0, loose: 13 },
    data: { ...inv, id: 'INV-9036', vehicle: 'Rider', driverName: 'Muzzammil Sheikh', driverPhone: '+92 311 7327490', customerDetails: { contactPerson: 'Ilma Shehryar', phone: '+92 319 4071037', address1: 'A-75 Gulistan-e-Jauhar\nblock 3,', map1: LONG_MAP } } }),
  receipt: () => cap({ docType: 'receipt', data: { id: 'REC-96964', date: '28-Nov-26', customerName: NAME, receivedAmount: 50000, prevBalance: 69302, newBalance: 19302, note: 'Meezan' } }),
  ledger: () => cap({ docType: 'ledger', data: { customerName: NAME, dateRange: { start: '30-Oct-26', end: '30-Nov-26' }, openingBal: -338, totalDebit: 69640, totalCredit: 50000 } }),
  aging: () => cap({ docType: 'report', isAging: true, aging: { grandTotal: 125000.4, customerCount: 2 }, data: { title: 'Receivables Aging', dateFilter: 'As at 05-Nov-26', view: 'Aging' } }),
  report: () => cap({ docType: 'report', data: { title: 'Product Sales', dateFilter: 'This Month', view: 'By Product' } }),
};
const WANT = {
  invoice: ['*Khyber Traders*', '*Invoice INV-9038* (30-Nov-26)', NAME, 'Bill: Rs. 3,990', '*Balance due: Rs. 59,240*'],
  estimate: ['*Khyber Traders*', '*Price estimate EST-0037* (30-Nov-26)', NAME, '*Estimated total: Rs. 3,990*', '_Not a final invoice. Rates can change._'],
  creditnote: ['*Khyber Traders*', '*Credit note CN-0042* (30-Nov-26)', NAME, '*Credit: Rs. 3,590* (against INV-9038)', 'Balance now: Rs. 59,190'],
  dispatch: ['*Khyber Traders*', '*Dispatch note INV-9036* (30-Nov-26)', NAME, 'Ilma Shehryar, +92 319 4071037', 'A-75 Gulistan-e-Jauhar, block 3',
    'https://maps.google.com/?q=24.9279444,67.1239722', 'Rider: Muzzammil Sheikh, +92 311 7327490', '15 items, 37 units'],
  receipt: ['*Khyber Traders*', '*Payment receipt REC-96964* (28-Nov-26)', NAME, '*Received: Rs. 50,000* (Meezan)', 'Balance now: Rs. 19,302'],
  ledger: ['*Khyber Traders*', '*Account statement* (30-Oct-26 to 30-Nov-26)', NAME, '*Closing balance: Rs. 19,302*'],
  aging: ['*Khyber Traders*', '*Receivables Aging* (As at 05-Nov-26)', '*Outstanding: Rs. 125,000* (2 customers)'],
  report: ['*Khyber Traders*', '*Product Sales* (This Month)'],
};

describe('the caption sent with a shared image', () => {
  Object.entries(ALL).forEach(([name, make]) => {
    it(`${name}: a few clean lines, exactly these`, () => {
      const t = make(), lines = t.split('\n');
      expect(lines).toEqual(WANT[name]);
      expect(lines.length).toBeLessThanOrEqual(8);                        // concise: the picture carries the detail
      expect(t).not.toMatch(/undefined|NaN|null|\[object/);
      expect(t).not.toMatch(/[—–|#]|\p{Extended_Pictographic}/u);         // no dashes used as glue, pipes, hashes or emoji
      expect(t).not.toMatch(/\n\n|^\n|\n$| +\n/);                         // no blank lines, no trailing spaces
      expect((t.match(/\*/g) || []).length % 2).toBe(0);                  // every bold opened is closed
    });
  });

  it('invoice on Bill Only: the bill is the figure in bold; with cash taken, the balance is', () => {
    const plain = cap({ showPrevBal: false, invoiceLedger: { prevBalance: 75250, received: 0, netBalance: 79240 } });
    expect(plain.split('\n').slice(2)).toEqual([NAME, '*Bill: Rs. 3,990*']);
    const paid = cap({ showPrevBal: false, invoiceLedger: { prevBalance: 75250, received: 1000, netBalance: 78240 } });
    expect(paid.split('\n').slice(3)).toEqual(['Bill: Rs. 3,990', '*Balance due: Rs. 2,990*']);
  });

  it('dispatch by courier, with a link pasted into the address; and with nothing but the customer', () => {
    const t = cap({ docType: 'dispatch', dispatchTotals: { skus: 1, units: 1 },
      data: { ...inv, items: [items[0]], vehicle: 'Daewoo Cargo', transportCompany: 'Daewoo', biltyNumber: 'BL-99812', driverName: 'Ali', customerDetails: { address1: 'Shop 12 https://maps.app.goo.gl/AbC123' } } });
    expect(t.split('\n').slice(2)).toEqual([NAME, 'Shop 12', 'https://maps.app.goo.gl/AbC123', 'Daewoo, consignment BL-99812', '1 item, 1 unit']);
    const bare = cap({ docType: 'dispatch', dispatchTotals: { skus: 0, units: 0 }, data: { id: 'INV-1', date: '30-Nov-26', customerName: 'A', items: [] } });
    expect(bare.split('\n')).toEqual(['*Khyber Traders*', '*Dispatch note INV-1* (30-Nov-26)', 'A', 'Delivery']);
  });

  it('a receipt with no mode noted says nothing about the mode', () => {
    expect(cap({ docType: 'receipt', data: { id: 'REC-1', date: '1-Nov-26', customerName: 'A', receivedAmount: 5, newBalance: 0, note: 'Payment Received' } }).split('\n')[3]).toBe('*Received: Rs. 5*');
  });

  it('no business name to show: the caption starts with the document', () => {
    expect(cap({ heading: '' }).split('\n')[0]).toBe('*Invoice INV-9038* (30-Nov-26)');
  });

  it('no data, or a type it does not know: the file name, as before', () => {
    expect(buildShareCaption({ docType: 'invoice', data: null, fallback: 'Invoice_INV-1' })).toBe('Invoice_INV-1');
    expect(buildShareCaption({ docType: 'other', data: {}, fallback: 'Document' })).toBe('Document');
  });
});
