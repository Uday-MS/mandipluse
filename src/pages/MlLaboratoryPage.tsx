import React, { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Bookmark, Play } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import type { ForecastResponse } from '../types/mandipulse';
import { ChartCard, LoadingGrid, MetricTile, PageHeader, StateBanner } from '../components/ui/Common';
import { downloadJSON, formatINR, formatNumber, formatPercent } from '../utils/format';

export const MlLaboratoryPage: React.FC = () => {
  const { filterOptions } = useApp();
  const { saveAnalysisRun } = useAuth();
  const [commodity, setCommodity] = useState('Onion');
  const [state, setState] = useState('Maharashtra');
  const [horizon, setHorizon] = useState(6);
  const [data, setData] = useState<ForecastResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const runExperiment = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/models/train', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commodity, state, market: 'All', horizon }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Model training failed');
      setData(json);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [commodity, state, horizon]);

  useEffect(() => {
    runExperiment();
  }, [runExperiment]);

  const testSeries = (data?.series ?? []).filter((s) => s.split === 'test');

  return (
    <div className="space-y-6">
      <PageHeader
        section="Analytical & ML Labs"
        title="ML Model Laboratory"
        description="Chronological regression & time-series experiment bench comparing Ridge Linear Regression, Random Forest, and Gradient Boosting against Naive t-1 Persistence."
        actions={
          data && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await saveAnalysisRun('ML Model Evaluation', {
                      commodity,
                      state,
                      horizon,
                      bestModel: data.metrics.find((m) => m.isBest)?.model ?? null,
                    });
                    setSavedNotice(true);
                    setTimeout(() => setSavedNotice(false), 2500);
                  } catch {
                    // handled via auth modal
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--mp-surface-alt)] cursor-pointer"
              >
                <Bookmark className="h-3.5 w-3.5" />
                <span>{savedNotice ? 'Saved to History' : 'Save Experiment'}</span>
              </button>
              <button
                type="button"
                onClick={() => downloadJSON(`ml_evaluation_${commodity}_${state}.json`, data)}
                className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--mp-surface-alt)] cursor-pointer"
              >
                Download Model Metrics JSON
              </button>
            </div>
          )
        }
      />

      <div className="grid grid-cols-1 gap-3 rounded-lg border border-[var(--mp-border)] bg-[var(--mp-surface)] p-4 sm:grid-cols-4">
        <div>
          <label htmlFor="ml-comm" className="block text-[11px] font-medium text-[var(--mp-text-muted)]">Target Commodity</label>
          <select
            id="ml-comm"
            value={commodity}
            onChange={(e) => setCommodity(e.target.value)}
            className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2.5 py-1.5 text-xs"
          >
            {(filterOptions.commodities.length ? filterOptions.commodities : [{ commodity: 'Onion' }, { commodity: 'Tomato' }, { commodity: 'Wheat' }]).map((c) => (
              <option key={c.commodity} value={c.commodity}>{c.commodity}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="ml-state" className="block text-[11px] font-medium text-[var(--mp-text-muted)]">Geographic Scope</label>
          <select
            id="ml-state"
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
          <label htmlFor="ml-hor" className="block text-[11px] font-medium text-[var(--mp-text-muted)]">Forecast Horizon</label>
          <select
            id="ml-hor"
            value={horizon}
            onChange={(e) => setHorizon(Number(e.target.value))}
            className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2.5 py-1.5 text-xs"
          >
            <option value={3}>3 Months</option>
            <option value={6}>6 Months</option>
            <option value={12}>12 Months</option>
          </select>
        </div>
        <div className="flex items-end">
          <button
            type="button"
            onClick={runExperiment}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[var(--mp-accent)] px-4 py-1.5 text-xs font-medium text-white hover:bg-[var(--mp-accent-hover)] cursor-pointer"
          >
            <Play className="h-3.5 w-3.5" />
            <span>Train &amp; Evaluate</span>
          </button>
        </div>
      </div>

      {loading && <LoadingGrid rows={2} />}
      {error && <StateBanner type="error" title="Model training failed" message={error} onRetry={runExperiment} />}

      {!loading && !error && data && data.metrics.length > 0 && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <MetricTile label="Training Samples" value={formatNumber(data.trainCount)} detail="First 80% chronological months" />
            <MetricTile label="Holdout Test Samples" value={formatNumber(data.testCount)} detail={`After ${data.splitDate}`} />
            <MetricTile label="Features Engineered" value="7 Causal Lags" detail="t-1, t-2, t-3, t-6, roll3, sin/cos" />
            <MetricTile
              label="Top Model RMSE"
              value={formatINR(Math.min(...data.metrics.map((m) => m.rmse)))}
              detail={data.metrics.find((m) => m.isBest)?.model}
              tone="positive"
            />
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <ChartCard title="RMSE & MAE Benchmark Across Models" subtitle="Lower error indicates tighter out-of-sample generalization" exportName="ml_lab_error_bars">
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.metrics} margin={{ top: 10, right: 16, left: 4, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis dataKey="model" tick={{ fontSize: 10, fill: 'var(--mp-text)' }} />
                    <YAxis tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val, name) => [formatINR(Number(val)), String(name ?? '')]}
                    />
                    <Bar dataKey="mae" name="MAE" fill="#74C69D" radius={[2, 2, 0, 0]} />
                    <Bar dataKey="rmse" name="RMSE" fill="#1B4332" radius={[2, 2, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard title="Out-of-Sample Test Set Predictions" subtitle="Actual vs predicted prices exclusively on chronological test months" exportName="ml_lab_test_fit">
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={testSeries} margin={{ top: 10, right: 16, left: 4, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis dataKey="date" tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} />
                    <YAxis tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val, name) => [formatINR(Number(val)), String(name ?? '')]}
                    />
                    <Line type="monotone" dataKey="actual" name="Actual" stroke="#1B4332" strokeWidth={2.4} />
                    <Line type="monotone" dataKey="gradientBoosting" name="Gradient Boosting" stroke="#D97706" strokeWidth={1.8} />
                    <Line type="monotone" dataKey="randomForest" name="Random Forest" stroke="#0284C7" strokeWidth={1.6} />
                    <Line type="monotone" dataKey="naiveBaseline" name="Naive Baseline" stroke="#9CA3AF" strokeDasharray="4 4" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          </div>

          <ChartCard title="Model Evaluation Metrics Matrix" subtitle="Computed strictly on chronological holdout test observations">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--mp-border)] text-[var(--mp-text-muted)]">
                    <th className="py-2 pr-3">Model</th>
                    <th className="py-2 pr-3 text-right">MAE</th>
                    <th className="py-2 pr-3 text-right">RMSE</th>
                    <th className="py-2 pr-3 text-right">R²</th>
                    <th className="py-2 text-right">MAPE</th>
                  </tr>
                </thead>
                <tbody>
                  {data.metrics.map((m) => (
                    <tr key={m.model} className="border-b border-[var(--mp-border)]/50">
                      <td className="py-2 pr-3 font-medium">{m.model}</td>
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
        </>
      )}
    </div>
  );
};
