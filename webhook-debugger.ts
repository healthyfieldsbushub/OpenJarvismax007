import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { WebhookProvider } from './webhooks-hub.ts';

/**
 * Real-Time Webhook Debugger Engine
 *
 * Captures every inbound webhook request (verified, rejected, or probed) with:
 *   - Exact server-side request processing latency (ms)
 *   - Recursive JSON payload schema inference & fingerprint hash
 *   - Automatic schema drift detection per `provider:event`
 *   - Real-time pub/sub EventEmitter for authenticated Server-Sent Events streaming
 *
 * SECURITY: All sensitive headers (Authorization, secrets, cookies, API keys)
 * are stripped before storage or broadcast. Buffers are strictly bounded.
 */

export interface SchemaFieldNode {
  path: string;
  type: string;
  sample: string;
  depth: number;
}

export interface SchemaDriftDiff {
  previousHash: string;
  added: string[];
  removed: string[];
  changed: Array<{ path: string; from: string; to: string }>;
}

export interface PayloadSchemaSummary {
  rootType: string;
  fieldCount: number;
  maxDepth: number;
  signatureHash: string;
  fields: SchemaFieldNode[];
  driftFromPrevious: SchemaDriftDiff | null;
}

export interface WebhookDebugEvent {
  id: string;
  provider: WebhookProvider;
  event: string;
  deliveryId: string;
  receivedAt: string;
  method: string;
  path: string;
  statusCode: number;
  latencyMs: number;
  payloadBytes: number;
  verified: boolean;
  simulated: boolean;
  duplicate: boolean;
  errorMessage?: string;
  headers: Record<string, string>;
  payload: unknown;
  schema: PayloadSchemaSummary;
}

export interface SchemaRegistryEntry {
  key: string;
  provider: WebhookProvider;
  event: string;
  observations: number;
  driftCount: number;
  lastSeenAt: string;
  latestHash: string;
  fieldCount: number;
  maxDepth: number;
  fields: SchemaFieldNode[];
}

export interface WebhookDebuggerMetrics {
  totalRequests: number;
  avgLatencyMs: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  maxLatencyMs: number;
  errorRatePct: number;
  schemaCount: number;
  schemaDriftCount: number;
  byProvider: Record<
    WebhookProvider,
    { count: number; avgLatencyMs: number; maxLatencyMs: number; errorCount: number }
  >;
}

export type WebhookDebuggerStreamMessage =
  | { type: 'trace'; event: WebhookDebugEvent; metrics: WebhookDebuggerMetrics }
  | { type: 'cleared'; provider?: WebhookProvider; metrics: WebhookDebuggerMetrics };

const MAX_DEBUG_EVENTS = 250;
const MAX_SCHEMA_DEPTH = 6;
const MAX_SCHEMA_FIELDS = 80;

const debugEvents: WebhookDebugEvent[] = [];
const schemaRegistry = new Map<string, SchemaRegistryEntry>();
const debuggerBus = new EventEmitter();
debuggerBus.setMaxListeners(100);

function isValidProvider(val: string | undefined): val is WebhookProvider {
  return (
    val === 'viraldashboard' ||
    val === 'anychat' ||
    val === 'dialora' ||
    val === 'manus' ||
    val === 'classin'
  );
}

function sanitizeDebugHeaders(headers: Record<string, string> | undefined): Record<string, string> {
  const safe: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers || {})) {
    const lower = k.toLowerCase();
    if (
      lower.includes('secret') ||
      lower.includes('authorization') ||
      lower.includes('cookie') ||
      lower.includes('api-key') ||
      lower.includes('token')
    ) {
      continue;
    }
    safe[lower] = String(v).slice(0, 240);
  }
  return safe;
}

function inferPrimitiveType(val: unknown): string {
  if (val === null) return 'null';
  if (Array.isArray(val)) return 'array';
  const t = typeof val;
  if (t === 'string') {
    const s = val as string;
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(s)) return 'string(iso-date)';
    if (/^https?:\/\//i.test(s)) return 'string(url)';
    if (/^\+\d{7,15}$/.test(s.replace(/\s+/g, ''))) return 'string(e164-phone)';
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return 'string(email)';
    return 'string';
  }
  if (t === 'number') {
    return Number.isInteger(val as number) ? 'integer' : 'float';
  }
  return t;
}

