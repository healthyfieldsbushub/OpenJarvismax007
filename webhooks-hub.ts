import crypto from 'node:crypto';
import { getSecretValue, hasSecret, SECRET_CANDIDATES } from './secrets-resolver.ts';

// ---------------------------------------------------------------------------
// Unified Multi-Provider Webhooks Hub
// Supports:
//   1. ViralDashboard Public API v1 (HMAC-SHA256 t=<unix>,v1=<hex>)
//   2. AnyChat.one Omnichannel Messaging & CRM (HMAC-SHA256 / shared secret)
//   3. Dialora Voice AI & QR Calls (HMAC-SHA256 / shared secret)
//   4. Manus AI v2 Autonomous Tasks (RSA-SHA256 public key + Engagement Queue)
//   5. ClassIn EEO Live Classrooms (HMAC-SHA256 / MD5 safeKey + 300s replay guard)
// ---------------------------------------------------------------------------

export type WebhookProvider = 'viraldashboard' | 'anychat' | 'dialora' | 'manus' | 'classin';

const VIRALDASHBOARD_API_BASE = 'https://viraldashboard.io/api/public/v1';
const WEBHOOK_TIMESTAMP_TOLERANCE_SEC = 300;
const PRODUCTION_WEBHOOK_ORIGIN = 'https://openjarvismax007.ai.studio';

export const VIRALDASHBOARD_WEBHOOK_EVENTS = [
  { event: 'post.published', category: 'Post Lifecycle', description: 'Fired when a scheduled or queued post is published across social channels.' },
  { event: 'post.failed', category: 'Post Lifecycle', description: 'Fired when publishing fails on a social platform so retries or alerts can trigger.' },
  { event: 'post.scheduled', category: 'Post Lifecycle', description: 'Fired when a post enters the publishing schedule.' },
  { event: 'account.connected', category: 'Accounts & OAuth', description: 'Fired when an API-initiated OAuth account connection succeeds.' },
  { event: 'account.disconnected', category: 'Accounts & OAuth', description: 'Fired when a connected social channel token expires or is revoked.' },
  { event: 'brand.created', category: 'Workspace & Brands', description: 'Fired when a new brand workspace is created.' },
  { event: 'inbox.message_received', category: 'Social Inbox', description: 'Fired when a new social inbox comment or DM arrives.' },
] as const;

const ALLOWED_ANYCHAT_HOSTS = new Set([
  'api.anychat.one',
  'app.anychat.one',
  'api.anychat.ai',
  'gateway.anychat.ai',
]);

export const ANYCHAT_WEBHOOK_EVENTS = [
  { event: 'message.received', category: 'Messaging', description: 'Incoming customer message across WhatsApp, LiveChat, Messenger, IG, or Email.' },
  { event: 'message.sent', category: 'Messaging', description: 'Outbound agent or bot message dispatched from AnyChat.' },
  { event: 'message.delivered', category: 'Messaging', description: 'Delivery receipt confirmed by the downstream channel.' },
  { event: 'message.read', category: 'Messaging', description: 'Customer read receipt confirmation.' },
  { event: 'message.failed', category: 'Messaging', description: 'Outbound message delivery failed.' },
  { event: 'conversation.created', category: 'Conversations', description: 'New customer conversation opened.' },
  { event: 'conversation.updated', category: 'Conversations', description: 'Conversation status, custom fields, or metadata updated.' },
  { event: 'conversation.assigned', category: 'Conversations', description: 'Conversation assigned to a human agent or AI bot.' },
  { event: 'conversation.closed', category: 'Conversations', description: 'Conversation resolved or closed.' },
  { event: 'contact.created', category: 'CRM & Contacts', description: 'New contact record created in AnyChat CRM.' },
  { event: 'contact.updated', category: 'CRM & Contacts', description: 'Contact profile fields or ZAR billing metadata updated.' },
  { event: 'contact.tagged', category: 'CRM & Contacts', description: 'Tag added or removed on a contact.' },
  { event: 'flow.triggered', category: 'Automation Flows', description: 'AnyChat automation flow or webhook node executed.' },
  { event: 'flow.completed', category: 'Automation Flows', description: 'AnyChat automation flow finished running.' },
  { event: 'whatsapp.incoming', category: 'WhatsApp', description: 'Incoming WhatsApp message, media attachment, or interactive reply.' },
  { event: 'whatsapp.status', category: 'WhatsApp', description: 'WhatsApp delivery/read/failed status update.' },
  { event: 'channel.connected', category: 'Channels', description: 'Omnichannel inbox channel connected.' },
  { event: 'channel.disconnected', category: 'Channels', description: 'Omnichannel inbox channel disconnected.' },
] as const;

