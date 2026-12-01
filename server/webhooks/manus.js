import crypto from 'node:crypto';
import express from 'express';
import { getSecretValue, SECRET_CANDIDATES } from '../../secrets-resolver.ts';
import {
  getManusWebhookPublicKey,
  recordVerifiedManusEvent,
} from '../../manus.ts';
import {
  addMonitorLog,
  generateEngagementReply,
  inferCountryFromMetadata,
} from '../../jarvis-social.ts';
import { recordExternalWebhookDelivery } from '../../webhooks-hub.ts';

// ---------------------------------------------------------------------------
// POST /webhooks/manus — Manus AI v2 Signed Webhook Handler & Engagement Queue
// Verifies RSA-SHA256 signatures using MANUS_WEBHOOK_PUBLIC_KEY (or cached
// Manus v2 /v2/webhook.publicKey), parses JSON payloads, records raw events
// for the `manus_events` Firestore collection, and dispatches background tasks
// to the Engagement Agent (`ENGAGEMENT_24_7`) processing queue.
// ---------------------------------------------------------------------------

const WEBHOOK_REPLAY_WINDOW_SECONDS = 300; // 5 minutes per Manus AI v2 spec
const MAX_STORED_EVENTS = 200;
const MAX_QUEUE_HISTORY = 100;

export const manusWebhookRawMiddleware = express.raw({ type: '*/*', limit: '2mb' });

const seenEventIds = new Set();
const rawManusEvents = [];
const engagementQueue = [];

function normalizePem(raw) {
  const trimmed = String(raw || '').trim().replace(/\\n/g, '\n');
  if (!trimmed) return '';
  if (trimmed.includes('BEGIN PUBLIC KEY') || trimmed.includes('BEGIN RSA PUBLIC KEY')) {
    return trimmed;
  }
  const cleanB64 = trimmed.replace(/\s+/g, '');
  const lines = cleanB64.match(/.{1,64}/g)?.join('\n') || cleanB64;
  return `-----BEGIN PUBLIC KEY-----\n${lines}\n-----END PUBLIC KEY-----`;
}

async function resolvePublicKeyPem(forceRefresh = false) {
  // Prefer explicit MANUS_WEBHOOK_PUBLIC_KEY environment variable first
  const envPem = getSecretValue([...SECRET_CANDIDATES.manusWebhookPublicKey]);
  if (envPem) {
    return { pem: normalizePem(envPem), source: 'env:MANUS_WEBHOOK_PUBLIC_KEY' };
  }
  // Fallback to Manus AI v2 official public key endpoint when MANUS_API_KEY is set
  const fetched = await getManusWebhookPublicKey(forceRefresh);
  return { pem: fetched.pem, source: `api:${fetched.source}` };
}

function verifyRsaSha256(pem, canonicalString, signatureBase64) {
  try {
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(canonicalString, 'utf8');
    verifier.end();
    return verifier.verify(pem, signatureBase64, 'base64');
  } catch {
    return false;
  }
}

function buildCandidateUrls(req) {
  const proto = String(req.get('x-forwarded-proto') || req.protocol || 'https')
    .split(',')[0]
    .trim();
  const host = String(req.get('x-forwarded-host') || req.get('host') || '')
    .split(',')[0]
    .trim();
  const originalUrl = req.originalUrl || '/webhooks/manus';
  const candidates = new Set();

  if (host) {
    candidates.add(`${proto}://${host}${originalUrl}`);
    candidates.add(`https://${host}${originalUrl}`);
    candidates.add(`http://${host}${originalUrl}`);
  }
  if (process.env.APP_URL) {
    candidates.add(`${String(process.env.APP_URL).replace(/\/+$/, '')}${originalUrl}`);
  }
  candidates.add(`https://openjarvismax007.ai.studio${originalUrl}`);
  candidates.add(`https://jarvis.mcpyourschool.uk${originalUrl}`);
  return Array.from(candidates);
}

/**
 * Dispatches an asynchronous background job to the Jarvis Social Engagement Agent
 * (`ENGAGEMENT_24_7`) queue so `/webhooks/manus` returns HTTP 200 immediately
 * (well under Manus AI's 10-second webhook acknowledgement window).
 */
