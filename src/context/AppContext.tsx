import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { FilterOptions, GlobalFilters, NavPageId } from '../types/mandipulse';

interface AppContextValue {
  theme: 'light' | 'dark';
  setTheme: React.Dispatch<React.SetStateAction<'light' | 'dark'>>;
  toggleTheme: () => void;
  activePage: NavPageId;
  setActivePage: (page: NavPageId) => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (v: boolean) => void;
  filters: GlobalFilters;
  updateFilter: <K extends keyof GlobalFilters>(key: K, value: GlobalFilters[K]) => void;
  applyWorkspaceFilters: (patch: Partial<GlobalFilters>) => void;
  resetFilters: () => void;
  filterOptions: FilterOptions;
  aiDrawerOpen: boolean;
  setAiDrawerOpen: (v: boolean) => void;
  dataFreshness: { maxDate: string; totalCleaned: number } | null;
  setDataFreshness: (v: { maxDate: string; totalCleaned: number }) => void;
  pendingComparison: {
    commodity: string;
    state: string;
    startDate: string;
    endDate: string;
    markets: string[];
  } | null;
  setPendingComparison: React.Dispatch<
    React.SetStateAction<{
      commodity: string;
      state: string;
      startDate: string;
      endDate: string;
      markets: string[];
    } | null>
  >;
}

const DEFAULT_FILTERS: GlobalFilters = {
  state: 'All',
  district: 'All',
  market: 'All',
  commodity: 'All',
  variety: 'All',
  grade: 'All',
  startDate: '2001-01-10',
  endDate: '2026-04-21',
  search: '',
};

const VALID_PAGES: NavPageId[] = [
  'overview',
  'national-explorer',
  'commodity-intelligence',
  'price-trends',
  'market-comparison',
  'geographic-intelligence',
  'seasonal-analytics',
  'market-clustering',
  'anomaly-detection',
  'price-prediction',
  'msp-intelligence',
  'arrivals-supply',
  'commodity-relationships',
  'data-exploration',
  'data-quality',
  'ml-laboratory',
  'reports-exports',
  'about',
  'workspace',
  'account',
];

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('mandipulse-theme');
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // ignore storage error
    }
    return 'light';
  });

  const [activePage, setActivePageState] = useState<NavPageId>(() => {
    const hash = window.location.hash.replace('#', '') as NavPageId;
    return VALID_PAGES.includes(hash) ? hash : 'overview';
  });

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [filters, setFilters] = useState<GlobalFilters>(DEFAULT_FILTERS);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [dataFreshness, setDataFreshness] = useState<{ maxDate: string; totalCleaned: number } | null>(null);
  const [pendingComparison, setPendingComparison] = useState<AppContextValue['pendingComparison']>(null);

  const [filterOptions, setFilterOptions] = useState<FilterOptions>({
    states: [],
    districts: [],
    markets: [],
    commodities: [],
    varieties: [],
    grades: [],
    minDate: '2001-01-10',
    maxDate: '2026-04-21',
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('mandipulse-theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const setActivePage = useCallback((page: NavPageId) => {
    setActivePageState(page);
    window.location.hash = page;
  }, []);

  useEffect(() => {
    const onHash = () => {
      const rawHash = window.location.hash.replace('#', '');
      if (rawHash.includes('type=recovery')) {
        setActivePageState('account');
        return;
      }
      const hash = rawHash as NavPageId;
      if (VALID_PAGES.includes(hash)) {
        setActivePageState(hash);
      }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const qs = new URLSearchParams({
      state: filters.state,
      district: filters.district,
      commodity: filters.commodity,
    });
    fetch(`/api/filters?${qs.toString()}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setFilterOptions(data);
      })
      .catch(() => {
        // aborted or transient
      });
    return () => controller.abort();
  }, [filters.state, filters.district, filters.commodity]);

  const updateFilter = useCallback(<K extends keyof GlobalFilters>(key: K, value: GlobalFilters[K]) => {
    setFilters((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'state') {
        next.district = 'All';
        next.market = 'All';
      }
      if (key === 'district') {
        next.market = 'All';
      }
      if (key === 'commodity') {
        next.variety = 'All';
        next.grade = 'All';
      }
      return next;
    });
  }, []);

  const applyWorkspaceFilters = useCallback((patch: Partial<GlobalFilters>) => {
    setFilters((prev) => ({
      ...prev,
      ...patch,
    }));
  }, []);

  const resetFilters = useCallback(() => {
    setFilters(DEFAULT_FILTERS);
  }, []);

  return (
    <AppContext.Provider
      value={{
        theme,
        setTheme,
        toggleTheme,
        activePage,
        setActivePage,
        sidebarCollapsed,
        setSidebarCollapsed,
        filters,
        updateFilter,
        applyWorkspaceFilters,
        resetFilters,
        filterOptions,
        aiDrawerOpen,
        setAiDrawerOpen,
        dataFreshness,
        setDataFreshness,
        pendingComparison,
        setPendingComparison,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
