import crypto from 'node:crypto';
import { getSecretValue, hasSecret, SECRET_CANDIDATES } from './secrets-resolver.ts';

// ---------------------------------------------------------------------------
// Manus AI v2 API Client & Signed RSA-SHA256 Webhook Receiver
// Docs: https://open.manus.ai/docs/v2/introduction
// Webhooks: https://open.manus.ai/docs/v2/webhooks-overview
// ---------------------------------------------------------------------------

const MANUS_API_BASE = 'https://api.manus.ai';
const PUBLIC_KEY_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const WEBHOOK_REPLAY_WINDOW_SECONDS = 300; // 5 minutes per Manus v2 spec

export interface ManusWebhookEventLog {
  id: string;
  receivedAt: string;
  eventId: string;
  eventType: string;
  taskId?: string;
  taskTitle?: string;
  verified: boolean;
  timestamp: string;
  matchedUrl?: string;
  payload: Record<string, unknown>;
}

interface CachedPublicKey {
  pem: string;
  fetchedAt: number;
  source: 'env' | 'api';
}

let cachedPublicKey: CachedPublicKey | null = null;
const manusWebhookEvents: ManusWebhookEventLog[] = [];
const seenManusEventIds = new Set<string>();

function getManusApiKey(): string {
  return getSecretValue([...SECRET_CANDIDATES.manusApiKey]);
}

export function getManusStatus() {
  const configured = hasSecret([...SECRET_CANDIDATES.manusApiKey]);
  const hasPublicKeyOverride = hasSecret([...SECRET_CANDIDATES.manusWebhookPublicKey]);
  return {
    configured,
    hasPublicKeyOverride,
    cachedPublicKeyLoaded: Boolean(cachedPublicKey?.pem),
    cachedPublicKeySource: cachedPublicKey?.source || null,
    apiBaseUrl: MANUS_API_BASE,
    webhookPath: '/webhooks/manus',
    webhookAliasPath: '/api/webhooks/manus',
    docsUrl: 'https://open.manus.ai/docs/v2/introduction',
    webhooksDocsUrl: 'https://open.manus.ai/docs/v2/webhooks-overview',
    receivedEventCount: manusWebhookEvents.length,
  };
}

export function listManusWebhookEvents(limit = 50): ManusWebhookEventLog[] {
  return manusWebhookEvents.slice(0, Math.max(1, Math.min(200, limit)));
}

export function recordVerifiedManusEvent(entry: ManusWebhookEventLog): void {
  manusWebhookEvents.unshift(entry);
  if (manusWebhookEvents.length > 200) manusWebhookEvents.length = 200;
}

export function clearManusWebhookEvents(): void {
  manusWebhookEvents.length = 0;
  seenManusEventIds.clear();
}

const ALLOWED_MANUS_ENDPOINTS = new Set([
  '/v2/task.create',
  '/v2/task.detail',
  '/v2/task.list',
  '/v2/task.sendMessage',
  '/v2/task.listMessages',
  '/v2/task.update',
  '/v2/task.stop',
  '/v2/task.delete',
  '/v2/project.list',
  '/v2/project.create',
  '/v2/webhook.create',
  '/v2/webhook.list',
  '/v2/webhook.delete',
  '/v2/webhook.publicKey',
]);

