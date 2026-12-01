import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { getSupabaseClient, isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  addWatchlistItem as apiAddWatchlistItem,
  createWatchlist as apiCreateWatchlist,
  deleteAnalysisHistoryEntry,
  deleteSavedComparison,
  deleteWatchlist as apiDeleteWatchlist,
  fetchAnalysisHistory,
  fetchProfile,
  fetchSavedCommodities,
  fetchSavedComparisons,
  fetchSavedMarkets,
  fetchUserPreferences,
  fetchWatchlistItems,
  fetchWatchlists,
  recordAnalysisHistory,
  removeSavedCommodity,
  removeSavedMarket,
  removeWatchlistItem as apiRemoveWatchlistItem,
  saveCommodity as apiSaveCommodity,
  saveComparison as apiSaveComparison,
  saveMarket as apiSaveMarket,
  updateUserProfile,
  upsertUserPreferences,
  type AnalysisHistoryEntry,
  type SavedCommodity,
  type SavedComparison,
  type SavedMarket,
  type UserPreferences,
  type UserProfile,
  type Watchlist,
  type WatchlistItem,
} from '../services/workspaceService';
import { useApp } from './AppContext';

export type AuthModalMode = 'login' | 'register' | 'forgot' | 'reset';

interface AuthContextValue {
  configured: boolean;
  session: Session | null;
  user: User | null;
  loading: boolean;
  workspaceLoading: boolean;
  workspaceError: string | null;
  recoveryMode: boolean;
  setRecoveryMode: (v: boolean) => void;
  profile: UserProfile | null;
  preferences: UserPreferences | null;
  savedCommodities: SavedCommodity[];
  savedMarkets: SavedMarket[];
  watchlists: Watchlist[];
  watchlistItemsByList: Record<string, WatchlistItem[]>;
  savedComparisons: SavedComparison[];
  analysisHistory: AnalysisHistoryEntry[];
  authModalOpen: boolean;
  authModalMode: AuthModalMode;
  authModalReason: string | null;
  openAuthModal: (mode?: AuthModalMode, reason?: string) => void;
  closeAuthModal: () => void;
  signUp: (input: { email: string; password: string; fullName: string }) => Promise<{
    needsEmailVerification: boolean;
    message: string;
  }>;
  signIn: (input: { email: string; password: string }) => Promise<void>;
  signOut: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
  saveProfile: (input: { full_name: string | null; avatar_url: string | null }) => Promise<UserProfile>;
  updatePreferences: (prefs: {
    theme?: 'light' | 'dark';
    default_state?: string;
    default_commodity?: string;
    dashboard_settings?: Record<string, unknown>;
  }) => Promise<UserPreferences>;
  refreshWorkspace: () => Promise<void>;
  toggleSavedCommodity: (commodityName: string) => Promise<boolean>;
  isCommoditySaved: (commodityName: string) => boolean;
  toggleSavedMarket: (input: { state: string; district: string; market_name: string }) => Promise<boolean>;
  isMarketSaved: (state: string, marketName: string) => boolean;
  createWatchlist: (input: { name: string; description?: string }) => Promise<Watchlist>;
  deleteWatchlist: (id: string) => Promise<void>;
  loadWatchlistItems: (watchlistId: string) => Promise<WatchlistItem[]>;
  addWatchlistItem: (input: {
    watchlist_id: string;
    commodity_name: string;
    market_name?: string | null;
    state?: string | null;
  }) => Promise<WatchlistItem>;
  removeWatchlistItem: (id: string, watchlistId: string) => Promise<void>;
  saveComparison: (
    name: string,
    config: SavedComparison['comparison_configuration']
  ) => Promise<SavedComparison>;
  deleteComparison: (id: string) => Promise<void>;
  saveAnalysisRun: (
    analysisType: string,
    config: Record<string, unknown>
  ) => Promise<AnalysisHistoryEntry>;
  deleteAnalysisRun: (id: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { theme, setTheme, applyWorkspaceFilters, setActivePage } = useApp();

  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [workspaceLoading, setWorkspaceLoading] = useState<boolean>(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [recoveryMode, setRecoveryMode] = useState<boolean>(false);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [savedCommodities, setSavedCommodities] = useState<SavedCommodity[]>([]);
  const [savedMarkets, setSavedMarkets] = useState<SavedMarket[]>([]);
  const [watchlists, setWatchlists] = useState<Watchlist[]>([]);
  const [watchlistItemsByList, setWatchlistItemsByList] = useState<Record<string, WatchlistItem[]>>({});
  const [savedComparisons, setSavedComparisons] = useState<SavedComparison[]>([]);
  const [analysisHistory, setAnalysisHistory] = useState<AnalysisHistoryEntry[]>([]);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>('login');
  const [authModalReason, setAuthModalReason] = useState<string | null>(null);

  const syncedPrefsUserRef = useRef<string | null>(null);
  const appliedDefaultsUserRef = useRef<string | null>(null);

  const clearWorkspaceState = useCallback(() => {
    syncedPrefsUserRef.current = null;
    appliedDefaultsUserRef.current = null;
    setProfile(null);
    setPreferences(null);
    setSavedCommodities([]);
    setSavedMarkets([]);
    setWatchlists([]);
    setWatchlistItemsByList({});
    setSavedComparisons([]);
    setAnalysisHistory([]);
    setWorkspaceError(null);
  }, []);

  const refreshWorkspace = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) return;
    const { data: userRes } = await supabase.auth.getUser();
    if (!userRes.user) {
      clearWorkspaceState();
      return;
    }

    setWorkspaceLoading(true);
    setWorkspaceError(null);
    try {
      const [prof, prefs, comms, mkts, wls, comps, hist] = await Promise.all([
        fetchProfile(),
        fetchUserPreferences(),
        fetchSavedCommodities(),
        fetchSavedMarkets(),
        fetchWatchlists(),
        fetchSavedComparisons(),
        fetchAnalysisHistory(),
      ]);

      setProfile(prof);
      setPreferences(prefs);
      setSavedCommodities(comms);
      setSavedMarkets(mkts);
      setWatchlists(wls);
      setSavedComparisons(comps);
      setAnalysisHistory(hist);

      if (prefs) {
        if (prefs.theme === 'light' || prefs.theme === 'dark') {
          setTheme(prefs.theme);
        }
        if (appliedDefaultsUserRef.current !== userRes.user.id) {
          appliedDefaultsUserRef.current = userRes.user.id;
          const patch: { state?: string; commodity?: string } = {};
          if (prefs.default_state && prefs.default_state !== 'All') {
            patch.state = prefs.default_state;
          }
          if (prefs.default_commodity && prefs.default_commodity !== 'All') {
            patch.commodity = prefs.default_commodity;
          }
          if (Object.keys(patch).length > 0) {
            applyWorkspaceFilters(patch);
          }
        }
      }
      syncedPrefsUserRef.current = userRes.user.id;
    } catch (e) {
      setWorkspaceError((e as Error).message);
    } finally {
      setWorkspaceLoading(false);
    }
  }, [applyWorkspaceFilters, clearWorkspaceState, setTheme]);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted) return;
        setSession(data.session ?? null);
        setUser(data.session?.user ?? null);
        setLoading(false);
        if (data.session?.user) {
          refreshWorkspace();
        }
      })
      .catch(() => {
        if (mounted) setLoading(false);
      });

    const { data: sub } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession ?? null);
      setUser(nextSession?.user ?? null);
      setLoading(false);

      if (event === 'PASSWORD_RECOVERY') {
        setRecoveryMode(true);
        setAuthModalMode('reset');
        setAuthModalOpen(true);
        setActivePage('account');
      }

      if (event === 'SIGNED_OUT' || !nextSession?.user) {
        clearWorkspaceState();
      } else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        refreshWorkspace();
      }
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [clearWorkspaceState, refreshWorkspace, setActivePage]);

  // Persist theme changes to Supabase user_preferences when signed in
  useEffect(() => {
    if (!isSupabaseConfigured || !user || syncedPrefsUserRef.current !== user.id) return;
    if (preferences?.theme === theme) return;
    upsertUserPreferences({ theme })
      .then((updated) => setPreferences(updated))
      .catch(() => {
        // ignore transient network errors during theme toggle
      });
  }, [theme, user, preferences?.theme]);

  const openAuthModal = useCallback((mode: AuthModalMode = 'login', reason?: string) => {
    setAuthModalMode(mode);
    setAuthModalReason(reason ?? null);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
    setAuthModalReason(null);
  }, []);

  const signUp = useCallback(
    async (input: { email: string; password: string; fullName: string }) => {
      const client = getSupabaseClient();
      const { data, error } = await client.auth.signUp({
        email: input.email.trim(),
        password: input.password,
        options: {
          data: { full_name: input.fullName.trim() },
          emailRedirectTo: `${window.location.origin}/#workspace`,
        },
      });
      if (error) throw error;

      const needsEmailVerification = Boolean(data.user && !data.session);
      if (data.session) {
        await refreshWorkspace();
        setAuthModalOpen(false);
      }
      return {
        needsEmailVerification,
        message: needsEmailVerification
          ? 'Registration successful. Please check your email inbox and click the confirmation link before signing in.'
          : 'Welcome to MandiPulse. Your account and personal workspace are ready.',
      };
    },
    [refreshWorkspace]
  );

  const signIn = useCallback(
    async (input: { email: string; password: string }) => {
      const client = getSupabaseClient();
      const { error } = await client.auth.signInWithPassword({
        email: input.email.trim(),
        password: input.password,
      });
      if (error) throw error;
      setAuthModalOpen(false);
      setAuthModalReason(null);
    },
    []
  );

  const signOut = useCallback(async () => {
    const client = getSupabaseClient();
    const { error } = await client.auth.signOut();
    if (error) throw error;
    clearWorkspaceState();
    setRecoveryMode(false);
  }, [clearWorkspaceState]);

  const sendPasswordReset = useCallback(async (email: string) => {
    const client = getSupabaseClient();
    const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/#account`,
    });
    if (error) throw error;
  }, []);

  const updatePassword = useCallback(async (newPassword: string) => {
    const client = getSupabaseClient();
    const { error } = await client.auth.updateUser({ password: newPassword });
    if (error) throw error;
    setRecoveryMode(false);
  }, []);

  const saveProfile = useCallback(
    async (input: { full_name: string | null; avatar_url: string | null }) => {
      const updated = await updateUserProfile(input);
      setProfile(updated);
      return updated;
    },
    []
  );

  const updatePreferences = useCallback(
    async (prefs: {
      theme?: 'light' | 'dark';
      default_state?: string;
      default_commodity?: string;
      dashboard_settings?: Record<string, unknown>;
    }) => {
      const updated = await upsertUserPreferences(prefs);
      setPreferences(updated);
      if (updated.theme === 'light' || updated.theme === 'dark') {
        setTheme(updated.theme);
      }
      return updated;
    },
    [setTheme]
  );

  const isCommoditySaved = useCallback(
    (commodityName: string) =>
      savedCommodities.some((c) => c.commodity_name.toLowerCase() === commodityName.toLowerCase()),
    [savedCommodities]
  );

  const toggleSavedCommodity = useCallback(
    async (commodityName: string) => {
      if (!user) {
        openAuthModal('login', `Sign in to save "${commodityName}" to your favourites.`);
        return false;
      }
      const existing = savedCommodities.find(
        (c) => c.commodity_name.toLowerCase() === commodityName.toLowerCase()
      );
      if (existing) {
        await removeSavedCommodity(existing.id);
        setSavedCommodities((prev) => prev.filter((c) => c.id !== existing.id));
        return false;
      }
      const inserted = await apiSaveCommodity(commodityName);
      setSavedCommodities((prev) => [inserted, ...prev.filter((c) => c.id !== inserted.id)]);
      return true;
    },
    [openAuthModal, savedCommodities, user]
  );

  const isMarketSaved = useCallback(
    (state: string, marketName: string) =>
      savedMarkets.some(
        (m) =>
          m.state.toLowerCase() === state.toLowerCase() &&
          m.market_name.toLowerCase() === marketName.toLowerCase()
      ),
    [savedMarkets]
  );

  const toggleSavedMarket = useCallback(
    async (input: { state: string; district: string; market_name: string }) => {
      if (!user) {
        openAuthModal('login', `Sign in to bookmark "${input.market_name}" (${input.state}).`);
        return false;
      }
      const existing = savedMarkets.find(
        (m) =>
          m.state.toLowerCase() === input.state.toLowerCase() &&
          m.market_name.toLowerCase() === input.market_name.toLowerCase()
      );
      if (existing) {
        await removeSavedMarket(existing.id);
        setSavedMarkets((prev) => prev.filter((m) => m.id !== existing.id));
        return false;
      }
      const inserted = await apiSaveMarket(input);
      setSavedMarkets((prev) => [inserted, ...prev.filter((m) => m.id !== inserted.id)]);
      return true;
    },
    [openAuthModal, savedMarkets, user]
  );

  const createWatchlist = useCallback(
    async (input: { name: string; description?: string }) => {
      const created = await apiCreateWatchlist(input);
      setWatchlists((prev) => [created, ...prev]);
      return created;
    },
    []
  );

  const deleteWatchlist = useCallback(async (id: string) => {
    await apiDeleteWatchlist(id);
    setWatchlists((prev) => prev.filter((w) => w.id !== id));
    setWatchlistItemsByList((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const loadWatchlistItems = useCallback(async (watchlistId: string) => {
    const items = await fetchWatchlistItems(watchlistId);
    setWatchlistItemsByList((prev) => ({ ...prev, [watchlistId]: items }));
    return items;
  }, []);

  const addWatchlistItem = useCallback(
    async (input: {
      watchlist_id: string;
      commodity_name: string;
      market_name?: string | null;
      state?: string | null;
    }) => {
      const created = await apiAddWatchlistItem(input);
      setWatchlistItemsByList((prev) => ({
        ...prev,
        [input.watchlist_id]: [created, ...(prev[input.watchlist_id] ?? [])],
      }));
      return created;
    },
    []
  );

  const removeWatchlistItem = useCallback(async (id: string, watchlistId: string) => {
    await apiRemoveWatchlistItem(id);
    setWatchlistItemsByList((prev) => ({
      ...prev,
      [watchlistId]: (prev[watchlistId] ?? []).filter((item) => item.id !== id),
    }));
  }, []);

  const saveComparison = useCallback(
    async (name: string, config: SavedComparison['comparison_configuration']) => {
      if (!user) {
        openAuthModal('login', 'Sign in to save market comparisons to your workspace.');
        throw new Error('Authentication required');
      }
      const created = await apiSaveComparison({
        comparison_name: name,
        comparison_configuration: config,
      });
      setSavedComparisons((prev) => [created, ...prev]);
      return created;
    },
    [openAuthModal, user]
  );

  const deleteComparison = useCallback(async (id: string) => {
    await deleteSavedComparison(id);
    setSavedComparisons((prev) => prev.filter((c) => c.id !== id));
  }, []);

  const saveAnalysisRun = useCallback(
    async (analysisType: string, config: Record<string, unknown>) => {
      if (!user) {
        openAuthModal('login', 'Sign in to save analytical runs to your history.');
        throw new Error('Authentication required');
      }
      const created = await recordAnalysisHistory({
        analysis_type: analysisType,
        analysis_configuration: config,
      });
      setAnalysisHistory((prev) => [created, ...prev]);
      return created;
    },
    [openAuthModal, user]
  );

  const deleteAnalysisRun = useCallback(async (id: string) => {
    await deleteAnalysisHistoryEntry(id);
    setAnalysisHistory((prev) => prev.filter((h) => h.id !== id));
  }, []);

  return (
    <AuthContext.Provider
      value={{
        configured: isSupabaseConfigured,
        session,
        user,
        loading,
        workspaceLoading,
        workspaceError,
        recoveryMode,
        setRecoveryMode,
        profile,
        preferences,
        savedCommodities,
        savedMarkets,
        watchlists,
        watchlistItemsByList,
        savedComparisons,
        analysisHistory,
        authModalOpen,
        authModalMode,
        authModalReason,
        openAuthModal,
        closeAuthModal,
        signUp,
        signIn,
        signOut,
        sendPasswordReset,
        updatePassword,
        saveProfile,
        updatePreferences,
        refreshWorkspace,
        toggleSavedCommodity,
        isCommoditySaved,
        toggleSavedMarket,
        isMarketSaved,
        createWatchlist,
        deleteWatchlist,
        loadWatchlistItems,
        addWatchlistItem,
        removeWatchlistItem,
        saveComparison,
        deleteComparison,
        saveAnalysisRun,
        deleteAnalysisRun,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
