import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { getWebhookKnowledgeChunksForIndexer } from './webhook-knowledge.ts';

export interface KnowledgeBaseChunk {
  id: string;
  kbId: string;
  url: string;
  title: string;
  content: string;
  indexedAt: string;
}

export interface KnowledgeBaseRecord {
  id: string;
  url: string;
  domain: string;
  title: string;
  category: string;
  description: string;
  status: 'ready' | 'synced' | 'error';
  lastSyncedAt: string | null;
  httpStatus: number | null;
  error: string | null;
  chunkCount: number;
  chunks: KnowledgeBaseChunk[];
}

export interface DefaultKnowledgeBaseSeed {
  id: string;
  url: string;
  title: string;
  category: string;
  description: string;
}

const DEFAULT_KNOWLEDGE_BASES: DefaultKnowledgeBaseSeed[] = [
  {
    id: 'kb-livingculturehealth',
    url: 'https://livingculturehealth.company/',
    title: 'Living Culture Health',
    category: 'Health & Wellness',
    description: 'Living Culture Health company portal, probiotic & wellness product knowledge base.',
  },
  {
    id: 'kb-purelyhealthnutra',
    url: 'https://purelyhealthnutra.company/',
    title: 'Purely Health Nutra',
    category: 'Nutraceuticals',
    description: 'Purely Health Nutra supplements, formulations, and nutraceutical reference knowledge base.',
  },
  {
    id: 'kb-dragonfruitafrica',
    url: 'https://dragonfruitafrica.company/',
    title: 'Dragon Fruit Africa',
    category: 'Agri-Export',
    description: 'Dragon Fruit Africa cultivation, export operations, and Southern African growers knowledge base.',
  },
  {
    id: 'kb-wonderfuldragonfruit',
    url: 'https://wonderfuldragonfruit.company/',
    title: 'Wonderful Dragon Fruit',
    category: 'Agriculture & Produce',
    description: 'Wonderful Dragon Fruit brand, orchards, varieties, and distribution knowledge base.',
  },
  {
    id: 'kb-proagri-sa-crm',
    url: 'https://proagri-sa-crm.company/',
    title: 'ProAgri SA CRM',
    category: 'Agri CRM & Operations',
    description: 'ProAgri South Africa CRM platform, grower relations, and ZAR commercial operations knowledge base.',
  },
  {
    id: 'kb-businessospro',
    url: 'https://businessospro.company/',
    title: 'BusinessOS Pro',
    category: 'Business Operating System',
    description: 'BusinessOS Pro enterprise workflows, SOPs, and business management platform knowledge base.',
  },
  {
    id: 'kb-marketplacehub',
    url: 'https://marketplacehub.company/',
    title: 'Marketplace Hub',
    category: 'E-Commerce & Marketplace',
    description: 'Marketplace Hub multi-vendor commerce, listings, and marketplace operations knowledge base.',
  },
  {
    id: 'kb-pixel-perfect',
    url: 'https://pixel-perfect.company/',
    title: 'Pixel Perfect',
    category: 'Design & Digital Studio',
    description: 'Pixel Perfect creative design, brand systems, and web engineering knowledge base.',
  },
  {
    id: 'kb-aetheraimusic',
    url: 'https://www.aetheraimusic.company/',
    title: 'Aether AI Music',
    category: 'AI Audio & Music',
    description: 'Aether AI Music catalog, audio production, and creative AI music platform knowledge base.',
  },
  {
    id: 'kb-thecourierguy',
    url: 'https://thecourierguy.co.za/',
    title: 'The Courier Guy',
    category: 'Logistics & Courier',
    description: 'The Courier Guy South Africa shipping rates, parcel tracking, and logistics knowledge base.',
  },
  {
    id: 'kb-pudo',
    url: 'https://mail.pudo-sa.co.za/what-is-pudo.php',
    title: 'Pudo Locker Service',
    category: 'Logistics & Locker Delivery',
    description: 'Pudo South Africa locker-to-locker delivery services, rates, and drop-off network knowledge base.',
  },
  {
    id: 'kb-aramex-clickway',
    url: 'https://aramex.co.za/services/click-way-couriers/',
    title: 'Aramex Click Way Couriers',
    category: 'Logistics & Shipping',
    description: 'Aramex South Africa Click Way courier services and shipping network knowledge base.',
  },
  {
    id: 'kb-junkmail',
    url: 'https://www.junkmail.co.za/',
    title: 'Junk Mail Classifieds',
    category: 'Classifieds & Marketplace',
    description: 'Junk Mail South Africa online classifieds, motor, property, and agricultural equipment listings knowledge base.',
  },
  {
    id: 'kb-hermes-mcp',
    url: 'https://hermes.mcpyourschool.uk/',
    title: 'Hermes MCP Portal',
    category: 'AI Agents & MCP',
    description: 'Hermes MCP server, Telegram bot bridge, and multi-agent AI protocol knowledge base.',
  },
];

