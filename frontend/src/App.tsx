import { useEffect, useState, useCallback, useRef } from 'react';
import { Routes, Route, useLocation, useNavigate } from 'react-router';
import { Layout } from './components/Layout';
import { ChatPage } from './pages/ChatPage';
import { DashboardPage } from './pages/DashboardPage';
import { SettingsPage } from './pages/SettingsPage';
import { GetStartedPage } from './pages/GetStartedPage';
import { AgentsPage } from './pages/AgentsPage';
import { DataSourcesPage } from './pages/DataSourcesPage';
import { LogsPage } from './pages/LogsPage';
import { MapsPage } from './pages/MapsPage';
import { WorkspacePage } from './pages/WorkspacePage';
import { KnowledgeBasesPage } from './pages/KnowledgeBasesPage';
import { CorporateMailPage } from './pages/CorporateMailPage';
import { DialoraPage } from './pages/DialoraPage';
import { EducationHubPage } from './pages/EducationHubPage';
import { ChannelsHubPage } from './pages/ChannelsHubPage';
import { WebhooksHubPage } from './pages/WebhooksHubPage';
import { AppBrowserPage } from './pages/AppBrowserPage';
import { SocialAuthPage } from './pages/SocialAuthPage';
import { BackupDrivePage } from './pages/BackupDrivePage';
import { JarvisSocialPage } from './pages/JarvisSocialPage';
import { ManusAiPage } from './pages/ManusAiPage';
import { SubagentsPage } from './pages/SubagentsPage';
import { RufloCogneePage } from './pages/RufloCogneePage';
import { InstalledAppsPage } from './pages/InstalledAppsPage';
import { CommandPalette } from './components/CommandPalette';
import { SetupScreen } from './components/SetupScreen';
import { OwnerLoginScreen } from './components/OwnerLoginScreen';
import { OwnerAuthProvider, useOwnerAuth } from './lib/ownerAuth';
import { Toaster } from './components/ui/sonner';
import { useAppStore } from './lib/store';
import { fetchModels, fetchServerInfo, fetchSavings, submitSavings, isTauri } from './lib/api';
import { OptInModal } from './components/OptInModal';
import { UpdateChecker } from './components/Desktop/UpdateChecker';
import { track, hashId } from './lib/analytics';

