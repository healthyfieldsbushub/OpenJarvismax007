/**
 * Cognee AI Memory & Knowledge Graph (ECL Pipeline: Extract -> Cognify -> Load -> Search / Memify)
 *
 * Gives all AI agents and Ruflo swarms persistent episodic + structured entity-relationship
 * graph memory. Syncs cleanly with Firestore (/users/{uid}/cogneeMemories/{memoryId}) on the client
 * and uses Gemini / cloud LLMs for entity-relation extraction with a deterministic NLP fallback.
 */

import crypto from 'node:crypto';
import { callGeminiSubagent, isGeminiSubagentConfigured } from './gemini-subagent.ts';
import { CLOUD_PROVIDERS, completeProviderChat, getProviderApiKey } from './providers.ts';

export interface CogneeEntity {
  name: string;
  type: 'Person' | 'Organization' | 'Product' | 'API' | 'Location' | 'Concept';
}

export interface CogneeRelation {
  source: string;
  relation: string;
  target: string;
}

export interface CogneeMemoryNode {
  id: string;
  uid: string;
  dataset: string;
  title: string;
  sourceType: 'text' | 'url' | 'agent' | 'api';
  sourceUrl?: string;
  content: string;
  contentHash: string;
  summary: string;
  chunks: string[];
  entities: CogneeEntity[];
  relations: CogneeRelation[];
  status: 'added' | 'cognified' | 'error';
  createdAt: string;
  updatedAt: string;
}

const memoriesByUid = new Map<string, Map<string, CogneeMemoryNode>>();

function getUidStore(uid: string): Map<string, CogneeMemoryNode> {
  let store = memoriesByUid.get(uid);
  if (!store) {
    store = new Map();
    memoriesByUid.set(uid, store);
  }
  return store;
}

