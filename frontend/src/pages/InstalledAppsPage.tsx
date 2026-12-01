import { useEffect, useState, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  LayoutGrid,
  Sparkles,
  GraduationCap,
  MessageSquare,
  Share2,
  PhoneCall,
  Workflow,
  ExternalLink,
  Monitor,
  BookOpen,
  RotateCw,
  Loader2,
  Copy,
  Check,
  Play,
  ArrowUpRight,
  Send,
  AlertCircle,
  CheckCircle2,
  Terminal,
  Clock,
  Globe,
} from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { ownerFetch } from '../lib/ownerSession';
import { buildOptionalAuthHeaders } from '../lib/authHeaders';
import { toBrowserProxySrc } from '../lib/proxyUrl';

type InstalledAppId =
  | 'onemin'
  | 'classin'
  | 'anychat'
  | 'viraldashboard'
  | 'dialora'
  | 'manus';

interface OneMinModelOption {
  id: string;
  label: string;
  vendor: string;
  contextWindow: string;
  strength: string;
}

interface OneMinFeaturePreset {
  id: string;
  name: string;
  category: string;
  description: string;
  defaultModel: string;
  samplePrompt: string;
}

interface OneMinStatus {
  configured: boolean;
  appUrl: string;
  docsUrl: string;
  apiBase: string;
  envVars: string[];
  models: OneMinModelOption[];
  features: OneMinFeaturePreset[];
}

interface OneMinRunResult {
  id?: string;
  provider: string;
  model: string;
  featureId: string;
  featureName: string;
  output: string;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
  latencyMs: number;
  createdAt?: string;
}

interface ReaderPreview {
  title: string;
  description: string;
  finalUrl: string;
  httpStatus: number;
  embeddable: boolean;
  frameRestrictionReason: string | null;
  headings: string[];
  paragraphs: string[];
}

interface IntegrationSummary {
  services: {
    classin: { configured: boolean; apiConfigured: boolean; mcpEndpoint: string };
    classinWebhook?: { webhookSecretConfigured: boolean; receiverPath: string };
    anychat: { configured: boolean; apiConfigured: boolean; webhookSecretConfigured: boolean; receiverPath: string };
    viralDashboard: { configured: boolean; apiConfigured: boolean; webhookSecretConfigured: boolean; receiverPath: string };
    dialora?: { configured: boolean; baseUrl: string };
    dialoraWebhook?: { webhookSecretConfigured: boolean; receiverPath: string };
    manusWebhook?: { configured: boolean; apiConfigured: boolean; webhookSecretConfigured: boolean };
    onemin?: { configured: boolean; appUrl: string };
  };
}

const APP_CATALOG: Array<{
  id: InstalledAppId;
  name: string;
  tagline: string;
  url: string;
  docsUrl: string;
  icon: typeof Sparkles;
  nativeRoute: string;
  nativeRouteLabel: string;
}> = [
  {
    id: 'onemin',
    name: '1min.AI Studio',
    tagline: 'Multi-model AI gateway (GPT-4o, Claude Sonnet 4.5, DeepSeek, Gemini) + run history & live web workspace',
    url: 'https://app.1min.ai/',
    docsUrl: 'https://docs.1min.ai/docs/api/openai-compatible',
    icon: Sparkles,
    nativeRoute: '/subagents',
    nativeRouteLabel: 'Tri-Model Subagents',
  },
  {
    id: 'classin',
    name: 'ClassIn App & MCP',
    tagline: 'Interactive online classrooms, 8 MCP tools, 5 runnable AI educational agents & signed EEO webhooks',
    url: 'https://www.classin.com/',
    docsUrl: 'https://docs.eeo.cn/api/en/',
    icon: GraduationCap,
    nativeRoute: '/education',
    nativeRouteLabel: 'Full ClassIn MCP & 5 Agents',
  },
  {
    id: 'anychat',
    name: 'AnyChat.one',
    tagline: 'Omnichannel WhatsApp, LiveChat, Messenger, IG & CRM inbox with Developer API Explorer & 18 webhook events',
    url: 'https://app.anychat.one/',
    docsUrl: 'https://docs.anychat.one/developers/api',
    icon: MessageSquare,
    nativeRoute: '/webhooks',
    nativeRouteLabel: 'Webhooks & AnyChat Console',
  },
  {
    id: 'viraldashboard',
    name: 'ViralDashboard',
    tagline: 'Social publishing, Public API v1 subscriptions & multi-country ZW / MZ / ZA campaign dispatch',
    url: 'https://app.viraldashboard.io/',
    docsUrl: 'https://viraldashboard.io/en/developers/docs/webhooks',
    icon: Share2,
    nativeRoute: '/jarvis-social',
    nativeRouteLabel: 'Jarvis Social (ZW/MZ/ZA)',
  },
  {
    id: 'dialora',
    name: 'Dialora Voice AI',
    tagline: 'AI voice agents, inbound/outbound phone calls, WhatsApp QR voice routing & call transcript webhooks',
    url: 'https://app.dialora.ai/dashboard',
    docsUrl: 'https://app.dialora.ai/dashboard',
    icon: PhoneCall,
    nativeRoute: '/dialora',
    nativeRouteLabel: 'Full Dialora Console',
  },
  {
    id: 'manus',
    name: 'Manus AI v2',
    tagline: 'Autonomous Manus tasks, projects, RSA-SHA256 signed webhooks & Engagement Agent Queue',
    url: 'https://open.manus.ai/',
    docsUrl: 'https://open.manus.ai/docs/v2/webhooks-overview',
    icon: Workflow,
    nativeRoute: '/manus',
    nativeRouteLabel: 'Full Manus AI Console',
  },
];

