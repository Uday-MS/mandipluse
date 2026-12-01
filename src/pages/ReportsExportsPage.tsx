import React, { useState } from 'react';
import { FileDown } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ChartCard, PageHeader, StateBanner } from '../components/ui/Common';
import { downloadCSV, downloadJSON } from '../utils/format';

export const ReportsExportsPage: React.FC = () => {
  const { filters } = useApp();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runExport = async (id: string, fn: () => Promise<void>) => {
    setBusyId(id);
    setError(null);
    setStatusMsg(null);
    try {
      await fn();
      setStatusMsg(`Successfully exported "${id}" with source attribution and timestamp.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const exportsList = [
    {
      id: 'Filtered Mandi Prices (CSV)',
      description: 'Exports up to 200 recent cleaned daily price records matching your active State, Commodity, and Date filters.',
      run: async () => {
        const qs = new URLSearchParams({
          state: filters.state,
          commodity: filters.commodity,
          startDate: filters.startDate < '2024-01-01' ? '2025-01-01' : filters.startDate,
          endDate: filters.endDate,
          page: '1',
          pageSize: '200',
        });
        const r = await fetch(`/api/prices?${qs.toString()}`);
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'Export failed');
        downloadCSV(`mandipulse_filtered_prices_${new Date().toISOString().slice(0, 10)}.csv`, j.rows || []);
      },
    },
    {
      id: 'National Overview Summary Statistics (JSON)',
      description: 'Complete calculated national KPIs, state comparisons, commodity volatility, and source attribution metadata.',
      run: async () => {
        const qs = new URLSearchParams({ state: filters.state, commodity: filters.commodity });
        const r = await fetch(`/api/overview?${qs.toString()}`);
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'Export failed');
        downloadJSON(`mandipulse_summary_report_${new Date().toISOString().slice(0, 10)}.json`, j);
      },
    },
    {
      id: 'Data Quality Audit & Cleaning Report (JSON)',
      description: 'Complete verified-partition audit including missingness, outlier quarantine counts, naming variations, and ETL log.',
      run: async () => {
        const r = await fetch('/api/data-quality');
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'Export failed');
        downloadJSON(`mandipulse_data_quality_report_${new Date().toISOString().slice(0, 10)}.json`, j);
      },
    },
    {
      id: 'Market Comparison Report (CSV)',
      description: 'Mandi-level modal, min/max, volatility, and Smart Mandi rankings for the active commodity and state.',
      run: async () => {
        const comm = filters.commodity !== 'All' ? filters.commodity : 'Tomato';
        const st = filters.state !== 'All' ? filters.state : 'Karnataka';
        const r = await fetch(`/api/market-comparison?commodity=${encodeURIComponent(comm)}&state=${encodeURIComponent(st)}`);
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'Export failed');
        downloadCSV(`mandipulse_market_comparison_${comm}_${st}.csv`, j.rankings || []);
      },
    },
    {
      id: 'ML Model Evaluation Results (JSON)',
      description: 'Chronological 80/20 evaluation metrics (MAE, RMSE, R², MAPE) and forecast bounds vs Naive baseline.',
      run: async () => {
        const comm = filters.commodity !== 'All' ? filters.commodity : 'Tomato';
        const r = await fetch(`/api/model-metrics?commodity=${encodeURIComponent(comm)}&state=${encodeURIComponent(filters.state)}`);
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'Export failed');
        downloadJSON(`mandipulse_model_evaluation_${comm}.json`, j);
      },
    },
    {
      id: 'State-Wise Analytical Summary (CSV)',
      description: 'Aggregated state-level mandi counts, observation volume, average modal price, and regional volatility.',
      run: async () => {
        const r = await fetch(`/api/states?commodity=${encodeURIComponent(filters.commodity)}`);
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'Export failed');
        downloadCSV(`mandipulse_state_summary_${new Date().toISOString().slice(0, 10)}.csv`, j.states || []);
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        section="Data & Platform"
        title="Reports & Exports"
        description="Generate reproducible analytical exports with source attribution (AGMARKNET / UPAG, GODL-India) and timestamps. Individual charts can also be exported as PNG directly from any analytics card."
      />

      {statusMsg && <StateBanner type="info" title="Export Complete" message={statusMsg} />}
      {error && <StateBanner type="error" title="Export Failed" message={error} />}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {exportsList.map((item) => (
          <ChartCard key={item.id} title={item.id} subtitle={item.description}>
            <div className="mt-2 flex items-center justify-between border-t border-[var(--mp-border)] pt-3 text-xs">
              <span className="text-[var(--mp-text-muted)]">GODL-India Attribution</span>
              <button
                type="button"
                disabled={busyId === item.id}
                onClick={() => runExport(item.id, item.run)}
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--mp-accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--mp-accent-hover)] disabled:opacity-50 cursor-pointer"
              >
                <FileDown className="h-3.5 w-3.5" />
                <span>{busyId === item.id ? 'Generating...' : 'Download'}</span>
              </button>
            </div>
          </ChartCard>
        ))}
      </div>
    </div>
  );
};
