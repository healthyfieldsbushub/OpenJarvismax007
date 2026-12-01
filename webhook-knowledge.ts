/**
 * AI Webhook Knowledge Base — Authoritative Integration, Security & Routing Reference
 *
 * Covers all 4 signed webhook providers in OpenJarvismax007 / Jarvis Social:
 *   1. ViralDashboard Public API v1 (HMAC-SHA256 t=<unix>,v1=<hex>)
 *   2. AnyChat.one Omnichannel Messaging & CRM (HMAC-SHA256 / shared secret)
 *   3. Dialora Voice AI & QR Call Routing (HMAC-SHA256 / shared secret)
 *   4. Manus AI v2 Autonomous Agent Tasks (RSA-SHA256 public key + Engagement Queue)
 * Plus cross-cutting Security/Replay/Idempotency and ZW/MZ/ZA Country Routing playbooks.
 */

export type WebhookKnowledgeCategory =
  | 'viraldashboard'
  | 'anychat'
  | 'dialora'
  | 'manus'
  | 'classin'
  | 'onemin'
  | 'security'
  | 'routing';

export interface WebhookKnowledgeDoc {
  id: string;
  provider: WebhookKnowledgeCategory;
  title: string;
  summary: string;
  endpointPaths: string[];
  productionUrl: string;
  authScheme: string;
  requiredEnvVars: string[];
  signatureHeaders: string[];
  replayWindowSec: number | null;
  events: string[];
  keyRules: string[];
  troubleshooting: Array<{ symptom: string; cause: string; fix: string }>;
  curlExample: string;
  docsUrl?: string;
}

