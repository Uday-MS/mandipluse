import React, { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApp } from '../context/AppContext';
import { ChartCard, IndiaChoroplethMap, LoadingGrid, PageHeader, StateBanner } from '../components/ui/Common';
import { formatCompactCount, formatINR, formatNumber } from '../utils/format';

interface GeoStateRow {
  state: string;
  records: number;
  marketsCount: number;
  districtsCount?: number;
  commoditiesCount?: number;
  avgModal: number;
  minPrice: number;
  maxPrice: number;
  avgVolatility: number;
}

export const GeographicIntelligencePage: React.FC = () => {
  const { filters, updateFilter, filterOptions } = useApp();
  const [commodity, setCommodity] = useState(filters.commodity);
  const [year, setYear] = useState<string>('All');
  const [metric, setMetric] = useState<'avgModal' | 'avgVolatility' | 'marketsCount' | 'records'>('avgModal');
  const [states, setStates] = useState<GeoStateRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ commodity });
      if (year !== 'All') qs.set('year', year);
      const resp = await fetch(`/api/states?${qs.toString()}`);
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to load geographic metrics');
      setStates(json.states || []);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [commodity, year]);

  useEffect(() => {
    load();
  }, [load]);

  const years = Array.from({ length: 26 }, (_, i) => String(2026 - i));

  return (
    <div className="space-y-6">
      <PageHeader
        section="Market Intelligence"
        title="Geographic Intelligence"
        description="State-level spatial price dispersion, regional volatility, and wholesale mandi density across India."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Geo Commodity"
              value={commodity}
              onChange={(e) => setCommodity(e.target.value)}
              className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-2.5 py-1.5 text-xs"
            >
              <option value="All">All Commodities</option>
              {filterOptions.commodities.slice(0, 60).map((c) => (
                <option key={c.commodity} value={c.commodity}>{c.commodity}</option>
              ))}
            </select>
            <select
              aria-label="Geo Year"
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-2.5 py-1.5 text-xs"
            >
              <option value="All">All Years (2001–2026)</option>
              {years.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
            <select
              aria-label="Choropleth Metric"
              value={metric}
              onChange={(e) => setMetric(e.target.value as typeof metric)}
              className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-2.5 py-1.5 text-xs"
            >
              <option value="avgModal">Avg Modal Price (₹/qtl)</option>
              <option value="avgVolatility">Regional Volatility (StdDev)</option>
              <option value="marketsCount">Active Mandis Count</option>
              <option value="records">Observation Volume</option>
            </select>
          </div>
        }
      />

      {loading && <LoadingGrid rows={2} />}
      {error && <StateBanner type="error" title="Geographic query failed" message={error} onRetry={load} />}

      {!loading && !error && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <ChartCard
            title="India State Choropleth Map"
            subtitle={`Visualizing ${metric} for ${commodity === 'All' ? 'all commodities' : commodity} (${year === 'All' ? '2001–2026' : year})`}
            exportName="india_choropleth"
            className="lg:col-span-5"
          >
            <IndiaChoroplethMap
              stateMetrics={states.map((s) => ({
                state: s.state,
                value: Number(s[metric] ?? 0),
                subtitle: `${formatNumber(s.marketsCount)} mandis · Avg ${formatINR(s.avgModal)}`,
              }))}
              metricLabel={metric}
              selectedState={filters.state}
              onSelectState={(st) => updateFilter('state', st)}
              formatValue={(v) =>
                metric === 'avgModal' || metric === 'avgVolatility'
                  ? formatINR(v)
                  : metric === 'marketsCount'
                    ? formatNumber(v)
                    : formatCompactCount(v)
              }
            />
          </ChartCard>

          <ChartCard
            title="Regional Price & Volatility Variation"
            subtitle="Cross-state comparison ordered by selected indicator"
            exportName="regional_variation"
            className="lg:col-span-7"
          >
            <div className="h-[420px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={[...states].sort((a, b) => Number(b[metric]) - Number(a[metric])).slice(0, 16)}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 20, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                  <XAxis type="number" tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} />
                  <YAxis type="category" dataKey="state" width={120} tick={{ fontSize: 11, fill: 'var(--mp-text)' }} />
                  <Tooltip
                    contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                    formatter={(val) => [
                      metric === 'avgModal' || metric === 'avgVolatility' ? formatINR(Number(val)) : formatNumber(Number(val)),
                      metric,
                    ]}
                  />
                  <Bar dataKey={metric} fill="#1B4332" radius={[0, 3, 3, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>
        </div>
      )}

      {!loading && !error && (
        <ChartCard title="State-Level Coverage Matrix" subtitle="Aggregated price range, market footprint, and sample size by canonical state">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--mp-border)] text-[var(--mp-text-muted)]">
                  <th className="py-2 pr-3">State / UT</th>
                  <th className="py-2 pr-3 text-right">Mandis</th>
                  <th className="py-2 pr-3 text-right">Avg Modal</th>
                  <th className="py-2 pr-3 text-right">Min Observed</th>
                  <th className="py-2 pr-3 text-right">Max Observed</th>
                  <th className="py-2 pr-3 text-right">Avg Volatility</th>
                  <th className="py-2 text-right">Cleaned Observations</th>
                </tr>
              </thead>
              <tbody>
                {states.map((s) => (
                  <tr key={s.state} className="border-b border-[var(--mp-border)]/50">
                    <td className="py-2 pr-3 font-medium">{s.state}</td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatNumber(s.marketsCount)}</td>
                    <td className="py-2 pr-3 text-right font-mono font-semibold tabular-nums">{formatINR(s.avgModal)}</td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatINR(s.minPrice)}</td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatINR(s.maxPrice)}</td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatINR(s.avgVolatility)}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{formatNumber(s.records)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ChartCard>
      )}
    </div>
  );
};
