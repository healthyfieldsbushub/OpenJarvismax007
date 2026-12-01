/**
 * Encodes an origin (e.g. "https://app.anychat.one") into UTF-8 base64url
 * matching Node's `Buffer.from(origin, 'utf8').toString('base64url')`
 * in `browser-proxy.ts`.
 */
export function encodeProxyOrigin(origin: string): string {
  const bytes = new TextEncoder().encode(origin);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Converts an absolute http(s) URL into the path-based in-app browser proxy URL:
 * `/api/browser/pt/<ticket>/<base64urlOrigin><pathname><search><hash>` (cookie-independent),
 * or `/api/browser/p/<base64urlOrigin><pathname><search><hash>` when no ticket is supplied.
 */
export function toBrowserProxySrc(targetUrl: string, proxyTicket?: string | null): string {
  const appendTicketQuery = (urlPath: string) => {
    if (!proxyTicket) return urlPath;
    const hashIdx = urlPath.indexOf('#');
    const basePart = hashIdx >= 0 ? urlPath.slice(0, hashIdx) : urlPath;
    const hashPart = hashIdx >= 0 ? urlPath.slice(hashIdx) : '';
    const sep = basePart.includes('?') ? '&' : '?';
    return `${basePart}${sep}__proxy_ticket=${encodeURIComponent(proxyTicket)}${hashPart}`;
  };

  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return appendTicketQuery(`/api/browser/proxy?url=${encodeURIComponent(targetUrl)}`);
    }
    const tag = encodeProxyOrigin(parsed.origin);
    const pathAndQuery = `${parsed.pathname || '/'}${parsed.search || ''}${parsed.hash || ''}`;
    if (proxyTicket) {
      return `/api/browser/pt/${encodeURIComponent(proxyTicket)}/${tag}${pathAndQuery}`;
    }
    return `/api/browser/p/${tag}${pathAndQuery}`;
  } catch {
    return appendTicketQuery(`/api/browser/proxy?url=${encodeURIComponent(targetUrl)}`);
  }
}
