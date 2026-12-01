import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router';
import {
  Palette,
  Globe,
  Cpu,
  Database,
  Info,
  Check,
  Sun,
  Moon,
  Monitor,
  Download,
  Upload,
  Trash2,
  Mic,
  Brain,
  RefreshCw,
  Cloud,
  ExternalLink,
  ShieldCheck,
} from 'lucide-react';
import { useAppStore, type ThemeMode } from '../lib/store';
import { ownerFetch } from '../lib/ownerSession';
import {
  apiFetch,
  checkHealth,
  fetchSpeechHealth,
  getMemoryStats,
  getInferenceSource,
  setInferenceSource,
  fetchCloudProviders,
  setCloudProviderRegion,
  testCloudProvider,
  fetchModels,
  type InferenceSource,
  type CloudProviderStatus,
} from '../lib/api';
import { isAutoUpdateDisabled, setAutoUpdateDisabled } from '../components/Desktop/UpdateChecker';

function OllamaModelList() {
  const [models, setModels] = useState<Array<{ name: string; size: number }>>([]);
  useEffect(() => {
    apiFetch('/api/ollama/tags')
      .then(r => (r.ok ? r.json() : { models: [] }))
      .then(data => setModels((data.models || []).map((m: any) => ({ name: m.name, size: m.size }))))
      .catch(() => setModels([]));
  }, []);
  if (models.length === 0) return <span className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>No models loaded</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {models.map(m => (
        <span key={m.name} className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px]"
          style={{ background: 'var(--color-bg-tertiary)', color: 'var(--color-text)' }}>
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--color-success)', display: 'inline-block' }} />
          {m.name} ({(m.size / 1e9).toFixed(1)} GB)
        </span>
      ))}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div
      className="rounded-xl p-5"
      style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
    >
      <h3 className="text-sm font-semibold mb-4" style={{ color: 'var(--color-text)' }}>
        {title}
      </h3>
      {children}
    </div>
  );
}

function SettingRow({ label, description, children }: { label: string; description?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between py-3" style={{ borderBottom: '1px solid var(--color-border-subtle)' }}>
      <div>
        <div className="text-sm" style={{ color: 'var(--color-text)' }}>{label}</div>
        {description && (
          <div className="text-xs mt-0.5" style={{ color: 'var(--color-text-tertiary)' }}>{description}</div>
        )}
      </div>
      <div>{children}</div>
    </div>
  );
}

const themeOptions: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
];