function formatSampleValue(val: unknown): string {
  if (val === null) return 'null';
  if (val === undefined) return 'undefined';
  if (typeof val === 'string') {
    return val.length > 64 ? `"${val.slice(0, 61)}..."` : `"${val}"`;
  }
  if (typeof val === 'number' || typeof val === 'boolean') {
    return String(val);
  }
  if (Array.isArray(val)) {
    return `[${val.length} item${val.length === 1 ? '' : 's'}]`;
  }
  if (typeof val === 'object') {
    const keys = Object.keys(val as Record<string, unknown>);
    return `{${keys.length} key${keys.length === 1 ? '' : 's'}}`;
  }
  return String(val).slice(0, 64);
}

export function extractPayloadSchema(payload: unknown): Omit<PayloadSchemaSummary, 'driftFromPrevious'> {
  const fields: SchemaFieldNode[] = [];
  let maxDepth = 0;

  const visit = (value: unknown, currentPath: string, depth: number) => {
    if (fields.length >= MAX_SCHEMA_FIELDS) return;
    if (depth > maxDepth) maxDepth = depth;

    if (value === null || typeof value !== 'object') {
      if (currentPath) {
        fields.push({
          path: currentPath,
          type: inferPrimitiveType(value),
          sample: formatSampleValue(value),
          depth,
        });
      }
      return;
    }

    if (Array.isArray(value)) {
      const elemTypes = Array.from(new Set(value.slice(0, 10).map((item) => inferPrimitiveType(item))));
      const arrayType = elemTypes.length > 0 ? `array<${elemTypes.join('|')}>` : 'array<empty>';
      if (currentPath) {
        fields.push({
          path: currentPath,
          type: arrayType,
          sample: formatSampleValue(value),
          depth,
        });
      }
      if (depth < MAX_SCHEMA_DEPTH && value.length > 0 && typeof value[0] === 'object' && value[0] !== null) {
        visit(value[0], currentPath ? `${currentPath}[]` : '[]', depth + 1);
      }
      return;
    }

    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    if (currentPath && keys.length === 0) {
      fields.push({ path: currentPath, type: 'object(empty)', sample: '{}', depth });
      return;
    }

    if (currentPath) {
      fields.push({
        path: currentPath,
        type: 'object',
        sample: formatSampleValue(record),
        depth,
      });
    }

    if (depth >= MAX_SCHEMA_DEPTH) return;

    for (const key of keys) {
      if (fields.length >= MAX_SCHEMA_FIELDS) break;
      const nextPath = currentPath ? `${currentPath}.${key}` : key;
      visit(record[key], nextPath, depth + 1);
    }
  };

  const rootType = inferPrimitiveType(payload);
  visit(payload, '', 0);

  const canonical = fields
    .map((f) => `${f.path}:${f.type}`)
    .sort()
    .join('|');
  const signatureHash = crypto.createHash('sha256').update(`${rootType}|${canonical}`).digest('hex').slice(0, 12);

  return {
    rootType,
    fieldCount: fields.length,
    maxDepth,
    signatureHash,
    fields,
  };
}

