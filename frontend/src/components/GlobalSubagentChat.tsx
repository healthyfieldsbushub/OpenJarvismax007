import { useState, useEffect, useRef, useCallback, type KeyboardEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  MessageSquare,
  X,
  Send,
  Loader2,
  Copy,
  Check,
  Trash2,
  BookOpen,
  Zap,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Bot,
  Network,
} from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { ownerFetch } from '../lib/ownerSession';
import { buildOptionalAuthHeaders } from '../lib/authHeaders';
import { GoogleSignInButton } from './GoogleSignInButton';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  createdAt: string;
  pagePath?: string;
  model?: string;
  latencyMs?: number;
  mode?: 'chained' | 'parallel';
  priority?: 'P0' | 'P1' | 'P2';
  delegatedActions?: string[];
  steps?: {
    longcat?: string;
    nvidia?: string;
    gemini?: string;
  };
}

const STORAGE_KEY = 'jarvis_global_subagent_chat_v1';
const MAX_STORED_MESSAGES = 30;

function loadStoredMessages(): ChatMessage[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is ChatMessage =>
          Boolean(m) &&
          typeof m.id === 'string' &&
          (m.role === 'user' || m.role === 'assistant' || m.role === 'error') &&
          typeof m.text === 'string',
      )
      .slice(-MAX_STORED_MESSAGES);
  } catch {
    return [];
  }
}

