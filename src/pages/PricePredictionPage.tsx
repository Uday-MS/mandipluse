import React, { useCallback, useEffect, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Bookmark } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import type { ForecastResponse } from '../types/mandipulse';
import { ChartCard, LoadingGrid, MetricTile, PageHeader, StateBanner } from '../components/ui/Common';
import { formatINR, formatNumber, formatPercent } from '../utils/format';

export const PricePredictionPage: React.FC = () => {
  const { filters, filterOptions } = useApp();
  const { saveAnalysisRun } = useAuth();
  const [commodity, setCommodity] = useState(filters.commodity !== 'All' ? filters.commodity : 'Tomato');
  const [state, setState] = useState(filters.state);
  const [horizon, setHorizon] = useState(6);
  const [data, setData] = useState<ForecastResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/models/predict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commodity, state, market: 'All', horizon }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Forecast failed');
      setData(json);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [commodity, state, horizon]);

  useEffect(() => {
    load();
  }, [load]);

  const bestModel = data?.metrics?.find((m) => m.isBest) ?? data?.metrics?.[0];

  return (
    <div className="space-y-6">
      <PageHeader
        section="Analytical & ML Labs"
        title="Price Prediction & Time-Series Forecasting"
        description="Chronological 80/20 holdout forecasting using strictly causal lag features (t-1, t-2, t-3, t-6, rolling-3 mean, and cyclical month encoding). Never leaks future observations."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Forecast Commodity"
              value={commodity}
              onChange={(e) => setCommodity(e.target.value)}
              className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-2.5 py-1.5 text-xs"
            >
              {(filterOptions.commodities.length ? filterOptions.commodities : [{ commodity: 'Tomato' }, { commodity: 'Onion' }, { commodity: 'Wheat' }]).map((c) => (
                <option key={c.commodity} value={c.commodity}>{c.commodity}</option>
              ))}
            </select>
            <select
              aria-label="Forecast State"
              value={state}
              onChange={(e) => setState(e.target.value)}
              className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-2.5 py-1.5 text-xs"
            >
              <option value="All">All India</option>
              {filterOptions.states.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <select
              aria-label="Forecast Horizon"
              value={horizon}
              onChange={(e) => setHorizon(Number(e.target.value))}
              className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-2.5 py-1.5 text-xs"
            >
              <option value={3}>3-Month Horizon</option>
              <option value={6}>6-Month Horizon</option>
              <option value={12}>12-Month Horizon</option>
            </select>
            {data && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await saveAnalysisRun('Price Forecast', {
                      commodity,
                      state,
                      horizon,
                      bestModel: bestModel?.model ?? null,
                      rmse: bestModel?.rmse ?? null,
                    });
                    setSavedNotice(true);
                    setTimeout(() => setSavedNotice(false), 2500);
                  } catch {
                    // handled via auth modal
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-3 py-1.5 text-xs font-medium text-[var(--mp-text)] hover:bg-[var(--mp-surface-alt)] cursor-pointer whitespace-nowrap"
              >
                <Bookmark className="h-3.5 w-3.5" />
                <span>{savedNotice ? 'Saved Run' : 'Save Run'}</span>
              </button>
            )}
          </div>
        }
      />

      {loading && <LoadingGrid rows={2} />}
      {error && <StateBanner type="error" title="Forecast execution failed" message={error} onRetry={load} />}

      {!loading && !error && data && data.series.length === 0 && (
        <StateBanner type="empty" title="Insufficient history" message={data.limitations[0] || 'Insufficient data for chronological forecasting.'} />
      )}

      {!loading && !error && data && data.series.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
            <MetricTile label="Best Test-Set Model" value={bestModel?.model.split('(')[0].trim() ?? '—'} detail={`Split at ${data.splitDate}`} tone="positive" />
            <MetricTile label="Test RMSE" value={formatINR(bestModel?.rmse)} detail={`MAE: ${formatINR(bestModel?.mae)}`} />
            <MetricTile label="Test R²" value={bestModel?.r2 !== null && bestModel?.r2 !== undefined ? bestModel.r2.toFixed(3) : '—'} detail={`MAPE: ${formatPercent(bestModel?.mape)}`} />
            <MetricTile label="Chronological Split" value={`${data.trainCount} / ${data.testCount}`} detail="Train / Holdout months" />
          </div>

          <ChartCard
            title={`${commodity} (${state}) — Out-of-Sample Fit & ${horizon}-Month Forecast`}
            subtitle="Vertical dashed line marks chronological train/test cutoff. Shaded region reflects expanding ~80% empirical uncertainty."
            exportName="price_prediction_forecast"
          >
            <div className="h-96 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={data.series} margin={{ top: 10, right: 16, left: 6, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} minTickGap={16} />
                  <YAxis tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                  <Tooltip
                    contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                    formatter={(val, name) => [formatINR(Number(val)), String(name ?? '')]}
                  />
                  {data.splitDate && <ReferenceLine x={data.splitDate} stroke="#D97706" strokeDasharray="4 4" />}
                  <Area type="monotone" dataKey="upperBound" name="80% Upper Bound" stroke="none" fill="#74C69D" fillOpacity={0.22} />
                  <Area type="monotone" dataKey="lowerBound" name="80% Lower Bound" stroke="none" fill="var(--mp-surface)" fillOpacity={1} />
                  <Line type="monotone" dataKey="actual" name="Actual Modal" stroke="#1B4332" strokeWidth={2.4} dot={false} />
                  <Line type="monotone" dataKey="gradientBoosting" name="Gradient Boosting" stroke="#D97706" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="randomForest" name="Random Forest" stroke="#0284C7" strokeWidth={1.6} strokeDasharray="3 3" dot={false} />
                  <Line type="monotone" dataKey="linearRegression" name="Linear Regression" stroke="#7C3AED" strokeWidth={1.4} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <ChartCard title="Chronological Holdout Model Comparison" subtitle="Evaluated strictly on unseen future test months against Naive t-1 persistence baseline">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--mp-border)] text-[var(--mp-text-muted)]">
                      <th className="py-2 pr-3">Model</th>
                      <th className="py-2 pr-3 text-right">MAE (₹/qtl)</th>
                      <th className="py-2 pr-3 text-right">RMSE (₹/qtl)</th>
                      <th className="py-2 pr-3 text-right">R²</th>
                      <th className="py-2 text-right">MAPE</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.metrics.map((m) => (
                      <tr key={m.model} className="border-b border-[var(--mp-border)]/50">
                        <td className={`py-2 pr-3 font-medium ${m.isBest ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : ''}`}>
                          {m.model} {m.isBest ? '(Lowest RMSE)' : ''}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatINR(m.mae)}</td>
                        <td className="py-2 pr-3 text-right font-mono font-semibold tabular-nums">{formatINR(m.rmse)}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">{m.r2 !== null ? m.r2.toFixed(4) : '—'}</td>
                        <td className="py-2 text-right font-mono tabular-nums">{formatPercent(m.mape)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </ChartCard>

            <ChartCard title="Forecast Limitations & Validation Integrity" subtitle="Transparent caveats for responsible agricultural decision-making">
              <ul className="space-y-2.5 text-xs text-[var(--mp-text-muted)] leading-relaxed">
                {data.limitations.map((lim, i) => (
                  <li key={i} className="border-b border-[var(--mp-border)]/50 pb-2 last:border-0">
                    {i + 1}. {lim}
                  </li>
                ))}
                <li className="font-mono text-[11px]">
                  Total monthly observations used: {formatNumber(data.observationsUsed)}
                </li>
              </ul>
            </ChartCard>
          </div>
        </>
      )}
    </div>
  );
};
