import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import { Bookmark } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { ChartCard, LoadingGrid, MetricTile, PageHeader, StateBanner } from '../components/ui/Common';
import { downloadCSV, formatINR, formatNumber } from '../utils/format';

interface RankingRow {
  market: string;
  district: string;
  state: string;
  observations: number;
  varietiesCount: number;
  avgModal: number;
  medianModal: number;
  minPrice: number;
  maxPrice: number;
  volatility: number;
  firstDate: string;
  latestDate: string;
  latestModalPrice: number;
}

interface ComparisonPayload {
  commodity: string;
  state: string;
  overallPeerAvg: number;
  selectedMarkets: string[];
  rankings: RankingRow[];
  historicalComparison: Array<{ period: string; market: string; avgModal: number; records: number }>;
  smartFindings: Array<{
    market: string;
    district: string;
    state: string;
    avgModal: number;
    latestModalPrice: number;
    latestDate: string;
    observations: number;
    diffFromPeerAvg: number;
    caveat: string;
  }>;
}

const LINE_COLORS = ['#1B4332', '#D97706', '#2D6A4F', '#7C3AED', '#0284C7'];

export const MarketComparisonPage: React.FC = () => {
  const { filters, filterOptions, pendingComparison, setPendingComparison } = useApp();
  const { saveComparison } = useAuth();
  const [commodity, setCommodity] = useState(filters.commodity !== 'All' ? filters.commodity : 'Tomato');
  const [state, setState] = useState(filters.state !== 'All' ? filters.state : 'Karnataka');
  const [startDate, setStartDate] = useState('2025-01-01');
  const [endDate, setEndDate] = useState('2026-04-21');
  const [chosenMarkets, setChosenMarkets] = useState<string[]>([]);
  const [data, setData] = useState<ComparisonPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (pendingComparison) {
      setCommodity(pendingComparison.commodity || 'Tomato');
      setState(pendingComparison.state || 'All');
      if (pendingComparison.startDate) setStartDate(pendingComparison.startDate);
      if (pendingComparison.endDate) setEndDate(pendingComparison.endDate);
      setChosenMarkets(pendingComparison.markets || []);
      setPendingComparison(null);
    }
  }, [pendingComparison, setPendingComparison]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        commodity,
        state,
        startDate,
        endDate,
        markets: chosenMarkets.join(','),
      });
      const resp = await fetch(`/api/market-comparison?${qs.toString()}`);
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Comparison query failed');
      setData(json);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [commodity, state, startDate, endDate, chosenMarkets]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleMarket = (mkt: string) => {
    setChosenMarkets((prev) =>
      prev.includes(mkt) ? prev.filter((x) => x !== mkt) : [...prev.slice(-4), mkt]
    );
  };

  const pivotedHistory = useMemo(() => {
    if (!data?.historicalComparison?.length) return { rows: [], markets: [] as string[] };
    const mkts = Array.from(new Set(data.historicalComparison.map((h) => h.market)));
    const periods = Array.from(new Set(data.historicalComparison.map((h) => h.period))).sort();
    const rows = periods.map((p) => {
      const obj: Record<string, string | number> = { period: p };
      for (const m of mkts) {
        const hit = data.historicalComparison.find((h) => h.period === p && h.market === m);
        if (hit) obj[m] = hit.avgModal;
      }
      return obj;
    });
    return { rows, markets: mkts };
  }, [data]);

  return (
    <div className="space-y-6">
      <PageHeader
        section="Market Intelligence"
        title="Market Comparison & Smart Mandi Finder"
        description="Compare modal, min/max spreads, volatility, and historical trends across mandis. Smart Mandi Finder surfaces higher-realization markets alongside observation depth and variety caveats."
        actions={
          data?.rankings.length ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await saveComparison(
                      `${commodity} · ${state} (${data.selectedMarkets.slice(0, 3).join(', ') || 'Top Mandis'})`,
                      {
                        commodity,
                        state,
                        startDate,
                        endDate,
                        markets: data.selectedMarkets,
                      }
                    );
                    setSavedNotice(true);
                    setTimeout(() => setSavedNotice(false), 2500);
                  } catch {
                    // handled via auth modal if unauthenticated
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-3 py-2 text-xs font-medium text-[var(--mp-text)] hover:bg-[var(--mp-surface-alt)] cursor-pointer whitespace-nowrap"
              >
                <Bookmark className="h-3.5 w-3.5" />
                <span>{savedNotice ? 'Saved to Workspace' : 'Save Comparison'}</span>
              </button>
              <button
                type="button"
                onClick={() => downloadCSV(`mandi_comparison_${commodity}_${state}.csv`, data.rankings as unknown as Record<string, unknown>[])}
                className="rounded-md bg-[var(--mp-accent)] px-3.5 py-2 text-xs font-medium text-white hover:bg-[var(--mp-accent-hover)] cursor-pointer whitespace-nowrap"
              >
                Export Comparison CSV
              </button>
            </div>
          ) : null
        }
      />

      <div className="grid grid-cols-1 gap-3 rounded-lg border border-[var(--mp-border)] bg-[var(--mp-surface)] p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label htmlFor="mc-comm" className="block text-[11px] font-medium text-[var(--mp-text-muted)]">Commodity</label>
          <select
            id="mc-comm"
            value={commodity}
            onChange={(e) => {
              setChosenMarkets([]);
              setCommodity(e.target.value);
            }}
            className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2.5 py-1.5 text-xs"
          >
            {(filterOptions.commodities.length ? filterOptions.commodities : [{ commodity: 'Tomato' }, { commodity: 'Onion' }, { commodity: 'Wheat' }]).map((c) => (
              <option key={c.commodity} value={c.commodity}>{c.commodity}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="mc-state" className="block text-[11px] font-medium text-[var(--mp-text-muted)]">State</label>
          <select
            id="mc-state"
            value={state}
            onChange={(e) => {
              setChosenMarkets([]);
              setState(e.target.value);
            }}
            className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2.5 py-1.5 text-xs"
          >
            <option value="All">All India</option>
            {filterOptions.states.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="mc-start" className="block text-[11px] font-medium text-[var(--mp-text-muted)]">From</label>
          <input
            id="mc-start"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2.5 py-1.5 text-xs font-mono"
          />
        </div>
        <div>
          <label htmlFor="mc-end" className="block text-[11px] font-medium text-[var(--mp-text-muted)]">To</label>
          <input
            id="mc-end"
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2.5 py-1.5 text-xs font-mono"
          />
        </div>
      </div>

      {loading && <LoadingGrid rows={2} />}
      {error && <StateBanner type="error" title="Market comparison failed" message={error} onRetry={load} />}

      {!loading && !error && data && data.rankings.length === 0 && (
        <StateBanner
          type="empty"
          title="Insufficient market observations"
          message={`Fewer than 3 daily records found for ${commodity} in ${state} during ${startDate} to ${endDate}.`}
        />
      )}

      {!loading && !error && data && data.rankings.length > 0 && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricTile label="Peer Average Modal" value={formatINR(data.overallPeerAvg)} detail={`${data.rankings.length} active mandis`} />
            <MetricTile label="Highest Avg Modal" value={formatINR(data.rankings[0]?.avgModal)} detail={data.rankings[0]?.market} tone="positive" />
            <MetricTile
              label="Lowest Avg Modal"
              value={formatINR(data.rankings[data.rankings.length - 1]?.avgModal)}
              detail={data.rankings[data.rankings.length - 1]?.market}
            />
            <MetricTile
              label="Inter-Mandi Spread"
              value={formatINR((data.rankings[0]?.avgModal ?? 0) - (data.rankings[data.rankings.length - 1]?.avgModal ?? 0))}
              detail="Max minus Min mandi average"
              tone="warning"
            />
          </div>

          {/* Smart Mandi Finder */}
          <ChartCard
            title="Smart Mandi Finder (Evidence-Qualified Rankings)"
            subtitle="Identifies markets with higher observed modal prices while explicitly flagging small observation counts and multi-variety pooling."
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--mp-border)] text-[var(--mp-text-muted)]">
                    <th className="py-2 pr-3">Market</th>
                    <th className="py-2 pr-3">District · State</th>
                    <th className="py-2 pr-3 text-right">Avg Modal</th>
                    <th className="py-2 pr-3 text-right">Diff vs Peer Avg</th>
                    <th className="py-2 pr-3 text-right">Latest Observed</th>
                    <th className="py-2 pr-3 text-right">Latest Date</th>
                    <th className="py-2 pr-3 text-right">Days</th>
                    <th className="py-2">Methodology Caveat</th>
                  </tr>
                </thead>
                <tbody>
                  {data.smartFindings.map((f, idx) => (
                    <tr key={`${f.market}-${f.district}-${f.state}-${idx}`} className="border-b border-[var(--mp-border)]/50">
                      <td className="py-2 pr-3 font-semibold text-[var(--mp-text)]">{f.market}</td>
                      <td className="py-2 pr-3 text-[var(--mp-text-muted)]">{f.district} · {f.state}</td>
                      <td className="py-2 pr-3 text-right font-mono font-semibold tabular-nums">{formatINR(f.avgModal)}</td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        +{formatINR(f.diffFromPeerAvg)}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatINR(f.latestModalPrice)}</td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">{f.latestDate}</td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatNumber(f.observations)}</td>
                      <td className="py-2 text-[var(--mp-text-muted)]">{f.caveat}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ChartCard>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <ChartCard
              title="Market-Level Modal Price Ranking"
              subtitle="Click bars or checkboxes below to overlay specific mandis in the historical chart"
              exportName="market_comparison_ranking"
            >
              <div className="h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.rankings.slice(0, 12)} layout="vertical" margin={{ top: 4, right: 16, left: 20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis type="number" tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                    <YAxis type="category" dataKey="market" width={130} tick={{ fontSize: 10, fill: 'var(--mp-text)' }} />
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
              title="Historical Price Comparison Across Selected Mandis"
              subtitle={`Monthly trajectories for: ${pivotedHistory.markets.join(' · ')}`}
              exportName="market_comparison_history"
            >
              <div className="h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={pivotedHistory.rows} margin={{ top: 8, right: 16, left: 4, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis dataKey="period" tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `₹${v}`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val, name) => [formatINR(Number(val)), String(name ?? '')]}
                    />
                    {pivotedHistory.markets.map((m, idx) => (
                      <Line
                        key={m}
                        type="monotone"
                        dataKey={m}
                        stroke={LINE_COLORS[idx % LINE_COLORS.length]}
                        strokeWidth={2}
                        connectNulls
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          </div>

          <ChartCard title="Select Markets to Compare (up to 5)" subtitle="Full ranking table with min/max bounds, volatility, and latest observation date">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--mp-border)] text-[var(--mp-text-muted)]">
                    <th className="py-2 pr-3">Compare</th>
                    <th className="py-2 pr-3">Market</th>
                    <th className="py-2 pr-3">District</th>
                    <th className="py-2 pr-3 text-right">Avg Modal</th>
                    <th className="py-2 pr-3 text-right">Min</th>
                    <th className="py-2 pr-3 text-right">Max</th>
                    <th className="py-2 pr-3 text-right">Volatility</th>
                    <th className="py-2 pr-3 text-right">Obs.</th>
                    <th className="py-2 text-right">Latest Date</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rankings.map((r, idx) => {
                    const checked = data.selectedMarkets.includes(r.market);
                    return (
                      <tr key={`${r.market}-${r.district}-${r.state}-${idx}`} className="border-b border-[var(--mp-border)]/50">
                        <td className="py-2 pr-3">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleMarket(r.market)}
                            aria-label={`Compare ${r.market}`}
                            className="h-3.5 w-3.5 accent-[var(--mp-accent)] cursor-pointer"
                          />
                        </td>
                        <td className="py-2 pr-3 font-medium">{r.market}</td>
                        <td className="py-2 pr-3 text-[var(--mp-text-muted)]">{r.district}</td>
                        <td className="py-2 pr-3 text-right font-mono font-semibold tabular-nums">{formatINR(r.avgModal)}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatINR(r.minPrice)}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatINR(r.maxPrice)}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatINR(r.volatility)}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatNumber(r.observations)}</td>
                        <td className="py-2 text-right font-mono tabular-nums text-[var(--mp-text-muted)]">{r.latestDate}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </ChartCard>
        </>
      )}
    </div>
  );
};
