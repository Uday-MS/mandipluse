import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Bookmark } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { ChartCard, LoadingGrid, MetricTile, PageHeader, StateBanner } from '../components/ui/Common';
import { formatCompactCount, formatINR, formatNumber, formatPercent } from '../utils/format';

interface CommodityPayload {
  profile: {
    commodity: string;
    totalRecords: number;
    statesCount: number;
    peakMonthlyMarkets: number;
    minMonth: string;
    maxMonth: string;
    historicalMin: number;
    historicalMax: number;
    avgModal: number;
    avgVolatility: number;
    cvPct: number;
  } | null;
  monthlySeries: Array<{ period: string; avgModal: number; avgMin: number; avgMax: number; records: number }>;
  yearlySeries: Array<{ year: number; avgModal: number; minPrice: number; maxPrice: number; records: number }>;
  stateComparison: Array<{ state: string; records: number; avgModal: number; minPrice: number; maxPrice: number; volatility: number }>;
  seasonalPattern: Array<{ month: string; avgModal: number; records: number }>;
  varietyComparison: Array<{ variety: string; records: number; avgModal: number; minPrice: number; maxPrice: number; volatility: number }>;
  distributionBins: Array<{ binStart: number; count: number }>;
  comparisonSeries: Array<{ period: string; compareAvgModal: number }>;
}