export async function manusApiRequest<T = Record<string, unknown>>(params: {
  method: 'GET' | 'POST';
  endpoint: string;
  query?: Record<string, string | number | boolean | undefined>;
  body?: Record<string, unknown>;
}): Promise<T> {
  const apiKey = getManusApiKey();
  if (!apiKey) {
    throw new Error('MANUS_API_KEY is not configured on the server. Add it in Settings -> Secrets.');
  }

  if (!ALLOWED_MANUS_ENDPOINTS.has(params.endpoint)) {
    throw new Error(`Unsupported Manus API v2 endpoint: ${params.endpoint}`);
  }

  const url = new URL(`${MANUS_API_BASE}${params.endpoint}`);
  if (params.query) {
    for (const [k, v] of Object.entries(params.query)) {
      if (v !== undefined && v !== '') {
        url.searchParams.set(k, String(v));
      }
    }
  }

  const res = await fetch(url.toString(), {
    method: params.method,
    headers: {
      'x-manus-api-key': apiKey,
      Accept: 'application/json',
      ...(params.method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
    },
    body: params.method === 'POST' ? JSON.stringify(params.body || {}) : undefined,
    signal: AbortSignal.timeout(25000),
  });

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { raw: text.slice(0, 1000) };
  }

  if (!res.ok || parsed.ok === false) {
    const errObj = parsed.error as Record<string, unknown> | undefined;
    const message =
      (typeof errObj?.message === 'string' && errObj.message) ||
      (typeof parsed.message === 'string' && parsed.message) ||
      `Manus API v2 error (${res.status})`;
    throw new Error(message);
  }

  return parsed as T;
}

function normalizePemKey(raw: string): string {
  const trimmed = raw.trim().replace(/\\n/g, '\n');
  if (trimmed.includes('BEGIN PUBLIC KEY') || trimmed.includes('BEGIN RSA PUBLIC KEY')) {
    return trimmed;
  }
  // Wrap bare base64 DER public key into standard PEM blocks
  const cleanB64 = trimmed.replace(/\s+/g, '');
  const lines = cleanB64.match(/.{1,64}/g)?.join('\n') || cleanB64;
  return `-----BEGIN PUBLIC KEY-----\n${lines}\n-----END PUBLIC KEY-----`;
}

export async function getManusWebhookPublicKey(forceRefresh = false): Promise<{
  pem: string;
  source: 'env' | 'api';
}> {
  const envOverride = getSecretValue([...SECRET_CANDIDATES.manusWebhookPublicKey]);
  if (envOverride) {
    const pem = normalizePemKey(envOverride);
    cachedPublicKey = { pem, fetchedAt: Date.now(), source: 'env' };
    return { pem, source: 'env' };
  }

  if (
    !forceRefresh &&
    cachedPublicKey &&
    Date.now() - cachedPublicKey.fetchedAt < PUBLIC_KEY_CACHE_TTL_MS
  ) {
    return { pem: cachedPublicKey.pem, source: cachedPublicKey.source };
  }

  const data = await manusApiRequest<Record<string, unknown>>({
    method: 'GET',
    endpoint: '/v2/webhook.publicKey',
  });

  const rawKey =
    (typeof data.public_key === 'string' && data.public_key) ||
    (typeof data.publicKey === 'string' && data.publicKey) ||
    (typeof (data.data as Record<string, unknown> | undefined)?.public_key === 'string' &&
      String((data.data as Record<string, unknown>).public_key)) ||
    (typeof (data.data as Record<string, unknown> | undefined)?.publicKey === 'string' &&
      String((data.data as Record<string, unknown>).publicKey)) ||
    '';

  if (!rawKey) {
    throw new Error('Manus webhook.publicKey response did not contain a public key.');
  }

  const pem = normalizePemKey(rawKey);
  cachedPublicKey = { pem, fetchedAt: Date.now(), source: 'api' };
  return { pem, source: 'api' };
}

function verifyRsaSha256Signature(pem: string, canonicalString: string, signatureBase64: string): boolean {
  try {
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(canonicalString, 'utf8');
    verifier.end();
    return verifier.verify(pem, signatureBase64, 'base64');
  } catch {
    return false;
  }
}

/**
 * Verifies Manus AI v2 RSA-SHA256 webhook signature per official docs:
 *   Canonical string: `${timestamp}.${fullUrl}.${sha256Hex(rawBody)}`
 *   Headers: `X-Webhook-Signature` (base64 RSA-SHA256) & `X-Webhook-Timestamp` (unix seconds)
 *   Replay protection: rejects timestamps older than 300 seconds.
 */
