import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useApp } from '../context/AppContext';
import { ChartCard, LoadingGrid, MetricTile, PageHeader, StateBanner } from '../components/ui/Common';
import { formatINR } from '../utils/format';

interface SeasonalityPayload {
  commodity: string;
  state: string;
  monthlyIndex: Array<{ monthNum: number; month: string; avgModal: number; seasonalIndex: number; records: number }>;
  heatmapMatrix: Array<{ year: number; month: number; avgModal: number; records: number }>;
  calendar: Array<Record<string, string>>;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_KEYS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export const SeasonalAnalyticsPage: React.FC = () => {
  const { filters, filterOptions } = useApp();
  const [commodity, setCommodity] = useState(filters.commodity !== 'All' ? filters.commodity : 'Onion');
  const [state, setState] = useState(filters.state);
  const [data, setData] = useState<SeasonalityPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ commodity, state });
      const resp = await fetch(`/api/seasonality?${qs.toString()}`);
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Seasonality query failed');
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

  const { years, cellMap, minP, maxP, peakMonth, troughMonth } = useMemo(() => {
    if (!data?.heatmapMatrix?.length) {
      return { years: [] as number[], cellMap: new Map<string, number>(), minP: 0, maxP: 1, peakMonth: null, troughMonth: null };
    }
    const yrs = Array.from(new Set(data.heatmapMatrix.map((c) => c.year))).sort((a, b) => b - a);
    const map = new Map<string, number>();
    let lo = Infinity;
    let hi = -Infinity;
    for (const c of data.heatmapMatrix) {
      map.set(`${c.year}-${c.month}`, c.avgModal);
      if (c.avgModal < lo) lo = c.avgModal;
      if (c.avgModal > hi) hi = c.avgModal;
    }
    const sortedM = [...data.monthlyIndex].sort((a, b) => b.seasonalIndex - a.seasonalIndex);
    return {
      years: yrs,
      cellMap: map,
      minP: lo,
      maxP: hi,
      peakMonth: sortedM[0] ?? null,
      troughMonth: sortedM[sortedM.length - 1] ?? null,
    };
  }, [data]);

  const cellColor = (val?: number) => {
    if (val === undefined) return 'bg-[var(--mp-surface-alt)] text-[var(--mp-text-muted)]';
    const ratio = maxP > minP ? (val - minP) / (maxP - minP) : 0.5;
    if (ratio > 0.8) return 'bg-[#1B4332] text-white';
    if (ratio > 0.6) return 'bg-[#2D6A4F] text-white';
    if (ratio > 0.4) return 'bg-[#52B788] text-[#0C1710]';
    if (ratio > 0.2) return 'bg-[#B7E4C7] text-[#132117]';
    return 'bg-[#EBF1E8] text-[#132117]';
  };

  return (
    <div className="space-y-6">
      <PageHeader
        section="Analytical & ML Labs"
        title="Seasonal Analytics & Crop Calendar"
        description="Discover recurring harvest troughs, lean-season price peaks, Year × Month heatmap cycles (2015–2026), and official UPAG crop sowing/harvesting windows."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Seasonal Commodity"
              value={commodity}
              onChange={(e) => setCommodity(e.target.value)}
              className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-3 py-1.5 text-xs"
            >
              {(filterOptions.commodities.length ? filterOptions.commodities : [{ commodity: 'Onion' }, { commodity: 'Tomato' }, { commodity: 'Potato' }]).map((c) => (
                <option key={c.commodity} value={c.commodity}>{c.commodity}</option>
              ))}
            </select>
            <select
              aria-label="Seasonal State"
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
      {error && <StateBanner type="error" title="Seasonality query failed" message={error} onRetry={load} />}

      {!loading && !error && data && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <MetricTile
              label="Peak Seasonal Month"
              value={peakMonth ? `${peakMonth.month} (Idx ${peakMonth.seasonalIndex})` : '—'}
              detail={peakMonth ? `Avg Modal: ${formatINR(peakMonth.avgModal)}` : undefined}
              tone="warning"
            />
            <MetricTile
              label="Trough Harvest Month"
              value={troughMonth ? `${troughMonth.month} (Idx ${troughMonth.seasonalIndex})` : '—'}
              detail={troughMonth ? `Avg Modal: ${formatINR(troughMonth.avgModal)}` : undefined}
              tone="positive"
            />
            <MetricTile
              label="Seasonal Amplitude"
              value={peakMonth && troughMonth ? `${(peakMonth.seasonalIndex - troughMonth.seasonalIndex).toFixed(1)} pts` : '—'}
              detail="100.0 = Annual multi-year baseline"
            />
          </div>

          <ChartCard
            title={`Seasonal Price Index — ${commodity} (${state})`}
            subtitle="Index = (Monthly Mean / Overall Mean) × 100 across all available years"
            exportName="seasonal_index"
          >
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.monthlyIndex} margin={{ top: 10, right: 16, left: 4, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'var(--mp-text)' }} />
                  <YAxis tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} />
                  <Tooltip
                    contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                    formatter={(val, name) => [
                      name === 'seasonalIndex' ? `${val} pts` : formatINR(Number(val)),
                      name === 'seasonalIndex' ? 'Seasonal Index' : 'Avg Modal',
                    ]}
                  />
                  <ReferenceLine y={100} stroke="#D97706" strokeDasharray="4 4" />
                  <Bar dataKey="seasonalIndex" name="seasonalIndex" fill="#2D6A4F" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>

          <ChartCard
            title="Year × Month Seasonal Price Heatmap (2015–2026)"
            subtitle="Darker forest green cells indicate higher seasonal modal prices (₹/qtl)"
          >
            <div className="overflow-x-auto">
              <table className="w-full border-separate border-spacing-1 text-center text-[11px]">
                <thead>
                  <tr className="text-[var(--mp-text-muted)]">
                    <th className="py-1 text-left font-medium">Year</th>
                    {MONTHS.map((m) => (
                      <th key={m} className="py-1 font-medium">{m}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {years.map((yr) => (
                    <tr key={yr}>
                      <td className="pr-2 text-left font-mono font-semibold text-[var(--mp-text)]">{yr}</td>
                      {MONTHS.map((_, idx) => {
                        const val = cellMap.get(`${yr}-${idx + 1}`);
                        return (
                          <td key={idx} className={`rounded px-1.5 py-1.5 font-mono tabular-nums ${cellColor(val)}`}>
                            {val !== undefined ? Math.round(val) : '—'}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ChartCard>

          {data.calendar.length > 0 && (
            <ChartCard
              title="UPAG Official Crop Sowing & Harvesting Calendar"
              subtitle="Verified active agricultural calendar months from UPAG state records"
            >
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--mp-border)] text-[var(--mp-text-muted)]">
                      <th className="py-2 pr-3">State</th>
                      <th className="py-2 pr-3">Crop</th>
                      <th className="py-2 pr-3">Season</th>
                      {MONTHS.map((m) => (
                        <th key={m} className="py-2 px-1 text-center">{m}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.calendar.map((row, idx) => (
                      <tr key={idx} className="border-b border-[var(--mp-border)]/50">
                        <td className="py-2 pr-3 font-medium">{row.state}</td>
                        <td className="py-2 pr-3">{row.crop}</td>
                        <td className="py-2 pr-3 text-[var(--mp-text-muted)]">{row.season}</td>
                        {MONTH_KEYS.map((mk) => {
                          const active = row[mk] && row[mk] !== '[]';
                          return (
                            <td key={mk} className="py-2 px-1 text-center">
                              <span
                                className={`inline-block h-3 w-3 rounded-xs ${
                                  active ? 'bg-[#2D6A4F]' : 'bg-[var(--mp-surface-alt)]'
                                }`}
                                title={active ? 'Active crop window' : 'Inactive'}
                              />
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </ChartCard>
          )}
        </>
      )}
    </div>
  );
};
