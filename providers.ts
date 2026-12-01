import type express from 'express';
import { getSecretValue, SECRET_CANDIDATES } from './secrets-resolver.ts';

export interface ProviderModelEntry {
  id: string; // Prefixed ID, e.g. "nvidia/deepseek-ai/deepseek-r1"
  upstreamId: string; // Raw upstream model ID, e.g. "deepseek-ai/deepseek-r1"
  desc: string;
  contextWindow?: string;
}

export interface ProviderRegionOption {
  id: string;
  label: string;
  baseUrl: string;
}

export interface CloudProviderDefinition {
  id: 'longcat' | 'dashscope' | '1min' | 'nvidia';
  name: string;
  shortName: string;
  description: string;
  docsUrl: string;
  envKey: string;
  defaultBaseUrl: string;
  regions?: ProviderRegionOption[];
  models: ProviderModelEntry[];
  pricingPerMillion: { input: number; output: number };
}

export const CLOUD_PROVIDERS: CloudProviderDefinition[] = [
  {
    id: 'longcat',
    name: 'LongCat AI',
    shortName: 'LongCat',
    description: 'Meituan LongCat OpenAI-compatible platform for agentic reasoning and long-context coding.',
    docsUrl: 'https://longcat.ai/platform/docs/',
    envKey: 'LONGCAT_API_KEY',
    defaultBaseUrl: 'https://api.longcat.chat/openai/v1',
    pricingPerMillion: { input: 0.4, output: 1.6 },
    models: [
      {
        id: 'longcat/LongCat-2.5',
        upstreamId: 'LongCat-2.5',
        desc: 'LongCat 2.5 — flagship 1M-context multimodal & agentic coding model',
        contextWindow: '1M',
      },
      {
        id: 'longcat/LongCat-2.0',
        upstreamId: 'LongCat-2.0',
        desc: 'LongCat 2.0 — fast general-purpose chat & reasoning model',
        contextWindow: '256K',
      },
    ],
  },
  {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    shortName: 'NVIDIA NIM',
    description: 'GPU-accelerated NVIDIA Inference Microservices hosting Nemotron, Llama, DeepSeek, and Qwen.',
    docsUrl: 'https://docs.api.nvidia.com/',
    envKey: 'NVIDIA_API_KEY',
    defaultBaseUrl: 'https://integrate.api.nvidia.com/v1',
    pricingPerMillion: { input: 0.6, output: 1.8 },
    models: [
      {
        id: 'nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b',
        upstreamId: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
        desc: 'Nemotron 3.5 Super 120B — ultra-fast clean NVIDIA NIM fallback (~2.8s)',
        contextWindow: '128K',
      },
      {
        id: 'nvidia/nvidia/nemotron-3.5-lightning-30b-a3b',
        upstreamId: 'nvidia/nemotron-3.5-lightning-30b-a3b',
        desc: 'Nemotron 3.5 Lightning 30B — fast reasoning NIM fallback (~3.2s)',
        contextWindow: '128K',
      },
      {
        id: 'nvidia/stepfun-ai/step-5-preview',
        upstreamId: 'stepfun-ai/step-5-preview',
        desc: 'Step 5 Preview on NVIDIA NIM — fast general synthesis',
        contextWindow: '128K',
      },
      {
        id: 'nvidia/moonshotai/kimi-k3.1-pro',
        upstreamId: 'moonshotai/kimi-k3.1-pro',
        desc: 'Kimi K3.1 Pro on NVIDIA NIM — long-context deep agentic synthesis',
        contextWindow: '128K',
      },
      {
        id: 'nvidia/nvidia/nemotron-3-ultra-550b-a55b',
        upstreamId: 'nvidia/nemotron-3-ultra-550b-a55b',
        desc: 'Nemotron 3 Ultra 550B — flagship NVIDIA enterprise reasoning',
        contextWindow: '128K',
      },
    ],
  },
  {
    id: 'dashscope',
    name: 'Alibaba Cloud Model Studio',
    shortName: 'Model Studio',
    description: 'Alibaba Cloud Model Studio (DashScope) OpenAI-compatible API hosting Qwen flagship and coding models.',
    docsUrl: 'https://docs.modelstudio.console.alibabacloud.com/en/model-studio/what-is-model-studio',
    envKey: 'DASHSCOPE_API_KEY',
    defaultBaseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    regions: [
      {
        id: 'intl',
        label: 'International (Singapore)',
        baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
      },
      {
        id: 'us',
        label: 'US (Virginia)',
        baseUrl: 'https://dashscope-us.aliyuncs.com/compatible-mode/v1',
      },
      {
        id: 'hk',
        label: 'China (Hong Kong)',
        baseUrl: 'https://cn-hongkong.dashscope.aliyuncs.com/compatible-mode/v1',
      },
      {
        id: 'cn',
        label: 'China Mainland (Beijing)',
        baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      },
    ],
    pricingPerMillion: { input: 0.8, output: 2.4 },
    models: [
      {
        id: 'dashscope/qwen3-max',
        upstreamId: 'qwen3-max',
        desc: 'Qwen3 Max — flagship reasoning & multi-step agent model',
        contextWindow: '256K',
      },
      {
        id: 'dashscope/qwen-plus',
        upstreamId: 'qwen-plus',
        desc: 'Qwen Plus — balanced intelligence, latency, and cost',
        contextWindow: '128K',
      },
      {
        id: 'dashscope/qwen-turbo',
        upstreamId: 'qwen-turbo',
        desc: 'Qwen Turbo — high-throughput, low-latency inference',
        contextWindow: '1M',
      },
      {
        id: 'dashscope/qwen3-coder-plus',
        upstreamId: 'qwen3-coder-plus',
        desc: 'Qwen3 Coder Plus — specialized for agentic software engineering',
        contextWindow: '256K',
      },
      {
        id: 'dashscope/qwq-plus',
        upstreamId: 'qwq-plus',
        desc: 'QwQ Plus — deep chain-of-thought reasoning',
        contextWindow: '128K',
      },
    ],
  },
  {
    id: '1min',
    name: '1min.ai',
    shortName: '1min.ai',
    description: 'Unified OpenAI-compatible multi-model gateway aggregating GPT, Claude, Gemini, and DeepSeek.',
    docsUrl: 'https://docs.1min.ai/docs/api/openai-compatible',
    envKey: 'ONEMIN_API_KEY',
    defaultBaseUrl: 'https://api.1min.ai/openai/v1',
    pricingPerMillion: { input: 1.0, output: 4.0 },
    models: [
      {
        id: '1min/gpt-4o-mini',
        upstreamId: 'gpt-4o-mini',
        desc: 'GPT-4o Mini via 1min.ai — fast everyday assistant',
        contextWindow: '128K',
      },
      {
        id: '1min/gpt-4o',
        upstreamId: 'gpt-4o',
        desc: 'GPT-4o via 1min.ai — flagship multimodal model',
        contextWindow: '128K',
      },
      {
        id: '1min/claude-sonnet-4-5',
        upstreamId: 'claude-sonnet-4-5',
        desc: 'Claude Sonnet 4.5 via 1min.ai — coding & nuanced analysis',
        contextWindow: '200K',
      },
      {
        id: '1min/deepseek-chat',
        upstreamId: 'deepseek-chat',
        desc: 'DeepSeek Chat via 1min.ai — strong reasoning & efficiency',
        contextWindow: '128K',
      },
      {
        id: '1min/gemini-2.5-flash',
        upstreamId: 'gemini-2.5-flash',
        desc: 'Gemini 2.5 Flash via 1min.ai — high-speed multimodal',
        contextWindow: '1M',
      },
    ],
  },
];