export const CommodityIntelligencePage: React.FC = () => {
  const { filters, filterOptions } = useApp();
  const { isCommoditySaved, toggleSavedCommodity } = useAuth();
  const [selectedCommodity, setSelectedCommodity] = useState<string>(
    filters.commodity !== 'All' ? filters.commodity : 'Tomato'
  );
  const [savingBookmark, setSavingBookmark] = useState(false);
  const [compareCommodity, setCompareCommodity] = useState<string>('Onion');
  const [data, setData] = useState<CommodityPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (filters.commodity !== 'All') {
      setSelectedCommodity(filters.commodity);
    }
  }, [filters.commodity]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        commodity: selectedCommodity,
        compareWith: compareCommodity,
        startDate: filters.startDate < '2015-01-01' ? '2018-01-01' : filters.startDate,
        endDate: filters.endDate,
      });
      const resp = await fetch(`/api/commodities?${qs.toString()}`);
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to load commodity profile');
      setData(json);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [selectedCommodity, compareCommodity, filters.startDate, filters.endDate]);

  useEffect(() => {
    load();
  }, [load]);

  const mergedMonthly = useMemo(() => {
    if (!data) return [];
    const compMap = new Map(data.comparisonSeries.map((c) => [c.period, c.compareAvgModal]));
    return data.monthlySeries.map((m) => ({
      ...m,
      compareAvgModal: compMap.get(m.period) ?? null,
    }));
  }, [data]);

  return (
    <div className="space-y-6">
      <PageHeader
        section="Market Intelligence"
        title="Commodity Intelligence"
        description="Deep historical commodity profiling across Indian mandis: min/max/modal pricing, multi-commodity comparison, state spreads, variety differentiation, and volatility."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Primary Commodity"
              value={selectedCommodity}
              onChange={(e) => setSelectedCommodity(e.target.value)}
              className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-3 py-1.5 text-xs font-medium text-[var(--mp-text)]"
            >
              {(filterOptions.commodities.length ? filterOptions.commodities : [{ commodity: 'Tomato' }, { commodity: 'Onion' }, { commodity: 'Potato' }, { commodity: 'Wheat' }]).map((c) => (
                <option key={c.commodity} value={c.commodity}>{c.commodity}</option>
              ))}
            </select>
            <span className="text-xs text-[var(--mp-text-muted)]">vs</span>
            <select
              aria-label="Compare Commodity"
              value={compareCommodity}
              onChange={(e) => setCompareCommodity(e.target.value)}
              className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-3 py-1.5 text-xs text-[var(--mp-text)]"
            >
              <option value="None">No Comparison</option>
              {filterOptions.commodities.slice(0, 80).map((c) => (
                <option key={c.commodity} value={c.commodity}>{c.commodity}</option>
              ))}
            </select>
            <button
              type="button"
              disabled={savingBookmark}
              onClick={async () => {
                setSavingBookmark(true);
                try {
                  await toggleSavedCommodity(selectedCommodity);
                } finally {
                  setSavingBookmark(false);
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                isCommoditySaved(selectedCommodity)
                  ? 'border-[var(--mp-accent)] bg-[var(--mp-accent)] text-white'
                  : 'border-[var(--mp-border)] bg-[var(--mp-surface)] text-[var(--mp-text)] hover:bg-[var(--mp-surface-alt)]'
              }`}
            >
              <Bookmark className="h-3.5 w-3.5" />
              <span>{isCommoditySaved(selectedCommodity) ? 'Saved' : 'Save Commodity'}</span>
            </button>
          </div>
        }
      />

      {loading && <LoadingGrid rows={3} />}
      {error && <StateBanner type="error" title="Commodity intelligence failed" message={error} onRetry={load} />}

      {!loading && !error && data && !data.profile && (
        <StateBanner
          type="empty"
          title="No records in date window"
          message={`No cleaned observations exist for ${selectedCommodity} in the selected period.`}
        />
      )}

      {!loading && !error && data && data.profile && (
        <>
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-6">
            <MetricTile label="Commodity" value={data.profile.commodity} detail={`${data.profile.minMonth} to ${data.profile.maxMonth}`} />
            <MetricTile label="Avg Modal Price" value={formatINR(data.profile.avgModal)} detail="Weighted ₹/quintal" tone="positive" />
            <MetricTile label="Historical Min" value={formatINR(data.profile.historicalMin)} detail="Lowest cleaned record" />
            <MetricTile label="Historical Max" value={formatINR(data.profile.historicalMax)} detail="Highest cleaned record" />
            <MetricTile label="Volatility (CV%)" value={formatPercent(data.profile.cvPct)} detail={`StdDev: ${formatINR(data.profile.avgVolatility)}`} tone="warning" />
            <MetricTile label="Coverage" value={`${data.profile.statesCount} States`} detail={`${formatCompactCount(data.profile.totalRecords)} obs`} />
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <ChartCard
              title={`${selectedCommodity}${compareCommodity !== 'None' ? ` vs ${compareCommodity}` : ''} Monthly Modal Trend`}
              subtitle="Monthly weighted modal price trajectory (₹/qtl)"
              exportName="commodity_monthly_comparison"
            >
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={mergedMonthly} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis dataKey="period" tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} minTickGap={20} />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val, name) => [formatINR(Number(val)), String(name ?? '')]}
                    />
                    <Line type="monotone" dataKey="avgModal" name={selectedCommodity} stroke="#1B4332" strokeWidth={2.2} dot={false} />
                    {compareCommodity !== 'None' && (
                      <Line type="monotone" dataKey="compareAvgModal" name={compareCommodity} stroke="#D97706" strokeWidth={2} dot={false} />
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard
              title="Yearly Price Trajectory (2001–2026)"
              subtitle="Long-term annual modal average across all Indian mandis"
              exportName="commodity_yearly_trend"
            >
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.yearlySeries} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis dataKey="year" tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val) => [formatINR(Number(val)), 'Yearly Avg Modal']}
                    />
                    <Area type="monotone" dataKey="avgModal" stroke="#2D6A4F" fill="#74C69D" fillOpacity={0.25} strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <ChartCard title="State-Wise Price Comparison" subtitle="Average modal price by state" exportName="commodity_states">
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.stateComparison.slice(0, 10)} layout="vertical" margin={{ top: 4, right: 12, left: 10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis type="number" tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} />
                    <YAxis type="category" dataKey="state" width={100} tick={{ fontSize: 10, fill: 'var(--mp-text)' }} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val) => [formatINR(Number(val)), 'Avg Modal']}
                    />
                    <Bar dataKey="avgModal" fill="#2D6A4F" radius={[0, 3, 3, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard title="Price Distribution (2025–2026)" subtitle="Modal price frequency in ₹500 bins" exportName="commodity_distribution">
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.distributionBins} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis dataKey="binStart" tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                    <YAxis tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => formatCompactCount(v)} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val) => [formatNumber(Number(val)), 'Observations']}
                    />
                    <Bar dataKey="count" fill="#52B788" radius={[2, 2, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard title="Seasonal Behaviour" subtitle="Average modal price by calendar month" exportName="commodity_seasonality">
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.seasonalPattern} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis dataKey="month" tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} />
                    <YAxis tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val) => [formatINR(Number(val)), 'Seasonal Mean']}
                    />
                    <Bar dataKey="avgModal" fill="#40916C" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          </div>

          <ChartCard title={`Variety-Wise Comparison — ${selectedCommodity} (2025–2026)`} subtitle="Observed variety price dispersion and sample depth">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--mp-border)] text-[var(--mp-text-muted)]">
                    <th className="py-2 pr-3 font-medium">Variety</th>
                    <th className="py-2 pr-3 text-right font-medium">Observations</th>
                    <th className="py-2 pr-3 text-right font-medium">Avg Modal</th>
                    <th className="py-2 pr-3 text-right font-medium">Min Observed</th>
                    <th className="py-2 pr-3 text-right font-medium">Max Observed</th>
                    <th className="py-2 text-right font-medium">StdDev</th>
                  </tr>
                </thead>
                <tbody>
                  {data.varietyComparison.map((v) => (
                    <tr key={v.variety} className="border-b border-[var(--mp-border)]/50">
                      <td className="py-2 pr-3 font-medium text-[var(--mp-text)]">{v.variety}</td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatNumber(v.records)}</td>
                      <td className="py-2 pr-3 text-right font-mono font-semibold tabular-nums">{formatINR(v.avgModal)}</td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatINR(v.minPrice)}</td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatINR(v.maxPrice)}</td>
                      <td className="py-2 text-right font-mono tabular-nums">{formatINR(v.volatility)}</td>
                    </tr>
                  ))}
                  {data.varietyComparison.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-4 text-center text-[var(--mp-text-muted)]">No recent variety breakdown available.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </ChartCard>
        </>
      )}
    </div>
  );
};
