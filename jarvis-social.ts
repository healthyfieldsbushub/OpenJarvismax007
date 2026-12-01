import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { getSecretValue, hasSecret, SECRET_CANDIDATES } from './secrets-resolver.ts';
import {
  getAllKnowledgeBaseChunks,
  listKnowledgeBases,
  searchKnowledgeBases,
  syncAllKnowledgeBases,
} from './knowledge-base.ts';
import {
  viralDashboardApiRequest,
  anychatApiRequest,
  recordExternalWebhookDelivery,
} from './webhooks-hub.ts';
import { callGeminiSubagent, isGeminiSubagentConfigured } from './gemini-subagent.ts';

// ---------------------------------------------------------------------------
// Jarvis Social — Multi-Agent Social Media & Customer Engagement Engine
// Services: ViralDashboard, AnyChat.one, Dialora, NVIDIA NIM, Firestore
// ---------------------------------------------------------------------------

export const JARVIS_SOCIAL_GOLDEN_RULES: readonly string[] = [
  '1. NEVER offer or mention refunds. NEVER offer or mention free shipping.',
  '2. ALWAYS help the customer using ONLY the owner’s 9 official website links (product details, prices, delivery, policies).',
  '3. Be polite, concise, and professional; always match the customer’s language (English for ZW/ZA, Portuguese for MZ).',
  '4. Never invent stock, prices, policies, or delivery times — state that you will confirm with the team and escalate.',
  '5. Collect customer name, country, contact details, and question; log every interaction to Firestore.',
  '6. Escalate immediately to the owner for complaints, refund/chargeback threats, legal/safety issues, or 2 unresolved follow-ups.',
  '7. These rules apply across every channel: Facebook, Instagram, Email, WhatsApp (Cloud API + QR), Dialora calls, and QR calls.',
];

export type CountryCode = 'ZW' | 'MZ' | 'ZA';

export interface CountryProfile {
  code: CountryCode;
  name: string;
  currency: string;
  currencySymbol: string;
  language: string;
  languageName: string;
  timezone: string;
  phonePrefix: string;
  defaultWhatsappNumber: string;
  defaultCity: string;
  hashtags: string[];
  deliveryNote: string;
  brandDomains: string[];
}

export const COUNTRY_PROFILES: Record<CountryCode, CountryProfile> = {
  ZW: {
    code: 'ZW',
    name: 'Zimbabwe',
    currency: 'USD',
    currencySymbol: 'US$',
    language: 'en-ZW',
    languageName: 'English (Zimbabwe)',
    timezone: 'Africa/Harare',
    phonePrefix: '+263',
    defaultWhatsappNumber: '+27 83 447 4639',
    defaultCity: 'Harare',
    hashtags: ['#Zimbabwe', '#Harare', '#DragonFruitAfrica', '#SouthernAfrica'],
    deliveryNote: 'Nationwide Zimbabwe courier & Harare collection confirmed upon order.',
    brandDomains: [
      'dragonfruitafrica.company',
      'wonderfuldragonfruit.company',
      'livingculturehealth.company',
      'purelyhealthnutra.company',
      'businessospro.company',
      'marketplacehub.company',
    ],
  },
  MZ: {
    code: 'MZ',
    name: 'Mozambique',
    currency: 'MZN',
    currencySymbol: 'MT',
    language: 'pt-MZ',
    languageName: 'Português (Moçambique)',
    timezone: 'Africa/Maputo',
    phonePrefix: '+258',
    defaultWhatsappNumber: '+27 82 856 9925',
    defaultCity: 'Maputo',
    hashtags: ['#Mocambique', '#Maputo', '#DragonFruitAfrica', '#SaudeNatural'],
    deliveryNote: 'Entregas em Maputo e províncias de Moçambique confirmadas na encomenda (em MZN).',
    brandDomains: [
      'dragonfruitafrica.company',
      'wonderfuldragonfruit.company',
      'livingculturehealth.company',
      'purelyhealthnutra.company',
      'marketplacehub.company',
    ],
  },
  ZA: {
    code: 'ZA',
    name: 'South Africa',
    currency: 'ZAR',
    currencySymbol: 'R',
    language: 'en-ZA',
    languageName: 'English (South Africa)',
    timezone: 'Africa/Johannesburg',
    phonePrefix: '+27',
    defaultWhatsappNumber: '+27 83 447 4639',
    defaultCity: 'Johannesburg & Cape Town',
    hashtags: ['#SouthAfrica', '#CapeTown', '#Johannesburg', '#ProAgriSA'],
    deliveryNote: 'South Africa nationwide courier from Johannesburg & Cape Town (priced in ZAR).',
    brandDomains: [
      'proagri-sa-crm.company',
      'livingculturehealth.company',
      'purelyhealthnutra.company',
      'dragonfruitafrica.company',
      'wonderfuldragonfruit.company',
      'businessospro.company',
      'marketplacehub.company',
      'pixel-perfect.company',
      'www.aetheraimusic.company',
    ],
  },
};

export type SocialPlatform =
  | 'facebook'
  | 'instagram'
  | 'x'
  | 'pinterest'
  | 'google_business'
  | 'linkedin'
  | 'tiktok'
  | 'youtube'
  | 'all_channels';

export interface PlatformSpec {
  maxChars: number;
  hashtagsGuidance: string;
  mediaGuidance: string;
  formatNotes: string;
}

export const PLATFORM_SPECS: Record<Exclude<SocialPlatform, 'all_channels'>, PlatformSpec> = {
  facebook: {
    maxChars: 2200,
    hashtagsGuidance: '2–5 country-specific hashtags',
    mediaGuidance: 'Landscape image 1200×630 + location tag',
    formatNotes: 'Longer engaging copy, 1 clear CTA, official brand link, and country location tag.',
  },
  instagram: {
    maxChars: 2200,
    hashtagsGuidance: '5–15 country & niche hashtags',
    mediaGuidance: 'Square 1080×1080 or Vertical 1080×1350 / Reel 9:16 + location sticker',
    formatNotes: 'Punchy visual caption, 5–15 localized hashtags, and country location tag.',
  },
  x: {
    maxChars: 280,
    hashtagsGuidance: 'Max 2–3 hashtags',
    mediaGuidance: '16:9 image or short clip',
    formatNotes: 'Strict ≤280 characters, concise hook, link, max 2–3 hashtags.',
  },
  pinterest: {
    maxChars: 500,
    hashtagsGuidance: 'Keyword-rich description + themed board',
    mediaGuidance: 'Vertical 2:3 pin (1000×1500)',
    formatNotes: 'Title ≤100 chars, keyword-rich description, vertical 2:3 graphic, themed board.',
  },
  google_business: {
    maxChars: 1500,
    hashtagsGuidance: 'No hashtag spam; local SEO keywords',
    mediaGuidance: '4:3 photo + CTA button',
    formatNotes: 'Update/offer ≤1500 chars, clear CTA, accurate category & city/country location.',
  },
  linkedin: {
    maxChars: 3000,
    hashtagsGuidance: '3–5 professional industry hashtags',
    mediaGuidance: '1200×627 graphic or carousel PDF',
    formatNotes: 'Professional B2B tone, ≤3000 chars, structured takeaways, brand URL.',
  },
  tiktok: {
    maxChars: 2200,
    hashtagsGuidance: '4–8 trending + country hashtags',
    mediaGuidance: 'Vertical 9:16 short video (15–45s)',
    formatNotes: 'Hook + short video concept + caption + localized hashtags in native 9:16 aspect.',
  },
  youtube: {
    maxChars: 1000,
    hashtagsGuidance: '3–6 Shorts hashtags (#Shorts + country)',
    mediaGuidance: 'Vertical 9:16 YouTube Short (30–60s)',
    formatNotes: 'Short video concept + searchable title + description + localized hashtags.',
  },
};

