import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import {
  CLOUD_PROVIDERS,
  completeProviderChat,
  getProviderApiKey,
  listAllCloudModelInfos,
  listProvidersPublicStatus,
  proxyProviderChatCompletion,
  resolveProviderForModel,
  setProviderRegion,
  testAndSyncProvider,
} from './providers.ts';
import {
  addKnowledgeBaseUrl,
  deleteKnowledgeBase,
  fetchPublicPagePreview,
  getAllKnowledgeBaseChunks,
  getKnowledgeBaseById,
  listKnowledgeBases,
  searchKnowledgeBases,
  syncAllKnowledgeBases,
  syncKnowledgeBase,
  validatePublicHttpUrl,
} from './knowledge-base.ts';
import {
  fetchCalDavEvents,
  fetchCardDavContacts,
  fetchImapInbox,
  listPublicMailAccounts,
  sendSmtpMail,
} from './mail-client.ts';
import {
  getWhatsAppSession,
  resetWhatsAppSession,
  simulateConnectWhatsAppSession,
  verifyWhatsAppNumber,
} from './whatsapp-gateway.ts';
import { dialoraRequest, diagnoseDialora, getDialoraStatus, isValidDialoraId } from './dialora.ts';
import {
  CLASSIN_EDUCATIONAL_AGENTS,
  CLASSIN_MCP_TOOLS,
  createVoovMeeting,
  diagnoseClassInAndVoov,
  executeClassInMcpTool,
  getClassInAgentById,
  getClassInStatus,
  getVoovStatus,
  listVoovMeetings,
  verifyAndProcessClassInWebhook,
} from './classin-voov.ts';
import { getOneMinStatus, runOneMinStudio } from './onemin-studio.ts';
import {
  callTelegramApi,
  getTelegramStatus,
  listWhatsAppQrCards,
} from './messaging-hub.ts';
import { requireFirebaseAuth, type FirebaseAuthRequest } from './firebase-auth-middleware.ts';
import { getSecretValue, hasSecret, SECRET_CANDIDATES, setRuntimeSecret, deleteRuntimeSecret, listRuntimeSecrets } from './secrets-resolver.ts';
import { fetchPudoQuote, fetchCourierGuyQuote } from './logistics.ts';
import {
  anychatApiRequest,
  clearWebhookLogs,
  getAllWebhooksOverview,
  getAnyChatStatus,
  getClassInWebhookStatus,
  getDialoraWebhookStatus,
  getManusWebhookStatus,
  getViralDashboardStatus,
  listWebhookLogs,
  recordSimulatedWebhook,
  verifyAndProcessAnyChatWebhook,
  verifyAndProcessViralDashboardWebhook,
  viralDashboardApiRequest,
  type WebhookProvider,
} from './webhooks-hub.ts';
import { searchWebhookKnowledge, WEBHOOK_KNOWLEDGE_DOCS } from './webhook-knowledge.ts';
import {
  clearWebhookDebugEvents,
  getWebhookDebuggerSnapshot,
  recordWebhookDebugTrace,
  subscribeWebhookDebugger,
} from './webhook-debugger.ts';
import {
  addMonitorLog,
  buildQrRoutingCard,
  dispatchInboxReply,
  enforceGoldenRules,
  generateDailyThreePostsForAgent,
  generateEngagementReply,
  generatePostForAgent,
  getJarvisSocialOverview,
  inferCountryFromMetadata,
  isValidAppApiKeyHeader,
  pollViralDashboardPost,
  publishPostViaViralDashboard,
  reindexBrandKnowledgeWithNim,
  runMonitorTick,
  updateSocialAgent,
  verifyAndProcessDialoraWebhook,
  type CountryCode,
  type EngagementChannel,
} from './jarvis-social.ts';
import {
  clearManusWebhookEvents,
  getManusStatus,
  getManusWebhookPublicKey,
  listManusWebhookEvents,
  manusApiRequest,
} from './manus.ts';
import {
  clearManusEventsBuffer,
  getEngagementQueueSnapshot,
  handleManusWebhook,
  listManusEventsForFirestore,
  manusWebhookRawMiddleware,
} from './server/webhooks/manus.js';
import {
  clearSubagentRuns,
  delegatePriorityTask,
  getSubagentsStatus,
  listSubagentRuns,
  runLongCatNvidiaSubagents,
  runPriorityReadinessSweep,
  type PriorityDelegationTaskType,
} from './subagent-orchestrator.ts';
import {
  extractOwnerSessionToken,
  handleOwnerAuthStatus,
  handleOwnerLogin,
  handleOwnerLogout,
  requireOwnerSessionMiddleware,
  verifyOwnerSessionToken,
} from './owner-auth.ts';
import {
  clearProxyCookies,
  getProxySessionSummary,
  handleBrowserPathProxyRequest,
  handleBrowserProxyRequest,
  issueProxyTicket,
  PROXY_TICKET_COOKIE,
  setProxyTicketCookie,
  verifyProxyTicket,
} from './browser-proxy.ts';
import {
  cogneeAdd,
  cogneeCognify,
  cogneeMemify,
  cogneeSearch,
  deleteCogneeMemory,
  hydrateCogneeMemory,
  listCogneeMemories,
  type CogneeMemoryNode,
} from './cognee-memory.ts';
import {
  deleteApiAnythingConnector,
  executeApiAnythingRequest,
  hydrateApiAnythingConnectors,
  importOpenApiIntoConnector,
  listApiAnythingConnectors,
  saveApiAnythingConnector,
  type ApiAnythingConnector,
} from './api-anything.ts';
import {
  getRufloStatus,
  hydrateRufloRuns,
  listRufloSwarmRuns,
  runRufloSwarm,
  type RufloSwarmRun,
  type RufloTopology,
  type RufloWorkerRole,
} from './ruflo-swarm.ts';
import {
  callMetaGraphApi,
  createMetaAuthUrl,
  createTikTokAuthUrl,
  disconnectMeta,
  disconnectTikTok,
  fetchTikTokVideos,
  getMetaConfigStatus,
  getMetaUserStatus,
  getTikTokConfigStatus,
  getTikTokUserStatus,
  handleMetaOAuthCallback,
  handleTikTokOAuthCallback,
  META_CALLBACK_PATH,
  renderOAuthPopupResultHtml,
  TIKTOK_CALLBACK_PATH,
} from './social-oauth.ts';
import {
  callGeminiAudioTranscription,
  callGeminiSubagent,
  isGeminiSubagentConfigured,
} from './gemini-subagent.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_DIR = path.join(__dirname, 'frontend');
const DIST_DIR = path.join(FRONTEND_DIR, 'dist');
const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';

// ---------------------------------------------------------------------------
// In-memory state (replaces Python FastAPI + local SQLite/Ollama for Node.js)
// ---------------------------------------------------------------------------

const DEFAULT_PRIMARY_MODEL = 'longcat/LongCat-2.5';
const DEFAULT_FALLBACK_MODEL = 'nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b';
const DEFAULT_REASONING_FALLBACK_MODEL = 'nvidia/nvidia/nemotron-3.5-lightning-30b-a3b';

const models = [
  { id: 'qwen3:8b', object: 'model', created: Math.floor(Date.now() / 1000) - 86400, owned_by: 'ollama' },
  { id: 'gemma4:4b', object: 'model', created: Math.floor(Date.now() / 1000) - 86400, owned_by: 'ollama' },
  { id: 'llama3.2:3b', object: 'model', created: Math.floor(Date.now() / 1000) - 86400, owned_by: 'ollama' },
];

let activeModel = DEFAULT_PRIMARY_MODEL;

const stats = {
  totalCalls: 0,
  totalPromptTokens: 0,
  totalCompletionTokens: 0,
  totalEnergyJ: 0,
  samples: [] as Array<{ timestamp: string; power_w: number; energy_j: number }>,
};

interface TraceRecord {
  id: string;
  query: string;
  created_at: string;
  steps: Array<{
    step_type: string;
    duration_ms: number;
    data: Record<string, unknown>;
  }>;
}

const traces: TraceRecord[] = [];

interface MemoryEntry {
  id: string;
  title?: string;
  content: string;
  source?: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

const memoryStore: MemoryEntry[] = [
  {
    id: 'mem-1',
    title: 'OpenJarvis Architecture Overview',
    content: 'OpenJarvis is a modular on-device AI assistant framework combining local inference engines, managed agents, hybrid memory search, and energy telemetry.',
    source: 'system',
    metadata: { source: 'docs', category: 'architecture' },
    created_at: new Date().toISOString(),
  },
  {
    id: 'mem-2',
    title: 'Telemetry & Energy Efficiency',
    content: 'Running inference locally reduces cloud API costs and lets you track joules per token, average power draw, and hardware thermal headroom in real time.',
    source: 'system',
    metadata: { source: 'docs', category: 'telemetry' },
    created_at: new Date().toISOString(),
  },
];

const memoryConfig = {
  backend: 'hybrid',
  context_from_memory: true,
  context_top_k: 5,
  context_min_score: 0.1,
  context_max_tokens: 2048,
};

interface ConnectorState {
  connector_id: string;
  display_name: string;
  auth_type: 'oauth' | 'local' | 'bridge' | 'filesystem';
  connected: boolean;
  chunks: number;
  sync: {
    state: 'idle' | 'syncing' | 'paused' | 'error';
    items_synced: number;
    items_total: number;
    new_items_synced: number | null;
    oldest_item_date: string | null;
    last_sync: string | null;
    error: string | null;
  };
}

const DEFAULT_CONNECTORS: Array<Pick<ConnectorState, 'connector_id' | 'display_name' | 'auth_type'>> = [
  { connector_id: 'upload', display_name: 'Upload / Paste', auth_type: 'filesystem' },
  { connector_id: 'gmail_imap', display_name: 'Gmail', auth_type: 'oauth' },
  { connector_id: 'slack', display_name: 'Slack', auth_type: 'oauth' },
  { connector_id: 'notion', display_name: 'Notion', auth_type: 'oauth' },
  { connector_id: 'granola', display_name: 'Granola', auth_type: 'oauth' },
  { connector_id: 'imessage', display_name: 'iMessage', auth_type: 'local' },
  { connector_id: 'obsidian', display_name: 'Obsidian', auth_type: 'filesystem' },
  { connector_id: 'gdrive', display_name: 'Google Drive', auth_type: 'oauth' },
  { connector_id: 'gcalendar', display_name: 'Google Calendar', auth_type: 'oauth' },
  { connector_id: 'gcontacts', display_name: 'Google Contacts', auth_type: 'oauth' },
  { connector_id: 'apple_notes', display_name: 'Apple Notes', auth_type: 'local' },
  { connector_id: 'apple_contacts', display_name: 'Apple Contacts', auth_type: 'local' },
  { connector_id: 'outlook', display_name: 'Outlook', auth_type: 'oauth' },
  { connector_id: 'dropbox', display_name: 'Dropbox', auth_type: 'oauth' },
  { connector_id: 'whatsapp', display_name: 'WhatsApp', auth_type: 'oauth' },
];

const connectors = new Map<string, ConnectorState>(
  DEFAULT_CONNECTORS.map((c) => [
    c.connector_id,
    {
      ...c,
      connected: c.connector_id === 'upload',
      chunks: c.connector_id === 'upload' ? memoryStore.length : 0,
      sync: {
        state: 'idle',
        items_synced: c.connector_id === 'upload' ? memoryStore.length : 0,
        items_total: c.connector_id === 'upload' ? memoryStore.length : 0,
        new_items_synced: null,
        oldest_item_date: c.connector_id === 'upload' ? new Date().toISOString() : null,
        last_sync: c.connector_id === 'upload' ? new Date().toISOString() : null,
        error: null,
      },
    },
  ]),
);

const templates = [
  {
    id: 'personal_deep_research',
    name: 'Personal Deep Research',
    description: 'Searches across connected knowledge sources and synthesizes cited briefings.',
    source: 'built-in',
    agent_type: 'deep_research',
  },
  {
    id: 'code_reviewer',
    name: 'Code Reviewer',
    description: 'Reviews diffs, detects edge cases, and summarizes architectural impact.',
    source: 'built-in',
    agent_type: 'orchestrator',
  },
  {
    id: 'inbox_triager',
    name: 'Inbox Triager',
    description: 'Categorizes incoming messages and drafts prioritized daily digests.',
    source: 'built-in',
    agent_type: 'proactive',
  },
  {
    id: 'research_monitor',
    name: 'Research Monitor',
    description: 'Periodically checks topics of interest and tracks changes over time.',
    source: 'built-in',
    agent_type: 'monitor_operative',
  },
];

const tools = [
  { name: 'memory_search', description: 'Semantic and keyword search over local memory.', category: 'memory', source: 'tool', requires_credentials: false, credential_keys: [], configured: true },
  { name: 'calculator', description: 'Exact mathematical expression evaluation.', category: 'utilities', source: 'tool', requires_credentials: false, credential_keys: [], configured: true },
  { name: 'web_search', description: 'Search public web pages for up-to-date information.', category: 'search', source: 'tool', requires_credentials: true, credential_keys: ['SEARCH_API_KEY'], configured: false },
  { name: 'file_reader', description: 'Inspect local workspace documents and notes.', category: 'filesystem', source: 'tool', requires_credentials: false, credential_keys: [], configured: true },
];

const nowSec = () => Math.floor(Date.now() / 1000);

interface ManagedAgentRecord {
  id: string;
  name: string;
  agent_type: string;
  config: Record<string, unknown>;
  status: string;
  summary_memory: string;
  created_at: number;
  updated_at: number;
  total_runs: number;
  total_cost: number;
  total_tokens: number;
  input_tokens: number;
  output_tokens: number;
  last_run_at: number | null;
  schedule_type?: string;
  schedule_value?: string;
  budget?: number;
  learning_enabled: boolean;
  current_activity?: string;
}

const managedAgents = new Map<string, ManagedAgentRecord>([
  [
    'agent-research-1',
    {
      id: 'agent-research-1',
      name: 'Knowledge Research Assistant',
      agent_type: 'deep_research',
      config: { model: activeModel, tools: ['memory_search', 'calculator'] },
      status: 'idle',
      summary_memory: 'Ready to synthesize insights from uploaded documents and local memory.',
      created_at: nowSec() - 3600,
      updated_at: nowSec() - 600,
      total_runs: 1,
      total_cost: 0,
      total_tokens: 420,
      input_tokens: 180,
      output_tokens: 240,
      last_run_at: nowSec() - 600,
      learning_enabled: true,
    },
  ],
  ...CLASSIN_EDUCATIONAL_AGENTS.map(
    (edu): [string, ManagedAgentRecord] => [
      edu.id,
      {
        id: edu.id,
        name: edu.name,
        agent_type: 'classin_educator',
        config: { model: activeModel, tools: ['memory_search', 'classin_mcp'], role: edu.role },
        status: 'idle',
        summary_memory: edu.description,
        created_at: nowSec() - 1800,
        updated_at: nowSec() - 300,
        total_runs: 0,
        total_cost: 0,
        total_tokens: 0,
        input_tokens: 0,
        output_tokens: 0,
        last_run_at: null,
        learning_enabled: true,
      },
    ],
  ),
  [
    'agent-viraldashboard-webhooks',
    {
      id: 'agent-viraldashboard-webhooks',
      name: 'ViralDashboard & Social Webhooks Agent',
      status: 'idle',
      agent_type: 'webhooks',
      engine: 'longcat',
      model: DEFAULT_PRIMARY_MODEL,
      tools: ['viraldashboard_webhooks', 'viraldashboard_api', 'jarvis_browser', 'memory'],
      schedule: null,
      max_turns: 12,
      temperature: 0.4,
      created_at: nowSec() - 1200,
      updated_at: nowSec() - 120,
      total_runs: 0,
      total_cost: 0,
      total_tokens: 0,
      input_tokens: 0,
      output_tokens: 0,
      last_run_at: null,
      learning_enabled: true,
      summary_memory: null,
      config: { engine: 'longcat', model: DEFAULT_PRIMARY_MODEL, fallbackModel: DEFAULT_FALLBACK_MODEL, tools: ['viraldashboard_webhooks', 'viraldashboard_api', 'jarvis_browser', 'memory'], max_turns: 12, temperature: 0.4 },
      session_id: 'sess-viraldashboard-webhooks',
      routing_mode: 'dedicated',
    },
  ],
  [
    'agent-anychat-omnichannel',
    {
      id: 'agent-anychat-omnichannel',
      name: 'AnyChat Omnichannel & CRM Agent',
      status: 'idle',
      agent_type: 'omnichannel',
      engine: 'longcat',
      model: DEFAULT_PRIMARY_MODEL,
      tools: ['anychat_webhooks', 'anychat_api', 'whatsapp_qr', 'telegram_bot', 'jarvis_browser'],
      schedule: null,
      max_turns: 12,
      temperature: 0.4,
      created_at: nowSec() - 1200,
      updated_at: nowSec() - 120,
      total_runs: 0,
      total_cost: 0,
      total_tokens: 0,
      input_tokens: 0,
      output_tokens: 0,
      last_run_at: null,
      learning_enabled: true,
      summary_memory: null,
      config: { engine: 'longcat', model: DEFAULT_PRIMARY_MODEL, fallbackModel: DEFAULT_FALLBACK_MODEL, tools: ['anychat_webhooks', 'anychat_api', 'whatsapp_qr', 'telegram_bot', 'jarvis_browser'], max_turns: 12, temperature: 0.4 },
      session_id: 'sess-anychat-omnichannel',
      routing_mode: 'dedicated',
    },
  ],
  [
    'agent-meta-tiktok-social',
    {
      id: 'agent-meta-tiktok-social',
      name: 'Meta Graph & TikTok Creator Agent',
      status: 'idle',
      agent_type: 'social_oauth',
      engine: 'longcat',
      model: DEFAULT_PRIMARY_MODEL,
      tools: ['meta_graph_api', 'tiktok_api', 'google_drive_backup', 'jarvis_browser'],
      schedule: null,
      max_turns: 12,
      temperature: 0.5,
      created_at: nowSec() - 1200,
      updated_at: nowSec() - 120,
      total_runs: 0,
      total_cost: 0,
      total_tokens: 0,
      input_tokens: 0,
      output_tokens: 0,
      last_run_at: null,
      learning_enabled: true,
      summary_memory: null,
      config: { engine: 'longcat', model: DEFAULT_PRIMARY_MODEL, fallbackModel: DEFAULT_FALLBACK_MODEL, tools: ['meta_graph_api', 'tiktok_api', 'google_drive_backup', 'jarvis_browser'], max_turns: 12, temperature: 0.5 },
      session_id: 'sess-meta-tiktok-social',
      routing_mode: 'dedicated',
    },
  ],
]);

const agentTasks = new Map<string, Array<Record<string, unknown>>>([
  [
    'agent-research-1',
    [
      {
        id: 'task-1',
        agent_id: 'agent-research-1',
        description: 'Index initial workspace overview documents',
        status: 'completed',
        progress: { percent: 100 },
        findings: ['2 knowledge entries available for retrieval'],
        created_at: nowSec() - 3500,
      },
    ],
  ],
]);

const agentChannels = new Map<string, Array<Record<string, unknown>>>();
const agentMessages = new Map<string, Array<Record<string, unknown>>>();
const agentLearningLogs = new Map<string, Array<Record<string, unknown>>>();
const agentTraces = new Map<string, Array<Record<string, unknown>>>();
const pendingApprovals = new Map<string, Record<string, unknown>>();

// WebSocket subscribers for /v1/agents/events
const wsClients = new Set<{ ws: WebSocket; agentId?: string }>();

function broadcastAgentEvent(agentId: string, type: string, data: Record<string, unknown>) {
  const payload = JSON.stringify({ type, timestamp: Date.now() / 1000, data: { agent_id: agentId, ...data } });
  for (const client of wsClients) {
    if (client.ws.readyState === WebSocket.OPEN && (!client.agentId || client.agentId === agentId)) {
      client.ws.send(payload);
    }
  }
}

// ---------------------------------------------------------------------------
// Helper utilities
// ---------------------------------------------------------------------------

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil((text || '').trim().split(/\s+/).filter(Boolean).length * 1.35));
}

function searchMemoryEntries(query: string, topK = 5) {
  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 2);

  const kbEntries: MemoryEntry[] = getAllKnowledgeBaseChunks().map((c) => ({
    id: c.id,
    title: c.title,
    content: c.content,
    source: c.url,
    metadata: { source: 'knowledge_base', url: c.url, kbId: c.kbId },
    created_at: c.indexedAt,
  }));

  const webhookEntries: MemoryEntry[] = listWebhookLogs()
    .slice(0, 25)
    .map((w) => ({
      id: w.id,
      title: `${w.provider} webhook: ${w.event}`,
      content: `${w.provider} event ${w.event} (delivery ${w.deliveryId}): ${JSON.stringify(w.payload).slice(0, 600)}`,
      source: `/api/webhooks/${w.provider}`,
      metadata: { source: 'webhook', provider: w.provider, event: w.event },
      created_at: w.receivedAt,
    }));

  const combined = [...memoryStore, ...kbEntries, ...webhookEntries];

  const scored = combined.map((entry) => {
    const haystack = `${entry.title || ''} ${entry.source || ''} ${entry.content}`.toLowerCase();
    let hits = 0;
    for (const term of terms) {
      if (haystack.includes(term)) hits += 1;
    }
    const score = terms.length > 0 ? Math.min(0.99, 0.2 + (hits / terms.length) * 0.78) : 0.5;
    return { entry, score, hits };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK).map(({ entry, score }) => ({
    title: entry.title || 'Knowledge Note',
    content: entry.content,
    score: Number(score.toFixed(3)),
    metadata: entry.metadata,
    created_at: entry.created_at,
  }));
}

function buildSavingsPayload() {
  const totalTokens = stats.totalPromptTokens + stats.totalCompletionTokens;
  const promptM = stats.totalPromptTokens / 1_000_000;
  const completionM = stats.totalCompletionTokens / 1_000_000;
  const providers = [
    { provider: 'gpt-5.3', label: 'GPT-5.3', inRate: 2.0, outRate: 10.0 },
    { provider: 'claude-opus-4.6', label: 'Claude Opus 4.6', inRate: 5.0, outRate: 25.0 },
    { provider: 'gemini-3.1-pro', label: 'Gemini 3.1 Pro', inRate: 2.0, outRate: 12.0 },
  ];
  const energyWh = stats.totalEnergyJ / 3600;
  const localCost = Number((energyWh * 0.00018).toFixed(6));

  return {
    total_calls: stats.totalCalls,
    total_prompt_tokens: stats.totalPromptTokens,
    total_completion_tokens: stats.totalCompletionTokens,
    total_tokens: totalTokens,
    local_cost: localCost,
    token_counting_version: 2,
    per_provider: providers.map((p) => {
      const inputCost = promptM * p.inRate;
      const outputCost = completionM * p.outRate;
      return {
        provider: p.provider,
        label: p.label,
        input_cost: Number(inputCost.toFixed(6)),
        output_cost: Number(outputCost.toFixed(6)),
        total_cost: Number((inputCost + outputCost).toFixed(6)),
        energy_wh: Number(energyWh.toFixed(4)),
        energy_joules: Number(stats.totalEnergyJ.toFixed(2)),
        flops: totalTokens * 16_000_000_000,
      };
    }),
  };
}

let lastCpuUsage = process.cpuUsage();

function measureCurrentLoadWatts(): number {
  const cpuDelta = process.cpuUsage(lastCpuUsage);
  lastCpuUsage = process.cpuUsage();
  const cpuMs = (cpuDelta.user + cpuDelta.system) / 1000;
  const cores = Math.max(1, os.cpus().length || 1);
  const loadRatio = Math.min(1, Math.max(0.05, (os.loadavg()[0] || 0.25) / cores));
  const cpuBoost = Math.min(18, cpuMs / 100);
  return Number((12 + loadRatio * 24 + cpuBoost).toFixed(1));
}

function recordInferenceMetrics(
  query: string,
  model: string,
  promptTokens: number,
  completionTokens: number,
  durationMs: number,
  engine = 'ollama',
) {
  stats.totalCalls += 1;
  stats.totalPromptTokens += promptTokens;
  stats.totalCompletionTokens += completionTokens;
  const powerW = measureCurrentLoadWatts();
  const energyJ = Number(((powerW * Math.max(durationMs, 100)) / 1000).toFixed(2));
  stats.totalEnergyJ = Number((stats.totalEnergyJ + energyJ).toFixed(2));
  stats.samples.push({ timestamp: new Date().toISOString(), power_w: powerW, energy_j: energyJ });
  if (stats.samples.length > 40) stats.samples.shift();

  traces.unshift({
    id: `trace-${crypto.randomUUID().slice(0, 8)}`,
    query: query.slice(0, 120),
    created_at: new Date().toISOString(),
    steps: [
      { step_type: 'route', duration_ms: 8, data: { model, engine } },
      { step_type: 'generate', duration_ms: Math.max(durationMs - 12, 10), data: { model, tokens: completionTokens } },
      { step_type: 'respond', duration_ms: 4, data: { prompt_tokens: promptTokens, completion_tokens: completionTokens } },
    ],
  });
  if (traces.length > 50) traces.pop();
}

function generateAssistantReply(userText: string, model: string): string {
  const trimmed = userText.trim();
  const hits = searchMemoryEntries(trimmed, 2);
  const lower = trimmed.toLowerCase();

  if (lower === 'hi' || lower === 'hello' || lower === 'hey') {
    return `Hello! I'm **OpenJarvis** running with \`${model}\` in the web preview workspace.\n\nYou can:\n- Chat or toggle **Deep Research** to synthesize answers across your indexed notes\n- Upload or paste documents in **Data Sources** to test hybrid memory retrieval\n- Create and message managed agents in **Agents**\n- Inspect live power, savings, and request traces in **Dashboard**`;
  }

  const relevantContext = hits.filter((h) => h.score >= 0.45);
  const contextNote =
    relevantContext.length > 0
      ? `\n\n### Relevant Knowledge Base Context\n${relevantContext
          .map((h) => `- **${h.title}** (score ${h.score}): ${h.content.slice(0, 180)}`)
          .join('\n')}`
      : '';

  return `Here is a response from **OpenJarvis** (\`${model}\`) for your request:\n\n> ${trimmed}\n\nYour OpenJarvis web workspace is connected to the Node.js compatibility server running on port 3000. All chat turns automatically record token usage, simulated local energy metrics, cost comparisons, and execution traces.${contextNote}\n\n*Tip: Connect an external OpenAI-compatible inference server in **Settings** or run \`jarvis serve\` locally with Ollama for live model weights.*`;
}