// Runtime mutable state (region selection + dynamically discovered models)
const selectedRegions = new Map<string, string>([
  ['dashscope', process.env.DASHSCOPE_REGION || 'intl'],
]);
const discoveredModels = new Map<string, ProviderModelEntry[]>();
const lastSyncStatus = new Map<
  string,
  { ok: boolean; checkedAt: string; latencyMs: number; modelCount: number; message?: string }
>();

export function getProviderById(id: string): CloudProviderDefinition | undefined {
  return CLOUD_PROVIDERS.find((p) => p.id === id);
}

export function getProviderBaseUrl(provider: CloudProviderDefinition): string {
  if (provider.regions && provider.regions.length > 0) {
    const regionId = selectedRegions.get(provider.id) || provider.regions[0].id;
    const match = provider.regions.find((r) => r.id === regionId);
    if (match) return match.baseUrl;
  }
  return provider.defaultBaseUrl;
}

export function setProviderRegion(providerId: string, regionId: string): { ok: boolean; baseUrl?: string; error?: string } {
  const provider = getProviderById(providerId);
  if (!provider) return { ok: false, error: 'Unknown provider' };
  if (!provider.regions || provider.regions.length === 0) {
    return { ok: false, error: 'Provider does not support region switching' };
  }
  const region = provider.regions.find((r) => r.id === regionId);
  if (!region) {
    return { ok: false, error: `Unsupported region: ${regionId}` };
  }
  selectedRegions.set(provider.id, region.id);
  return { ok: true, baseUrl: region.baseUrl };
}

