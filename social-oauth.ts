import crypto from 'node:crypto';
import { getSecretValue, hasSecret, SECRET_CANDIDATES } from './secrets-resolver.ts';

// ---------------------------------------------------------------------------
// Third-Party OAuth for Facebook / Meta Graph API v21.0 & TikTok Login Kit v2
// Strictly follows AI Studio preview iframe popup + postMessage architecture.
// All OAuth secrets and access tokens stay strictly server-side per Firebase UID.
// ---------------------------------------------------------------------------

const META_GRAPH_VERSION = 'v21.0';
const META_GRAPH_BASE = `https://graph.facebook.com/${META_GRAPH_VERSION}`;
const META_AUTH_DIALOG = `https://www.facebook.com/${META_GRAPH_VERSION}/dialog/oauth`;

const TIKTOK_AUTH_URL = 'https://www.tiktok.com/v2/auth/authorize/';
const TIKTOK_TOKEN_URL = 'https://open.tiktokapis.com/v2/oauth/token/';
const TIKTOK_API_BASE = 'https://open.tiktokapis.com/v2';

export const META_CALLBACK_PATH = '/auth/meta/callback';
export const TIKTOK_CALLBACK_PATH = '/auth/tiktok/callback';

const DEFAULT_APP_URL = 'https://ais-dev-tkljv465qae7jhgf5jlubg-173776885563.europe-west1.run.app';

export function getCanonicalAppUrl(): string {
  const fromEnv = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (fromEnv && /^https?:\/\//i.test(fromEnv)) {
    return fromEnv;
  }
  return DEFAULT_APP_URL;
}

export function getMetaRedirectUri(): string {
  return `${getCanonicalAppUrl()}${META_CALLBACK_PATH}`;
}

export function getTikTokRedirectUri(): string {
  return `${getCanonicalAppUrl()}${TIKTOK_CALLBACK_PATH}`;
}

interface PendingOAuthState {
  uid: string;
  provider: 'meta' | 'tiktok';
  redirectUri: string;
  codeVerifier?: string;
  createdAt: number;
}

export interface MetaConnectedSession {
  uid: string;
  accessToken: string;
  expiresAt: number;
  profile: {
    id: string;
    name: string;
    email?: string;
    pictureUrl?: string;
  };
  pages: Array<{
    id: string;
    name: string;
    category?: string;
    accessToken?: string;
  }>;
  connectedAt: string;
}

export interface TikTokConnectedSession {
  uid: string;
  openId: string;
  accessToken: string;
  refreshToken?: string;
  scope: string;
  expiresAt: number;
  profile: {
    open_id?: string;
    union_id?: string;
    display_name?: string;
    avatar_url?: string;
    bio_description?: string;
    follower_count?: number;
    following_count?: number;
    likes_count?: number;
    video_count?: number;
  };
  connectedAt: string;
}

const pendingStates = new Map<string, PendingOAuthState>();
const metaSessions = new Map<string, MetaConnectedSession>();
const tiktokSessions = new Map<string, TikTokConnectedSession>();

function pruneExpiredStates() {
  const now = Date.now();
  for (const [k, v] of pendingStates.entries()) {
    if (now - v.createdAt > 10 * 60 * 1000) {
      pendingStates.delete(k);
    }
  }
}

function base64UrlEncode(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

// ---------------------------------------------------------------------------
// Meta / Facebook Graph API v21.0
// ---------------------------------------------------------------------------

export function getMetaConfigStatus() {
  return {
    appIdConfigured: hasSecret([...SECRET_CANDIDATES.metaAppId]),
    appSecretConfigured: hasSecret([...SECRET_CANDIDATES.metaAppSecret]),
    configured:
      hasSecret([...SECRET_CANDIDATES.metaAppId]) && hasSecret([...SECRET_CANDIDATES.metaAppSecret]),
    graphVersion: META_GRAPH_VERSION,
    redirectUri: getMetaRedirectUri(),
    envVars: ['META_APP_ID', 'META_APP_SECRET'],
  };
}

export function getMetaUserStatus(uid: string) {
  const cfg = getMetaConfigStatus();
  const session = metaSessions.get(uid);
  return {
    ...cfg,
    connected: Boolean(session),
    profile: session ? session.profile : null,
    pages: session
      ? session.pages.map((p) => ({
          id: p.id,
          name: p.name,
          category: p.category || '',
        }))
      : [],
    connectedAt: session?.connectedAt || null,
    expiresAt: session ? new Date(session.expiresAt).toISOString() : null,
  };
}

export function createMetaAuthUrl(uid: string, customScopes?: string): { url: string; redirectUri: string } {
  const appId = getSecretValue([...SECRET_CANDIDATES.metaAppId]);
  const appSecret = getSecretValue([...SECRET_CANDIDATES.metaAppSecret]);
  if (!appId || !appSecret) {
    throw new Error('META_APP_ID and META_APP_SECRET must be set in Settings -> Secrets before connecting Facebook.');
  }

  pruneExpiredStates();
  const state = base64UrlEncode(crypto.randomBytes(24));
  const redirectUri = getMetaRedirectUri();
  pendingStates.set(state, {
    uid,
    provider: 'meta',
    redirectUri,
    createdAt: Date.now(),
  });

  const scope = (customScopes || 'public_profile,email,pages_show_list,pages_read_engagement').trim();
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope,
    state,
  });

  return {
    url: `${META_AUTH_DIALOG}?${params.toString()}`,
    redirectUri,
  };
}

