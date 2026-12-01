/**
 * Owner-Only Access Gate & Session Manager
 *
 * Protects the published OpenJarvis workspace with a private owner password
 * verified exclusively on the backend using salted `crypto.scryptSync` +
 * `crypto.timingSafeEqual`. No plaintext password is stored in source code or
 * shipped to browser bundles.
 *
 * Production overrides via server environment variables:
 *   - `OWNER_ACCESS_PASSWORD`: optional plaintext override in server env
 *   - `OWNER_ACCESS_HASH`: optional `<salt_hex>:<scrypt_64byte_hex>` override
 *   - `OWNER_SESSION_SECRET`: optional HMAC-SHA256 signing secret
 */

import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { PROXY_TICKET_COOKIE, verifyProxyTicket } from './browser-proxy.ts';

// Salted 64-byte scrypt hash (salt:derivedKeyHex) — never shipped to browser
const DEFAULT_OWNER_SCRYPT_HASH =
  'e662e467cfd7674490fbdd575eba4266:7a1b85f18de10b812a447d59a529e69b1d5079657428cfe38b288a73c925aef7ffa75c617013b7f6ee33e7313395daafe085ad0be5b2d1992a2c747c7de146a3';

export const OWNER_SESSION_COOKIE = 'oj_owner_session';
export const OWNER_SESSION_HEADER = 'x-owner-session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

const runtimeSigningSecret =
  (process.env.OWNER_SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');

const revokedSessionIds = new Set<string>();

interface AttemptBucket {
  failures: number;
  firstFailedAt: number;
  lockedUntil: number;
}

const loginAttemptsByIp = new Map<string, AttemptBucket>();

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function verifyPasswordAgainstScrypt(password: string, saltedHash: string): boolean {
  const parts = saltedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex || !/^[0-9a-f]+$/i.test(expectedHex)) return false;

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, expectedBuf.length);
  if (derivedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, expectedBuf);
}

export function verifyOwnerPassword(candidate: string): boolean {
  if (typeof candidate !== 'string' || candidate.length === 0 || candidate.length > 256) {
    return false;
  }

  const envPassword = (process.env.OWNER_ACCESS_PASSWORD || '').trim();
  if (envPassword) {
    const a = crypto.createHash('sha256').update(candidate).digest();
    const b = crypto.createHash('sha256').update(envPassword).digest();
    return crypto.timingSafeEqual(a, b);
  }

  const envHash = (process.env.OWNER_ACCESS_HASH || '').trim();
  if (envHash) {
    return verifyPasswordAgainstScrypt(candidate, envHash);
  }

  return verifyPasswordAgainstScrypt(candidate, DEFAULT_OWNER_SCRYPT_HASH);
}

interface OwnerTokenPayload {
  sub: 'owner';
  jti: string;
  iat: number;
  exp: number;
}