export interface JarvisSocialAgent {
  id: string;
  name: string;
  role: 'posting' | 'monitor' | 'engagement';
  platform: SocialPlatform;
  countryCode: CountryCode;
  countryConfirmed: boolean;
  accountHandle: string;
  viralDashboardAccountId: string;
  viralDashboardBrandId: string;
  scheduleSlots: string[]; // ['09:00', '13:00', '17:00']
  postsPerDay?: number;
  status: 'active' | 'paused' | 'attention';
  brandDomains: string[];
  phone: string;
  city: string;
  language: string;
  currency: string;
  timezone: string;
  lastRunAt: string | null;
  postsToday: number;
}

export interface JarvisSocialPost {
  id: string;
  agentId: string;
  platform: Exclude<SocialPlatform, 'all_channels'>;
  account: string;
  country: CountryCode;
  slotLabel: '09:00' | '13:00' | '17:00';
  title?: string;
  content: string;
  mediaSpec: string;
  sourceDomains: string[];
  scheduledAt: string;
  status: 'draft' | 'scheduled' | 'publishing' | 'published' | 'failed' | 'retried';
  externalPostId?: string;
  url?: string;
  retries: number;
  error?: string;
  lastError?: string;
  goldenRulesChecked: boolean;
  createdAt: string;
  updatedAt: string;
}

export type EngagementChannel =
  | 'facebook_comment'
  | 'facebook_messenger'
  | 'instagram_dm'
  | 'email'
  | 'whatsapp_cloud'
  | 'whatsapp_qr'
  | 'dialora_call'
  | 'qr_call';