function buildMetaAppSecretProof(accessToken: string, appSecret: string): string {
  return crypto.createHmac('sha256', appSecret).update(accessToken, 'utf8').digest('hex');
}

export async function handleMetaOAuthCallback(code: string, state: string): Promise<{ uid: string; name: string }> {
  pruneExpiredStates();
  const pending = pendingStates.get(state);
  if (!pending || pending.provider !== 'meta') {
    throw new Error('Invalid or expired Facebook OAuth state. Please start Login with Facebook again.');
  }
  pendingStates.delete(state);

  const appId = getSecretValue([...SECRET_CANDIDATES.metaAppId]);
  const appSecret = getSecretValue([...SECRET_CANDIDATES.metaAppSecret]);
  if (!appId || !appSecret) {
    throw new Error('META_APP_ID and META_APP_SECRET are not configured on the server.');
  }

  // Step 1: Exchange authorization code for short-lived token
  const tokenParams = new URLSearchParams({
    client_id: appId,
    client_secret: appSecret,
    redirect_uri: pending.redirectUri,
    code,
  });
  const tokenRes = await fetch(`${META_GRAPH_BASE}/oauth/access_token?${tokenParams.toString()}`, {
    method: 'GET',
    signal: AbortSignal.timeout(15000),
  });
  const tokenData = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error?: { message?: string };
  };
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(tokenData.error?.message || `Facebook token exchange failed (HTTP ${tokenRes.status})`);
  }

  let accessToken = tokenData.access_token;
  let expiresIn = Number(tokenData.expires_in || 3600);

  // Step 2: Best-effort upgrade to 60-day long-lived user access token
  try {
    const llParams = new URLSearchParams({
      grant_type: 'fb_exchange_token',
      client_id: appId,
      client_secret: appSecret,
      fb_exchange_token: accessToken,
    });
    const llRes = await fetch(`${META_GRAPH_BASE}/oauth/access_token?${llParams.toString()}`, {
      method: 'GET',
      signal: AbortSignal.timeout(12000),
    });
    const llData = (await llRes.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
    };
    if (llRes.ok && llData.access_token) {
      accessToken = llData.access_token;
      expiresIn = Number(llData.expires_in || 5184000);
    }
  } catch {
    // keep short-lived token if long-lived exchange is unavailable
  }

  const proof = buildMetaAppSecretProof(accessToken, appSecret);

  // Step 3: Fetch authenticated profile
  const meParams = new URLSearchParams({
    fields: 'id,name,email,picture.type(large)',
    access_token: accessToken,
    appsecret_proof: proof,
  });
  const meRes = await fetch(`${META_GRAPH_BASE}/me?${meParams.toString()}`, {
    signal: AbortSignal.timeout(12000),
  });
  const meData = (await meRes.json().catch(() => ({}))) as {
    id?: string;
    name?: string;
    email?: string;
    picture?: { data?: { url?: string } };
  };

  // Step 4: Best-effort fetch managed Facebook Pages
  let pages: MetaConnectedSession['pages'] = [];
  try {
    const pgParams = new URLSearchParams({
      fields: 'id,name,category,access_token',
      access_token: accessToken,
      appsecret_proof: proof,
    });
    const pgRes = await fetch(`${META_GRAPH_BASE}/me/accounts?${pgParams.toString()}`, {
      signal: AbortSignal.timeout(12000),
    });
    const pgData = (await pgRes.json().catch(() => ({}))) as {
      data?: Array<{ id: string; name: string; category?: string; access_token?: string }>;
    };
    if (pgRes.ok && Array.isArray(pgData.data)) {
      pages = pgData.data.map((p) => ({
        id: String(p.id),
        name: String(p.name),
        category: p.category,
        accessToken: p.access_token,
      }));
    }
  } catch {
    pages = [];
  }

  const profileName = meData.name || 'Facebook User';
  metaSessions.set(pending.uid, {
    uid: pending.uid,
    accessToken,
    expiresAt: Date.now() + expiresIn * 1000,
    profile: {
      id: meData.id || '',
      name: profileName,
      email: meData.email,
      pictureUrl: meData.picture?.data?.url,
    },
    pages,
    connectedAt: new Date().toISOString(),
  });

  return { uid: pending.uid, name: profileName };
}

