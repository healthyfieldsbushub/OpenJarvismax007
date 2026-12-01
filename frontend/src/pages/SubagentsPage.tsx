import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router';
import {
  Cpu,
  Play,
  RefreshCw,
  Copy,
  Check,
  Trash2,
  Loader2,
  BookOpen,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  Clock,
  CheckCircle2,
  Download,
  BookmarkPlus,
  ArrowUpRight,
  Database,
  Zap,
  MessageSquare,
  Send,
  Network,
} from 'lucide-react';
import { collection, deleteDoc, doc, getDocs, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../lib/AuthContext';
import { ownerFetch } from '../lib/ownerSession';
import { buildOptionalAuthHeaders } from '../lib/authHeaders';

interface ModelOption {
  id: string;
  label: string;
  role: string;
  contextWindow: string;
}

interface SubagentsStatus {
  longcat: {
    configured: boolean;
    matchedEnvVar: string | null;
    baseUrl: string;
    defaultModel: string;
    models: ModelOption[];
  };
  nvidia: {
    configured: boolean;
    matchedEnvVar: string | null;
    baseUrl: string;
    defaultModel: string;
    models: ModelOption[];
  };
  gemini: {
    configured: boolean;
    matchedEnvVar: string | null;
    baseUrl: string;
    defaultModel: string;
    models: ModelOption[];
  };
  ready: boolean;
  bothReady: boolean;
  allThreeReady: boolean;
  totalRunsRecorded: number;
}

interface SubagentStepResult {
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

type PriorityTaskType =
  | 'multi_country_campaign'
  | 'inbox_triage_hardening'
  | 'system_completion_audit'
  | 'full_webapp_completion'
  | 'installed_apps_sync'
  | 'browser_anychat_sprint'
  | 'custom_delegate';

type PriorityLevel = 'P0' | 'P1' | 'P2';

interface PriorityReadinessCheck {
  id: string;
  area: string;
  label: string;
  status: 'ready' | 'attention' | 'missing';
  detail: string;
}

interface SubagentBuildRun {
  id: string;
  uid: string;
  taskType?: PriorityTaskType;
  priority?: PriorityLevel;
  createdAt: string;
  mode: 'chained' | 'parallel';
  prompt: string;
  includeBrandKnowledge: boolean;
  knowledgeMatchesCount: number;
  totalLatencyMs: number;
  longcat: SubagentStepResult;
  nvidia: SubagentStepResult;
  gemini?: SubagentStepResult;
  synthesis: {
    provider: 'longcat' | 'nvidia' | 'gemini' | 'merged';
    model: string;
    content: string;
    latencyMs: number;
  };
  delegatedActions?: string[];
  readinessChecks?: PriorityReadinessCheck[];
}

type OutputTab = 'synthesis' | 'longcat' | 'nvidia' | 'gemini' | 'split';

const PRIORITY_DELEGATIONS: Array<{
  taskType: PriorityTaskType;
  title: string;
  scope: string;
  summary: string;
  actionLabel: string;
}> = [
  {
    taskType: 'full_webapp_completion',
    title: 'Full Webapp Completion & QA Sprint',
    scope: 'LongCat + NIM + Gemini QA',
    summary: 'End-to-end webapp sign-off covering routes, Firestore rules, tri-model failover, webhooks, and ship-ready smoke tests.',
    actionLabel: 'Delegate QA Sprint',
  },
  {
    taskType: 'multi_country_campaign',
    title: 'Multi-Country Campaign Sprint',
    scope: 'ZW · MZ (PT) · ZA',
    summary: 'Co-author localized daily campaign strategy and auto-generate 6 country-isolated Jarvis Social drafts.',
    actionLabel: 'Delegate Campaign',
  },
  {
    taskType: 'inbox_triage_hardening',
    title: 'Inbox Escalation & Golden Rules Triage',
    scope: '24/7 Engagement',
    summary: 'Audit open & escalated WhatsApp, Dialora, Facebook, Instagram, and Email enquiries for compliant replies.',
    actionLabel: 'Delegate Triage',
  },
  {
    taskType: 'system_completion_audit',
    title: 'Cloud Run & Production Launch Audit',
    scope: 'Cloud Run · Scheduler',
    summary: 'Inspect live secrets, 5 signed webhooks, Firestore rules, and Cloud Scheduler readiness for jarvis.mcpyourschool.uk.',
    actionLabel: 'Delegate Launch Audit',
  },
  {
    taskType: 'installed_apps_sync',
    title: 'Installed Apps & Webhook Debugger Sync',
    scope: '6 Apps · 5 Webhooks',
    summary: 'Sync 1min.AI, ClassIn MCP & Agents, AnyChat, ViralDashboard, Dialora, and Manus AI v2 with real-time SSE debugging.',
    actionLabel: 'Delegate Apps Sync',
  },
  {
    taskType: 'browser_anychat_sprint',
    title: 'Jarvis Browser & AnyChat.one Sprint',
    scope: 'Browser · AnyChat · Forms',
    summary: 'Audit in-app Jarvis Browser logins (Manus.im & AnyChat.one), AI form autofill, signed /webhooks/anychat inbound routing, and outbound Golden Rule replies.',
    actionLabel: 'Delegate Browser & AnyChat',
  },
];

const BUILD_PRESETS: Array<{ label: string; prompt: string }> = [
  {
    label: 'Multi-Country Social Workflow',
    prompt:
      'Design a resilient 3x/day localized social posting and engagement workflow for Zimbabwe (ZW), Mozambique (MZ in Portuguese/MZN), and South Africa (ZA in ZAR) using ViralDashboard, AnyChat.one WhatsApp QR routing, and Dialora. Include Firestore document schemas, idempotency keys, and Golden Rule guardrails (never offer refunds or free shipping).',
  },
  {
    label: 'Manus Webhook + Engagement Queue',
    prompt:
      'Review our Manus AI v2 RSA-SHA256 webhook handler and propose an enhanced background engagement queue with retry backoff, dead-letter tracking in Firestore, and country-aware routing into AnyChat and Dialora.',
  },
  {
    label: 'Cloud Run & Scheduler Hardening',
    prompt:
      'Create a production deployment checklist and Cloud Scheduler job specification for OpenJarvismax007 on Cloud Run (min instances = 1, PORT=8080) behind Cloudflare proxy at jarvis.mcpyourschool.uk, covering webhook signature checks, secret rotation, and health monitoring.',
  },
  {
    label: 'Brand Campaign Generator Spec',
    prompt:
      'Architect a campaign generator grounded strictly in our 9 official brand knowledge bases (Living Culture Health, Purely Health Nutra, Dragon Fruit Africa, Wonderful Dragon Fruit, ProAgri SA CRM, BusinessOS Pro, Marketplace Hub, Pixel Perfect, Aether AI Music) with platform-specific copy constraints for X, Facebook, Instagram, Pinterest, LinkedIn, and Google Business Profile.',
  },
];

function formatMs(ms: number): string {
  if (!ms || ms <= 0) return '—';
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

function clampString(val: string | undefined, maxLen: number): string {
  return (val || '').slice(0, maxLen);
}

export function SubagentsPage() {
  const navigate = useNavigate();
  const { user, getIdToken } = useAuth();
  const [status, setStatus] = useState<SubagentsStatus | null>(null);
  const [runs, setRuns] = useState<SubagentBuildRun[]>([]);
  const [activeRun, setActiveRun] = useState<SubagentBuildRun | null>(null);
  const [outputTab, setOutputTab] = useState<OutputTab>('synthesis');

  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<'chained' | 'parallel'>('chained');
  const [priority, setPriority] = useState<PriorityLevel>('P0');
  const [longcatModel, setLongcatModel] = useState('LongCat-2.5');
  const [nvidiaModel, setNvidiaModel] = useState('nvidia/nemotron-3.5-super-vl-120b-a12b');
  const [geminiModel, setGeminiModel] = useState('gemini-4-hydrogen');
  const [includeBrandKnowledge, setIncludeBrandKnowledge] = useState(true);
  const [autoApplySocialDrafts, setAutoApplySocialDrafts] = useState(true);

  const [loadingStatus, setLoadingStatus] = useState(false);
  const [loadingReadiness, setLoadingReadiness] = useState(false);
  const [readinessChecks, setReadinessChecks] = useState<PriorityReadinessCheck[]>([]);
  const [running, setRunning] = useState(false);
  const [delegatingTask, setDelegatingTask] = useState<PriorityTaskType | null>(null);
  const [clearing, setClearing] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [firestoreSyncedCount, setFirestoreSyncedCount] = useState(0);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showReasoning, setShowReasoning] = useState<Record<string, boolean>>({});
  const [followUpChat, setFollowUpChat] = useState('');
  const composerRef = useRef<HTMLElement | null>(null);

  const READINESS_ROUTE_MAP: Record<string, string> = {
    'owner-gate': '/settings',
    'webhooks-crypto': '/webhooks',
    'installed-apps': '/apps',
    'knowledge-bases': '/knowledge-bases',
    'jarvis-social': '/jarvis-social',
    'channels-mail': '/proagrisa-mail',
    'social-oauth': '/social-auth',
    'browser-anychat': '/browser',
  };

  const handleReadinessCardClick = (checkId: string) => {
    if (checkId === 'tri-model-ai') {
      composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const target = READINESS_ROUTE_MAP[checkId];
    if (target) navigate(target);
  };

  const authedFetch = useCallback(
    async (url: string, init?: RequestInit) => {
      const headers = await buildOptionalAuthHeaders(
        getIdToken,
        init?.body ? { 'Content-Type': 'application/json' } : undefined,
      );
      if (init?.headers) {
        const extra = new Headers(init.headers);
        extra.forEach((v, k) => {
          headers[k] = v;
        });
      }
      return ownerFetch(url, { ...init, headers });
    },
    [getIdToken],
  );

  // Persist a run safely to Firestore (/users/{uid}/subagentRuns/{runId}) honoring blueprint limits
  const persistRunToFirestore = useCallback(
    async (run: SubagentBuildRun) => {
      if (!user) return;
      const safeRunId = clampString(run.id.replace(/[^a-zA-Z0-9_-]/g, ''), 80) || `sub-${Date.now()}`;
      const path = `users/${user.uid}/subagentRuns/${safeRunId}`;
      const payload = {
        uid: user.uid,
        runId: safeRunId,
        taskType: clampString(run.taskType || 'custom_delegate', 64),
        mode: run.mode === 'parallel' ? 'parallel' : 'chained',
        prompt: clampString(run.prompt, 8000) || 'Subagent build run',
        longcatModel: clampString(run.longcat.model, 120) || 'LongCat-2.5',
        longcatStatus: clampString(run.longcat.status, 32),
        longcatContent: clampString(run.longcat.content, 20000),
        nvidiaModel: clampString(run.nvidia.model, 120) || 'nvidia/nemotron-3.5-super-vl-120b-a12b',
        nvidiaStatus: clampString(run.nvidia.status, 32),
        nvidiaContent: clampString(run.nvidia.content, 20000),
        geminiModel: clampString(run.gemini?.model || 'gemini-4-hydrogen', 120),
        geminiStatus: clampString(run.gemini?.status || 'skipped', 32),
        geminiContent: clampString(run.gemini?.content || '', 20000),
        synthesisModel: clampString(run.synthesis.model, 160),
        synthesisContent: clampString(run.synthesis.content, 25000) || 'No synthesis output.',
        totalLatencyMs: Math.max(0, Math.min(600000, Math.round(run.totalLatencyMs || 0))),
        knowledgeMatchesCount: Math.max(0, Math.min(100, Math.round(run.knowledgeMatchesCount || 0))),
        delegatedActionsSummary: clampString((run.delegatedActions || []).join(' | '), 2000),
        createdAt: clampString(run.createdAt || new Date().toISOString(), 64),
      };

      try {
        await setDoc(doc(db, 'users', user.uid, 'subagentRuns', safeRunId), payload);
        setFirestoreSyncedCount((c) => c + 1);
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.WRITE, path);
        } catch {
          // non-blocking UI fallback
        }
      }
    },
    [user],
  );

  const loadStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const res = await ownerFetch('/api/subagents/status');
      if (res.ok) {
        const data = (await res.json()) as SubagentsStatus;
        setStatus(data);
        if (data.longcat?.defaultModel) {
          setLongcatModel((prev) => prev || data.longcat.defaultModel);
        }
        if (data.nvidia?.defaultModel) {
          setNvidiaModel((prev) => prev || data.nvidia.defaultModel);
        }
        if (data.gemini?.defaultModel) {
          setGeminiModel((prev) => prev || data.gemini.defaultModel);
        }
      }
    } catch {
      // ignore transient network errors
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  const loadReadiness = useCallback(async () => {
    setLoadingReadiness(true);
    try {
      const res = await ownerFetch('/api/subagents/readiness');
      if (res.ok) {
        const data = (await res.json()) as { checks?: PriorityReadinessCheck[] };
        if (Array.isArray(data.checks)) {
          setReadinessChecks(data.checks);
        }
      }
    } catch {
      // ignore transient errors
    } finally {
      setLoadingReadiness(false);
    }
  }, []);

  const loadRuns = useCallback(async () => {
    const mergedMap = new Map<string, SubagentBuildRun>();

    // 1. Hydrate durable runs from Firestore when Google user is linked
    if (user) {
      const fsPath = `users/${user.uid}/subagentRuns`;
      try {
        const snap = await getDocs(collection(db, 'users', user.uid, 'subagentRuns'));
        setFirestoreSyncedCount(snap.size);
        snap.forEach((d) => {
          const raw = d.data();
          const runId = String(raw.runId || d.id);
          const actionsRaw = typeof raw.delegatedActionsSummary === 'string' && raw.delegatedActionsSummary
            ? raw.delegatedActionsSummary.split(' | ').filter(Boolean)
            : undefined;
          mergedMap.set(runId, {
            id: runId,
            uid: String(raw.uid || user.uid),
            taskType: (raw.taskType as PriorityTaskType) || undefined,
            createdAt: String(raw.createdAt || new Date().toISOString()),
            mode: raw.mode === 'parallel' ? 'parallel' : 'chained',
            prompt: String(raw.prompt || ''),
            includeBrandKnowledge: true,
            knowledgeMatchesCount: Number(raw.knowledgeMatchesCount || 0),
            totalLatencyMs: Number(raw.totalLatencyMs || 0),
            longcat: {
              provider: 'longcat',
              providerLabel: 'LongCat AI',
              roleTitle: 'Architect & Builder',
              model: String(raw.longcatModel || 'LongCat-2.5'),
              status: (raw.longcatStatus as 'completed' | 'skipped' | 'error') || 'completed',
              content: String(raw.longcatContent || ''),
              latencyMs: 0,
            },
            nvidia: {
              provider: 'nvidia',
              providerLabel: 'NVIDIA NIM',
              roleTitle: 'Deep Reviewer & Engineer',
              model: String(raw.nvidiaModel || 'nvidia/nemotron-3.5-super-vl-120b-a12b'),
              status: (raw.nvidiaStatus as 'completed' | 'skipped' | 'error') || 'completed',
              content: String(raw.nvidiaContent || ''),
              latencyMs: 0,
            },
            gemini: {
              provider: 'gemini',
              providerLabel: 'Gemini',
              roleTitle: 'QA Verifier & Final Synthesizer',
              model: String(raw.geminiModel || 'gemini-4-hydrogen'),
              status: (raw.geminiStatus as 'completed' | 'skipped' | 'error') || (raw.geminiContent ? 'completed' : 'skipped'),
              content: String(raw.geminiContent || ''),
              latencyMs: 0,
            },
            synthesis: {
              provider: 'merged',
              model: String(raw.synthesisModel || `${raw.longcatModel || 'LongCat-2.5'} + ${raw.nvidiaModel || 'NVIDIA NIM'} + ${raw.geminiModel || 'gemini-4-hydrogen'}`),
              content: String(raw.synthesisContent || ''),
              latencyMs: 0,
            },
            delegatedActions: actionsRaw,
          });
        });
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.LIST, fsPath);
        } catch {
          // continue with server memory
        }
      }
    } else {
      setFirestoreSyncedCount(0);
    }

    // 2. Overlay fresh in-memory server runs (includes reasoning traces & exact step latencies)
    try {
      const res = await authedFetch('/api/subagents/runs?limit=25');
      if (res.ok) {
        const data = (await res.json()) as { runs?: SubagentBuildRun[] };
        for (const r of data.runs || []) {
          mergedMap.set(r.id, r);
        }
      }
    } catch {
      // ignore if offline
    }

    const sorted = Array.from(mergedMap.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
    setRuns(sorted.slice(0, 30));
    setActiveRun((prev) => prev || sorted[0] || null);
  }, [user, authedFetch]);

  useEffect(() => {
    void loadStatus();
    void loadReadiness();
  }, [loadStatus, loadReadiness]);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    } catch {
      // clipboard blocked
    }
  };

  const handleRunWithPrompt = async (customText: string) => {
    const trimmed = customText.trim();
    if (trimmed.length < 3) {
      setNotice({ type: 'err', text: 'Enter a build brief of at least 3 characters.' });
      return;
    }
    setNotice(null);
    setRunning(true);
    try {
      const res = await authedFetch('/api/subagents/run', {
        method: 'POST',
        body: JSON.stringify({
          prompt: trimmed,
          mode,
          longcatModel,
          nvidiaModel,
          geminiModel,
          includeBrandKnowledge,
        }),
      });
      const data = (await res.json()) as { run?: SubagentBuildRun; error?: string };
      if (!res.ok || !data.run) {
        throw new Error(data.error || `Subagent run failed (HTTP ${res.status})`);
      }
      setActiveRun(data.run);
      setOutputTab('synthesis');
      setRuns((prev) => [data.run!, ...prev.filter((r) => r.id !== data.run!.id)].slice(0, 30));
      await persistRunToFirestore(data.run);
      setNotice({ type: 'ok', text: 'Tri-model subagent build completed and persisted to Firestore.' });
      void loadStatus();
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to execute subagents' });
    } finally {
      setRunning(false);
    }
  };

  const handleRun = () => handleRunWithPrompt(prompt);

  const handleFollowUpRun = async () => {
    if (!activeRun || followUpChat.trim().length < 2) return;
    const instruction = followUpChat.trim();
    const combinedPrompt = [
      `Follow up directly on the previous subagent deliverable below.`,
      `Previous Request:\n${activeRun.prompt.slice(0, 1200)}`,
      `Previous Deliverable Excerpt:\n${activeRun.synthesis.content.slice(0, 2600)}`,
      `Owner Follow-Up Instruction:\n${instruction}`,
    ].join('\n\n');
    setPrompt(instruction);
    setFollowUpChat('');
    await handleRunWithPrompt(combinedPrompt);
  };

  const handleDelegatePriority = async (taskType: PriorityTaskType) => {
    if (taskType === 'custom_delegate' && prompt.trim().length < 3) {
      setNotice({ type: 'err', text: 'Enter a custom mission brief of at least 3 characters before delegating.' });
      return;
    }
    setNotice(null);
    setDelegatingTask(taskType);
    try {
      const res = await authedFetch('/api/subagents/delegate-priority', {
        method: 'POST',
        body: JSON.stringify({
          taskType,
          priority,
          customBrief: prompt.trim() || undefined,
          mode,
          longcatModel,
          nvidiaModel,
          geminiModel,
          autoApplySocialDrafts,
        }),
      });
      const data = (await res.json()) as {
        run?: SubagentBuildRun;
        delegatedActions?: string[];
        createdPostIds?: string[];
        readinessChecks?: PriorityReadinessCheck[];
        error?: string;
      };
      if (!res.ok || !data.run) {
        throw new Error(data.error || `Priority delegation failed (HTTP ${res.status})`);
      }
      if (Array.isArray(data.readinessChecks)) {
        setReadinessChecks(data.readinessChecks);
      } else if (Array.isArray(data.run.readinessChecks)) {
        setReadinessChecks(data.run.readinessChecks);
      }
      setActiveRun(data.run);
      setOutputTab('synthesis');
      setRuns((prev) => [data.run!, ...prev.filter((r) => r.id !== data.run!.id)].slice(0, 30));
      await persistRunToFirestore(data.run);
      const countText =
        data.createdPostIds && data.createdPostIds.length > 0
          ? ` Created ${data.createdPostIds.length} localized drafts in Jarvis Social.`
          : '';
      setNotice({
        type: 'ok',
        text: `[${priority}] Tri-model priority delegation completed and saved to Firestore.${countText}`,
      });
      void loadStatus();
      void loadReadiness();
    } catch (err: unknown) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Priority delegation failed',
      });
    } finally {
      setDelegatingTask(null);
    }
  };

  const handleSaveToWorkspaceNotes = async (run: SubagentBuildRun) => {
    if (!user) return;
    setSavingNote(true);
    setNotice(null);
    const noteId = `note-${run.id}`;
    const nowIso = new Date().toISOString();
    const path = `users/${user.uid}/workspaceNotes/${noteId}`;
    try {
      await setDoc(doc(db, 'users', user.uid, 'workspaceNotes', noteId), {
        uid: user.uid,
        title: clampString(`Subagent Build: ${run.prompt}`, 200),
        content: clampString(run.synthesis.content, 10000),
        category: 'Subagents',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      setNotice({ type: 'ok', text: 'Saved deliverable to Google Workspace / Firestore Notes.' });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, path);
      } catch (e: unknown) {
        setNotice({
          type: 'err',
          text: e instanceof Error ? e.message : 'Failed to save workspace note',
        });
      }
    } finally {
      setSavingNote(false);
    }
  };

  const handleDownloadMarkdown = (run: SubagentBuildRun) => {
    const geminiStep = run.gemini;
    const md = [
      `# OpenJarvismax007 Tri-Model Subagent Deliverable (${run.id})`,
      '',
      `- Created: ${run.createdAt}`,
      `- Mode: ${run.mode}${run.priority ? ` · Priority: ${run.priority}` : ''}`,
      `- Models: ${run.longcat.model} + ${run.nvidia.model}${geminiStep?.model ? ` + ${geminiStep.model}` : ''}`,
      `- Total Latency: ${formatMs(run.totalLatencyMs)}`,
      '',
      '## Brief',
      '',
      run.prompt,
      '',
      '## Final Synthesized Deliverable',
      '',
      run.synthesis.content,
      '',
      `## Subagent 1: LongCat AI (${run.longcat.model})`,
      '',
      run.longcat.content || run.longcat.error || '_No output_',
      '',
      `## Subagent 2: NVIDIA NIM (${run.nvidia.model})`,
      '',
      run.nvidia.content || run.nvidia.error || '_No output_',
      '',
      `## Subagent 3: Gemini (${geminiStep?.model || 'gemini-4-hydrogen'})`,
      '',
      geminiStep?.content || geminiStep?.error || '_Not run_',
    ].join('\n');

    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `openjarvis-subagent-${run.id}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleClearHistory = async () => {
    setClearing(true);
    setNotice(null);
    try {
      await authedFetch('/api/subagents/runs', { method: 'DELETE' });
      if (user) {
        const snap = await getDocs(collection(db, 'users', user.uid, 'subagentRuns'));
        await Promise.all(
          snap.docs.map((d) => deleteDoc(doc(db, 'users', user.uid, 'subagentRuns', d.id))),
        );
        setFirestoreSyncedCount(0);
      }
      setRuns([]);
      setActiveRun(null);
      setNotice({ type: 'ok', text: 'Cleared subagent run history from server and Firestore.' });
      void loadStatus();
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to clear runs' });
    } finally {
      setClearing(false);
    }
  };

  const isBusy = running || delegatingTask !== null;

  const renderStepPanel = (step: SubagentStepResult, keyPrefix: string) => {
    const reasoningOpen = !!showReasoning[keyPrefix];
    return (
      <div
        className="rounded-lg p-5 flex flex-col gap-4"
        style={{
          background: 'var(--color-bg-secondary)',
          border: '1px solid var(--color-border)',
        }}
      >
        <div
          className="flex flex-wrap items-center justify-between gap-3 pb-3"
          style={{ borderBottom: '1px solid var(--color-border)' }}
        >
          <div>
            <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
              {step.providerLabel} — {step.roleTitle}
            </h3>
            <div
              className="flex flex-wrap items-center gap-2 text-xs mt-1 tabular-nums"
              style={{ color: 'var(--color-text-secondary)' }}
            >
              <span className="font-mono">{step.model}</span>
              <span aria-hidden="true">·</span>
              <span
                style={{
                  color:
                    step.status === 'completed'
                      ? '#16a34a'
                      : step.status === 'error'
                        ? '#dc2626'
                        : 'var(--color-text-tertiary)',
                }}
              >
                {step.status === 'completed'
                  ? 'Completed'
                  : step.status === 'error'
                    ? 'Error'
                    : 'Skipped'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{formatMs(step.latencyMs)}</span>
              {step.usage && step.usage.totalTokens > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{step.usage.totalTokens.toLocaleString()} tokens</span>
                </>
              )}
            </div>
          </div>

          {step.content && (
            <button
              type="button"
              onClick={() => void handleCopy(keyPrefix, step.content)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0"
              style={{
                background: 'var(--color-bg-tertiary)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
              }}
            >
              {copiedId === keyPrefix ? <Check size={13} /> : <Copy size={13} />}
              {copiedId === keyPrefix ? 'Copied' : 'Copy'}
            </button>
          )}
        </div>

        {step.error && (
          <div
            className="rounded-md px-3.5 py-2.5 text-xs flex items-start gap-2"
            style={{
              background: 'rgba(220, 38, 38, 0.08)',
              border: '1px solid rgba(220, 38, 38, 0.25)',
              color: '#dc2626',
            }}
          >
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
            <span>{step.error}</span>
          </div>
        )}

        {step.reasoning && (
          <div>
            <button
              type="button"
              onClick={() =>
                setShowReasoning((prev) => ({ ...prev, [keyPrefix]: !prev[keyPrefix] }))
              }
              className="inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer"
              style={{ color: 'var(--color-text-secondary)' }}
            >
              {reasoningOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              {reasoningOpen ? 'Hide reasoning trace' : 'Show reasoning trace'}
            </button>
            {reasoningOpen && (
              <pre
                className="mt-2 p-3 rounded-md text-xs font-mono whitespace-pre-wrap overflow-x-auto max-h-64 overflow-y-auto"
                style={{
                  background: 'var(--color-bg)',
                  color: 'var(--color-text-secondary)',
                  border: '1px solid var(--color-border)',
                }}
              >
                {step.reasoning}
              </pre>
            )}
          </div>
        )}

        {step.content ? (
          <pre
            className="text-sm whitespace-pre-wrap break-words font-sans leading-relaxed m-0"
            style={{ color: 'var(--color-text)' }}
          >
            {step.content}
          </pre>
        ) : (
          !step.error && (
            <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
              No output produced by this subagent.
            </p>
          )
        )}
      </div>
    );
  };

  return (
    <div
      className="h-full overflow-y-auto"
      style={{ background: 'var(--color-bg)', color: 'var(--color-text)' }}
    >
      <div className="max-w-6xl mx-auto px-6 py-8 flex flex-col gap-6">
        {/* Header */}
        <header
          className="flex flex-wrap items-center justify-between gap-4 pb-5"
          style={{ borderBottom: '1px solid var(--color-border)' }}
        >
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight" style={{ color: 'var(--color-text)' }}>
              Tri-Model Subagents Studio
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-xs mt-1.5 tabular-nums" style={{ color: 'var(--color-text-secondary)' }}>
              <span>LongCat AI + NVIDIA NIM + Gemini orchestration &amp; priority delegation</span>
              {user && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <Database size={12} />
                    {firestoreSyncedCount} runs synced in Firestore
                  </span>
                </>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/ruflo')}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0"
              style={{
                background: 'var(--color-accent)',
                color: '#ffffff',
              }}
            >
              <Network size={14} />
              Ruflo Swarm &amp; Cognee
            </button>
            <button
              type="button"
              onClick={() => {
                void loadStatus();
                void loadReadiness();
                void loadRuns();
              }}
              disabled={loadingStatus}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0"
              style={{
                background: 'var(--color-bg-secondary)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
              }}
            >
              <RefreshCw size={14} className={loadingStatus ? 'animate-spin' : ''} />
              Refresh
            </button>
          </div>
        </header>

        {/* Server-side tri-model provider readiness strip */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div
            className="rounded-lg p-4 flex flex-col gap-3"
            style={{
              background: 'var(--color-bg-secondary)',
              border: '1px solid var(--color-border)',
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                  Subagent 1 · LongCat AI
                </h2>
                <div className="flex flex-wrap items-center gap-1.5 text-xs mt-1 tabular-nums" style={{ color: 'var(--color-text-secondary)' }}>
                  <span
                    className="font-medium"
                    style={{ color: status?.longcat.configured ? '#16a34a' : '#d97706' }}
                  >
                    {status?.longcat.configured ? 'Ready' : 'Not configured'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Architect &amp; Builder</span>
                </div>
              </div>
              <Cpu size={16} className="shrink-0 mt-0.5" style={{ color: 'var(--color-text-secondary)' }} />
            </div>

            <label className="flex flex-col gap-1.5 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
              <span>LongCat model</span>
              <select
                value={longcatModel}
                onChange={(e) => setLongcatModel(e.target.value)}
                className="w-full rounded-md px-3 py-2 text-xs outline-none"
                style={{
                  background: 'var(--color-bg)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                }}
              >
                {(status?.longcat.models || [
                  { id: 'LongCat-2.5', label: 'LongCat 2.5', role: 'Architect & Code Builder', contextWindow: '1M' },
                  { id: 'LongCat-2.0', label: 'LongCat 2.0', role: 'Fast Builder & Planner', contextWindow: '256K' },
                ]).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} ({m.contextWindow}) — {m.role}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div
            className="rounded-lg p-4 flex flex-col gap-3"
            style={{
              background: 'var(--color-bg-secondary)',
              border: '1px solid var(--color-border)',
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                  Subagent 2 · NVIDIA NIM
                </h2>
                <div className="flex flex-wrap items-center gap-1.5 text-xs mt-1 tabular-nums" style={{ color: 'var(--color-text-secondary)' }}>
                  <span
                    className="font-medium"
                    style={{ color: status?.nvidia.configured ? '#16a34a' : '#d97706' }}
                  >
                    {status?.nvidia.configured ? 'Ready' : 'Not configured'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Reviewer &amp; Security</span>
                </div>
              </div>
              <Cpu size={16} className="shrink-0 mt-0.5" style={{ color: 'var(--color-text-secondary)' }} />
            </div>

            <label className="flex flex-col gap-1.5 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
              <span>NVIDIA NIM model</span>
              <select
                value={nvidiaModel}
                onChange={(e) => setNvidiaModel(e.target.value)}
                className="w-full rounded-md px-3 py-2 text-xs outline-none"
                style={{
                  background: 'var(--color-bg)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                }}
              >
                {(status?.nvidia.models || [
                  { id: 'nvidia/nemotron-3.5-super-vl-120b-a12b', label: 'Nemotron 3.5 Super 120B', role: 'Fast Clean Reviewer & Security Engineer', contextWindow: '128K' },
                  { id: 'nvidia/nemotron-3.5-lightning-30b-a3b', label: 'Nemotron 3.5 Lightning 30B', role: 'Fast Reasoning Reviewer & Auditor', contextWindow: '128K' },
                ]).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} ({m.contextWindow}) — {m.role}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div
            className="rounded-lg p-4 flex flex-col gap-3"
            style={{
              background: 'var(--color-bg-secondary)',
              border: '1px solid var(--color-border)',
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                  Subagent 3 · Gemini
                </h2>
                <div className="flex flex-wrap items-center gap-1.5 text-xs mt-1 tabular-nums" style={{ color: 'var(--color-text-secondary)' }}>
                  <span
                    className="font-medium"
                    style={{ color: status?.gemini?.configured ? '#16a34a' : '#d97706' }}
                  >
                    {status?.gemini?.configured ? 'Ready' : 'Not configured'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>QA &amp; Synthesizer</span>
                </div>
              </div>
              <Cpu size={16} className="shrink-0 mt-0.5" style={{ color: 'var(--color-text-secondary)' }} />
            </div>

            <label className="flex flex-col gap-1.5 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
              <span>Gemini model</span>
              <select
                value={geminiModel}
                onChange={(e) => setGeminiModel(e.target.value)}
                className="w-full rounded-md px-3 py-2 text-xs outline-none"
                style={{
                  background: 'var(--color-bg)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                }}
              >
                {(status?.gemini?.models || [
                  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', role: 'QA Verifier & Final Synthesizer', contextWindow: '1M' },
                  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite', role: 'Fast Compliance & Policy Auditor', contextWindow: '1M' },
                ]).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} ({m.contextWindow}) — {m.role}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>

        {/* Ready under owner session */}

        {/* Enhanced Priority Delegation Workflows */}
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                Priority Delegation Workflows
              </h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                Dispatch prioritized operations to LongCat, NVIDIA NIM, and Gemini with live Jarvis Social actions and monitor logging.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label
                className="inline-flex items-center gap-1.5 text-xs cursor-pointer select-none"
                style={{ color: 'var(--color-text-secondary)' }}
              >
                <input
                  type="checkbox"
                  checked={autoApplySocialDrafts}
                  onChange={(e) => setAutoApplySocialDrafts(e.target.checked)}
                  className="rounded"
                />
                <span>Auto-create ZW/MZ/ZA drafts</span>
              </label>

              <div
                className="inline-flex items-center p-1 rounded-lg gap-1"
                style={{
                  background: 'var(--color-bg-secondary)',
                  border: '1px solid var(--color-border)',
                }}
                role="group"
                aria-label="Priority tier"
              >
                {(
                  [
                    { id: 'P0', label: 'P0 Critical' },
                    { id: 'P1', label: 'P1 High' },
                    { id: 'P2', label: 'P2 Standard' },
                  ] as const
                ).map((tier) => (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => setPriority(tier.id)}
                    className="px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0"
                    style={{
                      background: priority === tier.id ? 'var(--color-accent)' : 'transparent',
                      color: priority === tier.id ? '#ffffff' : 'var(--color-text-secondary)',
                    }}
                  >
                    {tier.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {PRIORITY_DELEGATIONS.map((item) => {
              const isThisRunning = delegatingTask === item.taskType;
              return (
                <div
                  key={item.taskType}
                  className="rounded-lg p-4 flex flex-col justify-between gap-4"
                  style={{
                    background: 'var(--color-bg-secondary)',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                        {item.title}
                      </h3>
                      <span
                        className="text-[11px] font-mono shrink-0"
                        style={{ color: 'var(--color-text-tertiary)' }}
                      >
                        {priority} · {item.scope}
                      </span>
                    </div>
                    <p className="text-xs mt-1.5 leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
                      {item.summary}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDelegatePriority(item.taskType)}
                    disabled={isBusy || status?.ready === false}
                    className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium cursor-pointer transition-opacity disabled:opacity-50 whitespace-nowrap shrink-0"
                    style={{
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                      border: '1px solid var(--color-border)',
                    }}
                  >
                    {isThisRunning ? <Loader2 size={13} className="animate-spin" /> : <Zap size={13} />}
                    {isThisRunning ? `Running ${priority} Tri-Model Pipeline...` : `${item.actionLabel} (${priority})`}
                  </button>
                </div>
              );
            })}
          </div>

          {readinessChecks.length > 0 && (
            <div
              className="rounded-lg p-4 flex flex-col gap-3"
              style={{
                background: 'var(--color-bg-secondary)',
                border: '1px solid var(--color-border)',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--color-text)' }}>
                    Live System Readiness Matrix ({readinessChecks.filter((c) => c.status === 'ready').length}/{readinessChecks.length} Ready)
                  </h3>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                    Priority Proceed injects this real-time telemetry sweep into every P0/P1/P2 tri-model dispatch.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadReadiness()}
                  disabled={loadingReadiness}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
                  style={{
                    background: 'var(--color-bg)',
                    color: 'var(--color-text)',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  <RefreshCw size={12} className={loadingReadiness ? 'animate-spin' : ''} />
                  Refresh Sweep
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {readinessChecks.map((check) => {
                  const statusColor =
                    check.status === 'ready'
                      ? '#16a34a'
                      : check.status === 'attention'
                        ? '#d97706'
                        : '#dc2626';
                  const statusLabel =
                    check.status === 'ready'
                      ? 'Ready'
                      : check.status === 'attention'
                        ? 'Attention'
                        : 'Missing';
                  return (
                    <button
                      key={check.id}
                      type="button"
                      onClick={() => handleReadinessCardClick(check.id)}
                      className="rounded-md p-3 flex flex-col gap-1 text-left cursor-pointer transition-colors hover:opacity-90"
                      style={{
                        background: 'var(--color-bg)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2 w-full">
                        <span className="text-[11px] font-medium truncate" style={{ color: 'var(--color-text-tertiary)' }}>
                          {check.area}
                        </span>
                        <span className="text-[11px] font-semibold tabular-nums shrink-0 inline-flex items-center gap-1" style={{ color: statusColor }}>
                          {statusLabel}
                          <ArrowUpRight size={11} />
                        </span>
                      </div>
                      <div className="text-xs font-semibold truncate w-full" style={{ color: 'var(--color-text)' }}>
                        {check.label}
                      </div>
                      <div className="text-[11px] leading-snug tabular-nums" style={{ color: 'var(--color-text-secondary)' }}>
                        {check.detail}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Custom Build Brief Composer */}
        <section
          ref={composerRef}
          className="rounded-lg p-5 flex flex-col gap-4"
          style={{
            background: 'var(--color-bg-secondary)',
            border: '1px solid var(--color-border)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                Custom Build Brief &amp; Pipeline Mode
              </h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                {mode === 'chained'
                  ? 'Stage 1: LongCat builds. Stage 2: NVIDIA NIM audits security & edge cases. Stage 3: Gemini verifies QA & synthesizes.'
                  : 'LongCat, NVIDIA NIM, and Gemini solve concurrently, then Gemini merges the strongest patterns into one deliverable.'}
              </p>
            </div>

            <div
              className="inline-flex items-center p-1 rounded-lg gap-1"
              style={{
                background: 'var(--color-bg)',
                border: '1px solid var(--color-border)',
              }}
            >
              <button
                type="button"
                onClick={() => setMode('chained')}
                className="px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0"
                style={{
                  background: mode === 'chained' ? 'var(--color-accent)' : 'transparent',
                  color: mode === 'chained' ? '#ffffff' : 'var(--color-text-secondary)',
                }}
              >
                Chained 3-Stage
              </button>
              <button
                type="button"
                onClick={() => setMode('parallel')}
                className="px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0"
                style={{
                  background: mode === 'parallel' ? 'var(--color-accent)' : 'transparent',
                  color: mode === 'parallel' ? '#ffffff' : 'var(--color-text-secondary)',
                }}
              >
                Parallel Swarm
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
              Presets:
            </span>
            {BUILD_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => setPrompt(preset.prompt)}
                className="px-2.5 py-1 rounded-md text-xs cursor-pointer transition-colors whitespace-nowrap shrink-0"
                style={{
                  background: 'var(--color-bg)',
                  color: 'var(--color-text-secondary)',
                  border: '1px solid var(--color-border)',
                }}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={4}
            placeholder="Describe the feature, API endpoint, Firestore schema, or multi-country campaign workflow you want LongCat, NVIDIA NIM, and Gemini to build and verify together..."
            className="w-full rounded-lg p-3.5 text-sm outline-none resize-y leading-relaxed"
            style={{
              background: 'var(--color-bg)',
              color: 'var(--color-text)',
              border: '1px solid var(--color-border)',
            }}
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label
              className="inline-flex items-center gap-2 text-xs cursor-pointer select-none"
              style={{ color: 'var(--color-text-secondary)' }}
            >
              <input
                type="checkbox"
                checked={includeBrandKnowledge}
                onChange={(e) => setIncludeBrandKnowledge(e.target.checked)}
                className="rounded"
              />
              <BookOpen size={14} />
              <span>Ground subagents in the 9 official brand knowledge bases</span>
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleDelegatePriority('custom_delegate')}
                disabled={isBusy || status?.ready === false || prompt.trim().length < 3}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium cursor-pointer transition-opacity disabled:opacity-50 whitespace-nowrap shrink-0"
                style={{
                  background: 'var(--color-bg)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                }}
              >
                {delegatingTask === 'custom_delegate' ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Zap size={14} />
                )}
                {delegatingTask === 'custom_delegate'
                  ? `Delegating (${priority})...`
                  : `Delegate Priority (${priority})`}
              </button>

              <button
                type="button"
                onClick={() => void handleRun()}
                disabled={isBusy || status?.ready === false}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold cursor-pointer transition-opacity disabled:opacity-50 whitespace-nowrap shrink-0"
                style={{
                  background: 'var(--color-accent)',
                  color: '#ffffff',
                }}
              >
                {running ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
                {running ? 'Running Tri-Model Pipeline...' : 'Run Tri-Model Subagents'}
              </button>
            </div>
          </div>

          {notice && (
            <div
              className="rounded-md px-3.5 py-2.5 text-xs flex items-start gap-2"
              style={{
                background:
                  notice.type === 'ok' ? 'rgba(22, 163, 74, 0.08)' : 'rgba(220, 38, 38, 0.08)',
                border:
                  notice.type === 'ok'
                    ? '1px solid rgba(22, 163, 74, 0.25)'
                    : '1px solid rgba(220, 38, 38, 0.25)',
                color: notice.type === 'ok' ? '#16a34a' : '#dc2626',
              }}
            >
              {notice.type === 'ok' ? (
                <CheckCircle2 size={14} className="shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              )}
              <span>{notice.text}</span>
            </div>
          )}
        </section>

        {/* Active run output workspace */}
        {activeRun ? (
          <section className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold" style={{ color: 'var(--color-text)' }}>
                  Subagent Deliverable
                </h2>
                <div
                  className="flex flex-wrap items-center gap-2 text-xs mt-1 tabular-nums"
                  style={{ color: 'var(--color-text-secondary)' }}
                >
                  <span>{activeRun.mode === 'chained' ? 'Chained pipeline' : 'Parallel swarm'}</span>
                  <span aria-hidden="true">·</span>
                  <span>Total {formatMs(activeRun.totalLatencyMs)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeRun.knowledgeMatchesCount} brand KB matches</span>
                  <span aria-hidden="true">·</span>
                  <span>{new Date(activeRun.createdAt).toLocaleTimeString()}</span>
                </div>
              </div>

              <div
                className="inline-flex items-center p-1 rounded-lg gap-1"
                style={{
                  background: 'var(--color-bg-secondary)',
                  border: '1px solid var(--color-border)',
                }}
              >
                {(
                  [
                    { id: 'synthesis', label: 'Synthesized' },
                    { id: 'longcat', label: 'LongCat' },
                    { id: 'nvidia', label: 'NVIDIA NIM' },
                    { id: 'gemini', label: 'Gemini' },
                    { id: 'split', label: 'All 3 Side-by-Side' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setOutputTab(t.id)}
                    className="px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0"
                    style={{
                      background: outputTab === t.id ? 'var(--color-accent)' : 'transparent',
                      color: outputTab === t.id ? '#ffffff' : 'var(--color-text-secondary)',
                    }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {((activeRun.delegatedActions && activeRun.delegatedActions.length > 0) ||
              (activeRun.readinessChecks && activeRun.readinessChecks.length > 0)) && (
              <div
                className="rounded-lg p-4 flex flex-col gap-3"
                style={{
                  background: 'var(--color-bg-secondary)',
                  border: '1px solid var(--color-border)',
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-col gap-1">
                    <span className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                      Delegated Actions &amp; Audit Checks
                    </span>
                    {(activeRun.delegatedActions || []).map((act, idx) => (
                      <span
                        key={idx}
                        className="text-xs"
                        style={{ color: 'var(--color-text-secondary)' }}
                      >
                        {act}
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/jarvis-social')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
                    style={{
                      background: 'var(--color-bg)',
                      color: 'var(--color-text)',
                      border: '1px solid var(--color-border)',
                    }}
                  >
                    Open Jarvis Social
                    <ArrowUpRight size={13} />
                  </button>
                </div>

                {activeRun.readinessChecks && activeRun.readinessChecks.length > 0 && (
                  <div
                    className="pt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2"
                    style={{ borderTop: '1px solid var(--color-border)' }}
                  >
                    {activeRun.readinessChecks.map((check) => (
                      <div
                        key={check.id}
                        className="rounded px-2.5 py-2 text-[11px] tabular-nums"
                        style={{
                          background: 'var(--color-bg)',
                          border: '1px solid var(--color-border)',
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium truncate" style={{ color: 'var(--color-text)' }}>
                            {check.label}
                          </span>
                          <span
                            className="font-semibold shrink-0"
                            style={{
                              color:
                                check.status === 'ready'
                                  ? '#16a34a'
                                  : check.status === 'attention'
                                    ? '#d97706'
                                    : '#dc2626',
                            }}
                          >
                            {check.status === 'ready'
                              ? 'Ready'
                              : check.status === 'attention'
                                ? 'Attention'
                                : 'Missing'}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate" style={{ color: 'var(--color-text-secondary)' }}>
                          {check.detail}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {outputTab === 'synthesis' && (
              <div
                className="rounded-lg p-5 flex flex-col gap-4"
                style={{
                  background: 'var(--color-bg-secondary)',
                  border: '1px solid var(--color-border)',
                }}
              >
                <div
                  className="flex flex-wrap items-center justify-between gap-3 pb-3"
                  style={{ borderBottom: '1px solid var(--color-border)' }}
                >
                  <div>
                    <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                      Final Synthesized Deliverable
                    </h3>
                    <div
                      className="flex flex-wrap items-center gap-2 text-xs mt-1 tabular-nums"
                      style={{ color: 'var(--color-text-secondary)' }}
                    >
                      <span className="font-mono">{activeRun.synthesis.model}</span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1" style={{ color: '#16a34a' }}>
                        <CheckCircle2 size={12} /> Ready
                      </span>
                      {activeRun.synthesis.latencyMs > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Merge {formatMs(activeRun.synthesis.latencyMs)}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSaveToWorkspaceNotes(activeRun)}
                      disabled={savingNote || !user}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                      style={{
                        background: 'var(--color-bg)',
                        color: 'var(--color-text)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      {savingNote ? <Loader2 size={13} className="animate-spin" /> : <BookmarkPlus size={13} />}
                      Save to Notes
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadMarkdown(activeRun)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0"
                      style={{
                        background: 'var(--color-bg)',
                        color: 'var(--color-text)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      <Download size={13} />
                      Export .md
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopy('synthesis', activeRun.synthesis.content)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0"
                      style={{
                        background: 'var(--color-bg-tertiary)',
                        color: 'var(--color-text)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      {copiedId === 'synthesis' ? <Check size={13} /> : <Copy size={13} />}
                      {copiedId === 'synthesis' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>

                <pre
                  className="text-sm whitespace-pre-wrap break-words font-sans leading-relaxed m-0"
                  style={{ color: 'var(--color-text)' }}
                >
                  {activeRun.synthesis.content}
                </pre>
              </div>
            )}

            {outputTab === 'longcat' && renderStepPanel(activeRun.longcat, `${activeRun.id}-lc`)}
            {outputTab === 'nvidia' && renderStepPanel(activeRun.nvidia, `${activeRun.id}-nv`)}
            {outputTab === 'gemini' &&
              renderStepPanel(
                activeRun.gemini || {
                  provider: 'gemini',
                  providerLabel: 'Gemini',
                  roleTitle: 'QA Verifier & Final Synthesizer',
                  model: 'gemini-4-hydrogen',
                  status: 'skipped',
                  content: '',
                  latencyMs: 0,
                },
                `${activeRun.id}-gm`,
              )}
            {outputTab === 'split' && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
                {renderStepPanel(activeRun.longcat, `${activeRun.id}-split-lc`)}
                {renderStepPanel(activeRun.nvidia, `${activeRun.id}-split-nv`)}
                {renderStepPanel(
                  activeRun.gemini || {
                    provider: 'gemini',
                    providerLabel: 'Gemini',
                    roleTitle: 'QA Verifier & Final Synthesizer',
                    model: 'gemini-4-hydrogen',
                    status: 'skipped',
                    content: '',
                    latencyMs: 0,
                  },
                  `${activeRun.id}-split-gm`,
                )}
              </div>
            )}

            {/* Conversational Follow-up on Active Deliverable */}
            <div
              className="rounded-lg p-4 space-y-2.5"
              style={{
                background: 'var(--color-bg-secondary)',
                border: '1px solid var(--color-border)',
              }}
            >
              <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                <MessageSquare size={14} style={{ color: 'var(--color-accent)' }} />
                <span>Chat Follow-Up on This Deliverable</span>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={followUpChat}
                  onChange={(e) => setFollowUpChat(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleFollowUpRun();
                    }
                  }}
                  placeholder="Tell the AI subagents what to refine, convert into code, fill in a form, or do next..."
                  className="flex-1 px-3 py-2 rounded-md text-xs outline-none"
                  style={{
                    background: 'var(--color-bg)',
                    color: 'var(--color-text)',
                    border: '1px solid var(--color-border)',
                  }}
                />
                <button
                  type="button"
                  disabled={isBusy || followUpChat.trim().length < 2}
                  onClick={() => void handleFollowUpRun()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                  style={{
                    background: 'var(--color-accent)',
                    color: '#ffffff',
                  }}
                >
                  {running ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                  Send Follow-Up
                </button>
              </div>
            </div>
          </section>
        ) : (
          <section
            className="rounded-lg p-8 text-center"
            style={{
              background: 'var(--color-bg-secondary)',
              border: '1px solid var(--color-border)',
            }}
          >
            <p className="text-sm font-medium" style={{ color: 'var(--color-text)' }}>
              No subagent build run selected yet
            </p>
            <p className="text-xs mt-1 max-w-lg mx-auto" style={{ color: 'var(--color-text-secondary)' }}>
              Launch one of the Priority Delegation workflows above or enter a custom build brief to run LongCat AI, NVIDIA NIM, and Gemini together.
            </p>
          </section>
        )}

        {/* Recent runs history */}
        {runs.length > 0 && (
          <section
            className="rounded-lg p-5 flex flex-col gap-3"
            style={{
              background: 'var(--color-bg-secondary)',
              border: '1px solid var(--color-border)',
            }}
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                Saved Subagent Runs ({runs.length})
              </h2>
              <button
                type="button"
                onClick={() => void handleClearHistory()}
                disabled={clearing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs cursor-pointer transition-colors whitespace-nowrap shrink-0"
                style={{
                  background: 'var(--color-bg)',
                  color: 'var(--color-text-secondary)',
                  border: '1px solid var(--color-border)',
                }}
              >
                <Trash2 size={13} />
                Clear history
              </button>
            </div>

            <div className="divide-y" style={{ borderColor: 'var(--color-border)' }}>
              {runs.map((run) => {
                const selected = activeRun?.id === run.id;
                return (
                  <button
                    key={run.id}
                    type="button"
                    onClick={() => setActiveRun(run)}
                    className="w-full text-left py-3 px-2 flex flex-wrap items-center justify-between gap-3 cursor-pointer transition-colors"
                    style={{
                      background: selected ? 'var(--color-bg-tertiary)' : 'transparent',
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium truncate" style={{ color: 'var(--color-text)' }}>
                        {run.prompt}
                      </p>
                      <div
                        className="flex flex-wrap items-center gap-2 text-[11px] mt-0.5 tabular-nums"
                        style={{ color: 'var(--color-text-secondary)' }}
                      >
                        <span>{run.mode === 'chained' ? 'Chained' : 'Parallel'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{run.longcat.model}</span>
                        <span aria-hidden="true">+</span>
                        <span className="font-mono">{run.nvidia.model}</span>
                        {run.gemini?.model && (
                          <>
                            <span aria-hidden="true">+</span>
                            <span className="font-mono">{run.gemini.model}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <div
                      className="flex items-center gap-1.5 text-[11px] tabular-nums shrink-0"
                      style={{ color: 'var(--color-text-tertiary)' }}
                    >
                      <Clock size={12} />
                      <span>{formatMs(run.totalLatencyMs)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