function AppContent() {
  const [setupDone, setSetupDone] = useState(!isTauri());
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);
  const handleSetupReady = useCallback(() => {
    setSetupDone(true);
    // Only fire once per install — guard against setup screen re-appearing
    // on reinstalls or dev reloads.
    if (!localStorage.getItem('oj-setup-completed')) {
      localStorage.setItem('oj-setup-completed', '1');
      track('setup_completed', { preset: 'default' });
    }
  }, []);
  const prevModelRef = useRef<string>('');
  const setModels = useAppStore((s) => s.setModels);
  const setModelsLoading = useAppStore((s) => s.setModelsLoading);
  const setSelectedModel = useAppStore((s) => s.setSelectedModel);
  const selectedModel = useAppStore((s) => s.selectedModel);
  const setServerInfo = useAppStore((s) => s.setServerInfo);
  const setSavings = useAppStore((s) => s.setSavings);
  const settings = useAppStore((s) => s.settings);
  const commandPaletteOpen = useAppStore((s) => s.commandPaletteOpen);
  const setCommandPaletteOpen = useAppStore((s) => s.setCommandPaletteOpen);
  const optInEnabled = useAppStore((s) => s.optInEnabled);
  const optInDisplayName = useAppStore((s) => s.optInDisplayName);
  const optInEmail = useAppStore((s) => s.optInEmail);
  const optInAnonId = useAppStore((s) => s.optInAnonId);
  const optInModalSeen = useAppStore((s) => s.optInModalSeen);
  const optInModalOpen = useAppStore((s) => s.optInModalOpen);
  const setOptInModalOpen = useAppStore((s) => s.setOptInModalOpen);
  const markOptInModalSeen = useAppStore((s) => s.markOptInModalSeen);
  const savings = useAppStore((s) => s.savings);

  // Apply theme class to <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark', 'light');
    if (settings.theme === 'dark') root.classList.add('dark');
    else if (settings.theme === 'light') root.classList.add('light');
  }, [settings.theme]);

  // Sync overlay conversations into the main app
  const importOverlay = useAppStore((s) => s.importOverlayConversation);
  useEffect(() => {
    if (!isTauri()) return;
    importOverlay();
    const interval = setInterval(importOverlay, 5000);
    return () => clearInterval(interval);
  }, [importOverlay]);

  // Fetch models on mount with LongCat default guarantee
  useEffect(() => {
    let active = true;
    const loadModels = (attempt = 0) => {
      fetchModels()
        .then((m) => {
          if (!active) return;
          if (m.length > 0) {
            setModels(m);
            if (!selectedModel || selectedModel === 'qwen3:8b') {
              setSelectedModel(m[0].id);
            }
          } else if (!selectedModel || selectedModel === 'qwen3:8b') {
            setSelectedModel('longcat/LongCat-2.5');
          }
        })
        .catch(() => {
          if (!active) return;
          if (!selectedModel || selectedModel === 'qwen3:8b') {
            setSelectedModel('longcat/LongCat-2.5');
          }
          if (attempt === 0) {
            setTimeout(() => loadModels(1), 1500);
          } else {
            setModels([]);
          }
        })
        .finally(() => {
          if (active) setModelsLoading(false);
        });
    };
    loadModels();
    return () => {
      active = false;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch server info
  useEffect(() => {
    fetchServerInfo().then(setServerInfo).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Poll savings and optionally share to Supabase
  useEffect(() => {
    const refresh = () =>
      fetchSavings()
        .then((data) => {
          setSavings(data);
          if (optInEnabled && optInDisplayName && data) {
            const claudeEntry = data.per_provider.find(
              (p) => p.provider === 'claude-opus-4.6',
            );
            const dollarSavings = claudeEntry ? claudeEntry.total_cost : 0;
            const energySaved = data.per_provider.reduce(
              (sum, p) => sum + (p.energy_wh || 0),
              0,
            );
            const flopsSaved = data.per_provider.reduce(
              (sum, p) => sum + (p.flops || 0),
              0,
            );
            submitSavings({
              anon_id: optInAnonId,
              display_name: optInDisplayName,
              email: optInEmail,
              total_calls: data.total_calls,
              total_tokens: data.total_tokens,
              dollar_savings: dollarSavings,
              energy_wh_saved: energySaved,
              flops_saved: flopsSaved,
              token_counting_version: data.token_counting_version ?? 1,
            });
          }
        })
        .catch(() => {});
    refresh();
    const interval = setInterval(refresh, 30000);
    return () => clearInterval(interval);
  }, [optInEnabled, optInDisplayName, optInAnonId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Show opt-in modal on first visit
  useEffect(() => {
    if (!optInModalSeen) {
      setOptInModalOpen(true);
      markOptInModalSeen();
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Fire model_changed when the user switches models. First mount is
  // not a "change" — only emit when both prev and current are real and
  // differ.
  useEffect(() => {
    const prev = prevModelRef.current;
    const curr = selectedModel || '';
    prevModelRef.current = curr;
    if (!prev || !curr || prev === curr) return;
    void (async () => {
      const [fromHash, toHash] = await Promise.all([
        hashId(prev),
        hashId(curr),
      ]);
      track('model_changed', {
        from_model_hash: fromHash,
        to_model_hash: toHash,
      });
    })();
  }, [selectedModel]);

  // app_opened — one-shot per app launch, fires after analytics has had
  // a chance to initialize. platform + version are super-properties
  // registered in analytics.ts initAnalytics, so no per-call props needed.
  useEffect(() => {
    const t = setTimeout(() => {
      track('app_opened', {});
    }, 500);
    return () => clearTimeout(t);
  }, []);

  const toggleSystemPanel = useAppStore((s) => s.toggleSystemPanel);

  // Global keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'i') {
        e.preventDefault();
        toggleSystemPanel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [commandPaletteOpen, setCommandPaletteOpen, toggleSystemPanel]);


  if (!setupDone) {
    return <SetupScreen onReady={handleSetupReady} />;
  }

  return (
    <>
      {mapsQuotaExceeded && (
        <div
          className="sticky top-0 z-50 w-full px-4 py-2.5 text-xs flex items-center justify-between gap-4"
          style={{
            background: '#fef3c7',
            color: '#78350f',
            borderBottom: '1px solid #f59e0b',
          }}
        >
          <span>
            This app&apos;s demo Google Maps API key has reached its quota limit. Some map features may not work.{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold"
              style={{ color: '#92400e' }}
            >
              Learn how to switch to your own Google Cloud project
            </a>
            .
          </span>
          <button
            type="button"
            onClick={() => setMapsQuotaExceeded(false)}
            className="text-xs font-semibold cursor-pointer shrink-0"
            style={{ color: '#78350f' }}
          >
            Dismiss
          </button>
        </div>
      )}
      <UpdateChecker />
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<ChatPage />} />
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="jarvis-social" element={<JarvisSocialPage />} />
          <Route path="manus" element={<ManusAiPage />} />
          <Route path="subagents" element={<SubagentsPage />} />
          <Route path="ruflo" element={<RufloCogneePage />} />
          <Route path="knowledge-bases" element={<KnowledgeBasesPage />} />
          <Route path="workspace" element={<WorkspacePage />} />
          <Route path="proagrisa-mail" element={<CorporateMailPage />} />
          <Route path="dialora" element={<DialoraPage />} />
          <Route path="apps" element={<InstalledAppsPage />} />
          <Route path="education" element={<EducationHubPage />} />
          <Route path="channels" element={<ChannelsHubPage />} />
          <Route path="webhooks" element={<WebhooksHubPage />} />
          <Route path="browser" element={<AppBrowserPage />} />
          <Route path="social-auth" element={<SocialAuthPage />} />
          <Route path="backup" element={<BackupDrivePage />} />
          <Route path="maps" element={<MapsPage />} />
          <Route path="data-sources" element={<DataSourcesPage />} />
          <Route path="agents" element={<AgentsPage />} />
          <Route path="logs" element={<LogsPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="get-started" element={<GetStartedPage />} />
        </Route>
      </Routes>
      <Toaster position="bottom-right" />
      {commandPaletteOpen && <CommandPalette />}
      {optInModalOpen && (
        <OptInModal onClose={() => setOptInModalOpen(false)} />
      )}
    </>
  );
}

function OwnerGate() {
  const { authenticated, checking } = useOwnerAuth();
  const theme = useAppStore((s) => s.settings.theme);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark', 'light');
    if (theme === 'dark') root.classList.add('dark');
    else if (theme === 'light') root.classList.add('light');
  }, [theme]);

  useEffect(() => {
    if (!checking && !authenticated && location.pathname !== '/') {
      navigate('/', { replace: true });
    }
  }, [checking, authenticated, location.pathname, navigate]);

  if (checking) {
    return (
      <div
        className="min-h-screen w-full flex items-center justify-center text-xs"
        style={{ background: 'var(--color-bg)', color: 'var(--color-text-secondary)' }}
      >
        Verifying workspace session...
      </div>
    );
  }

  if (!authenticated) {
    return (
      <>
        <OwnerLoginScreen />
        <Toaster position="bottom-right" />
      </>
    );
  }

  return <AppContent />;
}

export default function App() {
  return (
    <OwnerAuthProvider>
      <OwnerGate />
    </OwnerAuthProvider>
  );
}