const PROVIDER_KEY_CANDIDATES: Record<CloudProviderDefinition['id'], readonly string[]> = {
  longcat: SECRET_CANDIDATES.longcatApiKey,
  dashscope: SECRET_CANDIDATES.dashscopeApiKey,
  '1min': SECRET_CANDIDATES.oneminApiKey,
  nvidia: SECRET_CANDIDATES.nvidiaApiKey,
};

export function getProviderApiKey(provider: CloudProviderDefinition): string {
  const candidates = PROVIDER_KEY_CANDIDATES[provider.id] || [provider.envKey];
  return getSecretValue([...candidates]);
}

export function getProviderModels(provider: CloudProviderDefinition): ProviderModelEntry[] {
  const dynamic = discoveredModels.get(provider.id);
  if (!dynamic || dynamic.length === 0) return provider.models;
  const seen = new Set<string>();
  const merged: ProviderModelEntry[] = [];
  for (const m of [...provider.models, ...dynamic]) {
    if (!seen.has(m.id)) {
      seen.add(m.id);
      merged.push(m);
    }
  }
  return merged;
}

export function resolveProviderForModel(
  modelId: string,
): { provider: CloudProviderDefinition; upstreamModel: string } | null {
  for (const provider of CLOUD_PROVIDERS) {
    const prefix = `${provider.id}/`;
    if (modelId.startsWith(prefix)) {
      return {
        provider,
        upstreamModel: modelId.slice(prefix.length),
      };
    }
  }
  // Unprefixed fallback matching well-known provider model names
  if (modelId.startsWith('LongCat-')) {
    const p = getProviderById('longcat')!;
    return { provider: p, upstreamModel: modelId };
  }
  if (/^(qwen3-max|qwen-max|qwen-plus|qwen-turbo|qwen3-coder|qwq-)/i.test(modelId)) {
    const p = getProviderById('dashscope')!;
    return { provider: p, upstreamModel: modelId };
  }
  return null;
}

export function listProvidersPublicStatus() {
  return CLOUD_PROVIDERS.map((p) => {
    const configured = Boolean(getProviderApiKey(p));
    const currentRegion = p.regions
      ? selectedRegions.get(p.id) || p.regions[0].id
      : undefined;
    return {
      id: p.id,
      name: p.name,
      shortName: p.shortName,
      description: p.description,
      docsUrl: p.docsUrl,
      envKey: p.envKey,
      baseUrl: getProviderBaseUrl(p),
      configured,
      region: currentRegion,
      regions: p.regions,
      models: getProviderModels(p),
      lastCheck: lastSyncStatus.get(p.id) || null,
    };
  });
}

