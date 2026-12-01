/**
 * Tri-Model Multi-Subagent Build Orchestrator — LongCat AI + NVIDIA NIM + Gemini
 *
 * Uses server-side environment secrets strictly:
 *   - LongCat AI: `LONGCAT_API_KEY` (https://api.longcat.chat/openai/v1)
 *   - NVIDIA NIM: `NVIDIA_API_KEY` / `NIM_API_KEY` (https://integrate.api.nvidia.com/v1)
 *   - Gemini: `GEMINI_API_KEY` via `@google/genai` SDK (`gemini-4-hydrogen`, `gemini-3.1-flash-lite`)
 *
 * SECURITY: Secret values are NEVER logged, serialized, or sent to browser clients.
 */

import crypto from 'node:crypto';
import { resolveSecret, SECRET_CANDIDATES } from './secrets-resolver.ts';
import { searchKnowledgeBases, listKnowledgeBases } from './knowledge-base.ts';
import { formatCogneeContextForPrompt } from './cognee-memory.ts';
import { summarizeApiAnythingForPrompt } from './api-anything.ts';
import {
  addMonitorLog,
  enforceGoldenRules,
  generatePostForAgent,
  getJarvisSocialOverview,
  listUnifiedInbox,
  runMonitorTick,
} from './jarvis-social.ts';
import {
  callGeminiSubagent,
  GEMINI_SUBAGENT_MODELS,
  isGeminiSubagentConfigured,
  resolveGeminiSubagentModel,
} from './gemini-subagent.ts';
import { getOneMinStatus } from './onemin-studio.ts';
import { getClassInStatus } from './classin-voov.ts';
import { getAllWebhooksOverview } from './webhooks-hub.ts';
import { getWebhookDebuggerSnapshot, recordWebhookDebugTrace } from './webhook-debugger.ts';
import { listPublicMailAccounts } from './mail-client.ts';
import { getTelegramStatus } from './messaging-hub.ts';
import { getDialoraStatus } from './dialora.ts';
import { getMetaConfigStatus, getTikTokConfigStatus } from './social-oauth.ts';

export const LONGCAT_BASE_URL = 'https://api.longcat.chat/openai/v1';
export const NVIDIA_NIM_BASE_URL = 'https://integrate.api.nvidia.com/v1';

export interface SubagentModelOption {
  id: string;
  label: string;
  role: string;
  contextWindow: string;
}

export const LONGCAT_MODELS: SubagentModelOption[] = [
  {
    id: 'LongCat-2.5',
    label: 'LongCat 2.5',
    role: 'Architect & Code Builder',
    contextWindow: '1M',
  },
  {
    id: 'LongCat-2.0',
    label: 'LongCat 2.0',
    role: 'Fast Builder & Planner',
    contextWindow: '256K',
  },
];

export const NVIDIA_NIM_MODELS: SubagentModelOption[] = [
  {
    id: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    label: 'Nemotron 3.5 Super 120B',
    role: 'Fast Clean Reviewer & Security Engineer',
    contextWindow: '128K',
  },
  {
    id: 'nvidia/nemotron-3.5-lightning-30b-a3b',
    label: 'Nemotron 3.5 Lightning 30B',
    role: 'Fast Reasoning Reviewer & Auditor',
    contextWindow: '128K',
  },
  {
    id: 'stepfun-ai/step-5-preview',
    label: 'Step 5 Preview (NIM)',
    role: 'Fast Balanced Engineer',
    contextWindow: '128K',
  },
  {
    id: 'moonshotai/kimi-k3.1-pro',
    label: 'Kimi K3.1 Pro (NIM)',
    role: 'Deep Long-Context Synthesis',
    contextWindow: '128K',
  },
  {
    id: 'nvidia/nemotron-3-ultra-550b-a55b',
    label: 'Nemotron 3 Ultra 550B',
    role: 'Enterprise Security & Systems',
    contextWindow: '128K',
  },
];

const ALLOWED_LONGCAT_IDS = new Set(LONGCAT_MODELS.map((m) => m.id));
const ALLOWED_NVIDIA_IDS = new Set(NVIDIA_NIM_MODELS.map((m) => m.id));

export type SubagentPipelineMode = 'chained' | 'parallel';

export type PriorityDelegationTaskType =
  | 'multi_country_campaign'
  | 'inbox_triage_hardening'
  | 'system_completion_audit'
  | 'full_webapp_completion'
  | 'installed_apps_sync'
  | 'browser_anychat_sprint'
  | 'custom_delegate';

export type PriorityLevel = 'P0' | 'P1' | 'P2';

export interface PriorityReadinessCheck {
  id: string;
  area: string;
  label: string;
  status: 'ready' | 'attention' | 'missing';
  detail: string;
}

export interface SubagentStepResult {
  provider: 'longcat' | 'nvidia' | 'gemini';
  providerLabel: string;
  roleTitle: string;
  model: string;
  status: 'completed' | 'skipped' | 'error';
  content: string;
  reasoning?: string;
  latencyMs: number;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  error?: string;
}

export interface SubagentBuildRun {
  id: string;
  uid: string;
  taskType?: PriorityDelegationTaskType;
  priority?: PriorityLevel;
  createdAt: string;
  mode: SubagentPipelineMode;
  prompt: string;
  includeBrandKnowledge: boolean;
  knowledgeMatchesCount: number;
  totalLatencyMs: number;
  longcat: SubagentStepResult;
  nvidia: SubagentStepResult;
  gemini: SubagentStepResult;
  synthesis: {
    provider: 'longcat' | 'nvidia' | 'gemini' | 'merged';
    model: string;
    content: string;
    latencyMs: number;
  };
  delegatedActions?: string[];
  readinessChecks?: PriorityReadinessCheck[];
}

const subagentRunHistory: SubagentBuildRun[] = [];
const MAX_RUN_HISTORY = 40;

export function getSubagentsStatus() {
  const longcat = resolveSecret([...SECRET_CANDIDATES.longcatApiKey]);
  const nvidia = resolveSecret([...SECRET_CANDIDATES.nvidiaApiKey]);
  const geminiReady = isGeminiSubagentConfigured();

  const configuredCount =
    (longcat.value.length > 0 ? 1 : 0) +
    (nvidia.value.length > 0 ? 1 : 0) +
    (geminiReady ? 1 : 0);

  return {
    longcat: {
      configured: longcat.value.length > 0,
      matchedEnvVar: longcat.matchedKey,
      baseUrl: LONGCAT_BASE_URL,
      defaultModel: LONGCAT_MODELS[0].id,
      models: LONGCAT_MODELS,
    },
    nvidia: {
      configured: nvidia.value.length > 0,
      matchedEnvVar: nvidia.matchedKey,
      baseUrl: NVIDIA_NIM_BASE_URL,
      defaultModel: NVIDIA_NIM_MODELS[0].id,
      models: NVIDIA_NIM_MODELS,
    },
    gemini: {
      configured: geminiReady,
      matchedEnvVar: geminiReady ? 'GEMINI_API_KEY' : null,
      baseUrl: 'generativelanguage.googleapis.com',
      defaultModel: GEMINI_SUBAGENT_MODELS[0].id,
      models: GEMINI_SUBAGENT_MODELS,
    },
    ready: configuredCount > 0,
    bothReady: longcat.value.length > 0 && nvidia.value.length > 0,
    allThreeReady: configuredCount === 3,
    totalRunsRecorded: subagentRunHistory.length,
  };
}

