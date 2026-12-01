/**
 * "API Anything" Universal Connector & OpenAPI/REST/GraphQL Tool Engine
 *
 * Allows registering, parsing (OpenAPI 3.x / Swagger 2.0 / manual REST & GraphQL),
 * and executing SSRF-safe HTTP calls against ANY external HTTPS API, as well as
 * exposing registered APIs as callable tools to Ruflo Agent Swarms.
 */

import crypto from 'node:crypto';
import { validatePublicHttpUrl } from './knowledge-base.ts';

export type ApiAuthType = 'none' | 'bearer' | 'api-key-header' | 'query-param' | 'basic';

export interface ApiAnythingEndpoint {
  id: string;
  name: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  description: string;
  sampleBody?: string;
}

export interface ApiAnythingConnector {
  id: string;
  uid: string;
  name: string;
  baseUrl: string;
  description: string;
  authType: ApiAuthType;
  authHeaderName: string;
  secretEnvVar?: string;
  endpoints: ApiAnythingEndpoint[];
  createdAt: string;
  updatedAt: string;
}

const connectorsByUid = new Map<string, Map<string, ApiAnythingConnector>>();

const STARTER_TEMPLATES: Omit<ApiAnythingConnector, 'id' | 'uid' | 'createdAt' | 'updatedAt'>[] = [
  {
    name: 'AnyChat.one API',
    baseUrl: 'https://api.anychat.one',
    description: 'Omnichannel WhatsApp, Messenger, Instagram, and Flows automation API.',
    authType: 'bearer',
    authHeaderName: 'Authorization',
    secretEnvVar: 'ANYCHAT_API_KEY',
    endpoints: [
      { id: 'ac-contacts', name: 'List Contacts', method: 'GET', path: '/v1/contacts', description: 'List AnyChat contacts' },
      { id: 'ac-send', name: 'Send Message', method: 'POST', path: '/v1/messages', description: 'Send omnichannel message', sampleBody: '{"recipient":"+27820000000","channel":"whatsapp","text":"Hello from OpenJarvis"}' },
    ],
  },
  {
    name: 'ViralDashboard v1',
    baseUrl: 'https://api.viraldashboard.io/v1',
    description: 'Social post scheduling, brands, analytics, and webhook subscriptions.',
    authType: 'bearer',
    authHeaderName: 'Authorization',
    secretEnvVar: 'VD_API_KEY',
    endpoints: [
      { id: 'vd-webhooks', name: 'List Webhooks', method: 'GET', path: '/webhooks', description: 'List configured webhooks' },
      { id: 'vd-events', name: 'Webhook Events', method: 'GET', path: '/webhook-events', description: 'List supported webhook event types' },
    ],
  },
  {
    name: 'Manus AI v2',
    baseUrl: 'https://api.manus.ai',
    description: 'Autonomous task creation, connectors, and execution state.',
    authType: 'api-key-header',
    authHeaderName: 'API_KEY',
    secretEnvVar: 'MANUS_API_KEY',
    endpoints: [
      { id: 'mn-tasks', name: 'List Tasks', method: 'GET', path: '/v2/tasks', description: 'List Manus AI tasks' },
      { id: 'mn-create', name: 'Create Task', method: 'POST', path: '/v2/tasks', description: 'Start autonomous Manus task', sampleBody: '{"prompt":"Audit today campaign analytics"}' },
    ],
  },
];

function ensureStarterConnectors(uid: string): Map<string, ApiAnythingConnector> {
  let map = connectorsByUid.get(uid);
  if (!map) {
    map = new Map();
    const now = new Date().toISOString();
    STARTER_TEMPLATES.forEach((tpl, idx) => {
      const id = `api_tpl_${idx + 1}`;
      map!.set(id, {
        ...tpl,
        id,
        uid,
        createdAt: now,
        updatedAt: now,
      });
    });
    connectorsByUid.set(uid, map);
  }
  return map;
}

