/**
 * Ruflo Hive-Mind Agent Swarm Engine
 *
 * Orchestrates hierarchical, mesh, and pipeline multi-agent swarms with:
 *  - Queen Coordinator (objective decomposition & consensus synthesis)
 *  - Specialized Worker Pool (Architect, Researcher, API Automator, Memory Analyst, QA Verifier)
 *  - Cognee Knowledge Graph Memory injection & post-run persistence
 *  - API Anything universal connector schema grounding
 */

import crypto from 'node:crypto';
import { callGeminiSubagent, isGeminiSubagentConfigured } from './gemini-subagent.ts';
import { CLOUD_PROVIDERS, completeProviderChat, getProviderApiKey } from './providers.ts';
import {
  cogneeAdd,
  cogneeCognify,
  formatCogneeContextForPrompt,
} from './cognee-memory.ts';
import { summarizeApiAnythingForPrompt } from './api-anything.ts';
import { searchKnowledgeBases } from './knowledge-base.ts';

export type RufloTopology = 'hierarchical' | 'mesh' | 'pipeline';

export type RufloWorkerRole =
  | 'queen'
  | 'architect'
  | 'researcher'
  | 'api-automator'
  | 'memory-analyst'
  | 'qa-verifier';

export interface RufloWorkerTrace {
  id: string;
  role: RufloWorkerRole;
  title: string;
  model: string;
  status: 'completed' | 'fallback' | 'error';
  latencyMs: number;
  output: string;
}

export interface RufloSwarmRun {
  id: string;
  uid: string;
  topology: RufloTopology;
  objective: string;
  workersUsed: RufloWorkerRole[];
  cogneeMatchesUsed: number;
  savedMemoryId?: string;
  totalLatencyMs: number;
  sonaScore: number;
  workerTraces: RufloWorkerTrace[];
  consensusOutput: string;
  createdAt: string;
}

const swarmRunsByUid = new Map<string, RufloSwarmRun[]>();

const ROLE_META: Record<RufloWorkerRole, { title: string; directive: string }> = {
  queen: {
    title: 'Queen Swarm Coordinator',
    directive: 'Decompose the mission into concrete steps, align all worker specialists, and produce an authoritative unified execution plan.',
  },
  architect: {
    title: 'Swarm Systems Architect',
    directive: 'Design modular technical architecture, data flows, routes, and failure-safe execution state.',
  },
  researcher: {
    title: 'Brand & Memory Researcher',
    directive: 'Ground facts strictly in Cognee memory graph nodes, official websites, and live context without inventing claims.',
  },
  'api-automator': {
    title: 'API Anything Automator',
    directive: 'Map endpoints, authentication headers, webhook payloads, and API call sequences across AnyChat, ViralDashboard, Manus, ClassIn, Dialora, and registered APIs.',
  },
  'memory-analyst': {
    title: 'Cognee Knowledge Analyst',
    directive: 'Extract entities, cross-system dependencies, and reusable operational rules for long-term Cognee memory storage.',
  },
  'qa-verifier': {
    title: 'Security & Compliance Verifier',
    directive: 'Audit SSRF safety, authentication boundaries, Golden Rules (no refunds, no free shipping), and runtime edge cases.',
  },
};

