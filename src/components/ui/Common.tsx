import React, { useEffect, useMemo, useRef, useState } from 'react';
import { geoMercator, geoPath, type GeoPermissibleObjects } from 'd3-geo';
import { AlertCircle, ChevronRight, Download, RefreshCw } from 'lucide-react';
import { exportContainerSvgAsPng } from '../../utils/format';

export const PageHeader: React.FC<{
  section: string;
  title: string;
  description: string;
  actions?: React.ReactNode;
}> = ({ section, title, description, actions }) => (
  <div className="flex flex-col gap-4 border-b border-[var(--mp-border)] pb-5 sm:flex-row sm:items-end sm:justify-between">
    <div className="min-w-0">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs font-medium text-[var(--mp-text-muted)]">
        <span>MandiPulse</span>
        <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
        <span>{section}</span>
        <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
        <span className="text-[var(--mp-text)]">{title}</span>
      </nav>
      <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-[var(--mp-text)] sm:text-3xl text-balance">
        {title}
      </h1>
      <p className="mt-1 max-w-3xl text-sm text-[var(--mp-text-muted)] leading-relaxed">{description}</p>
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
  </div>
);

export const MetricTile: React.FC<{
  label: string;
  value: string;
  detail?: string;
  tone?: 'default' | 'positive' | 'warning' | 'danger';
}> = ({ label, value, detail, tone = 'default' }) => {
  const toneClass =
    tone === 'positive'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'warning'
        ? 'text-amber-700 dark:text-amber-400'
        : tone === 'danger'
          ? 'text-rose-700 dark:text-rose-400'
          : 'text-[var(--mp-text)]';

  return (
    <div className="rounded-lg border border-[var(--mp-border)] bg-[var(--mp-surface)] p-4 transition-colors">
      <div className="text-xs font-medium text-[var(--mp-text-muted)] truncate">{label}</div>
      <div className={`mt-1.5 font-mono text-xl font-semibold tracking-tight tabular-nums ${toneClass}`}>
        {value}
      </div>
      {detail && <div className="mt-1 text-xs text-[var(--mp-text-muted)] truncate">{detail}</div>}
    </div>
  );
};

export const ChartCard: React.FC<{
  title: string;
  subtitle?: string;
  exportName?: string;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({ title, subtitle, exportName, headerRight, children, className = '' }) => {
  const containerRef = useRef<HTMLDivElement>(null);

  return (
    <section
      ref={containerRef}
      className={`rounded-lg border border-[var(--mp-border)] bg-[var(--mp-surface)] p-5 ${className}`}
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-[var(--mp-text)]">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-[var(--mp-text-muted)]">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {headerRight}
          {exportName && (
            <button
              type="button"
              onClick={() => exportContainerSvgAsPng(containerRef.current, `${exportName}.png`)}
              title="Export chart as PNG"
              aria-label={`Export ${title} chart as PNG`}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface-alt)] px-2.5 py-1.5 text-xs font-medium text-[var(--mp-text)] hover:opacity-85 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>PNG</span>
            </button>
          )}
        </div>
      </div>
      <div>{children}</div>
    </section>
  );
};

export const LoadingGrid: React.FC<{ rows?: number }> = ({ rows = 3 }) => (
  <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading analytics">
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {[1, 2, 3, 4].map((i) => (
        <div key={i} className="h-24 rounded-lg border border-[var(--mp-border)] bg-[var(--mp-surface)] p-4">
          <div className="h-3 w-24 rounded bg-[var(--mp-surface-alt)]" />
          <div className="mt-3 h-6 w-32 rounded bg-[var(--mp-surface-alt)]" />
        </div>
      ))}
    </div>
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="h-64 rounded-lg border border-[var(--mp-border)] bg-[var(--mp-surface)]" />
    ))}
  </div>
);

export const StateBanner: React.FC<{
  type: 'error' | 'empty' | 'info';
  title: string;
  message: string;
  onRetry?: () => void;
}> = ({ type, title, message, onRetry }) => {
  const styles =
    type === 'error'
      ? 'border-rose-300 bg-rose-50/70 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-100'
      : type === 'empty'
        ? 'border-[var(--mp-border)] bg-[var(--mp-surface)] text-[var(--mp-text)]'
        : 'border-emerald-300/70 bg-emerald-50/60 text-emerald-950 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-100';

  return (
    <div className={`rounded-lg border p-5 ${styles}`} role={type === 'error' ? 'alert' : 'status'}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 opacity-80" />
          <div>
            <h3 className="text-sm font-semibold">{title}</h3>
            <p className="mt-1 text-xs opacity-85 leading-relaxed">{message}</p>
          </div>
        </div>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--mp-accent)] px-3.5 py-2 text-xs font-medium text-white hover:bg-[var(--mp-accent-hover)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry Query</span>
          </button>
        )}
      </div>
    </div>
  );
};

interface IndiaGeoFeature {
  type: 'Feature';
  properties: { state: string; rawName: string };
  geometry: GeoJSON.Geometry;
}