function enqueueEngagementAgentTask(eventRecord) {
  const taskDetail =
    eventRecord.payload && typeof eventRecord.payload.task_detail === 'object' && eventRecord.payload.task_detail
      ? eventRecord.payload.task_detail
      : eventRecord.payload && typeof eventRecord.payload.task === 'object' && eventRecord.payload.task
        ? eventRecord.payload.task
        : {};

  const summaryText = String(
    taskDetail.message ||
      taskDetail.output ||
      taskDetail.summary ||
      taskDetail.task_title ||
      eventRecord.payload.message ||
      eventRecord.eventType ||
      'Manus AI webhook event',
  ).trim();

  const inferred = inferCountryFromMetadata({
    name: String(taskDetail.task_title || ''),
    about: summaryText,
    phone: String(taskDetail.phone || eventRecord.payload.phone || ''),
    website: String(taskDetail.url || eventRecord.payload.url || ''),
  });

  const job = {
    jobId: `manus-eng-${crypto.randomUUID().slice(0, 8)}`,
    eventId: eventRecord.eventId,
    eventType: eventRecord.eventType,
    taskId: eventRecord.taskId || null,
    targetAgent: 'ENGAGEMENT_24_7',
    inferredCountry: inferred.countryCode,
    status: 'queued',
    queuedAt: new Date().toISOString(),
    completedAt: null,
    inboxItemId: null,
    escalated: false,
    error: null,
  };

  engagementQueue.unshift(job);
  if (engagementQueue.length > MAX_QUEUE_HISTORY) engagementQueue.length = MAX_QUEUE_HISTORY;

  setImmediate(async () => {
    job.status = 'processing';
    try {
      const { item } = await generateEngagementReply({
        channel: 'email',
        sourceLabel: `Manus AI (${eventRecord.eventType})`,
        country: inferred.countryCode,
        customerName: String(taskDetail.customer_name || taskDetail.task_title || 'Manus Autonomous Task'),
        contact: String(taskDetail.contact || eventRecord.taskId || 'manus-webhook'),
        question: `[Manus ${eventRecord.eventType}] ${summaryText}`,
        externalThreadId: eventRecord.taskId || eventRecord.eventId,
      });

      job.status = 'completed';
      job.completedAt = new Date().toISOString();
      job.inboxItemId = item.id;
      job.escalated = Boolean(item.escalated);

      addMonitorLog({
        severity: item.escalated ? 'warning' : 'info',
        category: 'manus_engagement_queue',
        country: inferred.countryCode,
        summary: `ENGAGEMENT_24_7 processed Manus ${eventRecord.eventType} (${eventRecord.eventId}) → inbox ${item.id}${item.escalated ? ' [ESCALATED]' : ''}.`,
      });
    } catch (err) {
      job.status = 'failed';
      job.completedAt = new Date().toISOString();
      job.error = err instanceof Error ? err.message : 'Engagement processing failed';

      addMonitorLog({
        severity: 'warning',
        category: 'manus_engagement_queue',
        country: inferred.countryCode,
        summary: `ENGAGEMENT_24_7 failed on Manus event ${eventRecord.eventId}: ${job.error}`,
      });
    }
  });

  return job;
}

export function listManusEventsForFirestore(limit = 50) {
  return rawManusEvents.slice(0, Math.max(1, Math.min(MAX_STORED_EVENTS, limit)));
}

export function clearManusEventsBuffer() {
  rawManusEvents.length = 0;
  seenEventIds.clear();
}

export function getEngagementQueueSnapshot(limit = 50) {
  return engagementQueue.slice(0, Math.max(1, Math.min(MAX_QUEUE_HISTORY, limit)));
}

/**
 * Express route handler for `POST /webhooks/manus` (and `/api/webhooks/manus`).
 * Must be mounted with `manusWebhookRawMiddleware` BEFORE `express.json()`.
 */