function signOwnerSessionToken(): { token: string; expiresAt: number } {
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  const payload: OwnerTokenPayload = {
    sub: 'owner',
    jti: crypto.randomUUID(),
    iat: now,
    exp: expiresAt,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', runtimeSigningSecret)
    .update(body)
    .digest('base64url');
  return { token: `${body}.${sig}`, expiresAt };
}

export function verifyOwnerSessionToken(token: string | undefined): OwnerTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;

  const body = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!body || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', runtimeSigningSecret)
    .update(body)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as OwnerTokenPayload;
    if (parsed.sub !== 'owner' || typeof parsed.exp !== 'number' || typeof parsed.jti !== 'string') {
      return null;
    }
    if (Date.now() > parsed.exp || revokedSessionIds.has(parsed.jti)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function extractOwnerSessionToken(req: Request): string | undefined {
  const headerToken = req.get(OWNER_SESSION_HEADER)?.trim();
  if (headerToken) return headerToken;
  const cookies = parseCookies(req.headers.cookie);
  return cookies[OWNER_SESSION_COOKIE];
}

function appendPartitionedCookieAttr(res: Response) {
  const existing = res.getHeader('Set-Cookie');
  const list = Array.isArray(existing) ? existing.map(String) : existing ? [String(existing)] : [];
  const updated = list.map((c) =>
    c.startsWith(`${OWNER_SESSION_COOKIE}=`) && !/;\s*Partitioned\b/i.test(c)
      ? `${c}; Partitioned`
      : c,
  );
  if (updated.length > 0) {
    res.setHeader('Set-Cookie', updated);
  }
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const fwdProto = String(req.get('x-forwarded-proto') || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return fwdProto === 'https';
}

function setSessionCookie(res: Response, req: Request, token: string, maxAgeMs: number) {
  const isHttps = isHttpsRequest(req);
  res.cookie(OWNER_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
    path: '/',
    maxAge: maxAgeMs,
  });
  if (isHttps) {
    appendPartitionedCookieAttr(res);
  }
}

function clearSessionCookie(res: Response, req: Request) {
  const isHttps = isHttpsRequest(req);
  res.clearCookie(OWNER_SESSION_COOKIE, {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
    path: '/',
  });
  if (isHttps) {
    appendPartitionedCookieAttr(res);
  }
}

function isSafeCookieMutationRequest(req: Request): boolean {
  const method = (req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  if (req.get('x-requested-with')) return true;

  const origin = req.get('origin');
  const host = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim().toLowerCase();
  if (origin && host) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      return originHost === host;
    } catch {
      return false;
    }
  }
  return !origin;
}

export function handleOwnerAuthStatus(req: Request, res: Response) {
  const token = extractOwnerSessionToken(req);
  const payload = verifyOwnerSessionToken(token);
  if (!payload) {
    return res.json({ authenticated: false, privateMode: true });
  }
  return res.json({
    authenticated: true,
    privateMode: true,
    expiresAt: payload.exp,
  });
}

export function handleOwnerLogin(req: Request, res: Response) {
  const ip = getClientIp(req);
  const now = Date.now();
  const bucket = loginAttemptsByIp.get(ip);

  if (bucket && bucket.lockedUntil > now) {
    const waitSeconds = Math.ceil((bucket.lockedUntil - now) / 1000);
    res.setHeader('Retry-After', String(waitSeconds));
    return res.status(429).json({
      error: `Too many failed attempts. Try again in ${Math.ceil(waitSeconds / 60)} minute(s).`,
      retryAfterSeconds: waitSeconds,
    });
  }

  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!verifyOwnerPassword(password)) {
    const prev =
      bucket && now - bucket.firstFailedAt <= LOCKOUT_WINDOW_MS
        ? bucket
        : { failures: 0, firstFailedAt: now, lockedUntil: 0 };
    prev.failures += 1;
    if (prev.failures >= MAX_FAILED_ATTEMPTS) {
      prev.lockedUntil = now + LOCKOUT_WINDOW_MS;
    }
    loginAttemptsByIp.set(ip, prev);

    const remaining = Math.max(0, MAX_FAILED_ATTEMPTS - prev.failures);
    return res.status(401).json({
      error:
        remaining > 0
          ? `Incorrect owner password (${remaining} attempt${remaining === 1 ? '' : 's'} remaining).`
          : 'Too many failed attempts. Access temporarily locked for 15 minutes.',
    });
  }

  loginAttemptsByIp.delete(ip);
  const { token, expiresAt } = signOwnerSessionToken();
  setSessionCookie(res, req, token, SESSION_TTL_MS);

  return res.json({
    authenticated: true,
    token,
    expiresAt,
  });
}