export async function verifyAndProcessManusWebhook(params: {
  rawBody: string;
  signatureHeader: string;
  timestampHeader: string;
  candidateUrls: string[];
}): Promise<{
  status: number;
  body: Record<string, unknown>;
  event?: ManusWebhookEventLog;
}> {
  const signature = params.signatureHeader.trim();
  const timestampStr = params.timestampHeader.trim();

  if (!signature || !timestampStr) {
    return {
      status: 401,
      body: {
        ok: false,
        error: 'Missing required Manus webhook headers (X-Webhook-Signature and X-Webhook-Timestamp).',
      },
    };
  }

  const timestampSec = Number(timestampStr);
  if (!Number.isFinite(timestampSec)) {
    return {
      status: 401,
      body: { ok: false, error: 'Invalid X-Webhook-Timestamp header.' },
    };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - timestampSec) > WEBHOOK_REPLAY_WINDOW_SECONDS) {
    return {
      status: 401,
      body: { ok: false, error: 'Webhook timestamp outside 5-minute replay window.' },
    };
  }

  let publicKeyPem = '';
  try {
    const fetched = await getManusWebhookPublicKey(false);
    publicKeyPem = fetched.pem;
  } catch (err) {
    return {
      status: 503,
      body: {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Unable to load Manus webhook public key. Configure MANUS_API_KEY in Settings -> Secrets.',
      },
    };
  }

  const bodySha256Hex = crypto.createHash('sha256').update(params.rawBody, 'utf8').digest('hex');

  const tryVerifyUrls = (pem: string): string | null => {
    for (const candidateUrl of params.candidateUrls) {
      const canonical = `${timestampStr}.${candidateUrl}.${bodySha256Hex}`;
      if (verifyRsaSha256Signature(pem, canonical, signature)) {
        return candidateUrl;
      }
    }
    return null;
  };

  let matchedUrl = tryVerifyUrls(publicKeyPem);

  // If signature failed with cached key, refresh public key once (key rotation safe)
  if (!matchedUrl && cachedPublicKey?.source === 'api') {
    try {
      const refreshed = await getManusWebhookPublicKey(true);
      matchedUrl = tryVerifyUrls(refreshed.pem);
    } catch {
      // keep failure
    }
  }

  if (!matchedUrl) {
    return {
      status: 401,
      body: { ok: false, error: 'Invalid Manus RSA-SHA256 webhook signature.' },
    };
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = params.rawBody ? JSON.parse(params.rawBody) : {};
  } catch {
    payload = { raw: params.rawBody.slice(0, 1000) };
  }

  const eventId = String(payload.event_id || payload.id || crypto.randomUUID());
  if (seenManusEventIds.has(eventId)) {
    return {
      status: 200,
      body: { ok: true, duplicate: true, event_id: eventId },
    };
  }
  seenManusEventIds.add(eventId);

  const eventType = String(payload.event_type || payload.type || 'webhook_event');
  const taskDetail = (payload.task_detail || payload.task || {}) as Record<string, unknown>;
  const taskId = typeof taskDetail.task_id === 'string'
    ? taskDetail.task_id
    : typeof payload.task_id === 'string'
      ? payload.task_id
      : undefined;
  const taskTitle = typeof taskDetail.task_title === 'string'
    ? taskDetail.task_title
    : typeof taskDetail.title === 'string'
      ? taskDetail.title
      : undefined;

  const entry: ManusWebhookEventLog = {
    id: crypto.randomUUID(),
    receivedAt: new Date().toISOString(),
    eventId,
    eventType,
    taskId,
    taskTitle,
    verified: true,
    timestamp: timestampStr,
    matchedUrl,
    payload,
  };

  manusWebhookEvents.unshift(entry);
  if (manusWebhookEvents.length > 200) manusWebhookEvents.length = 200;

  return {
    status: 200,
    body: {
      ok: true,
      received: true,
      event_id: eventId,
      event_type: eventType,
    },
    event: entry,
  };
}
