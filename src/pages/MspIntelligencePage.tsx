import React, { useCallback, useEffect, useState } from 'react';
import {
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
import type { MspComparisonResponse } from '../types/mandipulse';
import { ChartCard, LoadingGrid, MetricTile, PageHeader, StateBanner } from '../components/ui/Common';
import { downloadCSV, formatINR, formatNumber, formatPercent } from '../utils/format';

export const MspIntelligencePage: React.FC = () => {
  const [selectedCrop, setSelectedCrop] = useState('Wheat');
  const [data, setData] = useState<MspComparisonResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch(`/api/msp-comparison?crop=${encodeURIComponent(selectedCrop)}`);
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'MSP comparison failed');
      setData(json);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [selectedCrop]);

  useEffect(() => {
    load();
  }, [load]);

  const crops = data?.supportedCommodities ?? ['Wheat', 'Paddy Common', 'Maize', 'Gram', 'Tur (Arhar)', 'Mustard'];

  return (
    <div className="space-y-6">
      <PageHeader
        section="Supply, Policy & Network"
        title="MSP Intelligence (UPAG / CACP)"
        description="Compare official Government of India Minimum Support Prices (2013–2027) against observed AGMARKNET mandi modal prices across marketing years and states."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="MSP Mandated Crop"
              value={selectedCrop}
              onChange={(e) => setSelectedCrop(e.target.value)}
              className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-3 py-1.5 text-xs font-medium"
            >
              {crops.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            {data && data.stateComparison.length > 0 && (
              <button
                type="button"
                onClick={() => downloadCSV(`msp_state_comparison_${selectedCrop}.csv`, data.stateComparison as unknown as Record<string, unknown>[])}
                className="rounded-md bg-[var(--mp-accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--mp-accent-hover)] cursor-pointer whitespace-nowrap"
              >
                Export CSV
              </button>
            )}
          </div>
        }
      />

      {loading && <LoadingGrid rows={2} />}
      {error && <StateBanner type="error" title="MSP query failed" message={error} onRetry={load} />}

      {!loading && !error && data && data.unavailableReason && (
        <StateBanner type="info" title="MSP comparison unavailable" message={data.unavailableReason} />
      )}

      {!loading && !error && data && !data.unavailableReason && (
        <>
          <StateBanner
            type="info"
            title="Unit & Grade Alignment Methodology"
            message={`${data.unitNote} ${data.methodologyNote}`}
          />

          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5">
            <MetricTile
              label={`Official MSP (${data.summary.latestMarketingYear ?? ''})`}
              value={formatINR(data.summary.latestMsp)}
              detail="Rs/Quintal (FAQ)"
            />
            <MetricTile
              label="Observed Mandi Modal"
              value={formatINR(data.summary.avgMandiModal)}
              detail="All-India weighted avg"
            />
            <MetricTile
              label="Mandi vs MSP Spread"
              value={data.summary.priceDiff !== null ? `${data.summary.priceDiff >= 0 ? '+' : ''}${formatINR(data.summary.priceDiff)}` : '—'}
              detail={formatPercent(data.summary.pctDiff, true)}
              tone={(data.summary.priceDiff ?? 0) >= 0 ? 'positive' : 'danger'}
            />
            <MetricTile
              label="States Above MSP"
              value={formatPercent(data.summary.aboveMspPct)}
              detail={`${data.summary.totalCompared - data.summary.belowMspCount} of ${data.summary.totalCompared} states`}
            />
            <MetricTile
              label="States Below MSP"
              value={formatNumber(data.summary.belowMspCount)}
              detail="Avg modal < official MSP"
              tone={data.summary.belowMspCount > 0 ? 'warning' : 'positive'}
            />
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <ChartCard
              title={`Year-Wise Official MSP vs Mandi Realization — ${selectedCrop}`}
              subtitle="Marketing year official CACP MSP compared against annual AGMARKNET modal average (₹/qtl)"
              exportName="msp_yearly_comparison"
            >
              <div className="h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={data.yearlyComparison} margin={{ top: 10, right: 16, left: 4, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis dataKey="marketingYear" tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val, name) => [formatINR(Number(val)), String(name ?? '')]}
                    />
                    <Bar dataKey="avgMandiModal" name="Avg Mandi Modal" fill="#74C69D" radius={[3, 3, 0, 0]} />
                    <Line type="monotone" dataKey="msp" name="Official MSP" stroke="#1B4332" strokeWidth={2.5} dot={{ r: 3 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard
              title={`State-Wise Realization vs MSP (${data.summary.latestMarketingYear})`}
              subtitle="Percentage gap above or below applicable MSP across reporting states"
              exportName="msp_state_gap"
            >
              <div className="h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.stateComparison.slice(0, 14)} layout="vertical" margin={{ top: 4, right: 16, left: 20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis type="number" tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `${v}%`} />
                    <YAxis type="category" dataKey="state" width={115} tick={{ fontSize: 10, fill: 'var(--mp-text)' }} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val) => [`${val}%`, 'Diff vs MSP']}
                    />
                    <Bar dataKey="pctDiff" fill="#2D6A4F" radius={[0, 3, 3, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          </div>

          <ChartCard title="State-Level MSP Realization Ledger" subtitle="Detailed state comparison with observation count and ₹/qtl spread">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--mp-border)] text-[var(--mp-text-muted)]">
                    <th className="py-2 pr-3">State</th>
                    <th className="py-2 pr-3 text-right">Official MSP</th>
                    <th className="py-2 pr-3 text-right">Avg Mandi Modal</th>
                    <th className="py-2 pr-3 text-right">Spread (₹/qtl)</th>
                    <th className="py-2 pr-3 text-right">% vs MSP</th>
                    <th className="py-2 text-right">Observations</th>
                  </tr>
                </thead>
                <tbody>
                  {data.stateComparison.map((s) => (
                    <tr key={s.state} className="border-b border-[var(--mp-border)]/50">
                      <td className="py-2 pr-3 font-medium">{s.state}</td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatINR(s.msp)}</td>
                      <td className="py-2 pr-3 text-right font-mono font-semibold tabular-nums">{formatINR(s.avgModal)}</td>
                      <td className={`py-2 pr-3 text-right font-mono tabular-nums ${s.diff >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                        {s.diff >= 0 ? '+' : ''}{formatINR(s.diff)}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatPercent(s.pctDiff, true)}</td>
                      <td className="py-2 text-right font-mono tabular-nums">{formatNumber(s.observations)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ChartCard>
        </>
      )}
    </div>
  );
};
