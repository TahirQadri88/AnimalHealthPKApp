// The four figures that answer "how is the business doing": net sales, gross profit, net profit
// and recovery, large on the brand's navy band. Colour appears only as small solid badges.
import { InfoTip } from '../../ui/InfoTip';
import { tone, trendTone, recoveryTone } from './tone';

const rs = (n) => `Rs. ${Math.round(Number(n) || 0).toLocaleString('en-US')}`;

const Badge = ({ kind, children }) => (
  <span data-tone={kind} className={`inline-flex items-center h-6 px-2 rounded-md text-xs font-semibold tabular-nums ${tone(kind).chip}`}>{children}</span>
);
const Trend = ({ pct }) => (pct === null || pct === undefined ? null
  : <Badge kind={trendTone(pct)}><span aria-hidden="true">{Number(pct) >= 0 ? '▲' : '▼'}&nbsp;</span>{Number(pct) >= 0 ? '+' : ''}{pct}%</Badge>);

export const HeadlineBand = ({ kpis, trends, recoveryPeriod, received, vsLabel, compareNote }) => {
  const margin = (v) => (kpis.productRevenue > 0 ? ((v / kpis.productRevenue) * 100).toFixed(1) : '0.0');
  const items = [
    { k: 'netSales', label: 'Net sales', value: rs(kpis.productRevenue), yellow: true, extra: <Trend pct={trends.revenue} /> },
    { k: 'grossProfit', label: 'Gross profit', value: rs(kpis.grossMargin), extra: <><Trend pct={trends.profit} /><span className="text-xs text-white/75">{margin(kpis.grossMargin)}% margin</span></> },
    { k: 'netProfit', label: 'Net profit', value: rs(kpis.netProfit), extra: <span className="text-xs text-white/75">{margin(kpis.netProfit)}% after all costs</span> },
    { k: 'recoveryPeriod', label: 'Recovery', value: recoveryPeriod === null ? '—' : `${recoveryPeriod}%`,
      extra: <>{recoveryPeriod !== null && <Badge kind={recoveryTone(recoveryPeriod)}>{Number(recoveryPeriod) >= 80 ? 'Good' : Number(recoveryPeriod) >= 50 ? 'Watch' : 'Low'}</Badge>}<span className="text-xs text-white/75">{rs(received)} in</span></> },
  ];
  return (
    <section data-headline="1" className="bg-kt-band text-white rounded-2xl p-4 sm:p-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-5">
        {items.map(it => (
          <div key={it.k} className="min-w-0">
            <p className="text-xs font-medium text-white/75 flex items-center gap-1">{it.label} <InfoTip k={it.k} tone="light" /></p>
            <p data-headline-figure={it.k} className={`mt-1 text-2xl sm:text-[28px] leading-tight font-semibold tabular-nums break-words ${it.yellow ? 'text-kt-yellow' : 'text-white'}`}>{it.value}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">{it.extra}</div>
          </div>
        ))}
      </div>
      <p className="mt-4 pt-3 border-t border-white/15 text-xs text-white/75">{vsLabel ? `Changes compared with ${vsLabel.replace(/^vs /, '')}` : compareNote}</p>
    </section>
  );
};