export const DIALORA_WEBHOOK_EVENTS = [
  { event: 'call.started', category: 'Voice Calls', description: 'Inbound or outbound Dialora voice call session initiated.' },
  { event: 'call.completed', category: 'Voice Calls', description: 'Call completed with duration, caller E.164 number, and summary.' },
  { event: 'call.missed', category: 'Voice Calls', description: 'Caller hung up or missed agent pickup; triggers WhatsApp follow-up draft.' },
  { event: 'call.escalated', category: 'Escalations', description: 'Caller requested human owner review or triggered a Golden Rules escalation.' },
  { event: 'transcript.ready', category: 'Transcripts', description: 'Full call transcript processed and ready for ZW/MZ/ZA Jarvis Social reply.' },
  { event: 'voicemail.received', category: 'Voicemail', description: 'Voicemail recording and transcript captured for async engagement triage.' },
] as const;

export const MANUS_WEBHOOK_EVENTS = [
  { event: 'task_created', category: 'Agent Tasks', description: 'Manus AI v2 autonomous task created and queued for execution.' },
  { event: 'task_progress', category: 'Agent Tasks', description: 'Incremental milestone or tool progress update from a running Manus task.' },
  { event: 'task_stopped', category: 'Agent Tasks', description: 'Manus task finished or paused awaiting human input; queued for ENGAGEMENT_24_7.' },
  { event: 'task_completed', category: 'Agent Tasks', description: 'Manus task completed successfully with final structured output.' },
  { event: 'task_failed', category: 'Agent Tasks', description: 'Manus task encountered an error; surfaced in Jarvis Social 24/7 Monitor.' },
  { event: 'agent_message', category: 'Agent Messaging', description: 'Direct agent message emitted during task execution.' },
] as const;

export const CLASSIN_WEBHOOK_EVENTS = [
  { event: 'class.started', category: 'Live Classroom', description: 'ClassIn live classroom session started by teacher.' },
  { event: 'class.ended', category: 'Live Classroom', description: 'ClassIn classroom session ended; triggers attendance & replay summary.' },
  { event: 'attendance.checked_in', category: 'Attendance', description: 'Student checked into or departed from a scheduled ClassIn lesson.' },
  { event: 'recording.ready', category: 'Cloud Recording', description: 'ClassIn cloud recording processed and ready to dispatch to parents/learners.' },
  { event: 'homework.submitted', category: 'Assessments', description: 'Student submitted homework in ClassIn; ready for rubric grading agent.' },
  { event: 'student.enrolled', category: 'Enrollments', description: 'Student enrolled into a ClassIn course via MCP or EEO API.' },
] as const;

export interface CapturedWebhookLog {
  id: string;
  provider: WebhookProvider;
  event: string;
  deliveryId: string;
  receivedAt: string;
  verified: boolean;
  simulated: boolean;
  headers: Record<string, string>;
  payload: unknown;
}

const MAX_WEBHOOK_LOGS = 250;
const MAX_SEEN_DELIVERIES = 2000;
const webhookLogs: CapturedWebhookLog[] = [];
const seenDeliveryIds = new Set<string>();

function isValidProvider(val: string | undefined): val is WebhookProvider {
  return val === 'viraldashboard' || val === 'anychat' || val === 'dialora' || val === 'manus' || val === 'classin';
}

function trackDeliveryId(key: string): boolean {
  if (seenDeliveryIds.has(key)) return true;
  seenDeliveryIds.add(key);
  if (seenDeliveryIds.size > MAX_SEEN_DELIVERIES) {
    const first = seenDeliveryIds.values().next().value;
    if (first) seenDeliveryIds.delete(first);
  }
  return false;
}

function recordWebhookLog(entry: CapturedWebhookLog) {
  webhookLogs.unshift(entry);
  if (webhookLogs.length > MAX_WEBHOOK_LOGS) {
    webhookLogs.length = MAX_WEBHOOK_LOGS;
  }
}

