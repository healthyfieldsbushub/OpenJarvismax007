import { useState, useEffect, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  Webhook,
  RefreshCw,
  Copy,
  Check,
  Trash2,
  Play,
  ShieldCheck,
  Globe,
  Plus,
  Send,
  KeyRound,
  Activity,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  BookOpen,
  Search,
  Cpu,
  Loader2,
  ArrowUpRight,
  Truck,
} from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { ownerFetch } from '../lib/ownerSession';
import { buildOptionalAuthHeaders } from '../lib/authHeaders';
import { ConfirmActionModal } from '../components/ConfirmActionModal';
import { WebhookDebugger, type WebhookDebugEvent } from '../components/WebhookDebugger';

type WebhookProvider = 'viraldashboard' | 'anychat' | 'dialora' | 'manus' | 'classin';
type KnowledgeFilter = 'all' | WebhookProvider | 'onemin' | 'security' | 'routing';
type AiAssistAction =
  | 'audit_all_webhooks'
  | 'diagnose_payload'
  | 'verify_signature_guide'
  | 'design_automation';

interface WebhookEventItem {
  event: string;
  category: string;
  description: string;
}

interface ProviderOverview {
  id: WebhookProvider;
  name: string;
  authScheme: string;
  apiConfigured: boolean;
  webhookSecretConfigured: boolean;
  envVars: string[];
  docsUrl: string;
  eventsCount: number;
  events: WebhookEventItem[];
  deliveriesCount: number;
  receiverPath: string;
  liveUrl: string;
  productionUrl: string;
}

interface WebhooksOverviewResponse {
  productionOrigin: string;
  stats: {
    totalDeliveries: number;
    verifiedCount: number;
    simulatedCount: number;
    byProvider: Record<WebhookProvider, number>;
  };
  providers: ProviderOverview[];
}

interface WebhookKnowledgeDoc {
  id: string;
  provider: Exclude<KnowledgeFilter, 'all'>;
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

interface ViralDashboardStatus {
  apiConfigured: boolean;
  webhookSecretConfigured: boolean;
  apiBase: string;
  appUrl: string;
  docsUrl: string;
  receiverPath: string;
  envVars: string[];
  events: WebhookEventItem[];
}

interface AnyChatStatus {
  apiConfigured: boolean;
  webhookSecretConfigured: boolean;
  apiBase: string;
  appUrl: string;
  docsUrl: string;
  apiDocsUrl: string;
  receiverPath: string;
  envVars: string[];
  events: WebhookEventItem[];
}

interface CapturedWebhookLog {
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

interface IntegrationsSummary {
  services: {
    googleMaps: { configured: boolean };
    proagriMail: { configured: boolean };
    dialora: { configured: boolean };
    dialoraWebhook?: { configured: boolean; webhookSecretConfigured: boolean };
    manusWebhook?: { configured: boolean; apiConfigured: boolean; webhookSecretConfigured: boolean };
    classinWebhook?: { configured: boolean; apiConfigured: boolean; webhookSecretConfigured: boolean };
    onemin?: { configured: boolean };
    telegram: { configured: boolean };
    classin: { configured: boolean };
    voov: { configured: boolean };
    viralDashboard: { configured: boolean; apiConfigured: boolean; webhookSecretConfigured: boolean };
    anychat: { configured: boolean; apiConfigured: boolean; webhookSecretConfigured: boolean };
  };
}

interface AiAssistResult {
  action: AiAssistAction;
  provider: string;
  matchedDocsCount: number;
  model: string;
  totalLatencyMs: number;
  content: string;
}

export function WebhooksHubPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, getIdToken } = useAuth();

  const authFetch = useCallback(
    async (url: string, init?: RequestInit) => {
      const headers = await buildOptionalAuthHeaders(getIdToken, {
        'Content-Type': 'application/json',
        ...((init?.headers as Record<string, string> | undefined) || {}),
      });
      const res = await ownerFetch(url, {
        ...init,
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || data.message || `Request failed (${res.status})`);
      }
      return data;
    },
    [getIdToken],
  );

  const initialTab = searchParams.get('tab');
  const validInitialTab =
    initialTab === 'overview' ||
    initialTab === 'debugger' ||
    initialTab === 'knowledge' ||
    initialTab === 'viraldashboard' ||
    initialTab === 'anychat' ||
    initialTab === 'logistics' ||
    initialTab === 'secrets' ||
    initialTab === 'inbox'
      ? initialTab
      : 'overview';

  const [activeTab, setActiveTab] = useState<
    'overview' | 'debugger' | 'knowledge' | 'viraldashboard' | 'anychat' | 'logistics' | 'secrets' | 'inbox'
  >(validInitialTab);

  const [overview, setOverview] = useState<WebhooksOverviewResponse | null>(null);
  const [vdStatus, setVdStatus] = useState<ViralDashboardStatus | null>(null);
  const [acStatus, setAcStatus] = useState<AnyChatStatus | null>(null);
  const [integrations, setIntegrations] = useState<IntegrationsSummary | null>(null);
  const [logs, setLogs] = useState<CapturedWebhookLog[]>([]);
  const [logFilter, setLogFilter] = useState<'all' | WebhookProvider>('all');

  // AI Webhook Knowledge Base state
  const [knowledgeDocs, setKnowledgeDocs] = useState<WebhookKnowledgeDoc[]>([]);
  const [knowledgeQuery, setKnowledgeQuery] = useState('');
  const [knowledgeCategory, setKnowledgeCategory] = useState<KnowledgeFilter>('all');
  const [knowledgeLoading, setKnowledgeLoading] = useState(false);

