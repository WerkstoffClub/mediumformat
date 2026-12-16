import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { homePath } from '../lib/home';

const GOOGLE_ERRORS: Record<string, string> = {
  denied: 'This Google account has no back-office access. Ask an admin to add your email.',
  failed: 'Google sign-in did not finish. Try again.',
  unavailable: 'Google sign-in is not set up on this address yet.',
};

export default function Login() {
  const { login, completeGoogle } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail]       = useState('');
  const [password, setPassword] = useState('');
  const [error, setError]       = useState('');
  const [loading, setLoading]   = useState(false);

  // Back from Google: ?google_code=… signs in, ?google=… explains why it did not.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const code = q.get('google_code');
    const outcome = q.get('google');
    if (!code && !outcome) return;
    window.history.replaceState(null, '', window.location.pathname);
    if (code) {
      setLoading(true);
      completeGoogle(code)
        .then(() => navigate(homePath()))
        .catch(() => setError('Google sign-in expired. Try again.'))
        .finally(() => setLoading(false));
    } else {
      setError(GOOGLE_ERRORS[outcome!] ?? GOOGLE_ERRORS.failed);
    }
  }, [completeGoogle, navigate]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(email, password);
      navigate(homePath());
    } catch {
      setError('Invalid email or password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-base)] flex items-center justify-center">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <img src={`${import.meta.env.BASE_URL}MF_Lockup_Black.svg`} alt="Medium Format" className="h-[22px] w-auto mx-auto dark:hidden" />
          <img src={`${import.meta.env.BASE_URL}MF_Lockup_White.svg`} alt="Medium Format" className="h-[22px] w-auto mx-auto hidden dark:block" />
          <p className="text-[13px] text-[var(--text-muted)] mt-1">Backoffice</p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-xl p-6 flex flex-col gap-4"
        >
          <a
            href="/api/v1/auth/google"
            className="w-full flex items-center justify-center gap-2 border border-[var(--border)] hover:border-[var(--text-muted)] bg-[var(--bg-overlay)] text-[var(--text-primary)] font-medium text-[13px] py-2.5 rounded-md transition-colors"
          >
            <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
              <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.6-.4-3.5z"/>
              <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/>
              <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/>
              <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.5z"/>
            </svg>
            Sign in with Google
          </a>
          <div className="flex items-center gap-3 text-[10px] uppercase tracking-[0.08em] text-[var(--text-muted)]">
            <span className="flex-1 border-t border-[var(--border)]" />or<span className="flex-1 border-t border-[var(--border)]" />
          </div>
          <div>
            <label className="block text-[10px] uppercase tracking-[0.08em] text-[var(--text-muted)] mb-1.5">
              Email
            </label>
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
              className="w-full bg-[var(--bg-overlay)] border border-[var(--border)] rounded-md px-3 py-2 text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--brand)]"
              placeholder="you@mediumformat.id"
            />
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-[0.08em] text-[var(--text-muted)] mb-1.5">
              Password
            </label>
            <input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
              className="w-full bg-[var(--bg-overlay)] border border-[var(--border)] rounded-md px-3 py-2 text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--brand)]"
              placeholder="••••••••"
            />
          </div>

          {error && (
            <p className="text-[11px] text-[var(--danger)] text-center">{error}</p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-[var(--brand)] hover:bg-[var(--brand-hover)] disabled:opacity-50 text-[var(--accent-text)] font-bold text-[13px] py-2.5 rounded-md transition-colors mt-1"
          >
            {loading ? 'Signing in...' : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  );
}
