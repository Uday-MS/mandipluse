import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useApp } from '../context/AppContext';
import { ChartCard, LoadingGrid, PageHeader, StateBanner } from '../components/ui/Common';
import { formatINR, formatNumber } from '../utils/format';

type ChartMode = 'line-ma' | 'band' | 'volatility' | 'yoy' | 'boxplot';

interface TrendsResponse {
  series: Array<{
    period: string;
    avgModal: number;
    minPrice: number;
    maxPrice: number;
    volatility: number;
    records: number;
    ma3: number;
    ma7: number;
    rollingStd: number;
  }>;
  yoy: Array<{ year: number; month: number; avgModal: number }>;
  boxplotStats: Array<{
    groupName: string;
    records: number;
    min: number;
    q1: number;
    median: number;
    q3: number;
    max: number;
    mean: number;
  }>;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const YOY_COLORS = ['#95D5B2', '#52B788', '#2D6A4F', '#1B4332', '#D97706', '#9A3412'];

export const PriceTrendsPage: React.FC = () => {
  const { filters, filterOptions } = useApp();
  const [commodity, setCommodity] = useState(filters.commodity !== 'All' ? filters.commodity : 'Tomato');
  const [state, setState] = useState(filters.state);
  const [interval, setInterval] = useState<'daily' | 'weekly' | 'monthly' | 'yearly'>('monthly');
  const [chartMode, setChartMode] = useState<ChartMode>('line-ma');
  const [startDate, setStartDate] = useState('2022-01-01');
  const [endDate, setEndDate] = useState('2026-04-21');
  const [data, setData] = useState<TrendsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        commodity,
        state,
        market: filters.market,
        interval,
        startDate,
        endDate,
      });
      const resp = await fetch(`/api/price-trends?${qs.toString()}`);
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to compute price trends');
      setData(json);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [commodity, state, filters.market, interval, startDate, endDate]);

  useEffect(() => {
    load();
  }, [load]);

  const yoyPivoted = useMemo(() => {
    if (!data?.yoy?.length) return { rows: [], years: [] as number[] };
    const years = Array.from(new Set(data.yoy.map((r) => r.year))).sort();
    const rows = MONTHS.map((mName, idx) => {
      const row: Record<string, string | number> = { month: mName };
      for (const yr of years) {
        const hit = data.yoy.find((r) => r.year === yr && r.month === idx + 1);
        if (hit) row[String(yr)] = hit.avgModal;
      }
      return row;
    });
    return { rows, years };
  }, [data]);

  return (
    <div className="space-y-6">
      <PageHeader
        section="Market Intelligence"
        title="Price Trends & Visualization Lab"
        description="Interactive time-series and distribution workbench supporting daily/weekly/monthly aggregation, moving averages, rolling volatility, year-over-year overlays, and state quantile boxplots."
      />

      {/* Interactive Visualization Selector */}
      <div className="grid grid-cols-1 gap-3 rounded-lg border border-[var(--mp-border)] bg-[var(--mp-surface)] p-4 sm:grid-cols-2 lg:grid-cols-6">
        <div>
          <label htmlFor="pt-chart" className="block text-[11px] font-medium text-[var(--mp-text-muted)]">Chart Type</label>
          <select
            id="pt-chart"
            value={chartMode}
            onChange={(e) => setChartMode(e.target.value as ChartMode)}
            className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2.5 py-1.5 text-xs"
          >
            <option value="line-ma">Line + Moving Averages (MA3/MA7)</option>
            <option value="band">Min–Modal–Max Corridor</option>
            <option value="volatility">Rolling Volatility &amp; Dispersion</option>
            <option value="yoy">Year-over-Year Comparison</option>
            <option value="boxplot">State Quartile Boxplot Summary</option>
          </select>
        </div>

        <div>
          <label htmlFor="pt-comm" className="block text-[11px] font-medium text-[var(--mp-text-muted)]">Commodity</label>
          <select
            id="pt-comm"
            value={commodity}
            onChange={(e) => setCommodity(e.target.value)}
            className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2.5 py-1.5 text-xs"
          >
            {(filterOptions.commodities.length ? filterOptions.commodities : [{ commodity: 'Tomato' }, { commodity: 'Onion' }, { commodity: 'Wheat' }]).map((c) => (
              <option key={c.commodity} value={c.commodity}>{c.commodity}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="pt-state" className="block text-[11px] font-medium text-[var(--mp-text-muted)]">State</label>
          <select
            id="pt-state"
            value={state}
            onChange={(e) => setState(e.target.value)}
            className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2.5 py-1.5 text-xs"
          >
            <option value="All">All India</option>
            {filterOptions.states.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="pt-interval" className="block text-[11px] font-medium text-[var(--mp-text-muted)]">Interval</label>
          <select
            id="pt-interval"
            value={interval}
            onChange={(e) => setInterval(e.target.value as typeof interval)}
            className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2.5 py-1.5 text-xs"
          >
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
            <option value="yearly">Yearly</option>
          </select>
        </div>

        <div>
          <label htmlFor="pt-start" className="block text-[11px] font-medium text-[var(--mp-text-muted)]">From</label>
          <input
            id="pt-start"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2.5 py-1.5 text-xs font-mono"
          />
        </div>

        <div>
          <label htmlFor="pt-end" className="block text-[11px] font-medium text-[var(--mp-text-muted)]">To</label>
          <input
            id="pt-end"
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2.5 py-1.5 text-xs font-mono"
          />
        </div>
      </div>

      {loading && <LoadingGrid rows={2} />}
      {error && <StateBanner type="error" title="Price trend query failed" message={error} onRetry={load} />}

      {!loading && !error && data && data.series.length === 0 && (
        <StateBanner
          type="empty"
          title="Insufficient observations"
          message={`No cleaned observations found for ${commodity} (${state}) between ${startDate} and ${endDate}.`}
        />
      )}

      {!loading && !error && data && data.series.length > 0 && (
        <>
          {chartMode === 'line-ma' && (
            <ChartCard
              title={`${commodity} — ${interval.toUpperCase()} Price & Moving Averages`}
              subtitle="Observed modal price overlaid with 3-period and 7-period moving averages (₹/qtl)"
              exportName="vizlab_line_ma"
            >
              <div className="h-96 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.series} margin={{ top: 10, right: 16, left: 6, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis dataKey="period" tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} minTickGap={24} />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val, name) => [formatINR(Number(val)), String(name ?? '')]}
                    />
                    <Line type="monotone" dataKey="avgModal" name="Avg Modal" stroke="#1B4332" strokeWidth={2} dot={false} />
                    <Line type="monotone" dataKey="ma3" name="MA(3)" stroke="#52B788" strokeWidth={1.6} dot={false} />
                    <Line type="monotone" dataKey="ma7" name="MA(7)" stroke="#D97706" strokeWidth={1.8} strokeDasharray="4 4" dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          )}

          {chartMode === 'band' && (
            <ChartCard
              title={`${commodity} — Observed Min / Modal / Max Price Range`}
              subtitle="Full observed price envelope across mandis in the selected interval"
              exportName="vizlab_price_band"
            >
              <div className="h-96 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={data.series} margin={{ top: 10, right: 16, left: 6, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis dataKey="period" tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} minTickGap={24} />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val, name) => [formatINR(Number(val)), String(name ?? '')]}
                    />
                    <Area type="monotone" dataKey="maxPrice" name="Max Observed" stroke="#D97706" fill="#D97706" fillOpacity={0.12} />
                    <Line type="monotone" dataKey="avgModal" name="Avg Modal" stroke="#1B4332" strokeWidth={2.2} dot={false} />
                    <Line type="monotone" dataKey="minPrice" name="Min Observed" stroke="#40916C" strokeWidth={1.5} dot={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          )}

          {chartMode === 'volatility' && (
            <ChartCard
              title={`${commodity} — Rolling Volatility & Dispersion`}
              subtitle="7-period rolling standard deviation vs within-period standard deviation (₹/qtl)"
              exportName="vizlab_volatility"
            >
              <div className="h-96 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.series} margin={{ top: 10, right: 16, left: 6, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis dataKey="period" tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} minTickGap={24} />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val, name) => [formatINR(Number(val)), String(name ?? '')]}
                    />
                    <Area type="monotone" dataKey="rollingStd" name="7-Period Rolling StdDev" stroke="#B45309" fill="#F59E0B" fillOpacity={0.22} />
                    <Line type="monotone" dataKey="volatility" name="Cross-Market StdDev" stroke="#1B4332" strokeWidth={1.8} dot={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          )}

          {chartMode === 'yoy' && (
            <ChartCard
              title={`${commodity} — Year-over-Year Monthly Overlay`}
              subtitle="Compare monthly modal price curves across years"
              exportName="vizlab_yoy"
            >
              <div className="h-96 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={yoyPivoted.rows} margin={{ top: 10, right: 16, left: 6, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val, name) => [formatINR(Number(val)), String(name ?? '')]}
                    />
                    {yoyPivoted.years.map((yr, idx) => (
                      <Line
                        key={yr}
                        type="monotone"
                        dataKey={String(yr)}
                        name={String(yr)}
                        stroke={YOY_COLORS[idx % YOY_COLORS.length]}
                        strokeWidth={2}
                        connectNulls
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          )}

          {chartMode === 'boxplot' && (
            <ChartCard
              title={`${commodity} — State Percentile & Quartile Distribution`}
              subtitle="Q1 (25th), Median (50th), and Q3 (75th) modal price quartiles across major states"
              exportName="vizlab_boxplot"
            >
              <div className="h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.boxplotStats} margin={{ top: 10, right: 16, left: 6, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis dataKey="groupName" tick={{ fontSize: 11, fill: 'var(--mp-text)' }} />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val, name) => [formatINR(Number(val)), String(name ?? '')]}
                    />
                    <Bar dataKey="q1" name="25th Percentile (Q1)" fill="#95D5B2" />
                    <Bar dataKey="median" name="Median (Q2)" fill="#2D6A4F" />
                    <Bar dataKey="q3" name="75th Percentile (Q3)" fill="#1B4332" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--mp-border)] text-[var(--mp-text-muted)]">
                      <th className="py-1.5 pr-3">State</th>
                      <th className="py-1.5 pr-3 text-right">Obs.</th>
                      <th className="py-1.5 pr-3 text-right">Min</th>
                      <th className="py-1.5 pr-3 text-right">Q1</th>
                      <th className="py-1.5 pr-3 text-right">Median</th>
                      <th className="py-1.5 pr-3 text-right">Q3</th>
                      <th className="py-1.5 text-right">Max</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.boxplotStats.map((b) => (
                      <tr key={b.groupName} className="border-b border-[var(--mp-border)]/50">
                        <td className="py-1.5 pr-3 font-medium">{b.groupName}</td>
                        <td className="py-1.5 pr-3 text-right font-mono tabular-nums">{formatNumber(b.records)}</td>
                        <td className="py-1.5 pr-3 text-right font-mono tabular-nums">{formatINR(b.min)}</td>
                        <td className="py-1.5 pr-3 text-right font-mono tabular-nums">{formatINR(b.q1)}</td>
                        <td className="py-1.5 pr-3 text-right font-mono font-semibold tabular-nums">{formatINR(b.median)}</td>
                        <td className="py-1.5 pr-3 text-right font-mono tabular-nums">{formatINR(b.q3)}</td>
                        <td className="py-1.5 text-right font-mono tabular-nums">{formatINR(b.max)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </ChartCard>
          )}
        </>
      )}
    </div>
  );
};
