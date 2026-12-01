import React, { useCallback, useEffect, useState } from 'react';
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
import { FileDown } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { OverviewData } from '../types/mandipulse';
import { ChartCard, LoadingGrid, MetricTile, PageHeader, StateBanner } from '../components/ui/Common';
import { downloadCSV, formatCompactCount, formatINR, formatNumber, formatPercent } from '../utils/format';

export const OverviewPage: React.FC = () => {
  const { filters, updateFilter, filterOptions, setDataFreshness } = useApp();
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        state: filters.state,
        district: filters.district,
        market: filters.market,
        commodity: filters.commodity,
        variety: filters.variety,
        grade: filters.grade,
        startDate: filters.startDate,
        endDate: filters.endDate,
      });
      const resp = await fetch(`/api/overview?${qs.toString()}`);
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to load overview metrics');
      setData(json);
      if (json.kpis?.maxDate) {
        setDataFreshness({
          maxDate: json.kpis.maxDate,
          totalCleaned: json.kpis.totalRecords,
        });
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [filters, setDataFreshness]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-6">
      <PageHeader
        section="Market Intelligence"
        title="National Agricultural Overview"
        description="Real-time analytical telemetry across AGMARKNET wholesale mandis in India (2001–2026), powered by DuckDB column pruning and verified price records."
        actions={
          data && (
            <button
              type="button"
              onClick={() => downloadCSV('mandipulse_recent_observations.csv', data.recentObservations as unknown as Record<string, unknown>[])}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--mp-accent)] px-3.5 py-2 text-xs font-medium text-white hover:bg-[var(--mp-accent-hover)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileDown className="h-3.5 w-3.5" />
              <span>Export Observations CSV</span>
            </button>
          )
        }
      />

      {/* Granular Drilldown Filter Strip */}
      <div className="grid grid-cols-1 gap-3 rounded-lg border border-[var(--mp-border)] bg-[var(--mp-surface)] p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label htmlFor="ov-district" className="block text-[11px] font-medium text-[var(--mp-text-muted)]">
            District {filters.state === 'All' ? '(Select state first)' : ''}
          </label>
          <select
            id="ov-district"
            disabled={filters.state === 'All'}
            value={filters.district}
            onChange={(e) => updateFilter('district', e.target.value)}
            className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2.5 py-1.5 text-xs text-[var(--mp-text)] disabled:opacity-50"
          >
            <option value="All">All Districts</option>
            {filterOptions.districts.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="ov-market" className="block text-[11px] font-medium text-[var(--mp-text-muted)]">
            Mandi / Market {filters.state === 'All' ? '(Select state first)' : ''}
          </label>
          <select
            id="ov-market"
            disabled={filters.state === 'All'}
            value={filters.market}
            onChange={(e) => updateFilter('market', e.target.value)}
            className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2.5 py-1.5 text-xs text-[var(--mp-text)] disabled:opacity-50"
          >
            <option value="All">All Markets</option>
            {filterOptions.markets.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="ov-variety" className="block text-[11px] font-medium text-[var(--mp-text-muted)]">
            Variety {filters.commodity === 'All' ? '(Select commodity first)' : ''}
          </label>
          <select
            id="ov-variety"
            disabled={filters.commodity === 'All'}
            value={filters.variety}
            onChange={(e) => updateFilter('variety', e.target.value)}
            className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2.5 py-1.5 text-xs text-[var(--mp-text)] disabled:opacity-50"
          >
            <option value="All">All Varieties</option>
            {filterOptions.varieties.map((v) => (
              <option key={v} value={v}>{v}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="ov-grade" className="block text-[11px] font-medium text-[var(--mp-text-muted)]">
            Grade {filters.commodity === 'All' ? '(Select commodity first)' : ''}
          </label>
          <select
            id="ov-grade"
            disabled={filters.commodity === 'All'}
            value={filters.grade}
            onChange={(e) => updateFilter('grade', e.target.value)}
            className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2.5 py-1.5 text-xs text-[var(--mp-text)] disabled:opacity-50"
          >
            <option value="All">All Grades</option>
            {filterOptions.grades.map((g) => (
              <option key={g} value={g}>{g}</option>
            ))}
          </select>
        </div>
      </div>

      {loading && <LoadingGrid rows={3} />}
      {error && <StateBanner type="error" title="Overview query failed" message={error} onRetry={load} />}

      {!loading && !error && data && (
        <>
          {/* 10 Real Calculated KPIs */}
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5">
            <MetricTile
              label="Cleaned Price Records"
              value={formatCompactCount(data.kpis.totalRecords)}
              detail={`${formatNumber(data.kpis.totalRecords)} rows`}
            />
            <MetricTile
              label="States & UTs"
              value={formatNumber(data.kpis.statesCount)}
              detail="Canonical AGMARKNET states"
            />
            <MetricTile
              label="Districts Covered"
              value={formatNumber(data.kpis.districtsCount)}
              detail="Distinct reporting districts"
            />
            <MetricTile
              label="Wholesale Mandis"
              value={formatNumber(data.kpis.marketsCount)}
              detail="APMC & sub-market yards"
            />
            <MetricTile
              label="Commodities Tracked"
              value={formatNumber(data.kpis.commoditiesCount)}
              detail="Standardized crops"
            />
            <MetricTile
              label="Date Coverage"
              value={`${data.kpis.minDate.slice(0, 4)}–${data.kpis.maxDate.slice(0, 4)}`}
              detail={`${data.kpis.minDate} to ${data.kpis.maxDate}`}
            />
            <MetricTile
              label="Avg Modal Price"
              value={formatINR(data.kpis.avgModalPrice)}
              detail="Per quintal (₹/qtl)"
              tone="positive"
            />
            <MetricTile
              label="Highest Valid Price"
              value={formatINR(data.kpis.highestObservedPrice)}
              detail="Cleaned upper bound (≤ ₹1.5L)"
            />
            <MetricTile
              label="Lowest Valid Price"
              value={formatINR(data.kpis.lowestObservedPrice)}
              detail="Cleaned lower bound (≥ ₹5)"
            />
            <MetricTile
              label="Quarantined Outliers"
              value={formatCompactCount(data.kpis.anomalyCount || 0)}
              detail="Extreme typos / invalid bounds"
              tone="warning"
            />
          </div>

          {/* Charts 1 & 2: National Price Timeline + Min/Modal/Max Spread */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <ChartCard
              title="1. National Agricultural Price Overview"
              subtitle="Monthly weighted average modal price (₹/qtl) across selected scope"
              exportName="overview_price_timeline"
            >
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.priceTimeline} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis dataKey="period" tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} minTickGap={24} />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val) => [formatINR(Number(val)), 'Avg Modal']}
                    />
                    <Area type="monotone" dataKey="avgModal" stroke="#2D6A4F" fill="#74C69D" fillOpacity={0.28} strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard
              title="2. Commodity Price Spread (Min / Modal / Max)"
              subtitle="Average daily price corridor across monthly periods (₹/qtl)"
              exportName="overview_price_corridor"
            >
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={data.priceTimeline} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis dataKey="period" tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} minTickGap={24} />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val, name) => [formatINR(Number(val)), String(name ?? '')]}
                    />
                    <Line type="monotone" dataKey="avgMax" name="Avg Max" stroke="#D97706" dot={false} strokeWidth={1.5} />
                    <Line type="monotone" dataKey="avgModal" name="Avg Modal" stroke="#1B4332" dot={false} strokeWidth={2.2} />
                    <Line type="monotone" dataKey="avgMin" name="Avg Min" stroke="#52B788" dot={false} strokeWidth={1.5} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          </div>

          {/* Charts 3 & 4: State Comparison + Top Commodities */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <ChartCard
              title="3. State-Wise Price Comparison"
              subtitle="Weighted average modal price across major reporting states"
              exportName="overview_state_comparison"
            >
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.stateComparison.slice(0, 12)} layout="vertical" margin={{ top: 4, right: 16, left: 20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis type="number" tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                    <YAxis type="category" dataKey="state" width={115} tick={{ fontSize: 11, fill: 'var(--mp-text)' }} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val) => [formatINR(Number(val)), 'Avg Modal']}
                    />
                    <Bar dataKey="avgModal" fill="#2D6A4F" radius={[0, 3, 3, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard
              title="4. Top Commodities by Average Modal Price"
              subtitle="High-volume commodities (≥ 50k obs nationally) ranked by modal price"
              exportName="overview_top_commodities"
            >
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.topCommodities.slice(0, 10)} layout="vertical" margin={{ top: 4, right: 16, left: 24, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis type="number" tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                    <YAxis type="category" dataKey="commodity" width={130} tick={{ fontSize: 11, fill: 'var(--mp-text)' }} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val) => [formatINR(Number(val)), 'Avg Modal']}
                    />
                    <Bar dataKey="avgModal" fill="#40916C" radius={[0, 3, 3, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          </div>

          {/* Charts 5, 6, 7: Price Distribution + Seasonal Patterns + Coverage Timeline */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <ChartCard
              title="5. Market Price Distribution"
              subtitle="Record frequency across ₹/qtl modal price bands"
              exportName="overview_price_distribution"
            >
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.priceDistribution} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis dataKey="bucket" tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} />
                    <YAxis tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => formatCompactCount(v)} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val) => [formatNumber(Number(val)), 'Observations']}
                    />
                    <Bar dataKey="count" fill="#52B788" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard
              title="6. Monthly Seasonal Patterns"
              subtitle="Average modal price by calendar month (Jan–Dec)"
              exportName="overview_monthly_seasonality"
            >
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.monthlySeasonality} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} />
                    <YAxis tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val) => [formatINR(Number(val)), 'Seasonal Mean']}
                    />
                    <Area type="monotone" dataKey="avgModal" stroke="#1B4332" fill="#52B788" fillOpacity={0.25} strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard
              title="7. Dataset Coverage Timeline"
              subtitle="Cleaned observations per year (2001–2026)"
              exportName="overview_yearly_coverage"
            >
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.yearlyCoverage} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis dataKey="year" tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} minTickGap={16} />
                    <YAxis tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => formatCompactCount(v)} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val) => [formatNumber(Number(val)), 'Cleaned Rows']}
                    />
                    <Bar dataKey="records" fill="#2D6A4F" radius={[2, 2, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          </div>

          {/* 8. Recent Observed Market Price Movements */}
          <ChartCard
            title="8. Recent Observed Market Price Movements"
            subtitle="Latest verified daily records matching active global filters"
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--mp-border)] text-[var(--mp-text-muted)]">
                    <th className="py-2 pr-3 font-medium">Arrival Date</th>
                    <th className="py-2 pr-3 font-medium">State</th>
                    <th className="py-2 pr-3 font-medium">District</th>
                    <th className="py-2 pr-3 font-medium">Market</th>
                    <th className="py-2 pr-3 font-medium">Commodity</th>
                    <th className="py-2 pr-3 font-medium">Variety</th>
                    <th className="py-2 pr-3 text-right font-medium">Min</th>
                    <th className="py-2 pr-3 text-right font-medium">Modal</th>
                    <th className="py-2 text-right font-medium">Max</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentObservations.slice(0, 15).map((row, idx) => (
                    <tr
                      key={`${row.Market}-${row.Commodity}-${row.Arrival_Date}-${idx}`}
                      className="border-b border-[var(--mp-border)]/50 hover:bg-[var(--mp-surface-alt)]/60"
                    >
                      <td className="py-2 pr-3 font-mono tabular-nums text-[var(--mp-text-muted)]">{row.Arrival_Date}</td>
                      <td className="py-2 pr-3 text-[var(--mp-text)]">{row.State}</td>
                      <td className="py-2 pr-3 text-[var(--mp-text-muted)]">{row.District}</td>
                      <td className="py-2 pr-3 font-medium text-[var(--mp-text)]">{row.Market}</td>
                      <td className="py-2 pr-3 text-[var(--mp-text)]">{row.Commodity}</td>
                      <td className="py-2 pr-3 text-[var(--mp-text-muted)]">{row.Variety}</td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatINR(row.Min_Price)}</td>
                      <td className="py-2 pr-3 text-right font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatINR(row.Modal_Price)}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums">{formatINR(row.Max_Price)}</td>
                    </tr>
                  ))}
                  {data.recentObservations.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-6 text-center text-[var(--mp-text-muted)]">
                        No observations found for the selected filter combination.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--mp-border)] pt-3 text-[11px] text-[var(--mp-text-muted)]">
              <span>
                Source: {data.attribution.primarySource} · License: {data.attribution.license}
              </span>
              <span className="font-mono tabular-nums">
                Raw: {formatNumber(data.attribution.totalRawRecords)} · Cleaned: {formatNumber(data.attribution.totalCleanedRecords)}
                {' '}({formatPercent((data.attribution.totalCleanedRecords / data.attribution.totalRawRecords) * 100)} retained)
              </span>
            </div>
          </ChartCard>
        </>
      )}
    </div>
  );
};
