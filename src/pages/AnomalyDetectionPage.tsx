import React, { useCallback, useEffect, useState } from 'react';
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useApp } from '../context/AppContext';
import type { AnomalyItem } from '../types/mandipulse';
import { ChartCard, LoadingGrid, MetricTile, PageHeader, StateBanner } from '../components/ui/Common';
import { formatINR, formatNumber, formatPercent } from '../utils/format';

interface AnomalyPayload {
  commodity: string;
  state: string;
  iqrBounds?: { q1: number; q3: number; lowerFence: number; upperFence: number };
  anomalies: AnomalyItem[];
  timeline: Array<{
    date: string;
    avgModal: number;
    baseline: number;
    isAnomaly: boolean;
    isolationScore: number;
  }>;
  insufficientNote?: string;
}

export const AnomalyDetectionPage: React.FC = () => {
  const { filters, filterOptions } = useApp();
  const [commodity, setCommodity] = useState(filters.commodity !== 'All' ? filters.commodity : 'Tomato');
  const [state, setState] = useState(filters.state !== 'All' ? filters.state : 'Maharashtra');
  const [data, setData] = useState<AnomalyPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ commodity, state, startDate: '2024-01-01', endDate: '2026-04-21' });
      const resp = await fetch(`/api/anomalies?${qs.toString()}`);
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Anomaly detection failed');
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

  const timelineChartData = (data?.timeline ?? []).map((t) => ({
    ...t,
    anomalyPoint: t.isAnomaly ? t.avgModal : null,
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        section="Analytical & ML Labs"
        title="Anomaly Detection (Isolation Forest & IQR)"
        description="Multi-method price shock detection combining Isolation Forest path-length scoring, Tukey IQR fences, and 14-day rolling Z-score deviation."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Anomaly Commodity"
              value={commodity}
              onChange={(e) => setCommodity(e.target.value)}
              className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-3 py-1.5 text-xs"
            >
              {(filterOptions.commodities.length ? filterOptions.commodities : [{ commodity: 'Tomato' }, { commodity: 'Onion' }, { commodity: 'Potato' }]).map((c) => (
                <option key={c.commodity} value={c.commodity}>{c.commodity}</option>
              ))}
            </select>
            <select
              aria-label="Anomaly State"
              value={state}
              onChange={(e) => setState(e.target.value)}
              className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-3 py-1.5 text-xs"
            >
              <option value="All">All India</option>
              {filterOptions.states.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
        }
      />

      {loading && <LoadingGrid rows={2} />}
      {error && <StateBanner type="error" title="Anomaly detection failed" message={error} onRetry={load} />}

      {!loading && !error && data && data.insufficientNote && (
        <StateBanner type="empty" title="Insufficient time series" message={data.insufficientNote} />
      )}

      {!loading && !error && data && !data.insufficientNote && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricTile label="Flagged Anomalies" value={formatNumber(data.anomalies.length)} detail="Multi-detector consensus" tone="warning" />
            <MetricTile label="Upper IQR Fence" value={formatINR(data.iqrBounds?.upperFence)} detail={`Q3 = ${formatINR(data.iqrBounds?.q3)}`} />
            <MetricTile label="Lower IQR Fence" value={formatINR(data.iqrBounds?.lowerFence)} detail={`Q1 = ${formatINR(data.iqrBounds?.q1)}`} />
            <MetricTile
              label="Peak Deviation"
              value={data.anomalies[0] ? formatPercent(data.anomalies[0].deviationPct, true) : '0%'}
              detail={data.anomalies[0] ? `${data.anomalies[0].date} · ${data.anomalies[0].market}` : 'No extreme shock'}
              tone="danger"
            />
          </div>

          <ChartCard
            title={`Anomaly Detection Timeline — ${commodity} (${state})`}
            subtitle="Observed daily modal price vs 14-day rolling baseline; amber points mark consensus price shocks"
            exportName="anomaly_timeline"
          >
            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={timelineChartData} margin={{ top: 10, right: 16, left: 4, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} minTickGap={28} />
                  <YAxis tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                  <Tooltip
                    contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                    formatter={(val, name) => [formatINR(Number(val)), String(name ?? '')]}
                  />
                  <Line type="monotone" dataKey="baseline" name="14d Rolling Baseline" stroke="#74C69D" strokeDasharray="4 4" dot={false} />
                  <Line type="monotone" dataKey="avgModal" name="Observed Modal" stroke="#1B4332" strokeWidth={1.8} dot={false} />
                  <Scatter dataKey="anomalyPoint" name="Detected Anomaly" fill="#DC2626" />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>

          <ChartCard title="Detected Price Shock Ledger" subtitle="Sorted by absolute percentage deviation from historical rolling baseline">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--mp-border)] text-[var(--mp-text-muted)]">
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Peak Market · State</th>
                    <th className="py-2 pr-3 text-right">Observed</th>
                    <th className="py-2 pr-3 text-right">Baseline</th>
                    <th className="py-2 pr-3 text-right">Deviation</th>
                    <th className="py-2 pr-3 text-right">Iso Score</th>
                    <th className="py-2 pr-3 text-right">Z-Score</th>
                    <th className="py-2">Detection Methods</th>
                  </tr>
                </thead>
                <tbody>
                  {data.anomalies.map((a, idx) => (
                    <tr key={`${a.date}-${idx}`} className="border-b border-[var(--mp-border)]/50">
                      <td className="py-2 pr-3 font-mono tabular-nums">{a.date}</td>
                      <td className="py-2 pr-3 font-medium">{a.market} · {a.state}</td>
                      <td className="py-2 pr-3 text-right font-mono font-semibold tabular-nums">{formatINR(a.observedPrice)}</td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatINR(a.baselinePrice)}</td>
                      <td
                        className={`py-2 pr-3 text-right font-mono font-semibold tabular-nums ${
                          a.direction === 'spike' ? 'text-rose-700 dark:text-rose-400' : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {formatPercent(a.deviationPct, true)}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">{a.isolationScore.toFixed(3)}</td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">{a.zScore}</td>
                      <td className="py-2 text-[var(--mp-text-muted)]">{a.methods.join(' · ')}</td>
                    </tr>
                  ))}
                  {data.anomalies.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-5 text-center text-[var(--mp-text-muted)]">
                        No multi-method price anomalies detected in this window.
                      </td>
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
