import React, { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { FileDown } from 'lucide-react';
import type { DataQualityReport } from '../types/mandipulse';
import { ChartCard, LoadingGrid, MetricTile, PageHeader, StateBanner } from '../components/ui/Common';
import { downloadCSV, downloadJSON, formatCompactCount, formatNumber, formatPercent } from '../utils/format';

export const DataQualityCenterPage: React.FC = () => {
  const [data, setData] = useState<DataQualityReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/data-quality');
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to load data quality audit');
      setData(json);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const cov = data?.coverageMeta;

  return (
    <div className="space-y-6">
      <PageHeader
        section="Data & Platform"
        title="Data Quality Center"
        description={
          data
            ? `Full audit across ${formatCompactCount(data.originalRecordCount)} raw AGMARKNET records (${cov ? `${cov.earliestDailyDate} to ${cov.latestDailyDate}` : '2001–2026'}). Original Parquet files are preserved untouched; quarantined outliers and naming variations are tracked transparently.`
            : 'Full audit across verified AGMARKNET Parquet partitions and DuckDB summary tables. Original Parquet files are preserved untouched.'
        }
        actions={
          data && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => downloadCSV('mandipulse_yearly_completeness.csv', data.yearlyCompleteness as unknown as Record<string, unknown>[])}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--mp-surface-alt)] cursor-pointer"
              >
                <FileDown className="h-3.5 w-3.5" />
                <span>Yearly Completeness CSV</span>
              </button>
              <button
                type="button"
                onClick={() => downloadJSON('mandipulse_data_quality_audit.json', data)}
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--mp-accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--mp-accent-hover)] cursor-pointer"
              >
                <FileDown className="h-3.5 w-3.5" />
                <span>Full Audit JSON</span>
              </button>
            </div>
          )
        }
      />

      {loading && <LoadingGrid rows={3} />}
      {error && <StateBanner type="error" title="Data quality audit failed" message={error} onRetry={load} />}

      {!loading && !error && data && (
        <>
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-6">
            <MetricTile label="Data Quality Score" value={`${data.qualityScore.overall}/100`} detail="Weighted composite" tone="positive" />
            <MetricTile label="Original Raw Records" value={formatCompactCount(data.originalRecordCount)} detail={formatNumber(data.originalRecordCount)} />
            <MetricTile label="Cleaned Records" value={formatCompactCount(data.processedRecordCount)} detail={formatNumber(data.processedRecordCount)} />
            <MetricTile label="Quarantined Outliers" value={formatNumber(data.outlierCount)} detail="< ₹5 or > ₹150,000/qtl" tone="warning" />
            <MetricTile label="Invalid Price Rows" value={formatNumber(data.invalidPriceRecords)} detail="Null/Negative/Min>Max" />
            <MetricTile label="Recent Duplicates" value={formatNumber(data.duplicateCount)} detail="2024–2026 composite key check" />
          </div>

          <StateBanner
            type="info"
            title={`Quality Score Methodology (${data.qualityScore.overall}/100)`}
            message={`${data.qualityScore.methodology} Sub-scores — Completeness: ${data.qualityScore.completeness}%, Validity: ${data.qualityScore.validity}%, Uniqueness: ${data.qualityScore.uniqueness}%, Naming Consistency: ${data.qualityScore.consistency}%.${cov ? ` Verified daily partitions: ${cov.presentYears.length}/26 (${cov.missingYears.length ? `missing: ${cov.missingYears.join(', ')}` : 'complete 2001–2026'}). Latest daily: ${cov.latestDailyDate} · Arrivals: ${cov.arrivalsCoverage} · MSP: ${cov.mspCoverage} · Warehouse refresh: ${cov.datasetRefreshDate.slice(0, 10)}.` : ''}`}
          />

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <ChartCard
              title="Yearly Data Completeness & Valid Retention (2001–2026)"
              subtitle="Percentage of raw Parquet records passing price and date integrity checks"
              exportName="dq_yearly_completeness"
            >
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.yearlyCompleteness} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mp-border)" />
                    <XAxis dataKey="year" tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} minTickGap={14} />
                    <YAxis domain={[95, 100]} tick={{ fontSize: 10, fill: 'var(--mp-text-muted)' }} tickFormatter={(v) => `${v}%`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--mp-surface)', borderColor: 'var(--mp-border)', fontSize: 12 }}
                      formatter={(val) => [`${val}%`, 'Valid Retention']}
                    />
                    <Bar dataKey="validPct" fill="#2D6A4F" radius={[2, 2, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard
              title="Column Missing-Value Audit"
              subtitle={`Exact NULL / empty counts across all ${formatCompactCount(data.originalRecordCount)} raw records`}
            >
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--mp-border)] text-[var(--mp-text-muted)]">
                      <th className="py-1.5 pr-3">Column</th>
                      <th className="py-1.5 pr-3 text-right">Missing Count</th>
                      <th className="py-1.5 text-right">Missing %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.missingValueStats.map((m) => (
                      <tr key={m.column} className="border-b border-[var(--mp-border)]/50">
                        <td className="py-1.5 pr-3 font-mono font-medium">{m.column}</td>
                        <td className="py-1.5 pr-3 text-right font-mono tabular-nums">{formatNumber(m.missingCount)}</td>
                        <td className="py-1.5 text-right font-mono tabular-nums">{formatPercent(m.missingPct)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <ChartCard title="Detected State & Commodity Naming Inconsistencies" subtitle="Raw source variants standardized into canonical labels">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--mp-border)] text-[var(--mp-text-muted)]">
                      <th className="py-1.5 pr-3">Raw Variant</th>
                      <th className="py-1.5 pr-3">Canonical Name</th>
                      <th className="py-1.5 text-right">Affected Records</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...data.marketNamingVariations, ...data.commodityNamingVariations].map((v, idx) => (
                      <tr key={idx} className="border-b border-[var(--mp-border)]/50">
                        <td className="py-1.5 pr-3 font-mono text-amber-700 dark:text-amber-400">{v.rawVariant}</td>
                        <td className="py-1.5 pr-3 font-medium">{v.canonicalName}</td>
                        <td className="py-1.5 text-right font-mono tabular-nums">{formatNumber(v.records)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </ChartCard>

            <ChartCard title="Data-Processing Operations Ledger" subtitle="Immutable log of ETL cleaning and preservation steps">
              <div className="space-y-3">
                {data.operationsLog.map((op, i) => (
                  <div key={i} className="border-b border-[var(--mp-border)]/60 pb-2.5 last:border-0">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[var(--mp-text)]">{op.step}</span>
                      <span className="font-mono tabular-nums text-[var(--mp-text-muted)]">{formatCompactCount(op.affectedRows)} rows</span>
                    </div>
                    <p className="mt-1 text-xs text-[var(--mp-text-muted)]">{op.description}</p>
                  </div>
                ))}
              </div>
            </ChartCard>
          </div>
        </>
      )}
    </div>
  );
};
