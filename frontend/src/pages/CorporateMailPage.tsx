import { useState, useEffect, useCallback } from 'react';
import {
  Mail,
  Send,
  Calendar,
  Users,
  RefreshCw,
  ShieldCheck,
  Server,
  Loader2,
  Lock,
} from 'lucide-react';
import { getBase } from '../lib/api';
import { ownerFetch } from '../lib/ownerSession';
import { useAuth } from '../lib/AuthContext';
import { buildOptionalAuthHeaders } from '../lib/authHeaders';
import { ConfirmActionModal } from '../components/ConfirmActionModal';

interface MailAccount {
  id: string;
  email: string;
  label: string;
  department: string;
  imapHost: string;
  imapPort: number;
  pop3Port: number;
  smtpHost: string;
  smtpPort: number;
  caldavUrl: string;
  carddavUrl: string;
  sslRequired: boolean;
}

interface InboxMessage {
  uid: number;
  subject: string;
  from: string;
  date: string;
  seen: boolean;
}

interface CalEvent {
  summary: string;
  dtstart: string;
  dtend: string;
  location: string;
}

interface CardContact {
  fullName: string;
  email: string;
  phone: string;
}

export function CorporateMailPage() {
  const { getIdToken } = useAuth();
  const [accounts, setAccounts] = useState<MailAccount[]>([]);
  const [serverPasswordConfigured, setServerPasswordConfigured] = useState(false);
  const [selectedEmail, setSelectedEmail] = useState('admin@proagrisa.co.za');
  const [activeTab, setActiveTab] = useState<'inbox' | 'compose' | 'caldav' | 'carddav'>('inbox');

  // Optional in-memory session password override (never persisted to localStorage)
  const [sessionPassword, setSessionPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [inbox, setInbox] = useState<InboxMessage[]>([]);
  const [calEvents, setCalEvents] = useState<CalEvent[]>([]);
  const [cardContacts, setCardContacts] = useState<CardContact[]>([]);

  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [confirmSendOpen, setConfirmSendOpen] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    ownerFetch(`${getBase()}/api/proagrisa-mail/accounts`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) return;
        setAccounts(data.accounts || []);
        setServerPasswordConfigured(Boolean(data.serverPasswordConfigured));
      })
      .catch(() => {});
  }, []);

  const selectedAccount = accounts.find((a) => a.email === selectedEmail) || accounts[0];

  const authedPost = useCallback(
    async (endpoint: string, payload: Record<string, unknown>) => {
      const headers = await buildOptionalAuthHeaders(getIdToken, {
        'Content-Type': 'application/json',
      });
      const res = await ownerFetch(`${getBase()}${endpoint}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
      return data;
    },
    [getIdToken],
  );

  const handleLoadInbox = async () => {
    setLoading(true);
    setError(null);
    setStatusMsg(null);
    try {
      const data = await authedPost('/api/proagrisa-mail/inbox', {
        email: selectedEmail,
        password: sessionPassword || undefined,
        limit: 15,
      });
      setInbox(data.messages || []);
      setStatusMsg(`Loaded ${data.totalFetched || 0} recent message(s) for ${selectedEmail}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to fetch IMAP inbox.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoadCalDav = async () => {
    setLoading(true);
    setError(null);
    setStatusMsg(null);
    try {
      const data = await authedPost('/api/proagrisa-mail/caldav', {
        email: selectedEmail,
        password: sessionPassword || undefined,
      });
      setCalEvents(data.events || []);
      setStatusMsg(`Synced ${(data.events || []).length} CalDAV calendar event(s).`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load CalDAV calendar.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoadCardDav = async () => {
    setLoading(true);
    setError(null);
    setStatusMsg(null);
    try {
      const data = await authedPost('/api/proagrisa-mail/carddav', {
        email: selectedEmail,
        password: sessionPassword || undefined,
      });
      setCardContacts(data.contacts || []);
      setStatusMsg(`Synced ${(data.contacts || []).length} CardDAV contact(s).`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load CardDAV contacts.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendMail = async () => {
    setSending(true);
    setError(null);
    setStatusMsg(null);
    try {
      await authedPost('/api/proagrisa-mail/send', {
        fromEmail: selectedEmail,
        to: to.trim(),
        subject: subject.trim(),
        text: body.trim(),
        password: sessionPassword || undefined,
      });
      setTo('');
      setSubject('');
      setBody('');
      setConfirmSendOpen(false);
      setStatusMsg(`Email sent from ${selectedEmail} via SSL/TLS SMTP (port 465).`);
    } catch (err: unknown) {
      setConfirmSendOpen(false);
      setError(err instanceof Error ? err.message : 'Failed to send email.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 py-8">
      <div className="max-w-6xl mx-auto flex flex-col gap-5">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Mail size={18} style={{ color: 'var(--color-accent)' }} />
              <h1 className="text-lg font-semibold" style={{ color: 'var(--color-text)' }}>
                ProAgri SA Mail, CalDAV &amp; CardDAV Hub
              </h1>
            </div>
            <p className="text-xs mt-1" style={{ color: 'var(--color-text-secondary)' }}>
              {accounts.length} configured @proagrisa.co.za accounts on mail.proagrisa.co.za (IMAP 993 · SMTP 465 · CalDAV/CardDAV 2080 SSL/TLS).
            </p>
          </div>
        </header>

        {/* Credential notice & session password box */}
        <div
          className="hud-panel p-4 flex flex-wrap items-center justify-between gap-3"
          style={{ borderColor: serverPasswordConfigured ? 'var(--color-border)' : 'rgba(245,158,11,0.4)' }}
        >
          <div className="flex items-start gap-2.5 max-w-2xl">
            <ShieldCheck size={16} className="shrink-0 mt-0.5" style={{ color: serverPasswordConfigured ? 'var(--color-success)' : '#f59e0b' }} />
            <div className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
              {serverPasswordConfigured ? (
                <span>
                  Server mailbox secret <code className="font-mono">PROAGRISA_MAIL_PASSWORD</code> is configured. You can also enter an optional session password below if an individual mailbox uses a different password.
                </span>
              ) : (
                <span>
                  For security, mailbox passwords are never hardcoded in source code. Add <code className="font-mono">PROAGRISA_MAIL_PASSWORD</code> in <strong>Settings → Secrets</strong>, or enter your mailbox password below for this active browser session only (kept in memory only).
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Lock size={13} style={{ color: 'var(--color-text-tertiary)' }} />
            <input
              type="password"
              value={sessionPassword}
              onChange={(e) => setSessionPassword(e.target.value)}
              placeholder="Session mailbox password (optional)"
              autoComplete="off"
              className="px-3 py-1.5 rounded-lg text-xs bg-transparent w-64"
              style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Account Directory */}
          <div className="hud-panel p-4 flex flex-col gap-2 max-h-[620px] overflow-y-auto">
            <div className="text-xs font-semibold mb-1" style={{ color: 'var(--color-text-secondary)' }}>
              Registered Mailboxes ({accounts.length})
            </div>
            {accounts.map((acc) => {
              const active = acc.email === selectedEmail;
              return (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => {
                    setSelectedEmail(acc.email);
                    setInbox([]);
                    setCalEvents([]);
                    setCardContacts([]);
                    setError(null);
                    setStatusMsg(null);
                  }}
                  className="text-left px-3 py-2 rounded-lg transition-colors cursor-pointer"
                  style={{
                    background: active ? 'var(--color-accent-subtle)' : 'var(--color-bg)',
                    border: active ? '1px solid var(--color-accent)' : '1px solid var(--color-border)',
                  }}
                >
                  <div className="text-xs font-semibold truncate" style={{ color: 'var(--color-text)' }}>
                    {acc.label}
                  </div>
                  <div className="text-[11px] truncate" style={{ color: 'var(--color-text-secondary)' }}>
                    {acc.email}
                  </div>
                  <div className="text-[10px] mt-0.5" style={{ color: 'var(--color-text-tertiary)' }}>
                    {acc.department}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Mailbox Workspace */}
          <div className="lg:col-span-2 hud-panel p-5 flex flex-col gap-4">
            {selectedAccount && (
              <div className="p-3 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                <div>
                  <div className="font-semibold">{selectedAccount.email}</div>
                  <div className="text-[11px] flex items-center gap-1.5 mt-0.5" style={{ color: 'var(--color-text-tertiary)' }}>
                    <Server size={11} />
                    IMAP {selectedAccount.imapHost}:{selectedAccount.imapPort} · SMTP :{selectedAccount.smtpPort} · DAV :2080 (SSL/TLS)
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'inbox', label: 'Inbox', icon: Mail },
                    { id: 'compose', label: 'Compose', icon: Send },
                    { id: 'caldav', label: 'CalDAV', icon: Calendar },
                    { id: 'carddav', label: 'CardDAV', icon: Users },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const isActive = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => {
                          setActiveTab(tab.id as typeof activeTab);
                          setError(null);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer"
                        style={{
                          background: isActive ? 'var(--color-accent)' : 'transparent',
                          color: isActive ? '#fff' : 'var(--color-text-secondary)',
                          border: '1px solid var(--color-border)',
                        }}
                      >
                        <Icon size={12} />
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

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

            {activeTab === 'inbox' && (
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium" style={{ color: 'var(--color-text-secondary)' }}>
                    SSL/TLS IMAP Inbox (port 993)
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleLoadInbox()}
                    disabled={loading}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer"
                    style={{ background: 'var(--color-accent)', color: '#fff' }}
                  >
                    {loading ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                    Fetch Inbox
                  </button>
                </div>
                {inbox.length === 0 ? (
                  <p className="text-xs py-6 text-center" style={{ color: 'var(--color-text-tertiary)' }}>
                    Click &ldquo;Fetch Inbox&rdquo; to read the latest emails from {selectedEmail}.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {inbox.map((m) => (
                      <div key={m.uid} className="p-3 rounded-lg" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold">{m.subject}</span>
                          <span className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>
                            {m.date ? new Date(m.date).toLocaleString() : ''}
                          </span>
                        </div>
                        <div className="text-[11px] mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                          {m.from}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'compose' && (
              <div className="flex flex-col gap-3">
                <div className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                  Sending as <strong>{selectedEmail}</strong> via SMTP SSL/TLS (mail.proagrisa.co.za:465)
                </div>
                <input
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  placeholder="Recipient email"
                  className="px-3 py-2 rounded-lg text-xs bg-transparent"
                  style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                />
                <input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Subject"
                  className="px-3 py-2 rounded-lg text-xs bg-transparent"
                  style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                />
                <textarea
                  rows={6}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Write your message…"
                  className="px-3 py-2 rounded-lg text-xs bg-transparent"
                  style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                />
                <button
                  type="button"
                  disabled={!to.trim() || !subject.trim() || !body.trim()}
                  onClick={() => setConfirmSendOpen(true)}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium cursor-pointer"
                  style={{ background: 'var(--color-accent)', color: '#fff' }}
                >
                  <Send size={13} />
                  Review &amp; Send Email
                </button>
              </div>
            )}

            {activeTab === 'caldav' && selectedAccount && (
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] truncate" style={{ color: 'var(--color-text-tertiary)' }}>
                    CalDAV URL: {selectedAccount.caldavUrl}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleLoadCalDav()}
                    disabled={loading}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer shrink-0"
                    style={{ background: 'var(--color-accent)', color: '#fff' }}
                  >
                    {loading ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                    Sync Calendar
                  </button>
                </div>
                {calEvents.length === 0 ? (
                  <p className="text-xs py-6 text-center" style={{ color: 'var(--color-text-tertiary)' }}>
                    Click &ldquo;Sync Calendar&rdquo; to query cPanel CalDAV events on port 2080.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {calEvents.map((ev, i) => (
                      <div key={i} className="p-3 rounded-lg" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                        <div className="text-xs font-semibold">{ev.summary}</div>
                        <div className="text-[11px]" style={{ color: 'var(--color-text-secondary)' }}>
                          {ev.dtstart}{ev.dtend ? ` → ${ev.dtend}` : ''}{ev.location ? ` · ${ev.location}` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'carddav' && selectedAccount && (
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] truncate" style={{ color: 'var(--color-text-tertiary)' }}>
                    CardDAV URL: {selectedAccount.carddavUrl}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleLoadCardDav()}
                    disabled={loading}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer shrink-0"
                    style={{ background: 'var(--color-accent)', color: '#fff' }}
                  >
                    {loading ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                    Sync Contacts
                  </button>
                </div>
                {cardContacts.length === 0 ? (
                  <p className="text-xs py-6 text-center" style={{ color: 'var(--color-text-tertiary)' }}>
                    Click &ldquo;Sync Contacts&rdquo; to query the cPanel CardDAV address book on port 2080.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {cardContacts.map((c, i) => (
                      <div key={i} className="p-3 rounded-lg" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                        <div className="text-xs font-semibold">{c.fullName}</div>
                        <div className="text-[11px]" style={{ color: 'var(--color-text-secondary)' }}>
                          {[c.email, c.phone].filter(Boolean).join(' · ') || 'No details'}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmActionModal
        open={confirmSendOpen}
        title="Send ProAgri SA Email"
        description={`Send an email from ${selectedEmail} to ${to.trim()} with subject "${subject.trim()}"?`}
        confirmLabel="Send Email"
        busy={sending}
        onConfirm={() => void handleSendMail()}
        onCancel={() => setConfirmSendOpen(false)}
      />
    </div>
  );
}
