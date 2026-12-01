import { getSecretValue, hasSecret, SECRET_CANDIDATES } from './secrets-resolver.ts';

/**
 * 1min.AI Installed App Server-Side Studio
 * Uses server-side ONEMIN_API_KEY via 1min.AI's OpenAI-compatible gateway
 * (https://api.1min.ai/openai/v1/chat/completions) with multi-model presets
 * and structured workflow tools.
 *
 * SECURITY: Secret keys are resolved strictly server-side and never returned to clients.
 */

const ONEMIN_OPENAI_BASE = 'https://api.1min.ai/openai/v1';

export interface OneMinModelOption {
  id: string;
  label: string;
  vendor: string;
  contextWindow: string;
  strength: string;
}

export interface OneMinFeaturePreset {
  id: string;
  name: string;
  category: string;
  description: string;
  defaultModel: string;
  systemPrompt: string;
  samplePrompt: string;
}

export const ONEMIN_MODELS: OneMinModelOption[] = [
  {
    id: 'gpt-4o-mini',
    label: 'GPT-4o Mini',
    vendor: 'OpenAI via 1min.ai',
    contextWindow: '128K',
    strength: 'Fast everyday writing, social posts & customer replies',
  },
  {
    id: 'gpt-4o',
    label: 'GPT-4o',
    vendor: 'OpenAI via 1min.ai',
    contextWindow: '128K',
    strength: 'Flagship multi-step reasoning & business strategy',
  },
  {
    id: 'claude-sonnet-4-5',
    label: 'Claude Sonnet 4.5',
    vendor: 'Anthropic via 1min.ai',
    contextWindow: '200K',
    strength: 'Deep code generation, webhook debugging & nuanced copy',
  },
  {
    id: 'deepseek-chat',
    label: 'DeepSeek Chat',
    vendor: 'DeepSeek via 1min.ai',
    contextWindow: '128K',
    strength: 'High-efficiency technical analysis & structured outputs',
  },
  {
    id: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash',
    vendor: 'Google via 1min.ai',
    contextWindow: '1M',
    strength: 'Long-context synthesis across playbooks & transcripts',
  },
];

export const ONEMIN_FEATURES: OneMinFeaturePreset[] = [
  {
    id: 'CHAT_WITH_AI',
    name: 'AI Multi-Model Chat',
    category: 'General AI',
    description: 'Ask any question across GPT-4o, Claude Sonnet 4.5, DeepSeek, or Gemini through 1min.AI.',
    defaultModel: 'gpt-4o-mini',
    systemPrompt:
      'You are the 1min.AI Multi-Model Workspace assistant embedded inside OpenJarvis. Provide crisp, accurate, production-ready answers.',
    samplePrompt: 'Create a 5-step daily growth workflow connecting ClassIn, AnyChat.one, and ViralDashboard.',
  },
  {
    id: 'SOCIAL_POST_WRITER',
    name: 'ZW / MZ / ZA Social Post Writer',
    category: 'Marketing & Social',
    description: 'Draft country-isolated Facebook, Instagram, TikTok, and WhatsApp campaigns for ViralDashboard & AnyChat.',
    defaultModel: 'gpt-4o-mini',
    systemPrompt:
      'You are a Southern Africa social media copywriter. Respect country isolation: Zimbabwe (English, USD), Mozambique (natural Portuguese, MZN), South Africa (English, ZAR). Never promise refunds or free shipping.',
    samplePrompt: 'Write 3 short engaging posts for South Africa (ZAR) highlighting ProAgri SA farming solutions and WhatsApp inquiry CTA.',
  },
  {
    id: 'CODE_GENERATOR',
    name: 'Code & Webhook Architect',
    category: 'Developer Tools',
    description: 'Generate verified TypeScript/Node.js handlers, ClassIn MCP tool schemas, and webhook payload mappers.',
    defaultModel: 'claude-sonnet-4-5',
    systemPrompt:
      'You are a senior TypeScript security engineer. Always use raw-body signature verification, timingSafeEqual, replay guards, and zero hardcoded secrets.',
    samplePrompt: 'Write a TypeScript helper that validates a ClassIn recording.ready webhook payload and formats an AnyChat WhatsApp parent summary.',
  },
  {
    id: 'CONTENT_REWRITER',
    name: 'Content Rewriter & Polish',
    category: 'Writing Studio',
    description: 'Transform drafts into concise executive emails, WhatsApp replies, or high-converting landing copy.',
    defaultModel: 'gpt-4o',
    systemPrompt:
      'You are an executive editor. Rewrite the user text to be clear, persuasive, structured, and ready to publish without fluff.',
    samplePrompt: 'Rewrite this class reminder so parents immediately see the ClassIn launch steps, start time (SAST), and ZAR fee confirmation.',
  },
  {
    id: 'TRANSLATOR_PT_EN',
    name: 'English ↔ Portuguese (MZ) Translator',
    category: 'Localization',
    description: 'Translate campaigns, AnyChat replies, and lesson handouts cleanly between English and Mozambican Portuguese.',
    defaultModel: 'gpt-4o-mini',
    systemPrompt:
      'You are a bilingual English and Mozambican Portuguese translator. Preserve pricing currency (MZN / USD / ZAR), brand names, and natural warm tone.',
    samplePrompt: 'Translate to natural Mozambican Portuguese: Welcome to our live ClassIn workshop! Click the link 10 minutes before class starts.',
  },
  {
    id: 'CLASSIN_LESSON_BUILDER',
    name: 'ClassIn Blackboard & Quiz Builder',
    category: 'Education',
    description: 'Generate interactive ClassIn blackboard outlines, breakout activities, and CAPS/IEB quizzes.',
    defaultModel: 'deepseek-chat',
    systemPrompt:
      'You are a ClassIn interactive pedagogy designer aligned with South African CAPS/IEB standards. Include blackboard prompts, breakout room tasks, and a 5-question responder quiz.',
    samplePrompt: 'Build a 45-minute Grade 11 Mathematics ClassIn lesson on Quadratic Functions with blackboard prompts and a 5-question quiz.',
  },
];