/**
 * Allows sibling verified webhook handlers (Dialora in jarvis-social.ts, Manus in server/webhooks/manus.js)
 * to mirror sanitized verified deliveries into the unified Webhook Delivery Inbox.
 * SECURITY: Only pass safe metadata headers — never Authorization or secret headers.
 */
export function recordExternalWebhookDelivery(params: {
  provider: WebhookProvider;
  event: string;
  deliveryId: string;
  verified: boolean;
  simulated?: boolean;
  headers?: Record<string, string>;
  payload: unknown;
}): CapturedWebhookLog {
  const safeHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(params.headers || {})) {
    const lower = k.toLowerCase();
    if (
      lower.includes('secret') ||
      lower.includes('authorization') ||
      lower.includes('cookie') ||
      lower.includes('api-key')
    ) {
      continue;
    }
    safeHeaders[lower] = String(v).slice(0, 240);
  }

  const entry: CapturedWebhookLog = {
    id: `whl-${crypto.randomUUID().slice(0, 12)}`,
    provider: params.provider,
    event: String(params.event || `${params.provider}.event`).slice(0, 120),
    deliveryId: String(params.deliveryId || `${params.provider}-${crypto.randomUUID()}`).slice(0, 120),
    receivedAt: new Date().toISOString(),
    verified: Boolean(params.verified),
    simulated: Boolean(params.simulated),
    headers: safeHeaders,
    payload: params.payload,
  };
  recordWebhookLog(entry);
  return entry;
}

export function listWebhookLogs(provider?: string): CapturedWebhookLog[] {
  if (isValidProvider(provider)) {
    return webhookLogs.filter((l) => l.provider === provider);
  }
  return webhookLogs;
}

export function clearWebhookLogs(provider?: string): number {
  if (isValidProvider(provider)) {
    const before = webhookLogs.length;
    for (let i = webhookLogs.length - 1; i >= 0; i--) {
      if (webhookLogs[i].provider === provider) {
        webhookLogs.splice(i, 1);
      }
    }
    return before - webhookLogs.length;
  }
  const count = webhookLogs.length;
  webhookLogs.length = 0;
  seenDeliveryIds.clear();
  return count;
}

export function getWebhookDeliveryStats() {
  const byProvider: Record<WebhookProvider, number> = {
    viraldashboard: 0,
    anychat: 0,
    dialora: 0,
    manus: 0,
    classin: 0,
  };
  let verifiedCount = 0;
  let simulatedCount = 0;
  for (const entry of webhookLogs) {
    byProvider[entry.provider] = (byProvider[entry.provider] || 0) + 1;
    if (entry.verified) verifiedCount += 1;
    if (entry.simulated) simulatedCount += 1;
  }
  return {
    totalDeliveries: webhookLogs.length,
    verifiedCount,
    simulatedCount,
    byProvider,
  };
}

function safeTimingEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// ---------------------------------------------------------------------------
// ViralDashboard Status, Signature Verification & API Proxy
// ---------------------------------------------------------------------------

export function getViralDashboardStatus() {
  return {
    apiConfigured: hasSecret([...SECRET_CANDIDATES.viralDashboardApiKey]),
    webhookSecretConfigured: hasSecret([...SECRET_CANDIDATES.viralDashboardWebhookSecret]),
    apiBase: VIRALDASHBOARD_API_BASE,
    appUrl: 'https://app.viraldashboard.io',
    docsUrl: 'https://viraldashboard.io/en/developers/docs/webhooks',
    receiverPath: '/webhooks/viraldashboard',
    aliasReceiverPath: '/api/webhooks/viraldashboard',
    envVars: ['VD_API_KEY', 'VD_WEBHOOK_SECRET'],
    events: VIRALDASHBOARD_WEBHOOK_EVENTS,
  };
}

/**
 * Verifies ViralDashboard's official X-Webhook-Signature header:
 * `t=<unix-timestamp>,v1=<hmac-sha256-hex>` over `${t}.${rawBody}`.
 * Fails closed when VD_WEBHOOK_SECRET is unset.
 */