export const WEBHOOK_KNOWLEDGE_DOCS: WebhookKnowledgeDoc[] = [
  {
    id: 'wk-viraldashboard',
    provider: 'viraldashboard',
    title: 'ViralDashboard Signed Webhooks (HMAC-SHA256)',
    summary:
      'Receives real-time publishing, failure, OAuth channel, and social inbox callbacks from ViralDashboard Public API v1 across ZW, MZ, and ZA.',
    endpointPaths: ['/webhooks/viraldashboard', '/api/webhooks/viraldashboard'],
    productionUrl: 'https://jarvis.mcpyourschool.uk/webhooks/viraldashboard',
    authScheme: 'HMAC-SHA256 over `${timestamp}.${rawBody}` using VD_WEBHOOK_SECRET (whsec_...)',
    requiredEnvVars: ['VD_WEBHOOK_SECRET', 'VD_API_KEY'],
    signatureHeaders: ['X-Webhook-Signature', 'X-Webhook-Event', 'X-Webhook-Delivery-Id', 'X-Webhook-Timestamp'],
    replayWindowSec: 300,
    events: [
      'post.published',
      'post.failed',
      'post.scheduled',
      'account.connected',
      'account.disconnected',
      'brand.created',
      'inbox.message_received',
    ],
    keyRules: [
      'Always compute HMAC-SHA256 over exact raw UTF-8 request bytes prefixed by `${t}.`, never re-serialized JSON.',
      'Reject timestamps older than 300 seconds to prevent replay attacks and compare hex digests with crypto.timingSafeEqual.',
      'Deduplicate deliveries using X-Webhook-Delivery-Id so retried webhooks never double-post or double-log.',
      'On post.failed events, automatically record a high-visibility alert in Jarvis Social 24/7 Monitor Feed.',
    ],
    troubleshooting: [
      {
        symptom: 'HTTP 503 VD_WEBHOOK_SECRET is not configured',
        cause: 'Receiver fails closed until VD_WEBHOOK_SECRET is set in server environment secrets.',
        fix: 'Copy the one-time whsec_... signing secret when creating the subscription and store it as VD_WEBHOOK_SECRET.',
      },
      {
        symptom: 'HTTP 401 Invalid ViralDashboard webhook signature',
        cause: 'Secret mismatch or middleware parsed JSON before raw bytes were verified.',
        fix: 'Confirm VD_WEBHOOK_SECRET matches the active subscription (or rotate secret) and ensure express.raw() runs first.',
      },
      {
        symptom: 'HTTP 400 Stale webhook timestamp',
        cause: 'Unix timestamp t= in X-Webhook-Signature differs from server UTC clock by more than 300 seconds.',
        fix: 'Retry with a fresh delivery from ViralDashboard or verify sender system clock sync.',
      },
    ],
    curlExample: `TS=$(date +%s)
BODY='{"event":"post.published","data":{"post_id":"1001","country":"ZA"}}'
SIG=$(printf "%s.%s" "$TS" "$BODY" | openssl dgst -sha256 -hmac "$VD_WEBHOOK_SECRET" -hex | awk '{print $2}')
curl -X POST "https://jarvis.mcpyourschool.uk/webhooks/viraldashboard" \\
  -H "Content-Type: application/json" \\
  -H "X-Webhook-Event: post.published" \\
  -H "X-Webhook-Delivery-Id: vd_test_$TS" \\
  -H "X-Webhook-Signature: t=$TS,v1=$SIG" \\
  -d "$BODY"`,
    docsUrl: 'https://viraldashboard.io/en/developers/docs/webhooks',
  },
  {
    id: 'wk-anychat',
    provider: 'anychat',
    title: 'AnyChat.one Omnichannel Webhooks & Developer API',
    summary:
      'Streams live WhatsApp Cloud/QR, Messenger, Instagram DM, LiveChat, and CRM events into Jarvis Social Engagement triage.',
    endpointPaths: ['/webhooks/anychat', '/api/webhooks/anychat'],
    productionUrl: 'https://jarvis.mcpyourschool.uk/webhooks/anychat',
    authScheme: 'HMAC-SHA256 (hex, base64, or t=<unix>,v1=<hex> with 300s replay guard) or constant-time shared secret',
    requiredEnvVars: ['ANYCHAT_WEBHOOK_SECRET', 'ANYCHAT_API_KEY', 'ANYCHAT_API_BASE'],
    signatureHeaders: [
      'X-AnyChat-Signature',
      'X-Webhook-Signature',
      'X-Hub-Signature-256',
      'X-AnyChat-Secret',
      'X-AnyChat-Event',
      'X-AnyChat-Delivery-Id',
    ],
    replayWindowSec: 300,
    events: [
      'message.received',
      'message.sent',
      'message.delivered',
      'message.read',
      'message.failed',
      'conversation.created',
      'conversation.updated',
      'conversation.assigned',
      'conversation.closed',
      'contact.created',
      'contact.updated',
      'contact.tagged',
      'flow.triggered',
      'flow.completed',
      'whatsapp.incoming',
      'whatsapp.status',
      'channel.connected',
      'channel.disconnected',
    ],
    keyRules: [
      'Supports sha256=<hex>, raw hex/base64, timestamped t=<unix>,v1=<hex> (with 300s replay guard), or timing-safe shared secret headers.',
      'Never log Authorization, X-AnyChat-Secret, or X-Webhook-Secret headers in captured delivery history.',
      'Outbound AnyChat API calls are restricted to allowlisted HTTPS hosts (api.anychat.one, app.anychat.one, api.anychat.ai, gateway.anychat.ai).',
      'Route incoming WhatsApp messages strictly by country phone prefix (+263 ZW English/USD, +258 MZ Português/MZN, +27 ZA English/ZAR).',
    ],
    troubleshooting: [
      {
        symptom: 'HTTP 401 Invalid AnyChat webhook signature or secret header',
        cause: 'Neither a valid HMAC signature nor matching X-AnyChat-Secret header was provided.',
        fix: 'Verify ANYCHAT_WEBHOOK_SECRET in server secrets matches the workspace webhook secret in app.anychat.one.',
      },
      {
        symptom: 'Duplicate WhatsApp replies triggered on retries',
        cause: 'Upstream retried after slow downstream response.',
        fix: 'OpenJarvis deduplicates on X-AnyChat-Delivery-Id / event_id automatically and returns HTTP 200 duplicate:true.',
      },
    ],
    curlExample: `BODY='{"event":"whatsapp.incoming","event_id":"ac_001","channel":"whatsapp","contact":"+27834474639","message":"Hello"}'
SIG=$(printf "%s" "$BODY" | openssl dgst -sha256 -hmac "$ANYCHAT_WEBHOOK_SECRET" -hex | awk '{print $2}')
curl -X POST "https://jarvis.mcpyourschool.uk/webhooks/anychat" \\
  -H "Content-Type: application/json" \\
  -H "X-AnyChat-Event: whatsapp.incoming" \\
  -H "X-AnyChat-Signature: sha256=$SIG" \\
  -d "$BODY"`,
    docsUrl: 'https://docs.anychat.one/developers/api',
  },
  {
    id: 'wk-dialora',
    provider: 'dialora',
    title: 'Dialora Voice AI & QR Call Webhooks',
    summary:
      'Captures voice call transcripts, missed calls, escalations, and WhatsApp QR voice enquiries into country-isolated Jarvis Social replies.',
    endpointPaths: ['/webhooks/dialora', '/api/webhooks/dialora'],
    productionUrl: 'https://jarvis.mcpyourschool.uk/webhooks/dialora',
    authScheme: 'HMAC-SHA256 (hex, base64, or t=<unix>,v1=<hex> with 300s replay guard) or constant-time shared secret',
    requiredEnvVars: ['DIALORA_WEBHOOK_SECRET', 'DIALORA_API_KEY'],
    signatureHeaders: [
      'X-Dialora-Signature',
      'X-Webhook-Signature',
      'X-Hub-Signature-256',
      'X-Dialora-Secret',
      'X-Dialora-Delivery-Id',
    ],
    replayWindowSec: 300,
    events: [
      'call.started',
      'call.completed',
      'call.missed',
      'call.escalated',
      'transcript.ready',
      'voicemail.received',
    ],
    keyRules: [
      'Infers caller country from E.164 phone prefix (+263 Zimbabwe, +258 Mozambique, +27 South Africa) and transcript language.',
      'Detects QR-initiated voice calls (source containing "qr") and tags them as qr_call in Jarvis Social Unified Inbox.',
      'Generates compliant follow-up drafts grounded strictly in the 9 official brand KBs with zero refund or free-shipping claims.',
      'All verified Dialora deliveries are mirrored into the unified Webhook Delivery Inbox for instant AI diagnosis.',
    ],
    troubleshooting: [
      {
        symptom: 'HTTP 503 DIALORA_WEBHOOK_SECRET is not configured',
        cause: 'DIALORA_API_KEY is active for outbound calls, but inbound webhook verification requires DIALORA_WEBHOOK_SECRET.',
        fix: 'Add DIALORA_WEBHOOK_SECRET in server environment secrets and configure the same secret in Dialora Dashboard.',
      },
      {
        symptom: 'Caller routed to wrong country language',
        cause: 'Caller payload omitted E.164 country prefix (+263 / +258 / +27).',
        fix: 'Include full E.164 phone numbers in the Dialora webhook payload field "from" or "caller".',
      },
    ],
    curlExample: `BODY='{"event":"call.completed","call_id":"dl_901","from":"+258841234567","source":"whatsapp_qr","transcript":"Quero informações sobre Dragon Fruit em Maputo"}'
SIG=$(printf "%s" "$BODY" | openssl dgst -sha256 -hmac "$DIALORA_WEBHOOK_SECRET" -hex | awk '{print $2}')
curl -X POST "https://jarvis.mcpyourschool.uk/webhooks/dialora" \\
  -H "Content-Type: application/json" \\
  -H "X-Dialora-Signature: sha256=$SIG" \\
  -d "$BODY"`,
    docsUrl: 'https://app.dialora.ai/dashboard',
  },
  {
    id: 'wk-manus',
    provider: 'manus',
    title: 'Manus AI v2 Signed Webhooks (RSA-SHA256) & Engagement Queue',
    summary:
      'Verifies asymmetric RSA-SHA256 Manus AI v2 task callbacks, logs payloads for manus_events Firestore sync, and dispatches async ENGAGEMENT_24_7 background tasks.',
    endpointPaths: ['/webhooks/manus', '/api/webhooks/manus'],
    productionUrl: 'https://jarvis.mcpyourschool.uk/webhooks/manus',
    authScheme: 'RSA-SHA256 public-key signature over `${timestamp}.${fullUrl}.${sha256Hex(rawBody)}`',
    requiredEnvVars: ['MANUS_WEBHOOK_PUBLIC_KEY', 'MANUS_API_KEY'],
    signatureHeaders: ['X-Webhook-Signature', 'X-Webhook-Timestamp'],
    replayWindowSec: 300,
    events: [
      'task_created',
      'task_progress',
      'task_stopped',
      'task_completed',
      'task_failed',
      'agent_message',
    ],
    keyRules: [
      'Returns HTTP 200 immediately (well under Manus AI v2 10-second timeout) while ENGAGEMENT_24_7 processes asynchronously in the background queue.',
      'Reconstructs candidate public HTTPS URLs (X-Forwarded-Proto/Host + custom domain jarvis.mcpyourschool.uk) so Cloudflare proxy forwarding never breaks RSA signature matching.',
      'Enforces a strict 300-second X-Webhook-Timestamp replay window and deduplicates event_id values.',
      'Stores verified events for client-synced Firestore collection /users/{uid}/manus_events/{eventId} and mirrors them into the unified Webhook Delivery Inbox.',
    ],
    troubleshooting: [
      {
        symptom: 'HTTP 401 Invalid Manus RSA-SHA256 webhook signature',
        cause: 'Registered webhook URL differs from proxied URL, or MANUS_WEBHOOK_PUBLIC_KEY is outdated.',
        fix: 'Fetch the active PEM key via GET /api/manus/webhook-public-key (calls /v2/webhook.publicKey) and store it as MANUS_WEBHOOK_PUBLIC_KEY.',
      },
      {
        symptom: 'HTTP 400 Missing required Manus webhook headers',
        cause: 'Test request omitted X-Webhook-Signature or X-Webhook-Timestamp.',
        fix: 'Use the built-in Simulate Manus Event button in Webhooks Hub or sign with RSA-SHA256 and Unix timestamp.',
      },
    ],
    curlExample: `# Manus AI v2 signs: "<unix_timestamp>.<exact_https_webhook_url>.<sha256_hex_of_raw_body>" with RSA-SHA256
# Register live endpoint via Manus AI & Webhook page or POST /api/manus/webhooks:
# Target URL: https://jarvis.mcpyourschool.uk/webhooks/manus
# Required headers sent by Manus: X-Webhook-Signature (base64 RSA-SHA256), X-Webhook-Timestamp (unix seconds)`,
    docsUrl: 'https://open.manus.ai/docs/v2/webhooks-overview',
  },
  {
    id: 'wk-security-playbook',
    provider: 'security',
    title: 'Webhook Security, Replay Protection & Idempotency Standard',
    summary:
      'Production security controls enforced across all OpenJarvismax007 webhook endpoints behind Cloud Run and Cloudflare proxy.',
    endpointPaths: [
      '/webhooks/viraldashboard',
      '/webhooks/anychat',
      '/webhooks/dialora',
      '/webhooks/manus',
    ],
    productionUrl: 'https://jarvis.mcpyourschool.uk/webhooks/*',
    authScheme: 'Fail-closed cryptographic verification (HMAC-SHA256 / RSA-SHA256) on raw bytes',
    requiredEnvVars: [
      'VD_WEBHOOK_SECRET',
      'ANYCHAT_WEBHOOK_SECRET',
      'DIALORA_WEBHOOK_SECRET',
      'MANUS_WEBHOOK_PUBLIC_KEY',
    ],
    signatureHeaders: ['X-Webhook-Signature', 'X-Webhook-Timestamp', 'X-Webhook-Delivery-Id'],
    replayWindowSec: 300,
    events: ['security.fail_closed', 'security.replay_guard', 'security.idempotency', 'security.raw_body'],
    keyRules: [
      'Raw-Body First: All inbound webhook routes mount express.raw({ type: "*/*", limit: "2mb" }) BEFORE express.json() so cryptographic hashes match byte-for-byte.',
      'Fail Closed: If a provider signing secret or public key is missing, the receiver returns HTTP 503 instead of accepting unsigned traffic.',
      'Timing-Safe Verification: All HMAC hex/base64 and shared-secret checks use crypto.timingSafeEqual to prevent timing side-channels.',
      'Bounded Replay & Dedupe Caches: Delivery ID caches are capped (2,000 entries FIFO) and timestamped signatures enforce a 300-second window.',
      'Zero Secret Logging: Authorization and shared-secret headers are never persisted in webhook logs or returned to browser clients.',
    ],
    troubleshooting: [
      {
        symptom: 'Webhook works locally but returns 401 behind Cloudflare',
        cause: 'Proxy rewrote protocol/host or altered payload encoding.',
        fix: 'Ensure Cloudflare preserves raw POST bodies without Rocket Loader / body rewriting and forwards X-Forwarded-Proto: https.',
      },
      {
        symptom: 'Cloud Run cold starts cause webhook timeouts (>10s)',
        cause: 'Scale-to-zero cold start delays first request.',
        fix: 'Deploy Cloud Run with --min-instances=1 and --port=8080, and keep heavy AI processing inside async background queues.',
      },
    ],
    curlExample: `# Verify unauthenticated webhook fail-closed behavior (expects 400, 401, or 503 — NEVER 200):
curl -i -X POST "https://jarvis.mcpyourschool.uk/webhooks/viraldashboard" \\
  -H "Content-Type: application/json" \\
  -d '{"event":"post.published"}'`,
  },
  {
    id: 'wk-country-routing',
    provider: 'routing',
    title: 'Multi-Country Webhook Routing (ZW / MZ / ZA) & 7 Golden Rules',
    summary:
      'Defines how webhook events from ViralDashboard, AnyChat, Dialora, and Manus route into country-isolated Jarvis Social agents without policy violations.',
    endpointPaths: ['/webhooks/viraldashboard', '/webhooks/anychat', '/webhooks/dialora', '/webhooks/manus'],
    productionUrl: 'https://jarvis.mcpyourschool.uk/jarvis-social',
    authScheme: 'Country-isolated agent dispatch + Brand Knowledge grounding',
    requiredEnvVars: ['LONGCAT_API_KEY', 'NVIDIA_API_KEY', 'GEMINI_API_KEY'],
    signatureHeaders: ['X-Webhook-Event', 'X-Webhook-Delivery-Id'],
    replayWindowSec: 300,
    events: ['routing.zw_en_usd', 'routing.mz_pt_mzn', 'routing.za_en_zar', 'routing.golden_rules_guard'],
    keyRules: [
      'Zimbabwe (ZW): English responses, USD pricing context, +263 prefix, Harare / Bulawayo hashtags — never mix ZA/MZ campaigns.',
      'Mozambique (MZ): Natural Portuguese (Português) responses, MZN pricing context, +258 prefix, Maputo / Beira hashtags.',
      'South Africa (ZA): English responses, ZAR (R) pricing context, +27 prefix, Cape Town / Johannesburg hashtags.',
      'Golden Rule #1: Automated webhook replies must NEVER promise refunds, returns, or free shipping — escalate billing/refund disputes to the human owner immediately.',
      'Tri-Model Failover: Automated webhook AI responses cascade NVIDIA NIM -> LongCat AI -> Gemini -> safe deterministic fallback so 24/7 engagement never drops.',
    ],
    troubleshooting: [
      {
        symptom: 'Automated reply triggered owner escalation flag',
        cause: 'Customer message contained refund, chargeback, dispute, or urgent complaint keywords.',
        fix: 'Review in Jarvis Social Unified Inbox or run Inbox Escalation & Golden Rules Triage in Subagents Studio.',
      },
    ],
    curlExample: `# Check live multi-country webhook & secrets readiness:
curl -sS "https://jarvis.mcpyourschool.uk/api/webhooks/overview" | jq .`,
  },
  {
    id: 'wk-classin',
    provider: 'classin',
    title: 'ClassIn EEO Signed Webhooks, MCP JSON-RPC 2.0 & Classroom Agents',
    summary:
      'Receives signed ClassIn live classroom, attendance, recording, and homework events while exposing 8 ClassIn EEO MCP tools and 5 runnable educational AI agents.',
    endpointPaths: ['/webhooks/classin', '/api/webhooks/classin', '/api/mcp/classin', '/api/classin/agents/run'],
    productionUrl: 'https://jarvis.mcpyourschool.uk/webhooks/classin',
    authScheme: 'HMAC-SHA256 (t=<unix>,v1=<hex> or hex/base64), ClassIn MD5 safeKey + timeStamp (300s replay guard), or timing-safe X-ClassIn-Secret',
    requiredEnvVars: ['CLASSIN_SID', 'CLASSIN_SECRET', 'CLASSIN_WEBHOOK_SECRET', 'CLASSIN_DOMAIN'],
    signatureHeaders: ['X-ClassIn-Signature', 'X-Webhook-Signature', 'X-ClassIn-Secret', 'X-ClassIn-Event', 'X-ClassIn-Delivery-Id'],
    replayWindowSec: 300,
    events: [
      'class.started',
      'class.ended',
      'attendance.checked_in',
      'recording.ready',
      'homework.submitted',
      'student.enrolled',
    ],
    keyRules: [
      'ClassIn webhook endpoint mounts express.raw() before express.json() and fails closed with HTTP 503 until CLASSIN_WEBHOOK_SECRET or CLASSIN_SECRET is set.',
      'Outbound EEO API calls strictly allowlist official ClassIn domains (api.eeo.cn, api2.eeo.cn, api.classinpaas.com, api.classin-sdk.com) and sign requests with md5(secret + timeStamp).',
      'ClassIn MCP JSON-RPC 2.0 server (/api/mcp/classin) exposes create_course, list_courses, schedule_lesson, register_student, add_course_student, get_classroom_launch_link, get_class_attendance, and generate_lesson_plan.',
      'Route recording.ready and attendance.checked_in webhooks through the ClassIn Attendance & Webhook Ops Agent to prepare AnyChat WhatsApp parent updates.',
    ],
    troubleshooting: [
      {
        symptom: 'HTTP 503 ClassIn webhook verification secret is not configured',
        cause: 'Neither CLASSIN_WEBHOOK_SECRET nor CLASSIN_SECRET is configured in server secrets.',
        fix: 'Add CLASSIN_SID, CLASSIN_SECRET, and CLASSIN_WEBHOOK_SECRET in Settings -> Secrets and restart.',
      },
      {
        symptom: 'ClassIn MCP tool returns missing credentials error',
        cause: 'CLASSIN_SID or CLASSIN_SECRET is missing for EEO course.api.php calls.',
        fix: 'Verify CLASSIN_SID and CLASSIN_SECRET in Settings -> Secrets; generate_lesson_plan works offline without EEO keys.',
      },
    ],
    curlExample: `TS=$(date +%s)
BODY='{"event":"recording.ready","courseId":"40219","classId":"88410","recordingUrl":"https://www.classin.com/"}'
SIG=$(printf "%s.%s" "$TS" "$BODY" | openssl dgst -sha256 -hmac "$CLASSIN_WEBHOOK_SECRET" -hex | awk '{print $2}')
curl -X POST "https://jarvis.mcpyourschool.uk/webhooks/classin" \\
  -H "Content-Type: application/json" \\
  -H "X-ClassIn-Event: recording.ready" \\
  -H "X-ClassIn-Signature: t=$TS,v1=$SIG" \\
  -d "$BODY"`,
    docsUrl: 'https://docs.eeo.cn/api/en/',
  },
  {
    id: 'wk-onemin',
    provider: 'onemin',
    title: '1min.AI Multi-Model API & Installed Studio Automation',
    summary:
      'Connects OpenJarvis server-side to 1min.AI OpenAI-compatible multi-model gateway (GPT-4o, Claude Sonnet 4.5, DeepSeek, Gemini 2.5 Flash) for social campaigns, ClassIn content, and webhook automation.',
    endpointPaths: ['/api/onemin/status', '/api/onemin/run', '/v1/chat/completions'],
    productionUrl: 'https://jarvis.mcpyourschool.uk/apps',
    authScheme: 'Server-side Authorization: Bearer $ONEMIN_API_KEY + Firebase ID token on /api/onemin/run',
    requiredEnvVars: ['ONEMIN_API_KEY'],
    signatureHeaders: ['Authorization'],
    replayWindowSec: null,
    events: ['onemin.chat_with_ai', 'onemin.social_post_writer', 'onemin.code_generator', 'onemin.translator_pt_en', 'onemin.classin_lesson_builder'],
    keyRules: [
      'ONEMIN_API_KEY is strictly resolved server-side via secrets-resolver.ts and never exposed to browser code.',
      'All /api/onemin/run requests require verified Firebase Authentication and enforce strict model allowlisting and prompt length caps.',
      'Use 1min.AI Studio together with ViralDashboard (3x/day posting), AnyChat.one (WhatsApp CRM), and ClassIn (live classrooms) from the Installed Apps suite.',
    ],
    troubleshooting: [
      {
        symptom: 'HTTP 400 1min.AI API key is not configured on the server',
        cause: 'ONEMIN_API_KEY is missing from environment secrets.',
        fix: 'Add ONEMIN_API_KEY in Settings -> Secrets and verify via GET /api/onemin/status.',
      },
      {
        symptom: 'HTTP 401 on POST /api/onemin/run',
        cause: 'Browser session lacks a valid Firebase Auth bearer token.',
        fix: 'Sign in with your OpenJarvis workspace account before running 1min.AI Studio tools.',
      },
    ],
    curlExample: `# Check 1min.AI live readiness:
curl -sS "https://jarvis.mcpyourschool.uk/api/onemin/status" | jq .`,
    docsUrl: 'https://docs.1min.ai/docs/api/openai-compatible',
  },
];

