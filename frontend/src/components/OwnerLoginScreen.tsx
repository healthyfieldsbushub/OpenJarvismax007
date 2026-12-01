import { useState, type FormEvent } from 'react';
import { Lock, Eye, EyeOff, Loader2, ShieldCheck } from 'lucide-react';
import { useOwnerAuth } from '../lib/ownerAuth';

export function OwnerLoginScreen() {
  const { login, submitting, error, lockReason } = useOwnerAuth();
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password || submitting) return;
    await login(password);
  };

  return (
    <div
      className="min-h-screen w-full flex items-center justify-center px-4 py-10"
      style={{ background: 'var(--color-bg)', color: 'var(--color-text)' }}
    >
      <div
        className="w-full max-w-sm rounded-xl p-6 space-y-5"
        style={{
          background: 'var(--color-bg-secondary)',
          border: '1px solid var(--color-border)',
        }}
      >
        <div className="flex items-start gap-3">
          <div
            className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
            style={{
              background: 'var(--color-bg)',
              border: '1px solid var(--color-border)',
              color: 'var(--color-accent)',
            }}
          >
            <Lock size={18} />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-semibold tracking-tight" style={{ color: 'var(--color-text)' }}>
              OpenJarvis Private Access
            </h1>
            <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
              Protected live workspace. Enter your private owner password to unlock tools, agents, and integrations.
            </p>
          </div>
        </div>

        {lockReason && !error && (
          <div
            className="rounded-lg px-3 py-2 text-xs"
            style={{
              background: 'rgba(217, 119, 6, 0.08)',
              border: '1px solid rgba(217, 119, 6, 0.25)',
              color: '#d97706',
            }}
          >
            {lockReason}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="owner-password-input"
              className="block text-xs font-medium"
              style={{ color: 'var(--color-text-secondary)' }}
            >
              Owner Password
            </label>
            <div
              className="flex items-center rounded-lg px-3 py-2 gap-2"
              style={{
                background: 'var(--color-bg)',
                border: '1px solid var(--color-border)',
              }}
            >
              <input
                id="owner-password-input"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                autoComplete="current-password"
                autoFocus
                required
                className="flex-1 bg-transparent text-sm outline-none"
                style={{ color: 'var(--color-text)' }}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="p-1 rounded cursor-pointer"
                style={{ color: 'var(--color-text-tertiary)' }}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>

          {error && (
            <div
              className="rounded-lg px-3 py-2 text-xs"
              style={{
                background: 'rgba(220, 38, 38, 0.08)',
                border: '1px solid rgba(220, 38, 38, 0.25)',
                color: '#dc2626',
              }}
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={!password || submitting}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold cursor-pointer transition-opacity disabled:opacity-50"
            style={{
              background: 'var(--color-accent)',
              color: '#ffffff',
            }}
          >
            {submitting ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
            {submitting ? 'Verifying...' : 'Unlock Workspace'}
          </button>
        </form>

        <div
          className="pt-3 text-[11px] flex items-center justify-between gap-2"
          style={{
            borderTop: '1px solid var(--color-border)',
            color: 'var(--color-text-tertiary)',
          }}
        >
          <span>Private owner session</span>
          <span>15m inactivity auto-lock</span>
        </div>
      </div>
    </div>
  );
}
