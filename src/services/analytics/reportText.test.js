import { describe, it, expect } from 'vitest';
import { buildReportText } from './reportText';

const kpis = { productRevenue: 1766000, creditNotesTotal: 12000, totalCOGS: 1310000, grossMargin: 456000, deliveryBilled: 28400, transportExpense: 0, totalExpenses: 0, netProfit: 484400, totalReceivables: 912500 };
const engine = {
  trends: { revenue: '-35.3' }, collectionRate: '81.2', avgDaysToPay: 23, newCustCount: 4, repeatCustCount: 31,
  byProduct: { 'FMD Russia 25 Dose': { profit: 91000 }, 'Ademax 100ml': { profit: 40000 } },
  byCustomer: { 1: { label: 'IHS CATTLE - ILMA BAAJI', productRevenue: 240000 }, 2: { label: 'Other', productRevenue: 9000 } },
  agingBuckets: { days90plus: [{}, {}] },
};
const base = { heading: 'Khyber Traders', period: '2026-11-01 to 2026-11-30', kpis, engine, vsLabel: 'vs 2–31 Oct', recoveryPeriod: '96.4' };
const text = (over) => buildReportText({ ...base, ...over }).text;

const expenseReport = { totals: { amount: 54000, count: 3, changePct: 12.5, prevAmount: 48000 }, byCategory: [{ key: 'Rent', amount: 40000, changePct: 0 }, { key: 'Fuel', amount: 14000, changePct: null }] };
const returns = { totals: { value: 12000, count: 2, ratePct: '0.7', grossSales: 1778000, withoutReason: 1 }, byReason: [{ key: 'Damaged', value: 9000, count: 1 }], byProduct: [{ key: 'Ademax 100ml', units: 1, value: 3000 }] };
const collections = { totals: { received: 1700000, count: 41, atBilling: 300000, receipts: 1400000, discount: 250 }, byMethod: [{ key: 'Meezan', amount: 900000, count: 12 }], byCustomer: [{ name: 'IHS CATTLE', amount: 50000 }] };
const VIEWS = {
  Overview: {}, Insights: {},
  Receivables: { rows: [{ 'Customer Name': 'Ghousia Farms', 'Outstanding (Rs)': 118500, 'Oldest Debt (days)': 182 }, { 'Customer Name': 'Al Shaheer', 'Outstanding (Rs)': 6500, 'Oldest Debt (days)': null }] },
  Expenses: { expenseReport }, Returns: { returns }, Collections: { collections },
  'Item Sales': { rows: [{ Date: '28-Nov-26', Invoice: 'INV-9036', Customer: 'IHS CATTLE', Product: 'FMD Russia 25 Dose', Qty: 2, 'Rate (Rs)': 9800, 'Amount (Rs)': 19600 }] },
  'By Product': { rows: [{ 'Product Name': 'FMD Russia 25 Dose', Brand: 'ARRIAH', 'Qty Sold': 40, 'Revenue (Rs)': 392000, 'Gross Profit (Rs)': 91000 }, { 'Product Name': 'Ademax 100ml', 'Qty Sold': 12, 'Revenue (Rs)': 0, 'Gross Profit (Rs)': 0 }] },
  'By Client': { rows: [{ 'Customer Name': 'IHS CATTLE', Orders: 6, 'Revenue (Rs)': 240000, 'Gross Profit (Rs)': 51000 }] },
};