export function listAllCloudModelInfos(createdSec: number) {
  const result: Array<{ id: string; object: string; created: number; owned_by: string }> = [];
  for (const provider of CLOUD_PROVIDERS) {
    for (const m of getProviderModels(provider)) {
      result.push({
        id: m.id,
        object: 'model',
        created: createdSec,
        owned_by: provider.id,
      });
    }
  }
  return result;
}

/**
 * Tests connectivity against the provider's official OpenAI-compatible `/models`
 * endpoint using the server-side API key, and caches discovered model IDs.
 */
export async function testAndSyncProvider(providerId: string): Promise<{
  ok: boolean;
  configured: boolean;
  latencyMs: number;
  modelCount: number;
  models: ProviderModelEntry[];
  message: string;
}> {
  const provider = getProviderById(providerId);
  if (!provider) {
    return {
      ok: false,
      configured: false,
      latencyMs: 0,
      modelCount: 0,
      models: [],
      message: 'Unknown provider',
    };
  }

  const apiKey = getProviderApiKey(provider);
  if (!apiKey) {
    const message = `Set ${provider.envKey} in Settings → Secrets to enable live ${provider.name} inference.`;
    const status = {
      ok: false,
      checkedAt: new Date().toISOString(),
      latencyMs: 0,
      modelCount: provider.models.length,
      message,
    };
    lastSyncStatus.set(provider.id, status);
    return {
      ok: false,
      configured: false,
      latencyMs: 0,
      modelCount: provider.models.length,
      models: getProviderModels(provider),
      message,
    };
  }

  const baseUrl = getProviderBaseUrl(provider);
  const started = Date.now();
  try {
    const resp = await fetch(`${baseUrl}/models`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(15_000),
    });
    const latencyMs = Date.now() - started;

    if (!resp.ok) {
      const errSnippet = (await resp.text().catch(() => '')).slice(0, 200);
      const message = `${provider.name} returned HTTP ${resp.status}${errSnippet ? `: ${errSnippet}` : ''}`;
      lastSyncStatus.set(provider.id, {
        ok: false,
        checkedAt: new Date().toISOString(),
        latencyMs,
        modelCount: getProviderModels(provider).length,
        message,
      });
      return {
        ok: false,
        configured: true,
        latencyMs,
        modelCount: getProviderModels(provider).length,
        models: getProviderModels(provider),
        message,
      };
    }

    const payload = (await resp.json().catch(() => ({}))) as {
      data?: Array<{ id?: string; owned_by?: string }>;
    };
    const rawList = Array.isArray(payload?.data) ? payload.data : [];
    const liveEntries: ProviderModelEntry[] = rawList
      .filter((m): m is { id: string; owned_by?: string } => typeof m?.id === 'string' && m.id.trim().length > 0)
      .slice(0, 60)
      .map((m) => ({
        id: `${provider.id}/${m.id}`,
        upstreamId: m.id,
        desc: `${m.id} (${provider.shortName} live catalog)`,
      }));

    if (liveEntries.length > 0) {
      discoveredModels.set(provider.id, liveEntries);
    }

    const merged = getProviderModels(provider);
    const message = `Connected to ${provider.name} (${liveEntries.length} live models discovered in ${latencyMs}ms)`;
    lastSyncStatus.set(provider.id, {
      ok: true,
      checkedAt: new Date().toISOString(),
      latencyMs,
      modelCount: merged.length,
      message,
    });
    return {
      ok: true,
      configured: true,
      latencyMs,
      modelCount: merged.length,
      models: merged,
      message,
    };
  } catch (err: unknown) {
    const latencyMs = Date.now() - started;
    const msg = err instanceof Error ? err.message : 'Connection failed';
    const message = `Could not reach ${provider.name}: ${msg}`;
    lastSyncStatus.set(provider.id, {
      ok: false,
      checkedAt: new Date().toISOString(),
      latencyMs,
      modelCount: getProviderModels(provider).length,
      message,
    });
    return {
      ok: false,
      configured: true,
      latencyMs,
      modelCount: getProviderModels(provider).length,
      models: getProviderModels(provider),
      message,
    };
  }
}

