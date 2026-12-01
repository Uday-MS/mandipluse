import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bookmark,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Database,
  FileDown,
  GitCompare,
  Globe2,
  Info,
  LayoutDashboard,
  LogIn,
  MapPin,
  Menu,
  MessageSquareText,
  Moon,
  Network,
  PackageCheck,
  RotateCcw,
  Scale,
  Search,
  ShieldCheck,
  Sun,
  TrendingUp,
  UserCheck,
  Wheat,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import type { NavPageId } from '../../types/mandipulse';
import { formatCompactCount } from '../../utils/format';

interface NavGroup {
  group: string;
  items: Array<{ id: NavPageId; label: string; icon: React.ComponentType<{ className?: string }> }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    group: 'Market Intelligence',
    items: [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'national-explorer', label: 'National Market Explorer', icon: Globe2 },
      { id: 'commodity-intelligence', label: 'Commodity Intelligence', icon: Wheat },
      { id: 'price-trends', label: 'Price Trends', icon: TrendingUp },
      { id: 'market-comparison', label: 'Market Comparison', icon: GitCompare },
      { id: 'geographic-intelligence', label: 'Geographic Intelligence', icon: MapPin },
    ],
  },
  {
    group: 'Analytical & ML Labs',
    items: [
      { id: 'seasonal-analytics', label: 'Seasonal Analytics', icon: CalendarDays },
      { id: 'market-clustering', label: 'Market Clustering', icon: Network },
      { id: 'anomaly-detection', label: 'Anomaly Detection', icon: AlertTriangle },
      { id: 'price-prediction', label: 'Price Prediction', icon: Activity },
      { id: 'ml-laboratory', label: 'ML Model Laboratory', icon: Cpu },
    ],
  },
  {
    group: 'Supply, Policy & Network',
    items: [
      { id: 'msp-intelligence', label: 'MSP Intelligence', icon: Scale },
      { id: 'arrivals-supply', label: 'Arrivals & Supply Analytics', icon: PackageCheck },
      { id: 'commodity-relationships', label: 'Commodity Relationships', icon: BarChart3 },
    ],
  },
  {
    group: 'Data & Platform',
    items: [
      { id: 'data-exploration', label: 'Data Exploration', icon: Database },
      { id: 'data-quality', label: 'Data Quality Center', icon: ShieldCheck },
      { id: 'reports-exports', label: 'Reports & Exports', icon: FileDown },
      { id: 'about', label: 'About MandiPulse', icon: Info },
    ],
  },
  {
    group: 'Workspace & Account',
    items: [
      { id: 'workspace', label: 'My Workspace', icon: Bookmark },
      { id: 'account', label: 'Account & Preferences', icon: UserCheck },
    ],
  },
];

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    theme,
    toggleTheme,
    activePage,
    setActivePage,
    sidebarCollapsed,
    setSidebarCollapsed,
    filters,
    updateFilter,
    resetFilters,
    filterOptions,
    setAiDrawerOpen,
    dataFreshness,
  } = useApp();
  const { user, profile, openAuthModal } = useAuth();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (filters.search.trim()) {
      const q = filters.search.trim().toLowerCase();
      const matchedCommodity = filterOptions.commodities.find((c) =>
        c.commodity.toLowerCase().includes(q)
      );
      const matchedState = filterOptions.states.find((s) => s.toLowerCase() === q);
      if (matchedState) {
        updateFilter('state', matchedState);
        setActivePage('national-explorer');
      } else if (matchedCommodity) {
        updateFilter('commodity', matchedCommodity.commodity);
        setActivePage('commodity-intelligence');
      } else {
        setActivePage('data-exploration');
      }
    }
  };

  const hasActiveFilter =
    filters.state !== 'All' ||
    filters.commodity !== 'All' ||
    filters.startDate !== '2001-01-10' ||
    filters.endDate !== '2026-04-21' ||
    filters.search !== '';

  const SidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between border-b border-[var(--mp-border)] px-4">
        <button
          type="button"
          onClick={() => {
            setActivePage('overview');
            setMobileMenuOpen(false);
          }}
          className="flex items-center gap-2.5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mp-accent)] rounded-md"
        >
          <svg
            width="28"
            height="28"
            viewBox="0 0 28 28"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect width="28" height="28" rx="6" fill="var(--mp-accent)" />
            <path
              d="M7 18.5L11.5 13.5L15 16L21 9.5"
              stroke="#FFFFFF"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M17.5 9.5H21V13"
              stroke="#FFFFFF"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          {!sidebarCollapsed && (
            <span className="font-display text-lg font-bold tracking-tight text-[var(--mp-text)] whitespace-nowrap">
              MandiPulse
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="hidden lg:inline-flex rounded-md p-1.5 text-[var(--mp-text-muted)] hover:bg-[var(--mp-surface)] hover:text-[var(--mp-text)] cursor-pointer"
        >
          {sidebarCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden rounded-md p-1.5 text-[var(--mp-text-muted)] hover:bg-[var(--mp-surface)] cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-3" aria-label="MandiPulse modules">
        {NAV_GROUPS.map((grp) => (
          <div key={grp.group}>
            {!sidebarCollapsed && (
              <div className="mb-1 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--mp-text-muted)]">
                {grp.group}
              </div>
            )}
            <ul className="space-y-0.5">
              {grp.items.map((item) => {
                const Icon = item.icon;
                const active = activePage === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setActivePage(item.id);
                        setMobileMenuOpen(false);
                      }}
                      title={sidebarCollapsed ? item.label : undefined}
                      aria-current={active ? 'page' : undefined}
                      className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[12.5px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[var(--mp-accent)] text-white'
                          : 'text-[var(--mp-text)] hover:bg-[var(--mp-surface)]/80'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {!sidebarCollapsed && (
        <div className="border-t border-[var(--mp-border)] px-4 py-2.5 text-[11px] text-[var(--mp-text-muted)]">
          <div className="font-medium text-[var(--mp-text)]">AGMARKNET · UPAG India</div>
          <div className="mt-0.5 font-mono tabular-nums">
            {dataFreshness
              ? `${formatCompactCount(dataFreshness.totalCleaned)} rows · ${dataFreshness.maxDate}`
              : 'DuckDB Analytical Engine'}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[var(--mp-bg)] text-[var(--mp-text)]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col lg:shrink-0 border-r border-[var(--mp-border)] bg-[var(--mp-sidebar)] transition-[width] duration-200 ${
          sidebarCollapsed ? 'lg:w-[68px]' : 'lg:w-[260px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{SidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/40" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 w-72 border-r border-[var(--mp-border)] bg-[var(--mp-sidebar)]">
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 border-b border-[var(--mp-border)] bg-[var(--mp-surface)]/95 backdrop-blur-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 lg:px-6">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden rounded-md border border-[var(--mp-border)] p-2 text-[var(--mp-text)] cursor-pointer"
              >
                <Menu className="h-4 w-4" />
              </button>

              <form onSubmit={handleSearchSubmit} className="relative w-56 sm:w-72">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[var(--mp-text-muted)]" />
                <input
                  type="search"
                  value={filters.search}
                  onChange={(e) => updateFilter('search', e.target.value)}
                  placeholder="Search commodity or mandi..."
                  aria-label="Search commodities and markets"
                  className="w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] py-1.5 pl-8 pr-3 text-xs text-[var(--mp-text)] placeholder:text-[var(--mp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--mp-accent)]"
                />
              </form>
            </div>

            {/* Global Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Global State Filter"
                value={filters.state}
                onChange={(e) => updateFilter('state', e.target.value)}
                className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2.5 py-1.5 text-xs text-[var(--mp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--mp-accent)]"
              >
                <option value="All">All States (India)</option>
                {filterOptions.states.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              <select
                aria-label="Global Commodity Filter"
                value={filters.commodity}
                onChange={(e) => updateFilter('commodity', e.target.value)}
                className="max-w-[170px] rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2.5 py-1.5 text-xs text-[var(--mp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--mp-accent)]"
              >
                <option value="All">All Commodities</option>
                {filterOptions.commodities.slice(0, 80).map((c) => (
                  <option key={c.commodity} value={c.commodity}>
                    {c.commodity}
                  </option>
                ))}
              </select>

              <div className="hidden xl:flex items-center gap-1.5 text-xs">
                <input
                  type="date"
                  aria-label="Filter start date"
                  value={filters.startDate}
                  min={filterOptions.minDate}
                  max={filters.endDate}
                  onChange={(e) => updateFilter('startDate', e.target.value)}
                  className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2 py-1 text-xs font-mono text-[var(--mp-text)]"
                />
                <span className="text-[var(--mp-text-muted)]">–</span>
                <input
                  type="date"
                  aria-label="Filter end date"
                  value={filters.endDate}
                  min={filters.startDate}
                  max={filterOptions.maxDate}
                  onChange={(e) => updateFilter('endDate', e.target.value)}
                  className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-2 py-1 text-xs font-mono text-[var(--mp-text)]"
                />
              </div>

              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={resetFilters}
                  title="Clear all global filters"
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface-alt)] px-2.5 py-1.5 text-xs font-medium text-[var(--mp-text)] hover:opacity-85 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset</span>
                </button>
              )}

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
                title={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
                className="inline-flex items-center justify-center rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] p-1.5 text-[var(--mp-text)] hover:bg-[var(--mp-surface-alt)] cursor-pointer"
              >
                {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
              </button>

              <button
                type="button"
                onClick={() => setAiDrawerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--mp-accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--mp-accent-hover)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <MessageSquareText className="h-3.5 w-3.5" />
                <span>Ask AI</span>
              </button>

              {user ? (
                <button
                  type="button"
                  onClick={() => setActivePage('account')}
                  title={user.email ?? 'Account'}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface-alt)] px-3 py-1.5 text-xs font-medium text-[var(--mp-text)] hover:opacity-85 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <UserCheck className="h-3.5 w-3.5 text-[var(--mp-accent)]" />
                  <span className="max-w-[110px] truncate">
                    {profile?.full_name || user.email?.split('@')[0] || 'Account'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => openAuthModal('login')}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-3 py-1.5 text-xs font-medium text-[var(--mp-text)] hover:bg-[var(--mp-surface-alt)] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  <span>Sign In</span>
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Main Content Viewport */}
        <main className="mx-auto w-full max-w-[1520px] flex-1 px-4 py-6 lg:px-8">{children}</main>

        {/* Quiet Footer */}
        <footer className="border-t border-[var(--mp-border)] bg-[var(--mp-surface)] px-6 py-3.5 text-xs text-[var(--mp-text-muted)]">
          <div className="mx-auto flex max-w-[1520px] flex-wrap items-center justify-between gap-2">
            <span>
              MandiPulse · Source: AGMARKNET (2001–2026) &amp; UPAG / CACP (GODL-India)
            </span>
            <span className="font-mono tabular-nums">
              {dataFreshness ? `Latest Observation: ${dataFreshness.maxDate}` : 'Analytical Warehouse Active'}
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
};
