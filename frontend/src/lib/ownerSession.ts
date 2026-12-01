const HEADER_NAME = 'X-Owner-Session';

let activeOwnerToken: string | null = null;
const lockListeners = new Set<(reason?: string) => void>();

export function getOwnerSessionToken(): string | null {
  return activeOwnerToken;
}

export function setOwnerSessionToken(token: string | null): void {
  activeOwnerToken = token;
}

export function subscribeOwnerSessionLock(listener: (reason?: string) => void): () => void {
  lockListeners.add(listener);
  return () => {
    lockListeners.delete(listener);
  };
}

export function triggerOwnerSessionLock(reason?: string): void {
  activeOwnerToken = null;
  lockListeners.forEach((fn) => fn(reason));
}

function isInternalApiRequest(input: RequestInfo | URL): boolean {
  let rawUrl = '';
  if (typeof input === 'string') rawUrl = input;
  else if (input instanceof URL) rawUrl = input.toString();
  else if (typeof Request !== 'undefined' && input instanceof Request) rawUrl = input.url;

  if (!rawUrl) return false;
  if (rawUrl.startsWith('/api/') || rawUrl.startsWith('/v1/') || rawUrl.startsWith('/health')) {
    return true;
  }

  if (typeof window !== 'undefined' && rawUrl.startsWith(window.location.origin)) {
    const rest = rawUrl.slice(window.location.origin.length);
    return rest.startsWith('/api/') || rest.startsWith('/v1/') || rest.startsWith('/health');
  }

  try {
    const parsed = new URL(rawUrl, typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
    if (
      parsed.pathname.startsWith('/api/') ||
      parsed.pathname.startsWith('/v1/') ||
      parsed.pathname.startsWith('/health')
    ) {
      if (typeof window === 'undefined') return true;
      return parsed.origin === window.location.origin || parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
    }
  } catch {
    return false;
  }

  return false;
}

/**
 * Safe wrapper around `fetch` that attaches the in-memory `X-Owner-Session` header,
 * `X-Requested-With`, and `credentials: 'include'` for internal backend calls
 * without mutating `window.fetch`.
 */
export async function ownerFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (!isInternalApiRequest(input)) {
    return fetch(input, init);
  }

  const mergedHeaders = new Headers(
    init?.headers || (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined),
  );
  if (activeOwnerToken && !mergedHeaders.has(HEADER_NAME)) {
    mergedHeaders.set(HEADER_NAME, activeOwnerToken);
  }
  if (!mergedHeaders.has('X-Requested-With')) {
    mergedHeaders.set('X-Requested-With', 'XMLHttpRequest');
  }

  const res = await fetch(input, {
    ...init,
    credentials: init?.credentials ?? 'include',
    headers: mergedHeaders,
  });

  const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  if (res.status === 401 && !urlStr.includes('/api/owner-auth/')) {
    try {
      const data = (await res.clone().json().catch(() => null)) as { code?: string } | null;
      if (data?.code === 'OWNER_AUTH_REQUIRED') {
        triggerOwnerSessionLock('Your owner session expired. Enter your password to continue.');
      }
    } catch {
      // ignore non-JSON errors
    }
  }

  return res;
}
