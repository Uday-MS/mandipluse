import React, { useEffect, useState } from 'react';
import { ChartCard, LoadingGrid, MetricTile, PageHeader, StateBanner } from '../components/ui/Common';
import { formatCompactCount, formatNumber } from '../utils/format';

interface DatasetsPayload {
  sources: Array<{
    id: string;
    name: string;
    provider: string;
    url: string;
    license: string;
    records: number;
    coverage: string;
    limitations: string;
  }>;
  parquetFiles: Array<{ file: string; year: number; sizeMB: number }>;
  coverageSummary?: {
    earliestDailyDate: string;
    latestDailyDate: string;
    datasetRefreshDate: string;
    presentYears: number[];
    missingYears: number[];
    arrivalsCoverage: string;
    mspCoverage: string;
    yearMatrix: Array<{
      year: number;
      present: boolean;
      file: string;
      sizeMB: number;
      rawRecords: number;
      cleanedRecords: number;
    }>;
  };
}

export const AboutPage: React.FC = () => {
  const [data, setData] = useState<DatasetsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/datasets')
      .then((r) => r.json())
      .then((d) => setData(d))
      .catch((e) => setError((e as Error).message))
      .finally(() => setLoading(false));
  }, []);

  const cov = data?.coverageSummary;

  return (
    <div className="space-y-6">
      <PageHeader
        section="Data & Platform"
        title="About MandiPulse"
        description="India's Agricultural Market Intelligence and Price Discovery Platform. Built with DuckDB analytical storage, zero fabricated statistics, and transparent data-quality lineage."
      />

      {loading && <LoadingGrid rows={2} />}
      {error && <StateBanner type="error" title="Failed to load dataset inventory" message={error} />}

      {!loading && !error && data && (
        <>
          {cov && (
            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
              <MetricTile
                label="Daily Price Span"
                value={`${cov.earliestDailyDate.slice(0, 4)}–${cov.latestDailyDate.slice(0, 4)}`}
                detail={`Latest daily: ${cov.latestDailyDate}`}
                tone="positive"
              />
              <MetricTile
                label="Verified Partitions"
                value={`${cov.presentYears.length} / 26 yrs`}
                detail={
                  cov.missingYears.length > 0
                    ? `Missing: ${cov.missingYears.join(', ')}`
                    : 'All 2001–2026 years verified'
                }
                tone={cov.missingYears.length > 0 ? 'warning' : 'positive'}
              />
              <MetricTile
                label="Monthly Arrivals Span"
                value={cov.arrivalsCoverage}
                detail="AGMARKNET state-monthly MT"
              />
              <MetricTile
                label="MSP Schedule Span"
                value={cov.mspCoverage}
                detail={`Refreshed: ${cov.datasetRefreshDate.slice(0, 10)}`}
              />
            </div>
          )}

          {cov && cov.missingYears.length > 0 && (
            <StateBanner
              type="info"
              title="Partial Historical Partition Coverage"
              message={`Verified partitions exist for ${cov.presentYears.length} years. Missing partitions (${cov.missingYears.join(', ')}) are explicitly excluded rather than interpolated.`}
            />
          )}

          <ChartCard
            title="Verified Data Sources & Distinct Coverage Windows"
            subtitle="Daily market prices, monthly arrivals, and marketing-year MSP schedules have distinct scopes and are never conflated"
          >
            <div className="space-y-4">
              {data.sources.map((src) => (
                <div key={src.id} className="border-b border-[var(--mp-border)]/60 pb-3.5 last:border-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[var(--mp-text)]">{src.name}</h3>
                    <span className="font-mono text-xs tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatCompactCount(src.records)} records ({formatNumber(src.records)})
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-[var(--mp-text-muted)]">
                    {src.provider} · Coverage: {src.coverage} · License: {src.license}
                  </div>
                  <div className="mt-1 text-xs text-[var(--mp-text-muted)]">
                    Scope &amp; Limitations: {src.limitations}
                  </div>
                </div>
              ))}
            </div>
          </ChartCard>

          <ChartCard
            title="Historical Daily Price Partition Coverage (2001–2026)"
            subtitle={`${cov?.presentYears.length ?? data.parquetFiles.length} of 26 yearly AGMARKNET Parquet partitions verified on storage`}
          >
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-9">
              {(cov?.yearMatrix ?? data.parquetFiles.map((f) => ({
                year: f.year,
                present: true,
                file: f.file,
                sizeMB: f.sizeMB,
                rawRecords: 0,
                cleanedRecords: 0,
              }))).map((y) => (
                <div
                  key={y.year}
                  className={`rounded-md border p-2.5 text-center ${
                    y.present
                      ? 'border-[var(--mp-border)] bg-[var(--mp-bg)]'
                      : 'border-amber-500/40 bg-amber-500/10'
                  }`}
                >
                  <div className="font-mono text-xs font-semibold">{y.year}</div>
                  {y.present ? (
                    <>
                      <div className="mt-0.5 font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                        {y.rawRecords > 0 ? `${formatCompactCount(y.rawRecords)} rows` : 'Verified'}
                      </div>
                      <div className="font-mono text-[10px] text-[var(--mp-text-muted)]">{y.sizeMB} MB</div>
                    </>
                  ) : (
                    <div className="mt-1 font-mono text-[10px] font-medium text-amber-700 dark:text-amber-400">
                      Missing
                    </div>
                  )}
                </div>
              ))}
            </div>
          </ChartCard>
        </>
      )}
    </div>
  );
};