function splitIntoChunks(text: string, maxChars = 480): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];

  const sentences = cleaned.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let current = '';
  for (const s of sentences) {
    if ((current + ' ' + s).trim().length > maxChars && current) {
      chunks.push(current.trim());
      current = s;
    } else {
      current = (current + ' ' + s).trim();
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks.slice(0, 24);
}

function deterministicExtractGraph(
  title: string,
  content: string,
): { summary: string; entities: CogneeEntity[]; relations: CogneeRelation[] } {
  const combined = `${title}. ${content}`;
  const summary = content.replace(/\s+/g, ' ').trim().slice(0, 320);

  const entityMap = new Map<string, CogneeEntity>();
  // Extract capitalized multi-word names and domain terms
  const matches = combined.match(/\b[A-Z][a-zA-Z0-9]+(?:\s+[A-Z][a-zA-Z0-9]+){0,2}\b/g) || [];
  const stopWords = new Set(['The', 'This', 'That', 'These', 'Those', 'With', 'From', 'For', 'And', 'Are']);
  for (const m of matches) {
    const clean = m.trim();
    if (clean.length < 3 || stopWords.has(clean)) continue;
    let type: CogneeEntity['type'] = 'Concept';
    if (/api|webhook|sdk|mcp|rest|graphql/i.test(clean)) type = 'API';
    else if (/africa|south africa|zimbabwe|mozambique|johannesburg|harare|maputo|cape town/i.test(clean)) {
      type = 'Location';
    } else if (/proagri|anychat|viraldashboard|dialora|manus|classin|voov|ruflo|cognee|openjarvis|living culture|purely health|dragon fruit|businessos/i.test(clean)) {
      type = 'Product';
    }
    if (!entityMap.has(clean) && entityMap.size < 16) {
      entityMap.set(clean, { name: clean, type });
    }
  }

  const entities = Array.from(entityMap.values());
  const relations: CogneeRelation[] = [];
  for (let i = 0; i < entities.length - 1 && relations.length < 12; i += 1) {
    relations.push({
      source: entities[i].name,
      relation: 'ASSOCIATED_WITH',
      target: entities[i + 1].name,
    });
  }

  return { summary, entities, relations };
}

async function extractGraphWithLlm(
  title: string,
  content: string,
): Promise<{ summary: string; entities: CogneeEntity[]; relations: CogneeRelation[] } | null> {
  const instruction =
    'Extract a concise factual summary, key named entities, and directed knowledge-graph relationships from the text. Return ONLY strict JSON with shape: {"summary": string, "entities": [{"name": string, "type": "Person"|"Organization"|"Product"|"API"|"Location"|"Concept"}], "relations": [{"source": string, "relation": string, "target": string}]}.';
  const prompt = `Title: ${title}\n\nContent:\n${content.slice(0, 6000)}`;

  let raw = '';
  const orderedProviders = [...CLOUD_PROVIDERS]
    .sort((a, b) => {
      const rank = (id: string) => (id === 'longcat' ? 0 : id === 'nvidia' ? 1 : 2);
      return rank(a.id) - rank(b.id);
    })
    .filter((p) => Boolean(getProviderApiKey(p)) && p.models.length > 0);

  for (const candidate of orderedProviders) {
    const fastLongcat =
      candidate.id === 'longcat'
        ? candidate.models.find((m) => m.upstreamId === 'LongCat-2.0')
        : undefined;
    const upstreamModel = (fastLongcat || candidate.models[0]).upstreamId;
    const res = await completeProviderChat({
      provider: candidate,
      upstreamModel,
      messages: [
        { role: 'system', content: instruction },
        { role: 'user', content: prompt },
      ],
      temperature: 0.1,
      maxTokens: 750,
      timeoutMs: 9_000,
    });
    if (res.ok && res.content) {
      raw = res.content;
      break;
    }
  }

  if (!raw && isGeminiSubagentConfigured()) {
    const res = await callGeminiSubagent({
      model: 'gemini-3.1-flash-lite',
      systemInstruction: instruction,
      prompt,
    });
    if (res.ok && res.content) raw = res.content;
  }

  if (!raw) return null;

  try {
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]) as {
      summary?: unknown;
      entities?: Array<{ name?: unknown; type?: unknown }>;
      relations?: Array<{ source?: unknown; relation?: unknown; target?: unknown }>;
    };
    const allowedTypes = new Set(['Person', 'Organization', 'Product', 'API', 'Location', 'Concept']);
    const entities: CogneeEntity[] = (Array.isArray(parsed.entities) ? parsed.entities : [])
      .map((e) => ({
        name: String(e?.name || '').trim().slice(0, 80),
        type: (allowedTypes.has(String(e?.type)) ? String(e?.type) : 'Concept') as CogneeEntity['type'],
      }))
      .filter((e) => e.name.length > 0)
      .slice(0, 20);

    const relations: CogneeRelation[] = (Array.isArray(parsed.relations) ? parsed.relations : [])
      .map((r) => ({
        source: String(r?.source || '').trim().slice(0, 80),
        relation: String(r?.relation || 'RELATES_TO')
          .trim()
          .toUpperCase()
          .replace(/\s+/g, '_')
          .slice(0, 48),
        target: String(r?.target || '').trim().slice(0, 80),
      }))
      .filter((r) => r.source && r.target)
      .slice(0, 24);

    return {
      summary: String(parsed.summary || content.slice(0, 320)).trim().slice(0, 800),
      entities,
      relations,
    };
  } catch {
    return null;
  }
}

