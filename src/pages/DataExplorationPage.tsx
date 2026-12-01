import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, FileDown } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { PriceRecord } from '../types/mandipulse';
import { ChartCard, LoadingGrid, PageHeader, StateBanner } from '../components/ui/Common';
import { downloadCSV, formatINR, formatNumber } from '../utils/format';

export const DataExplorationPage: React.FC = () => {
  const { filters } = useApp();
  const [page, setPage] = useState(1);
  const [pageSize] = useState(50);
  const [startDate, setStartDate] = useState('2025-01-01');
  const [endDate, setEndDate] = useState('2026-04-21');
  const [search, setSearch] = useState(filters.search);
  const [rows, setRows] = useState<PriceRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        state: filters.state,
        district: filters.district,
        market: filters.market,
        commodity: filters.commodity,
        search,
        startDate,
        endDate,
        page: String(page),
        pageSize: String(pageSize),
      });
      const resp = await fetch(`/api/prices?${qs.toString()}`);
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to query prices');
      setRows(json.rows || []);
      setTotal(json.total || 0);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [filters.state, filters.district, filters.market, filters.commodity, search, startDate, endDate, page, pageSize]);

  useEffect(() => {
    load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <PageHeader
        section="Data & Platform"
        title="Data Exploration"
        description="Server-side paginated explorer querying raw AGMARKNET Parquet partitions directly via DuckDB predicate pushdown. Only the active page is streamed to your browser."
        actions={
          <button
            type="button"
            disabled={!rows.length}
            onClick={() => downloadCSV(`mandipulse_page_${page}.csv`, rows as unknown as Record<string, unknown>[])}
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--mp-accent)] px-3.5 py-2 text-xs font-medium text-white hover:bg-[var(--mp-accent-hover)] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <FileDown className="h-3.5 w-3.5" />
            <span>Export Current Page CSV</span>
          </button>
        }
      />

      <div className="grid grid-cols-1 gap-3 rounded-lg border border-[var(--mp-border)] bg-[var(--mp-surface)] p-4 sm:grid-cols-4">
        <div className="sm:col-span-2">
          <label htmlFor="de-search" className="block text-[11px] font-medium text-[var(--mp-text-muted)]">
            Filter Market, District, or Commodity
          </label>
          <input
            id="de-search"
            type="text"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="e.g., Nashik, Lasalgaon, Tomato..."
            className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-3 py-1.5 text-xs"
          />
        </div>
        <div>
          <label htmlFor="de-start" className="block text-[11px] font-medium text-[var(--mp-text-muted)]">From Date</label>
          <input
            id="de-start"
            type="date"
            value={startDate}
            onChange={(e) => {
              setPage(1);
              setStartDate(e.target.value);
            }}
            className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2.5 py-1.5 text-xs font-mono"
          />
        </div>
        <div>
          <label htmlFor="de-end" className="block text-[11px] font-medium text-[var(--mp-text-muted)]">To Date</label>
          <input
            id="de-end"
            type="date"
            value={endDate}
            onChange={(e) => {
              setPage(1);
              setEndDate(e.target.value);
            }}
            className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2.5 py-1.5 text-xs font-mono"
          />
        </div>
      </div>

      {loading && <LoadingGrid rows={2} />}
      {error && <StateBanner type="error" title="Data exploration query failed" message={error} onRetry={load} />}

      {!loading && !error && (
        <ChartCard
          title="Filtered Daily Mandi Ledger"
          subtitle={`${formatNumber(total)} matching records found · Page ${page} of ${formatNumber(totalPages)}`}
          headerRight={
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
                className="rounded border border-[var(--mp-border)] p-1.5 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="px-2 font-mono text-xs tabular-nums">
                {page} / {formatNumber(totalPages)}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                aria-label="Next page"
                className="rounded border border-[var(--mp-border)] p-1.5 disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--mp-border)] text-[var(--mp-text-muted)]">
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">State</th>
                  <th className="py-2 pr-3">District</th>
                  <th className="py-2 pr-3">Market</th>
                  <th className="py-2 pr-3">Commodity</th>
                  <th className="py-2 pr-3">Variety</th>
                  <th className="py-2 pr-3">Grade</th>
                  <th className="py-2 pr-3 text-right">Min</th>
                  <th className="py-2 pr-3 text-right">Modal</th>
                  <th className="py-2 text-right">Max</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className="border-b border-[var(--mp-border)]/50 hover:bg-[var(--mp-surface-alt)]/50">
                    <td className="py-2 pr-3 font-mono tabular-nums">{r.Arrival_Date}</td>
                    <td className="py-2 pr-3">{r.State}</td>
                    <td className="py-2 pr-3 text-[var(--mp-text-muted)]">{r.District}</td>
                    <td className="py-2 pr-3 font-medium">{r.Market}</td>
                    <td className="py-2 pr-3">{r.Commodity}</td>
                    <td className="py-2 pr-3 text-[var(--mp-text-muted)]">{r.Variety}</td>
                    <td className="py-2 pr-3 text-[var(--mp-text-muted)]">{r.Grade}</td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatINR(r.Min_Price)}</td>
                    <td className="py-2 pr-3 text-right font-mono font-semibold tabular-nums">{formatINR(r.Modal_Price)}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{formatINR(r.Max_Price)}</td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={10} className="py-6 text-center text-[var(--mp-text-muted)]">
                      No records matched your query criteria.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </ChartCard>
      )}
    </div>
  );
};
