import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router';
import {
  Share2,
  Copy,
  Check,
  RefreshCw,
  Send,
  LogOut,
  Globe,
  CheckCircle2,
  AlertCircle,
  Video,
  Users,
  Heart,
  Eye,
  ExternalLink,
} from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { ownerFetch } from '../lib/ownerSession';
import { buildOptionalAuthHeaders } from '../lib/authHeaders';
import { ConfirmActionModal } from '../components/ConfirmActionModal';

interface MetaStatus {
  appIdConfigured: boolean;
  appSecretConfigured: boolean;
  configured: boolean;
  graphVersion: string;
  redirectUri: string;
  connected: boolean;
  profile: {
    id: string;
    name: string;
    email?: string;
    pictureUrl?: string;
  } | null;
  pages: Array<{ id: string; name: string; category: string }>;
  connectedAt: string | null;
  expiresAt: string | null;
}

interface TikTokStatus {
  clientKeyConfigured: boolean;
  clientSecretConfigured: boolean;
  configured: boolean;
  redirectUri: string;
  connected: boolean;
  profile: {
    open_id?: string;
    display_name?: string;
    avatar_url?: string;
    bio_description?: string;
    follower_count?: number;
    following_count?: number;
    likes_count?: number;
    video_count?: number;
  } | null;
  scope: string | null;
  connectedAt: string | null;
  expiresAt: string | null;
}

interface TikTokVideo {
  id: string;
  title?: string;
  video_description?: string;
  cover_image_url?: string;
  share_url?: string;
  view_count?: number;
  like_count?: number;
  comment_count?: number;
  share_count?: number;
}

