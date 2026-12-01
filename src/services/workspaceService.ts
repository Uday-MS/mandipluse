import { getSupabaseClient } from '../lib/supabase';

export interface UserProfile {
  id: string;
  full_name: string | null;
  email: string | null;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface SavedCommodity {
  id: string;
  user_id: string;
  commodity_name: string;
  created_at: string;
}

export interface SavedMarket {
  id: string;
  user_id: string;
  state: string;
  district: string;
  market_name: string;
  created_at: string;
}

export interface UserPreferences {
  id: string;
  user_id: string;
  theme: 'light' | 'dark';
  default_state: string;
  default_commodity: string;
  dashboard_settings: Record<string, unknown>;
  updated_at: string;
}

export interface Watchlist {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  created_at: string;
}

export interface WatchlistItem {
  id: string;
  watchlist_id: string;
  commodity_name: string;
  market_name: string | null;
  state: string | null;
  created_at: string;
}

export interface SavedComparison {
  id: string;
  user_id: string;
  comparison_name: string;
  comparison_configuration: {
    commodity: string;
    state: string;
    startDate: string;
    endDate: string;
    markets: string[];
  };
  created_at: string;
}

export interface AnalysisHistoryEntry {
  id: string;
  user_id: string;
  analysis_type: string;
  analysis_configuration: Record<string, unknown>;
  created_at: string;
}

/**
 * Resolves the verified authenticated user from the current Supabase session JWT.
 * Never trusts user IDs supplied via UI state or parameters.
 */
async function requireAuthenticatedUserId(): Promise<string> {
  const client = getSupabaseClient();
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) {
    throw new Error('Authentication required. Please sign in to continue.');
  }
  return data.user.id;
}

export async function fetchProfile(): Promise<UserProfile | null> {
  const client = getSupabaseClient();
  const userId = await requireAuthenticatedUserId();
  const { data, error } = await client
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw error;
  return data as UserProfile | null;
}

export async function updateUserProfile(updates: {
  full_name: string | null;
  avatar_url: string | null;
}): Promise<UserProfile> {
  const client = getSupabaseClient();
  const userId = await requireAuthenticatedUserId();
  const { data, error } = await client
    .from('profiles')
    .update({
      full_name: updates.full_name?.trim() || null,
      avatar_url: updates.avatar_url?.trim() || null,
    })
    .eq('id', userId)
    .select('*')
    .single();
  if (error) throw error;
  return data as UserProfile;
}

export async function fetchUserPreferences(): Promise<UserPreferences | null> {
  const client = getSupabaseClient();
  const userId = await requireAuthenticatedUserId();
  const { data, error } = await client
    .from('user_preferences')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data as UserPreferences | null;
}

export async function upsertUserPreferences(prefs: {
  theme?: 'light' | 'dark';
  default_state?: string;
  default_commodity?: string;
  dashboard_settings?: Record<string, unknown>;
}): Promise<UserPreferences> {
  const client = getSupabaseClient();
  const userId = await requireAuthenticatedUserId();
  const { data, error } = await client
    .from('user_preferences')
    .upsert(
      {
        user_id: userId,
        ...prefs,
      },
      { onConflict: 'user_id' }
    )
    .select('*')
    .single();
  if (error) throw error;
  return data as UserPreferences;
}

export async function fetchSavedCommodities(): Promise<SavedCommodity[]> {
  const client = getSupabaseClient();
  const userId = await requireAuthenticatedUserId();
  const { data, error } = await client
    .from('saved_commodities')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as SavedCommodity[];
}

export async function saveCommodity(commodityName: string): Promise<SavedCommodity> {
  const client = getSupabaseClient();
  const userId = await requireAuthenticatedUserId();
  const { data, error } = await client
    .from('saved_commodities')
    .upsert(
      { user_id: userId, commodity_name: commodityName.trim() },
      { onConflict: 'user_id,commodity_name' }
    )
    .select('*')
    .single();
  if (error) throw error;
  return data as SavedCommodity;
}

export async function removeSavedCommodity(id: string): Promise<void> {
  const client = getSupabaseClient();
  const userId = await requireAuthenticatedUserId();
  const { error } = await client
    .from('saved_commodities')
    .delete()
    .eq('id', id)
    .eq('user_id', userId);
  if (error) throw error;
}

export async function fetchSavedMarkets(): Promise<SavedMarket[]> {
  const client = getSupabaseClient();
  const userId = await requireAuthenticatedUserId();
  const { data, error } = await client
    .from('saved_markets')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as SavedMarket[];
}

export async function saveMarket(input: {
  state: string;
  district: string;
  market_name: string;
}): Promise<SavedMarket> {
  const client = getSupabaseClient();
  const userId = await requireAuthenticatedUserId();
  const { data, error } = await client
    .from('saved_markets')
    .upsert(
      {
        user_id: userId,
        state: input.state.trim(),
        district: input.district.trim(),
        market_name: input.market_name.trim(),
      },
      { onConflict: 'user_id,state,district,market_name' }
    )
    .select('*')
    .single();
  if (error) throw error;
  return data as SavedMarket;
}