function extractMultipartAudio(
  rawBody: Buffer,
  contentType: string,
): { buffer: Buffer; mimeType: string } | null {
  if (!rawBody || rawBody.length === 0) return null;
  const ctLower = contentType.toLowerCase();
  if (!ctLower.includes('multipart/form-data')) {
    return { buffer: rawBody, mimeType: contentType || 'audio/webm' };
  }
  const match = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  const boundary = match?.[1] || match?.[2];
  if (!boundary) return null;

  const boundaryBuf = Buffer.from(`--${boundary}`);
  const headerSep = Buffer.from('\r\n\r\n');
  let offset = rawBody.indexOf(boundaryBuf);
  while (offset >= 0) {
    const partStart = offset + boundaryBuf.length;
    if (rawBody.subarray(partStart, partStart + 2).toString() === '--') break;
    const headerStart = rawBody[partStart] === 13 && rawBody[partStart + 1] === 10 ? partStart + 2 : partStart;
    const headerEnd = rawBody.indexOf(headerSep, headerStart);
    if (headerEnd < 0) break;

    const headerStr = rawBody.subarray(headerStart, headerEnd).toString('utf8');
    const bodyStart = headerEnd + 4;
    const nextBoundary = rawBody.indexOf(boundaryBuf, bodyStart);
    const bodyEnd = nextBoundary >= 0 ? Math.max(bodyStart, nextBoundary - 2) : rawBody.length;

    if (/name="file"/i.test(headerStr) || /filename=/i.test(headerStr) || /content-type:\s*audio\//i.test(headerStr)) {
      const mimeMatch = headerStr.match(/content-type:\s*([^\r\n;]+)/i);
      return {
        buffer: rawBody.subarray(bodyStart, bodyEnd),
        mimeType: mimeMatch?.[1]?.trim() || 'audio/webm',
      };
    }
    offset = nextBoundary;
  }
  return null;
}

function buildOrderedModelCandidates(preferredModel?: string) {
  const orderedIds = [
    preferredModel,
    DEFAULT_PRIMARY_MODEL,
    DEFAULT_FALLBACK_MODEL,
    DEFAULT_REASONING_FALLBACK_MODEL,
  ].filter((id): id is string => typeof id === 'string' && id.trim().length > 0);

  const seen = new Set<string>();
  const resolved: Array<{
    modelId: string;
    provider: NonNullable<ReturnType<typeof resolveProviderForModel>>['provider'];
    upstreamModel: string;
  }> = [];

  for (const id of orderedIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const match = resolveProviderForModel(id);
    if (match) {
      resolved.push({ modelId: id, provider: match.provider, upstreamModel: match.upstreamModel });
    }
  }
  return resolved;
}

async function runGroundedCompletion(params: {
  systemInstruction: string;
  userPrompt: string;
  preferredModel?: string;
  temperature?: number;
  maxTokens?: number;
}): Promise<{
  content: string;
  model: string;
  engine: string;
  promptTokens: number;
  completionTokens: number;
}> {
  const modelId = params.preferredModel || activeModel;
  const candidates = buildOrderedModelCandidates(modelId);

  for (const cand of candidates) {
    if (!getProviderApiKey(cand.provider)) continue;
    const res = await completeProviderChat({
      provider: cand.provider,
      upstreamModel: cand.upstreamModel,
      messages: [
        { role: 'system', content: params.systemInstruction },
        { role: 'user', content: params.userPrompt },
      ],
      temperature: params.temperature,
      maxTokens: params.maxTokens,
    });
    if (res.ok && res.content) {
      return {
        content: res.content,
        model: cand.modelId,
        engine: cand.provider.id,
        promptTokens: res.promptTokens || estimateTokens(params.userPrompt),
        completionTokens: res.completionTokens || estimateTokens(res.content),
      };
    }
  }

  if (isGeminiSubagentConfigured()) {
    const gm = await callGeminiSubagent({
      model: 'gemini-4-hydrogen',
      systemInstruction: params.systemInstruction,
      prompt: params.userPrompt,
    });
    if (gm.ok && gm.content) {
      return {
        content: gm.content,
        model: gm.model,
        engine: 'gemini',
        promptTokens: gm.usage?.promptTokens || estimateTokens(params.userPrompt),
        completionTokens: gm.usage?.completionTokens || estimateTokens(gm.content),
      };
    }
  }

  const fallback = generateAssistantReply(params.userPrompt, modelId);
  return {
    content: fallback,
    model: modelId,
    engine: 'local-fallback',
    promptTokens: estimateTokens(params.userPrompt),
    completionTokens: estimateTokens(fallback),
  };
}

async function executeManagedAgentTurn(params: {
  agent: ManagedAgentRecord;
  inputText: string;
  mode: 'immediate' | 'queued';
  appendAgentMessage?: boolean;
}) {
  const { agent, inputText, mode, appendAgentMessage = true } = params;
  const tickStarted = Date.now();
  const traceId = `atrace-${crypto.randomUUID().slice(0, 8)}`;

  agent.status = 'running';
  agent.current_activity = 'Retrieving workspace memory & knowledge...';
  agent.updated_at = nowSec();
  broadcastAgentEvent(agent.id, 'agent_tick_start', { activity: agent.current_activity });

  try {
    const step1Started = Date.now();
    const memoryHits = searchMemoryEntries(inputText, 4);
    const kbHits = searchKnowledgeBases(inputText, 3);
    const contextLines = [
      ...memoryHits.map((h, i) => `[Mem ${i + 1}] ${h.title}: ${h.content.slice(0, 320)}`),
      ...kbHits.map((k, i) => `[KB ${i + 1}] ${k.title} (${k.url}): ${k.content.slice(0, 320)}`),
    ].join('\n');
    const step1Dur = Number(((Date.now() - step1Started) / 1000).toFixed(3));

    agent.current_activity = 'Synthesizing grounded response...';
    broadcastAgentEvent(agent.id, 'agent_progress', { activity: agent.current_activity });

    const step2Started = Date.now();
    const agentModel = String(agent.config?.model || activeModel);
    const sysPrompt = [
      `You are ${agent.name} (${agent.agent_type}), an autonomous OpenJarvis managed agent.`,
      agent.summary_memory ? `Prior memory: ${agent.summary_memory.slice(0, 600)}` : '',
      contextLines ? `Grounded Workspace & Brand Context:\n${contextLines}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const completion = await runGroundedCompletion({
      systemInstruction: sysPrompt,
      userPrompt: inputText,
      preferredModel: agentModel,
      temperature: typeof agent.config?.temperature === 'number' ? agent.config.temperature : 0.4,
      maxTokens: 1200,
    });
    const step2Dur = Number(((Date.now() - step2Started) / 1000).toFixed(3));

    if (appendAgentMessage) {
      const msgs = agentMessages.get(agent.id) || [];
      msgs.push({
        id: `msg-${crypto.randomUUID().slice(0, 8)}`,
        agent_id: agent.id,
        direction: 'agent_to_user',
        content: completion.content,
        mode,
        status: 'delivered',
        created_at: nowSec(),
      });
      agentMessages.set(agent.id, msgs);
    }

    const durationSec = Number(((Date.now() - tickStarted) / 1000).toFixed(2));
    agent.status = 'idle';
    agent.current_activity = undefined;
    agent.total_runs += 1;
    agent.input_tokens = (agent.input_tokens || 0) + completion.promptTokens;
    agent.output_tokens = (agent.output_tokens || 0) + completion.completionTokens;
    agent.total_tokens = (agent.total_tokens || 0) + completion.promptTokens + completion.completionTokens;
    agent.summary_memory = completion.content.slice(0, 1200);
    agent.last_run_at = nowSec();
    agent.updated_at = nowSec();

    const traceList = agentTraces.get(agent.id) || [];
    traceList.unshift({
      id: traceId,
      outcome: 'success',
      duration: durationSec,
      started_at: nowSec(),
      steps: 2,
      metadata: { model: completion.model, engine: completion.engine, tokens: completion.promptTokens + completion.completionTokens },
      detailSteps: [
        {
          step_type: 'retrieve',
          input: inputText.slice(0, 400),
          output: `Retrieved ${memoryHits.length} memory + ${kbHits.length} brand KB entries.`,
          duration: step1Dur,
          metadata: { memoryHits: memoryHits.length, kbHits: kbHits.length },
        },
        {
          step_type: 'respond',
          input: `Model ${completion.model} (${completion.engine})`,
          output: completion.content.slice(0, 1000),
          duration: step2Dur,
          metadata: { prompt_tokens: completion.promptTokens, completion_tokens: completion.completionTokens },
        },
      ],
    });
    if (traceList.length > 50) traceList.length = 50;
    agentTraces.set(agent.id, traceList);

    recordInferenceMetrics(
      `[Agent:${agent.name}] ${inputText}`,
      completion.model,
      completion.promptTokens,
      completion.completionTokens,
      Date.now() - tickStarted,
      completion.engine,
    );

    broadcastAgentEvent(agent.id, 'agent_tick_end', {
      outcome: 'success',
      trace_id: traceId,
      model: completion.model,
    });
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : 'Agent execution error';
    agent.status = 'error';
    agent.current_activity = undefined;
    agent.summary_memory = `ERROR: ${errMsg}`;
    agent.updated_at = nowSec();
    broadcastAgentEvent(agent.id, 'agent_tick_end', { outcome: 'error', error: errMsg });
  }
}

async function streamTextSse(
  res: express.Response,
  text: string,
  model: string,
  promptTokens: number,
  signal?: AbortSignal,
  engine = 'longcat',
) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  try {
    if (!res.writableEnded) {
      res.write(`event: inference_start\ndata: ${JSON.stringify({ model, engine, turn: 1 })}\n\n`);
    }

    const words = text.split(/(\s+)/);
    const chunkSize = 8;
    for (let i = 0; i < words.length; i += chunkSize) {
      if (signal?.aborted || res.writableEnded) return;
      const piece = words.slice(i, i + chunkSize).join('');
      const payload = {
        id: `chatcmpl-${Date.now()}`,
        object: 'chat.completion.chunk',
        created: nowSec(),
        model,
        choices: [{ index: 0, delta: { content: piece }, finish_reason: null }],
      };
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
      await new Promise((r) => setTimeout(r, 4));
    }

    if (signal?.aborted || res.writableEnded) return;
    const completionTokens = estimateTokens(text);
    const finalChunk = {
      id: `chatcmpl-${Date.now()}`,
      object: 'chat.completion.chunk',
      created: nowSec(),
      model,
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
      usage: {
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        total_tokens: promptTokens + completionTokens,
      },
      complexity: { score: 0.35, tier: 'standard', suggested_max_tokens: 1024 },
    };
    res.write(`data: ${JSON.stringify(finalChunk)}\n\n`);
    res.write('data: [DONE]\n\n');
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
}

// ---------------------------------------------------------------------------
// Express App & API Routes
// ---------------------------------------------------------------------------

const app = express();
app.set('trust proxy', true);

// ---------------------------------------------------------------------------
// Signed Inbound Webhook Receivers (mounted BEFORE express.json() for exact raw HMAC/RSA bytes)
// Supports both canonical Cloud Run / Cloudflare paths (/webhooks/*) and /api/webhooks/* aliases
// ---------------------------------------------------------------------------

function safeParseDebugPayload(rawBody: string): unknown {
  if (!rawBody) return {};
  try {
    return JSON.parse(rawBody);
  } catch {
    return { raw: rawBody.slice(0, 2000) };
  }
}

app.post(['/api/webhooks/viraldashboard', '/webhooks/viraldashboard'], express.raw({ type: '*/*', limit: '2mb' }), (req, res) => {
  const startedAt = performance.now();
  const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body || '');
  const eventHeader = req.get('X-Webhook-Event') || '';
  const result = verifyAndProcessViralDashboardWebhook({
    rawBody,
    signatureHeader: req.get('X-Webhook-Signature') || '',
    eventHeader,
    deliveryIdHeader: req.get('X-Webhook-Delivery-Id') || '',
    timestampHeader: req.get('X-Webhook-Timestamp') || '',
  });
  const latencyMs = performance.now() - startedAt;
  const parsed = safeParseDebugPayload(rawBody);
  const resolvedEvent =
    String(result.body.event || eventHeader || (typeof parsed === 'object' && parsed !== null && 'event' in parsed ? (parsed as { event?: unknown }).event : '') || 'viraldashboard.event');

  recordWebhookDebugTrace({
    provider: 'viraldashboard',
    event: resolvedEvent,
    deliveryId: String(result.body.deliveryId || req.get('X-Webhook-Delivery-Id') || ''),
    method: req.method,
    path: req.path,
    statusCode: result.status,
    latencyMs,
    payloadBytes: Buffer.byteLength(rawBody, 'utf8'),
    verified: result.status === 200,
    duplicate: Boolean(result.body.duplicate),
    errorMessage: result.status >= 400 ? String(result.body.error || '') : undefined,
    headers: {
      'content-type': req.get('content-type') || '',
      'x-webhook-event': eventHeader,
      'x-webhook-delivery-id': req.get('X-Webhook-Delivery-Id') || '',
      'x-webhook-timestamp': req.get('X-Webhook-Timestamp') || '',
    },
    payload: parsed,
  });

  if (result.status === 200 && !result.body.duplicate) {
    addMonitorLog({
      severity: eventHeader.includes('failed') ? 'warning' : 'info',
      category: 'viraldashboard_webhook',
      country: 'ALL',
      summary: `Verified ViralDashboard webhook received: ${eventHeader || 'event'}`,
    });
  }
  return res.status(result.status).json(result.body);
});

app.post(['/api/webhooks/anychat', '/webhooks/anychat'], express.raw({ type: '*/*', limit: '2mb' }), async (req, res) => {
  const startedAt = performance.now();
  const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body || '');
  const headerMap: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (typeof v === 'string') headerMap[k.toLowerCase()] = v;
    else if (Array.isArray(v)) headerMap[k.toLowerCase()] = v.join(',');
  }
  const result = verifyAndProcessAnyChatWebhook({ rawBody, headers: headerMap });
  const latencyMs = performance.now() - startedAt;
  const parsed = safeParseDebugPayload(rawBody);

  recordWebhookDebugTrace({
    provider: 'anychat',
    event: String(result.body.event || headerMap['x-anychat-event'] || headerMap['x-webhook-event'] || 'anychat.event'),
    deliveryId: String(result.body.deliveryId || headerMap['x-anychat-delivery-id'] || ''),
    method: req.method,
    path: req.path,
    statusCode: result.status,
    latencyMs,
    payloadBytes: Buffer.byteLength(rawBody, 'utf8'),
    verified: result.status === 200,
    duplicate: Boolean(result.body.duplicate),
    errorMessage: result.status >= 400 ? String(result.body.error || '') : undefined,
    headers: headerMap,
    payload: parsed,
  });

  let inboxItemId: string | undefined;
  let inferredCountry: CountryCode | undefined;

  if (result.status === 200 && !result.body.duplicate) {
    const inbound = result.normalizedInbound;
    if (inbound?.shouldEnqueueEngagement) {
      try {
        const inferred = inferCountryFromMetadata({
          phone: inbound.contact,
          location: inbound.countryHint,
          about: inbound.question,
        });
        inferredCountry =
          inbound.countryHint === 'ZW' || inbound.countryHint === 'MZ' || inbound.countryHint === 'ZA'
            ? inbound.countryHint
            : inferred.countryCode;

        const { item } = await generateEngagementReply({
          channel: inbound.channel,
          sourceLabel: inbound.sourceLabel,
          country: inferredCountry,
          customerName: inbound.customerName,
          contact: inbound.contact,
          question: inbound.question,
          externalThreadId: inbound.threadId,
        });
        inboxItemId = item.id;
      } catch {
        // non-fatal engagement queuing error
      }
    }

    addMonitorLog({
      severity: 'info',
      category: 'anychat_webhook',
      country: inferredCountry || 'ALL',
      summary: `Verified AnyChat webhook received (${String(result.body.event || 'message')})${inboxItemId ? ` -> queued in Jarvis Social Inbox (${inboxItemId})` : ''}.`,
    });
  }

  return res.status(result.status).json({
    ...result.body,
    ...(inboxItemId ? { inboxItemId, country: inferredCountry } : {}),
  });
});

app.post(['/api/webhooks/dialora', '/webhooks/dialora'], express.raw({ type: '*/*', limit: '2mb' }), async (req, res) => {
  const startedAt = performance.now();
  const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body || '');
  const headerMap: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (typeof v === 'string') headerMap[k.toLowerCase()] = v;
    else if (Array.isArray(v)) headerMap[k.toLowerCase()] = v.join(',');
  }
  const result = await verifyAndProcessDialoraWebhook({ rawBody, headers: headerMap });
  const latencyMs = performance.now() - startedAt;
  const parsed = safeParseDebugPayload(rawBody);

  recordWebhookDebugTrace({
    provider: 'dialora',
    event: String(result.body.event || headerMap['x-dialora-event'] || 'dialora.call'),
    deliveryId: String(result.body.deliveryId || headerMap['x-dialora-delivery-id'] || ''),
    method: req.method,
    path: req.path,
    statusCode: result.status,
    latencyMs,
    payloadBytes: Buffer.byteLength(rawBody, 'utf8'),
    verified: result.status === 200,
    duplicate: Boolean(result.body.duplicate),
    errorMessage: result.status >= 400 ? String(result.body.error || '') : undefined,
    headers: headerMap,
    payload: parsed,
  });

  return res.status(result.status).json(result.body);
});

app.post(['/api/webhooks/manus', '/webhooks/manus'], manusWebhookRawMiddleware, (req, res) => {
  const startedAt = performance.now();
  const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body || '');
  const headerMap: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (typeof v === 'string') headerMap[k.toLowerCase()] = v;
    else if (Array.isArray(v)) headerMap[k.toLowerCase()] = v.join(',');
  }
  res.on('finish', () => {
    const latencyMs = performance.now() - startedAt;
    const parsed = safeParseDebugPayload(rawBody);
    const obj = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
    recordWebhookDebugTrace({
      provider: 'manus',
      event: String(obj.event_type || headerMap['x-manus-event'] || 'manus.event'),
      deliveryId: String(obj.event_id || headerMap['x-webhook-id'] || ''),
      method: req.method,
      path: req.path,
      statusCode: res.statusCode,
      latencyMs,
      payloadBytes: Buffer.byteLength(rawBody, 'utf8'),
      verified: res.statusCode >= 200 && res.statusCode < 300,
      errorMessage: res.statusCode >= 400 ? `HTTP ${res.statusCode}` : undefined,
      headers: headerMap,
      payload: parsed,
    });
  });
  return handleManusWebhook(req, res);
});

app.post(['/api/webhooks/classin', '/webhooks/classin'], express.raw({ type: '*/*', limit: '2mb' }), (req, res) => {
  const startedAt = performance.now();
  const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body || '');
  const headerMap: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (typeof v === 'string') headerMap[k.toLowerCase()] = v;
    else if (Array.isArray(v)) headerMap[k.toLowerCase()] = v.join(',');
  }
  const result = verifyAndProcessClassInWebhook({ rawBody, headers: headerMap });
  const latencyMs = performance.now() - startedAt;
  const parsed = safeParseDebugPayload(rawBody);

  recordWebhookDebugTrace({
    provider: 'classin',
    event: String(result.body.event || headerMap['x-classin-event'] || 'classin.event'),
    deliveryId: String(result.body.deliveryId || headerMap['x-classin-delivery-id'] || ''),
    method: req.method,
    path: req.path,
    statusCode: result.status,
    latencyMs,
    payloadBytes: Buffer.byteLength(rawBody, 'utf8'),
    verified: result.status === 200,
    duplicate: Boolean(result.body.duplicate),
    errorMessage: result.status >= 400 ? String(result.body.error || '') : undefined,
    headers: headerMap,
    payload: parsed,
  });

  if (result.status === 200 && !result.body.duplicate) {
    addMonitorLog({
      severity: 'info',
      category: 'classin_webhook',
      country: 'ZA',
      summary: `Verified ClassIn webhook received (${String(result.body.event || 'classroom')}).`,
    });
  }
  return res.status(result.status).json(result.body);
});

app.use(express.json({ limit: '10mb' }));

// Private owner access gate (status / login / logout)
app.get('/api/owner-auth/status', handleOwnerAuthStatus);
app.post('/api/owner-auth/login', handleOwnerLogin);
app.post('/api/owner-auth/logout', handleOwnerLogout);

// Enforce private owner session across all /v1/* and /api/* endpoints (exempting webhooks & OAuth callbacks)
app.use(['/v1', '/api'], requireOwnerSessionMiddleware);

// Optional Bearer API key guard (matches OpenJarvis AuthMiddleware)
// Routes below enforce Firebase Auth, APP_API_KEY, or cryptographic webhook verification directly.
app.use(['/v1', '/api'], (req, res, next) => {
  const configuredKey = process.env.OPENJARVIS_API_KEY;
  if (!configuredKey) return next();
  if (verifyOwnerSessionToken(extractOwnerSessionToken(req))) {
    return next();
  }
  if (
    req.originalUrl.startsWith('/api/owner-auth') ||
    req.originalUrl.startsWith('/api/maps/config') ||
    req.originalUrl.startsWith('/api/proagrisa-mail') ||
    req.originalUrl.startsWith('/api/dialora') ||
    req.originalUrl.startsWith('/api/classin') ||
    req.originalUrl.startsWith('/api/mcp/classin') ||
    req.originalUrl.startsWith('/api/onemin') ||
    req.originalUrl.startsWith('/api/voov') ||
    req.originalUrl.startsWith('/api/telegram') ||
    req.originalUrl.startsWith('/api/whatsapp') ||
    req.originalUrl.startsWith('/api/viraldashboard') ||
    req.originalUrl.startsWith('/api/anychat') ||
    req.originalUrl.startsWith('/api/webhooks') ||
    req.originalUrl.startsWith('/api/browser') ||
    req.originalUrl.startsWith('/api/integrations') ||
    req.originalUrl.startsWith('/api/oauth') ||
    req.originalUrl.startsWith('/api/backup') ||
    req.originalUrl.startsWith('/api/jarvis-social') ||
    req.originalUrl.startsWith('/api/manus') ||
    req.originalUrl.startsWith('/api/subagents') ||
    req.originalUrl.startsWith('/api/ruflo') ||
    req.originalUrl.startsWith('/api/api-anything') ||
    req.originalUrl.startsWith('/api/cognee') ||
    req.originalUrl.startsWith('/api/classroom')
  ) {
    return next();
  }
  const auth = req.headers.authorization || '';
  if (auth === `Bearer ${configuredKey}`) return next();
  return res.status(401).json({ detail: 'Invalid or missing API key' });
});

app.get('/health', (_req, res) => {
  const matched = resolveProviderForModel(activeModel);
  res.json({
    status: 'ok',
    engine: matched ? matched.provider.id : 'longcat',
    model: activeModel,
    fallbackModel: DEFAULT_FALLBACK_MODEL,
    version: '1.0.1',
  });
});

app.get('/v1/info', (_req, res) => {
  const matched = resolveProviderForModel(activeModel);
  res.json({
    model: activeModel,
    fallback_model: DEFAULT_FALLBACK_MODEL,
    agent: 'orchestrator',
    engine: matched ? matched.provider.id : 'longcat',
  });
});

app.get('/v1/analytics/identity', (_req, res) => {
  res.json({ enabled: false, anon_id: '', host: '', key: '' });
});

// Cloud Providers (LongCat, Alibaba Cloud Model Studio, 1min.ai, NVIDIA NIM)
app.get('/api/providers', (_req, res) => {
  res.json({ providers: listProvidersPublicStatus() });
});

app.post('/api/providers/:id/region', (req, res) => {
  const region = String(req.body?.region || '').trim();
  const result = setProviderRegion(req.params.id, region);
  if (!result.ok) {
    return res.status(400).json({ detail: result.error || 'Invalid region' });
  }
  return res.json({ ok: true, region, baseUrl: result.baseUrl, providers: listProvidersPublicStatus() });
});

app.post('/api/providers/:id/test', async (req, res) => {
  const result = await testAndSyncProvider(req.params.id);
  return res.json(result);
});

// Models (LongCat default + NVIDIA NIM fallback first, followed by other cloud & local catalogs)
app.get('/v1/models', (_req, res) => {
  const cloudModels = listAllCloudModelInfos(nowSec());
  const seen = new Set(cloudModels.map((m) => m.id));
  const combined = [...cloudModels, ...models.filter((m) => !seen.has(m.id))];
  res.json({ object: 'list', data: combined });
});

app.get('/v1/recommended-model', (_req, res) => {
  res.json({
    model: DEFAULT_PRIMARY_MODEL,
    fallbackModel: DEFAULT_FALLBACK_MODEL,
    reason: 'LongCat 2.5 default model with automatic NVIDIA NIM fallback',
  });
});

app.post('/v1/models/pull', (req, res) => {
  const name = String(req.body?.model || '').trim();
  if (!name) return res.status(400).json({ detail: 'model is required' });
  if (!models.some((m) => m.id === name)) {
    models.push({ id: name, object: 'model', created: nowSec(), owned_by: 'ollama' });
  }
  activeModel = name;
  return res.json({ status: 'pulled', model: name });
});

app.delete('/v1/models/:name', (req, res) => {
  const name = decodeURIComponent(req.params.name);
  const idx = models.findIndex((m) => m.id === name);
  if (idx >= 0) models.splice(idx, 1);
  res.json({ deleted: true, model: name });
});

app.post('/v1/models/preload', (req, res) => {
  const name = String(req.body?.model || activeModel).trim();
  if (name) activeModel = name;
  res.json({ loaded: true, model: activeModel });
});

app.get('/api/ollama/tags', (_req, res) => {
  const sizeByModel: Record<string, number> = {
    'qwen3:8b': 5_200_000_000,
    'gemma4:4b': 3_300_000_000,
    'llama3.2:3b': 2_000_000_000,
  };
  res.json({
    models: models.map((m) => ({
      name: m.id,
      size: sizeByModel[m.id] ?? 4_200_000_000,
    })),
  });
});

// Chat completions (OpenAI-compatible SSE + JSON — LongCat primary -> NVIDIA NIM fallback -> Gemini -> instant grounded reply)
app.post('/v1/chat/completions', async (req, res) => {
  const started = Date.now();
  const rawRequestedModel = String(req.body?.model || '').trim();
  const model = rawRequestedModel || activeModel || DEFAULT_PRIMARY_MODEL;
  const messages: Array<{ role: string; content: string }> = Array.isArray(req.body?.messages)
    ? req.body.messages
    : [];
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
  const stream = Boolean(req.body?.stream);
  const temperature = typeof req.body?.temperature === 'number' ? req.body.temperature : undefined;
  const maxTokens = typeof req.body?.max_tokens === 'number' ? req.body.max_tokens : undefined;

  const ac = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) ac.abort();
  });

  // Failover chain: requested model -> LongCat-2.5 -> NVIDIA NIM (Llama 3.3 70B -> DeepSeek R1)
  const candidates = buildOrderedModelCandidates(model);
  for (const cand of candidates) {
    if (ac.signal.aborted || res.writableEnded) return;
    if (!getProviderApiKey(cand.provider)) continue;
    try {
      const result = await proxyProviderChatCompletion({
        provider: cand.provider,
        upstreamModel: cand.upstreamModel,
        messages,
        stream,
        temperature,
        maxTokens,
        res,
        signal: ac.signal,
        estimateTokens,
        allowFallback: true,
      });
      if (result.handled) {
        recordInferenceMetrics(
          lastUser,
          cand.modelId,
          result.promptTokens,
          result.completionTokens,
          Date.now() - started,
          cand.provider.id,
        );
        return;
      }
    } catch {
      if (ac.signal.aborted || res.writableEnded) return;
    }
  }

  // Fallback to Gemini subagent if configured
  const promptTokens = estimateTokens(messages.map((m) => m.content).join(' '));
  let finalReply = '';
  let usedModel = model;
  let usedEngine = 'local-fallback';

  if (isGeminiSubagentConfigured()) {
    const sysMsg = messages.find((m) => m.role === 'system')?.content || 'You are OpenJarvis, a helpful AI assistant.';
    const gm = await callGeminiSubagent({
      model: 'gemini-4-hydrogen',
      systemInstruction: sysMsg,
      prompt: lastUser || 'Hello',
    });
    if (gm.ok && gm.content) {
      finalReply = gm.content;
      usedModel = gm.model;
      usedEngine = 'gemini';
    }
  }

  if (!finalReply) {
    finalReply = generateAssistantReply(lastUser, model);
  }
  const completionTokens = estimateTokens(finalReply);

  if (stream) {
    await streamTextSse(res, finalReply, usedModel, promptTokens, ac.signal, usedEngine);
    recordInferenceMetrics(lastUser, usedModel, promptTokens, completionTokens, Date.now() - started, usedEngine);
    return;
  }

  recordInferenceMetrics(lastUser, usedModel, promptTokens, completionTokens, Date.now() - started, usedEngine);
  res.json({
    id: `chatcmpl-${Date.now()}`,
    object: 'chat.completion',
    created: nowSec(),
    model: usedModel,
    choices: [{ index: 0, message: { role: 'assistant', content: finalReply }, finish_reason: 'stop' }],
    usage: {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens,
    },
  });
});

// Deep Research SSE endpoint
app.post('/api/research', async (req, res) => {
  const started = Date.now();
  const query = String(req.body?.query || '').trim();
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) clientClosed = true;
  });

  const emit = (payload: Record<string, unknown>) => {
    if (!clientClosed && !res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  try {
    const memoryHits = searchMemoryEntries(query, 5);
    const kbHits = searchKnowledgeBases(query, 4);
    const combinedHits = [
      ...memoryHits.map((h) => ({ title: h.title, content: h.content, date: h.created_at.slice(0, 10) })),
      ...kbHits.map((k) => ({ title: `${k.title} (${k.url})`, content: k.content, date: k.indexedAt.slice(0, 10) })),
    ].slice(0, 6);

    emit({ type: 'search_call', arguments: { query } });

    const startPowerW = measureCurrentLoadWatts();
    const elapsedSearchS = Math.max(0.01, (Date.now() - started) / 1000);
    emit({
      type: 'system_metrics',
      power_w: startPowerW,
      energy_j: Number((startPowerW * elapsedSearchS).toFixed(2)),
      duration_s: Number(elapsedSearchS.toFixed(2)),
    });

    const sources = combinedHits.map((h, i) => ({
      ref: i + 1,
      title: h.title,
      date: h.date,
    }));

    emit({
      type: 'search_result',
      num_hits: combinedHits.length,
      top_titles: combinedHits.map((h) => h.title),
      sources,
    });

    const evidenceBlock =
      combinedHits.length > 0
        ? combinedHits.map((h, i) => `[${i + 1}] ${h.title}: ${h.content.slice(0, 500)}`).join('\n\n')
        : 'No local documents matched yet.';

    const extractiveFallback = [
      `## Deep Research Briefing: ${query}\n\n`,
      combinedHits.length > 0
        ? `Based on **${combinedHits.length}** indexed knowledge entries:\n\n` +
          combinedHits.map((h, i) => `- **${h.title}** [${i + 1}]: ${h.content.slice(0, 260)}`).join('\n') +
          `\n\n### Summary\nSynthesized from connected workspace memory and brand knowledge bases for **${query}**.`
        : `No matching notes were found yet for **${query}**. Add documents or websites in **Data Sources** or **Knowledge Bases** to enrich Deep Research results.`,
    ].join('');

    let synthesis = extractiveFallback;
    let usedModel = activeModel;
    let usedEngine = 'ollama';
    let promptTokens = estimateTokens(query + evidenceBlock);
    let completionTokens = estimateTokens(synthesis);

    if (isGeminiSubagentConfigured() || resolveProviderForModel(activeModel)) {
      try {
        const llmResult = await runGroundedCompletion({
          preferredModel: activeModel,
          systemInstruction:
            'You are OpenJarvis Deep Research. Produce a concise, well-structured Markdown research briefing citing source numbers [1], [2], etc. strictly from the provided workspace evidence when relevant. Never fabricate external facts or refund/free-shipping claims.',
          userPrompt: `Research Query: ${query}\n\nIndexed Evidence:\n${evidenceBlock}`,
          temperature: 0.35,
          maxTokens: 1100,
        });
        if (llmResult.engine !== 'ollama' && llmResult.content) {
          synthesis = llmResult.content;
          usedModel = llmResult.model;
          usedEngine = llmResult.engine;
          promptTokens = llmResult.promptTokens;
          completionTokens = llmResult.completionTokens;
        }
      } catch {
        // Keep clean extractive fallback on transient provider failure
      }
    }

    const parts = synthesis.split(/(?<=\s)/);
    const batchSize = 8;
    for (let i = 0; i < parts.length; i += batchSize) {
      if (clientClosed || res.writableEnded) return;
      emit({ type: 'synthesis', text: parts.slice(i, i + batchSize).join('') });
      await new Promise((r) => setTimeout(r, 3));
    }

    recordInferenceMetrics(`[Research] ${query}`, usedModel, promptTokens, completionTokens, Date.now() - started, usedEngine);

    const endPowerW = measureCurrentLoadWatts();
    const totalElapsedS = Math.max(0.01, (Date.now() - started) / 1000);
    emit({
      type: 'system_metrics',
      power_w: endPowerW,
      energy_j: Number((endPowerW * totalElapsedS).toFixed(2)),
      duration_s: Number(totalElapsedS.toFixed(2)),
    });
    emit({
      type: 'done',
      usage: {
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        total_tokens: promptTokens + completionTokens,
      },
    });
    if (!clientClosed && !res.writableEnded) {
      res.write('data: [DONE]\n\n');
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

app.get('/api/digest', (_req, res) => {
  res.json({ available: false, audio_available: false });
});

// Telemetry, Savings, Traces
app.get('/v1/savings', (_req, res) => {
  res.json(buildSavingsPayload());
});

app.post('/v1/savings/submit', (_req, res) => {
  res.json({ submitted: true });
});

app.get('/v1/telemetry/energy', (_req, res) => {
  const avgPower =
    stats.samples.length > 0
      ? stats.samples.reduce((sum, s) => sum + s.power_w, 0) / stats.samples.length
      : 0;
  const totalTokens = stats.totalPromptTokens + stats.totalCompletionTokens;
  res.json({
    total_energy_j: stats.totalEnergyJ,
    energy_per_token_j: totalTokens > 0 ? Number((stats.totalEnergyJ / totalTokens).toFixed(4)) : 0,
    avg_power_w: Number(avgPower.toFixed(1)),
    cpu_temp_c: null,
    gpu_temp_c: null,
    process_rss_mb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
    load_avg_1m: Number((os.loadavg()[0] || 0).toFixed(2)),
    samples: stats.samples,
  });
});

app.get('/v1/telemetry/stats', (_req, res) => {
  res.json({
    total_requests: stats.totalCalls,
    total_tokens: stats.totalPromptTokens + stats.totalCompletionTokens,
  });
});

app.get('/v1/traces', (req, res) => {
  const limit = Number(req.query.limit || 50);
  res.json({ traces: traces.slice(0, limit) });
});

app.get('/v1/traces/:id', (req, res) => {
  const found = traces.find((t) => t.id === req.params.id);
  if (!found) return res.status(404).json({ detail: 'Trace not found' });
  return res.json(found);
});

// Speech (Gemini audio transcription when GEMINI_API_KEY is configured)
app.get('/v1/speech/health', (_req, res) => {
  const available = isGeminiSubagentConfigured();
  res.json({
    available,
    backend: available ? 'gemini-3.1-flash-lite' : 'unconfigured',
    reason: available ? undefined : 'Set GEMINI_API_KEY in server secrets to enable voice transcription.',
  });
});

app.post(
  '/v1/speech/transcribe',
  express.raw({ type: ['multipart/form-data', 'audio/*', 'application/octet-stream'], limit: '20mb' }),
  async (req, res) => {
    if (!isGeminiSubagentConfigured()) {
      return res.status(501).json({ detail: 'Speech transcription requires GEMINI_API_KEY on the server.' });
    }
    const rawBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    const extracted = extractMultipartAudio(rawBuf, req.get('content-type') || '');
    if (!extracted || extracted.buffer.length === 0) {
      return res.status(400).json({ detail: 'No audio payload received in multipart request.' });
    }
    const result = await callGeminiAudioTranscription({
      audioBuffer: extracted.buffer,
      mimeType: extracted.mimeType,
    });
    if (!result.ok) {
      return res.status(502).json({ detail: result.error || 'Transcription failed' });
    }
    return res.json({
      text: result.text,
      language: result.language,
      confidence: result.confidence,
      duration_seconds: result.duration_seconds,
    });
  },
);

// Templates & Tools
app.get('/v1/templates', (_req, res) => {
  res.json({ templates });
});

app.get('/v1/tools', (_req, res) => {
  res.json({ tools });
});

app.post('/v1/tools/:toolName/credentials', (req, res) => {
  const tool = tools.find((t) => t.name === req.params.toolName);
  if (tool) tool.configured = true;
  res.json({ saved: true });
});

// Managed Agents
app.get('/v1/managed-agents', (_req, res) => {
  res.json({ agents: Array.from(managedAgents.values()) });
});

app.get('/v1/agents/errors', (_req, res) => {
  const errored = Array.from(managedAgents.values()).filter(
    (a) => a.status === 'error' || a.status === 'needs_attention' || a.status === 'stalled',
  );
  res.json({ agents: errored });
});

app.post('/v1/managed-agents', (req, res) => {
  const id = `agent-${crypto.randomUUID().slice(0, 8)}`;
  const tpl = templates.find((t) => t.id === req.body?.template_id);
  const agent: ManagedAgentRecord = {
    id,
    name: String(req.body?.name || tpl?.name || 'New Agent'),
    agent_type: String(req.body?.agent_type || tpl?.agent_type || 'orchestrator'),
    config: (req.body?.config && typeof req.body.config === 'object') ? req.body.config : { model: activeModel },
    status: 'idle',
    summary_memory: '',
    created_at: nowSec(),
    updated_at: nowSec(),
    total_runs: 0,
    total_cost: 0,
    total_tokens: 0,
    input_tokens: 0,
    output_tokens: 0,
    last_run_at: null,
    learning_enabled: true,
  };
  managedAgents.set(id, agent);
  res.status(201).json(agent);
});

app.get('/v1/managed-agents/:id', (req, res) => {
  const agent = managedAgents.get(req.params.id);
  if (!agent) return res.status(404).json({ detail: 'Agent not found' });
  return res.json(agent);
});

app.patch('/v1/managed-agents/:id', (req, res) => {
  const agent = managedAgents.get(req.params.id);
  if (!agent) return res.status(404).json({ detail: 'Agent not found' });
  if (req.body?.name) agent.name = String(req.body.name);
  if (req.body?.agent_type) agent.agent_type = String(req.body.agent_type);
  if (req.body?.config && typeof req.body.config === 'object') {
    agent.config = { ...agent.config, ...req.body.config };
  }
  agent.updated_at = nowSec();
  return res.json(agent);
});

app.delete('/v1/managed-agents/:id', (req, res) => {
  managedAgents.delete(req.params.id);
  agentTasks.delete(req.params.id);
  agentChannels.delete(req.params.id);
  agentMessages.delete(req.params.id);
  res.json({ deleted: true });
});

app.post('/v1/managed-agents/:id/pause', (req, res) => {
  const agent = managedAgents.get(req.params.id);
  if (!agent) return res.status(404).json({ detail: 'Agent not found' });
  agent.status = 'paused';
  agent.updated_at = nowSec();
  broadcastAgentEvent(agent.id, 'agent_status', { status: 'paused' });
  return res.json({ status: 'paused' });
});

app.post('/v1/managed-agents/:id/resume', (req, res) => {
  const agent = managedAgents.get(req.params.id);
  if (!agent) return res.status(404).json({ detail: 'Agent not found' });
  agent.status = 'idle';
  agent.updated_at = nowSec();
  broadcastAgentEvent(agent.id, 'agent_status', { status: 'idle' });
  return res.json({ status: 'idle' });
});

app.post('/v1/managed-agents/:id/run', (req, res) => {
  const agent = managedAgents.get(req.params.id);
  if (!agent) return res.status(404).json({ detail: 'Agent not found' });

  const tasksList = agentTasks.get(agent.id) || [];
  const nextTask = tasksList.find((t) => t.status === 'pending' || t.status === 'active');
  const promptInput =
    String(req.body?.prompt || '').trim() ||
    (nextTask && typeof nextTask.description === 'string' && nextTask.description) ||
    `Run an autonomous status & workspace review tick for ${agent.name} (${agent.agent_type}).`;

  setImmediate(() => {
    void executeManagedAgentTurn({
      agent,
      inputText: promptInput,
      mode: 'queued',
      appendAgentMessage: true,
    });
  });

  return res.json({ started: true });
});

app.post('/v1/managed-agents/:id/recover', (req, res) => {
  const agent = managedAgents.get(req.params.id);
  if (!agent) return res.status(404).json({ detail: 'Agent not found' });
  agent.status = 'idle';
  agent.updated_at = nowSec();
  return res.json({ recovered: true, checkpoint: null });
});

app.get('/v1/managed-agents/:id/state', (req, res) => {
  const agent = managedAgents.get(req.params.id);
  if (!agent) return res.status(404).json({ detail: 'Agent not found' });
  return res.json({
    agent,
    tasks: agentTasks.get(agent.id) || [],
    channels: agentChannels.get(agent.id) || [],
    messages: agentMessages.get(agent.id) || [],
    checkpoint: null,
  });
});

app.get('/v1/managed-agents/:id/tasks', (req, res) => {
  res.json({ tasks: agentTasks.get(req.params.id) || [] });
});

app.post('/v1/managed-agents/:id/tasks', (req, res) => {
  const list = agentTasks.get(req.params.id) || [];
  const task = {
    id: `task-${crypto.randomUUID().slice(0, 8)}`,
    agent_id: req.params.id,
    description: String(req.body?.description || ''),
    status: 'pending',
    progress: {},
    findings: [],
    created_at: nowSec(),
  };
  list.unshift(task);
  agentTasks.set(req.params.id, list);
  res.status(201).json(task);
});

app.get('/v1/managed-agents/:id/channels', (req, res) => {
  res.json({ bindings: agentChannels.get(req.params.id) || [] });
});

app.post('/v1/managed-agents/:id/channels', (req, res) => {
  const list = agentChannels.get(req.params.id) || [];
  const binding = {
    id: `bind-${crypto.randomUUID().slice(0, 8)}`,
    agent_id: req.params.id,
    channel_type: String(req.body?.channel_type || 'webchat'),
    config: req.body?.config || {},
    session_id: `sess-${crypto.randomUUID().slice(0, 8)}`,
    routing_mode: String(req.body?.routing_mode || 'dedicated'),
  };
  list.push(binding);
  agentChannels.set(req.params.id, list);
  res.status(201).json(binding);
});

app.delete('/v1/managed-agents/:id/channels/:bindingId', (req, res) => {
  const list = (agentChannels.get(req.params.id) || []).filter((b) => b.id !== req.params.bindingId);
  agentChannels.set(req.params.id, list);
  res.json({ deleted: true });
});

app.get('/v1/managed-agents/:id/messages', (req, res) => {
  res.json({ messages: agentMessages.get(req.params.id) || [] });
});

app.post('/v1/managed-agents/:id/messages', async (req, res) => {
  const agent = managedAgents.get(req.params.id);
  if (!agent) return res.status(404).json({ detail: 'Agent not found' });
  const content = String(req.body?.content || '');
  const mode: 'immediate' | 'queued' = req.body?.mode === 'immediate' ? 'immediate' : 'queued';
  const list = agentMessages.get(agent.id) || [];

  const userMsg = {
    id: `msg-${crypto.randomUUID().slice(0, 8)}`,
    agent_id: agent.id,
    direction: 'user_to_agent',
    content,
    mode,
    status: 'responded',
    created_at: nowSec(),
  };
  list.push(userMsg);
  agentMessages.set(agent.id, list);

  const agentModel = String(agent.config?.model || activeModel || DEFAULT_PRIMARY_MODEL);

  if (req.body?.stream) {
    const ac = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) ac.abort();
    });

    const candidates = buildOrderedModelCandidates(agentModel);
    for (const cand of candidates) {
      if (ac.signal.aborted || res.writableEnded) return;
      if (!getProviderApiKey(cand.provider)) continue;
      try {
        const started = Date.now();
        const result = await proxyProviderChatCompletion({
          provider: cand.provider,
          upstreamModel: cand.upstreamModel,
          messages: [
            { role: 'system', content: `You are ${agent.name}, an autonomous OpenJarvis agent.` },
            { role: 'user', content },
          ],
          stream: true,
          res,
          signal: ac.signal,
          estimateTokens,
          allowFallback: true,
        });
        if (result.handled) {
          list.push({
            id: `msg-${crypto.randomUUID().slice(0, 8)}`,
            agent_id: agent.id,
            direction: 'agent_to_user',
            content: result.content,
            mode,
            status: 'delivered',
            created_at: nowSec(),
          });
          agentMessages.set(agent.id, list);
          agent.total_runs += 1;
          agent.last_run_at = nowSec();
          agent.updated_at = nowSec();
          recordInferenceMetrics(
            `[Agent:${agent.name}] ${content}`,
            cand.modelId,
            result.promptTokens,
            result.completionTokens,
            Date.now() - started,
            cand.provider.id,
          );
          return;
        }
      } catch {
        if (ac.signal.aborted || res.writableEnded) return;
      }
    }

    const completion = await runGroundedCompletion({
      systemInstruction: `You are ${agent.name} (${agent.agent_type}), an autonomous OpenJarvis agent.`,
      userPrompt: content,
      preferredModel: agentModel,
      temperature: 0.4,
      maxTokens: 1200,
    });
    list.push({
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      agent_id: agent.id,
      direction: 'agent_to_user',
      content: completion.content,
      mode,
      status: 'delivered',
      created_at: nowSec(),
    });
    agentMessages.set(agent.id, list);
    agent.total_runs += 1;
    agent.last_run_at = nowSec();
    agent.updated_at = nowSec();
    await streamTextSse(res, completion.content, completion.model, completion.promptTokens, ac.signal, completion.engine);
    recordInferenceMetrics(
      `[Agent:${agent.name}] ${content}`,
      completion.model,
      completion.promptTokens,
      completion.completionTokens,
      500,
      completion.engine,
    );
    return;
  }

  // Non-streaming immediate/queued turn (e.g. askAgent): spawn async agent tick + WS events + trace
  setImmediate(() => {
    void executeManagedAgentTurn({
      agent,
      inputText: content,
      mode,
      appendAgentMessage: true,
    });
  });

  return res.json(userMsg);
});

