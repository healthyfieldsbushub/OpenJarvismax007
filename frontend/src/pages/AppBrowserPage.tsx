import { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router';
import {
  Globe,
  ArrowLeft,
  ArrowRight,
  RotateCw,
  Plus,
  X,
  ExternalLink,
  Columns2,
  BookOpen,
  Monitor,
  ShieldCheck,
  AlertTriangle,
  Loader2,
  Cpu,
  Copy,
  Check,
  ArrowUpRight,
  BookmarkPlus,
  Search,
  Database,
  Zap,
  Trash2,
  Play,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { ownerFetch } from '../lib/ownerSession';
import { buildOptionalAuthHeaders } from '../lib/authHeaders';
import { toBrowserProxySrc } from '../lib/proxyUrl';

interface BookmarkItem {
  id: string;
  label: string;
  url: string;
  group: 'App Logins' | 'Docs & APIs' | 'Company Portals' | 'Saved';
}

const DEFAULT_BOOKMARKS: BookmarkItem[] = [
  // All-in-one App Logins
  { id: 'manus-im', label: 'Manus.im Login', url: 'https://manus.im/', group: 'App Logins' },
  { id: 'anychat-app', label: 'AnyChat.one App', url: 'https://app.anychat.one/', group: 'App Logins' },
  { id: 'vd-app', label: 'ViralDashboard App', url: 'https://app.viraldashboard.io/', group: 'App Logins' },
  { id: 'dialora', label: 'Dialora Dashboard', url: 'https://app.dialora.ai/dashboard', group: 'App Logins' },
  { id: 'onemin-app', label: '1min.AI Studio', url: 'https://app.1min.ai/', group: 'App Logins' },
  { id: 'classin', label: 'ClassIn', url: 'https://www.classin.com/', group: 'App Logins' },
  { id: 'voov', label: 'VooV Meeting', url: 'https://voovmeeting.com/', group: 'App Logins' },
  // Developer Docs & Consoles
  { id: 'anychat-docs', label: 'AnyChat Docs', url: 'https://docs.anychat.one/', group: 'Docs & APIs' },
  { id: 'anychat-api', label: 'AnyChat API', url: 'https://docs.anychat.one/developers/api', group: 'Docs & APIs' },
  { id: 'vd-webhooks', label: 'ViralDashboard Webhooks', url: 'https://viraldashboard.io/en/developers/docs/webhooks', group: 'Docs & APIs' },
  { id: 'manus-docs', label: 'Manus AI v2 Docs', url: 'https://open.manus.ai/docs/v2/introduction', group: 'Docs & APIs' },
  { id: 'manus-webhooks', label: 'Manus Webhooks', url: 'https://open.manus.ai/docs/v2/webhooks-overview', group: 'Docs & APIs' },
  { id: 'onemin-docs', label: '1min.AI API Docs', url: 'https://docs.1min.ai/docs/api/openai-compatible', group: 'Docs & APIs' },
  { id: 'meta-dev', label: 'Meta Developers', url: 'https://developers.facebook.com/apps/', group: 'Docs & APIs' },
  { id: 'tiktok-dev', label: 'TikTok Developers', url: 'https://developers.tiktok.com/apps/', group: 'Docs & APIs' },
  // 9 Official Company Portals
  { id: 'kb-proagri', label: 'ProAgri SA CRM', url: 'https://proagri-sa-crm.company/', group: 'Company Portals' },
  { id: 'kb-living', label: 'Living Culture Health', url: 'https://livingculturehealth.company/', group: 'Company Portals' },
  { id: 'kb-purely', label: 'Purely Health Nutra', url: 'https://purelyhealthnutra.company/', group: 'Company Portals' },
  { id: 'kb-dfa', label: 'Dragon Fruit Africa', url: 'https://dragonfruitafrica.company/', group: 'Company Portals' },
  { id: 'kb-wdf', label: 'Wonderful Dragon Fruit', url: 'https://wonderfuldragonfruit.company/', group: 'Company Portals' },
  { id: 'kb-bos', label: 'BusinessOS Pro', url: 'https://businessospro.company/', group: 'Company Portals' },
  { id: 'kb-mph', label: 'Marketplace Hub', url: 'https://marketplacehub.company/', group: 'Company Portals' },
  { id: 'kb-px', label: 'Pixel Perfect', url: 'https://pixel-perfect.company/', group: 'Company Portals' },
  { id: 'kb-aether', label: 'Aether AI Music', url: 'https://www.aetheraimusic.company/', group: 'Company Portals' },
];

const TABS_STORAGE_KEY = 'openjarvis_browser_tabs_v1';
const CUSTOM_BOOKMARKS_STORAGE_KEY = 'openjarvis_browser_bookmarks_v1';

type BrowserMode = 'proxy' | 'embed' | 'reader';

interface BrowserTab {
  id: string;
  title: string;
  url: string;
  history: string[];
  historyIndex: number;
  reloadKey: number;
  mode: BrowserMode;
}

interface LiveDomSnapshot {
  url: string;
  title: string;
  forms: DetectedForm[];
  textSnippet: string;
  capturedAt: string;
}

interface ProxySessionSummary {
  totalCookies: number;
  activeDomains: Array<{ domain: string; cookieCount: number }>;
}

interface DetectedField {
  tag: 'input' | 'textarea' | 'select';
  name: string;
  id: string;
  type: string;
  label: string;
  placeholder: string;
  required: boolean;
}

interface DetectedForm {
  action: string;
  method: string;
  fields: DetectedField[];
  submitLabel: string;
}

interface PagePreview {
  url: string;
  finalUrl: string;
  httpStatus: number;
  contentType?: string;
  canonicalUrl?: string | null;
  title: string;
  description: string;
  embeddable: boolean;
  frameRestrictionReason: string | null;
  wordCount?: number;
  readingTimeMin?: number;
  detectedEndpoints?: string[];
  detectedForms?: DetectedForm[];
  headings: string[];
  paragraphs: string[];
  links: Array<{ text: string; href: string }>;
  fetchedAt?: string;
}

type CopilotTask = 'summarize' | 'social_posts' | 'api_audit' | 'anychat_playbook' | 'form_autofill' | 'custom';

interface SubagentPageAnalysis {
  url: string;
  task: CopilotTask;
  model: string;
  totalLatencyMs: number;
  content: string;
}

interface FormAutomationPlan {
  summary: string;
  fieldValues: Array<{ label: string; selector: string; value: string; notes?: string }>;
  steps: string[];
  consoleSnippet: string;
}

function validateSafeHttpsUrl(
  raw: string,
): { ok: true; url: string; hostname: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: 'Enter a website URL.' };
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, error: 'Invalid URL format.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only secure https:// websites are allowed in Jarvis Browser.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    return { ok: false, error: 'Private or local network URLs cannot be opened in Jarvis Browser.' };
  }
  return { ok: true, url: parsed.toString(), hostname: host };
}

const PROXY_PREFERRED_HOSTS = [
  'app.anychat.one',
  'app.viraldashboard.io',
  'viraldashboard.io',
  'manus.im',
  'www.classin.com',
  'classin.com',
  'voovmeeting.com',
  'app.dialora.ai',
  'app.1min.ai',
];

function prefersProxyMode(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return PROXY_PREFERRED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

function makeTab(url: string, title?: string, mode?: BrowserMode): BrowserTab {
  let label = title || url;
  try {
    if (!title) label = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    // keep fallback
  }
  const resolvedMode: BrowserMode = mode || (prefersProxyMode(url) ? 'proxy' : 'embed');
  return {
    id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: label,
    url,
    history: [url],
    historyIndex: 0,
    reloadKey: 0,
    mode: resolvedMode,
  };
}

function buildDefaultTabs(): BrowserTab[] {
  return [
    makeTab('https://app.anychat.one/', 'AnyChat.one App', 'proxy'),
    makeTab('https://app.viraldashboard.io/', 'ViralDashboard App', 'proxy'),
    makeTab('https://manus.im/', 'Manus.im Login', 'proxy'),
    makeTab('https://www.classin.com/', 'ClassIn Portal', 'proxy'),
  ];
}

function createInitialTabs(): BrowserTab[] {
  try {
    const raw = localStorage.getItem(TABS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed) && parsed.length > 0) {
        const sanitized: BrowserTab[] = [];
        for (const item of parsed.slice(0, 12)) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as Partial<BrowserTab>;
          const check = validateSafeHttpsUrl(String(rec.url || ''));
          if (!check.ok) continue;
          const modeVal: BrowserMode =
            rec.mode === 'proxy' || rec.mode === 'embed' || rec.mode === 'reader'
              ? prefersProxyMode(check.url) && rec.mode !== 'proxy'
                ? 'proxy'
                : rec.mode
              : prefersProxyMode(check.url)
                ? 'proxy'
                : 'embed';
          sanitized.push({
            id: typeof rec.id === 'string' && rec.id ? rec.id : makeTab(check.url).id,
            title: typeof rec.title === 'string' && rec.title ? rec.title.slice(0, 80) : check.hostname,
            url: check.url,
            history: [check.url],
            historyIndex: 0,
            reloadKey: 0,
            mode: modeVal,
          });
        }
        if (sanitized.length > 0) return sanitized;
      }
    }
  } catch {
    // fallback to defaults
  }
  return buildDefaultTabs();
}

