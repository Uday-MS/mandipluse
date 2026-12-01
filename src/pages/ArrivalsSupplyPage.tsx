import React, { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useApp } from '../context/AppContext';
import type { ArrivalsResponse } from '../types/mandipulse';
import { ChartCard, LoadingGrid, MetricTile, PageHeader, StateBanner } from '../components/ui/Common';
import { downloadCSV, formatCompactCount, formatINR, formatNumber } from '../utils/format';

export const ArrivalsSupplyPage: React.FC = () => {
  const { filters } = useApp();
  const [commodity, setCommodity] = useState(
    filters.commodity !== 'All' ? filters.commodity.split('(')[0].trim() : 'Onion'
  );
  const [state, setState] = useState(filters.state);
  const [data, setData] = useState<ArrivalsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ commodity, state });
      const resp = await fetch(`/api/arrivals?${qs.toString()}`);
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Arrivals query failed');
      setData(json);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [commodity, state]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-6">
      <PageHeader
        section="Supply, Policy & Network"
        title="Arrivals & Supply Analytics"
        description="Authentic AGMARKNET state-monthly commodity arrival quantities (Metric Tonnes) paired with arrival-weighted modal prices (2019–2026). Never inferred from price-only records."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Arrivals Commodity"
              value={commodity}
              onChange={(e) => setCommodity(e.target.value)}
              className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-3 py-1.5 text-xs"
            >
              {(data?.commodities?.length ? data.commodities : ['Onion', 'Potato', 'Tomato', 'Wheat', 'Soyabean', 'Maize']).map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <select
              aria-label="Arrivals State"
              value={state}
              onChange={(e) => setState(e.target.value)}
              className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-3 py-1.5 text-xs"
            >
              <option value="All">All States</option>
              {(data?.states ?? []).map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            {data?.available && (
              <button
                type="button"
                onClick={() => downloadCSV(`arrivals_${commodity}_${state}.csv`, data.monthlyTrends as unknown as Record<string, unknown>[])}
                className="rounded-md bg-[var(--mp-accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--mp-accent-hover)] cursor-pointer whitespace-nowrap"
              >
                Export CSV
              </button>
            )}
          </div>
        }
      />

      {loading && <LoadingGrid rows={2} />}
      {error && <StateBanner type="error" title="Arrivals query failed" message={error} onRetry={load} />}

      {!loading && !error && data && !data.available && (
        <StateBanner
          type="empty"
          title="Arrivals data unavailable for selection"
          message={data.unavailableReason || 'No arrivals dataset entries match this filter.'}
        />
      )}

      {!loading && !error && data && data.available && (
        <>
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
            <MetricTile
              label="Total Observed Arrivals"
              value={`${formatCompactCount(data.summary.totalArrivalsTonnes)} MT`}
              detail={`${formatNumber(data.summary.totalArrivalsTonnes, 0)} Metric Tonnes`}
            />
            <MetricTile label="Weighted Modal Price" value={formatINR(data.summary.avgModalPrice)} detail="Arrival-weighted ₹/qtl" tone="positive" />
            <MetricTile
              label="Price–Supply Correlation (r)"
              value={data.summary.correlation !== null ? data.summary.correlation.toFixed(3) : '—'}
              detail="Pearson r (Tonnes vs ₹/qtl)"
            />
            <MetricTile label="Months Covered" value={formatNumber(data.summary.monthsCovered)} detail={data.sourceName} />
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <ChartCard
              title={`Monthly Arrivals vs Weighted Price — ${commodity}`}
              subtitle="Bars = Metric Tonnes arrived; Line = Arrival-weighted modal price (₹/qtl)"
              exportName="arrivals_vs_price"
            >
              <div className="h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={data.monthlyTrends} margin={{ top: 10, right: 16, left: 4, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis dataKey="period" tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} minTickGap={18} />
                    <YAxis yAxisId="left" tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => formatCompactCount(v)} />
                    <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val, name) => [
                        String(name ?? '').includes('Price') ? formatINR(Number(val)) : `${formatNumber(Number(val), 1)} MT`,
                        String(name ?? ''),
                      ]}
                    />
                    <Bar yAxisId="left" dataKey="arrivalsTonnes" name="Arrivals (MT)" fill="#74C69D" radius={[2, 2, 0, 0]} />
                    <Line yAxisId="right" type="monotone" dataKey="weightedModalPrice" name="Weighted Price" stroke="#1B4332" strokeWidth={2} dot={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard
              title="Arrivals vs Price Dispersion"
              subtitle="State-month observations testing inverse supply-price elasticity"
              exportName="arrivals_scatter"
            >
              <div className="h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 10, right: 16, left: 4, bottom: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis type="number" dataKey="arrivalsTonnes" name="Arrivals (MT)" tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => formatCompactCount(v)} />
                    <YAxis type="number" dataKey="modalPrice" name="Modal Price" tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val, name) => [
                        name === 'Modal Price' ? formatINR(Number(val)) : `${formatNumber(Number(val), 1)} MT`,
                        String(name ?? ''),
                      ]}
                    />
                    <Scatter data={data.scatterPoints} fill="#2D6A4F" fillOpacity={0.65} />
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          </div>

          <ChartCard title={`State-Wise Supply Share — ${commodity}`} subtitle="Top producing/trading states by recorded arrival tonnage" exportName="arrivals_state_share">
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.stateArrivals.slice(0, 12)} layout="vertical" margin={{ top: 4, right: 20, left: 20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                  <XAxis type="number" tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => formatCompactCount(v)} />
                  <YAxis type="category" dataKey="state" width={120} tick={{ fontSize: 11, fill: 'var(--mp-text)' }} />
                  <Tooltip
                    contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                    formatter={(val) => [`${formatNumber(Number(val), 0)} MT`, 'Arrivals']}
                  />
                  <Bar dataKey="arrivalsTonnes" fill="#1B4332" radius={[0, 3, 3, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>
        </>
      )}
    </div>
  );
};