// ---------------------------------------------------------------------------
// SSRF protection helpers
// ---------------------------------------------------------------------------

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a >= 224) return true; // multicast/reserved
  return false;
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::') return true;
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // unique local fc00::/7
  if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
    return true; // link-local fe80::/10
  }
  if (lower.startsWith('::ffff:')) {
    const mapped = lower.slice('::ffff:'.length);
    if (net.isIPv4(mapped)) return isPrivateOrReservedIpv4(mapped);
  }
  return false;
}

function isDisallowedIp(ip: string): boolean {
  const ver = net.isIP(ip);
  if (ver === 4) return isPrivateOrReservedIpv4(ip);
  if (ver === 6) return isPrivateOrReservedIpv6(ip);
  return true;
}

export async function validatePublicHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid URL format. Please provide a valid http:// or https:// URL.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// and https:// URLs are allowed.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Private, local, or internal hostnames are not allowed.');
  }

  if (net.isIP(host)) {
    if (isDisallowedIp(host)) {
      throw new Error('Private or loopback IP addresses are not allowed.');
    }
    return parsed;
  }

  let records: Array<{ address: string }>;
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new Error(`Could not resolve DNS for ${host}`);
  }

  if (!records.length) {
    throw new Error(`No DNS records found for ${host}`);
  }

  for (const rec of records) {
    if (isDisallowedIp(rec.address)) {
      throw new Error(`Host ${host} resolves to a restricted network address.`);
    }
  }

  return parsed;
}

// ---------------------------------------------------------------------------
// HTML text extraction & chunking
// ---------------------------------------------------------------------------

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'");
}

function extractReadableContent(html: string): {
  title: string;
  metaDescription: string;
  text: string;
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, ' ').trim() : '';

  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i) ||
    html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i);
  const metaDescription = descMatch ? decodeHtmlEntities(descMatch[1]).replace(/\s+/g, ' ').trim() : '';

  const stripped = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|iframe)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|li|h1|h2|h3|h4|h5|h6|section|article|br|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const text = decodeHtmlEntities(stripped)
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length >= 20)
    .join('\n\n')
    .slice(0, 24000);

  return { title, metaDescription, text };
}