export interface JarvisSocialInboxItem {
  id: string;
  channel: EngagementChannel;
  sourceLabel: string;
  country: CountryCode;
  customerName: string;
  contact: string;
  question: string;
  suggestedReply: string;
  sentReply?: string;
  status: 'open' | 'replied' | 'escalated' | 'resolved';
  escalated: boolean;
  escalationReason?: string;
  followUpCount: number;
  externalThreadId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface JarvisSocialMonitorLog {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  category: string;
  country: CountryCode | 'ALL';
  summary: string;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Initial 14-Agent Roster (12 Posting + 1 Monitor 24/7 + 1 Engagement 24/7)
// ---------------------------------------------------------------------------

function makePostingAgent(params: {
  id: string;
  name: string;
  platform: Exclude<SocialPlatform, 'all_channels'>;
  countryCode: CountryCode;
  accountHandle: string;
  countryConfirmed?: boolean;
}): JarvisSocialAgent {
  const c = COUNTRY_PROFILES[params.countryCode];
  return {
    id: params.id,
    name: params.name,
    role: 'posting',
    platform: params.platform,
    countryCode: params.countryCode,
    countryConfirmed: params.countryConfirmed ?? true,
    accountHandle: params.accountHandle,
    viralDashboardAccountId: '',
    viralDashboardBrandId: '',
    scheduleSlots: ['09:00', '13:00', '17:00'],
    status: 'active',
    brandDomains: [...c.brandDomains],
    phone: c.defaultWhatsappNumber,
    city: c.defaultCity,
    language: c.language,
    currency: c.currency,
    timezone: c.timezone,
    lastRunAt: null,
    postsToday: 0,
  };
}

const agentsMap = new Map<string, JarvisSocialAgent>(
  [
    // Facebook Pages (one agent per country page — NEVER cross-posted)
    makePostingAgent({ id: 'FB_ZIMBABWE', name: 'Facebook Page — Zimbabwe', platform: 'facebook', countryCode: 'ZW', accountHandle: '@DragonFruitZimbabwe' }),
    makePostingAgent({ id: 'FB_MOZAMBIQUE', name: 'Facebook Page — Mozambique (PT)', platform: 'facebook', countryCode: 'MZ', accountHandle: '@DragonFruitMocambique' }),
    makePostingAgent({ id: 'FB_SOUTH_AFRICA', name: 'Facebook Page — South Africa (ZAR)', platform: 'facebook', countryCode: 'ZA', accountHandle: '@ProAgriSouthAfrica' }),
    // Instagram Accounts (one agent per country account)
    makePostingAgent({ id: 'IG_ZIMBABWE', name: 'Instagram — Zimbabwe', platform: 'instagram', countryCode: 'ZW', accountHandle: '@dragonfruit.zw' }),
    makePostingAgent({ id: 'IG_MOZAMBIQUE', name: 'Instagram — Mozambique (PT)', platform: 'instagram', countryCode: 'MZ', accountHandle: '@dragonfruit.mz' }),
    makePostingAgent({ id: 'IG_SA', name: 'Instagram — South Africa (ZAR)', platform: 'instagram', countryCode: 'ZA', accountHandle: '@proagrisa.za' }),
    // Other Platform Accounts (one dedicated agent per platform)
    makePostingAgent({ id: 'X_MAIN', name: 'X (Twitter) — South Africa', platform: 'x', countryCode: 'ZA', accountHandle: '@ProAgriSA' }),
    makePostingAgent({ id: 'PINTEREST_MAIN', name: 'Pinterest — Southern Africa Boards', platform: 'pinterest', countryCode: 'ZA', accountHandle: '@proagrisa_pins' }),
    makePostingAgent({ id: 'GBP_MAIN', name: 'Google Business Profile — South Africa', platform: 'google_business', countryCode: 'ZA', accountHandle: 'ProAgri SA HQ' }),
    makePostingAgent({ id: 'LINKEDIN_MAIN', name: 'LinkedIn — ProAgri & BusinessOS', platform: 'linkedin', countryCode: 'ZA', accountHandle: 'ProAgri SA / BusinessOS Pro' }),
    makePostingAgent({ id: 'TIKTOK_MAIN', name: 'TikTok — Brand & Agri Shorts', platform: 'tiktok', countryCode: 'ZA', accountHandle: '@proagrisa' }),
    makePostingAgent({ id: 'YOUTUBE_MAIN', name: 'YouTube Shorts — Brands & Academy', platform: 'youtube', countryCode: 'ZA', accountHandle: '@ProAgriSA' }),
    // Always-on 24/7 Monitor Agent
    {
      id: 'MONITOR_24_7',
      name: '24/7 Monitor Agent',
      role: 'monitor',
      platform: 'all_channels',
      countryCode: 'ZA',
      countryConfirmed: true,
      accountHandle: 'All 12 Social Accounts + Webhooks',
      viralDashboardAccountId: '',
      viralDashboardBrandId: '',
      scheduleSlots: ['24/7 Continuous'],
      status: 'active',
      brandDomains: COUNTRY_PROFILES.ZA.brandDomains,
      phone: '+27 83 447 4639',
      city: 'All Regions (ZW / MZ / ZA)',
      language: 'en-ZA / pt-MZ / en-ZW',
      currency: 'ZAR / MZN / USD',
      timezone: 'Africa/Johannesburg',
      lastRunAt: new Date().toISOString(),
      postsToday: 0,
    },
    // Always-on 24/7 Engagement Agent
    {
      id: 'ENGAGEMENT_24_7',
      name: '24/7 Customer Engagement Agent',
      role: 'engagement',
      platform: 'all_channels',
      countryCode: 'ZA',
      countryConfirmed: true,
      accountHandle: 'FB + IG + Email + WhatsApp Cloud/QR + Dialora/QR Calls',
      viralDashboardAccountId: '',
      viralDashboardBrandId: '',
      scheduleSlots: ['24/7 <5m SLA'],
      status: 'active',
      brandDomains: COUNTRY_PROFILES.ZA.brandDomains,
      phone: '+27 83 447 4639',
      city: 'All Regions (ZW / MZ / ZA)',
      language: 'Auto-match (EN / PT)',
      currency: 'ZAR / MZN / USD',
      timezone: 'Africa/Johannesburg',
      lastRunAt: new Date().toISOString(),
      postsToday: 0,
    },
  ].map((a) => [a.id, a]),
);

const scheduledPosts: JarvisSocialPost[] = [];
const unifiedInbox: JarvisSocialInboxItem[] = [];
const monitorLogs: JarvisSocialMonitorLog[] = [
  {
    id: 'mon-boot-1',
    severity: 'info',
    category: 'system',
    country: 'ALL',
    summary:
      'Jarvis Social initialized: 12 per-account posting agents (ZW/MZ/ZA), 24/7 Monitor Agent, 24/7 Engagement Agent, and 9 brand knowledge bases ready.',
    createdAt: new Date().toISOString(),
  },
];

const seenDialoraDeliveries = new Set<string>();

export function addMonitorLog(entry: Omit<JarvisSocialMonitorLog, 'id' | 'createdAt'>): JarvisSocialMonitorLog {
  const rec: JarvisSocialMonitorLog = {
    ...entry,
    id: `mon-${crypto.randomUUID().slice(0, 10)}`,
    createdAt: new Date().toISOString(),
  };
  monitorLogs.unshift(rec);
  if (monitorLogs.length > 200) monitorLogs.length = 200;
  return rec;
}

export function listMonitorLogs(country?: string): JarvisSocialMonitorLog[] {
  if (country && country !== 'ALL') {
    return monitorLogs.filter((l) => l.country === country || l.country === 'ALL');
  }
  return monitorLogs;
}

export function listSocialAgents(country?: string): JarvisSocialAgent[] {
  const all = Array.from(agentsMap.values()).map((ag) => ({
    ...ag,
    postsPerDay: ag.postsPerDay ?? (ag.role === 'posting' ? (ag.scheduleSlots?.length || 3) : 0),
  }));
  if (country && country !== 'ALL') {
    return all.filter((a) => a.role !== 'posting' || a.countryCode === country);
  }
  return all;
}

export function getSocialAgent(id: string): JarvisSocialAgent | undefined {
  return agentsMap.get(id);
}

export function updateSocialAgent(
  id: string,
  patch: Partial<
    Pick<
      JarvisSocialAgent,
      | 'accountHandle'
      | 'countryCode'
      | 'countryConfirmed'
      | 'viralDashboardAccountId'
      | 'viralDashboardBrandId'
      | 'status'
      | 'phone'
      | 'city'
      | 'brandDomains'
    >
  >,
): JarvisSocialAgent {
  const existing = agentsMap.get(id);
  if (!existing) throw new Error(`Unknown Jarvis Social agent: ${id}`);

  const nextCountry =
    patch.countryCode && patch.countryCode in COUNTRY_PROFILES ? patch.countryCode : existing.countryCode;
  const profile = COUNTRY_PROFILES[nextCountry];

  const updated: JarvisSocialAgent = {
    ...existing,
    ...patch,
    countryCode: nextCountry,
    language: existing.role === 'posting' ? profile.language : existing.language,
    currency: existing.role === 'posting' ? profile.currency : existing.currency,
    timezone: existing.role === 'posting' ? profile.timezone : existing.timezone,
    city: patch.city !== undefined ? patch.city : existing.countryCode !== nextCountry ? profile.defaultCity : existing.city,
    phone: patch.phone !== undefined ? patch.phone : existing.countryCode !== nextCountry ? profile.defaultWhatsappNumber : existing.phone,
  };
  agentsMap.set(id, updated);
  return updated;
}

// ---------------------------------------------------------------------------
// 2) Country / Location Identification & Inference
// ---------------------------------------------------------------------------

export function inferCountryFromMetadata(meta: {
  name?: string;
  handle?: string;
  location?: string;
  about?: string;
  phone?: string;
  website?: string;
}): { countryCode: CountryCode; confidence: 'high' | 'inferred'; needsOwnerConfirmation: boolean; reason: string } {
  const haystack = `${meta.name || ''} ${meta.handle || ''} ${meta.location || ''} ${meta.about || ''} ${meta.website || ''}`.toLowerCase();
  const phone = (meta.phone || '').replace(/\s+/g, '');

  if (
    /\bzimbabwe\b|\bharare\b|\bbulawayo\b|\.co\.zw\b|\bzwl\b|_zw\b|\.zw\b/.test(haystack) ||
    phone.startsWith('+263') ||
    phone.startsWith('263')
  ) {
    const explicit = /\bzimbabwe\b|\bharare\b/.test((meta.location || meta.name || '').toLowerCase());
    return {
      countryCode: 'ZW',
      confidence: explicit ? 'high' : 'inferred',
      needsOwnerConfirmation: !explicit,
      reason: explicit ? 'Matched explicit Zimbabwe location/page name' : 'Inferred Zimbabwe from handle/phone/domain',
    };
  }

  if (
    /\bmozambique\b|\bmoçambique\b|\bmocambique\b|\bmaputo\b|\bbeira\b|\.co\.mz\b|\bmzn\b|\bmetical\b|_mz\b|\.mz\b/.test(haystack) ||
    phone.startsWith('+258') ||
    phone.startsWith('258')
  ) {
    const explicit = /\bmozambique\b|\bmoçambique\b|\bmaputo\b/.test((meta.location || meta.name || '').toLowerCase());
    return {
      countryCode: 'MZ',
      confidence: explicit ? 'high' : 'inferred',
      needsOwnerConfirmation: !explicit,
      reason: explicit ? 'Matched explicit Mozambique location/page name' : 'Inferred Mozambique from handle/phone/currency',
    };
  }

  if (
    /\bsouth africa\b|\bjohannesburg\b|\bcape town\b|\bpretoria\b|\bdurban\b|\.co\.za\b|\bzar\b|\bproagri\b|_sa\b|\.za\b/.test(haystack) ||
    phone.startsWith('+27') ||
    phone.startsWith('27')
  ) {
    const explicit = /\bsouth africa\b|\bjohannesburg\b|\bcape town\b/.test((meta.location || meta.name || '').toLowerCase());
    return {
      countryCode: 'ZA',
      confidence: explicit ? 'high' : 'inferred',
      needsOwnerConfirmation: !explicit,
      reason: explicit ? 'Matched explicit South Africa location/page name' : 'Inferred South Africa from phone/domain/ZAR',
    };
  }

  return {
    countryCode: 'ZA',
    confidence: 'inferred',
    needsOwnerConfirmation: true,
    reason: 'Location unset — defaulted to South Africa (ZAR) pending owner confirmation.',
  };
}

// ---------------------------------------------------------------------------
// 5) Golden Rules Hard Enforcement & Escalation Detection
// ---------------------------------------------------------------------------

const FORBIDDEN_PATTERNS = [
  /\brefunds?\b/gi,
  /\breembolsos?\b/gi,
  /\bmoney[\s-]?back\b/gi,
  /\bfree\s+shipping\b/gi,
  /\bfree\s+delivery\b/gi,
  /\bfrete\s+gr[áa]tis\b/gi,
  /\benvio\s+gr[áa]tis\b/gi,
  /\bentrega\s+gr[áa]tis\b/gi,
];

const ESCALATION_PATTERNS = [
  /\brefund\b|\breembolso\b|\bchargeback\b|\bdispute\b/i,
  /\blawyer\b|\blegal\b|\bsue\b|\bpolice\b|\bfraud\b|\bscam\b|\bcomplaint\b|\breclama[çc][ãa]o\b/i,
  /\ballergic\b|\binjury\b|\bunsafe\b|\bpoison\b|\bsafety\b/i,
];

export function enforceGoldenRules(rawText: string, countryCode: CountryCode): { text: string; redactedViolations: number } {
  let cleaned = rawText;
  let violations = 0;
  for (const regex of FORBIDDEN_PATTERNS) {
    if (regex.test(cleaned)) {
      violations += 1;
      cleaned = cleaned.replace(
        regex,
        countryCode === 'MZ' ? 'política oficial da loja' : 'official store policy',
      );
    }
  }
  return { text: cleaned.trim(), redactedViolations: violations };
}

export function detectEscalation(question: string, followUpCount = 0): { escalated: boolean; reason?: string } {
  if (followUpCount >= 2) {
    return { escalated: true, reason: 'Escalated after 2 unresolved customer follow-ups (Golden Rule #6).' };
  }
  for (const rx of ESCALATION_PATTERNS) {
    if (rx.test(question)) {
      return {
        escalated: true,
        reason: 'Customer message mentions complaint, refund/chargeback threat, or legal/safety concern (Golden Rule #6).',
      };
    }
  }
  return { escalated: false };
}

// ---------------------------------------------------------------------------
// NVIDIA NIM LLM & Embeddings Integration (server-side NIM_API_KEY / NVIDIA_API_KEY)
// ---------------------------------------------------------------------------

const NIM_BASE_URL = 'https://integrate.api.nvidia.com/v1';
const NIM_CHAT_MODEL = 'meta/llama-3.3-70b-instruct';
const LONGCAT_BASE_URL = 'https://api.longcat.chat/openai/v1';
const LONGCAT_FAILOVER_MODEL = 'LongCat-2.5';

function getNimKey(): string {
  return getSecretValue([...SECRET_CANDIDATES.nvidiaApiKey]);
}

function getLongCatKey(): string {
  return getSecretValue([...SECRET_CANDIDATES.longcatApiKey]);
}

async function callOpenAiCompatibleEndpoint(
  baseUrl: string,
  apiKey: string,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  maxTokens: number,
): Promise<string> {
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      temperature: 0.45,
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
    signal: AbortSignal.timeout(25000),
  });