export function verifyAndProcessViralDashboardWebhook(params: {
  rawBody: string;
  signatureHeader: string;
  eventHeader: string;
  deliveryIdHeader: string;
  timestampHeader: string;
}): { status: number; body: Record<string, unknown>; duplicate?: boolean } {
  const secret = getSecretValue([...SECRET_CANDIDATES.viralDashboardWebhookSecret]);
  if (!secret) {
    return {
      status: 503,
      body: { error: 'VD_WEBHOOK_SECRET is not configured on the server. Add it in Settings -> Secrets.' },
    };
  }

  const parts: Record<string, string> = {};
  for (const segment of params.signatureHeader.split(',')) {
    const idx = segment.indexOf('=');
    if (idx > 0) {
      parts[segment.slice(0, idx).trim()] = segment.slice(idx + 1).trim();
    }
  }
  const t = parts.t;
  const v1 = parts.v1;
  if (!t || !v1 || !/^\d+$/.test(t) || !/^[a-fA-F0-9]{64}$/.test(v1)) {
    return { status: 400, body: { error: 'Malformed X-Webhook-Signature header.' } };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - Number(t)) > WEBHOOK_TIMESTAMP_TOLERANCE_SEC) {
    return { status: 400, body: { error: 'Stale webhook timestamp outside replay tolerance.' } };
  }

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${t}.${params.rawBody}`, 'utf8')
    .digest('hex');

  if (!safeTimingEqual(expected, v1.toLowerCase())) {
    return { status: 401, body: { error: 'Invalid ViralDashboard webhook signature.' } };
  }

  const deliveryId = params.deliveryIdHeader || `vd-${crypto.randomUUID()}`;
  if (trackDeliveryId(`vd:${deliveryId}`)) {
    return { status: 200, body: { ok: true, duplicate: true, deliveryId }, duplicate: true };
  }

  let parsedPayload: unknown = {};
  try {
    parsedPayload = params.rawBody ? JSON.parse(params.rawBody) : {};
  } catch {
    parsedPayload = { raw: params.rawBody.slice(0, 2000) };
  }

  const payloadEvent =
    typeof parsedPayload === 'object' && parsedPayload !== null && 'event' in parsedPayload
      ? String((parsedPayload as { event?: unknown }).event || '')
      : '';
  const eventName = params.eventHeader || payloadEvent || 'viraldashboard.event';

  recordWebhookLog({
    id: `whl-${crypto.randomUUID().slice(0, 12)}`,
    provider: 'viraldashboard',
    event: eventName,
    deliveryId,
    receivedAt: new Date().toISOString(),
    verified: true,
    simulated: false,
    headers: {
      'x-webhook-event': params.eventHeader || '',
      'x-webhook-delivery-id': deliveryId,
      'x-webhook-timestamp': params.timestampHeader || t,
    },
    payload: parsedPayload,
  });

  return { status: 200, body: { ok: true, deliveryId, event: eventName } };
}

export async function viralDashboardApiRequest(params: {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body?: unknown;
  idempotencyKey?: string;
}) {
  const apiKey = getSecretValue([...SECRET_CANDIDATES.viralDashboardApiKey]);
  if (!apiKey) {
    throw new Error('VD_API_KEY is not configured on the server. Add it in Settings -> Secrets.');
  }
  const cleanPath = params.path.startsWith('/') ? params.path : `/${params.path}`;
  if (cleanPath.includes('..') || cleanPath.includes('://') || cleanPath.includes('\\')) {
    throw new Error('Invalid ViralDashboard API path.');
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json',
  };
  if (params.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (params.idempotencyKey) {
    headers['Idempotency-Key'] = params.idempotencyKey;
  }

  const res = await fetch(`${VIRALDASHBOARD_API_BASE}${cleanPath}`, {
    method: params.method,
    headers,
    body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
    signal: AbortSignal.timeout(15000),
  });

  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text.slice(0, 1000) };
  }
  return { ok: res.ok, status: res.status, data };
}

// ---------------------------------------------------------------------------
// AnyChat Status, Signature Verification & Developer API Proxy
// ---------------------------------------------------------------------------

export function getAnyChatBaseUrl(): string {
  const raw = (getSecretValue([...SECRET_CANDIDATES.anychatApiBase]) || 'https://api.anychat.one').replace(/\/+$/, '');
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' && ALLOWED_ANYCHAT_HOSTS.has(parsed.hostname.toLowerCase())) {
      return parsed.origin;
    }
  } catch {
    // fallback
  }
  return 'https://api.anychat.one';
}

export interface AnyChatNormalizedInbound {
  shouldEnqueueEngagement: boolean;
  channel: 'whatsapp_cloud' | 'whatsapp_qr' | 'facebook_messenger' | 'instagram_dm' | 'email';
  sourceLabel: string;
  customerName: string;
  contact: string;
  question: string;
  threadId?: string;
  countryHint?: string;
}

export function getAnyChatStatus() {
  return {
    apiConfigured: hasSecret([...SECRET_CANDIDATES.anychatApiKey]),
    webhookSecretConfigured: hasSecret([...SECRET_CANDIDATES.anychatWebhookSecret]),
    apiBase: getAnyChatBaseUrl(),
    appUrl: 'https://app.anychat.one',
    docsUrl: 'https://docs.anychat.one/',
    apiDocsUrl: 'https://docs.anychat.one/developers/api',
    receiverPath: '/webhooks/anychat',
    aliasReceiverPath: '/api/webhooks/anychat',
    envVars: ['ANYCHAT_API_KEY', 'ANYCHAT_WEBHOOK_SECRET', 'ANYCHAT_API_BASE'],
    quickPaths: [
      '/v1/webhooks',
      '/v1/contacts',
      '/v1/conversations',
      '/v1/messages',
      '/v1/channels',
      '/v1/flows',
      '/v1/agents',
    ],
    events: ANYCHAT_WEBHOOK_EVENTS,
  };
}

function mapAnyChatChannel(rawChannel: string, eventName: string): {
  channel: AnyChatNormalizedInbound['channel'];
  sourceLabel: string;
} {
  const lower = `${rawChannel} ${eventName}`.toLowerCase();
  if (lower.includes('qr')) return { channel: 'whatsapp_qr', sourceLabel: 'AnyChat WhatsApp QR' };
  if (lower.includes('whatsapp') || lower.includes('wa')) return { channel: 'whatsapp_cloud', sourceLabel: 'AnyChat WhatsApp' };
  if (lower.includes('instagram') || lower.includes('ig')) return { channel: 'instagram_dm', sourceLabel: 'AnyChat Instagram' };
  if (lower.includes('messenger') || lower.includes('facebook') || lower.includes('fb')) {
    return { channel: 'facebook_messenger', sourceLabel: 'AnyChat Messenger' };
  }
  if (lower.includes('email') || lower.includes('mail')) return { channel: 'email', sourceLabel: 'AnyChat Email' };
  return { channel: 'whatsapp_cloud', sourceLabel: `AnyChat (${rawChannel || 'omnichannel'})` };
}

/**
 * Verifies inbound AnyChat webhooks via HMAC-SHA256 signature headers
 * (`X-AnyChat-Signature`, `X-Webhook-Signature`, `X-Hub-Signature-256`)
 * including 300s timestamp replay guard when `t=<unix>,v1=<hex>` is used,
 * OR constant-time shared secret header (`X-AnyChat-Secret`, `X-Webhook-Secret`, `Authorization: Bearer`).
 * Fails closed (503) when ANYCHAT_WEBHOOK_SECRET is not configured.
 */
export function verifyAndProcessAnyChatWebhook(params: {
  rawBody: string;
  headers: Record<string, string>;
}): {
  status: number;
  body: Record<string, unknown>;
  duplicate?: boolean;
  normalizedInbound?: AnyChatNormalizedInbound;
} {
  const secret = getSecretValue([...SECRET_CANDIDATES.anychatWebhookSecret]);
  if (!secret) {
    return {
      status: 503,
      body: { error: 'ANYCHAT_WEBHOOK_SECRET is not configured on the server. Add it in Settings -> Secrets.' },
    };
  }

  const h = (name: string) => params.headers[name.toLowerCase()] || '';
  const sigHeader = h('x-anychat-signature') || h('x-webhook-signature') || h('x-hub-signature-256');
  const tokenHeader =
    h('x-anychat-secret') ||
    h('x-webhook-secret') ||
    (h('authorization').startsWith('Bearer ') ? h('authorization').slice(7).trim() : '');

  let verified = false;

  if (sigHeader) {
    const cleanSig = sigHeader.replace(/^sha256=/i, '').trim();
    const expectedHex = crypto.createHmac('sha256', secret).update(params.rawBody, 'utf8').digest('hex');
    const expectedB64 = crypto.createHmac('sha256', secret).update(params.rawBody, 'utf8').digest('base64');

    if (cleanSig.includes('v1=')) {
      const parts: Record<string, string> = {};
      for (const seg of cleanSig.split(',')) {
        const idx = seg.indexOf('=');
        if (idx > 0) parts[seg.slice(0, idx).trim()] = seg.slice(idx + 1).trim();
      }
      if (parts.t && parts.v1 && /^\d+$/.test(parts.t)) {
        const nowSec = Math.floor(Date.now() / 1000);
        if (Math.abs(nowSec - Number(parts.t)) > WEBHOOK_TIMESTAMP_TOLERANCE_SEC) {
          return { status: 400, body: { error: 'Stale AnyChat webhook timestamp outside replay tolerance.' } };
        }
        const tsHmac = crypto
          .createHmac('sha256', secret)
          .update(`${parts.t}.${params.rawBody}`, 'utf8')
          .digest('hex');
        verified = safeTimingEqual(tsHmac, parts.v1.toLowerCase());
      }
    } else {
      verified = safeTimingEqual(expectedHex, cleanSig.toLowerCase()) || safeTimingEqual(expectedB64, cleanSig);
    }
  } else if (tokenHeader) {
    verified = safeTimingEqual(secret, tokenHeader);
  }

  if (!verified) {
    return { status: 401, body: { error: 'Invalid AnyChat webhook signature or secret header.' } };
  }

  let parsedPayload: unknown = {};
  try {
    parsedPayload = params.rawBody ? JSON.parse(params.rawBody) : {};
  } catch {
    parsedPayload = { raw: params.rawBody.slice(0, 2000) };
  }

  const obj = typeof parsedPayload === 'object' && parsedPayload !== null ? (parsedPayload as Record<string, unknown>) : {};
  const dataObj =
    typeof obj.data === 'object' && obj.data !== null ? (obj.data as Record<string, unknown>) : obj;
  const contactObj =
    typeof dataObj.contact === 'object' && dataObj.contact !== null
      ? (dataObj.contact as Record<string, unknown>)
      : typeof obj.contact === 'object' && obj.contact !== null
        ? (obj.contact as Record<string, unknown>)
        : {};
  const msgObj =
    typeof dataObj.message === 'object' && dataObj.message !== null
      ? (dataObj.message as Record<string, unknown>)
      : typeof obj.message === 'object' && obj.message !== null
        ? (obj.message as Record<string, unknown>)
        : {};

  const eventName =
    h('x-anychat-event') ||
    h('x-webhook-event') ||
    String(obj.event || obj.event_type || obj.type || 'anychat.event');

  const deliveryId =
    h('x-anychat-delivery-id') ||
    h('x-webhook-delivery-id') ||
    h('webhook-id') ||
    String(obj.event_id || obj.id || `ac-${crypto.randomUUID()}`);

  if (trackDeliveryId(`ac:${deliveryId}`)) {
    return { status: 200, body: { ok: true, duplicate: true, deliveryId }, duplicate: true };
  }

  recordWebhookLog({
    id: `whl-${crypto.randomUUID().slice(0, 12)}`,
    provider: 'anychat',
    event: eventName,
    deliveryId,
    receivedAt: new Date().toISOString(),
    verified: true,
    simulated: false,
    headers: {
      'x-anychat-event': eventName,
      'x-delivery-id': deliveryId,
    },
    payload: parsedPayload,
  });

  const lowerEvent = eventName.toLowerCase();
  const isInbound =
    lowerEvent === 'message.received' ||
    lowerEvent === 'whatsapp.incoming' ||
    lowerEvent === 'conversation.created' ||
    lowerEvent === 'flow.triggered';

  const rawChannel = String(dataObj.channel || obj.channel || contactObj.channel || 'whatsapp');
  const mappedChannel = mapAnyChatChannel(rawChannel, lowerEvent);
  const question = String(
    msgObj.text ||
      msgObj.body ||
      dataObj.text ||
      dataObj.body ||
      (typeof dataObj.message === 'string' ? dataObj.message : '') ||
      (typeof obj.message === 'string' ? obj.message : '') ||
      obj.text ||
      `Inbound AnyChat ${eventName} event`,
  ).slice(0, 3500);

  const contact = String(
    contactObj.phone ||
      contactObj.whatsapp ||
      contactObj.email ||
      dataObj.phone ||
      dataObj.from ||
      (typeof obj.contact === 'string' ? obj.contact : '') ||
      obj.from ||
      'AnyChat Contact',
  ).slice(0, 180);

  const customerName = String(
    contactObj.name || dataObj.customer_name || obj.customer_name || obj.sender_name || 'AnyChat Customer',
  ).slice(0, 140);

  const threadId = String(
    dataObj.conversation_id ||
      dataObj.thread_id ||
      obj.conversation_id ||
      obj.thread_id ||
      deliveryId,
  ).slice(0, 120);

  const countryHint = String(contactObj.country || dataObj.country || obj.country || '').trim();

  return {
    status: 200,
    body: { ok: true, deliveryId, event: eventName },
    normalizedInbound: {
      shouldEnqueueEngagement: isInbound && question.trim().length > 0,
      channel: mappedChannel.channel,
      sourceLabel: mappedChannel.sourceLabel,
      customerName,
      contact,
      question,
      threadId,
      countryHint: countryHint || undefined,
    },
  };
}

export async function anychatApiRequest(params: {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body?: unknown;
  authMode?: 'x-api-key' | 'bearer' | 'both';
}) {
  const apiKey = getSecretValue([...SECRET_CANDIDATES.anychatApiKey]);
  if (!apiKey) {
    throw new Error('ANYCHAT_API_KEY is not configured on the server. Add it in Settings -> Secrets.');
  }
  const cleanPath = params.path.startsWith('/') ? params.path : `/${params.path}`;
  if (cleanPath.includes('..') || cleanPath.includes('://') || cleanPath.includes('\\') || /[\r\n]/.test(cleanPath)) {
    throw new Error('Invalid AnyChat API path.');
  }

  const mode = params.authMode || 'both';
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (mode === 'x-api-key' || mode === 'both') {
    headers['x-api-key'] = apiKey;
  }
  if (mode === 'bearer' || mode === 'both') {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  if (params.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const apiBase = getAnyChatBaseUrl();
  const res = await fetch(`${apiBase}${cleanPath}`, {
    method: params.method,
    headers,
    body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
    signal: AbortSignal.timeout(15000),
  });

  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text.slice(0, 1000) };
  }
  return { ok: res.ok, status: res.status, apiBase, path: cleanPath, data };
}

// ---------------------------------------------------------------------------
// Dialora & Manus AI v2 Unified Status & Multi-Provider Overview
// ---------------------------------------------------------------------------

export function getDialoraWebhookStatus() {
  return {
    apiConfigured: hasSecret([...SECRET_CANDIDATES.dialoraApiKey]),
    webhookSecretConfigured: hasSecret([...SECRET_CANDIDATES.dialoraWebhookSecret]),
    appUrl: 'https://app.dialora.ai/dashboard',
    docsUrl: 'https://app.dialora.ai/dashboard',
    receiverPath: '/webhooks/dialora',
    aliasReceiverPath: '/api/webhooks/dialora',
    authScheme: 'HMAC-SHA256 / Shared Secret (timing-safe + 300s replay guard)',
    envVars: ['DIALORA_API_KEY', 'DIALORA_WEBHOOK_SECRET'],
    events: DIALORA_WEBHOOK_EVENTS,
  };
}

export function getManusWebhookStatus() {
  return {
    apiConfigured: hasSecret([...SECRET_CANDIDATES.manusApiKey]),
    webhookSecretConfigured: hasSecret([...SECRET_CANDIDATES.manusWebhookPublicKey]),
    appUrl: 'https://open.manus.ai',
    docsUrl: 'https://open.manus.ai/docs/v2/webhooks-overview',
    receiverPath: '/webhooks/manus',
    aliasReceiverPath: '/api/webhooks/manus',
    authScheme: 'RSA-SHA256 Public Key + 300s Replay Guard + ENGAGEMENT_24_7 Queue',
    envVars: ['MANUS_API_KEY', 'MANUS_WEBHOOK_PUBLIC_KEY'],
    events: MANUS_WEBHOOK_EVENTS,
  };
}

export function getClassInWebhookStatus() {
  return {
    apiConfigured:
      hasSecret([...SECRET_CANDIDATES.classinSid]) && hasSecret([...SECRET_CANDIDATES.classinSecret]),
    webhookSecretConfigured: hasSecret([...SECRET_CANDIDATES.classinWebhookSecret]),
    appUrl: 'https://www.classin.com/',
    docsUrl: 'https://docs.eeo.cn/api/en/',
    receiverPath: '/webhooks/classin',
    aliasReceiverPath: '/api/webhooks/classin',
    authScheme: 'HMAC-SHA256 / ClassIn MD5 safeKey + 300s Replay Guard',
    envVars: ['CLASSIN_SID', 'CLASSIN_SECRET', 'CLASSIN_WEBHOOK_SECRET'],
    events: CLASSIN_WEBHOOK_EVENTS,
  };
}

export function getAllWebhooksOverview(currentOrigin = '') {
  const origin = currentOrigin.replace(/\/+$/, '');
  const vd = getViralDashboardStatus();
  const ac = getAnyChatStatus();
  const dl = getDialoraWebhookStatus();
  const mn = getManusWebhookStatus();
  const ci = getClassInWebhookStatus();
  const stats = getWebhookDeliveryStats();

  const buildUrls = (path: string) => ({
    receiverPath: path,
    liveUrl: origin ? `${origin}${path}` : path,
    productionUrl: `${PRODUCTION_WEBHOOK_ORIGIN}${path}`,
  });

  return {
    productionOrigin: PRODUCTION_WEBHOOK_ORIGIN,
    stats,
    providers: [
      {
        id: 'viraldashboard' as const,
        name: 'ViralDashboard Public API v1',
        authScheme: 'HMAC-SHA256 (t=<unix>,v1=<hex>) · 300s replay guard',
        apiConfigured: vd.apiConfigured,
        webhookSecretConfigured: vd.webhookSecretConfigured,
        envVars: vd.envVars,
        docsUrl: vd.docsUrl,
        eventsCount: vd.events.length,
        events: vd.events,
        deliveriesCount: stats.byProvider.viraldashboard,
        ...buildUrls(vd.receiverPath),
      },
      {
        id: 'anychat' as const,
        name: 'AnyChat.one Omnichannel',
        authScheme: 'HMAC-SHA256 / Shared Secret · 300s replay guard',
        apiConfigured: ac.apiConfigured,
        webhookSecretConfigured: ac.webhookSecretConfigured,
        envVars: ac.envVars,
        docsUrl: ac.apiDocsUrl,
        eventsCount: ac.events.length,
        events: ac.events,
        deliveriesCount: stats.byProvider.anychat,
        ...buildUrls(ac.receiverPath),
      },
      {
        id: 'dialora' as const,
        name: 'Dialora Voice AI & QR Calls',
        authScheme: dl.authScheme,
        apiConfigured: dl.apiConfigured,
        webhookSecretConfigured: dl.webhookSecretConfigured,
        envVars: dl.envVars,
        docsUrl: dl.docsUrl,
        eventsCount: dl.events.length,
        events: dl.events,
        deliveriesCount: stats.byProvider.dialora,
        ...buildUrls(dl.receiverPath),
      },
      {
        id: 'manus' as const,
        name: 'Manus AI v2 Signed Webhooks',
        authScheme: mn.authScheme,
        apiConfigured: mn.apiConfigured,
        webhookSecretConfigured: mn.webhookSecretConfigured,
        envVars: mn.envVars,
        docsUrl: mn.docsUrl,
        eventsCount: mn.events.length,
        events: mn.events,
        deliveriesCount: stats.byProvider.manus,
        ...buildUrls(mn.receiverPath),
      },
      {
        id: 'classin' as const,
        name: 'ClassIn EEO Classrooms & MCP',
        authScheme: ci.authScheme,
        apiConfigured: ci.apiConfigured,
        webhookSecretConfigured: ci.webhookSecretConfigured,
        envVars: ci.envVars,
        docsUrl: ci.docsUrl,
        eventsCount: ci.events.length,
        events: ci.events,
        deliveriesCount: stats.byProvider.classin,
        ...buildUrls(ci.receiverPath),
      },
    ],
  };
}

export function recordSimulatedWebhook(params: {
  provider: WebhookProvider;
  event: string;
  payload: unknown;
}): CapturedWebhookLog {
  const safeProvider: WebhookProvider = isValidProvider(params.provider)
    ? params.provider
    : 'viraldashboard';
  const entry: CapturedWebhookLog = {
    id: `sim-${crypto.randomUUID().slice(0, 12)}`,
    provider: safeProvider,
    event: params.event.trim().slice(0, 120) || `${safeProvider}.test`,
    deliveryId: `sim_${safeProvider}_${Date.now()}`,
    receivedAt: new Date().toISOString(),
    verified: true,
    simulated: true,
    headers: {
      'x-simulated': 'true',
      'x-webhook-event': params.event.trim().slice(0, 120),
    },
    payload: params.payload,
  };
  recordWebhookLog(entry);
  return entry;
}