function splitIntoChunks(text: string, maxChars = 900): string[] {
  if (!text.trim()) return [];
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const chunks: string[] = [];
  let current = '';

  for (const para of paragraphs) {
    if ((current + '\n\n' + para).trim().length > maxChars) {
      if (current.trim()) chunks.push(current.trim());
      if (para.length > maxChars) {
        for (let i = 0; i < para.length; i += maxChars) {
          chunks.push(para.slice(i, i + maxChars).trim());
        }
        current = '';
      } else {
        current = para;
      }
    } else {
      current = current ? `${current}\n\n${para}` : para;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks.slice(0, 24);
}

// ---------------------------------------------------------------------------
// Store & operations
// ---------------------------------------------------------------------------

const knowledgeBases = new Map<string, KnowledgeBaseRecord>();

function createInitialRecord(seed: DefaultKnowledgeBaseSeed): KnowledgeBaseRecord {
  const parsed = new URL(seed.url);
  const initialChunk: KnowledgeBaseChunk = {
    id: `${seed.id}-seed`,
    kbId: seed.id,
    url: seed.url,
    title: seed.title,
    content: `${seed.title} (${parsed.hostname}) — ${seed.description} Source URL: ${seed.url}`,
    indexedAt: new Date().toISOString(),
  };

  return {
    id: seed.id,
    url: seed.url,
    domain: parsed.hostname,
    title: seed.title,
    category: seed.category,
    description: seed.description,
    status: 'ready',
    lastSyncedAt: null,
    httpStatus: null,
    error: null,
    chunkCount: 1,
    chunks: [initialChunk],
  };
}

for (const seed of DEFAULT_KNOWLEDGE_BASES) {
  knowledgeBases.set(seed.id, createInitialRecord(seed));
}

// Seed built-in AI Webhook & Integration Knowledge Base (ViralDashboard, AnyChat, Dialora, Manus AI v2, Security, Routing)
const webhookKnowledgeChunks: KnowledgeBaseChunk[] = getWebhookKnowledgeChunksForIndexer().map((c) => ({
  id: c.id,
  kbId: 'kb-webhooks-ai-knowledge',
  url: c.url,
  title: c.title,
  content: c.content,
  indexedAt: new Date().toISOString(),
}));

knowledgeBases.set('kb-webhooks-ai-knowledge', {
  id: 'kb-webhooks-ai-knowledge',
  url: 'https://jarvis.mcpyourschool.uk/webhooks',
  domain: 'jarvis.mcpyourschool.uk',
  title: 'AI Webhook & Integration Knowledge Base',
  category: 'Webhooks & Security',
  description:
    'Authoritative signing specs, headers, replay guards, troubleshooting, and ZW/MZ/ZA routing rules for ViralDashboard, AnyChat, Dialora, and Manus AI v2 webhooks.',
  status: 'synced',
  lastSyncedAt: new Date().toISOString(),
  httpStatus: 200,
  error: null,
  chunkCount: webhookKnowledgeChunks.length,
  chunks: webhookKnowledgeChunks,
});

export function listKnowledgeBases() {
  return Array.from(knowledgeBases.values()).map(({ chunks, ...meta }) => ({
    ...meta,
    preview: chunks[0]?.content.slice(0, 260) || meta.description,
  }));
}

export function getKnowledgeBaseById(id: string): KnowledgeBaseRecord | undefined {
  return knowledgeBases.get(id);
}

export function getAllKnowledgeBaseChunks(): KnowledgeBaseChunk[] {
  const all: KnowledgeBaseChunk[] = [];
  for (const kb of knowledgeBases.values()) {
    all.push(...kb.chunks);
  }
  return all;
}

export async function addKnowledgeBaseUrl(rawUrl: string, title?: string, category?: string) {
  const parsed = await validatePublicHttpUrl(rawUrl);
  const normalizedUrl = parsed.toString();

  const existing = Array.from(knowledgeBases.values()).find((kb) => kb.url === normalizedUrl);
  if (existing) {
    return existing;
  }

  const id = `kb-${crypto.randomUUID().slice(0, 8)}`;
  const inferredTitle = title?.trim() || parsed.hostname.replace(/^www\./, '');
  const record: KnowledgeBaseRecord = {
    id,
    url: normalizedUrl,
    domain: parsed.hostname,
    title: inferredTitle,
    category: category?.trim() || 'Web Knowledge Base',
    description: `Indexed website source at ${normalizedUrl}`,
    status: 'ready',
    lastSyncedAt: null,
    httpStatus: null,
    error: null,
    chunkCount: 1,
    chunks: [
      {
        id: `${id}-seed`,
        kbId: id,
        url: normalizedUrl,
        title: inferredTitle,
        content: `${inferredTitle} (${parsed.hostname}) — Source URL: ${normalizedUrl}`,
        indexedAt: new Date().toISOString(),
      },
    ],
  };

  knowledgeBases.set(id, record);
  return record;
}

export function deleteKnowledgeBase(id: string): boolean {
  return knowledgeBases.delete(id);
}

async function safeFetchPublicHtml(targetUrl: string, maxRedirects = 3): Promise<{ status: number; html: string; finalUrl: string }> {
  let currentUrl = targetUrl;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const validated = await validatePublicHttpUrl(currentUrl);
    const res = await fetch(validated.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
      headers: {
        'User-Agent': 'OpenJarvis-KnowledgeIndexer/1.0 (+https://openjarvis.ai)',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) {
        return { status: res.status, html: '', finalUrl: validated.toString() };
      }
      currentUrl = new URL(loc, validated).toString();
      continue;
    }

    const reader = res.body?.getReader();
    if (!reader) {
      return { status: res.status, html: '', finalUrl: validated.toString() };
    }

    const decoder = new TextDecoder('utf-8');
    let collected = '';
    const maxBytes = 512 * 1024;
    let bytesRead = 0;

    while (bytesRead < maxBytes) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        bytesRead += value.byteLength;
        collected += decoder.decode(value, { stream: true });
      }
    }
    try {
      await reader.cancel();
    } catch {
      // ignore cancel errors
    }

    return { status: res.status, html: collected, finalUrl: validated.toString() };
  }

  throw new Error('Too many redirects while fetching URL.');
}