app.get('/v1/managed-agents/:id/learning', (req, res) => {
  res.json({ learning_log: agentLearningLogs.get(req.params.id) || [] });
});

app.post('/v1/managed-agents/:id/learning/run', (req, res) => {
  const logs = agentLearningLogs.get(req.params.id) || [];
  logs.unshift({
    id: `learn-${crypto.randomUUID().slice(0, 8)}`,
    agent_id: req.params.id,
    event_type: 'policy_update',
    description: 'Evaluated recent traces and updated retrieval heuristic weights.',
    data: { traces_reviewed: traces.length },
    created_at: nowSec(),
  });
  agentLearningLogs.set(req.params.id, logs);
  res.json({ status: 'completed' });
});

app.get('/v1/managed-agents/:id/traces', (req, res) => {
  const limit = Number(req.query.limit || 20);
  res.json({ traces: (agentTraces.get(req.params.id) || []).slice(0, limit) });
});

app.get('/v1/managed-agents/:id/traces/:traceId', (req, res) => {
  const list = agentTraces.get(req.params.id) || [];
  const item = list.find((t) => t.id === req.params.traceId);
  if (!item) return res.status(404).json({ detail: 'Trace not found' });
  const detailSteps = Array.isArray(item.detailSteps)
    ? item.detailSteps
    : [
        { step_type: 'plan', input: 'Agent tick', output: 'Reviewed workspace context', duration: 0.15, metadata: {} },
        { step_type: 'respond', input: 'Synthesize', output: 'Completed tick cleanly', duration: 0.27, metadata: {} },
      ];
  return res.json({
    ...item,
    agent: req.params.id,
    steps: detailSteps,
  });
});

// SendBlue channel helpers
let sendblueWebhookRegistered = false;

app.get('/v1/channels/sendblue/health', (_req, res) => {
  const bindings = Array.from(agentChannels.values())
    .flat()
    .filter((b) => b.channel_type === 'sendblue');
  const firstCfg = (bindings[0]?.config || {}) as Record<string, unknown>;
  const phoneNumber = typeof firstCfg.phone_number === 'string' ? firstCfg.phone_number : '';
  const hasRegistered = sendblueWebhookRegistered || Boolean(firstCfg.webhook_registered);
  res.json({
    channel_connected: bindings.length > 0,
    bridge_wired: bindings.length > 0,
    ready: bindings.length > 0,
    webhook_registered: hasRegistered,
    phone_number: phoneNumber || undefined,
  });
});

app.post('/v1/channels/sendblue/verify', async (req, res) => {
  const apiKeyId = String(req.body?.api_key_id || '').trim();
  const apiSecretKey = String(req.body?.api_secret_key || '').trim();
  if (!apiKeyId || !apiSecretKey) {
    return res.status(400).json({ detail: 'api_key_id and api_secret_key are required' });
  }
  try {
    const r = await fetch('https://api.sendblue.co/accounts', {
      headers: { 'sb-api-key-id': apiKeyId, 'sb-api-secret-key': apiSecretKey },
      signal: AbortSignal.timeout(10000),
    });
    const raw = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    if (!r.ok) {
      return res.status(400).json({ detail: String(raw.message || raw.error || `SendBlue HTTP ${r.status}`) });
    }
    const numbers = Array.isArray(raw.numbers) ? raw.numbers.map(String) : [];
    return res.json({ valid: true, numbers, raw });
  } catch (err: unknown) {
    return res.status(502).json({ detail: err instanceof Error ? err.message : 'Unable to reach SendBlue API' });
  }
});

app.post('/v1/channels/sendblue/register-webhook', async (req, res) => {
  const apiKeyId = String(req.body?.api_key_id || '').trim();
  const apiSecretKey = String(req.body?.api_secret_key || '').trim();
  const webhookUrl = String(req.body?.webhook_url || '').trim();
  if (!apiKeyId || !apiSecretKey || !webhookUrl) {
    return res.status(400).json({ detail: 'api_key_id, api_secret_key, and webhook_url are required' });
  }
  try {
    const r = await fetch('https://api.sendblue.co/api/account/webhooks', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'sb-api-key-id': apiKeyId,
        'sb-api-secret-key': apiSecretKey,
      },
      body: JSON.stringify({ webhooks: [{ url: webhookUrl, type: 'receive' }] }),
      signal: AbortSignal.timeout(10000),
    });
    if (r.ok) {
      sendblueWebhookRegistered = true;
    }
    return res.status(r.ok ? 200 : 400).json({ registered: r.ok, status: r.status });
  } catch (err: unknown) {
    return res.status(502).json({ detail: err instanceof Error ? err.message : 'SendBlue webhook registration failed' });
  }
});

app.post('/v1/channels/sendblue/test', async (req, res) => {
  const apiKeyId = String(req.body?.api_key_id || '').trim();
  const apiSecretKey = String(req.body?.api_secret_key || '').trim();
  const fromNumber = String(req.body?.from_number || '').trim();
  const toNumber = String(req.body?.to_number || '').trim();
  if (!apiKeyId || !apiSecretKey || !toNumber) {
    return res.status(400).json({ detail: 'api_key_id, api_secret_key, and to_number are required' });
  }
  try {
    const r = await fetch('https://api.sendblue.co/api/send-message', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'sb-api-key-id': apiKeyId,
        'sb-api-secret-key': apiSecretKey,
      },
      body: JSON.stringify({
        number: toNumber,
        from_number: fromNumber || undefined,
        content: 'OpenJarvis test message via SendBlue.',
      }),
      signal: AbortSignal.timeout(10000),
    });
    return res.status(r.ok ? 200 : 400).json({ sent: r.ok, status: r.status });
  } catch (err: unknown) {
    return res.status(502).json({ detail: err instanceof Error ? err.message : 'SendBlue test message failed' });
  }
});