export function getOneMinStatus() {
  const configured = hasSecret([...SECRET_CANDIDATES.oneminApiKey]);
  return {
    configured,
    appUrl: 'https://app.1min.ai/',
    docsUrl: 'https://docs.1min.ai/docs/api/openai-compatible',
    apiBase: ONEMIN_OPENAI_BASE,
    envVars: ['ONEMIN_API_KEY'],
    models: ONEMIN_MODELS,
    features: ONEMIN_FEATURES,
  };
}

export async function runOneMinStudio(params: {
  prompt: string;
  featureId?: string;
  model?: string;
  temperature?: number;
}): Promise<{
  ok: boolean;
  provider: string;
  model: string;
  featureId: string;
  featureName: string;
  output: string;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
  latencyMs: number;
}> {
  const apiKey = getSecretValue([...SECRET_CANDIDATES.oneminApiKey]);
  if (!apiKey) {
    throw new Error('1min.AI API key is not configured on the server. Add ONEMIN_API_KEY in Settings -> Secrets.');
  }

  const cleanPrompt = String(params.prompt || '').trim().slice(0, 6000);
  if (!cleanPrompt) {
    throw new Error('Prompt is required.');
  }

  const feature =
    ONEMIN_FEATURES.find((f) => f.id === params.featureId) || ONEMIN_FEATURES[0];

  const allowedModelIds = new Set(ONEMIN_MODELS.map((m) => m.id));
  const selectedModel =
    params.model && allowedModelIds.has(params.model) ? params.model : feature.defaultModel;

  const temperature =
    typeof params.temperature === 'number' && Number.isFinite(params.temperature)
      ? Math.min(Math.max(params.temperature, 0), 1.2)
      : 0.5;

  const started = Date.now();
  const res = await fetch(`${ONEMIN_OPENAI_BASE}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: selectedModel,
      temperature,
      max_tokens: 1800,
      messages: [
        { role: 'system', content: feature.systemPrompt },
        { role: 'user', content: cleanPrompt },
      ],
    }),
    signal: AbortSignal.timeout(45000),
  });

  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    json = null;
  }

  if (!res.ok) {
    const errMsg =
      (json?.error as Record<string, unknown> | undefined)?.message ||
      json?.message ||
      `1min.AI returned HTTP ${res.status}`;
    throw new Error(String(errMsg).slice(0, 300));
  }

  const choices = Array.isArray(json?.choices) ? (json.choices as Array<Record<string, unknown>>) : [];
  const firstMsg = (choices[0]?.message as Record<string, unknown> | undefined) || {};
  const output = String(firstMsg.content || '').trim();
  if (!output) {
    throw new Error('1min.AI returned an empty completion.');
  }

  const usageObj = (json?.usage as Record<string, unknown> | undefined) || {};
  const promptTokens = Number(usageObj.prompt_tokens || 0);
  const completionTokens = Number(usageObj.completion_tokens || 0);
  const totalTokens = Number(usageObj.total_tokens || promptTokens + completionTokens);

  return {
    ok: true,
    provider: '1min.ai',
    model: selectedModel,
    featureId: feature.id,
    featureName: feature.name,
    output,
    usage: { promptTokens, completionTokens, totalTokens },
    latencyMs: Date.now() - started,
  };
}