export interface ProxyChatResult {
  handled: boolean;
  promptTokens: number;
  completionTokens: number;
  content: string;
}

/**
 * Proxies an OpenAI-compatible `/chat/completions` call server-side to one of
 * the allowlisted external cloud providers (LongCat, Alibaba Model Studio,
 * 1min.ai, or NVIDIA NIM). Handles both SSE streaming and standard JSON.
 */
export async function proxyProviderChatCompletion(params: {
  provider: CloudProviderDefinition;
  upstreamModel: string;
  messages: Array<{ role: string; content: string }>;
  stream: boolean;
  temperature?: number;
  maxTokens?: number;
  res: express.Response;
  signal: AbortSignal;
  estimateTokens: (text: string) => number;
  allowFallback?: boolean;
}): Promise<ProxyChatResult & { error?: string }> {
  const { provider, upstreamModel, messages, stream, temperature, maxTokens, res, signal, estimateTokens, allowFallback } = params;
  const apiKey = getProviderApiKey(provider);
  const promptText = messages.map((m) => m.content).join(' ');
  const fallbackPromptTokens = estimateTokens(promptText);

  if (!apiKey) {
    if (allowFallback) {
      return {
        handled: false,
        promptTokens: fallbackPromptTokens,
        completionTokens: 0,
        content: '',
        error: `${provider.envKey} is not configured.`,
      };
    }
    const setupMsg =
      `### ${provider.name} API key required\n\n` +
      `To run **\`${upstreamModel}\`** live via **${provider.name}**, configure the server-side environment variable **\`${provider.envKey}\`** in **Settings → Secrets** (or your server environment).\n\n` +
      `- **Endpoint:** \`${getProviderBaseUrl(provider)}/chat/completions\`\n` +
      `- **Docs:** [${provider.docsUrl}](${provider.docsUrl})`;

    const completionTokens = estimateTokens(setupMsg);
    if (stream) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();
      res.write(
        `event: inference_start\ndata: ${JSON.stringify({ model: `${provider.id}/${upstreamModel}`, engine: 'cloud', turn: 1 })}\n\n`,
      );
      res.write(
        `data: ${JSON.stringify({
          id: `chatcmpl-${Date.now()}`,
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          model: `${provider.id}/${upstreamModel}`,
          choices: [{ index: 0, delta: { content: setupMsg }, finish_reason: null }],
        })}\n\n`,
      );
      res.write(
        `data: ${JSON.stringify({
          id: `chatcmpl-${Date.now()}`,
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          model: `${provider.id}/${upstreamModel}`,
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
          usage: {
            prompt_tokens: fallbackPromptTokens,
            completion_tokens: completionTokens,
            total_tokens: fallbackPromptTokens + completionTokens,
          },
        })}\n\n`,
      );
      res.write('data: [DONE]\n\n');
      res.end();
    } else {
      res.json({
        id: `chatcmpl-${Date.now()}`,
        object: 'chat.completion',
        created: Math.floor(Date.now() / 1000),
        model: `${provider.id}/${upstreamModel}`,
        choices: [{ index: 0, message: { role: 'assistant', content: setupMsg }, finish_reason: 'stop' }],
        usage: {
          prompt_tokens: fallbackPromptTokens,
          completion_tokens: completionTokens,
          total_tokens: fallbackPromptTokens + completionTokens,
        },
      });
    }
    return {
      handled: true,
      promptTokens: fallbackPromptTokens,
      completionTokens,
      content: setupMsg,
    };
  }

  const baseUrl = getProviderBaseUrl(provider);
  const body: Record<string, unknown> = {
    model: upstreamModel,
    messages,
    stream,
  };
  if (typeof temperature === 'number' && Number.isFinite(temperature)) {
    body.temperature = Math.min(Math.max(temperature, 0), 2);
  }
  if (typeof maxTokens === 'number' && Number.isFinite(maxTokens) && maxTokens > 0) {
    body.max_tokens = Math.min(Math.floor(maxTokens), 32768);
  }
  if (stream) {
    // Request token usage in final streaming chunk when supported
    body.stream_options = { include_usage: true };
  }

  const doRequest = (payload: Record<string, unknown>) =>
    fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: stream ? 'text/event-stream' : 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.any([signal, AbortSignal.timeout(35_000)]),
    });

  let upstream: globalThis.Response;
  try {
    upstream = await doRequest(body);
  } catch (err: unknown) {
    if (allowFallback) {
      return {
        handled: false,
        promptTokens: fallbackPromptTokens,
        completionTokens: 0,
        content: '',
        error: err instanceof Error ? err.message : `${provider.name} request timed out or failed`,
      };
    }
    throw err;
  }

  // Some OpenAI-compatible gateways reject stream_options — retry cleanly without it
  if (!upstream.ok && stream && body.stream_options && (upstream.status === 400 || upstream.status === 422)) {
    const retryBody = { ...body };
    delete retryBody.stream_options;
    upstream = await doRequest(retryBody);
  }

  if (!upstream.ok) {
    const rawErr = (await upstream.text().catch(() => '')).slice(0, 400);
    const errText = `**${provider.name} API error (${upstream.status}):** ${rawErr || upstream.statusText}`;
    if (allowFallback) {
      return {
        handled: false,
        promptTokens: fallbackPromptTokens,
        completionTokens: 0,
        content: '',
        error: errText,
      };
    }
    if (stream) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();
      res.write(
        `data: ${JSON.stringify({
          id: `chatcmpl-${Date.now()}`,
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          model: `${provider.id}/${upstreamModel}`,
          choices: [{ index: 0, delta: { content: errText }, finish_reason: 'stop' }],
        })}\n\n`,
      );
      res.write('data: [DONE]\n\n');
      res.end();
    } else {
      res.status(upstream.status).json({ error: { message: errText } });
    }
    return {
      handled: true,
      promptTokens: fallbackPromptTokens,
      completionTokens: estimateTokens(errText),
      content: errText,
    };
  }

  if (!stream) {
    const json = (await upstream.json()) as {
      choices?: Array<{ message?: { content?: string | null; reasoning_content?: string | null } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };
    const msg = json.choices?.[0]?.message;
    const content = msg?.content || msg?.reasoning_content || '';
    if (msg && !msg.content && content) {
      msg.content = content;
    }
    const promptTokens = json.usage?.prompt_tokens ?? fallbackPromptTokens;
    const completionTokens = json.usage?.completion_tokens ?? estimateTokens(content);
    res.json(json);
    return { handled: true, promptTokens, completionTokens, content };
  }

  // Stream upstream SSE chunks to client
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(
    `event: inference_start\ndata: ${JSON.stringify({ model: `${provider.id}/${upstreamModel}`, engine: 'cloud', turn: 1 })}\n\n`,
  );

  let fullContent = '';
  let promptTokens = fallbackPromptTokens;
  let completionTokens = 0;
  let inThinking = false;

  try {
    if (upstream.body) {
      const reader = upstream.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith('data:')) continue;
            const dataStr = line.slice(5).trim();
            if (!dataStr || dataStr === '[DONE]') continue;

            try {
              const chunk = JSON.parse(dataStr) as {
                id?: string;
                created?: number;
                model?: string;
                usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
                choices?: Array<{
                  delta?: { content?: string; reasoning_content?: string };
                  finish_reason?: string | null;
                }>;
              };
              if (chunk.usage) {
                if (typeof chunk.usage.prompt_tokens === 'number') promptTokens = chunk.usage.prompt_tokens;
                if (typeof chunk.usage.completion_tokens === 'number') completionTokens = chunk.usage.completion_tokens;
              }
              const delta = chunk.choices?.[0]?.delta;
              const reasoning = delta?.reasoning_content || '';
              const content = delta?.content || '';

              let emittedText = '';
              if (reasoning) {
                if (!inThinking) {
                  inThinking = true;
                  emittedText += '> *Thinking:* ';
                }
                emittedText += reasoning.replace(/\n/g, '\n> ');
              }
              if (content) {
                if (inThinking) {
                  inThinking = false;
                  emittedText += '\n\n';
                }
                emittedText += content;
              }

              if (emittedText && !res.writableEnded) {
                fullContent += emittedText;
                res.write(
                  `data: ${JSON.stringify({
                    id: chunk.id || `chatcmpl-${Date.now()}`,
                    object: 'chat.completion.chunk',
                    created: chunk.created || Math.floor(Date.now() / 1000),
                    model: `${provider.id}/${upstreamModel}`,
                    choices: [{ index: 0, delta: { content: emittedText }, finish_reason: null }],
                  })}\n\n`,
                );
              }
            } catch {
              // Skip malformed SSE frames
            }
          }
        }
      } finally {
        reader.releaseLock();
      }
    }

    if (completionTokens === 0) {
      completionTokens = estimateTokens(fullContent);
    }

    if (!res.writableEnded) {
      res.write(
        `data: ${JSON.stringify({
          id: `chatcmpl-${Date.now()}`,
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          model: `${provider.id}/${upstreamModel}`,
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
          usage: {
            prompt_tokens: promptTokens,
            completion_tokens: completionTokens,
            total_tokens: promptTokens + completionTokens,
          },
        })}\n\n`,
      );
      res.write('data: [DONE]\n\n');
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }

  return { handled: true, promptTokens, completionTokens, content: fullContent };
}