async function runSingleWorkerModel(params: {
  role: RufloWorkerRole;
  systemPrompt: string;
  userPrompt: string;
  preferredSlot: number;
}): Promise<{ model: string; status: 'completed' | 'fallback'; content: string; latencyMs: number }> {
  const started = performance.now();
  const isQueen = params.role === 'queen';

  const orderedProviders = [...CLOUD_PROVIDERS]
    .sort((a, b) => {
      const rank = (id: string) => (id === 'longcat' ? 0 : id === 'nvidia' ? 1 : 2);
      return rank(a.id) - rank(b.id);
    })
    .filter((p) => Boolean(getProviderApiKey(p)) && p.models.length > 0);

  for (const provider of orderedProviders) {
    // Use fast LongCat-2.0 or ultra-fast NVIDIA Nemotron Lightning so multi-agent swarm runs complete reliably
    const preferredModel =
      provider.id === 'longcat'
        ? provider.models.find((m) => m.upstreamId === 'LongCat-2.0') || provider.models[0]
        : provider.models[0];
    const res = await completeProviderChat({
      provider,
      upstreamModel: preferredModel.upstreamId,
      messages: [
        { role: 'system', content: params.systemPrompt },
        { role: 'user', content: params.userPrompt },
      ],
      temperature: 0.3,
      maxTokens: isQueen ? 560 : 320,
      timeoutMs: isQueen ? 12_000 : 10_000,
    });
    if (res.ok && res.content) {
      return {
        model: `${provider.id}/${preferredModel.upstreamId}`,
        status: 'completed',
        content: res.content,
        latencyMs: Math.round(performance.now() - started),
      };
    }
  }

  if (isGeminiSubagentConfigured()) {
    const gem = await callGeminiSubagent({
      model: 'gemini-3.1-flash-lite',
      systemInstruction: params.systemPrompt,
      prompt: params.userPrompt,
      timeoutMs: 12_000,
      maxOutputTokens: isQueen ? 850 : 520,
    });
    if (gem.ok && gem.content) {
      return {
        model: gem.model,
        status: 'completed',
        content: gem.content,
        latencyMs: Math.round(performance.now() - started),
      };
    }
  }

  // Deterministic swarm fallback if cloud API keys are not yet populated in Secrets
  return {
    model: 'ruflo-local-coordinator',
    status: 'fallback',
    latencyMs: Math.round(performance.now() - started),
    content: [
      `[${ROLE_META[params.role].title} Execution Brief]`,
      `Directive: ${ROLE_META[params.role].directive}`,
      `Action Plan for Objective:`,
      `- Validate Cognee memory context & registered API Anything endpoints.`,
      `- Execute scoped step with owner-authenticated session & SSRF validation.`,
      `- Verify compliance and persist key learnings back into Cognee graph memory.`,
    ].join('\n'),
  };
}