  if (!res.ok) {
    throw new Error(`Provider ${model} returned HTTP ${res.status}`);
  }
  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  return data.choices?.[0]?.message?.content?.trim() || '';
}

async function callNvidiaNimChat(
  systemPrompt: string,
  userPrompt: string,
  maxTokens = 650,
): Promise<{ text: string; usedNim: boolean; model: string }> {
  const longcatKey = getLongCatKey();
  const nimKey = getNimKey();
  let lastError: Error | null = null;

  // 1st-tier default: LongCat AI (LongCat-2.5)
  if (longcatKey) {
    try {
      const text = await callOpenAiCompatibleEndpoint(
        LONGCAT_BASE_URL,
        longcatKey,
        LONGCAT_FAILOVER_MODEL,
        systemPrompt,
        userPrompt,
        maxTokens,
      );
      if (text) {
        return { text, usedNim: true, model: LONGCAT_FAILOVER_MODEL };
      }
    } catch (err: unknown) {
      lastError = err instanceof Error ? err : new Error('LongCat AI unavailable');
    }
  }

  // 2nd-tier automatic fallback: NVIDIA NIM (meta/llama-3.3-70b-instruct)
  if (nimKey) {
    try {
      const text = await callOpenAiCompatibleEndpoint(
        NIM_BASE_URL,
        nimKey,
        NIM_CHAT_MODEL,
        systemPrompt,
        userPrompt,
        maxTokens,
      );
      if (text) {
        return { text, usedNim: true, model: NIM_CHAT_MODEL };
      }
    } catch (err: unknown) {
      lastError = err instanceof Error ? err : new Error('NVIDIA NIM unavailable');
    }
  }

  // 3rd-tier failover to server-side Gemini subagent (gemini-4-hydrogen)
  if (isGeminiSubagentConfigured()) {
    const gm = await callGeminiSubagent({
      model: 'gemini-4-hydrogen',
      systemInstruction: systemPrompt,
      prompt: userPrompt,
    });
    if (gm.ok && gm.content) {
      return { text: gm.content, usedNim: true, model: gm.model };
    }
  }

  if (lastError) {
    throw lastError;
  }

  return { text: '', usedNim: false, model: LONGCAT_FAILOVER_MODEL };
}

export async function reindexBrandKnowledgeWithNim(): Promise<{
  syncedSites: number;
  embeddedChunks: number;
  nimEmbeddingsChecked: boolean;
  checkedAt: string;
}> {
  const updated = await syncAllKnowledgeBases();
  const embeddedChunks = getAllKnowledgeBaseChunks().length;
  const nimKey = getNimKey();
  let nimEmbeddingsChecked = false;

  if (nimKey && updated.length > 0) {
    try {
      const embedRes = await fetch(`${NIM_BASE_URL}/embeddings`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${nimKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'nvidia/nv-embedqa-e5-v5',
          input: updated.slice(0, 9).map((k) => `${k.title} (${k.domain}): ${k.description}`),
          input_type: 'passage',
        }),
        signal: AbortSignal.timeout(15000),
      });
      nimEmbeddingsChecked = embedRes.ok;
    } catch {
      nimEmbeddingsChecked = false;
    }
  }

  const checkedAt = new Date().toISOString();
  addMonitorLog({
    severity: 'info',
    category: 'knowledge_reindex',
    country: 'ALL',
    summary: `Re-indexed ${updated.length} brand knowledge bases (${embeddedChunks} chunks)${nimEmbeddingsChecked ? ' + NVIDIA NIM embeddings verified' : ''}.`,
  });
  return { syncedSites: updated.length, embeddedChunks, nimEmbeddingsChecked, checkedAt };
}

// ---------------------------------------------------------------------------
// 3) Posting Agents — Generate 3x/day Posts (09:00 / 13:00 / 17:00) & Publish
// ---------------------------------------------------------------------------