function loadCustomBookmarks(): BookmarkItem[] {
  try {
    const raw = localStorage.getItem(CUSTOM_BOOKMARKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: BookmarkItem[] = [];
    for (const item of parsed.slice(0, 24)) {
      if (!item || typeof item !== 'object') continue;
      const b = item as Partial<BookmarkItem>;
      const check = validateSafeHttpsUrl(String(b.url || ''));
      if (!check.ok) continue;
      out.push({
        id: typeof b.id === 'string' ? b.id : `saved-${Date.now()}`,
        label: typeof b.label === 'string' && b.label.trim() ? b.label.trim().slice(0, 48) : check.hostname,
        url: check.url,
        group: 'Saved',
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function AppBrowserPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { getIdToken } = useAuth();

  const [tabs, setTabs] = useState<BrowserTab[]>(() => createInitialTabs());
  const [activeTabId, setActiveTabId] = useState<string>(() => tabs[0].id);
  const [customBookmarks, setCustomBookmarks] = useState<BookmarkItem[]>(() => loadCustomBookmarks());
  const [bookmarkFilter, setBookmarkFilter] = useState<'All' | 'App Logins' | 'Docs & APIs' | 'Saved'>('App Logins');

  // Split-Screen independent browser pane
  const [splitView, setSplitView] = useState(false);
  const [secondaryUrl, setSecondaryUrl] = useState('https://app.viraldashboard.io/');
  const [secondaryInput, setSecondaryInput] = useState('https://app.viraldashboard.io/');
  const [secondaryMode, setSecondaryMode] = useState<BrowserMode>('proxy');
  const [secondaryReloadKey, setSecondaryReloadKey] = useState(0);

  const [addressInput, setAddressInput] = useState(() => tabs[0].url);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [previews, setPreviews] = useState<Record<string, PagePreview>>({});
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [readerSearch, setReaderSearch] = useState('');
  const [savingKb, setSavingKb] = useState(false);

  // In-App Proxy session + live iframe DOM snapshot bridge
  const primaryIframeRef = useRef<HTMLIFrameElement | null>(null);
  const [proxyReady, setProxyReady] = useState(false);
  const [proxyTicket, setProxyTicket] = useState<string | null>(null);
  const [proxySummary, setProxySummary] = useState<ProxySessionSummary | null>(null);
  const [liveDomSnapshot, setLiveDomSnapshot] = useState<LiveDomSnapshot | null>(null);
  const [fillingLive, setFillingLive] = useState(false);

  // Tri-Model AI Page Copilot + Form Filler & Automation
  const [copilotOpen, setCopilotOpen] = useState(true);
  const [copilotTab, setCopilotTab] = useState<'automation' | 'analysis'>('automation');
  const [copilotTask, setCopilotTask] = useState<CopilotTask>('summarize');
  const [customCopilotPrompt, setCustomCopilotPrompt] = useState('');
  const [copilotPriority, setCopilotPriority] = useState<'P0' | 'P1' | 'P2'>('P1');
  const [copilotMode, setCopilotMode] = useState<'chained' | 'parallel'>('chained');
  const [copilotBusy, setCopilotBusy] = useState(false);
  const [copilotError, setCopilotError] = useState<string | null>(null);
  const [analyses, setAnalyses] = useState<Record<string, SubagentPageAnalysis>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Form Filler & Automation state
  const [autoProfile, setAutoProfile] = useState('ZA_PROAGRI');
  const [autoGoal, setAutoGoal] = useState(
    'Fill login, registration, onboarding, or webhook setup fields cleanly for my active workspace.',
  );
  const [autoBusy, setAutoBusy] = useState(false);
  const [automations, setAutomations] = useState<Record<string, { plan: FormAutomationPlan; model: string; totalLatencyMs: number }>>({});

  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0];
  const allBookmarks = [...DEFAULT_BOOKMARKS, ...customBookmarks];

  useEffect(() => {
    try {
      localStorage.setItem(TABS_STORAGE_KEY, JSON.stringify(tabs));
    } catch {
      // ignore storage quota
    }
  }, [tabs]);

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_BOOKMARKS_STORAGE_KEY, JSON.stringify(customBookmarks));
    } catch {
      // ignore storage quota
    }
  }, [customBookmarks]);

  // Handle ?url=... deep links from other pages (e.g. Manus.im or AnyChat)
  useEffect(() => {
    const requested = searchParams.get('url');
    if (!requested) return;
    const check = validateSafeHttpsUrl(requested);
    if (check.ok) {
      const existing = tabs.find((t) => t.url === check.url);
      if (existing) {
        setActiveTabId(existing.id);
        setAddressInput(existing.url);
      } else {
        const bm = allBookmarks.find((b) => b.url === check.url);
        const created = makeTab(check.url, bm?.label);
        setTabs((prev) => [...prev, created]);
        setActiveTabId(created.id);
        setAddressInput(created.url);
      }
    }
    setSearchParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useEffect(() => {
    if (activeTab) {
      setAddressInput(activeTab.url);
      setUrlError(null);
      setReaderSearch('');
    }
  }, [activeTab]);

  const loadReaderPreview = useCallback(
    async (targetUrl: string, autoSwitchIfBlocked = false) => {
      setPreviewLoading(true);
      setPreviewError(null);
      try {
        const headers = await buildOptionalAuthHeaders(getIdToken, {
          'Content-Type': 'application/json',
        });
        const res = await ownerFetch('/api/browser/preview', {
          method: 'POST',
          headers,
          body: JSON.stringify({ url: targetUrl }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `Preview failed (${res.status})`);
        const preview = data.preview as PagePreview;
        setPreviews((prev) => ({ ...prev, [targetUrl]: preview }));
        if (autoSwitchIfBlocked && !preview.embeddable) {
          setTabs((prev) =>
            prev.map((t) => (t.url === targetUrl && t.mode === 'embed' ? { ...t, mode: 'reader' } : t)),
          );
        }
        return preview;
      } catch (err: unknown) {
        setPreviewError(err instanceof Error ? err.message : 'Unable to load Reader preview');
        return null;
      } finally {
        setPreviewLoading(false);
      }
    },
    [getIdToken],
  );

  const refreshProxyStatus = useCallback(async () => {
    try {
      const headers = await buildOptionalAuthHeaders(getIdToken);
      const res = await ownerFetch('/api/browser/proxy-session/status', {
        headers,
      });
      if (res.ok) {
        const data = (await res.json()) as ProxySessionSummary;
        setProxySummary(data);
      }
    } catch {
      // ignore status check error
    }
  }, [getIdToken]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const headers = await buildOptionalAuthHeaders(getIdToken, {
          'Content-Type': 'application/json',
        });
        const res = await ownerFetch('/api/browser/proxy-session/init', {
          method: 'POST',
          headers,
        });
        if (res.ok && !cancelled) {
          const initData = (await res.json().catch(() => ({}))) as { ticket?: string };
          if (initData.ticket) setProxyTicket(initData.ticket);
        }
        await refreshProxyStatus();
      } catch {
        // proxy init best-effort
      } finally {
        if (!cancelled) setProxyReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [getIdToken, refreshProxyStatus]);

  // Same-origin postMessage bridge from live proxied iframe (AnyChat, ViralDashboard, Manus, ClassIn)
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin || !ev.data || typeof ev.data !== 'object') return;
      const payload = ev.data as {
        type?: string;
        url?: string;
        title?: string;
        forms?: DetectedForm[];
        textSnippet?: string;
        filledCount?: number;
      };
      if (payload.type === 'JARVIS_PAGE_SNAPSHOT') {
        setLiveDomSnapshot({
          url: String(payload.url || activeTab.url),
          title: String(payload.title || ''),
          forms: Array.isArray(payload.forms) ? payload.forms : [],
          textSnippet: String(payload.textSnippet || ''),
          capturedAt: new Date().toLocaleTimeString(),
        });
        void refreshProxyStatus();
      } else if (payload.type === 'JARVIS_URL_CHANGED' && typeof payload.url === 'string') {
        const nextUrl = payload.url.trim();
        if (/^https?:\/\//i.test(nextUrl)) {
          setAddressInput(nextUrl);
          setTabs((prev) =>
            prev.map((t) => {
              if (t.id !== activeTab.id || t.url === nextUrl) return t;
              const nextTitle = payload.title ? String(payload.title).slice(0, 60) : t.title;
              const trimmedHistory = t.history.slice(0, t.historyIndex + 1);
              if (trimmedHistory[trimmedHistory.length - 1] !== nextUrl) {
                trimmedHistory.push(nextUrl);
              }
              return {
                ...t,
                title: nextTitle,
                url: nextUrl,
                history: trimmedHistory,
                historyIndex: trimmedHistory.length - 1,
              };
            }),
          );
        }
      } else if (payload.type === 'JARVIS_FILL_RESULT') {
        setFillingLive(false);
        const count = Number(payload.filledCount || 0);
        setNotice({
          type: count > 0 ? 'ok' : 'err',
          text:
            count > 0
              ? `Auto-filled ${count} live form field(s) directly inside the active app.`
              : 'No matching visible input fields found on the current screen yet. Try clicking Scan Live DOM first.',
        });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [activeTab.id, activeTab.url, refreshProxyStatus]);

  // Proactively inspect URL metadata without hijacking active 'proxy' tabs into read-only reader mode
  useEffect(() => {
    if (!activeTab?.url) return;
    if (!previews[activeTab.url]) {
      void loadReaderPreview(activeTab.url, activeTab.mode === 'embed');
    }
  }, [activeTab?.url, activeTab?.mode, previews, loadReaderPreview]);

  useEffect(() => {
    if (!splitView || secondaryMode !== 'reader' || !secondaryUrl) return;
    if (!previews[secondaryUrl]) {
      void loadReaderPreview(secondaryUrl, false);
    }
  }, [splitView, secondaryMode, secondaryUrl, previews, loadReaderPreview]);

  const navigateActiveTab = (rawUrl: string, customTitle?: string) => {
    const check = validateSafeHttpsUrl(rawUrl);
    if (!check.ok) {
      setUrlError(check.error);
      return;
    }
    setUrlError(null);
    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== activeTab.id) return t;
        const trimmedHistory = t.history.slice(0, t.historyIndex + 1);
        trimmedHistory.push(check.url);
        return {
          ...t,
          title: customTitle || check.hostname.replace(/^www\./, ''),
          url: check.url,
          history: trimmedHistory,
          historyIndex: trimmedHistory.length - 1,
          reloadKey: t.reloadKey + 1,
          mode: prefersProxyMode(check.url) ? 'proxy' : t.mode,
        };
      }),
    );
    setAddressInput(check.url);
  };

  const openUrlInNewTab = (rawUrl: string, title?: string) => {
    const check = validateSafeHttpsUrl(rawUrl);
    if (!check.ok) {
      setUrlError(check.error);
      return;
    }
    const existing = tabs.find((t) => t.url === check.url);
    if (existing) {
      setActiveTabId(existing.id);
      return;
    }
    const created = makeTab(check.url, title || check.hostname.replace(/^www\./, ''));
    setTabs((prev) => [...prev, created]);
    setActiveTabId(created.id);
  };

  const openBookmark = (bm: BookmarkItem) => {
    openUrlInNewTab(bm.url, bm.label);
  };

  const handleToggleBookmarkCurrent = () => {
    const alreadyDefault = DEFAULT_BOOKMARKS.some((b) => b.url === activeTab.url);
    if (alreadyDefault) {
      setNotice({ type: 'ok', text: `${activeTab.title} is already pinned in Quick Apps.` });
      return;
    }
    const existing = customBookmarks.find((b) => b.url === activeTab.url);
    if (existing) {
      setCustomBookmarks((prev) => prev.filter((b) => b.id !== existing.id));
      setNotice({ type: 'ok', text: `Removed ${existing.label} from Saved Bookmarks.` });
    } else {
      const next: BookmarkItem = {
        id: `saved-${Date.now()}`,
        label: activeTab.title.slice(0, 40),
        url: activeTab.url,
        group: 'Saved',
      };
      setCustomBookmarks((prev) => [next, ...prev]);
      setBookmarkFilter('Saved');
      setNotice({ type: 'ok', text: `Saved ${next.label} to browser bookmarks.` });
    }
  };

  const handleCloseTab = (id: string) => {
    if (tabs.length <= 1) return;
    const next = tabs.filter((t) => t.id !== id);
    setTabs(next);
    if (activeTabId === id) {
      setActiveTabId(next[next.length - 1].id);
    }
  };

  const handleGoBack = () => {
    if (activeTab.historyIndex <= 0) return;
    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== activeTab.id) return t;
        const idx = t.historyIndex - 1;
        return { ...t, historyIndex: idx, url: t.history[idx], reloadKey: t.reloadKey + 1 };
      }),
    );
  };

  const handleGoForward = () => {
    if (activeTab.historyIndex >= activeTab.history.length - 1) return;
    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== activeTab.id) return t;
        const idx = t.historyIndex + 1;
        return { ...t, historyIndex: idx, url: t.history[idx], reloadKey: t.reloadKey + 1 };
      }),
    );
  };

  const handleReload = () => {
    setTabs((prev) =>
      prev.map((t) => (t.id === activeTab.id ? { ...t, reloadKey: t.reloadKey + 1 } : t)),
    );
    void loadReaderPreview(activeTab.url, false);
  };

  const setActiveMode = (mode: BrowserMode) => {
    setTabs((prev) => prev.map((t) => (t.id === activeTab.id ? { ...t, mode } : t)));
    if (mode === 'reader' && !previews[activeTab.url]) {
      void loadReaderPreview(activeTab.url, false);
    }
  };

  const handleClearProxyCookies = async () => {
    try {
      const headers = await buildOptionalAuthHeaders(getIdToken);
      await ownerFetch('/api/browser/proxy-session/cookies', {
        method: 'DELETE',
        headers,
      });
      setProxySummary({ totalCookies: 0, activeDomains: [] });
      setNotice({ type: 'ok', text: 'Cleared stored in-app proxy session cookies.' });
      handleReload();
    } catch {
      setNotice({ type: 'err', text: 'Unable to clear proxy cookies.' });
    }
  };

  const handleScanLiveDom = () => {
    if (activeTab.mode !== 'proxy') {
      setNotice({ type: 'err', text: 'Switch the tab to "In-App Proxy" mode to scan live authenticated page fields.' });
      return;
    }
    primaryIframeRef.current?.contentWindow?.postMessage({ type: 'JARVIS_SCAN_PAGE' }, window.location.origin);
    setNotice({ type: 'ok', text: 'Requested live DOM scan from the active proxied app…' });
  };

  const handleAutoFillLiveDom = (fields: Array<{ label: string; selector: string; value: string }>) => {
    if (activeTab.mode !== 'proxy') {
      setNotice({ type: 'err', text: 'Switch the tab to "In-App Proxy" mode to auto-fill directly into the active app.' });
      return;
    }
    if (!fields || fields.length === 0) {
      setNotice({ type: 'err', text: 'Generate form values first or ensure live fields are detected.' });
      return;
    }
    setFillingLive(true);
    primaryIframeRef.current?.contentWindow?.postMessage(
      { type: 'JARVIS_FILL_FIELDS', fields },
      window.location.origin,
    );
  };

  const handleSaveToKnowledgeBase = async () => {
    setSavingKb(true);
    setNotice(null);
    try {
      const headers = await buildOptionalAuthHeaders(getIdToken, {
        'Content-Type': 'application/json',
      });
      const res = await ownerFetch('/api/knowledge-bases', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          url: activeTab.url,
          title: previews[activeTab.url]?.title || activeTab.title,
          category: 'Browser Research',
          syncNow: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Failed (${res.status})`);
      setNotice({
        type: 'ok',
        text: `Saved & indexed "${data.knowledgeBase?.title || activeTab.title}" in Knowledge Bases.`,
      });
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save to Knowledge Base' });
    } finally {
      setSavingKb(false);
    }
  };

  const handleAnalyzeWithSubagents = async () => {
    if (copilotTask === 'custom' && customCopilotPrompt.trim().length < 3) {
      setCopilotError('Enter a custom instruction (at least 3 characters).');
      return;
    }
    setCopilotOpen(true);
    setCopilotTab('analysis');
    setCopilotBusy(true);
    setCopilotError(null);
    try {
      const headers = await buildOptionalAuthHeaders(getIdToken, {
        'Content-Type': 'application/json',
      });
      const res = await ownerFetch('/api/browser/analyze-with-subagents', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          url: activeTab.url,
          task: copilotTask,
          customPrompt: copilotTask === 'custom' ? customCopilotPrompt.trim() : undefined,
          priority: copilotPriority,
          mode: copilotMode,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.run) {
        throw new Error(data.error || `Subagent analysis failed (HTTP ${res.status})`);
      }
      if (data.preview) {
        setPreviews((prev) => ({ ...prev, [activeTab.url]: data.preview as PagePreview }));
      }
      setAnalyses((prev) => ({
        ...prev,
        [activeTab.url]: {
          url: activeTab.url,
          task: copilotTask,
          model: String(data.run.synthesis?.model || 'LongCat + NVIDIA NIM'),
          totalLatencyMs: Number(data.run.totalLatencyMs || 0),
          content: String(data.run.synthesis?.content || ''),
        },
      }));
    } catch (err: unknown) {
      setCopilotError(err instanceof Error ? err.message : 'Subagent page analysis failed');
    } finally {
      setCopilotBusy(false);
    }
  };

  const handleRunFormAutomation = async () => {
    setCopilotOpen(true);
    setCopilotTab('automation');
    setAutoBusy(true);
    setCopilotError(null);
    try {
      const headers = await buildOptionalAuthHeaders(getIdToken, {
        'Content-Type': 'application/json',
      });
      const domFieldsContext =
        liveDomSnapshot && liveDomSnapshot.forms.length > 0
          ? `\nLive DOM forms detected on ${liveDomSnapshot.url}: ${JSON.stringify(liveDomSnapshot.forms).slice(0, 1800)}`
          : '';
      const res = await ownerFetch('/api/browser/automate-form', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          url: activeTab.url,
          profile: autoProfile,
          goal: `${autoGoal.trim()}${domFieldsContext}`.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.automation) {
        throw new Error(data.error || `Form automation planner failed (HTTP ${res.status})`);
      }
      if (data.preview) {
        setPreviews((prev) => ({ ...prev, [activeTab.url]: data.preview as PagePreview }));
      }
      setAutomations((prev) => ({
        ...prev,
        [activeTab.url]: {
          plan: data.automation as FormAutomationPlan,
          model: String(data.model || 'Tri-Model Subagents'),
          totalLatencyMs: Number(data.totalLatencyMs || 0),
        },
      }));
    } catch (err: unknown) {
      setCopilotError(err instanceof Error ? err.message : 'Form automation planner failed');
    } finally {
      setAutoBusy(false);
    }
  };

  const handleCopyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // clipboard blocked
    }
  };

  const handleSecondaryNavigate = (rawUrl: string) => {
    const check = validateSafeHttpsUrl(rawUrl);
    if (!check.ok) {
      setUrlError(check.error);
      return;
    }
    setUrlError(null);
    setSecondaryUrl(check.url);
    setSecondaryInput(check.url);
    setSecondaryReloadKey((k) => k + 1);
  };

  const activePreview = previews[activeTab.url];
  const secondaryPreview = previews[secondaryUrl];
  const activeAnalysis = analyses[activeTab.url];
  const activeAutomation = automations[activeTab.url];
  const isCustomSaved = customBookmarks.some((b) => b.url === activeTab.url);

  const visibleBookmarks =
    bookmarkFilter === 'All'
      ? allBookmarks
      : allBookmarks.filter((b) => b.group === bookmarkFilter);

  const q = readerSearch.trim().toLowerCase();
  const filteredParagraphs = activePreview
    ? q
      ? activePreview.paragraphs.filter((p) => p.toLowerCase().includes(q))
      : activePreview.paragraphs
    : [];
  const filteredLinks = activePreview
    ? q
      ? activePreview.links.filter((l) => l.text.toLowerCase().includes(q) || l.href.toLowerCase().includes(q))
      : activePreview.links
    : [];

  return (
    <div
      className="flex flex-col flex-1 h-full min-h-0 overflow-hidden"
      style={{ background: 'var(--color-bg)', color: 'var(--color-text)' }}
    >
      {/* Top Browser Chrome */}
      <div
        className="shrink-0 border-b px-4 pt-3 pb-2.5 space-y-2"
        style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-secondary)' }}
      >
        {/* Tab Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <div className="flex items-center gap-1.5 mr-2 shrink-0">
            <Globe className="w-4 h-4" style={{ color: 'var(--color-accent)' }} />
            <span className="text-xs font-semibold whitespace-nowrap" style={{ color: 'var(--color-text)' }}>
              Jarvis Browser
            </span>
          </div>
          {tabs.map((tab) => {
            const isActive = tab.id === activeTab.id;
            return (
              <div
                key={tab.id}
                onClick={() => setActiveTabId(tab.id)}
                className="flex items-center gap-2 px-3 py-1.5 rounded-t-lg text-xs cursor-pointer shrink-0 border-b-2 transition-colors"
                style={{
                  borderColor: isActive ? 'var(--color-accent)' : 'transparent',
                  background: isActive ? 'var(--color-bg)' : 'transparent',
                  color: isActive ? 'var(--color-text)' : 'var(--color-text-secondary)',
                  fontWeight: isActive ? 500 : 400,
                }}
              >
                <span className="max-w-[160px] truncate">{tab.title}</span>
                {tabs.length > 1 && (
                  <button
                    type="button"
                    aria-label="Close tab"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCloseTab(tab.id);
                    }}
                    className="p-0.5 rounded cursor-pointer"
                    style={{ color: 'var(--color-text-secondary)' }}
                  >
                    <X size={11} />
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            onClick={() => openUrlInNewTab('https://app.viraldashboard.io/', 'ViralDashboard App')}
            className="p-1.5 rounded-lg cursor-pointer shrink-0"
            style={{ color: 'var(--color-text-secondary)' }}
            title="New Browser Tab (ViralDashboard)"
          >
            <Plus size={14} />
          </button>
          <button
            type="button"
            onClick={() => {
              const defaults = buildDefaultTabs();
              setTabs(defaults);
              setActiveTabId(defaults[0].id);
            }}
            className="ml-auto px-2 py-1 rounded text-[11px] cursor-pointer whitespace-nowrap shrink-0"
            style={{ color: 'var(--color-text-tertiary)' }}
            title="Reset default app tabs (AnyChat, ViralDashboard, Manus, ClassIn)"
          >
            Reset Tabs
          </button>
        </div>

        {/* Navigation + Address Bar */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={activeTab.historyIndex <= 0}
              onClick={handleGoBack}
              className="p-1.5 rounded-lg border cursor-pointer disabled:opacity-40"
              style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
              title="Back"
            >
              <ArrowLeft size={14} />
            </button>
            <button
              type="button"
              disabled={activeTab.historyIndex >= activeTab.history.length - 1}
              onClick={handleGoForward}
              className="p-1.5 rounded-lg border cursor-pointer disabled:opacity-40"
              style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
              title="Forward"
            >
              <ArrowRight size={14} />
            </button>
            <button
              type="button"
              onClick={handleReload}
              className="p-1.5 rounded-lg border cursor-pointer"
              style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
              title="Reload"
            >
              <RotateCw size={14} />
            </button>
          </div>

          <form
            className="flex-1 min-w-[220px] flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              navigateActiveTab(addressInput);
            }}
          >
            <div
              className="flex-1 flex items-center gap-2 px-3 py-1.5 rounded-lg border"
              style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg)' }}
            >
              <ShieldCheck size={14} className="shrink-0" style={{ color: '#16a34a' }} />
              <input
                type="text"
                value={addressInput}
                onChange={(e) => setAddressInput(e.target.value)}
                placeholder="https://manus.im/ or https://app.anychat.one/"
                className="flex-1 bg-transparent text-xs font-mono outline-none"
                style={{ color: 'var(--color-text)' }}
              />
              <button
                type="button"
                onClick={handleToggleBookmarkCurrent}
                title={isCustomSaved ? 'Remove Bookmark' : 'Bookmark Page'}
                className="p-0.5 rounded cursor-pointer"
                style={{ color: isCustomSaved ? 'var(--color-accent)' : 'var(--color-text-secondary)' }}
              >
                <BookmarkPlus size={13} />
              </button>
            </div>
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
              style={{ background: 'var(--color-accent)', color: '#ffffff' }}
            >
              Go
            </button>
          </form>

          {/* View Mode & Subagent Copilot Controls */}
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveMode('proxy')}
              className="px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              style={
                activeTab.mode === 'proxy'
                  ? { background: 'var(--color-accent)', color: '#ffffff' }
                  : { border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)' }
              }
              title="Interactive In-App Login Proxy (works for AnyChat.one, ViralDashboard, Manus.im, ClassIn)"
            >
              <ShieldCheck size={13} /> In-App Proxy
            </button>
            <button
              type="button"
              onClick={() => setActiveMode('embed')}
              className="px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              style={
                activeTab.mode === 'embed'
                  ? { background: 'var(--color-accent)', color: '#ffffff' }
                  : { border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)' }
              }
              title="Direct Iframe Embed"
            >
              <Monitor size={13} /> Direct
            </button>
            <button
              type="button"
              onClick={() => setActiveMode('reader')}
              className="px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              style={
                activeTab.mode === 'reader'
                  ? { background: 'var(--color-accent)', color: '#ffffff' }
                  : { border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)' }
              }
              title="Server-Side Reader Mode & Form Inspector"
            >
              <BookOpen size={13} /> Reader
            </button>
            <button
              type="button"
              disabled={savingKb}
              onClick={() => void handleSaveToKnowledgeBase()}
              className="px-2.5 py-1.5 rounded-lg text-xs border flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
              title="Save and index this website into Knowledge Bases"
            >
              {savingKb ? <Loader2 size={12} className="animate-spin" /> : <Database size={12} />}
              Index KB
            </button>
            <button
              type="button"
              onClick={() => setCopilotOpen((o) => !o)}
              className="px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              style={
                copilotOpen
                  ? { background: 'var(--color-accent)', color: '#ffffff' }
                  : { border: '1px solid var(--color-border)', color: 'var(--color-text)' }
              }
              title="AI Form Filler, Browser Automation & Tri-Model Subagents"
            >
              <Cpu size={13} /> AI Copilot
            </button>
            <button
              type="button"
              onClick={() => setSplitView((s) => !s)}
              className="px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              style={
                splitView
                  ? { background: 'var(--color-accent)', color: '#ffffff' }
                  : { border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)' }
              }
              title="Toggle Split-Screen Workspace"
            >
              <Columns2 size={13} /> Split
            </button>
            <a
              href={activeTab.url}
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-1.5 rounded-lg text-xs border flex items-center gap-1 whitespace-nowrap shrink-0"
              style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
              title="Open in Full Browser Tab (recommended for OAuth/SSO logins like Manus.im)"
            >
              <ExternalLink size={13} /> Pop Out
            </a>
          </div>
        </div>

        {/* All-in-One App Launcher & Quick Bookmarks Strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <div
            className="flex items-center gap-0.5 p-0.5 rounded-md border shrink-0 mr-1"
            style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg)' }}
          >
            {(['App Logins', 'Docs & APIs', 'Saved', 'All'] as const).map((grp) => (
              <button
                key={grp}
                type="button"
                onClick={() => setBookmarkFilter(grp)}
                className="px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap"
                style={{
                  background: bookmarkFilter === grp ? 'var(--color-accent)' : 'transparent',
                  color: bookmarkFilter === grp ? '#ffffff' : 'var(--color-text-secondary)',
                }}
              >
                {grp}
              </button>
            ))}
          </div>

          {visibleBookmarks.map((bm) => {
            const active = activeTab.url === bm.url;
            return (
              <div key={bm.id} className="inline-flex items-center shrink-0">
                <button
                  type="button"
                  onClick={() => openBookmark(bm)}
                  className="px-2.5 py-1 rounded-md text-[11px] border cursor-pointer transition-colors whitespace-nowrap"
                  style={{
                    borderColor: active ? 'var(--color-accent)' : 'var(--color-border)',
                    background: active ? 'var(--color-accent-subtle)' : 'transparent',
                    color: active ? 'var(--color-text)' : 'var(--color-text-secondary)',
                  }}
                >
                  {bm.label}
                </button>
                {bm.group === 'Saved' && (
                  <button
                    type="button"
                    onClick={() => setCustomBookmarks((prev) => prev.filter((x) => x.id !== bm.id))}
                    className="ml-0.5 p-1 rounded cursor-pointer"
                    style={{ color: 'var(--color-text-tertiary)' }}
                    title="Delete saved bookmark"
                  >
                    <Trash2 size={10} />
                  </button>
                )}
              </div>
            );
          })}

          <select
            aria-label="Open Company Portal"
            defaultValue=""
            onChange={(e) => {
              const found = allBookmarks.find((b) => b.id === e.target.value);
              if (found) openBookmark(found);
              e.target.value = '';
            }}
            className="px-2 py-1 rounded-md text-[11px] border shrink-0 ml-auto"
            style={{
              borderColor: 'var(--color-border)',
              background: 'var(--color-bg)',
              color: 'var(--color-text)',
            }}
          >
            <option value="">Company Portals (9)…</option>
            {DEFAULT_BOOKMARKS.filter((b) => b.group === 'Company Portals').map((bm) => (
              <option key={bm.id} value={bm.id}>
                {bm.label}
              </option>
            ))}
          </select>
        </div>

        {urlError && (
          <div className="text-xs flex items-center gap-1.5" style={{ color: '#dc2626' }}>
            <AlertTriangle size={13} /> {urlError}
          </div>
        )}
        {notice && (
          <div
            className="text-xs flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md"
            style={{
              background: notice.type === 'ok' ? 'rgba(22, 163, 74, 0.1)' : 'rgba(220, 38, 38, 0.1)',
              color: notice.type === 'ok' ? '#16a34a' : '#dc2626',
            }}
          >
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} className="cursor-pointer">
              <X size={12} />
            </button>
          </div>
        )}
      </div>

      {/* Browser Viewport + Optional Subagent Copilot Sidebar */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <div className={`flex-1 min-h-0 grid ${splitView ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'}`}>
          {/* Primary Pane */}
          <div className="flex flex-col min-h-0 h-full relative" style={{ background: 'var(--color-bg)' }}>
            {activeTab.mode === 'proxy' || activeTab.mode === 'embed' ? (
              <>
                <div
                  className="px-3 py-1.5 text-[11px] border-b flex flex-wrap items-center justify-between gap-2"
                  style={{
                    borderColor: 'var(--color-border)',
                    background: 'var(--color-bg-secondary)',
                    color: 'var(--color-text-secondary)',
                  }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="truncate">
                      {activeTab.mode === 'proxy' ? 'In-App Proxy Active:' : 'Direct View:'}{' '}
                      <span className="font-mono" style={{ color: 'var(--color-text)' }}>
                        {activeTab.url}
                      </span>
                    </span>
                    {activeTab.mode === 'proxy' && proxySummary && (
                      <span className="font-mono tabular-nums whitespace-nowrap" style={{ color: '#16a34a' }}>
                        · {proxySummary.totalCookies} cookie(s)
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 whitespace-nowrap">
                    {activeTab.mode === 'proxy' && (
                      <>
                        <button
                          type="button"
                          onClick={handleScanLiveDom}
                          className="underline cursor-pointer font-medium"
                          style={{ color: 'var(--color-accent)' }}
                        >
                          Scan Live DOM
                        </button>
                        {proxySummary && proxySummary.totalCookies > 0 && (
                          <button
                            type="button"
                            onClick={() => void handleClearProxyCookies()}
                            className="underline cursor-pointer"
                            style={{ color: 'var(--color-text-secondary)' }}
                          >
                            Clear Cookies
                          </button>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveMode('reader')}
                      className="underline cursor-pointer font-medium"
                      style={{ color: 'var(--color-accent)' }}
                    >
                      Reader Mode
                    </button>
                    <a
                      href={activeTab.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline font-medium"
                      style={{ color: 'var(--color-accent)' }}
                    >
                      Pop Out
                    </a>
                  </div>
                </div>
                {activeTab.mode === 'proxy' && !proxyReady ? (
                  <div className="flex-1 flex items-center justify-center p-6 text-xs gap-2" style={{ color: 'var(--color-text-secondary)' }}>
                    <Loader2 size={15} className="animate-spin" style={{ color: 'var(--color-accent)' }} />
                    Initializing authenticated In-App Login Proxy session...
                  </div>
                ) : (
                  <iframe
                    ref={primaryIframeRef}
                    key={`${activeTab.id}-${activeTab.mode}-${activeTab.reloadKey}-${proxyTicket || 'cookie'}`}
                    src={
                      activeTab.mode === 'proxy'
                        ? toBrowserProxySrc(activeTab.url, proxyTicket)
                        : activeTab.url
                    }
                    title={activeTab.title}
                    allow="camera; microphone; display-capture; autoplay; clipboard-read; clipboard-write; speaker-selection; fullscreen"
                    sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
                    referrerPolicy="no-referrer"
                    className="w-full flex-1 border-0 bg-white"
                  />
                )}
              </>
            ) : (
              <div className="flex-1 overflow-y-auto p-6 space-y-4">
                {previewLoading && (
                  <div className="flex items-center gap-2 text-sm" style={{ color: 'var(--color-text-secondary)' }}>
                    <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--color-accent)' }} />
                    Loading server-side Reader view...
                  </div>
                )}
                {previewError && (
                  <div
                    className="p-3 rounded-lg text-xs max-w-3xl"
                    style={{
                      border: '1px solid rgba(217, 119, 6, 0.35)',
                      background: 'rgba(217, 119, 6, 0.08)',
                      color: '#d97706',
                    }}
                  >
                    {previewError}
                  </div>
                )}
                {activePreview && (
                  <div className="max-w-3xl space-y-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <h2 className="text-xl font-semibold" style={{ color: 'var(--color-text)' }}>
                          {activePreview.title}
                        </h2>
                        <div className="text-xs font-mono tabular-nums" style={{ color: 'var(--color-text-secondary)' }}>
                          HTTP {activePreview.httpStatus} · {activePreview.wordCount || 0} words · ~{activePreview.readingTimeMin || 1} min · {activePreview.finalUrl}
                        </div>
                        {activePreview.description && (
                          <p className="text-sm pt-1" style={{ color: 'var(--color-text-secondary)' }}>
                            {activePreview.description}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <a
                          href={activePreview.finalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                          style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                        >
                          <ExternalLink size={12} /> Open Live Login / Site
                        </a>
                      </div>
                    </div>

                    {!activePreview.embeddable && activePreview.frameRestrictionReason && (
                      <div
                        className="p-3 rounded-lg text-xs flex flex-wrap items-center justify-between gap-2"
                        style={{
                          border: '1px solid rgba(217, 119, 6, 0.35)',
                          background: 'rgba(217, 119, 6, 0.08)',
                          color: 'var(--color-text)',
                        }}
                      >
                        <span>
                          Auto-switched to Reader Mode ({activePreview.frameRestrictionReason}). Use &ldquo;Open Live Login / Site&rdquo; for OAuth/cookies or use AI Copilot on the right to automate forms.
                        </span>
                      </div>
                    )}

                    {/* Search Filter in Reader Mode */}
                    <div
                      className="flex items-center gap-2 px-3 py-1.5 rounded-lg border max-w-md"
                      style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-secondary)' }}
                    >
                      <Search size={13} style={{ color: 'var(--color-text-secondary)' }} />
                      <input
                        type="text"
                        value={readerSearch}
                        onChange={(e) => setReaderSearch(e.target.value)}
                        placeholder="Filter extracted text, links, or endpoints..."
                        className="flex-1 bg-transparent text-xs outline-none"
                        style={{ color: 'var(--color-text)' }}
                      />
                    </div>

                    {/* Detected Forms (for AI Form Filler) */}
                    {activePreview.detectedForms && activePreview.detectedForms.length > 0 && (
                      <div
                        className="p-4 rounded-lg space-y-2.5"
                        style={{ border: '1px solid var(--color-border)', background: 'var(--color-bg-secondary)' }}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                            Detected Interactive Forms ({activePreview.detectedForms.length})
                          </h3>
                          <button
                            type="button"
                            onClick={() => void handleRunFormAutomation()}
                            disabled={autoBusy}
                            className="px-2.5 py-1 rounded text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                          >
                            <Zap size={11} /> AI Auto-Plan Form Values
                          </button>
                        </div>
                        {activePreview.detectedForms.map((frm, idx) => (
                          <div key={idx} className="text-xs space-y-1 pt-1 border-t" style={{ borderColor: 'var(--color-border)' }}>
                            <div className="font-mono text-[11px]" style={{ color: 'var(--color-text-secondary)' }}>
                              {frm.method} {frm.action} ({frm.fields.length} field{frm.fields.length === 1 ? '' : 's'})
                            </div>
                            <div className="flex flex-wrap gap-2 text-[11px]" style={{ color: 'var(--color-text)' }}>
                              {frm.fields.map((fld, fIdx) => (
                                <span key={fIdx} className="font-mono">
                                  {fld.label} ({fld.type}){fIdx < frm.fields.length - 1 ? ' · ' : ''}
                                </span>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Detected API / Webhook Paths */}
                    {activePreview.detectedEndpoints && activePreview.detectedEndpoints.length > 0 && (
                      <div
                        className="p-3.5 rounded-lg space-y-1.5"
                        style={{ border: '1px solid var(--color-border)', background: 'var(--color-bg-secondary)' }}
                      >
                        <h3 className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                          Detected API / Webhook Endpoints
                        </h3>
                        <div className="flex flex-wrap gap-2">
                          {activePreview.detectedEndpoints.map((ep) => (
                            <button
                              key={ep}
                              type="button"
                              onClick={() => void handleCopyText(`ep-${ep}`, ep)}
                              className="px-2 py-0.5 rounded border text-[11px] font-mono cursor-pointer"
                              style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)', background: 'var(--color-bg)' }}
                              title="Click to copy endpoint path"
                            >
                              {copiedId === `ep-${ep}` ? 'Copied' : ep}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {activePreview.headings.length > 0 && (
                      <div className="space-y-1.5">
                        <h3 className="text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                          Page Sections
                        </h3>
                        <p className="text-xs leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
                          {activePreview.headings.join(' · ')}
                        </p>
                      </div>
                    )}

                    {filteredParagraphs.length > 0 && (
                      <div className="space-y-2.5">
                        {filteredParagraphs.map((p, i) => (
                          <p key={i} className="text-sm leading-relaxed" style={{ color: 'var(--color-text)' }}>
                            {p}
                          </p>
                        ))}
                      </div>
                    )}

                    {filteredLinks.length > 0 && (
                      <div className="space-y-2 pt-3 border-t" style={{ borderColor: 'var(--color-border)' }}>
                        <h3 className="text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                          Quick Links on Page ({filteredLinks.length})
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {filteredLinks.map((lk) => (
                            <div
                              key={lk.href}
                              className="flex items-center gap-1 rounded border px-2 py-1"
                              style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-secondary)' }}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  navigateActiveTab(lk.href, lk.text);
                                  void loadReaderPreview(lk.href, false);
                                }}
                                className="flex-1 text-left text-xs truncate cursor-pointer"
                                style={{ color: 'var(--color-text)' }}
                                title={lk.href}
                              >
                                {lk.text}
                              </button>
                              <button
                                type="button"
                                onClick={() => openUrlInNewTab(lk.href, lk.text)}
                                className="p-1 rounded cursor-pointer shrink-0"
                                style={{ color: 'var(--color-text-secondary)' }}
                                title="Open in new tab"
                              >
                                <Plus size={11} />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Independent Split-Screen Secondary Pane */}
          {splitView && (
            <div className="flex flex-col min-h-0 h-full border-l" style={{ borderColor: 'var(--color-border)' }}>
              <div
                className="px-3 py-1.5 border-b flex flex-wrap items-center gap-2"
                style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-secondary)' }}
              >
                <form
                  className="flex-1 min-w-[160px] flex items-center gap-1.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSecondaryNavigate(secondaryInput);
                  }}
                >
                  <input
                    type="text"
                    value={secondaryInput}
                    onChange={(e) => setSecondaryInput(e.target.value)}
                    placeholder="https://app.anychat.one/"
                    className="flex-1 px-2 py-1 rounded border text-xs font-mono outline-none"
                    style={{
                      borderColor: 'var(--color-border)',
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                    }}
                  />
                  <button
                    type="submit"
                    className="px-2 py-1 rounded text-[11px] font-medium cursor-pointer"
                    style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                  >
                    Go
                  </button>
                </form>

                <select
                  aria-label="Split screen quick app"
                  value={allBookmarks.some((b) => b.url === secondaryUrl) ? secondaryUrl : ''}
                  onChange={(e) => {
                    if (e.target.value) handleSecondaryNavigate(e.target.value);
                  }}
                  className="px-2 py-1 rounded border text-[11px] max-w-[140px]"
                  style={{
                    borderColor: 'var(--color-border)',
                    background: 'var(--color-bg)',
                    color: 'var(--color-text)',
                  }}
                >
                  <option value="">Switch App…</option>
                  {allBookmarks.map((bm) => (
                    <option key={bm.id} value={bm.url}>
                      {bm.label}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() =>
                    setSecondaryMode((m) => (m === 'proxy' ? 'embed' : m === 'embed' ? 'reader' : 'proxy'))
                  }
                  className="px-2 py-1 rounded border text-[11px] cursor-pointer whitespace-nowrap"
                  style={{
                    borderColor: 'var(--color-border)',
                    color: 'var(--color-text)',
                    background: secondaryMode === 'proxy' ? 'var(--color-accent-subtle)' : 'var(--color-bg)',
                  }}
                  title="Cycle In-App Proxy -> Direct -> Reader"
                >
                  {secondaryMode === 'proxy' ? 'Proxy' : secondaryMode === 'embed' ? 'Direct' : 'Reader'}
                </button>
                <a
                  href={secondaryUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-1 rounded border"
                  style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                  title="Pop out split pane"
                >
                  <ExternalLink size={11} />
                </a>
              </div>

              {secondaryMode === 'proxy' || secondaryMode === 'embed' ? (
                secondaryMode === 'proxy' && !proxyReady ? (
                  <div className="flex-1 flex items-center justify-center p-4 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                    Initializing split-screen login proxy...
                  </div>
                ) : (
                  <iframe
                    key={`${secondaryUrl}-${secondaryMode}-${secondaryReloadKey}-${proxyTicket || 'cookie'}`}
                    src={
                      secondaryMode === 'proxy'
                        ? toBrowserProxySrc(secondaryUrl, proxyTicket)
                        : secondaryUrl
                    }
                    title="Jarvis Split App Browser"
                    allow="camera; microphone; display-capture; autoplay; clipboard-read; clipboard-write; speaker-selection; fullscreen"
                    sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
                    referrerPolicy="no-referrer"
                    className="w-full flex-1 border-0 bg-white"
                  />
                )
              ) : (
                <div className="flex-1 overflow-y-auto p-5 space-y-3">
                  {secondaryPreview ? (
                    <>
                      <h3 className="text-base font-semibold" style={{ color: 'var(--color-text)' }}>
                        {secondaryPreview.title}
                      </h3>
                      <p className="text-xs font-mono" style={{ color: 'var(--color-text-secondary)' }}>
                        HTTP {secondaryPreview.httpStatus} · {secondaryPreview.finalUrl}
                      </p>
                      {secondaryPreview.paragraphs.slice(0, 14).map((p, i) => (
                        <p key={i} className="text-xs leading-relaxed" style={{ color: 'var(--color-text)' }}>
                          {p}
                        </p>
                      ))}
                    </>
                  ) : (
                    <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                      Loading split pane Reader preview...
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* AI Copilot: Form Filler, Automation & Tri-Model Subagents */}
        {copilotOpen && (
          <aside
            className="w-full max-w-[400px] shrink-0 border-l flex flex-col min-h-0"
            style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-secondary)' }}
          >
            <div
              className="px-4 py-3 border-b flex items-center justify-between gap-2"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <div className="min-w-0">
                <h2 className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                  Main AI Browser Copilot (LongCat + NIM + Gemini)
                </h2>
                <p className="text-[11px] truncate" style={{ color: 'var(--color-text-secondary)' }}>
                  {activeTab.url}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCopilotOpen(false)}
                className="p-1 rounded cursor-pointer"
                style={{ color: 'var(--color-text-secondary)' }}
                aria-label="Close Copilot"
              >
                <X size={14} />
              </button>
            </div>

            {/* Copilot Mode Tabs */}
            <div className="px-4 pt-2.5 flex items-center gap-1 border-b pb-2.5" style={{ borderColor: 'var(--color-border)' }}>
              <button
                type="button"
                onClick={() => setCopilotTab('automation')}
                className="flex-1 px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap"
                style={{
                  background: copilotTab === 'automation' ? 'var(--color-accent)' : 'var(--color-bg)',
                  color: copilotTab === 'automation' ? '#ffffff' : 'var(--color-text-secondary)',
                  border: '1px solid var(--color-border)',
                }}
              >
                Form Filler &amp; Automation
              </button>
              <button
                type="button"
                onClick={() => setCopilotTab('analysis')}
                className="flex-1 px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap"
                style={{
                  background: copilotTab === 'analysis' ? 'var(--color-accent)' : 'var(--color-bg)',
                  color: copilotTab === 'analysis' ? '#ffffff' : 'var(--color-text-secondary)',
                  border: '1px solid var(--color-border)',
                }}
              >
                Page Subagents
              </button>
            </div>

            {copilotTab === 'automation' ? (
              <>
                <div className="p-4 space-y-3 border-b" style={{ borderColor: 'var(--color-border)' }}>
                  <label className="flex flex-col gap-1 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                    <span>Autofill business profile</span>
                    <select
                      value={autoProfile}
                      onChange={(e) => setAutoProfile(e.target.value)}
                      className="rounded-md px-2.5 py-2 text-xs outline-none"
                      style={{
                        background: 'var(--color-bg)',
                        color: 'var(--color-text)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      <option value="ZA_PROAGRI">ProAgri SA CRM (South Africa · ZAR)</option>
                      <option value="ZW_DRAGONFRUIT">Dragon Fruit Africa (Zimbabwe · USD)</option>
                      <option value="MZ_PORTUGUESE">Dragon Fruit Moçambique (Português · MZN)</option>
                      <option value="MANUS_APP">Manus.im Portal &amp; Webhooks</option>
                      <option value="ANYCHAT_APP">AnyChat.one Omnichannel &amp; Webhooks</option>
                      <option value="VIRALDASHBOARD_APP">ViralDashboard.io Campaigns &amp; Social</option>
                    </select>
                  </label>

                  <label className="flex flex-col gap-1 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                    <span>Form &amp; automation goal</span>
                    <textarea
                      rows={2}
                      value={autoGoal}
                      onChange={(e) => setAutoGoal(e.target.value)}
                      placeholder="e.g. Fill AnyChat webhook setup or ViralDashboard post form..."
                      className="rounded-md px-2.5 py-2 text-xs outline-none"
                      style={{
                        background: 'var(--color-bg)',
                        color: 'var(--color-text)',
                        border: '1px solid var(--color-border)',
                      }}
                    />
                  </label>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleScanLiveDom}
                      className="px-2.5 py-2 rounded-md text-xs font-medium border cursor-pointer whitespace-nowrap"
                      style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)', background: 'var(--color-bg)' }}
                    >
                      Scan Live DOM
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRunFormAutomation()}
                      disabled={autoBusy}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                    >
                      {autoBusy ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
                      {autoBusy ? 'Planning...' : 'AI Plan Form Fill'}
                    </button>
                  </div>

                  {liveDomSnapshot && (
                    <div
                      className="p-2.5 rounded-md text-[11px] space-y-1"
                      style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
                    >
                      <div className="font-semibold flex items-center justify-between gap-2">
                        <span>Live DOM Snapshot ({liveDomSnapshot.forms.length} form(s))</span>
                        <span className="font-mono text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>
                          {liveDomSnapshot.capturedAt}
                        </span>
                      </div>
                      <div className="truncate" style={{ color: 'var(--color-text-secondary)' }}>
                        {liveDomSnapshot.title || liveDomSnapshot.url}
                      </div>
                    </div>
                  )}

                  {copilotError && (
                    <div className="text-xs flex items-start gap-1.5" style={{ color: '#dc2626' }}>
                      <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                      <span>{copilotError}</span>
                    </div>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  {activeAutomation ? (
                    <>
                      <div className="text-[11px] font-mono tabular-nums" style={{ color: 'var(--color-text-secondary)' }}>
                        {activeAutomation.model} · {(activeAutomation.totalLatencyMs / 1000).toFixed(1)}s
                      </div>
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--color-text)' }}>
                        {activeAutomation.plan.summary}
                      </p>

                      {activeAutomation.plan.fieldValues.length > 0 && (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                              Ready Form Fields ({activeAutomation.plan.fieldValues.length})
                            </h3>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={fillingLive}
                                onClick={() => handleAutoFillLiveDom(activeAutomation.plan.fieldValues)}
                                className="inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded font-semibold cursor-pointer whitespace-nowrap"
                                style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                              >
                                <Sparkles size={11} />
                                {fillingLive ? 'Filling...' : 'Auto-Fill Active Page'}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleCopyText(
                                    'all-fields',
                                    JSON.stringify(activeAutomation.plan.fieldValues, null, 2),
                                  )
                                }
                                className="text-[11px] px-2 py-1 rounded border cursor-pointer whitespace-nowrap"
                                style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                              >
                                {copiedId === 'all-fields' ? 'Copied' : 'JSON'}
                              </button>
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            {activeAutomation.plan.fieldValues.map((fv, idx) => (
                              <div
                                key={idx}
                                className="p-2.5 rounded-md border space-y-1"
                                style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg)' }}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] font-semibold truncate" style={{ color: 'var(--color-text)' }}>
                                    {fv.label}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => void handleCopyText(`fv-${idx}`, fv.value)}
                                    className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border cursor-pointer shrink-0"
                                    style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                                  >
                                    {copiedId === `fv-${idx}` ? <Check size={10} /> : <Copy size={10} />}
                                    {copiedId === `fv-${idx}` ? 'Copied' : 'Copy'}
                                  </button>
                                </div>
                                <div className="text-xs font-mono break-all" style={{ color: 'var(--color-accent)' }}>
                                  {fv.value}
                                </div>
                                {(fv.selector || fv.notes) && (
                                  <div className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>
                                    {fv.selector}
                                    {fv.notes ? ` · ${fv.notes}` : ''}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {activeAutomation.plan.steps.length > 0 && (
                        <div className="space-y-1.5">
                          <h3 className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                            Browser Automation Steps
                          </h3>
                          <ol className="space-y-1 text-xs pl-4 list-decimal" style={{ color: 'var(--color-text-secondary)' }}>
                            {activeAutomation.plan.steps.map((st, idx) => (
                              <li key={idx}>{st}</li>
                            ))}
                          </ol>
                        </div>
                      )}

                      {activeAutomation.plan.consoleSnippet && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                              Browser Console Autofill Script
                            </h3>
                            <button
                              type="button"
                              onClick={() => void handleCopyText('console-snip', activeAutomation.plan.consoleSnippet)}
                              className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded border cursor-pointer"
                              style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                            >
                              {copiedId === 'console-snip' ? <Check size={10} /> : <Copy size={10} />}
                              {copiedId === 'console-snip' ? 'Copied' : 'Copy Script'}
                            </button>
                          </div>
                          <pre
                            className="p-2.5 rounded-md text-[11px] font-mono overflow-x-auto max-h-40 m-0"
                            style={{
                              border: '1px solid var(--color-border)',
                              background: 'var(--color-bg)',
                              color: 'var(--color-text)',
                            }}
                          >
                            {activeAutomation.plan.consoleSnippet}
                          </pre>
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
                      Pick a business profile and goal above, then click &ldquo;Generate Form Fill &amp; Automation Plan&rdquo;. The main app AI inspects detected forms on the active page and builds copy-ready field values, ordered automation steps, and a safe DevTools snippet.
                    </p>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="p-4 space-y-3 border-b" style={{ borderColor: 'var(--color-border)' }}>
                  <label className="flex flex-col gap-1 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                    <span>Delegated task</span>
                    <select
                      value={copilotTask}
                      onChange={(e) => setCopilotTask(e.target.value as CopilotTask)}
                      className="rounded-md px-2.5 py-2 text-xs outline-none"
                      style={{
                        background: 'var(--color-bg)',
                        color: 'var(--color-text)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      <option value="summarize">Summarize &amp; Extract Key Facts</option>
                      <option value="anychat_playbook">AnyChat.one + Jarvis Social Playbook</option>
                      <option value="form_autofill">Form &amp; Workflow Field Mapping</option>
                      <option value="social_posts">Draft Localized ZW / MZ / ZA Social Posts</option>
                      <option value="api_audit">Audit API / Webhook Integration Spec</option>
                      <option value="custom">Custom Prompt (Priority Proceed)</option>
                    </select>
                  </label>

                  {copilotTask === 'custom' && (
                    <textarea
                      rows={3}
                      value={customCopilotPrompt}
                      onChange={(e) => setCustomCopilotPrompt(e.target.value)}
                      placeholder="Ask LongCat + NIM + Gemini to extract data, write automation code, or audit this page..."
                      className="w-full rounded-md px-2.5 py-2 text-xs outline-none"
                      style={{
                        background: 'var(--color-bg)',
                        color: 'var(--color-text)',
                        border: '1px solid var(--color-border)',
                      }}
                    />
                  )}

                  <div className="flex items-center gap-2 text-xs">
                    <select
                      aria-label="Priority level"
                      value={copilotPriority}
                      onChange={(e) => setCopilotPriority(e.target.value as 'P0' | 'P1' | 'P2')}
                      className="px-2 py-1.5 rounded border text-xs"
                      style={{ background: 'var(--color-bg)', color: 'var(--color-text)', borderColor: 'var(--color-border)' }}
                    >
                      <option value="P0">P0 Urgent</option>
                      <option value="P1">P1 High</option>
                      <option value="P2">P2 Standard</option>
                    </select>
                    <select
                      aria-label="Orchestration mode"
                      value={copilotMode}
                      onChange={(e) => setCopilotMode(e.target.value as 'chained' | 'parallel')}
                      className="px-2 py-1.5 rounded border text-xs"
                      style={{ background: 'var(--color-bg)', color: 'var(--color-text)', borderColor: 'var(--color-border)' }}
                    >
                      <option value="chained">Chained</option>
                      <option value="parallel">Parallel</option>
                    </select>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleAnalyzeWithSubagents()}
                      disabled={copilotBusy}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                    >
                      {copilotBusy ? <Loader2 size={13} className="animate-spin" /> : <Cpu size={13} />}
                      {copilotBusy ? 'Analyzing...' : 'Analyze Page'}
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/subagents')}
                      className="inline-flex items-center gap-1 px-2.5 py-2 rounded-md text-xs border cursor-pointer whitespace-nowrap"
                      style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                    >
                      Studio <ArrowUpRight size={12} />
                    </button>
                  </div>

                  {copilotError && (
                    <div className="text-xs flex items-start gap-1.5" style={{ color: '#dc2626' }}>
                      <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                      <span>{copilotError}</span>
                    </div>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                  {activeAnalysis ? (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-mono tabular-nums truncate" style={{ color: 'var(--color-text-secondary)' }}>
                          {activeAnalysis.model} · {(activeAnalysis.totalLatencyMs / 1000).toFixed(1)}s
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyText('analysis', activeAnalysis.content)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] border cursor-pointer shrink-0"
                          style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                        >
                          {copiedId === 'analysis' ? <Check size={11} /> : <Copy size={11} />}
                          {copiedId === 'analysis' ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                      <pre
                        className="text-xs whitespace-pre-wrap break-words font-sans leading-relaxed m-0"
                        style={{ color: 'var(--color-text)' }}
                      >
                        {activeAnalysis.content}
                      </pre>
                    </>
                  ) : (
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
                      Click &ldquo;Analyze Page&rdquo; to have LongCat 2.5, NVIDIA NIM, and Gemini inspect the active tab safely on the server and return verified facts, localized ZW/MZ/ZA post drafts, AnyChat playbooks, or webhook integration specs.
                    </p>
                  )}
                </div>
              </>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