export async function removeSavedMarket(id: string): Promise<void> {
  const client = getSupabaseClient();
  const userId = await requireAuthenticatedUserId();
  const { error } = await client
    .from('saved_markets')
    .delete()
    .eq('id', id)
    .eq('user_id', userId);
  if (error) throw error;
}

export async function fetchWatchlists(): Promise<Watchlist[]> {
  const client = getSupabaseClient();
  const userId = await requireAuthenticatedUserId();
  const { data, error } = await client
    .from('watchlists')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as Watchlist[];
}

export async function createWatchlist(input: {
  name: string;
  description?: string;
}): Promise<Watchlist> {
  const client = getSupabaseClient();
  const userId = await requireAuthenticatedUserId();
  const { data, error } = await client
    .from('watchlists')
    .insert({
      user_id: userId,
      name: input.name.trim(),
      description: input.description?.trim() || null,
    })
    .select('*')
    .single();
  if (error) throw error;
  return data as Watchlist;
}

export async function deleteWatchlist(id: string): Promise<void> {
  const client = getSupabaseClient();
  const userId = await requireAuthenticatedUserId();
  const { error } = await client
    .from('watchlists')
    .delete()
    .eq('id', id)
    .eq('user_id', userId);
  if (error) throw error;
}

export async function fetchWatchlistItems(watchlistId: string): Promise<WatchlistItem[]> {
  const client = getSupabaseClient();
  await requireAuthenticatedUserId();
  const { data, error } = await client
    .from('watchlist_items')
    .select('*')
    .eq('watchlist_id', watchlistId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as WatchlistItem[];
}

export async function addWatchlistItem(input: {
  watchlist_id: string;
  commodity_name: string;
  market_name?: string | null;
  state?: string | null;
}): Promise<WatchlistItem> {
  const client = getSupabaseClient();
  await requireAuthenticatedUserId();
  const { data, error } = await client
    .from('watchlist_items')
    .insert({
      watchlist_id: input.watchlist_id,
      commodity_name: input.commodity_name.trim(),
      market_name: input.market_name?.trim() || null,
      state: input.state?.trim() || null,
    })
    .select('*')
    .single();
  if (error) throw error;
  return data as WatchlistItem;
}

export async function removeWatchlistItem(id: string): Promise<void> {
  const client = getSupabaseClient();
  await requireAuthenticatedUserId();
  const { error } = await client.from('watchlist_items').delete().eq('id', id);
  if (error) throw error;
}

export async function fetchSavedComparisons(): Promise<SavedComparison[]> {
  const client = getSupabaseClient();
  const userId = await requireAuthenticatedUserId();
  const { data, error } = await client
    .from('saved_comparisons')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as SavedComparison[];
}

export async function saveComparison(input: {
  comparison_name: string;
  comparison_configuration: SavedComparison['comparison_configuration'];
}): Promise<SavedComparison> {
  const client = getSupabaseClient();
  const userId = await requireAuthenticatedUserId();
  const { data, error } = await client
    .from('saved_comparisons')
    .insert({
      user_id: userId,
      comparison_name: input.comparison_name.trim(),
      comparison_configuration: input.comparison_configuration,
    })
    .select('*')
    .single();
  if (error) throw error;
  return data as SavedComparison;
}

export async function deleteSavedComparison(id: string): Promise<void> {
  const client = getSupabaseClient();
  const userId = await requireAuthenticatedUserId();
  const { error } = await client
    .from('saved_comparisons')
    .delete()
    .eq('id', id)
    .eq('user_id', userId);
  if (error) throw error;
}

export async function fetchAnalysisHistory(): Promise<AnalysisHistoryEntry[]> {
  const client = getSupabaseClient();
  const userId = await requireAuthenticatedUserId();
  const { data, error } = await client
    .from('analysis_history')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return (data ?? []) as AnalysisHistoryEntry[];
}

export async function recordAnalysisHistory(input: {
  analysis_type: string;
  analysis_configuration: Record<string, unknown>;
}): Promise<AnalysisHistoryEntry> {
  const client = getSupabaseClient();
  const userId = await requireAuthenticatedUserId();
  const { data, error } = await client
    .from('analysis_history')
    .insert({
      user_id: userId,
      analysis_type: input.analysis_type.trim(),
      analysis_configuration: input.analysis_configuration,
    })
    .select('*')
    .single();
  if (error) throw error;
  return data as AnalysisHistoryEntry;
}

export async function deleteAnalysisHistoryEntry(id: string): Promise<void> {
  const client = getSupabaseClient();
  const userId = await requireAuthenticatedUserId();
  const { error } = await client
    .from('analysis_history')
    .delete()
    .eq('id', id)
    .eq('user_id', userId);
  if (error) throw error;
}