export function listApiAnythingConnectors(uid: string): ApiAnythingConnector[] {
  const map = ensureStarterConnectors(uid);
  return Array.from(map.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function hydrateApiAnythingConnectors(uid: string, connectors: ApiAnythingConnector[]) {
  const map = ensureStarterConnectors(uid);
  for (const c of connectors) {
    if (c && c.id && c.baseUrl && !map.has(c.id)) {
      map.set(c.id, { ...c, uid });
    }
  }
}

export async function saveApiAnythingConnector(params: {
  uid: string;
  id?: string;
  name: string;
  baseUrl: string;
  description?: string;
  authType?: ApiAuthType;
  authHeaderName?: string;
  secretEnvVar?: string;
  endpoints?: ApiAnythingEndpoint[];
}): Promise<ApiAnythingConnector> {
  const parsedBase = await validatePublicHttpUrl(params.baseUrl.trim());
  const map = ensureStarterConnectors(params.uid);
  const now = new Date().toISOString();
  const id = params.id && map.has(params.id) ? params.id : `api_${crypto.randomUUID().slice(0, 10)}`;
  const existing = map.get(id);

  const cleanEndpoints: ApiAnythingEndpoint[] = (params.endpoints || []).slice(0, 40).map((ep, idx) => ({
    id: ep.id || `ep_${idx}_${Date.now()}`,
    name: String(ep.name || ep.path || 'Endpoint').slice(0, 80),
    method: (['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(String(ep.method).toUpperCase())
      ? String(ep.method).toUpperCase()
      : 'GET') as ApiAnythingEndpoint['method'],
    path: (ep.path || '/').startsWith('/') ? ep.path : `/${ep.path}`,
    description: String(ep.description || '').slice(0, 240),
    sampleBody: typeof ep.sampleBody === 'string' ? ep.sampleBody.slice(0, 4000) : undefined,
  }));

  const connector: ApiAnythingConnector = {
    id,
    uid: params.uid,
    name: params.name.trim().slice(0, 120) || parsedBase.hostname,
    baseUrl: parsedBase.toString().replace(/\/+$/, ''),
    description: String(params.description || '').trim().slice(0, 400),
    authType: params.authType || 'none',
    authHeaderName: String(params.authHeaderName || 'Authorization').trim().slice(0, 64),
    secretEnvVar: params.secretEnvVar?.trim().replace(/[^A-Z0-9_]/gi, '').slice(0, 64) || undefined,
    endpoints: cleanEndpoints.length > 0 ? cleanEndpoints : existing?.endpoints || [{ id: 'root', name: 'Root GET', method: 'GET', path: '/', description: 'Base endpoint' }],
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  map.set(id, connector);
  return connector;
}

export function deleteApiAnythingConnector(uid: string, connectorId: string): boolean {
  const map = ensureStarterConnectors(uid);
  return map.delete(connectorId);
}

export async function importOpenApiIntoConnector(params: {
  uid: string;
  specUrl?: string;
  rawSpecJson?: string;
  nameOverride?: string;
}): Promise<ApiAnythingConnector> {
  let specText = params.rawSpecJson?.trim() || '';
  let fallbackBase = '';

  if (!specText && params.specUrl) {
    const validated = await validatePublicHttpUrl(params.specUrl.trim());
    fallbackBase = validated.origin;
    const res = await fetch(validated.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch OpenAPI spec (HTTP ${res.status})`);
    }
    specText = await res.text();
  }

  if (!specText) {
    throw new Error('Provide either an OpenAPI JSON URL or paste the OpenAPI/Swagger JSON specification.');
  }

  const parsed = JSON.parse(specText) as {
    info?: { title?: string; description?: string };
    servers?: Array<{ url?: string }>;
    host?: string;
    basePath?: string;
    paths?: Record<string, Record<string, { summary?: string; operationId?: string; description?: string }>>;
  };

  const serverUrl =
    parsed.servers?.[0]?.url ||
    (parsed.host ? `https://${parsed.host}${parsed.basePath || ''}` : fallbackBase);
  if (!serverUrl) {
    throw new Error('Could not determine base server URL from OpenAPI spec.');
  }

  const endpoints: ApiAnythingEndpoint[] = [];
  const paths = parsed.paths || {};
  for (const [pathStr, ops] of Object.entries(paths)) {
    if (!ops || typeof ops !== 'object') continue;
    for (const [methodKey, detail] of Object.entries(ops)) {
      const mUpper = methodKey.toUpperCase();
      if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(mUpper)) continue;
      endpoints.push({
        id: `op_${endpoints.length + 1}`,
        name: String(detail?.operationId || detail?.summary || `${mUpper} ${pathStr}`).slice(0, 80),
        method: mUpper as ApiAnythingEndpoint['method'],
        path: pathStr.startsWith('/') ? pathStr : `/${pathStr}`,
        description: String(detail?.description || detail?.summary || '').slice(0, 200),
      });
      if (endpoints.length >= 35) break;
    }
    if (endpoints.length >= 35) break;
  }

  return saveApiAnythingConnector({
    uid: params.uid,
    name: params.nameOverride || parsed.info?.title || 'Imported OpenAPI',
    baseUrl: serverUrl,
    description: parsed.info?.description || 'Imported from OpenAPI/Swagger schema',
    authType: 'bearer',
    authHeaderName: 'Authorization',
    endpoints,
  });
}

export async function executeApiAnythingRequest(params: {
  uid: string;
  connectorId?: string;
  url?: string;
  method?: string;
  path?: string;
  headers?: Record<string, string>;
  runtimeToken?: string;
  body?: unknown;
}) {
  const map = ensureStarterConnectors(params.uid);
  const connector = params.connectorId ? map.get(params.connectorId) : undefined;

  let targetRaw = params.url?.trim() || '';
  if (!targetRaw && connector) {
    const cleanPath = (params.path || '/').startsWith('/') ? params.path || '/' : `/${params.path}`;
    targetRaw = `${connector.baseUrl}${cleanPath}`;
  }
  if (!targetRaw) {
    throw new Error('Provide either a valid connectorId + path or a full https:// URL.');
  }

  const targetUrl = await validatePublicHttpUrl(targetRaw);
  const method = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(String(params.method || 'GET').toUpperCase())
    ? String(params.method || 'GET').toUpperCase()
    : 'GET';

  const reqHeaders: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'OpenJarvis-APIAnything/1.0',
  };

  if (params.headers && typeof params.headers === 'object') {
    for (const [k, v] of Object.entries(params.headers)) {
      if (k && typeof v === 'string' && !/^(host|connection|content-length)$/i.test(k)) {
        reqHeaders[k] = v;
      }
    }
  }

  // Inject server env secret OR runtime token cleanly without storing plaintext secret
  const envSecret =
    connector?.secretEnvVar && process.env[connector.secretEnvVar]
      ? String(process.env[connector.secretEnvVar]).trim()
      : '';
  const effectiveSecret = (params.runtimeToken || envSecret || '').trim();

  if (effectiveSecret && connector) {
    if (connector.authType === 'bearer') {
      reqHeaders.Authorization = effectiveSecret.startsWith('Bearer ')
        ? effectiveSecret
        : `Bearer ${effectiveSecret}`;
    } else if (connector.authType === 'api-key-header') {
      reqHeaders[connector.authHeaderName || 'X-API-Key'] = effectiveSecret;
    } else if (connector.authType === 'basic') {
      reqHeaders.Authorization = effectiveSecret.startsWith('Basic ')
        ? effectiveSecret
        : `Basic ${Buffer.from(effectiveSecret).toString('base64')}`;
    } else if (connector.authType === 'query-param') {
      targetUrl.searchParams.set(connector.authHeaderName || 'api_key', effectiveSecret);
    }
  } else if (params.runtimeToken && !connector) {
    reqHeaders.Authorization = params.runtimeToken.startsWith('Bearer ')
      ? params.runtimeToken
      : `Bearer ${params.runtimeToken}`;
  }

  let bodyStr: string | undefined;
  if (method !== 'GET' && params.body !== undefined && params.body !== '') {
    bodyStr = typeof params.body === 'string' ? params.body : JSON.stringify(params.body);
    if (!reqHeaders['Content-Type']) {
      reqHeaders['Content-Type'] = 'application/json';
    }
  }

  const started = performance.now();
  const upstream = await fetch(targetUrl.toString(), {
    method,
    headers: reqHeaders,
    body: bodyStr,
    signal: AbortSignal.timeout(15_000),
  });
  const latencyMs = Math.round(performance.now() - started);

  const rawText = await upstream.text();
  let data: unknown = rawText;
  try {
    data = rawText ? JSON.parse(rawText) : null;
  } catch {
    data = rawText.slice(0, 4000);
  }

  const responseHeaders: Record<string, string> = {};
  upstream.headers.forEach((v, k) => {
    if (!/set-cookie/i.test(k)) responseHeaders[k] = v;
  });

  return {
    ok: upstream.ok,
    status: upstream.status,
    url: targetUrl.toString(),
    method,
    latencyMs,
    headers: responseHeaders,
    data,
  };
}

export function summarizeApiAnythingForPrompt(uid: string): string {
  const connectors = listApiAnythingConnectors(uid);
  if (connectors.length === 0) return '';
  return [
    'API ANYTHING REGISTERED CONNECTORS:',
    ...connectors.slice(0, 8).map(
      (c) =>
        `- ${c.name} (${c.baseUrl}, auth=${c.authType}): ${c.endpoints
          .slice(0, 5)
          .map((e) => `${e.method} ${e.path}`)
          .join(', ')}`,
    ),
  ].join('\n');
}