  // Tri-Model AI Webhook Copilot state
  const [aiAction, setAiAction] = useState<AiAssistAction>('audit_all_webhooks');
  const [aiProvider, setAiProvider] = useState<'all' | WebhookProvider>('all');
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiPayload, setAiPayload] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiResult, setAiResult] = useState<AiAssistResult | null>(null);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // ViralDashboard subscription state
  const [vdWebhooks, setVdWebhooks] = useState<Array<Record<string, unknown>>>([]);
  const [vdLiveEvents, setVdLiveEvents] = useState<string[]>([]);
  const [newVdUrl, setNewVdUrl] = useState(() => `${window.location.origin}/webhooks/viraldashboard`);
  const [newVdDesc, setNewVdDesc] = useState('OpenJarvis Production Listener');
  const [selectedVdEvents, setSelectedVdEvents] = useState<string[]>([
    'post.published',
    'post.failed',
    'account.connected',
  ]);
  const [vdOneTimeSecret, setVdOneTimeSecret] = useState<string | null>(null);

  // AnyChat API explorer, webhook subscriptions & outbound actions state
  const [acWebhooks, setAcWebhooks] = useState<Array<Record<string, unknown>>>([]);
  const [newAcUrl, setNewAcUrl] = useState(() => `${window.location.origin}/webhooks/anychat`);
  const [selectedAcEvents, setSelectedAcEvents] = useState<string[]>([
    'message.received',
    'whatsapp.incoming',
    'conversation.created',
    'flow.triggered',
  ]);
  const [acSelfTestResult, setAcSelfTestResult] = useState<string>('');
  const [acMethod, setAcMethod] = useState<'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'>('GET');
  const [acPath, setAcPath] = useState('/v1/webhooks');
  const [acAuthMode, setAcAuthMode] = useState<'both' | 'x-api-key' | 'bearer'>('both');
  const [acBody, setAcBody] = useState(
    '{\n  "url": "",\n  "events": ["message.received", "conversation.created"]\n}',
  );
  const [acResponse, setAcResponse] = useState<string>('');
  const [acEventSearch, setAcEventSearch] = useState('');
  const [acEventCategory, setAcEventCategory] = useState('all');

  // AnyChat AI Draft Reply & Send Message
  const [acConversationId, setAcConversationId] = useState('');
  const [acChannel, setAcChannel] = useState('whatsapp');
  const [acCustomerName, setAcCustomerName] = useState('');
  const [acCustomerMsg, setAcCustomerMsg] = useState('');
  const [acReplyText, setAcReplyText] = useState('');
  const [acContactName, setAcContactName] = useState('');
  const [acContactPhone, setAcContactPhone] = useState('');
  const [acContactEmail, setAcContactEmail] = useState('');
  const [acFlowId, setAcFlowId] = useState('');
  const [acFlowContactId, setAcFlowContactId] = useState('');
  const [acActionOutput, setAcActionOutput] = useState('');

  // Secrets & Meta Token Login state
  const [secretsList, setSecretsList] = useState<Array<{ key: string; configured: boolean; preview: string }>>([]);
  const [newSecretKey, setNewSecretKey] = useState('');
  const [newSecretValue, setNewSecretValue] = useState('');
  const [metaAccessTokenInput, setMetaAccessTokenInput] = useState('');
  const [metaAppIdInput, setMetaAppIdInput] = useState('');
  const [metaAppSecretInput, setMetaAppSecretInput] = useState('');
  const [metaPullResult, setMetaPullResult] = useState<any>(null);

  // Logistics state for PUDO & The Courier Guy
  const [originCity, setOriginCity] = useState('Johannesburg');
  const [destinationCity, setDestinationCity] = useState('Cape Town');
  const [weightKg, setWeightKg] = useState('2.0');
  const [shippingQuotes, setShippingQuotes] = useState<Array<{ provider: string; serviceName: string; priceZar: number; estimatedDays: number; trackingUrl: string; ok: boolean }>>([]);
  const [logisticsBusy, setLogisticsBusy] = useState(false);

  const handleFetchShippingQuotes = async () => {
    setLogisticsBusy(true);
    setNotice(null);
    try {
      const data = await authFetch('/api/logistics/quote', {
        method: 'POST',
        body: JSON.stringify({ originCity: originCity.trim(), destinationCity: destinationCity.trim(), weightKg: Number(weightKg) || 1 }),
      });
      setShippingQuotes(data.quotes || []);
      setNotice({ type: 'ok', text: `Fetched live shipping rates for ${weightKg}kg from ${originCity} to ${destinationCity}.` });
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to fetch shipping rates' });
    } finally {
      setLogisticsBusy(false);
    }
  };

  const loadSecrets = useCallback(async () => {
    try {
      const data = await authFetch('/api/secrets');
      if (data?.secrets) setSecretsList(data.secrets);
    } catch {}
  }, [authFetch]);

  useEffect(() => {
    void loadSecrets();
  }, [loadSecrets]);

  const handleSaveSecret = async () => {
    if (!newSecretKey.trim()) return;
    setBusy(true);
    try {
      await authFetch('/api/secrets', {
        method: 'POST',
        body: JSON.stringify({ key: newSecretKey.trim(), value: newSecretValue.trim() }),
      });
      setNewSecretKey('');
      setNewSecretValue('');
      await loadSecrets();
      setNotice({ type: 'ok', text: 'Secret saved successfully.' });
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save secret' });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSecret = async (key: string) => {
    setBusy(true);
    try {
      await authFetch(`/api/secrets/${encodeURIComponent(key)}`, { method: 'DELETE' });
      await loadSecrets();
      setNotice({ type: 'ok', text: `Deleted secret ${key}.` });
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to delete secret' });
    } finally {
      setBusy(false);
    }
  };

  const handleMetaTokenLogin = async () => {
    if (!metaAccessTokenInput.trim()) {
      setNotice({ type: 'err', text: 'Enter your Meta Access Token first.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const data = await authFetch('/api/oauth/meta/token-login', {
        method: 'POST',
        body: JSON.stringify({
          accessToken: metaAccessTokenInput.trim(),
          appId: metaAppIdInput.trim() || undefined,
          appSecret: metaAppSecretInput.trim() || undefined,
        }),
      });
      setMetaPullResult(data);
      await loadSecrets();
      setNotice({ type: 'ok', text: data.message || 'Meta token login & asset pull successful!' });
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Meta token login failed' });
    } finally {
      setBusy(false);
    }
  };

  // Verify all integrations state
  const [verifyResults, setVerifyResults] = useState<
    Record<string, { configured: boolean; ok: boolean; detail: string }> | null
  >(null);

  // Confirmation modal
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    destructive?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const vdReceiverUrl = `${window.location.origin}/webhooks/viraldashboard`;
  const acReceiverUrl = `${window.location.origin}/webhooks/anychat`;

  const loadStatuses = useCallback(async () => {
    try {
      const [ovRes, vdRes, acRes, intRes] = await Promise.all([
        ownerFetch('/api/webhooks/overview'),
        ownerFetch('/api/viraldashboard/status'),
        ownerFetch('/api/anychat/status'),
        ownerFetch('/api/integrations/status'),
      ]);
      if (ovRes.ok) setOverview(await ovRes.json());
      if (vdRes.ok) setVdStatus(await vdRes.json());
      if (acRes.ok) setAcStatus(await acRes.json());
      if (intRes.ok) setIntegrations(await intRes.json());
    } catch {
      // ignore transient errors
    }
  }, []);

  const loadKnowledge = useCallback(async (q: string, category: KnowledgeFilter) => {
    setKnowledgeLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (category !== 'all') params.set('provider', category);
      const res = await ownerFetch(`/api/webhooks/knowledge?${params.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as { docs?: WebhookKnowledgeDoc[] };
        setKnowledgeDocs(Array.isArray(data.docs) ? data.docs : []);
      }
    } catch {
      // ignore transient errors
    } finally {
      setKnowledgeLoading(false);
    }
  }, []);

  const loadLogs = useCallback(async () => {
    try {
      const headers = await buildOptionalAuthHeaders(getIdToken);
      const q = logFilter === 'all' ? '' : `?provider=${encodeURIComponent(logFilter)}`;
      const res = await ownerFetch(`/api/webhooks/logs${q}`, {
        headers,
      });
      if (res.ok) {
        const data = await res.json();
        setLogs(Array.isArray(data.logs) ? data.logs : []);
      }
    } catch {
      // ignore
    }
  }, [getIdToken, logFilter]);

  useEffect(() => {
    void loadStatuses();
  }, [loadStatuses]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadKnowledge(knowledgeQuery, knowledgeCategory);
    }, 150);
    return () => clearTimeout(t);
  }, [knowledgeQuery, knowledgeCategory, loadKnowledge]);

  const selectTab = (
    tabId: 'overview' | 'debugger' | 'knowledge' | 'viraldashboard' | 'anychat' | 'logistics' | 'secrets' | 'inbox',
  ) => {
    setActiveTab(tabId);
    setSearchParams(tabId === 'overview' ? {} : { tab: tabId });
  };

  const copyText = (key: string, text: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const openInBrowser = (url: string) => {
    navigate(`/browser?url=${encodeURIComponent(url)}`);
  };



  const handleFetchVdWebhooks = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const data = await authFetch('/api/viraldashboard/webhooks');
      const list = Array.isArray(data.data) ? data.data : Array.isArray(data) ? data : [];
      setVdWebhooks(list);
      setNotice({ type: 'ok', text: `Loaded ${list.length} ViralDashboard webhook subscription(s).` });
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Unable to fetch ViralDashboard webhooks' });
    } finally {
      setBusy(false);
    }
  };

  const handleSyncVdEvents = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const data = await authFetch('/api/viraldashboard/webhook-events');
      const list = Array.isArray(data.data)
        ? data.data.map((e: unknown) =>
            typeof e === 'string'
              ? e
              : String((e as { name?: string; event?: string }).name || (e as { event?: string }).event || ''),
          )
        : [];
      setVdLiveEvents(list.filter(Boolean));
      setNotice({ type: 'ok', text: `Synced ${list.length} live ViralDashboard webhook event names.` });
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Unable to sync event list' });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateVdWebhook = () => {
    setConfirmState({
      open: true,
      title: 'Register ViralDashboard Webhook',
      description: `Create a live webhook subscription sending ${selectedVdEvents.length} event(s) to ${newVdUrl}? ViralDashboard returns the signing secret (whsec_...) only once.`,
      confirmLabel: 'Create Subscription',
      onConfirm: async () => {
        setBusy(true);
        setNotice(null);
        try {
          const data = await authFetch('/api/viraldashboard/webhooks', {
            method: 'POST',
            body: JSON.stringify({
              url: newVdUrl,
              events: selectedVdEvents,
              description: newVdDesc,
            }),
          });
          const createdSecret = data?.data?.secret || data?.secret || null;
          if (createdSecret) setVdOneTimeSecret(String(createdSecret));
          setNotice({ type: 'ok', text: 'ViralDashboard webhook subscription created.' });
          await handleFetchVdWebhooks();
        } catch (err: unknown) {
          setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create webhook' });
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const handleDeleteVdWebhook = (id: string) => {
    setConfirmState({
      open: true,
      title: 'Delete ViralDashboard Webhook',
      description: `Permanently delete webhook subscription #${id}? Event deliveries to this endpoint will stop immediately.`,
      confirmLabel: 'Delete Webhook',
      destructive: true,
      onConfirm: async () => {
        setBusy(true);
        try {
          await authFetch(`/api/viraldashboard/webhooks/${encodeURIComponent(id)}`, { method: 'DELETE' });
          setNotice({ type: 'ok', text: `Deleted webhook #${id}.` });
          await handleFetchVdWebhooks();
        } catch (err: unknown) {
          setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Delete failed' });
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const handleSimulateWebhook = async (provider: WebhookProvider, eventName: string) => {
    setBusy(true);
    setNotice(null);
    try {
      await authFetch('/api/webhooks/simulate', {
        method: 'POST',
        body: JSON.stringify({
          provider,
          event: eventName,
        }),
      });
      await Promise.all([loadLogs(), loadStatuses()]);
      setNotice({
        type: 'ok',
        text: `Recorded simulated ${provider} event "${eventName}" in the unified Delivery Inbox.`,
      });
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Simulation failed' });
    } finally {
      setBusy(false);
    }
  };

  const handleRunAiCopilot = async (overrides?: {
    action?: AiAssistAction;
    provider?: 'all' | WebhookProvider;
    question?: string;
    payload?: string;
  }) => {
    setAiBusy(true);
    setNotice(null);
    const runAction = overrides?.action ?? aiAction;
    const runProvider = overrides?.provider ?? aiProvider;
    const runQuestion = overrides?.question ?? aiQuestion;
    const runPayload = overrides?.payload ?? aiPayload;
    try {
      const data = await authFetch('/api/webhooks/ai-assist', {
        method: 'POST',
        body: JSON.stringify({
          action: runAction,
          provider: runProvider,
          question: runQuestion,
          payload: runPayload,
        }),
      });
      setAiResult({
        action: runAction,
        provider: runProvider,
        matchedDocsCount: Number(data.matchedDocsCount || 0),
        model: String(data.run?.synthesis?.model || 'Tri-Model Subagents'),
        totalLatencyMs: Number(data.run?.totalLatencyMs || 0),
        content: String(data.run?.synthesis?.content || ''),
      });
      setNotice({ type: 'ok', text: 'AI Webhook Copilot analysis completed.' });
    } catch (err: unknown) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'AI Webhook Copilot request failed',
      });
    } finally {
      setAiBusy(false);
    }
  };

  const handleDiagnoseCapturedLog = (log: CapturedWebhookLog) => {
    const serialized = JSON.stringify(
      {
        provider: log.provider,
        event: log.event,
        deliveryId: log.deliveryId,
        verified: log.verified,
        simulated: log.simulated,
        headers: log.headers,
        payload: log.payload,
      },
      null,
      2,
    );
    setAiAction('diagnose_payload');
    setAiProvider(log.provider);
    setAiPayload(serialized);
    setAiQuestion(
      `Diagnose this ${log.provider} "${log.event}" delivery, verify signature/replay compliance, and confirm ZW/MZ/ZA routing.`,
    );
    setActiveTab('knowledge');
    if (user) {
      void handleRunAiCopilot({
        action: 'diagnose_payload',
        provider: log.provider,
        payload: serialized,
        question: `Diagnose this ${log.provider} "${log.event}" delivery, verify signature/replay compliance, and confirm ZW/MZ/ZA routing.`,
      });
    }
  };

  const handleDiagnoseDebugTrace = (trace: WebhookDebugEvent) => {
    const serialized = JSON.stringify(
      {
        provider: trace.provider,
        event: trace.event,
        statusCode: trace.statusCode,
        latencyMs: trace.latencyMs,
        schemaHash: trace.schema.signatureHash,
        schemaDrift: trace.schema.driftFromPrevious,
        headers: trace.headers,
        payload: trace.payload,
      },
      null,
      2,
    );
    const prompt = `Diagnose this ${trace.provider} "${trace.event}" webhook trace (HTTP ${trace.statusCode}, ${trace.latencyMs}ms, schema #${trace.schema.signatureHash}), explain any schema drift, and confirm routing compliance.`;
    setAiAction('diagnose_payload');
    setAiProvider(trace.provider);
    setAiPayload(serialized);
    setAiQuestion(prompt);
    setActiveTab('knowledge');
    if (user) {
      void handleRunAiCopilot({
        action: 'diagnose_payload',
        provider: trace.provider,
        payload: serialized,
        question: prompt,
      });
    }
  };

  const executeAnyChatRequest = async () => {
    setBusy(true);
    setNotice(null);
    try {
      let parsedBody: unknown = undefined;
      if (acMethod !== 'GET' && acBody.trim()) {
        parsedBody = JSON.parse(acBody);
      }
      const data = await authFetch('/api/anychat/proxy', {
        method: 'POST',
        body: JSON.stringify({
          method: acMethod,
          path: acPath,
          authMode: acAuthMode,
          body: parsedBody,
        }),
      });
      setAcResponse(JSON.stringify(data, null, 2));
      setNotice({ type: 'ok', text: `AnyChat ${acMethod} ${acPath} succeeded.` });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'AnyChat request failed';
      setAcResponse(JSON.stringify({ error: msg }, null, 2));
      setNotice({ type: 'err', text: msg });
    } finally {
      setBusy(false);
    }
  };

  const handleRunAnyChatApi = () => {
    if (acMethod === 'GET') {
      void executeAnyChatRequest();
      return;
    }
    setConfirmState({
      open: true,
      title: `Confirm AnyChat ${acMethod} Request`,
      description: `Send ${acMethod} ${acPath} to ${acStatus?.apiBase || 'AnyChat API'} using your server-side ANYCHAT_API_KEY?`,
      confirmLabel: `Send ${acMethod}`,
      destructive: acMethod === 'DELETE',
      onConfirm: executeAnyChatRequest,
    });
  };

  const handleDraftAnyChatReply = async () => {
    if (!acCustomerMsg.trim()) {
      setNotice({ type: 'err', text: 'Enter the customer enquiry message first so AI can draft a Golden Rule reply.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const data = await authFetch('/api/anychat/draft-reply', {
        method: 'POST',
        body: JSON.stringify({
          customerName: acCustomerName.trim() || 'Customer',
          channel: acChannel,
          message: acCustomerMsg.trim(),
        }),
      });
      if (data.draft) setAcReplyText(String(data.draft));
      setAcActionOutput(JSON.stringify(data, null, 2));
      setNotice({
        type: 'ok',
        text: `Drafted ${data.country || 'ZA'} Golden-Rule compliant reply for ${acChannel}.`,
      });
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Unable to draft AnyChat reply' });
    } finally {
      setBusy(false);
    }
  };

  const handleSendAnyChatMessage = async () => {
    if (!acConversationId.trim() || !acReplyText.trim()) {
      setNotice({ type: 'err', text: 'Enter both Conversation ID and message text before sending.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const data = await authFetch('/api/anychat/send-message', {
        method: 'POST',
        body: JSON.stringify({
          conversationId: acConversationId.trim(),
          channel: acChannel,
          text: acReplyText.trim(),
        }),
      });
      setAcActionOutput(JSON.stringify(data, null, 2));
      setNotice({ type: 'ok', text: `Sent AnyChat message to conversation ${acConversationId.trim()}.` });
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Unable to send AnyChat message' });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateAnyChatContact = async () => {
    if (!acContactName.trim() && !acContactPhone.trim() && !acContactEmail.trim()) {
      setNotice({ type: 'err', text: 'Enter a contact name, phone, or email.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const data = await authFetch('/api/anychat/contacts', {
        method: 'POST',
        body: JSON.stringify({
          name: acContactName.trim(),
          phone: acContactPhone.trim(),
          email: acContactEmail.trim(),
        }),
      });
      setAcActionOutput(JSON.stringify(data, null, 2));
      setNotice({ type: 'ok', text: 'Submitted AnyChat contact record.' });
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Unable to create AnyChat contact' });
    } finally {
      setBusy(false);
    }
  };

  const handleTriggerAnyChatFlow = async () => {
    if (!acFlowId.trim()) {
      setNotice({ type: 'err', text: 'Enter an AnyChat Flow ID to trigger.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const data = await authFetch('/api/anychat/flows/trigger', {
        method: 'POST',
        body: JSON.stringify({
          flowId: acFlowId.trim(),
          contactId: acFlowContactId.trim() || undefined,
        }),
      });
      setAcActionOutput(JSON.stringify(data, null, 2));
      setNotice({ type: 'ok', text: `Triggered AnyChat flow ${acFlowId.trim()}.` });
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Unable to trigger AnyChat flow' });
    } finally {
      setBusy(false);
    }
  };

  const handleClearLogs = () => {
    setConfirmState({
      open: true,
      title: 'Clear Captured Webhook Logs',
      description: 'Remove captured webhook delivery logs from the server buffer?',
      confirmLabel: 'Clear Logs',
      destructive: true,
      onConfirm: async () => {
        setBusy(true);
        try {
          const q = logFilter === 'all' ? '' : `?provider=${encodeURIComponent(logFilter)}`;
          await authFetch(`/api/webhooks/logs${q}`, { method: 'DELETE' });
          await Promise.all([loadLogs(), loadStatuses()]);
          setNotice({ type: 'ok', text: 'Webhook logs cleared.' });
        } catch (err: unknown) {
          setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Unable to clear logs' });
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const handleVerifyAllSecrets = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const data = await authFetch('/api/integrations/verify', { method: 'POST', body: '{}' });
      setVerifyResults(data.results || {});
      setNotice({ type: 'ok', text: 'Live secret connectivity verification finished.' });
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Verification failed' });
    } finally {
      setBusy(false);
    }
  };

  const handleFetchAcWebhooks = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const data = await authFetch('/api/anychat/webhooks');
      const list = Array.isArray(data?.data)
        ? data.data
        : Array.isArray(data?.webhooks)
          ? data.webhooks
          : Array.isArray(data)
            ? data
            : [];
      setAcWebhooks(list);
      setNotice({ type: 'ok', text: `Loaded ${list.length} AnyChat webhook subscription(s).` });
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Unable to fetch AnyChat webhooks' });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateAcWebhook = () => {
    setConfirmState({
      open: true,
      title: 'Create AnyChat.one Webhook',
      description: `Register a new AnyChat.one webhook sending ${selectedAcEvents.length} event(s) to ${newAcUrl}?`,
      confirmLabel: 'Create Webhook',
      onConfirm: async () => {
        setBusy(true);
        setNotice(null);
        try {
          const data = await authFetch('/api/anychat/webhooks', {
            method: 'POST',
            body: JSON.stringify({
              url: newAcUrl.trim(),
              events: selectedAcEvents,
            }),
          });
          setAcSelfTestResult(JSON.stringify(data, null, 2));
          setNotice({ type: 'ok', text: 'AnyChat.one webhook subscription created.' });
          await handleFetchAcWebhooks();
        } catch (err: unknown) {
          setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create AnyChat webhook' });
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const handleDeleteAcWebhook = (id: string) => {
    setConfirmState({
      open: true,
      title: 'Delete AnyChat.one Webhook',
      description: `Delete AnyChat webhook subscription #${id}?`,
      confirmLabel: 'Delete Webhook',
      destructive: true,
      onConfirm: async () => {
        setBusy(true);
        try {
          await authFetch(`/api/anychat/webhooks/${encodeURIComponent(id)}`, { method: 'DELETE' });
          setNotice({ type: 'ok', text: `Deleted AnyChat webhook #${id}.` });
          await handleFetchAcWebhooks();
        } catch (err: unknown) {
          setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Delete failed' });
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const handleRunLiveAnyChatTest = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const data = await authFetch('/api/webhooks/test-anychat', {
        method: 'POST',
        body: JSON.stringify({ event: 'whatsapp.incoming' }),
      });
      setAcSelfTestResult(JSON.stringify(data, null, 2));
      await Promise.all([loadLogs(), loadStatuses()]);
      setNotice({
        type: 'ok',
        text: `Live signed AnyChat HMAC-SHA256 test succeeded (HTTP ${data.status || 200}, ${data.latencyMs || 0}ms).`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Live AnyChat webhook test failed';
      setAcSelfTestResult(JSON.stringify({ ok: false, error: msg }, null, 2));
      setNotice({ type: 'err', text: msg });
    } finally {
      setBusy(false);
    }
  };

  const toggleAcEvent = (ev: string) => {
    setSelectedAcEvents((prev) => (prev.includes(ev) ? prev.filter((x) => x !== ev) : [...prev, ev]));
  };

  const toggleVdEvent = (ev: string) => {
    setSelectedVdEvents((prev) => (prev.includes(ev) ? prev.filter((x) => x !== ev) : [...prev, ev]));
  };

  const dialoraProvider = overview?.providers.find((p) => p.id === 'dialora');
  const manusProvider = overview?.providers.find((p) => p.id === 'manus');

  return (
    <div
      className="flex-1 h-full overflow-y-auto"
      style={{ background: 'var(--color-bg)', color: 'var(--color-text)' }}
    >
      <div className="max-w-6xl mx-auto px-6 py-7 space-y-6">
        {/* Header */}
        <header
          className="flex flex-wrap items-center justify-between gap-4 pb-5"
          style={{ borderBottom: '1px solid var(--color-border)' }}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <Webhook className="w-5 h-5 shrink-0" style={{ color: 'var(--color-accent)' }} />
              <h1 className="text-2xl font-semibold tracking-tight" style={{ color: 'var(--color-text)' }}>
                Webhooks &amp; AI Webhook Knowledge Hub
              </h1>
            </div>
            <div
              className="flex flex-wrap items-center gap-2 text-xs mt-1.5 tabular-nums"
              style={{ color: 'var(--color-text-secondary)' }}
            >
              <span>5 signed providers (ViralDashboard · AnyChat · Dialora · Manus AI v2 · ClassIn)</span>
              <span aria-hidden="true">·</span>
              <span>{overview?.stats.totalDeliveries ?? logs.length} deliveries captured</span>
              <span aria-hidden="true">·</span>
              <span>Real-time schema &amp; latency debugger</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                void loadStatuses();
                void loadLogs();
              }}
              className="px-3 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              style={{
                border: '1px solid var(--color-border)',
                color: 'var(--color-text)',
                background: 'var(--color-bg-secondary)',
              }}
            >
              <RefreshCw size={13} /> Refresh
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleVerifyAllSecrets}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              style={{ background: 'var(--color-accent)', color: '#ffffff' }}
            >
              <Activity size={13} /> Verify Secrets
            </button>
          </div>
        </header>

        {notice && (
          <div
            className="px-3.5 py-2.5 rounded-lg text-xs flex items-start gap-2"
            style={{
              background:
                notice.type === 'ok' ? 'rgba(22, 163, 74, 0.08)' : 'rgba(220, 38, 38, 0.08)',
              border:
                notice.type === 'ok'
                  ? '1px solid rgba(22, 163, 74, 0.25)'
                  : '1px solid rgba(220, 38, 38, 0.25)',
              color: notice.type === 'ok' ? '#16a34a' : '#dc2626',
            }}
          >
            {notice.type === 'ok' ? (
              <CheckCircle2 size={14} className="shrink-0 mt-0.5" />
            ) : (
              <AlertCircle size={14} className="shrink-0 mt-0.5" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        {/* Navigation Tabs */}
        <div
          className="flex flex-wrap items-center gap-1.5 p-1 rounded-lg"
          style={{
            background: 'var(--color-bg-secondary)',
            border: '1px solid var(--color-border)',
          }}
        >
          {(
            [
              { id: 'overview', label: 'All Webhooks (5)' },
              { id: 'debugger', label: 'Webhook Debugger' },
              { id: 'knowledge', label: 'AI Webhook Knowledge & Copilot' },
              { id: 'viraldashboard', label: 'ViralDashboard' },
              { id: 'anychat', label: 'AnyChat API' },
              { id: 'logistics', label: 'PUDO & Courier Guy Shipping' },
              { id: 'secrets', label: 'Secrets & Meta Token Login' },
              { id: 'inbox', label: `Delivery Inbox (${logs.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => selectTab(tab.id)}
              className="px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0"
              style={{
                background: activeTab === tab.id ? 'var(--color-accent)' : 'transparent',
                color: activeTab === tab.id ? '#ffffff' : 'var(--color-text-secondary)',
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* TAB: PUDO & Courier Guy Shipping & Tracking Webhooks */}
        {activeTab === 'logistics' && (
          <div className="space-y-6">
            <div
              className="p-5 rounded-xl border space-y-4"
              style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border)' }}
            >
              <div>
                <h2 className="text-base font-semibold flex items-center gap-2" style={{ color: 'var(--color-text)' }}>
                  <Truck size={18} style={{ color: 'var(--color-accent)' }} />
                  PUDO &amp; The Courier Guy Live Shipping &amp; Tracking Webhooks
                </h2>
                <p className="text-xs mt-1" style={{ color: 'var(--color-text-secondary)' }}>
                  Calculate live shipping prices in ZAR using integrated PUDO API (<code className="font-mono">65516682|WtzozCz...</code>) and The Courier Guy API (<code className="font-mono">f3e8e2c6...</code>).
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-medium block mb-1" style={{ color: 'var(--color-text-secondary)' }}>
                    Origin City
                  </label>
                  <input
                    type="text"
                    value={originCity}
                    onChange={(e) => setOriginCity(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg text-xs border outline-none"
                    style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium block mb-1" style={{ color: 'var(--color-text-secondary)' }}>
                    Destination City
                  </label>
                  <input
                    type="text"
                    value={destinationCity}
                    onChange={(e) => setDestinationCity(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg text-xs border outline-none"
                    style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium block mb-1" style={{ color: 'var(--color-text-secondary)' }}>
                    Weight (kg)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.1"
                    value={weightKg}
                    onChange={(e) => setWeightKg(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg text-xs border outline-none"
                    style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={logisticsBusy}
                onClick={() => void handleFetchShippingQuotes()}
                className="py-2.5 px-4 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
                style={{ background: 'var(--color-accent)', color: '#fff' }}
              >
                {logisticsBusy ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
                Get Live Shipping Prices
              </button>

              {shippingQuotes.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t" style={{ borderColor: 'var(--color-border)' }}>
                  {shippingQuotes.map((q) => (
                    <div
                      key={q.provider}
                      className="p-4 rounded-lg border space-y-2 flex flex-col justify-between"
                      style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                    >
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                            {q.provider === 'pudo' ? 'PUDO Locker Service' : 'The Courier Guy'}
                          </span>
                          <span className="text-sm font-bold" style={{ color: 'var(--color-text)' }}>
                            R {q.priceZar.toFixed(2)}
                          </span>
                        </div>
                        <div className="text-sm font-medium mt-1" style={{ color: 'var(--color-text)' }}>
                          {q.serviceName}
                        </div>
                        <div className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                          Estimated Delivery: {q.estimatedDays} business day(s)
                        </div>
                      </div>
                      <a
                        href={q.trackingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs underline inline-flex items-center gap-1 mt-2"
                        style={{ color: 'var(--color-accent)' }}
                      >
                        Tracking Portal <ExternalLink size={12} />
                      </a>
                    </div>
                  ))}
                </div>
              )}

              {/* Webhook URLs Box */}
              <div className="pt-4 border-t space-y-3" style={{ borderColor: 'var(--color-border)' }}>
                <div className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                  Tracking Webhooks Setup (Paste into PUDO &amp; Courier Guy Dashboards)
                </div>
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-medium w-28 shrink-0" style={{ color: 'var(--color-text-secondary)' }}>PUDO Webhook:</span>
                    <input
                      type="text"
                      readOnly
                      value={`${window.location.origin}/webhooks/pudo/tracking`}
                      className="flex-1 px-2.5 py-1.5 rounded text-xs font-mono border outline-none"
                      style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                    />
                    <button
                      type="button"
                      onClick={() => copyText('pudo-wh', `${window.location.origin}/webhooks/pudo/tracking`)}
                      className="px-2.5 py-1.5 rounded text-xs border cursor-pointer"
                      style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)', background: 'var(--color-bg)' }}
                    >
                      {copiedKey === 'pudo-wh' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-medium w-28 shrink-0" style={{ color: 'var(--color-text-secondary)' }}>Courier Guy:</span>
                    <input
                      type="text"
                      readOnly
                      value={`${window.location.origin}/webhooks/courierguy/tracking`}
                      className="flex-1 px-2.5 py-1.5 rounded text-xs font-mono border outline-none"
                      style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                    />
                    <button
                      type="button"
                      onClick={() => copyText('tcg-wh', `${window.location.origin}/webhooks/courierguy/tracking`)}
                      className="px-2.5 py-1.5 rounded text-xs border cursor-pointer"
                      style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)', background: 'var(--color-bg)' }}
                    >
                      {copiedKey === 'tcg-wh' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB: Secrets & Meta Token Login */}
        {activeTab === 'secrets' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Secrets Manager (Add, Edit, Delete) */}
              <div
                className="p-5 rounded-xl border space-y-4"
                style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border)' }}
              >
                <div>
                  <h2 className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--color-text)' }}>
                    <KeyRound size={16} style={{ color: 'var(--color-accent)' }} />
                    Secrets Manager (Add, Edit, Delete)
                  </h2>
                  <p className="text-xs mt-1" style={{ color: 'var(--color-text-secondary)' }}>
                    Add or update runtime environment secrets (e.g. <code className="font-mono">META_APP_ID</code>, <code className="font-mono">ACCESS_TOKEN</code>, <code className="font-mono">ANYCHAT_API_KEY</code>). Values remain strictly server-side.
                  </p>
                </div>

                <div className="space-y-2.5">
                  <input
                    type="text"
                    placeholder="Secret Key Name (e.g. META_APP_SECRET)"
                    value={newSecretKey}
                    onChange={(e) => setNewSecretKey(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg text-xs font-mono border outline-none"
                    style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                  />
                  <input
                    type="password"
                    placeholder="Secret Value / Token"
                    value={newSecretValue}
                    onChange={(e) => setNewSecretValue(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg text-xs font-mono border outline-none"
                    style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                  />
                  <button
                    type="button"
                    disabled={busy || !newSecretKey.trim()}
                    onClick={() => void handleSaveSecret()}
                    className="w-full py-2 px-3 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                    style={{ background: 'var(--color-accent)', color: '#fff' }}
                  >
                    Save / Update Secret
                  </button>
                </div>

                <div className="space-y-2 pt-2 border-t" style={{ borderColor: 'var(--color-border)' }}>
                  <div className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                    Configured Secrets ({secretsList.length})
                  </div>
                  <div className="space-y-1.5 max-h-60 overflow-y-auto">
                    {secretsList.map((s) => (
                      <div
                        key={s.key}
                        className="px-3 py-2 rounded-lg border flex items-center justify-between text-xs font-mono"
                        style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-semibold text-emerald-400 truncate">{s.key}</span>
                          <span className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>({s.preview})</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteSecret(s.key)}
                          className="p-1 rounded text-red-400 hover:bg-red-500/10 cursor-pointer shrink-0"
                          title="Delete Secret"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Meta Token Login & Asset Pull */}
              <div
                className="p-5 rounded-xl border space-y-4"
                style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border)' }}
              >
                <div>
                  <h2 className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--color-text)' }}>
                    <Globe size={16} style={{ color: '#1877F2' }} />
                    Meta Token Login &amp; Graph Asset Pull
                  </h2>
                  <p className="text-xs mt-1" style={{ color: 'var(--color-text-secondary)' }}>
                    Paste your Meta User Access Token, App ID, and App Secret below to instantly pull all your Facebook Pages, Instagram Business accounts, and WhatsApp numbers into OpenJarvis.
                  </p>
                </div>

                <div className="space-y-2.5">
                  <input
                    type="password"
                    placeholder="Meta Access Token (EAAG...)"
                    value={metaAccessTokenInput}
                    onChange={(e) => setMetaAccessTokenInput(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg text-xs font-mono border outline-none"
                    style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder="App ID (optional)"
                      value={metaAppIdInput}
                      onChange={(e) => setMetaAppIdInput(e.target.value)}
                      className="px-3 py-2 rounded-lg text-xs font-mono border outline-none"
                      style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                    />
                    <input
                      type="password"
                      placeholder="App Secret (optional)"
                      value={metaAppSecretInput}
                      onChange={(e) => setMetaAppSecretInput(e.target.value)}
                      className="px-3 py-2 rounded-lg text-xs font-mono border outline-none"
                      style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                    />
                  </div>
                  <button
                    type="button"
                    disabled={busy || !metaAccessTokenInput.trim()}
                    onClick={() => void handleMetaTokenLogin()}
                    className="w-full py-2.5 px-3 rounded-lg text-xs font-semibold bg-[#1877F2] hover:bg-[#166FE5] text-white flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Send size={13} /> Login with Token &amp; Pull All Assets
                  </button>
                </div>

                {metaPullResult && (
                  <div
                    className="p-3.5 rounded-lg border space-y-2.5 text-xs"
                    style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                  >
                    <div className="font-semibold text-emerald-400 flex items-center gap-1.5">
                      <CheckCircle2 size={14} /> Connected: {metaPullResult.profile?.name} ({metaPullResult.profile?.email || metaPullResult.profile?.id})
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center pt-1">
                      <div className="p-2 rounded border" style={{ borderColor: 'var(--color-border)' }}>
                        <div className="font-bold text-sm" style={{ color: 'var(--color-text)' }}>{metaPullResult.pages?.length || 0}</div>
                        <div className="text-[10px]" style={{ color: 'var(--color-text-secondary)' }}>Pages</div>
                      </div>
                      <div className="p-2 rounded border" style={{ borderColor: 'var(--color-border)' }}>
                        <div className="font-bold text-sm" style={{ color: 'var(--color-text)' }}>{metaPullResult.instagram?.length || 0}</div>
                        <div className="text-[10px]" style={{ color: 'var(--color-text-secondary)' }}>Instagram</div>
                      </div>
                      <div className="p-2 rounded border" style={{ borderColor: 'var(--color-border)' }}>
                        <div className="font-bold text-sm" style={{ color: 'var(--color-text)' }}>{metaPullResult.whatsapp?.length || 0}</div>
                        <div className="text-[10px]" style={{ color: 'var(--color-text-secondary)' }}>WhatsApp</div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB: Real-Time Webhook Debugger */}
        {activeTab === 'debugger' && (
          <WebhookDebugger
            user={user}
            getIdToken={getIdToken}
            onDiagnoseTrace={handleDiagnoseDebugTrace}
          />
        )}

        {/* TAB 1: Unified All Webhooks Overview */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            {/* 4-Provider Unified Signed Endpoints Grid */}
            <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(overview?.providers || []).map((prov) => (
                <div
                  key={prov.id}
                  className="p-4 rounded-lg flex flex-col justify-between gap-3.5"
                  style={{
                    background: 'var(--color-bg-secondary)',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                          {prov.name}
                        </h2>
                        <div
                          className="flex flex-wrap items-center gap-1.5 text-xs mt-1 tabular-nums"
                          style={{ color: 'var(--color-text-secondary)' }}
                        >
                          <span
                            className="font-medium"
                            style={{ color: prov.webhookSecretConfigured ? '#16a34a' : '#d97706' }}
                          >
                            {prov.webhookSecretConfigured ? 'Signing verified' : 'Signing secret needed'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{prov.eventsCount} events</span>
                          <span aria-hidden="true">·</span>
                          <span>{prov.deliveriesCount} captured</span>
                        </div>
                      </div>
                      <ShieldCheck
                        size={16}
                        className="shrink-0 mt-0.5"
                        style={{ color: prov.webhookSecretConfigured ? '#16a34a' : 'var(--color-text-tertiary)' }}
                      />
                    </div>

                    <p className="text-xs leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
                      {prov.authScheme}
                    </p>

                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          readOnly
                          aria-label={`${prov.name} live preview URL`}
                          value={prov.liveUrl || `${window.location.origin}${prov.receiverPath}`}
                          className="flex-1 px-2.5 py-1.5 rounded-md text-[11px] font-mono outline-none"
                          style={{
                            background: 'var(--color-bg)',
                            color: 'var(--color-text)',
                            border: '1px solid var(--color-border)',
                          }}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            copyText(
                              `live-${prov.id}`,
                              prov.liveUrl || `${window.location.origin}${prov.receiverPath}`,
                            )
                          }
                          className="px-2.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                          style={{
                            background: 'var(--color-bg)',
                            color: 'var(--color-text)',
                            border: '1px solid var(--color-border)',
                          }}
                        >
                          {copiedKey === `live-${prov.id}` ? (
                            <Check size={12} style={{ color: '#16a34a' }} />
                          ) : (
                            <Copy size={12} />
                          )}
                          {copiedKey === `live-${prov.id}` ? 'Copied' : 'Copy Live'}
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          readOnly
                          aria-label={`${prov.name} custom domain URL`}
                          value={prov.productionUrl}
                          className="flex-1 px-2.5 py-1 rounded-md text-[11px] font-mono outline-none"
                          style={{
                            background: 'var(--color-bg)',
                            color: 'var(--color-text-secondary)',
                            border: '1px solid var(--color-border)',
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => copyText(`prod-${prov.id}`, prov.productionUrl)}
                          className="px-2.5 py-1 rounded-md text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                          style={{
                            background: 'var(--color-bg)',
                            color: 'var(--color-text-secondary)',
                            border: '1px solid var(--color-border)',
                          }}
                        >
                          {copiedKey === `prod-${prov.id}` ? (
                            <Check size={11} style={{ color: '#16a34a' }} />
                          ) : (
                            <Copy size={11} />
                          )}
                          {copiedKey === `prod-${prov.id}` ? 'Copied' : 'Custom'}
                        </button>
                      </div>
                    </div>

                    <div
                      className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono"
                      style={{ color: 'var(--color-text-tertiary)' }}
                    >
                      <span>Secrets: {prov.envVars.join(' · ')}</span>
                    </div>
                  </div>

                  <div
                    className="flex flex-wrap items-center justify-between gap-2 pt-3"
                    style={{ borderTop: '1px solid var(--color-border)' }}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleSimulateWebhook(
                            prov.id,
                            prov.events[0]?.event || `${prov.id}.test`,
                          )
                        }
                        className="px-2.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                        style={{
                          background: 'var(--color-bg)',
                          color: 'var(--color-text)',
                          border: '1px solid var(--color-border)',
                        }}
                      >
                        <Play size={11} /> Test Event
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setKnowledgeCategory(prov.id);
                          setActiveTab('knowledge');
                        }}
                        className="px-2.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                        style={{
                          background: 'var(--color-bg)',
                          color: 'var(--color-text-secondary)',
                          border: '1px solid var(--color-border)',
                        }}
                      >
                        <BookOpen size={11} /> Knowledge
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => openInBrowser(prov.docsUrl)}
                      className="text-xs inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                      style={{ color: 'var(--color-accent)' }}
                    >
                      Docs <Globe size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </section>

            {/* Dialora & Manus AI v2 Interactive Event Catalogs */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Dialora Catalog */}
              <div
                className="p-4 rounded-lg space-y-3"
                style={{
                  background: 'var(--color-bg-secondary)',
                  border: '1px solid var(--color-border)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                      Dialora Voice AI &amp; QR Call Events
                    </h3>
                    <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                      Auto-infers ZW (+263) / MZ (+258) / ZA (+27) and drafts Golden-Rules-safe replies.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/dialora')}
                    className="text-xs inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                    style={{ color: 'var(--color-accent)' }}
                  >
                    Dialora Page <ArrowUpRight size={12} />
                  </button>
                </div>

                <div className="divide-y" style={{ borderColor: 'var(--color-border)' }}>
                  {(dialoraProvider?.events || []).map((ev) => (
                    <div key={ev.event} className="py-2.5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs">
                          <code className="font-mono font-medium" style={{ color: 'var(--color-text)' }}>
                            {ev.event}
                          </code>
                          <span aria-hidden="true" style={{ color: 'var(--color-text-tertiary)' }}>
                            ·
                          </span>
                          <span style={{ color: 'var(--color-text-tertiary)' }}>{ev.category}</span>
                        </div>
                        <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                          {ev.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSimulateWebhook('dialora', ev.event)}
                        className="px-2.5 py-1 rounded text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                        style={{
                          border: '1px solid var(--color-border)',
                          color: 'var(--color-text)',
                          background: 'var(--color-bg)',
                        }}
                      >
                        <Play size={10} /> Test
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Manus AI v2 Catalog */}
              <div
                className="p-4 rounded-lg space-y-3"
                style={{
                  background: 'var(--color-bg-secondary)',
                  border: '1px solid var(--color-border)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                      Manus AI v2 Signed Webhook Events
                    </h3>
                    <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                      RSA-SHA256 verified, logged to manus_events, and queued into ENGAGEMENT_24_7.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/manus')}
                    className="text-xs inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                    style={{ color: 'var(--color-accent)' }}
                  >
                    Manus Page <ArrowUpRight size={12} />
                  </button>
                </div>

                <div className="divide-y" style={{ borderColor: 'var(--color-border)' }}>
                  {(manusProvider?.events || []).map((ev) => (
                    <div key={ev.event} className="py-2.5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs">
                          <code className="font-mono font-medium" style={{ color: 'var(--color-text)' }}>
                            {ev.event}
                          </code>
                          <span aria-hidden="true" style={{ color: 'var(--color-text-tertiary)' }}>
                            ·
                          </span>
                          <span style={{ color: 'var(--color-text-tertiary)' }}>{ev.category}</span>
                        </div>
                        <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                          {ev.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSimulateWebhook('manus', ev.event)}
                        className="px-2.5 py-1 rounded text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                        style={{
                          border: '1px solid var(--color-border)',
                          color: 'var(--color-text)',
                          background: 'var(--color-bg)',
                        }}
                      >
                        <Play size={10} /> Test
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* Secret Readiness Matrix */}
            {integrations && (
              <section
                className="p-4 rounded-lg space-y-3"
                style={{
                  border: '1px solid var(--color-border)',
                  background: 'var(--color-bg-secondary)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                    Server-Side Webhook &amp; Integration Secret Readiness
                  </h3>
                  <span className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Secrets remain strictly server-side
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                  {[
                    { label: 'ViralDashboard API', ok: integrations.services.viralDashboard.apiConfigured },
                    { label: 'ViralDashboard HMAC', ok: integrations.services.viralDashboard.webhookSecretConfigured },
                    { label: 'AnyChat API', ok: integrations.services.anychat.apiConfigured },
                    { label: 'AnyChat HMAC', ok: integrations.services.anychat.webhookSecretConfigured },
                    { label: 'Dialora API', ok: integrations.services.dialora.configured },
                    { label: 'Dialora HMAC', ok: !!integrations.services.dialoraWebhook?.webhookSecretConfigured },
                    { label: 'Manus API', ok: !!integrations.services.manusWebhook?.apiConfigured },
                    { label: 'Manus RSA Key', ok: !!integrations.services.manusWebhook?.webhookSecretConfigured },
                    { label: 'ProAgri Mail', ok: integrations.services.proagriMail.configured },
                    { label: 'Telegram Bot', ok: integrations.services.telegram.configured },
                    { label: 'ClassIn API', ok: integrations.services.classin.configured },
                    { label: 'ClassIn Webhook', ok: !!integrations.services.classinWebhook?.webhookSecretConfigured },
                    { label: '1min.AI Studio', ok: !!integrations.services.onemin?.configured },
                    { label: 'Google Maps', ok: integrations.services.googleMaps.configured },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="px-2.5 py-2 rounded-md flex items-center justify-between gap-2 text-xs"
                      style={{
                        border: '1px solid var(--color-border)',
                        background: 'var(--color-bg)',
                      }}
                    >
                      <span className="truncate" style={{ color: 'var(--color-text)' }}>
                        {item.label}
                      </span>
                      <span
                        className="text-[11px] font-medium shrink-0"
                        style={{ color: item.ok ? '#16a34a' : '#d97706' }}
                      >
                        {item.ok ? 'OK' : 'Off'}
                      </span>
                    </div>
                  ))}
                </div>

                {verifyResults && (
                  <div
                    className="pt-3 grid grid-cols-1 md:grid-cols-2 gap-2 text-xs"
                    style={{ borderTop: '1px solid var(--color-border)' }}
                  >
                    {Object.entries(verifyResults).map(([k, v]) => (
                      <div
                        key={k}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded"
                        style={{ background: 'var(--color-bg)' }}
                      >
                        <span className="font-mono" style={{ color: 'var(--color-text)' }}>
                          {k}
                        </span>
                        <span style={{ color: v.ok ? '#16a34a' : '#d97706' }}>{v.detail}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        {/* TAB 2: AI Webhook Knowledge & Tri-Model Copilot */}
        {activeTab === 'knowledge' && (
          <div className="space-y-6">
            {/* Tri-Model AI Webhook Copilot */}
            <section
              className="p-5 rounded-lg space-y-4"
              style={{
                background: 'var(--color-bg-secondary)',
                border: '1px solid var(--color-border)',
              }}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                    Tri-Model AI Webhook Copilot (LongCat + NVIDIA NIM + Gemini)
                  </h2>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                    Grounded in the AI Webhook Knowledge Base, live endpoint readiness, and all 9 official brand knowledge bases.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={aiAction}
                    onChange={(e) => setAiAction(e.target.value as AiAssistAction)}
                    className="px-2.5 py-1.5 rounded-md text-xs outline-none"
                    style={{
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                      border: '1px solid var(--color-border)',
                    }}
                  >
                    <option value="audit_all_webhooks">Audit All 5 Webhooks &amp; Readiness</option>
                    <option value="diagnose_payload">Diagnose Webhook Payload</option>
                    <option value="verify_signature_guide">Signature &amp; Replay Verification Guide</option>
                    <option value="design_automation">Design Webhook Automation Workflow</option>
                  </select>

                  <select
                    value={aiProvider}
                    onChange={(e) => setAiProvider(e.target.value as 'all' | WebhookProvider)}
                    className="px-2.5 py-1.5 rounded-md text-xs outline-none"
                    style={{
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                      border: '1px solid var(--color-border)',
                    }}
                  >
                    <option value="all">All 5 Providers</option>
                    <option value="viraldashboard">ViralDashboard</option>
                    <option value="anychat">AnyChat.one</option>
                    <option value="dialora">Dialora Voice AI</option>
                    <option value="manus">Manus AI v2</option>
                    <option value="classin">ClassIn EEO</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <textarea
                  rows={3}
                  value={aiQuestion}
                  onChange={(e) => setAiQuestion(e.target.value)}
                  placeholder="Ask about webhook signatures, replay windows, Cloudflare proxy headers, ZW/MZ/ZA routing, or paste a question..."
                  className="w-full rounded-md p-3 text-xs outline-none resize-y leading-relaxed"
                  style={{
                    background: 'var(--color-bg)',
                    color: 'var(--color-text)',
                    border: '1px solid var(--color-border)',
                  }}
                />
                <textarea
                  rows={3}
                  value={aiPayload}
                  onChange={(e) => setAiPayload(e.target.value)}
                  placeholder='Optional JSON payload to diagnose (or click "Diagnose with AI" on any delivery in the Delivery Inbox)...'
                  className="w-full rounded-md p-3 text-xs font-mono outline-none resize-y leading-relaxed"
                  style={{
                    background: 'var(--color-bg)',
                    color: 'var(--color-text)',
                    border: '1px solid var(--color-border)',
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                  Executes server-side with automatic fallback across LongCat, NVIDIA NIM, and Gemini.
                </span>
                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={() => void handleRunAiCopilot()}
                  className="px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                  style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                >
                  {aiBusy ? <Loader2 size={13} className="animate-spin" /> : <Cpu size={13} />}
                  {aiBusy ? 'Running AI Webhook Copilot...' : 'Run AI Webhook Copilot'}
                </button>
              </div>

              {aiResult && (
                <div
                  className="pt-4 space-y-2.5"
                  style={{ borderTop: '1px solid var(--color-border)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div
                      className="flex flex-wrap items-center gap-2 text-xs tabular-nums"
                      style={{ color: 'var(--color-text-secondary)' }}
                    >
                      <span className="font-mono">{aiResult.model}</span>
                      <span aria-hidden="true">·</span>
                      <span>{(aiResult.totalLatencyMs / 1000).toFixed(1)} s</span>
                      <span aria-hidden="true">·</span>
                      <span>{aiResult.matchedDocsCount} webhook KB specs grounded</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText('ai-webhook-out', aiResult.content)}
                      className="px-2.5 py-1 rounded-md text-xs inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                      style={{
                        background: 'var(--color-bg)',
                        color: 'var(--color-text)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      {copiedKey === 'ai-webhook-out' ? <Check size={12} /> : <Copy size={12} />}
                      {copiedKey === 'ai-webhook-out' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <pre
                    className="p-3.5 rounded-md text-xs whitespace-pre-wrap break-words font-sans leading-relaxed max-h-96 overflow-y-auto m-0"
                    style={{
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                      border: '1px solid var(--color-border)',
                    }}
                  >
                    {aiResult.content}
                  </pre>
                </div>
              )}
            </section>

            {/* Searchable AI Webhook Knowledge Base */}
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div
                  className="flex items-center gap-2 px-3 py-2 rounded-lg flex-1 min-w-[240px]"
                  style={{
                    background: 'var(--color-bg-secondary)',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  <Search size={14} style={{ color: 'var(--color-text-tertiary)' }} />
                  <input
                    type="text"
                    value={knowledgeQuery}
                    onChange={(e) => setKnowledgeQuery(e.target.value)}
                    placeholder="Search webhook headers, RSA-SHA256, HMAC, 401 errors, replay window, ZW/MZ/ZA routing..."
                    className="flex-1 bg-transparent text-xs outline-none"
                    style={{ color: 'var(--color-text)' }}
                  />
                </div>

                <div
                  className="flex flex-wrap items-center gap-1 p-1 rounded-lg"
                  style={{
                    background: 'var(--color-bg-secondary)',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'viraldashboard', label: 'ViralDashboard' },
                      { id: 'anychat', label: 'AnyChat' },
                      { id: 'dialora', label: 'Dialora' },
                      { id: 'manus', label: 'Manus' },
                      { id: 'classin', label: 'ClassIn' },
                      { id: 'onemin', label: '1min.AI' },
                      { id: 'security', label: 'Security' },
                      { id: 'routing', label: 'ZW/MZ/ZA Routing' },
                    ] as const
                  ).map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setKnowledgeCategory(cat.id)}
                      className="px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0"
                      style={{
                        background: knowledgeCategory === cat.id ? 'var(--color-accent)' : 'transparent',
                        color: knowledgeCategory === cat.id ? '#ffffff' : 'var(--color-text-secondary)',
                      }}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>

              {knowledgeLoading ? (
                <div className="flex items-center gap-2 text-xs py-6" style={{ color: 'var(--color-text-secondary)' }}>
                  <Loader2 size={14} className="animate-spin" /> Loading AI Webhook Knowledge Base...
                </div>
              ) : knowledgeDocs.length === 0 ? (
                <div
                  className="p-6 rounded-lg text-center text-xs"
                  style={{
                    background: 'var(--color-bg-secondary)',
                    border: '1px solid var(--color-border)',
                    color: 'var(--color-text-secondary)',
                  }}
                >
                  No webhook knowledge specs matched "{knowledgeQuery}". Clear the filter to view all 6 playbooks.
                </div>
              ) : (
                <div className="space-y-4">
                  {knowledgeDocs.map((doc) => (
                    <article
                      key={doc.id}
                      className="p-5 rounded-lg space-y-4"
                      style={{
                        background: 'var(--color-bg-secondary)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h3 className="text-base font-semibold" style={{ color: 'var(--color-text)' }}>
                            {doc.title}
                          </h3>
                          <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
                            {doc.summary}
                          </p>
                        </div>
                        {doc.docsUrl && (
                          <button
                            type="button"
                            onClick={() => openInBrowser(doc.docsUrl!)}
                            className="text-xs inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                            style={{ color: 'var(--color-accent)' }}
                          >
                            Open in Browser <Globe size={12} />
                          </button>
                        )}
                      </div>

                      <div
                        className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs pt-3"
                        style={{ borderTop: '1px solid var(--color-border)' }}
                      >
                        <div className="space-y-1">
                          <div style={{ color: 'var(--color-text-tertiary)' }}>Endpoints</div>
                          <div className="font-mono" style={{ color: 'var(--color-text)' }}>
                            {doc.endpointPaths.join(' · ')}
                          </div>
                        </div>
                        <div className="space-y-1">
                          <div style={{ color: 'var(--color-text-tertiary)' }}>Verification Scheme</div>
                          <div style={{ color: 'var(--color-text)' }}>{doc.authScheme}</div>
                        </div>
                        <div className="space-y-1">
                          <div style={{ color: 'var(--color-text-tertiary)' }}>Headers</div>
                          <div className="font-mono" style={{ color: 'var(--color-text-secondary)' }}>
                            {doc.signatureHeaders.join(', ')}
                          </div>
                        </div>
                        <div className="space-y-1">
                          <div style={{ color: 'var(--color-text-tertiary)' }}>Server Secrets &amp; Replay Guard</div>
                          <div className="font-mono tabular-nums" style={{ color: 'var(--color-text-secondary)' }}>
                            {doc.requiredEnvVars.join(', ')}
                            {doc.replayWindowSec ? ` · ${doc.replayWindowSec}s window` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                          Key Engineering &amp; Routing Rules
                        </div>
                        <ul className="space-y-1 text-xs list-disc pl-4" style={{ color: 'var(--color-text-secondary)' }}>
                          {doc.keyRules.map((rule, idx) => (
                            <li key={idx} className="leading-relaxed">
                              {rule}
                            </li>
                          ))}
                        </ul>
                      </div>

                      {doc.troubleshooting.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                            Troubleshooting Playbook
                          </div>
                          <div className="divide-y" style={{ borderColor: 'var(--color-border)' }}>
                            {doc.troubleshooting.map((item, idx) => (
                              <div key={idx} className="py-2 text-xs grid grid-cols-1 md:grid-cols-3 gap-2">
                                <span className="font-mono font-medium" style={{ color: 'var(--color-text)' }}>
                                  {item.symptom}
                                </span>
                                <span style={{ color: 'var(--color-text-secondary)' }}>{item.cause}</span>
                                <span style={{ color: 'var(--color-text)' }}>{item.fix}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                            Signed Verification Snippet
                          </span>
                          <button
                            type="button"
                            onClick={() => copyText(`curl-${doc.id}`, doc.curlExample)}
                            className="px-2.5 py-1 rounded text-[11px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                            style={{
                              background: 'var(--color-bg)',
                              color: 'var(--color-text)',
                              border: '1px solid var(--color-border)',
                            }}
                          >
                            {copiedKey === `curl-${doc.id}` ? <Check size={11} /> : <Copy size={11} />}
                            {copiedKey === `curl-${doc.id}` ? 'Copied' : 'Copy snippet'}
                          </button>
                        </div>
                        <pre
                          className="p-3 rounded-md text-[11px] font-mono overflow-x-auto m-0"
                          style={{
                            background: 'var(--color-bg)',
                            color: 'var(--color-text-secondary)',
                            border: '1px solid var(--color-border)',
                          }}
                        >
                          {doc.curlExample}
                        </pre>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 3: ViralDashboard */}
        {activeTab === 'viraldashboard' && (
          <div className="space-y-5">
            <div
              className="p-4 rounded-lg space-y-3"
              style={{ border: '1px solid var(--color-border)', background: 'var(--color-bg-secondary)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4" style={{ color: '#16a34a' }} />
                  <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                    Signed ViralDashboard Webhook Receiver (HMAC-SHA256)
                  </h2>
                </div>
                <a
                  href="https://viraldashboard.io/en/developers/docs/webhooks"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs hover:underline inline-flex items-center gap-1"
                  style={{ color: 'var(--color-accent)' }}
                >
                  Official Docs <ExternalLink size={12} />
                </a>
              </div>
              <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                Verifies <code className="font-mono">X-Webhook-Signature: t=&lt;unix&gt;,v1=&lt;hmac&gt;</code> over raw bytes with 300s replay protection and <code className="font-mono">X-Webhook-Delivery-Id</code> deduplication.
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={vdReceiverUrl}
                  className="flex-1 px-3 py-2 rounded-md text-xs font-mono outline-none"
                  style={{
                    border: '1px solid var(--color-border)',
                    background: 'var(--color-bg)',
                    color: 'var(--color-text)',
                  }}
                />
                <button
                  type="button"
                  onClick={() => copyText('vd-url', vdReceiverUrl)}
                  className="px-3 py-2 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  style={{
                    border: '1px solid var(--color-border)',
                    color: 'var(--color-text)',
                    background: 'var(--color-bg)',
                  }}
                >
                  {copiedKey === 'vd-url' ? <Check size={14} style={{ color: '#16a34a' }} /> : <Copy size={14} />}
                  Copy URL
                </button>
              </div>
              <div className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                Required Secrets: <code className="font-mono">VD_API_KEY</code> &amp; <code className="font-mono">VD_WEBHOOK_SECRET</code>.
              </div>
            </div>

            {vdOneTimeSecret && (
              <div
                className="p-4 rounded-lg space-y-2"
                style={{
                  border: '1px solid rgba(217, 119, 6, 0.35)',
                  background: 'rgba(217, 119, 6, 0.08)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold inline-flex items-center gap-1.5" style={{ color: '#d97706' }}>
                    <KeyRound size={14} /> One-Time Signing Secret — Store as VD_WEBHOOK_SECRET
                  </span>
                  <button
                    type="button"
                    onClick={() => setVdOneTimeSecret(null)}
                    className="text-xs underline cursor-pointer"
                    style={{ color: 'var(--color-text)' }}
                  >
                    Hide
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <code className="text-xs font-mono break-all flex-1" style={{ color: 'var(--color-text)' }}>
                    {vdOneTimeSecret}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText('vd-sec', vdOneTimeSecret)}
                    className="px-2.5 py-1.5 rounded text-xs cursor-pointer"
                    style={{
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                      border: '1px solid var(--color-border)',
                    }}
                  >
                    {copiedKey === 'vd-sec' ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div
                className="p-4 rounded-lg space-y-3"
                style={{ border: '1px solid var(--color-border)', background: 'var(--color-bg-secondary)' }}
              >
                <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                  Register Webhook Subscription
                </h3>
                <div className="space-y-1.5">
                  <label className="text-xs block" style={{ color: 'var(--color-text-secondary)' }}>
                    Target HTTPS Endpoint
                  </label>
                  <input
                    type="url"
                    value={newVdUrl}
                    onChange={(e) => setNewVdUrl(e.target.value)}
                    className="w-full px-3 py-2 rounded-md text-xs font-mono outline-none"
                    style={{
                      border: '1px solid var(--color-border)',
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                    }}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs block" style={{ color: 'var(--color-text-secondary)' }}>
                    Description
                  </label>
                  <input
                    type="text"
                    value={newVdDesc}
                    onChange={(e) => setNewVdDesc(e.target.value)}
                    className="w-full px-3 py-2 rounded-md text-xs outline-none"
                    style={{
                      border: '1px solid var(--color-border)',
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                    }}
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                      Subscribed Events ({selectedVdEvents.length})
                    </label>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleSyncVdEvents}
                      className="text-xs hover:underline cursor-pointer disabled:opacity-50"
                      style={{ color: 'var(--color-accent)' }}
                    >
                      Sync Live GET /webhook-events
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {Array.from(
                      new Set([...(vdStatus?.events.map((e) => e.event) || []), ...vdLiveEvents]),
                    ).map((ev) => {
                      const active = selectedVdEvents.includes(ev);
                      return (
                        <button
                          key={ev}
                          type="button"
                          onClick={() => toggleVdEvent(ev)}
                          className="px-2.5 py-1 rounded-md text-xs font-mono cursor-pointer whitespace-nowrap"
                          style={{
                            border: active ? '1px solid var(--color-accent)' : '1px solid var(--color-border)',
                            background: active ? 'var(--color-accent-subtle)' : 'var(--color-bg)',
                            color: active ? 'var(--color-text)' : 'var(--color-text-secondary)',
                          }}
                        >
                          {ev}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="button"
                    disabled={busy || selectedVdEvents.length === 0}
                    onClick={handleCreateVdWebhook}
                    className="px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                    style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                  >
                    <Plus size={14} /> Subscribe via API
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleFetchVdWebhooks}
                    className="px-3.5 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                    style={{
                      border: '1px solid var(--color-border)',
                      color: 'var(--color-text)',
                      background: 'var(--color-bg)',
                    }}
                  >
                    <RefreshCw size={14} /> Load Active Subscriptions
                  </button>
                </div>
              </div>

              <div
                className="p-4 rounded-lg space-y-2.5"
                style={{ border: '1px solid var(--color-border)', background: 'var(--color-bg-secondary)' }}
              >
                <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                  ViralDashboard Events Catalog
                </h3>
                <div className="divide-y max-h-80 overflow-y-auto pr-1" style={{ borderColor: 'var(--color-border)' }}>
                  {(vdStatus?.events || []).map((ev) => (
                    <div key={ev.event} className="py-2.5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs">
                          <code className="font-mono font-medium" style={{ color: 'var(--color-text)' }}>
                            {ev.event}
                          </code>
                          <span aria-hidden="true" style={{ color: 'var(--color-text-tertiary)' }}>
                            ·
                          </span>
                          <span style={{ color: 'var(--color-text-tertiary)' }}>{ev.category}</span>
                        </div>
                        <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                          {ev.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSimulateWebhook('viraldashboard', ev.event)}
                        className="px-2.5 py-1 rounded text-[11px] inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                        style={{
                          border: '1px solid var(--color-border)',
                          color: 'var(--color-text)',
                          background: 'var(--color-bg)',
                        }}
                      >
                        <Play size={10} /> Test
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {vdWebhooks.length > 0 && (
              <div
                className="p-4 rounded-lg space-y-2"
                style={{ border: '1px solid var(--color-border)', background: 'var(--color-bg-secondary)' }}
              >
                <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                  Active ViralDashboard Subscriptions
                </h3>
                <div className="divide-y" style={{ borderColor: 'var(--color-border)' }}>
                  {vdWebhooks.map((hook, idx) => {
                    const id = String(hook.id ?? idx);
                    return (
                      <div key={id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-mono" style={{ color: 'var(--color-text)' }}>
                            #{id} — {String(hook.url || '')}
                          </div>
                          <div className="mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                            Events: {Array.isArray(hook.events) ? hook.events.join(', ') : '—'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteVdWebhook(id)}
                          className="px-2.5 py-1.5 rounded text-xs inline-flex items-center gap-1 cursor-pointer"
                          style={{
                            border: '1px solid rgba(220, 38, 38, 0.35)',
                            color: '#dc2626',
                            background: 'rgba(220, 38, 38, 0.08)',
                          }}
                        >
                          <Trash2 size={12} /> Delete
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: AnyChat */}
        {activeTab === 'anychat' && (
          <div className="space-y-5">
            <div
              className="p-4 rounded-lg space-y-3"
              style={{ border: '1px solid var(--color-border)', background: 'var(--color-bg-secondary)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4" style={{ color: '#16a34a' }} />
                  <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                    AnyChat Signed Webhook Receiver &amp; Developer API
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 text-xs">
                  <button
                    type="button"
                    onClick={() => openInBrowser('https://app.anychat.one/')}
                    className="px-2.5 py-1 rounded-md font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                  >
                    <Globe size={12} /> Open AnyChat App
                  </button>
                  <button
                    type="button"
                    onClick={() => openInBrowser('https://docs.anychat.one/')}
                    className="hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    style={{ color: 'var(--color-accent)' }}
                  >
                    Open Docs <Globe size={12} />
                  </button>
                  <a
                    href="https://docs.anychat.one/developers/api"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                    style={{ color: 'var(--color-accent)' }}
                  >
                    API Reference <ExternalLink size={12} />
                  </a>
                </div>
              </div>
              <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                Verifies <code className="font-mono">X-AnyChat-Signature</code> / <code className="font-mono">X-Webhook-Signature</code> (with 300s timestamp replay protection) or constant-time <code className="font-mono">X-AnyChat-Secret</code> against <code className="font-mono">ANYCHAT_WEBHOOK_SECRET</code>. Inbound customer messages auto-route into the Jarvis Social 24/7 Unified Inbox.
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={acReceiverUrl}
                  className="flex-1 px-3 py-2 rounded-md text-xs font-mono outline-none"
                  style={{
                    border: '1px solid var(--color-border)',
                    background: 'var(--color-bg)',
                    color: 'var(--color-text)',
                  }}
                />
                <button
                  type="button"
                  onClick={() => copyText('ac-url', acReceiverUrl)}
                  className="px-3 py-2 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  style={{
                    border: '1px solid var(--color-border)',
                    color: 'var(--color-text)',
                    background: 'var(--color-bg)',
                  }}
                >
                  {copiedKey === 'ac-url' ? <Check size={14} style={{ color: '#16a34a' }} /> : <Copy size={14} />}
                  Copy URL
                </button>
              </div>
              <div className="text-xs flex flex-wrap items-center justify-between gap-2" style={{ color: 'var(--color-text-secondary)' }}>
                <span>
                  Active API Base: <code className="font-mono">{acStatus?.apiBase || 'https://api.anychat.one'}</code> · API Key:{' '}
                  <strong>{acStatus?.apiConfigured ? 'Configured' : 'Missing'}</strong> · Webhook Secret:{' '}
                  <strong>{acStatus?.webhookSecretConfigured ? 'Configured' : 'Missing'}</strong>
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRunLiveAnyChatTest()}
                  className="px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  style={{ background: '#16a34a', color: '#ffffff' }}
                >
                  <ShieldCheck size={13} /> Test Live Signed Receiver
                </button>
              </div>
              {acSelfTestResult && (
                <pre
                  className="p-2.5 rounded-md text-[11px] font-mono overflow-x-auto max-h-40 m-0"
                  style={{
                    border: '1px solid var(--color-border)',
                    background: 'var(--color-bg)',
                    color: 'var(--color-text)',
                  }}
                >
                  {acSelfTestResult}
                </pre>
              )}
            </div>

            {/* AnyChat.one Live Webhook Subscriptions (Create / List / Delete) */}
            <div
              className="p-4 rounded-lg space-y-3"
              style={{ border: '1px solid var(--color-border)', background: 'var(--color-bg-secondary)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                    AnyChat.one Webhook Subscriptions (/api/anychat/webhooks)
                  </h3>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                    Register new AnyChat.one webhooks pointing to your live receiver and inspect or delete active subscriptions.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleFetchAcWebhooks()}
                  className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  style={{
                    border: '1px solid var(--color-border)',
                    background: 'var(--color-bg)',
                    color: 'var(--color-text)',
                  }}
                >
                  <RefreshCw size={12} /> List AnyChat Webhooks
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                <input
                  type="url"
                  value={newAcUrl}
                  onChange={(e) => setNewAcUrl(e.target.value)}
                  placeholder="https://.../webhooks/anychat"
                  className="md:col-span-2 px-3 py-1.5 rounded-md text-xs font-mono outline-none"
                  style={{
                    border: '1px solid var(--color-border)',
                    background: 'var(--color-bg)',
                    color: 'var(--color-text)',
                  }}
                />
                <button
                  type="button"
                  disabled={busy || !newAcUrl.trim() || selectedAcEvents.length === 0}
                  onClick={handleCreateAcWebhook}
                  className="px-3.5 py-1.5 rounded-md text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                >
                  <Plus size={13} /> Register AnyChat Webhook
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(acStatus?.events || []).slice(0, 12).map((ev) => {
                  const active = selectedAcEvents.includes(ev.event);
                  return (
                    <button
                      key={ev.event}
                      type="button"
                      onClick={() => toggleAcEvent(ev.event)}
                      className="px-2 py-1 rounded text-[11px] font-mono cursor-pointer"
                      style={{
                        background: active ? 'var(--color-accent-subtle)' : 'var(--color-bg)',
                        color: active ? 'var(--color-text)' : 'var(--color-text-secondary)',
                        border: `1px solid ${active ? 'var(--color-accent)' : 'var(--color-border)'}`,
                      }}
                    >
                      {active ? '✓ ' : '+ '}
                      {ev.event}
                    </button>
                  );
                })}
              </div>

              {acWebhooks.length > 0 && (
                <div className="divide-y" style={{ borderColor: 'var(--color-border)' }}>
                  {acWebhooks.map((wh, idx) => {
                    const id = String(wh.id || idx);
                    const url = String(wh.url || '');
                    const evs = Array.isArray(wh.events) ? wh.events.join(', ') : '';
                    return (
                      <div key={id} className="py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-mono truncate">{url || id}</div>
                          {evs && (
                            <div className="text-[11px] font-mono truncate" style={{ color: 'var(--color-text-secondary)' }}>
                              {evs}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDeleteAcWebhook(id)}
                          className="px-2 py-1 rounded text-[11px] inline-flex items-center gap-1 cursor-pointer shrink-0"
                          style={{
                            border: '1px solid rgba(220,38,38,0.35)',
                            color: '#dc2626',
                            background: 'var(--color-bg)',
                          }}
                        >
                          <Trash2 size={11} /> Delete
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Guided AnyChat AI Reply Draft, Send Message, CRM Contact & Flow Trigger */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div
                className="p-4 rounded-lg space-y-3"
                style={{ border: '1px solid var(--color-border)', background: 'var(--color-bg-secondary)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                    AnyChat AI Reply Drafter &amp; Live Dispatch
                  </h3>
                  <span className="text-[11px] font-mono" style={{ color: 'var(--color-text-tertiary)' }}>
                    Golden Rules Enforced
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={acConversationId}
                    onChange={(e) => setAcConversationId(e.target.value)}
                    placeholder="Conversation ID"
                    className="px-2.5 py-1.5 rounded-md text-xs font-mono outline-none"
                    style={{
                      border: '1px solid var(--color-border)',
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                    }}
                  />
                  <select
                    value={acChannel}
                    onChange={(e) => setAcChannel(e.target.value)}
                    className="px-2.5 py-1.5 rounded-md text-xs outline-none"
                    style={{
                      border: '1px solid var(--color-border)',
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                    }}
                  >
                    <option value="whatsapp">WhatsApp</option>
                    <option value="livechat">LiveChat</option>
                    <option value="messenger">Messenger</option>
                    <option value="instagram">Instagram</option>
                    <option value="sms">SMS</option>
                  </select>
                  <input
                    type="text"
                    value={acCustomerName}
                    onChange={(e) => setAcCustomerName(e.target.value)}
                    placeholder="Customer Name"
                    className="px-2.5 py-1.5 rounded-md text-xs outline-none"
                    style={{
                      border: '1px solid var(--color-border)',
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                    }}
                  />
                </div>
                <textarea
                  rows={2}
                  value={acCustomerMsg}
                  onChange={(e) => setAcCustomerMsg(e.target.value)}
                  placeholder="Paste inbound AnyChat customer question here to auto-detect ZA/ZW/MZ & draft a compliant reply..."
                  className="w-full px-3 py-2 rounded-md text-xs outline-none"
                  style={{
                    border: '1px solid var(--color-border)',
                    background: 'var(--color-bg)',
                    color: 'var(--color-text)',
                  }}
                />
                <textarea
                  rows={3}
                  value={acReplyText}
                  onChange={(e) => setAcReplyText(e.target.value)}
                  placeholder="AI drafted or manual outbound reply..."
                  className="w-full px-3 py-2 rounded-md text-xs outline-none"
                  style={{
                    border: '1px solid var(--color-border)',
                    background: 'var(--color-bg)',
                    color: 'var(--color-text)',
                  }}
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy || !acCustomerMsg.trim()}
                    onClick={() => void handleDraftAnyChatReply()}
                    className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    style={{
                      border: '1px solid var(--color-border)',
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                    }}
                  >
                    <Cpu size={12} /> AI Draft Reply
                  </button>
                  <button
                    type="button"
                    disabled={busy || !acConversationId.trim() || !acReplyText.trim()}
                    onClick={() => void handleSendAnyChatMessage()}
                    className="px-3.5 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                  >
                    <Send size={12} /> Send via AnyChat
                  </button>
                </div>
              </div>

              <div
                className="p-4 rounded-lg space-y-3"
                style={{ border: '1px solid var(--color-border)', background: 'var(--color-bg-secondary)' }}
              >
                <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                  CRM Contact Sync &amp; Automation Flow Trigger
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={acContactName}
                    onChange={(e) => setAcContactName(e.target.value)}
                    placeholder="Contact Name"
                    className="px-2.5 py-1.5 rounded-md text-xs outline-none"
                    style={{
                      border: '1px solid var(--color-border)',
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                    }}
                  />
                  <input
                    type="text"
                    value={acContactPhone}
                    onChange={(e) => setAcContactPhone(e.target.value)}
                    placeholder="Phone (+27 / +263 / +258)"
                    className="px-2.5 py-1.5 rounded-md text-xs font-mono outline-none"
                    style={{
                      border: '1px solid var(--color-border)',
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                    }}
                  />
                  <input
                    type="email"
                    value={acContactEmail}
                    onChange={(e) => setAcContactEmail(e.target.value)}
                    placeholder="Email"
                    className="px-2.5 py-1.5 rounded-md text-xs outline-none"
                    style={{
                      border: '1px solid var(--color-border)',
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                    }}
                  />
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCreateAnyChatContact()}
                  className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  style={{
                    border: '1px solid var(--color-border)',
                    background: 'var(--color-bg)',
                    color: 'var(--color-text)',
                  }}
                >
                  <Plus size={12} /> Create AnyChat Contact
                </button>

                <div className="pt-2 grid grid-cols-1 sm:grid-cols-3 gap-2" style={{ borderTop: '1px solid var(--color-border)' }}>
                  <input
                    type="text"
                    value={acFlowId}
                    onChange={(e) => setAcFlowId(e.target.value)}
                    placeholder="AnyChat Flow ID"
                    className="px-2.5 py-1.5 rounded-md text-xs font-mono outline-none"
                    style={{
                      border: '1px solid var(--color-border)',
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                    }}
                  />
                  <input
                    type="text"
                    value={acFlowContactId}
                    onChange={(e) => setAcFlowContactId(e.target.value)}
                    placeholder="Contact ID (optional)"
                    className="px-2.5 py-1.5 rounded-md text-xs font-mono outline-none"
                    style={{
                      border: '1px solid var(--color-border)',
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                    }}
                  />
                  <button
                    type="button"
                    disabled={busy || !acFlowId.trim()}
                    onClick={() => void handleTriggerAnyChatFlow()}
                    className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    style={{
                      border: '1px solid var(--color-border)',
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                    }}
                  >
                    <Play size={11} /> Trigger Flow
                  </button>
                </div>

                {acActionOutput && (
                  <pre
                    className="p-2.5 rounded-md text-[11px] font-mono overflow-x-auto max-h-36 m-0"
                    style={{
                      border: '1px solid var(--color-border)',
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                    }}
                  >
                    {acActionOutput}
                  </pre>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div
                className="p-4 rounded-lg space-y-3"
                style={{ border: '1px solid var(--color-border)', background: 'var(--color-bg-secondary)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                    AnyChat Developer API Console
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      setAcMethod('POST');
                      setAcPath('/v1/webhooks');
                      setAcBody(
                        JSON.stringify(
                          {
                            url: acReceiverUrl,
                            events: ['message.received', 'whatsapp.incoming', 'conversation.created', 'flow.triggered'],
                          },
                          null,
                          2,
                        ),
                      );
                    }}
                    className="px-2 py-1 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap"
                    style={{
                      border: '1px solid var(--color-border)',
                      color: 'var(--color-text-secondary)',
                      background: 'var(--color-bg)',
                    }}
                  >
                    Fill Register Webhook Body
                  </button>
                </div>
                <div className="flex gap-2">
                  <select
                    value={acMethod}
                    onChange={(e) => setAcMethod(e.target.value as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE')}
                    className="px-2.5 py-2 rounded-md text-xs font-mono outline-none"
                    style={{
                      border: '1px solid var(--color-border)',
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                    }}
                  >
                    <option value="GET">GET</option>
                    <option value="POST">POST</option>
                    <option value="PUT">PUT</option>
                    <option value="PATCH">PATCH</option>
                    <option value="DELETE">DELETE</option>
                  </select>
                  <input
                    type="text"
                    value={acPath}
                    onChange={(e) => setAcPath(e.target.value)}
                    placeholder="/v1/webhooks"
                    className="flex-1 px-3 py-2 rounded-md text-xs font-mono outline-none"
                    style={{
                      border: '1px solid var(--color-border)',
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                    }}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span style={{ color: 'var(--color-text-secondary)' }}>Quick paths:</span>
                  {['/v1/webhooks', '/v1/contacts', '/v1/conversations', '/v1/messages', '/v1/channels', '/v1/flows', '/v1/agents'].map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setAcPath(p)}
                      className="px-2 py-0.5 rounded font-mono cursor-pointer"
                      style={{
                        border: '1px solid var(--color-border)',
                        color: 'var(--color-text)',
                        background: 'var(--color-bg)',
                      }}
                    >
                      {p}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <span style={{ color: 'var(--color-text-secondary)' }}>Auth Header:</span>
                  <select
                    value={acAuthMode}
                    onChange={(e) => setAcAuthMode(e.target.value as 'both' | 'x-api-key' | 'bearer')}
                    className="px-2 py-1 rounded text-xs outline-none"
                    style={{
                      border: '1px solid var(--color-border)',
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                    }}
                  >
                    <option value="both">x-api-key + Bearer</option>
                    <option value="x-api-key">x-api-key only</option>
                    <option value="bearer">Authorization: Bearer only</option>
                  </select>
                </div>

                {acMethod !== 'GET' && (
                  <textarea
                    rows={5}
                    value={acBody}
                    onChange={(e) => setAcBody(e.target.value)}
                    className="w-full px-3 py-2 rounded-md text-xs font-mono outline-none"
                    style={{
                      border: '1px solid var(--color-border)',
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                    }}
                  />
                )}

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRunAnyChatApi}
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                >
                  <Send size={13} /> Execute AnyChat API Call
                </button>

                {acResponse && (
                  <pre
                    className="p-3 rounded-md text-[11px] font-mono overflow-x-auto max-h-56 m-0"
                    style={{
                      border: '1px solid var(--color-border)',
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                    }}
                  >
                    {acResponse}
                  </pre>
                )}
              </div>

              <div
                className="p-4 rounded-lg space-y-2.5"
                style={{ border: '1px solid var(--color-border)', background: 'var(--color-bg-secondary)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                    AnyChat Webhook Events ({acStatus?.events.length || 18})
                  </h3>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={acEventSearch}
                      onChange={(e) => setAcEventSearch(e.target.value)}
                      placeholder="Filter events..."
                      className="px-2 py-1 rounded text-[11px] outline-none w-28"
                      style={{
                        border: '1px solid var(--color-border)',
                        background: 'var(--color-bg)',
                        color: 'var(--color-text)',
                      }}
                    />
                    <select
                      value={acEventCategory}
                      onChange={(e) => setAcEventCategory(e.target.value)}
                      className="px-2 py-1 rounded text-[11px] outline-none"
                      style={{
                        border: '1px solid var(--color-border)',
                        background: 'var(--color-bg)',
                        color: 'var(--color-text)',
                      }}
                    >
                      <option value="all">All</option>
                      {Array.from(new Set((acStatus?.events || []).map((e) => e.category))).map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="divide-y max-h-96 overflow-y-auto pr-1" style={{ borderColor: 'var(--color-border)' }}>
                  {(acStatus?.events || [])
                    .filter((ev) => {
                      if (acEventCategory !== 'all' && ev.category !== acEventCategory) return false;
                      if (!acEventSearch.trim()) return true;
                      const q = acEventSearch.trim().toLowerCase();
                      return (
                        ev.event.toLowerCase().includes(q) ||
                        ev.description.toLowerCase().includes(q) ||
                        ev.category.toLowerCase().includes(q)
                      );
                    })
                    .map((ev) => (
                      <div key={ev.event} className="py-2.5 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs">
                            <code className="font-mono font-medium" style={{ color: 'var(--color-text)' }}>
                              {ev.event}
                            </code>
                            <span aria-hidden="true" style={{ color: 'var(--color-text-tertiary)' }}>
                              ·
                            </span>
                            <span style={{ color: 'var(--color-text-tertiary)' }}>{ev.category}</span>
                          </div>
                          <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                            {ev.description}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSimulateWebhook('anychat', ev.event)}
                          className="px-2.5 py-1 rounded text-[11px] inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                          style={{
                            border: '1px solid var(--color-border)',
                            color: 'var(--color-text)',
                            background: 'var(--color-bg)',
                          }}
                        >
                          <Play size={10} /> Test
                        </button>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: Unified Live Delivery Inbox */}
        {activeTab === 'inbox' && (
          <section
            className="p-4 rounded-lg space-y-4"
            style={{ border: '1px solid var(--color-border)', background: 'var(--color-bg-secondary)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                className="flex flex-wrap items-center gap-1 p-1 rounded-lg"
                style={{
                  background: 'var(--color-bg)',
                  border: '1px solid var(--color-border)',
                }}
              >
                {(
                  [
                    { id: 'all', label: 'All Providers' },
                    { id: 'viraldashboard', label: 'ViralDashboard' },
                    { id: 'anychat', label: 'AnyChat' },
                    { id: 'dialora', label: 'Dialora' },
                    { id: 'manus', label: 'Manus' },
                    { id: 'classin', label: 'ClassIn' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setLogFilter(f.id)}
                    className="px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0"
                    style={{
                      background: logFilter === f.id ? 'var(--color-accent)' : 'transparent',
                      color: logFilter === f.id ? '#ffffff' : 'var(--color-text-secondary)',
                    }}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void loadLogs()}
                  className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  style={{
                    border: '1px solid var(--color-border)',
                    color: 'var(--color-text)',
                    background: 'var(--color-bg)',
                  }}
                >
                  <RefreshCw size={12} /> Refresh
                </button>
                <button
                  type="button"
                  disabled={busy || logs.length === 0}
                  onClick={handleClearLogs}
                  className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  style={{
                    border: '1px solid rgba(220, 38, 38, 0.35)',
                    color: '#dc2626',
                    background: 'rgba(220, 38, 38, 0.08)',
                  }}
                >
                  <Trash2 size={12} /> Clear
                </button>
              </div>
            </div>

            {logs.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <p className="text-sm font-medium" style={{ color: 'var(--color-text)' }}>
                  No webhook deliveries captured yet
                </p>
                <p className="text-xs max-w-md mx-auto" style={{ color: 'var(--color-text-secondary)' }}>
                  Trigger a test event from All Webhooks, ViralDashboard, or AnyChat, or send a signed webhook from your external provider.
                </p>
              </div>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--color-border)' }}>
                {logs.map((log) => (
                  <div key={log.id} className="py-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                        <span className="font-semibold uppercase" style={{ color: 'var(--color-text)' }}>
                          {log.provider}
                        </span>
                        <span aria-hidden="true" style={{ color: 'var(--color-text-tertiary)' }}>
                          ·
                        </span>
                        <code className="font-mono" style={{ color: 'var(--color-accent)' }}>
                          {log.event}
                        </code>
                        <span aria-hidden="true" style={{ color: 'var(--color-text-tertiary)' }}>
                          ·
                        </span>
                        <span style={{ color: log.verified ? '#16a34a' : '#d97706' }}>
                          {log.simulated ? 'Simulated' : log.verified ? 'Verified' : 'Unverified'}
                        </span>
                        <span aria-hidden="true" style={{ color: 'var(--color-text-tertiary)' }}>
                          ·
                        </span>
                        <span className="font-mono" style={{ color: 'var(--color-text-tertiary)' }}>
                          {log.deliveryId}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-[11px] tabular-nums" style={{ color: 'var(--color-text-tertiary)' }}>
                          {new Date(log.receivedAt).toLocaleTimeString()}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDiagnoseCapturedLog(log)}
                          className="px-2.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                          style={{
                            border: '1px solid var(--color-border)',
                            color: 'var(--color-text)',
                            background: 'var(--color-bg)',
                          }}
                        >
                          <Cpu size={11} /> Diagnose with AI
                        </button>
                      </div>
                    </div>

                    <pre
                      className="p-3 rounded-md text-[11px] font-mono overflow-x-auto max-h-48 m-0"
                      style={{
                        background: 'var(--color-bg)',
                        color: 'var(--color-text-secondary)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      {JSON.stringify(log.payload, null, 2)}
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      {confirmState && (
        <ConfirmActionModal
          open={confirmState.open}
          title={confirmState.title}
          description={confirmState.description}
          confirmLabel={confirmState.confirmLabel}
          destructive={confirmState.destructive}
          onCancel={() => setConfirmState(null)}
          onConfirm={async () => {
            const fn = confirmState.onConfirm;
            setConfirmState(null);
            await fn();
          }}
        />
      )}
    </div>
  );
}
