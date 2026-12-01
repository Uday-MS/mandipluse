import React, { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Bookmark,
  FolderPlus,
  GitCompare,
  History,
  ListChecks,
  MapPin,
  Plus,
  Trash2,
  Wheat,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { ChartCard, LoadingGrid, MetricTile, PageHeader, StateBanner } from '../components/ui/Common';

export const WorkspacePage: React.FC = () => {
  const { filterOptions, applyWorkspaceFilters, setActivePage, setPendingComparison } = useApp();
  const {
    workspaceLoading,
    workspaceError,
    refreshWorkspace,
    savedCommodities,
    toggleSavedCommodity,
    savedMarkets,
    toggleSavedMarket,
    watchlists,
    watchlistItemsByList,
    createWatchlist,
    deleteWatchlist,
    loadWatchlistItems,
    addWatchlistItem,
    removeWatchlistItem,
    savedComparisons,
    deleteComparison,
    analysisHistory,
    deleteAnalysisRun,
  } = useAuth();

  const [newListName, setNewListName] = useState('');
  const [newListDesc, setNewListDesc] = useState('');
  const [selectedWatchlistId, setSelectedWatchlistId] = useState<string>('');
  const [itemCommodity, setItemCommodity] = useState('Tomato');
  const [itemState, setItemState] = useState('');
  const [itemMarket, setItemMarket] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (watchlists.length > 0 && !watchlists.some((w) => w.id === selectedWatchlistId)) {
      setSelectedWatchlistId(watchlists[0].id);
    } else if (watchlists.length === 0) {
      setSelectedWatchlistId('');
    }
  }, [watchlists, selectedWatchlistId]);

  useEffect(() => {
    if (selectedWatchlistId && !watchlistItemsByList[selectedWatchlistId]) {
      loadWatchlistItems(selectedWatchlistId).catch(() => {});
    }
  }, [selectedWatchlistId, watchlistItemsByList, loadWatchlistItems]);

  const handleCreateWatchlist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newListName.trim()) return;
    setBusy(true);
    setActionError(null);
    try {
      const created = await createWatchlist({ name: newListName, description: newListDesc });
      setNewListName('');
      setNewListDesc('');
      setSelectedWatchlistId(created.id);
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleAddWatchlistItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWatchlistId || !itemCommodity.trim()) return;
    setBusy(true);
    setActionError(null);
    try {
      await addWatchlistItem({
        watchlist_id: selectedWatchlistId,
        commodity_name: itemCommodity,
        state: itemState || null,
        market_name: itemMarket || null,
      });
      setItemMarket('');
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const activeWatchlistItems = selectedWatchlistId ? watchlistItemsByList[selectedWatchlistId] ?? [] : [];

  return (
    <div className="space-y-6">
      <PageHeader
        section="Workspace & Account"
        title="My Saved Workspace"
        description="Your private MandiPulse workspace backed by Supabase PostgreSQL and Row Level Security. Launch saved commodities, mandis, watchlists, market comparisons, and analytical runs."
      />

      {workspaceLoading && <LoadingGrid rows={2} />}
      {workspaceError && (
        <StateBanner type="error" title="Could not load workspace" message={workspaceError} onRetry={refreshWorkspace} />
      )}
      {actionError && <StateBanner type="error" title="Action failed" message={actionError} />}

      {!workspaceLoading && (
        <>
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-5">
            <MetricTile label="Saved Commodities" value={String(savedCommodities.length)} detail="Bookmarked crops" />
            <MetricTile label="Saved Mandis" value={String(savedMarkets.length)} detail="Bookmarked APMC yards" />
            <MetricTile label="Watchlists" value={String(watchlists.length)} detail="Custom market lists" />
            <MetricTile label="Saved Comparisons" value={String(savedComparisons.length)} detail="Multi-mandi setups" />
            <MetricTile label="Analysis Runs" value={String(analysisHistory.length)} detail="Saved ML & trend logs" />
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Saved Commodities */}
            <ChartCard
              title="Favourite Commodities"
              subtitle="Click a crop to inspect its historical pricing in Commodity Intelligence"
              headerRight={<Wheat className="h-4 w-4 text-[var(--mp-accent)]" />}
            >
              {savedCommodities.length === 0 ? (
                <p className="text-xs text-[var(--mp-text-muted)] py-4">
                  No saved commodities yet. Open Commodity Intelligence and click “Save Commodity”.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--mp-border)]">
                  {savedCommodities.map((c) => (
                    <li key={c.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          applyWorkspaceFilters({ commodity: c.commodity_name });
                          setActivePage('commodity-intelligence');
                        }}
                        className="flex items-center gap-2 font-medium text-[var(--mp-text)] hover:text-[var(--mp-accent)] cursor-pointer"
                      >
                        <Bookmark className="h-3.5 w-3.5 text-[var(--mp-accent)]" />
                        <span>{c.commodity_name}</span>
                        <ArrowUpRight className="h-3 w-3 opacity-60" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleSavedCommodity(c.commodity_name)}
                        aria-label={`Remove ${c.commodity_name}`}
                        className="rounded p-1 text-[var(--mp-text-muted)] hover:bg-[var(--mp-surface-alt)] hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </ChartCard>

            {/* Saved Markets */}
            <ChartCard
              title="Favourite Mandis"
              subtitle="Bookmarked APMC wholesale markets across India"
              headerRight={<MapPin className="h-4 w-4 text-[var(--mp-accent)]" />}
            >
              {savedMarkets.length === 0 ? (
                <p className="text-xs text-[var(--mp-text-muted)] py-4">
                  No saved mandis yet. Bookmark any market row inside National Market Explorer.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--mp-border)]">
                  {savedMarkets.map((m) => (
                    <li key={m.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          applyWorkspaceFilters({
                            state: m.state,
                            district: m.district || 'All',
                            market: m.market_name,
                          });
                          setActivePage('national-explorer');
                        }}
                        className="text-left hover:text-[var(--mp-accent)] cursor-pointer"
                      >
                        <div className="font-medium text-[var(--mp-text)] flex items-center gap-1.5">
                          <span>{m.market_name}</span>
                          <ArrowUpRight className="h-3 w-3 opacity-60" />
                        </div>
                        <div className="text-[11px] text-[var(--mp-text-muted)]">
                          {m.district ? `${m.district} · ` : ''}
                          {m.state}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          toggleSavedMarket({
                            state: m.state,
                            district: m.district,
                            market_name: m.market_name,
                          })
                        }
                        aria-label={`Remove ${m.market_name}`}
                        className="rounded p-1 text-[var(--mp-text-muted)] hover:bg-[var(--mp-surface-alt)] hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </ChartCard>
          </div>

          {/* Watchlists & Items */}
          <ChartCard
            title="Market Watchlists"
            subtitle="Group commodities and mandis into focused monitoring lists"
            headerRight={<ListChecks className="h-4 w-4 text-[var(--mp-accent)]" />}
          >
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-5">
                <form onSubmit={handleCreateWatchlist} className="space-y-2.5 rounded-lg border border-[var(--mp-border)] bg-[var(--mp-surface-alt)] p-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--mp-text)]">
                    <FolderPlus className="h-3.5 w-3.5 text-[var(--mp-accent)]" />
                    <span>Create Watchlist</span>
                  </div>
                  <input
                    type="text"
                    required
                    value={newListName}
                    onChange={(e) => setNewListName(e.target.value)}
                    placeholder="Watchlist name (e.g. Rabi Pulses)"
                    aria-label="New watchlist name"
                    className="w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-2.5 py-1.5 text-xs text-[var(--mp-text)]"
                  />
                  <input
                    type="text"
                    value={newListDesc}
                    onChange={(e) => setNewListDesc(e.target.value)}
                    placeholder="Optional description"
                    aria-label="New watchlist description"
                    className="w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-2.5 py-1.5 text-xs text-[var(--mp-text)]"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[var(--mp-accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--mp-accent-hover)] disabled:opacity-50 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Create Watchlist</span>
                  </button>
                </form>

                <ul className="space-y-1.5">
                  {watchlists.map((w) => {
                    const active = w.id === selectedWatchlistId;
                    return (
                      <li
                        key={w.id}
                        className={`flex items-center justify-between rounded-md border px-3 py-2 text-xs ${
                          active
                            ? 'border-[var(--mp-accent)] bg-[var(--mp-sidebar)]'
                            : 'border-[var(--mp-border)] bg-[var(--mp-bg)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedWatchlistId(w.id)}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="font-semibold text-[var(--mp-text)] truncate">{w.name}</div>
                          {w.description && (
                            <div className="text-[11px] text-[var(--mp-text-muted)] truncate">{w.description}</div>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteWatchlist(w.id)}
                          aria-label={`Delete watchlist ${w.name}`}
                          className="ml-2 rounded p-1 text-[var(--mp-text-muted)] hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    );
                  })}
                  {watchlists.length === 0 && (
                    <li className="text-xs text-[var(--mp-text-muted)] py-2">
                      No watchlists created yet.
                    </li>
                  )}
                </ul>
              </div>

              <div className="space-y-4 lg:col-span-7">
                {selectedWatchlistId ? (
                  <>
                    <form
                      onSubmit={handleAddWatchlistItem}
                      className="grid grid-cols-1 gap-2 rounded-lg border border-[var(--mp-border)] bg-[var(--mp-surface-alt)] p-3.5 sm:grid-cols-4"
                    >
                      <select
                        aria-label="Watchlist commodity"
                        value={itemCommodity}
                        onChange={(e) => setItemCommodity(e.target.value)}
                        className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-2 py-1.5 text-xs"
                      >
                        {(filterOptions.commodities.length
                          ? filterOptions.commodities
                          : [{ commodity: 'Tomato' }, { commodity: 'Onion' }, { commodity: 'Wheat' }]
                        ).map((c) => (
                          <option key={c.commodity} value={c.commodity}>
                            {c.commodity}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label="Watchlist state"
                        value={itemState}
                        onChange={(e) => setItemState(e.target.value)}
                        className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-2 py-1.5 text-xs"
                      >
                        <option value="">Any State</option>
                        {filterOptions.states.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={itemMarket}
                        onChange={(e) => setItemMarket(e.target.value)}
                        placeholder="Optional market"
                        aria-label="Watchlist market"
                        className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="rounded-md bg-[var(--mp-accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--mp-accent-hover)] disabled:opacity-50 cursor-pointer"
                      >
                        Add Item
                      </button>
                    </form>

                    {activeWatchlistItems.length === 0 ? (
                      <p className="text-xs text-[var(--mp-text-muted)] py-3">
                        This watchlist has no items yet. Add a commodity or market above.
                      </p>
                    ) : (
                      <ul className="divide-y divide-[var(--mp-border)]">
                        {activeWatchlistItems.map((item) => (
                          <li key={item.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                            <button
                              type="button"
                              onClick={() => {
                                applyWorkspaceFilters({
                                  commodity: item.commodity_name,
                                  state: item.state || 'All',
                                  market: item.market_name || 'All',
                                });
                                setActivePage('commodity-intelligence');
                              }}
                              className="text-left hover:text-[var(--mp-accent)] cursor-pointer"
                            >
                              <div className="font-medium text-[var(--mp-text)]">{item.commodity_name}</div>
                              <div className="text-[11px] text-[var(--mp-text-muted)]">
                                {[item.market_name, item.state].filter(Boolean).join(' · ') || 'National scope'}
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => removeWatchlistItem(item.id, selectedWatchlistId)}
                              aria-label={`Remove ${item.commodity_name} from watchlist`}
                              className="rounded p-1 text-[var(--mp-text-muted)] hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-[var(--mp-text-muted)] py-4">
                    Select or create a watchlist on the left to manage tracked commodities and mandis.
                  </p>
                )}
              </div>
            </div>
          </ChartCard>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Saved Comparisons */}
            <ChartCard
              title="Saved Market Comparisons"
              subtitle="Re-open multi-mandi price comparisons with exact dates and markets"
              headerRight={<GitCompare className="h-4 w-4 text-[var(--mp-accent)]" />}
            >
              {savedComparisons.length === 0 ? (
                <p className="text-xs text-[var(--mp-text-muted)] py-4">
                  No saved comparisons yet. Use “Save Comparison” in Market Comparison.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--mp-border)]">
                  {savedComparisons.map((c) => (
                    <li key={c.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setPendingComparison(c.comparison_configuration);
                          setActivePage('market-comparison');
                        }}
                        className="text-left hover:text-[var(--mp-accent)] cursor-pointer"
                      >
                        <div className="font-semibold text-[var(--mp-text)] flex items-center gap-1.5">
                          <span>{c.comparison_name}</span>
                          <ArrowUpRight className="h-3 w-3 opacity-60" />
                        </div>
                        <div className="text-[11px] text-[var(--mp-text-muted)]">
                          {c.comparison_configuration.commodity} · {c.comparison_configuration.state} ·{' '}
                          {c.comparison_configuration.startDate} to {c.comparison_configuration.endDate}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteComparison(c.id)}
                        aria-label={`Delete comparison ${c.comparison_name}`}
                        className="rounded p-1 text-[var(--mp-text-muted)] hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </ChartCard>

            {/* Analysis History */}
            <ChartCard
              title="Analytical & ML Run History"
              subtitle="Saved forecasting and ML evaluation configurations"
              headerRight={<History className="h-4 w-4 text-[var(--mp-accent)]" />}
            >
              {analysisHistory.length === 0 ? (
                <p className="text-xs text-[var(--mp-text-muted)] py-4">
                  No saved runs yet. Click “Save Run” in Price Prediction or ML Model Laboratory.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--mp-border)]">
                  {analysisHistory.map((h) => {
                    const cfg = h.analysis_configuration as Record<string, unknown>;
                    return (
                      <li key={h.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold text-[var(--mp-text)] truncate">{h.analysis_type}</div>
                          <div className="text-[11px] text-[var(--mp-text-muted)] truncate">
                            {String(cfg.commodity ?? 'All')} · {String(cfg.state ?? 'All')} ·{' '}
                            {new Date(h.created_at).toLocaleDateString()}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => deleteAnalysisRun(h.id)}
                          aria-label="Delete analysis history item"
                          className="rounded p-1 text-[var(--mp-text-muted)] hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </ChartCard>
          </div>
        </>
      )}
    </div>
  );
};
