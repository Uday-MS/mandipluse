import React, { useCallback, useEffect, useState } from 'react';
import {
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { useApp } from '../context/AppContext';
import type { ClusterResult } from '../types/mandipulse';
import { ChartCard, LoadingGrid, MetricTile, PageHeader, StateBanner } from '../components/ui/Common';
import { formatINR, formatNumber } from '../utils/format';

const CLUSTER_COLORS = ['#1B4332', '#D97706', '#0284C7', '#9333EA', '#DC2626', '#0D9488', '#65A30D'];

export const MarketClusteringPage: React.FC = () => {
  const { filters, filterOptions } = useApp();
  const [state, setState] = useState(filters.state);
  const [k, setK] = useState(4);
  const [data, setData] = useState<ClusterResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ state, k: String(k) });
      const resp = await fetch(`/api/market-clusters?${qs.toString()}`);
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Clustering computation failed');
      setData(json);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [state, k]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-6">
      <PageHeader
        section="Analytical & ML Labs"
        title="Market Clustering (K-Means & PCA)"
        description="Unsupervised K-Means clustering on standardized market features: average modal price, median price, price volatility (StdDev), price range, and log observation frequency, projected to 2D via PCA."
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Clustering State"
              value={state}
              onChange={(e) => setState(e.target.value)}
              className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-2.5 py-1.5 text-xs"
            >
              <option value="All">All India (Top 320 Markets)</option>
              {filterOptions.states.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-xs text-[var(--mp-text)]">
              <span>Clusters (k={k}):</span>
              <input
                type="range"
                min={2}
                max={7}
                value={k}
                onChange={(e) => setK(Number(e.target.value))}
                className="w-24 accent-[var(--mp-accent)] cursor-pointer"
              />
            </label>
          </div>
        }
      />

      {loading && <LoadingGrid rows={2} />}
      {error && <StateBanner type="error" title="Clustering failed" message={error} onRetry={load} />}

      {!loading && !error && data && data.points.length === 0 && (
        <StateBanner type="empty" title="Insufficient markets" message="Fewer than 6 high-volume markets found for this state filter." />
      )}

      {!loading && !error && data && data.points.length > 0 && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <MetricTile label="Selected Clusters (k)" value={String(data.k)} detail="K-Means++ Euclidean" />
            <MetricTile label="Silhouette Score" value={data.silhouetteScore.toFixed(3)} detail="Range [-1, +1]; higher is tighter separation" tone="positive" />
            <MetricTile label="Markets Clustered" value={formatNumber(data.points.length)} detail="5 standardized price & volume features" />
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <ChartCard
              title="2D PCA Projection of Market Clusters"
              subtitle="Each point is a wholesale mandi; color encodes K-Means cluster assignment"
              exportName="market_clusters_pca"
              className="lg:col-span-7"
            >
              <div className="h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 10, right: 16, left: 4, bottom: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis type="number" dataKey="pc1" name="PC1" tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} />
                    <YAxis type="number" dataKey="pc2" name="PC2" tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} />
                    <ZAxis type="number" dataKey="observations" range={[45, 260]} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(_val, _name, props) => {
                        const p = (props as { payload?: { market: string; state: string; avgModal: number; volatility: number } })?.payload;
                        if (!p) return ['', ''];
                        return [`${p.market} (${p.state}) · Avg ${formatINR(p.avgModal)} · SD ${formatINR(p.volatility)}`, 'Mandi'];
                      }}
                    />
                    <Scatter data={data.points}>
                      {data.points.map((pt, idx) => (
                        <Cell key={idx} fill={CLUSTER_COLORS[pt.clusterId % CLUSTER_COLORS.length]} fillOpacity={0.82} />
                      ))}
                    </Scatter>
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard
              title="Elbow Method & Silhouette Curve"
              subtitle="Inertia (SSE) and Silhouette score across k = 2..7"
              exportName="market_clusters_elbow"
              className="lg:col-span-5"
            >
              <div className="h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.elbowCurve} margin={{ top: 10, right: 16, left: 4, bottom: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis dataKey="k" tick={{ fontSize: 11, fill: 'var(--mp-text)' }} />
                    <YAxis yAxisId="left" tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} />
                    <YAxis yAxisId="right" orientation="right" domain={[0, 1]} tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} />
                    <Tooltip contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }} />
                    <Line yAxisId="left" type="monotone" dataKey="inertia" name="Inertia (SSE)" stroke="#1B4332" strokeWidth={2} />
                    <Line yAxisId="right" type="monotone" dataKey="silhouette" name="Silhouette Score" stroke="#D97706" strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          </div>

          <ChartCard title="Cluster Profiles & Centroid Characteristics" subtitle="Interpretable cluster summaries derived from real market distributions">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {data.clusters.map((c) => (
                <div key={c.clusterId} className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] p-3.5">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-3 w-3 rounded-xs shrink-0"
                      style={{ backgroundColor: CLUSTER_COLORS[c.clusterId % CLUSTER_COLORS.length] }}
                    />
                    <span className="text-xs font-semibold text-[var(--mp-text)]">{c.label}</span>
                  </div>
                  <div className="mt-2 font-mono text-sm font-semibold tabular-nums text-[var(--mp-text)]">
                    {formatINR(c.avgModal)} avg modal
                  </div>
                  <div className="mt-1 text-xs text-[var(--mp-text-muted)]">{c.description}</div>
                </div>
              ))}
            </div>
          </ChartCard>
        </>
      )}
    </div>
  );
};