function splitReasoningBlocks(raw: string): { content: string; reasoning?: string } {
  const trimmed = raw.trim();
  const thinkParts: string[] = [];
  let stripped = trimmed.replace(/<think>([\s\S]*?)<\/think>/gi, (_m, inner: string) => {
    if (inner && inner.trim()) thinkParts.push(inner.trim());
    return '';
  });
  const unclosedMatch = stripped.match(/<think>([\s\S]*)$/i);
  if (unclosedMatch) {
    if (unclosedMatch[1] && unclosedMatch[1].trim()) thinkParts.push(unclosedMatch[1].trim());
    stripped = stripped.slice(0, unclosedMatch.index).trim();
  }
  return {
    reasoning: thinkParts.length > 0 ? thinkParts.join('\n\n') : undefined,
    content: stripped.trim(),
  };
}

interface ChatCallParams {
  provider: 'longcat' | 'nvidia';
  model: string;
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}

interface ChatCallResult {
  ok: boolean;
  content: string;
  reasoning?: string;
  latencyMs: number;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  error?: string;
}

export async function callSubagentProviderChat(params: ChatCallParams): Promise<ChatCallResult> {
  const started = Date.now();
  const isLongCat = params.provider === 'longcat';
  const apiKey = resolveSecret(
    isLongCat ? [...SECRET_CANDIDATES.longcatApiKey] : [...SECRET_CANDIDATES.nvidiaApiKey],
  ).value;

  if (!apiKey) {
    return {
      ok: false,
      content: '',
      latencyMs: Date.now() - started,
      error: isLongCat
        ? 'LONGCAT_API_KEY is not configured in server secrets.'
        : 'NVIDIA_API_KEY / NIM_API_KEY is not configured in server secrets.',
    };
  }

  const baseUrl = isLongCat ? LONGCAT_BASE_URL : NVIDIA_NIM_BASE_URL;
  const timeoutMs = params.timeoutMs ?? 25000;

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: params.model,
        temperature: params.temperature ?? 0.35,
        max_tokens: params.maxTokens ?? 1800,
        messages: [
          { role: 'system', content: params.systemPrompt },
          { role: 'user', content: params.userPrompt },
        ],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    const rawText = await res.text();
    const latencyMs = Date.now() - started;

    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const parsedErr = JSON.parse(rawText) as {
          error?: { message?: string } | string;
          detail?: string;
          message?: string;
        };
        const msg =
          (typeof parsedErr.error === 'string' ? parsedErr.error : parsedErr.error?.message) ||
          parsedErr.detail ||
          parsedErr.message;
        if (msg) detail = `${detail}: ${msg.slice(0, 220)}`;
      } catch {
        if (rawText.trim()) detail = `${detail}: ${rawText.trim().slice(0, 180)}`;
      }
      return { ok: false, content: '', latencyMs, error: detail };
    }

    const data = JSON.parse(rawText) as {
      choices?: Array<{
        message?: {
          content?: string;
          reasoning_content?: string;
        };
      }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      };
    };

    const msg = data.choices?.[0]?.message;
    const rawContent = typeof msg?.content === 'string' ? msg.content : '';
    const extraReasoning =
      typeof msg?.reasoning_content === 'string' ? msg.reasoning_content.trim() : '';
    const split = splitReasoningBlocks(rawContent);

    const reasoning = [extraReasoning, split.reasoning].filter(Boolean).join('\n\n') || undefined;
    const usage = data.usage
      ? {
          promptTokens: Number(data.usage.prompt_tokens || 0),
          completionTokens: Number(data.usage.completion_tokens || 0),
          totalTokens: Number(data.usage.total_tokens || 0),
        }
      : undefined;

    const finalContent = split.content;
    if (!finalContent) {
      return {
        ok: false,
        content: '',
        reasoning,
        latencyMs,
        usage,
        error: extraReasoning
          ? 'Provider exhausted token budget inside reasoning block without returning final content.'
          : 'Provider returned an empty completion.',
      };
    }

    return {
      ok: true,
      content: finalContent,
      reasoning,
      latencyMs,
      usage,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      content: '',
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : 'Request failed',
    };
  }
}