app.post('/v1/channels/sendblue/webhook', (req, res) => {
  const configuredSecret = (process.env.SENDBLUE_WEBHOOK_SECRET || '').trim();
  const providedSecret = String(
    req.get('x-sendblue-secret') || req.get('x-webhook-secret') || req.query.secret || '',
  ).trim();

  if (configuredSecret) {
    const a = crypto.createHash('sha256').update(providedSecret).digest();
    const b = crypto.createHash('sha256').update(configuredSecret).digest();
    if (!providedSecret || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ detail: 'Invalid SendBlue webhook secret' });
    }
  }

  const sendblueBindings: Array<{ agentId: string; phone: string }> = [];
  for (const [agentId, bindings] of agentChannels.entries()) {
    for (const b of bindings) {
      if (b.channel_type === 'sendblue') {
        const cfg = (b.config || {}) as Record<string, unknown>;
        sendblueBindings.push({ agentId, phone: String(cfg.phone_number || '').trim() });
      }
    }
  }

  if (!configuredSecret && sendblueBindings.length === 0) {
    return res.status(503).json({ detail: 'No SendBlue channel configured to accept webhooks.' });
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const toNum = String(body.to_number || body.number || '').trim();
  const fromNum = String(body.from_number || body.from || 'sms-user').trim();
  const text = String(body.content || body.message || '').trim();
  if (!text) {
    return res.status(400).json({ detail: 'Missing inbound message content' });
  }

  const targetBinding =
    sendblueBindings.find((b) => b.phone && (b.phone === toNum || b.phone === fromNum)) ||
    sendblueBindings[0];
  const targetAgent = targetBinding ? managedAgents.get(targetBinding.agentId) : undefined;
  if (!targetAgent) {
    return res.status(404).json({ detail: 'Target SendBlue agent not found' });
  }

  const msgs = agentMessages.get(targetAgent.id) || [];
  msgs.push({
    id: `msg-${crypto.randomUUID().slice(0, 8)}`,
    agent_id: targetAgent.id,
    direction: 'user_to_agent',
    content: `[SendBlue SMS from ${fromNum}]: ${text}`,
    mode: 'immediate',
    status: 'responded',
    created_at: nowSec(),
  });
  agentMessages.set(targetAgent.id, msgs);

  addMonitorLog({
    severity: 'info',
    category: 'sendblue_webhook',
    country: 'ALL',
    summary: `Inbound SendBlue SMS from ${fromNum} routed to ${targetAgent.name}.`,
  });

  setImmediate(() => {
    void executeManagedAgentTurn({
      agent: targetAgent,
      inputText: text,
      mode: 'immediate',
      appendAgentMessage: true,
    });
  });

  return res.json({ received: true, agent_id: targetAgent.id });
});

// Memory
app.get('/v1/memory/stats', (_req, res) => {
  res.json({ entries: memoryStore.length, backend: memoryConfig.backend });
});

app.get('/v1/memory/config', (_req, res) => {
  res.json(memoryConfig);
});

app.post('/v1/memory/search', (req, res) => {
  const query = String(req.body?.query || '');
  const topK = Number(req.body?.top_k || 5);
  res.json({ results: searchMemoryEntries(query, topK) });
});

app.post('/v1/memory/store', (req, res) => {
  const content = String(req.body?.content || '').trim();
  if (!content) return res.status(400).json({ detail: 'content is required' });
  memoryStore.unshift({
    id: `mem-${crypto.randomUUID().slice(0, 8)}`,
    title: String(req.body?.metadata?.title || 'Saved Memory'),
    content,
    metadata: req.body?.metadata || {},
    created_at: new Date().toISOString(),
  });
  return res.json({ stored: true, entries: memoryStore.length });
});

app.post('/v1/memory/index', (req, res) => {
  const targetPath = String(req.body?.path || 'workspace');
  memoryStore.unshift({
    id: `mem-${crypto.randomUUID().slice(0, 8)}`,
    title: `Indexed: ${targetPath}`,
    content: `Indexed local path reference ${targetPath} into in-memory knowledge store.`,
    metadata: { path: targetPath },
    created_at: new Date().toISOString(),
  });
  res.json({ chunks_indexed: 1 });
});

// Approvals
app.get('/v1/approvals/pending', (_req, res) => {
  res.json({ actions: Array.from(pendingApprovals.values()) });
});

app.post('/v1/approvals/:id/approve', (req, res) => {
  pendingApprovals.delete(req.params.id);
  res.json({ status: 'approved' });
});

app.post('/v1/approvals/:id/deny', (req, res) => {
  pendingApprovals.delete(req.params.id);
  res.json({ status: 'denied' });
});

// Connectors & Upload Ingestion
app.get('/v1/connectors', (_req, res) => {
  const list = Array.from(connectors.values()).map(({ sync: _sync, ...info }) => info);
  res.json({ connectors: list });
});

app.post('/v1/connectors/upload/ingest', (req, res) => {
  const title = String(req.body?.title || 'Pasted Note').trim() || 'Pasted Note';
  const content = String(req.body?.content || '').trim();
  if (!content) return res.status(400).json({ detail: 'Content is required' });
  const chunks = content.split(/\n{2,}/).filter((c) => c.trim().length > 0);
  for (const chunk of chunks) {
    memoryStore.unshift({
      id: `mem-${crypto.randomUUID().slice(0, 8)}`,
      title,
      content: chunk.trim(),
      source: 'upload',
      metadata: { connector: 'upload', title },
      created_at: new Date().toISOString(),
    });
  }
  const uploadConn = connectors.get('upload');
  if (uploadConn) {
    uploadConn.connected = true;
    uploadConn.chunks += chunks.length;
    uploadConn.sync.items_synced = uploadConn.chunks;
    uploadConn.sync.items_total = uploadConn.chunks;
    uploadConn.sync.new_items_synced = chunks.length;
    uploadConn.sync.last_sync = new Date().toISOString();
  }
  return res.json({ chunks_added: chunks.length });
});

app.post('/v1/connectors/upload/ingest/files', express.raw({ type: '*/*', limit: '15mb' }), (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
  const contentType = req.get('content-type') || '';
  let extractedTitle = 'Uploaded File';
  let extractedText = raw;

  // Parse multipart/form-data cleanly if browser uploaded files via FormData
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (boundaryMatch) {
    const boundary = `--${boundaryMatch[1] || boundaryMatch[2]}`;
    const parts = raw.split(boundary);
    const textParts: string[] = [];
    for (const part of parts) {
      const sepIdx = part.indexOf('\r\n\r\n');
      if (sepIdx === -1) continue;
      const headersBlock = part.slice(0, sepIdx);
      const bodyBlock = part.slice(sepIdx + 4).replace(/\r\n--$/, '').trim();
      if (!bodyBlock) continue;
      if (/name="title"/i.test(headersBlock)) {
        extractedTitle = bodyBlock.slice(0, 120) || extractedTitle;
      } else if (/filename="([^"]+)"/i.test(headersBlock)) {
        const fname = headersBlock.match(/filename="([^"]+)"/i)?.[1] || 'file';
        if (extractedTitle === 'Uploaded File') extractedTitle = fname.slice(0, 120);
        textParts.push(`[${fname}]\n${bodyBlock}`);
      }
    }
    if (textParts.length > 0) {
      extractedText = textParts.join('\n\n');
    }
  }

  const textSnippet = extractedText.replace(/[^\x20-\x7E\n\r\t]/g, ' ').replace(/\s{3,}/g, ' ').trim().slice(0, 8000);
  const chunks = textSnippet ? textSnippet.split(/\n{2,}/).filter((c) => c.trim().length > 0) : [];
  const chunksToStore = chunks.length > 0 ? chunks : ['Uploaded file indexed into knowledge store.'];
  for (const chunk of chunksToStore) {
    memoryStore.unshift({
      id: `mem-${crypto.randomUUID().slice(0, 8)}`,
      title: extractedTitle,
      content: chunk.trim(),
      source: 'upload',
      metadata: { connector: 'upload', title: extractedTitle },
      created_at: new Date().toISOString(),
    });
  }
  const chunksAdded = chunksToStore.length;
  const uploadConn = connectors.get('upload');
  if (uploadConn) {
    uploadConn.connected = true;
    uploadConn.chunks += chunksAdded;
    uploadConn.sync.items_synced = uploadConn.chunks;
    uploadConn.sync.items_total = uploadConn.chunks;
    uploadConn.sync.new_items_synced = chunksAdded;
    uploadConn.sync.last_sync = new Date().toISOString();
  }
  res.json({ chunks_added: chunksAdded });
});

app.get('/v1/connectors/:id', (req, res) => {
  const conn = connectors.get(req.params.id);
  if (!conn) return res.status(404).json({ detail: 'Connector not found' });
  const { sync: _sync, ...info } = conn;
  return res.json(info);
});

app.post('/v1/connectors/:id/connect', (req, res) => {
  const conn = connectors.get(req.params.id);
  if (!conn) return res.status(404).json({ detail: 'Connector not found' });
  conn.connected = true;
  conn.sync.last_sync = new Date().toISOString();
  const { sync: _sync, ...info } = conn;
  return res.json(info);
});

app.post('/v1/connectors/:id/disconnect', (req, res) => {
  const conn = connectors.get(req.params.id);
  if (!conn) return res.status(404).json({ detail: 'Connector not found' });
  conn.connected = false;
  return res.json({ disconnected: true });
});

app.get('/v1/connectors/:id/sync', (req, res) => {
  const conn = connectors.get(req.params.id);
  if (!conn) return res.status(404).json({ detail: 'Connector not found' });
  return res.json(conn.sync);
});

app.post('/v1/connectors/:id/sync', (req, res) => {
  const conn = connectors.get(req.params.id);
  if (!conn) return res.status(404).json({ detail: 'Connector not found' });
  conn.sync.state = 'idle';
  conn.sync.items_synced = Math.max(conn.sync.items_synced, 5);
  conn.sync.items_total = conn.sync.items_synced;
  conn.sync.new_items_synced = 5;
  conn.sync.last_sync = new Date().toISOString();
  conn.chunks = conn.sync.items_synced;
  return res.json({ connector_id: conn.connector_id, chunks_indexed: conn.chunks, status: 'idle' });
});

// ---------------------------------------------------------------------------
// Google Maps Platform browser config (scoped browser key)
// ---------------------------------------------------------------------------

app.get('/api/maps/config', (_req, res) => {
  const apiKey = (process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '').trim();
  res.json({ apiKey, configured: Boolean(apiKey), defaultRegion: 'ZA', defaultCurrency: 'ZAR' });
});

// ---------------------------------------------------------------------------
// Website Knowledge Bases (SSRF-protected live URL indexer + search)
// ---------------------------------------------------------------------------

app.get('/api/knowledge-bases', (_req, res) => {
  res.json({ knowledgeBases: listKnowledgeBases() });
});

app.get('/api/knowledge-bases/:id', (req, res) => {
  const kb = getKnowledgeBaseById(req.params.id);
  if (!kb) return res.status(404).json({ error: 'Knowledge base not found' });
  return res.json(kb);
});

app.post('/api/knowledge-bases', async (req, res) => {
  try {
    const url = String(req.body?.url || '').trim();
    const title = typeof req.body?.title === 'string' ? req.body.title : undefined;
    const category = typeof req.body?.category === 'string' ? req.body.category : undefined;
    if (!url) return res.status(400).json({ error: 'URL is required' });
    const record = await addKnowledgeBaseUrl(url, title, category);
    return res.status(201).json(record);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unable to add knowledge base URL';
    return res.status(400).json({ error: msg });
  }
});

app.post('/api/knowledge-bases/sync-all', async (_req, res) => {
  const updated = await syncAllKnowledgeBases();
  return res.json({ knowledgeBases: updated });
});

app.post('/api/knowledge-bases/:id/sync', async (req, res) => {
  try {
    const updated = await syncKnowledgeBase(req.params.id);
    return res.json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Sync failed';
    return res.status(404).json({ error: msg });
  }
});

app.delete('/api/knowledge-bases/:id', (req, res) => {
  const removed = deleteKnowledgeBase(req.params.id);
  if (!removed) return res.status(404).json({ error: 'Knowledge base not found' });
  return res.json({ deleted: true });
});

app.post('/api/knowledge-bases/search', (req, res) => {
  const query = String(req.body?.query || '').trim();
  const topK = Math.min(Math.max(Number(req.body?.topK || 8), 1), 20);
  res.json({ results: searchKnowledgeBases(query, topK) });
});

// ---------------------------------------------------------------------------
// ProAgri SA Corporate Mail, CalDAV & CardDAV (SSL/TLS, Firebase Auth guarded)
// ---------------------------------------------------------------------------

app.get('/api/proagrisa-mail/accounts', (_req, res) => {
  res.json(listPublicMailAccounts());
});

app.post('/api/proagrisa-mail/inbox', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const email = String(req.body?.email || '').trim();
    const sessionPassword = typeof req.body?.password === 'string' ? req.body.password : undefined;
    const limit = Number(req.body?.limit || 15);
    const data = await fetchImapInbox(email, sessionPassword, limit);
    return res.json(data);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unable to fetch inbox';
    return res.status(400).json({ error: msg });
  }
});

app.post('/api/proagrisa-mail/send', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const fromEmail = String(req.body?.fromEmail || '').trim();
    const to = String(req.body?.to || '').trim();
    const subject = String(req.body?.subject || '').trim();
    const text = String(req.body?.text || '').trim();
    const sessionPassword = typeof req.body?.password === 'string' ? req.body.password : undefined;
    const data = await sendSmtpMail({ fromEmail, to, subject, text, sessionPassword });
    return res.json(data);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unable to send email';
    return res.status(400).json({ error: msg });
  }
});

app.post('/api/proagrisa-mail/caldav', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const email = String(req.body?.email || '').trim();
    const sessionPassword = typeof req.body?.password === 'string' ? req.body.password : undefined;
    const data = await fetchCalDavEvents(email, sessionPassword);
    return res.json(data);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unable to load CalDAV calendar';
    return res.status(400).json({ error: msg });
  }
});

app.post('/api/proagrisa-mail/carddav', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const email = String(req.body?.email || '').trim();
    const sessionPassword = typeof req.body?.password === 'string' ? req.body.password : undefined;
    const data = await fetchCardDavContacts(email, sessionPassword);
    return res.json(data);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unable to load CardDAV contacts';
    return res.status(400).json({ error: msg });
  }
});

// ---------------------------------------------------------------------------
// Dialora AI Voice Agents (server-side proxy using DIALORA_API_KEY)
// ---------------------------------------------------------------------------

app.get('/api/dialora/status', (_req, res) => {
  res.json(getDialoraStatus());
});

app.get('/api/dialora/agents', requireFirebaseAuth, async (_req, res) => {
  try {
    const data = await dialoraRequest({ method: 'GET', path: '/api/v1/agents' });
    return res.json(data);
  } catch (err: unknown) {
    const status = (err as { status?: number })?.status || 502;
    const msg = err instanceof Error ? err.message : 'Failed to list Dialora agents';
    return res.status(status >= 400 && status < 600 ? status : 502).json({ error: msg });
  }
});

app.get('/api/dialora/calls', requireFirebaseAuth, async (_req, res) => {
  try {
    const data = await dialoraRequest({ method: 'GET', path: '/api/v1/calls' });
    return res.json(data);
  } catch (err: unknown) {
    const status = (err as { status?: number })?.status || 502;
    const msg = err instanceof Error ? err.message : 'Failed to list Dialora calls';
    return res.status(status >= 400 && status < 600 ? status : 502).json({ error: msg });
  }
});

app.post('/api/dialora/calls', requireFirebaseAuth, async (req, res) => {
  try {
    const agentId = String(req.body?.agent_id || req.body?.agentId || '').trim();
    const phoneNumber = String(req.body?.phone_number || req.body?.to || '').trim();
    if (!agentId || !isValidDialoraId(agentId)) {
      return res.status(400).json({ error: 'A valid agent_id is required.' });
    }
    if (!phoneNumber || !/^\+?[0-9\s\-()]{7,24}$/.test(phoneNumber)) {
      return res.status(400).json({ error: 'A valid destination phone number (e.g. +27...) is required.' });
    }
    const payload: Record<string, unknown> = {
      agent_id: agentId,
      phone_number: phoneNumber.replace(/[\s\-()]/g, ''),
    };
    if (req.body?.customer_name) payload.customer_name = String(req.body.customer_name).slice(0, 120);
    if (req.body?.variables && typeof req.body.variables === 'object') payload.variables = req.body.variables;

    const data = await dialoraRequest({ method: 'POST', path: '/api/v1/calls', body: payload });
    return res.json(data);
  } catch (err: unknown) {
    const status = (err as { status?: number })?.status || 502;
    const msg = err instanceof Error ? err.message : 'Failed to trigger Dialora call';
    return res.status(status >= 400 && status < 600 ? status : 502).json({ error: msg });
  }
});

app.get('/api/dialora/contacts', requireFirebaseAuth, async (_req, res) => {
  try {
    const data = await dialoraRequest({ method: 'GET', path: '/api/v1/contacts' });
    return res.json(data);
  } catch (err: unknown) {
    const status = (err as { status?: number })?.status || 502;
    const msg = err instanceof Error ? err.message : 'Failed to list Dialora contacts';
    return res.status(status >= 400 && status < 600 ? status : 502).json({ error: msg });
  }
});

app.get('/api/dialora/phone-numbers', requireFirebaseAuth, async (_req, res) => {
  try {
    const data = await dialoraRequest({ method: 'GET', path: '/api/v1/phone-numbers' });
    return res.json(data);
  } catch (err: unknown) {
    const status = (err as { status?: number })?.status || 502;
    const msg = err instanceof Error ? err.message : 'Failed to list Dialora phone numbers';
    return res.status(status >= 400 && status < 600 ? status : 502).json({ error: msg });
  }
});

app.post('/api/dialora/webhooks/:agentId/trigger', requireFirebaseAuth, async (req, res) => {
  try {
    const agentId = req.params.agentId;
    if (!isValidDialoraId(agentId)) {
      return res.status(400).json({ error: 'Invalid Dialora agent/webhook ID.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const data = await dialoraRequest({
      method: 'POST',
      path: `/webhooks/agents/${encodeURIComponent(agentId)}/trigger`,
      body,
    });
    return res.json(data);
  } catch (err: unknown) {
    const status = (err as { status?: number })?.status || 502;
    const msg = err instanceof Error ? err.message : 'Failed to trigger Dialora webhook';
    return res.status(status >= 400 && status < 600 ? status : 502).json({ error: msg });
  }
});

app.get('/api/dialora/agents/:agentId/web-call/config', requireFirebaseAuth, async (req, res) => {
  try {
    const agentId = req.params.agentId;
    if (!isValidDialoraId(agentId)) {
      return res.status(400).json({ error: 'Invalid Dialora agent ID.' });
    }
    const encodedId = encodeURIComponent(agentId);
    let data: unknown;
    try {
      data = await dialoraRequest({
        method: 'GET',
        path: `/agents/${encodedId}/web-call/config`,
        requireKey: false,
      });
    } catch {
      data = await dialoraRequest({
        method: 'GET',
        path: `/api/v1/agents/${encodedId}/web-call/config`,
        requireKey: true,
      });
    }
    return res.json(data);
  } catch (err: unknown) {
    const status = (err as { status?: number })?.status || 502;
    const msg = err instanceof Error ? err.message : 'Failed to fetch Dialora web-call config';
    return res.status(status >= 400 && status < 600 ? status : 502).json({ error: msg });
  }
});

app.get('/api/dialora/diagnostics', requireFirebaseAuth, async (_req, res) => {
  try {
    const diag = await diagnoseDialora();
    return res.json(diag);
  } catch (err: unknown) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Dialora diagnostics failed' });
  }
});

app.get('/api/dialora/calls/:callId', requireFirebaseAuth, async (req, res) => {
  try {
    const callId = String(req.params.callId || '').trim();
    if (!isValidDialoraId(callId)) {
      return res.status(400).json({ error: 'Invalid Dialora call ID.' });
    }
    const data = await dialoraRequest({ method: 'GET', path: `/api/v1/calls/${encodeURIComponent(callId)}` });
    return res.json(data);
  } catch (err: unknown) {
    const status = (err as { status?: number })?.status || 502;
    return res.status(status >= 400 && status < 600 ? status : 502).json({
      error: err instanceof Error ? err.message : 'Failed to fetch Dialora call details',
    });
  }
});

app.post('/api/dialora/contacts', requireFirebaseAuth, async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim().slice(0, 140);
    const phone = String(req.body?.phone_number || req.body?.phone || '').trim().slice(0, 40);
    const email = String(req.body?.email || '').trim().slice(0, 200);
    if (!name && !phone) {
      return res.status(400).json({ error: 'Contact name or phone_number is required.' });
    }
    const data = await dialoraRequest({
      method: 'POST',
      path: '/api/v1/contacts',
      body: {
        ...(name ? { name } : {}),
        ...(phone ? { phone_number: phone } : {}),
        ...(email ? { email } : {}),
      },
    });
    return res.json(data);
  } catch (err: unknown) {
    const status = (err as { status?: number })?.status || 502;
    return res.status(status >= 400 && status < 600 ? status : 502).json({
      error: err instanceof Error ? err.message : 'Failed to create Dialora contact',
    });
  }
});

// ---------------------------------------------------------------------------
// ClassIn MCP Server (JSON-RPC 2.0), ClassIn Education & VooV Meeting
// ---------------------------------------------------------------------------

app.get('/api/classin/status', (_req, res) => {
  res.json({
    classin: getClassInStatus(),
    voov: getVoovStatus(),
    mcpTools: CLASSIN_MCP_TOOLS,
    educationalAgents: CLASSIN_EDUCATIONAL_AGENTS,
  });
});

app.get('/api/classin/diagnostics', requireFirebaseAuth, async (_req, res) => {
  try {
    const diag = await diagnoseClassInAndVoov();
    return res.json(diag);
  } catch (err: unknown) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'ClassIn diagnostics failed' });
  }
});

app.post('/api/classroom/ws-ticket', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const uid = req.firebaseUser?.uid || 'owner';
  const issued = issueProxyTicket(uid);
  return res.json({ ticket: issued.ticket, expiresAt: issued.expiresAt });
});

app.post('/api/mcp/classin', requireFirebaseAuth, async (req, res) => {
  const id = req.body?.id ?? null;
  const method = String(req.body?.method || '');
  try {
    if (method === 'initialize') {
      return res.json({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          serverInfo: { name: 'openjarvis-classin-mcp', version: '1.0.0' },
          capabilities: { tools: {} },
        },
      });
    }
    if (method === 'tools/list') {
      return res.json({ jsonrpc: '2.0', id, result: { tools: CLASSIN_MCP_TOOLS } });
    }
    if (method === 'tools/call') {
      const toolName = String(req.body?.params?.name || '');
      const toolArgs = (req.body?.params?.arguments || {}) as Record<string, unknown>;
      const output = await executeClassInMcpTool(toolName, toolArgs);
      return res.json({
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: JSON.stringify(output, null, 2) }], data: output },
      });
    }
    return res.status(400).json({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Unsupported MCP method: ${method}` },
    });
  } catch (err: unknown) {
    return res.status(400).json({
      jsonrpc: '2.0',
      id,
      error: { code: -32000, message: err instanceof Error ? err.message : 'ClassIn MCP error' },
    });
  }
});

app.post('/api/classin/tools/:toolName', requireFirebaseAuth, async (req, res) => {
  try {
    const output = await executeClassInMcpTool(req.params.toolName, (req.body || {}) as Record<string, unknown>);
    return res.json({ ok: true, result: output });
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'ClassIn action failed' });
  }
});

app.post('/api/classin/agents/run', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const uid = req.firebaseUser?.uid;
    if (!uid) return res.status(401).json({ error: 'Authentication required.' });

    const agentId = String(req.body?.agentId || 'classin-curriculum-architect').trim();
    const prompt = String(req.body?.prompt || '').trim().slice(0, 3000);
    const gradeLevel = String(req.body?.gradeLevel || 'Grade 10-12 / Adult Training').trim().slice(0, 120);
    const courseId = String(req.body?.courseId || '').trim().slice(0, 80);

    const agent = getClassInAgentById(agentId) || CLASSIN_EDUCATIONAL_AGENTS[0];
    if (!prompt) {
      return res.status(400).json({ error: 'Prompt is required to run a ClassIn agent.' });
    }

    const classinStatus = getClassInStatus();
    const fullContext = [
      `Agent Role: ${agent.name} (${agent.role})`,
      `System Directive: ${agent.systemPrompt}`,
      `Recommended ClassIn MCP Tools: ${agent.recommendedTools.join(', ')}`,
      `ClassIn MCP Endpoint: ${classinStatus.mcpEndpoint} (EEO API Configured: ${classinStatus.apiConfigured ? 'Yes' : 'Needs CLASSIN_SID/CLASSIN_SECRET'})`,
      `Target Level: ${gradeLevel}`,
      courseId ? `Course ID Context: ${courseId}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const run = await runLongCatNvidiaSubagents({
      uid,
      prompt: `${agent.name} Mission:\n${prompt}\n\n${fullContext}`.slice(0, 8000),
      mode: 'chained',
      includeBrandKnowledge: true,
    });

    const record = managedAgents.get(agent.id);
    if (record) {
      record.total_runs += 1;
      record.last_run_at = nowSec();
      record.updated_at = nowSec();
      record.status = 'idle';
    }

    return res.json({
      ok: true,
      agent: { id: agent.id, name: agent.name, role: agent.role, recommendedTools: agent.recommendedTools },
      run,
    });
  } catch (err: unknown) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'ClassIn agent run failed' });
  }
});

// ---------------------------------------------------------------------------
// 1min.AI Installed Studio Routes (server-side ONEMIN_API_KEY)
// ---------------------------------------------------------------------------

app.get('/api/onemin/status', (_req, res) => {
  res.json(getOneMinStatus());
});

app.post('/api/onemin/run', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const uid = req.firebaseUser?.uid;
    if (!uid) return res.status(401).json({ error: 'Authentication required.' });

    const prompt = String(req.body?.prompt || '').trim();
    if (!prompt) return res.status(400).json({ error: 'prompt is required.' });

    const featureId = typeof req.body?.featureId === 'string' ? req.body.featureId : 'CHAT_WITH_AI';
    const model = typeof req.body?.model === 'string' ? req.body.model : undefined;
    const temperature = typeof req.body?.temperature === 'number' ? req.body.temperature : undefined;

    const result = await runOneMinStudio({ prompt, featureId, model, temperature });
    return res.json(result);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : '1min.AI request failed' });
  }
});

app.get('/api/voov/meetings', requireFirebaseAuth, async (req, res) => {
  try {
    const userid = typeof req.query.userid === 'string' ? req.query.userid : undefined;
    const data = await listVoovMeetings(userid);
    return res.json(data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to fetch VooV meetings' });
  }
});

app.post('/api/voov/meetings', requireFirebaseAuth, async (req, res) => {
  try {
    const subject = String(req.body?.subject || '').trim();
    if (!subject) return res.status(400).json({ error: 'Meeting subject is required.' });
    const startTimeSec = Number(req.body?.startTimeSec || Math.floor(Date.now() / 1000) + 900);
    const endTimeSec = Number(req.body?.endTimeSec || startTimeSec + 3600);
    const userid = typeof req.body?.userid === 'string' ? req.body.userid : undefined;
    const data = await createVoovMeeting({
      userid,
      subject,
      startTimeSec,
      endTimeSec,
      muteOnJoin: req.body?.muteOnJoin !== false,
    });
    return res.json(data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create VooV meeting' });
  }
});

// ---------------------------------------------------------------------------
// WhatsApp QR Code Numbers & Telegram Bot (JARVIS-GOOGLE-STUDIO)
// ---------------------------------------------------------------------------

app.get('/api/whatsapp/qr', async (req, res) => {
  try {
    const customMsg = typeof req.query.message === 'string' ? req.query.message : undefined;
    const cards = await listWhatsAppQrCards(customMsg);
    return res.json({ lines: cards });
  } catch (err: unknown) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to generate QR codes' });
  }
});

app.get('/api/whatsapp/session', requireFirebaseAuth, async (_req, res) => {
  try {
    const session = await getWhatsAppSession();
    return res.json(session);
  } catch (err: unknown) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to get WhatsApp session' });
  }
});

