import React, { useCallback, useEffect, useState } from 'react';
import {
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useApp } from '../context/AppContext';
import { ChartCard, LoadingGrid, PageHeader, StateBanner } from '../components/ui/Common';
import { formatINR } from '../utils/format';

interface RelationshipsPayload {
  commodities: string[];
  matrix: Array<{ x: string; y: string; r: number | null; overlapMonths: number }>;
  pairA: string;
  pairB: string;
  scatterPair: Array<{ period: string; xPrice: number; yPrice: number }>;
}

export const CommodityRelationshipsPage: React.FC = () => {
  const { filters } = useApp();
  const [state, setState] = useState(filters.state);
  const [pairA, setPairA] = useState('Tomato');
  const [pairB, setPairB] = useState('Onion');
  const [data, setData] = useState<RelationshipsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ state, pairA, pairB });
      const resp = await fetch(`/api/relationships?${qs.toString()}`);
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Relationships query failed');
      setData(json);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [state, pairA, pairB]);

  useEffect(() => {
    load();
  }, [load]);

  const corrCellClass = (r: number | null) => {
    if (r === null) return 'bg-[var(--mp-surface-alt)] text-[var(--mp-text-muted)]';
    if (r >= 0.7) return 'bg-[#1B4332] text-white';
    if (r >= 0.35) return 'bg-[#40916C] text-white';
    if (r > -0.35) return 'bg-[var(--mp-surface-alt)] text-[var(--mp-text)]';
    if (r > -0.7) return 'bg-amber-200 text-amber-950 dark:bg-amber-900/50 dark:text-amber-100';
    return 'bg-rose-700 text-white';
  };

  return (
    <div className="space-y-6">
      <PageHeader
        section="Supply, Policy & Network"
        title="Commodity Price Relationships"
        description="Cross-commodity Pearson correlation matrix and co-movement scatter analysis computed over overlapping monthly modal prices (2018–2026)."
      />

      {loading && <LoadingGrid rows={2} />}
      {error && <StateBanner type="error" title="Correlation query failed" message={error} onRetry={load} />}

      {!loading && !error && data && (
        <>
          <ChartCard
            title="Cross-Commodity Pearson Correlation Matrix"
            subtitle="Click any pair selectors below to inspect monthly co-movement"
          >
            <div className="overflow-x-auto">
              <table className="w-full border-separate border-spacing-1 text-center text-xs">
                <thead>
                  <tr className="text-[var(--mp-text-muted)]">
                    <th className="p-2 text-left">Commodity</th>
                    {data.commodities.map((c) => (
                      <th key={c} className="p-2 font-medium">{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.commodities.map((rowC) => (
                    <tr key={rowC}>
                      <td className="p-2 text-left font-medium text-[var(--mp-text)]">{rowC}</td>
                      {data.commodities.map((colC) => {
                        const cell = data.matrix.find((m) => m.x === rowC && m.y === colC);
                        return (
                          <td
                            key={colC}
                            onClick={() => {
                              if (rowC !== colC) {
                                setPairA(rowC);
                                setPairB(colC);
                              }
                            }}
                            title={`${rowC} vs ${colC} (${cell?.overlapMonths ?? 0} overlapping months)`}
                            className={`cursor-pointer rounded p-2 font-mono tabular-nums transition-opacity hover:opacity-85 ${corrCellClass(cell?.r ?? null)}`}
                          >
                            {cell?.r !== null && cell?.r !== undefined ? cell.r.toFixed(2) : '—'}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ChartCard>

          <ChartCard
            title={`Pairwise Co-Movement: ${data.pairA} vs ${data.pairB}`}
            subtitle="Each point represents an overlapping calendar month (₹/qtl)"
            exportName="commodity_pair_scatter"
            headerRight={
              <div className="flex items-center gap-2 text-xs">
                <select
                  aria-label="Pair X Commodity"
                  value={pairA}
                  onChange={(e) => setPairA(e.target.value)}
                  className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2 py-1 text-xs"
                >
                  {data.commodities.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <span>vs</span>
                <select
                  aria-label="Pair Y Commodity"
                  value={pairB}
                  onChange={(e) => setPairB(e.target.value)}
                  className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2 py-1 text-xs"
                >
                  {data.commodities.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
            }
          >
            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 10, right: 16, left: 6, bottom: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                  <XAxis type="number" dataKey="xPrice" name={data.pairA} tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                  <YAxis type="number" dataKey="yPrice" name={data.pairB} tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                  <Tooltip
                    contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                    formatter={(val, name) => [formatINR(Number(val)), String(name ?? '')]}
                  />
                  <Scatter data={data.scatterPair} fill="#1B4332" fillOpacity={0.75} />
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>
        </>
      )}
    </div>
  );
};