function diffSchemas(
  previousFields: SchemaFieldNode[],
  nextFields: SchemaFieldNode[],
  previousHash: string,
): SchemaDriftDiff | null {
  const prevMap = new Map(previousFields.map((f) => [f.path, f.type]));
  const nextMap = new Map(nextFields.map((f) => [f.path, f.type]));

  const added: string[] = [];
  const removed: string[] = [];
  const changed: Array<{ path: string; from: string; to: string }> = [];

  for (const [path, nextType] of nextMap.entries()) {
    if (!prevMap.has(path)) {
      added.push(path);
    } else {
      const prevType = prevMap.get(path)!;
      if (prevType !== nextType) {
        changed.push({ path, from: prevType, to: nextType });
      }
    }
  }

  for (const path of prevMap.keys()) {
    if (!nextMap.has(path)) {
      removed.push(path);
    }
  }

  if (added.length === 0 && removed.length === 0 && changed.length === 0) {
    return null;
  }

  return { previousHash, added, removed, changed };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

export function computeWebhookDebuggerMetrics(provider?: string): WebhookDebuggerMetrics {
  const filtered = isValidProvider(provider)
    ? debugEvents.filter((e) => e.provider === provider)
    : debugEvents;

  const byProvider: WebhookDebuggerMetrics['byProvider'] = {
    viraldashboard: { count: 0, avgLatencyMs: 0, maxLatencyMs: 0, errorCount: 0 },
    anychat: { count: 0, avgLatencyMs: 0, maxLatencyMs: 0, errorCount: 0 },
    dialora: { count: 0, avgLatencyMs: 0, maxLatencyMs: 0, errorCount: 0 },
    manus: { count: 0, avgLatencyMs: 0, maxLatencyMs: 0, errorCount: 0 },
    classin: { count: 0, avgLatencyMs: 0, maxLatencyMs: 0, errorCount: 0 },
  };

  const sumByProvider: Record<WebhookProvider, number> = {
    viraldashboard: 0,
    anychat: 0,
    dialora: 0,
    manus: 0,
    classin: 0,
  };

  const latencies: number[] = [];
  let errorCount = 0;
  let schemaDriftCount = 0;

  for (const ev of filtered) {
    latencies.push(ev.latencyMs);
    if (ev.statusCode >= 400) errorCount += 1;
    if (ev.schema.driftFromPrevious) schemaDriftCount += 1;

    const bucket = byProvider[ev.provider];
    if (bucket) {
      bucket.count += 1;
      sumByProvider[ev.provider] += ev.latencyMs;
      if (ev.latencyMs > bucket.maxLatencyMs) {
        bucket.maxLatencyMs = Number(ev.latencyMs.toFixed(2));
      }
      if (ev.statusCode >= 400) {
        bucket.errorCount += 1;
      }
    }
  }

  for (const key of Object.keys(byProvider) as WebhookProvider[]) {
    const b = byProvider[key];
    b.avgLatencyMs = b.count > 0 ? Number((sumByProvider[key] / b.count).toFixed(2)) : 0;
  }

  const sortedLatencies = [...latencies].sort((a, b) => a - b);
  const totalLatency = latencies.reduce((acc, v) => acc + v, 0);
  const total = filtered.length;

  const matchingSchemas = isValidProvider(provider)
    ? Array.from(schemaRegistry.values()).filter((s) => s.provider === provider)
    : Array.from(schemaRegistry.values());

  return {
    totalRequests: total,
    avgLatencyMs: total > 0 ? Number((totalLatency / total).toFixed(2)) : 0,
    p50LatencyMs: percentile(sortedLatencies, 50),
    p95LatencyMs: percentile(sortedLatencies, 95),
    maxLatencyMs: sortedLatencies.length > 0 ? Number(sortedLatencies[sortedLatencies.length - 1].toFixed(2)) : 0,
    errorRatePct: total > 0 ? Number(((errorCount / total) * 100).toFixed(1)) : 0,
    schemaCount: matchingSchemas.length,
    schemaDriftCount,
    byProvider,
  };
}

export function recordWebhookDebugTrace(params: {
  provider: WebhookProvider;
  event: string;
  deliveryId?: string;
  method?: string;
  path: string;
  statusCode: number;
  latencyMs: number;
  payloadBytes?: number;
  verified: boolean;
  simulated?: boolean;
  duplicate?: boolean;
  errorMessage?: string;
  headers?: Record<string, string>;
  payload: unknown;
}): WebhookDebugEvent {
  const safeProvider: WebhookProvider = isValidProvider(params.provider)
    ? params.provider
    : 'viraldashboard';
  const cleanEvent = String(params.event || `${safeProvider}.event`).slice(0, 120);
  const receivedAt = new Date().toISOString();
  const baseSchema = extractPayloadSchema(params.payload);

  const schemaKey = `${safeProvider}:${cleanEvent}`;
  const existing = schemaRegistry.get(schemaKey);

  let driftFromPrevious: SchemaDriftDiff | null = null;
  if (existing && existing.latestHash !== baseSchema.signatureHash) {
    driftFromPrevious = diffSchemas(existing.fields, baseSchema.fields, existing.latestHash);
  }

  schemaRegistry.set(schemaKey, {
    key: schemaKey,
    provider: safeProvider,
    event: cleanEvent,
    observations: (existing?.observations || 0) + 1,
    driftCount: (existing?.driftCount || 0) + (driftFromPrevious ? 1 : 0),
    lastSeenAt: receivedAt,
    latestHash: baseSchema.signatureHash,
    fieldCount: baseSchema.fieldCount,
    maxDepth: baseSchema.maxDepth,
    fields: baseSchema.fields,
  });

  const payloadBytes =
    typeof params.payloadBytes === 'number' && Number.isFinite(params.payloadBytes)
      ? Math.max(0, Math.round(params.payloadBytes))
      : Buffer.byteLength(
          typeof params.payload === 'string' ? params.payload : JSON.stringify(params.payload ?? {}),
          'utf8',
        );

  const latencyMs = Number(Math.max(0.01, params.latencyMs).toFixed(2));

  const trace: WebhookDebugEvent = {
    id: `wdbg-${crypto.randomUUID().slice(0, 12)}`,
    provider: safeProvider,
    event: cleanEvent,
    deliveryId: String(params.deliveryId || `${safeProvider}-${crypto.randomUUID().slice(0, 10)}`).slice(0, 120),
    receivedAt,
    method: String(params.method || 'POST').toUpperCase(),
    path: String(params.path || `/webhooks/${safeProvider}`).slice(0, 180),
    statusCode: params.statusCode,
    latencyMs,
    payloadBytes,
    verified: Boolean(params.verified),
    simulated: Boolean(params.simulated),
    duplicate: Boolean(params.duplicate),
    errorMessage: params.errorMessage ? String(params.errorMessage).slice(0, 240) : undefined,
    headers: sanitizeDebugHeaders(params.headers),
    payload: params.payload,
    schema: {
      ...baseSchema,
      driftFromPrevious,
    },
  };

  debugEvents.unshift(trace);
  if (debugEvents.length > MAX_DEBUG_EVENTS) {
    debugEvents.length = MAX_DEBUG_EVENTS;
  }

  const metrics = computeWebhookDebuggerMetrics();
  debuggerBus.emit('event', { type: 'trace', event: trace, metrics } satisfies WebhookDebuggerStreamMessage);

  return trace;
}

export function getWebhookDebuggerSnapshot(provider?: string) {
  const filteredEvents = isValidProvider(provider)
    ? debugEvents.filter((e) => e.provider === provider)
    : debugEvents;
  const schemas = Array.from(schemaRegistry.values())
    .filter((s) => (!isValidProvider(provider) ? true : s.provider === provider))
    .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));

  return {
    events: filteredEvents,
    metrics: computeWebhookDebuggerMetrics(provider),
    schemas,
  };
}

export function clearWebhookDebugEvents(provider?: string): number {
  let removed = 0;
  if (isValidProvider(provider)) {
    for (let i = debugEvents.length - 1; i >= 0; i--) {
      if (debugEvents[i].provider === provider) {
        debugEvents.splice(i, 1);
        removed += 1;
      }
    }
    for (const [k, v] of schemaRegistry.entries()) {
      if (v.provider === provider) schemaRegistry.delete(k);
    }
  } else {
    removed = debugEvents.length;
    debugEvents.length = 0;
    schemaRegistry.clear();
  }

  const metrics = computeWebhookDebuggerMetrics();
  debuggerBus.emit('event', {
    type: 'cleared',
    provider: isValidProvider(provider) ? provider : undefined,
    metrics,
  } satisfies WebhookDebuggerStreamMessage);

  return removed;
}

export function subscribeWebhookDebugger(
  listener: (msg: WebhookDebuggerStreamMessage) => void,
): () => void {
  debuggerBus.on('event', listener);
  return () => {
    debuggerBus.off('event', listener);
  };
}