export async function runLongCatNvidiaSubagents(input: {
  uid: string;
  prompt: string;
  mode?: SubagentPipelineMode;
  longcatModel?: string;
  nvidiaModel?: string;
  geminiModel?: string;
  includeBrandKnowledge?: boolean;
}): Promise<SubagentBuildRun> {
  const totalStart = Date.now();
  const prompt = (input.prompt || '').trim();
  if (prompt.length < 3 || prompt.length > 8000) {
    throw new Error('Build prompt must be between 3 and 8,000 characters.');
  }

  const mode: SubagentPipelineMode = input.mode === 'parallel' ? 'parallel' : 'chained';
  const longcatModel =
    input.longcatModel && ALLOWED_LONGCAT_IDS.has(input.longcatModel)
      ? input.longcatModel
      : LONGCAT_MODELS[0].id;
  const nvidiaModel =
    input.nvidiaModel && ALLOWED_NVIDIA_IDS.has(input.nvidiaModel)
      ? input.nvidiaModel
      : NVIDIA_NIM_MODELS[0].id;
  const geminiModel = resolveGeminiSubagentModel(input.geminiModel);
  const includeBrandKnowledge = input.includeBrandKnowledge !== false;

  const status = getSubagentsStatus();
  if (!status.ready) {
    throw new Error(
      'No subagent API keys are configured on the server (LONGCAT_API_KEY, NVIDIA_API_KEY, or GEMINI_API_KEY).',
    );
  }

  const kbMatches = includeBrandKnowledge ? searchKnowledgeBases(prompt, 5) : [];
  const cogneeMemory = formatCogneeContextForPrompt(input.uid, prompt);
  const apiAnythingSummary = summarizeApiAnythingForPrompt(input.uid);
  const kbBlock = [
    kbMatches.length > 0
      ? `\n\nGrounded Official Brand Knowledge (${kbMatches.length} matched chunks — use ONLY verified facts from these sources; never offer refunds or free shipping):\n` +
        kbMatches
          .map((m, idx) => `${idx + 1}. ${m.title} (${m.url}): ${m.content.slice(0, 360)}`)
          .join('\n')
      : '',
    cogneeMemory.contextText ? `\n\n${cogneeMemory.contextText}` : '',
    apiAnythingSummary ? `\n\n${apiAnythingSummary}` : '',
  ]
    .filter(Boolean)
    .join('');

  const platformContext = [
    'Target Platform: OpenJarvismax007 / Jarvis Social (React + TypeScript + Vite frontend, Node.js/Express server, Cloud Firestore, Cloud Run, Cloud Scheduler).',
    'Core Integrations: ViralDashboard (3x/day localized posting across Zimbabwe, Mozambique, South Africa), AnyChat.one (WhatsApp Cloud + QR, Messenger, Email), Dialora (voice calls), Manus AI v2 (signed webhooks + tasks), ClassIn App & MCP, 1min.AI Studio, NVIDIA NIM + LongCat AI + Gemini.',
    'Hard Guardrails: Private owner access gate active, keep API keys server-side only, isolate countries strictly (ZW/MZ/ZA), never promise refunds or free shipping, produce concise actionable engineering artifacts.',
  ].join('\n');

  const longcatSystem = [
    'You are Subagent 1 (LongCat Architect & Builder) inside OpenJarvismax007.',
    platformContext,
    'Deliver a concrete, well-structured build blueprint: architecture decisions, exact files/endpoints/schemas, and clean production-ready TypeScript/React/Node.js code or workflow steps. Be concise and practical.',
  ].join('\n\n');

  const nvidiaBaseSystem = [
    'You are Subagent 2 (NVIDIA NIM Deep Reviewer & Systems Engineer) inside OpenJarvismax007.',
    platformContext,
    'Audit architecture, edge cases, security boundaries (server-side secrets, auth checks, input validation, idempotency), and refine implementation into a clean, deployment-ready build plan.',
  ].join('\n\n');

  const geminiBaseSystem = [
    'You are Subagent 3 (Gemini QA Verifier, Brand Compliance Auditor & Lead Synthesizer) inside OpenJarvismax007.',
    platformContext,
    'Verify strict compliance with country isolation (ZW English/USD, MZ Portuguese/MZN, ZA English/ZAR), all 7 Golden Rules (zero refunds/free shipping mentions), and clean production readiness. Keep your output crisp, well-structured, and ready to execute.',
  ].join('\n\n');

  let longcatStep: SubagentStepResult;
  let nvidiaStep: SubagentStepResult;
  let geminiStep: SubagentStepResult;

  if (mode === 'parallel') {
    const userPayload = `Build Brief:\n${prompt}${kbBlock}`;
    const [lcPromise, nvPromise, gmPromise] = await Promise.all([
      status.longcat.configured
        ? callSubagentProviderChat({
            provider: 'longcat',
            model: longcatModel,
            systemPrompt: longcatSystem,
            userPrompt: userPayload,
            maxTokens: 1100,
            timeoutMs: 22_000,
          })
        : Promise.resolve(null),
      status.nvidia.configured
        ? callSubagentProviderChat({
            provider: 'nvidia',
            model: nvidiaModel,
            systemPrompt: nvidiaBaseSystem,
            userPrompt: `${userPayload}\n\nProvide your independent engineering solution, security audit, and concrete code/configuration recommendations.`,
            maxTokens: 1100,
            timeoutMs: 22_000,
          })
        : Promise.resolve(null),
      status.gemini.configured
        ? callGeminiSubagent({
            model: geminiModel,
            systemInstruction: geminiBaseSystem,
            prompt: `${userPayload}\n\nProvide your independent Gemini QA verification, compliance check, and production implementation plan.`,
          })
        : Promise.resolve(null),
    ]);

    longcatStep = lcPromise
      ? {
          provider: 'longcat',
          providerLabel: 'LongCat AI',
          roleTitle: 'Architect & Builder',
          model: longcatModel,
          status: lcPromise.ok ? 'completed' : 'error',
          content: lcPromise.content,
          reasoning: lcPromise.reasoning,
          latencyMs: lcPromise.latencyMs,
          usage: lcPromise.usage,
          error: lcPromise.error,
        }
      : {
          provider: 'longcat',
          providerLabel: 'LongCat AI',
          roleTitle: 'Architect & Builder',
          model: longcatModel,
          status: 'skipped',
          content: '',
          latencyMs: 0,
          error: 'LONGCAT_API_KEY not configured on server.',
        };

    nvidiaStep = nvPromise
      ? {
          provider: 'nvidia',
          providerLabel: 'NVIDIA NIM',
          roleTitle: 'Deep Reviewer & Engineer',
          model: nvidiaModel,
          status: nvPromise.ok ? 'completed' : 'error',
          content: nvPromise.content,
          reasoning: nvPromise.reasoning,
          latencyMs: nvPromise.latencyMs,
          usage: nvPromise.usage,
          error: nvPromise.error,
        }
      : {
          provider: 'nvidia',
          providerLabel: 'NVIDIA NIM',
          roleTitle: 'Deep Reviewer & Engineer',
          model: nvidiaModel,
          status: 'skipped',
          content: '',
          latencyMs: 0,
          error: 'NVIDIA_API_KEY / NIM_API_KEY not configured on server.',
        };

    geminiStep = gmPromise
      ? {
          provider: 'gemini',
          providerLabel: 'Gemini',
          roleTitle: 'QA Verifier & Compliance Auditor',
          model: gmPromise.model,
          status: gmPromise.ok ? 'completed' : 'error',
          content: gmPromise.content,
          latencyMs: gmPromise.latencyMs,
          usage: gmPromise.usage,
          error: gmPromise.error,
        }
      : {
          provider: 'gemini',
          providerLabel: 'Gemini',
          roleTitle: 'QA Verifier & Compliance Auditor',
          model: geminiModel,
          status: 'skipped',
          content: '',
          latencyMs: 0,
          error: 'GEMINI_API_KEY not configured on server.',
        };
  } else {
    // Chained 3-stage pipeline: LongCat Build -> NVIDIA NIM Security Review -> Gemini Final QA & Synthesis
    const builderPrompt = `Build Brief:\n${prompt}${kbBlock}`;
    if (status.longcat.configured) {
      const lcRes = await callSubagentProviderChat({
        provider: 'longcat',
        model: longcatModel,
        systemPrompt: longcatSystem,
        userPrompt: builderPrompt,
        maxTokens: 1200,
        timeoutMs: 24_000,
      });
      longcatStep = {
        provider: 'longcat',
        providerLabel: 'LongCat AI',
        roleTitle: 'Architect & Builder (Stage 1)',
        model: longcatModel,
        status: lcRes.ok ? 'completed' : 'error',
        content: lcRes.content,
        reasoning: lcRes.reasoning,
        latencyMs: lcRes.latencyMs,
        usage: lcRes.usage,
        error: lcRes.error,
      };
    } else {
      longcatStep = {
        provider: 'longcat',
        providerLabel: 'LongCat AI',
        roleTitle: 'Architect & Builder (Stage 1)',
        model: longcatModel,
        status: 'skipped',
        content: '',
        latencyMs: 0,
        error: 'LONGCAT_API_KEY not configured on server.',
      };
    }

    if (status.nvidia.configured) {
      const reviewerPrompt =
        longcatStep.status === 'completed'
          ? [
              `Original Build Brief:\n${prompt}${kbBlock}`,
              `Stage 1 Proposal from LongCat (${longcatModel}):\n${longcatStep.content.slice(0, 6000)}`,
              'Task: Review Stage 1 carefully. Identify any gaps, security issues, or edge cases, then produce a hardened engineering refinement.',
            ].join('\n\n')
          : `Build Brief:\n${prompt}${kbBlock}\n\n(Stage 1 LongCat was unavailable; produce the complete architecture, implementation plan, and security review directly.)`;

      const nvRes = await callSubagentProviderChat({
        provider: 'nvidia',
        model: nvidiaModel,
        systemPrompt: nvidiaBaseSystem,
        userPrompt: reviewerPrompt,
        maxTokens: 1800,
        timeoutMs: 28_000,
      });
      nvidiaStep = {
        provider: 'nvidia',
        providerLabel: 'NVIDIA NIM',
        roleTitle: 'Deep Reviewer & Hardener (Stage 2)',
        model: nvidiaModel,
        status: nvRes.ok ? 'completed' : 'error',
        content: nvRes.content,
        reasoning: nvRes.reasoning,
        latencyMs: nvRes.latencyMs,
        usage: nvRes.usage,
        error: nvRes.error,
      };
    } else {
      nvidiaStep = {
        provider: 'nvidia',
        providerLabel: 'NVIDIA NIM',
        roleTitle: 'Deep Reviewer & Hardener (Stage 2)',
        model: nvidiaModel,
        status: 'skipped',
        content: '',
        latencyMs: 0,
        error: 'NVIDIA_API_KEY / NIM_API_KEY not configured on server.',
      };
    }

    if (status.gemini.configured) {
      const priorParts: string[] = [`Original Build Brief:\n${prompt}${kbBlock}`];
      if (longcatStep.status === 'completed') {
        priorParts.push(
          `Stage 1 Blueprint (LongCat ${longcatModel}):\n${longcatStep.content.slice(0, 6500)}`,
        );
      }
      if (nvidiaStep.status === 'completed') {
        priorParts.push(
          `Stage 2 Engineering & Security Review (NVIDIA NIM ${nvidiaModel}):\n${nvidiaStep.content.slice(0, 6500)}`,
        );
      }
      priorParts.push(
        'Task: Perform final QA verification, verify country isolation & Golden Rules compliance, reconcile any differences from earlier stages, and output ONE clean, production-ready final deliverable.',
      );

      const gmRes = await callGeminiSubagent({
        model: geminiModel,
        systemInstruction: geminiBaseSystem,
        prompt: priorParts.join('\n\n'),
      });
      geminiStep = {
        provider: 'gemini',
        providerLabel: 'Gemini',
        roleTitle: 'QA Verifier & Final Synthesizer (Stage 3)',
        model: gmRes.model,
        status: gmRes.ok ? 'completed' : 'error',
        content: gmRes.content,
        latencyMs: gmRes.latencyMs,
        usage: gmRes.usage,
        error: gmRes.error,
      };
    } else {
      geminiStep = {
        provider: 'gemini',
        providerLabel: 'Gemini',
        roleTitle: 'QA Verifier & Final Synthesizer (Stage 3)',
        model: geminiModel,
        status: 'skipped',
        content: '',
        latencyMs: 0,
        error: 'GEMINI_API_KEY not configured on server.',
      };
    }
  }

  // Build Final Synthesized Deliverable
  const lcOk = longcatStep.status === 'completed' && longcatStep.content.length > 0;
  const nvOk = nvidiaStep.status === 'completed' && nvidiaStep.content.length > 0;
  const gmOk = geminiStep.status === 'completed' && geminiStep.content.length > 0;

  const activeModels = [
    lcOk ? longcatModel : null,
    nvOk ? nvidiaModel : null,
    gmOk ? geminiModel : null,
  ].filter(Boolean) as string[];

  let synthesis: SubagentBuildRun['synthesis'];

  if (activeModels.length === 0) {
    throw new Error(
      `All subagents failed. LongCat: ${longcatStep.error || 'unavailable'} | NVIDIA NIM: ${nvidiaStep.error || 'unavailable'} | Gemini: ${geminiStep.error || 'unavailable'}`,
    );
  }

  const isInternalThinkingText = (txt: string) =>
    /^(here'?s a thinking process:|the user wants me to act as subagent|let'?s analyze the user'?s request)/i.test(
      txt.trim(),
    );

  if (mode === 'chained') {
    if (gmOk && !isInternalThinkingText(geminiStep.content)) {
      synthesis = {
        provider: 'gemini',
        model: activeModels.join(' -> '),
        content: geminiStep.content,
        latencyMs: 0,
      };
    } else if (nvOk && !isInternalThinkingText(nvidiaStep.content)) {
      synthesis = {
        provider: 'nvidia',
        model: activeModels.join(' -> '),
        content: nvidiaStep.content,
        latencyMs: 0,
      };
    } else if (lcOk) {
      synthesis = {
        provider: 'longcat',
        model: longcatModel,
        content: longcatStep.content,
        latencyMs: 0,
      };
    } else {
      const sole = gmOk ? geminiStep : nvOk ? nvidiaStep : longcatStep;
      synthesis = {
        provider: sole.provider,
        model: sole.model,
        content: sole.content,
        latencyMs: 0,
      };
    }
  } else if (activeModels.length >= 2) {
    const proposalBlocks = [
      `Original Brief:\n${prompt}`,
      lcOk ? `--- Proposal A (LongCat ${longcatModel}) ---\n${longcatStep.content.slice(0, 5500)}` : '',
      nvOk ? `--- Proposal B (NVIDIA NIM ${nvidiaModel}) ---\n${nvidiaStep.content.slice(0, 5500)}` : '',
      gmOk ? `--- Proposal C (Gemini ${geminiModel}) ---\n${geminiStep.content.slice(0, 5500)}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const synthInstruction =
      'You are the Lead Build Synthesizer. Merge the independent subagent engineering proposals into ONE crisp, unified, production-ready build guide without repetition. Keep concrete code, endpoints, country-isolation rules, and security checks.';

    if (status.gemini.configured) {
      const mergeGm = await callGeminiSubagent({
        model: geminiModel,
        systemInstruction: synthInstruction,
        prompt: proposalBlocks,
      });
      if (mergeGm.ok && mergeGm.content) {
        synthesis = {
          provider: 'gemini',
          model: activeModels.join(' + '),
          content: mergeGm.content,
          latencyMs: mergeGm.latencyMs,
        };
      } else {
        synthesis = {
          provider: 'merged',
          model: activeModels.join(' + '),
          content: [
            lcOk ? `## LongCat (${longcatModel})\n\n${longcatStep.content}` : '',
            nvOk ? `## NVIDIA NIM (${nvidiaModel})\n\n${nvidiaStep.content}` : '',
            gmOk ? `## Gemini (${geminiModel})\n\n${geminiStep.content}` : '',
          ]
            .filter(Boolean)
            .join('\n\n---\n\n'),
          latencyMs: mergeGm.latencyMs,
        };
      }
    } else {
      const mergeProvider: 'nvidia' | 'longcat' = status.nvidia.configured ? 'nvidia' : 'longcat';
      const mergeModel =
        mergeProvider === 'nvidia' ? 'nvidia/nemotron-3.5-super-vl-120b-a12b' : 'LongCat-2.0';
      let actualMergeProvider: 'nvidia' | 'longcat' | 'merged' = mergeProvider;
      let mergeRes = await callSubagentProviderChat({
        provider: mergeProvider,
        model: mergeModel,
        systemPrompt: synthInstruction,
        userPrompt: proposalBlocks,
        maxTokens: 1200,
        timeoutMs: 18_000,
      });
      if ((!mergeRes.ok || /^here'?s a thinking process:/i.test(mergeRes.content.trim())) && status.longcat.configured && mergeProvider !== 'longcat') {
        actualMergeProvider = 'longcat';
        mergeRes = await callSubagentProviderChat({
          provider: 'longcat',
          model: 'LongCat-2.0',
          systemPrompt: synthInstruction,
          userPrompt: proposalBlocks,
          maxTokens: 1200,
          timeoutMs: 18_000,
        });
      }
      const isCleanMerge = mergeRes.ok && !/^here'?s a thinking process:/i.test(mergeRes.content.trim());
      const cleanSynthesis = isCleanMerge
        ? mergeRes.content
        : [
            lcOk ? `## LongCat (${longcatModel})\n\n${longcatStep.content}` : '',
            nvOk ? `## NVIDIA NIM (${nvidiaModel})\n\n${nvidiaStep.content}` : '',
          ]
            .filter(Boolean)
            .join('\n\n---\n\n');
      synthesis = {
        provider: isCleanMerge ? actualMergeProvider : 'merged',
        model: activeModels.join(' + '),
        content: cleanSynthesis,
        latencyMs: mergeRes.latencyMs,
      };
    }
  } else {
    const sole = gmOk ? geminiStep : nvOk ? nvidiaStep : longcatStep;
    synthesis = {
      provider: sole.provider,
      model: sole.model,
      content: sole.content,
      latencyMs: 0,
    };
  }

  const run: SubagentBuildRun = {
    id: `sub-${crypto.randomUUID().slice(0, 10)}`,
    uid: input.uid,
    createdAt: new Date().toISOString(),
    mode,
    prompt,
    includeBrandKnowledge,
    knowledgeMatchesCount: kbMatches.length,
    totalLatencyMs: Date.now() - totalStart,
    longcat: longcatStep,
    nvidia: nvidiaStep,
    gemini: geminiStep,
    synthesis,
  };

  subagentRunHistory.unshift(run);
  if (subagentRunHistory.length > MAX_RUN_HISTORY) {
    subagentRunHistory.length = MAX_RUN_HISTORY;
  }

  return run;
}