export async function runRufloSwarm(params: {
  uid: string;
  objective: string;
  topology?: RufloTopology;
  workers?: RufloWorkerRole[];
  useCognee?: boolean;
  saveToCognee?: boolean;
  dataset?: string;
}): Promise<RufloSwarmRun> {
  const startedAll = performance.now();
  const topology: RufloTopology = params.topology || 'hierarchical';
  const requestedWorkers: RufloWorkerRole[] =
    params.workers && params.workers.length > 0
      ? params.workers.filter((w) => w in ROLE_META)
      : ['architect', 'api-automator', 'qa-verifier'];

  const cogneeCtx =
    params.useCognee !== false
      ? formatCogneeContextForPrompt(params.uid, params.objective)
      : { contextText: '', matchedCount: 0 };

  const kbMatches = searchKnowledgeBases(params.objective, 3);
  const kbText =
    kbMatches.length > 0
      ? `OFFICIAL BRAND KB MATCHES:\n${kbMatches.map((m) => `- ${m.title}: ${m.content.slice(0, 260)}`).join('\n')}`
      : '';
  const apiText = summarizeApiAnythingForPrompt(params.uid);

  const sharedContext = [cogneeCtx.contextText, apiText, kbText].filter(Boolean).join('\n\n');
  const traces: RufloWorkerTrace[] = [];

  if (topology === 'pipeline') {
    let runningNotes = '';
    for (let i = 0; i < requestedWorkers.length; i += 1) {
      const role = requestedWorkers[i];
      const res = await runSingleWorkerModel({
        role,
        preferredSlot: i,
        systemPrompt: `You are ${ROLE_META[role].title} in a Ruflo Pipeline Swarm. ${ROLE_META[role].directive}`,
        userPrompt: [
          `OBJECTIVE: ${params.objective}`,
          sharedContext ? `SHARED CONTEXT:\n${sharedContext}` : '',
          runningNotes ? `PREVIOUS STAGE HANDOFF:\n${runningNotes}` : '',
        ]
          .filter(Boolean)
          .join('\n\n'),
      });
      runningNotes += `\n\n--- ${ROLE_META[role].title} ---\n${res.content}`;
      traces.push({
        id: `w_${i}_${role}`,
        role,
        title: ROLE_META[role].title,
        model: res.model,
        status: res.status,
        latencyMs: res.latencyMs,
        output: res.content,
      });
    }
  } else {
    // Hierarchical or Mesh: parallel execution of specialized workers
    const workerResults = await Promise.all(
      requestedWorkers.map(async (role, i) => {
        const res = await runSingleWorkerModel({
          role,
          preferredSlot: i,
          systemPrompt: `You are ${ROLE_META[role].title} inside a Ruflo ${topology.toUpperCase()} Hive-Mind Swarm. ${ROLE_META[role].directive}`,
          userPrompt: [
            `SWARM OBJECTIVE: ${params.objective}`,
            sharedContext ? `GROUNDING MEMORY & APIs:\n${sharedContext}` : '',
          ]
            .filter(Boolean)
            .join('\n\n'),
        });
        return { role, res, idx: i };
      }),
    );

    for (const item of workerResults) {
      traces.push({
        id: `w_${item.idx}_${item.role}`,
        role: item.role,
        title: ROLE_META[item.role].title,
        model: item.res.model,
        status: item.res.status,
        latencyMs: item.res.latencyMs,
        output: item.res.content,
      });
    }
  }

  // Queen Coordinator Synthesis
  const workerBundle = traces
    .map((t) => `### ${t.title} (${t.model})\n${t.output}`)
    .join('\n\n');

  const queenRes = await runSingleWorkerModel({
    role: 'queen',
    preferredSlot: 0,
    systemPrompt: `You are the Ruflo Queen Coordinator. Synthesize all specialist worker outputs into one decisive, clear, actionable deliverable. ${ROLE_META.queen.directive}`,
    userPrompt: `OBJECTIVE:\n${params.objective}\n\nWORKER REPORTS:\n${workerBundle.slice(0, 12000)}`,
  });

  traces.push({
    id: `w_queen`,
    role: 'queen',
    title: ROLE_META.queen.title,
    model: queenRes.model,
    status: queenRes.status,
    latencyMs: queenRes.latencyMs,
    output: queenRes.content,
  });

  const consensusOutput =
    queenRes.status === 'fallback'
      ? `**Ruflo Hive-Mind Synthesis (${topology})**\n\n**Objective:** ${params.objective}\n\n${traces
          .filter((t) => t.role !== 'queen')
          .map((t) => `### ${t.title}\n${t.output}`)
          .join('\n\n')}`
      : queenRes.content;

  let savedMemoryId: string | undefined;
  if (params.saveToCognee) {
    const { node } = cogneeAdd({
      uid: params.uid,
      dataset: params.dataset || 'ruflo-swarm',
      title: `Swarm: ${params.objective.slice(0, 90)}`,
      sourceType: 'agent',
      content: `Objective: ${params.objective}\nTopology: ${topology}\n\nSynthesis:\n${consensusOutput.slice(0, 8000)}`,
    });
    // Wait up to 2s for Cognee graph enrichment; let background task finish if LLM takes longer
    await Promise.race([
      cogneeCognify({ uid: params.uid, memoryId: node.id }).catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 2_000)),
    ]);
    savedMemoryId = node.id;
  }

  const completedWorkers = traces.filter((t) => t.status === 'completed').length;
  const sonaScore = Math.min(100, Math.round((completedWorkers / Math.max(traces.length, 1)) * 85 + (cogneeCtx.matchedCount > 0 ? 15 : 5)));

  const run: RufloSwarmRun = {
    id: `ruflo_${crypto.randomUUID().slice(0, 12)}`,
    uid: params.uid,
    topology,
    objective: params.objective,
    workersUsed: requestedWorkers,
    cogneeMatchesUsed: cogneeCtx.matchedCount,
    savedMemoryId,
    totalLatencyMs: Math.round(performance.now() - startedAll),
    sonaScore,
    workerTraces: traces,
    consensusOutput,
    createdAt: new Date().toISOString(),
  };

  const prev = swarmRunsByUid.get(params.uid) || [];
  swarmRunsByUid.set(params.uid, [run, ...prev].slice(0, 30));
  return run;
}

export function listRufloSwarmRuns(uid: string): RufloSwarmRun[] {
  return swarmRunsByUid.get(uid) || [];
}

export function hydrateRufloRuns(uid: string, runs: RufloSwarmRun[]) {
  const existing = swarmRunsByUid.get(uid) || [];
  const merged = new Map<string, RufloSwarmRun>();
  for (const r of existing) merged.set(r.id, r);
  for (const r of runs) {
    if (r && r.id && !merged.has(r.id)) {
      merged.set(r.id, { ...r, uid });
    }
  }
  const sorted = Array.from(merged.values())
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    .slice(0, 30);
  swarmRunsByUid.set(uid, sorted);
}

export function getRufloStatus(uid: string) {
  const configuredProviders = CLOUD_PROVIDERS.filter((p) => Boolean(getProviderApiKey(p))).map((p) => p.id);
  return {
    installed: true,
    engine: 'Ruflo Hive-Mind Swarm Engine v1.0',
    topologies: ['hierarchical', 'mesh', 'pipeline'] as RufloTopology[],
    availableRoles: Object.entries(ROLE_META).map(([role, meta]) => ({
      role,
      title: meta.title,
      directive: meta.directive,
    })),
    configuredProviders,
    geminiReady: isGeminiSubagentConfigured(),
    totalRuns: (swarmRunsByUid.get(uid) || []).length,
  };
}
