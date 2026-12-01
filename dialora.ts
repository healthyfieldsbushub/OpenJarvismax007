import { getSecretValue, hasSecret, SECRET_CANDIDATES } from './secrets-resolver.ts';

const ALLOWED_DIALORA_HOSTS = new Set(['api.dialora.ai', 'api.callers.ai']);

export function getDialoraBaseUrl(): string {
  const configured = (process.env.DIALORA_API_BASE || 'https://api.dialora.ai').trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(configured);
    if (parsed.protocol === 'https:' && ALLOWED_DIALORA_HOSTS.has(parsed.hostname.toLowerCase())) {
      return parsed.origin;
    }
  } catch {
    // fallback to default
  }
  return 'https://api.dialora.ai';
}

export function getDialoraStatus() {
  return {
    configured: hasSecret([...SECRET_CANDIDATES.dialoraApiKey]),
    baseUrl: getDialoraBaseUrl(),
    dashboardUrl: 'https://app.dialora.ai/dashboard',
    docsUrl: 'https://www.dialora.ai/docs/api',
    envVar: 'DIALORA_API_KEY',
  };
}

function getDialoraKey(): string {
  const key = getSecretValue([...SECRET_CANDIDATES.dialoraApiKey]);
  if (!key) {
    throw new Error('DIALORA_API_KEY is not configured on the server. Add it in Settings -> Secrets.');
  }
  return key;
}

export async function dialoraRequest(params: {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body?: unknown;
  requireKey?: boolean;
}) {
  const cleanPath = params.path.startsWith('/') ? params.path : `/${params.path}`;
  // Prevent path traversal or arbitrary host overrides
  if (cleanPath.includes('..') || cleanPath.includes('://') || cleanPath.includes('\\')) {
    throw new Error('Invalid Dialora API path.');
  }

  const baseUrl = getDialoraBaseUrl();
  const buildHeaders = (authHeaderValue?: string): Record<string, string> => {
    const h: Record<string, string> = { Accept: 'application/json' };
    if (authHeaderValue) h.Authorization = authHeaderValue;
    if (params.body !== undefined) h['Content-Type'] = 'application/json';
    return h;
  };

  const rawKey = params.requireKey !== false ? getDialoraKey() : undefined;
  const attempts: Array<string | undefined> =
    rawKey !== undefined
      ? rawKey.toLowerCase().startsWith('bearer ')
        ? [rawKey, rawKey.slice(7).trim()]
        : [rawKey, `Bearer ${rawKey}`]
      : [undefined];

  let res: globalThis.Response | null = null;
  let data: unknown = null;

  for (let i = 0; i < attempts.length; i += 1) {
    res = await fetch(`${baseUrl}${cleanPath}`, {
      method: params.method,
      headers: buildHeaders(attempts[i]),
      body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
      signal: AbortSignal.timeout(15000),
    });

    const text = await res.text();
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text.slice(0, 1000) };
    }

    if ((res.status === 401 || res.status === 403) && i < attempts.length - 1) {
      continue;
    }
    break;
  }

  if (!res) {
    throw new Error('Dialora API did not respond.');
  }

  if (!res.ok) {
    const errMsg =
      (data && typeof data === 'object' && 'message' in data && typeof (data as { message: unknown }).message === 'string'
        ? (data as { message: string }).message
        : null) ||
      (data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : null) ||
      `Dialora API returned HTTP ${res.status}`;
    const error = new Error(errMsg) as Error & { status?: number; payload?: unknown };
    error.status = res.status;
    error.payload = data;
    throw error;
  }

  return data;
}

export function isValidDialoraId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{2,96}$/.test(id);
}

export async function diagnoseDialora() {
  const base = getDialoraStatus();
  if (!base.configured) {
    return {
      ...base,
      reachable: false,
      message: 'DIALORA_API_KEY is not configured in server Secrets.',
      agentsCount: null,
      phoneNumbersCount: null,
    };
  }
  try {
    const [agentsRes, numbersRes] = await Promise.all([
      dialoraRequest({ method: 'GET', path: '/api/v1/agents' }).catch((e: unknown) => ({ __err: e instanceof Error ? e.message : 'Error' })),
      dialoraRequest({ method: 'GET', path: '/api/v1/phone-numbers' }).catch((e: unknown) => ({ __err: e instanceof Error ? e.message : 'Error' })),
    ]);
    const extractCount = (v: unknown): number | null => {
      if (Array.isArray(v)) return v.length;
      if (v && typeof v === 'object') {
        const rec = v as Record<string, unknown>;
        if ('__err' in rec) return null;
        for (const k of ['data', 'agents', 'items', 'phone_numbers']) {
          if (Array.isArray(rec[k])) return (rec[k] as unknown[]).length;
        }
      }
      return null;
    };
    const agentsErr = agentsRes && typeof agentsRes === 'object' && '__err' in agentsRes ? String((agentsRes as { __err: string }).__err) : null;
    return {
      ...base,
      reachable: !agentsErr,
      message: agentsErr ? `API key present, upstream check returned: ${agentsErr}` : 'Dialora API connected and responsive.',
      agentsCount: extractCount(agentsRes),
      phoneNumbersCount: extractCount(numbersRes),
    };
  } catch (err: unknown) {
    return {
      ...base,
      reachable: false,
      message: err instanceof Error ? err.message : 'Dialora connection check failed.',
      agentsCount: null,
      phoneNumbersCount: null,
    };
  }
}