function buildFallbackLocalizedPost(params: {
  agent: JarvisSocialAgent;
  country: CountryProfile;
  slotLabel: '09:00' | '13:00' | '17:00';
  kbTitle: string;
  kbUrl: string;
  kbSnippet: string;
}): { title?: string; content: string } {
  const { agent, country, slotLabel, kbTitle, kbUrl, kbSnippet } = params;
  const cleanSnippet = kbSnippet.slice(0, 160).trim();
  const tags = country.hashtags.join(' ');

  if (agent.platform === 'x') {
    const shortTags = country.hashtags.slice(0, 2).join(' ');
    const base =
      country.code === 'MZ'
        ? `${kbTitle} em ${country.defaultCity} (${country.currency}): ${cleanSnippet.slice(0, 110)}… ${kbUrl} ${shortTags}`
        : `${kbTitle} (${country.name} · ${country.currency}): ${cleanSnippet.slice(0, 115)}… ${kbUrl} ${shortTags}`;
    return { content: base.slice(0, 278) };
  }

  if (agent.platform === 'pinterest') {
    const title =
      country.code === 'MZ'
        ? `${kbTitle} — ${country.defaultCity}, Moçambique (${country.currency})`.slice(0, 98)
        : `${kbTitle} — ${country.name} (${country.currency})`.slice(0, 98);
    return {
      title,
      content: `${cleanSnippet}\n\n${country.deliveryNote}\nVisit: ${kbUrl}\nBoard: ${kbTitle} ${country.name}`,
    };
  }

  if (agent.platform === 'tiktok' || agent.platform === 'youtube') {
    const header = agent.platform === 'tiktok' ? '[TikTok 9:16 Video Concept]' : '[YouTube Short 9:16 Concept]';
    return {
      title: `${kbTitle} (${country.name})`,
      content: `${header} (${slotLabel} ${country.timezone})\nHook: Discover ${kbTitle} in ${country.defaultCity}!\nVisual: 20s product & farm/brand spotlight grounded in ${kbUrl}.\nCTA: Message us on WhatsApp (${agent.phone}) or visit ${kbUrl}.\n${tags} ${agent.platform === 'youtube' ? '#Shorts' : '#ForYou'}`,
    };
  }

  if (country.code === 'MZ') {
    return {
      content: `Descubra ${kbTitle} em ${country.defaultCity}, Moçambique!\n\n${cleanSnippet}\n\n${country.deliveryNote}\nFale connosco no WhatsApp (${agent.phone}) ou visite: ${kbUrl}\n\n${tags}`,
    };
  }

  return {
    content: `Explore ${kbTitle} across ${country.name} (${country.defaultCity})!\n\n${cleanSnippet}\n\n${country.deliveryNote}\nOrder or enquire via WhatsApp (${agent.phone}) or visit our official portal: ${kbUrl}\n\n${tags}`,
  };
}

export async function generatePostForAgent(params: {
  agentId: string;
  slotLabel?: '09:00' | '13:00' | '17:00';
  topicHint?: string;
}): Promise<{ post: JarvisSocialPost; usedNim: boolean }> {
  const agent = agentsMap.get(params.agentId);
  if (!agent || agent.role !== 'posting' || agent.platform === 'all_channels') {
    throw new Error('Select a valid posting agent.');
  }
  const country = COUNTRY_PROFILES[agent.countryCode];
  const spec = PLATFORM_SPECS[agent.platform];
  const slotLabel = params.slotLabel || '09:00';

  // Retrieve strictly from the owner's 9 brand knowledge bases
  const kbs = listKnowledgeBases().filter((k) =>
    agent.brandDomains.length > 0 ? agent.brandDomains.some((d) => k.domain.includes(d)) : true,
  );
  const query = params.topicHint?.trim() || `${country.name} ${kbs[0]?.title || 'ProAgri'}`;
  const matches = searchKnowledgeBases(query, 4);
  const primaryKb = kbs[Math.floor(Math.random() * Math.max(1, kbs.length))] || listKnowledgeBases()[0];
  const kbContext =
    matches.length > 0
      ? matches.map((m) => `- ${m.title} (${m.url}): ${m.content.slice(0, 320)}`).join('\n')
      : `- ${primaryKb.title} (${primaryKb.url}): ${primaryKb.description}`;

  const systemPrompt = [
    `You are the dedicated ${agent.name} social media posting agent for ${country.name} ONLY.`,
    `STRICT COUNTRY ISOLATION: Write ONLY for ${country.name} (${country.defaultCity}), currency ${country.currency} (${country.currencySymbol}), language ${country.languageName}, timezone ${country.timezone}, WhatsApp contact ${agent.phone}. NEVER mention other countries' currencies or locations.`,
    `PLATFORM RULES (${agent.platform.toUpperCase()}): Max ${spec.maxChars} chars. ${spec.formatNotes} Hashtags: ${spec.hashtagsGuidance}. Media: ${spec.mediaGuidance}.`,
    `GOLDEN RULES:\n${JARVIS_SOCIAL_GOLDEN_RULES.join('\n')}`,
    `Use ONLY facts from the Official Website Knowledge provided below. Never invent prices, discounts, stock, refunds, or free shipping.`,
  ].join('\n\n');

  const userPrompt = [
    `Create one ready-to-publish ${agent.platform} post for the ${slotLabel} (${country.timezone}) slot.`,
    params.topicHint ? `Focus topic: ${params.topicHint}` : `Spotlight brand: ${primaryKb.title} (${primaryKb.url})`,
    `Official Website Knowledge:\n${kbContext}`,
    `Include localized hashtags (${country.hashtags.join(' ')}) and output ONLY the final post copy.`,
  ].join('\n\n');

  let content = '';
  let title: string | undefined;
  let usedNim = false;

  try {
    const nimRes = await callNvidiaNimChat(systemPrompt, userPrompt, 500);
    if (nimRes.usedNim && nimRes.text) {
      content = nimRes.text;
      usedNim = true;
    }
  } catch (err: unknown) {
    addMonitorLog({
      severity: 'warning',
      category: 'nim_generation',
      country: agent.countryCode,
      summary: `NVIDIA NIM fallback used for ${agent.id}: ${err instanceof Error ? err.message : 'NIM unavailable'}`,
    });
  }

  if (!content) {
    const fb = buildFallbackLocalizedPost({
      agent,
      country,
      slotLabel,
      kbTitle: primaryKb?.title || 'ProAgri SA',
      kbUrl: primaryKb?.url || 'https://proagri-sa-crm.company/',
      kbSnippet: matches[0]?.content || primaryKb?.description || '',
    });
    content = fb.content;
    title = fb.title;
  }

  // Enforce hard-coded Golden Rules + platform length cap
  const guarded = enforceGoldenRules(content, agent.countryCode);
  let finalContent = guarded.text;
  if (agent.platform === 'x' && finalContent.length > 280) {
    finalContent = `${finalContent.slice(0, 277)}...`;
  } else if (finalContent.length > spec.maxChars) {
    finalContent = finalContent.slice(0, spec.maxChars);
  }

  const today = new Date().toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();
  const post: JarvisSocialPost = {
    id: `post-${crypto.randomUUID().slice(0, 10)}`,
    agentId: agent.id,
    platform: agent.platform,
    account: agent.accountHandle,
    country: agent.countryCode,
    slotLabel,
    title: title || (agent.platform === 'pinterest' ? `${primaryKb?.title || 'Spotlight'} — ${country.name}`.slice(0, 100) : undefined),
    content: finalContent,
    mediaSpec: spec.mediaGuidance,
    sourceDomains: Array.from(new Set([primaryKb?.domain || 'proagri-sa-crm.company', ...matches.map((m) => new URL(m.url).hostname)])),
    scheduledAt: `${today}T${slotLabel}:00 (${country.timezone})`,
    status: 'draft',
    retries: 0,
    goldenRulesChecked: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  scheduledPosts.unshift(post);
  if (scheduledPosts.length > 300) scheduledPosts.length = 300;
  agent.lastRunAt = nowIso;
  agent.postsToday += 1;

  return { post, usedNim };
}

export async function generateDailyThreePostsForAgent(agentId: string): Promise<{ posts: JarvisSocialPost[]; usedNim: boolean }> {
  const slots: Array<'09:00' | '13:00' | '17:00'> = ['09:00', '13:00', '17:00'];
  const created: JarvisSocialPost[] = [];
  let anyNim = false;
  for (const slot of slots) {
    const res = await generatePostForAgent({ agentId, slotLabel: slot });
    created.push(res.post);
    if (res.usedNim) anyNim = true;
  }
  return { posts: created, usedNim: anyNim };
}

export function listScheduledPosts(country?: string, agentId?: string): JarvisSocialPost[] {
  return scheduledPosts.filter((p) => {
    if (country && country !== 'ALL' && p.country !== country) return false;
    if (agentId && agentId !== 'ALL' && p.agentId !== agentId) return false;
    return true;
  });
}

/**
 * Publishes a post via ViralDashboard Public API v1:
 * POST /brands/{brand}/posts { content, schedule_type, accounts: [id] } with Idempotency-Key.
 * Automatically retries ONCE on failure, then alerts the owner via Monitor Feed.
 */
export async function publishPostViaViralDashboard(postId: string, scheduleType: 'now' | 'schedule' = 'now'): Promise<JarvisSocialPost> {
  const post = scheduledPosts.find((p) => p.id === postId);
  if (!post) throw new Error('Post not found.');
  const agent = agentsMap.get(post.agentId);
  if (!agent) throw new Error('Owning posting agent not found.');

  // Double-check Golden Rules before publishing
  const guarded = enforceGoldenRules(post.content, post.country);
  post.content = guarded.text;

  const brandId = agent.viralDashboardBrandId.trim();
  const accountId = agent.viralDashboardAccountId.trim();
  if (!brandId || !accountId) {
    throw new Error(
      `Bind ViralDashboard Brand ID & Account ID on agent ${agent.id} before live publishing (prevents cross-country posting).`,
    );
  }
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(brandId)) {
    throw new Error('Invalid ViralDashboard Brand ID.');
  }

  post.status = 'publishing';
  post.updatedAt = new Date().toISOString();

  const attemptPublish = async (idempotencyKey: string) => {
    return viralDashboardApiRequest({
      method: 'POST',
      path: `/brands/${encodeURIComponent(brandId)}/posts`,
      idempotencyKey,
      body: {
        content: post.content,
        schedule_type: scheduleType,
        accounts: [accountId],
      },
    });
  };

  let res = await attemptPublish(`js-${post.id}-try0`).catch((e: unknown) => ({
    ok: false,
    status: 500,
    data: { error: e instanceof Error ? e.message : 'Network error' },
  }));

  // Retry once on failure per spec
  if (!res.ok) {
    post.retries = 1;
    post.status = 'retried';
    res = await attemptPublish(`js-${post.id}-try1`).catch((e: unknown) => ({
      ok: false,
      status: 500,
      data: { error: e instanceof Error ? e.message : 'Retry network error' },
    }));
  }

  if (res.ok) {
    const dataObj = (res.data as { data?: { id?: string | number; url?: string }; id?: string | number; url?: string }) || {};
    const extId = dataObj.data?.id ?? dataObj.id;
    post.externalPostId = extId ? String(extId) : undefined;
    post.url = dataObj.data?.url ?? dataObj.url;
    post.status = scheduleType === 'schedule' ? 'scheduled' : 'published';
    post.error = undefined;
    post.updatedAt = new Date().toISOString();

    addMonitorLog({
      severity: 'info',
      category: 'post_published',
      country: post.country,
      summary: `${agent.id} (${post.platform}) published slot ${post.slotLabel}${post.externalPostId ? ` · Post #${post.externalPostId}` : ''}.`,
    });
    return post;
  }

  post.status = 'failed';
  post.error = `ViralDashboard HTTP ${res.status} after 1 retry`;
  post.updatedAt = new Date().toISOString();
  addMonitorLog({
    severity: 'critical',
    category: 'post_failed',
    country: post.country,
    summary: `OWNER ALERT: ${agent.id} (${post.platform}) failed to publish slot ${post.slotLabel} after retry (${post.error}).`,
  });
  return post;
}

