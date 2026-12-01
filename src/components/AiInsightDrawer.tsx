import React, { useState } from 'react';
import { MessageSquareText, Send, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatINR, formatNumber } from '../utils/format';

interface InsightPayload {
  answer: string;
  model: string;
  groundedContext: {
    summaryStats: Array<Record<string, unknown>>;
    topMarkets: Array<Record<string, unknown>>;
    monthlyTrend: Array<Record<string, unknown>>;
    mspContext: Array<Record<string, unknown>>;
    dataCoverageNote: string;
  };
}

const EXAMPLE_QUESTIONS = [
  'Which markets had the highest average Tomato prices in Karnataka?',
  'What seasonal trends are visible in Onion prices across India?',
  'Compare Wheat mandi prices against official UPAG MSP schedules.',
  'Which commodities show the highest observed price volatility?',
];

export const AiInsightDrawer: React.FC = () => {
  const { aiDrawerOpen, setAiDrawerOpen, filters } = useApp();
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<InsightPayload | null>(null);

  if (!aiDrawerOpen) return null;

  const ask = async (qText?: string) => {
    const q = (qText ?? question).trim();
    if (!q) return;
    if (qText) setQuestion(qText);
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/ai/insights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          state: filters.state,
          commodity: filters.commodity,
          startDate: filters.startDate,
          endDate: filters.endDate,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Failed to generate AI insight');
      }
      setResult(data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-y-0 right-0 z-50 flex w-full max-w-xl flex-col border-l border-[var(--mp-border)] bg-[var(--mp-surface)] shadow-xl"
      role="dialog"
      aria-label="MandiPulse Analytical AI Assistant"
    >
      <div className="flex items-center justify-between border-b border-[var(--mp-border)] px-5 py-4">
        <div className="flex items-center gap-2.5">
          <MessageSquareText className="h-5 w-5 text-[var(--mp-accent)]" />
          <div>
            <h2 className="text-base font-semibold text-[var(--mp-text)]">MandiPulse Insight Assistant</h2>
            <p className="text-xs text-[var(--mp-text-muted)]">
              Grounded strictly in DuckDB &amp; AGMARKNET query outputs
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setAiDrawerOpen(false)}
          aria-label="Close AI Assistant"
          className="rounded-md p-1.5 text-[var(--mp-text-muted)] hover:bg-[var(--mp-surface-alt)] hover:text-[var(--mp-text)] cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        <div className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface-alt)] p-3.5">
          <div className="text-xs font-medium text-[var(--mp-text-muted)]">Active Context Scope</div>
          <div className="mt-1 text-xs text-[var(--mp-text)] font-mono tabular-nums">
            State: {filters.state} · Commodity: {filters.commodity} · Window: {filters.startDate} to {filters.endDate}
          </div>
        </div>

        <div>
          <div className="mb-2 text-xs font-medium text-[var(--mp-text-muted)]">Suggested analytical queries</div>
          <div className="flex flex-col gap-1.5">
            {EXAMPLE_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => ask(q)}
                className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-3 py-2 text-left text-xs text-[var(--mp-text)] hover:bg-[var(--mp-surface-alt)] transition-colors cursor-pointer"
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        {loading && (
          <div className="space-y-2 rounded-md border border-[var(--mp-border)] p-4 animate-pulse">
            <div className="h-3.5 w-3/4 rounded bg-[var(--mp-surface-alt)]" />
            <div className="h-3.5 w-full rounded bg-[var(--mp-surface-alt)]" />
            <div className="h-3.5 w-5/6 rounded bg-[var(--mp-surface-alt)]" />
          </div>
        )}

        {error && (
          <div className="rounded-md border border-rose-300 bg-rose-50/70 p-3.5 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-100">
            {error}
          </div>
        )}

        {result && !loading && (
          <div className="space-y-4">
            <div className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] p-4">
              <div className="mb-2 flex items-center justify-between text-xs text-[var(--mp-text-muted)]">
                <span>Analytical Summary</span>
                <span className="font-mono">{result.model}</span>
              </div>
              <div className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--mp-text)]">
                {result.answer}
              </div>
              <div className="mt-3 border-t border-[var(--mp-border)] pt-2 text-[11px] text-[var(--mp-text-muted)]">
                {result.groundedContext.dataCoverageNote}
              </div>
            </div>

            {result.groundedContext.topMarkets.length > 0 && (
              <div className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] p-4">
                <h3 className="mb-2 text-xs font-semibold text-[var(--mp-text)]">
                  Supporting Markets Retrieved from DuckDB
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--mp-border)] text-[var(--mp-text-muted)]">
                        <th className="py-1.5 pr-3">Market</th>
                        <th className="py-1.5 pr-3">State</th>
                        <th className="py-1.5 pr-3 text-right">Avg Modal</th>
                        <th className="py-1.5 text-right">Obs.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.groundedContext.topMarkets.slice(0, 8).map((m, idx) => (
                        <tr key={idx} className="border-b border-[var(--mp-border)]/50">
                          <td className="py-1.5 pr-3 font-medium text-[var(--mp-text)]">{String(m.market)}</td>
                          <td className="py-1.5 pr-3 text-[var(--mp-text-muted)]">{String(m.state)}</td>
                          <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                            {formatINR(Number(m.avg_modal_price))}
                          </td>
                          <td className="py-1.5 text-right font-mono tabular-nums">
                            {formatNumber(Number(m.observations))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask();
        }}
        className="border-t border-[var(--mp-border)] p-4"
      >
        <div className="flex gap-2">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a question about Indian mandi prices..."
            aria-label="Analytical question for MandiPulse AI"
            className="flex-1 rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-3 py-2 text-sm text-[var(--mp-text)] placeholder:text-[var(--mp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--mp-accent)]"
          />
          <button
            type="submit"
            disabled={loading || !question.trim()}
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--mp-accent)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--mp-accent-hover)] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" />
            <span>Analyze</span>
          </button>
        </div>
      </form>
    </div>
  );
};