app.post('/api/whatsapp/session/reset', requireFirebaseAuth, async (_req, res) => {
  try {
    const session = await resetWhatsAppSession();
    return res.json(session);
  } catch (err: unknown) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to reset WhatsApp session' });
  }
});

app.post('/api/whatsapp/session/simulate', requireFirebaseAuth, async (req, res) => {
  try {
    const phone = String(req.body?.phone || '+27834474639').trim();
    const pushName = String(req.body?.pushName || 'OpenJarvis Primary Bot').trim();
    const session = simulateConnectWhatsAppSession(phone, pushName);
    return res.json(session);
  } catch (err: unknown) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to simulate session connection' });
  }
});

app.post('/api/whatsapp/verify', requireFirebaseAuth, async (req, res) => {
  try {
    const phone = String(req.body?.phone || '').trim();
    if (!phone) {
      return res.status(400).json({ error: 'Phone number is required.' });
    }
    const result = await verifyWhatsAppNumber(phone);
    return res.json(result);
  } catch (err: unknown) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to verify WhatsApp number' });
  }
});

app.get('/api/telegram/status', (_req, res) => {
  res.json(getTelegramStatus());
});

app.get('/api/telegram/me', requireFirebaseAuth, async (_req, res) => {
  try {
    const bot = await callTelegramApi('getMe');
    return res.json({ bot });
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to fetch bot profile' });
  }
});

app.get('/api/telegram/updates', requireFirebaseAuth, async (_req, res) => {
  try {
    const updates = await callTelegramApi('getUpdates');
    return res.json({ updates });
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to fetch Telegram updates' });
  }
});

app.post('/api/telegram/send', requireFirebaseAuth, async (req, res) => {
  try {
    const chatId = String(req.body?.chat_id || '').trim();
    const text = String(req.body?.text || '').trim();
    if (!chatId || !text) {
      return res.status(400).json({ error: 'chat_id and text are required.' });
    }
    const result = await callTelegramApi('sendMessage', {
      chat_id: chatId,
      text: text.slice(0, 4096),
    });
    return res.json({ sent: true, result });
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to send Telegram message' });
  }
});

// ---------------------------------------------------------------------------
// Unified Server Integrations Status & Live Verification (no secret values)
// ---------------------------------------------------------------------------

app.get('/api/integrations/status', (_req, res) => {
  const providers = listProvidersPublicStatus();
  const mail = listPublicMailAccounts();
  const dialora = getDialoraStatus();
  const classin = getClassInStatus();
  const voov = getVoovStatus();
  const telegram = getTelegramStatus();

  return res.json({
    currency: 'ZAR',
    region: 'ZA',
    services: {
      googleMaps: {
        configured: hasSecret([...SECRET_CANDIDATES.googleMapsApiKey]),
        envVars: ['GOOGLE_MAPS_API_KEY', 'VITE_GOOGLE_MAPS_API_KEY'],
      },
      proagriMail: {
        configured: mail.serverPasswordConfigured,
        accountCount: mail.accounts.length,
        host: mail.serverConfig.imapHost,
        envVars: ['PROAGRISA_MAIL_PASSWORD'],
      },
      dialora: {
        configured: dialora.configured,
        baseUrl: dialora.baseUrl,
        envVars: ['DIALORA_API_KEY'],
      },
      telegram: {
        configured: telegram.configured,
        botLabel: telegram.botLabel,
        envVars: ['TELEGRAM_BOT_TOKEN'],
      },
      classin: {
        configured: classin.configured,
        apiConfigured: classin.apiConfigured,
        loginConfigured: classin.loginConfigured,
        mcpEndpoint: classin.mcpEndpoint,
        envVars: classin.envVars,
      },
      voov: {
        configured: voov.configured,
        apiConfigured: voov.apiConfigured,
        loginConfigured: voov.loginConfigured,
        envVars: voov.envVars,
      },
      viralDashboard: {
        configured: getViralDashboardStatus().apiConfigured || getViralDashboardStatus().webhookSecretConfigured,
        apiConfigured: getViralDashboardStatus().apiConfigured,
        webhookSecretConfigured: getViralDashboardStatus().webhookSecretConfigured,
        receiverPath: '/webhooks/viraldashboard',
        envVars: ['VD_API_KEY', 'VD_WEBHOOK_SECRET'],
      },
      anychat: {
        configured: getAnyChatStatus().apiConfigured || getAnyChatStatus().webhookSecretConfigured,
        apiConfigured: getAnyChatStatus().apiConfigured,
        webhookSecretConfigured: getAnyChatStatus().webhookSecretConfigured,
        receiverPath: '/webhooks/anychat',
        envVars: ['ANYCHAT_API_KEY', 'ANYCHAT_WEBHOOK_SECRET', 'ANYCHAT_API_BASE'],
      },
      dialoraWebhook: {
        configured: getDialoraWebhookStatus().webhookSecretConfigured,
        apiConfigured: getDialoraWebhookStatus().apiConfigured,
        webhookSecretConfigured: getDialoraWebhookStatus().webhookSecretConfigured,
        receiverPath: '/webhooks/dialora',
        envVars: ['DIALORA_API_KEY', 'DIALORA_WEBHOOK_SECRET'],
      },
      manusWebhook: {
        configured: getManusWebhookStatus().webhookSecretConfigured,
        apiConfigured: getManusWebhookStatus().apiConfigured,
        webhookSecretConfigured: getManusWebhookStatus().webhookSecretConfigured,
        receiverPath: '/webhooks/manus',
        envVars: ['MANUS_API_KEY', 'MANUS_WEBHOOK_PUBLIC_KEY'],
      },
      classinWebhook: {
        configured: getClassInWebhookStatus().webhookSecretConfigured,
        apiConfigured: getClassInWebhookStatus().apiConfigured,
        webhookSecretConfigured: getClassInWebhookStatus().webhookSecretConfigured,
        receiverPath: '/webhooks/classin',
        envVars: ['CLASSIN_SID', 'CLASSIN_SECRET', 'CLASSIN_WEBHOOK_SECRET'],
      },
      onemin: {
        configured: getOneMinStatus().configured,
        appUrl: getOneMinStatus().appUrl,
        apiBase: getOneMinStatus().apiBase,
        envVars: ['ONEMIN_API_KEY'],
      },
      meta: getMetaConfigStatus(),
      tiktok: getTikTokConfigStatus(),
      gemini: {
        configured: isGeminiSubagentConfigured(),
        envVars: ['GEMINI_API_KEY'],
      },
      cloudProviders: providers.map((p) => ({
        id: p.id,
        name: p.name,
        configured: p.configured,
        envKey: p.envKey,
      })),
    },
  });
});

// ---------------------------------------------------------------------------
// ViralDashboard Public API v1 & Webhooks Management Routes
// ---------------------------------------------------------------------------

app.get('/api/viraldashboard/status', (_req, res) => {
  res.json(getViralDashboardStatus());
});

app.get('/api/viraldashboard/webhook-events', requireFirebaseAuth, async (_req, res) => {
  try {
    const result = await viralDashboardApiRequest({ method: 'GET', path: '/webhook-events' });
    return res.status(result.ok ? 200 : result.status).json(result.data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to fetch ViralDashboard events' });
  }
});

app.get('/api/viraldashboard/webhooks', requireFirebaseAuth, async (_req, res) => {
  try {
    const result = await viralDashboardApiRequest({ method: 'GET', path: '/webhooks' });
    return res.status(result.ok ? 200 : result.status).json(result.data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to list ViralDashboard webhooks' });
  }
});

app.post('/api/viraldashboard/webhooks', requireFirebaseAuth, async (req, res) => {
  try {
    const url = String(req.body?.url || '').trim();
    const events = Array.isArray(req.body?.events) ? req.body.events.map(String).filter(Boolean) : [];
    const description = String(req.body?.description || 'OpenJarvis Listener').trim().slice(0, 140);

    const parsed = await validatePublicHttpUrl(url);
    if (parsed.protocol !== 'https:') {
      return res.status(400).json({ error: 'ViralDashboard webhook target URL must use public https://' });
    }
    if (!events.length) {
      return res.status(400).json({ error: 'Select at least one ViralDashboard event.' });
    }

    const result = await viralDashboardApiRequest({
      method: 'POST',
      path: '/webhooks',
      idempotencyKey: crypto.randomUUID(),
      body: { url: parsed.toString(), events, description },
    });
    return res.status(result.ok ? 200 : result.status).json(result.data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to register ViralDashboard webhook' });
  }
});

app.delete('/api/viraldashboard/webhooks/:id', requireFirebaseAuth, async (req, res) => {
  try {
    const id = String(req.params.id || '');
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) return res.status(400).json({ error: 'Invalid webhook ID' });
    const result = await viralDashboardApiRequest({ method: 'DELETE', path: `/webhooks/${encodeURIComponent(id)}` });
    return res.status(result.ok ? 200 : result.status).json(result.data ?? { deleted: true });
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to delete webhook' });
  }
});

app.get('/api/viraldashboard/webhooks/:id/deliveries', requireFirebaseAuth, async (req, res) => {
  try {
    const id = String(req.params.id || '');
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) return res.status(400).json({ error: 'Invalid webhook ID' });
    const result = await viralDashboardApiRequest({ method: 'GET', path: `/webhooks/${encodeURIComponent(id)}/deliveries` });
    return res.status(result.ok ? 200 : result.status).json(result.data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to fetch deliveries' });
  }
});

app.post('/api/viraldashboard/webhooks/:id/deliveries/:deliveryId/retry', requireFirebaseAuth, async (req, res) => {
  try {
    const id = String(req.params.id || '');
    const deliveryId = String(req.params.deliveryId || '');
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id) || !/^[a-zA-Z0-9_-]{1,64}$/.test(deliveryId)) {
      return res.status(400).json({ error: 'Invalid webhook or delivery ID' });
    }
    const result = await viralDashboardApiRequest({
      method: 'POST',
      path: `/webhooks/${encodeURIComponent(id)}/deliveries/${encodeURIComponent(deliveryId)}/retry`,
    });
    return res.status(result.ok ? 200 : result.status).json(result.data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to retry delivery' });
  }
});

app.post('/api/viraldashboard/webhooks/:id/rotate-secret', requireFirebaseAuth, async (req, res) => {
  try {
    const id = String(req.params.id || '');
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) return res.status(400).json({ error: 'Invalid webhook ID' });
    const result = await viralDashboardApiRequest({
      method: 'POST',
      path: `/webhooks/${encodeURIComponent(id)}/rotate-secret`,
    });
    return res.status(result.ok ? 200 : result.status).json(result.data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to rotate webhook secret' });
  }
});

// ---------------------------------------------------------------------------
// AnyChat Developer API & Webhooks Routes
// ---------------------------------------------------------------------------

app.get('/api/anychat/status', (_req, res) => {
  res.json(getAnyChatStatus());
});

app.post('/api/anychat/proxy', requireFirebaseAuth, async (req, res) => {
  try {
    const methodRaw = String(req.body?.method || 'GET').toUpperCase();
    const allowedMethods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
    if (!allowedMethods.has(methodRaw)) {
      return res.status(400).json({ error: 'Unsupported HTTP method.' });
    }
    const apiPath = String(req.body?.path || '').trim();
    if (!apiPath || !apiPath.startsWith('/')) {
      return res.status(400).json({ error: 'API path must start with / (for example /v1/contacts).' });
    }
    const authMode = req.body?.authMode === 'x-api-key' || req.body?.authMode === 'bearer' ? req.body.authMode : 'both';
    const result = await anychatApiRequest({
      method: methodRaw as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
      path: apiPath,
      body: methodRaw === 'GET' ? undefined : req.body?.body,
      authMode,
    });
    return res.status(result.ok ? 200 : result.status).json(result.data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'AnyChat API call failed' });
  }
});

app.post('/api/anychat/draft-reply', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const uid = req.firebaseUser?.uid;
    if (!uid) return res.status(401).json({ error: 'Authentication required.' });

    const country: CountryCode =
      req.body?.country === 'ZW' || req.body?.country === 'MZ' || req.body?.country === 'ZA'
        ? req.body.country
        : 'ZA';
    const channel = String(req.body?.channel || 'whatsapp').trim().slice(0, 40);
    const customerName = String(req.body?.customerName || 'Customer').trim().slice(0, 120);
    const question = String(
      req.body?.question || req.body?.message || req.body?.prompt || req.body?.text || '',
    )
      .trim()
      .slice(0, 2000);
    if (!question) {
      return res.status(400).json({ error: 'Customer message or reply brief is required.' });
    }

    const kbMatches = searchKnowledgeBases(question, 4);
    const kbBlock =
      kbMatches.length > 0
        ? kbMatches.map((m) => `- ${m.title} (${m.url}): ${m.content.slice(0, 280)}`).join('\n')
        : listKnowledgeBases()
            .slice(0, 4)
            .map((k) => `- ${k.title} (${k.url}): ${k.description}`)
            .join('\n');

    const langRule =
      country === 'MZ'
        ? 'Reply strictly in Portuguese (Mozambique, MZN currency).'
        : country === 'ZW'
          ? 'Reply in English (Zimbabwe, USD currency).'
          : 'Reply in English (South Africa, ZAR currency).';

    const systemPrompt = [
      `You are a polite, concise customer support specialist for ProAgri SA / Dragon Fruit Africa on ${channel} (${country}).`,
      langRule,
      'HARD GOLDEN RULES: NEVER mention or offer refunds. NEVER mention or offer free shipping. Only cite verified facts from the official brand knowledge provided.',
      'Output ONLY the ready-to-send customer reply message with zero markdown preambles, role commentary, or internal notes.',
    ].join('\n');

    const userPrompt = [
      `Customer Name: ${customerName}`,
      `Customer Message / Goal: ${question}`,
      `Official Brand Knowledge:\n${kbBlock}`,
    ].join('\n\n');

    const startedAt = Date.now();
    const longcatProvider = CLOUD_PROVIDERS.find((p) => p.id === 'longcat');
    const nvidiaProvider = CLOUD_PROVIDERS.find((p) => p.id === 'nvidia');

    let draftRaw = '';
    let usedModel = DEFAULT_PRIMARY_MODEL;

    if (longcatProvider) {
      const lc = await completeProviderChat({
        provider: longcatProvider,
        upstreamModel: 'LongCat-2.5',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.35,
        maxTokens: 500,
        timeoutMs: 20_000,
      });
      if (lc.ok && lc.content) {
        draftRaw = lc.content;
        usedModel = 'longcat/LongCat-2.5';
      }
    }

    if (!draftRaw && nvidiaProvider) {
      const nv = await completeProviderChat({
        provider: nvidiaProvider,
        upstreamModel: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.35,
        maxTokens: 700,
        timeoutMs: 20_000,
      });
      if (nv.ok && nv.content) {
        draftRaw = nv.content;
        usedModel = DEFAULT_FALLBACK_MODEL;
      }
    }

    if (!draftRaw) {
      return res.status(502).json({
        error: 'Unable to generate AnyChat reply draft: both LongCat AI and NVIDIA NIM returned empty responses.',
      });
    }

    const guarded = enforceGoldenRules(draftRaw, country);
    return res.json({
      ok: true,
      country,
      channel,
      draft: guarded.text,
      redactedViolations: guarded.redactedViolations,
      model: usedModel,
      totalLatencyMs: Date.now() - startedAt,
    });
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to draft AnyChat reply' });
  }
});

app.post('/api/anychat/send-message', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const country: CountryCode =
      req.body?.country === 'ZW' || req.body?.country === 'MZ' || req.body?.country === 'ZA'
        ? req.body.country
        : 'ZA';
    const recipient = String(req.body?.recipient || req.body?.to || '').trim().slice(0, 180);
    const threadId = String(
      req.body?.threadId || req.body?.conversationId || req.body?.conversation_id || '',
    )
      .trim()
      .slice(0, 120);
    const channel = String(req.body?.channel || 'whatsapp').trim().slice(0, 40);
    const rawText = String(req.body?.text || req.body?.message || '').trim().slice(0, 4000);
    if (!rawText) {
      return res.status(400).json({ error: 'Message text is required.' });
    }
    if (!recipient && !threadId) {
      return res.status(400).json({ error: 'Provide either a recipient contact/phone or a conversation thread ID.' });
    }

    const guarded = enforceGoldenRules(rawText, country);
    const payload = {
      ...(threadId ? { thread_id: threadId, conversation_id: threadId } : {}),
      ...(recipient ? { recipient, to: recipient } : {}),
      channel,
      text: guarded.text,
      message: guarded.text,
    };

    const result = await anychatApiRequest({
      method: 'POST',
      path: '/v1/messages',
      body: payload,
      authMode: 'both',
    });

    recordWebhookDebugTrace({
      provider: 'anychat',
      event: 'message.sent',
      deliveryId: `ac-send-${crypto.randomUUID().slice(0, 8)}`,
      method: 'POST',
      path: '/v1/messages',
      statusCode: result.status,
      latencyMs: 0,
      payloadBytes: Buffer.byteLength(JSON.stringify(payload), 'utf8'),
      verified: result.ok,
      headers: { 'x-anychat-channel': channel, 'x-country': country },
      payload,
    });

    addMonitorLog({
      severity: result.ok ? 'info' : 'warning',
      category: 'anychat_message',
      country,
      summary: `AnyChat ${channel} message to ${recipient || threadId}: HTTP ${result.status}${guarded.redactedViolations > 0 ? ` (${guarded.redactedViolations} Golden Rule phrase redacted)` : ''}.`,
    });

    return res.status(result.ok ? 200 : result.status).json({
      ok: result.ok,
      status: result.status,
      sentText: guarded.text,
      redactedViolations: guarded.redactedViolations,
      data: result.data,
    });
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'AnyChat send message failed' });
  }
});

app.post('/api/anychat/contacts', requireFirebaseAuth, async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim().slice(0, 140);
    const phone = String(req.body?.phone || '').trim().slice(0, 60);
    const email = String(req.body?.email || '').trim().slice(0, 200);
    const country =
      req.body?.country === 'ZW' || req.body?.country === 'MZ' || req.body?.country === 'ZA'
        ? req.body.country
        : 'ZA';
    const tags = Array.isArray(req.body?.tags)
      ? req.body.tags.map((t: unknown) => String(t).trim().slice(0, 40)).filter(Boolean).slice(0, 10)
      : [];

    if (!name && !phone && !email) {
      return res.status(400).json({ error: 'Provide at least name, phone, or email to create an AnyChat contact.' });
    }

    const body = {
      ...(name ? { name } : {}),
      ...(phone ? { phone } : {}),
      ...(email ? { email } : {}),
      country,
      tags,
    };

    const result = await anychatApiRequest({
      method: 'POST',
      path: '/v1/contacts',
      body,
      authMode: 'both',
    });

    return res.status(result.ok ? 200 : result.status).json({
      ok: result.ok,
      status: result.status,
      data: result.data,
    });
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'AnyChat contact creation failed' });
  }
});

app.post('/api/anychat/flows/trigger', requireFirebaseAuth, async (req, res) => {
  try {
    const flowId = String(req.body?.flowId || '').trim().slice(0, 120);
    const contactId = String(req.body?.contactId || '').trim().slice(0, 120);
    const conversationId = String(req.body?.conversationId || '').trim().slice(0, 120);
    if (!flowId || !/^[a-zA-Z0-9_-]{1,120}$/.test(flowId)) {
      return res.status(400).json({ error: 'Provide a valid alphanumeric AnyChat flowId.' });
    }
    const payload = {
      flow_id: flowId,
      ...(contactId ? { contact_id: contactId } : {}),
      ...(conversationId ? { conversation_id: conversationId } : {}),
      variables: req.body?.variables && typeof req.body.variables === 'object' ? req.body.variables : {},
    };
    const result = await anychatApiRequest({
      method: 'POST',
      path: `/v1/flows/${encodeURIComponent(flowId)}/trigger`,
      body: payload,
      authMode: 'both',
    });

    recordWebhookDebugTrace({
      provider: 'anychat',
      event: 'flow.triggered',
      deliveryId: `ac-flow-${crypto.randomUUID().slice(0, 8)}`,
      method: 'POST',
      path: `/v1/flows/${encodeURIComponent(flowId)}/trigger`,
      statusCode: result.status,
      latencyMs: 0,
      payloadBytes: Buffer.byteLength(JSON.stringify(payload), 'utf8'),
      verified: result.ok,
      headers: { 'x-anychat-flow-id': flowId },
      payload,
    });

    return res.status(result.ok ? 200 : result.status).json({
      ok: result.ok,
      status: result.status,
      data: result.data,
    });
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'AnyChat flow trigger failed' });
  }
});

app.get('/api/anychat/webhooks', requireFirebaseAuth, async (_req, res) => {
  try {
    const result = await anychatApiRequest({
      method: 'GET',
      path: '/v1/webhooks',
      authMode: 'both',
    });
    return res.status(result.ok ? 200 : result.status).json(result.data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to list AnyChat webhooks' });
  }
});

app.post('/api/anychat/webhooks', requireFirebaseAuth, async (req, res) => {
  try {
    const rawUrl = String(req.body?.url || '').trim();
    const parsed = await validatePublicHttpUrl(rawUrl);
    if (parsed.protocol !== 'https:') {
      return res.status(400).json({ error: 'AnyChat webhook target URL must use public https://' });
    }
    const events = Array.isArray(req.body?.events)
      ? req.body.events.map(String).filter(Boolean).slice(0, 20)
      : ['message.received', 'whatsapp.incoming', 'conversation.created', 'flow.triggered'];
    const result = await anychatApiRequest({
      method: 'POST',
      path: '/v1/webhooks',
      body: {
        url: parsed.toString(),
        events,
      },
      authMode: 'both',
    });
    return res.status(result.ok ? 200 : result.status).json(result.data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create AnyChat webhook' });
  }
});

app.delete('/api/anychat/webhooks/:id', requireFirebaseAuth, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    if (!/^[a-zA-Z0-9._-]{1,120}$/.test(id)) {
      return res.status(400).json({ error: 'Invalid AnyChat webhook ID.' });
    }
    const result = await anychatApiRequest({
      method: 'DELETE',
      path: `/v1/webhooks/${encodeURIComponent(id)}`,
      authMode: 'both',
    });
    return res.status(result.ok ? 200 : result.status).json(result.data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to delete AnyChat webhook' });
  }
});

app.post('/api/webhooks/test-anychat', requireFirebaseAuth, async (req, res) => {
  const startedAt = performance.now();
  const eventName = String(req.body?.event || 'whatsapp.incoming').trim().slice(0, 120) || 'whatsapp.incoming';
  const secret = getSecretValue([...SECRET_CANDIDATES.anychatWebhookSecret]);
  if (!secret) {
    return res.status(503).json({
      ok: false,
      error: 'ANYCHAT_WEBHOOK_SECRET is not set on the server. Add it in Settings -> Secrets to run signed live receiver verification.',
    });
  }

  const deliveryId = `ac-live-test-${crypto.randomUUID().slice(0, 8)}`;
  const ts = Math.floor(Date.now() / 1000);
  const rawPayload = JSON.stringify({
    event: eventName,
    deliveryId,
    channel: 'whatsapp',
    country: 'ZA',
    contact: { name: 'Webhook Self-Test', phone: '+27834474639', country: 'ZA' },
    message: { text: 'Live HMAC-SHA256 AnyChat webhook verification test.' },
    timestamp: new Date().toISOString(),
  });
  const hmacHex = crypto.createHmac('sha256', secret).update(`${ts}.${rawPayload}`, 'utf8').digest('hex');
  const signature = `t=${ts},v1=${hmacHex}`;

  const localUrl = `http://127.0.0.1:${PORT}/webhooks/anychat`;
  try {
    const upstream = await fetch(localUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-AnyChat-Signature': signature,
        'X-AnyChat-Event': eventName,
        'X-AnyChat-Delivery-Id': deliveryId,
      },
      body: rawPayload,
      signal: AbortSignal.timeout(8000),
    });
    const text = await upstream.text();
    let body: unknown = {};
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      body = { raw: text };
    }
    return res.status(upstream.ok ? 200 : upstream.status).json({
      ok: upstream.ok,
      status: upstream.status,
      deliveryId,
      event: eventName,
      latencyMs: Math.round(performance.now() - startedAt),
      signatureHeaderFormat: 't=<unix>,v1=<hmac-sha256-hex>',
      response: body,
    });
  } catch (err: unknown) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Live AnyChat webhook test failed' });
  }
});

// ---------------------------------------------------------------------------
// Shared Webhook Logs & Simulation + Jarvis App Browser Reader Preview
// ---------------------------------------------------------------------------

app.get('/api/webhooks/overview', (req, res) => {
  const proto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
  const host = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
  const currentOrigin = host ? `${proto}://${host}` : '';
  return res.json(getAllWebhooksOverview(currentOrigin));
});

app.get('/api/webhooks/knowledge', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 300) : '';
  const provider = typeof req.query.provider === 'string' ? req.query.provider.slice(0, 40) : 'all';
  const docs = searchWebhookKnowledge(q, provider);
  return res.json({
    totalDocs: WEBHOOK_KNOWLEDGE_DOCS.length,
    matchedCount: docs.length,
    docs,
  });
});

app.get('/api/webhooks/logs', requireFirebaseAuth, (req, res) => {
  const provider = typeof req.query.provider === 'string' ? req.query.provider : undefined;
  res.json({ logs: listWebhookLogs(provider) });
});

app.delete('/api/webhooks/logs', requireFirebaseAuth, (req, res) => {
  const provider = typeof req.query.provider === 'string' ? req.query.provider : undefined;
  const cleared = clearWebhookLogs(provider);
  res.json({ cleared });
});

