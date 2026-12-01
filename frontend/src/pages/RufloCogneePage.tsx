import { useState, useEffect, useCallback } from 'react';
import {
  Network,
  Brain,
  PlugZap,
  Play,
  Plus,
  Search,
  Trash2,
  RefreshCw,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  Sparkles,
} from 'lucide-react';
import { collection, deleteDoc, doc, getDocs, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../lib/AuthContext';
import { ownerFetch } from '../lib/ownerSession';
import { buildOptionalAuthHeaders } from '../lib/authHeaders';

type RufloTopology = 'hierarchical' | 'mesh' | 'pipeline';
type RufloWorkerRole = 'architect' | 'researcher' | 'api-automator' | 'memory-analyst' | 'qa-verifier';

interface RufloWorkerTrace {
  id: string;
  role: string;
  title: string;
  model: string;
  status: string;
  latencyMs: number;
  output: string;
}

interface RufloSwarmRun {
  id: string;
  topology: RufloTopology;
  objective: string;
  workersUsed: string[];
  cogneeMatchesUsed: number;
  savedMemoryId?: string;
  totalLatencyMs: number;
  sonaScore: number;
  workerTraces: RufloWorkerTrace[];
  consensusOutput: string;
  createdAt: string;
}

interface RufloStatus {
  installed: boolean;
  engine: string;
  configuredProviders: string[];
  geminiReady: boolean;
  totalRuns: number;
}

interface ApiEndpointDef {
  id: string;
  name: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  description: string;
  sampleBody?: string;
}

interface ApiConnector {
  id: string;
  name: string;
  baseUrl: string;
  description: string;
  authType: 'none' | 'bearer' | 'api-key-header' | 'query-param' | 'basic';
  authHeaderName: string;
  secretEnvVar?: string;
  endpoints: ApiEndpointDef[];
}

interface CogneeEntity {
  name: string;
  type: string;
}

interface CogneeRelation {
  source: string;
  relation: string;
  target: string;
}

interface CogneeMemoryItem {
  id: string;
  uid: string;
  dataset: string;
  title: string;
  sourceType: 'text' | 'url' | 'agent' | 'api';
  sourceUrl?: string;
  content: string;
  contentHash: string;
  summary: string;
  status: 'added' | 'cognified' | 'error';
  entities: CogneeEntity[];
  relations: CogneeRelation[];
  createdAt: string;
  updatedAt: string;
}

const WORKER_OPTIONS: Array<{ id: RufloWorkerRole; label: string }> = [
  { id: 'architect', label: 'Systems Architect' },
  { id: 'researcher', label: 'Cognee & KB Researcher' },
  { id: 'api-automator', label: 'API Anything Automator' },
  { id: 'memory-analyst', label: 'Knowledge Analyst' },
  { id: 'qa-verifier', label: 'Security & QA Verifier' },
];

export function RufloCogneePage() {
  const { user, getIdToken } = useAuth();
  const [activeTab, setActiveTab] = useState<'ruflo' | 'api-anything' | 'cognee'>('ruflo');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Ruflo Swarm state
  const [rufloStatus, setRufloStatus] = useState<RufloStatus | null>(null);
  const [topology, setTopology] = useState<RufloTopology>('hierarchical');
  const [selectedWorkers, setSelectedWorkers] = useState<RufloWorkerRole[]>([
    'architect',
    'api-automator',
    'qa-verifier',
  ]);
  const [objective, setObjective] = useState(
    'Coordinate AnyChat.one WhatsApp lead intake, ViralDashboard scheduled campaigns, and ClassIn classroom reminders using Cognee memory and API Anything endpoints.',
  );
  const [useCogneeInSwarm, setUseCogneeInSwarm] = useState(true);
  const [saveSwarmToCognee, setSaveSwarmToCognee] = useState(true);
  const [swarmBusy, setSwarmBusy] = useState(false);
  const [swarmRuns, setSwarmRuns] = useState<RufloSwarmRun[]>([]);
  const [activeRun, setActiveRun] = useState<RufloSwarmRun | null>(null);

  // API Anything state
  const [connectors, setConnectors] = useState<ApiConnector[]>([]);
  const [selectedConnectorId, setSelectedConnectorId] = useState<string>('');
  const [newApiName, setNewApiName] = useState('');
  const [newApiBaseUrl, setNewApiBaseUrl] = useState('');
  const [newApiAuthType, setNewApiAuthType] = useState<ApiConnector['authType']>('bearer');
  const [newApiHeader, setNewApiHeader] = useState('Authorization');
  const [newApiSecretVar, setNewApiSecretVar] = useState('');
  const [openApiUrl, setOpenApiUrl] = useState('');
  const [execMethod, setExecMethod] = useState<'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'>('GET');
  const [execPath, setExecPath] = useState('/');
  const [execToken, setExecToken] = useState('');
  const [execBody, setExecBody] = useState('');
  const [execResult, setExecResult] = useState<string | null>(null);
  const [apiBusy, setApiBusy] = useState(false);

  // Cognee Memory state
  const [memories, setMemories] = useState<CogneeMemoryItem[]>([]);
  const [memStats, setMemStats] = useState<{
    memoriesCount: number;
    cognifiedCount: number;
    uniqueEntities: number;
    uniqueRelations: number;
  } | null>(null);
  const [memDataset, setMemDataset] = useState('openjarvis-core');
  const [memTitle, setMemTitle] = useState('');
  const [memContent, setMemContent] = useState('');
  const [memSearchQuery, setMemSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{
    matches: Array<{
      memoryId: string;
      dataset: string;
      title: string;
      summary: string;
      score: number;
      matchedChunks: string[];
      entities: CogneeEntity[];
      relations: CogneeRelation[];
    }>;
    graphNodes: CogneeEntity[];
    graphEdges: CogneeRelation[];
  } | null>(null);
  const [cogneeBusy, setCogneeBusy] = useState(false);

  const authFetch = useCallback(
    async (endpoint: string, init: RequestInit = {}) => {
      const headers = await buildOptionalAuthHeaders(getIdToken, {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...((init.headers as Record<string, string> | undefined) || {}),
      });
      const res = await ownerFetch(endpoint, {
        ...init,
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
      return data;
    },
    [getIdToken],
  );

  // Hydrate Cognee memories from Firestore (if signed in) and always load backend Cognee memories
  const syncCogneeWithFirestore = useCallback(async () => {
    const colPath = user ? `users/${user.uid}/cogneeMemories` : 'cogneeMemories';
    try {
      if (user) {
        const snap = await getDocs(collection(db, 'users', user.uid, 'cogneeMemories'));
        const hydrated = snap.docs.map((d) => {
          const raw = d.data() as Record<string, unknown>;
          let entities: CogneeEntity[] = [];
          let relations: CogneeRelation[] = [];
          try {
            if (typeof raw.entitiesJson === 'string') entities = JSON.parse(raw.entitiesJson);
            if (typeof raw.relationsJson === 'string') relations = JSON.parse(raw.relationsJson);
          } catch {
            // ignore parse error
          }
          return {
            id: String(raw.id || d.id),
            uid: user.uid,
            dataset: String(raw.dataset || 'default'),
            title: String(raw.title || 'Memory'),
            sourceType: (raw.sourceType || 'text') as CogneeMemoryItem['sourceType'],
            sourceUrl: typeof raw.sourceUrl === 'string' ? raw.sourceUrl : undefined,
            content: String(raw.content || ''),
            contentHash: String(raw.contentHash || ''),
            summary: String(raw.summary || ''),
            status: (raw.status || 'added') as CogneeMemoryItem['status'],
            entities,
            relations,
            createdAt: String(raw.createdAt || new Date().toISOString()),
            updatedAt: String(raw.updatedAt || new Date().toISOString()),
          };
        });

        if (hydrated.length > 0) {
          await authFetch('/api/cognee/hydrate', {
            method: 'POST',
            body: JSON.stringify({ memories: hydrated }),
          });
        }
      }
      const listRes = await authFetch('/api/cognee/memories');
      setMemories(listRes.memories || []);
      setMemStats(listRes.stats || null);
    } catch (err: unknown) {
      if (user && err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(err, OperationType.LIST, colPath);
      }
    }
  }, [user, authFetch]);

  const persistMemoryToFirestore = useCallback(
    async (mem: CogneeMemoryItem) => {
      if (!user) return;
      const path = `users/${user.uid}/cogneeMemories/${mem.id}`;
      try {
        await setDoc(doc(db, 'users', user.uid, 'cogneeMemories', mem.id), {
          uid: user.uid,
          id: mem.id,
          dataset: mem.dataset,
          title: mem.title.slice(0, 180),
          sourceType: mem.sourceType,
          ...(mem.sourceUrl ? { sourceUrl: mem.sourceUrl.slice(0, 400) } : {}),
          content: mem.content.slice(0, 20000),
          contentHash: mem.contentHash || '',
          summary: (mem.summary || '').slice(0, 2000),
          status: mem.status,
          entitiesJson: JSON.stringify(mem.entities || []).slice(0, 12000),
          relationsJson: JSON.stringify(mem.relations || []).slice(0, 12000),
          createdAt: mem.createdAt,
          updatedAt: mem.updatedAt,
        });
      } catch (err: unknown) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    },
    [user],
  );

  const persistRufloRunToFirestore = useCallback(
    async (run: RufloSwarmRun) => {
      if (!user) return;
      const path = `users/${user.uid}/rufloRuns/${run.id}`;
      try {
        await setDoc(doc(db, 'users', user.uid, 'rufloRuns', run.id), {
          uid: user.uid,
          id: run.id,
          topology: run.topology,
          objective: run.objective.slice(0, 4000),
          workersUsedJson: JSON.stringify(run.workersUsed || []).slice(0, 1000),
          cogneeMatchesUsed: run.cogneeMatchesUsed || 0,
          ...(run.savedMemoryId ? { savedMemoryId: run.savedMemoryId.slice(0, 180) } : {}),
          totalLatencyMs: run.totalLatencyMs || 0,
          sonaScore: run.sonaScore || 0,
          workerTracesJson: JSON.stringify(run.workerTraces || []).slice(0, 24000),
          consensusOutput: (run.consensusOutput || '').slice(0, 20000),
          createdAt: run.createdAt || new Date().toISOString(),
        });
      } catch (err: unknown) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    },
    [user],
  );

  const persistConnectorToFirestore = useCallback(
    async (connector: ApiConnector) => {
      if (!user || connector.id.startsWith('conn-starter-')) return;
      const path = `users/${user.uid}/apiConnectors/${connector.id}`;
      try {
        await setDoc(doc(db, 'users', user.uid, 'apiConnectors', connector.id), {
          uid: user.uid,
          id: connector.id,
          name: connector.name.slice(0, 120),
          baseUrl: connector.baseUrl.slice(0, 400),
          description: (connector.description || '').slice(0, 600),
          authType: connector.authType,
          authHeaderName: (connector.authHeaderName || 'Authorization').slice(0, 80),
          ...(connector.secretEnvVar ? { secretEnvVar: connector.secretEnvVar.slice(0, 80) } : {}),
          endpointsJson: JSON.stringify(connector.endpoints || []).slice(0, 24000),
        });
      } catch (err: unknown) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    },
    [user],
  );

  const syncRufloAndConnectorsWithFirestore = useCallback(async () => {
    if (!user) return;
    try {
      const [runsSnap, connsSnap] = await Promise.all([
        getDocs(collection(db, 'users', user.uid, 'rufloRuns')),
        getDocs(collection(db, 'users', user.uid, 'apiConnectors')),
      ]);

      const hydratedRuns: RufloSwarmRun[] = runsSnap.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        let workersUsed: string[] = [];
        let workerTraces: RufloWorkerTrace[] = [];
        try {
          if (typeof raw.workersUsedJson === 'string') workersUsed = JSON.parse(raw.workersUsedJson);
          if (typeof raw.workerTracesJson === 'string') workerTraces = JSON.parse(raw.workerTracesJson);
        } catch {
          // ignore parse error
        }
        return {
          id: String(raw.id || d.id),
          topology: (raw.topology || 'hierarchical') as RufloTopology,
          objective: String(raw.objective || ''),
          workersUsed,
          cogneeMatchesUsed: Number(raw.cogneeMatchesUsed || 0),
          savedMemoryId: typeof raw.savedMemoryId === 'string' ? raw.savedMemoryId : undefined,
          totalLatencyMs: Number(raw.totalLatencyMs || 0),
          sonaScore: Number(raw.sonaScore || 90),
          workerTraces,
          consensusOutput: String(raw.consensusOutput || ''),
          createdAt: String(raw.createdAt || new Date().toISOString()),
        };
      });

      const hydratedConnectors: ApiConnector[] = connsSnap.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        let endpoints: ApiEndpointDef[] = [];
        try {
          if (typeof raw.endpointsJson === 'string') endpoints = JSON.parse(raw.endpointsJson);
        } catch {
          // ignore parse error
        }
        return {
          id: String(raw.id || d.id),
          name: String(raw.name || 'Custom API'),
          baseUrl: String(raw.baseUrl || ''),
          description: String(raw.description || ''),
          authType: (raw.authType || 'bearer') as ApiConnector['authType'],
          authHeaderName: String(raw.authHeaderName || 'Authorization'),
          secretEnvVar: typeof raw.secretEnvVar === 'string' ? raw.secretEnvVar : undefined,
          endpoints,
        };
      });

      if (hydratedRuns.length > 0) {
        await authFetch('/api/ruflo/swarm/hydrate', {
          method: 'POST',
          body: JSON.stringify({ runs: hydratedRuns }),
        });
      }
      if (hydratedConnectors.length > 0) {
        await authFetch('/api/api-anything/hydrate', {
          method: 'POST',
          body: JSON.stringify({ connectors: hydratedConnectors }),
        });
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(err, OperationType.LIST, `users/${user.uid}/rufloRuns`);
      }
    }
  }, [user, authFetch]);

  const loadAllData = useCallback(async () => {
    try {
      await syncRufloAndConnectorsWithFirestore();
      const [statusData, runsData, connData] = await Promise.all([
        authFetch('/api/ruflo/status'),
        authFetch('/api/ruflo/swarm/runs'),
        authFetch('/api/api-anything/connectors'),
      ]);
      setRufloStatus(statusData);
      const loadedRuns = (runsData.runs || []) as RufloSwarmRun[];
      setSwarmRuns(loadedRuns);
      if (loadedRuns.length > 0 && !activeRun) setActiveRun(loadedRuns[0]);
      const loadedConns = (connData.connectors || []) as ApiConnector[];
      setConnectors(loadedConns);
      if (loadedConns.length > 0 && !selectedConnectorId) {
        setSelectedConnectorId(loadedConns[0].id);
        if (loadedConns[0].endpoints[0]) {
          setExecMethod(loadedConns[0].endpoints[0].method);
          setExecPath(loadedConns[0].endpoints[0].path);
        }
      }
      await syncCogneeWithFirestore();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load Ruflo & Cognee status.');
    }
  }, [authFetch, activeRun, selectedConnectorId, syncCogneeWithFirestore, syncRufloAndConnectorsWithFirestore]);

  useEffect(() => {
    void loadAllData();
  }, [loadAllData]);

  const handleRunSwarm = async () => {
    if (!objective.trim()) return;
    setSwarmBusy(true);
    setError(null);
    setNotice(null);
    try {
      const data = await authFetch('/api/ruflo/swarm/run', {
        method: 'POST',
        body: JSON.stringify({
          objective,
          topology,
          workers: selectedWorkers,
          useCognee: useCogneeInSwarm,
          saveToCognee: saveSwarmToCognee,
          dataset: memDataset,
        }),
      });
      const run = data.run as RufloSwarmRun;
      setActiveRun(run);
      setSwarmRuns((prev) => [run, ...prev.filter((r) => r.id !== run.id)]);
      await persistRufloRunToFirestore(run);
      setNotice(
        `Ruflo ${run.topology} swarm finished in ${(run.totalLatencyMs / 1000).toFixed(1)}s (SONA ${run.sonaScore}%).`,
      );
      if (run.savedMemoryId) {
        const memRes = await authFetch('/api/cognee/memories');
        const memList = (memRes.memories || []) as CogneeMemoryItem[];
        setMemories(memList);
        setMemStats(memRes.stats || null);
        const createdMem = memList.find((m) => m.id === run.savedMemoryId);
        if (createdMem) await persistMemoryToFirestore(createdMem);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Ruflo swarm execution failed.');
    } finally {
      setSwarmBusy(false);
    }
  };

  const handleCreateConnector = async (e: React.FormEvent) => {
    e.preventDefault();
    setApiBusy(true);
    setError(null);
    try {
      const res = await authFetch('/api/api-anything/connectors', {
        method: 'POST',
        body: JSON.stringify({
          name: newApiName,
          baseUrl: newApiBaseUrl,
          authType: newApiAuthType,
          authHeaderName: newApiHeader,
          secretEnvVar: newApiSecretVar || undefined,
        }),
      });
      const created = res.connector as ApiConnector;
      setConnectors((prev) => [created, ...prev]);
      setSelectedConnectorId(created.id);
      await persistConnectorToFirestore(created);
      setNewApiName('');
      setNewApiBaseUrl('');
      setNewApiSecretVar('');
      setNotice(`Registered API Anything connector "${created.name}".`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save API connector.');
    } finally {
      setApiBusy(false);
    }
  };

  const handleImportOpenApi = async () => {
    if (!openApiUrl.trim()) return;
    setApiBusy(true);
    setError(null);
    try {
      const res = await authFetch('/api/api-anything/import-openapi', {
        method: 'POST',
        body: JSON.stringify({ specUrl: openApiUrl.trim() }),
      });
      const created = res.connector as ApiConnector;
      setConnectors((prev) => [created, ...prev]);
      setSelectedConnectorId(created.id);
      await persistConnectorToFirestore(created);
      setOpenApiUrl('');
      setNotice(`Imported ${created.endpoints.length} endpoints from OpenAPI into "${created.name}".`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'OpenAPI import failed.');
    } finally {
      setApiBusy(false);
    }
  };

  const handleDeleteConnector = async (connectorId: string) => {
    if (connectorId.startsWith('conn-starter-')) return;
    try {
      await authFetch(`/api/api-anything/connectors/${encodeURIComponent(connectorId)}`, { method: 'DELETE' });
      if (user) {
        await deleteDoc(doc(db, 'users', user.uid, 'apiConnectors', connectorId)).catch((err) => {
          handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/apiConnectors/${connectorId}`);
        });
      }
      setConnectors((prev) => prev.filter((c) => c.id !== connectorId));
      setNotice('Removed custom API connector.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to delete API connector.');
    }
  };

  const handleExecuteApiAnything = async () => {
    setApiBusy(true);
    setError(null);
    try {
      let parsedBody: unknown = undefined;
      if (execMethod !== 'GET' && execBody.trim()) {
        try {
          parsedBody = JSON.parse(execBody);
        } catch {
          parsedBody = execBody;
        }
      }
      const res = await authFetch('/api/api-anything/execute', {
        method: 'POST',
        body: JSON.stringify({
          connectorId: selectedConnectorId || undefined,
          method: execMethod,
          path: execPath,
          runtimeToken: execToken.trim() || undefined,
          body: parsedBody,
        }),
      });
      setExecResult(JSON.stringify(res, null, 2));
      setNotice(`API Anything returned HTTP ${res.status} in ${res.latencyMs}ms.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'API Anything execution failed.');
    } finally {
      setApiBusy(false);
    }
  };

  const handleAddAndCognify = async () => {
    if (!memContent.trim()) return;
    setCogneeBusy(true);
    setError(null);
    try {
      const addRes = await authFetch('/api/cognee/add', {
        method: 'POST',
        body: JSON.stringify({
          dataset: memDataset.trim() || 'default',
          title: memTitle.trim() || memContent.slice(0, 60),
          content: memContent.trim(),
          sourceType: 'text',
        }),
      });
      const addedNode = addRes.node as CogneeMemoryItem;
      const cogRes = await authFetch('/api/cognee/cognify', {
        method: 'POST',
        body: JSON.stringify({ memoryId: addedNode.id }),
      });
      const updatedNode = (cogRes.processed?.[0] as CogneeMemoryItem) || addedNode;
      await persistMemoryToFirestore(updatedNode);
      const listRes = await authFetch('/api/cognee/memories');
      setMemories(listRes.memories || []);
      setMemStats(listRes.stats || null);
      setMemTitle('');
      setMemContent('');
      setNotice(`Added & Cognified "${updatedNode.title}" (${updatedNode.entities?.length || 0} entities extracted).`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Cognee memory ingestion failed.');
    } finally {
      setCogneeBusy(false);
    }
  };

  const handleSearchCognee = async () => {
    setCogneeBusy(true);
    setError(null);
    try {
      const data = await authFetch('/api/cognee/search', {
        method: 'POST',
        body: JSON.stringify({ query: memSearchQuery.trim(), limit: 8 }),
      });
      setSearchResults(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Cognee search failed.');
    } finally {
      setCogneeBusy(false);
    }
  };

  const handleDeleteMemory = async (memoryId: string) => {
    try {
      await authFetch(`/api/cognee/memories/${encodeURIComponent(memoryId)}`, { method: 'DELETE' });
      if (user) {
        await deleteDoc(doc(db, 'users', user.uid, 'cogneeMemories', memoryId)).catch((err) => {
          handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/cogneeMemories/${memoryId}`);
        });
      }
      setMemories((prev) => prev.filter((m) => m.id !== memoryId));
      setNotice('Memory removed from Cognee graph.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to delete memory.');
    }
  };

  const selectedConnector = connectors.find((c) => c.id === selectedConnectorId) || connectors[0];

  const copyText = (id: string, txt: string) => {
    void navigator.clipboard.writeText(txt);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 py-8">
      <div className="max-w-6xl mx-auto space-y-5">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Network size={19} style={{ color: 'var(--color-accent)' }} />
              <h1 className="text-lg font-semibold" style={{ color: 'var(--color-text)' }}>
                Ruflo Swarm, API Anything &amp; Cognee Memory
              </h1>
            </div>
            <p className="text-xs mt-1" style={{ color: 'var(--color-text-secondary)' }}>
              Multi-agent Hive-Mind orchestration powered by universal OpenAPI/REST execution (API Anything) and persistent knowledge-graph memory (Cognee).
            </p>
          </div>
          <div className="flex items-center gap-2">
            {[
              { id: 'ruflo', label: 'Ruflo Agent Swarm', icon: Network },
              { id: 'api-anything', label: 'API Anything', icon: PlugZap },
              { id: 'cognee', label: 'Cognee Memory Graph', icon: Brain },
            ].map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id as typeof activeTab)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  style={{
                    background: active ? 'var(--color-accent)' : 'var(--color-bg-secondary)',
                    color: active ? '#ffffff' : 'var(--color-text-secondary)',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  <Icon size={13} />
                  {t.label}
                </button>
              );
            })}
          </div>
        </header>

        {/* Status Bar */}
        <div
          className="p-3.5 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs"
          style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
        >
          <div className="flex flex-wrap items-center gap-4 tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 size={14} style={{ color: '#16a34a' }} />
              <strong>{rufloStatus?.engine || 'Ruflo Hive-Mind Swarm Engine v1.0'}</strong>
            </span>
            <span style={{ color: 'var(--color-text-secondary)' }}>
              API Connectors: <strong>{connectors.length}</strong>
            </span>
            <span style={{ color: 'var(--color-text-secondary)' }}>
              Cognee Memories: <strong>{memStats?.memoriesCount ?? memories.length}</strong> · Entities:{' '}
              <strong>{memStats?.uniqueEntities ?? 0}</strong> · Relations:{' '}
              <strong>{memStats?.uniqueRelations ?? 0}</strong>
            </span>
          </div>
          <button
            type="button"
            onClick={() => void loadAllData()}
            className="px-2.5 py-1 rounded text-xs inline-flex items-center gap-1 cursor-pointer"
            style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
          >
            <RefreshCw size={12} /> Refresh
          </button>
        </div>

        {notice && (
          <div className="px-3.5 py-2 rounded-lg text-xs" style={{ background: 'rgba(16,185,129,0.12)', color: '#16a34a' }}>
            {notice}
          </div>
        )}
        {error && (
          <div className="px-3.5 py-2 rounded-lg text-xs flex items-center gap-2" style={{ background: 'rgba(239,68,68,0.1)', color: '#dc2626' }}>
            <AlertCircle size={14} /> {error}
          </div>
        )}

        <>
            {/* TAB 1: RUFLO AGENT SWARM */}
            {activeTab === 'ruflo' && (
              <div className="space-y-5">
                <section
                  className="p-4 rounded-lg space-y-3"
                  style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                      Launch Hive-Mind Swarm
                    </h2>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(['hierarchical', 'mesh', 'pipeline'] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setTopology(t)}
                          className="px-2.5 py-1 rounded text-xs font-medium capitalize cursor-pointer"
                          style={{
                            background: topology === t ? 'var(--color-accent)' : 'var(--color-bg)',
                            color: topology === t ? '#ffffff' : 'var(--color-text-secondary)',
                            border: '1px solid var(--color-border)',
                          }}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Worker Selection */}
                  <div className="flex flex-wrap gap-2">
                    {WORKER_OPTIONS.map((w) => {
                      const picked = selectedWorkers.includes(w.id);
                      return (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() =>
                            setSelectedWorkers((prev) =>
                              picked ? (prev.length > 1 ? prev.filter((x) => x !== w.id) : prev) : [...prev, w.id],
                            )
                          }
                          className="px-2.5 py-1 rounded text-xs cursor-pointer"
                          style={{
                            background: picked ? 'var(--color-accent-subtle)' : 'var(--color-bg)',
                            color: picked ? 'var(--color-text)' : 'var(--color-text-secondary)',
                            border: `1px solid ${picked ? 'var(--color-accent)' : 'var(--color-border)'}`,
                          }}
                        >
                          {picked ? '✓ ' : '+ '}
                          {w.label}
                        </button>
                      );
                    })}
                  </div>

                  <textarea
                    rows={3}
                    value={objective}
                    onChange={(e) => setObjective(e.target.value)}
                    placeholder="Give your Ruflo Queen & worker swarm an objective across your apps, APIs, and memory..."
                    className="w-full p-3 rounded-md text-xs outline-none resize-y"
                    style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                  />

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-4 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={useCogneeInSwarm}
                          onChange={(e) => setUseCogneeInSwarm(e.target.checked)}
                        />
                        <span>Inject Cognee Memory Graph</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={saveSwarmToCognee}
                          onChange={(e) => setSaveSwarmToCognee(e.target.checked)}
                        />
                        <span>Cognify &amp; Save Swarm Synthesis</span>
                      </label>
                    </div>
                    <button
                      type="button"
                      disabled={swarmBusy || objective.trim().length < 4}
                      onClick={() => void handleRunSwarm()}
                      className="px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                    >
                      {swarmBusy ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
                      {swarmBusy ? 'Spawning Ruflo Swarm...' : 'Execute Ruflo Swarm'}
                    </button>
                  </div>
                </section>

                {activeRun && (
                  <section
                    className="p-4 rounded-lg space-y-4"
                    style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                          Queen Consensus Output ({activeRun.topology})
                        </h3>
                        <div className="text-xs font-mono tabular-nums mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                          SONA Score: {activeRun.sonaScore}% · {(activeRun.totalLatencyMs / 1000).toFixed(1)}s · Cognee Matches: {activeRun.cogneeMatchesUsed}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyText('swarm-out', activeRun.consensusOutput)}
                        className="px-2.5 py-1 rounded text-xs inline-flex items-center gap-1 cursor-pointer"
                        style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                      >
                        {copiedId === 'swarm-out' ? <Check size={12} /> : <Copy size={12} />}
                        Copy Consensus
                      </button>
                    </div>

                    <pre
                      className="p-3.5 rounded-md text-xs whitespace-pre-wrap break-words font-sans leading-relaxed max-h-96 overflow-y-auto m-0"
                      style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                    >
                      {activeRun.consensusOutput}
                    </pre>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {activeRun.workerTraces.map((tr) => (
                        <div
                          key={tr.id}
                          className="p-3 rounded-md space-y-1.5"
                          style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold">{tr.title}</span>
                            <span className="font-mono text-[11px] tabular-nums" style={{ color: 'var(--color-text-tertiary)' }}>
                              {tr.model} · {tr.latencyMs}ms
                            </span>
                          </div>
                          <pre className="text-[11px] whitespace-pre-wrap break-words font-sans max-h-44 overflow-y-auto m-0" style={{ color: 'var(--color-text-secondary)' }}>
                            {tr.output}
                          </pre>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {swarmRuns.length > 1 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                      Recent Swarm Runs ({swarmRuns.length})
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {swarmRuns.slice(0, 6).map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => setActiveRun(r)}
                          className="p-2.5 rounded-md text-left cursor-pointer text-xs"
                          style={{
                            background: 'var(--color-bg-secondary)',
                            border: `1px solid ${activeRun?.id === r.id ? 'var(--color-accent)' : 'var(--color-border)'}`,
                          }}
                        >
                          <div className="font-medium truncate">{r.objective}</div>
                          <div className="text-[11px] font-mono mt-0.5 tabular-nums" style={{ color: 'var(--color-text-tertiary)' }}>
                            {r.topology} · SONA {r.sonaScore}%
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: API ANYTHING UNIVERSAL CONNECTOR */}
            {activeTab === 'api-anything' && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* Left: Connectors & OpenAPI Importer */}
                <div className="space-y-4">
                  <section
                    className="p-4 rounded-lg space-y-2.5"
                    style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
                  >
                    <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                      Registered APIs ({connectors.length})
                    </h2>
                    <div className="space-y-1.5 max-h-60 overflow-y-auto">
                      {connectors.map((c) => (
                        <div
                          key={c.id}
                          className="flex items-center gap-1.5 p-2 rounded"
                          style={{
                            background: selectedConnector?.id === c.id ? 'var(--color-accent-subtle)' : 'var(--color-bg)',
                            border: `1px solid ${selectedConnector?.id === c.id ? 'var(--color-accent)' : 'var(--color-border)'}`,
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedConnectorId(c.id);
                              if (c.endpoints[0]) {
                                setExecMethod(c.endpoints[0].method);
                                setExecPath(c.endpoints[0].path);
                                setExecBody(c.endpoints[0].sampleBody || '');
                              }
                            }}
                            className="flex-1 min-w-0 text-left text-xs cursor-pointer"
                          >
                            <div className="font-semibold truncate">{c.name}</div>
                            <div className="text-[11px] font-mono truncate" style={{ color: 'var(--color-text-secondary)' }}>
                              {c.baseUrl} ({c.endpoints.length} endpoints)
                            </div>
                          </button>
                          {!c.id.startsWith('conn-starter-') && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteConnector(c.id)}
                              title="Remove custom connector"
                              className="p-1 cursor-pointer shrink-0"
                              style={{ color: 'var(--color-text-tertiary)' }}
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>

                  <section
                    className="p-4 rounded-lg space-y-2.5"
                    style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
                  >
                    <h3 className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                      Import Any OpenAPI / Swagger JSON URL
                    </h3>
                    <div className="flex gap-1.5">
                      <input
                        value={openApiUrl}
                        onChange={(e) => setOpenApiUrl(e.target.value)}
                        placeholder="https://api.example.com/openapi.json"
                        className="flex-1 px-2.5 py-1.5 rounded text-xs font-mono outline-none"
                        style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                      />
                      <button
                        type="button"
                        disabled={apiBusy || !openApiUrl.trim()}
                        onClick={() => void handleImportOpenApi()}
                        className="px-3 py-1.5 rounded text-xs font-semibold cursor-pointer disabled:opacity-50"
                        style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                      >
                        Import
                      </button>
                    </div>
                  </section>

                  <form
                    onSubmit={handleCreateConnector}
                    className="p-4 rounded-lg space-y-2"
                    style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
                  >
                    <h3 className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                      Add Custom REST / GraphQL API
                    </h3>
                    <input
                      value={newApiName}
                      onChange={(e) => setNewApiName(e.target.value)}
                      placeholder="API Name (e.g. Stripe / Airtable / CRM)"
                      className="w-full px-2.5 py-1.5 rounded text-xs outline-none"
                      style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                    />
                    <input
                      value={newApiBaseUrl}
                      onChange={(e) => setNewApiBaseUrl(e.target.value)}
                      placeholder="https://api.service.com/v1"
                      className="w-full px-2.5 py-1.5 rounded text-xs font-mono outline-none"
                      style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={newApiAuthType}
                        onChange={(e) => setNewApiAuthType(e.target.value as ApiConnector['authType'])}
                        className="px-2 py-1.5 rounded text-xs outline-none"
                        style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                      >
                        <option value="bearer">Bearer Token</option>
                        <option value="api-key-header">API Key Header</option>
                        <option value="query-param">Query Param</option>
                        <option value="basic">Basic Auth</option>
                        <option value="none">No Auth</option>
                      </select>
                      <input
                        value={newApiHeader}
                        onChange={(e) => setNewApiHeader(e.target.value)}
                        placeholder="Header (Authorization)"
                        className="px-2 py-1.5 rounded text-xs font-mono outline-none"
                        style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                      />
                    </div>
                    <input
                      value={newApiSecretVar}
                      onChange={(e) => setNewApiSecretVar(e.target.value)}
                      placeholder="Optional Server Env Var (e.g. ANYCHAT_API_KEY)"
                      className="w-full px-2.5 py-1.5 rounded text-xs font-mono outline-none"
                      style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                    />
                    <button
                      type="submit"
                      disabled={apiBusy || !newApiName.trim() || !newApiBaseUrl.trim()}
                      className="w-full px-3 py-1.5 rounded text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                      style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                    >
                      <Plus size={12} /> Save Connector
                    </button>
                  </form>
                </div>

                {/* Right: Live Endpoint Runner */}
                <div
                  className="lg:col-span-2 p-4 rounded-lg space-y-3"
                  style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                        Execute Live Endpoint {selectedConnector ? `— ${selectedConnector.name}` : ''}
                      </h2>
                      <p className="text-xs font-mono" style={{ color: 'var(--color-text-secondary)' }}>
                        {selectedConnector?.baseUrl}
                      </p>
                    </div>
                  </div>

                  {selectedConnector && selectedConnector.endpoints.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedConnector.endpoints.map((ep) => (
                        <button
                          key={ep.id}
                          type="button"
                          onClick={() => {
                            setExecMethod(ep.method);
                            setExecPath(ep.path);
                            setExecBody(ep.sampleBody || '');
                          }}
                          className="px-2.5 py-1 rounded text-[11px] font-mono cursor-pointer"
                          style={{
                            background: execPath === ep.path && execMethod === ep.method ? 'var(--color-accent-subtle)' : 'var(--color-bg)',
                            color: 'var(--color-text)',
                            border: '1px solid var(--color-border)',
                          }}
                        >
                          {ep.method} {ep.path}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <select
                      value={execMethod}
                      onChange={(e) => setExecMethod(e.target.value as typeof execMethod)}
                      className="px-2.5 py-2 rounded text-xs font-mono outline-none"
                      style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                    >
                      <option value="GET">GET</option>
                      <option value="POST">POST</option>
                      <option value="PUT">PUT</option>
                      <option value="PATCH">PATCH</option>
                      <option value="DELETE">DELETE</option>
                    </select>
                    <input
                      value={execPath}
                      onChange={(e) => setExecPath(e.target.value)}
                      placeholder="/v1/endpoint"
                      className="sm:col-span-2 px-3 py-2 rounded text-xs font-mono outline-none"
                      style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                    />
                    <button
                      type="button"
                      disabled={apiBusy}
                      onClick={() => void handleExecuteApiAnything()}
                      className="px-3 py-2 rounded text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                    >
                      {apiBusy ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
                      Call API
                    </button>
                  </div>

                  <input
                    type="password"
                    value={execToken}
                    onChange={(e) => setExecToken(e.target.value)}
                    placeholder="Optional runtime Bearer/API key override (never saved; leave blank to use Server Env Var)"
                    className="w-full px-3 py-1.5 rounded text-xs outline-none"
                    style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                  />

                  {execMethod !== 'GET' && (
                    <textarea
                      rows={4}
                      value={execBody}
                      onChange={(e) => setExecBody(e.target.value)}
                      placeholder='{"key": "value"}'
                      className="w-full p-2.5 rounded text-xs font-mono outline-none"
                      style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                    />
                  )}

                  {execResult && (
                    <pre
                      className="p-3 rounded-md text-xs font-mono overflow-x-auto max-h-96 m-0"
                      style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                    >
                      {execResult}
                    </pre>
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: COGNEE AI MEMORY & KNOWLEDGE GRAPH */}
            {activeTab === 'cognee' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <section
                  className="p-4 rounded-lg space-y-3"
                  style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
                >
                  <div className="flex items-center gap-2">
                    <Sparkles size={15} style={{ color: 'var(--color-accent)' }} />
                    <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                      Cognee ECL Pipeline: Add &amp; Cognify Memory
                    </h2>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      value={memDataset}
                      onChange={(e) => setMemDataset(e.target.value)}
                      placeholder="Dataset (e.g. openjarvis-core)"
                      className="px-2.5 py-1.5 rounded text-xs font-mono outline-none"
                      style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                    />
                    <input
                      value={memTitle}
                      onChange={(e) => setMemTitle(e.target.value)}
                      placeholder="Memory title"
                      className="px-2.5 py-1.5 rounded text-xs outline-none"
                      style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                    />
                  </div>
                  <textarea
                    rows={4}
                    value={memContent}
                    onChange={(e) => setMemContent(e.target.value)}
                    placeholder="Paste customer rules, API credentials flow, SOPs, lesson plans, or business facts for AI agents to remember forever..."
                    className="w-full p-2.5 rounded text-xs outline-none resize-y"
                    style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                  />
                  <button
                    type="button"
                    disabled={cogneeBusy || !memContent.trim()}
                    onClick={() => void handleAddAndCognify()}
                    className="px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                  >
                    {cogneeBusy ? <Loader2 size={13} className="animate-spin" /> : <Brain size={13} />}
                    Add &amp; Cognify to Knowledge Graph
                  </button>

                  {/* Stored Memories List */}
                  <div className="pt-3 space-y-2" style={{ borderTop: '1px solid var(--color-border)' }}>
                    <div className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                      Stored Memories ({memories.length})
                    </div>
                    <div className="space-y-2 max-h-80 overflow-y-auto">
                      {memories.map((m) => (
                        <div
                          key={m.id}
                          className="p-3 rounded-md space-y-1"
                          style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-xs font-semibold">{m.title}</div>
                              <div className="text-[11px] font-mono" style={{ color: 'var(--color-text-tertiary)' }}>
                                [{m.dataset}] · {m.status} · {m.entities?.length || 0} entities · {m.relations?.length || 0} edges
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleDeleteMemory(m.id)}
                              className="p-1 cursor-pointer"
                              style={{ color: 'var(--color-text-tertiary)' }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                          <p className="text-xs line-clamp-2" style={{ color: 'var(--color-text-secondary)' }}>
                            {m.summary || m.content}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </section>

                {/* Right: Cognee Hybrid Search & Knowledge Graph Explorer */}
                <section
                  className="p-4 rounded-lg space-y-3"
                  style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
                >
                  <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                    Cognee Graph &amp; Semantic Search
                  </h2>
                  <div className="flex gap-2">
                    <input
                      value={memSearchQuery}
                      onChange={(e) => setMemSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleSearchCognee();
                      }}
                      placeholder="Query persistent agent memory & knowledge graph..."
                      className="flex-1 px-3 py-2 rounded text-xs outline-none"
                      style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                    />
                    <button
                      type="button"
                      disabled={cogneeBusy}
                      onClick={() => void handleSearchCognee()}
                      className="px-3.5 py-2 rounded text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                    >
                      <Search size={13} /> Search
                    </button>
                  </div>

                  {searchResults ? (
                    <div className="space-y-3">
                      {searchResults.graphEdges.length > 0 && (
                        <div className="p-3 rounded-md space-y-1.5" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                          <div className="text-xs font-semibold">Knowledge Graph Relations ({searchResults.graphEdges.length})</div>
                          <div className="flex flex-wrap gap-1.5 text-[11px] font-mono" style={{ color: 'var(--color-text-secondary)' }}>
                            {searchResults.graphEdges.slice(0, 12).map((e, i) => (
                              <span key={i}>
                                {e.source} --[{e.relation}]--&gt; {e.target}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                      {searchResults.matches.map((hit) => (
                        <div
                          key={hit.memoryId}
                          className="p-3 rounded-md space-y-1"
                          style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold">{hit.title}</span>
                            <span className="font-mono tabular-nums" style={{ color: 'var(--color-accent)' }}>
                              score {hit.score}
                            </span>
                          </div>
                          <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                            {hit.summary}
                          </p>
                          {hit.entities.length > 0 && (
                            <div className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                              Entities: {hit.entities.map((e) => `${e.name} (${e.type})`).join(', ')}
                            </div>
                          )}
                        </div>
                      ))}
                      {searchResults.matches.length === 0 && (
                        <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                          No matching memories found for this query.
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                      Every memory cognified here is automatically injected into your Ruflo Hive-Mind Swarms and page-wide AI Subagents.
                    </p>
                  )}
                </section>
              </div>
            )}
        </>
      </div>
    </div>
  );
}