export function searchWebhookKnowledge(query = '', provider = 'all'): WebhookKnowledgeDoc[] {
  const normalizedProvider = provider.trim().toLowerCase();
  const filtered =
    normalizedProvider && normalizedProvider !== 'all'
      ? WEBHOOK_KNOWLEDGE_DOCS.filter((d) => d.provider === normalizedProvider)
      : WEBHOOK_KNOWLEDGE_DOCS;

  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9_.-]+/)
    .filter((t) => t.length > 1);

  if (terms.length === 0) {
    return filtered;
  }

  const scored = filtered.map((doc) => {
    const haystack = [
      doc.title,
      doc.summary,
      doc.provider,
      doc.authScheme,
      ...doc.endpointPaths,
      ...doc.requiredEnvVars,
      ...doc.signatureHeaders,
      ...doc.events,
      ...doc.keyRules,
      ...doc.troubleshooting.map((t) => `${t.symptom} ${t.cause} ${t.fix}`),
    ]
      .join(' ')
      .toLowerCase();

    let hits = 0;
    for (const term of terms) {
      if (haystack.includes(term)) hits += 1;
    }
    return { doc, hits };
  });

  return scored
    .filter((s) => s.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .map((s) => s.doc);
}

/**
 * Formats all webhook knowledge docs into searchable chunks so OpenJarvis's main
 * Knowledge Base (`knowledge-base.ts`) automatically grounds Chat, Jarvis Social,
 * and Tri-Model Subagents on every webhook protocol & troubleshooting rule.
 */
export function getWebhookKnowledgeChunksForIndexer(): Array<{
  id: string;
  title: string;
  url: string;
  content: string;
}> {
  return WEBHOOK_KNOWLEDGE_DOCS.map((doc) => ({
    id: `kb-webhooks-${doc.id}`,
    title: doc.title,
    url: doc.docsUrl || doc.productionUrl,
    content: [
      `${doc.title} (${doc.provider.toUpperCase()})`,
      `Summary: ${doc.summary}`,
      `Endpoints: ${doc.endpointPaths.join(', ')} | Production: ${doc.productionUrl}`,
      `Auth & Verification: ${doc.authScheme}`,
      `Required Secrets: ${doc.requiredEnvVars.join(', ')}`,
      `Headers: ${doc.signatureHeaders.join(', ')}`,
      `Events: ${doc.events.join(', ')}`,
      `Rules: ${doc.keyRules.join(' ')}`,
      `Troubleshooting: ${doc.troubleshooting.map((t) => `${t.symptom} -> ${t.fix}`).join(' | ')}`,
    ].join('\n'),
  }));
}
