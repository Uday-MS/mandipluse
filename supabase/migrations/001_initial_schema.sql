-- ============================================================================
-- MandiPulse - Initial Supabase PostgreSQL Schema & Row Level Security (RLS)
-- Migration: 001_initial_schema.sql
--
-- Scope: User accounts, preferences, saved items, watchlists, comparisons,
--        and analysis history ONLY.
-- Note:  Historical AGMARKNET wholesale mandi records (~75.96M rows) remain
--        in the analytical DuckDB / Parquet warehouse and are NEVER stored
--        in Supabase PostgreSQL.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- Helper trigger functions
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, email, avatar_url)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', NEW.raw_user_meta_data ->> 'name'),
    NEW.email,
    NEW.raw_user_meta_data ->> 'avatar_url'
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_preferences (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. profiles
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text,
  email text,
  avatar_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_email
  ON public.profiles (email);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 2. saved_commodities
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.saved_commodities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  commodity_name text NOT NULL CHECK (char_length(trim(commodity_name)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_saved_commodities_user_commodity UNIQUE (user_id, commodity_name)
);

CREATE INDEX IF NOT EXISTS idx_saved_commodities_user_created
  ON public.saved_commodities (user_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. saved_markets
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.saved_markets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  state text NOT NULL CHECK (char_length(trim(state)) > 0),
  district text NOT NULL DEFAULT '',
  market_name text NOT NULL CHECK (char_length(trim(market_name)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_saved_markets_user_location UNIQUE (user_id, state, district, market_name)
);

CREATE INDEX IF NOT EXISTS idx_saved_markets_user_created
  ON public.saved_markets (user_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. user_preferences
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.user_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  theme text NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark')),
  default_state text NOT NULL DEFAULT 'All',
  default_commodity text NOT NULL DEFAULT 'All',
  dashboard_settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_user_preferences_updated_at ON public.user_preferences;
CREATE TRIGGER trg_user_preferences_updated_at
  BEFORE UPDATE ON public.user_preferences
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. watchlists
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.watchlists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) > 0),
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_watchlists_user_name UNIQUE (user_id, name)
);

CREATE INDEX IF NOT EXISTS idx_watchlists_user_created
  ON public.watchlists (user_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 6. watchlist_items
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.watchlist_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  watchlist_id uuid NOT NULL REFERENCES public.watchlists(id) ON DELETE CASCADE,
  commodity_name text NOT NULL CHECK (char_length(trim(commodity_name)) > 0),
  market_name text,
  state text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_watchlist_items_watchlist_created
  ON public.watchlist_items (watchlist_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_watchlist_items_dedup
  ON public.watchlist_items (
    watchlist_id,
    commodity_name,
    COALESCE(state, ''),
    COALESCE(market_name, '')
  );

-- ----------------------------------------------------------------------------
-- 7. saved_comparisons
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.saved_comparisons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  comparison_name text NOT NULL CHECK (char_length(trim(comparison_name)) > 0),
  comparison_configuration jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_saved_comparisons_user_created
  ON public.saved_comparisons (user_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 8. analysis_history
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.analysis_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  analysis_type text NOT NULL CHECK (char_length(trim(analysis_type)) > 0),
  analysis_configuration jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_analysis_history_user_created
  ON public.analysis_history (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_analysis_history_user_type
  ON public.analysis_history (user_id, analysis_type);

-- ----------------------------------------------------------------------------
-- Row Level Security (RLS) Enablement & Strict Ownership Policies
-- ----------------------------------------------------------------------------

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_commodities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_markets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.watchlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.watchlist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_comparisons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analysis_history ENABLE ROW LEVEL SECURITY;

-- Grants for authenticated Supabase role (RLS restricts all rows to owner)
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.profiles,
  public.saved_commodities,
  public.saved_markets,
  public.user_preferences,
  public.watchlists,
  public.watchlist_items,
  public.saved_comparisons,
  public.analysis_history
TO authenticated;

-- profiles policies
DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT TO authenticated
  USING (id = (select auth.uid()));

DROP POLICY IF EXISTS profiles_insert_own ON public.profiles;
CREATE POLICY profiles_insert_own ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (id = (select auth.uid()));

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = (select auth.uid()))
  WITH CHECK (id = (select auth.uid()));

DROP POLICY IF EXISTS profiles_delete_own ON public.profiles;
CREATE POLICY profiles_delete_own ON public.profiles
  FOR DELETE TO authenticated
  USING (id = (select auth.uid()));

-- saved_commodities policies
DROP POLICY IF EXISTS saved_commodities_select_own ON public.saved_commodities;
CREATE POLICY saved_commodities_select_own ON public.saved_commodities
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS saved_commodities_insert_own ON public.saved_commodities;
CREATE POLICY saved_commodities_insert_own ON public.saved_commodities
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS saved_commodities_update_own ON public.saved_commodities;
CREATE POLICY saved_commodities_update_own ON public.saved_commodities
  FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS saved_commodities_delete_own ON public.saved_commodities;
CREATE POLICY saved_commodities_delete_own ON public.saved_commodities
  FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()));

-- saved_markets policies
DROP POLICY IF EXISTS saved_markets_select_own ON public.saved_markets;
CREATE POLICY saved_markets_select_own ON public.saved_markets
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS saved_markets_insert_own ON public.saved_markets;
CREATE POLICY saved_markets_insert_own ON public.saved_markets
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS saved_markets_update_own ON public.saved_markets;
CREATE POLICY saved_markets_update_own ON public.saved_markets
  FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS saved_markets_delete_own ON public.saved_markets;
CREATE POLICY saved_markets_delete_own ON public.saved_markets
  FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()));

-- user_preferences policies
DROP POLICY IF EXISTS user_preferences_select_own ON public.user_preferences;
CREATE POLICY user_preferences_select_own ON public.user_preferences
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS user_preferences_insert_own ON public.user_preferences;
CREATE POLICY user_preferences_insert_own ON public.user_preferences
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS user_preferences_update_own ON public.user_preferences;
CREATE POLICY user_preferences_update_own ON public.user_preferences
  FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS user_preferences_delete_own ON public.user_preferences;
CREATE POLICY user_preferences_delete_own ON public.user_preferences
  FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()));