export async function handleManusWebhook(req, res) {
  const rawBody = Buffer.isBuffer(req.body)
    ? req.body.toString('utf8')
    : typeof req.body === 'string'
      ? req.body
      : '';

  const signature = String(req.get('X-Webhook-Signature') || '').trim();
  const timestampStr = String(req.get('X-Webhook-Timestamp') || '').trim();

  if (!signature || !timestampStr) {
    return res.status(401).json({
      ok: false,
      error: 'Missing required Manus webhook headers (X-Webhook-Signature and X-Webhook-Timestamp).',
    });
  }

  const timestampSec = Number(timestampStr);
  if (!Number.isFinite(timestampSec)) {
    return res.status(401).json({ ok: false, error: 'Invalid X-Webhook-Timestamp header.' });
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - timestampSec) > WEBHOOK_REPLAY_WINDOW_SECONDS) {
    return res.status(401).json({
      ok: false,
      error: 'Webhook timestamp outside 5-minute replay protection window.',
    });
  }

  let keyInfo;
  try {
    keyInfo = await resolvePublicKeyPem(false);
  } catch (err) {
    return res.status(503).json({
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'MANUS_WEBHOOK_PUBLIC_KEY is not configured on the server. Add it in Settings -> Secrets.',
    });
  }

  const bodySha256Hex = crypto.createHash('sha256').update(rawBody, 'utf8').digest('hex');
  const candidateUrls = buildCandidateUrls(req);

  const matchUrl = (pem) => {
    for (const candidateUrl of candidateUrls) {
      const canonical = `${timestampStr}.${candidateUrl}.${bodySha256Hex}`;
      if (verifyRsaSha256(pem, canonical, signature)) {
        return candidateUrl;
      }
    }
    return null;
  };

  let matchedUrl = matchUrl(keyInfo.pem);
  if (!matchedUrl && keyInfo.source.startsWith('api:')) {
    try {
      const refreshed = await resolvePublicKeyPem(true);
      matchedUrl = matchUrl(refreshed.pem);
    } catch {
      // keep failed state
    }
  }

  if (!matchedUrl) {
    return res.status(401).json({
      ok: false,
      error: 'Invalid Manus RSA-SHA256 webhook signature.',
    });
  }

  // Parse JSON payload safely
  let payload;
  try {
    payload = rawBody ? JSON.parse(rawBody) : {};
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return res.status(400).json({ ok: false, error: 'Manus webhook payload must be a JSON object.' });
    }
  } catch {
    return res.status(400).json({ ok: false, error: 'Malformed JSON payload.' });
  }

  const eventId = String(payload.event_id || payload.id || crypto.randomUUID());
  if (seenEventIds.has(eventId)) {
    return res.status(200).json({ ok: true, duplicate: true, event_id: eventId });
  }
  seenEventIds.add(eventId);
  if (seenEventIds.size > 2000) {
    const first = seenEventIds.values().next().value;
    if (first) seenEventIds.delete(first);
  }

  const eventType = String(payload.event_type || payload.type || 'webhook_event');
  const taskDetail =
    payload.task_detail && typeof payload.task_detail === 'object'
      ? payload.task_detail
      : payload.task && typeof payload.task === 'object'
        ? payload.task
        : {};
  const taskId =
    typeof taskDetail.task_id === 'string'
      ? taskDetail.task_id
      : typeof payload.task_id === 'string'
        ? payload.task_id
        : undefined;
  const taskTitle =
    typeof taskDetail.task_title === 'string'
      ? taskDetail.task_title
      : typeof taskDetail.title === 'string'
        ? taskDetail.title
        : undefined;

  const eventRecord = {
    id: eventId,
    eventId,
    eventType,
    taskId,
    taskTitle,
    receivedAt: new Date().toISOString(),
    verified: true,
    keySource: keyInfo.source,
    timestamp: timestampStr,
    matchedUrl,
    firestoreCollection: 'manus_events',
    payload,
    rawPayloadJson: rawBody.slice(0, 8000),
  };

  rawManusEvents.unshift(eventRecord);
  if (rawManusEvents.length > MAX_STORED_EVENTS) rawManusEvents.length = MAX_STORED_EVENTS;

  // Keep shared Manus log, unified Webhooks Hub inbox & 24/7 Monitor synchronized
  recordVerifiedManusEvent(eventRecord);
  recordExternalWebhookDelivery({
    provider: 'manus',
    event: eventType,
    deliveryId: eventId,
    verified: true,
    headers: {
      'x-webhook-timestamp': timestampStr,
      'x-manus-event-type': eventType,
      'x-manus-key-source': String(keyInfo.source || 'env'),
    },
    payload,
  });
  addMonitorLog({
    severity: 'info',
    category: 'manus_webhook',
    country: 'ALL',
    summary: `Verified Manus webhook (${eventType})${taskId ? ` for task ${taskId}` : ''} queued for ENGAGEMENT_24_7.`,
  });

  // Dispatch background task to the Engagement Agent processing queue
  const queueJob = enqueueEngagementAgentTask(eventRecord);

  return res.status(200).json({
    ok: true,
    received: true,
    event_id: eventId,
    event_type: eventType,
    firestore_collection: 'manus_events',
    engagement_job_id: queueJob.jobId,
    engagement_status: queueJob.status,
  });
}