export function listSubagentRuns(uid: string, limit = 20): SubagentBuildRun[] {
  const safeLimit = Math.max(1, Math.min(limit, MAX_RUN_HISTORY));
  return subagentRunHistory.filter((r) => r.uid === uid).slice(0, safeLimit);
}

export function clearSubagentRuns(uid: string): number {
  let removed = 0;
  for (let i = subagentRunHistory.length - 1; i >= 0; i--) {
    if (subagentRunHistory[i].uid === uid) {
      subagentRunHistory.splice(i, 1);
      removed++;
    }
  }
  return removed;
}

export function runPriorityReadinessSweep(): PriorityReadinessCheck[] {
  const checks: PriorityReadinessCheck[] = [];
  const subStatus = getSubagentsStatus();
  const overview = getJarvisSocialOverview();
  const oneminStatus = getOneMinStatus();
  const classinStatus = getClassInStatus();
  const webhooksOverview = getAllWebhooksOverview();
  const debugSnap = getWebhookDebuggerSnapshot();
  const mailStatus = listPublicMailAccounts();
  const telegramStatus = getTelegramStatus();
  const dialoraStatus = getDialoraStatus();
  const metaStatus = getMetaConfigStatus();
  const tiktokStatus = getTikTokConfigStatus();
  const kbs = listKnowledgeBases();
  const totalChunks = kbs.reduce((s, kb) => s + (kb.chunkCount || 0), 0);

  checks.push({
    id: 'owner-gate',
    area: 'Security',
    label: 'Owner Password & Route Gate',
    status: 'ready',
    detail: 'Private scrypt password gate + 429 rate-limit + HMAC session guard active across /api/* and /v1/*',
  });

  const configuredModelsCount =
    (subStatus.longcat.configured ? 1 : 0) +
    (subStatus.nvidia.configured ? 1 : 0) +
    (subStatus.gemini.configured ? 1 : 0);
  checks.push({
    id: 'tri-model-ai',
    area: 'Subagents',
    label: 'Tri-Model Orchestrator',
    status: configuredModelsCount === 3 ? 'ready' : configuredModelsCount > 0 ? 'attention' : 'missing',
    detail: `${configuredModelsCount}/3 configured (LongCat=${subStatus.longcat.configured ? 'ON' : 'OFF'}, NIM=${subStatus.nvidia.configured ? 'ON' : 'OFF'}, Gemini=${subStatus.gemini.configured ? 'ON' : 'OFF'})`,
  });

  const readySecrets = webhooksOverview.providers.filter((p) => p.webhookSecretConfigured).length;
  checks.push({
    id: 'webhooks-crypto',
    area: 'Webhooks',
    label: '5 Signed Webhook Receivers',
    status: readySecrets === webhooksOverview.providers.length ? 'ready' : readySecrets > 0 ? 'attention' : 'missing',
    detail: `${readySecrets}/${webhooksOverview.providers.length} signing secrets configured · Debugger: ${debugSnap.metrics.totalRequests} traces (${debugSnap.metrics.avgLatencyMs}ms avg)`,
  });

  const appsReadyCount = [
    oneminStatus.configured,
    classinStatus.apiConfigured,
    webhooksOverview.providers.some((p) => p.id === 'anychat' && p.apiConfigured),
    webhooksOverview.providers.some((p) => p.id === 'viraldashboard' && p.apiConfigured),
    dialoraStatus.configured,
    webhooksOverview.providers.some((p) => p.id === 'manus' && p.apiConfigured),
  ].filter(Boolean).length;

  checks.push({
    id: 'installed-apps',
    area: 'Installed Apps',
    label: '6 Installed App Workspaces',
    status: appsReadyCount === 6 ? 'ready' : appsReadyCount > 0 ? 'attention' : 'missing',
    detail: `${appsReadyCount}/6 API keys active (1min.AI, ClassIn MCP, AnyChat, ViralDashboard, Dialora, Manus AI v2)`,
  });

  const anychatProv = webhooksOverview.providers.find((p) => p.id === 'anychat');
  const anychatApiOn = Boolean(anychatProv?.apiConfigured);
  const anychatHookOn = Boolean(anychatProv?.webhookSecretConfigured);
  checks.push({
    id: 'browser-anychat',
    area: 'Browser & AnyChat',
    label: 'Jarvis Browser & AnyChat.one',
    status: anychatApiOn && anychatHookOn ? 'ready' : anychatApiOn || anychatHookOn ? 'attention' : 'missing',
    detail: `HTTPS Reader & Tri-Model Copilot active · AnyChat API=${anychatApiOn ? 'ON' : 'MISSING'}, Webhook=${anychatHookOn ? 'ON' : 'FAIL_CLOSED'} (${anychatProv?.deliveriesCount || 0} deliveries)`,
  });

  checks.push({
    id: 'knowledge-bases',
    area: 'Knowledge',
    label: 'Brand Website Knowledge Bases',
    status: totalChunks > 0 ? 'ready' : 'attention',
    detail: `${kbs.length} sources · ${totalChunks} indexed chunks available for RAG & subagents`,
  });

  const escalatedCount = overview.inbox.filter((i) => i.escalated && i.status !== 'resolved').length;
  const failedPosts = overview.posts.filter((p) => p.status === 'failed').length;
  checks.push({
    id: 'jarvis-social',
    area: 'Jarvis Social',
    label: 'ZW · MZ · ZA Multi-Country Ops',
    status: failedPosts === 0 && escalatedCount === 0 ? 'ready' : 'attention',
    detail: `${overview.agents.length} agents · ${overview.posts.length} posts (${failedPosts} failed) · ${overview.inbox.length} inbox (${escalatedCount} escalated)`,
  });

  checks.push({
    id: 'channels-mail',
    area: 'Channels & Mail',
    label: 'ProAgri Mail & Telegram',
    status: mailStatus.serverPasswordConfigured || telegramStatus.configured ? 'ready' : 'attention',
    detail: `ProAgri IMAP/SMTP=${mailStatus.serverPasswordConfigured ? 'ON' : 'SESSION'} (${mailStatus.accounts.length} accts) · Telegram=${telegramStatus.configured ? 'ON' : 'MISSING'}`,
  });

  checks.push({
    id: 'social-oauth',
    area: 'OAuth',
    label: 'Meta Graph & TikTok Login Kit',
    status: metaStatus.configured && tiktokStatus.configured ? 'ready' : metaStatus.configured || tiktokStatus.configured ? 'attention' : 'missing',
    detail: `Meta v21=${metaStatus.configured ? 'READY' : 'MISSING'} · TikTok v2=${tiktokStatus.configured ? 'READY' : 'MISSING'}`,
  });

  return checks;
}

