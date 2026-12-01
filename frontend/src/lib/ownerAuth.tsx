import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { toast } from 'sonner';
import { getBase } from './api';
import {
  getOwnerSessionToken,
  ownerFetch,
  setOwnerSessionToken,
  subscribeOwnerSessionLock,
} from './ownerSession';

export const INACTIVITY_LOCK_MS = 15 * 60 * 1000; // 15 minutes
const INACTIVITY_WARNING_MS = 14 * 60 * 1000; // Warn 1 minute before locking
const ACTIVITY_STORAGE_KEY = 'oj_owner_last_activity_at';
const ACTIVITY_CHANNEL = 'oj_owner_activity_sync';

interface OwnerAuthContextValue {
  authenticated: boolean;
  checking: boolean;
  submitting: boolean;
  error: string | null;
  lockReason: string | null;
  login: (password: string) => Promise<boolean>;
  logout: (reason?: string) => Promise<void>;
}

const OwnerAuthContext = createContext<OwnerAuthContextValue | null>(null);

export function OwnerAuthProvider({ children }: { children: ReactNode }) {
  const [authenticated, setAuthenticated] = useState(false);
  const [checking, setChecking] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockReason, setLockReason] = useState<string | null>(null);

  const lastActivityRef = useRef<number>(Date.now());
  const warningShownRef = useRef<boolean>(false);
  const autoLockingRef = useRef<boolean>(false);
  const broadcastRef = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    return subscribeOwnerSessionLock((reason) => {
      setAuthenticated(false);
      if (reason) setLockReason(reason);
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    const checkStatus = async () => {
      try {
        const res = await ownerFetch(`${getBase()}/api/owner-auth/status`);
        const data = (await res.json().catch(() => ({}))) as { authenticated?: boolean };
        if (!cancelled) {
          const ok = Boolean(res.ok && data.authenticated);
          setAuthenticated(ok);
          if (ok) {
            lastActivityRef.current = Date.now();
            warningShownRef.current = false;
          } else {
            setOwnerSessionToken(null);
          }
        }
      } catch {
        if (!cancelled) setAuthenticated(false);
      } finally {
        if (!cancelled) setChecking(false);
      }
    };
    void checkStatus();
    return () => {
      cancelled = true;
    };
  }, []);

  const logout = useCallback(async (reason?: string) => {
    if (autoLockingRef.current && reason) return;
    if (reason) autoLockingRef.current = true;
    try {
      const token = getOwnerSessionToken();
      await ownerFetch(`${getBase()}/api/owner-auth/logout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'X-Owner-Session': token } : {}),
        },
        body: JSON.stringify({ reason: reason || 'manual_lock' }),
      });
    } catch {
      // ignore network failures during lock
    } finally {
      setOwnerSessionToken(null);
      setAuthenticated(false);
      setError(null);
      setLockReason(reason || null);
      warningShownRef.current = false;
      autoLockingRef.current = false;
      try {
        broadcastRef.current?.postMessage({ type: 'lock', reason: reason || null });
      } catch {
        // ignore channel errors
      }
    }
  }, []);

  // Track genuine user interaction & auto-lock after 15 minutes of inactivity
  useEffect(() => {
    if (!authenticated) return;

    const now = Date.now();
    lastActivityRef.current = now;
    warningShownRef.current = false;
    autoLockingRef.current = false;
    try {
      localStorage.setItem(ACTIVITY_STORAGE_KEY, String(now));
    } catch {
      // ignore storage failures
    }

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(ACTIVITY_CHANNEL);
        broadcastRef.current = channel;
        channel.onmessage = (event: MessageEvent<{ type?: string; at?: number; reason?: string | null }>) => {
          if (event.data?.type === 'activity' && typeof event.data.at === 'number') {
            if (event.data.at > lastActivityRef.current) {
              lastActivityRef.current = event.data.at;
              warningShownRef.current = false;
            }
          } else if (event.data?.type === 'lock') {
            setOwnerSessionToken(null);
            setAuthenticated(false);
            setLockReason(event.data.reason || null);
          }
        };
      } catch {
        channel = null;
      }
    }

    let idleTimer: ReturnType<typeof setTimeout> | null = null;

    const triggerInactivityLock = () => {
      if (autoLockingRef.current) return;
      void logout('Workspace auto-locked after 15 minutes of inactivity.');
    };

    const scheduleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      const elapsed = Date.now() - lastActivityRef.current;
      const remaining = Math.max(0, INACTIVITY_LOCK_MS - elapsed);
      idleTimer = setTimeout(() => {
        const latestElapsed = Date.now() - lastActivityRef.current;
        if (latestElapsed >= INACTIVITY_LOCK_MS) {
          triggerInactivityLock();
        } else {
          scheduleTimer();
        }
      }, remaining + 50);
    };

    let lastRecordedSync = 0;
    const recordActivity = () => {
      const ts = Date.now();
      // Throttle noisy events such as mousemove/scroll to once per 2s
      if (ts - lastRecordedSync < 2000) return;
      lastRecordedSync = ts;
      lastActivityRef.current = ts;
      warningShownRef.current = false;
      scheduleTimer();
      try {
        localStorage.setItem(ACTIVITY_STORAGE_KEY, String(ts));
        channel?.postMessage({ type: 'activity', at: ts });
      } catch {
        // ignore storage/channel failures
      }
    };

    const checkIdleElapsed = () => {
      const elapsed = Date.now() - lastActivityRef.current;
      if (elapsed >= INACTIVITY_LOCK_MS) {
        triggerInactivityLock();
      } else if (elapsed >= INACTIVITY_WARNING_MS && !warningShownRef.current) {
        warningShownRef.current = true;
        toast.warning('Workspace will auto-lock in 1 minute due to inactivity.');
      }
    };

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        checkIdleElapsed();
      }
    };

    const onStorageSync = (e: StorageEvent) => {
      if (e.key === ACTIVITY_STORAGE_KEY && e.newValue) {
        const syncedTs = Number(e.newValue);
        if (Number.isFinite(syncedTs) && syncedTs > lastActivityRef.current) {
          lastActivityRef.current = syncedTs;
          warningShownRef.current = false;
          scheduleTimer();
        }
      }
    };

    const events: Array<keyof WindowEventMap> = [
      'pointerdown',
      'keydown',
      'mousemove',
      'wheel',
      'touchstart',
      'scroll',
    ];
    for (const ev of events) {
      window.addEventListener(ev, recordActivity, { passive: true, capture: true });
    }
    window.addEventListener('focus', onVisibilityOrFocus);
    window.addEventListener('storage', onStorageSync);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);

    scheduleTimer();
    const heartbeat = setInterval(checkIdleElapsed, 10_000);

    return () => {
      if (idleTimer) clearTimeout(idleTimer);
      clearInterval(heartbeat);
      for (const ev of events) {
        window.removeEventListener(ev, recordActivity, true);
      }
      window.removeEventListener('focus', onVisibilityOrFocus);
      window.removeEventListener('storage', onStorageSync);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      if (channel) {
        channel.close();
      }
      if (broadcastRef.current === channel) {
        broadcastRef.current = null;
      }
    };
  }, [authenticated, logout]);

  const login = useCallback(async (password: string): Promise<boolean> => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await ownerFetch(`${getBase()}/api/owner-auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        authenticated?: boolean;
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.authenticated) {
        setError(data.error || 'Invalid owner password.');
        return false;
      }
      if (data.token) {
        setOwnerSessionToken(data.token);
      }
      lastActivityRef.current = Date.now();
      warningShownRef.current = false;
      setLockReason(null);
      setAuthenticated(true);
      return true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to reach authentication server.');
      return false;
    } finally {
      setSubmitting(false);
    }
  }, []);

  return (
    <OwnerAuthContext.Provider
      value={{ authenticated, checking, submitting, error, lockReason, login, logout }}
    >
      {children}
    </OwnerAuthContext.Provider>
  );
}

export function useOwnerAuth(): OwnerAuthContextValue {
  const ctx = useContext(OwnerAuthContext);
  if (!ctx) throw new Error('useOwnerAuth must be used inside OwnerAuthProvider');
  return ctx;
}