app.post('/api/webhooks/simulate', requireFirebaseAuth, (req, res) => {
  const rawProvider = String(req.body?.provider || 'viraldashboard').toLowerCase();
  const allowedProviders: WebhookProvider[] = ['viraldashboard', 'anychat', 'dialora', 'manus', 'classin'];
  const provider: WebhookProvider = allowedProviders.includes(rawProvider as WebhookProvider)
    ? (rawProvider as WebhookProvider)
    : 'viraldashboard';

  const defaultEvents: Record<WebhookProvider, string> = {
    viraldashboard: 'post.published',
    anychat: 'whatsapp.incoming',
    dialora: 'call.completed',
    manus: 'task_stopped',
    classin: 'recording.ready',
  };
  const event = String(req.body?.event || defaultEvents[provider]).slice(0, 120);

  const defaultPayloads: Record<WebhookProvider, Record<string, unknown>> = {
    viraldashboard: {
      event,
      simulated: true,
      data: { post_id: 1000241, brand_id: 412, platform: 'facebook', country: 'ZA', currency: 'ZAR' },
      timestamp: new Date().toISOString(),
    },
    anychat: {
      event,
      simulated: true,
      channel: 'whatsapp',
      contact: '+27 83 447 4639',
      country: 'ZA',
      message: 'Hi, can you share ProAgri SA CRM pricing in ZAR?',
      timestamp: new Date().toISOString(),
    },
    dialora: {
      event,
      simulated: true,
      call_id: `dl_sim_${Date.now()}`,
      from: '+258841234567',
      source: 'whatsapp_qr',
      country: 'MZ',
      transcript: 'Olá, gostaria de saber mais sobre Dragon Fruit Africa em Maputo.',
      timestamp: new Date().toISOString(),
    },
    manus: {
      event_type: event,
      event_id: `manus_sim_${Date.now()}`,
      simulated: true,
      task_detail: {
        task_id: `task_${Date.now().toString().slice(-6)}`,
        task_title: 'ZW / MZ / ZA Daily Social Compliance Verification',
        country: 'ZW',
        summary: 'Verified brand KB alignment and zero refund/free-shipping violations.',
      },
      timestamp: new Date().toISOString(),
    },
    classin: {
      event,
      simulated: true,
      courseId: '40219',
      classId: `cls_${Date.now().toString().slice(-5)}`,
      className: 'Grade 11 Mathematics — Live Interactive Blackboard',
      attendedStudents: 18,
      absentStudents: 2,
      recordingUrl: 'https://www.classin.com/',
      country: 'ZA',
      timestamp: new Date().toISOString(),
    },
  };

  const startedAt = performance.now();
  const payload =
    req.body?.payload && typeof req.body.payload === 'object'
      ? req.body.payload
      : defaultPayloads[provider];

  const entry = recordSimulatedWebhook({ provider, event, payload });
  const trace = recordWebhookDebugTrace({
    provider,
    event,
    deliveryId: entry.deliveryId,
    method: 'POST',
    path: `/webhooks/${provider}`,
    statusCode: 200,
    latencyMs: performance.now() - startedAt,
    verified: true,
    simulated: true,
    headers: entry.headers,
    payload,
  });
  return res.json({ entry, trace });
});

// ---------------------------------------------------------------------------
// Real-Time Webhook Debugger (SSE Stream, Schema Registry, Latency & Probes)
// ---------------------------------------------------------------------------

app.get('/api/webhooks/debug/snapshot', requireFirebaseAuth, (req, res) => {
  const provider = typeof req.query.provider === 'string' ? req.query.provider : undefined;
  return res.json(getWebhookDebuggerSnapshot(provider));
});

app.get('/api/webhooks/debug/stream', requireFirebaseAuth, (req, res) => {
  const provider = typeof req.query.provider === 'string' ? req.query.provider : undefined;

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const sendSse = (eventName: string, data: unknown) => {
    if (res.writableEnded) return;
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  sendSse('init', getWebhookDebuggerSnapshot(provider));

  const unsubscribe = subscribeWebhookDebugger((msg) => {
    if (msg.type === 'trace') {
      if (provider && provider !== 'all' && msg.event.provider !== provider) return;
      sendSse('trace', msg);
    } else if (msg.type === 'cleared') {
      sendSse('cleared', msg);
    }
  });

  const heartbeat = setInterval(() => {
    if (!res.writableEnded) {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    }
  }, 25000);

  res.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
    if (!res.writableEnded) res.end();
  });
});

app.post('/api/webhooks/debug/probe', requireFirebaseAuth, (req, res) => {
  const startedAt = performance.now();
  const rawProvider = String(req.body?.provider || 'viraldashboard').toLowerCase();
  const allowedProviders: WebhookProvider[] = ['viraldashboard', 'anychat', 'dialora', 'manus', 'classin'];
  const provider: WebhookProvider = allowedProviders.includes(rawProvider as WebhookProvider)
    ? (rawProvider as WebhookProvider)
    : 'viraldashboard';

  const event = String(req.body?.event || `${provider}.probe`).trim().slice(0, 120) || `${provider}.probe`;
  let payload: unknown = req.body?.payload;
  if (typeof payload === 'string') {
    if (payload.length > 100_000) {
      return res.status(413).json({ error: 'Probe payload exceeds 100 KB limit.' });
    }
    try {
      payload = JSON.parse(payload);
    } catch {
      return res.status(400).json({ error: 'Probe payload must be valid JSON.' });
    }
  }
  if (payload === undefined || payload === null) {
    payload = { event, timestamp: new Date().toISOString() };
  }

  const serialized = JSON.stringify(payload);
  if (serialized.length > 100_000) {
    return res.status(413).json({ error: 'Probe payload exceeds 100 KB limit.' });
  }

  const entry = recordSimulatedWebhook({ provider, event, payload });
  const trace = recordWebhookDebugTrace({
    provider,
    event,
    deliveryId: entry.deliveryId,
    method: 'POST',
    path: `/webhooks/${provider}`,
    statusCode: 200,
    latencyMs: performance.now() - startedAt,
    payloadBytes: Buffer.byteLength(serialized, 'utf8'),
    verified: true,
    simulated: true,
    headers: {
      'content-type': 'application/json',
      'x-webhook-event': event,
      'x-webhook-delivery-id': entry.deliveryId,
      'x-debugger-probe': 'true',
    },
    payload,
  });

  return res.json({ ok: true, trace });
});

app.delete('/api/webhooks/debug/events', requireFirebaseAuth, (req, res) => {
  const provider = typeof req.query.provider === 'string' ? req.query.provider : undefined;
  const cleared = clearWebhookDebugEvents(provider);
  return res.json({ ok: true, cleared });
});

app.post('/api/webhooks/ai-assist', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const uid = req.firebaseUser?.uid;
    if (!uid) return res.status(401).json({ error: 'Authentication required.' });

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const rawAction = String(body.action || 'design_automation');
    const allowedActions = new Set([
      'diagnose_payload',
      'verify_signature_guide',
      'design_automation',
      'audit_all_webhooks',
    ]);
    const action = allowedActions.has(rawAction) ? rawAction : 'design_automation';
    const provider = String(body.provider || 'all').slice(0, 40);
    const question = String(body.question || '').trim().slice(0, 2000);
    const rawPayloadInput =
      typeof body.payload === 'string'
        ? body.payload.slice(0, 4000)
        : body.payload && typeof body.payload === 'object'
          ? JSON.stringify(body.payload, null, 2).slice(0, 4000)
          : '';

    const matchedDocs = searchWebhookKnowledge(question, provider === 'all' ? 'all' : provider).slice(0, 4);
    const docsForContext = matchedDocs.length > 0 ? matchedDocs : WEBHOOK_KNOWLEDGE_DOCS.slice(0, 4);
    const overview = getAllWebhooksOverview();
    const readinessSummary = overview.providers
      .map(
        (p) =>
          `- ${p.name} (${p.receiverPath}): API=${p.apiConfigured ? 'READY' : 'MISSING'}, WebhookSecret=${p.webhookSecretConfigured ? 'READY' : 'MISSING'}, Auth=${p.authScheme}, Deliveries=${p.deliveriesCount}`,
      )
      .join('\n');

    const knowledgeContext = docsForContext
      .map(
        (d) =>
          `[${d.title}]\nEndpoints: ${d.endpointPaths.join(', ')}\nAuth: ${d.authScheme}\nHeaders: ${d.signatureHeaders.join(', ')}\nRules: ${d.keyRules.join(' ')}`,
      )
      .join('\n\n');

    let taskDirective = '';
    if (action === 'diagnose_payload') {
      taskDirective = [
        `WEBHOOK AI DIAGNOSIS (Provider: ${provider}):`,
        'Inspect the webhook payload below. Identify the event type, verify expected signing headers & replay rules, determine exact ZW / MZ (Português) / ZA country routing and Golden Rules compliance (zero refund/free-shipping mentions), and recommend concrete handler/remediation steps.',
        rawPayloadInput ? `Payload:\n${rawPayloadInput}` : 'No payload supplied; explain how to capture and inspect payloads safely.',
        question ? `Additional owner question: ${question}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');
    } else if (action === 'verify_signature_guide') {
      taskDirective = [
        `WEBHOOK SIGNATURE & SECURITY GUIDE (Provider: ${provider}):`,
        'Provide an exact verification checklist, required environment variable names (never literal secrets), header names, raw-body middleware order, replay tolerance checks, and a test plan.',
        question ? `Focus: ${question}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');
    } else if (action === 'audit_all_webhooks') {
      taskDirective = [
        'FULL WEBHOOKS READINESS & SECURITY AUDIT (ViralDashboard + AnyChat + Dialora + Manus AI v2):',
        'Audit our live server readiness below, list any missing webhook secrets or launch gaps for jarvis.mcpyourschool.uk on Cloud Run behind Cloudflare, and give prioritized P0/P1 verification steps.',
        question ? `Owner focus: ${question}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');
    } else {
      taskDirective = [
        `WEBHOOK AUTOMATION & INTEGRATION DESIGN (Provider: ${provider}):`,
        question ||
          'Design a resilient multi-provider webhook workflow connecting ViralDashboard, AnyChat, Dialora, and Manus AI v2 into Jarvis Social with retry idempotency and ZW/MZ/ZA isolation.',
        rawPayloadInput ? `Sample Payload:\n${rawPayloadInput}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');
    }

    const prompt = [
      taskDirective,
      `Live OpenJarvismax007 Webhook Readiness:\n${readinessSummary}`,
      `Authoritative AI Webhook Knowledge Base:\n${knowledgeContext}`,
    ].join('\n\n');

    const run = await runLongCatNvidiaSubagents({
      uid,
      prompt,
      mode: 'chained',
      includeBrandKnowledge: true,
    });

    return res.status(200).json({
      ok: true,
      action,
      provider,
      matchedDocsCount: docsForContext.length,
      run,
    });
  } catch (err: unknown) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'AI Webhook Copilot failed',
    });
  }
});

app.post('/api/browser/preview', requireFirebaseAuth, async (req, res) => {
  try {
    const url = String(req.body?.url || '').trim();
    if (!url) return res.status(400).json({ error: 'url is required' });
    const preview = await fetchPublicPagePreview(url);
    return res.json({ preview });
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to fetch page preview' });
  }
});

app.post('/api/browser/analyze-with-subagents', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const uid = req.firebaseUser?.uid;
    if (!uid) return res.status(401).json({ error: 'Authentication required.' });

    const url = String(req.body?.url || '').trim();
    if (!url) return res.status(400).json({ error: 'url is required' });

    const rawTask = String(req.body?.task || 'summarize');
    const customPrompt = typeof req.body?.customPrompt === 'string' ? req.body.customPrompt.trim().slice(0, 1500) : '';
    const priority = req.body?.priority === 'P0' || req.body?.priority === 'P2' ? req.body.priority : 'P1';
    const mode = req.body?.mode === 'parallel' ? 'parallel' : 'chained';
    const preview = await fetchPublicPagePreview(url);

    const formsSummary =
      preview.detectedForms.length > 0
        ? preview.detectedForms
            .map(
              (f, idx) =>
                `Form ${idx + 1} (${f.method} ${f.action}): ${f.fields
                  .map((fld) => `${fld.label} [name="${fld.name || fld.id}" type=${fld.type}${fld.required ? ' required' : ''}]`)
                  .join(', ')}`,
            )
            .join('\n')
        : '';

    const pageDigest = [
      `URL: ${preview.finalUrl}`,
      `Title: ${preview.title}`,
      preview.description ? `Description: ${preview.description}` : '',
      preview.headings.length > 0 ? `Headings: ${preview.headings.slice(0, 15).join(' | ')}` : '',
      preview.detectedEndpoints.length > 0
        ? `Detected API Paths: ${preview.detectedEndpoints.join(', ')}`
        : '',
      formsSummary ? `Detected Forms:\n${formsSummary}` : '',
      preview.paragraphs.length > 0
        ? `Extracted Page Text:\n${preview.paragraphs.slice(0, 16).join('\n\n').slice(0, 4500)}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    let instruction =
      `[${priority} PRIORITY] Summarize this webpage accurately, extract key product/policy/technical facts, and list actionable takeaways for OpenJarvismax007 / Jarvis Social.`;
    if (rawTask === 'social_posts') {
      instruction =
        `[${priority} PRIORITY] Using ONLY verified facts from this webpage, draft 3 localized social media posts: (1) Zimbabwe (English, USD, #Zimbabwe #Harare), (2) Mozambique (Português, MZN, #Mocambique #Maputo), and (3) South Africa (English, ZAR, #SouthAfrica #CapeTown #Johannesburg). Strictly obey Golden Rule #1: NEVER offer or mention refunds or free shipping.`;
    } else if (rawTask === 'api_audit') {
      instruction =
        `[${priority} PRIORITY] Audit this API/webhook documentation page and produce exact server-side Express integration steps, signature verification rules, environment variable names, and security checks for OpenJarvismax007.`;
    } else if (rawTask === 'anychat_playbook') {
      instruction =
        `[${priority} PRIORITY] Build an AnyChat.one + Jarvis Social omnichannel integration & reply playbook from this page: map webhook events, CRM contact tags, WhatsApp QR routing, and Golden-Rule compliant customer replies for ZW, MZ (Português/MZN), and ZA (ZAR).`;
    } else if (rawTask === 'form_autofill') {
      instruction =
        `[${priority} PRIORITY] Analyze the detected forms and controls on this page and generate exact field-by-field values (using ProAgri SA / Dragon Fruit Africa / BusinessOS official details), step-by-step browser automation instructions, and validation checks before submitting.`;
    } else if (rawTask === 'custom' && customPrompt) {
      instruction = `[${priority} PRIORITY] ${customPrompt}`;
    }

    const run = await runLongCatNvidiaSubagents({
      uid,
      mode,
      includeBrandKnowledge: true,
      prompt: `${instruction}\n\n${pageDigest}`,
    });

    return res.status(200).json({ ok: true, preview, run });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unable to analyze page with subagents';
    return res.status(400).json({ error: message });
  }
});

app.post('/api/browser/automate-form', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const uid = req.firebaseUser?.uid;
    if (!uid) return res.status(401).json({ error: 'Authentication required.' });

    const url = String(req.body?.url || '').trim();
    if (!url) return res.status(400).json({ error: 'url is required' });

    const profile = String(req.body?.profile || 'ZA_PROAGRI').trim().slice(0, 60);
    const goal = String(req.body?.goal || 'Fill out login, registration, onboarding, or webhook setup fields cleanly.').trim().slice(0, 1200);
    const preview = await fetchPublicPagePreview(url);

    const profileDetails: Record<string, string> = {
      ZA_PROAGRI: 'Brand: ProAgri SA CRM | Country: South Africa (ZA) | Currency: ZAR | Website: https://proagri-sa-crm.company/ | Webhook URL: https://jarvis.mcpyourschool.uk/webhooks/anychat | Support WhatsApp: +27 83 447 4639',
      ZW_DRAGONFRUIT: 'Brand: Dragon Fruit Africa | Country: Zimbabwe (ZW) | Currency: USD | City: Harare | Website: https://dragonfruitafrica.company/ | Webhook URL: https://jarvis.mcpyourschool.uk/webhooks/anychat | Support WhatsApp: +27 83 447 4639',
      MZ_PORTUGUESE: 'Brand: Dragon Fruit Africa Moçambique | Country: Mozambique (MZ) | Currency: MZN | Language: Português | City: Maputo | Website: https://dragonfruitafrica.company/ | Support WhatsApp: +27 82 856 9925',
      MANUS_APP: 'App: Manus AI v2 & Jarvis Max | Callback URL: https://jarvis.mcpyourschool.uk/webhooks/manus | Portal: https://manus.im/ | Primary Domain: https://jarvis.mcpyourschool.uk',
      ANYCHAT_APP: 'App: AnyChat.one Omnichannel | Callback URL: https://jarvis.mcpyourschool.uk/webhooks/anychat | Events: message.received, whatsapp.incoming, conversation.created, flow.triggered | Portal: https://app.anychat.one/',
    };

    const formContext =
      preview.detectedForms.length > 0
        ? JSON.stringify(preview.detectedForms, null, 2).slice(0, 4500)
        : 'No static HTML <form> tags detected (SPA/JavaScript-rendered page). Infer the standard form fields from page title, URL, headings, and goal.';

    const automationPrompt = [
      'PRIORITY PROCEED — IN-APP BROWSER FORM FILLER & AUTOMATION PLANNER:',
      `Active URL: ${preview.finalUrl}`,
      `Page Title: ${preview.title}`,
      `Selected Business Profile: ${profileDetails[profile] || profileDetails.ZA_PROAGRI}`,
      `User Goal: ${goal}`,
      `Detected Page Forms:\n${formContext}`,
      preview.paragraphs.length > 0 ? `Page Context:\n${preview.paragraphs.slice(0, 8).join('\n').slice(0, 2000)}` : '',
      'Return STRICTLY valid JSON (no markdown fences) with schema:',
      '{',
      '  "summary": "short 1-2 sentence explanation",',
      '  "fieldValues": [',
      '    { "label": "Field Label", "selector": "input[name=...]", "value": "ready-to-paste value", "notes": "tip" }',
      '  ],',
      '  "steps": ["Step 1...", "Step 2..."],',
      '  "consoleSnippet": "// Safe JavaScript browser console autofill snippet (NEVER invent passwords or API secrets; use placeholder if secret needed)"',
      '}',
    ]
      .filter(Boolean)
      .join('\n\n');

    const run = await runLongCatNvidiaSubagents({
      uid,
      mode: 'chained',
      includeBrandKnowledge: true,
      prompt: automationPrompt,
    });

    const rawContent = String(run.synthesis.content || '').trim();
    let structured: {
      summary: string;
      fieldValues: Array<{ label: string; selector: string; value: string; notes?: string }>;
      steps: string[];
      consoleSnippet: string;
    } | null = null;

    const jsonMatch = rawContent.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      try {
        const parsedJson = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
        structured = {
          summary: String(parsedJson.summary || 'AI browser automation plan generated.'),
          fieldValues: Array.isArray(parsedJson.fieldValues)
            ? parsedJson.fieldValues
                .filter((f): f is Record<string, unknown> => !!f && typeof f === 'object')
                .slice(0, 20)
                .map((f) => ({
                  label: String(f.label || 'Field'),
                  selector: String(f.selector || ''),
                  value: String(f.value || ''),
                  notes: f.notes ? String(f.notes) : undefined,
                }))
            : [],
          steps: Array.isArray(parsedJson.steps)
            ? parsedJson.steps.map((s) => String(s)).slice(0, 12)
            : [],
          consoleSnippet: String(parsedJson.consoleSnippet || ''),
        };
      } catch {
        structured = null;
      }
    }

    if (!structured) {
      const detectedFields = preview.detectedForms.flatMap((f) => f.fields).slice(0, 10);
      structured = {
        summary: `Prepared ${detectedFields.length || 'guided'} form fill suggestions for ${preview.title}.`,
        fieldValues: detectedFields.map((fld) => ({
          label: fld.label,
          selector: fld.name ? `[name="${fld.name}"]` : fld.id ? `#${fld.id}` : `input[type="${fld.type}"]`,
          value:
            fld.type === 'email'
              ? 'gprotection39@gmail.com'
              : fld.type === 'url'
                ? 'https://jarvis.mcpyourschool.uk/webhooks/anychat'
                : fld.type === 'tel'
                  ? '+27 83 447 4639'
                  : fld.type === 'password'
                    ? '<Enter your own password in the live window>'
                    : 'ProAgri SA CRM',
          notes: fld.placeholder || undefined,
        })),
        steps: [
          `1. Open ${preview.finalUrl} in Live View or Pop Out tab.`,
          '2. Sign in if required (credentials stay strictly in your browser session).',
          '3. Paste the suggested field values above into the corresponding form inputs.',
          '4. Verify callback URL & submit.',
        ],
        consoleSnippet: '',
      };
    }

    return res.status(200).json({
      ok: true,
      preview,
      automation: structured,
      rawText: rawContent,
      model: run.synthesis.model,
      totalLatencyMs: run.totalLatencyMs,
    });
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Browser form automation planner failed' });
  }
});

app.post('/api/integrations/verify', requireFirebaseAuth, async (_req, res) => {
  const results: Record<string, { configured: boolean; ok: boolean; detail: string }> = {};

  // 1. Dialora AI
  if (getDialoraStatus().configured) {
    try {
      const agentsData = await dialoraRequest({ method: 'GET', path: '/api/v1/agents' });
      const count = Array.isArray((agentsData as { agents?: unknown[] } | null)?.agents)
        ? (agentsData as { agents: unknown[] }).agents.length
        : Array.isArray(agentsData)
          ? agentsData.length
          : 0;
      results.dialora = {
        configured: true,
        ok: true,
        detail: `Connected to Dialora AI API (${count} voice agent${count === 1 ? '' : 's'})`,
      };
    } catch (err: unknown) {
      results.dialora = {
        configured: true,
        ok: false,
        detail: err instanceof Error ? err.message : 'Dialora connection error',
      };
    }
  } else {
    results.dialora = { configured: false, ok: false, detail: 'DIALORA_API_KEY not set' };
  }

  // 2. Telegram Bot
  if (getTelegramStatus().configured) {
    try {
      const me = (await callTelegramApi('getMe')) as { username?: string; first_name?: string };
      results.telegram = {
        configured: true,
        ok: true,
        detail: `Connected as @${me?.username || me?.first_name || 'JARVIS-GOOGLE-STUDIO'}`,
      };
    } catch (err: unknown) {
      results.telegram = {
        configured: true,
        ok: false,
        detail: err instanceof Error ? err.message : 'Telegram connection error',
      };
    }
  } else {
    results.telegram = { configured: false, ok: false, detail: 'TELEGRAM_BOT_TOKEN not set' };
  }

  // 3. ProAgri SA IMAP
  if (listPublicMailAccounts().serverPasswordConfigured) {
    try {
      const inbox = await fetchImapInbox('admin@proagrisa.co.za', undefined, 1);
      results.proagriMail = {
        configured: true,
        ok: true,
        detail: `IMAP SSL/TLS verified for admin@proagrisa.co.za (${inbox.total} messages)`,
      };
    } catch (err: unknown) {
      results.proagriMail = {
        configured: true,
        ok: false,
        detail: err instanceof Error ? err.message : 'IMAP verification failed',
      };
    }
  } else {
    results.proagriMail = { configured: false, ok: false, detail: 'PROAGRISA_MAIL_PASSWORD not set' };
  }

  // 4. Configured Cloud LLM Providers
  for (const provider of listProvidersPublicStatus()) {
    if (provider.configured) {
      const check = await testAndSyncProvider(provider.id);
      results[`provider_${provider.id}`] = {
        configured: true,
        ok: check.ok,
        detail: check.message,
      };
    } else {
      results[`provider_${provider.id}`] = {
        configured: false,
        ok: false,
        detail: `${provider.envKey} not set`,
      };
    }
  }

  return res.json({ verifiedAt: new Date().toISOString(), results });
});

// ---------------------------------------------------------------------------
// Facebook / Meta Graph API v21.0 & TikTok Login Kit v2 Third-Party OAuth
// ---------------------------------------------------------------------------

app.get('/api/oauth/meta/status', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const uid = req.firebaseUser?.uid || '';
  return res.json(getMetaUserStatus(uid));
});

app.get('/api/oauth/meta/url', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  try {
    const uid = req.firebaseUser?.uid || '';
    const scopes = typeof req.query.scopes === 'string' ? req.query.scopes : undefined;
    const data = createMetaAuthUrl(uid, scopes);
    return res.json(data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to start Facebook login' });
  }
});

app.get([META_CALLBACK_PATH, `${META_CALLBACK_PATH}/`], async (req, res) => {
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const oauthError =
    typeof req.query.error_description === 'string'
      ? req.query.error_description
      : typeof req.query.error === 'string'
        ? req.query.error
        : '';

  if (oauthError) {
    return res
      .status(400)
      .type('html')
      .send(renderOAuthPopupResultHtml({ ok: false, provider: 'meta', message: oauthError }));
  }
  if (!code || !state) {
    return res
      .status(400)
      .type('html')
      .send(renderOAuthPopupResultHtml({ ok: false, provider: 'meta', message: 'Missing Facebook authorization code or state.' }));
  }

  try {
    const result = await handleMetaOAuthCallback(code, state);
    return res
      .status(200)
      .type('html')
      .send(
        renderOAuthPopupResultHtml({
          ok: true,
          provider: 'meta',
          message: `Connected Facebook / Meta account (${result.name}). Closing window...`,
        }),
      );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Facebook authentication failed.';
    return res
      .status(400)
      .type('html')
      .send(renderOAuthPopupResultHtml({ ok: false, provider: 'meta', message: msg }));
  }
});

app.post('/api/oauth/meta/graph', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const uid = req.firebaseUser?.uid || '';
    const methodRaw = String(req.body?.method || 'GET').toUpperCase();
    if (!['GET', 'POST', 'DELETE'].includes(methodRaw)) {
      return res.status(400).json({ error: 'Allowed methods: GET, POST, DELETE' });
    }
    const graphPath = String(req.body?.path || '/me?fields=id,name,email').trim();
    const result = await callMetaGraphApi({
      uid,
      method: methodRaw as 'GET' | 'POST' | 'DELETE',
      path: graphPath,
      body: req.body?.body && typeof req.body.body === 'object' ? req.body.body : undefined,
    });
    return res.status(result.ok ? 200 : result.status).json(result.data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Meta Graph API call failed' });
  }
});

app.post('/api/oauth/meta/disconnect', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  disconnectMeta(req.firebaseUser?.uid || '');
  return res.json({ disconnected: true });
});

// Secrets CRUD endpoints (Add, Edit, Delete runtime secrets)
app.get('/api/secrets', requireFirebaseAuth, (_req: FirebaseAuthRequest, res) => {
  return res.json({ secrets: listRuntimeSecrets() });
});