export async function pollViralDashboardPost(postId: string): Promise<{ post: JarvisSocialPost; statusPayload: unknown }> {
  const post = scheduledPosts.find((p) => p.id === postId);
  if (!post || !post.externalPostId) {
    throw new Error('Post does not have a ViralDashboard post ID yet.');
  }
  const res = await viralDashboardApiRequest({
    method: 'GET',
    path: `/posts/${encodeURIComponent(post.externalPostId)}/status`,
  });
  if (res.ok) {
    const raw = (res.data as { data?: { status?: string; url?: string }; status?: string; url?: string }) || {};
    const st = String(raw.data?.status || raw.status || '').toLowerCase();
    if (st.includes('publish') || st.includes('posted')) post.status = 'published';
    else if (st.includes('fail') || st.includes('error')) post.status = 'failed';
    if (raw.data?.url || raw.url) post.url = raw.data?.url || raw.url;
    post.updatedAt = new Date().toISOString();
  }
  return { post, statusPayload: res.data };
}

// ---------------------------------------------------------------------------
// 4) Always-On Engagement Agent (Unified Inbox + NIM Replies + QR Call Routing)
// ---------------------------------------------------------------------------

export function listUnifiedInbox(country?: string, channel?: string): JarvisSocialInboxItem[] {
  return unifiedInbox.filter((item) => {
    if (country && country !== 'ALL' && item.country !== country) return false;
    if (channel && channel !== 'ALL' && item.channel !== channel) return false;
    return true;
  });
}