export async function callMetaGraphApi(params: {
  uid: string;
  method: 'GET' | 'POST' | 'DELETE';
  path: string;
  body?: Record<string, unknown>;
}) {
  const session = metaSessions.get(params.uid);
  if (!session) {
    throw new Error('Connect Facebook first via Login with Facebook.');
  }
  const appSecret = getSecretValue([...SECRET_CANDIDATES.metaAppSecret]);
  if (!appSecret) {
    throw new Error('META_APP_SECRET is not configured on the server.');
  }
  const cleanPath = params.path.startsWith('/') ? params.path : `/${params.path}`;
  if (cleanPath.includes('..') || cleanPath.includes('://') || cleanPath.includes('\\')) {
    throw new Error('Invalid Meta Graph API path.');
  }

  const url = new URL(`${META_GRAPH_BASE}${cleanPath}`);
  url.searchParams.set('access_token', session.accessToken);
  url.searchParams.set('appsecret_proof', buildMetaAppSecretProof(session.accessToken, appSecret));

  const res = await fetch(url.toString(), {
    method: params.method,
    headers: params.body ? { 'Content-Type': 'application/json' } : undefined,
    body: params.method !== 'GET' && params.body ? JSON.stringify(params.body) : undefined,
    signal: AbortSignal.timeout(15000),
  });

  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

export function disconnectMeta(uid: string) {
  metaSessions.delete(uid);
}

// ---------------------------------------------------------------------------
// TikTok Login Kit v2 (PKCE S256) & TikTok API v2
// ---------------------------------------------------------------------------

export function getTikTokConfigStatus() {
  return {
    clientKeyConfigured: hasSecret([...SECRET_CANDIDATES.tiktokClientKey]),
    clientSecretConfigured: hasSecret([...SECRET_CANDIDATES.tiktokClientSecret]),
    configured:
      hasSecret([...SECRET_CANDIDATES.tiktokClientKey]) &&
      hasSecret([...SECRET_CANDIDATES.tiktokClientSecret]),
    redirectUri: getTikTokRedirectUri(),
    envVars: ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET'],
  };
}

export function getTikTokUserStatus(uid: string) {
  const cfg = getTikTokConfigStatus();
  const session = tiktokSessions.get(uid);
  return {
    ...cfg,
    connected: Boolean(session),
    profile: session ? session.profile : null,
    scope: session?.scope || null,
    connectedAt: session?.connectedAt || null,
    expiresAt: session ? new Date(session.expiresAt).toISOString() : null,
  };
}

export function createTikTokAuthUrl(uid: string, customScopes?: string): { url: string; redirectUri: string } {
  const clientKey = getSecretValue([...SECRET_CANDIDATES.tiktokClientKey]);
  const clientSecret = getSecretValue([...SECRET_CANDIDATES.tiktokClientSecret]);
  if (!clientKey || !clientSecret) {
    throw new Error(
      'TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET must be set in Settings -> Secrets before connecting TikTok.',
    );
  }

  pruneExpiredStates();
  const state = base64UrlEncode(crypto.randomBytes(24));
  const codeVerifier = base64UrlEncode(crypto.randomBytes(48));
  const codeChallenge = base64UrlEncode(crypto.createHash('sha256').update(codeVerifier).digest());
  const redirectUri = getTikTokRedirectUri();

  pendingStates.set(state, {
    uid,
    provider: 'tiktok',
    redirectUri,
    codeVerifier,
    createdAt: Date.now(),
  });

  const scope = (customScopes || 'user.info.basic,user.info.profile,user.info.stats,video.list').trim();
  const params = new URLSearchParams({
    client_key: clientKey,
    scope,
    response_type: 'code',
    redirect_uri: redirectUri,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });

  return {
    url: `${TIKTOK_AUTH_URL}?${params.toString()}`,
    redirectUri,
  };
}

export async function handleTikTokOAuthCallback(code: string, state: string): Promise<{ uid: string; name: string }> {
  pruneExpiredStates();
  const pending = pendingStates.get(state);
  if (!pending || pending.provider !== 'tiktok') {
    throw new Error('Invalid or expired TikTok OAuth state. Please start Login with TikTok again.');
  }
  pendingStates.delete(state);

  const clientKey = getSecretValue([...SECRET_CANDIDATES.tiktokClientKey]);
  const clientSecret = getSecretValue([...SECRET_CANDIDATES.tiktokClientSecret]);
  if (!clientKey || !clientSecret) {
    throw new Error('TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET are not configured on the server.');
  }

  const form = new URLSearchParams({
    client_key: clientKey,
    client_secret: clientSecret,
    code,
    grant_type: 'authorization_code',
    redirect_uri: pending.redirectUri,
  });
  if (pending.codeVerifier) {
    form.set('code_verifier', pending.codeVerifier);
  }

  const tokenRes = await fetch(TIKTOK_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
    signal: AbortSignal.timeout(15000),
  });

  const tokenData = (await tokenRes.json().catch(() => ({}))) as {
    open_id?: string;
    scope?: string;
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error_description?: string;
    error?: string;
  };

  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(tokenData.error_description || tokenData.error || `TikTok token exchange failed (HTTP ${tokenRes.status})`);
  }

  let profile: TikTokConnectedSession['profile'] = { open_id: tokenData.open_id };
  try {
    const fields =
      'open_id,union_id,avatar_url,display_name,bio_description,follower_count,following_count,likes_count,video_count';
    const userRes = await fetch(`${TIKTOK_API_BASE}/user/info/?fields=${encodeURIComponent(fields)}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
      signal: AbortSignal.timeout(12000),
    });
    const userData = (await userRes.json().catch(() => ({}))) as {
      data?: { user?: TikTokConnectedSession['profile'] };
    };
    if (userRes.ok && userData.data?.user) {
      profile = userData.data.user;
    }
  } catch {
    // keep open_id fallback
  }

  const displayName = profile.display_name || 'TikTok Creator';
  tiktokSessions.set(pending.uid, {
    uid: pending.uid,
    openId: tokenData.open_id || '',
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token,
    scope: tokenData.scope || '',
    expiresAt: Date.now() + Number(tokenData.expires_in || 86400) * 1000,
    profile,
    connectedAt: new Date().toISOString(),
  });

  return { uid: pending.uid, name: displayName };
}

export async function fetchTikTokVideos(uid: string, maxCount = 12) {
  const session = tiktokSessions.get(uid);
  if (!session) {
    throw new Error('Connect TikTok first via Login with TikTok.');
  }
  const fields =
    'id,title,video_description,duration,cover_image_url,share_url,view_count,like_count,comment_count,share_count';
  const res = await fetch(`${TIKTOK_API_BASE}/video/list/?fields=${encodeURIComponent(fields)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ max_count: Math.min(Math.max(maxCount, 1), 20) }),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

export function disconnectTikTok(uid: string) {
  tiktokSessions.delete(uid);
}

/**
 * Generates minimal safe HTML for popup OAuth callbacks to postMessage back
 * to the AI Studio preview iframe opener and close the popup automatically.
 */
export function renderOAuthPopupResultHtml(params: {
  ok: boolean;
  provider: 'meta' | 'tiktok';
  message: string;
}): string {
  const safeProvider = params.provider === 'tiktok' ? 'tiktok' : 'meta';
  const safeMessage = params.message
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  const payload = JSON.stringify({
    type: params.ok ? 'OAUTH_AUTH_SUCCESS' : 'OAUTH_AUTH_ERROR',
    provider: safeProvider,
    message: params.message.slice(0, 200),
  });

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>OpenJarvis Authentication</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #161618; color: #f4f4f5; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
    .card { max-width: 420px; padding: 24px; border-radius: 12px; border: 1px solid #2e2e34; background: #1e1e22; }
    h2 { margin: 0 0 8px; font-size: 18px; color: ${params.ok ? '#34d399' : '#f87171'}; }
    p { margin: 0; font-size: 13px; color: #a1a1aa; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <h2>${params.ok ? 'Authentication Complete' : 'Authentication Failed'}</h2>
    <p>${safeMessage}</p>
  </div>
  <script>
    (function () {
      var msg = ${payload};
      if (window.opener) {
        try { window.opener.postMessage(msg, '*'); } catch (e) {}
        setTimeout(function () { window.close(); }, ${params.ok ? 400 : 2500});
      }
    })();
  </script>
</body>
</html>`;
}
