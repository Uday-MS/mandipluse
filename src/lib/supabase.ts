import { createClient, type SupabaseClient } from '@supabase/supabase-js';

declare global {
  interface Window {
    __MANDIPULSE_CONFIG__?: {
      supabaseUrl?: string;
      supabasePublishableKey?: string;
    };
  }
}

const runtimeCfg = typeof window !== 'undefined' ? window.__MANDIPULSE_CONFIG__ : undefined;

const supabaseUrl = (
  runtimeCfg?.supabaseUrl ||
  (import.meta.env.VITE_SUPABASE_URL as string | undefined) ||
  ''
).trim();

const supabasePublishableKey = (
  runtimeCfg?.supabasePublishableKey ||
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ||
  ''
).trim();

const isPlaceholderUrl =
  !supabaseUrl ||
  supabaseUrl.includes('your-project-ref') ||
  !supabaseUrl.startsWith('https://');

const isPlaceholderKey =
  !supabasePublishableKey ||
  supabasePublishableKey.includes('your-supabase-publishable');

export const isSupabaseConfigured = !isPlaceholderUrl && !isPlaceholderKey;

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabasePublishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export function getSupabaseClient(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured. Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_*) in your environment.'
    );
  }
  return supabase;
}
