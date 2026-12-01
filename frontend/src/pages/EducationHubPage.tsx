import { useEffect, useState, useCallback } from 'react';
import {
  GraduationCap,
  Video,
  Cpu,
  Bot,
  CalendarPlus,
  BookOpen,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  Monitor,
  ExternalLink,
  Play,
  Loader2,
  Send,
  Webhook,
  Users,
  Link2,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { ownerFetch } from '../lib/ownerSession';
import { buildOptionalAuthHeaders } from '../lib/authHeaders';
import { toBrowserProxySrc } from '../lib/proxyUrl';
import { VideoCallStudio } from '../components/VideoCallStudio';

interface ClassInTool {
  name: string;
  description: string;
  inputSchema: {
    type: string;
    properties: Record<string, { type: string; description: string }>;
    required?: string[];
  };
}

interface EduAgent {
  id: string;
  name: string;
  role: string;
  description: string;
  capabilities: string[];
  recommendedTools?: string[];
  samplePrompt?: string;
}

interface ClassInStatusPayload {
  classin: {
    configured: boolean;
    apiConfigured: boolean;
    loginConfigured: boolean;
    webhookSecretConfigured?: boolean;
    domain: string;
    appUrl?: string;
    mcpEndpoint: string;
    webhookReceiverPath?: string;
    envVars: string[];
  };
  voov: {
    configured: boolean;
    apiConfigured: boolean;
    loginConfigured: boolean;
    host: string;
    envVars: string[];
  };
  mcpTools: ClassInTool[];
  educationalAgents: EduAgent[];
}

interface LessonPlanResult {
  topic: string;
  gradeLevel: string;
  durationMinutes: number;
  structure: Array<{ phase: string; minutes: number; activity: string }>;
}

interface ClassInAgentRunOutput {
  agent: { id: string; name: string; role: string; recommendedTools: string[] };
  run: {
    totalLatencyMs: number;
    synthesis: { model: string; content: string };
  };
}

interface ReaderPreview {
  title: string;
  description: string;
  finalUrl: string;
  frameRestrictionReason: string | null;
  headings: string[];
  paragraphs: string[];
}

type ActiveTab = 'live' | 'app' | 'agents' | 'mcp' | 'voov';

export function EducationHubPage() {
  const { getIdToken } = useAuth();
  const [status, setStatus] = useState<ClassInStatusPayload | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('live');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [diagBusy, setDiagBusy] = useState(false);
  const [diagResult, setDiagResult] = useState<string | null>(null);

  // Embedded ClassIn App & Reader Mode
  const [portalMode, setPortalMode] = useState<'proxy' | 'embed' | 'reader'>('proxy');
  const [portalReloadKey, setPortalReloadKey] = useState(0);
  const [portalProxyTicket, setPortalProxyTicket] = useState<string | null>(null);
  const [portalReader, setPortalReader] = useState<ReaderPreview | null>(null);
  const [portalLoading, setPortalLoading] = useState(false);

  // Interactive ClassIn AI Agents
  const [selectedAgentId, setSelectedAgentId] = useState('classin-curriculum-architect');
  const [agentPrompt, setAgentPrompt] = useState(
    'Design a 60-minute Grade 11 Physical Sciences ClassIn lesson on Newton Laws with interactive blackboard diagrams and breakout lab tasks.',
  );
  const [agentGrade, setAgentGrade] = useState('Grade 11 CAPS / IEB');
  const [agentCourseId, setAgentCourseId] = useState('');
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentOutput, setAgentOutput] = useState<ClassInAgentRunOutput | null>(null);

  // Structured Lesson Plan MCP tool
  const [topic, setTopic] = useState('Agri-Business Financial Planning & ZAR Budgeting');
  const [gradeLevel, setGradeLevel] = useState('Grade 11 / Adult Training');
  const [duration, setDuration] = useState(60);
  const [lessonPlan, setLessonPlan] = useState<LessonPlanResult | null>(null);
  const [busyPlan, setBusyPlan] = useState(false);

  // ClassIn MCP Quick Forms
  const [courseName, setCourseName] = useState('');
  const [courseId, setCourseId] = useState('');
  const [className, setClassName] = useState('');
  const [teacherUid, setTeacherUid] = useState('');
  const [studentPhone, setStudentPhone] = useState('');
  const [studentName, setStudentName] = useState('');
  const [studentUid, setStudentUid] = useState('');
  const [launchUid, setLaunchUid] = useState('');
  const [launchCourseId, setLaunchCourseId] = useState('');
  const [launchClassId, setLaunchClassId] = useState('');
  const [mcpResult, setMcpResult] = useState<string | null>(null);
  const [busyMcp, setBusyMcp] = useState(false);

  // Raw JSON-RPC 2.0 MCP Console
  const [rpcMethod, setRpcMethod] = useState<'initialize' | 'tools/list' | 'tools/call'>('tools/list');
  const [rpcToolName, setRpcToolName] = useState('generate_lesson_plan');
  const [rpcArgsJson, setRpcArgsJson] = useState(
    JSON.stringify({ topic: 'Quadratic Functions', gradeLevel: 'Grade 11 CAPS', durationMinutes: 45 }, null, 2),
  );
  const [rpcResponse, setRpcResponse] = useState<string>('');

  // VooV Meeting form
  const [voovSubject, setVoovSubject] = useState('');
  const [voovUserId, setVoovUserId] = useState('');
  const [voovResult, setVoovResult] = useState<string | null>(null);
  const [busyVoov, setBusyVoov] = useState(false);

  const authFetch = useCallback(
    async (url: string, init?: RequestInit) => {
      const headers = await buildOptionalAuthHeaders(getIdToken, {
        'Content-Type': 'application/json',
        ...(init?.headers || {}),
      });
      const res = await ownerFetch(url, {
        ...init,
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || data.error?.message || `Request failed (${res.status})`);
      return data;
    },
    [getIdToken],
  );

  const loadStatus = useCallback(async () => {
    try {
      const res = await ownerFetch('/api/classin/status');
      if (res.ok) {
        const payload = (await res.json()) as ClassInStatusPayload;
        setStatus(payload);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    void (async () => {
      try {
        const headers = await buildOptionalAuthHeaders(getIdToken, {
          'Content-Type': 'application/json',
        });
        const res = await ownerFetch('/api/browser/proxy-session/init', {
          method: 'POST',
          headers,
        });
        if (res.ok) {
          const data = (await res.json().catch(() => ({}))) as { ticket?: string };
          if (data.ticket) setPortalProxyTicket(data.ticket);
        }
      } catch {
        // proxy session init best-effort
      }
    })();
  }, [getIdToken]);

  const handleRunDiagnostics = async () => {
    setDiagBusy(true);
    setError(null);
    setNotice(null);
    try {
      const data = await authFetch('/api/classin/diagnostics');
      setDiagResult(JSON.stringify(data, null, 2));
      setNotice('ClassIn & VooV live diagnostics completed.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to run ClassIn & VooV diagnostics.');
    } finally {
      setDiagBusy(false);
    }
  };

  const copyText = (key: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleLoadPortalReader = async () => {
    setPortalLoading(true);
    setError(null);
    try {
      const data = (await authFetch('/api/browser/preview', {
        method: 'POST',
        body: JSON.stringify({ url: 'https://www.classin.com/' }),
      })) as ReaderPreview | { preview?: ReaderPreview };
      const preview = ((data as { preview?: ReaderPreview }).preview ?? data) as ReaderPreview;
      setPortalReader(preview);
      setPortalMode('reader');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load ClassIn Reader preview.');
    } finally {
      setPortalLoading(false);
    }
  };

  const handleSelectAgent = (agent: EduAgent) => {
    setSelectedAgentId(agent.id);
    if (agent.samplePrompt) {
      setAgentPrompt(agent.samplePrompt);
    }
  };

  const handleRunClassInAgent = async () => {
    if (!agentPrompt.trim()) {
      setError('Enter an instruction for the ClassIn agent.');
      return;
    }
    setAgentBusy(true);
    setError(null);
    setNotice(null);
    try {
      const data = (await authFetch('/api/classin/agents/run', {
        method: 'POST',
        body: JSON.stringify({
          agentId: selectedAgentId,
          prompt: agentPrompt,
          gradeLevel: agentGrade,
          courseId: agentCourseId,
        }),
      })) as ClassInAgentRunOutput;
      setAgentOutput(data);
      setNotice(`${data.agent.name} completed in ${(data.run.totalLatencyMs / 1000).toFixed(1)} s.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'ClassIn agent run failed.');
    } finally {
      setAgentBusy(false);
    }
  };

  const handleGeneratePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyPlan(true);
    setError(null);
    try {
      const data = await authFetch('/api/classin/tools/generate_lesson_plan', {
        method: 'POST',
        body: JSON.stringify({ topic, gradeLevel, durationMinutes: duration }),
      });
      setLessonPlan(data.result);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to generate lesson plan.');
    } finally {
      setBusyPlan(false);
    }
  };

  const runClassInTool = async (toolName: string, args: Record<string, unknown>, okLabel: string) => {
    setBusyMcp(true);
    setError(null);
    setNotice(null);
    try {
      const data = await authFetch(`/api/classin/tools/${encodeURIComponent(toolName)}`, {
        method: 'POST',
        body: JSON.stringify(args),
      });
      setMcpResult(JSON.stringify(data.result, null, 2));
      setNotice(okLabel);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : `ClassIn tool ${toolName} failed.`);
    } finally {
      setBusyMcp(false);
    }
  };

  const handleRunRawRpc = async () => {
    setBusyMcp(true);
    setError(null);
    try {
      let parsedArgs: Record<string, unknown> = {};
      if (rpcMethod === 'tools/call') {
        parsedArgs = JSON.parse(rpcArgsJson || '{}') as Record<string, unknown>;
      }
      const payload =
        rpcMethod === 'tools/call'
          ? { jsonrpc: '2.0', id: Date.now(), method: 'tools/call', params: { name: rpcToolName, arguments: parsedArgs } }
          : { jsonrpc: '2.0', id: Date.now(), method: rpcMethod };
      const data = await authFetch('/api/mcp/classin', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setRpcResponse(JSON.stringify(data, null, 2));
    } catch (err: unknown) {
      setRpcResponse(JSON.stringify({ error: err instanceof Error ? err.message : 'MCP RPC failed' }, null, 2));
    } finally {
      setBusyMcp(false);
    }
  };

  const handleSimulateClassInWebhook = async () => {
    setBusyMcp(true);
    setError(null);
    setNotice(null);
    try {
      const data = await authFetch('/api/webhooks/simulate', {
        method: 'POST',
        body: JSON.stringify({ provider: 'classin', event: 'recording.ready' }),
      });
      setMcpResult(JSON.stringify(data, null, 2));
      setNotice('Simulated ClassIn recording.ready webhook logged in Webhooks Hub Delivery Inbox.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Webhook test failed.');
    } finally {
      setBusyMcp(false);
    }
  };

  const handleCreateVoov = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voovSubject.trim()) return;
    setBusyVoov(true);
    setError(null);
    setNotice(null);
    try {
      const data = await authFetch('/api/voov/meetings', {
        method: 'POST',
        body: JSON.stringify({
          subject: voovSubject.trim(),
          userid: voovUserId.trim() || undefined,
          startTimeSec: Math.floor(Date.now() / 1000) + 900,
          endTimeSec: Math.floor(Date.now() / 1000) + 4500,
        }),
      });
      setVoovResult(JSON.stringify(data, null, 2));
      setNotice('VooV backup meeting scheduled.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to create VooV meeting.');
    } finally {
      setBusyVoov(false);
    }
  };

  const handleListVoov = async () => {
    setBusyVoov(true);
    setError(null);
    try {
      const qs = voovUserId.trim() ? `?userid=${encodeURIComponent(voovUserId.trim())}` : '';
      const data = await authFetch(`/api/voov/meetings${qs}`);
      setVoovResult(JSON.stringify(data, null, 2));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to list VooV meetings.');
    } finally {
      setBusyVoov(false);
    }
  };

  const mcpEndpointUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/api/mcp/classin` : '/api/mcp/classin';
  const classinWebhookUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/webhooks/classin` : '/webhooks/classin';

  const mcpClientConfig = JSON.stringify(
    {
      mcpServers: {
        'openjarvis-classin': {
          url: mcpEndpointUrl,
          transport: 'http-jsonrpc-2.0',
          headers: { Authorization: 'Bearer <FIREBASE_ID_TOKEN>' },
        },
      },
    },
    null,
    2,
  );

  return (
    <div className="flex-1 overflow-y-auto px-6 py-6" style={{ background: 'var(--color-bg)' }}>
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <GraduationCap size={20} style={{ color: 'var(--color-accent)' }} />
              <h1 className="text-xl font-semibold tracking-tight" style={{ color: 'var(--color-text)' }}>
                ClassIn App, MCP Server &amp; Educational AI Agents
              </h1>
            </div>
            <p className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>
              Embedded ClassIn classroom portal · 8 JSON-RPC 2.0 MCP tools · 5 runnable ClassIn AI agents · Signed ClassIn webhooks · VooV Meeting backup.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={diagBusy}
              onClick={() => void handleRunDiagnostics()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              style={{
                background: 'var(--color-bg-secondary)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
              }}
            >
              {diagBusy ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />}
              Test ClassIn &amp; VooV
            </button>
          </div>
        </header>

        {diagResult && (
          <pre
            className="p-3.5 rounded-lg text-xs font-mono overflow-x-auto max-h-48"
            style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
          >
            {diagResult}
          </pre>
        )}

        {/* Compact Status Summary Bar */}
        <section
          className="grid grid-cols-1 md:grid-cols-3 gap-3"
        >
          <div
            className="p-3.5 rounded-lg space-y-1"
            style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold" style={{ color: 'var(--color-text)' }}>
                ClassIn EEO API &amp; MCP
              </span>
              <span style={{ color: status?.classin.apiConfigured ? '#16a34a' : '#d97706' }}>
                {status?.classin.apiConfigured ? 'API Ready' : 'Needs CLASSIN_SID / SECRET'}
              </span>
            </div>
            <p className="text-xs font-mono truncate" style={{ color: 'var(--color-text-secondary)' }}>
              {status?.mcpTools.length ?? 8} MCP Tools · {status?.educationalAgents.length ?? 5} Agents
            </p>
          </div>

          <div
            className="p-3.5 rounded-lg space-y-1"
            style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold" style={{ color: 'var(--color-text)' }}>
                Signed ClassIn Webhook
              </span>
              <span style={{ color: status?.classin.webhookSecretConfigured ? '#16a34a' : '#d97706' }}>
                {status?.classin.webhookSecretConfigured ? 'Verified Secret Ready' : 'Fail-Closed (Set Secret)'}
              </span>
            </div>
            <p className="text-xs font-mono truncate" style={{ color: 'var(--color-text-secondary)' }}>
              POST /webhooks/classin
            </p>
          </div>

          <div
            className="p-3.5 rounded-lg space-y-1"
            style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold" style={{ color: 'var(--color-text)' }}>
                VooV Meeting Backup
              </span>
              <span style={{ color: status?.voov.apiConfigured ? '#16a34a' : '#d97706' }}>
                {status?.voov.apiConfigured ? 'API Ready' : 'Needs VOOV Keys'}
              </span>
            </div>
            <p className="text-xs font-mono truncate" style={{ color: 'var(--color-text-secondary)' }}>
              {status?.voov.host || 'https://api.meeting.qq.com'}
            </p>
          </div>
        </section>

        {/* Single-line Tab Navigation */}
        <div
          className="flex flex-wrap items-center gap-1 p-1 rounded-lg"
          style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
        >
          {(
            [
              { id: 'live', label: 'Video & Sound Studio', icon: Video },
              { id: 'app', label: 'ClassIn Web App & Launcher', icon: Monitor },
              { id: 'agents', label: 'ClassIn AI Agents (5)', icon: Bot },
              { id: 'mcp', label: 'ClassIn MCP Server (8 Tools)', icon: Cpu },
              { id: 'voov', label: 'VooV Backup Meetings', icon: Video },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className="flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0"
                style={{
                  background: active ? 'var(--color-accent)' : 'transparent',
                  color: active ? '#ffffff' : 'var(--color-text-secondary)',
                }}
              >
                <Icon size={14} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Notices */}
        {error && (
          <div
            className="px-4 py-2.5 rounded-lg text-xs flex items-center gap-2"
            style={{ background: 'var(--color-bg-secondary)', border: '1px solid #dc2626', color: 'var(--color-text)' }}
          >
            <AlertCircle size={14} style={{ color: '#dc2626' }} />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div
            className="px-4 py-2.5 rounded-lg text-xs flex items-center gap-2"
            style={{ background: 'var(--color-bg-secondary)', border: '1px solid #16a34a', color: 'var(--color-text)' }}
          >
            <CheckCircle2 size={14} style={{ color: '#16a34a' }} />
            <span>{notice}</span>
          </div>
        )}

        {/* TAB 0: In-App Video & Sound Studio (WebRTC + ClassIn + Google Meet + VooV) */}
        {activeTab === 'live' && (
          <VideoCallStudio
            initialProvider="classin"
            classinCourseId={launchCourseId}
            classinClassId={launchClassId}
            classinUserUid={launchUid}
            onNotice={(msg) => setNotice(msg)}
            onError={(msg) => setError(msg)}
          />
        )}

        {/* TAB 1: Embedded ClassIn App + Classroom Launcher + Signed Webhook */}
        {activeTab === 'app' && (
          <div className="space-y-5">
            {/* Classroom Native Launch Link & Signed Webhook Bar */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section
                className="p-4 rounded-lg space-y-3"
                style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
              >
                <div className="flex items-center gap-2">
                  <Link2 size={15} style={{ color: 'var(--color-accent)' }} />
                  <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                    Classroom Native Launch Link (getLoginLinked)
                  </h2>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    value={launchUid}
                    onChange={(e) => setLaunchUid(e.target.value)}
                    placeholder="User UID"
                    className="px-3 py-2 rounded-md text-xs outline-none"
                    style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                  />
                  <input
                    value={launchCourseId}
                    onChange={(e) => setLaunchCourseId(e.target.value)}
                    placeholder="Course ID"
                    className="px-3 py-2 rounded-md text-xs outline-none"
                    style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                  />
                  <input
                    value={launchClassId}
                    onChange={(e) => setLaunchClassId(e.target.value)}
                    placeholder="Lesson / Class ID"
                    className="px-3 py-2 rounded-md text-xs outline-none"
                    style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                  />
                </div>
                <button
                  type="button"
                  disabled={busyMcp}
                  onClick={() =>
                    void runClassInTool(
                      'get_classroom_launch_link',
                      { uid: launchUid.trim(), courseId: launchCourseId.trim(), classId: launchClassId.trim() },
                      'Generated ClassIn classroom launch link.',
                    )
                  }
                  className="px-3.5 py-2 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                >
                  <GraduationCap size={13} /> Generate Classroom Launch Link
                </button>
              </section>

              <section
                className="p-4 rounded-lg space-y-3"
                style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Webhook size={15} style={{ color: 'var(--color-accent)' }} />
                    <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                      Signed ClassIn Webhook Receiver
                    </h2>
                  </div>
                  <button
                    type="button"
                    disabled={busyMcp}
                    onClick={() => void handleSimulateClassInWebhook()}
                    className="px-2.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                  >
                    <Play size={11} /> Test Recording Event
                  </button>
                </div>
                <div
                  className="px-3 py-2 rounded-md flex items-center justify-between gap-2 text-xs font-mono"
                  style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                >
                  <span className="truncate">{classinWebhookUrl}</span>
                  <button
                    type="button"
                    onClick={() => copyText('ci-wh', classinWebhookUrl)}
                    className="p-1 rounded cursor-pointer shrink-0"
                    style={{ color: 'var(--color-text-secondary)' }}
                  >
                    {copiedKey === 'ci-wh' ? <Check size={13} /> : <Copy size={13} />}
                  </button>
                </div>
                <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                  Verifies HMAC-SHA256 or ClassIn MD5 <code className="font-mono">safeKey</code> with 300s replay protection. Events: <code className="font-mono">class.started</code>, <code className="font-mono">attendance.checked_in</code>, <code className="font-mono">recording.ready</code>, <code className="font-mono">homework.submitted</code>.
                </p>
              </section>
            </div>

            {mcpResult && (
              <pre
                className="p-3.5 rounded-lg text-xs font-mono overflow-x-auto max-h-52"
                style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
              >
                {mcpResult}
              </pre>
            )}

            {/* Embedded ClassIn Web Portal */}
            <section
              className="rounded-lg overflow-hidden"
              style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
            >
              <div
                className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                style={{ borderBottom: '1px solid var(--color-border)', background: 'var(--color-bg-tertiary)' }}
              >
                <span className="font-mono" style={{ color: 'var(--color-text-secondary)' }}>
                  https://www.classin.com/
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPortalMode('proxy')}
                    className="px-2.5 py-1 rounded text-xs font-medium cursor-pointer whitespace-nowrap"
                    style={{
                      background: portalMode === 'proxy' ? 'var(--color-accent)' : 'var(--color-bg)',
                      color: portalMode === 'proxy' ? '#ffffff' : 'var(--color-text)',
                      border: '1px solid var(--color-border)',
                    }}
                  >
                    In-App Proxy
                  </button>
                  <button
                    type="button"
                    onClick={() => setPortalMode('embed')}
                    className="px-2.5 py-1 rounded text-xs font-medium cursor-pointer whitespace-nowrap"
                    style={{
                      background: portalMode === 'embed' ? 'var(--color-accent)' : 'var(--color-bg)',
                      color: portalMode === 'embed' ? '#ffffff' : 'var(--color-text)',
                      border: '1px solid var(--color-border)',
                    }}
                  >
                    Direct Embed
                  </button>
                  <button
                    type="button"
                    disabled={portalLoading}
                    onClick={() => void handleLoadPortalReader()}
                    className="px-2.5 py-1 rounded text-xs font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    style={{
                      background: portalMode === 'reader' ? 'var(--color-accent)' : 'var(--color-bg)',
                      color: portalMode === 'reader' ? '#ffffff' : 'var(--color-text)',
                      border: '1px solid var(--color-border)',
                    }}
                  >
                    {portalLoading ? <Loader2 size={12} className="animate-spin" /> : <BookOpen size={12} />}
                    Reader Mode
                  </button>
                  <button
                    type="button"
                    onClick={() => setPortalReloadKey((k) => k + 1)}
                    className="p-1.5 rounded cursor-pointer"
                    style={{ color: 'var(--color-text-secondary)' }}
                    title="Reload ClassIn portal"
                  >
                    <RefreshCw size={12} />
                  </button>
                  <a
                    href="https://www.classin.com/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1 rounded text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap"
                    style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                  >
                    <ExternalLink size={12} /> Pop Out
                  </a>
                </div>
              </div>

              {portalMode === 'proxy' || portalMode === 'embed' ? (
                <iframe
                  key={`${portalMode}-${portalReloadKey}-${portalProxyTicket || 'cookie'}`}
                  src={
                    portalMode === 'proxy'
                      ? toBrowserProxySrc('https://www.classin.com/', portalProxyTicket)
                      : 'https://www.classin.com/'
                  }
                  title="ClassIn Installed Web App"
                  allow="camera; microphone; display-capture; autoplay; clipboard-read; clipboard-write; speaker-selection; fullscreen"
                  sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
                  referrerPolicy="no-referrer"
                  className="w-full h-[520px] border-0 bg-white"
                />
              ) : (
                <div className="p-5 space-y-3 max-h-[520px] overflow-y-auto">
                  {portalReader ? (
                    <>
                      <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                        {portalReader.title || 'ClassIn'}
                      </h3>
                      <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                        {portalReader.description}
                      </p>
                      {(portalReader.paragraphs || []).slice(0, 10).map((p, idx) => (
                        <p key={idx} className="text-xs leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
                          {p}
                        </p>
                      ))}
                    </>
                  ) : (
                    <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                      Click Reader Mode above to fetch a clean server-side snapshot of ClassIn.
                    </p>
                  )}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 2: Interactive ClassIn AI Agents (5 Agents) + Lesson Plan Builder */}
        {activeTab === 'agents' && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {(status?.educationalAgents || []).map((agent) => {
                const active = selectedAgentId === agent.id;
                return (
                  <button
                    key={agent.id}
                    type="button"
                    onClick={() => handleSelectAgent(agent)}
                    className="p-4 rounded-lg text-left cursor-pointer space-y-2 transition-colors"
                    style={{
                      background: 'var(--color-bg-secondary)',
                      border: `1px solid ${active ? 'var(--color-accent)' : 'var(--color-border)'}`,
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                          {agent.name}
                        </h3>
                        <p className="text-xs" style={{ color: 'var(--color-accent)' }}>
                          {agent.role}
                        </p>
                      </div>
                      <Bot size={15} style={{ color: active ? 'var(--color-accent)' : 'var(--color-text-tertiary)' }} />
                    </div>
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
                      {agent.description}
                    </p>
                    <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                      {agent.capabilities.join(' · ')}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Live ClassIn Agent Execution Studio */}
            <section
              className="p-4 rounded-lg space-y-3"
              style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                  Run Selected ClassIn Agent (Tri-Model Subagents: LongCat + NVIDIA NIM + Gemini)
                </h2>
                <span className="text-xs font-mono" style={{ color: 'var(--color-text-tertiary)' }}>
                  {selectedAgentId}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  value={agentGrade}
                  onChange={(e) => setAgentGrade(e.target.value)}
                  placeholder="Grade / Level (e.g. Grade 11 CAPS / Adult Agri Training)"
                  className="px-3 py-2 rounded-md text-xs outline-none"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                />
                <input
                  value={agentCourseId}
                  onChange={(e) => setAgentCourseId(e.target.value)}
                  placeholder="Optional ClassIn Course ID"
                  className="px-3 py-2 rounded-md text-xs outline-none"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                />
              </div>

              <textarea
                rows={4}
                value={agentPrompt}
                onChange={(e) => setAgentPrompt(e.target.value)}
                placeholder="Describe the lesson, quiz, rubric, ZAR tuition workflow, or attendance webhook automation you want the ClassIn agent to produce..."
                className="w-full rounded-md p-3 text-sm outline-none resize-y leading-relaxed"
                style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                  Grounded in ClassIn MCP tools and South African CAPS / IEB standards.
                </span>
                <button
                  type="button"
                  disabled={agentBusy}
                  onClick={() => void handleRunClassInAgent()}
                  className="px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                >
                  {agentBusy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                  {agentBusy ? 'Running ClassIn Agent...' : 'Run ClassIn Agent'}
                </button>
              </div>

              {agentOutput && (
                <div className="pt-4 space-y-2.5" style={{ borderTop: '1px solid var(--color-border)' }}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs tabular-nums" style={{ color: 'var(--color-text-secondary)' }}>
                      <span className="font-semibold" style={{ color: 'var(--color-text)' }}>
                        {agentOutput.agent.name}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{agentOutput.run.synthesis.model}</span>
                      <span aria-hidden="true">·</span>
                      <span>{(agentOutput.run.totalLatencyMs / 1000).toFixed(1)} s</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText('agent-out', agentOutput.run.synthesis.content)}
                      className="px-2.5 py-1 rounded-md text-xs inline-flex items-center gap-1 cursor-pointer"
                      style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                    >
                      {copiedKey === 'agent-out' ? <Check size={12} /> : <Copy size={12} />}
                      {copiedKey === 'agent-out' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <pre
                    className="p-3.5 rounded-md text-xs whitespace-pre-wrap break-words font-sans leading-relaxed max-h-[420px] overflow-y-auto m-0"
                    style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                  >
                    {agentOutput.run.synthesis.content}
                  </pre>
                </div>
              )}
            </section>

            {/* Instant Structured Lesson Plan MCP Generator */}
            <section
              className="p-4 rounded-lg space-y-3"
              style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
            >
              <div className="flex items-center gap-2">
                <BookOpen size={15} style={{ color: 'var(--color-accent)' }} />
                <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                  Quick ClassIn Blackboard Lesson Plan (MCP generate_lesson_plan)
                </h2>
              </div>
              <form onSubmit={handleGeneratePlan} className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
                <input
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="Lesson topic"
                  className="md:col-span-2 px-3 py-2 rounded-md text-xs outline-none"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                />
                <input
                  value={gradeLevel}
                  onChange={(e) => setGradeLevel(e.target.value)}
                  placeholder="Grade level"
                  className="px-3 py-2 rounded-md text-xs outline-none"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                />
                <button
                  type="submit"
                  disabled={busyPlan}
                  className="px-3 py-2 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                >
                  {busyPlan ? 'Generating...' : 'Build Plan'}
                </button>
              </form>
              {lessonPlan && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-2">
                  {lessonPlan.structure.map((step) => (
                    <div
                      key={step.phase}
                      className="p-3 rounded-md space-y-1"
                      style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold" style={{ color: 'var(--color-text)' }}>
                          {step.phase}
                        </span>
                        <span className="tabular-nums" style={{ color: 'var(--color-accent)' }}>
                          {step.minutes} min
                        </span>
                      </div>
                      <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                        {step.activity}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 3: ClassIn MCP Server (8 Tools + JSON-RPC 2.0 Console) */}
        {activeTab === 'mcp' && (
          <div className="space-y-5">
            {/* MCP Endpoint + Client Config */}
            <section
              className="p-4 rounded-lg space-y-3"
              style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                    ClassIn MCP JSON-RPC 2.0 Server ({status?.mcpTools.length ?? 8} Tools)
                  </h2>
                  <p className="text-xs mt-0.5 font-mono" style={{ color: 'var(--color-text-secondary)' }}>
                    POST {mcpEndpointUrl}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => copyText('mcp-url', mcpEndpointUrl)}
                    className="px-3 py-1.5 rounded-md text-xs inline-flex items-center gap-1 cursor-pointer"
                    style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                  >
                    {copiedKey === 'mcp-url' ? <Check size={12} /> : <Copy size={12} />}
                    Copy URL
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText('mcp-cfg', mcpClientConfig)}
                    className="px-3 py-1.5 rounded-md text-xs inline-flex items-center gap-1 cursor-pointer"
                    style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                  >
                    {copiedKey === 'mcp-cfg' ? <Check size={12} /> : <Copy size={12} />}
                    Copy MCP Config
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {(status?.mcpTools || []).map((t) => (
                  <button
                    key={t.name}
                    type="button"
                    onClick={() => {
                      setRpcMethod('tools/call');
                      setRpcToolName(t.name);
                      const sample: Record<string, string | number> = {};
                      for (const reqKey of t.inputSchema.required || []) {
                        sample[reqKey] = '';
                      }
                      setRpcArgsJson(JSON.stringify(sample, null, 2));
                    }}
                    className="p-2.5 rounded-md text-left cursor-pointer space-y-1"
                    style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
                  >
                    <div className="text-xs font-mono font-semibold" style={{ color: 'var(--color-accent)' }}>
                      {t.name}
                    </div>
                    <p className="text-[11px] leading-snug" style={{ color: 'var(--color-text-secondary)' }}>
                      {t.description}
                    </p>
                  </button>
                ))}
              </div>
            </section>

            {/* Quick Course, Lesson & Student Enrollment Actions */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section
                className="p-4 rounded-lg space-y-3"
                style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CalendarPlus size={15} style={{ color: 'var(--color-accent)' }} />
                    <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                      Courses &amp; Live Lessons
                    </h3>
                  </div>
                  <button
                    type="button"
                    disabled={busyMcp}
                    onClick={() => void runClassInTool('list_courses', { page: 1, perpage: 20 }, 'Fetched ClassIn courses.')}
                    className="px-2.5 py-1 rounded text-xs cursor-pointer disabled:opacity-50"
                    style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                  >
                    List Courses
                  </button>
                </div>

                <div className="flex gap-2">
                  <input
                    value={courseName}
                    onChange={(e) => setCourseName(e.target.value)}
                    placeholder="New ClassIn course title"
                    className="flex-1 px-3 py-2 rounded-md text-xs outline-none"
                    style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                  />
                  <button
                    type="button"
                    disabled={busyMcp || !courseName.trim()}
                    onClick={() => void runClassInTool('create_course', { courseName: courseName.trim() }, 'ClassIn course created.')}
                    className="px-3 py-2 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                  >
                    Create Course
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    value={courseId}
                    onChange={(e) => setCourseId(e.target.value)}
                    placeholder="Course ID"
                    className="px-3 py-2 rounded-md text-xs outline-none"
                    style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                  />
                  <input
                    value={className}
                    onChange={(e) => setClassName(e.target.value)}
                    placeholder="Lesson title"
                    className="px-3 py-2 rounded-md text-xs outline-none"
                    style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                  />
                  <input
                    value={teacherUid}
                    onChange={(e) => setTeacherUid(e.target.value)}
                    placeholder="Teacher UID"
                    className="px-3 py-2 rounded-md text-xs outline-none"
                    style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                  />
                </div>
                <button
                  type="button"
                  disabled={busyMcp || !courseId.trim() || !className.trim() || !teacherUid.trim()}
                  onClick={() =>
                    void runClassInTool(
                      'schedule_lesson',
                      {
                        courseId: courseId.trim(),
                        className: className.trim(),
                        teacherUid: teacherUid.trim(),
                        beginTime: Math.floor(Date.now() / 1000) + 1800,
                        endTime: Math.floor(Date.now() / 1000) + 5400,
                        seatNum: 6,
                        record: 1,
                        replay: 1,
                      },
                      'Scheduled ClassIn lesson with cloud recording.',
                    )
                  }
                  className="px-3.5 py-2 rounded-md text-xs font-medium cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                >
                  Schedule Live Lesson (+30m SAST)
                </button>
              </section>

              <section
                className="p-4 rounded-lg space-y-3"
                style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
              >
                <div className="flex items-center gap-2">
                  <Users size={15} style={{ color: 'var(--color-accent)' }} />
                  <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                    Student Registration &amp; Course Enrollment
                  </h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    value={studentPhone}
                    onChange={(e) => setStudentPhone(e.target.value)}
                    placeholder="Phone (e.g. 0027-834474639)"
                    className="px-3 py-2 rounded-md text-xs outline-none"
                    style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                  />
                  <input
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    placeholder="Student full name"
                    className="px-3 py-2 rounded-md text-xs outline-none"
                    style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                  />
                </div>
                <button
                  type="button"
                  disabled={busyMcp || !studentPhone.trim() || !studentName.trim()}
                  onClick={() =>
                    void runClassInTool(
                      'register_student',
                      { telephone: studentPhone.trim(), nickname: studentName.trim() },
                      'Registered student in ClassIn.',
                    )
                  }
                  className="px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                >
                  Register Student (EEO)
                </button>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  <input
                    value={studentUid}
                    onChange={(e) => setStudentUid(e.target.value)}
                    placeholder="Student UID"
                    className="px-3 py-2 rounded-md text-xs outline-none"
                    style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                  />
                  <button
                    type="button"
                    disabled={busyMcp || !courseId.trim() || !studentUid.trim()}
                    onClick={() =>
                      void runClassInTool(
                        'add_course_student',
                        { courseId: courseId.trim(), studentUid: studentUid.trim(), studentName: studentName.trim() || undefined },
                        'Enrolled student into ClassIn course.',
                      )
                    }
                    className="px-3 py-2 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50"
                    style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                  >
                    Enroll Into Course
                  </button>
                </div>
              </section>
            </div>

            {mcpResult && (
              <pre
                className="p-3.5 rounded-lg text-xs font-mono overflow-x-auto max-h-56"
                style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
              >
                {mcpResult}
              </pre>
            )}

            {/* Interactive MCP JSON-RPC 2.0 Console */}
            <section
              className="p-4 rounded-lg space-y-3"
              style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                  Interactive MCP JSON-RPC 2.0 Console
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={rpcMethod}
                    onChange={(e) => setRpcMethod(e.target.value as 'initialize' | 'tools/list' | 'tools/call')}
                    className="px-2.5 py-1.5 rounded-md text-xs outline-none"
                    style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                  >
                    <option value="initialize">initialize</option>
                    <option value="tools/list">tools/list</option>
                    <option value="tools/call">tools/call</option>
                  </select>
                  {rpcMethod === 'tools/call' && (
                    <select
                      value={rpcToolName}
                      onChange={(e) => setRpcToolName(e.target.value)}
                      className="px-2.5 py-1.5 rounded-md text-xs font-mono outline-none"
                      style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                    >
                      {(status?.mcpTools || []).map((t) => (
                        <option key={t.name} value={t.name}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    disabled={busyMcp}
                    onClick={() => void handleRunRawRpc()}
                    className="px-3.5 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                  >
                    <Play size={12} /> Send JSON-RPC
                  </button>
                </div>
              </div>

              {rpcMethod === 'tools/call' && (
                <textarea
                  rows={4}
                  value={rpcArgsJson}
                  onChange={(e) => setRpcArgsJson(e.target.value)}
                  className="w-full rounded-md p-3 text-xs font-mono outline-none resize-y"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                />
              )}

              {rpcResponse && (
                <pre
                  className="p-3.5 rounded-md text-xs font-mono overflow-x-auto max-h-72 m-0"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                >
                  {rpcResponse}
                </pre>
              )}
            </section>
          </div>
        )}

        {/* TAB 4: VooV Backup Meetings */}
        {activeTab === 'voov' && (
          <section
            className="p-4 rounded-lg space-y-4"
            style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Video size={16} style={{ color: 'var(--color-accent)' }} />
                <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                  VooV Meeting International (Backup Classrooms)
                </h2>
              </div>
              <button
                type="button"
                disabled={busyVoov}
                onClick={() => void handleListVoov()}
                className="px-3 py-1.5 rounded-md text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
              >
                <RefreshCw size={12} /> List Scheduled Meetings
              </button>
            </div>

            <form onSubmit={handleCreateVoov} className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <input
                value={voovSubject}
                onChange={(e) => setVoovSubject(e.target.value)}
                placeholder="Backup meeting subject"
                className="px-3 py-2 rounded-md text-xs outline-none"
                style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
              />
              <input
                value={voovUserId}
                onChange={(e) => setVoovUserId(e.target.value)}
                placeholder="VooV Host User ID (optional if VOOV_USER_ID set)"
                className="px-3 py-2 rounded-md text-xs outline-none"
                style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
              />
              <button
                type="submit"
                disabled={busyVoov || !voovSubject.trim()}
                className="px-3.5 py-2 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--color-accent)', color: '#ffffff' }}
              >
                {busyVoov ? 'Scheduling...' : 'Schedule VooV Meeting'}
              </button>
            </form>

            {voovResult && (
              <pre
                className="p-3.5 rounded-md text-xs font-mono overflow-x-auto max-h-72 m-0"
                style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
              >
                {voovResult}
              </pre>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
