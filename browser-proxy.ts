/**
 * In-App Interactive Browser Proxy
 *
 * Allows authenticated owners to load and stay logged into frame-restricted
 * web apps (e.g. https://app.anychat.one/, https://app.viraldashboard.io/,
 * https://manus.im/, https://www.classin.com/, https://app.dialora.ai/)
 * actively INSIDE Jarvis Browser.
 *
 * Security controls:
 *  - Strict SSRF guard via validatePublicHttpUrl() on every hop & subrequest
 *  - Per-owner isolated server-side CookieJar (cookies are never exposed to client JS)
 *  - Dedicated short-lived HMAC proxy ticket scoped strictly to /api/browser/proxy
 *  - Strips X-Frame-Options & CSP frame-ancestors only on proxied responses
 *  - Same-origin verified postMessage bridge for AI DOM inspection & form autofill
 */

import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { validatePublicHttpUrl } from './knowledge-base.ts';

interface StoredProxyCookie {
  name: string;
  value: string;
  domain: string;
  hostOnly: boolean;
  path: string;
  expiresAt?: number;
  httpOnly: boolean;
  secure: boolean;
}

// Per-owner UID -> cookie domain -> cookie list
const cookieJars = new Map<string, Map<string, StoredProxyCookie[]>>();
const PROXY_TICKET_SECRET =
  (process.env.OWNER_SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');
export const PROXY_TICKET_COOKIE = 'oj_proxy_ticket';
const PROXY_TICKET_TTL_MS = 6 * 60 * 60 * 1000;

export function issueProxyTicket(uid: string): { ticket: string; expiresAt: number } {
  const exp = Date.now() + PROXY_TICKET_TTL_MS;
  const payload = Buffer.from(
    JSON.stringify({ sub: 'browser_proxy', uid, exp, jti: crypto.randomUUID() }),
    'utf8',
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', PROXY_TICKET_SECRET)
    .update(payload)
    .digest('base64url');
  return { ticket: `${payload}.${sig}`, expiresAt: exp };
}

export function verifyProxyTicket(ticket: string | undefined): { uid: string; exp: number } | null {
  if (!ticket || typeof ticket !== 'string') return null;
  const idx = ticket.indexOf('.');
  if (idx <= 0) return null;
  const payload = ticket.slice(0, idx);
  const sig = ticket.slice(idx + 1);
  if (!payload || !sig) return null;

  const expected = crypto
    .createHmac('sha256', PROXY_TICKET_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: string;
      uid?: string;
      exp?: number;
    };
    if (
      parsed.sub !== 'browser_proxy' ||
      typeof parsed.uid !== 'string' ||
      !parsed.uid ||
      typeof parsed.exp !== 'number' ||
      Date.now() > parsed.exp
    ) {
      return null;
    }
    return { uid: parsed.uid, exp: parsed.exp };
  } catch {
    return null;
  }
}

export function setProxyTicketCookie(res: Response, req: Request, ticket: string) {
  const fwdProto = String(req.get('x-forwarded-proto') || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const isHttps = Boolean(req.secure || fwdProto === 'https');
  res.cookie(PROXY_TICKET_COOKIE, ticket, {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
    path: '/api/browser',
    maxAge: PROXY_TICKET_TTL_MS,
  });
  if (isHttps) {
    const existing = res.getHeader('Set-Cookie');
    const list = Array.isArray(existing) ? existing.map(String) : existing ? [String(existing)] : [];
    const updated = list.map((c) =>
      c.startsWith(`${PROXY_TICKET_COOKIE}=`) && !/;\s*Partitioned\b/i.test(c)
        ? `${c}; Partitioned`
        : c,
    );
    if (updated.length > 0) {
      res.setHeader('Set-Cookie', updated);
    }
  }
}

function getOrCreateUserJar(uid: string): Map<string, StoredProxyCookie[]> {
  let jar = cookieJars.get(uid);
  if (!jar) {
    jar = new Map();
    cookieJars.set(uid, jar);
  }
  return jar;
}

export function clearProxyCookies(uid: string, domainFilter?: string): number {
  const jar = cookieJars.get(uid);
  if (!jar) return 0;
  if (!domainFilter) {
    let total = 0;
    for (const list of jar.values()) total += list.length;
    jar.clear();
    return total;
  }
  const cleanFilter = domainFilter.toLowerCase().replace(/^\./, '');
  let removed = 0;
  for (const [dom, list] of jar.entries()) {
    if (dom === cleanFilter || dom.endsWith(`.${cleanFilter}`)) {
      removed += list.length;
      jar.delete(dom);
    }
  }
  return removed;
}

export function getProxySessionSummary(uid: string) {
  const jar = cookieJars.get(uid);
  const domains: Array<{ domain: string; cookieCount: number }> = [];
  if (jar) {
    const now = Date.now();
    for (const [domain, list] of jar.entries()) {
      const valid = list.filter((c) => !c.expiresAt || c.expiresAt > now);
      if (valid.length > 0) {
        domains.push({ domain, cookieCount: valid.length });
      }
    }
  }
  return {
    activeDomains: domains,
    totalCookies: domains.reduce((acc, d) => acc + d.cookieCount, 0),
  };
}

function parseSetCookieLine(rawLine: string, requestUrl: URL): StoredProxyCookie | null {
  const segments = rawLine.split(';').map((s) => s.trim()).filter(Boolean);
  if (segments.length === 0) return null;
  const firstEq = segments[0].indexOf('=');
  if (firstEq <= 0) return null;
  const name = segments[0].slice(0, firstEq).trim();
  const value = segments[0].slice(firstEq + 1).trim();
  if (!name) return null;

  let domain = requestUrl.hostname.toLowerCase();
  let hostOnly = true;
  let path = '/';
  let expiresAt: number | undefined;
  let httpOnly = false;
  let secure = requestUrl.protocol === 'https:';

  for (const attr of segments.slice(1)) {
    const eq = attr.indexOf('=');
    const key = (eq >= 0 ? attr.slice(0, eq) : attr).trim().toLowerCase();
    const val = eq >= 0 ? attr.slice(eq + 1).trim() : '';
    if (key === 'domain' && val) {
      const cleanDom = val.toLowerCase().replace(/^\./, '');
      const reqHost = requestUrl.hostname.toLowerCase();
      if (reqHost === cleanDom || reqHost.endsWith(`.${cleanDom}`)) {
        domain = cleanDom;
        hostOnly = false;
      }
    } else if (key === 'path' && val.startsWith('/')) {
      path = val;
    } else if (key === 'max-age' && val) {
      const sec = Number(val);
      if (Number.isFinite(sec)) {
        expiresAt = Date.now() + sec * 1000;
      }
    } else if (key === 'expires' && val && expiresAt === undefined) {
      const ts = Date.parse(val);
      if (Number.isFinite(ts)) expiresAt = ts;
    } else if (key === 'httponly') {
      httpOnly = true;
    } else if (key === 'secure') {
      secure = true;
    }
  }

  return { name, value, domain, hostOnly, path, expiresAt, httpOnly, secure };
}

function storeResponseCookies(uid: string, requestUrl: URL, headers: Headers) {
  const getSetCookieFn = (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  const rawList: string[] =
    typeof getSetCookieFn === 'function'
      ? getSetCookieFn.call(headers)
      : headers.get('set-cookie')
        ? [headers.get('set-cookie') as string]
        : [];

  if (rawList.length === 0) return;
  const jar = getOrCreateUserJar(uid);
  const now = Date.now();

  for (const rawLine of rawList) {
    const parsed = parseSetCookieLine(rawLine, requestUrl);
    if (!parsed) continue;
    const existing = (jar.get(parsed.domain) || []).filter(
      (c) => (!c.expiresAt || c.expiresAt > now) && !(c.name === parsed.name && c.path === parsed.path),
    );
    if (parsed.value !== '' && (!parsed.expiresAt || parsed.expiresAt > now)) {
      existing.push(parsed);
    }
    if (existing.length > 0) {
      jar.set(parsed.domain, existing.slice(-80));
    } else {
      jar.delete(parsed.domain);
    }
  }
}

function getMatchingCookiesForUrl(uid: string, targetUrl: URL): StoredProxyCookie[] {
  const jar = cookieJars.get(uid);
  if (!jar) return [];
  const now = Date.now();
  const reqHost = targetUrl.hostname.toLowerCase();
  const reqPath = targetUrl.pathname || '/';
  const matched: StoredProxyCookie[] = [];

  for (const [dom, list] of jar.entries()) {
    for (const c of list) {
      if (c.expiresAt && c.expiresAt <= now) continue;
      if (c.secure && targetUrl.protocol !== 'https:') continue;
      const hostMatch = c.hostOnly ? reqHost === dom : reqHost === dom || reqHost.endsWith(`.${dom}`);
      if (!hostMatch) continue;
      if (!reqPath.startsWith(c.path)) continue;
      matched.push(c);
    }
  }

  return matched;
}

export function encodeProxyOrigin(origin: string): string {
  return Buffer.from(origin, 'utf8').toString('base64url');
}

export function decodeProxyOrigin(tag: string): string | null {
  if (!tag || typeof tag !== 'string' || tag.length > 512) return null;
  try {
    const decoded = Buffer.from(tag, 'base64url').toString('utf8');
    const parsed = new URL(decoded);
    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.origin === decoded) {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

export function toProxiedUrl(targetUrl: string, proxyTicket?: string): string {
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      const q = `/api/browser/proxy?url=${encodeURIComponent(targetUrl)}`;
      return proxyTicket ? `${q}&__proxy_ticket=${encodeURIComponent(proxyTicket)}` : q;
    }
    const tag = encodeProxyOrigin(parsed.origin);
    const pathAndQuery = `${parsed.pathname || '/'}${parsed.search || ''}${parsed.hash || ''}`;
    if (proxyTicket) {
      return `/api/browser/pt/${encodeURIComponent(proxyTicket)}/${tag}${pathAndQuery}`;
    }
    return `/api/browser/p/${tag}${pathAndQuery}`;
  } catch {
    const q = `/api/browser/proxy?url=${encodeURIComponent(targetUrl)}`;
    return proxyTicket ? `${q}&__proxy_ticket=${encodeURIComponent(proxyTicket)}` : q;
  }
}

function resolveAndProxyAttr(rawVal: string, baseUrl: string, proxyTicket?: string): string {
  const trimmed = rawVal.trim();
  if (
    !trimmed ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('javascript:') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('tel:') ||
    trimmed.startsWith('/api/browser/proxy') ||
    trimmed.startsWith('/api/browser/p/') ||
    trimmed.startsWith('/api/browser/pt/')
  ) {
    return rawVal;
  }
  try {
    const abs = new URL(trimmed, baseUrl).toString();
    if (!abs.startsWith('http://') && !abs.startsWith('https://')) {
      return rawVal;
    }
    return toProxiedUrl(abs, proxyTicket);
  } catch {
    return rawVal;
  }
}

function rewriteSrcset(rawVal: string, baseUrl: string, proxyTicket?: string): string {
  return rawVal
    .split(',')
    .map((part) => {
      const pieces = part.trim().split(/\s+/);
      if (!pieces[0]) return part;
      pieces[0] = resolveAndProxyAttr(pieces[0], baseUrl, proxyTicket);
      return pieces.join(' ');
    })
    .join(', ');
}

function rewriteJsGlobalLocationRefs(jsCode: string): string {
  let out = jsCode.replace(/\b(?:window|document|self|globalThis)\.location\s*=\s*/g, 'window.__ojLocation.href=');
  out = out.replace(/(?<![.\w$])(?:window|document|self|globalThis)\.location\b/g, 'window.__ojLocation');
  return out;
}

function buildInjectedBridgeScript(finalUrl: string, proxyTicket?: string): string {
  const safeBaseJson = JSON.stringify(finalUrl);
  const safeTicketJson = JSON.stringify(proxyTicket || '');
  return `<script data-openjarvis-proxy="true">
(function() {
  var TARGET_URL = ${safeBaseJson};
  var PROXY_TICKET = ${safeTicketJson};
  var TARGET_ORIGIN = (function() { try { return new URL(TARGET_URL).origin; } catch (e) { return ''; } })();

  function encodeOriginTag(origin) {
    try {
      var bytes = new TextEncoder().encode(origin);
      var bin = '';
      for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
    } catch (e) {
      return '';
    }
  }

  function decodeOriginTag(tag) {
    try {
      var b64 = tag.replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      var bin = atob(b64);
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder().decode(bytes);
    } catch (e) {
      return '';
    }
  }

  function extractRealTargetFromLocation(href) {
    try {
      var u = new URL(href);
      if (u.pathname.indexOf('/api/browser/pt/') === 0) {
        var ptRest = u.pathname.slice('/api/browser/pt/'.length);
        var ptFirstSlash = ptRest.indexOf('/');
        if (ptFirstSlash >= 0) {
          if (!PROXY_TICKET) {
            try { PROXY_TICKET = decodeURIComponent(ptRest.slice(0, ptFirstSlash)); } catch (e) {}
          }
          var afterTicket = ptRest.slice(ptFirstSlash + 1);
          var tagSlash = afterTicket.indexOf('/');
          var ptTag = tagSlash >= 0 ? afterTicket.slice(0, tagSlash) : afterTicket;
          var ptSub = tagSlash >= 0 ? afterTicket.slice(tagSlash) : '/';
          var ptDecoded = decodeOriginTag(ptTag);
          if (ptDecoded) {
            return ptDecoded + ptSub + (u.search || '') + (u.hash || '');
          }
        }
      }
      if (u.pathname.indexOf('/api/browser/p/') === 0) {
        var rest = u.pathname.slice('/api/browser/p/'.length);
        var slashIdx = rest.indexOf('/');
        var tag = slashIdx >= 0 ? rest.slice(0, slashIdx) : rest;
        var subPath = slashIdx >= 0 ? rest.slice(slashIdx) : '/';
        var decodedOrigin = decodeOriginTag(tag);
        if (decodedOrigin) {
          return decodedOrigin + subPath + (u.search || '') + (u.hash || '');
        }
      }
      var paramUrl = u.searchParams.get('url');
      if (paramUrl) return paramUrl;
      return TARGET_URL;
    } catch (e) {
      return TARGET_URL;
    }
  }

  function toPathProxiedUrl(absUrl) {
    try {
      var parsed = new URL(absUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return absUrl;
      var tag = encodeOriginTag(parsed.origin);
      if (!tag) {
        var fallback = '/api/browser/proxy?url=' + encodeURIComponent(parsed.toString());
        return PROXY_TICKET ? fallback + '&__proxy_ticket=' + encodeURIComponent(PROXY_TICKET) : fallback;
      }
      var pathSuffix = (parsed.pathname || '/') + (parsed.search || '') + (parsed.hash || '');
      if (PROXY_TICKET) {
        return '/api/browser/pt/' + encodeURIComponent(PROXY_TICKET) + '/' + tag + pathSuffix;
      }
      return '/api/browser/p/' + tag + pathSuffix;
    } catch (e) {
      var rawFallback = '/api/browser/proxy?url=' + encodeURIComponent(absUrl);
      return PROXY_TICKET ? rawFallback + '&__proxy_ticket=' + encodeURIComponent(PROXY_TICKET) : rawFallback;
    }
  }

  function resolveTarget(inputUrl) {
    if (typeof inputUrl !== 'string') return inputUrl;
    var trimmed = inputUrl.trim();
    if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:') || trimmed.startsWith('#') || trimmed.startsWith('javascript:') || trimmed.startsWith('mailto:') || trimmed.startsWith('tel:')) {
      return trimmed;
    }
    if (
      trimmed.indexOf('/api/browser/proxy') === 0 ||
      trimmed.indexOf('/api/browser/p/') === 0 ||
      trimmed.indexOf('/api/browser/pt/') === 0 ||
      (location.origin && (
        trimmed.indexOf(location.origin + '/api/browser/proxy') === 0 ||
        trimmed.indexOf(location.origin + '/api/browser/p/') === 0 ||
        trimmed.indexOf(location.origin + '/api/browser/pt/') === 0
      ))
    ) {
      return trimmed;
    }
    try {
      if (trimmed.indexOf(location.origin) === 0 && TARGET_ORIGIN && location.origin !== TARGET_ORIGIN) {
        var rel = trimmed.slice(location.origin.length) || '/';
        return toPathProxiedUrl(new URL(rel, TARGET_URL).toString());
      }
      var abs = new URL(trimmed, TARGET_URL).toString();
      if (abs.indexOf('http://') === 0 || abs.indexOf('https://') === 0) {
        return toPathProxiedUrl(abs);
      }
      return trimmed;
    } catch (e) {
      return trimmed;
    }
  }

  function getParsedTargetUrl() {
    try { return new URL(TARGET_URL); } catch (e) { return new URL('https://localhost/'); }
  }

  // Safe facade for window.location / document.location inside proxied SPAs (React Router, Inertia, AnyChat)
  var locationFacade = {
    get href() { return TARGET_URL; },
    set href(val) {
      var next = resolveTarget(String(val || ''));
      if (next) window.location.href = next;
    },
    get origin() { return getParsedTargetUrl().origin; },
    get protocol() { return getParsedTargetUrl().protocol; },
    get host() { return getParsedTargetUrl().host; },
    get hostname() { return getParsedTargetUrl().hostname; },
    get port() { return getParsedTargetUrl().port; },
    get pathname() { return getParsedTargetUrl().pathname; },
    get search() { return getParsedTargetUrl().search; },
    get hash() { return getParsedTargetUrl().hash; },
    assign: function(val) {
      var next = resolveTarget(String(val || ''));
      if (next) window.location.assign(next);
    },
    replace: function(val) {
      var next = resolveTarget(String(val || ''));
      if (next) window.location.replace(next);
    },
    reload: function() {
      window.location.reload();
    },
    toString: function() { return TARGET_URL; },
    valueOf: function() { return TARGET_URL; }
  };
  try {
    window.__ojLocation = locationFacade;
  } catch (e) {}

  function updateVirtualUrl(rawNextUrl) {
    try {
      var abs;
      if (typeof rawNextUrl === 'string' && (rawNextUrl.indexOf('/api/browser/pt/') === 0 || rawNextUrl.indexOf('/api/browser/p/') === 0 || rawNextUrl.indexOf('/api/browser/proxy') === 0)) {
        abs = extractRealTargetFromLocation(new URL(rawNextUrl, window.location.origin).toString());
      } else {
        abs = new URL(String(rawNextUrl || ''), TARGET_URL).toString();
      }
      TARGET_URL = abs;
      TARGET_ORIGIN = new URL(abs).origin;
      try {
        window.parent.postMessage({ type: 'JARVIS_URL_CHANGED', url: abs, title: document.title || '' }, window.location.origin);
      } catch (e) {}
      return toPathProxiedUrl(abs);
    } catch (e) {
      return rawNextUrl;
    }
  }

  // Wrap History.prototype.pushState / replaceState so React Router & Inertia stay inside the proxy path
  try {
    var origPush = History.prototype.pushState;
    var origReplace = History.prototype.replaceState;
    History.prototype.pushState = function(state, title, url) {
      var rewritten = url !== undefined && url !== null ? updateVirtualUrl(String(url)) : url;
      var ret = origPush.call(this, state, title, rewritten);
      setTimeout(function() {
        try { window.parent.postMessage(scanPageDom(), window.location.origin); } catch (e) {}
      }, 280);
      return ret;
    };
    History.prototype.replaceState = function(state, title, url) {
      var rewritten = url !== undefined && url !== null ? updateVirtualUrl(String(url)) : url;
      var ret = origReplace.call(this, state, title, rewritten);
      setTimeout(function() {
        try { window.parent.postMessage(scanPageDom(), window.location.origin); } catch (e) {}
      }, 280);
      return ret;
    };
  } catch (e) {}

  // Patch fetch so SPA API requests stay inside the authenticated proxy session
  var origFetch = window.fetch ? window.fetch.bind(window) : null;
  if (origFetch) {
    window.__ojNativeFetch = origFetch;
    try {
      var wrappedFetch = function(input, init) {
        try {
          var nextInit = init ? Object.assign({}, init) : {};
          var hdrs = new Headers(nextInit.headers || (typeof input !== 'string' && input && input.headers ? input.headers : undefined));
          hdrs.set('X-OJ-Page-Url', TARGET_URL);
          nextInit.headers = hdrs;
          nextInit.credentials = 'include';
          if (typeof input === 'string') {
            return origFetch(resolveTarget(input), nextInit);
          }
          if (input && typeof input.url === 'string') {
            var nextUrl = resolveTarget(input.url);
            if (nextUrl !== input.url) {
              var cloned = new Request(nextUrl, input);
              return origFetch(cloned, nextInit);
            }
            return origFetch(input, nextInit);
          }
        } catch (e) {}
        return origFetch(input, init);
      };
      Object.defineProperty(window, 'fetch', {
        configurable: true,
        writable: true,
        value: wrappedFetch
      });
    } catch (e) {}
  }

  // Patch XMLHttpRequest (used by Axios on AnyChat & ViralDashboard Inertia)
  try {
    var origOpen = XMLHttpRequest.prototype.open;
    var origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function(method, url) {
      var args = Array.prototype.slice.call(arguments);
      if (typeof url === 'string') {
        args[1] = resolveTarget(url);
      }
      this.__ojProxied = true;
      return origOpen.apply(this, args);
    };
    XMLHttpRequest.prototype.send = function(body) {
      if (this.__ojProxied) {
        try { this.setRequestHeader('X-OJ-Page-Url', TARGET_URL); } catch (e) {}
      }
      return origSend.call(this, body);
    };
  } catch (e) {}

  // Keep dynamic <form> submissions inside the proxy
  try {
    document.addEventListener('submit', function(ev) {
      var frm = ev.target;
      if (frm && frm.tagName === 'FORM') {
        var rawAct = frm.getAttribute('action') || TARGET_URL;
        var proxiedAct = resolveTarget(rawAct);
        if (proxiedAct) frm.setAttribute('action', proxiedAct);
      }
    }, true);
  } catch (e) {}

  // Patch window.open and guard third-party Service Workers inside the proxy frame
  try {
    window.open = function(url) {
      if (typeof url === 'string' && url.trim()) {
        var proxied = resolveTarget(url);
        if (proxied && (proxied.indexOf('/api/browser/pt/') === 0 || proxied.indexOf('/api/browser/p/') === 0 || proxied.indexOf('/api/browser/proxy') === 0)) {
          window.location.href = proxied;
          return window;
        }
      }
      return null;
    };
    if (navigator && navigator.serviceWorker && typeof navigator.serviceWorker.register === 'function') {
      try {
        Object.defineProperty(navigator.serviceWorker, 'register', {
          configurable: true,
          value: function() { return Promise.reject(new Error('ServiceWorker registration bypassed in Jarvis Proxy')); }
        });
      } catch (e) {}
    }
    function patchSrcSetter(Proto, prop) {
      try {
        if (!Proto) return;
        var desc = Object.getOwnPropertyDescriptor(Proto, prop);
        if (desc && desc.set && desc.configurable) {
          Object.defineProperty(Proto, prop, {
            configurable: true,
            enumerable: desc.enumerable,
            get: desc.get,
            set: function(v) {
              return desc.set.call(this, typeof v === 'string' ? resolveTarget(v) : v);
            }
          });
        }
      } catch (e) {}
    }
    patchSrcSetter(window.HTMLScriptElement && HTMLScriptElement.prototype, 'src');
    patchSrcSetter(window.HTMLLinkElement && HTMLLinkElement.prototype, 'href');
    patchSrcSetter(window.HTMLImageElement && HTMLImageElement.prototype, 'src');
    patchSrcSetter(window.HTMLIFrameElement && HTMLIFrameElement.prototype, 'src');
    patchSrcSetter(window.HTMLFormElement && HTMLFormElement.prototype, 'action');
    var origSetAttr = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function(name, value) {
      var lname = String(name || '').toLowerCase();
      if ((lname === 'src' || lname === 'href' || lname === 'action') && typeof value === 'string') {
        return origSetAttr.call(this, name, resolveTarget(value));
      }
      return origSetAttr.call(this, name, value);
    };
  } catch (e) {}

  function scanPageDom() {
    var forms = [];
    var formEls = Array.prototype.slice.call(document.querySelectorAll('form')).slice(0, 12);
    formEls.forEach(function(frm) {
      var flds = [];
      var inputs = Array.prototype.slice.call(frm.querySelectorAll('input, textarea, select')).slice(0, 30);
      inputs.forEach(function(el) {
        var tag = el.tagName.toLowerCase();
        var type = (el.getAttribute('type') || (tag === 'textarea' ? 'textarea' : tag)).toLowerCase();
        if (type === 'hidden') return;
        var labelText = '';
        if (el.id) {
          var lbl = document.querySelector('label[for="' + el.id.replace(/"/g, '') + '"]');
          if (lbl) labelText = (lbl.textContent || '').trim();
        }
        if (!labelText) {
          var parentLbl = el.closest('label');
          if (parentLbl) labelText = (parentLbl.textContent || '').trim();
        }
        flds.push({
          tag: tag,
          name: el.getAttribute('name') || '',
          id: el.id || '',
          type: type,
          label: (labelText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('name') || el.id || type).slice(0, 120),
          placeholder: (el.getAttribute('placeholder') || '').slice(0, 120),
          required: Boolean(el.required),
          value: typeof el.value === 'string' ? (type === 'password' ? '***' : el.value.slice(0, 120)) : ''
        });
      });
      if (flds.length > 0) {
        forms.push({
          action: frm.getAttribute('action') || TARGET_URL,
          method: (frm.getAttribute('method') || 'GET').toUpperCase(),
          fields: flds,
          submitLabel: 'Submit'
        });
      }
    });

    if (forms.length === 0) {
      var standalone = Array.prototype.slice.call(document.querySelectorAll('input, textarea, select')).slice(0, 30);
      var standaloneFields = [];
      standalone.forEach(function(el) {
        var tag = el.tagName.toLowerCase();
        var type = (el.getAttribute('type') || tag).toLowerCase();
        if (type === 'hidden') return;
        standaloneFields.push({
          tag: tag,
          name: el.getAttribute('name') || '',
          id: el.id || '',
          type: type,
          label: (el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('name') || el.id || type).slice(0, 120),
          placeholder: (el.getAttribute('placeholder') || '').slice(0, 120),
          required: Boolean(el.required),
          value: typeof el.value === 'string' ? (type === 'password' ? '***' : el.value.slice(0, 120)) : ''
        });
      });
      if (standaloneFields.length > 0) {
        forms.push({ action: TARGET_URL, method: 'SPA', fields: standaloneFields, submitLabel: 'Apply' });
      }
    }

    var bodyText = document.body ? (document.body.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 2500) : '';
    return {
      type: 'JARVIS_PAGE_SNAPSHOT',
      url: TARGET_URL || extractRealTargetFromLocation(window.location.href),
      title: document.title || '',
      forms: forms,
      textSnippet: bodyText
    };
  }

  function setNativeValue(el, val) {
    var proto = el.tagName === 'TEXTAREA'
      ? HTMLTextAreaElement.prototype
      : el.tagName === 'SELECT'
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
    var desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) {
      desc.set.call(el, val);
    } else {
      el.value = val;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function fillFields(items) {
    var filledCount = 0;
    (items || []).forEach(function(item) {
      var val = item && typeof item.value === 'string' ? item.value : '';
      if (!val) return;
      var target = null;
      if (item.selector) {
        try { target = document.querySelector(item.selector); } catch (e) {}
      }
      if (!target && item.label) {
        var needle = String(item.label).toLowerCase();
        var candidates = Array.prototype.slice.call(document.querySelectorAll('input, textarea, select'));
        target = candidates.find(function(el) {
          var haystack = [
            el.getAttribute('name') || '',
            el.id || '',
            el.getAttribute('placeholder') || '',
            el.getAttribute('aria-label') || ''
          ].join(' ').toLowerCase();
          return haystack.indexOf(needle) >= 0;
        }) || null;
      }
      if (target) {
        setNativeValue(target, val);
        filledCount += 1;
      }
    });
    return filledCount;
  }

  window.addEventListener('message', function(ev) {
    if (ev.origin !== window.location.origin || !ev.data || typeof ev.data !== 'object') return;
    if (ev.data.type === 'JARVIS_SCAN_PAGE') {
      try {
        window.parent.postMessage(scanPageDom(), window.location.origin);
      } catch (e) {}
    } else if (ev.data.type === 'JARVIS_FILL_FIELDS') {
      var count = fillFields(ev.data.fields);
      try {
        window.parent.postMessage({ type: 'JARVIS_FILL_RESULT', filledCount: count }, window.location.origin);
      } catch (e) {}
    }
  });

  window.addEventListener('load', function() {
    setTimeout(function() {
      try {
        window.parent.postMessage(scanPageDom(), window.location.origin);
      } catch (e) {}
    }, 350);
  });
})();
</script>`;
}

function rewriteHtmlForProxy(html: string, finalUrl: string, proxyTicket?: string): string {
  let out = html;

  // Strip CSP, X-Frame-Options meta tags, <base>, and integrity attributes that break proxied rewriting
  out = out.replace(/<meta[^>]+http-equiv\s*=\s*["']?\s*(?:content-security-policy|x-frame-options)\s*["']?[^>]*>/gi, '');
  out = out.replace(/<base\b[^>]*>/gi, '');
  out = out.replace(/\s+integrity\s*=\s*("[^"]*"|'[^']*')/gi, '');

  // Rewrite src, href, action attributes cleanly to path-based /api/browser/pt/<ticket>/<originTag>/...
  out = out.replace(
    /\b(src|href|action)\s*=\s*("([^"]*)"|'([^']*)')/gi,
    (_full, attrName: string, _quoted: string, dqVal?: string, sqVal?: string) => {
      const val = dqVal !== undefined ? dqVal : (sqVal || '');
      const rewritten = resolveAndProxyAttr(val, finalUrl, proxyTicket);
      const quote = dqVal !== undefined ? '"' : "'";
      return `${attrName}=${quote}${rewritten}${quote}`;
    },
  );

  // Rewrite srcset
  out = out.replace(
    /\bsrcset\s*=\s*("([^"]*)"|'([^']*)')/gi,
    (_full, _quoted: string, dqVal?: string, sqVal?: string) => {
      const val = dqVal !== undefined ? dqVal : (sqVal || '');
      const rewritten = rewriteSrcset(val, finalUrl, proxyTicket);
      const quote = dqVal !== undefined ? '"' : "'";
      return `srcset=${quote}${rewritten}${quote}`;
    },
  );

  // Rewrite inline executable <script> global location references (skipping JSON/importmap blocks)
  out = out.replace(
    /(<script\b([^>]*)>)([\s\S]*?)(<\/script>)/gi,
    (full, openTag: string, attrs: string, body: string, closeTag: string) => {
      if (/\bsrc\s*=|\btype\s*=\s*["']?(?:application\/ld\+json|application\/json|importmap)["']?/i.test(attrs)) {
        return full;
      }
      if (!body.trim()) return full;
      return `${openTag}${rewriteJsGlobalLocationRefs(body)}${closeTag}`;
    },
  );

  const bridge = buildInjectedBridgeScript(finalUrl, proxyTicket);
  if (/<head\b[^>]*>/i.test(out)) {
    out = out.replace(/<head\b[^>]*>/i, (m) => `${m}\n${bridge}`);
  } else {
    out = `${bridge}\n${out}`;
  }
  return out;
}

function rewriteCssForProxy(css: string, finalUrl: string, proxyTicket?: string): string {
  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (_m, q: string, rawUrl: string) => {
    const proxied = resolveAndProxyAttr(rawUrl, finalUrl, proxyTicket);
    return `url(${q}${proxied}${q})`;
  });
}

const FORWARDABLE_REQUEST_HEADERS = [
  'authorization',
  'x-csrf-token',
  'x-xsrf-token',
  'x-requested-with',
  'x-inertia',
  'x-inertia-version',
  'x-inertia-partial-data',
  'x-inertia-partial-except',
  'x-inertia-partial-component',
  'x-api-key',
  'x-client-version',
  'x-timezone',
];

async function executeBrowserProxy(
  req: Request,
  res: Response,
  userKey: string,
  rawTarget: string,
  activeProxyTicket?: string,
) {
  let currentUrl: URL;
  try {
    currentUrl = await validatePublicHttpUrl(rawTarget);
    currentUrl.searchParams.delete('__proxy_ticket');
  } catch (err: unknown) {
    return res.status(400).json({
      error: err instanceof Error ? err.message : 'Invalid target URL.',
    });
  }

  let pageUrlOrigin: string | null = null;
  let pageUrlHref: string | null = null;
  const pageUrlHeader = req.get('x-oj-page-url');
  if (pageUrlHeader) {
    try {
      const parsedPage = await validatePublicHttpUrl(pageUrlHeader);
      pageUrlOrigin = parsedPage.origin;
      pageUrlHref = parsedPage.href;
    } catch {
      // ignore invalid x-oj-page-url
    }
  }

  const method = (req.method || 'GET').toUpperCase();
  const forwardHeaders: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    Accept: req.get('accept') || 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': req.get('accept-language') || 'en-US,en;q=0.9',
    Origin: pageUrlOrigin || currentUrl.origin,
    Referer: pageUrlHref || currentUrl.href,
  };

  for (const hName of FORWARDABLE_REQUEST_HEADERS) {
    const val = req.get(hName);
    if (val) {
      forwardHeaders[hName] = val;
    }
  }

  const incomingContentType = req.get('content-type');
  if (incomingContentType) {
    forwardHeaders['Content-Type'] = incomingContentType;
  }

  let bodyBuffer: Buffer | undefined;
  if (method !== 'GET' && method !== 'HEAD') {
    if (Buffer.isBuffer(req.body)) {
      bodyBuffer = req.body;
    } else if (typeof req.body === 'string') {
      bodyBuffer = Buffer.from(req.body, 'utf8');
    } else if (req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0) {
      if (incomingContentType?.includes('application/x-www-form-urlencoded')) {
        const sp = new URLSearchParams();
        for (const [k, v] of Object.entries(req.body as Record<string, unknown>)) {
          sp.set(k, String(v ?? ''));
        }
        bodyBuffer = Buffer.from(sp.toString(), 'utf8');
      } else {
        bodyBuffer = Buffer.from(JSON.stringify(req.body), 'utf8');
        if (!forwardHeaders['Content-Type']) {
          forwardHeaders['Content-Type'] = 'application/json';
        }
      }
    }
  }

  try {
    let activeUrl = currentUrl;
    let upstream: globalThis.Response | null = null;
    let activeMethod = method;
    let activeBody = bodyBuffer;

    for (let hop = 0; hop < 6; hop += 1) {
      const matchedCookies = getMatchingCookiesForUrl(userKey, activeUrl);
      const cookieHeader = matchedCookies.map((c) => `${c.name}=${c.value}`).join('; ');
      const hopHeaders: Record<string, string> = {
        ...forwardHeaders,
        Origin: pageUrlOrigin || activeUrl.origin,
        Referer: pageUrlHref || activeUrl.href,
      };
      if (cookieHeader) {
        hopHeaders.Cookie = cookieHeader;
      } else {
        delete hopHeaders.Cookie;
      }

      // Auto-supply X-XSRF-TOKEN from server-side CookieJar on state-changing requests (Laravel/Inertia/SPA)
      if (
        activeMethod !== 'GET' &&
        activeMethod !== 'HEAD' &&
        !hopHeaders['x-xsrf-token'] &&
        !hopHeaders['X-XSRF-TOKEN']
      ) {
        const xsrf = matchedCookies.find((c) => c.name.toUpperCase() === 'XSRF-TOKEN');
        if (xsrf?.value) {
          try {
            hopHeaders['X-XSRF-TOKEN'] = decodeURIComponent(xsrf.value);
          } catch {
            hopHeaders['X-XSRF-TOKEN'] = xsrf.value;
          }
        }
      }

      upstream = await fetch(activeUrl.toString(), {
        method: activeMethod,
        headers: hopHeaders,
        body: activeMethod !== 'GET' && activeMethod !== 'HEAD' ? (activeBody as unknown as BodyInit) : undefined,
        redirect: 'manual',
        signal: AbortSignal.timeout(20_000),
      });

      storeResponseCookies(userKey, activeUrl, upstream.headers);

      if (upstream.status >= 300 && upstream.status < 400) {
        const loc = upstream.headers.get('location');
        if (!loc) break;
        const resolved = new URL(loc, activeUrl.toString()).toString();
        activeUrl = await validatePublicHttpUrl(resolved);
        if (upstream.status === 301 || upstream.status === 302 || upstream.status === 303) {
          activeMethod = 'GET';
          activeBody = undefined;
        }
        continue;
      }
      break;
    }

    if (!upstream) {
      return res.status(502).json({ error: 'Upstream proxy failed to respond.' });
    }

    const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
    const lowerCt = contentType.toLowerCase();

    // Mint or reuse an HMAC proxy ticket so rewritten HTML/CSS subresources work with zero cookies
    const effectiveTicket = activeProxyTicket || issueProxyTicket(userKey).ticket;

    // Forward Inertia / SPA navigation headers cleanly
    const xInertia = upstream.headers.get('x-inertia');
    if (xInertia) res.setHeader('X-Inertia', xInertia);
    const xInertiaVer = upstream.headers.get('x-inertia-version');
    if (xInertiaVer) res.setHeader('X-Inertia-Version', xInertiaVer);
    const xInertiaLoc = upstream.headers.get('x-inertia-location');
    if (xInertiaLoc) {
      res.setHeader('X-Inertia-Location', resolveAndProxyAttr(xInertiaLoc, activeUrl.toString(), effectiveTicket));
    }

    res.setHeader('X-Proxied-Final-Url', activeUrl.toString());
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', contentType);

    if (lowerCt.includes('text/html') || lowerCt.includes('application/xhtml+xml')) {
      const existingCookies = String(req.headers.cookie || '');
      if (!existingCookies.includes(`${PROXY_TICKET_COOKIE}=`)) {
        setProxyTicketCookie(res, req, effectiveTicket);
      }
      const rawHtml = await upstream.text();
      const rewritten = rewriteHtmlForProxy(rawHtml, activeUrl.toString(), effectiveTicket);
      return res.status(upstream.status).send(rewritten);
    }

    if (lowerCt.includes('text/css')) {
      const rawCss = await upstream.text();
      const rewritten = rewriteCssForProxy(rawCss, activeUrl.toString(), effectiveTicket);
      return res.status(upstream.status).send(rewritten);
    }

    if (
      lowerCt.includes('javascript') ||
      lowerCt.includes('ecmascript')
    ) {
      const rawJs = await upstream.text();
      return res.status(upstream.status).send(rewriteJsGlobalLocationRefs(rawJs));
    }

    const arrayBuf = await upstream.arrayBuffer();
    return res.status(upstream.status).send(Buffer.from(arrayBuf));
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unable to proxy requested page.';
    return res
      .status(502)
      .type('text/html')
      .send(
        `<!doctype html><html><body style="font-family:system-ui;padding:24px;background:#0f172a;color:#e2e8f0"><h3>In-App Proxy Connection Notice</h3><p>${msg.replace(/</g, '&lt;')}</p><p style="opacity:0.75;font-size:13px">Target: ${currentUrl.toString().replace(/</g, '&lt;')}</p></body></html>`,
      );
  }
}

export async function handleBrowserProxyRequest(
  req: Request,
  res: Response,
  userKey: string,
  activeProxyTicket?: string,
) {
  const rawTarget = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  if (!rawTarget) {
    return res.status(400).json({ error: 'Missing url query parameter.' });
  }
  return executeBrowserProxy(req, res, userKey, rawTarget, activeProxyTicket);
}

export async function handleBrowserPathProxyRequest(
  req: Request,
  res: Response,
  userKey: string,
  activeProxyTicket?: string,
) {
  const originTag = String(req.params.originTag || '').trim();
  const decodedOrigin = decodeProxyOrigin(originTag);
  if (!decodedOrigin) {
    return res.status(400).json({ error: 'Invalid proxy origin encoding.' });
  }
  const subPath = req.url && req.url.startsWith('/') ? req.url : `/${req.url || ''}`;
  const rawTarget = `${decodedOrigin}${subPath}`;
  return executeBrowserProxy(req, res, userKey, rawTarget, activeProxyTicket);
}