export function GlobalSubagentChat() {
  const { user, getIdToken, signInWithGoogle } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadStoredMessages());
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<'chained' | 'parallel'>('chained');
  const [dispatchType, setDispatchType] = useState<'chat' | 'priority' | 'ruflo'>('chat');
  const [rufloTopology, setRufloTopology] = useState<'hierarchical' | 'mesh' | 'pipeline'>('hierarchical');
  const [priority, setPriority] = useState<'P0' | 'P1' | 'P2'>('P0');
  const [includeBrandKnowledge, setIncludeBrandKnowledge] = useState(true);
  const [includePageContext, setIncludePageContext] = useState(true);
  const [sending, setSending] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const currentRoute = `${location.pathname}${location.search || ''}`;

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(messages.slice(-MAX_STORED_MESSAGES)),
      );
    } catch {
      // ignore storage quota failures
    }
  }, [messages]);

  useEffect(() => {
    if (open) {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      setTimeout(() => textareaRef.current?.focus(), 80);
    }
  }, [open, messages.length]);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
    } catch {
      // ignore clipboard denial
    }
  };

  const handleClear = () => {
    setMessages([]);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const buildConversationalPrompt = useCallback(
    (userInstruction: string) => {
      const recentHistory = messages
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .slice(-6)
        .map((m) => `${m.role === 'user' ? 'Owner' : 'AI Subagent'}: ${m.text.slice(0, 700)}`)
        .join('\n\n');

      const sections: string[] = [
        'Act as the owner’s live AI Subagent Assistant inside OpenJarvismax007. Follow the owner’s exact instruction directly with concrete, actionable output.',
      ];

      if (includePageContext) {
        sections.push(
          `Active workspace route: ${currentRoute} (origin: ${window.location.origin}). Tailor recommendations, copy, form values, API payloads, or steps to this screen when relevant.`,
        );
      }

      if (recentHistory) {
        sections.push(`Recent conversation context:\n${recentHistory}`);
      }

      sections.push(`Current Owner Request:\n${userInstruction}`);
      return sections.join('\n\n');
    },
    [messages, includePageContext, currentRoute],
  );

  const handleSend = async () => {
    const trimmed = input.trim();
    if (!trimmed || sending) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
      createdAt: new Date().toISOString(),
      pagePath: currentRoute,
    };

    setMessages((prev) => [...prev, userMsg].slice(-MAX_STORED_MESSAGES));
    setInput('');
    setSending(true);

    try {
      const headers = await buildOptionalAuthHeaders(getIdToken, {
        'Content-Type': 'application/json',
      });

      const fullPrompt = buildConversationalPrompt(trimmed);

      const endpoint =
        dispatchType === 'ruflo'
          ? '/api/ruflo/swarm/run'
          : dispatchType === 'priority'
            ? '/api/subagents/delegate-priority'
            : '/api/subagents/run';

      const payload =
        dispatchType === 'ruflo'
          ? {
              objective: fullPrompt,
              topology: rufloTopology,
              workers: ['architect', 'api-automator', 'qa-verifier'],
              useCognee: true,
              saveToCognee: includeBrandKnowledge,
            }
          : dispatchType === 'priority'
            ? {
                taskType: 'custom_delegate',
                priority,
                customBrief: fullPrompt,
                mode,
                autoApplySocialDrafts: false,
              }
            : {
                prompt: fullPrompt,
                mode,
                includeBrandKnowledge,
              };

      const res = await ownerFetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Subagent request failed (${res.status})`);
      }

      const run = data.run || {};
      const isRuflo = dispatchType === 'ruflo';
      const synthesisText = isRuflo
        ? String(run?.consensusOutput || 'Ruflo swarm completed with no consensus output.')
        : String(
            run?.synthesis?.content ||
              run?.longcat?.content ||
              run?.nvidia?.content ||
              run?.gemini?.content ||
              'Subagent completed with no output.',
          );

      const traces = isRuflo && Array.isArray(run?.workerTraces) ? run.workerTraces : [];
      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: synthesisText,
        createdAt: new Date().toISOString(),
        model: isRuflo
          ? `Ruflo ${run?.topology || rufloTopology} (SONA ${run?.sonaScore || 95}%)`
          : String(run?.synthesis?.model || 'Tri-Model Subagents'),
        latencyMs: Number(run?.totalLatencyMs || 0),
        mode: run?.mode === 'parallel' ? 'parallel' : 'chained',
        priority: dispatchType === 'priority' ? priority : undefined,
        delegatedActions: isRuflo
          ? [`Cognee Graph Matches: ${Number(run?.cogneeMatchesUsed || 0)}`]
          : Array.isArray(run?.delegatedActions)
            ? run.delegatedActions
            : undefined,
        steps: isRuflo
          ? {
              longcat: traces[0]?.output ? String(traces[0].output) : undefined,
              nvidia: traces[1]?.output ? String(traces[1].output) : undefined,
              gemini: traces[2]?.output ? String(traces[2].output) : undefined,
            }
          : {
              longcat: run?.longcat?.content ? String(run.longcat.content) : undefined,
              nvidia: run?.nvidia?.content ? String(run.nvidia.content) : undefined,
              gemini: run?.gemini?.content ? String(run.gemini.content) : undefined,
            },
      };

      setMessages((prev) => [...prev, assistantMsg].slice(-MAX_STORED_MESSAGES));
    } catch (err: unknown) {
      const errMsg: ChatMessage = {
        id: `e-${Date.now()}`,
        role: 'error',
        text: err instanceof Error ? err.message : 'Unable to reach AI subagents.',
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, errMsg].slice(-MAX_STORED_MESSAGES));
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open AI Subagents Chat"
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold cursor-pointer shadow-lg transition-transform hover:-translate-y-0.5 whitespace-nowrap shrink-0"
          style={{
            background: 'var(--color-accent)',
            color: '#ffffff',
            border: '1px solid rgba(255,255,255,0.16)',
          }}
        >
          <MessageSquare size={15} />
          <span>Chat with AI Subagents</span>
        </button>
      )}

      {open && (
        <aside
          aria-label="Global AI Subagents Chat"
          className="fixed inset-y-0 right-0 z-50 w-full sm:w-[440px] flex flex-col shadow-2xl"
          style={{
            background: 'var(--color-bg)',
            color: 'var(--color-text)',
            borderLeft: '1px solid var(--color-border)',
          }}
        >
          {/* Drawer Header */}
          <div
            className="px-4 py-3 flex items-center justify-between gap-2 shrink-0"
            style={{
              background: 'var(--color-bg-secondary)',
              borderBottom: '1px solid var(--color-border)',
            }}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Bot size={16} style={{ color: 'var(--color-accent)' }} />
                <h2 className="text-sm font-semibold truncate" style={{ color: 'var(--color-text)' }}>
                  AI Subagents Chat
                </h2>
              </div>
              <div
                className="text-[11px] font-mono truncate mt-0.5"
                style={{ color: 'var(--color-text-secondary)' }}
              >
                Page: {currentRoute}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  navigate('/subagents');
                }}
                title="Open full Subagents workspace"
                className="px-2 py-1 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                style={{
                  background: 'var(--color-bg)',
                  color: 'var(--color-text-secondary)',
                  border: '1px solid var(--color-border)',
                }}
              >
                Full Studio <ArrowUpRight size={11} />
              </button>
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleClear}
                  title="Clear chat history"
                  className="p-1.5 rounded cursor-pointer"
                  style={{
                    color: 'var(--color-text-secondary)',
                    border: '1px solid var(--color-border)',
                    background: 'var(--color-bg)',
                  }}
                >
                  <Trash2 size={13} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close AI Subagents Chat"
                className="p-1.5 rounded cursor-pointer"
                style={{
                  color: 'var(--color-text-secondary)',
                  border: '1px solid var(--color-border)',
                  background: 'var(--color-bg)',
                }}
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {/* Controls Bar */}
          <div
            className="px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0"
            style={{
              background: 'var(--color-bg-secondary)',
              borderBottom: '1px solid var(--color-border)',
            }}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setDispatchType('chat')}
                className="px-2 py-1 rounded font-medium cursor-pointer whitespace-nowrap"
                style={{
                  background: dispatchType === 'chat' ? 'var(--color-accent)' : 'var(--color-bg)',
                  color: dispatchType === 'chat' ? '#ffffff' : 'var(--color-text-secondary)',
                  border: '1px solid var(--color-border)',
                }}
              >
                Chat &amp; Build
              </button>
              <button
                type="button"
                onClick={() => setDispatchType('priority')}
                className="px-2 py-1 rounded font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                style={{
                  background: dispatchType === 'priority' ? 'var(--color-accent)' : 'var(--color-bg)',
                  color: dispatchType === 'priority' ? '#ffffff' : 'var(--color-text-secondary)',
                  border: '1px solid var(--color-border)',
                }}
              >
                <Zap size={10} /> Priority Proceed
              </button>
              <button
                type="button"
                onClick={() => setDispatchType('ruflo')}
                className="px-2 py-1 rounded font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                style={{
                  background: dispatchType === 'ruflo' ? 'var(--color-accent)' : 'var(--color-bg)',
                  color: dispatchType === 'ruflo' ? '#ffffff' : 'var(--color-text-secondary)',
                  border: '1px solid var(--color-border)',
                }}
              >
                <Network size={10} /> Ruflo Swarm
              </button>
              {dispatchType === 'priority' && (
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as 'P0' | 'P1' | 'P2')}
                  className="px-1.5 py-1 rounded text-[11px] outline-none"
                  style={{
                    background: 'var(--color-bg)',
                    color: 'var(--color-text)',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  <option value="P0">P0</option>
                  <option value="P1">P1</option>
                  <option value="P2">P2</option>
                </select>
              )}
            </div>

            <div className="flex items-center gap-2">
              {dispatchType === 'ruflo' ? (
                <select
                  value={rufloTopology}
                  onChange={(e) => setRufloTopology(e.target.value as 'hierarchical' | 'mesh' | 'pipeline')}
                  aria-label="Ruflo swarm topology"
                  className="px-2 py-1 rounded text-[11px] outline-none"
                  style={{
                    background: 'var(--color-bg)',
                    color: 'var(--color-text)',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  <option value="hierarchical">Hierarchical</option>
                  <option value="mesh">Mesh</option>
                  <option value="pipeline">Pipeline</option>
                </select>
              ) : (
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value as 'chained' | 'parallel')}
                  aria-label="Subagent execution mode"
                  className="px-2 py-1 rounded text-[11px] outline-none"
                  style={{
                    background: 'var(--color-bg)',
                    color: 'var(--color-text)',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  <option value="chained">Chained 3-Stage</option>
                  <option value="parallel">Parallel Swarm</option>
                </select>
              )}
            </div>
          </div>

          {/* Context toggles */}
          <div
            className="px-4 py-1.5 flex flex-wrap items-center gap-3 text-[11px] shrink-0"
            style={{
              background: 'var(--color-bg)',
              borderBottom: '1px solid var(--color-border)',
              color: 'var(--color-text-secondary)',
            }}
          >
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includePageContext}
                onChange={(e) => setIncludePageContext(e.target.checked)}
              />
              <span>Share current page context</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeBrandKnowledge}
                onChange={(e) => setIncludeBrandKnowledge(e.target.checked)}
              />
              <BookOpen size={11} />
              <span>Use 9 Brand KBs</span>
            </label>
          </div>

          {/* Optional Google sync hint if signed out */}
          {!user && (
            <div
              className="m-3 px-3 py-2 rounded-lg flex items-center justify-between gap-2 shrink-0 text-[11px]"
              style={{
                background: 'var(--color-bg-secondary)',
                border: '1px solid var(--color-border)',
                color: 'var(--color-text-secondary)',
              }}
            >
              <span>Active via Kyknet.01 workspace. Optional Google Sign-In enables cloud sync.</span>
              <GoogleSignInButton label="Google Sync" onClick={() => void signInWithGoogle(false)} />
            </div>
          )}

          {/* Chat Thread */}
          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
            {messages.length === 0 && (
              <div
                className="rounded-lg p-4 space-y-2 text-xs"
                style={{
                  background: 'var(--color-bg-secondary)',
                  border: '1px solid var(--color-border)',
                  color: 'var(--color-text-secondary)',
                }}
              >
                <p className="font-semibold" style={{ color: 'var(--color-text)' }}>
                  Tell the AI Subagents anything you want done
                </p>
                <p className="leading-relaxed">
                  Type freeform instructions on any page—draft customer replies, fill out forms on Manus.im or AnyChat, design workflows, inspect webhooks, or run Priority Proceed actions.
                </p>
              </div>
            )}

            {messages.map((msg) => {
              const showSteps = Boolean(expandedSteps[msg.id]);
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div
                      className="max-w-[88%] rounded-lg px-3.5 py-2.5 text-xs space-y-1"
                      style={{
                        background: 'var(--color-accent)',
                        color: '#ffffff',
                      }}
                    >
                      <div className="whitespace-pre-wrap break-words leading-relaxed">{msg.text}</div>
                      {msg.pagePath && (
                        <div className="text-[10px] opacity-80 font-mono">on {msg.pagePath}</div>
                      )}
                    </div>
                  </div>
                );
              }

              if (msg.role === 'error') {
                return (
                  <div
                    key={msg.id}
                    className="rounded-lg px-3.5 py-2.5 text-xs"
                    style={{
                      background: 'rgba(220, 38, 38, 0.08)',
                      border: '1px solid rgba(220, 38, 38, 0.28)',
                      color: '#dc2626',
                    }}
                  >
                    {msg.text}
                  </div>
                );
              }

              return (
                <div
                  key={msg.id}
                  className="rounded-lg p-3.5 text-xs space-y-2"
                  style={{
                    background: 'var(--color-bg-secondary)',
                    border: '1px solid var(--color-border)',
                    color: 'var(--color-text)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className="text-[11px] font-mono truncate tabular-nums"
                      style={{ color: 'var(--color-text-secondary)' }}
                    >
                      {msg.priority ? `${msg.priority} · ` : ''}
                      {msg.model || 'Tri-Model Subagents'}
                      {msg.latencyMs ? ` · ${(msg.latencyMs / 1000).toFixed(1)}s` : ''}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopy(msg.id, msg.text)}
                      className="px-2 py-0.5 rounded text-[11px] inline-flex items-center gap-1 cursor-pointer shrink-0"
                      style={{
                        background: 'var(--color-bg)',
                        color: 'var(--color-text-secondary)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      {copiedId === msg.id ? <Check size={11} style={{ color: '#16a34a' }} /> : <Copy size={11} />}
                      {copiedId === msg.id ? 'Copied' : 'Copy'}
                    </button>
                  </div>

                  {msg.delegatedActions && msg.delegatedActions.length > 0 && (
                    <div
                      className="rounded px-2.5 py-1.5 text-[11px] space-y-0.5"
                      style={{
                        background: 'var(--color-bg)',
                        border: '1px solid var(--color-border)',
                        color: 'var(--color-text-secondary)',
                      }}
                    >
                      {msg.delegatedActions.map((act, idx) => (
                        <div key={idx}>{act}</div>
                      ))}
                    </div>
                  )}

                  <div className="whitespace-pre-wrap break-words leading-relaxed">{msg.text}</div>

                  {msg.steps && (msg.steps.longcat || msg.steps.nvidia || msg.steps.gemini) && (
                    <div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedSteps((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                        }
                        className="inline-flex items-center gap-1 text-[11px] cursor-pointer"
                        style={{ color: 'var(--color-text-tertiary)' }}
                      >
                        {showSteps ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                        View LongCat / NVIDIA / Gemini stages
                      </button>
                      {showSteps && (
                        <div
                          className="mt-2 pt-2 space-y-2 text-[11px]"
                          style={{ borderTop: '1px solid var(--color-border)' }}
                        >
                          {msg.steps.longcat && (
                            <div>
                              <div className="font-semibold" style={{ color: 'var(--color-text)' }}>
                                LongCat AI
                              </div>
                              <div className="whitespace-pre-wrap break-words mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                                {msg.steps.longcat}
                              </div>
                            </div>
                          )}
                          {msg.steps.nvidia && (
                            <div>
                              <div className="font-semibold" style={{ color: 'var(--color-text)' }}>
                                NVIDIA NIM
                              </div>
                              <div className="whitespace-pre-wrap break-words mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                                {msg.steps.nvidia}
                              </div>
                            </div>
                          )}
                          {msg.steps.gemini && (
                            <div>
                              <div className="font-semibold" style={{ color: 'var(--color-text)' }}>
                                Gemini QA
                              </div>
                              <div className="whitespace-pre-wrap break-words mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                                {msg.steps.gemini}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {sending && (
              <div
                className="rounded-lg px-3.5 py-2.5 text-xs inline-flex items-center gap-2"
                style={{
                  background: 'var(--color-bg-secondary)',
                  border: '1px solid var(--color-border)',
                  color: 'var(--color-text-secondary)',
                }}
              >
                <Loader2 size={13} className="animate-spin" />
                <span>
                  {dispatchType === 'ruflo'
                    ? `Executing Ruflo ${rufloTopology} swarm with Cognee Memory...`
                    : dispatchType === 'priority'
                      ? `Executing ${priority} Priority Proceed with LongCat + NVIDIA NIM + Gemini...`
                      : 'Running LongCat + NVIDIA NIM + Gemini subagents...'}
                </span>
              </div>
            )}

            <div ref={listEndRef} />
          </div>

          {/* Freeform Chat Composer */}
          <div
            className="p-3 space-y-2 shrink-0"
            style={{
              background: 'var(--color-bg-secondary)',
              borderTop: '1px solid var(--color-border)',
            }}
          >
            <textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              rows={3}
              placeholder="Tell the AI subagents or Ruflo swarm exactly what you want done on this page or across your apps... (Enter to send, Shift+Enter for new line)"
              className="w-full rounded-lg p-2.5 text-xs outline-none resize-none leading-relaxed"
              style={{
                background: 'var(--color-bg)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
              }}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                Freeform prompt · {dispatchType === 'ruflo' ? `Ruflo (${rufloTopology})` : dispatchType === 'priority' ? `${priority} Priority` : 'Conversational'}
              </span>
              <button
                type="button"
                disabled={sending || input.trim().length < 2}
                onClick={() => void handleSend()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                style={{
                  background: 'var(--color-accent)',
                  color: '#ffffff',
                }}
              >
                {sending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                Send to Subagent
              </button>
            </div>
          </div>
        </aside>
      )}
    </>
  );
}