-- watchlists policies
DROP POLICY IF EXISTS watchlists_select_own ON public.watchlists;
CREATE POLICY watchlists_select_own ON public.watchlists
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS watchlists_insert_own ON public.watchlists;
CREATE POLICY watchlists_insert_own ON public.watchlists
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS watchlists_update_own ON public.watchlists;
CREATE POLICY watchlists_update_own ON public.watchlists
  FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS watchlists_delete_own ON public.watchlists;
CREATE POLICY watchlists_delete_own ON public.watchlists
  FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()));

-- watchlist_items policies (ownership derived from parent watchlists.user_id)
DROP POLICY IF EXISTS watchlist_items_select_own ON public.watchlist_items;
CREATE POLICY watchlist_items_select_own ON public.watchlist_items
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.watchlists w
      WHERE w.id = watchlist_id
        AND w.user_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS watchlist_items_insert_own ON public.watchlist_items;
CREATE POLICY watchlist_items_insert_own ON public.watchlist_items
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.watchlists w
      WHERE w.id = watchlist_id
        AND w.user_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS watchlist_items_update_own ON public.watchlist_items;
CREATE POLICY watchlist_items_update_own ON public.watchlist_items
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.watchlists w
      WHERE w.id = watchlist_id
        AND w.user_id = (select auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.watchlists w
      WHERE w.id = watchlist_id
        AND w.user_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS watchlist_items_delete_own ON public.watchlist_items;
CREATE POLICY watchlist_items_delete_own ON public.watchlist_items
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.watchlists w
      WHERE w.id = watchlist_id
        AND w.user_id = (select auth.uid())
    )
  );

-- saved_comparisons policies
DROP POLICY IF EXISTS saved_comparisons_select_own ON public.saved_comparisons;
CREATE POLICY saved_comparisons_select_own ON public.saved_comparisons
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS saved_comparisons_insert_own ON public.saved_comparisons;
CREATE POLICY saved_comparisons_insert_own ON public.saved_comparisons
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS saved_comparisons_update_own ON public.saved_comparisons;
CREATE POLICY saved_comparisons_update_own ON public.saved_comparisons
  FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS saved_comparisons_delete_own ON public.saved_comparisons;
CREATE POLICY saved_comparisons_delete_own ON public.saved_comparisons
  FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()));

-- analysis_history policies
DROP POLICY IF EXISTS analysis_history_select_own ON public.analysis_history;
CREATE POLICY analysis_history_select_own ON public.analysis_history
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS analysis_history_insert_own ON public.analysis_history;
CREATE POLICY analysis_history_insert_own ON public.analysis_history
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS analysis_history_update_own ON public.analysis_history;
CREATE POLICY analysis_history_update_own ON public.analysis_history
  FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS analysis_history_delete_own ON public.analysis_history;
CREATE POLICY analysis_history_delete_own ON public.analysis_history
  FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()));