export async function completeProviderChat(params: {
  provider: CloudProviderDefinition;
  upstreamModel: string;
  messages: Array<{ role: string; content: string }>;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}): Promise<{
  ok: boolean;
  content: string;
  promptTokens: number;
  completionTokens: number;
  error?: string;
}> {
  const apiKey = getProviderApiKey(params.provider);
  if (!apiKey) {
    return {
      ok: false,
      content: '',
      promptTokens: 0,
      completionTokens: 0,
      error: `${params.provider.envKey} is not configured.`,
    };
  }
  const baseUrl = getProviderBaseUrl(params.provider);
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        model: params.upstreamModel,
        messages: params.messages,
        stream: false,
        ...(typeof params.temperature === 'number' ? { temperature: params.temperature } : {}),
        ...(typeof params.maxTokens === 'number' ? { max_tokens: params.maxTokens } : {}),
      }),
      signal: AbortSignal.timeout(params.timeoutMs ?? 25_000),
    });
    if (!res.ok) {
      const errText = (await res.text().catch(() => '')).slice(0, 300);
      return {
        ok: false,
        content: '',
        promptTokens: 0,
        completionTokens: 0,
        error: `${params.provider.name} HTTP ${res.status}${errText ? `: ${errText}` : ''}`,
      };
    }
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const msg = json.choices?.[0]?.message;
    const rawContent = typeof msg?.content === 'string' ? msg.content : '';
    const cleanedContent = rawContent
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/^<think>[\s\S]*$/i, '')
      .trim();
    return {
      ok: Boolean(cleanedContent),
      content: cleanedContent,
      promptTokens: Number(json.usage?.prompt_tokens || 0),
      completionTokens: Number(json.usage?.completion_tokens || 0),
      error: cleanedContent ? undefined : 'Empty completion returned.',
    };
  } catch (err: unknown) {
    return {
      ok: false,
      content: '',
      promptTokens: 0,
      completionTokens: 0,
      error: err instanceof Error ? err.message : 'Upstream completion failed',
    };
  }
}