export function listCogneeMemories(uid: string, dataset?: string): CogneeMemoryNode[] {
  const store = getUidStore(uid);
  const all = Array.from(store.values());
  const filtered = dataset && dataset !== 'all' ? all.filter((m) => m.dataset === dataset) : all;
  return filtered.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function hydrateCogneeMemory(node: CogneeMemoryNode) {
  const store = getUidStore(node.uid);
  store.set(node.id, node);
}

export function cogneeAdd(params: {
  uid: string;
  dataset?: string;
  title: string;
  content: string;
  sourceType?: CogneeMemoryNode['sourceType'];
  sourceUrl?: string;
}): { node: CogneeMemoryNode; deduplicated: boolean } {
  const store = getUidStore(params.uid);
  const cleanContent = params.content.trim().slice(0, 20000);
  const contentHash = crypto.createHash('sha256').update(cleanContent).digest('hex').slice(0, 24);

  for (const existing of store.values()) {
    if (existing.contentHash === contentHash && existing.dataset === (params.dataset || 'default')) {
      return { node: existing, deduplicated: true };
    }
  }

  const now = new Date().toISOString();
  const node: CogneeMemoryNode = {
    id: `cog_${crypto.randomUUID().slice(0, 12)}`,
    uid: params.uid,
    dataset: (params.dataset || 'default').trim().slice(0, 64) || 'default',
    title: params.title.trim().slice(0, 180) || 'Untitled Memory',
    sourceType: params.sourceType || 'text',
    sourceUrl: params.sourceUrl?.trim().slice(0, 400),
    content: cleanContent,
    contentHash,
    summary: cleanContent.replace(/\s+/g, ' ').slice(0, 280),
    chunks: splitIntoChunks(cleanContent),
    entities: [],
    relations: [],
    status: 'added',
    createdAt: now,
    updatedAt: now,
  };

  store.set(node.id, node);
  return { node, deduplicated: false };
}

export async function cogneeCognify(params: {
  uid: string;
  memoryId?: string;
  dataset?: string;
}): Promise<{ processed: CogneeMemoryNode[]; count: number }> {
  const store = getUidStore(params.uid);
  const targets: CogneeMemoryNode[] = [];

  if (params.memoryId) {
    const found = store.get(params.memoryId);
    if (found) targets.push(found);
  } else {
    for (const item of store.values()) {
      if (params.dataset && params.dataset !== 'all' && item.dataset !== params.dataset) continue;
      if (item.status !== 'cognified') {
        targets.push(item);
      }
    }
  }

  const processed: CogneeMemoryNode[] = [];
  for (const item of targets.slice(0, 15)) {
    const llmGraph = await extractGraphWithLlm(item.title, item.content).catch(() => null);
    const extracted = llmGraph || deterministicExtractGraph(item.title, item.content);
    item.summary = extracted.summary;
    item.entities = extracted.entities;
    item.relations = extracted.relations;
    item.status = 'cognified';
    item.updatedAt = new Date().toISOString();
    store.set(item.id, item);
    processed.push(item);
  }

  return { processed, count: processed.length };
}

export function cogneeSearch(params: {
  uid: string;
  query: string;
  dataset?: string;
  limit?: number;
}) {
  const limit = Math.min(Math.max(params.limit || 6, 1), 20);
  const memories = listCogneeMemories(params.uid, params.dataset);
  const terms = params.query
    .toLowerCase()
    .split(/[^a-z0-9_+.-]+/)
    .filter((t) => t.length >= 2);

  if (terms.length === 0) {
    const top = memories.slice(0, limit);
    return {
      query: params.query,
      matches: top.map((m) => ({
        memoryId: m.id,
        dataset: m.dataset,
        title: m.title,
        summary: m.summary,
        score: 1,
        matchedChunks: m.chunks.slice(0, 2),
        entities: m.entities,
        relations: m.relations,
      })),
      graphNodes: collectGraphSummary(top).nodes,
      graphEdges: collectGraphSummary(top).edges,
    };
  }

  const scored: Array<{
    memory: CogneeMemoryNode;
    score: number;
    matchedChunks: string[];
  }> = [];

  for (const mem of memories) {
    let score = 0;
    const titleLower = mem.title.toLowerCase();
    const summaryLower = mem.summary.toLowerCase();

    for (const term of terms) {
      if (titleLower.includes(term)) score += 4;
      if (summaryLower.includes(term)) score += 3;
      for (const ent of mem.entities) {
        if (ent.name.toLowerCase().includes(term)) score += 3.5;
      }
      for (const rel of mem.relations) {
        if (
          rel.source.toLowerCase().includes(term) ||
          rel.target.toLowerCase().includes(term) ||
          rel.relation.toLowerCase().includes(term)
        ) {
          score += 2.5;
        }
      }
    }

    const chunkScores = mem.chunks.map((chunk) => {
      const lc = chunk.toLowerCase();
      let cs = 0;
      for (const term of terms) {
        if (lc.includes(term)) cs += 1;
      }
      return { chunk, cs };
    });
    const bestChunks = chunkScores
      .filter((c) => c.cs > 0)
      .sort((a, b) => b.cs - a.cs)
      .slice(0, 2)
      .map((c) => c.chunk);
    score += chunkScores.reduce((acc, c) => acc + c.cs, 0);

    if (score > 0) {
      scored.push({
        memory: mem,
        score,
        matchedChunks: bestChunks.length > 0 ? bestChunks : mem.chunks.slice(0, 1),
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, limit);
  const graph = collectGraphSummary(top.map((s) => s.memory));

  return {
    query: params.query,
    matches: top.map((s) => ({
      memoryId: s.memory.id,
      dataset: s.memory.dataset,
      title: s.memory.title,
      summary: s.memory.summary,
      score: Number(s.score.toFixed(2)),
      matchedChunks: s.matchedChunks,
      entities: s.memory.entities,
      relations: s.memory.relations,
    })),
    graphNodes: graph.nodes,
    graphEdges: graph.edges,
  };
}

function collectGraphSummary(memories: CogneeMemoryNode[]) {
  const nodeMap = new Map<string, CogneeEntity>();
  const edgeSet = new Set<string>();
  const edges: CogneeRelation[] = [];

  for (const m of memories) {
    for (const e of m.entities) {
      if (!nodeMap.has(e.name)) nodeMap.set(e.name, e);
    }
    for (const r of m.relations) {
      const key = `${r.source}|${r.relation}|${r.target}`;
      if (!edgeSet.has(key)) {
        edgeSet.add(key);
        edges.push(r);
      }
    }
  }

  return {
    nodes: Array.from(nodeMap.values()),
    edges,
  };
}

export function cogneeMemify(uid: string, dataset?: string) {
  const memories = listCogneeMemories(uid, dataset);
  const graph = collectGraphSummary(memories);
  return {
    memoriesCount: memories.length,
    cognifiedCount: memories.filter((m) => m.status === 'cognified').length,
    uniqueEntities: graph.nodes.length,
    uniqueRelations: graph.edges.length,
    datasets: Array.from(new Set(memories.map((m) => m.dataset))),
  };
}

export function deleteCogneeMemory(uid: string, memoryId: string): boolean {
  const store = getUidStore(uid);
  return store.delete(memoryId);
}

export function formatCogneeContextForPrompt(uid: string, query: string): {
  contextText: string;
  matchedCount: number;
} {
  const res = cogneeSearch({ uid, query, limit: 5 });
  if (res.matches.length === 0) {
    return { contextText: '', matchedCount: 0 };
  }
  const lines: string[] = [
    'COGNEE PERSISTENT AGENT MEMORY & KNOWLEDGE GRAPH:',
    ...res.matches.map(
      (m, idx) =>
        `${idx + 1}. [${m.dataset}] ${m.title}: ${m.summary}${m.matchedChunks[0] ? `\n   Detail: ${m.matchedChunks[0]}` : ''}`,
    ),
  ];
  if (res.graphEdges.length > 0) {
    lines.push(
      'Graph Relations: ' +
        res.graphEdges
          .slice(0, 10)
          .map((e) => `${e.source} -[${e.relation}]-> ${e.target}`)
          .join('; '),
    );
  }
  return {
    contextText: lines.join('\n'),
    matchedCount: res.matches.length,
  };
}