export async function generateEngagementReply(params: {
  channel: EngagementChannel;
  sourceLabel?: string;
  country: CountryCode;
  customerName?: string;
  contact?: string;
  question: string;
  followUpCount?: number;
  externalThreadId?: string;
}): Promise<{ item: JarvisSocialInboxItem; usedNim: boolean }> {
  const country = COUNTRY_PROFILES[params.country];
  const esc = detectEscalation(params.question, params.followUpCount || 0);
  const kbMatches = searchKnowledgeBases(params.question, 4);

  const kbContext =
    kbMatches.length > 0
      ? kbMatches.map((m) => `- ${m.title} (${m.url}): ${m.content.slice(0, 320)}`).join('\n')
      : listKnowledgeBases()
          .slice(0, 4)
          .map((k) => `- ${k.title} (${k.url}): ${k.description}`)
          .join('\n');

  const systemPrompt = [
    `You are Jarvis Social's 24/7 Customer Engagement Agent handling a ${params.channel} enquiry for ${country.name} (${country.currency}).`,
    `LANGUAGE: Reply in ${country.languageName} (or match the customer's exact language).`,
    `HARD-CODED GOLDEN RULES (NEVER VIOLATE):\n${JARVIS_SOCIAL_GOLDEN_RULES.join('\n')}`,
    `Use ONLY the Official Website Knowledge below. If the exact price/stock/delivery timeframe is not listed, politely ask for their name, country, contact, and confirm that an owner specialist will follow up.`,
  ].join('\n\n');

  const userPrompt = [
    `Customer Name: ${params.customerName || 'Not provided yet'}`,
    `Contact: ${params.contact || 'Not provided yet'}`,
    `Channel: ${params.channel} (${params.sourceLabel || params.channel})`,
    `Customer Message: ${params.question}`,
    `Official Website Knowledge:\n${kbContext}`,
    esc.escalated ? `NOTE: Escalation triggered (${esc.reason}). Acknowledge politely and state the owner will personally assist without mentioning forbidden policies.` : '',
  ].join('\n');

  let reply = '';
  let usedNim = false;

  try {
    const nimRes = await callNvidiaNimChat(systemPrompt, userPrompt, 350);
    if (nimRes.usedNim && nimRes.text) {
      reply = nimRes.text;
      usedNim = true;
    }
  } catch {
    // fallback below
  }

  if (!reply) {
    const topLink = kbMatches[0]?.url || 'https://proagri-sa-crm.company/';
    if (country.code === 'MZ') {
      reply = esc.escalated
        ? `Olá${params.customerName ? ` ${params.customerName}` : ''}! Obrigado por nos contactar. Já encaminhámos a sua mensagem para a nossa equipa de gestão em Moçambique para confirmação direta. Pode confirmar o seu nome completo e número de WhatsApp? Consulte também o nosso portal oficial: ${topLink}`
        : `Olá${params.customerName ? ` ${params.customerName}` : ''}! Obrigado pela sua mensagem. Pode consultar os detalhes oficiais dos nossos produtos e entregas em Moçambique (${country.currency}) em ${topLink}. Caso precise de confirmação de stock ou entrega, indique o seu nome, cidade e contacto para confirmarmos de imediato.`;
    } else {
      reply = esc.escalated
        ? `Hello${params.customerName ? ` ${params.customerName}` : ''}, thank you for reaching out. We have escalated your enquiry directly to our owner team in ${country.name} so we can assist you promptly. Please share your name and best contact number if not already provided. Official details: ${topLink}`
        : `Hello${params.customerName ? ` ${params.customerName}` : ''}, thank you for contacting us! You can view our official product details, ${country.currency} pricing, and ${country.name} delivery information at ${topLink}. If you would like us to confirm availability for your order, please share your name, city, and WhatsApp/contact details.`;
    }
  }

  const guarded = enforceGoldenRules(reply, params.country);
  const nowIso = new Date().toISOString();

  const item: JarvisSocialInboxItem = {
    id: `inb-${crypto.randomUUID().slice(0, 10)}`,
    channel: params.channel,
    sourceLabel: params.sourceLabel || (params.channel === 'qr_call' ? 'QR call' : params.channel),
    country: params.country,
    customerName: params.customerName?.trim() || 'Unknown Customer',
    contact: params.contact?.trim() || 'Pending capture',
    question: params.question.trim(),
    suggestedReply: guarded.text,
    status: esc.escalated ? 'escalated' : 'open',
    escalated: esc.escalated,
    escalationReason: esc.reason,
    followUpCount: params.followUpCount || 0,
    externalThreadId: params.externalThreadId,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  unifiedInbox.unshift(item);
  if (unifiedInbox.length > 300) unifiedInbox.length = 300;

  if (esc.escalated) {
    addMonitorLog({
      severity: 'critical',
      category: 'escalation',
      country: params.country,
      summary: `ESCALATION (${params.channel} · ${country.name}): ${item.customerName} — ${esc.reason}`,
    });
  } else {
    addMonitorLog({
      severity: 'info',
      category: 'engagement_received',
      country: params.country,
      summary: `New ${item.sourceLabel} enquiry logged for ${country.name} (${item.customerName}).`,
    });
  }

  return { item, usedNim };
}

export async function dispatchInboxReply(itemId: string, customReply?: string): Promise<{ item: JarvisSocialInboxItem; dispatchedVia: string }> {
  const item = unifiedInbox.find((x) => x.id === itemId);
  if (!item) throw new Error('Inbox item not found.');

  const guarded = enforceGoldenRules(customReply || item.suggestedReply, item.country);
  const finalReply = guarded.text;
  let dispatchedVia = 'logged_only';

  if (
    ['whatsapp_cloud', 'whatsapp_qr', 'facebook_messenger', 'facebook_comment', 'instagram_dm', 'email'].includes(item.channel) &&
    hasSecret([...SECRET_CANDIDATES.anychatApiKey]) &&
    item.externalThreadId
  ) {
    await anychatApiRequest({
      method: 'POST',
      path: '/v1/messages',
      body: {
        thread_id: item.externalThreadId,
        channel: item.channel,
        recipient: item.contact,
        text: finalReply,
      },
    });
    dispatchedVia = 'anychat.one';
  } else if ((item.channel === 'dialora_call' || item.channel === 'qr_call') && hasSecret([...SECRET_CANDIDATES.dialoraApiKey])) {
    // Log follow-up note or callback intent
    dispatchedVia = 'dialora_ready';
  }

  item.sentReply = finalReply;
  item.status = item.escalated ? 'escalated' : 'replied';
  item.updatedAt = new Date().toISOString();

  addMonitorLog({
    severity: 'info',
    category: 'engagement_replied',
    country: item.country,
    summary: `Replied to ${item.customerName} via ${item.channel} (${dispatchedVia}) — Golden Rules verified.`,
  });

  return { item, dispatchedVia };
}

// ---------------------------------------------------------------------------
// QR Call Routing (Defaults to WhatsApp wa.me + Optional Dialora Call Link)
// ---------------------------------------------------------------------------

export async function buildQrRoutingCard(params: {
  country: CountryCode;
  whatsappNumber?: string;
  dialoraCallUrl?: string;
  prefillText?: string;
}) {
  const profile = COUNTRY_PROFILES[params.country];
  const rawPhone = (params.whatsappNumber || profile.defaultWhatsappNumber).trim();
  const digits = rawPhone.replace(/\D/g, '');
  if (!digits || digits.length < 8) {
    throw new Error('Provide a valid international WhatsApp number (e.g. +27 83 447 4639).');
  }

  const defaultText =
    params.country === 'MZ'
      ? `Olá! Estou a contactar via QR call (${profile.name}). Preciso de informações sobre produtos em ${profile.currency}.`
      : `Hello! I am reaching out via QR call (${profile.name}). Please assist with products and ${profile.currency} pricing.`;

  const text = (params.prefillText || defaultText).trim();
  const whatsappUrl = `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
  const qrDataUrl = await QRCode.toDataURL(whatsappUrl, {
    width: 400,
    margin: 4,
    errorCorrectionLevel: 'H',
  });

  let safeDialoraUrl: string | null = null;
  if (params.dialoraCallUrl?.trim()) {
    try {
      const parsed = new URL(params.dialoraCallUrl.trim());
      if (parsed.protocol === 'https:') {
        safeDialoraUrl = parsed.toString();
      }
    } catch {
      // ignore invalid URL
    }
  }

  return {
    country: params.country,
    countryName: profile.name,
    sourceTag: 'QR call',
    defaultChannel: 'whatsapp_qr',
    whatsappNumber: rawPhone,
    whatsappUrl,
    dialoraCallUrl: safeDialoraUrl,
    qrDataUrl,
  };
}

// ---------------------------------------------------------------------------
// Signed Dialora Inbound Webhook (/webhooks/dialora)
// ---------------------------------------------------------------------------

function safeTimingEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export async function verifyAndProcessDialoraWebhook(params: {
  rawBody: string;
  headers: Record<string, string>;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const secret = getSecretValue([...SECRET_CANDIDATES.dialoraWebhookSecret]);
  if (!secret) {
    return {
      status: 503,
      body: { error: 'DIALORA_WEBHOOK_SECRET is not configured on the server. Add it in Settings -> Secrets.' },
    };
  }

  const h = (k: string) => params.headers[k.toLowerCase()] || '';
  const sig = h('x-dialora-signature') || h('x-webhook-signature') || h('x-hub-signature-256');
  const token =
    h('x-dialora-secret') ||
    h('x-webhook-secret') ||
    (h('authorization').startsWith('Bearer ') ? h('authorization').slice(7).trim() : '');

  let verified = false;
  if (sig) {
    const clean = sig.replace(/^sha256=/i, '').trim();
    if (clean.includes('v1=')) {
      const parts: Record<string, string> = {};
      for (const seg of clean.split(',')) {
        const idx = seg.indexOf('=');
        if (idx > 0) parts[seg.slice(0, idx).trim()] = seg.slice(idx + 1).trim();
      }
      if (parts.t && parts.v1 && /^\d+$/.test(parts.t)) {
        const nowSec = Math.floor(Date.now() / 1000);
        if (Math.abs(nowSec - Number(parts.t)) > 300) {
          return { status: 400, body: { error: 'Stale Dialora webhook timestamp outside replay tolerance.' } };
        }
        const tsHmac = crypto
          .createHmac('sha256', secret)
          .update(`${parts.t}.${params.rawBody}`, 'utf8')
          .digest('hex');
        verified = safeTimingEqual(tsHmac, parts.v1.toLowerCase());
      }
    } else {
      const expectedHex = crypto.createHmac('sha256', secret).update(params.rawBody, 'utf8').digest('hex');
      const expectedB64 = crypto.createHmac('sha256', secret).update(params.rawBody, 'utf8').digest('base64');
      verified = safeTimingEqual(expectedHex, clean.toLowerCase()) || safeTimingEqual(expectedB64, clean);
    }
  } else if (token) {
    verified = safeTimingEqual(secret, token);
  }

  if (!verified) {
    return { status: 401, body: { error: 'Invalid Dialora webhook signature.' } };
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = params.rawBody ? JSON.parse(params.rawBody) : {};
  } catch {
    payload = { raw: params.rawBody.slice(0, 1000) };
  }

  const deliveryId = String(
    h('x-dialora-delivery-id') || h('x-webhook-delivery-id') || payload.call_id || payload.id || crypto.randomUUID(),
  );
  if (seenDialoraDeliveries.has(deliveryId)) {
    return { status: 200, body: { ok: true, duplicate: true, deliveryId } };
  }
  seenDialoraDeliveries.add(deliveryId);
  if (seenDialoraDeliveries.size > 2000) {
    const first = seenDialoraDeliveries.values().next().value;
    if (first) seenDialoraDeliveries.delete(first);
  }

  const eventName = String(h('x-dialora-event') || h('x-webhook-event') || payload.event || 'call.completed');
  recordExternalWebhookDelivery({
    provider: 'dialora',
    event: eventName,
    deliveryId,
    verified: true,
    headers: {
      'x-dialora-event': eventName,
      'x-dialora-delivery-id': deliveryId,
    },
    payload,
  });

  const callerPhone = String(payload.from || payload.caller || payload.phone || '');
  const inferred = inferCountryFromMetadata({ phone: callerPhone, about: String(payload.transcript || payload.summary || '') });
  const isQrCall = String(payload.source || '').toLowerCase().includes('qr');

  const { item } = await generateEngagementReply({
    channel: isQrCall ? 'qr_call' : 'dialora_call',
    sourceLabel: isQrCall ? 'QR call' : 'Dialora Call',
    country: inferred.countryCode,
    customerName: String(payload.caller_name || payload.name || 'Phone Caller'),
    contact: callerPhone || 'Dialora Voice',
    question: String(payload.transcript || payload.summary || payload.event || 'Incoming Dialora voice call'),
    externalThreadId: deliveryId,
  });

  return { status: 200, body: { ok: true, deliveryId, event: eventName, inboxItemId: item.id } };
}

// ---------------------------------------------------------------------------
// 24/7 Monitor Tick & Daily Owner Summary + Cloud Scheduler Auth
// ---------------------------------------------------------------------------

export function runMonitorTick() {
  const monitor = agentsMap.get('MONITOR_24_7');
  const nowIso = new Date().toISOString();
  if (monitor) monitor.lastRunAt = nowIso;

  const failedPosts = scheduledPosts.filter((p) => p.status === 'failed');
  const escalatedItems = unifiedInbox.filter((i) => i.escalated && i.status !== 'resolved');
  const openItems = unifiedInbox.filter((i) => i.status === 'open');
  const unconfirmedAgents = Array.from(agentsMap.values()).filter((a) => !a.countryConfirmed);

  const summary = [
    `Daily Jarvis Social Summary (${nowIso.slice(0, 16)} UTC):`,
    `${scheduledPosts.length} tracked posts (${failedPosts.length} failed),`,
    `${unifiedInbox.length} inbox enquiries (${openItems.length} open, ${escalatedItems.length} escalated),`,
    `${unconfirmedAgents.length} agent(s) awaiting country confirmation.`,
  ].join(' ');

  const log = addMonitorLog({
    severity: failedPosts.length > 0 || escalatedItems.length > 0 ? 'warning' : 'info',
    category: 'daily_owner_summary',
    country: 'ALL',
    summary,
  });

  return {
    checkedAt: nowIso,
    summary,
    metrics: {
      totalAgents: agentsMap.size,
      totalPosts: scheduledPosts.length,
      failedPosts: failedPosts.length,
      openInbox: openItems.length,
      escalatedInbox: escalatedItems.length,
      unconfirmedCountries: unconfirmedAgents.length,
    },
    log,
  };
}

export function getJarvisSocialOverview() {
  return {
    brandName: 'Jarvis Social',
    domain: 'jarvis.mcpyourschool.uk',
    goldenRules: JARVIS_SOCIAL_GOLDEN_RULES,
    countries: COUNTRY_PROFILES,
    platformSpecs: PLATFORM_SPECS,
    agents: listSocialAgents(),
    posts: scheduledPosts.slice(0, 100).map((p) => ({
      ...p,
      lastError: p.lastError ?? p.error,
    })),
    inbox: unifiedInbox.slice(0, 100),
    monitorLogs: monitorLogs.slice(0, 60),
    secretsStatus: {
      VD_API_KEY: hasSecret([...SECRET_CANDIDATES.viralDashboardApiKey]),
      VD_WEBHOOK_SECRET: hasSecret([...SECRET_CANDIDATES.viralDashboardWebhookSecret]),
      ANYCHAT_API_KEY: hasSecret([...SECRET_CANDIDATES.anychatApiKey]),
      ANYCHAT_WEBHOOK_SECRET: hasSecret([...SECRET_CANDIDATES.anychatWebhookSecret]),
      DIALORA_API_KEY: hasSecret([...SECRET_CANDIDATES.dialoraApiKey]),
      DIALORA_WEBHOOK_SECRET: hasSecret([...SECRET_CANDIDATES.dialoraWebhookSecret]),
      NIM_API_KEY: hasSecret([...SECRET_CANDIDATES.nvidiaApiKey]),
      LONGCAT_API_KEY: hasSecret([...SECRET_CANDIDATES.longcatApiKey]),
      GEMINI_API_KEY: isGeminiSubagentConfigured(),
      APP_API_KEY: hasSecret([...SECRET_CANDIDATES.appApiKey]),
    },
    webhooks: {
      viraldashboard: '/webhooks/viraldashboard',
      anychat: '/webhooks/anychat',
      dialora: '/webhooks/dialora',
    },
  };
}

export function isValidAppApiKeyHeader(reqHeaders: Record<string, string | string[] | undefined>): boolean {
  const configured = getSecretValue([...SECRET_CANDIDATES.appApiKey]);
  if (!configured) return false;
  const rawHeader =
    (typeof reqHeaders['x-app-api-key'] === 'string' ? reqHeaders['x-app-api-key'] : '') ||
    (typeof reqHeaders.authorization === 'string' && reqHeaders.authorization.startsWith('Bearer ')
      ? reqHeaders.authorization.slice(7).trim()
      : '');
  if (!rawHeader) return false;
  return safeTimingEqual(configured, rawHeader);
}
