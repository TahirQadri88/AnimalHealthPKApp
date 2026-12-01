// The Analytics screens as a WhatsApp message.
//
// It was built inline in AnalyticsView with an emoji in front of every heading, rules of box-drawing
// characters, pipes and the app's name. On WhatsApp for Windows every emoji arrived as "?" (the owner
// sent one: "? AnimalHealth.PK ... ? Sales & Profitability"). It is now plain WhatsApp text, laid out
// like the other messages the app sends: who it is from, what it is, the period, then one figure per
// line under bold headings, with the figure that matters in bold. No emoji, no rules, no pipes.
//
// Pure, so it is tested: SSR renders the Share button but cannot press it (CLAUDE.md, "An export that
// a view cannot reach").

const num = (v) => Number(v) || 0;
const rs = (v) => `Rs. ${num(v).toLocaleString('en-US')}`;
const pct = (part, whole) => (num(whole) > 0 ? `${((num(part) / num(whole)) * 100).toFixed(1)}%` : '');
const signed = (v) => `${num(v) >= 0 ? '+' : ''}${v}%`;
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// Anything a figure is compared against is named in plain letters ("vs 2-31 Oct").
const plain = (s) => String(s ?? '').replace(/[–—]/g, '-').trim();

/**
 * @param {object} c view, heading (business or app name), period, kpis, engine (the report engine),
 *   rows (the tab's export rows), expenseReport, returns, collections, recoveryPeriod, vsLabel
 * @returns {{text: string}|{error: string}} error is what to tell the person when there is nothing to send
 */
