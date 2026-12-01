import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, KeyRound, Lock, Mail, Sprout, User, X } from 'lucide-react';
import { useAuth, type AuthModalMode } from '../../context/AuthContext';

export const AuthPanel: React.FC<{
  initialMode?: AuthModalMode;
  reason?: string | null;
  onSuccess?: () => void;
}> = ({ initialMode = 'login', reason = null, onSuccess }) => {
  const { configured, signIn, signUp, sendPasswordReset, updatePassword, recoveryMode } = useAuth();

  const [mode, setMode] = useState<AuthModalMode>(recoveryMode ? 'reset' : initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (recoveryMode) {
      setMode('reset');
    } else {
      setMode(initialMode);
    }
    setError(null);
    setNotice(null);
  }, [initialMode, recoveryMode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!configured) {
      setError(
        'Supabase environment variables are not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to your environment.'
      );
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        await signIn({ email, password });
        onSuccess?.();
      } else if (mode === 'register') {
        if (password.length < 6) {
          throw new Error('Password must be at least 6 characters.');
        }
        const res = await signUp({ email, password, fullName });
        if (res.needsEmailVerification) {
          setNotice(res.message);
        } else {
          setNotice(res.message);
          onSuccess?.();
        }
      } else if (mode === 'forgot') {
        await sendPasswordReset(email);
        setNotice(
          'If an account exists for that email, a password reset link has been dispatched via Supabase Auth.'
        );
      } else if (mode === 'reset') {
        if (password.length < 6) {
          throw new Error('New password must be at least 6 characters.');
        }
        if (password !== confirmPassword) {
          throw new Error('Passwords do not match.');
        }
        await updatePassword(password);
        setNotice('Your password has been updated.');
        setPassword('');
        setConfirmPassword('');
        onSuccess?.();
      }
    } catch (err) {
      setError((err as Error).message || 'Authentication request failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-md overflow-hidden rounded-xl border border-[var(--mp-border)] bg-[var(--mp-surface)] shadow-sm">
      <div className="border-b border-[var(--mp-border)] bg-[var(--mp-sidebar)] px-6 py-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--mp-accent)] text-white">
            <Sprout className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-semibold text-[var(--mp-text)]">
              {mode === 'login' && 'Sign in to MandiPulse'}
              {mode === 'register' && 'Create MandiPulse Account'}
              {mode === 'forgot' && 'Reset Your Password'}
              {mode === 'reset' && 'Set a New Password'}
            </h2>
            <p className="text-xs text-[var(--mp-text-muted)]">
              Save mandis, watchlists, comparisons, and workspace preferences
            </p>
          </div>
        </div>

        {mode !== 'reset' && (
          <div className="mt-4 grid grid-cols-3 gap-1 rounded-lg border border-[var(--mp-border)] bg-[var(--mp-surface)] p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
                setNotice(null);
              }}
              className={`rounded-md py-1.5 transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-[var(--mp-accent)] text-white'
                  : 'text-[var(--mp-text-muted)] hover:text-[var(--mp-text)]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
                setNotice(null);
              }}
              className={`rounded-md py-1.5 transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-[var(--mp-accent)] text-white'
                  : 'text-[var(--mp-text-muted)] hover:text-[var(--mp-text)]'
              }`}
            >
              Register
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('forgot');
                setError(null);
                setNotice(null);
              }}
              className={`rounded-md py-1.5 transition-colors cursor-pointer ${
                mode === 'forgot'
                  ? 'bg-[var(--mp-accent)] text-white'
                  : 'text-[var(--mp-text-muted)] hover:text-[var(--mp-text)]'
              }`}
            >
              Forgot
            </button>
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 p-6">
        {reason && (
          <div className="rounded-md border border-[var(--mp-border)] bg-[var(--mp-surface-alt)] px-3.5 py-2.5 text-xs text-[var(--mp-text)]">
            {reason}
          </div>
        )}

        {!configured && (
          <div
            role="status"
            className="rounded-md border border-amber-300 bg-amber-50/70 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100"
          >
            <div className="font-semibold">Supabase Credentials Required</div>
            <p className="mt-1 leading-relaxed opacity-90">
              Set <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
              <code className="font-mono">VITE_SUPABASE_PUBLISHABLE_KEY</code> in your environment
              (AI Studio Secrets or local <code className="font-mono">.env</code>) to activate
              authentication and workspace persistence.
            </p>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-rose-300 bg-rose-50/80 p-3 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-100"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-md border border-emerald-300 bg-emerald-50/80 p-3 text-xs text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {mode === 'register' && (
          <div>
            <label htmlFor="auth-fullname" className="block text-xs font-medium text-[var(--mp-text)]">
              Full Name
            </label>
            <div className="relative mt-1">
              <User className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--mp-text-muted)]" />
              <input
                id="auth-fullname"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Ananya Deshmukh"
                className="w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] py-2 pl-9 pr-3 text-xs text-[var(--mp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--mp-accent)]"
              />
            </div>
          </div>
        )}

        {mode !== 'reset' && (
          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium text-[var(--mp-text)]">
              Email Address
            </label>
            <div className="relative mt-1">
              <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--mp-text-muted)]" />
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="analyst@mandipulse.in"
                className="w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] py-2 pl-9 pr-3 text-xs text-[var(--mp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--mp-accent)]"
              />
            </div>
          </div>
        )}

        {(mode === 'login' || mode === 'register' || mode === 'reset') && (
          <div>
            <label htmlFor="auth-password" className="block text-xs font-medium text-[var(--mp-text)]">
              {mode === 'reset' ? 'New Password' : 'Password'}
            </label>
            <div className="relative mt-1">
              <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--mp-text-muted)]" />
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] py-2 pl-9 pr-3 text-xs text-[var(--mp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--mp-accent)]"
              />
            </div>
          </div>
        )}

        {mode === 'reset' && (
          <div>
            <label htmlFor="auth-confirm-password" className="block text-xs font-medium text-[var(--mp-text)]">
              Confirm New Password
            </label>
            <div className="relative mt-1">
              <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--mp-text-muted)]" />
              <input
                id="auth-confirm-password"
                type="password"
                required
                minLength={6}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full rounded-md border border-[var(--mp-border)] bg-[var(--mp-bg)] py-2 pl-9 pr-3 text-xs text-[var(--mp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--mp-accent)]"
              />
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting || !configured}
          className="w-full rounded-md bg-[var(--mp-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--mp-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer"
        >
          {submitting
            ? 'Processing...'
            : mode === 'login'
              ? 'Sign In'
              : mode === 'register'
                ? 'Create Account'
                : mode === 'forgot'
                  ? 'Send Reset Email'
                  : 'Update Password'}
        </button>
      </form>
    </div>
  );
};

export const AuthModal: React.FC = () => {
  const { authModalOpen, authModalMode, authModalReason, closeAuthModal } = useAuth();

  if (!authModalOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="MandiPulse Authentication"
    >
      <div className="relative w-full max-w-md">
        <button
          type="button"
          onClick={closeAuthModal}
          aria-label="Close authentication modal"
          className="absolute right-3 top-3 z-10 rounded-md p-1.5 text-[var(--mp-text-muted)] hover:bg-[var(--mp-surface)] hover:text-[var(--mp-text)] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
        <AuthPanel initialMode={authModalMode} reason={authModalReason} onSuccess={closeAuthModal} />
      </div>
    </div>
  );
};