export function InstalledAppsPage() {
  const { getIdToken } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialApp = (searchParams.get('app') as InstalledAppId | null) || 'onemin';
  const validInitial: InstalledAppId = APP_CATALOG.some((a) => a.id === initialApp) ? initialApp : 'onemin';
  const [activeApp, setActiveApp] = useState<InstalledAppId>(validInitial);

  const [oneminStatus, setOneminStatus] = useState<OneMinStatus | null>(null);
  const [integrations, setIntegrations] = useState<IntegrationSummary | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Every app defaults to Native Workspace so there is never an X-Frame-Options blank wall
  const [viewMode, setViewMode] = useState<'workspace' | 'embed' | 'reader'>('workspace');
  const [iframeKey, setIframeKey] = useState(0);
  const [proxyTicket, setProxyTicket] = useState<string | null>(null);
  const [readerLoading, setReaderLoading] = useState(false);
  const [readerPreview, setReaderPreview] = useState<Record<string, ReaderPreview | null>>({});

  // 1min.AI Studio interactive state + run history
  const [selectedFeatureId, setSelectedFeatureId] = useState('CHAT_WITH_AI');
  const [selectedModel, setSelectedModel] = useState('gpt-4o-mini');
  const [oneminPrompt, setOneminPrompt] = useState('');
  const [oneminBusy, setOneminBusy] = useState(false);
  const [oneminResult, setOneminResult] = useState<OneMinRunResult | null>(null);
  const [oneminHistory, setOneminHistory] = useState<OneMinRunResult[]>([]);

  // Native workspace quick action state shared across ClassIn, AnyChat, ViralDashboard, Dialora, Manus
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickOutput, setQuickOutput] = useState<string>('');

  // ClassIn quick inputs
  const [ciUid, setCiUid] = useState('');
  const [ciCourseId, setCiCourseId] = useState('');
  const [ciClassId, setCiClassId] = useState('');
  const [ciCourseName, setCiCourseName] = useState('');
  const [ciLessonTopic, setCiLessonTopic] = useState('Grade 11 Mathematics — Quadratic Functions');

  // AnyChat quick inputs
  const [acEndpoint, setAcEndpoint] = useState('/v1/webhooks');
  const [acQuickConvId, setAcQuickConvId] = useState('');
  const [acQuickMsg, setAcQuickMsg] = useState('');
  const [acQuickFlowId, setAcQuickFlowId] = useState('');

  const authFetch = useCallback(
    async (url: string, init?: RequestInit) => {
      const headers = await buildOptionalAuthHeaders(getIdToken, {
        'Content-Type': 'application/json',
        ...(init?.headers || {}),
      });
      const res = await ownerFetch(url, {
        ...init,
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || data.detail || `Request failed (${res.status})`);
      return data;
    },
    [getIdToken],
  );

  const loadStatuses = useCallback(async () => {
    try {
      const headers = await buildOptionalAuthHeaders(getIdToken);
      const [omRes, intRes, proxyInitRes] = await Promise.all([
        ownerFetch('/api/onemin/status'),
        ownerFetch('/api/integrations/status'),
        ownerFetch('/api/browser/proxy-session/init', { method: 'POST', headers }).catch(() => null),
      ]);
      if (omRes.ok) {
        const om = (await omRes.json()) as OneMinStatus;
        setOneminStatus(om);
        if (om.features.length > 0 && !oneminPrompt) {
          setOneminPrompt(om.features[0].samplePrompt);
        }
      }
      if (intRes.ok) {
        setIntegrations((await intRes.json()) as IntegrationSummary);
      }
      if (proxyInitRes?.ok) {
        const proxyData = (await proxyInitRes.json().catch(() => ({}))) as { ticket?: string };
        if (proxyData.ticket) setProxyTicket(proxyData.ticket);
      }
    } catch {
      // ignore transient startup load
    }
  }, [getIdToken, oneminPrompt]);

  useEffect(() => {
    void loadStatuses();
  }, [loadStatuses]);

  const handleSelectApp = (appId: InstalledAppId) => {
    setActiveApp(appId);
    setSearchParams({ app: appId });
    setNotice(null);
    setQuickOutput('');
    setQuickTitle('');
    setViewMode('workspace');
  };

  const handleLoadReaderPreview = async (url: string) => {
    setReaderLoading(true);
    setNotice(null);
    try {
      const data = (await authFetch('/api/browser/preview', {
        method: 'POST',
        body: JSON.stringify({ url }),
      })) as ReaderPreview | { preview?: ReaderPreview };
      const preview = ((data as { preview?: ReaderPreview }).preview ?? data) as ReaderPreview;
      setReaderPreview((prev) => ({ ...prev, [url]: preview }));
      setViewMode('reader');
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load Reader Mode preview.' });
    } finally {
      setReaderLoading(false);
    }
  };

  const handleCopy = (key: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleSelectOneMinFeature = (feature: OneMinFeaturePreset) => {
    setSelectedFeatureId(feature.id);
    setSelectedModel(feature.defaultModel);
    setOneminPrompt(feature.samplePrompt);
  };

  const handleRunOneMin = async () => {
    if (!oneminPrompt.trim()) {
      setNotice({ type: 'err', text: 'Enter a prompt to run 1min.AI Studio.' });
      return;
    }
    setOneminBusy(true);
    setNotice(null);
    try {
      const data = (await authFetch('/api/onemin/run', {
        method: 'POST',
        body: JSON.stringify({
          prompt: oneminPrompt,
          featureId: selectedFeatureId,
          model: selectedModel,
        }),
      })) as OneMinRunResult;
      const stamped: OneMinRunResult = {
        ...data,
        id: `om-${Date.now()}`,
        createdAt: new Date().toLocaleTimeString(),
      };
      setOneminResult(stamped);
      setOneminHistory((prev) => [stamped, ...prev].slice(0, 6));
      setNotice({ type: 'ok', text: `1min.AI (${data.model}) completed in ${(data.latencyMs / 1000).toFixed(1)} s.` });
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : '1min.AI request failed' });
    } finally {
      setOneminBusy(false);
    }
  };

  const runQuickAction = async (
    label: string,
    fn: () => Promise<unknown>,
  ) => {
    setQuickBusy(true);
    setNotice(null);
    try {
      const data = await fn();
      setQuickTitle(label);
      setQuickOutput(JSON.stringify(data, null, 2));
      setNotice({ type: 'ok', text: `${label} completed.` });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : `${label} failed`;
      setQuickTitle(`${label} Error`);
      setQuickOutput(JSON.stringify({ error: msg }, null, 2));
      setNotice({ type: 'err', text: msg });
    } finally {
      setQuickBusy(false);
    }
  };

  const handleQuickWebhookTest = (
    provider: 'classin' | 'anychat' | 'viraldashboard' | 'dialora' | 'manus',
    event: string,
  ) =>
    void runQuickAction(`Simulated ${provider} "${event}" Webhook`, () =>
      authFetch('/api/webhooks/simulate', {
        method: 'POST',
        body: JSON.stringify({ provider, event }),
      }),
    );

  const isAppReady = (id: InstalledAppId): boolean => {
    if (id === 'onemin') return Boolean(oneminStatus?.configured);
    if (id === 'classin') return Boolean(integrations?.services.classin.configured);
    if (id === 'anychat') return Boolean(integrations?.services.anychat.configured);
    if (id === 'viraldashboard') return Boolean(integrations?.services.viralDashboard.configured);
    if (id === 'dialora') return Boolean(integrations?.services.dialora?.configured);
    return Boolean(
      integrations?.services.manusWebhook?.apiConfigured ||
        integrations?.services.manusWebhook?.webhookSecretConfigured,
    );
  };

  const currentMeta = APP_CATALOG.find((a) => a.id === activeApp) || APP_CATALOG[0];
  const currentPreview = readerPreview[currentMeta.url] || null;
  const readyCount = APP_CATALOG.filter((a) => isAppReady(a.id)).length;

  return (
    <div className="flex-1 overflow-y-auto px-6 py-6" style={{ background: 'var(--color-bg)' }}>
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <LayoutGrid size={20} style={{ color: 'var(--color-accent)' }} />
              <h1 className="text-xl font-semibold tracking-tight" style={{ color: 'var(--color-text)' }}>
                Installed Apps Suite
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums" style={{ color: 'var(--color-text-secondary)' }}>
              <span>6 installed apps unified inside OpenJarvis</span>
              <span aria-hidden="true">·</span>
              <span>{readyCount} of {APP_CATALOG.length} active server-side</span>
              <span aria-hidden="true">·</span>
              <span>Native Workspace + Live Web App + Reader Mode + SSE Webhook Tracing</span>
            </div>
          </div>
        </header>

        {/* Single-line Installed App Switcher */}
        <div
          className="flex flex-wrap items-center gap-1 p-1 rounded-lg"
          style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
        >
          {APP_CATALOG.map((app) => {
            const Icon = app.icon;
            const active = activeApp === app.id;
            const ready = isAppReady(app.id);
            return (
              <button
                key={app.id}
                type="button"
                onClick={() => handleSelectApp(app.id)}
                className="flex items-center gap-2 px-3 py-2 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0"
                style={{
                  background: active ? 'var(--color-accent)' : 'transparent',
                  color: active ? '#ffffff' : 'var(--color-text-secondary)',
                }}
              >
                <Icon size={14} />
                <span>{app.name}</span>
                <span
                  aria-hidden="true"
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ background: active ? '#ffffff' : ready ? '#16a34a' : '#d97706' }}
                />
              </button>
            );
          })}
        </div>

        {/* Notice banner */}
        {notice && (
          <div
            className="px-4 py-2.5 rounded-lg text-xs flex items-center gap-2"
            style={{
              background: 'var(--color-bg-secondary)',
              border: `1px solid ${notice.type === 'ok' ? '#16a34a' : '#dc2626'}`,
              color: 'var(--color-text)',
            }}
          >
            {notice.type === 'ok' ? (
              <CheckCircle2 size={14} style={{ color: '#16a34a' }} />
            ) : (
              <AlertCircle size={14} style={{ color: '#dc2626' }} />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        {/* Active App Header & Mode Switcher */}
        <section
          className="p-4 rounded-lg flex flex-wrap items-center justify-between gap-3"
          style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
        >
          <div className="min-w-0">
            <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
              {currentMeta.name}
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
              {currentMeta.tagline}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setViewMode('workspace')}
              className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              style={{
                background: viewMode === 'workspace' ? 'var(--color-accent)' : 'var(--color-bg)',
                color: viewMode === 'workspace' ? '#ffffff' : 'var(--color-text)',
                border: '1px solid var(--color-border)',
              }}
            >
              <Terminal size={13} /> Native Workspace
            </button>
            <button
              type="button"
              onClick={() => setViewMode('embed')}
              className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              style={{
                background: viewMode === 'embed' ? 'var(--color-accent)' : 'var(--color-bg)',
                color: viewMode === 'embed' ? '#ffffff' : 'var(--color-text)',
                border: '1px solid var(--color-border)',
              }}
            >
              <Monitor size={13} /> Live Web App
            </button>
            <button
              type="button"
              disabled={readerLoading}
              onClick={() => void handleLoadReaderPreview(currentMeta.url)}
              className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              style={{
                background: viewMode === 'reader' ? 'var(--color-accent)' : 'var(--color-bg)',
                color: viewMode === 'reader' ? '#ffffff' : 'var(--color-text)',
                border: '1px solid var(--color-border)',
              }}
            >
              {readerLoading ? <Loader2 size={13} className="animate-spin" /> : <BookOpen size={13} />}
              Reader Mode
            </button>
            <a
              href={currentMeta.url}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
              style={{
                background: 'var(--color-bg)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
              }}
            >
              <ExternalLink size={13} /> Pop Out
            </a>
            <button
              type="button"
              onClick={() => navigate(currentMeta.nativeRoute)}
              className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              style={{
                background: 'var(--color-bg)',
                color: 'var(--color-accent)',
                border: '1px solid var(--color-border)',
              }}
            >
              {currentMeta.nativeRouteLabel} <ArrowUpRight size={12} />
            </button>
          </div>
        </section>

        {/* NATIVE WORKSPACES */}
        {viewMode === 'workspace' && activeApp === 'onemin' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {(oneminStatus?.features || []).map((feat) => {
                const selected = selectedFeatureId === feat.id;
                return (
                  <button
                    key={feat.id}
                    type="button"
                    onClick={() => handleSelectOneMinFeature(feat)}
                    className="p-3.5 rounded-lg text-left cursor-pointer transition-colors space-y-1"
                    style={{
                      background: 'var(--color-bg-secondary)',
                      border: `1px solid ${selected ? 'var(--color-accent)' : 'var(--color-border)'}`,
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold" style={{ color: 'var(--color-text)' }}>
                        {feat.name}
                      </span>
                      <span style={{ color: 'var(--color-text-tertiary)' }}>{feat.category}</span>
                    </div>
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
                      {feat.description}
                    </p>
                  </button>
                );
              })}
            </div>

            <section
              className="p-4 rounded-lg space-y-3"
              style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold" style={{ color: 'var(--color-text)' }}>
                    Model
                  </span>
                  <select
                    value={selectedModel}
                    onChange={(e) => setSelectedModel(e.target.value)}
                    className="px-2.5 py-1.5 rounded-md text-xs outline-none"
                    style={{
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                      border: '1px solid var(--color-border)',
                    }}
                  >
                    {(oneminStatus?.models || []).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} ({m.vendor} · {m.contextWindow})
                      </option>
                    ))}
                  </select>
                </div>

                <span className="text-xs" style={{ color: oneminStatus?.configured ? '#16a34a' : '#d97706' }}>
                  {oneminStatus?.configured
                    ? 'ONEMIN_API_KEY Live on Server'
                    : 'Add ONEMIN_API_KEY in Settings -> Secrets'}
                </span>
              </div>

              <textarea
                rows={4}
                value={oneminPrompt}
                onChange={(e) => setOneminPrompt(e.target.value)}
                placeholder="Write a prompt for 1min.AI Studio (multi-model chat, social posts, TypeScript code, PT/EN translation, ClassIn lessons)..."
                className="w-full rounded-md p-3 text-sm outline-none resize-y leading-relaxed"
                style={{
                  background: 'var(--color-bg)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                }}
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                  Executes server-side via 1min.AI OpenAI-compatible gateway · No client-side secrets.
                </span>
                <button
                  type="button"
                  disabled={oneminBusy}
                  onClick={() => void handleRunOneMin()}
                  className="px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                >
                  {oneminBusy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                  {oneminBusy ? 'Running 1min.AI...' : 'Run in 1min.AI Studio'}
                </button>
              </div>

              {oneminResult && (
                <div className="pt-4 space-y-2.5" style={{ borderTop: '1px solid var(--color-border)' }}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div
                      className="flex flex-wrap items-center gap-2 text-xs tabular-nums"
                      style={{ color: 'var(--color-text-secondary)' }}
                    >
                      <span className="font-mono">{oneminResult.model}</span>
                      <span aria-hidden="true">·</span>
                      <span>{oneminResult.featureName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{(oneminResult.latencyMs / 1000).toFixed(1)} s</span>
                      {oneminResult.usage.totalTokens > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{oneminResult.usage.totalTokens} tokens</span>
                        </>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy('onemin-out', oneminResult.output)}
                      className="px-2.5 py-1 rounded-md text-xs inline-flex items-center gap-1 cursor-pointer"
                      style={{
                        background: 'var(--color-bg)',
                        color: 'var(--color-text)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      {copiedKey === 'onemin-out' ? <Check size={12} /> : <Copy size={12} />}
                      {copiedKey === 'onemin-out' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <pre
                    className="p-3.5 rounded-md text-xs whitespace-pre-wrap break-words font-sans leading-relaxed max-h-[420px] overflow-y-auto m-0"
                    style={{
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                      border: '1px solid var(--color-border)',
                    }}
                  >
                    {oneminResult.output}
                  </pre>
                </div>
              )}
            </section>

            {oneminHistory.length > 1 && (
              <section
                className="p-4 rounded-lg space-y-2.5"
                style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
              >
                <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                  <Clock size={13} style={{ color: 'var(--color-accent)' }} />
                  Recent 1min.AI Session Runs ({oneminHistory.length})
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  {oneminHistory.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setOneminResult(item)}
                      className="p-2.5 rounded-md text-left cursor-pointer space-y-1"
                      style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-mono font-semibold" style={{ color: 'var(--color-accent)' }}>
                          {item.model}
                        </span>
                        <span style={{ color: 'var(--color-text-tertiary)' }}>{item.createdAt}</span>
                      </div>
                      <p className="text-xs truncate" style={{ color: 'var(--color-text-secondary)' }}>
                        {item.featureName}
                      </p>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {viewMode === 'workspace' && activeApp === 'classin' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section
              className="p-4 rounded-lg space-y-3"
              style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
            >
              <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                ClassIn Classroom Launcher &amp; Courses (MCP)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  value={ciUid}
                  onChange={(e) => setCiUid(e.target.value)}
                  placeholder="User UID"
                  className="px-3 py-2 rounded-md text-xs outline-none"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                />
                <input
                  value={ciCourseId}
                  onChange={(e) => setCiCourseId(e.target.value)}
                  placeholder="Course ID"
                  className="px-3 py-2 rounded-md text-xs outline-none"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                />
                <input
                  value={ciClassId}
                  onChange={(e) => setCiClassId(e.target.value)}
                  placeholder="Lesson ID"
                  className="px-3 py-2 rounded-md text-xs outline-none"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={quickBusy || !ciUid.trim() || !ciCourseId.trim() || !ciClassId.trim()}
                  onClick={() =>
                    void runQuickAction('ClassIn Launch Link', () =>
                      authFetch('/api/classin/tools/get_classroom_launch_link', {
                        method: 'POST',
                        body: JSON.stringify({ uid: ciUid.trim(), courseId: ciCourseId.trim(), classId: ciClassId.trim() }),
                      }),
                    )
                  }
                  className="px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                >
                  Get Launch Link
                </button>
                <button
                  type="button"
                  disabled={quickBusy}
                  onClick={() =>
                    void runQuickAction('ClassIn Courses List', () =>
                      authFetch('/api/classin/tools/list_courses', {
                        method: 'POST',
                        body: JSON.stringify({ page: 1, perpage: 20 }),
                      }),
                    )
                  }
                  className="px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                >
                  List Courses
                </button>
                <button
                  type="button"
                  disabled={quickBusy}
                  onClick={() => handleQuickWebhookTest('classin', 'recording.ready')}
                  className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                >
                  <Play size={11} /> Test Recording Webhook
                </button>
              </div>
            </section>

            <section
              className="p-4 rounded-lg space-y-3"
              style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
            >
              <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                Quick Course Creator &amp; Blackboard Lesson Plan
              </h3>
              <div className="flex gap-2">
                <input
                  value={ciCourseName}
                  onChange={(e) => setCiCourseName(e.target.value)}
                  placeholder="New ClassIn course title"
                  className="flex-1 px-3 py-2 rounded-md text-xs outline-none"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                />
                <button
                  type="button"
                  disabled={quickBusy || !ciCourseName.trim()}
                  onClick={() =>
                    void runQuickAction('Create ClassIn Course', () =>
                      authFetch('/api/classin/tools/create_course', {
                        method: 'POST',
                        body: JSON.stringify({ courseName: ciCourseName.trim() }),
                      }),
                    )
                  }
                  className="px-3 py-2 rounded-md text-xs font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                >
                  Create Course
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  value={ciLessonTopic}
                  onChange={(e) => setCiLessonTopic(e.target.value)}
                  placeholder="Lesson plan topic"
                  className="flex-1 px-3 py-2 rounded-md text-xs outline-none"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                />
                <button
                  type="button"
                  disabled={quickBusy || !ciLessonTopic.trim()}
                  onClick={() =>
                    void runQuickAction('ClassIn Blackboard Lesson Plan', () =>
                      authFetch('/api/classin/tools/generate_lesson_plan', {
                        method: 'POST',
                        body: JSON.stringify({ topic: ciLessonTopic.trim(), gradeLevel: 'Grade 11 CAPS', durationMinutes: 45 }),
                      }),
                    )
                  }
                  className="px-3 py-2 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                >
                  Build Plan
                </button>
              </div>
            </section>
          </div>
        )}

        {viewMode === 'workspace' && activeApp === 'anychat' && (
          <section
            className="p-4 rounded-lg space-y-4"
            style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                  AnyChat.one Omnichannel API Explorer &amp; Signed Webhook Bridge
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                  Receiver <code className="font-mono">/webhooks/anychat</code> · Query live contacts, conversations, channels, flows, or send Golden-Rule compliant replies.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => navigate(`/browser?url=${encodeURIComponent('https://app.anychat.one/')}`)}
                  className="px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                >
                  <Globe size={12} /> Open AnyChat App
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/webhooks?tab=anychat')}
                  className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                >
                  Full AnyChat Console <ArrowUpRight size={12} />
                </button>
                <button
                  type="button"
                  disabled={quickBusy}
                  onClick={() => handleQuickWebhookTest('anychat', 'whatsapp.incoming')}
                  className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                >
                  <Play size={12} /> Test WhatsApp Incoming Webhook
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {[
                { label: 'List Webhooks', path: '/v1/webhooks' },
                { label: 'List Conversations', path: '/v1/conversations' },
                { label: 'List Contacts', path: '/v1/contacts' },
                { label: 'List Channels', path: '/v1/channels' },
                { label: 'List Flows', path: '/v1/flows' },
              ].map((preset) => (
                <button
                  key={preset.path}
                  type="button"
                  disabled={quickBusy}
                  onClick={() => {
                    setAcEndpoint(preset.path);
                    void runQuickAction(`AnyChat GET ${preset.path}`, () =>
                      authFetch('/api/anychat/proxy', {
                        method: 'POST',
                        body: JSON.stringify({ method: 'GET', path: preset.path, authMode: 'both' }),
                      }),
                    );
                  }}
                  className="px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="flex gap-2">
              <input
                value={acEndpoint}
                onChange={(e) => setAcEndpoint(e.target.value)}
                placeholder="/v1/webhooks"
                className="flex-1 px-3 py-2 rounded-md text-xs font-mono outline-none"
                style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
              />
              <button
                type="button"
                disabled={quickBusy}
                onClick={() =>
                  void runQuickAction(`AnyChat GET ${acEndpoint}`, () =>
                    authFetch('/api/anychat/proxy', {
                      method: 'POST',
                      body: JSON.stringify({ method: 'GET', path: acEndpoint, authMode: 'both' }),
                    }),
                  )
                }
                className="px-3.5 py-2 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                style={{ background: 'var(--color-accent)', color: '#ffffff' }}
              >
                Query AnyChat API
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2" style={{ borderTop: '1px solid var(--color-border)' }}>
              <div className="flex flex-wrap gap-2">
                <input
                  value={acQuickConvId}
                  onChange={(e) => setAcQuickConvId(e.target.value)}
                  placeholder="Conversation ID"
                  className="w-36 px-2.5 py-1.5 rounded-md text-xs font-mono outline-none"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                />
                <input
                  value={acQuickMsg}
                  onChange={(e) => setAcQuickMsg(e.target.value)}
                  placeholder="Customer msg (for AI draft) or reply text..."
                  className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-md text-xs outline-none"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                />
                <button
                  type="button"
                  disabled={quickBusy || !acQuickMsg.trim()}
                  onClick={() =>
                    void runQuickAction('AnyChat AI Draft Reply', () =>
                      authFetch('/api/anychat/draft-reply', {
                        method: 'POST',
                        body: JSON.stringify({ channel: 'whatsapp', message: acQuickMsg.trim() }),
                      }),
                    )
                  }
                  className="px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                >
                  AI Draft
                </button>
                <button
                  type="button"
                  disabled={quickBusy || !acQuickConvId.trim() || !acQuickMsg.trim()}
                  onClick={() =>
                    void runQuickAction('AnyChat Send Message', () =>
                      authFetch('/api/anychat/send-message', {
                        method: 'POST',
                        body: JSON.stringify({ conversationId: acQuickConvId.trim(), channel: 'whatsapp', text: acQuickMsg.trim() }),
                      }),
                    )
                  }
                  className="px-2.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                >
                  Send Reply
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  value={acQuickFlowId}
                  onChange={(e) => setAcQuickFlowId(e.target.value)}
                  placeholder="AnyChat Flow ID to trigger"
                  className="flex-1 px-2.5 py-1.5 rounded-md text-xs font-mono outline-none"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                />
                <button
                  type="button"
                  disabled={quickBusy || !acQuickFlowId.trim()}
                  onClick={() =>
                    void runQuickAction(`Trigger Flow ${acQuickFlowId.trim()}`, () =>
                      authFetch('/api/anychat/flows/trigger', {
                        method: 'POST',
                        body: JSON.stringify({ flowId: acQuickFlowId.trim() }),
                      }),
                    )
                  }
                  className="px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                >
                  Trigger Flow
                </button>
              </div>
            </div>
          </section>
        )}

        {viewMode === 'workspace' && activeApp === 'viraldashboard' && (
          <section
            className="p-4 rounded-lg space-y-4"
            style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                  ViralDashboard Public API v1 &amp; Multi-Country ZW / MZ / ZA Workspace
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                  Receiver <code className="font-mono">/webhooks/viraldashboard</code> · Inspect live subscriptions, available webhook events, or simulate publishing callbacks.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={quickBusy}
                  onClick={() => handleQuickWebhookTest('viraldashboard', 'post.published')}
                  className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                >
                  <Play size={11} /> Test post.published
                </button>
                <button
                  type="button"
                  disabled={quickBusy}
                  onClick={() => handleQuickWebhookTest('viraldashboard', 'post.failed')}
                  className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                >
                  <Play size={11} /> Test post.failed
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={quickBusy}
                onClick={() =>
                  void runQuickAction('ViralDashboard Subscriptions', () =>
                    authFetch('/api/viraldashboard/webhooks'),
                  )
                }
                className="px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--color-accent)', color: '#ffffff' }}
              >
                Fetch Webhook Subscriptions
              </button>
              <button
                type="button"
                disabled={quickBusy}
                onClick={() =>
                  void runQuickAction('ViralDashboard Event Catalog', () =>
                    authFetch('/api/viraldashboard/webhook-events'),
                  )
                }
                className="px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
              >
                Fetch Available Events
              </button>
            </div>
          </section>
        )}

        {viewMode === 'workspace' && activeApp === 'dialora' && (
          <section
            className="p-4 rounded-lg space-y-4"
            style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                  Dialora Voice AI Agents, Calls &amp; Transcript Webhooks
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                  Receiver <code className="font-mono">/webhooks/dialora</code> · Fetch live voice agents, recent call logs, and phone numbers using <code className="font-mono">DIALORA_API_KEY</code>.
                </p>
              </div>
              <button
                type="button"
                disabled={quickBusy}
                onClick={() => handleQuickWebhookTest('dialora', 'call.completed')}
                className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
              >
                <Play size={11} /> Test call.completed Webhook
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={quickBusy}
                onClick={() => void runQuickAction('Dialora Voice Agents', () => authFetch('/api/dialora/agents'))}
                className="px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--color-accent)', color: '#ffffff' }}
              >
                Load Voice Agents
              </button>
              <button
                type="button"
                disabled={quickBusy}
                onClick={() => void runQuickAction('Dialora Call History', () => authFetch('/api/dialora/calls'))}
                className="px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
              >
                Load Recent Calls
              </button>
              <button
                type="button"
                disabled={quickBusy}
                onClick={() => void runQuickAction('Dialora Phone Numbers', () => authFetch('/api/dialora/phone-numbers'))}
                className="px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
              >
                Load Phone Numbers
              </button>
            </div>
          </section>
        )}

        {viewMode === 'workspace' && activeApp === 'manus' && (
          <section
            className="p-4 rounded-lg space-y-4"
            style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                  Manus AI v2 Autonomous Tasks &amp; Engagement Agent Queue
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                  Receiver <code className="font-mono">/webhooks/manus</code> · RSA-SHA256 verified callbacks logged to <code className="font-mono">manus_events</code> and queued for 24/7 Engagement.
                </p>
              </div>
              <button
                type="button"
                disabled={quickBusy}
                onClick={() => handleQuickWebhookTest('manus', 'task_stopped')}
                className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
              >
                <Play size={11} /> Test task_stopped Webhook
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => navigate(`/browser?url=${encodeURIComponent('https://manus.im/')}`)}
                className="px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                style={{ background: 'var(--color-accent)', color: '#ffffff' }}
              >
                <Globe size={12} /> Manus.im Login (App Browser)
              </button>
              <a
                href="https://manus.im/"
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
              >
                Open manus.im <ExternalLink size={12} />
              </a>
              <button
                type="button"
                disabled={quickBusy}
                onClick={() => void runQuickAction('Manus Tasks', () => authFetch('/api/manus/tasks'))}
                className="px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap"
                style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
              >
                Fetch Manus Tasks
              </button>
              <button
                type="button"
                disabled={quickBusy}
                onClick={() => void runQuickAction('Manus Projects', () => authFetch('/api/manus/projects'))}
                className="px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap"
                style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
              >
                Fetch Projects
              </button>
              <button
                type="button"
                disabled={quickBusy}
                onClick={() => void runQuickAction('Manus Engagement Queue', () => authFetch('/api/manus/engagement-queue'))}
                className="px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap"
                style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
              >
                Inspect Engagement Queue
              </button>
            </div>
          </section>
        )}

        {/* Quick Workspace Output Console */}
        {viewMode === 'workspace' && quickOutput && (
          <section
            className="p-4 rounded-lg space-y-2"
            style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold" style={{ color: 'var(--color-text)' }}>
                {quickTitle || 'Response'}
              </span>
              <button
                type="button"
                onClick={() => handleCopy('quick-out', quickOutput)}
                className="px-2 py-1 rounded text-[11px] inline-flex items-center gap-1 cursor-pointer"
                style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
              >
                {copiedKey === 'quick-out' ? <Check size={11} /> : <Copy size={11} />}
                {copiedKey === 'quick-out' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre
              className="p-3 rounded-md text-xs font-mono overflow-x-auto max-h-72 m-0"
              style={{
                background: 'var(--color-bg)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
              }}
            >
              {quickOutput}
            </pre>
          </section>
        )}

        {/* Embedded Web App or Reader Mode Viewport */}
        {viewMode !== 'workspace' && (
          <section
            className="rounded-lg overflow-hidden"
            style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
          >
            <div
              className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
              style={{ borderBottom: '1px solid var(--color-border)', background: 'var(--color-bg-tertiary)' }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono truncate" style={{ color: 'var(--color-text-secondary)' }}>
                  {currentMeta.url}
                </span>
                <span aria-hidden="true" style={{ color: 'var(--color-text-tertiary)' }}>
                  ·
                </span>
                <span style={{ color: 'var(--color-text-tertiary)' }}>
                  {viewMode === 'embed'
                    ? 'If the portal blocks framing, switch to Reader Mode or Pop Out'
                    : 'Server-side Reader Mode Preview'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIframeKey((k) => k + 1)}
                className="p-1.5 rounded cursor-pointer"
                style={{ color: 'var(--color-text-secondary)' }}
                title="Reload app frame"
              >
                <RotateCw size={13} />
              </button>
            </div>

            {viewMode === 'embed' ? (
              <iframe
                key={`${activeApp}-${iframeKey}-${proxyTicket || 'cookie'}`}
                src={toBrowserProxySrc(currentMeta.url, proxyTicket)}
                title={currentMeta.name}
                allow="camera; microphone; display-capture; autoplay; clipboard-read; clipboard-write; speaker-selection; fullscreen"
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
                referrerPolicy="no-referrer"
                className="w-full h-[540px] border-0 bg-white"
              />
            ) : (
              <div className="p-5 space-y-4 max-h-[540px] overflow-y-auto">
                {currentPreview ? (
                  <>
                    <div className="space-y-1">
                      <h3 className="text-base font-semibold" style={{ color: 'var(--color-text)' }}>
                        {currentPreview.title || currentMeta.name}
                      </h3>
                      <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                        {currentPreview.description || currentPreview.finalUrl}
                      </p>
                      {currentPreview.frameRestrictionReason && (
                        <p className="text-xs" style={{ color: '#d97706' }}>
                          Frame policy detected: {currentPreview.frameRestrictionReason}
                        </p>
                      )}
                    </div>
                    {(currentPreview.headings || []).length > 0 && (
                      <div className="space-y-1">
                        <h4 className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--color-text-tertiary)' }}>
                          Headings
                        </h4>
                        <ul className="space-y-1 text-xs" style={{ color: 'var(--color-text)' }}>
                          {(currentPreview.headings || []).slice(0, 12).map((h, i) => (
                            <li key={i}>• {h}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {(currentPreview.paragraphs || []).length > 0 && (
                      <div className="space-y-2">
                        {(currentPreview.paragraphs || []).slice(0, 10).map((p, i) => (
                          <p key={i} className="text-xs leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
                            {p}
                          </p>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                    Click Reader Mode above to fetch a clean server-side preview of {currentMeta.name}.
                  </p>
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