export async function syncKnowledgeBase(id: string): Promise<KnowledgeBaseRecord> {
  const kb = knowledgeBases.get(id);
  if (!kb) {
    throw new Error('Knowledge base not found');
  }

  if (id === 'kb-webhooks-ai-knowledge') {
    const now = new Date().toISOString();
    kb.chunks = getWebhookKnowledgeChunksForIndexer().map((c) => ({
      id: c.id,
      kbId: id,
      url: c.url,
      title: c.title,
      content: c.content,
      indexedAt: now,
    }));
    kb.chunkCount = kb.chunks.length;
    kb.status = 'synced';
    kb.httpStatus = 200;
    kb.error = null;
    kb.lastSyncedAt = now;
    return kb;
  }

  try {
    const { status, html, finalUrl } = await safeFetchPublicHtml(kb.url);
    kb.httpStatus = status;

    if (status >= 400) {
      kb.status = 'error';
      kb.error = `HTTP ${status} returned by ${kb.domain}`;
      kb.lastSyncedAt = new Date().toISOString();
      return kb;
    }

    const extracted = extractReadableContent(html);
    if (extracted.title && kb.title === kb.domain) {
      kb.title = extracted.title.slice(0, 120);
    }
    if (extracted.metaDescription) {
      kb.description = extracted.metaDescription.slice(0, 400);
    }

    const headerContext = [
      `Site: ${extracted.title || kb.title}`,
      `URL: ${finalUrl}`,
      extracted.metaDescription ? `Summary: ${extracted.metaDescription}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const bodyChunks = splitIntoChunks(extracted.text, 900);
    const now = new Date().toISOString();

    const nextChunks: KnowledgeBaseChunk[] =
      bodyChunks.length > 0
        ? bodyChunks.map((chunkText, idx) => ({
            id: `${kb.id}-c${idx + 1}`,
            kbId: kb.id,
            url: finalUrl,
            title: extracted.title || kb.title,
            content: idx === 0 ? `${headerContext}\n\n${chunkText}` : chunkText,
            indexedAt: now,
          }))
        : [
            {
              id: `${kb.id}-meta`,
              kbId: kb.id,
              url: finalUrl,
              title: extracted.title || kb.title,
              content: `${headerContext}\n\n${kb.description}`,
              indexedAt: now,
            },
          ];

    kb.chunks = nextChunks;
    kb.chunkCount = nextChunks.length;
    kb.status = 'synced';
    kb.error = null;
    kb.lastSyncedAt = now;
    return kb;
  } catch (err: unknown) {
    kb.status = 'error';
    kb.error = err instanceof Error ? err.message : 'Unable to reach website';
    kb.lastSyncedAt = new Date().toISOString();
    return kb;
  }
}

export async function syncAllKnowledgeBases() {
  const ids = Array.from(knowledgeBases.keys());
  await Promise.allSettled(ids.map((id) => syncKnowledgeBase(id)));
  return listKnowledgeBases();
}

export function searchKnowledgeBases(query: string, topK = 6) {
  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1);

  const allChunks = getAllKnowledgeBaseChunks();
  const scored = allChunks.map((chunk) => {
    const haystack = `${chunk.title} ${chunk.url} ${chunk.content}`.toLowerCase();
    let hits = 0;
    for (const term of terms) {
      if (haystack.includes(term)) hits += 1;
    }
    const score = terms.length > 0 ? Math.min(0.99, (hits / terms.length) * 0.95) : 0.5;
    return { chunk, score, hits };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored
    .filter((item) => (terms.length > 0 ? item.hits > 0 : true))
    .slice(0, topK)
    .map(({ chunk, score }) => ({
      id: chunk.id,
      kbId: chunk.kbId,
      title: chunk.title,
      url: chunk.url,
      content: chunk.content,
      score: Number(score.toFixed(3)),
      indexedAt: chunk.indexedAt,
    }));
}

export interface BrowserDetectedField {
  tag: 'input' | 'textarea' | 'select';
  name: string;
  id: string;
  type: string;
  label: string;
  placeholder: string;
  required: boolean;
  options?: string[];
}

export interface BrowserDetectedForm {
  action: string;
  method: string;
  fields: BrowserDetectedField[];
  submitLabel: string;
}

export interface BrowserPagePreview {
  url: string;
  finalUrl: string;
  httpStatus: number;
  contentType: string;
  canonicalUrl: string | null;
  title: string;
  description: string;
  embeddable: boolean;
  frameRestrictionReason: string | null;
  wordCount: number;
  readingTimeMin: number;
  detectedEndpoints: string[];
  detectedForms: BrowserDetectedForm[];
  headings: string[];
  paragraphs: string[];
  links: Array<{ text: string; href: string }>;
  fetchedAt: string;
}

/**
 * SSRF-protected page fetcher for the Jarvis App Browser's Reader/Preview mode.
 * Validates DNS + IP on every redirect hop, inspects X-Frame-Options / CSP frame-ancestors,
 * supports HTML, JSON, and plain-text technical docs, and returns sanitized plain-text metadata & links.
 */
export async function fetchPublicPagePreview(rawUrl: string): Promise<BrowserPagePreview> {
  let currentUrl = await validatePublicHttpUrl(rawUrl);
  if (currentUrl.protocol !== 'https:') {
    throw new Error('Jarvis Browser only loads secure https:// URLs.');
  }

  let res: Response | null = null;
  for (let hops = 0; hops < 4; hops++) {
    res = await fetch(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': 'OpenJarvis-Browser/1.0',
        Accept: 'text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.1',
      },
      signal: AbortSignal.timeout(10000),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) break;
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = await validatePublicHttpUrl(nextUrl);
      if (currentUrl.protocol !== 'https:') {
        throw new Error('Redirect target must use https://');
      }
      continue;
    }
    break;
  }

  if (!res) {
    throw new Error('Unable to reach target website.');
  }

  const contentType = (res.headers.get('content-type') || 'text/html').split(';')[0].trim().toLowerCase();
  const xfo = (res.headers.get('x-frame-options') || '').toLowerCase();
  const csp = (res.headers.get('content-security-policy') || '').toLowerCase();
  let embeddable = true;
  let frameRestrictionReason: string | null = null;

  if (xfo.includes('deny') || xfo.includes('sameorigin')) {
    embeddable = false;
    frameRestrictionReason = `Site sends X-Frame-Options: ${res.headers.get('x-frame-options')}`;
  } else if (csp.includes('frame-ancestors')) {
    const match = csp.match(/frame-ancestors\s+([^;]+)/i);
    const policy = match ? match[1].trim() : '';
    if (policy && !policy.includes('*')) {
      embeddable = false;
      frameRestrictionReason = `Site restricts embedding via CSP frame-ancestors (${policy.slice(0, 80)})`;
    }
  }

  const rawText = (await res.text()).slice(0, 350_000);
  const fetchedAt = new Date().toISOString();

  if (contentType.includes('json')) {
    embeddable = false;
    frameRestrictionReason = frameRestrictionReason || 'Structured JSON response rendered cleanly in Reader Mode';
    let pretty = rawText;
    try {
      pretty = JSON.stringify(JSON.parse(rawText), null, 2);
    } catch {
      // keep rawText
    }
    const paragraphs = pretty
      .split(/\n{2,}/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 40);
    const wordCount = pretty.split(/\s+/).filter(Boolean).length;
    return {
      url: rawUrl,
      finalUrl: currentUrl.toString(),
      httpStatus: res.status,
      contentType,
      canonicalUrl: null,
      title: `${currentUrl.hostname} — JSON Payload`,
      description: `Structured JSON endpoint (${paragraphs.length} block${paragraphs.length === 1 ? '' : 's'}).`,
      embeddable,
      frameRestrictionReason,
      wordCount,
      readingTimeMin: Math.max(1, Math.ceil(wordCount / 220)),
      detectedEndpoints: [],
      detectedForms: [],
      headings: [],
      paragraphs: paragraphs.length > 0 ? paragraphs : [pretty.slice(0, 6000)],
      links: [],
      fetchedAt,
    };
  }

  const extracted = extractReadableContent(rawText);

  const canonicalMatch =
    rawText.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i) ||
    rawText.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["']canonical["']/i);
  let canonicalUrl: string | null = null;
  if (canonicalMatch?.[1]) {
    try {
      const resolvedCanon = new URL(canonicalMatch[1].trim(), currentUrl);
      if (resolvedCanon.protocol === 'https:') canonicalUrl = resolvedCanon.toString();
    } catch {
      canonicalUrl = null;
    }
  }

  const headings: string[] = [];
  const headingRegex = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi;
  let hm: RegExpExecArray | null;
  while ((hm = headingRegex.exec(rawText)) !== null && headings.length < 25) {
    const clean = decodeHtmlEntities(hm[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (clean.length >= 2 && clean.length <= 160 && !headings.includes(clean)) {
      headings.push(clean);
    }
  }

  const links: Array<{ text: string; href: string }> = [];
  const linkRegex = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let lm: RegExpExecArray | null;
  const seenHrefs = new Set<string>();
  while ((lm = linkRegex.exec(rawText)) !== null && links.length < 40) {
    const rawHref = lm[1].trim();
    if (!rawHref || rawHref.startsWith('#') || /^(javascript|data|mailto|tel):/i.test(rawHref)) continue;
    try {
      const resolved = new URL(rawHref, currentUrl);
      if (resolved.protocol !== 'https:') continue;
      const hrefStr = resolved.toString();
      if (seenHrefs.has(hrefStr)) continue;
      seenHrefs.add(hrefStr);
      const label = decodeHtmlEntities(lm[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
      if (label.length >= 2) {
        links.push({ text: label.slice(0, 100), href: hrefStr });
      }
    } catch {
      // skip invalid links
    }
  }

  const paragraphs = extracted.text
    .split(/\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 24)
    .slice(0, 50);

  const detectedEndpoints: string[] = [];
  const endpointRx = /(?:^|[\s`"'])(?:GET|POST|PUT|PATCH|DELETE)?\s*(\/(?:v\d+|api|webhooks)\/[a-zA-Z0-9_./{}-]{2,80})/g;
  let em: RegExpExecArray | null;
  while ((em = endpointRx.exec(extracted.text)) !== null && detectedEndpoints.length < 20) {
    const ep = em[1].replace(/[.,;:'")]+$/, '');
    if (ep.length >= 4 && !detectedEndpoints.includes(ep)) {
      detectedEndpoints.push(ep);
    }
  }

  const wordCount = extracted.text.split(/\s+/).filter(Boolean).length;
  const readingTimeMin = Math.max(1, Math.ceil(wordCount / 220));

  // Extract forms & interactive fields safely (never includes values or passwords)
  const labelMap = new Map<string, string>();
  const labelRx = /<label\b[^>]*for=["']([^"']+)["'][^>]*>([\s\S]*?)<\/label>/gi;
  let lbMatch: RegExpExecArray | null;
  while ((lbMatch = labelRx.exec(rawText)) !== null) {
    const labelText = decodeHtmlEntities(lbMatch[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (labelText) labelMap.set(lbMatch[1], labelText.slice(0, 100));
  }

  const getAttr = (attrs: string, name: string): string => {
    const rx = new RegExp(`\\b${name}=["']([^"']*)["']`, 'i');
    const m = attrs.match(rx);
    return m ? decodeHtmlEntities(m[1]).trim() : '';
  };

  const extractFieldsFromMarkup = (markup: string): BrowserDetectedField[] => {
    const fields: BrowserDetectedField[] = [];
    const fieldRx = /<(input|textarea|select)\b([^>]*)>/gi;
    let fm: RegExpExecArray | null;
    while ((fm = fieldRx.exec(markup)) !== null && fields.length < 25) {
      const tag = fm[1].toLowerCase() as 'input' | 'textarea' | 'select';
      const attrs = fm[2] || '';
      const type = (getAttr(attrs, 'type') || (tag === 'textarea' ? 'textarea' : tag === 'select' ? 'select' : 'text')).toLowerCase();
      if (type === 'hidden' || type === 'submit' || type === 'button' || type === 'reset') continue;
      const name = getAttr(attrs, 'name').slice(0, 80);
      const id = getAttr(attrs, 'id').slice(0, 80);
      const placeholder = getAttr(attrs, 'placeholder').slice(0, 120);
      const ariaLabel = getAttr(attrs, 'aria-label').slice(0, 100);
      const label = (id && labelMap.get(id)) || ariaLabel || placeholder || name || id || type;
      const required = /\brequired\b/i.test(attrs);
      fields.push({ tag, name, id, type, label, placeholder, required });
    }
    return fields;
  };

  const detectedForms: BrowserDetectedForm[] = [];
  const formRx = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
  let frm: RegExpExecArray | null;
  while ((frm = formRx.exec(rawText)) !== null && detectedForms.length < 8) {
    const fAttrs = frm[1] || '';
    const fInner = frm[2] || '';
    const rawAction = getAttr(fAttrs, 'action');
    let action = currentUrl.toString();
    if (rawAction) {
      try {
        const resolvedAct = new URL(rawAction, currentUrl);
        if (resolvedAct.protocol === 'https:') action = resolvedAct.toString();
      } catch {
        // keep currentUrl
      }
    }
    const method = (getAttr(fAttrs, 'method') || 'GET').toUpperCase();
    const fields = extractFieldsFromMarkup(fInner);
    const btnMatch =
      fInner.match(/<button\b[^>]*>([\s\S]*?)<\/button>/i) ||
      fInner.match(/<input\b[^>]*type=["']submit["'][^>]*value=["']([^"']+)["']/i);
    const submitLabel = btnMatch
      ? decodeHtmlEntities(btnMatch[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 60)
      : 'Submit';
    if (fields.length > 0) {
      detectedForms.push({ action, method, fields, submitLabel: submitLabel || 'Submit' });
    }
  }
  // Fallback: capture standalone inputs outside <form> (common on React/Next SPA login & search pages)
  if (detectedForms.length === 0) {
    const looseFields = extractFieldsFromMarkup(rawText);
    if (looseFields.length > 0) {
      detectedForms.push({
        action: currentUrl.toString(),
        method: 'POST',
        fields: looseFields,
        submitLabel: 'Submit',
      });
    }
  }

  return {
    url: rawUrl,
    finalUrl: currentUrl.toString(),
    httpStatus: res.status,
    contentType,
    canonicalUrl,
    title: extracted.title || currentUrl.hostname,
    description: extracted.metaDescription || '',
    embeddable,
    frameRestrictionReason,
    wordCount,
    readingTimeMin,
    detectedEndpoints,
    detectedForms,
    headings,
    paragraphs,
    links,
    fetchedAt,
  };
}