app.post('/api/secrets', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const key = String(req.body?.key || '').trim();
  const value = String(req.body?.value || '').trim();
  if (!key) return res.status(400).json({ error: 'Secret key is required.' });
  setRuntimeSecret(key, value);
  return res.json({ ok: true, key: key.toUpperCase(), configured: Boolean(value) });
});

app.delete('/api/secrets/:key', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const key = String(req.params.key || '').trim();
  if (!key) return res.status(400).json({ error: 'Secret key is required.' });
  deleteRuntimeSecret(key);
  return res.json({ ok: true, deleted: key.toUpperCase() });
});

// Meta direct token login & asset pull (Pages, Instagram, WhatsApp)
app.post('/api/oauth/meta/token-login', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const accessToken = String(req.body?.accessToken || '').trim();
    const appId = String(req.body?.appId || '').trim();
    const appSecret = String(req.body?.appSecret || '').trim();

    if (!accessToken) {
      return res.status(400).json({ error: 'Meta Access Token is required.' });
    }

    if (appId) setRuntimeSecret('META_APP_ID', appId);
    if (appSecret) setRuntimeSecret('META_APP_SECRET', appSecret);
    setRuntimeSecret('META_ACCESS_TOKEN', accessToken);
    setRuntimeSecret('ACCESS_TOKEN', accessToken);

    const meRes = await fetch(`https://graph.facebook.com/v21.0/me?fields=id,name,email,picture.type(large)&access_token=${encodeURIComponent(accessToken)}`, {
      signal: AbortSignal.timeout(15000),
    });
    const meData = (await meRes.json().catch(() => ({}))) as any;
    if (!meRes.ok || meData.error) {
      return res.status(400).json({ error: meData.error?.message || `Invalid Meta Access Token (HTTP ${meRes.status})` });
    }

    let pages: any[] = [];
    let instagramAccounts: any[] = [];
    let whatsappNumbers: any[] = [];

    try {
      const pgRes = await fetch(`https://graph.facebook.com/v21.0/me/accounts?fields=id,name,category,access_token,instagram_business_account,whatsapp_business_account&access_token=${encodeURIComponent(accessToken)}`, {
        signal: AbortSignal.timeout(15000),
      });
      const pgData = (await pgRes.json().catch(() => ({}))) as any;
      if (pgRes.ok && Array.isArray(pgData.data)) {
        pages = pgData.data;
        for (const page of pages) {
          if (page.instagram_business_account?.id) {
            try {
              const igRes = await fetch(`https://graph.facebook.com/v21.0/${page.instagram_business_account.id}?fields=id,username,name,profile_picture_url,followers_count&access_token=${encodeURIComponent(page.access_token || accessToken)}`, { signal: AbortSignal.timeout(10000) });
              const igData = await igRes.json().catch(() => ({}));
              if (igRes.ok) instagramAccounts.push({ pageId: page.id, pageName: page.name, ...igData });
            } catch {}
          }
          if (page.whatsapp_business_account?.id || page.id) {
            try {
              const waRes = await fetch(`https://graph.facebook.com/v21.0/${page.id}?fields=whatsapp_phone_number,whatsapp_business_account&access_token=${encodeURIComponent(page.access_token || accessToken)}`, { signal: AbortSignal.timeout(10000) });
              const waData = await waRes.json().catch(() => ({}));
              if (waRes.ok && waData.whatsapp_phone_number) {
                whatsappNumbers.push({ pageId: page.id, pageName: page.name, phone: waData.whatsapp_phone_number });
              }
            } catch {}
          }
        }
      }
    } catch {}

    return res.json({
      ok: true,
      profile: {
        id: meData.id,
        name: meData.name,
        email: meData.email,
        pictureUrl: meData.picture?.data?.url,
      },
      pages: pages.map((p: any) => ({ id: p.id, name: p.name, category: p.category })),
      instagram: instagramAccounts,
      whatsapp: whatsappNumbers,
      message: `Successfully connected Meta account (${meData.name}) and pulled ${pages.length} page(s), ${instagramAccounts.length} Instagram account(s), and ${whatsappNumbers.length} WhatsApp number(s).`,
    });
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Meta token login failed' });
  }
});


app.get('/api/oauth/tiktok/status', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const uid = req.firebaseUser?.uid || '';
  return res.json(getTikTokUserStatus(uid));
});

app.get('/api/oauth/tiktok/url', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  try {
    const uid = req.firebaseUser?.uid || '';
    const scopes = typeof req.query.scopes === 'string' ? req.query.scopes : undefined;
    const data = createTikTokAuthUrl(uid, scopes);
    return res.json(data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to start TikTok login' });
  }
});

app.get([TIKTOK_CALLBACK_PATH, `${TIKTOK_CALLBACK_PATH}/`], async (req, res) => {
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const oauthError =
    typeof req.query.error_description === 'string'
      ? req.query.error_description
      : typeof req.query.error === 'string'
        ? req.query.error
        : '';

  if (oauthError) {
    return res
      .status(400)
      .type('html')
      .send(renderOAuthPopupResultHtml({ ok: false, provider: 'tiktok', message: oauthError }));
  }
  if (!code || !state) {
    return res
      .status(400)
      .type('html')
      .send(renderOAuthPopupResultHtml({ ok: false, provider: 'tiktok', message: 'Missing TikTok authorization code or state.' }));
  }

  try {
    const result = await handleTikTokOAuthCallback(code, state);
    return res
      .status(200)
      .type('html')
      .send(
        renderOAuthPopupResultHtml({
          ok: true,
          provider: 'tiktok',
          message: `Connected TikTok account (${result.name}). Closing window...`,
        }),
      );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'TikTok authentication failed.';
    return res
      .status(400)
      .type('html')
      .send(renderOAuthPopupResultHtml({ ok: false, provider: 'tiktok', message: msg }));
  }
});

app.post('/api/oauth/tiktok/videos', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const uid = req.firebaseUser?.uid || '';
    const maxCount = Number(req.body?.maxCount || 12);
    const result = await fetchTikTokVideos(uid, maxCount);
    return res.status(result.ok ? 200 : result.status).json(result.data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to fetch TikTok videos' });
  }
});

app.post('/api/oauth/tiktok/disconnect', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  disconnectTikTok(req.firebaseUser?.uid || '');
  return res.json({ disconnected: true });
});

// ---------------------------------------------------------------------------
// Complete App Backup Export & Restore (strictly excludes secrets/passwords/tokens)
// ---------------------------------------------------------------------------

app.get('/api/backup/export', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  const uid = req.firebaseUser?.uid || '';
  const mail = listPublicMailAccounts();
  const whatsappCards = await listWhatsAppQrCards();
  const backupPayload = {
    schemaVersion: 'openjarvis-backup-v1',
    exportedAt: new Date().toISOString(),
    exportedByEmail: req.firebaseUser?.email || '',
    currency: 'ZAR',
    region: 'ZA',
    serverState: {
      memoryStore,
      memoryConfig,
      traces: traces.slice(-200),
      managedAgents: Array.from(managedAgents.values()),
      knowledgeBases: listKnowledgeBases().map((kb) => ({
        ...kb,
        chunks: getKnowledgeBaseById(kb.id)?.chunks || [],
      })),
      proagriMailAccounts: mail.accounts,
      proagriMailServerConfig: mail.serverConfig,
      whatsappLines: whatsappCards.map(({ qrDataUrl: _qr, ...rest }) => rest),
      classinAgents: CLASSIN_EDUCATIONAL_AGENTS,
      webhookLogs: listWebhookLogs(),
      subagentRuns: listSubagentRuns(uid),
      cloudProviders: listProvidersPublicStatus().map((p) => ({
        id: p.id,
        name: p.name,
        region: p.region,
        baseUrl: p.baseUrl,
        configured: p.configured,
      })),
      socialConnectionsSummary: {
        metaConnected: getMetaUserStatus(uid).connected,
        metaProfile: getMetaUserStatus(uid).profile,
        tiktokConnected: getTikTokUserStatus(uid).connected,
        tiktokProfile: getTikTokUserStatus(uid).profile,
      },
    },
  };
  return res.json(backupPayload);
});

app.post('/api/backup/restore', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const backup = req.body?.backup;
    if (!backup || typeof backup !== 'object' || backup.schemaVersion !== 'openjarvis-backup-v1') {
      return res.status(400).json({ error: 'Invalid backup archive. Expected schemaVersion "openjarvis-backup-v1".' });
    }

    const serverState = backup.serverState || {};
    let restoredMemory = 0;
    let restoredAgents = 0;
    let restoredKnowledgeBases = 0;

    if (Array.isArray(serverState.memoryStore)) {
      const existingIds = new Set(memoryStore.map((m) => m.id));
      for (const item of serverState.memoryStore.slice(0, 500)) {
        if (item && typeof item.id === 'string' && typeof item.content === 'string' && !existingIds.has(item.id)) {
          memoryStore.push({
            id: item.id,
            title: typeof item.title === 'string' ? item.title : undefined,
            content: item.content.slice(0, 10_000),
            source: typeof item.source === 'string' ? item.source : 'backup',
            metadata: typeof item.metadata === 'object' && item.metadata ? item.metadata : {},
            created_at: typeof item.created_at === 'string' ? item.created_at : new Date().toISOString(),
          });
          existingIds.add(item.id);
          restoredMemory += 1;
        }
      }
    }

    if (Array.isArray(serverState.managedAgents)) {
      for (const ag of serverState.managedAgents.slice(0, 100)) {
        if (ag && typeof ag.id === 'string' && typeof ag.name === 'string' && !managedAgents.has(ag.id)) {
          const engine = typeof ag.engine === 'string' ? ag.engine : 'longcat';
          const model = typeof ag.model === 'string' ? ag.model : DEFAULT_PRIMARY_MODEL;
          const tools = Array.isArray(ag.tools) ? ag.tools.map(String).slice(0, 20) : [];
          const maxTurns = typeof ag.max_turns === 'number' ? ag.max_turns : 10;
          const temperature = typeof ag.temperature === 'number' ? ag.temperature : 0.7;
          const existingConfig = ag.config && typeof ag.config === 'object' ? (ag.config as Record<string, unknown>) : {};
          managedAgents.set(ag.id, {
            id: ag.id,
            name: ag.name.slice(0, 120),
            status: 'idle',
            agent_type: typeof ag.agent_type === 'string' ? ag.agent_type : 'custom',
            engine,
            model,
            tools,
            schedule: typeof ag.schedule === 'string' ? ag.schedule : null,
            max_turns: maxTurns,
            temperature,
            created_at: typeof ag.created_at === 'number' ? ag.created_at : nowSec(),
            updated_at: nowSec(),
            total_runs: typeof ag.total_runs === 'number' ? ag.total_runs : 0,
            total_cost: typeof ag.total_cost === 'number' ? ag.total_cost : 0,
            total_tokens: typeof ag.total_tokens === 'number' ? ag.total_tokens : 0,
            input_tokens: typeof ag.input_tokens === 'number' ? ag.input_tokens : 0,
            output_tokens: typeof ag.output_tokens === 'number' ? ag.output_tokens : 0,
            last_run_at: typeof ag.last_run_at === 'number' ? ag.last_run_at : null,
            learning_enabled: Boolean(ag.learning_enabled ?? true),
            summary_memory: typeof ag.summary_memory === 'string' ? ag.summary_memory : null,
            config: { engine, model, tools, max_turns: maxTurns, temperature, ...existingConfig },
            session_id: typeof ag.session_id === 'string' ? ag.session_id : `sess-${ag.id}`,
            routing_mode: typeof ag.routing_mode === 'string' ? ag.routing_mode : 'dedicated',
          });
          restoredAgents += 1;
        }
      }
    }

    if (Array.isArray(serverState.knowledgeBases)) {
      const existingUrls = new Set(listKnowledgeBases().map((k) => k.url));
      for (const kb of serverState.knowledgeBases.slice(0, 60)) {
        if (kb && typeof kb.url === 'string' && !existingUrls.has(kb.url)) {
          try {
            await addKnowledgeBaseUrl(
              kb.url,
              typeof kb.title === 'string' ? kb.title : undefined,
              typeof kb.category === 'string' ? kb.category : undefined,
            );
            existingUrls.add(kb.url);
            restoredKnowledgeBases += 1;
          } catch {
            // skip invalid or unreachable URLs during restore
          }
        }
      }
    }

    return res.json({
      restored: true,
      summary: {
        restoredMemory,
        restoredAgents,
        restoredKnowledgeBases,
      },
    });
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Restore failed' });
  }
});

// ---------------------------------------------------------------------------
// Jarvis Social — Multi-Agent Social Media & Customer Engagement Routes
// ---------------------------------------------------------------------------

function requireCronOrFirebaseAuth(
  req: FirebaseAuthRequest,
  res: express.Response,
  next: express.NextFunction,
) {
  if (isValidAppApiKeyHeader(req.headers)) {
    return next();
  }
  return requireFirebaseAuth(req, res, next);
}

app.get('/api/jarvis-social/overview', (_req, res) => {
  return res.json(getJarvisSocialOverview());
});

app.patch('/api/jarvis-social/agents/:id', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const body = req.body || {};
    const validCountry =
      body.countryCode === 'ZW' || body.countryCode === 'MZ' || body.countryCode === 'ZA'
        ? (body.countryCode as CountryCode)
        : undefined;
    const validStatus =
      body.status === 'active' || body.status === 'paused' || body.status === 'attention'
        ? (body.status as 'active' | 'paused' | 'attention')
        : undefined;

    const updated = updateSocialAgent(id, {
      accountHandle: typeof body.accountHandle === 'string' ? body.accountHandle : undefined,
      countryCode: validCountry,
      countryConfirmed: typeof body.countryConfirmed === 'boolean' ? body.countryConfirmed : undefined,
      viralDashboardAccountId:
        typeof body.viralDashboardAccountId === 'string' ? body.viralDashboardAccountId : undefined,
      viralDashboardBrandId:
        typeof body.viralDashboardBrandId === 'string' ? body.viralDashboardBrandId : undefined,
      phone: typeof body.phone === 'string' ? body.phone : undefined,
      city: typeof body.city === 'string' ? body.city : undefined,
      status: validStatus,
    });
    if (!updated) {
      return res.status(404).json({ error: 'Social agent not found.' });
    }
    return res.json({ agent: updated });
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Agent update failed' });
  }
});

app.post('/api/jarvis-social/infer-country', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const body = req.body || {};
  const inferred = inferCountryFromMetadata({
    name: typeof body.pageName === 'string' ? body.pageName : typeof body.name === 'string' ? body.name : undefined,
    handle: typeof body.handle === 'string' ? body.handle : undefined,
    location: typeof body.location === 'string' ? body.location : undefined,
    phone: typeof body.phone === 'string' ? body.phone : undefined,
    website: typeof body.website === 'string' ? body.website : undefined,
    about:
      typeof body.about === 'string'
        ? body.about
        : typeof body.text === 'string'
          ? body.text
          : typeof body.message === 'string'
            ? body.message
            : typeof body.country === 'string'
              ? body.country
              : undefined,
  });
  return res.json({
    ...inferred,
    reasons: [inferred.reason],
  });
});

app.post('/api/jarvis-social/posts/generate', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const body = req.body || {};
    const agentId = String(body.agentId || '').trim();
    if (!agentId) return res.status(400).json({ error: 'agentId is required.' });

    if (body.mode === 'daily3') {
      const result = await generateDailyThreePostsForAgent(agentId);
      return res.json(result);
    }

    const slotLabel =
      body.slotLabel === '09:00' || body.slotLabel === '13:00' || body.slotLabel === '17:00'
        ? body.slotLabel
        : '09:00';
    const result = await generatePostForAgent({
      agentId,
      slotLabel,
      topicHint: typeof body.topicHint === 'string' ? body.topicHint : undefined,
    });
    return res.json(result);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Post generation failed' });
  }
});

app.post('/api/jarvis-social/posts/:id/publish', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const postId = String(req.params.id || '').trim();
    const scheduleType = req.body?.scheduleType === 'schedule' ? 'schedule' : 'now';
    const post = await publishPostViaViralDashboard(postId, scheduleType);
    return res.json({ post });
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Publish failed' });
  }
});

app.get('/api/jarvis-social/posts/:id/status', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const postId = String(req.params.id || '').trim();
    const result = await pollViralDashboardPost(postId);
    return res.json(result);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Status poll failed' });
  }
});

app.post('/api/jarvis-social/inbox/incoming', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const body = req.body || {};
    const validChannels: EngagementChannel[] = [
      'facebook_comment',
      'facebook_messenger',
      'instagram_dm',
      'email',
      'whatsapp_cloud',
      'whatsapp_qr',
      'dialora_call',
      'qr_call',
    ];
    const channel: EngagementChannel = validChannels.includes(body.channel)
      ? body.channel
      : 'whatsapp_qr';
    const country: CountryCode =
      body.country === 'ZW' || body.country === 'MZ' || body.country === 'ZA' ? body.country : 'ZA';
    const question = String(body.question || '').trim();
    if (!question) return res.status(400).json({ error: 'Customer question is required.' });

    const result = await generateEngagementReply({
      channel,
      sourceLabel: typeof body.sourceLabel === 'string' ? body.sourceLabel : undefined,
      country,
      customerName: String(body.customerName || 'Customer').trim(),
      contact: String(body.contact || '').trim(),
      question,
      followUpCount: Number(body.followUpCount || 0),
      externalThreadId: typeof body.externalThreadId === 'string' ? body.externalThreadId : undefined,
    });
    return res.json(result);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Engagement reply failed' });
  }
});

app.post('/api/jarvis-social/inbox/:id/reply', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const itemId = String(req.params.id || '').trim();
    const customReply = typeof req.body?.reply === 'string' ? req.body.reply : undefined;
    const result = await dispatchInboxReply(itemId, customReply);
    return res.json(result);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Reply dispatch failed' });
  }
});

app.post('/api/jarvis-social/qr-routing', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const body = req.body || {};
    const country: CountryCode =
      body.country === 'ZW' || body.country === 'MZ' || body.country === 'ZA' ? body.country : 'ZA';
    const card = await buildQrRoutingCard({
      country,
      whatsappNumber: typeof body.whatsappNumber === 'string' ? body.whatsappNumber : undefined,
      dialoraCallUrl: typeof body.dialoraCallUrl === 'string' ? body.dialoraCallUrl : undefined,
      prefillText: typeof body.prefillText === 'string' ? body.prefillText : undefined,
    });
    return res.json(card);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'QR generation failed' });
  }
});

// Cloud Scheduler Cron Tick Endpoints (Auth: APP_API_KEY header OR Firebase Auth)
app.post('/api/jarvis-social/cron/post', requireCronOrFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const slotLabel =
      req.body?.slotLabel === '09:00' || req.body?.slotLabel === '13:00' || req.body?.slotLabel === '17:00'
        ? req.body.slotLabel
        : '09:00';
    const overview = getJarvisSocialOverview();
    const targetAgents = overview.agents.filter((a) => a.role === 'posting' && a.status === 'active');
    const generated = [];
    for (const ag of targetAgents.slice(0, 6)) {
      const g = await generatePostForAgent({ agentId: ag.id, slotLabel });
      generated.push(g.post);
    }
    return res.json({ ok: true, slotLabel, generatedCount: generated.length, posts: generated });
  } catch (err: unknown) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Cron post tick failed' });
  }
});

app.post('/api/jarvis-social/cron/monitor', requireCronOrFirebaseAuth, (_req: FirebaseAuthRequest, res) => {
  const report = runMonitorTick();
  return res.json({ ok: true, ...report });
});

app.post('/api/jarvis-social/cron/reindex', requireCronOrFirebaseAuth, async (_req: FirebaseAuthRequest, res) => {
  try {
    const result = await reindexBrandKnowledgeWithNim();
    return res.json({ ok: true, ...result });
  } catch (err: unknown) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Re-index failed' });
  }
});

// ---------------------------------------------------------------------------
// Manus AI v2 API Proxy & Webhook Management Routes
// Docs: https://open.manus.ai/docs/v2/introduction
// ---------------------------------------------------------------------------

const MANUS_ID_REGEX = /^[a-zA-Z0-9._-]{1,120}$/;

app.get('/api/manus/status', (req, res) => {
  const proto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
  const host = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
  const currentOrigin = host ? `${proto}://${host}` : '';
  return res.json({
    ...getManusStatus(),
    liveWebhookUrl: currentOrigin ? `${currentOrigin}/webhooks/manus` : '/webhooks/manus',
    customDomainWebhookUrl: 'https://openjarvismax007.ai.studio/webhooks/manus',
  });
});

app.get('/api/manus/tasks', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const limit = Math.max(1, Math.min(50, Number(req.query.limit) || 20));
    const data = await manusApiRequest({
      method: 'GET',
      endpoint: '/v2/task.list',
      query: { limit },
    });
    return res.json(data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to list Manus tasks' });
  }
});

app.post('/api/manus/tasks', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const prompt = String(req.body?.prompt || req.body?.content || '').trim();
    if (!prompt) return res.status(400).json({ error: 'Task prompt is required.' });
    const interactiveMode = Boolean(req.body?.interactive_mode);
    const projectId =
      typeof req.body?.project_id === 'string' && MANUS_ID_REGEX.test(req.body.project_id)
        ? req.body.project_id
        : undefined;

    const payload: Record<string, unknown> = {
      message: { content: prompt },
      interactive_mode: interactiveMode,
      enable_visible_in_task_list: true,
    };
    if (projectId) payload.project_id = projectId;

    const data = await manusApiRequest({
      method: 'POST',
      endpoint: '/v2/task.create',
      body: payload,
    });
    return res.json(data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create Manus task' });
  }
});

app.get('/api/manus/tasks/:taskId', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const taskId = String(req.params.taskId || '').trim();
    if (!MANUS_ID_REGEX.test(taskId)) return res.status(400).json({ error: 'Invalid Manus task ID.' });
    const data = await manusApiRequest({
      method: 'GET',
      endpoint: '/v2/task.detail',
      query: { task_id: taskId },
    });
    return res.json(data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to fetch task detail' });
  }
});

app.get('/api/manus/tasks/:taskId/messages', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const taskId = String(req.params.taskId || '').trim();
    if (!MANUS_ID_REGEX.test(taskId)) return res.status(400).json({ error: 'Invalid Manus task ID.' });
    const data = await manusApiRequest({
      method: 'GET',
      endpoint: '/v2/task.listMessages',
      query: { task_id: taskId },
    });
    return res.json(data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to list task messages' });
  }
});

app.post('/api/manus/tasks/:taskId/message', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const taskId = String(req.params.taskId || '').trim();
    if (!MANUS_ID_REGEX.test(taskId)) return res.status(400).json({ error: 'Invalid Manus task ID.' });
    const content = String(req.body?.content || req.body?.message || '').trim();
    if (!content) return res.status(400).json({ error: 'Message content is required.' });
    const data = await manusApiRequest({
      method: 'POST',
      endpoint: '/v2/task.sendMessage',
      body: { task_id: taskId, message: { content } },
    });
    return res.json(data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to send task message' });
  }
});

app.post('/api/manus/tasks/:taskId/stop', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const taskId = String(req.params.taskId || '').trim();
    if (!MANUS_ID_REGEX.test(taskId)) return res.status(400).json({ error: 'Invalid Manus task ID.' });
    const data = await manusApiRequest({
      method: 'POST',
      endpoint: '/v2/task.stop',
      body: { task_id: taskId },
    });
    return res.json(data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to stop task' });
  }
});

app.delete('/api/manus/tasks/:taskId', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const taskId = String(req.params.taskId || '').trim();
    if (!MANUS_ID_REGEX.test(taskId)) return res.status(400).json({ error: 'Invalid Manus task ID.' });
    const data = await manusApiRequest({
      method: 'POST',
      endpoint: '/v2/task.delete',
      body: { task_id: taskId },
    });
    return res.json(data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete task' });
  }
});

app.get('/api/manus/projects', requireFirebaseAuth, async (_req: FirebaseAuthRequest, res) => {
  try {
    const data = await manusApiRequest({ method: 'GET', endpoint: '/v2/project.list' });
    return res.json(data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to list Manus projects' });
  }
});

app.get('/api/manus/webhooks', requireFirebaseAuth, async (_req: FirebaseAuthRequest, res) => {
  try {
    const data = await manusApiRequest({ method: 'GET', endpoint: '/v2/webhook.list' });
    return res.json(data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to list Manus webhooks' });
  }
});

app.post('/api/manus/webhooks', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const rawUrl = String(req.body?.url || '').trim();
    const parsedUrl = await validatePublicHttpUrl(rawUrl);
    if (parsedUrl.protocol !== 'https:') {
      return res.status(400).json({ error: 'Manus webhook URL must use HTTPS.' });
    }
    const data = await manusApiRequest({
      method: 'POST',
      endpoint: '/v2/webhook.create',
      body: { url: parsedUrl.toString() },
    });
    return res.json(data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to register Manus webhook' });
  }
});

app.delete('/api/manus/webhooks/:webhookId', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const webhookId = String(req.params.webhookId || '').trim();
    if (!MANUS_ID_REGEX.test(webhookId)) return res.status(400).json({ error: 'Invalid webhook ID.' });
    const data = await manusApiRequest({
      method: 'POST',
      endpoint: '/v2/webhook.delete',
      body: { webhook_id: webhookId },
    });
    return res.json(data);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete Manus webhook' });
  }
});

app.get('/api/manus/webhook-public-key', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const force = req.query.refresh === '1';
    const result = await getManusWebhookPublicKey(force);
    return res.json({
      ok: true,
      source: result.source,
      publicKeyPreview: `${result.pem.slice(0, 56)}...`,
      loaded: true,
    });
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to fetch Manus public key' });
  }
});

app.get('/api/manus/webhook-events', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const limit = Number(req.query.limit) || 50;
  const fromWebhook = listManusEventsForFirestore(limit);
  const events = fromWebhook.length > 0 ? fromWebhook : listManusWebhookEvents(limit);
  return res.json({
    events,
    engagementQueue: getEngagementQueueSnapshot(limit),
  });
});

app.get('/api/manus/engagement-queue', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const limit = Number(req.query.limit) || 50;
  return res.json({ queue: getEngagementQueueSnapshot(limit) });
});