export function SettingsPage() {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const conversations = useAppStore((s) => s.conversations);
  const serverInfo = useAppStore((s) => s.serverInfo);
  const [healthy, setHealthy] = useState<boolean | null>(null);
  const [speechBackendAvailable, setSpeechBackendAvailable] = useState<boolean | null>(null);
  const [saved, setSaved] = useState(false);

  const [autoUpdateEnabled, setAutoUpdateEnabled] = useState(() => !isAutoUpdateDisabled());
  const [updateCheckState, setUpdateCheckState] = useState<'idle' | 'checking' | 'available' | 'latest'>('idle');

  const handleAutoUpdateToggle = useCallback((enabled: boolean) => {
    setAutoUpdateEnabled(enabled);
    setAutoUpdateDisabled(!enabled);
  }, []);

  const handleCheckNow = useCallback(async () => {
    if (!(window as any).__TAURI_INTERNALS__) return;
    setUpdateCheckState('checking');
    try {
      const { check } = await import('@tauri-apps/plugin-updater');
      const update = await check();
      setUpdateCheckState(update ? 'available' : 'latest');
      setTimeout(() => setUpdateCheckState('idle'), 4000);
    } catch {
      setUpdateCheckState('idle');
    }
  }, []);

  const [memoryStats, setMemoryStats] = useState<{ entries: number; backend: string } | null>(null);
  const [memoryEnabled, setMemoryEnabled] = useState(() => {
    try { return localStorage.getItem('openjarvis-memory-enabled') !== 'false'; } catch { return true; }
  });
  const [memoryBackend, setMemoryBackend] = useState(() => {
    try { return localStorage.getItem('openjarvis-memory-backend') || 'sqlite'; } catch { return 'sqlite'; }
  });
  const [memoryTopK, setMemoryTopK] = useState(() => {
    try { return parseInt(localStorage.getItem('openjarvis-memory-top-k') || '5'); } catch { return 5; }
  });
  const [memoryMinScore, setMemoryMinScore] = useState(() => {
    try { return parseFloat(localStorage.getItem('openjarvis-memory-min-score') || '0.1'); } catch { return 0.1; }
  });
  const [memoryMaxTokens, setMemoryMaxTokens] = useState(() => {
    try { return parseInt(localStorage.getItem('openjarvis-memory-max-tokens') || '2048'); } catch { return 2048; }
  });

  const [srcKind, setSrcKind] = useState<InferenceSource['kind']>('ollama');
  const [customHost, setCustomHost] = useState('http://localhost:1234/v1');
  const [customModel, setCustomModel] = useState('');
  const [customEngine, setCustomEngine] = useState('lmstudio');
  const [customKey, setCustomKey] = useState('');
  const [srcMsg, setSrcMsg] = useState('');
  const [cloudProviders, setCloudProviders] = useState<CloudProviderStatus[]>([]);
  const [testingProviderId, setTestingProviderId] = useState<string | null>(null);
  const [providerMsg, setProviderMsg] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [integrationServices, setIntegrationServices] = useState<
    Record<string, { configured?: boolean; apiConfigured?: boolean; webhookSecretConfigured?: boolean; envVars?: string[]; receiverPath?: string }>
  >({});

  useEffect(() => {
    fetchCloudProviders().then(setCloudProviders).catch(() => {});
    ownerFetch('/api/integrations/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.services) setIntegrationServices(data.services);
      })
      .catch(() => {});
  }, []);

  const [secretsList, setSecretsList] = useState<Array<{ key: string; configured: boolean; preview: string }>>([]);
  const [newSecKey, setNewSecKey] = useState('');
  const [newSecVal, setNewSecVal] = useState('');

  const loadSecretsList = useCallback(async () => {
    try {
      const res = await ownerFetch('/api/secrets');
      if (res.ok) {
        const data = await res.json();
        if (data?.secrets) setSecretsList(data.secrets);
      }
    } catch {}
  }, []);

  useEffect(() => {
    void loadSecretsList();
  }, [loadSecretsList]);

  const handleSaveSec = async () => {
    if (!newSecKey.trim()) return;
    try {
      await ownerFetch('/api/secrets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: newSecKey.trim(), value: newSecVal.trim() }),
      });
      setNewSecKey('');
      setNewSecVal('');
      await loadSecretsList();
      showSaved();
    } catch {}
  };

  const handleDeleteSec = async (key: string) => {
    try {
      await ownerFetch(`/api/secrets/${encodeURIComponent(key)}`, { method: 'DELETE' });
      await loadSecretsList();
      showSaved();
    } catch {}
  };

  const handleProviderRegionChange = useCallback(async (providerId: string, region: string) => {
    try {
      const res = await setCloudProviderRegion(providerId, region);
      setCloudProviders(res.providers);
      setProviderMsg((prev) => ({
        ...prev,
        [providerId]: { ok: true, text: `Endpoint updated to ${res.baseUrl}` },
      }));
      showSaved();
    } catch (e: any) {
      setProviderMsg((prev) => ({
        ...prev,
        [providerId]: { ok: false, text: e?.message || 'Failed to update region' },
      }));
    }
  }, []);

  const handleProviderTest = useCallback(async (providerId: string) => {
    setTestingProviderId(providerId);
    try {
      const result = await testCloudProvider(providerId);
      setProviderMsg((prev) => ({
        ...prev,
        [providerId]: {
          ok: result.ok,
          text: result.ok
            ? `Connected — ${result.modelCount} models available (${result.latencyMs} ms)`
            : result.message,
        },
      }));
      const [updatedProviders, updatedModels] = await Promise.all([
        fetchCloudProviders(),
        fetchModels(),
      ]);
      setCloudProviders(updatedProviders);
      useAppStore.getState().setModels(updatedModels);
    } catch (e: any) {
      setProviderMsg((prev) => ({
        ...prev,
        [providerId]: { ok: false, text: e?.message || 'Connection test failed' },
      }));
    } finally {
      setTestingProviderId(null);
    }
  }, []);

  useEffect(() => {
    getInferenceSource().then((s) => {
      setSrcKind(s.kind);
      if (s.host) setCustomHost(s.host);
      if (s.model) setCustomModel(s.model);
      if (s.engine) setCustomEngine(s.engine);
    }).catch(() => {});
  }, []);

  const saveSource = useCallback(async () => {
    try {
      if (srcKind === 'custom') {
        await setInferenceSource({ kind: 'custom', host: customHost, model: customModel, engine: customEngine, apiKey: customKey || undefined });
      } else {
        await setInferenceSource({ kind: 'ollama' });
      }
      setSrcMsg('Saved — restart the app to apply.');
    } catch (e: any) {
      setSrcMsg(e?.message ?? 'Failed to save.');
    }
  }, [srcKind, customHost, customModel, customEngine, customKey]);

  useEffect(() => {
    checkHealth().then(setHealthy);
    fetchSpeechHealth()
      .then((h) => setSpeechBackendAvailable(h.available))
      .catch(() => setSpeechBackendAvailable(false));
    getMemoryStats()
      .then(setMemoryStats)
      .catch(() => setMemoryStats(null));
  }, []);

  const showSaved = () => {
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  const handleExport = () => {
    const data = localStorage.getItem('openjarvis-conversations') || '{}';
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `openjarvis-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const data = JSON.parse(ev.target?.result as string);
          if (data.version === 1) {
            localStorage.setItem('openjarvis-conversations', JSON.stringify(data));
            useAppStore.getState().loadConversations();
            showSaved();
          }
        } catch {}
      };
      reader.readAsText(file);
    };
    input.click();
  };

  const [confirmClear, setConfirmClear] = useState(false);
  const handleClear = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      setTimeout(() => setConfirmClear(false), 3000);
      return;
    }
    localStorage.removeItem('openjarvis-conversations');
    useAppStore.getState().loadConversations();
    setConfirmClear(false);
    showSaved();
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 py-10">
      <div className="max-w-2xl mx-auto">
        <header className="mb-6">
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-lg font-semibold" style={{ color: 'var(--color-text)' }}>
              Settings
            </h1>
            {saved && (
              <span className="flex items-center gap-1 text-xs px-2 py-1 rounded-full" style={{
                background: 'var(--color-accent-subtle)',
                color: 'var(--color-success)',
              }}>
                <Check size={12} /> Saved
              </span>
            )}
          </div>
          <p className="text-sm mt-2 max-w-2xl" style={{ color: 'var(--color-text-secondary)' }}>
            App preferences — appearance, model defaults, keyboard shortcuts, and data management.
          </p>
        </header>

        <div className="flex flex-col gap-4">
          {/* Appearance */}
          <Section title="Appearance">
            <SettingRow label="Theme" description="Choose how OpenJarvis looks">
              <div className="flex gap-1 p-0.5 rounded-lg" style={{ background: 'var(--color-bg-secondary)' }}>
                {themeOptions.map((opt) => {
                  const isActive = settings.theme === opt.value;
                  return (
                    <button
                      key={opt.value}
                      onClick={() => { updateSettings({ theme: opt.value }); showSaved(); }}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer"
                      style={{
                        background: isActive ? 'var(--color-surface)' : 'transparent',
                        color: isActive ? 'var(--color-text)' : 'var(--color-text-tertiary)',
                        boxShadow: isActive ? 'var(--shadow-sm)' : 'none',
                      }}
                    >
                      <opt.icon size={14} />
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </SettingRow>
            <SettingRow label="Font size">
              <select
                value={settings.fontSize}
                onChange={(e) => { updateSettings({ fontSize: e.target.value as any }); showSaved(); }}
                className="text-sm px-3 py-1.5 rounded-lg outline-none cursor-pointer"
                style={{
                  background: 'var(--color-bg-secondary)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                }}
              >
                <option value="small">Small</option>
                <option value="default">Default</option>
                <option value="large">Large</option>
              </select>
            </SettingRow>
          </Section>

          {/* Connection */}
          <Section title="Connection">
            <SettingRow label="Server status" description={serverInfo ? `${serverInfo.engine} / ${serverInfo.model}` : 'Not connected'}>
              <div className="flex items-center gap-2">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ background: healthy === true ? 'var(--color-success)' : healthy === false ? 'var(--color-error)' : 'var(--color-text-tertiary)' }}
                />
                <span className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                  {healthy === true ? 'Connected' : healthy === false ? 'Disconnected' : 'Checking...'}
                </span>
              </div>
            </SettingRow>
            <SettingRow label="API URL" description="Set if backend runs on a different port or host">
              <input
                type="text"
                value={settings.apiUrl}
                onChange={(e) => { updateSettings({ apiUrl: e.target.value }); showSaved(); }}
                placeholder="http://localhost:8000"
                className="text-sm px-3 py-1.5 rounded-lg outline-none w-56"
                style={{
                  background: 'var(--color-bg-secondary)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                }}
              />
            </SettingRow>
            <SettingRow label="API key" description="Required only if the server was started with an API key">
              <input
                type="password"
                value={settings.apiKey}
                onChange={(e) => { updateSettings({ apiKey: e.target.value }); showSaved(); }}
                placeholder="OPENJARVIS_API_KEY"
                autoComplete="off"
                className="text-sm px-3 py-1.5 rounded-lg outline-none w-56"
                style={{
                  background: 'var(--color-bg-secondary)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                }}
              />
            </SettingRow>
          </Section>

          {/* Inference source */}
          <Section title="Inference source">
            <SettingRow label="Source" description="Where the app runs models. Applies after restart.">
              <select
                value={srcKind}
                onChange={(e) => { setSrcKind(e.target.value as InferenceSource['kind']); setSrcMsg(''); }}
                className="text-sm px-3 py-1.5 rounded-lg outline-none w-56"
                style={{ background: 'var(--color-bg-secondary)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
              >
                <option value="ollama">Bundled Ollama (default)</option>
                <option value="custom">Custom OpenAI-compatible server</option>
              </select>
            </SettingRow>
            {srcKind === 'custom' && (
              <>
                <SettingRow label="Server URL" description="e.g. LM Studio: http://localhost:1234/v1">
                  <input type="text" value={customHost} onChange={(e) => { setCustomHost(e.target.value); setSrcMsg(''); }} placeholder="http://localhost:1234/v1"
                    className="text-sm px-3 py-1.5 rounded-lg outline-none w-56"
                    style={{ background: 'var(--color-bg-secondary)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }} />
                </SettingRow>
                <SettingRow label="Model" description="Model id served by your endpoint">
                  <input type="text" value={customModel} onChange={(e) => { setCustomModel(e.target.value); setSrcMsg(''); }} placeholder="qwen2.5-7b-instruct"
                    className="text-sm px-3 py-1.5 rounded-lg outline-none w-56"
                    style={{ background: 'var(--color-bg-secondary)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }} />
                </SettingRow>
                <SettingRow label="Server type" description="OpenAI-compatible engine">
                  <select value={customEngine} onChange={(e) => { setCustomEngine(e.target.value); setSrcMsg(''); }}
                    className="text-sm px-3 py-1.5 rounded-lg outline-none w-56"
                    style={{ background: 'var(--color-bg-secondary)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}>
                    <option value="lmstudio">LM Studio</option>
                    <option value="vllm">vLLM</option>
                    <option value="sglang">SGLang</option>
                    <option value="llamacpp">llama.cpp</option>
                    <option value="mlx">MLX</option>
                  </select>
                </SettingRow>
                <SettingRow label="API key (optional)" description="Only if your server requires one">
                  <input type="password" value={customKey} onChange={(e) => { setCustomKey(e.target.value); setSrcMsg(''); }} placeholder="leave blank if none"
                    className="text-sm px-3 py-1.5 rounded-lg outline-none w-56"
                    style={{ background: 'var(--color-bg-secondary)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }} />
                </SettingRow>
              </>
            )}
            <SettingRow label="" description={srcMsg}>
              <button onClick={saveSource}
                className="text-sm px-3 py-1.5 rounded-lg outline-none cursor-pointer"
                style={{ background: 'var(--color-accent, var(--color-bg-tertiary))', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}>
                Save inference source
              </button>
            </SettingRow>
          </Section>

          {/* Models */}
          <Section title="Models">
            <SettingRow label="Local models (Ollama)" description="Models available for local inference">
              <OllamaModelList />
            </SettingRow>
            <div className="text-xs mt-2 px-1" style={{ color: 'var(--color-text-tertiary)' }}>
              Run <code className="px-1 py-0.5 rounded text-[11px]" style={{ background: 'var(--color-bg-tertiary)' }}>ollama pull &lt;model-name&gt;</code> in your terminal to add more models
            </div>
            <SettingRow label="Cloud providers" description="Green dot means API key is configured">
              <div className="flex flex-wrap gap-3 justify-end">
                {cloudProviders.map((p) => (
                  <span key={p.id} className="flex items-center gap-1 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                    <span style={{
                      width: 6, height: 6, borderRadius: '50%', display: 'inline-block',
                      background: p.configured ? 'var(--color-success)' : 'var(--color-text-tertiary)',
                    }} />
                    {p.shortName}
                  </span>
                ))}
              </div>
            </SettingRow>
          </Section>

          {/* Integrated Server-Side Cloud Providers */}
          <Section title="Cloud Providers (Server-Side Proxy)">
            <p className="text-xs mb-3" style={{ color: 'var(--color-text-tertiary)' }}>
              Requests to LongCat AI, Alibaba Cloud Model Studio, 1min.ai, and NVIDIA NIM are proxied through the backend using server environment secrets.
            </p>
            <div className="flex flex-col gap-3">
              {cloudProviders.map((provider) => {
                const isTesting = testingProviderId === provider.id;
                const feedback = providerMsg[provider.id];
                return (
                  <div
                    key={provider.id}
                    className="rounded-lg p-3.5"
                    style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Cloud
                            size={14}
                            style={{ color: provider.configured ? 'var(--color-success)' : 'var(--color-accent)' }}
                          />
                          <span className="text-sm font-medium" style={{ color: 'var(--color-text)' }}>
                            {provider.name}
                          </span>
                          <span
                            className="text-[10px] px-1.5 py-0.5 rounded font-mono"
                            style={{
                              background: provider.configured
                                ? 'color-mix(in srgb, var(--color-success) 12%, transparent)'
                                : 'var(--color-bg-tertiary)',
                              color: provider.configured ? 'var(--color-success)' : 'var(--color-text-tertiary)',
                            }}
                          >
                            {provider.configured ? `${provider.envKey} active` : `Env: ${provider.envKey}`}
                          </span>
                        </div>
                        <p className="text-xs mt-1" style={{ color: 'var(--color-text-secondary)' }}>
                          {provider.description}
                        </p>
                        <div className="flex items-center gap-3 mt-2 flex-wrap text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                          <code className="px-1.5 py-0.5 rounded" style={{ background: 'var(--color-surface)' }}>
                            {provider.baseUrl}
                          </code>
                          <span>{provider.models.length} models</span>
                          <a
                            href={provider.docsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1"
                            style={{ color: 'var(--color-accent)' }}
                          >
                            API Docs <ExternalLink size={11} />
                          </a>
                        </div>
                      </div>

                      <button
                        onClick={() => handleProviderTest(provider.id)}
                        disabled={isTesting}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium shrink-0 cursor-pointer"
                        style={{
                          background: 'var(--color-surface)',
                          color: 'var(--color-text)',
                          border: '1px solid var(--color-border)',
                        }}
                      >
                        <RefreshCw size={12} className={isTesting ? 'animate-spin' : ''} />
                        {isTesting ? 'Syncing...' : 'Test & Sync'}
                      </button>
                    </div>

                    {provider.regions && provider.regions.length > 0 && (
                      <div className="flex items-center justify-between gap-3 mt-3 pt-2.5" style={{ borderTop: '1px solid var(--color-border-subtle)' }}>
                        <span className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                          Endpoint region
                        </span>
                        <select
                          value={provider.region || provider.regions[0].id}
                          onChange={(e) => handleProviderRegionChange(provider.id, e.target.value)}
                          className="text-xs px-2.5 py-1 rounded-lg outline-none cursor-pointer"
                          style={{
                            background: 'var(--color-surface)',
                            color: 'var(--color-text)',
                            border: '1px solid var(--color-border)',
                          }}
                        >
                          {provider.regions.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {feedback && (
                      <div
                        className="text-xs mt-2.5 pt-2"
                        style={{
                          borderTop: '1px solid var(--color-border-subtle)',
                          color: feedback.ok ? 'var(--color-success)' : 'var(--color-text-secondary)',
                        }}
                      >
                        {feedback.text}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Section>

          {/* Read-only Integration Environment Readiness */}
          <Section title="Integration Environment Readiness">
            <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
              <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                Read-only server secret check. Configure environment variables in AI Studio Secrets or Cloud Run; values stay strictly server-side.
              </p>
              <div className="flex items-center gap-2 shrink-0 text-xs">
                <Link to="/apps" className="underline" style={{ color: 'var(--color-accent)' }}>
                  Installed Apps
                </Link>
                <span style={{ color: 'var(--color-text-tertiary)' }}>·</span>
                <Link to="/webhooks" className="underline" style={{ color: 'var(--color-accent)' }}>
                  Webhooks Hub
                </Link>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {[
                { key: 'dialoraWebhook', label: 'Dialora Voice & Webhook', env: 'DIALORA_API_KEY, DIALORA_WEBHOOK_SECRET' },
                { key: 'classinWebhook', label: 'ClassIn App & MCP', env: 'CLASSIN_SID, CLASSIN_SECRET, CLASSIN_WEBHOOK_SECRET' },
                { key: 'voov', label: 'VooV Meeting', env: 'VOOV_APP_ID, VOOV_SDK_ID, VOOV_SECRET_ID, VOOV_SECRET_KEY' },
                { key: 'anychat', label: 'AnyChat.one CRM & Webhook', env: 'ANYCHAT_API_KEY, ANYCHAT_WEBHOOK_SECRET' },
                { key: 'viralDashboard', label: 'ViralDashboard & Webhook', env: 'VD_API_KEY, VD_WEBHOOK_SECRET' },
                { key: 'manusWebhook', label: 'Manus AI v2 & Webhook', env: 'MANUS_API_KEY, MANUS_WEBHOOK_PUBLIC_KEY' },
                { key: 'onemin', label: '1min.AI Studio', env: 'ONEMIN_API_KEY' },
                { key: 'gemini', label: 'Gemini Subagent & Audio', env: 'GEMINI_API_KEY' },
                { key: 'proagriMail', label: 'ProAgri Mail (IMAP/SMTP)', env: 'PROAGRISA_MAIL_PASSWORD' },
                { key: 'telegram', label: 'Telegram Bot', env: 'TELEGRAM_BOT_TOKEN' },
                { key: 'meta', label: 'Meta Graph OAuth', env: 'META_APP_ID, META_APP_SECRET' },
                { key: 'tiktok', label: 'TikTok Login Kit v2', env: 'TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET' },
              ].map((item) => {
                const svc = integrationServices[item.key];
                const isReady = Boolean(svc?.configured);
                const partial =
                  svc &&
                  typeof svc.apiConfigured === 'boolean' &&
                  typeof svc.webhookSecretConfigured === 'boolean' &&
                  svc.apiConfigured !== svc.webhookSecretConfigured;
                const dotColor = isReady && !partial
                  ? 'var(--color-success)'
                  : partial
                    ? '#f59e0b'
                    : 'var(--color-text-tertiary)';
                const badgeText = !svc
                  ? 'Checking'
                  : partial
                    ? 'Partial'
                    : isReady
                      ? 'Active'
                      : 'Not set';
                return (
                  <div
                    key={item.key}
                    className="rounded-lg p-3 flex items-start justify-between gap-2"
                    style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <ShieldCheck size={13} style={{ color: dotColor }} />
                        <span className="text-xs font-medium truncate" style={{ color: 'var(--color-text)' }}>
                          {item.label}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono mt-1 break-all" style={{ color: 'var(--color-text-tertiary)' }}>
                        {(svc?.envVars && svc.envVars.length > 0 ? svc.envVars.join(', ') : item.env)}
                      </div>
                    </div>
                    <span
                      className="text-[10px] px-1.5 py-0.5 rounded shrink-0 font-medium"
                      style={{
                        background: 'var(--color-surface)',
                        color: dotColor,
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      {badgeText}
                    </span>
                  </div>
                );
              })}
            </div>
          </Section>

          {/* Memory */}
          <Section title="Memory">
            <SettingRow label="Memory status" description={memoryStats ? `${memoryStats.backend} backend — ${memoryStats.entries} entries` : 'Unable to reach memory service'}>
              <div className="flex items-center gap-2">
                <Brain size={14} style={{ color: memoryStats ? 'var(--color-accent)' : 'var(--color-text-tertiary)' }} />
                <span className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                  {memoryStats ? `${memoryStats.entries} entries` : 'Unavailable'}
                </span>
              </div>
            </SettingRow>
            <SettingRow label="Use memory context" description="Automatically inject relevant memories into conversations">
              <button
                onClick={() => {
                  const next = !memoryEnabled;
                  setMemoryEnabled(next);
                  try { localStorage.setItem('openjarvis-memory-enabled', String(next)); } catch {}
                  showSaved();
                }}
                className="relative w-11 h-6 rounded-full transition-colors cursor-pointer"
                style={{
                  background: memoryEnabled ? 'var(--color-accent)' : 'var(--color-bg-tertiary)',
                }}
              >
                <span
                  className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full transition-transform bg-white"
                  style={{
                    transform: memoryEnabled ? 'translateX(20px)' : 'translateX(0)',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                  }}
                />
              </button>
            </SettingRow>
            <SettingRow label="Memory backend" description="Which retrieval engine to use">
              <select
                value={memoryBackend}
                onChange={(e) => {
                  setMemoryBackend(e.target.value);
                  try { localStorage.setItem('openjarvis-memory-backend', e.target.value); } catch {}
                  showSaved();
                }}
                className="text-sm px-3 py-1.5 rounded-lg outline-none cursor-pointer"
                style={{
                  background: 'var(--color-bg-secondary)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                }}
              >
                <option value="sqlite">sqlite</option>
                <option value="faiss">faiss</option>
                <option value="bm25">bm25</option>
                <option value="colbert">colbert</option>
                <option value="hybrid">hybrid</option>
              </select>
            </SettingRow>
            <SettingRow label="Results to inject" description={`${memoryTopK}`}>
              <input
                type="range"
                min="1"
                max="20"
                step="1"
                value={memoryTopK}
                onChange={(e) => {
                  const v = parseInt(e.target.value);
                  setMemoryTopK(v);
                  try { localStorage.setItem('openjarvis-memory-top-k', String(v)); } catch {}
                  showSaved();
                }}
                className="w-32 cursor-pointer accent-[var(--color-accent)]"
              />
            </SettingRow>
            <SettingRow label="Min relevance score" description={`${memoryMinScore}`}>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={memoryMinScore}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  setMemoryMinScore(v);
                  try { localStorage.setItem('openjarvis-memory-min-score', String(v)); } catch {}
                  showSaved();
                }}
                className="w-32 cursor-pointer accent-[var(--color-accent)]"
              />
            </SettingRow>
            <SettingRow label="Max context tokens" description={`${memoryMaxTokens}`}>
              <input
                type="range"
                min="256"
                max="8192"
                step="256"
                value={memoryMaxTokens}
                onChange={(e) => {
                  const v = parseInt(e.target.value);
                  setMemoryMaxTokens(v);
                  try { localStorage.setItem('openjarvis-memory-max-tokens', String(v)); } catch {}
                  showSaved();
                }}
                className="w-32 cursor-pointer accent-[var(--color-accent)]"
              />
            </SettingRow>
          </Section>

          {/* Model defaults */}
          <Section title="Model Defaults">
            <SettingRow label="Temperature" description={`${settings.temperature}`}>
              <input
                type="range"
                min="0"
                max="2"
                step="0.1"
                value={settings.temperature}
                onChange={(e) => { updateSettings({ temperature: parseFloat(e.target.value) }); showSaved(); }}
                className="w-32 cursor-pointer accent-[var(--color-accent)]"
              />
            </SettingRow>
            <SettingRow label="Max tokens" description={`${settings.maxTokens}`}>
              <input
                type="range"
                min="256"
                max="32768"
                step="256"
                value={settings.maxTokens}
                onChange={(e) => { updateSettings({ maxTokens: parseInt(e.target.value) }); showSaved(); }}
                className="w-32 cursor-pointer accent-[var(--color-accent)]"
              />
            </SettingRow>
          </Section>

          {/* Speech */}
          <Section title="Speech">
            <SettingRow label="Speech-to-Text" description="Enable microphone input for voice dictation">
              <button
                onClick={() => { updateSettings({ speechEnabled: !settings.speechEnabled }); showSaved(); }}
                className="relative w-11 h-6 rounded-full transition-colors cursor-pointer"
                style={{
                  background: settings.speechEnabled ? 'var(--color-accent)' : 'var(--color-bg-tertiary)',
                }}
              >
                <span
                  className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full transition-transform bg-white"
                  style={{
                    transform: settings.speechEnabled ? 'translateX(20px)' : 'translateX(0)',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                  }}
                />
              </button>
            </SettingRow>
            <SettingRow label="Backend status" description="Requires Whisper, Deepgram, or another speech backend">
              <div className="flex items-center gap-2">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{
                    background: speechBackendAvailable === true ? 'var(--color-success)'
                      : speechBackendAvailable === false ? 'var(--color-text-tertiary)'
                      : 'var(--color-text-tertiary)',
                  }}
                />
                <span className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                  {speechBackendAvailable === null ? 'Checking...'
                    : speechBackendAvailable ? 'Available'
                    : 'Not configured'}
                </span>
              </div>
            </SettingRow>
            {!speechBackendAvailable && speechBackendAvailable !== null && (
              <div className="text-xs mt-2 px-1" style={{ color: 'var(--color-text-tertiary)' }}>
                Set up a speech backend to use voice input.
                See the <a href="https://open-jarvis.github.io/OpenJarvis/user-guide/tools/" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--color-accent)' }}>documentation</a> for details.
              </div>
            )}
          </Section>

          {/* Data */}
          <Section title="Data">
            <SettingRow label="Conversations" description={`${conversations.length} stored locally`}>
              <div className="flex gap-2">
                <button
                  onClick={handleExport}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer"
                  style={{ background: 'var(--color-bg-secondary)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--color-bg-tertiary)')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = 'var(--color-bg-secondary)')}
                >
                  <Download size={12} /> Export
                </button>
                <button
                  onClick={handleImport}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer"
                  style={{ background: 'var(--color-bg-secondary)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--color-bg-tertiary)')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = 'var(--color-bg-secondary)')}
                >
                  <Upload size={12} /> Import
                </button>
              </div>
            </SettingRow>
            <SettingRow label="Clear all data" description="Permanently delete all conversations">
              <button
                onClick={handleClear}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer"
                style={{
                  color: confirmClear ? 'white' : 'var(--color-error)',
                  background: confirmClear ? 'var(--color-error)' : 'transparent',
                  border: '1px solid var(--color-error)',
                }}
                onMouseEnter={(e) => { if (!confirmClear) e.currentTarget.style.background = 'rgba(220,38,38,0.1)'; }}
                onMouseLeave={(e) => { if (!confirmClear) e.currentTarget.style.background = 'transparent'; }}
              >
                <Trash2 size={12} /> {confirmClear ? 'Click again to confirm' : 'Clear'}
              </button>
            </SettingRow>
          </Section>

          {/* Secrets & Credentials Manager */}
          <Section title="Secrets & Credentials Manager">
            <p className="text-xs mb-3" style={{ color: 'var(--color-text-secondary)' }}>
              Add, update, or remove runtime secrets and API keys (e.g. <code className="font-mono">META_APP_ID</code>, <code className="font-mono">ACCESS_TOKEN</code>, <code className="font-mono">NIM_API_KEY</code>, <code className="font-mono">VD_API_KEY</code>).
            </p>
            <div className="space-y-3">
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Key (e.g. META_APP_SECRET)"
                  value={newSecKey}
                  onChange={(e) => setNewSecKey(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-lg text-xs font-mono border outline-none"
                  style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                />
                <input
                  type="password"
                  placeholder="Value / Token"
                  value={newSecVal}
                  onChange={(e) => setNewSecVal(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-lg text-xs font-mono border outline-none"
                  style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                />
                <button
                  type="button"
                  onClick={() => void handleSaveSec()}
                  disabled={!newSecKey.trim()}
                  className="px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--color-accent)', color: '#fff' }}
                >
                  Save Credential
                </button>
              </div>

              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {secretsList.map((s) => (
                  <div
                    key={s.key}
                    className="px-3 py-2 rounded-lg border flex items-center justify-between text-xs font-mono"
                    style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border)' }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-semibold text-emerald-400 truncate">{s.key}</span>
                      <span className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>({s.preview})</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSec(s.key)}
                      className="p-1 rounded text-red-400 hover:bg-red-500/10 cursor-pointer shrink-0"
                      title="Delete Secret"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </Section>

          {/* Updates */}
          <Section title="Updates">
            <SettingRow label="Auto-update" description="Check for new desktop builds automatically every 30 minutes">
              <button
                onClick={() => handleAutoUpdateToggle(!autoUpdateEnabled)}
                className="relative inline-flex h-5 w-9 items-center rounded-full transition-colors"
                style={{ background: autoUpdateEnabled ? 'var(--color-accent)' : 'var(--color-bg-tertiary)', border: '1px solid var(--color-border)' }}
              >
                <span
                  className="inline-block h-3.5 w-3.5 rounded-full transition-transform"
                  style={{
                    background: 'white',
                    transform: autoUpdateEnabled ? 'translateX(18px)' : 'translateX(2px)',
                  }}
                />
              </button>
            </SettingRow>
            <SettingRow label="Check for updates" description="Manually check for a new version right now">
              <button
                onClick={handleCheckNow}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors"
                style={{ background: 'var(--color-bg-tertiary)', border: '1px solid var(--color-border)', color: 'var(--color-text)', cursor: 'pointer' }}
                disabled={updateCheckState === 'checking'}
              >
                <RefreshCw size={12} className={updateCheckState === 'checking' ? 'animate-spin' : ''} />
                {updateCheckState === 'checking' && 'Checking...'}
                {updateCheckState === 'available' && 'Update available — see banner above'}
                {updateCheckState === 'latest' && 'Already up to date'}
                {updateCheckState === 'idle' && 'Check now'}
              </button>
            </SettingRow>
          </Section>

          {/* About */}
          <Section title="About">
            <div className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>
              <p className="mb-2">
                <span className="font-semibold" style={{ color: 'var(--color-text)' }}>OpenJarvis</span> — Programming abstractions for on-device AI.
              </p>
              <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                Part of Intelligence Per Watt, a research initiative at Stanford SAIL.
              </p>
              <div className="flex gap-3 mt-3 text-xs">
                <a
                  href="https://scalingintelligence.stanford.edu/blogs/openjarvis/"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: 'var(--color-accent)' }}
                >
                  Project site
                </a>
                <a
                  href="https://open-jarvis.github.io/OpenJarvis/"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: 'var(--color-accent)' }}
                >
                  Documentation
                </a>
              </div>
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}