export const buildReportText = (c) => {
  const { view, kpis = {}, engine = {}, rows = [] } = c;
  const lines = [];
  const add = (...l) => lines.push(...l.filter(x => x !== null && x !== undefined && x !== false));
  const section = (title) => add('', `*${title}*`);
  const trend = engine.trends && engine.trends.revenue !== null && engine.trends.revenue !== undefined
    ? `Sales trend: ${signed(engine.trends.revenue)}${c.vsLabel ? ` ${plain(c.vsLabel)}` : ''}` : null;

  if (c.heading) add(`*${c.heading}*`);
  add(`*Analytics: ${view}*`, `Period: ${plain(c.period)}`);

  if (view === 'Overview') {
    const margin = pct(kpis.grossMargin, kpis.productRevenue);
    section('Sales and profit');
    add(`Product sales: ${rs(kpis.productRevenue)}`, `Cost of goods: ${rs(kpis.totalCOGS)}`, `Gross margin: ${rs(kpis.grossMargin)}${margin ? ` (${margin})` : ''}`);
    section('Delivery');
    add(`Billed: ${rs(kpis.deliveryBilled)}`, `Expense: ${rs(kpis.transportExpense)}`);
    section('Expenses');
    add(`Operational: ${rs(kpis.totalExpenses)}`);
    add('', `*Net profit: ${rs(kpis.netProfit)}*`, `Receivables: ${rs(kpis.totalReceivables)}`, trend);

  } else if (view === 'Insights') {
    const gp = pct(kpis.grossMargin, kpis.productRevenue), net = pct(kpis.netProfit, kpis.productRevenue);
    section('Profit and loss');
    add(`Gross sales: ${rs(num(kpis.productRevenue) + num(kpis.creditNotesTotal))}`);
    if (num(kpis.creditNotesTotal) > 0) add(`Sales returns: - ${rs(kpis.creditNotesTotal)}`);
    add(`Net sales: ${rs(kpis.productRevenue)}`, `Cost of goods: - ${rs(kpis.totalCOGS)}`, `Gross profit: ${rs(kpis.grossMargin)}${gp ? ` (${gp})` : ''}`,
      `Delivery net: ${rs(num(kpis.deliveryBilled) - num(kpis.transportExpense))}`, `Running expenses: - ${rs(kpis.totalExpenses)}`,
      `*Net profit: ${rs(kpis.netProfit)}${net ? ` (${net})` : ''}*`);
    section('Key figures');
    add(`Receivables: ${rs(kpis.totalReceivables)}`);
    if (c.recoveryPeriod !== null && c.recoveryPeriod !== undefined) add(`Recovery this period: ${c.recoveryPeriod}%`);
    add(`Recovered of all billing: ${engine.collectionRate}%`);
    if (engine.avgDaysToPay !== null && engine.avgDaysToPay !== undefined) add(`Average days to pay: ${engine.avgDaysToPay}`);
    add(`Customers: ${num(engine.newCustCount) + num(engine.repeatCustCount)} (${num(engine.newCustCount)} new, ${num(engine.repeatCustCount)} repeat)`);
    const topProduct = Object.entries(engine.byProduct || {}).sort((a, b) => b[1].profit - a[1].profit)[0];
    const topCustomer = Object.values(engine.byCustomer || {}).sort((a, b) => b.productRevenue - a.productRevenue)[0];
    const overdue = (engine.agingBuckets?.days90plus || []).length;
    if (topProduct || topCustomer || trend || overdue) {
      section('Worth knowing');
      if (topProduct) add(`Top product: ${topProduct[0]}, ${rs(topProduct[1].profit)} gross profit`);
      if (topCustomer) add(`Top customer: ${topCustomer.label}, ${rs(topCustomer.productRevenue)} sales`);
      add(trend);
      if (overdue) add(`${count(overdue, 'customer', 'customers')} overdue more than 90 days`);
    }

  } else if (view === 'Receivables') {
    if (!rows.length) return { error: 'Nothing to export on this tab yet' };
    add('');
    rows.forEach((r, i) => {
      const days = r['Oldest Debt (days)'];
      add(`${i + 1}. *${r['Customer Name'] || '?'}*: ${rs(r['Outstanding (Rs)'])}${days !== null && days !== undefined ? `, oldest ${days} days` : ''}`);
    });
    add('', `*Total outstanding: ${rs(rows.reduce((s, r) => s + num(r['Outstanding (Rs)']), 0))}*`);

  } else if (view === 'Expenses') {
    const t = c.expenseReport.totals;
    add('', `*Spent: ${rs(t.amount)}* in ${count(t.count, 'entry', 'entries')}`);
    if (t.changePct !== null) add(`Change: ${signed(t.changePct)} (was ${rs(t.prevAmount)})`);
    section('By category');
    c.expenseReport.byCategory.forEach(x => add(`${x.key}: ${rs(x.amount)}${x.changePct === null ? '' : ` (${signed(x.changePct)})`}`));

  } else if (view === 'Returns') {
    const t = c.returns.totals;
    add('', `*Returned: ${rs(t.value)}* in ${count(t.count, 'credit note', 'credit notes')}`, `Return rate: ${t.ratePct}% of ${rs(t.grossSales)} gross sales`);
    if (t.withoutReason > 0) add(`${t.withoutReason} with no reason recorded`);
    section('By reason');
    c.returns.byReason.forEach(x => add(`${x.key}: ${rs(x.value)} (${x.count})`));
    section('Most returned');
    c.returns.byProduct.slice(0, 10).forEach((p, i) => add(`${i + 1}. ${p.key}: ${count(p.units, 'unit', 'units')}, ${rs(p.value)}`));

  } else if (view === 'Collections') {
    const t = c.collections.totals;
    add('', `*Received: ${rs(t.received)}* in ${count(t.count, 'collection', 'collections')}`, `At billing: ${rs(t.atBilling)}`, `Receipts: ${rs(t.receipts)}`);
    if (t.discount > 0) add(`Round-off discount given: ${rs(t.discount)}`);
    section('By method');
    c.collections.byMethod.forEach(m => add(`${m.key}: ${rs(m.amount)} (${m.count})`));
    section('Top payers');
    c.collections.byCustomer.slice(0, 10).forEach((x, i) => add(`${i + 1}. ${x.name}: ${rs(x.amount)}`));

  } else if (view === 'Item Sales') {
    if (!rows.length) return { error: 'Search a product or customer first' };
    add('');
    rows.slice(0, 40).forEach((r, i) => add(
      `${i + 1}. ${r['Date']}, ${r['Invoice']}, ${r['Customer']}`,
      `   ${r['Product']}: ${r['Qty']} x ${rs(r['Rate (Rs)'])} = ${rs(r['Amount (Rs)'])}`));
    if (rows.length > 40) add(`... and ${rows.length - 40} more lines`);
    add('', `*Total: ${rows.reduce((s, r) => s + num(r['Qty']), 0).toLocaleString('en-US')} units, ${rs(rows.reduce((s, r) => s + num(r['Amount (Rs)']), 0))}*`);

  } else {
    // The breakdown tables: products, brands, clients, staff, cities, areas, types.
    if (!rows.length) return { error: 'Nothing to export on this tab yet' };
    add('');
    rows.forEach((r, i) => {
      const name = r['Product Name'] || r['Brand Name'] || r['Customer Name'] || r['Staff Name'] || r['City'] || r['Area'] || r['Type'] || '?';
      const rev = num(r['Revenue (Rs)']), gp = num(r['Gross Profit (Rs)']), m = pct(gp, rev);
      add(`${i + 1}. *${name}*${r['Brand'] ? ` (${r['Brand']})` : ''}`);
      const parts = [num(r['Qty Sold']) ? `Qty ${num(r['Qty Sold']).toLocaleString('en-US')}` : '', num(r['Orders']) ? `Orders ${r['Orders']}` : '',
        `Sales ${rs(rev)}`, `Profit ${rs(gp)}${m ? ` (${m})` : ''}`].filter(Boolean);
      add(`   ${parts.join(', ')}`);
    });
    add('', `*Total sales: ${rs(rows.reduce((s, r) => s + num(r['Revenue (Rs)']), 0))}*`, `*Total profit: ${rs(rows.reduce((s, r) => s + num(r['Gross Profit (Rs)']), 0))}*`);
  }
  return { text: lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() };
};
