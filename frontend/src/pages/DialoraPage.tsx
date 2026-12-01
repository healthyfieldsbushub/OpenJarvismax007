import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router';
import {
  PhoneCall,
  Bot,
  Users,
  Phone,
  RefreshCw,
  ExternalLink,
  Webhook,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Mic,
  Volume2,
  ShieldCheck,
  Globe,
  Plus,
  Play,
} from 'lucide-react';
import { getBase } from '../lib/api';
import { ownerFetch } from '../lib/ownerSession';
import { buildOptionalAuthHeaders } from '../lib/authHeaders';
import { toBrowserProxySrc } from '../lib/proxyUrl';
import { useAuth } from '../lib/AuthContext';
import { ConfirmActionModal } from '../components/ConfirmActionModal';

interface DialoraStatus {
  configured: boolean;
  baseUrl: string;
  dashboardUrl: string;
  docsUrl: string;
  envVar: string;
}

export function DialoraPage() {
  const navigate = useNavigate();
  const { getIdToken } = useAuth();
  const [status, setStatus] = useState<DialoraStatus | null>(null);
  const [activeTab, setActiveTab] = useState<'agents' | 'webcall' | 'calls' | 'contacts' | 'numbers' | 'webhook'>('agents');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [agentsData, setAgentsData] = useState<unknown>(null);
  const [callsData, setCallsData] = useState<unknown>(null);
  const [contactsData, setContactsData] = useState<unknown>(null);
  const [numbersData, setNumbersData] = useState<unknown>(null);
  const [selectedCallDetail, setSelectedCallDetail] = useState<unknown>(null);
  const [diagData, setDiagData] = useState<unknown>(null);
  const [diagBusy, setDiagBusy] = useState(false);

  // Trigger outbound call form
  const [callAgentId, setCallAgentId] = useState('');
  const [callPhone, setCallPhone] = useState('+27');
  const [callCustomerName, setCallCustomerName] = useState('');

  // Create contact form
  const [newContactName, setNewContactName] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('+27');
  const [newContactEmail, setNewContactEmail] = useState('');
  const [savingContact, setSavingContact] = useState(false);

  // Web call & audio verification
  const [webCallAgentId, setWebCallAgentId] = useState('');
  const [webCallConfig, setWebCallConfig] = useState<unknown>(null);
  const [webCallBusy, setWebCallBusy] = useState(false);
  const [showDialoraEmbed, setShowDialoraEmbed] = useState(false);
  const [dialoraProxyReady, setDialoraProxyReady] = useState(false);
  const [dialoraProxyTicket, setDialoraProxyTicket] = useState<string | null>(null);
  const [micTesting, setMicTesting] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micRafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  // Webhook trigger form
  const [webhookAgentId, setWebhookAgentId] = useState('');
  const [webhookPayloadJson, setWebhookPayloadJson] = useState('{\n  "phone_number": "+27820000000",\n  "currency": "ZAR"\n}');

  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    run: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  useEffect(() => {
    ownerFetch(`${getBase()}/api/dialora/status`)
      .then((r) => r.json())
      .then(setStatus)
      .catch(() => {});
  }, []);

  const stopMicTest = useCallback(() => {
    if (micRafRef.current !== null) {
      cancelAnimationFrame(micRafRef.current);
      micRafRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    setMicTesting(false);
    setMicLevel(0);
  }, []);

  useEffect(() => {
    return () => {
      stopMicTest();
    };
  }, [stopMicTest]);

  const authedFetch = useCallback(
    async (endpoint: string, init: RequestInit = {}) => {
      const headers = await buildOptionalAuthHeaders(getIdToken, {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers || {}),
      });
      const res = await ownerFetch(`${getBase()}${endpoint}`, {
        ...init,
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Dialora request failed (${res.status})`);
      return data;
    },
    [getIdToken],
  );

  const loadTabData = useCallback(async () => {
    if (!status?.configured || activeTab === 'webhook' || activeTab === 'webcall') return;
    setLoading(true);
    setError(null);
    try {
      if (activeTab === 'agents') {
        const resData = await authedFetch('/api/dialora/agents');
        setAgentsData(resData);
        const list = Array.isArray(resData)
          ? resData
          : resData?.data || resData?.agents || resData?.items;
        if (Array.isArray(list) && list.length > 0 && !webCallAgentId) {
          const first = list[0] as Record<string, unknown>;
          const firstId = String(first?.id || first?.agent_id || '');
          if (firstId) {
            setCallAgentId((prev) => prev || firstId);
            setWebhookAgentId((prev) => prev || firstId);
            setWebCallAgentId((prev) => prev || firstId);
          }
        }
      } else if (activeTab === 'calls') setCallsData(await authedFetch('/api/dialora/calls'));
      else if (activeTab === 'contacts') setContactsData(await authedFetch('/api/dialora/contacts'));
      else if (activeTab === 'numbers') setNumbersData(await authedFetch('/api/dialora/phone-numbers'));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to fetch Dialora data.');
    } finally {
      setLoading(false);
    }
  }, [status, activeTab, authedFetch, webCallAgentId]);

  useEffect(() => {
    void loadTabData();
  }, [loadTabData]);

  const handleRunDiagnostics = async () => {
    setDiagBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const data = await authedFetch('/api/dialora/diagnostics');
      setDiagData(data);
      setStatusMsg('Dialora live API diagnostics finished.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Dialora diagnostics failed.');
    } finally {
      setDiagBusy(false);
    }
  };

  const handleTestSpeakerAudio = () => {
    setError(null);
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = audioCtxRef.current || new AudioCtx();
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') void ctx.resume();
      const now = ctx.currentTime;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.18, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
      gain.connect(ctx.destination);
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.16);
      osc.frequency.setValueAtTime(783.99, now + 0.34);
      osc.connect(gain);
      osc.start(now);
      osc.stop(now + 0.68);
      setStatusMsg('Speaker audio chime played cleanly.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to play test tone.');
    }
  };

  const handleToggleMicTest = async () => {
    if (micTesting) {
      stopMicTest();
      return;
    }
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      micStreamRef.current = stream;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = audioCtxRef.current || new AudioCtx();
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') void ctx.resume();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const buf = new Uint8Array(analyser.frequencyBinCount);
      setMicTesting(true);
      const tick = () => {
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i += 1) {
          const v = (buf[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.min(100, Math.round(Math.sqrt(sum / buf.length) * 260));
        setMicLevel(rms);
        micRafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Microphone permission is needed to test Dialora voice audio.');
    }
  };

  const handleFetchWebCallConfig = async () => {
    const id = webCallAgentId.trim();
    if (!id) {
      setError('Select or enter a Dialora Agent ID first.');
      return;
    }
    setWebCallBusy(true);
    setError(null);
    try {
      const data = await authedFetch(`/api/dialora/agents/${encodeURIComponent(id)}/web-call/config`);
      setWebCallConfig(data);
      setStatusMsg(`Fetched live Web Call audio configuration for agent ${id}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to fetch Dialora web-call audio config.');
    } finally {
      setWebCallBusy(false);
    }
  };

  const handleCreateContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContactPhone.trim()) return;
    setSavingContact(true);
    setError(null);
    setStatusMsg(null);
    try {
      await authedFetch('/api/dialora/contacts', {
        method: 'POST',
        body: JSON.stringify({
          name: newContactName.trim() || undefined,
          phone_number: newContactPhone.trim(),
          email: newContactEmail.trim() || undefined,
        }),
      });
      setNewContactName('');
      setNewContactEmail('');
      setStatusMsg(`Saved contact ${newContactPhone.trim()} in Dialora.`);
      await loadTabData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save Dialora contact.');
    } finally {
      setSavingContact(false);
    }
  };

  const handleInspectCall = async (callId: string) => {
    setLoading(true);
    setError(null);
    try {
      const detail = await authedFetch(`/api/dialora/calls/${encodeURIComponent(callId)}`);
      setSelectedCallDetail(detail);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : `Unable to inspect call ${callId}.`);
    } finally {
      setLoading(false);
    }
  };

  const executeConfirm = async () => {
    if (!pendingConfirm) return;
    setConfirmBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      await pendingConfirm.run();
      setPendingConfirm(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Action failed.');
      setPendingConfirm(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  const renderJsonList = (raw: unknown) => {
    if (!raw) {
      return (
        <p className="text-xs py-6 text-center" style={{ color: 'var(--color-text-tertiary)' }}>
          No records loaded yet. Click Refresh to query Dialora AI.
        </p>
      );
    }
    const list = Array.isArray(raw)
      ? raw
      : typeof raw === 'object' && raw !== null
        ? (raw as Record<string, unknown>).data ||
          (raw as Record<string, unknown>).agents ||
          (raw as Record<string, unknown>).calls ||
          (raw as Record<string, unknown>).contacts ||
          (raw as Record<string, unknown>).items
        : null;

    if (Array.isArray(list)) {
      if (list.length === 0) {
        return <p className="text-xs py-4" style={{ color: 'var(--color-text-tertiary)' }}>No items returned by Dialora AI.</p>;
      }
      return (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {list.map((item, idx) => {
            const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
            const id = String(obj.id || obj.agent_id || obj.call_id || idx);
            const title = String(obj.name || obj.customer_name || obj.phone_number || obj.to || id);
            const subtitle = String(obj.status || obj.phone_number || obj.email || obj.created_at || '');
            return (
              <div
                key={id}
                onClick={() => {
                  if (activeTab === 'agents') {
                    setCallAgentId(id);
                    setWebhookAgentId(id);
                    setWebCallAgentId(id);
                    setStatusMsg(`Selected Dialora agent "${title}" (${id}).`);
                  }
                }}
                className={`p-3 rounded-lg ${activeTab === 'agents' ? 'cursor-pointer' : ''}`}
                style={{
                  background: 'var(--color-bg)',
                  border:
                    activeTab === 'agents' && callAgentId === id
                      ? '1px solid var(--color-accent)'
                      : '1px solid var(--color-border)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold truncate">{title}</span>
                  <span className="text-[10px] font-mono shrink-0" style={{ color: 'var(--color-text-tertiary)' }}>
                    {id}
                  </span>
                </div>
                {subtitle && <div className="text-[11px] mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>{subtitle}</div>}
                {activeTab === 'agents' && (
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setCallAgentId(id);
                        setWebhookAgentId(id);
                        setWebCallAgentId(id);
                        setActiveTab('webcall');
                      }}
                      className="px-2 py-1 rounded text-[11px] font-medium cursor-pointer"
                      style={{ background: 'var(--color-accent)', color: '#fff' }}
                    >
                      Test Web Audio
                    </button>
                  </div>
                )}
                {activeTab === 'calls' && (
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleInspectCall(id);
                      }}
                      className="px-2 py-1 rounded text-[11px] font-medium cursor-pointer border"
                      style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                    >
                      Inspect Call
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      );
    }

    return (
      <pre className="p-3 rounded-lg text-[11px] overflow-x-auto max-h-80" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
        {JSON.stringify(raw, null, 2)}
      </pre>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 py-8">
      <div className="max-w-6xl mx-auto flex flex-col gap-5">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <PhoneCall size={18} style={{ color: 'var(--color-accent)' }} />
              <h1 className="text-lg font-semibold" style={{ color: 'var(--color-text)' }}>
                Dialora AI Voice Agents
              </h1>
            </div>
            <p className="text-xs mt-1" style={{ color: 'var(--color-text-secondary)' }}>
              Full-access server-side integration for Dialora AI voice agents, outbound calls, web-call audio testing, contacts, phone numbers, and agent webhooks.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={diagBusy}
              onClick={() => void handleRunDiagnostics()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs cursor-pointer disabled:opacity-50 whitespace-nowrap"
              style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
            >
              {diagBusy ? <Loader2 size={12} className="animate-spin" /> : <ShieldCheck size={12} />}
              Test Dialora API
            </button>
            <button
              type="button"
              onClick={() =>
                navigate(`/browser?url=${encodeURIComponent(status?.dashboardUrl || 'https://app.dialora.ai/dashboard')}`)
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap"
              style={{ background: 'var(--color-accent)', color: '#fff' }}
            >
              <Globe size={12} />
              Open In-App Dashboard
            </button>
            <a
              href={status?.dashboardUrl || 'https://app.dialora.ai/dashboard'}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs whitespace-nowrap"
              style={{ border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)' }}
            >
              Pop Out
              <ExternalLink size={12} />
            </a>
            <a
              href={status?.docsUrl || 'https://www.dialora.ai/docs/api'}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs whitespace-nowrap"
              style={{ border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)' }}
            >
              API Docs
              <ExternalLink size={12} />
            </a>
          </div>
        </header>

        {diagData !== null && (
          <pre
            className="p-3.5 rounded-lg text-[11px] font-mono overflow-x-auto max-h-48"
            style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
          >
            {JSON.stringify(diagData, null, 2)}
          </pre>
        )}

        {/* Server-side API key configuration banner */}
        <div
          className="hud-panel p-4 flex items-center gap-3 text-xs"
          style={{
            borderColor: status?.configured ? 'rgba(16,185,129,0.35)' : 'rgba(245,158,11,0.45)',
          }}
        >
          {status?.configured ? (
            <CheckCircle2 size={16} className="shrink-0" style={{ color: 'var(--color-success)' }} />
          ) : (
            <AlertCircle size={16} className="shrink-0" style={{ color: '#f59e0b' }} />
          )}
          <div style={{ color: 'var(--color-text-secondary)' }}>
            {status?.configured ? (
              <span>
                <strong>Dialora AI connected</strong> via server-side <code className="font-mono">DIALORA_API_KEY</code> ({status.baseUrl}).
              </span>
            ) : (
              <span>
                Add your Dialora full-access API key as <code className="font-mono">DIALORA_API_KEY</code> in <strong>Settings → Secrets</strong>. Keys remain strictly on the backend server and are never exposed to the browser.
              </span>
            )}
          </div>
        </div>

        <>
          {/* Quick Outbound Call Launcher */}
            <div className="hud-panel p-4 flex flex-col gap-3">
              <div className="text-xs font-semibold">Dispatch Outbound AI Voice Call (POST /api/v1/calls)</div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
                <input
                  value={callAgentId}
                  onChange={(e) => setCallAgentId(e.target.value)}
                  placeholder="Dialora Agent ID"
                  className="px-3 py-2 rounded-lg text-xs bg-transparent"
                  style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                />
                <input
                  value={callPhone}
                  onChange={(e) => setCallPhone(e.target.value)}
                  placeholder="+27821234567"
                  className="px-3 py-2 rounded-lg text-xs bg-transparent"
                  style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                />
                <input
                  value={callCustomerName}
                  onChange={(e) => setCallCustomerName(e.target.value)}
                  placeholder="Customer name (optional)"
                  className="px-3 py-2 rounded-lg text-xs bg-transparent"
                  style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                />
                <button
                  type="button"
                  disabled={!callAgentId.trim() || !callPhone.trim() || !status?.configured}
                  onClick={() =>
                    setPendingConfirm({
                      title: 'Initiate Dialora AI Voice Call',
                      description: `Place an outbound AI voice call via Dialora agent "${callAgentId.trim()}" to ${callPhone.trim()}?`,
                      confirmLabel: 'Start Call',
                      run: async () => {
                        await authedFetch('/api/dialora/calls', {
                          method: 'POST',
                          body: JSON.stringify({
                            agent_id: callAgentId.trim(),
                            phone_number: callPhone.trim(),
                            customer_name: callCustomerName.trim() || undefined,
                          }),
                        });
                        setStatusMsg(`Outbound call triggered to ${callPhone.trim()}.`);
                        setActiveTab('calls');
                        await loadTabData();
                      },
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer"
                  style={{
                    background: 'var(--color-accent)',
                    color: '#fff',
                    opacity: !callAgentId.trim() || !callPhone.trim() || !status?.configured ? 0.5 : 1,
                  }}
                >
                  <PhoneCall size={13} />
                  Trigger Call
                </button>
              </div>
            </div>

            {/* Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'agents', label: 'Agents', icon: Bot },
                  { id: 'webcall', label: 'Web Call & Audio', icon: Mic },
                  { id: 'calls', label: 'Calls', icon: PhoneCall },
                  { id: 'contacts', label: 'Contacts', icon: Users },
                  { id: 'numbers', label: 'Phone Numbers', icon: Phone },
                  { id: 'webhook', label: 'Agent Webhook', icon: Webhook },
                ].map((t) => {
                  const Icon = t.icon;
                  const active = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(t.id as typeof activeTab);
                        setError(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
                      style={{
                        background: active ? 'var(--color-accent)' : 'var(--color-bg-secondary)',
                        color: active ? '#fff' : 'var(--color-text-secondary)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      <Icon size={13} />
                      {t.label}
                    </button>
                  );
                })}
              </div>
              {activeTab !== 'webhook' && activeTab !== 'webcall' && (
                <button
                  type="button"
                  onClick={() => void loadTabData()}
                  disabled={loading || !status?.configured}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs cursor-pointer"
                  style={{ border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)' }}
                >
                  <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
                  Refresh
                </button>
              )}
            </div>

            <div className="hud-panel p-5 flex flex-col gap-3">
              {statusMsg && (
                <div className="text-xs px-3 py-2 rounded-lg" style={{ background: 'rgba(16,185,129,0.12)', color: 'var(--color-success)' }}>
                  {statusMsg}
                </div>
              )}
              {error && (
                <div className="text-xs px-3 py-2 rounded-lg" style={{ background: 'rgba(239,68,68,0.1)', color: 'var(--color-error)' }}>
                  {error}
                </div>
              )}
              {loading && (
                <div className="flex items-center gap-2 text-xs py-3" style={{ color: 'var(--color-text-secondary)' }}>
                  <Loader2 size={14} className="animate-spin" />
                  Querying Dialora AI…
                </div>
              )}

              {activeTab === 'agents' && renderJsonList(agentsData)}

              {activeTab === 'webcall' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div
                      className="p-3.5 rounded-lg space-y-2.5"
                      style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
                    >
                      <div className="text-xs font-semibold">1. Microphone &amp; Speaker Audio Verification</div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleTestSpeakerAudio}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
                          style={{ background: 'var(--color-accent)', color: '#fff' }}
                        >
                          <Volume2 size={13} />
                          Test Speaker Sound
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleMicTest()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer border"
                          style={{
                            borderColor: micTesting ? '#dc2626' : 'var(--color-border)',
                            color: micTesting ? '#dc2626' : 'var(--color-text)',
                          }}
                        >
                          <Mic size={13} />
                          {micTesting ? 'Stop Mic Check' : 'Test Microphone'}
                        </button>
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] tabular-nums" style={{ color: 'var(--color-text-secondary)' }}>
                          <span>Live Mic Input Level</span>
                          <span>{micLevel}%</span>
                        </div>
                        <div className="h-2 rounded overflow-hidden" style={{ background: 'var(--color-bg-secondary)' }}>
                          <div
                            className="h-full transition-all duration-75"
                            style={{ width: `${micLevel}%`, background: '#16a34a' }}
                          />
                        </div>
                      </div>
                    </div>

                    <div
                      className="p-3.5 rounded-lg space-y-2.5"
                      style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
                    >
                      <div className="text-xs font-semibold">2. Live Browser Web-Call Config (/web-call/config)</div>
                      <div className="flex items-center gap-2">
                        <input
                          value={webCallAgentId}
                          onChange={(e) => setWebCallAgentId(e.target.value)}
                          placeholder="Enter or click an Agent ID..."
                          className="flex-1 px-3 py-1.5 rounded-lg text-xs bg-transparent"
                          style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                        />
                        <button
                          type="button"
                          disabled={webCallBusy || !status?.configured}
                          onClick={() => void handleFetchWebCallConfig()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          style={{ background: 'var(--color-accent)', color: '#fff' }}
                        >
                          {webCallBusy ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />}
                          Fetch Config
                        </button>
                      </div>
                      <p className="text-[11px]" style={{ color: 'var(--color-text-secondary)' }}>
                        Select any agent card in the Agents tab or enter an Agent ID above to inspect its live browser WebSocket / voice session config.
                      </p>
                    </div>
                  </div>

                  {webCallConfig !== null && (
                    <pre
                      className="p-3.5 rounded-lg text-[11px] font-mono overflow-x-auto max-h-72"
                      style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
                    >
                      {JSON.stringify(webCallConfig, null, 2)}
                    </pre>
                  )}

                  {/* Embedded In-App Dialora Voice Stage & Dashboard */}
                  <div
                    className="p-3.5 rounded-lg space-y-2.5"
                    style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold">3. Live In-App Dialora Dashboard &amp; Voice Test Stage</div>
                        <p className="text-[11px]" style={{ color: 'var(--color-text-secondary)' }}>
                          Load Dialora&apos;s live voice console inside the app via authenticated proxy with microphone &amp; speaker audio enabled.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!showDialoraEmbed) {
                            try {
                              const headers = await buildOptionalAuthHeaders(getIdToken);
                              const initRes = await ownerFetch('/api/browser/proxy-session/init', {
                                method: 'POST',
                                headers,
                              }).catch(() => null);
                              if (initRes?.ok) {
                                const initData = (await initRes.json().catch(() => ({}))) as { ticket?: string };
                                if (initData.ticket) setDialoraProxyTicket(initData.ticket);
                              }
                            } finally {
                              setDialoraProxyReady(true);
                            }
                          }
                          setShowDialoraEmbed((v) => !v);
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        style={{
                          background: showDialoraEmbed ? 'var(--color-bg-secondary)' : 'var(--color-accent)',
                          color: showDialoraEmbed ? 'var(--color-text)' : '#ffffff',
                          border: '1px solid var(--color-border)',
                        }}
                      >
                        <Globe size={12} />
                        {showDialoraEmbed ? 'Hide Embedded Dialora' : 'Launch In-App Dialora Stage'}
                      </button>
                    </div>

                    {showDialoraEmbed && (
                      dialoraProxyReady ? (
                        <iframe
                          src={toBrowserProxySrc(
                            status?.dashboardUrl || 'https://app.dialora.ai/dashboard',
                            dialoraProxyTicket,
                          )}
                          title="Dialora AI In-App Dashboard"
                          allow="microphone; camera; autoplay; speaker-selection; clipboard-read; clipboard-write"
                          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
                          className="w-full h-[520px] rounded-lg border-0 bg-white"
                        />
                      ) : (
                        <div className="h-[200px] flex items-center justify-center text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                          Initializing Dialora audio proxy session...
                        </div>
                      )
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'calls' && (
                <div className="space-y-3">
                  {renderJsonList(callsData)}
                  {selectedCallDetail !== null && (
                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold">Selected Call Inspection</div>
                      <pre
                        className="p-3 rounded-lg text-[11px] font-mono overflow-x-auto max-h-72"
                        style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
                      >
                        {JSON.stringify(selectedCallDetail, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'contacts' && (
                <div className="space-y-4">
                  <form onSubmit={(e) => void handleCreateContact(e)} className="grid grid-cols-1 md:grid-cols-4 gap-2">
                    <input
                      value={newContactName}
                      onChange={(e) => setNewContactName(e.target.value)}
                      placeholder="Contact Name"
                      className="px-3 py-1.5 rounded-lg text-xs bg-transparent"
                      style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                    />
                    <input
                      value={newContactPhone}
                      onChange={(e) => setNewContactPhone(e.target.value)}
                      placeholder="+27821234567"
                      required
                      className="px-3 py-1.5 rounded-lg text-xs bg-transparent"
                      style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                    />
                    <input
                      value={newContactEmail}
                      onChange={(e) => setNewContactEmail(e.target.value)}
                      placeholder="Email (optional)"
                      className="px-3 py-1.5 rounded-lg text-xs bg-transparent"
                      style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                    />
                    <button
                      type="submit"
                      disabled={savingContact || !status?.configured}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
                      style={{ background: 'var(--color-accent)', color: '#fff' }}
                    >
                      {savingContact ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
                      Add Contact
                    </button>
                  </form>
                  {renderJsonList(contactsData)}
                </div>
              )}

              {activeTab === 'numbers' && renderJsonList(numbersData)}

              {activeTab === 'webhook' && (
                <div className="flex flex-col gap-2.5">
                  <div className="text-xs font-semibold">Trigger Dialora Agent Webhook</div>
                  <input
                    value={webhookAgentId}
                    onChange={(e) => setWebhookAgentId(e.target.value)}
                    placeholder="Agent / Webhook ID"
                    className="px-3 py-2 rounded-lg text-xs bg-transparent"
                    style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                  />
                  <textarea
                    rows={5}
                    value={webhookPayloadJson}
                    onChange={(e) => setWebhookPayloadJson(e.target.value)}
                    className="px-3 py-2 rounded-lg text-xs font-mono bg-transparent"
                    style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                  />
                  <div>
                    <button
                      type="button"
                      disabled={!webhookAgentId.trim() || !status?.configured}
                      onClick={() =>
                        setPendingConfirm({
                          title: 'Trigger Dialora Agent Webhook',
                          description: `Send JSON payload to Dialora webhook for agent "${webhookAgentId.trim()}"?`,
                          confirmLabel: 'Trigger Webhook',
                          run: async () => {
                            const parsed = JSON.parse(webhookPayloadJson || '{}');
                            await authedFetch(`/api/dialora/webhooks/${encodeURIComponent(webhookAgentId.trim())}/trigger`, {
                              method: 'POST',
                              body: JSON.stringify(parsed),
                            });
                            setStatusMsg(`Webhook triggered for ${webhookAgentId.trim()}.`);
                          },
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium cursor-pointer"
                      style={{ background: 'var(--color-accent)', color: '#fff' }}
                    >
                      <Webhook size={13} />
                      Send Webhook Trigger
                    </button>
                  </div>
                </div>
              )}
            </div>
        </>
      </div>

      <ConfirmActionModal
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title || ''}
        description={pendingConfirm?.description || ''}
        confirmLabel={pendingConfirm?.confirmLabel || 'Confirm'}
        busy={confirmBusy}
        onConfirm={() => void executeConfirm()}
        onCancel={() => setPendingConfirm(null)}
      />
    </div>
  );
}