export const IndiaChoroplethMap: React.FC<{
  stateMetrics: Array<{ state: string; value: number; subtitle?: string }>;
  metricLabel: string;
  selectedState: string;
  onSelectState: (state: string) => void;
  formatValue: (v: number) => string;
}> = ({ stateMetrics, metricLabel, selectedState, onSelectState, formatValue }) => {
  const [geo, setGeo] = useState<{ type: 'FeatureCollection'; features: IndiaGeoFeature[] } | null>(null);
  const [hovered, setHovered] = useState<{ state: string; value?: number; subtitle?: string } | null>(null);

  useEffect(() => {
    fetch('/api/geojson/india')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setGeo(d);
      })
      .catch(() => {});
  }, []);

  const metricMap = useMemo(() => {
    const m = new Map<string, { value: number; subtitle?: string }>();
    for (const item of stateMetrics) {
      m.set(item.state.toLowerCase(), { value: item.value, subtitle: item.subtitle });
    }
    return m;
  }, [stateMetrics]);

  const { paths, minV, maxV } = useMemo(() => {
    if (!geo?.features?.length) return { paths: [], minV: 0, maxV: 1 };
    const values = stateMetrics.map((s) => s.value).filter((v) => Number.isFinite(v));
    const minVal = values.length ? Math.min(...values) : 0;
    const maxVal = values.length ? Math.max(...values) : 1;

    const projection = geoMercator().fitExtent(
      [
        [16, 16],
        [464, 504],
      ],
      geo as unknown as GeoPermissibleObjects
    );
    const pathGen = geoPath().projection(projection);

    const computed = geo.features.map((feat, idx) => {
      const stateName = feat.properties.state;
      const hit = metricMap.get(stateName.toLowerCase());
      const d = pathGen(feat as unknown as GeoPermissibleObjects) || '';
      return {
        key: `${stateName}-${idx}`,
        stateName,
        d,
        value: hit?.value,
        subtitle: hit?.subtitle,
      };
    });

    return { paths: computed, minV: minVal, maxV: maxVal };
  }, [geo, metricMap, stateMetrics]);

  const getFill = (val?: number, isSelected?: boolean) => {
    if (isSelected) return '#D97706';
    if (val === undefined) return 'var(--mp-surface-alt)';
    const ratio = maxV > minV ? (val - minV) / (maxV - minV) : 0.5;
    if (ratio > 0.8) return '#1B4332';
    if (ratio > 0.6) return '#2D6A4F';
    if (ratio > 0.4) return '#40916C';
    if (ratio > 0.2) return '#74C69D';
    return '#B7E4C7';
  };

  if (!geo) {
    return <div className="h-[440px] animate-pulse rounded-md bg-[var(--mp-surface-alt)]" />;
  }

  return (
    <div className="relative flex flex-col gap-3">
      <div className="relative w-full overflow-hidden rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)]">
        <svg viewBox="0 0 480 520" className="mx-auto h-[420px] w-full max-w-[480px]" role="img" aria-label={`India state map showing ${metricLabel}`}>
          {paths.map((p) => {
            const isSel = selectedState !== 'All' && p.stateName.toLowerCase() === selectedState.toLowerCase();
            return (
              <path
                key={p.key}
                d={p.d}
                fill={getFill(p.value, isSel)}
                stroke="var(--mp-surface)"
                strokeWidth={isSel ? 1.6 : 0.75}
                className="cursor-pointer transition-opacity hover:opacity-85"
                onMouseEnter={() => setHovered({ state: p.stateName, value: p.value, subtitle: p.subtitle })}
                onMouseLeave={() => setHovered(null)}
                onClick={() => onSelectState(isSel ? 'All' : p.stateName)}
              />
            );
          })}
        </svg>

        {hovered && (
          <div className="pointer-events-none absolute left-3 top-3 rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-3 py-2 text-xs shadow-sm">
            <div className="font-semibold text-[var(--mp-text)]">{hovered.state}</div>
            <div className="mt-0.5 font-mono tabular-nums text-[var(--mp-text-muted)]">
              {metricLabel}: {hovered.value !== undefined ? formatValue(hovered.value) : 'No records'}
            </div>
            {hovered.subtitle && <div className="mt-0.5 text-[11px] text-[var(--mp-text-muted)]">{hovered.subtitle}</div>}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--mp-text-muted)]">
        <span>Click any state polygon to filter · Amber = Selected</span>
        <div className="flex items-center gap-1.5 font-mono tabular-nums">
          <span>{formatValue(minV)}</span>
          <span className="h-2.5 w-4 rounded-xs bg-[#B7E4C7]" />
          <span className="h-2.5 w-4 rounded-xs bg-[#74C69D]" />
          <span className="h-2.5 w-4 rounded-xs bg-[#40916C]" />
          <span className="h-2.5 w-4 rounded-xs bg-[#2D6A4F]" />
          <span className="h-2.5 w-4 rounded-xs bg-[#1B4332]" />
          <span>{formatValue(maxV)}</span>
        </div>
      </div>
    </div>
  );
};