export function SocialAuthPage() {
  const navigate = useNavigate();
  const { getIdToken } = useAuth();

  const [meta, setMeta] = useState<MetaStatus | null>(null);
  const [tiktok, setTiktok] = useState<TikTokStatus | null>(null);
  const [tiktokVideos, setTiktokVideos] = useState<TikTokVideo[]>([]);
  const [busy, setBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Meta Graph Explorer state
  const [graphMethod, setGraphMethod] = useState<'GET' | 'POST' | 'DELETE'>('GET');
  const [graphPath, setGraphPath] = useState('/me?fields=id,name,email');
  const [graphBody, setGraphBody] = useState('{\n  "message": "Hello from OpenJarvis!"\n}');
  const [graphResponse, setGraphResponse] = useState('');

  // Meta Credentials & Token Login state
  const [metaTokenInput, setMetaTokenInput] = useState('');
  const [metaAppIdInput, setMetaAppIdInput] = useState('');
  const [metaAppSecretInput, setMetaAppSecretInput] = useState('');

  const handleSaveMetaCredentials = async () => {
    setBusy(true);
    setNotice(null);
    try {
      if (metaAppIdInput.trim()) {
        await authFetch('/api/secrets', {
          method: 'POST',
          body: JSON.stringify({ key: 'META_APP_ID', value: metaAppIdInput.trim() }),
        });
      }
      if (metaAppSecretInput.trim()) {
        await authFetch('/api/secrets', {
          method: 'POST',
          body: JSON.stringify({ key: 'META_APP_SECRET', value: metaAppSecretInput.trim() }),
        });
      }
      if (metaTokenInput.trim()) {
        await authFetch('/api/secrets', {
          method: 'POST',
          body: JSON.stringify({ key: 'ACCESS_TOKEN', value: metaTokenInput.trim() }),
        });
      }
      setNotice({ type: 'ok', text: 'Meta credentials updated successfully.' });
      await loadStatuses();
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update credentials' });
    } finally {
      setBusy(false);
    }
  };

  const handleTokenLoginAndPull = async () => {
    if (!metaTokenInput.trim()) {
      setNotice({ type: 'err', text: 'Enter your Meta Access Token first.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const data = await authFetch('/api/oauth/meta/token-login', {
        method: 'POST',
        body: JSON.stringify({
          accessToken: metaTokenInput.trim(),
          appId: metaAppIdInput.trim() || undefined,
          appSecret: metaAppSecretInput.trim() || undefined,
        }),
      });
      setNotice({ type: 'ok', text: data.message || 'Meta login & asset pull successful!' });
      await loadStatuses();
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Meta token login failed' });
    } finally {
      setBusy(false);
    }
  };

  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    destructive?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);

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
      if (!res.ok) throw new Error(data.error || data.message || `Request failed (${res.status})`);
      return data;
    },
    [getIdToken],
  );

  const loadStatuses = useCallback(async () => {
    try {
      const [m, t] = await Promise.all([
        authFetch('/api/oauth/meta/status'),
        authFetch('/api/oauth/tiktok/status'),
      ]);
      setMeta(m);
      setTiktok(t);
    } catch {
      // ignore initial error
    }
  }, [authFetch]);

  useEffect(() => {
    void loadStatuses();
  }, [loadStatuses]);

  // Listen for OAuth popup completion postMessage
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const origin = event.origin || '';
      const isAllowed =
        origin === window.location.origin ||
        origin.endsWith('.ai.studio') ||
        origin.endsWith('.run.app') ||
        origin.endsWith('jarvis.mcpyourschool.uk') ||
        origin.includes('localhost') ||
        origin.includes('127.0.0.1');
      if (!isAllowed) {
        return;
      }
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        const prov = event.data.provider === 'tiktok' ? 'TikTok' : 'Facebook / Meta';
        setNotice({ type: 'ok', text: `${prov} connected successfully.` });
        void loadStatuses();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        setNotice({ type: 'err', text: String(event.data.message || 'OAuth authentication failed.') });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [loadStatuses]);

  const copyText = (key: string, value: string) => {
    navigator.clipboard.writeText(value).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleConnectMeta = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const data = await authFetch('/api/oauth/meta/url');
      const popup = window.open(data.url, 'meta_oauth_popup', 'width=620,height=740');
      if (!popup) {
        setNotice({ type: 'err', text: 'Popup blocked by your browser. Please allow popups for this site and try again.' });
      }
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Unable to open Facebook Login' });
    } finally {
      setBusy(false);
    }
  };

  const handleConnectTikTok = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const data = await authFetch('/api/oauth/tiktok/url');
      const popup = window.open(data.url, 'tiktok_oauth_popup', 'width=620,height=740');
      if (!popup) {
        setNotice({ type: 'err', text: 'Popup blocked by your browser. Please allow popups for this site and try again.' });
      }
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Unable to open TikTok Login' });
    } finally {
      setBusy(false);
    }
  };

  const executeMetaGraph = async () => {
    setBusy(true);
    setNotice(null);
    try {
      let parsedBody: Record<string, unknown> | undefined;
      if (graphMethod !== 'GET' && graphBody.trim()) {
        parsedBody = JSON.parse(graphBody);
      }
      const data = await authFetch('/api/oauth/meta/graph', {
        method: 'POST',
        body: JSON.stringify({ method: graphMethod, path: graphPath, body: parsedBody }),
      });
      setGraphResponse(JSON.stringify(data, null, 2));
      setNotice({ type: 'ok', text: `Meta Graph API ${graphMethod} ${graphPath} succeeded.` });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Meta Graph API request failed';
      setGraphResponse(JSON.stringify({ error: msg }, null, 2));
      setNotice({ type: 'err', text: msg });
    } finally {
      setBusy(false);
    }
  };

  const handleRunMetaGraph = () => {
    if (graphMethod === 'GET') {
      void executeMetaGraph();
      return;
    }
    setConfirmState({
      open: true,
      title: `Confirm Meta Graph API ${graphMethod}`,
      description: `Send ${graphMethod} ${graphPath} to Meta Graph API v21.0 using your connected Facebook session?`,
      confirmLabel: `Run ${graphMethod}`,
      destructive: graphMethod === 'DELETE',
      onConfirm: executeMetaGraph,
    });
  };

  const handleLoadTikTokVideos = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const data = await authFetch('/api/oauth/tiktok/videos', {
        method: 'POST',
        body: JSON.stringify({ maxCount: 12 }),
      });
      const list = Array.isArray(data?.data?.videos) ? data.data.videos : [];
      setTiktokVideos(list);
      setNotice({ type: 'ok', text: `Loaded ${list.length} TikTok video(s).` });
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load TikTok videos' });
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = (provider: 'meta' | 'tiktok') => {
    const label = provider === 'meta' ? 'Facebook / Meta' : 'TikTok';
    setConfirmState({
      open: true,
      title: `Disconnect ${label}`,
      description: `Remove your active ${label} OAuth session from OpenJarvis? You can reconnect anytime.`,
      confirmLabel: 'Disconnect',
      destructive: true,
      onConfirm: async () => {
        setBusy(true);
        try {
          await authFetch(`/api/oauth/${provider}/disconnect`, { method: 'POST', body: '{}' });
          if (provider === 'tiktok') setTiktokVideos([]);
          setNotice({ type: 'ok', text: `${label} disconnected.` });
          await loadStatuses();
        } catch (err: unknown) {
          setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Disconnect failed' });
        } finally {
          setBusy(false);
        }
      },
    });
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 py-6 max-w-6xl mx-auto w-full space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Share2 className="w-6 h-6 text-blue-400" />
            <h1 className="text-2xl font-semibold" style={{ color: 'var(--color-text-primary)' }}>
              Facebook Meta Graph API &amp; TikTok OAuth
            </h1>
          </div>
          <p className="text-sm mt-1" style={{ color: 'var(--color-text-secondary)' }}>
            Authenticate with Facebook (Meta Graph API v21.0 + Pages) and TikTok (Login Kit v2 PKCE) using server-side credentials.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate(`/browser?url=${encodeURIComponent('https://developers.facebook.com/apps/')}`)}
            className="px-3 py-2 rounded-lg text-xs border flex items-center gap-1.5 cursor-pointer"
            style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-primary)', background: 'var(--color-bg-secondary)' }}
          >
            <Globe size={14} /> Meta Developers
          </button>
          <button
            type="button"
            onClick={() => navigate(`/browser?url=${encodeURIComponent('https://developers.tiktok.com/apps/')}`)}
            className="px-3 py-2 rounded-lg text-xs border flex items-center gap-1.5 cursor-pointer"
            style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-primary)', background: 'var(--color-bg-secondary)' }}
          >
            <Globe size={14} /> TikTok Developers
          </button>
          <button
            type="button"
            onClick={() => void loadStatuses()}
            className="p-2 rounded-lg border cursor-pointer"
            style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' }}
            title="Refresh Status"
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`p-3 rounded-lg text-sm border ${
            notice.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-300'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Two-Column OAuth Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* FACEBOOK / META GRAPH API */}
        <div
          className="p-5 rounded-xl border space-y-4"
          style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-secondary)' }}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold flex items-center gap-2" style={{ color: 'var(--color-text-primary)' }}>
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-blue-600 text-white text-xs font-bold">
                  f
                </span>
                Facebook / Meta Graph API ({meta?.graphVersion || 'v21.0'})
              </h2>
              <p className="text-xs mt-1" style={{ color: 'var(--color-text-secondary)' }}>
                Uses <code className="font-mono">META_APP_ID</code> &amp; <code className="font-mono">META_APP_SECRET</code> with automatic 60-day long-lived token exchange and HMAC <code className="font-mono">appsecret_proof</code>.
              </p>
            </div>
            <span
              className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 shrink-0 ${
                meta?.connected
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : meta?.configured
                    ? 'bg-blue-500/15 text-blue-300'
                    : 'bg-amber-500/15 text-amber-300'
              }`}
            >
              {meta?.connected ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />}
              {meta?.connected ? 'Connected' : meta?.configured ? 'Ready' : 'Add Secrets'}
            </span>
          </div>

          {/* Redirect URI Copy Box */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-medium" style={{ color: 'var(--color-text-secondary)' }}>
              Meta Valid OAuth Redirect URI (paste into Meta App → Facebook Login → Settings)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={meta?.redirectUri || `${window.location.origin}/auth/meta/callback`}
                className="flex-1 px-2.5 py-1.5 rounded-lg text-xs font-mono border"
                style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-primary)', color: 'var(--color-text-primary)' }}
              />
              <button
                type="button"
                onClick={() => copyText('meta-uri', meta?.redirectUri || `${window.location.origin}/auth/meta/callback`)}
                className="px-2.5 py-1.5 rounded-lg text-xs border flex items-center gap-1 cursor-pointer"
                style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' }}
              >
                {copiedKey === 'meta-uri' ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
              </button>
            </div>
          </div>

          {/* Login / Profile */}
          {meta?.connected && meta.profile ? (
            <div
              className="p-3 rounded-lg border flex items-center justify-between gap-3"
              style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-primary)' }}
            >
              <div className="flex items-center gap-3 min-w-0">
                {meta.profile.pictureUrl && (
                  <img src={meta.profile.pictureUrl} alt={meta.profile.name} className="w-10 h-10 rounded-full object-cover" />
                )}
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate" style={{ color: 'var(--color-text-primary)' }}>
                    {meta.profile.name}
                  </div>
                  <div className="text-xs truncate" style={{ color: 'var(--color-text-secondary)' }}>
                    {meta.profile.email || `ID: ${meta.profile.id}`} · {meta.pages.length} Page(s)
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleDisconnect('meta')}
                className="px-2.5 py-1.5 rounded-lg text-xs bg-red-500/15 text-red-300 flex items-center gap-1 cursor-pointer shrink-0"
              >
                <LogOut size={12} /> Disconnect
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleConnectMeta()}
              className="w-full py-2.5 px-4 rounded-lg text-sm font-semibold bg-[#1877F2] hover:bg-[#166FE5] text-white flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <span className="font-bold text-base leading-none">f</span> Continue with Facebook
            </button>
          )}

          {/* Managed Pages */}
          {meta?.connected && meta.pages.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium" style={{ color: 'var(--color-text-secondary)' }}>
                Connected Facebook Pages
              </div>
              <div className="space-y-1">
                {meta.pages.map((p) => (
                  <div
                    key={p.id}
                    className="px-3 py-2 rounded-lg border flex items-center justify-between text-xs"
                    style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-primary)' }}
                  >
                    <span className="font-medium" style={{ color: 'var(--color-text-primary)' }}>{p.name}</span>
                    <span className="font-mono text-[11px]" style={{ color: 'var(--color-text-secondary)' }}>
                      {p.category || 'Page'} · #{p.id}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Direct Meta Credentials Editor & Token Login */}
          <div className="pt-3 border-t space-y-3" style={{ borderColor: 'var(--color-border)' }}>
            <div className="text-xs font-semibold flex items-center justify-between" style={{ color: 'var(--color-text-primary)' }}>
              <span>Add / Edit Meta Credentials &amp; Token Login</span>
              <span className="text-[10px]" style={{ color: 'var(--color-text-secondary)' }}>App ID, Secret &amp; Token</span>
            </div>
            <div className="space-y-2">
              <input
                type="text"
                placeholder="Meta App ID"
                value={metaAppIdInput}
                onChange={(e) => setMetaAppIdInput(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg text-xs font-mono border outline-none"
                style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-primary)', color: 'var(--color-text-primary)' }}
              />
              <input
                type="password"
                placeholder="Meta App Secret"
                value={metaAppSecretInput}
                onChange={(e) => setMetaAppSecretInput(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg text-xs font-mono border outline-none"
                style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-primary)', color: 'var(--color-text-primary)' }}
              />
              <input
                type="password"
                placeholder="Meta User Access Token (EAAG...)"
                value={metaTokenInput}
                onChange={(e) => setMetaTokenInput(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg text-xs font-mono border outline-none"
                style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-primary)', color: 'var(--color-text-primary)' }}
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy || (!metaAppIdInput.trim() && !metaAppSecretInput.trim() && !metaTokenInput.trim())}
                  onClick={() => void handleSaveMetaCredentials()}
                  className="flex-1 py-2 px-3 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white cursor-pointer disabled:opacity-50"
                >
                  Save Credentials
                </button>
                <button
                  type="button"
                  disabled={busy || !metaTokenInput.trim()}
                  onClick={() => void handleTokenLoginAndPull()}
                  className="flex-1 py-2 px-3 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer disabled:opacity-50"
                >
                  Login &amp; Pull Assets
                </button>
              </div>
            </div>
          </div>

          {/* Meta Graph API Explorer */}
          <div className="pt-3 border-t space-y-2.5" style={{ borderColor: 'var(--color-border)' }}>
            <div className="text-xs font-semibold" style={{ color: 'var(--color-text-primary)' }}>
              Meta Graph API Explorer
            </div>
            <div className="flex gap-2">
              <select
                value={graphMethod}
                onChange={(e) => setGraphMethod(e.target.value as 'GET' | 'POST' | 'DELETE')}
                className="px-2 py-1.5 rounded-lg text-xs font-mono border"
                style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-primary)', color: 'var(--color-text-primary)' }}
              >
                <option value="GET">GET</option>
                <option value="POST">POST</option>
                <option value="DELETE">DELETE</option>
              </select>
              <input
                type="text"
                value={graphPath}
                onChange={(e) => setGraphPath(e.target.value)}
                className="flex-1 px-2.5 py-1.5 rounded-lg text-xs font-mono border"
                style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-primary)', color: 'var(--color-text-primary)' }}
              />
              <button
                type="button"
                disabled={!meta?.connected || busy}
                onClick={handleRunMetaGraph}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Send size={12} /> Run
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              {['/me?fields=id,name,email', '/me/accounts', '/me/permissions'].map((qp) => (
                <button
                  key={qp}
                  type="button"
                  onClick={() => setGraphPath(qp)}
                  className="px-2 py-0.5 rounded border font-mono cursor-pointer"
                  style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-secondary)' }}
                >
                  {qp}
                </button>
              ))}
            </div>
            {graphMethod !== 'GET' && (
              <textarea
                rows={3}
                value={graphBody}
                onChange={(e) => setGraphBody(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg text-xs font-mono border"
                style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-primary)', color: 'var(--color-text-primary)' }}
              />
            )}
            {graphResponse && (
              <pre
                className="p-2.5 rounded-lg text-[11px] font-mono overflow-x-auto max-h-48 border"
                style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-primary)', color: 'var(--color-text-primary)' }}
              >
                {graphResponse}
              </pre>
            )}
          </div>
        </div>

        {/* TIKTOK LOGIN KIT V2 */}
        <div
          className="p-5 rounded-xl border space-y-4"
          style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-secondary)' }}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold flex items-center gap-2" style={{ color: 'var(--color-text-primary)' }}>
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-zinc-900 border border-pink-500/60 text-white text-xs font-bold">
                  ♪
                </span>
                TikTok Login Kit v2 (PKCE S256)
              </h2>
              <p className="text-xs mt-1" style={{ color: 'var(--color-text-secondary)' }}>
                Uses <code className="font-mono">TIKTOK_CLIENT_KEY</code> &amp; <code className="font-mono">TIKTOK_CLIENT_SECRET</code> for profile stats and Display API videos.
              </p>
            </div>
            <span
              className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 shrink-0 ${
                tiktok?.connected
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : tiktok?.configured
                    ? 'bg-pink-500/15 text-pink-300'
                    : 'bg-amber-500/15 text-amber-300'
              }`}
            >
              {tiktok?.connected ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />}
              {tiktok?.connected ? 'Connected' : tiktok?.configured ? 'Ready' : 'Add Secrets'}
            </span>
          </div>

          {/* Redirect URI Copy Box */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-medium" style={{ color: 'var(--color-text-secondary)' }}>
              TikTok Redirect URI (paste into TikTok Developer Portal → Login Kit → Redirect URI)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={tiktok?.redirectUri || `${window.location.origin}/auth/tiktok/callback`}
                className="flex-1 px-2.5 py-1.5 rounded-lg text-xs font-mono border"
                style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-primary)', color: 'var(--color-text-primary)' }}
              />
              <button
                type="button"
                onClick={() => copyText('tt-uri', tiktok?.redirectUri || `${window.location.origin}/auth/tiktok/callback`)}
                className="px-2.5 py-1.5 rounded-lg text-xs border flex items-center gap-1 cursor-pointer"
                style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' }}
              >
                {copiedKey === 'tt-uri' ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
              </button>
            </div>
          </div>

          {/* Login / Profile */}
          {tiktok?.connected && tiktok.profile ? (
            <div className="space-y-3">
              <div
                className="p-3 rounded-lg border flex items-center justify-between gap-3"
                style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-primary)' }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  {tiktok.profile.avatar_url && (
                    <img src={tiktok.profile.avatar_url} alt={tiktok.profile.display_name || 'TikTok'} className="w-10 h-10 rounded-full object-cover" />
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate" style={{ color: 'var(--color-text-primary)' }}>
                      {tiktok.profile.display_name || 'TikTok Creator'}
                    </div>
                    <div className="text-xs truncate" style={{ color: 'var(--color-text-secondary)' }}>
                      {tiktok.profile.bio_description || `open_id: ${tiktok.profile.open_id || ''}`}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDisconnect('tiktok')}
                  className="px-2.5 py-1.5 rounded-lg text-xs bg-red-500/15 text-red-300 flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <LogOut size={12} /> Disconnect
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2.5 rounded-lg border" style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-primary)' }}>
                  <div className="text-xs flex items-center justify-center gap-1" style={{ color: 'var(--color-text-secondary)' }}>
                    <Users size={12} /> Followers
                  </div>
                  <div className="text-base font-semibold mt-0.5" style={{ color: 'var(--color-text-primary)' }}>
                    {(tiktok.profile.follower_count ?? 0).toLocaleString()}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg border" style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-primary)' }}>
                  <div className="text-xs flex items-center justify-center gap-1" style={{ color: 'var(--color-text-secondary)' }}>
                    <Heart size={12} /> Likes
                  </div>
                  <div className="text-base font-semibold mt-0.5" style={{ color: 'var(--color-text-primary)' }}>
                    {(tiktok.profile.likes_count ?? 0).toLocaleString()}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg border" style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-primary)' }}>
                  <div className="text-xs flex items-center justify-center gap-1" style={{ color: 'var(--color-text-secondary)' }}>
                    <Video size={12} /> Videos
                  </div>
                  <div className="text-base font-semibold mt-0.5" style={{ color: 'var(--color-text-primary)' }}>
                    {(tiktok.profile.video_count ?? 0).toLocaleString()}
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleLoadTikTokVideos()}
                className="w-full py-2 px-3 rounded-lg text-xs font-medium border flex items-center justify-center gap-1.5 cursor-pointer"
                style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' }}
              >
                <Video size={13} /> Load Recent TikTok Videos
              </button>

              {tiktokVideos.length > 0 && (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {tiktokVideos.map((v) => (
                    <div
                      key={v.id}
                      className="p-2.5 rounded-lg border flex items-center justify-between gap-3 text-xs"
                      style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-primary)' }}
                    >
                      <div className="min-w-0">
                        <div className="font-medium truncate" style={{ color: 'var(--color-text-primary)' }}>
                          {v.title || v.video_description || `Video ${v.id}`}
                        </div>
                        <div className="flex items-center gap-3 mt-0.5 text-[11px]" style={{ color: 'var(--color-text-secondary)' }}>
                          <span className="flex items-center gap-1"><Eye size={11} /> {(v.view_count ?? 0).toLocaleString()}</span>
                          <span className="flex items-center gap-1"><Heart size={11} /> {(v.like_count ?? 0).toLocaleString()}</span>
                        </div>
                      </div>
                      {v.share_url && (
                        <a
                          href={v.share_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-pink-400 hover:underline shrink-0 flex items-center gap-1"
                        >
                          View <ExternalLink size={11} />
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleConnectTikTok()}
              className="w-full py-2.5 px-4 rounded-lg text-sm font-semibold bg-zinc-900 hover:bg-zinc-800 border border-pink-500/50 text-white flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <span className="text-pink-400 font-bold">♪</span> Continue with TikTok
            </button>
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
