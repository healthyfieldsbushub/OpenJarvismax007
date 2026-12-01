/**
 * Server-side Gemini Subagent Client (`@google/genai` SDK).
 *
 * Uses `process.env.GEMINI_API_KEY` exclusively on the server and sets
 * `User-Agent: aistudio-build` in `httpOptions`.
 * Models are restricted to free-tier eligible Gemini models (`gemini-4-hydrogen`,
 * `gemini-3.1-flash-lite`).
 */

import { GoogleGenAI, type GenerateContentResponse } from '@google/genai';
import { resolveSecret, SECRET_CANDIDATES } from './secrets-resolver.ts';

export interface GeminiSubagentModelOption {
  id: string;
  label: string;
  role: string;
  contextWindow: string;
}

export const GEMINI_SUBAGENT_MODELS: GeminiSubagentModelOption[] = [
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    role: 'QA Verifier & Final Synthesizer',
    contextWindow: '1M',
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite',
    role: 'Fast Compliance & Policy Auditor',
    contextWindow: '1M',
  },
];

const ALLOWED_GEMINI_SUBAGENT_IDS = new Set(GEMINI_SUBAGENT_MODELS.map((m) => m.id));

let cachedClient: GoogleGenAI | null = null;
let cachedKey = '';

function getGeminiApiKey(): string {
  return resolveSecret([...SECRET_CANDIDATES.geminiApiKey]).value;
}

export function isGeminiSubagentConfigured(): boolean {
  return getGeminiApiKey().length > 0;
}

export function resolveGeminiSubagentModel(requested?: string): string {
  if (requested && ALLOWED_GEMINI_SUBAGENT_IDS.has(requested)) {
    return requested;
  }
  return GEMINI_SUBAGENT_MODELS[0].id;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment secrets.');
  }
  if (!cachedClient || cachedKey !== apiKey) {
    cachedKey = apiKey;
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

export interface GeminiSubagentCallResult {
  ok: boolean;
  model: string;
  content: string;
  latencyMs: number;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  error?: string;
}

export async function callGeminiSubagent(params: {
  model?: string;
  systemInstruction: string;
  prompt: string;
  timeoutMs?: number;
  maxOutputTokens?: number;
}): Promise<GeminiSubagentCallResult> {
  const started = Date.now();
  const model = resolveGeminiSubagentModel(params.model);
  const timeoutMs = params.timeoutMs ?? 18_000;

  if (!isGeminiSubagentConfigured()) {
    return {
      ok: false,
      model,
      content: '',
      latencyMs: Date.now() - started,
      error: 'GEMINI_API_KEY is not configured in server secrets.',
    };
  }

  try {
    const ai = getGeminiClient();
    const response: GenerateContentResponse = await Promise.race([
      ai.models.generateContent({
        model,
        contents: params.prompt,
        config: {
          systemInstruction: params.systemInstruction,
          abortSignal: AbortSignal.timeout(timeoutMs),
          ...(typeof params.maxOutputTokens === 'number' ? { maxOutputTokens: params.maxOutputTokens } : {}),
        },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`Gemini request timed out after ${timeoutMs}ms`)), timeoutMs + 500),
      ),
    ]);

    const latencyMs = Date.now() - started;
    const text = (response.text ?? '').trim();
    const meta = response.usageMetadata;
    const usage = meta
      ? {
          promptTokens: Number(meta.promptTokenCount || 0),
          completionTokens: Number(meta.candidatesTokenCount || 0),
          totalTokens: Number(meta.totalTokenCount || 0),
        }
      : undefined;

    if (!text) {
      return {
        ok: false,
        model,
        content: '',
        latencyMs,
        usage,
        error: 'Gemini returned an empty response.',
      };
    }

    return {
      ok: true,
      model,
      content: text,
      latencyMs,
      usage,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      model,
      content: '',
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : 'Gemini API request failed',
    };
  }
}

export async function callGeminiAudioTranscription(params: {
  audioBuffer: Buffer;
  mimeType: string;
}): Promise<{
  ok: boolean;
  text: string;
  language: string | null;
  confidence: number | null;
  duration_seconds: number;
  error?: string;
}> {
  if (!isGeminiSubagentConfigured()) {
    return {
      ok: false,
      text: '',
      language: null,
      confidence: null,
      duration_seconds: 0,
      error: 'GEMINI_API_KEY is not configured in server secrets.',
    };
  }

  const started = Date.now();
  try {
    const ai = getGeminiClient();
    const base64Audio = params.audioBuffer.toString('base64');
    const cleanMime = params.mimeType.split(';')[0].trim() || 'audio/webm';
    const response = await ai.models.generateContent({
      model: 'gemini-3.1-flash-lite',
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType: cleanMime,
                data: base64Audio,
              },
            },
            {
              text: 'Transcribe the spoken audio verbatim. Return ONLY a JSON object with keys "text" (string), "language" (ISO 639-1 code or null), and "duration_seconds" (number estimate).',
            },
          ],
        },
      ],
    });

    const raw = (response.text ?? '').trim();
    const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    try {
      const parsed = JSON.parse(cleaned) as {
        text?: string;
        language?: string | null;
        duration_seconds?: number;
      };
      const transcriptText = String(parsed.text || '').trim();
      return {
        ok: true,
        text: transcriptText,
        language: parsed.language ?? null,
        confidence: transcriptText ? 0.94 : 0,
        duration_seconds:
          typeof parsed.duration_seconds === 'number' && Number.isFinite(parsed.duration_seconds)
            ? parsed.duration_seconds
            : Number(((Date.now() - started) / 1000).toFixed(2)),
      };
    } catch {
      return {
        ok: true,
        text: cleaned,
        language: null,
        confidence: cleaned ? 0.85 : 0,
        duration_seconds: Number(((Date.now() - started) / 1000).toFixed(2)),
      };
    }
  } catch (err: unknown) {
    return {
      ok: false,
      text: '',
      language: null,
      confidence: null,
      duration_seconds: 0,
      error: err instanceof Error ? err.message : 'Audio transcription failed',
    };
  }
}

