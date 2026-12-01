import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router';
import {
  Bot,
  Webhook,
  Copy,
  Check,
  RefreshCw,
  Send,
  Play,
  Square,
  Trash2,
  ShieldCheck,
  KeyRound,
  ExternalLink,
  Globe,
  Loader2,
  Plus,
  MessageSquare,
  AlertTriangle,
  Activity,
} from 'lucide-react';
import { collection, doc, getDocs, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../lib/AuthContext';
import { ownerFetch } from '../lib/ownerSession';
import { buildOptionalAuthHeaders } from '../lib/authHeaders';
import { ConfirmActionModal } from '../components/ConfirmActionModal';

interface ManusStatus {
  configured: boolean;
  hasPublicKeyOverride: boolean;
  cachedPublicKeyLoaded: boolean;
  cachedPublicKeySource: string | null;
  apiBaseUrl: string;
  webhookPath: string;
  webhookAliasPath: string;
  liveWebhookUrl: string;
  customDomainWebhookUrl: string;
  docsUrl: string;
  webhooksDocsUrl: string;
  receivedEventCount: number;
}

interface ManusWebhookEvent {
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

interface ManusTaskItem {
  id?: string;
  task_id?: string;
  title?: string;
  task_title?: string;
  status?: string;
  created_at?: string;
  updated_at?: string;
  url?: string;
  [key: string]: unknown;
}

interface ManusWebhookRecord {
  id?: string;
  webhook_id?: string;
  url?: string;
  status?: string;
  created_at?: string;
  [key: string]: unknown;
}

interface EngagementQueueJob {
  jobId: string;
  eventId: string;
  eventType: string;
  taskId: string | null;
  targetAgent: string;
  inferredCountry: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  queuedAt: string;
  completedAt: string | null;
  inboxItemId: string | null;
  escalated: boolean;
  error: string | null;
}

export function ManusAiPage() {
  const navigate = useNavigate();
  const { user, getIdToken } = useAuth();
  const [status, setStatus] = useState<ManusStatus | null>(null);
  const [tasks, setTasks] = useState<ManusTaskItem[]>([]);
  const [registeredWebhooks, setRegisteredWebhooks] = useState<ManusWebhookRecord[]>([]);
  const [webhookEvents, setWebhookEvents] = useState<ManusWebhookEvent[]>([]);
  const [engagementQueue, setEngagementQueue] = useState<EngagementQueueJob[]>([]);
  const [firestoreEventCount, setFirestoreEventCount] = useState<number>(0);
  const [selectedTaskId, setSelectedTaskId] = useState<string>('');
  const [taskMessages, setTaskMessages] = useState<Array<Record<string, unknown>>>([]);

  const [prompt, setPrompt] = useState('');
  const [interactiveMode, setInteractiveMode] = useState(false);
  const [followUpText, setFollowUpText] = useState('');
  const [webhookUrlInput, setWebhookUrlInput] = useState('');
  const [publicKeyInfo, setPublicKeyInfo] = useState<{ source: string; publicKeyPreview: string } | null>(null);

  const [busy, setBusy] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    destructive?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const authedFetch = useCallback(
    async (url: string, options: RequestInit = {}) => {
      const headers = await buildOptionalAuthHeaders(getIdToken, {
        ...((options.headers as Record<string, string> | undefined) || {}),
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      });
      const res = await ownerFetch(url, {
        ...options,
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || data.detail || `Request failed (${res.status})`);
      }
      return data;
    },
    [getIdToken],
  );

  const loadStatus = useCallback(async () => {
    try {
      const res = await ownerFetch('/api/manus/status');
      const data: ManusStatus = await res.json();
      setStatus(data);
      const browserWebhookUrl =
        typeof window !== 'undefined' && window.location.origin.startsWith('https://')
          ? `${window.location.origin}/webhooks/manus`
          : data.customDomainWebhookUrl;
      setWebhookUrlInput((prev) => prev || browserWebhookUrl);
    } catch {
      // ignore initial load error
    }
  }, []);

  const loadAuthenticatedData = useCallback(async () => {
    setBusy('refresh');
    try {
      const eventsRes = await authedFetch('/api/manus/webhook-events');
      const liveEvents: ManusWebhookEvent[] = Array.isArray(eventsRes.events) ? eventsRes.events : [];
      setEngagementQueue(Array.isArray(eventsRes.engagementQueue) ? eventsRes.engagementQueue : []);

      // Sync verified server events into owner-scoped Firestore `/users/{uid}/manus_events` when Google user is linked
      const mergedMap = new Map<string, ManusWebhookEvent>();
      if (user && db) {
        try {
          const colRef = collection(db, 'users', user.uid, 'manus_events');
          const snap = await getDocs(colRef);
          snap.docs.forEach((d) => {
            const data = d.data();
            let parsedPayload: Record<string, unknown> = {};
            try {
              parsedPayload = typeof data.rawPayloadJson === 'string' ? JSON.parse(data.rawPayloadJson) : {};
            } catch {
              parsedPayload = { raw: String(data.rawPayloadJson || '') };
            }
            mergedMap.set(d.id, {
              id: d.id,
              eventId: String(data.eventId || d.id),
              eventType: String(data.eventType || 'webhook_event'),
              taskId: typeof data.taskId === 'string' && data.taskId ? data.taskId : undefined,
              taskTitle: typeof data.taskTitle === 'string' && data.taskTitle ? data.taskTitle : undefined,
              verified: Boolean(data.verified),
              timestamp: String(data.timestamp || ''),
              receivedAt: String(data.receivedAt || new Date().toISOString()),
              payload: parsedPayload,
            });
          });

          for (const ev of liveEvents) {
            if (!mergedMap.has(ev.eventId)) {
              const docPath = `users/${user.uid}/manus_events/${ev.eventId}`;
              try {
                await setDoc(doc(db, 'users', user.uid, 'manus_events', ev.eventId), {
                  uid: user.uid,
                  eventId: ev.eventId.slice(0, 160),
                  eventType: (ev.eventType || 'webhook_event').slice(0, 80),
                  taskId: (ev.taskId || '').slice(0, 160),
                  taskTitle: (ev.taskTitle || '').slice(0, 300),
                  verified: Boolean(ev.verified),
                  timestamp: String(ev.timestamp || '').slice(0, 40),
                  rawPayloadJson: JSON.stringify(ev.payload || {}).slice(0, 12000),
                  receivedAt: ev.receivedAt || new Date().toISOString(),
                });
                mergedMap.set(ev.eventId, ev);
              } catch (fsErr) {
                try {
                  handleFirestoreError(fsErr, OperationType.WRITE, docPath);
                } catch {
                  // surfaced to console
                }
              }
            }
          }
          setFirestoreEventCount(mergedMap.size);
        } catch (fsListErr) {
          try {
            handleFirestoreError(fsListErr, OperationType.LIST, `users/${user.uid}/manus_events`);
          } catch {
            // surfaced to console
          }
        }
      }

      for (const ev of liveEvents) {
        mergedMap.set(ev.eventId, ev);
      }
      const sortedEvents = Array.from(mergedMap.values()).sort((a, b) =>
        (b.receivedAt || '').localeCompare(a.receivedAt || ''),
      );
      setWebhookEvents(sortedEvents);

      if (status?.configured) {
        const [tasksRes, whRes] = await Promise.allSettled([
          authedFetch('/api/manus/tasks?limit=20'),
          authedFetch('/api/manus/webhooks'),
        ]);
        if (tasksRes.status === 'fulfilled') {
          const list = tasksRes.value?.tasks || tasksRes.value?.data?.tasks || tasksRes.value?.data || [];
          setTasks(Array.isArray(list) ? list : []);
        }
        if (whRes.status === 'fulfilled') {
          const whList = whRes.value?.webhooks || whRes.value?.data?.webhooks || whRes.value?.data || [];
          setRegisteredWebhooks(Array.isArray(whList) ? whList : []);
        }
      }
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to load Manus data' });
    } finally {
      setBusy(null);
    }
  }, [authedFetch, status?.configured, user]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (status) {
      void loadAuthenticatedData();
    }
  }, [status?.configured, loadAuthenticatedData]);

  const copyText = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(label);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      setNotice({ type: 'err', text: 'Clipboard copy failed.' });
    }
  };

  const handleCreateTask = async () => {
    if (!prompt.trim()) return;
    setBusy('create-task');
    setNotice(null);
    try {
      const data = await authedFetch('/api/manus/tasks', {
        method: 'POST',
        body: JSON.stringify({ prompt: prompt.trim(), interactive_mode: interactiveMode }),
      });
      const newId = data?.task_id || data?.data?.task_id || data?.id || '';
      setPrompt('');
      setNotice({
        type: 'ok',
        text: `Manus AI task launched${newId ? ` (${newId})` : ''}. Real-time updates will stream into the webhook log.`,
      });
      await loadAuthenticatedData();
      if (newId) setSelectedTaskId(String(newId));
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Task creation failed' });
    } finally {
      setBusy(null);
    }
  };

  const handleLoadTaskMessages = async (taskId: string) => {
    setSelectedTaskId(taskId);
    setBusy(`msg-${taskId}`);
    setNotice(null);
    try {
      const data = await authedFetch(`/api/manus/tasks/${encodeURIComponent(taskId)}/messages`);
      const msgs = data?.messages || data?.data?.messages || data?.data || [];
      setTaskMessages(Array.isArray(msgs) ? msgs : []);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to load messages' });
    } finally {
      setBusy(null);
    }
  };

  const handleSendFollowUp = async () => {
    if (!selectedTaskId || !followUpText.trim()) return;
    setBusy('send-followup');
    setNotice(null);
    try {
      await authedFetch(`/api/manus/tasks/${encodeURIComponent(selectedTaskId)}/message`, {
        method: 'POST',
        body: JSON.stringify({ content: followUpText.trim() }),
      });
      setFollowUpText('');
      setNotice({ type: 'ok', text: `Follow-up sent to Manus task ${selectedTaskId}.` });
      await handleLoadTaskMessages(selectedTaskId);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to send message' });
    } finally {
      setBusy(null);
    }
  };

  const handleStopTask = async (taskId: string) => {
    setBusy(`stop-${taskId}`);
    setNotice(null);
    try {
      await authedFetch(`/api/manus/tasks/${encodeURIComponent(taskId)}/stop`, { method: 'POST' });
      setNotice({ type: 'ok', text: `Stopped Manus task ${taskId}.` });
      await loadAuthenticatedData();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to stop task' });
    } finally {
      setBusy(null);
    }
  };

  const handleRegisterWebhook = async () => {
    if (!webhookUrlInput.trim()) return;
    setBusy('register-webhook');
    setNotice(null);
    try {
      await authedFetch('/api/manus/webhooks', {
        method: 'POST',
        body: JSON.stringify({ url: webhookUrlInput.trim() }),
      });
      setNotice({ type: 'ok', text: `Registered Manus webhook endpoint: ${webhookUrlInput.trim()}` });
      await loadAuthenticatedData();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Webhook registration failed' });
    } finally {
      setBusy(null);
    }
  };

  const handleFetchPublicKey = async () => {
    setBusy('public-key');
    setNotice(null);
    try {
      const data = await authedFetch('/api/manus/webhook-public-key?refresh=1');
      setPublicKeyInfo({ source: data.source, publicKeyPreview: data.publicKeyPreview });
      setNotice({ type: 'ok', text: `Verified & cached Manus RSA-SHA256 public key (source: ${data.source}).` });
      await loadStatus();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Public key fetch failed' });
    } finally {
      setBusy(null);
    }
  };

  const currentLiveWebhook =
    typeof window !== 'undefined' && window.location.origin.startsWith('https://')
      ? `${window.location.origin}/webhooks/manus`
      : status?.liveWebhookUrl || 'https://openjarvismax007.ai.studio/webhooks/manus';

  return (
    <div className="flex-1 overflow-y-auto p-6 max-w-6xl mx-auto w-full space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div
              className="w-9 h-9 rounded-lg flex items-center justify-center"
              style={{ background: 'var(--color-accent-subtle)', color: 'var(--color-accent)' }}
            >
              <Bot size={20} />
            </div>
            <div>
              <h1 className="text-xl font-semibold" style={{ color: 'var(--color-text)' }}>
                Manus AI v2 & Signed Webhooks
              </h1>
              <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                Autonomous Manus AI v2 task execution (`api.manus.ai/v2`) with RSA-SHA256 webhook verification.
              </p>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => navigate(`/browser?url=${encodeURIComponent('https://manus.im/')}`)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
            style={{
              background: 'var(--color-accent)',
              color: '#ffffff',
            }}
          >
            <Globe size={13} /> Manus.im Browser Login
          </button>
          <a
            href="https://manus.im/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border transition-colors whitespace-nowrap shrink-0"
            style={{
              borderColor: 'var(--color-border)',
              color: 'var(--color-text-secondary)',
              background: 'var(--color-bg-secondary)',
            }}
          >
            Open manus.im <ExternalLink size={12} />
          </a>
          <a
            href="https://open.manus.ai/docs/v2/introduction"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border transition-colors whitespace-nowrap shrink-0"
            style={{
              borderColor: 'var(--color-border)',
              color: 'var(--color-text-secondary)',
              background: 'var(--color-bg-secondary)',
            }}
          >
            API v2 Docs <ExternalLink size={12} />
          </a>
          <a
            href="https://open.manus.ai/docs/v2/webhooks-overview"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border transition-colors whitespace-nowrap shrink-0"
            style={{
              borderColor: 'var(--color-border)',
              color: 'var(--color-text-secondary)',
              background: 'var(--color-bg-secondary)',
            }}
          >
            Webhooks Docs <ExternalLink size={12} />
          </a>
          <button
            type="button"
            onClick={() => {
              void loadStatus();
              void loadAuthenticatedData();
            }}
            disabled={busy === 'refresh'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer border"
            style={{
              borderColor: 'var(--color-border)',
              background: 'var(--color-bg-secondary)',
              color: 'var(--color-text)',
            }}
          >
            {busy === 'refresh' ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
            Refresh
          </button>
        </div>
      </div>

      {/* Security & Secret Status Banner */}
      <div
        className="rounded-xl p-4 border flex flex-wrap items-center justify-between gap-4"
        style={{
          background: status?.configured ? 'rgba(16, 185, 129, 0.08)' : 'rgba(245, 158, 11, 0.09)',
          borderColor: status?.configured ? 'rgba(16, 185, 129, 0.35)' : 'rgba(245, 158, 11, 0.4)',
        }}
      >
        <div className="flex items-start gap-3">
          {status?.configured ? (
            <ShieldCheck size={18} className="text-emerald-500 mt-0.5 shrink-0" />
          ) : (
            <KeyRound size={18} className="text-amber-500 mt-0.5 shrink-0" />
          )}
          <div className="space-y-1">
            <div className="text-sm font-medium" style={{ color: 'var(--color-text)' }}>
              {status?.configured
                ? 'MANUS_API_KEY configured server-side — ready for live Manus AI v2 tasks & signed webhooks'
                : 'Add MANUS_API_KEY in AI Studio Settings → Secrets to activate live Manus AI calls'}
            </div>
            <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
              API keys are stored exclusively on the server and sent via the <code className="font-mono">x-manus-api-key</code> header.
              If an API key was pasted in chat, rotate it in the Manus Developer Dashboard and paste the fresh key into Settings → Secrets as <code className="font-mono">MANUS_API_KEY</code>.
            </p>
          </div>
        </div>
      </div>

      {notice && (
        <div
          className="rounded-lg px-4 py-3 text-xs border flex items-center justify-between gap-3"
          style={{
            background: notice.type === 'ok' ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)',
            borderColor: notice.type === 'ok' ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)',
            color: 'var(--color-text)',
          }}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Webhook Dashboard Ready-to-Paste Card */}
      <div
        className="rounded-xl p-5 border space-y-4"
        style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Webhook size={18} style={{ color: 'var(--color-accent)' }} />
            <h2 className="text-base font-semibold" style={{ color: 'var(--color-text)' }}>
              Manus AI Dashboard Webhook Receiver
            </h2>
          </div>
          <span
            className="text-[11px] font-mono px-2.5 py-1 rounded border"
            style={{
              background: 'var(--color-bg-tertiary)',
              borderColor: 'var(--color-border)',
              color: 'var(--color-text-secondary)',
            }}
          >
            RSA-SHA256 Verified · 300s Replay Protection
          </span>
        </div>

        <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
          Copy either webhook URL below into your <strong>Manus AI Dashboard → Webhooks</strong>, or register it automatically via the Manus v2 API button below. Every inbound POST is verified against Manus&apos;s official RSA-SHA256 signing key (<code className="font-mono">GET /v2/webhook.publicKey</code>) using <code className="font-mono">X-Webhook-Signature</code> and <code className="font-mono">X-Webhook-Timestamp</code>.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div
            className="rounded-lg p-3 border space-y-1.5"
            style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
          >
            <div className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--color-text-tertiary)' }}>
              Current Live App Webhook URL
            </div>
            <div className="flex items-center gap-2">
              <code className="text-xs font-mono truncate flex-1" style={{ color: 'var(--color-text)' }}>
                {currentLiveWebhook}
              </code>
              <button
                type="button"
                onClick={() => void copyText('live-url', currentLiveWebhook)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs border cursor-pointer shrink-0"
                style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
              >
                {copiedField === 'live-url' ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                Copy
              </button>
            </div>
          </div>

          <div
            className="rounded-lg p-3 border space-y-1.5"
            style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
          >
            <div className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--color-text-tertiary)' }}>
              Production Domain Webhook URL (Cloudflare / Cloud Run)
            </div>
            <div className="flex items-center gap-2">
              <code className="text-xs font-mono truncate flex-1" style={{ color: 'var(--color-text)' }}>
                {status?.customDomainWebhookUrl || 'https://openjarvismax007.ai.studio/webhooks/manus'}
              </code>
              <button
                type="button"
                onClick={() =>
                  void copyText('prod-url', status?.customDomainWebhookUrl || 'https://openjarvismax007.ai.studio/webhooks/manus')
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs border cursor-pointer shrink-0"
                style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
              >
                {copiedField === 'prod-url' ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                Copy
              </button>
            </div>
          </div>
        </div>

        {/* One-Click Register Webhook + Public Key Refresh */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <input
            type="url"
            value={webhookUrlInput}
            onChange={(e) => setWebhookUrlInput(e.target.value)}
            placeholder="https://openjarvismax007.ai.studio/webhooks/manus"
            className="flex-1 min-w-[260px] px-3 py-2 rounded-lg text-xs font-mono border outline-none"
            style={{
              background: 'var(--color-bg)',
              borderColor: 'var(--color-border)',
              color: 'var(--color-text)',
            }}
          />
          <button
            type="button"
            disabled={!status?.configured || busy === 'register-webhook'}
            onClick={() => void handleRegisterWebhook()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
            style={{ background: 'var(--color-accent)', color: '#fff' }}
          >
            {busy === 'register-webhook' ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
            Register Webhook in Manus API
          </button>
          <button
            type="button"
            disabled={!status?.configured || busy === 'public-key'}
            onClick={() => void handleFetchPublicKey()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer disabled:opacity-50"
            style={{
              borderColor: 'var(--color-border)',
              background: 'var(--color-bg)',
              color: 'var(--color-text)',
            }}
          >
            {busy === 'public-key' ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />}
            Verify & Cache Public Key
          </button>
        </div>

        {publicKeyInfo && (
          <div className="text-[11px] font-mono px-3 py-2 rounded border" style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-secondary)' }}>
            Public Key Active ({publicKeyInfo.source}): {publicKeyInfo.publicKeyPreview}
          </div>
        )}

        {/* Registered Manus Webhooks */}
        {registeredWebhooks.length > 0 && (
          <div className="space-y-2 pt-2">
            <div className="text-xs font-medium" style={{ color: 'var(--color-text)' }}>
              Registered Webhooks on Your Manus Account ({registeredWebhooks.length})
            </div>
            <div className="space-y-1.5">
              {registeredWebhooks.map((wh, idx) => {
                const whId = String(wh.webhook_id || wh.id || idx);
                return (
                  <div
                    key={whId}
                    className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg border text-xs"
                    style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                  >
                    <div className="min-w-0">
                      <div className="font-mono truncate" style={{ color: 'var(--color-text)' }}>
                        {String(wh.url || '—')}
                      </div>
                      <div className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                        ID: {whId} · Status: {String(wh.status || 'active')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmState({
                          open: true,
                          title: 'Delete Manus Webhook',
                          description: `Remove webhook ${wh.url || whId} from your Manus AI account?`,
                          confirmLabel: 'Delete Webhook',
                          destructive: true,
                          onConfirm: async () => {
                            await authedFetch(`/api/manus/webhooks/${encodeURIComponent(whId)}`, {
                              method: 'DELETE',
                            });
                            setNotice({ type: 'ok', text: `Deleted Manus webhook ${whId}.` });
                            await loadAuthenticatedData();
                          },
                        })
                      }
                      className="p-1.5 rounded text-red-500 hover:bg-red-500/10 cursor-pointer"
                      title="Delete webhook"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Main 2-Column Grid: Autonomous Task Launcher + Webhook Event Stream */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Manus AI Autonomous Tasks */}
        <div
          className="rounded-xl p-5 border space-y-4"
          style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border)' }}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold" style={{ color: 'var(--color-text)' }}>
              Launch Manus AI v2 Task
            </h2>
            <span className="text-[11px] font-mono" style={{ color: 'var(--color-text-tertiary)' }}>
              POST /v2/task.create
            </span>
          </div>

          <textarea
            rows={4}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe a multi-step autonomous task for Manus AI (e.g., research South African dragon fruit export buyers, compile structured CSV, or audit brand websites)..."
            className="w-full rounded-lg p-3 text-xs border outline-none resize-y"
            style={{
              background: 'var(--color-bg)',
              borderColor: 'var(--color-border)',
              color: 'var(--color-text)',
            }}
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--color-text-secondary)' }}>
              <input
                type="checkbox"
                checked={interactiveMode}
                onChange={(e) => setInteractiveMode(e.target.checked)}
              />
              Interactive mode (allow agent follow-up questions)
            </label>
            <button
              type="button"
              disabled={!status?.configured || !prompt.trim() || busy === 'create-task'}
              onClick={() => void handleCreateTask()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
              style={{ background: 'var(--color-accent)', color: '#fff' }}
            >
              {busy === 'create-task' ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
              Run Manus Task
            </button>
          </div>

          {/* Task List */}
          <div className="space-y-2 pt-2 border-t" style={{ borderColor: 'var(--color-border)' }}>
            <div className="text-xs font-medium" style={{ color: 'var(--color-text)' }}>
              Recent Manus Tasks ({tasks.length})
            </div>
            {tasks.length === 0 ? (
              <div className="text-xs py-4 text-center" style={{ color: 'var(--color-text-tertiary)' }}>
                {status?.configured
                  ? 'No Manus tasks loaded yet. Launch a task above or click Refresh.'
                  : 'Configure MANUS_API_KEY in Settings → Secrets to view and launch tasks.'}
              </div>
            ) : (
              <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
                {tasks.map((task, idx) => {
                  const id = String(task.task_id || task.id || idx);
                  const title = String(task.task_title || task.title || `Task ${id}`);
                  const st = String(task.status || 'running');
                  return (
                    <div
                      key={id}
                      className="rounded-lg p-3 border space-y-2"
                      style={{
                        background: selectedTaskId === id ? 'var(--color-accent-subtle)' : 'var(--color-bg)',
                        borderColor: 'var(--color-border)',
                      }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate" style={{ color: 'var(--color-text)' }}>
                            {title}
                          </div>
                          <div className="text-[11px] font-mono" style={{ color: 'var(--color-text-tertiary)' }}>
                            {id} · {st}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleLoadTaskMessages(id)}
                            className="p-1.5 rounded border text-xs cursor-pointer"
                            style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                            title="View task messages"
                          >
                            <MessageSquare size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleStopTask(id)}
                            className="p-1.5 rounded border text-xs cursor-pointer"
                            style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-secondary)' }}
                            title="Stop task"
                          >
                            <Square size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmState({
                                open: true,
                                title: 'Delete Manus Task',
                                description: `Permanently delete Manus task "${title}" (${id})?`,
                                confirmLabel: 'Delete Task',
                                destructive: true,
                                onConfirm: async () => {
                                  await authedFetch(`/api/manus/tasks/${encodeURIComponent(id)}`, {
                                    method: 'DELETE',
                                  });
                                  setNotice({ type: 'ok', text: `Deleted task ${id}.` });
                                  if (selectedTaskId === id) {
                                    setSelectedTaskId('');
                                    setTaskMessages([]);
                                  }
                                  await loadAuthenticatedData();
                                },
                              })
                            }
                            className="p-1.5 rounded text-red-500 hover:bg-red-500/10 cursor-pointer"
                            title="Delete task"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Selected Task Conversation / Follow-up */}
          {selectedTaskId && (
            <div className="space-y-2 pt-3 border-t" style={{ borderColor: 'var(--color-border)' }}>
              <div className="text-xs font-medium" style={{ color: 'var(--color-text)' }}>
                Task Messages — <code className="font-mono">{selectedTaskId}</code>
              </div>
              <div
                className="rounded-lg p-3 border max-h-[180px] overflow-y-auto space-y-2 text-xs"
                style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              >
                {taskMessages.length === 0 ? (
                  <div style={{ color: 'var(--color-text-tertiary)' }}>No messages returned yet.</div>
                ) : (
                  taskMessages.map((m, i) => (
                    <div key={i} className="space-y-0.5">
                      <span className="text-[10px] font-mono uppercase" style={{ color: 'var(--color-accent)' }}>
                        {String(m.role || m.sender || 'agent')}
                      </span>
                      <div className="whitespace-pre-wrap" style={{ color: 'var(--color-text)' }}>
                        {typeof m.content === 'string' ? m.content : JSON.stringify(m.content || m)}
                      </div>
                    </div>
                  ))
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={followUpText}
                  onChange={(e) => setFollowUpText(e.target.value)}
                  placeholder="Send follow-up instruction to this Manus task..."
                  className="flex-1 px-3 py-2 rounded-lg text-xs border outline-none"
                  style={{
                    background: 'var(--color-bg)',
                    borderColor: 'var(--color-border)',
                    color: 'var(--color-text)',
                  }}
                />
                <button
                  type="button"
                  disabled={!followUpText.trim() || busy === 'send-followup'}
                  onClick={() => void handleSendFollowUp()}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--color-accent)', color: '#fff' }}
                >
                  <Send size={12} /> Send
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right: Live Verified Webhook Event Stream */}
        <div
          className="rounded-xl p-5 border space-y-4"
          style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity size={17} style={{ color: 'var(--color-accent)' }} />
              <h2 className="text-base font-semibold" style={{ color: 'var(--color-text)' }}>
                Live Manus Webhook Stream ({webhookEvents.length})
              </h2>
            </div>
            {webhookEvents.length > 0 && (
              <button
                type="button"
                onClick={async () => {
                  await authedFetch('/api/manus/webhook-events', { method: 'DELETE' });
                  setWebhookEvents([]);
                }}
                className="text-xs underline cursor-pointer"
                style={{ color: 'var(--color-text-secondary)' }}
              >
                Clear Log
              </button>
            )}
          </div>

          <div
            className="rounded-lg p-3 border text-xs space-y-1.5"
            style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
          >
            <div className="font-medium flex items-center justify-between gap-2" style={{ color: 'var(--color-text)' }}>
              <span className="flex items-center gap-1.5">
                <AlertTriangle size={13} className="text-amber-500" /> Verified Pipeline (`server/webhooks/manus.js`)
              </span>
              <span className="text-[10px] font-mono" style={{ color: 'var(--color-text-tertiary)' }}>
                Firestore `manus_events`: {firestoreEventCount}
              </span>
            </div>
            <ul className="list-disc pl-4 space-y-1 text-[11px]" style={{ color: 'var(--color-text-secondary)' }}>
              <li>Verifies RSA-SHA256 signatures via <code className="font-mono">MANUS_WEBHOOK_PUBLIC_KEY</code> (or cached <code className="font-mono">GET /v2/webhook.publicKey</code>) with 300s replay protection.</li>
              <li>Parses JSON payloads, persists verified records to <code className="font-mono">manus_events</code>, and dispatches background tasks to <code className="font-mono">ENGAGEMENT_24_7</code>.</li>
            </ul>
          </div>

          {engagementQueue.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-medium" style={{ color: 'var(--color-text)' }}>
                Background Engagement Agent Queue ({engagementQueue.length})
              </div>
              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                {engagementQueue.map((job) => (
                  <div
                    key={job.jobId}
                    className="rounded-lg px-3 py-2 border flex items-center justify-between gap-2 text-[11px]"
                    style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-semibold" style={{ color: 'var(--color-text)' }}>
                        {job.eventType}
                      </span>{' '}
                      <span style={{ color: 'var(--color-text-tertiary)' }}>
                        → {job.targetAgent} ({job.inferredCountry})
                        {job.inboxItemId ? ` · Inbox ${job.inboxItemId}` : ''}
                      </span>
                    </div>
                    <span
                      className="font-mono uppercase px-2 py-0.5 rounded shrink-0"
                      style={{
                        background:
                          job.status === 'completed'
                            ? 'rgba(16,185,129,0.15)'
                            : job.status === 'failed'
                              ? 'rgba(239,68,68,0.15)'
                              : 'var(--color-accent-subtle)',
                        color:
                          job.status === 'completed'
                            ? '#10b981'
                            : job.status === 'failed'
                              ? '#ef4444'
                              : 'var(--color-accent)',
                      }}
                    >
                      {job.escalated ? 'escalated' : job.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {webhookEvents.length === 0 ? (
            <div
              className="rounded-lg border border-dashed p-8 text-center text-xs space-y-1"
              style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-tertiary)' }}
            >
              <div>Waiting for signed Manus AI webhook deliveries...</div>
              <div>Add the webhook URL above in your Manus AI Dashboard to see live events here.</div>
            </div>
          ) : (
            <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
              {webhookEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-lg p-3 border space-y-1.5"
                  style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded"
                      style={{ background: 'var(--color-accent-subtle)', color: 'var(--color-accent)' }}
                    >
                      {ev.eventType}
                    </span>
                    <span className="text-[10px] font-mono" style={{ color: 'var(--color-text-tertiary)' }}>
                      {new Date(ev.receivedAt).toLocaleString()}
                    </span>
                  </div>
                  {(ev.taskTitle || ev.taskId) && (
                    <div className="text-xs font-medium" style={{ color: 'var(--color-text)' }}>
                      {ev.taskTitle || ev.taskId}
                    </div>
                  )}
                  <pre
                    className="text-[11px] font-mono p-2 rounded overflow-x-auto max-h-32"
                    style={{ background: 'var(--color-bg-secondary)', color: 'var(--color-text-secondary)' }}
                  >
                    {JSON.stringify(ev.payload, null, 2)}
                  </pre>
                </div>
              ))}
            </div>
          )}
        </div>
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