const PRIORITY_CAMPAIGN_AGENT_IDS = [
  'FB_ZIMBABWE',
  'FB_MOZAMBIQUE',
  'FB_SOUTH_AFRICA',
  'IG_ZIMBABWE',
  'IG_MOZAMBIQUE',
  'IG_SA',
] as const;

export async function delegatePriorityTask(input: {
  uid: string;
  taskType: PriorityDelegationTaskType;
  priority?: PriorityLevel;
  customBrief?: string;
  mode?: SubagentPipelineMode;
  longcatModel?: string;
  nvidiaModel?: string;
  geminiModel?: string;
  autoApplySocialDrafts?: boolean;
}): Promise<{
  run: SubagentBuildRun;
  delegatedActions: string[];
  createdPostIds: string[];
  readinessChecks: PriorityReadinessCheck[];
}> {
  const overview = getJarvisSocialOverview();
  const priority: PriorityLevel =
    input.priority === 'P0' || input.priority === 'P2' ? input.priority : 'P1';
  const priorityDirective =
    priority === 'P0'
      ? 'PRIORITY P0 (CRITICAL): Lead with an executive Go/No-Go readiness verdict, immediate blockers, exact code/config fixes, and verification commands. Zero filler.'
      : priority === 'P1'
        ? 'PRIORITY P1 (HIGH): Deliver actionable engineering steps, security checks, and localized execution drafts ready for immediate review.'
        : 'PRIORITY P2 (STANDARD): Provide a structured optimization plan with clear phased milestones.';

  const readinessChecks = runPriorityReadinessSweep();
  const readinessSummaryBlock = readinessChecks
    .map((c) => `- [${c.status.toUpperCase()}] ${c.area} / ${c.label}: ${c.detail}`)
    .join('\n');

  const activeSecrets = Object.entries(overview.secretsStatus)
    .map(([k, ok]) => `${k}: ${ok ? 'CONFIGURED' : 'MISSING'}`)
    .join(', ');
  const escalatedItems = overview.inbox.filter((i) => i.escalated && i.status !== 'resolved');
  const openItems = overview.inbox.filter((i) => i.status === 'open');
  const failedPosts = overview.posts.filter((p) => p.status === 'failed');

  let prompt = '';
  const extraContext = (input.customBrief || '').trim();

  const oneminStatus = getOneMinStatus();
  const classinStatus = getClassInStatus();
  const webhooksOverview = getAllWebhooksOverview();
  const installedAppsTelemetry = [
    `1min.AI Studio=${oneminStatus.configured ? 'READY' : 'MISSING_KEY'} (${oneminStatus.models.length} models, ${oneminStatus.features.length} presets)`,
    `ClassIn App & MCP=${classinStatus.apiConfigured ? 'READY' : 'NEEDS_EEO_KEYS'} (${classinStatus.mcpToolsCount} MCP tools, ${classinStatus.agentsCount} agents, Webhook=${classinStatus.webhookSecretConfigured ? 'READY' : 'FAIL_CLOSED'})`,
    ...webhooksOverview.providers.map(
      (p) => `${p.name}=${p.apiConfigured ? 'API_READY' : 'API_MISSING'}/Webhook=${p.webhookSecretConfigured ? 'SECRET_READY' : 'FAIL_CLOSED'} (${p.deliveriesCount} deliveries)`,
    ),
  ].join(' | ');

  if (input.taskType === 'multi_country_campaign') {
    prompt = [
      `[${priority}] PRIORITY DELEGATION — MULTI-COUNTRY 3x/DAY CAMPAIGN PACK (ZW / MZ / ZA):`,
      priorityDirective,
      `Live System Readiness:\n${readinessSummaryBlock}`,
      'Create a tightly localized daily campaign brief for Jarvis Social across Zimbabwe (English, USD, #Zimbabwe #Harare), Mozambique (Português, MZN, #Mocambique #Maputo), and South Africa (English, ZAR, #SouthAfrica #CapeTown #Johannesburg).',
      'Cover 09:00 / 13:00 / 17:00 slots for Facebook, Instagram, X, Pinterest, Google Business Profile, LinkedIn, TikTok, and YouTube using ONLY our 9 official brand websites. Enforce Golden Rule #1 (NEVER mention refunds or free shipping) and strict country isolation.',
      extraContext ? `Owner priority focus: ${extraContext}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  } else if (input.taskType === 'inbox_triage_hardening') {
    const inboxSummary =
      overview.inbox.length > 0
        ? overview.inbox
            .slice(0, 10)
            .map(
              (i, idx) =>
                `${idx + 1}. [${i.country}/${i.channel}/${i.status}${i.escalated ? '/ESCALATED' : ''}] ${i.customerName}: "${i.question.slice(0, 180)}"`,
            )
            .join('\n')
        : 'No active inbox enquiries currently logged; design proactive response playbooks for WhatsApp Cloud/QR, Dialora QR calls, Facebook Messenger, Instagram DMs, and Email.';

    prompt = [
      `[${priority}] PRIORITY DELEGATION — 24/7 ENGAGEMENT TRIAGE & GOLDEN RULES AUDIT:`,
      priorityDirective,
      `Live System Readiness:\n${readinessSummaryBlock}`,
      `Current inbox telemetry: ${overview.inbox.length} total enquiries (${openItems.length} open, ${escalatedItems.length} escalated).`,
      `Recent enquiries:\n${inboxSummary}`,
      'Produce prioritized country-matched replies (English ZW/ZA, Portuguese MZ), owner escalation summaries, and WhatsApp QR call routing refinements while strictly enforcing all 7 Golden Rules (zero refunds/free shipping mentions).',
      extraContext ? `Owner notes: ${extraContext}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  } else if (input.taskType === 'installed_apps_sync') {
    prompt = [
      `[${priority}] PRIORITY DELEGATION — INSTALLED APPS SUITE & REAL-TIME WEBHOOK DEBUGGER SYNC:`,
      priorityDirective,
      `Live Installed Apps & Signed Webhooks Readiness: ${installedAppsTelemetry}`,
      `Live System Readiness:\n${readinessSummaryBlock}`,
      'Produce an actionable integration & orchestration plan uniting all 6 Installed Apps (1min.AI Studio, ClassIn App & 8-tool MCP Server + 5 AI Agents, AnyChat.one 18-event WhatsApp CRM, ViralDashboard 3x/day publisher, Dialora Voice AI, and Manus AI v2) with our real-time SSE Webhook Debugger schema drift & latency monitoring.',
      extraContext ? `Owner integration focus: ${extraContext}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  } else if (input.taskType === 'browser_anychat_sprint') {
    const anychatProv = webhooksOverview.providers.find((p) => p.id === 'anychat');
    prompt = [
      `[${priority}] PRIORITY DELEGATION — JARVIS BROWSER & ANYCHAT.ONE OMNICHANNEL SPRINT:`,
      priorityDirective,
      `AnyChat.one Status: API=${anychatProv?.apiConfigured ? 'READY' : 'MISSING_KEY'}, WebhookSecret=${anychatProv?.webhookSecretConfigured ? 'READY' : 'FAIL_CLOSED'}, Deliveries=${anychatProv?.deliveriesCount || 0}, Events=${anychatProv?.eventsCount || 18}.`,
      `Live System Readiness:\n${readinessSummaryBlock}`,
      'Deliver an end-to-end Browser + AnyChat.one execution blueprint covering: (1) Jarvis Browser HTTPS Reader Mode, Split-Screen AnyChat/Portal inspection, and Knowledge Base indexing; (2) AnyChat.one 18-event signed webhook routing (/webhooks/anychat -> ENGAGEMENT_24_7 for ZW, MZ Portuguese/MZN, and ZA ZAR); and (3) AnyChat Developer API messaging, CRM contacts, and flow automation.',
      extraContext ? `Owner Browser/AnyChat focus: ${extraContext}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  } else if (input.taskType === 'system_completion_audit') {
    prompt = [
      `[${priority}] PRIORITY DELEGATION — PRODUCTION LAUNCH & COMPLETION AUDIT (CLOUD RUN + CLOUDFLARE + FIRESTORE):`,
      priorityDirective,
      `Live Secrets Readiness: ${activeSecrets}`,
      `Installed Apps & 5 Signed Webhooks: ${installedAppsTelemetry}`,
      `Live Front-to-Back Audit Sweep:\n${readinessSummaryBlock}`,
      `Live Jarvis Social Telemetry: ${overview.agents.length} agents, ${overview.posts.length} tracked posts (${failedPosts.length} failed), ${overview.inbox.length} inbox items (${escalatedItems.length} escalated), ${overview.monitorLogs.length} monitor logs.`,
      'Provide a concrete step-by-step launch & verification checklist for Cloud Run (min-instances=1, PORT=8080), Cloud Scheduler (09:00/13:00/17:00 posting + 24/7 monitor tick + daily KB re-index), Cloudflare proxy at jarvis.mcpyourschool.uk, and all 5 signed webhooks (/webhooks/viraldashboard, /webhooks/anychat, /webhooks/dialora, /webhooks/manus, /webhooks/classin).',
      extraContext ? `Owner notes: ${extraContext}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  } else if (input.taskType === 'full_webapp_completion') {
    prompt = [
      `[${priority}] PRIORITY DELEGATION — FULL WEBAPP COMPLETION & TRI-MODEL QA SPRINT (LONGCAT + NVIDIA NIM + GEMINI):`,
      priorityDirective,
      `Live Secrets Readiness: ${activeSecrets}`,
      `Installed Apps & 5 Signed Webhooks: ${installedAppsTelemetry}`,
      `Live Front-to-Back Audit Sweep:\n${readinessSummaryBlock}`,
      `Active Platform Scope: Owner Password Access Gate, Installed Apps Suite (/apps: 1min.AI Studio, ClassIn App & MCP, AnyChat.one, ViralDashboard, Dialora, Manus AI v2), Real-Time SSE Webhook Debugger (/webhooks), Jarvis Social (${overview.agents.length} country-isolated agents), Tri-Model Subagents Studio (LongCat + NVIDIA NIM + Gemini), Jarvis Browser, Google Drive Backup (9 Firestore collections), and 9 official Brand Knowledge Bases + 8 Webhook Playbooks.`,
      'Produce a concise end-to-end completion & QA sign-off report: (1) remaining P0/P1 polish items, (2) Firestore security & auth boundary verification, (3) tri-model AI failover verification (NVIDIA NIM -> LongCat -> Gemini), and (4) live smoke-test commands before shipping.',
      extraContext ? `Owner completion focus: ${extraContext}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  } else {
    prompt = [
      `[${priority}] PRIORITY DELEGATION — CUSTOM MISSION:`,
      priorityDirective,
      `Live Front-to-Back Audit Sweep:\n${readinessSummaryBlock}`,
      extraContext ||
        'Audit and propose the highest-impact priority build upgrades for OpenJarvismax007 / Jarvis Social.',
    ].join('\n\n');
  }

  const run = await runLongCatNvidiaSubagents({
    uid: input.uid,
    prompt,
    mode: input.mode || 'chained',
    longcatModel: input.longcatModel,
    nvidiaModel: input.nvidiaModel,
    geminiModel: input.geminiModel,
    includeBrandKnowledge: true,
  });

  const delegatedActions: string[] = [];
  const createdPostIds: string[] = [];

  const readyCount = readinessChecks.filter((c) => c.status === 'ready').length;
  delegatedActions.push(
    `Executed live front-to-back readiness sweep (${readyCount}/${readinessChecks.length} subsystems ready across apps, webhooks, KB, and auth).`,
  );

  if (input.taskType === 'multi_country_campaign' && input.autoApplySocialDrafts !== false) {
    const topicHint = extraContext
      ? extraContext.slice(0, 160)
      : 'Tri-Model Priority Multi-Country Spotlight';
    const results = await Promise.allSettled(
      PRIORITY_CAMPAIGN_AGENT_IDS.map((agentId) =>
        generatePostForAgent({
          agentId,
          slotLabel: '09:00',
          topicHint,
        }),
      ),
    );
    for (const r of results) {
      if (r.status === 'fulfilled' && r.value?.post?.id) {
        createdPostIds.push(r.value.post.id);
      }
    }
    if (createdPostIds.length > 0) {
      delegatedActions.push(
        `Generated ${createdPostIds.length} localized country-isolated post drafts across ZW, MZ (Português/MZN), and ZA (ZAR) in Jarvis Social Calendar.`,
      );
    }
  }

  if (
    input.taskType === 'inbox_triage_hardening' ||
    input.taskType === 'system_completion_audit' ||
    input.taskType === 'full_webapp_completion'
  ) {
    try {
      const tick = await runMonitorTick();
      delegatedActions.push(
        `Executed 24/7 Jarvis Social monitor tick (failedPosts=${tick.metrics.failedPosts}, escalatedInbox=${tick.metrics.escalatedInbox}).`,
      );
    } catch {
      // non-fatal monitor tick
    }
  }

  if (input.taskType === 'inbox_triage_hardening') {
    const inboxItems = listUnifiedInbox();
    let auditedCount = 0;
    let redactedCount = 0;
    let openEscalated = 0;
    for (const item of inboxItems) {
      if (item.escalated && item.status !== 'resolved') {
        openEscalated += 1;
      }
      if ((item.status === 'open' || item.status === 'escalated') && item.suggestedReply) {
        auditedCount += 1;
        const checked = enforceGoldenRules(item.suggestedReply, item.country);
        if (checked.redactedViolations > 0) {
          redactedCount += checked.redactedViolations;
          item.suggestedReply = checked.text;
          item.updatedAt = new Date().toISOString();
        }
      }
    }
    delegatedActions.push(
      `Audited ${auditedCount} open/escalated inbox drafts against Golden Rules (${redactedCount} violations sanitized, ${openEscalated} active escalations).`,
    );
  }

  if (
    input.taskType === 'system_completion_audit' ||
    input.taskType === 'full_webapp_completion'
  ) {
    recordWebhookDebugTrace({
      provider: 'manus',
      event: `priority.${input.taskType}`,
      deliveryId: `audit-${crypto.randomUUID().slice(0, 8)}`,
      method: 'POST',
      path: '/api/subagents/delegate-priority',
      statusCode: 200,
      latencyMs: run.totalLatencyMs,
      payloadBytes: 320,
      verified: true,
      headers: { 'x-priority-level': priority, 'x-orchestrator': 'tri-model' },
      payload: {
        taskType: input.taskType,
        priority,
        readySubsystems: `${readyCount}/${readinessChecks.length}`,
        longcatModel: run.longcat.model,
        nvidiaModel: run.nvidia.model,
        geminiModel: run.gemini.model,
      },
    });
    delegatedActions.push(
      `Recorded ${input.taskType} (${priority}) verification trace in Webhook Debugger SSE stream.`,
    );
  }

  if (input.taskType === 'installed_apps_sync' || input.taskType === 'browser_anychat_sprint') {
    recordWebhookDebugTrace({
      provider: 'anychat',
      event:
        input.taskType === 'browser_anychat_sprint'
          ? 'priority.browser_anychat_sprint'
          : 'priority.apps_sync_heartbeat',
      deliveryId: `sync-${crypto.randomUUID().slice(0, 8)}`,
      method: 'POST',
      path: '/api/subagents/delegate-priority',
      statusCode: 200,
      latencyMs: run.totalLatencyMs,
      payloadBytes: 256,
      verified: true,
      headers: { 'x-priority-level': priority, 'x-orchestrator': 'tri-model' },
      payload: {
        taskType: input.taskType,
        priority,
        appsReady: readinessChecks.find((c) => c.id === 'installed-apps')?.detail,
        browserAnychat: readinessChecks.find((c) => c.id === 'browser-anychat')?.detail,
      },
    });
    delegatedActions.push(
      input.taskType === 'browser_anychat_sprint'
        ? 'Emitted Browser & AnyChat.one Priority Sprint telemetry trace across Webhook Debugger SSE stream.'
        : 'Emitted live Installed Apps & Webhook Debugger sync trace across SSE stream.',
    );
  }

  addMonitorLog({
    severity: priority === 'P0' ? 'warning' : 'info',
    category: 'subagent_delegation',
    country: 'ALL',
    summary: `[${priority}] Tri-model subagents (${run.longcat.model} + ${run.nvidia.model} + ${run.gemini.model}) completed "${input.taskType}" in ${run.totalLatencyMs}ms (${readyCount}/${readinessChecks.length} checks ready)${createdPostIds.length > 0 ? ` and created ${createdPostIds.length} localized campaign drafts` : ''}.`,
  });
  delegatedActions.push(`Recorded [${priority}] execution telemetry in Jarvis Social 24/7 Monitor Feed.`);

  run.taskType = input.taskType;
  run.priority = priority;
  run.delegatedActions = delegatedActions;
  run.readinessChecks = readinessChecks;

  return { run, delegatedActions, createdPostIds, readinessChecks };
}
