import { useState } from 'react';
import {
  Cloud,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import {
  loginAccount,
  registerAccount,
  type AuthSession,
} from '../services/authService';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

interface AuthScreenProps {
  onAuthenticated: (session: AuthSession, isNewAccount: boolean) => void;
  onContinueGuest: () => void;
}

export function AuthScreen({
  onAuthenticated,
  onContinueGuest,
}: AuthScreenProps) {
  const isOnline = useOnlineStatus();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'register') {
        const session = await registerAccount({ email, password, name });
        onAuthenticated(session, true);
      } else {
        const res = await loginAccount({ email, password });
        onAuthenticated(res.session, false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-teal-50/70 via-slate-50 to-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-4">
        {/* Brand Header */}
        <div className="text-center space-y-2">
          <img
            src={`${import.meta.env.BASE_URL}favicon.svg`}
            alt="GutTracker logo"
            className="w-14 h-14 rounded-2xl mx-auto shadow-sm"
          />
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
              Gut &amp; Nutrition Tracker
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Sign in so your logs travel automatically between your phone &amp; computer
            </p>
          </div>
        </div>

        {/* Auth Card */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="bg-white rounded-3xl border border-slate-200 shadow-lg p-5 space-y-4"
        >
          <div className="grid grid-cols-2 bg-slate-100 p-1 rounded-xl gap-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`py-2 rounded-lg text-xs font-bold transition-colors ${
                mode === 'login'
                  ? 'bg-white text-teal-800 shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`py-2 rounded-lg text-xs font-bold transition-colors ${
                mode === 'register'
                  ? 'bg-white text-teal-800 shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              Create Account
            </button>
          </div>

          {!isOnline && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs">
              <WifiOff className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                You&apos;re offline. Tap <strong>Continue Offline / Guest</strong> below to
                log locally on this device.
              </span>
            </div>
          )}

          {mode === 'register' && (
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Name (optional)
              </label>
              <input
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Sarah"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Email
            </label>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Password {mode === 'register' && '(min 8 characters)'}
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={mode === 'register' ? 8 : 1}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy || !isOnline}
            className="w-full py-3 rounded-xl bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white text-sm font-bold shadow-sm flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Cloud className="w-4 h-4" />
            )}
            {mode === 'login' ? 'Sign In & Sync' : 'Create Account'}
          </button>

          <div className="pt-2 border-t border-slate-100 text-center">
            <button
              type="button"
              onClick={onContinueGuest}
              className="text-xs font-semibold text-slate-600 hover:text-teal-800 hover:underline py-1"
            >
              Continue Offline / Guest (this device only)
            </button>
          </div>
        </form>

        <div className="flex items-start gap-2 px-2 text-[11px] text-slate-500 leading-relaxed">
          <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
          <p>
            Passwords are salted &amp; hashed with PBKDF2. Your logs still work offline
            in IndexedDB and sync automatically whenever you&apos;re connected.
          </p>
        </div>
      </div>
    </div>
  );
}
