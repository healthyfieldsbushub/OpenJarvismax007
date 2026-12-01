import { useState, useEffect, useCallback } from 'react';
import {
  QrCode,
  Send,
  RefreshCw,
  ExternalLink,
  Download,
  CheckCircle2,
  AlertCircle,
  Loader2,
  MessageCircle,
  Bot,
} from 'lucide-react';
import { getBase } from '../lib/api';
import { ownerFetch } from '../lib/ownerSession';
import { useAuth } from '../lib/AuthContext';
import { buildOptionalAuthHeaders } from '../lib/authHeaders';
import { ConfirmActionModal } from '../components/ConfirmActionModal';

interface WhatsAppQrCard {
  id: string;
  label: string;
  displayNumber: string;
  e164Digits: string;
  department: string;
  defaultMessage: string;
  waUrl: string;
  qrDataUrl: string;
}

interface TelegramStatus {
  botLabel: string;
  configured: boolean;
  envVar: string;
}

export function ChannelsHubPage() {
  const { getIdToken } = useAuth();
  const [waLines, setWaLines] = useState<WhatsAppQrCard[]>([]);
  const [customMessage, setCustomMessage] = useState('');
  const [loadingQr, setLoadingQr] = useState(true);
  const [selectedQr, setSelectedQr] = useState<WhatsAppQrCard | null>(null);

  const [waSession, setWaSession] = useState<{ sessionId: string; status: string; connectedNumber?: string; pushName?: string; qrDataUrl?: string } | null>(null);
  const [sessionBusy, setSessionBusy] = useState(false);
  const [verifyPhone, setVerifyPhone] = useState('+27834474639');
  const [verifyResult, setVerifyResult] = useState<Record<string, unknown> | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);

  const [tgStatus, setTgStatus] = useState<TelegramStatus | null>(null);
  const [tgBotInfo, setTgBotInfo] = useState<Record<string, unknown> | null>(null);
  const [tgUpdates, setTgUpdates] = useState<unknown[]>([]);
  const [tgChatId, setTgChatId] = useState('');
  const [tgText, setTgText] = useState('');
  const [tgBusy, setTgBusy] = useState(false);
  const [tgError, setTgError] = useState<string | null>(null);
  const [tgMsg, setTgMsg] = useState<string | null>(null);
  const [confirmSendTg, setConfirmSendTg] = useState(false);

  const loadQrCodes = useCallback(async (msg?: string) => {
    setLoadingQr(true);
    try {
      const qs = msg && msg.trim() ? `?message=${encodeURIComponent(msg.trim())}` : '';
      const res = await ownerFetch(`${getBase()}/api/whatsapp/qr${qs}`);
      if (!res.ok) return;
      const data = await res.json();
      setWaLines(data.lines || []);
    } finally {
      setLoadingQr(false);
    }
  }, []);

  const authedTgFetch = useCallback(
    async (endpoint: string, init: RequestInit = {}) => {
      const headers = await buildOptionalAuthHeaders(getIdToken, {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...((init.headers as Record<string, string> | undefined) || {}),
      });
      const res = await ownerFetch(`${getBase()}${endpoint}`, {
        ...init,
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Telegram request failed (${res.status})`);
      return data;
    },
    [getIdToken],
  );

  useEffect(() => {
    void loadQrCodes();
    authedTgFetch('/api/whatsapp/session')
      .then((data) => setWaSession(data))
      .catch(() => {});
    ownerFetch(`${getBase()}/api/telegram/status`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setTgStatus(data);
      })
      .catch(() => {});
  }, [loadQrCodes, authedTgFetch]);



  const handleLoadTelegram = async () => {
    setTgBusy(true);
    setTgError(null);
    setTgMsg(null);
    try {
      const [meRes, updRes] = await Promise.all([
        authedTgFetch('/api/telegram/me'),
        authedTgFetch('/api/telegram/updates'),
      ]);
      setTgBotInfo(meRes.bot || null);
      setTgUpdates(Array.isArray(updRes.updates) ? updRes.updates : []);
      setTgMsg('Synced JARVIS-GOOGLE-STUDIO Telegram bot status and recent updates.');
    } catch (err: unknown) {
      setTgError(err instanceof Error ? err.message : 'Unable to reach Telegram Bot API.');
    } finally {
      setTgBusy(false);
    }
  };

  const handleSendTelegram = async () => {
    setTgBusy(true);
    setTgError(null);
    setTgMsg(null);
    try {
      await authedTgFetch('/api/telegram/send', {
        method: 'POST',
        body: JSON.stringify({
          chat_id: tgChatId.trim(),
          text: tgText.trim(),
        }),
      });
      setTgText('');
      setConfirmSendTg(false);
      setTgMsg(`Message sent via JARVIS-GOOGLE-STUDIO to chat ${tgChatId.trim()}.`);
    } catch (err: unknown) {
      setConfirmSendTg(false);
      setTgError(err instanceof Error ? err.message : 'Failed to send Telegram message.');
    } finally {
      setTgBusy(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 py-8">
      <div className="max-w-6xl mx-auto flex flex-col gap-6">
        <header>
          <div className="flex items-center gap-2">
            <QrCode size={18} style={{ color: 'var(--color-accent)' }} />
            <h1 className="text-lg font-semibold" style={{ color: 'var(--color-text)' }}>
              WhatsApp QR Hub &amp; Telegram Bot (JARVIS-GOOGLE-STUDIO)
            </h1>
          </div>
          <p className="text-xs mt-1" style={{ color: 'var(--color-text-secondary)' }}>
            Scannable South African WhatsApp QR codes for all 3 business numbers plus server-side Telegram Bot messaging.
          </p>
        </header>

        {/* SECTION 1: WHATSAPP QR CODES */}
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <MessageCircle size={16} style={{ color: 'var(--color-success)' }} />
              <h2 className="text-sm font-semibold">WhatsApp Direct QR Numbers (+27)</h2>
            </div>
            <div className="flex gap-2">
              <input
                value={customMessage}
                onChange={(e) => setCustomMessage(e.target.value)}
                placeholder="Optional custom greeting for all QR codes…"
                className="px-3 py-1.5 rounded-lg text-xs bg-transparent w-64"
                style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
              />
              <button
                type="button"
                onClick={() => void loadQrCodes(customMessage)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
                style={{ background: 'var(--color-accent)', color: '#fff' }}
              >
                <RefreshCw size={12} className={loadingQr ? 'animate-spin' : ''} />
                Update QRs
              </button>
            </div>
          </div>

          <div className="p-3 rounded-lg text-xs" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)' }}>
            💡 <strong>Scanning Tip:</strong> High-density error correction (<code className="font-mono">Level H</code>) is enabled. Click any QR code to open an enlarged high-resolution view. Turn your screen brightness to maximum and hold your phone camera or WhatsApp camera app 20–30 cm away, or click <strong>Open Chat</strong> for direct browser/mobile redirection.
          </div>

          {loadingQr ? (
            <div className="hud-panel p-8 flex items-center justify-center gap-2 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
              <Loader2 size={14} className="animate-spin" />
              Generating scannable WhatsApp QR codes…
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {waLines.map((line) => (
                <div key={line.id} className="hud-panel p-5 flex flex-col items-center text-center gap-3">
                  <div>
                    <div className="text-sm font-semibold">{line.displayNumber}</div>
                    <div className="text-xs mt-0.5" style={{ color: 'var(--color-accent)' }}>{line.label}</div>
                    <div className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>{line.department}</div>
                  </div>
                  <div
                    onClick={() => setSelectedQr(line)}
                    className="p-2.5 rounded-xl bg-white cursor-pointer hover:ring-2 hover:ring-green-500 transition-all shadow-sm"
                    title="Click to enlarge QR code"
                  >
                    <img
                      src={line.qrDataUrl}
                      alt={`WhatsApp QR code for ${line.displayNumber}`}
                      className="w-44 h-44 block"
                    />
                  </div>
                  <div className="flex items-center gap-2 w-full">
                    <a
                      href={line.waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium"
                      style={{ background: '#16a34a', color: '#ffffff' }}
                    >
                      Open Chat
                      <ExternalLink size={12} />
                    </a>
                    <a
                      href={line.qrDataUrl}
                      download={`whatsapp-qr-${line.e164Digits}.png`}
                      className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg text-xs"
                      style={{ border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)' }}
                      title="Download PNG QR Code"
                    >
                      <Download size={12} />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* SECTION: WHATSAPP GATEWAY SESSION & NUMBER VERIFY */}
        <section className="hud-panel p-5 flex flex-col gap-5">
          <div className="flex items-center gap-2">
            <QrCode size={16} style={{ color: 'var(--color-accent)' }} />
            <h2 className="text-sm font-semibold">WhatsApp Gateway (OpenWA/Baileys) &amp; Number Verify (Wassenger)</h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Left: Device Linking Session QR */}
            <div className="flex flex-col gap-3 p-4 rounded-lg" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold">WhatsApp Linked Device Session</div>
                <button
                  type="button"
                  onClick={async () => {
                    setSessionBusy(true);
                    try {
                      const data = await authedTgFetch('/api/whatsapp/session/reset', { method: 'POST' });
                      setWaSession(data);
                    } finally {
                      setSessionBusy(false);
                    }
                  }}
                  disabled={sessionBusy}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] cursor-pointer"
                  style={{ border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)' }}
                >
                  <RefreshCw size={11} className={sessionBusy ? 'animate-spin' : ''} /> Reset Session
                </button>
              </div>
              <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                To link a device or bot instance, open <strong>WhatsApp → Settings → Linked Devices → Link a Device</strong> on your phone and scan this session QR code.
              </p>

              {waSession?.status === 'connected' ? (
                <div className="p-4 rounded-xl flex flex-col items-center text-center gap-2" style={{ background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.4)' }}>
                  <CheckCircle2 size={24} style={{ color: 'var(--color-success)' }} />
                  <div className="text-xs font-bold" style={{ color: 'var(--color-success)' }}>WhatsApp Gateway Connected</div>
                  <div className="text-xs" style={{ color: 'var(--color-text)' }}>Number: {waSession.connectedNumber}</div>
                  <div className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>Profile: {waSession.pushName}</div>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3">
                  <div className="p-3 rounded-2xl bg-white shadow-md">
                    {waSession?.qrDataUrl ? (
                      <img src={waSession.qrDataUrl} alt="WhatsApp Session Link QR" className="w-48 h-48 block" />
                    ) : (
                      <div className="w-48 h-48 flex items-center justify-center text-xs text-slate-500">Loading Session QR...</div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      setSessionBusy(true);
                      try {
                        const data = await authedTgFetch('/api/whatsapp/session/simulate', {
                          method: 'POST',
                          body: JSON.stringify({ phone: '+27 83 447 4639', pushName: 'OpenJarvis Primary Desk' }),
                        });
                        setWaSession(data);
                      } finally {
                        setSessionBusy(false);
                      }
                    }}
                    disabled={sessionBusy}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium cursor-pointer"
                    style={{ background: 'var(--color-accent)', color: '#fff' }}
                  >
                    Simulate Successful Scan &amp; Link
                  </button>
                </div>
              )}
            </div>

            {/* Right: Wassenger Number Verify Tool */}
            <div className="flex flex-col gap-3 p-4 rounded-lg" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
              <div className="text-xs font-semibold">WhatsApp Number Verification (Wassenger API)</div>
              <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                Check if any phone number is active on WhatsApp, and inspect account type (Personal, Business, Enterprise), country, and currency.
              </p>
              <div className="flex gap-2">
                <input
                  value={verifyPhone}
                  onChange={(e) => setVerifyPhone(e.target.value)}
                  placeholder="Enter phone number (+27...)"
                  className="flex-1 px-3 py-2 rounded-lg text-xs bg-transparent"
                  style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!verifyPhone.trim()) return;
                    setVerifyBusy(true);
                    try {
                      const data = await authedTgFetch('/api/whatsapp/verify', {
                        method: 'POST',
                        body: JSON.stringify({ phone: verifyPhone.trim() }),
                      });
                      setVerifyResult(data);
                    } catch (err: unknown) {
                      setVerifyResult({ error: err instanceof Error ? err.message : 'Verification failed' });
                    } finally {
                      setVerifyBusy(false);
                    }
                  }}
                  disabled={verifyBusy || !verifyPhone.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium cursor-pointer"
                  style={{ background: 'var(--color-success)', color: '#fff' }}
                >
                  {verifyBusy ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
                  Verify Number
                </button>
              </div>

              {verifyResult && (
                <div className="p-3 rounded-lg text-xs flex flex-col gap-1.5 font-mono" style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}>
                  <pre className="text-[11px] overflow-x-auto whitespace-pre-wrap">
                    {JSON.stringify(verifyResult, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </section>
        <section className="hud-panel p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Bot size={16} style={{ color: 'var(--color-accent)' }} />
              <h2 className="text-sm font-semibold">
                Telegram Bot: {tgStatus?.botLabel || 'JARVIS-GOOGLE-STUDIO'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => void handleLoadTelegram()}
              disabled={tgBusy || !tgStatus?.configured}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
              style={{ border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)' }}
            >
              <RefreshCw size={12} className={tgBusy ? 'animate-spin' : ''} />
              Sync Bot &amp; Updates
            </button>
          </div>

          <div
            className="p-3 rounded-lg flex items-start gap-2.5 text-xs"
            style={{
              background: 'var(--color-bg)',
              border: tgStatus?.configured ? '1px solid rgba(16,185,129,0.35)' : '1px solid rgba(245,158,11,0.45)',
            }}
          >
            {tgStatus?.configured ? (
              <CheckCircle2 size={15} className="shrink-0 mt-0.5" style={{ color: 'var(--color-success)' }} />
            ) : (
              <AlertCircle size={15} className="shrink-0 mt-0.5" style={{ color: '#f59e0b' }} />
            )}
            <div style={{ color: 'var(--color-text-secondary)' }}>
              {tgStatus?.configured ? (
                <span>
                  Server secret <code className="font-mono">TELEGRAM_BOT_TOKEN</code> is configured. Bot calls run strictly on the backend.
                </span>
              ) : (
                <span>
                  For security, Telegram bot tokens are never hardcoded in source code. Rotate your bot token in <strong>@BotFather</strong> and add it as{' '}
                  <code className="font-mono">TELEGRAM_BOT_TOKEN</code> in <strong>Settings → Secrets</strong>.
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="flex flex-col gap-2.5 p-4 rounded-lg" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                <div className="text-xs font-semibold">Send Telegram Message</div>
                <input
                  value={tgChatId}
                  onChange={(e) => setTgChatId(e.target.value)}
                  placeholder="Telegram Chat ID or @channel"
                  className="px-3 py-2 rounded-lg text-xs bg-transparent"
                  style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                />
                <textarea
                  rows={4}
                  value={tgText}
                  onChange={(e) => setTgText(e.target.value)}
                  placeholder="Message text…"
                  className="px-3 py-2 rounded-lg text-xs bg-transparent"
                  style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                />
                <button
                  type="button"
                  disabled={!tgChatId.trim() || !tgText.trim() || !tgStatus?.configured}
                  onClick={() => setConfirmSendTg(true)}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium cursor-pointer"
                  style={{ background: 'var(--color-accent)', color: '#fff', opacity: !tgChatId.trim() || !tgText.trim() || !tgStatus?.configured ? 0.5 : 1 }}
                >
                  <Send size={13} />
                  Send via JARVIS-GOOGLE-STUDIO
                </button>
              </div>

              <div className="flex flex-col gap-2 p-4 rounded-lg" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                <div className="text-xs font-semibold">Bot Info &amp; Recent Updates</div>
                {tgMsg && <div className="text-xs" style={{ color: 'var(--color-success)' }}>{tgMsg}</div>}
                {tgError && <div className="text-xs" style={{ color: 'var(--color-error)' }}>{tgError}</div>}
                {tgBotInfo && (
                  <div className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                    Connected bot: <strong>@{String(tgBotInfo.username || 'bot')}</strong> ({String(tgBotInfo.first_name || '')})
                  </div>
                )}
                {tgUpdates.length > 0 ? (
                  <pre className="text-[11px] overflow-x-auto max-h-48">
                    {JSON.stringify(tgUpdates.slice(-5), null, 2)}
                  </pre>
                ) : (
                  <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Click &ldquo;Sync Bot &amp; Updates&rdquo; after configuring TELEGRAM_BOT_TOKEN to inspect incoming chats and grab Chat IDs.
                  </p>
                )}
              </div>
          </div>
        </section>
      </div>

      <ConfirmActionModal
        open={confirmSendTg}
        title="Send Telegram Bot Message"
        description={`Send this message via JARVIS-GOOGLE-STUDIO to chat "${tgChatId.trim()}"?`}
        confirmLabel="Send Message"
        busy={tgBusy}
        onConfirm={() => void handleSendTelegram()}
        onCancel={() => setConfirmSendTg(false)}
      />

      {selectedQr && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="hud-panel p-6 max-w-md w-full flex flex-col items-center text-center gap-4 relative" style={{ background: 'var(--color-surface)' }}>
            <button
              onClick={() => setSelectedQr(null)}
              className="absolute top-3 right-3 text-xs px-2.5 py-1 rounded-lg cursor-pointer"
              style={{ border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)' }}
            >
              Close
            </button>
            <div>
              <div className="text-base font-bold">{selectedQr.displayNumber}</div>
              <div className="text-xs mt-0.5" style={{ color: 'var(--color-accent)' }}>{selectedQr.label}</div>
              <div className="text-xs mt-1" style={{ color: 'var(--color-text-secondary)' }}>{selectedQr.department}</div>
            </div>
            <div className="p-4 rounded-2xl bg-white shadow-xl">
              <img
                src={selectedQr.qrDataUrl}
                alt={`Enlarged QR code for ${selectedQr.displayNumber}`}
                className="w-72 h-72 block"
              />
            </div>
            <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
              Point your phone camera or WhatsApp scanner directly at this high-resolution code.
            </p>
            <div className="flex gap-2 w-full">
              <a
                href={selectedQr.waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-medium"
                style={{ background: '#16a34a', color: '#ffffff' }}
              >
                Open Direct Chat <ExternalLink size={13} />
              </a>
              <a
                href={selectedQr.qrDataUrl}
                download={`whatsapp-qr-${selectedQr.e164Digits}.png`}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-medium"
                style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
              >
                <Download size={13} /> Download
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