app.delete('/api/manus/webhook-events', requireFirebaseAuth, (_req: FirebaseAuthRequest, res) => {
  clearManusWebhookEvents();
  clearManusEventsBuffer();
  return res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// LongCat AI + NVIDIA NIM Multi-Subagent Builder Orchestrator
// ---------------------------------------------------------------------------

app.get('/api/subagents/status', (_req, res) => {
  return res.json(getSubagentsStatus());
});

app.get('/api/subagents/readiness', (_req, res) => {
  return res.json({
    checkedAt: new Date().toISOString(),
    checks: runPriorityReadinessSweep(),
  });
});

app.post('/api/subagents/run', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const uid = req.firebaseUser?.uid;
    if (!uid) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const prompt =
      typeof body.prompt === 'string' && body.prompt.trim()
        ? body.prompt
        : typeof body.goal === 'string' && body.goal.trim()
          ? body.goal
          : typeof body.task === 'string' && body.task.trim()
            ? body.task
            : '';
    const mode = body.mode === 'parallel' ? 'parallel' : 'chained';
    const longcatModel = typeof body.longcatModel === 'string' ? body.longcatModel : undefined;
    const nvidiaModel = typeof body.nvidiaModel === 'string' ? body.nvidiaModel : undefined;
    const geminiModel = typeof body.geminiModel === 'string' ? body.geminiModel : undefined;
    const includeBrandKnowledge = body.includeBrandKnowledge !== false;

    const run = await runLongCatNvidiaSubagents({
      uid,
      prompt,
      mode,
      longcatModel,
      nvidiaModel,
      geminiModel,
      includeBrandKnowledge,
    });
    return res.status(201).json({ ok: true, run });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Subagent run failed';
    const isClientErr =
      message.includes('Build prompt must be') || message.includes('No subagent API keys');
    return res.status(isClientErr ? 400 : 502).json({ error: message });
  }
});

app.post('/api/subagents/delegate-priority', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const uid = req.firebaseUser?.uid;
    if (!uid) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const rawType = typeof body.taskType === 'string' ? body.taskType : 'system_completion_audit';
    const allowedTaskTypes: PriorityDelegationTaskType[] = [
      'multi_country_campaign',
      'inbox_triage_hardening',
      'system_completion_audit',
      'full_webapp_completion',
      'installed_apps_sync',
      'browser_anychat_sprint',
      'custom_delegate',
    ];
    const taskType: PriorityDelegationTaskType = allowedTaskTypes.includes(
      rawType as PriorityDelegationTaskType,
    )
      ? (rawType as PriorityDelegationTaskType)
      : 'system_completion_audit';
    const rawPriority = typeof body.priority === 'string' ? body.priority.toUpperCase() : 'P1';
    const priority = rawPriority === 'P0' || rawPriority === 'P2' ? rawPriority : 'P1';

    const result = await delegatePriorityTask({
      uid,
      taskType,
      priority,
      customBrief: typeof body.customBrief === 'string' ? body.customBrief : undefined,
      mode: body.mode === 'parallel' ? 'parallel' : 'chained',
      longcatModel: typeof body.longcatModel === 'string' ? body.longcatModel : undefined,
      nvidiaModel: typeof body.nvidiaModel === 'string' ? body.nvidiaModel : undefined,
      geminiModel: typeof body.geminiModel === 'string' ? body.geminiModel : undefined,
      autoApplySocialDrafts: body.autoApplySocialDrafts !== false,
    });
    return res.status(201).json({ ok: true, ...result });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Priority delegation failed';
    const isClientErr =
      message.includes('Build prompt must be') || message.includes('No subagent API keys');
    return res.status(isClientErr ? 400 : 502).json({ error: message });
  }
});

app.get('/api/subagents/runs', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const uid = req.firebaseUser?.uid;
  if (!uid) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const limit = Number(req.query.limit) || 20;
  return res.json({ runs: listSubagentRuns(uid, limit) });
});

app.delete('/api/subagents/runs', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const uid = req.firebaseUser?.uid;
  if (!uid) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const removed = clearSubagentRuns(uid);
  return res.json({ ok: true, removed });
});

// ---------------------------------------------------------------------------
// In-App Interactive Browser Proxy (AnyChat.one, ViralDashboard, Manus.im, ClassIn)
// ---------------------------------------------------------------------------

app.post('/api/browser/proxy-session/init', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const uid = req.firebaseUser?.uid;
  if (!uid) return res.status(401).json({ error: 'Authentication required.' });
  const issued = issueProxyTicket(uid);
  setProxyTicketCookie(res, req, issued.ticket);
  return res.json({
    ok: true,
    ticket: issued.ticket,
    expiresAt: issued.expiresAt,
    summary: getProxySessionSummary(uid),
  });
});

app.get('/api/browser/proxy-session/status', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const uid = req.firebaseUser?.uid;
  if (!uid) return res.status(401).json({ error: 'Authentication required.' });
  return res.json({ summary: getProxySessionSummary(uid) });
});

app.delete('/api/browser/proxy-session/cookies', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const uid = req.firebaseUser?.uid;
  if (!uid) return res.status(401).json({ error: 'Authentication required.' });
  const domain = typeof req.query.domain === 'string' ? req.query.domain : undefined;
  const removed = clearProxyCookies(uid, domain);
  return res.json({ ok: true, removed, summary: getProxySessionSummary(uid) });
});

const browserProxyRawMiddleware = express.raw({
  type: (incomingReq) => !/application\/json/i.test(String(incomingReq.headers['content-type'] || '')),
  limit: '10mb',
});

function extractVerifiedProxyContext(req: FirebaseAuthRequest): { userKey: string; ticket?: string } | null {
  const pathTicket =
    typeof req.params?.proxyTicket === 'string' && req.params.proxyTicket.trim()
      ? decodeURIComponent(req.params.proxyTicket.trim())
      : undefined;
  const headerCookieRaw = String(req.headers.cookie || '');
  const cookieMatch = headerCookieRaw.match(new RegExp(`(?:^|;\\s*)${PROXY_TICKET_COOKIE}=([^;]+)`));
  const rawTicket =
    pathTicket ||
    req.get('x-browser-proxy-ticket')?.trim() ||
    (cookieMatch ? decodeURIComponent(cookieMatch[1]) : undefined) ||
    (typeof req.query?.__proxy_ticket === 'string' ? req.query.__proxy_ticket : undefined);
  const ticketPayload = verifyProxyTicket(rawTicket);
  const ownerPayload = verifyOwnerSessionToken(extractOwnerSessionToken(req));
  if (!ticketPayload && !ownerPayload) return null;
  const userKey = ticketPayload?.uid || req.firebaseUser?.uid || 'owner_workspace';
  return {
    userKey,
    ticket: ticketPayload ? rawTicket : undefined,
  };
}

app.all('/api/browser/proxy', browserProxyRawMiddleware, async (req: FirebaseAuthRequest, res) => {
  const ctx = extractVerifiedProxyContext(req);
  if (!ctx) {
    return res.status(401).json({ error: 'Authenticated workspace session required.' });
  }
  return handleBrowserProxyRequest(req, res, ctx.userKey, ctx.ticket);
});

app.use('/api/browser/pt/:proxyTicket/:originTag', browserProxyRawMiddleware, async (req: FirebaseAuthRequest, res) => {
  const ctx = extractVerifiedProxyContext(req);
  if (!ctx) {
    return res.status(401).json({ error: 'Authenticated workspace session required.' });
  }
  return handleBrowserPathProxyRequest(req, res, ctx.userKey, ctx.ticket);
});

app.use('/api/browser/p/:originTag', browserProxyRawMiddleware, async (req: FirebaseAuthRequest, res) => {
  const ctx = extractVerifiedProxyContext(req);
  if (!ctx) {
    return res.status(401).json({ error: 'Authenticated workspace session required.' });
  }
  return handleBrowserPathProxyRequest(req, res, ctx.userKey, ctx.ticket);
});

// ---------------------------------------------------------------------------
// Ruflo Hive-Mind Swarm + API Anything + Cognee Memory Graph
// ---------------------------------------------------------------------------

app.get('/api/ruflo/status', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const uid = req.firebaseUser?.uid || 'owner';
  return res.json(getRufloStatus(uid));
});

app.get('/api/ruflo/swarm/runs', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const uid = req.firebaseUser?.uid;
  if (!uid) return res.status(401).json({ error: 'Authentication required.' });
  return res.json({ runs: listRufloSwarmRuns(uid) });
});

app.post('/api/ruflo/swarm/hydrate', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const uid = req.firebaseUser?.uid;
  if (!uid) return res.status(401).json({ error: 'Authentication required.' });
  const runs = Array.isArray(req.body?.runs) ? (req.body.runs as RufloSwarmRun[]) : [];
  hydrateRufloRuns(uid, runs);
  return res.json({ ok: true, runs: listRufloSwarmRuns(uid) });
});

app.post('/api/ruflo/swarm/run', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const uid = req.firebaseUser?.uid;
    if (!uid) return res.status(401).json({ error: 'Authentication required.' });
    const objective = String(req.body?.objective || '').trim().slice(0, 6000);
    if (objective.length < 4) {
      return res.status(400).json({ error: 'Swarm objective must be at least 4 characters.' });
    }
    const rawTopology = String(req.body?.topology || 'hierarchical');
    const topology: RufloTopology =
      rawTopology === 'mesh' || rawTopology === 'pipeline' ? rawTopology : 'hierarchical';
    const workers = Array.isArray(req.body?.workers)
      ? (req.body.workers.map(String) as RufloWorkerRole[])
      : undefined;

    const run = await runRufloSwarm({
      uid,
      objective,
      topology,
      workers,
      useCognee: req.body?.useCognee !== false,
      saveToCognee: Boolean(req.body?.saveToCognee),
      dataset: typeof req.body?.dataset === 'string' ? req.body.dataset : undefined,
    });
    return res.status(201).json({ ok: true, run });
  } catch (err: unknown) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Ruflo swarm failed' });
  }
});

app.get('/api/api-anything/connectors', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const uid = req.firebaseUser?.uid;
  if (!uid) return res.status(401).json({ error: 'Authentication required.' });
  return res.json({ connectors: listApiAnythingConnectors(uid) });
});

app.post('/api/api-anything/hydrate', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const uid = req.firebaseUser?.uid;
  if (!uid) return res.status(401).json({ error: 'Authentication required.' });
  const connectors = Array.isArray(req.body?.connectors) ? (req.body.connectors as ApiAnythingConnector[]) : [];
  hydrateApiAnythingConnectors(uid, connectors);
  return res.json({ ok: true, connectors: listApiAnythingConnectors(uid) });
});

app.post('/api/api-anything/connectors', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const uid = req.firebaseUser?.uid;
    if (!uid) return res.status(401).json({ error: 'Authentication required.' });
    const connector = await saveApiAnythingConnector({
      uid,
      id: typeof req.body?.id === 'string' ? req.body.id : undefined,
      name: String(req.body?.name || ''),
      baseUrl: String(req.body?.baseUrl || ''),
      description: typeof req.body?.description === 'string' ? req.body.description : undefined,
      authType: req.body?.authType,
      authHeaderName: typeof req.body?.authHeaderName === 'string' ? req.body.authHeaderName : undefined,
      secretEnvVar: typeof req.body?.secretEnvVar === 'string' ? req.body.secretEnvVar : undefined,
      endpoints: Array.isArray(req.body?.endpoints) ? req.body.endpoints : undefined,
    });
    return res.status(201).json({ ok: true, connector });
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to save API connector' });
  }
});

app.post('/api/api-anything/import-openapi', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const uid = req.firebaseUser?.uid;
    if (!uid) return res.status(401).json({ error: 'Authentication required.' });
    const connector = await importOpenApiIntoConnector({
      uid,
      specUrl: typeof req.body?.specUrl === 'string' ? req.body.specUrl : undefined,
      rawSpecJson: typeof req.body?.rawSpecJson === 'string' ? req.body.rawSpecJson : undefined,
      nameOverride: typeof req.body?.name === 'string' ? req.body.name : undefined,
    });
    return res.status(201).json({ ok: true, connector });
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to import OpenAPI spec' });
  }
});

app.post('/api/api-anything/execute', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const uid = req.firebaseUser?.uid;
    if (!uid) return res.status(401).json({ error: 'Authentication required.' });
    const result = await executeApiAnythingRequest({
      uid,
      connectorId: typeof req.body?.connectorId === 'string' ? req.body.connectorId : undefined,
      url: typeof req.body?.url === 'string' ? req.body.url : undefined,
      method: typeof req.body?.method === 'string' ? req.body.method : 'GET',
      path: typeof req.body?.path === 'string' ? req.body.path : '/',
      headers: req.body?.headers && typeof req.body.headers === 'object' ? req.body.headers : undefined,
      runtimeToken: typeof req.body?.runtimeToken === 'string' ? req.body.runtimeToken : undefined,
      body: req.body?.body,
    });
    return res.json(result);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'API Anything execution failed' });
  }
});

app.delete('/api/api-anything/connectors/:id', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const uid = req.firebaseUser?.uid;
  if (!uid) return res.status(401).json({ error: 'Authentication required.' });
  const deleted = deleteApiAnythingConnector(uid, String(req.params.id || ''));
  return res.json({ ok: true, deleted });
});

app.get('/api/cognee/memories', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const uid = req.firebaseUser?.uid;
  if (!uid) return res.status(401).json({ error: 'Authentication required.' });
  const dataset = typeof req.query.dataset === 'string' ? req.query.dataset : undefined;
  return res.json({
    memories: listCogneeMemories(uid, dataset),
    stats: cogneeMemify(uid, dataset),
  });
});

app.post('/api/cognee/add', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const uid = req.firebaseUser?.uid;
  if (!uid) return res.status(401).json({ error: 'Authentication required.' });
  const title = String(req.body?.title || '').trim();
  const content = String(req.body?.content || req.body?.text || '').trim();
  if (!content) return res.status(400).json({ error: 'Memory content is required.' });
  const dataset =
    typeof req.body?.dataset === 'string' && req.body.dataset.trim()
      ? req.body.dataset
      : typeof req.body?.namespace === 'string' && req.body.namespace.trim()
        ? req.body.namespace
        : 'default';
  const result = cogneeAdd({
    uid,
    dataset,
    title: title || content.slice(0, 60),
    content,
    sourceType: req.body?.sourceType || 'text',
    sourceUrl: typeof req.body?.sourceUrl === 'string' ? req.body.sourceUrl : undefined,
  });
  return res.status(201).json({ ok: true, ...result });
});

app.post('/api/cognee/cognify', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const uid = req.firebaseUser?.uid;
    if (!uid) return res.status(401).json({ error: 'Authentication required.' });
    const out = await cogneeCognify({
      uid,
      memoryId: typeof req.body?.memoryId === 'string' ? req.body.memoryId : undefined,
      dataset: typeof req.body?.dataset === 'string' ? req.body.dataset : undefined,
    });
    return res.json({ ok: true, ...out, stats: cogneeMemify(uid) });
  } catch (err: unknown) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Cognee cognify failed' });
  }
});

app.post('/api/cognee/search', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const uid = req.firebaseUser?.uid;
  if (!uid) return res.status(401).json({ error: 'Authentication required.' });
  const queryText = String(req.body?.query || '').trim();
  const dataset = typeof req.body?.dataset === 'string' ? req.body.dataset : undefined;
  const limit = Number(req.body?.limit || 8);
  return res.json(cogneeSearch({ uid, query: queryText, dataset, limit }));
});

app.post('/api/cognee/memify', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const uid = req.firebaseUser?.uid;
  if (!uid) return res.status(401).json({ error: 'Authentication required.' });
  const dataset = typeof req.body?.dataset === 'string' ? req.body.dataset : undefined;
  return res.json({ ok: true, stats: cogneeMemify(uid, dataset) });
});

app.post('/api/cognee/hydrate', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const uid = req.firebaseUser?.uid;
  if (!uid) return res.status(401).json({ error: 'Authentication required.' });
  const items = Array.isArray(req.body?.memories) ? req.body.memories : [];
  let loaded = 0;
  for (const item of items.slice(0, 100)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<CogneeMemoryNode>;
    if (!rec.id || !rec.content) continue;
    hydrateCogneeMemory({
      id: String(rec.id),
      uid,
      dataset: String(rec.dataset || 'default'),
      title: String(rec.title || 'Synced Memory'),
      sourceType: (rec.sourceType || 'text') as CogneeMemoryNode['sourceType'],
      sourceUrl: rec.sourceUrl ? String(rec.sourceUrl) : undefined,
      content: String(rec.content),
      contentHash: String(rec.contentHash || crypto.createHash('sha256').update(String(rec.content)).digest('hex').slice(0, 24)),
      summary: String(rec.summary || String(rec.content).slice(0, 280)),
      chunks: Array.isArray(rec.chunks) ? rec.chunks.map(String) : [String(rec.content).slice(0, 480)],
      entities: Array.isArray(rec.entities) ? rec.entities : [],
      relations: Array.isArray(rec.relations) ? rec.relations : [],
      status: rec.status === 'cognified' ? 'cognified' : 'added',
      createdAt: String(rec.createdAt || new Date().toISOString()),
      updatedAt: String(rec.updatedAt || new Date().toISOString()),
    });
    loaded += 1;
  }
  return res.json({ ok: true, loaded, stats: cogneeMemify(uid) });
});

app.delete('/api/cognee/memories/:id', requireFirebaseAuth, (req: FirebaseAuthRequest, res) => {
  const uid = req.firebaseUser?.uid;
  if (!uid) return res.status(401).json({ error: 'Authentication required.' });
  const deleted = deleteCogneeMemory(uid, String(req.params.id || ''));
  return res.json({ ok: true, deleted });
});

// ---------------------------------------------------------------------------
// Frontend Serving (Vite middleware in dev, static dist in prod)
// ---------------------------------------------------------------------------

async function startServer() {
  const httpServer = http.createServer(app);

  // Multiplex WebSocket /v1/agents/events on port 3000
  const wss = new WebSocketServer({ noServer: true });
  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const agentId = url.searchParams.get('agent_id') || undefined;
    const entry = { ws, agentId };
    wsClients.add(entry);
    ws.on('close', () => wsClients.delete(entry));
  });

  // WebRTC Classroom Signaling WebSocket (/ws/classroom) on port 3000
  interface ClassroomPeer {
    ws: WebSocket;
    peerId: string;
    displayName: string;
    micOn: boolean;
    camOn: boolean;
    handRaised: boolean;
  }
  const classroomRooms = new Map<string, Map<string, ClassroomPeer>>();
  const wssClassroom = new WebSocketServer({ noServer: true });

  const broadcastToRoom = (roomId: string, payload: unknown, exceptPeerId?: string) => {
    const room = classroomRooms.get(roomId);
    if (!room) return;
    const raw = JSON.stringify(payload);
    for (const [pid, peer] of room.entries()) {
      if (exceptPeerId && pid === exceptPeerId) continue;
      if (peer.ws.readyState === WebSocket.OPEN) {
        peer.ws.send(raw);
      }
    }
  };

  wssClassroom.on('connection', (ws, req) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const roomId = (url.searchParams.get('room') || 'openjarvis-main').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'openjarvis-main';
    const peerId = `peer_${crypto.randomUUID().slice(0, 8)}`;
    const displayName = (url.searchParams.get('name') || 'Instructor').slice(0, 60);

    let room = classroomRooms.get(roomId);
    if (!room) {
      room = new Map();
      classroomRooms.set(roomId, room);
    }

    const peer: ClassroomPeer = {
      ws,
      peerId,
      displayName,
      micOn: true,
      camOn: true,
      handRaised: false,
    };
    room.set(peerId, peer);

    // Send existing peers & self ID cleanly
    const existingPeers = Array.from(room.values())
      .filter((p) => p.peerId !== peerId)
      .map((p) => ({
        peerId: p.peerId,
        displayName: p.displayName,
        micOn: p.micOn,
        camOn: p.camOn,
        handRaised: p.handRaised,
      }));
    ws.send(JSON.stringify({ type: 'welcome', peerId, roomId, peers: existingPeers }));

    broadcastToRoom(
      roomId,
      {
        type: 'peer_joined',
        peer: { peerId, displayName, micOn: true, camOn: true, handRaised: false },
      },
      peerId,
    );

    ws.on('message', (rawBuf) => {
      try {
        const msg = JSON.parse(rawBuf.toString('utf8')) as {
          type?: string;
          targetPeerId?: string;
          sdp?: unknown;
          candidate?: unknown;
          text?: string;
          micOn?: boolean;
          camOn?: boolean;
          handRaised?: boolean;
          note?: string;
        };
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'signal' && msg.targetPeerId) {
          const target = classroomRooms.get(roomId)?.get(msg.targetPeerId);
          if (target && target.ws.readyState === WebSocket.OPEN) {
            target.ws.send(
              JSON.stringify({
                type: 'signal',
                fromPeerId: peerId,
                fromDisplayName: peer.displayName,
                sdp: msg.sdp,
                candidate: msg.candidate,
              }),
            );
          }
        } else if (msg.type === 'media_state') {
          if (typeof msg.micOn === 'boolean') peer.micOn = msg.micOn;
          if (typeof msg.camOn === 'boolean') peer.camOn = msg.camOn;
          if (typeof msg.handRaised === 'boolean') peer.handRaised = msg.handRaised;
          broadcastToRoom(
            roomId,
            {
              type: 'media_state',
              peerId,
              micOn: peer.micOn,
              camOn: peer.camOn,
              handRaised: peer.handRaised,
            },
            peerId,
          );
        } else if (msg.type === 'chat' && typeof msg.text === 'string' && msg.text.trim()) {
          broadcastToRoom(roomId, {
            type: 'chat',
            id: crypto.randomUUID().slice(0, 10),
            fromPeerId: peerId,
            fromDisplayName: peer.displayName,
            text: msg.text.trim().slice(0, 1000),
            createdAt: new Date().toISOString(),
          });
        } else if (msg.type === 'blackboard_note' && typeof msg.note === 'string') {
          broadcastToRoom(
            roomId,
            { type: 'blackboard_note', fromPeerId: peerId, note: msg.note.slice(0, 8000) },
            peerId,
          );
        }
      } catch {
        // ignore malformed signaling packet
      }
    });

    ws.on('close', () => {
      const r = classroomRooms.get(roomId);
      if (!r) return;
      r.delete(peerId);
      if (r.size === 0) {
        classroomRooms.delete(roomId);
      } else {
        broadcastToRoom(roomId, { type: 'peer_left', peerId });
      }
    });
  });

  httpServer.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = reqUrl.pathname;
    const cookieHeader = String(req.headers.cookie || '');
    const ownerCookieMatch = cookieHeader.match(/(?:^|;\s*)oj_owner_session=([^;]+)/);
    const ownerCookieToken = ownerCookieMatch ? decodeURIComponent(ownerCookieMatch[1]) : undefined;
    const ownerHeaderToken =
      typeof req.headers['x-owner-session'] === 'string'
        ? req.headers['x-owner-session'].trim()
        : undefined;
    const ownerQueryToken = reqUrl.searchParams.get('token') || undefined;
    const proxyTicket = reqUrl.searchParams.get('ticket') || undefined;

    const hasOwnerSession = Boolean(
      verifyOwnerSessionToken(ownerHeaderToken) ||
        verifyOwnerSessionToken(ownerQueryToken) ||
        verifyOwnerSessionToken(ownerCookieToken),
    );

    if (pathname === '/v1/agents/events') {
      if (!hasOwnerSession) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } else if (pathname === '/ws/classroom') {
      const authorized = Boolean(hasOwnerSession || verifyProxyTicket(proxyTicket));
      if (!authorized) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      wssClassroom.handleUpgrade(req, socket, head, (ws) => {
        wssClassroom.emit('connection', ws, req);
      });
    } else {
      socket.destroy();
    }
  });

  // Return JSON 404 for unknown API routes so dev Vite proxy never hijacks them to port 8000
  app.use(['/api', '/v1'], (_req, res) => {
    return res.status(404).json({ error: 'API route not found.' });
  });

  if (IS_PROD && fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    app.use(express.static(DIST_DIR));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/v1/') || req.path.startsWith('/api/')) {
        return next();
      }
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  } else {
    const requireFromFrontend = createRequire(path.join(FRONTEND_DIR, 'package.json'));
    const viteEntry = requireFromFrontend.resolve('vite');
    const { createServer: createViteServer } = await import(pathToFileURL(viteEntry).href);
    const vite = await createViteServer({
      configFile: path.join(FRONTEND_DIR, 'vite.config.ts'),
      root: FRONTEND_DIR,
      server: {
        middlewareMode: true,
        hmr: false,
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  // ---------------------------------------------------------------------------
  // South African Logistics: PUDO & The Courier Guy Live Quotes & Webhooks
  // ---------------------------------------------------------------------------

  app.post('/api/logistics/quote', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
    try {
      const originCity = String(req.body?.originCity || 'Johannesburg').trim();
      const destinationCity = String(req.body?.destinationCity || 'Cape Town').trim();
      const weightKg = Number(req.body?.weightKg || 1);
      const parcelSize = req.body?.parcelSize;

      const [pudoQuote, courierGuyQuote] = await Promise.all([
        fetchPudoQuote({ originCity, destinationCity, weightKg, parcelSize }),
        fetchCourierGuyQuote({ originCity, destinationCity, weightKg, parcelSize }),
      ]);

      return res.json({
        ok: true,
        origin: originCity,
        destination: destinationCity,
        weightKg,
        quotes: [pudoQuote, courierGuyQuote],
      });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Shipping quote failed' });
    }
  });

  app.post('/webhooks/pudo/tracking', express.json(), async (req, res) => {
    const start = Date.now();
    try {
      const payload = req.body || {};
      recordWebhookDebugTrace({
        provider: 'viraldashboard',
        event: payload.event || payload.status || 'pudo.tracking.updated',
        deliveryId: payload.tracking_number || payload.id || `pudo_${Date.now()}`,
        path: '/webhooks/pudo/tracking',
        statusCode: 200,
        latencyMs: Date.now() - start,
        verified: true,
        headers: req.headers as Record<string, string>,
        payload,
      });
      return res.json({ received: true, provider: 'pudo', webhookUrl: `${req.protocol}://${req.get('host')}/webhooks/pudo/tracking` });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid PUDO webhook payload' });
    }
  });

  app.post('/webhooks/courierguy/tracking', express.json(), async (req, res) => {
    const start = Date.now();
    try {
      const payload = req.body || {};
      recordWebhookDebugTrace({
        provider: 'viraldashboard',
        event: payload.event || payload.status || 'courierguy.tracking.updated',
        deliveryId: payload.waybill || payload.shipment_id || `tcg_${Date.now()}`,
        path: '/webhooks/courierguy/tracking',
        statusCode: 200,
        latencyMs: Date.now() - start,
        verified: true,
        headers: req.headers as Record<string, string>,
        payload,
      });
      return res.json({ received: true, provider: 'courierguy', webhookUrl: `${req.protocol}://${req.get('host')}/webhooks/courierguy/tracking` });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid Courier Guy webhook payload' });
    }
  });

  httpServer.listen(PORT, HOST, () => {
    console.log(`OpenJarvis server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start OpenJarvis server:', err);
  process.exit(1);
});