describe('the Analytics WhatsApp message', () => {
  Object.entries(VIEWS).forEach(([view, extra]) => {
    it(`${view}: plain WhatsApp text that every phone and computer can show`, () => {
      const t = text({ view, ...extra }), lines = t.split('\n');
      expect(lines.slice(0, 3)).toEqual(['*Khyber Traders*', `*Analytics: ${view}*`, 'Period: 2026-11-01 to 2026-11-30']);
      // The fault this fixes: WhatsApp for Windows showed every emoji as "?". Nothing outside the
      // ordinary Latin range may be written by the layout (names in the data are the user's own).
      expect(t).toMatch(/^[\x20-\x7e\n]*$/);
      expect(t).not.toMatch(/[|]|--|\?\s|undefined|NaN|null|\[object/);
      expect(t).not.toMatch(/\n{3,}|^\n|\n$|[ \t]+\n/);
      expect((t.match(/\*/g) || []).length % 2).toBe(0);
      lines.forEach(l => expect(l.length).toBeLessThanOrEqual(100));
    });
  });

  it('Overview: exactly the figures the screen shows, the net profit in bold', () => {
    expect(text({ view: 'Overview' })).toBe([
      '*Khyber Traders*', '*Analytics: Overview*', 'Period: 2026-11-01 to 2026-11-30', '',
      '*Sales and profit*', 'Product sales: Rs. 1,766,000', 'Cost of goods: Rs. 1,310,000', 'Gross margin: Rs. 456,000 (25.8%)', '',
      '*Delivery*', 'Billed: Rs. 28,400', 'Expense: Rs. 0', '',
      '*Expenses*', 'Operational: Rs. 0', '',
      '*Net profit: Rs. 484,400*', 'Receivables: Rs. 912,500', 'Sales trend: -35.3% vs 2-31 Oct',
    ].join('\n'));
  });
  it('Overview with nothing to compare against says nothing about a trend; no sales, no margin percentage', () => {
    const t = buildReportText({ ...base, view: 'Overview', engine: { trends: { revenue: null } }, kpis: { ...kpis, productRevenue: 0, grossMargin: 0 } }).text;
    expect(t).not.toContain('trend');
    expect(t).toContain('Gross margin: Rs. 0\n');
  });

  it('Insights: profit and loss, key figures, and what is worth knowing', () => {
    const t = text({ view: 'Insights' });
    ['Gross sales: Rs. 1,778,000', 'Sales returns: - Rs. 12,000', 'Net sales: Rs. 1,766,000', '*Net profit: Rs. 484,400 (27.4%)*', 'Recovery this period: 96.4%',
      'Recovered of all billing: 81.2%', 'Average days to pay: 23', 'Customers: 35 (4 new, 31 repeat)', 'Top product: FMD Russia 25 Dose, Rs. 91,000 gross profit',
      'Top customer: IHS CATTLE - ILMA BAAJI, Rs. 240,000 sales', '2 customers overdue more than 90 days'].forEach(f => expect(t).toContain(f));
  });

  it('the list tabs carry their rows and totals', () => {
    expect(text({ view: 'Receivables', ...VIEWS.Receivables })).toContain('1. *Ghousia Farms*: Rs. 118,500, oldest 182 days\n2. *Al Shaheer*: Rs. 6,500\n\n*Total outstanding: Rs. 125,000*');
    expect(text({ view: 'Expenses', expenseReport })).toContain('*Spent: Rs. 54,000* in 3 entries\nChange: +12.5% (was Rs. 48,000)\n\n*By category*\nRent: Rs. 40,000 (+0%)\nFuel: Rs. 14,000');
    expect(text({ view: 'Returns', returns })).toContain('*Returned: Rs. 12,000* in 2 credit notes\nReturn rate: 0.7% of Rs. 1,778,000 gross sales\n1 with no reason recorded');
    expect(text({ view: 'Returns', returns })).toContain('1. Ademax 100ml: 1 unit, Rs. 3,000');
    expect(text({ view: 'Collections', collections })).toContain('*Received: Rs. 1,700,000* in 41 collections\nAt billing: Rs. 300,000\nReceipts: Rs. 1,400,000\nRound-off discount given: Rs. 250');
    expect(text({ view: 'Item Sales', ...VIEWS['Item Sales'] })).toContain('1. 28-Nov-26, INV-9036, IHS CATTLE\n   FMD Russia 25 Dose: 2 x Rs. 9,800 = Rs. 19,600\n\n*Total: 2 units, Rs. 19,600*');
    const prod = text({ view: 'By Product', ...VIEWS['By Product'] });
    expect(prod).toContain('1. *FMD Russia 25 Dose* (ARRIAH)\n   Qty 40, Sales Rs. 392,000, Profit Rs. 91,000 (23.2%)');
    expect(prod).toContain('2. *Ademax 100ml*\n   Qty 12, Sales Rs. 0, Profit Rs. 0\n\n*Total sales: Rs. 392,000*\n*Total profit: Rs. 91,000*');
    expect(text({ view: 'By Client', ...VIEWS['By Client'] })).toContain('   Orders 6, Sales Rs. 240,000, Profit Rs. 51,000 (21.3%)');
  });

  it('an empty tab is refused with what to tell the person, not sent as an empty message', () => {
    expect(buildReportText({ ...base, view: 'By Product', rows: [] })).toEqual({ error: 'Nothing to export on this tab yet' });
    expect(buildReportText({ ...base, view: 'Receivables' })).toEqual({ error: 'Nothing to export on this tab yet' });
    expect(buildReportText({ ...base, view: 'Item Sales', rows: [] })).toEqual({ error: 'Search a product or customer first' });
  });

  it('with no business name to show, the message opens with what it is', () => {
    expect(text({ view: 'Overview', heading: '' }).split('\n')[0]).toBe('*Analytics: Overview*');
  });
});