export function handleOwnerLogout(req: Request, res: Response) {
  const headerToken = req.get(OWNER_SESSION_HEADER)?.trim();
  if (!headerToken && !isSafeCookieMutationRequest(req)) {
    return res.status(403).json({ error: 'Cross-site logout rejected.' });
  }
  const token = extractOwnerSessionToken(req);
  const payload = verifyOwnerSessionToken(token);
  if (payload?.jti) {
    revokedSessionIds.add(payload.jti);
    if (revokedSessionIds.size > 2000) {
      const oldest = revokedSessionIds.values().next().value;
      if (oldest) revokedSessionIds.delete(oldest);
    }
  }
  clearSessionCookie(res, req);
  return res.json({ authenticated: false, loggedOut: true });
}

const PUBLIC_WEBHOOK_PATHS = new Set([
  '/webhooks/viraldashboard',
  '/webhooks/anychat',
  '/webhooks/dialora',
  '/webhooks/manus',
  '/webhooks/classin',
  '/api/webhooks/viraldashboard',
  '/api/webhooks/anychat',
  '/api/webhooks/dialora',
  '/api/webhooks/manus',
  '/api/webhooks/classin',
  '/v1/channels/sendblue/webhook',
]);

export function requireOwnerSessionMiddleware(req: Request, res: Response, next: NextFunction) {
  const reqPath = ((req.originalUrl || req.path || '').split('?')[0] || '').trim();

  // Allow owner auth handshake endpoints
  if (reqPath.startsWith('/api/owner-auth/')) {
    return next();
  }

  // Allow inbound cryptographically signed webhook receivers
  if (PUBLIC_WEBHOOK_PATHS.has(reqPath)) {
    return next();
  }

  // Allow external OAuth redirect callbacks
  if (reqPath === '/api/oauth/meta/callback' || reqPath === '/api/oauth/tiktok/callback') {
    return next();
  }

  // Allow Cloud Scheduler / cron callers presenting valid APP_API_KEY
  const appApiKey = (process.env.APP_API_KEY || '').trim();
  const providedAppKey = (req.get('x-api-key') || '').trim();
  if (appApiKey && providedAppKey) {
    const a = crypto.createHash('sha256').update(providedAppKey).digest();
    const b = crypto.createHash('sha256').update(appApiKey).digest();
    if (crypto.timingSafeEqual(a, b)) {
      return next();
    }
  }

  const headerToken = req.get(OWNER_SESSION_HEADER)?.trim();
  const token = extractOwnerSessionToken(req);
  const session = verifyOwnerSessionToken(token);
  const origUrl = req.originalUrl || '';
  if (!session) {
    // Allow strictly scoped proxy ticket ONLY on /api/browser/proxy, /api/browser/p/*, and /api/browser/pt/<ticket>/* requests
    if (
      origUrl.startsWith('/api/browser/proxy') ||
      origUrl.startsWith('/api/browser/p/') ||
      origUrl.startsWith('/api/browser/pt/')
    ) {
      let pathTicket: string | undefined;
      if (reqPath.startsWith('/api/browser/pt/')) {
        const rest = reqPath.slice('/api/browser/pt/'.length);
        const firstSlash = rest.indexOf('/');
        const rawSegment = firstSlash >= 0 ? rest.slice(0, firstSlash) : rest;
        if (rawSegment) {
          try {
            pathTicket = decodeURIComponent(rawSegment);
          } catch {
            pathTicket = rawSegment;
          }
        }
      }
      const cookies = parseCookies(req.headers.cookie);
      const ticket =
        pathTicket ||
        req.get('x-browser-proxy-ticket')?.trim() ||
        cookies[PROXY_TICKET_COOKIE] ||
        (typeof req.query?.__proxy_ticket === 'string' ? req.query.__proxy_ticket : undefined);
      if (verifyProxyTicket(ticket)) {
        return next();
      }
    }
    return res.status(401).json({
      error: 'Owner authentication required. Unlock with your private password.',
      code: 'OWNER_AUTH_REQUIRED',
    });
  }

  if (!headerToken && !isSafeCookieMutationRequest(req)) {
    return res.status(403).json({
      error: 'Cross-site state modification rejected.',
      code: 'OWNER_CSRF_REJECTED',
    });
  }

  return next();
}
