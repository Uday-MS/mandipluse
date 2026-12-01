import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, LogOut, Save, ShieldCheck, Sliders, User } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { ChartCard, MetricTile, PageHeader, StateBanner } from '../components/ui/Common';

export const AccountPage: React.FC = () => {
  const { theme, setTheme, filterOptions } = useApp();
  const {
    user,
    profile,
    preferences,
    saveProfile,
    updatePreferences,
    updatePassword,
    signOut,
    recoveryMode,
  } = useAuth();

  const [fullName, setFullName] = useState(profile?.full_name ?? '');
  const [avatarUrl, setAvatarUrl] = useState(profile?.avatar_url ?? '');
  const [defaultState, setDefaultState] = useState(preferences?.default_state ?? 'All');
  const [defaultCommodity, setDefaultCommodity] = useState(preferences?.default_commodity ?? 'All');
  const [prefTheme, setPrefTheme] = useState<'light' | 'dark'>(preferences?.theme ?? theme);
  const [compactTables, setCompactTables] = useState<boolean>(
    Boolean(preferences?.dashboard_settings?.compactTables)
  );
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setFullName(profile?.full_name ?? '');
    setAvatarUrl(profile?.avatar_url ?? '');
  }, [profile]);

  useEffect(() => {
    if (preferences) {
      setDefaultState(preferences.default_state || 'All');
      setDefaultCommodity(preferences.default_commodity || 'All');
      setPrefTheme(preferences.theme === 'dark' ? 'dark' : 'light');
      setCompactTables(Boolean(preferences.dashboard_settings?.compactTables));
    }
  }, [preferences]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrMsg(null);
    setStatusMsg(null);
    try {
      await saveProfile({ full_name: fullName, avatar_url: avatarUrl });
      setStatusMsg('Profile updated in Supabase.');
    } catch (err) {
      setErrMsg((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrMsg(null);
    setStatusMsg(null);
    try {
      await updatePreferences({
        theme: prefTheme,
        default_state: defaultState,
        default_commodity: defaultCommodity,
        dashboard_settings: {
          ...(preferences?.dashboard_settings ?? {}),
          compactTables,
        },
      });
      setTheme(prefTheme);
      setStatusMsg('Dashboard and theme preferences saved.');
    } catch (err) {
      setErrMsg((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    setStatusMsg(null);
    if (newPassword.length < 6) {
      setErrMsg('Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrMsg('Passwords do not match.');
      return;
    }
    setSaving(true);
    try {
      await updatePassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      setStatusMsg('Password updated successfully.');
    } catch (err) {
      setErrMsg((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        section="Workspace & Account"
        title="Account, Profile & Preferences"
        description="Manage your MandiPulse profile, persisted dashboard defaults, theme preference, and Supabase authentication security."
        actions={
          <button
            type="button"
            onClick={() => signOut()}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface)] px-3.5 py-2 text-xs font-medium text-[var(--mp-text)] hover:bg-[var(--mp-surface-alt)] cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        }
      />

      {errMsg && <StateBanner type="error" title="Update failed" message={errMsg} />}
      {statusMsg && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50/70 px-4 py-3 text-xs font-medium text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {recoveryMode && (
        <StateBanner
          type="info"
          title="Password Recovery Session"
          message="Please enter a new password below to finish resetting your account credentials."
        />
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <MetricTile
          label="Signed-In Email"
          value={user?.email ?? '—'}
          detail={user?.email_confirmed_at ? 'Email verified' : 'Pending email verification'}
        />
        <MetricTile
          label="Account ID"
          value={user?.id ? `${user.id.slice(0, 8)}…` : '—'}
          detail="Supabase Auth UUID (RLS enforced)"
        />
        <MetricTile
          label="Member Since"
          value={profile?.created_at ? new Date(profile.created_at).toLocaleDateString() : '—'}
          detail="PostgreSQL profile active"
          tone="positive"
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Profile Editor */}
        <ChartCard
          title="Profile Details"
          subtitle="Stored in public.profiles and auto-created on registration"
          headerRight={<User className="h-4 w-4 text-[var(--mp-accent)]" />}
        >
          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div>
              <label htmlFor="prof-name" className="block text-xs font-medium text-[var(--mp-text)]">
                Full Name
              </label>
              <input
                id="prof-name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Your full name"
                className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-3 py-2 text-xs text-[var(--mp-text)]"
              />
            </div>
            <div>
              <label htmlFor="prof-email" className="block text-xs font-medium text-[var(--mp-text)]">
                Account Email
              </label>
              <input
                id="prof-email"
                type="email"
                disabled
                value={profile?.email ?? user?.email ?? ''}
                className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface-alt)] px-3 py-2 text-xs text-[var(--mp-text-muted)]"
              />
            </div>
            <div>
              <label htmlFor="prof-avatar" className="block text-xs font-medium text-[var(--mp-text)]">
                Avatar URL (Optional)
              </label>
              <input
                id="prof-avatar"
                type="url"
                value={avatarUrl}
                onChange={(e) => setAvatarUrl(e.target.value)}
                placeholder="https://..."
                className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-3 py-2 text-xs text-[var(--mp-text)]"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--mp-accent)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--mp-accent-hover)] disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Save Profile</span>
            </button>
          </form>
        </ChartCard>

        {/* Dashboard & Theme Preferences */}
        <ChartCard
          title="Dashboard & Theme Preferences"
          subtitle="Persisted in public.user_preferences across sessions"
          headerRight={<Sliders className="h-4 w-4 text-[var(--mp-accent)]" />}
        >
          <form onSubmit={handleSavePreferences} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="pref-theme" className="block text-xs font-medium text-[var(--mp-text)]">
                  Preferred Theme
                </label>
                <select
                  id="pref-theme"
                  value={prefTheme}
                  onChange={(e) => setPrefTheme(e.target.value === 'dark' ? 'dark' : 'light')}
                  className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-3 py-2 text-xs text-[var(--mp-text)]"
                >
                  <option value="light">Light (Cream &amp; Sage)</option>
                  <option value="dark">Dark (Forest Charcoal)</option>
                </select>
              </div>
              <div>
                <label htmlFor="pref-state" className="block text-xs font-medium text-[var(--mp-text)]">
                  Default State Filter
                </label>
                <select
                  id="pref-state"
                  value={defaultState}
                  onChange={(e) => setDefaultState(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-3 py-2 text-xs text-[var(--mp-text)]"
                >
                  <option value="All">All States (India)</option>
                  {filterOptions.states.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="pref-commodity" className="block text-xs font-medium text-[var(--mp-text)]">
                Default Commodity Filter
              </label>
              <select
                id="pref-commodity"
                value={defaultCommodity}
                onChange={(e) => setDefaultCommodity(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-3 py-2 text-xs text-[var(--mp-text)]"
              >
                <option value="All">All Commodities</option>
                {filterOptions.commodities.slice(0, 80).map((c) => (
                  <option key={c.commodity} value={c.commodity}>
                    {c.commodity}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-center gap-2 text-xs text-[var(--mp-text)] cursor-pointer">
              <input
                type="checkbox"
                checked={compactTables}
                onChange={(e) => setCompactTables(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--mp-accent)]"
              />
              <span>Remember compact table density preference</span>
            </label>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--mp-accent)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--mp-accent-hover)] disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Save Preferences</span>
            </button>
          </form>
        </ChartCard>
      </div>

      {/* Password & Security */}
      <ChartCard
        title="Security & Password Update"
        subtitle="Protected by authenticated Supabase JWT sessions and PostgreSQL Row Level Security"
        headerRight={<ShieldCheck className="h-4 w-4 text-[var(--mp-accent)]" />}
      >
        <form onSubmit={handlePasswordChange} className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end">
          <div>
            <label htmlFor="acc-new-pass" className="block text-xs font-medium text-[var(--mp-text)]">
              New Password
            </label>
            <input
              id="acc-new-pass"
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-3 py-2 text-xs text-[var(--mp-text)]"
            />
          </div>
          <div>
            <label htmlFor="acc-conf-pass" className="block text-xs font-medium text-[var(--mp-text)]">
              Confirm Password
            </label>
            <input
              id="acc-conf-pass"
              type="password"
              required
              minLength={6}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter password"
              className="mt-1 w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] px-3 py-2 text-xs text-[var(--mp-text)]"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface-alt)] px-4 py-2 text-xs font-medium text-[var(--mp-text)] hover:opacity-85 disabled:opacity-50 cursor-pointer"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>Update Password</span>
          </button>
        </form>
      </ChartCard>
    </div>
  );
};
