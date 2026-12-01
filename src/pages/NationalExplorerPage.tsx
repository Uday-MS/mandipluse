import React, { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Bookmark } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { ChartCard, IndiaChoroplethMap, LoadingGrid, MetricTile, PageHeader, StateBanner } from '../components/ui/Common';
import { formatCompactCount, formatINR, formatNumber } from '../utils/format';

interface StateStat {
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

interface MarketRow {
  market: string;
  district: string;
  state: string;
  records: number;
  commoditiesCount: number;
  minDate: string;
  maxDate: string;
  avgModal: number;
  medianModal: number;
  stddevModal: number;
  marketCategory?: string;
}

export const NationalExplorerPage: React.FC = () => {
  const { filters, updateFilter, filterOptions } = useApp();
  const { isMarketSaved, toggleSavedMarket } = useAuth();
  const [states, setStates] = useState<StateStat[]>([]);
  const [markets, setMarkets] = useState<MarketRow[]>([]);
  const [districts, setDistricts] = useState<Array<{ district: string; marketsCount: number; records: number; avgModal: number }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mapMetric, setMapMetric] = useState<'avgModal' | 'marketsCount' | 'records'>('avgModal');

  const loadStates = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ commodity: filters.commodity });
      const resp = await fetch(`/api/states?${qs.toString()}`);
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to load state metrics');
      setStates(json.states || []);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [filters.commodity]);

  const loadMarkets = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        state: filters.state,
        district: filters.district,
        search: filters.search,
        limit: '80',
      });
      const resp = await fetch(`/api/markets?${qs.toString()}`);
      const json = await resp.json();
      if (resp.ok) {
        setMarkets(json.markets || []);
        setDistricts(json.districts || []);
      }
    } catch {
      // ignore transient
    }
  }, [filters.state, filters.district, filters.search]);

  useEffect(() => {
    loadStates();
  }, [loadStates]);

  useEffect(() => {
    loadMarkets();
  }, [loadMarkets]);

  const activeStateStat =
    filters.state !== 'All'
      ? states.find((s) => s.state.toLowerCase() === filters.state.toLowerCase())
      : null;

  return (
    <div className="space-y-6">
      <PageHeader
        section="Market Intelligence"
        title="National Market Explorer"
        description="Explore state-wise market coverage, district density, and mandi price rankings across India. Click any state on the map to inspect its districts and APMC markets."
        actions={
          <div className="flex items-center gap-2">
            <select
              aria-label="Explorer Commodity Filter"
              value={filters.commodity}
              onChange={(e) => updateFilter('commodity', e.target.value)}
              className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-3 py-1.5 text-xs text-[var(--mp-text)]"
            >
              <option value="All">All Commodities</option>
              {filterOptions.commodities.slice(0, 60).map((c) => (
                <option key={c.commodity} value={c.commodity}>{c.commodity}</option>
              ))}
            </select>
            <div className="flex rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface-alt)] p-0.5 text-xs">
              {(['avgModal', 'marketsCount', 'records'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMapMetric(m)}
                  className={`rounded px-2.5 py-1 font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    mapMetric === m ? 'bg-[var(--mp-surface)] text-[var(--mp-text)] shadow-xs' : 'text-[var(--mp-text-muted)]'
                  }`}
                >
                  {m === 'avgModal' ? 'Avg Price' : m === 'marketsCount' ? 'Mandis' : 'Volume'}
                </button>
              ))}
            </div>
          </div>
        }
      />

      {loading && <LoadingGrid rows={2} />}
      {error && <StateBanner type="error" title="Could not load national explorer" message={error} onRetry={loadStates} />}

      {!loading && !error && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricTile
              label="Selected Scope"
              value={filters.state === 'All' ? 'All India' : filters.state}
              detail={filters.commodity === 'All' ? 'All commodities pooled' : filters.commodity}
            />
            <MetricTile
              label="Markets in Scope"
              value={formatNumber(activeStateStat ? activeStateStat.marketsCount : states.reduce((s, x) => s + x.marketsCount, 0))}
              detail="Reporting AGMARKNET yards"
            />
            <MetricTile
              label="Observations"
              value={formatCompactCount(activeStateStat ? activeStateStat.records : states.reduce((s, x) => s + x.records, 0))}
              detail="Verified price records"
            />
            <MetricTile
              label="Weighted Modal Price"
              value={formatINR(activeStateStat ? activeStateStat.avgModal : states.reduce((s, x) => s + x.avgModal, 0) / Math.max(1, states.length))}
              detail="Average modal (₹/qtl)"
              tone="positive"
            />
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <ChartCard
              title="Interactive India Market Map"
              subtitle={`State-level ${mapMetric === 'avgModal' ? 'average modal price (₹/qtl)' : mapMetric === 'marketsCount' ? 'active mandi count' : 'observation records'}`}
              className="lg:col-span-5"
            >
              <IndiaChoroplethMap
                stateMetrics={states.map((s) => ({
                  state: s.state,
                  value: s[mapMetric],
                  subtitle: `${formatNumber(s.marketsCount)} mandis · ${formatCompactCount(s.records)} obs`,
                }))}
                metricLabel={mapMetric === 'avgModal' ? 'Avg Modal' : mapMetric === 'marketsCount' ? 'Mandis' : 'Records'}
                selectedState={filters.state}
                onSelectState={(st) => updateFilter('state', st)}
                formatValue={(v) =>
                  mapMetric === 'avgModal' ? formatINR(v) : mapMetric === 'marketsCount' ? formatNumber(v) : formatCompactCount(v)
                }
              />
            </ChartCard>

            <ChartCard
              title={filters.state === 'All' ? 'State-Wise Market Coverage' : `District Breakdown — ${filters.state}`}
              subtitle={
                filters.state === 'All'
                  ? 'Top Indian states by reported wholesale mandi count & average modal price'
                  : 'Click a district filter in Overview or view top markets below'
              }
              exportName="national_explorer_breakdown"
              className="lg:col-span-7"
            >
              <div className="h-[420px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={(filters.state === 'All' ? states.slice(0, 16) : districts.slice(0, 16)) as Record<string, unknown>[]}
                    layout="vertical"
                    margin={{ top: 4, right: 20, left: 20, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis type="number" tick={{ fontSize: 11, fill: 'var(--mp-text-muted)' }} />
                    <YAxis
                      type="category"
                      dataKey={filters.state === 'All' ? 'state' : 'district'}
                      width={120}
                      tick={{ fontSize: 11, fill: 'var(--mp-text)' }}
                    />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val, name) => [
                        name === 'Avg Modal' ? formatINR(Number(val)) : formatNumber(Number(val)),
                        String(name ?? ''),
                      ]}
                    />
                    <Bar dataKey="avgModal" name="Avg Modal" fill="#2D6A4F" radius={[0, 3, 3, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          </div>

          <ChartCard
            title={`Market Directory & Rankings (${filters.state === 'All' ? 'Pan-India Top Mandis' : filters.state})`}
            subtitle="Note: Source AGMARKNET directory records market addresses and categories without exact latitude/longitude coordinates; geographic exploration uses canonical state and district boundaries."
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--mp-border)] text-[var(--mp-text-muted)]">
                    <th className="py-2 pr-3 font-medium">Market</th>
                    <th className="py-2 pr-3 font-medium">District</th>
                    <th className="py-2 pr-3 font-medium">State</th>
                    <th className="py-2 pr-3 font-medium">Category</th>
                    <th className="py-2 pr-3 text-right font-medium">Crops</th>
                    <th className="py-2 pr-3 text-right font-medium">Avg Modal</th>
                    <th className="py-2 pr-3 text-right font-medium">Volatility</th>
                    <th className="py-2 pr-3 text-right font-medium">Obs.</th>
                    <th className="py-2 pr-3 text-right font-medium">Coverage</th>
                    <th className="py-2 text-right font-medium">Save</th>
                  </tr>
                </thead>
                <tbody>
                  {markets.slice(0, 30).map((m, idx) => {
                    const saved = isMarketSaved(m.state, m.market);
                    return (
                      <tr key={`${m.market}-${m.state}-${idx}`} className="border-b border-[var(--mp-border)]/50 hover:bg-[var(--mp-surface-alt)]/60">
                        <td className="py-2 pr-3 font-medium text-[var(--mp-text)]">{m.market}</td>
                        <td className="py-2 pr-3 text-[var(--mp-text-muted)]">{m.district}</td>
                        <td className="py-2 pr-3 text-[var(--mp-text)]">{m.state}</td>
                        <td className="py-2 pr-3 text-[var(--mp-text-muted)]">{m.marketCategory || 'APMC Yard'}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">{m.commoditiesCount}</td>
                        <td className="py-2 pr-3 text-right font-mono font-semibold tabular-nums">{formatINR(m.avgModal)}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatINR(m.stddevModal)}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatNumber(m.records)}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums text-[var(--mp-text-muted)]">
                          {m.minDate.slice(0, 4)}–{m.maxDate.slice(0, 4)}
                        </td>
                        <td className="py-2 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              toggleSavedMarket({
                                state: m.state,
                                district: m.district,
                                market_name: m.market,
                              })
                            }
                            aria-label={saved ? `Remove ${m.market} from saved mandis` : `Save ${m.market} to workspace`}
                            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium cursor-pointer ${
                              saved
                                ? 'bg-[var(--mp-accent)] text-white'
                                : 'border border-[var(--mp-border)] text-[var(--mp-text)] hover:bg-[var(--mp-surface-alt)]'
                            }`}
                          >
                            <Bookmark className="h-3 w-3" />
                            <span>{saved ? 'Saved' : 'Save'}</span>
                          </button>
                        </td>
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
