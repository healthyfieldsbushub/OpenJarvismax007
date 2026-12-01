import { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import {
  Activity,
  Pause,
  Play,
  Trash2,
  Send,
  Copy,
  Check,
  AlertTriangle,
  Cpu,
  Braces,
  FileJson,
  Layers,
  Sparkles,
  Loader2,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { ownerFetch } from '../lib/ownerSession';
import { buildOptionalAuthHeaders } from '../lib/authHeaders';

export type DebuggerProvider = 'viraldashboard' | 'anychat' | 'dialora' | 'manus' | 'classin';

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
  provider: DebuggerProvider;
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
  provider: DebuggerProvider;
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
    DebuggerProvider,
    { count: number; avgLatencyMs: number; maxLatencyMs: number; errorCount: number }
  >;
}

interface WebhookDebuggerProps {
  user: User | null;
  getIdToken: () => Promise<string | null>;
  onDiagnoseTrace: (trace: WebhookDebugEvent) => void;
}

const DEFAULT_PROBE_TEMPLATES: Record<DebuggerProvider, { event: string; payload: Record<string, unknown> }> = {
  viraldashboard: {
    event: 'post.published',
    payload: {
      event: 'post.published',
      data: {
        post_id: 100482,
        brand_id: 412,
        platform: 'facebook',
        country: 'ZA',
        currency: 'ZAR',
        published_at: new Date().toISOString(),
      },
    },
  },
  anychat: {
    event: 'whatsapp.incoming',
    payload: {
      event: 'whatsapp.incoming',
      channel: 'whatsapp',
      contact: { phone: '+27834474639', name: 'Thabo Mokoena', country: 'ZA' },
      message: { id: 'wamid_8821', type: 'text', body: 'Please send ProAgri SA ZAR quote' },
    },
  },
  dialora: {
    event: 'call.completed',
    payload: {
      event: 'call.completed',
      call_id: 'dl_99182',
      caller: '+258841234567',
      country: 'MZ',
      duration_sec: 142,
      transcript: 'Olá, quero confirmar a disponibilidade em Maputo.',
    },
  },
  manus: {
    event: 'task_stopped',
    payload: {
      event_type: 'task_stopped',
      event_id: 'evt_manus_4401',
      task_detail: {
        task_id: 'tsk_92014',
        country: 'ZW',
        currency: 'USD',
        compliance_passed: true,
        summary: 'Completed multi-country content check.',
      },
    },
  },
  classin: {
    event: 'recording.ready',
    payload: {
      event: 'recording.ready',
      courseId: '40219',
      classId: '88410',
      attendedStudents: 18,
      absentStudents: 2,
      recordingUrl: 'https://www.classin.com/',
      country: 'ZA',
    },
  },
};

function statusColor(code: number): string {
  if (code >= 200 && code < 300) return '#16a34a';
  if (code >= 400 && code < 500) return '#d97706';
  return '#dc2626';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function WebhookDebugger({ user, getIdToken, onDiagnoseTrace }: WebhookDebuggerProps) {
  const [traces, setTraces] = useState<WebhookDebugEvent[]>([]);
  const [metrics, setMetrics] = useState<WebhookDebuggerMetrics | null>(null);
  const [schemas, setSchemas] = useState<SchemaRegistryEntry[]>([]);
  const [providerFilter, setProviderFilter] = useState<'all' | DebuggerProvider>('all');
  const [selectedTraceId, setSelectedTraceId] = useState<string | null>(null);
  const [inspectorView, setInspectorView] = useState<'schema' | 'payload' | 'registry'>('schema');

  const [streamPaused, setStreamPaused] = useState(false);
  const [streamStatus, setStreamStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'paused'>('disconnected');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Interactive Payload Probe
  const [probeProvider, setProbeProvider] = useState<DebuggerProvider>('viraldashboard');
  const [probeEvent, setProbeEvent] = useState(DEFAULT_PROBE_TEMPLATES.viraldashboard.event);
  const [probeJson, setProbeJson] = useState(
    JSON.stringify(DEFAULT_PROBE_TEMPLATES.viraldashboard.payload, null, 2),
  );
  const [probeBusy, setProbeBusy] = useState(false);
  const [probeOpen, setProbeOpen] = useState(true);

  const pausedRef = useRef(streamPaused);
  pausedRef.current = streamPaused;

  const fetchSnapshot = useCallback(async () => {
    const headers = await buildOptionalAuthHeaders(getIdToken);
    const qs = providerFilter !== 'all' ? `?provider=${encodeURIComponent(providerFilter)}` : '';
    const res = await ownerFetch(`/api/webhooks/debug/snapshot${qs}`, {
      headers,
    });
    if (!res.ok) return;
    const data = await res.json();
    setTraces(Array.isArray(data.events) ? data.events : []);
    setMetrics(data.metrics || null);
    setSchemas(Array.isArray(data.schemas) ? data.schemas : []);
  }, [getIdToken, providerFilter]);

  // Real-time Server-Sent Events stream over authenticated fetch ReadableStream (no polling!)
  useEffect(() => {
    let cancelled = false;
    let reconnectTimer: number | null = null;
    let activeController: AbortController | null = null;

    const connect = async () => {
      if (cancelled) return;
      setStreamStatus(pausedRef.current ? 'paused' : 'connecting');

      const headers = await buildOptionalAuthHeaders(getIdToken, {
        Accept: 'text/event-stream',
      });
      if (cancelled) return;

      activeController = new AbortController();
      try {
        const res = await ownerFetch('/api/webhooks/debug/stream', {
          method: 'GET',
          headers,
          signal: activeController.signal,
        });

        if (!res.ok || !res.body) {
          throw new Error(`Stream connection failed (${res.status})`);
        }

        setStreamStatus(pausedRef.current ? 'paused' : 'connected');
        setErrorMsg(null);

        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        while (!cancelled) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let boundary = buffer.indexOf('\n\n');
          while (boundary !== -1) {
            const rawBlock = buffer.slice(0, boundary).trim();
            buffer = buffer.slice(boundary + 2);
            boundary = buffer.indexOf('\n\n');

            if (!rawBlock || rawBlock.startsWith(':')) continue;

            let eventType = 'message';
            const dataLines: string[] = [];
            for (const line of rawBlock.split('\n')) {
              if (line.startsWith('event:')) {
                eventType = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trim());
              }
            }
            if (dataLines.length === 0) continue;

            let parsed: Record<string, unknown>;
            try {
              parsed = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
            } catch {
              continue;
            }

            if (eventType === 'init') {
              const initEvents = Array.isArray(parsed.events) ? (parsed.events as WebhookDebugEvent[]) : [];
              setTraces(initEvents);
              setMetrics((parsed.metrics as WebhookDebuggerMetrics) || null);
              setSchemas(Array.isArray(parsed.schemas) ? (parsed.schemas as SchemaRegistryEntry[]) : []);
            } else if (eventType === 'trace' && !pausedRef.current) {
              const incoming = parsed.event as WebhookDebugEvent | undefined;
              if (incoming) {
                setTraces((prev) => {
                  // Idempotent dedupe by trace id
                  if (prev.some((t) => t.id === incoming.id)) return prev;
                  return [incoming, ...prev].slice(0, 250);
                });
                setSelectedTraceId((curr) => curr ?? incoming.id);
              }
              if (parsed.metrics) {
                setMetrics(parsed.metrics as WebhookDebuggerMetrics);
              }
              // Refresh schema registry cleanly when a new trace arrives
              void fetchSnapshot();
            } else if (eventType === 'cleared') {
              setTraces([]);
              setSchemas([]);
              setSelectedTraceId(null);
              if (parsed.metrics) {
                setMetrics(parsed.metrics as WebhookDebuggerMetrics);
              }
            }
          }
        }
      } catch (err: unknown) {
        if (cancelled) return;
        if (err instanceof Error && err.name === 'AbortError') return;
        setStreamStatus('disconnected');
        reconnectTimer = window.setTimeout(() => {
          void connect();
        }, 3000);
      }
    };

    void connect();

    return () => {
      cancelled = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      activeController?.abort();
    };
  }, [getIdToken, fetchSnapshot]);

  const handleTogglePause = () => {
    setStreamPaused((prev) => {
      const next = !prev;
      setStreamStatus(next ? 'paused' : 'connected');
      if (!next) {
        void fetchSnapshot();
      }
      return next;
    });
  };

  const handleProviderTemplateChange = (prov: DebuggerProvider) => {
    setProbeProvider(prov);
    const tpl = DEFAULT_PROBE_TEMPLATES[prov];
    setProbeEvent(tpl.event);
    setProbeJson(JSON.stringify(tpl.payload, null, 2));
  };

  const handleInjectSchemaDrift = () => {
    try {
      const parsed = JSON.parse(probeJson) as Record<string, unknown>;
      parsed.schema_version = 2;
      parsed.debug_drift_flag = `drift_${Date.now().toString().slice(-4)}`;
      if ('country' in parsed) {
        parsed.country_code = parsed.country;
        delete parsed.country;
      }
      setProbeJson(JSON.stringify(parsed, null, 2));
      setErrorMsg(null);
    } catch {
      setErrorMsg('Fix invalid JSON in the probe editor before injecting a drift field.');
    }
  };

  const handleSendProbe = async () => {
    setProbeBusy(true);
    setErrorMsg(null);
    try {
      let parsed: unknown;
      try {
        parsed = JSON.parse(probeJson);
      } catch {
        throw new Error('Probe payload is not valid JSON.');
      }
      const headers = await buildOptionalAuthHeaders(getIdToken, {
        'Content-Type': 'application/json',
      });
      const res = await ownerFetch('/api/webhooks/debug/probe', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          provider: probeProvider,
          event: probeEvent.trim() || `${probeProvider}.probe`,
          payload: parsed,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Probe failed (${res.status})`);
      if (data.trace?.id) {
        setSelectedTraceId(data.trace.id);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send webhook probe.');
    } finally {
      setProbeBusy(false);
    }
  };

  const handleClearTraces = async () => {
    const headers = await buildOptionalAuthHeaders(getIdToken);
    const qs = providerFilter !== 'all' ? `?provider=${encodeURIComponent(providerFilter)}` : '';
    await ownerFetch(`/api/webhooks/debug/events${qs}`, {
      method: 'DELETE',
      headers,
    });
    await fetchSnapshot();
  };

  const copyText = (key: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const visibleTraces =
    providerFilter === 'all' ? traces : traces.filter((t) => t.provider === providerFilter);
  const selectedTrace =
    visibleTraces.find((t) => t.id === selectedTraceId) || visibleTraces[0] || null;

  const visibleSchemas =
    providerFilter === 'all' ? schemas : schemas.filter((s) => s.provider === providerFilter);

  const latencySeries = visibleTraces.slice(0, 32).reverse();
  const maxBarLatency = Math.max(1, ...latencySeries.map((t) => t.latencyMs));

  const invocationFrequency24h = useMemo(() => {
    const now = new Date();
    const currentHourStart = new Date(now);
    currentHourStart.setMinutes(0, 0, 0);

    const buckets: Array<{ hour: string; timestamp: number; ok: number; errors: number; total: number }> = [];
    const bucketIndexByHour = new Map<number, number>();

    for (let i = 23; i >= 0; i -= 1) {
      const slot = new Date(currentHourStart.getTime() - i * 3600 * 1000);
      const key = slot.getTime();
      const label = `${String(slot.getHours()).padStart(2, '0')}:00`;
      bucketIndexByHour.set(key, buckets.length);
      buckets.push({ hour: label, timestamp: key, ok: 0, errors: 0, total: 0 });
    }

    const windowStart = buckets[0]?.timestamp ?? 0;
    for (const trace of visibleTraces) {
      const parsed = Date.parse(trace.receivedAt);
      if (!Number.isFinite(parsed) || parsed < windowStart) continue;
      const d = new Date(parsed);
      d.setMinutes(0, 0, 0);
      const idx = bucketIndexByHour.get(d.getTime());
      if (idx === undefined) continue;
      const target = buckets[idx];
      if (trace.statusCode >= 400) {
        target.errors += 1;
      } else {
        target.ok += 1;
      }
      target.total += 1;
    }

    return buckets;
  }, [visibleTraces]);

  const total24hInvocations = useMemo(
    () => invocationFrequency24h.reduce((sum, b) => sum + b.total, 0),
    [invocationFrequency24h],
  );

  return (
    <div className="space-y-5">
      {/* Control Bar */}
      <section
        className="p-4 rounded-lg flex flex-wrap items-center justify-between gap-3"
        style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
      >
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <div className="flex items-center gap-2">
            <Activity size={16} style={{ color: 'var(--color-accent)' }} />
            <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
              Real-Time Webhook Debugger
            </h2>
          </div>
          <span aria-hidden="true" style={{ color: 'var(--color-text-tertiary)' }}>
            ·
          </span>
          <span
            className="text-xs font-medium inline-flex items-center gap-1.5"
            style={{
              color:
                streamStatus === 'connected'
                  ? '#16a34a'
                  : streamStatus === 'paused'
                    ? '#d97706'
                    : 'var(--color-text-secondary)',
            }}
          >
            <span
              aria-hidden="true"
              className="w-2 h-2 rounded-full"
              style={{
                background:
                  streamStatus === 'connected'
                    ? '#16a34a'
                    : streamStatus === 'paused'
                      ? '#d97706'
                      : 'var(--color-text-tertiary)',
              }}
            />
            {streamStatus === 'connected'
              ? 'SSE Live Stream Connected'
              : streamStatus === 'paused'
                ? 'Stream Paused'
                : streamStatus === 'connecting'
                  ? 'Connecting Stream...'
                  : 'Reconnecting...'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={providerFilter}
            onChange={(e) => setProviderFilter(e.target.value as 'all' | DebuggerProvider)}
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

          <button
            type="button"
            onClick={handleTogglePause}
            className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            style={{
              background: 'var(--color-bg)',
              color: 'var(--color-text)',
              border: '1px solid var(--color-border)',
            }}
          >
            {streamPaused ? <Play size={12} /> : <Pause size={12} />}
            {streamPaused ? 'Resume' : 'Pause'}
          </button>

          <button
            type="button"
            onClick={() => setProbeOpen((o) => !o)}
            className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            style={{
              background: probeOpen ? 'var(--color-accent)' : 'var(--color-bg)',
              color: probeOpen ? '#ffffff' : 'var(--color-text)',
              border: '1px solid var(--color-border)',
            }}
          >
            <Send size={12} /> Live Probe
          </button>

          <button
            type="button"
            disabled={visibleTraces.length === 0}
            onClick={() => void handleClearTraces()}
            className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            style={{
              background: 'var(--color-bg)',
              color: 'var(--color-text-secondary)',
              border: '1px solid var(--color-border)',
            }}
          >
            <Trash2 size={12} /> Clear
          </button>
        </div>
      </section>

      {errorMsg && (
        <div
          className="px-3.5 py-2.5 rounded-lg text-xs flex items-center gap-2"
          style={{
            background: 'rgba(220, 38, 38, 0.08)',
            border: '1px solid rgba(220, 38, 38, 0.25)',
            color: '#dc2626',
          }}
        >
          <AlertTriangle size={14} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* 4-Column Flat Telemetry KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div
          className="p-4 rounded-lg space-y-1"
          style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
        >
          <div className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
            Requests Monitored
          </div>
          <div className="text-2xl font-semibold tabular-nums" style={{ color: 'var(--color-text)' }}>
            {metrics?.totalRequests ?? visibleTraces.length}
          </div>
          <div className="text-[11px] tabular-nums" style={{ color: 'var(--color-text-tertiary)' }}>
            Error rate: {metrics?.errorRatePct ?? 0}%
          </div>
        </div>

        <div
          className="p-4 rounded-lg space-y-1"
          style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
        >
          <div className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
            Avg Processing Latency
          </div>
          <div className="text-2xl font-semibold tabular-nums" style={{ color: 'var(--color-text)' }}>
            {(metrics?.avgLatencyMs ?? 0).toFixed(2)} ms
          </div>
          <div className="text-[11px] tabular-nums" style={{ color: 'var(--color-text-tertiary)' }}>
            Median (P50): {(metrics?.p50LatencyMs ?? 0).toFixed(2)} ms
          </div>
        </div>

        <div
          className="p-4 rounded-lg space-y-1"
          style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
        >
          <div className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
            P95 / Peak Latency
          </div>
          <div className="text-2xl font-semibold tabular-nums" style={{ color: 'var(--color-text)' }}>
            {(metrics?.p95LatencyMs ?? 0).toFixed(2)} ms
          </div>
          <div className="text-[11px] tabular-nums" style={{ color: 'var(--color-text-tertiary)' }}>
            Peak: {(metrics?.maxLatencyMs ?? 0).toFixed(2)} ms
          </div>
        </div>

        <div
          className="p-4 rounded-lg space-y-1"
          style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
        >
          <div className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
            Schemas &amp; Drift Alerts
          </div>
          <div className="text-2xl font-semibold tabular-nums" style={{ color: 'var(--color-text)' }}>
            {metrics?.schemaCount ?? visibleSchemas.length}
          </div>
          <div
            className="text-[11px] tabular-nums"
            style={{ color: (metrics?.schemaDriftCount ?? 0) > 0 ? '#d97706' : 'var(--color-text-tertiary)' }}
          >
            {metrics?.schemaDriftCount ?? 0} schema drift{(metrics?.schemaDriftCount ?? 0) === 1 ? '' : 's'} detected
          </div>
        </div>
      </section>

      {/* Real-Time Request Latency Timeline */}
      <section
        className="p-4 rounded-lg space-y-3"
        style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--color-text-secondary)' }}>
            Real-Time Request Latency Timeline (Latest {latencySeries.length} Requests)
          </h3>
          <span className="text-[11px] tabular-nums" style={{ color: 'var(--color-text-tertiary)' }}>
            Green = 2xx · Amber = 4xx · Red = 5xx · Click any bar to inspect schema
          </span>
        </div>

        {latencySeries.length === 0 ? (
          <div
            className="h-24 rounded-md flex items-center justify-center text-xs"
            style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)', color: 'var(--color-text-tertiary)' }}
          >
            Waiting for incoming webhook traffic or send a Live Probe below to chart latency in real time.
          </div>
        ) : (
          <div
            className="h-28 px-3 pt-4 pb-2 rounded-md flex items-end gap-1.5 overflow-x-auto"
            style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
          >
            {latencySeries.map((trace) => {
              const heightPct = Math.max(12, Math.round((trace.latencyMs / maxBarLatency) * 100));
              const isSelected = selectedTrace?.id === trace.id;
              return (
                <button
                  key={trace.id}
                  type="button"
                  onClick={() => setSelectedTraceId(trace.id)}
                  title={`${trace.provider} · ${trace.event} · HTTP ${trace.statusCode} · ${trace.latencyMs.toFixed(2)} ms`}
                  className="flex-1 min-w-[14px] max-w-[34px] h-full flex flex-col justify-end items-center gap-1 cursor-pointer group"
                >
                  <div
                    className="w-full rounded-t-sm transition-all"
                    style={{
                      height: `${heightPct}%`,
                      background: statusColor(trace.statusCode),
                      opacity: isSelected ? 1 : 0.72,
                      outline: isSelected ? '2px solid var(--color-text)' : 'none',
                    }}
                  />
                  <span className="text-[9px] tabular-nums truncate w-full text-center" style={{ color: 'var(--color-text-tertiary)' }}>
                    {trace.latencyMs.toFixed(1)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 24-Hour Webhook Invocation Frequency (Recharts) */}
      <section
        className="p-4 rounded-lg space-y-3"
        style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--color-text-secondary)' }}>
            Webhook Invocation Frequency (Last 24 Hours)
          </h3>
          <span className="text-[11px] tabular-nums" style={{ color: 'var(--color-text-tertiary)' }}>
            {total24hInvocations} total invocation{total24hInvocations === 1 ? '' : 's'}
            {providerFilter !== 'all' ? ` · ${providerFilter}` : ' · All 5 providers'}
          </span>
        </div>

        <div
          className="h-52 w-full rounded-md pt-3 pr-3 pb-1 pl-0"
          style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={invocationFrequency24h} margin={{ top: 6, right: 12, left: -12, bottom: 2 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
              <XAxis
                dataKey="hour"
                tick={{ fill: 'var(--color-text-tertiary)', fontSize: 10 }}
                tickLine={false}
                axisLine={{ stroke: 'var(--color-border)' }}
                interval={2}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: 'var(--color-text-tertiary)', fontSize: 10 }}
                tickLine={false}
                axisLine={false}
                width={36}
              />
              <Tooltip
                cursor={{ fill: 'var(--color-bg-secondary)', opacity: 0.45 }}
                contentStyle={{
                  backgroundColor: 'var(--color-bg-secondary)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 6,
                  fontSize: 11,
                  color: 'var(--color-text)',
                }}
              />
              <Legend wrapperStyle={{ fontSize: 11, color: 'var(--color-text-secondary)' }} />
              <Bar dataKey="ok" name="2xx / Verified" stackId="invocations" fill="#16a34a" radius={[2, 2, 0, 0]} />
              <Bar dataKey="errors" name="4xx / 5xx" stackId="invocations" fill="#dc2626" radius={[2, 2, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Interactive Live Payload Probe */}
      {probeOpen && (
        <section
          className="p-4 rounded-lg space-y-3"
          style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                Live Payload Probe &amp; Schema Drift Tester
              </h3>
              <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                Send a real server-side probe to measure processing latency, extract JSON schema, and verify automatic drift detection over SSE.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleInjectSchemaDrift}
                className="px-2.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                style={{
                  background: 'var(--color-bg)',
                  color: '#d97706',
                  border: '1px solid var(--color-border)',
                }}
              >
                <Sparkles size={12} /> Inject Drift Field
              </button>
              <button
                type="button"
                disabled={probeBusy}
                onClick={() => void handleSendProbe()}
                className="px-3.5 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                style={{ background: 'var(--color-accent)', color: '#ffffff' }}
              >
                {probeBusy ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
                {probeBusy ? 'Sending...' : 'Send Live Probe'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <select
              value={probeProvider}
              onChange={(e) => handleProviderTemplateChange(e.target.value as DebuggerProvider)}
              className="px-3 py-2 rounded-md text-xs outline-none"
              style={{
                background: 'var(--color-bg)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
              }}
            >
              <option value="viraldashboard">ViralDashboard (/webhooks/viraldashboard)</option>
              <option value="anychat">AnyChat.one (/webhooks/anychat)</option>
              <option value="dialora">Dialora Voice AI (/webhooks/dialora)</option>
              <option value="manus">Manus AI v2 (/webhooks/manus)</option>
              <option value="classin">ClassIn EEO (/webhooks/classin)</option>
            </select>

            <input
              value={probeEvent}
              onChange={(e) => setProbeEvent(e.target.value)}
              placeholder="Event name (e.g. post.published)"
              className="md:col-span-2 px-3 py-2 rounded-md text-xs font-mono outline-none"
              style={{
                background: 'var(--color-bg)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
              }}
            />
          </div>

          <textarea
            rows={4}
            value={probeJson}
            onChange={(e) => setProbeJson(e.target.value)}
            className="w-full rounded-md p-3 text-xs font-mono outline-none resize-y leading-relaxed"
            style={{
              background: 'var(--color-bg)',
              color: 'var(--color-text)',
              border: '1px solid var(--color-border)',
            }}
          />
        </section>
      )}

      {/* Split Master-Detail Live Request & Schema Inspector */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Live Incoming Trace Stream */}
        <div
          className="lg:col-span-5 rounded-lg overflow-hidden flex flex-col"
          style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
        >
          <div
            className="px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold"
            style={{ borderBottom: '1px solid var(--color-border)', color: 'var(--color-text)' }}
          >
            <span>Incoming Request Stream ({visibleTraces.length})</span>
            <span className="font-normal" style={{ color: 'var(--color-text-tertiary)' }}>
              Newest first
            </span>
          </div>

          {visibleTraces.length === 0 ? (
            <div className="p-6 text-xs text-center" style={{ color: 'var(--color-text-tertiary)' }}>
              No requests captured yet. Send a Live Probe above or trigger any signed webhook endpoint.
            </div>
          ) : (
            <div className="divide-y max-h-[520px] overflow-y-auto" style={{ borderColor: 'var(--color-border)' }}>
              {visibleTraces.map((trace) => {
                const selected = selectedTrace?.id === trace.id;
                return (
                  <button
                    key={trace.id}
                    type="button"
                    onClick={() => setSelectedTraceId(trace.id)}
                    className="w-full text-left px-3.5 py-2.5 cursor-pointer transition-colors space-y-1"
                    style={{
                      background: selected ? 'var(--color-bg-tertiary)' : 'transparent',
                      borderBottom: '1px solid var(--color-border)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="font-mono font-semibold tabular-nums"
                          style={{ color: statusColor(trace.statusCode) }}
                        >
                          {trace.statusCode}
                        </span>
                        <span className="font-semibold uppercase text-[11px]" style={{ color: 'var(--color-accent)' }}>
                          {trace.provider}
                        </span>
                        <span aria-hidden="true" style={{ color: 'var(--color-text-tertiary)' }}>
                          ·
                        </span>
                        <span className="font-mono truncate" style={{ color: 'var(--color-text)' }}>
                          {trace.event}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] tabular-nums shrink-0" style={{ color: 'var(--color-text-secondary)' }}>
                        {trace.latencyMs.toFixed(2)} ms
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums" style={{ color: 'var(--color-text-tertiary)' }}>
                      <span>
                        {trace.schema.fieldCount} fields · #{trace.schema.signatureHash} · {formatBytes(trace.payloadBytes)}
                        {trace.schema.driftFromPrevious && (
                          <span style={{ color: '#d97706', fontWeight: 600 }}> · Schema Drift</span>
                        )}
                      </span>
                      <span>{new Date(trace.receivedAt).toLocaleTimeString()}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Deep Schema Tree, Drift Diff, Raw Payload & Schema Registry */}
        <div
          className="lg:col-span-7 rounded-lg overflow-hidden flex flex-col"
          style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
        >
          <div
            className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2"
            style={{ borderBottom: '1px solid var(--color-border)' }}
          >
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'schema', label: 'Schema & Drift', icon: Braces },
                  { id: 'payload', label: 'Payload & Headers', icon: FileJson },
                  { id: 'registry', label: `Schema Registry (${visibleSchemas.length})`, icon: Layers },
                ] as const
              ).map((v) => {
                const Icon = v.icon;
                const active = inspectorView === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setInspectorView(v.id)}
                    className="px-2.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    style={{
                      background: active ? 'var(--color-accent)' : 'transparent',
                      color: active ? '#ffffff' : 'var(--color-text-secondary)',
                    }}
                  >
                    <Icon size={12} /> {v.label}
                  </button>
                );
              })}
            </div>

            {selectedTrace && (
              <button
                type="button"
                onClick={() => onDiagnoseTrace(selectedTrace)}
                className="px-2.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                style={{
                  background: 'var(--color-bg)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                }}
              >
                <Cpu size={12} /> Diagnose with AI
              </button>
            )}
          </div>

          <div className="p-4 space-y-4 max-h-[520px] overflow-y-auto">
            {inspectorView === 'registry' ? (
              visibleSchemas.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                  No schemas recorded yet. Send a probe or receive a webhook to populate the live schema registry.
                </p>
              ) : (
                <div className="space-y-3">
                  {visibleSchemas.map((reg) => (
                    <div
                      key={reg.key}
                      className="p-3 rounded-md space-y-1.5"
                      style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold uppercase text-[11px]" style={{ color: 'var(--color-accent)' }}>
                            {reg.provider}
                          </span>
                          <span aria-hidden="true" style={{ color: 'var(--color-text-tertiary)' }}>
                            ·
                          </span>
                          <code className="font-mono font-semibold" style={{ color: 'var(--color-text)' }}>
                            {reg.event}
                          </code>
                        </div>
                        <span className="font-mono text-[11px] tabular-nums" style={{ color: 'var(--color-text-tertiary)' }}>
                          #{reg.latestHash} · {reg.fieldCount} fields · {reg.observations} seen · {reg.driftCount} drift{reg.driftCount === 1 ? '' : 's'}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono truncate" style={{ color: 'var(--color-text-secondary)' }}>
                        {reg.fields.slice(0, 8).map((f) => `${f.path}:${f.type}`).join(' · ')}
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : !selectedTrace ? (
              <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                Select any trace from the stream to inspect its extracted JSON schema, drift diff, headers, and latency.
              </p>
            ) : inspectorView === 'schema' ? (
              <>
                <div
                  className="flex flex-wrap items-center gap-2 text-xs tabular-nums pb-2.5"
                  style={{ borderBottom: '1px solid var(--color-border)', color: 'var(--color-text-secondary)' }}
                >
                  <span className="font-mono font-semibold" style={{ color: statusColor(selectedTrace.statusCode) }}>
                    HTTP {selectedTrace.statusCode}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{selectedTrace.path}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedTrace.latencyMs.toFixed(2)} ms</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedTrace.schema.fieldCount} fields</span>
                  <span aria-hidden="true">·</span>
                  <span>Depth {selectedTrace.schema.maxDepth}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">Hash #{selectedTrace.schema.signatureHash}</span>
                </div>

                {selectedTrace.errorMessage && (
                  <div
                    className="p-2.5 rounded-md text-xs"
                    style={{ background: 'rgba(220, 38, 38, 0.08)', color: '#dc2626', border: '1px solid rgba(220, 38, 38, 0.2)' }}
                  >
                    Error: {selectedTrace.errorMessage}
                  </div>
                )}

                {selectedTrace.schema.driftFromPrevious && (
                  <div
                    className="p-3 rounded-md space-y-1.5 text-xs"
                    style={{
                      background: 'rgba(217, 119, 6, 0.08)',
                      border: '1px solid rgba(217, 119, 6, 0.3)',
                    }}
                  >
                    <div className="font-semibold flex items-center gap-1.5" style={{ color: '#d97706' }}>
                      <AlertTriangle size={13} />
                      Schema Drift Detected vs Previous #{selectedTrace.schema.driftFromPrevious.previousHash}
                    </div>
                    {selectedTrace.schema.driftFromPrevious.added.length > 0 && (
                      <div style={{ color: '#16a34a' }}>
                        + Added: <code className="font-mono">{selectedTrace.schema.driftFromPrevious.added.join(', ')}</code>
                      </div>
                    )}
                    {selectedTrace.schema.driftFromPrevious.removed.length > 0 && (
                      <div style={{ color: '#dc2626' }}>
                        − Removed: <code className="font-mono">{selectedTrace.schema.driftFromPrevious.removed.join(', ')}</code>
                      </div>
                    )}
                    {selectedTrace.schema.driftFromPrevious.changed.length > 0 && (
                      <div style={{ color: '#d97706' }}>
                        ~ Type Changed:{' '}
                        <code className="font-mono">
                          {selectedTrace.schema.driftFromPrevious.changed
                            .map((c) => `${c.path} (${c.from} -> ${c.to})`)
                            .join(', ')}
                        </code>
                      </div>
                    )}
                  </div>
                )}

                <div
                  className="rounded-md overflow-hidden"
                  style={{ border: '1px solid var(--color-border)' }}
                >
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr style={{ background: 'var(--color-bg)', borderBottom: '1px solid var(--color-border)' }}>
                        <th className="py-2 px-3 font-medium" style={{ color: 'var(--color-text-secondary)' }}>
                          JSON Path
                        </th>
                        <th className="py-2 px-3 font-medium" style={{ color: 'var(--color-text-secondary)' }}>
                          Inferred Type
                        </th>
                        <th className="py-2 px-3 font-medium" style={{ color: 'var(--color-text-secondary)' }}>
                          Sample Value
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedTrace.schema.fields.map((field) => (
                        <tr
                          key={field.path}
                          style={{ borderBottom: '1px solid var(--color-border)', background: 'var(--color-bg-secondary)' }}
                        >
                          <td className="py-1.5 px-3 font-mono" style={{ color: 'var(--color-text)' }}>
                            {field.path}
                          </td>
                          <td className="py-1.5 px-3 font-mono" style={{ color: 'var(--color-accent)' }}>
                            {field.type}
                          </td>
                          <td className="py-1.5 px-3 font-mono truncate max-w-[220px]" style={{ color: 'var(--color-text-secondary)' }}>
                            {field.sample}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold" style={{ color: 'var(--color-text)' }}>
                      Sanitized Request Headers
                    </span>
                    <span className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                      Secrets stripped server-side
                    </span>
                  </div>
                  <pre
                    className="p-3 rounded-md text-[11px] font-mono overflow-x-auto m-0"
                    style={{ background: 'var(--color-bg)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}
                  >
                    {JSON.stringify(selectedTrace.headers, null, 2)}
                  </pre>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold" style={{ color: 'var(--color-text)' }}>
                      Raw JSON Payload ({formatBytes(selectedTrace.payloadBytes)})
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText('dbg-payload', JSON.stringify(selectedTrace.payload, null, 2))}
                      className="px-2 py-1 rounded text-[11px] inline-flex items-center gap-1 cursor-pointer"
                      style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                    >
                      {copiedKey === 'dbg-payload' ? <Check size={11} /> : <Copy size={11} />}
                      {copiedKey === 'dbg-payload' ? 'Copied' : 'Copy JSON'}
                    </button>
                  </div>
                  <pre
                    className="p-3 rounded-md text-[11px] font-mono overflow-x-auto max-h-72 m-0"
                    style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                  >
                    {JSON.stringify(selectedTrace.payload, null, 2)}
                  </pre>
                </div>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
