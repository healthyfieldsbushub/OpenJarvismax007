import { useState, useEffect, useCallback } from 'react';
import {
  Sparkles,
  Users,
  Globe2,
  Calendar,
  Inbox,
  Activity,
  Settings,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Send,
  QrCode,
  PhoneCall,
  Copy,
  Check,
  Loader2,
  Save,
  Search,
  Database,
  Cloud,
} from 'lucide-react';
import { collection, doc, getDocs, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../lib/AuthContext';
import { buildOptionalAuthHeaders } from '../lib/authHeaders';
import { ownerFetch } from '../lib/ownerSession';
import { ConfirmActionModal } from '../components/ConfirmActionModal';

type CountryCode = 'ZW' | 'MZ' | 'ZA';
type TabId = 'roster' | 'countries' | 'calendar' | 'inbox' | 'monitor' | 'settings';

interface CountryProfile {
  code: CountryCode;
  name: string;
  currency: string;
  currencySymbol: string;
  language: string;
  languageName: string;
  timezone: string;
  phonePrefix: string;
  defaultWhatsappNumber: string;
  defaultCity: string;
  hashtags: string[];
  deliveryNote: string;
  brandDomains: string[];
}

interface SocialAgent {
  id: string;
  name: string;
  role: 'posting' | 'monitor' | 'engagement';
  platform: string;
  countryCode: CountryCode | 'ALL';
  countryConfirmed: boolean;
  accountHandle: string;
  viralDashboardBrandId: string;
  viralDashboardAccountId: string;
  currency: string;
  language: string;
  timezone: string;
  phone: string;
  city: string;
  postsPerDay: number;
  status: 'active' | 'paused' | 'attention';
  lastRunAt?: string;
}

interface SocialPost {
  id: string;
  agentId: string;
  platform: string;
  account: string;
  country: CountryCode;
  slotLabel: '09:00' | '13:00' | '17:00';
  title?: string;
  content: string;
  hashtags: string[];
  mediaSpec: string;
  scheduledAt: string;
  status: 'draft' | 'scheduled' | 'publishing' | 'published' | 'failed' | 'retried';
  externalPostId?: string;
  url?: string;
  retries: number;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

interface SocialInboxItem {
  id: string;
  channel: string;
  sourceLabel: string;
  country: CountryCode;
  customerName: string;
  contact: string;
  question: string;
  suggestedReply: string;
  sentReply?: string;
  status: 'open' | 'replied' | 'escalated' | 'resolved';
  escalated: boolean;
  escalationReason?: string;
  createdAt: string;
  updatedAt: string;
}

interface SocialMonitorLog {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  category: string;
  country: CountryCode | 'ALL';
  summary: string;
  createdAt: string;
}

interface OverviewPayload {
  brandName: string;
  domain: string;
  goldenRules: string[];
  countries: Record<CountryCode, CountryProfile>;
  platformSpecs: Record<string, { label: string; maxChars: number; maxHashtags: number; mediaSpec: string }>;
  agents: SocialAgent[];
  posts: SocialPost[];
  inbox: SocialInboxItem[];
  monitorLogs: SocialMonitorLog[];
  secretsStatus: Record<string, boolean>;
  webhooks: { viraldashboard: string; anychat: string; dialora: string };
}

interface QrRoutingCard {
  country: CountryCode;
  countryName: string;
  sourceTag: string;
  defaultChannel: string;
  whatsappNumber: string;
  whatsappUrl: string;
  dialoraCallUrl: string | null;
  qrDataUrl: string;
}

const CHANNEL_OPTIONS = [
  { value: 'whatsapp_qr', label: 'WhatsApp QR' },
  { value: 'whatsapp_cloud', label: 'WhatsApp Cloud API' },
  { value: 'facebook_comment', label: 'Facebook Comment' },
  { value: 'facebook_messenger', label: 'Facebook Messenger' },
  { value: 'instagram_dm', label: 'Instagram DM' },
  { value: 'email', label: 'Email (AnyChat / Mail)' },
  { value: 'dialora_call', label: 'Dialora Voice Call' },
  { value: 'qr_call', label: 'QR Call' },
];

export function JarvisSocialPage() {
  const { user, getIdToken } = useAuth();
  const [activeTab, setActiveTab] = useState<TabId>('roster');
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [selectedCountry, setSelectedCountry] = useState<CountryCode>('ZA');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Agent editing state
  const [editingAgent, setEditingAgent] = useState<SocialAgent | null>(null);

  // Country inference tool state
  const [inferInput, setInferInput] = useState({ pageName: '', handle: '', phone: '', website: '', location: '' });
  const [inferResult, setInferResult] = useState<{ countryCode: CountryCode; confidence: string; reasons: string[] } | null>(null);

  // Content Calendar generator state
  const [selectedAgentId, setSelectedAgentId] = useState('FB_SOUTH_AFRICA');
  const [selectedSlot, setSelectedSlot] = useState<'09:00' | '13:00' | '17:00'>('09:00');
  const [topicHint, setTopicHint] = useState('');

  // Unified Inbox incoming enquiry state
  const [inboxForm, setInboxForm] = useState({
    channel: 'whatsapp_qr',
    country: 'ZA' as CountryCode,
    customerName: '',
    contact: '',
    question: '',
    followUpCount: 0,
  });

  // QR Call Router state
  const [qrForm, setQrForm] = useState({
    country: 'ZA' as CountryCode,
    whatsappNumber: '+27 83 447 4639',
    dialoraCallUrl: '',
    prefillText: '',
  });
  const [qrCard, setQrCard] = useState<QrRoutingCard | null>(null);

  // Firestore synced counts & hydrated fallback state
  const [firestoreCounts, setFirestoreCounts] = useState({ agents: 0, posts: 0, inbox: 0, logs: 0 });
  const [firestoreHydrated, setFirestoreHydrated] = useState<{
    agents: Record<string, Partial<SocialAgent>>;
    posts: SocialPost[];
    inbox: SocialInboxItem[];
    logs: SocialMonitorLog[];
  }>({ agents: {}, posts: [], inbox: [], logs: [] });
  const [inboxFilter, setInboxFilter] = useState<'all' | 'escalated' | 'open' | 'replied'>('all');

  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    destructive?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const authedFetch = useCallback(
    async (url: string, options: RequestInit = {}) => {
      const headers = await buildOptionalAuthHeaders(getIdToken, {
        ...((options.headers as Record<string, string>) || {}),
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      });
      const res = await ownerFetch(url, {
        ...options,
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || data.detail || `Request failed (${res.status})`);
      }
      return data;
    },
    [getIdToken],
  );

  const loadOverview = useCallback(async () => {
    setBusy('overview');
    try {
      const res = await ownerFetch('/api/jarvis-social/overview');
      const data: OverviewPayload = await res.json();
      setOverview(data);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to load Jarvis Social overview' });
    } finally {
      setBusy(null);
    }
  }, []);

  const loadFirestoreState = useCallback(async () => {
    if (!user || !db) return;
    try {
      const [a, p, i, l] = await Promise.all([
        getDocs(collection(db, 'users', user.uid, 'socialAgents')),
        getDocs(collection(db, 'users', user.uid, 'socialPosts')),
        getDocs(collection(db, 'users', user.uid, 'socialInbox')),
        getDocs(collection(db, 'users', user.uid, 'socialMonitorLogs')),
      ]);
      setFirestoreCounts({ agents: a.size, posts: p.size, inbox: i.size, logs: l.size });
      const agentOverrides: Record<string, Partial<SocialAgent>> = {};
      a.docs.forEach((d) => {
        const data = d.data();
        agentOverrides[d.id] = {
          accountHandle: typeof data.accountHandle === 'string' ? data.accountHandle : undefined,
          viralDashboardAccountId: typeof data.viralDashboardAccountId === 'string' ? data.viralDashboardAccountId : undefined,
          viralDashboardBrandId: typeof data.viralDashboardBrandId === 'string' ? data.viralDashboardBrandId : undefined,
          countryConfirmed: typeof data.countryConfirmed === 'boolean' ? data.countryConfirmed : undefined,
          status:
            data.status === 'active' || data.status === 'paused' || data.status === 'attention'
              ? data.status
              : undefined,
          phone: typeof data.phone === 'string' ? data.phone : undefined,
          city: typeof data.city === 'string' ? data.city : undefined,
        };
      });
      const fsPosts: SocialPost[] = p.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          agentId: String(data.agentId || ''),
          platform: String(data.platform || 'facebook'),
          account: String(data.account || ''),
          country: (data.country === 'ZW' || data.country === 'MZ' ? data.country : 'ZA') as CountryCode,
          slotLabel: (data.slotLabel === '13:00' || data.slotLabel === '17:00' ? data.slotLabel : '09:00'),
          title: typeof data.title === 'string' ? data.title : undefined,
          content: String(data.content || ''),
          hashtags: [],
          mediaSpec: 'Saved in Firestore',
          scheduledAt: String(data.scheduledAt || ''),
          status: (data.status || 'draft') as SocialPost['status'],
          externalPostId: typeof data.externalPostId === 'string' && data.externalPostId ? data.externalPostId : undefined,
          url: typeof data.url === 'string' && data.url ? data.url : undefined,
          retries: Number(data.retries || 0),
          createdAt: String(data.createdAt || ''),
          updatedAt: String(data.updatedAt || ''),
        };
      });
      const fsInbox: SocialInboxItem[] = i.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          channel: String(data.channel || 'whatsapp_qr'),
          sourceLabel: String(data.sourceLabel || data.channel || 'Inbox'),
          country: (data.country === 'ZW' || data.country === 'MZ' ? data.country : 'ZA') as CountryCode,
          customerName: String(data.customerName || 'Customer'),
          contact: String(data.contact || ''),
          question: String(data.question || ''),
          suggestedReply: String(data.suggestedReply || ''),
          sentReply: typeof data.sentReply === 'string' && data.sentReply ? data.sentReply : undefined,
          status: (data.status || 'open') as SocialInboxItem['status'],
          escalated: Boolean(data.escalated),
          escalationReason: typeof data.escalationReason === 'string' && data.escalationReason ? data.escalationReason : undefined,
          createdAt: String(data.createdAt || ''),
          updatedAt: String(data.updatedAt || ''),
        };
      });
      const fsLogs: SocialMonitorLog[] = l.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          severity: (data.severity === 'critical' || data.severity === 'warning' ? data.severity : 'info'),
          category: String(data.category || 'system'),
          country: (data.country === 'ZW' || data.country === 'MZ' || data.country === 'ZA' ? data.country : 'ALL'),
          summary: String(data.summary || ''),
          createdAt: String(data.createdAt || ''),
        };
      });
      setFirestoreHydrated({ agents: agentOverrides, posts: fsPosts, inbox: fsInbox, logs: fsLogs });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, `users/${user.uid}/social*`);
      } catch {
        // surfaced cleanly to console
      }
    }
  }, [user]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    void loadFirestoreState();
  }, [loadFirestoreState]);

  const persistAgentToFirestore = useCallback(
    async (ag: SocialAgent) => {
      if (!user || !db) return;
      const path = `users/${user.uid}/socialAgents/${ag.id}`;
      try {
        await setDoc(doc(db, 'users', user.uid, 'socialAgents', ag.id), {
          uid: user.uid,
          agentId: ag.id,
          name: ag.name,
          role: ag.role,
          platform: ag.platform,
          countryCode: ag.countryCode,
          countryConfirmed: Boolean(ag.countryConfirmed),
          accountHandle: ag.accountHandle || '',
          viralDashboardAccountId: ag.viralDashboardAccountId || '',
          viralDashboardBrandId: ag.viralDashboardBrandId || '',
          currency: ag.currency || '',
          language: ag.language || '',
          timezone: ag.timezone || '',
          phone: ag.phone || '',
          city: ag.city || '',
          status: ag.status,
          updatedAt: new Date().toISOString(),
        });
        await loadFirestoreState();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    },
    [user, loadFirestoreState],
  );

  const persistPostToFirestore = useCallback(
    async (post: SocialPost) => {
      if (!user || !db) return;
      const path = `users/${user.uid}/socialPosts/${post.id}`;
      try {
        await setDoc(doc(db, 'users', user.uid, 'socialPosts', post.id), {
          uid: user.uid,
          agentId: post.agentId,
          platform: post.platform,
          account: post.account,
          country: post.country,
          slotLabel: post.slotLabel || '09:00',
          title: post.title || '',
          content: post.content.slice(0, 6000),
          scheduledAt: post.scheduledAt,
          status: post.status,
          externalPostId: post.externalPostId || '',
          url: post.url || '',
          retries: Math.min(5, Math.max(0, Number(post.retries || 0))),
          createdAt: post.createdAt,
          updatedAt: post.updatedAt,
        });
        await loadFirestoreState();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    },
    [user, loadFirestoreState],
  );

  const persistInboxToFirestore = useCallback(
    async (item: SocialInboxItem) => {
      if (!user || !db) return;
      const path = `users/${user.uid}/socialInbox/${item.id}`;
      try {
        await setDoc(doc(db, 'users', user.uid, 'socialInbox', item.id), {
          uid: user.uid,
          channel: item.channel,
          sourceLabel: item.sourceLabel || '',
          country: item.country,
          customerName: item.customerName || '',
          contact: item.contact || '',
          question: item.question.slice(0, 4000),
          suggestedReply: (item.suggestedReply || '').slice(0, 4000),
          sentReply: (item.sentReply || '').slice(0, 4000),
          status: item.status,
          escalated: Boolean(item.escalated),
          escalationReason: (item.escalationReason || '').slice(0, 400),
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
        });
        await loadFirestoreState();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    },
    [user, loadFirestoreState],
  );

  const persistMonitorLogToFirestore = useCallback(
    async (log: SocialMonitorLog) => {
      if (!user || !db) return;
      const path = `users/${user.uid}/socialMonitorLogs/${log.id}`;
      try {
        await setDoc(doc(db, 'users', user.uid, 'socialMonitorLogs', log.id), {
          uid: user.uid,
          severity: log.severity,
          category: log.category,
          country: log.country,
          summary: log.summary.slice(0, 2000),
          createdAt: log.createdAt,
        });
        await loadFirestoreState();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    },
    [user, loadFirestoreState],
  );

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setNotice({ type: 'err', text: 'Failed to copy to clipboard.' });
    }
  };

  const handleSaveAgent = async (ag: SocialAgent) => {
    setBusy(`save-${ag.id}`);
    setNotice(null);
    try {
      const data = await authedFetch(`/api/jarvis-social/agents/${encodeURIComponent(ag.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          accountHandle: ag.accountHandle,
          countryCode: ag.countryCode === 'ALL' ? undefined : ag.countryCode,
          countryConfirmed: ag.countryConfirmed,
          viralDashboardBrandId: ag.viralDashboardBrandId,
          viralDashboardAccountId: ag.viralDashboardAccountId,
          phone: ag.phone,
          city: ag.city,
          status: ag.status,
        }),
      });
      if (data.agent) {
        await persistAgentToFirestore(data.agent);
      }
      setEditingAgent(null);
      setNotice({
        type: 'ok',
        text: user ? `Saved ${ag.name} and synced to Firestore.` : `Saved ${ag.name} to backend workspace.`,
      });
      await loadOverview();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Save failed' });
    } finally {
      setBusy(null);
    }
  };

  const handleSyncAllAgentsToFirestore = async () => {
    if (!overview) return;
    if (!user || !db) {
      setNotice({
        type: 'ok',
        text: `Backend roster (${overview.agents.length} agents) is active. Sign in with Google to mirror into Cloud Firestore.`,
      });
      return;
    }
    setBusy('sync-all-agents');
    try {
      for (const ag of overview.agents) {
        await persistAgentToFirestore(ag);
      }
      setNotice({ type: 'ok', text: `Synced all ${overview.agents.length} Jarvis Social agents to Cloud Firestore.` });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Firestore sync failed' });
    } finally {
      setBusy(null);
    }
  };

  const handleInferCountry = async () => {
    setBusy('infer');
    setNotice(null);
    try {
      const data = await authedFetch('/api/jarvis-social/infer-country', {
        method: 'POST',
        body: JSON.stringify(inferInput),
      });
      setInferResult(data);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Country inference failed' });
    } finally {
      setBusy(null);
    }
  };

  const handleGeneratePosts = async (agentId: string, mode: 'single' | 'daily3') => {
    setBusy(`gen-${agentId}-${mode}`);
    setNotice(null);
    try {
      const data = await authedFetch('/api/jarvis-social/posts/generate', {
        method: 'POST',
        body: JSON.stringify({
          agentId,
          mode,
          slotLabel: selectedSlot,
          topicHint: topicHint.trim() || undefined,
        }),
      });
      const createdPosts: SocialPost[] = Array.isArray(data.posts) ? data.posts : data.post ? [data.post] : [];
      for (const p of createdPosts) {
        await persistPostToFirestore(p);
      }
      setNotice({
        type: 'ok',
        text: `Generated ${createdPosts.length} localized Golden-Rule post(s) for ${agentId} (${data.usedNim ? 'NVIDIA NIM' : 'KB fallback'}) and logged to Firestore.`,
      });
      await loadOverview();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Generation failed' });
    } finally {
      setBusy(null);
    }
  };

  const handlePublishPost = async (post: SocialPost, scheduleType: 'now' | 'schedule') => {
    setBusy(`pub-${post.id}`);
    setNotice(null);
    try {
      const data = await authedFetch(`/api/jarvis-social/posts/${encodeURIComponent(post.id)}/publish`, {
        method: 'POST',
        body: JSON.stringify({ scheduleType }),
      });
      if (data.post) await persistPostToFirestore(data.post);
      setNotice({ type: 'ok', text: `ViralDashboard ${scheduleType === 'now' ? 'published' : 'scheduled'} post for ${post.account}.` });
      await loadOverview();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Publish failed' });
    } finally {
      setBusy(null);
    }
  };

  const handlePollPost = async (post: SocialPost) => {
    setBusy(`poll-${post.id}`);
    setNotice(null);
    try {
      const data = await authedFetch(`/api/jarvis-social/posts/${encodeURIComponent(post.id)}/status`);
      if (data.post) await persistPostToFirestore(data.post);
      setNotice({ type: 'ok', text: `Polled status for ${post.account}: ${data.post?.status || 'updated'}.` });
      await loadOverview();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Status poll failed' });
    } finally {
      setBusy(null);
    }
  };

  const handleSubmitInboxEnquiry = async () => {
    if (!inboxForm.question.trim()) return;
    setBusy('inbox-incoming');
    setNotice(null);
    try {
      const data = await authedFetch('/api/jarvis-social/inbox/incoming', {
        method: 'POST',
        body: JSON.stringify(inboxForm),
      });
      if (data.item) await persistInboxToFirestore(data.item);
      setInboxForm((prev) => ({ ...prev, question: '' }));
      setNotice({
        type: 'ok',
        text: data.item?.escalated
          ? `Lead logged & ESCALATED to owner (${data.item.escalationReason}). Golden-Rule draft prepared.`
          : `Lead logged to Firestore & Golden-Rule reply generated (${data.usedNim ? 'NVIDIA NIM' : 'KB'}).`,
      });
      await loadOverview();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Inbox reply generation failed' });
    } finally {
      setBusy(null);
    }
  };

  const handleDispatchReply = async (item: SocialInboxItem) => {
    setBusy(`reply-${item.id}`);
    setNotice(null);
    try {
      const data = await authedFetch(`/api/jarvis-social/inbox/${encodeURIComponent(item.id)}/reply`, {
        method: 'POST',
        body: JSON.stringify({ reply: item.suggestedReply }),
      });
      if (data.item) await persistInboxToFirestore(data.item);
      setNotice({ type: 'ok', text: `Dispatched reply to ${item.customerName} (${data.dispatchedVia}).` });
      await loadOverview();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Reply dispatch failed' });
    } finally {
      setBusy(null);
    }
  };

  const handleBuildQrCard = async () => {
    setBusy('qr-build');
    setNotice(null);
    try {
      const data: QrRoutingCard = await authedFetch('/api/jarvis-social/qr-routing', {
        method: 'POST',
        body: JSON.stringify(qrForm),
      });
      setQrCard(data);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'QR build failed' });
    } finally {
      setBusy(null);
    }
  };

  const handleRunMonitorTick = async () => {
    setBusy('monitor-tick');
    setNotice(null);
    try {
      const data = await authedFetch('/api/jarvis-social/cron/monitor', { method: 'POST' });
      if (data.log) await persistMonitorLogToFirestore(data.log);
      setNotice({ type: 'ok', text: data.summary || '24/7 Monitor tick completed.' });
      await loadOverview();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Monitor tick failed' });
    } finally {
      setBusy(null);
    }
  };

  const handleReindexNim = async () => {
    setBusy('reindex-nim');
    setNotice(null);
    try {
      const data = await authedFetch('/api/jarvis-social/cron/reindex', { method: 'POST' });
      setNotice({
        type: 'ok',
        text: `Synced ${data.syncedSites ?? 9} brand websites & indexed ${data.embeddedChunks ?? 0} chunks with NVIDIA NIM.`,
      });
      await loadOverview();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'NIM re-index failed' });
    } finally {
      setBusy(null);
    }
  };

  const handleRunPriorityPostingCycle = async () => {
    setBusy('priority-cycle');
    setNotice(null);
    try {
      const data = await authedFetch('/api/jarvis-social/cron/post', {
        method: 'POST',
        body: JSON.stringify({ slotLabel: selectedSlot }),
      });
      const created: SocialPost[] = Array.isArray(data.posts) ? data.posts : [];
      for (const p of created) {
        await persistPostToFirestore(p);
      }
      setNotice({
        type: 'ok',
        text: `Priority posting cycle completed for ${selectedSlot}: generated ${created.length} localized posts and persisted all to Firestore.`,
      });
      await loadOverview();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Priority cycle failed' });
    } finally {
      setBusy(null);
    }
  };

  const tabs: Array<{ id: TabId; label: string; icon: typeof Users }> = [
    { id: 'roster', label: 'Agents Roster (14)', icon: Users },
    { id: 'countries', label: 'Per-Country Views', icon: Globe2 },
    { id: 'calendar', label: 'Content Calendar (3/day)', icon: Calendar },
    { id: 'inbox', label: 'Unified Inbox & QR', icon: Inbox },
    { id: 'monitor', label: '24/7 Monitor Feed', icon: Activity },
    { id: 'settings', label: 'Settings & Deploy', icon: Settings },
  ];

  // Merge live server state with hydrated Firestore records so saved configs/posts/leads survive restarts
  const mergedAgents: SocialAgent[] = (overview?.agents || []).map((ag) => {
    const saved = firestoreHydrated.agents[ag.id];
    if (!saved) return ag;
    return {
      ...ag,
      accountHandle: saved.accountHandle || ag.accountHandle,
      viralDashboardAccountId: saved.viralDashboardAccountId || ag.viralDashboardAccountId,
      viralDashboardBrandId: saved.viralDashboardBrandId || ag.viralDashboardBrandId,
      countryConfirmed: saved.countryConfirmed ?? ag.countryConfirmed,
      status: saved.status || ag.status,
      phone: saved.phone || ag.phone,
      city: saved.city || ag.city,
    };
  });

  const mergedPosts: SocialPost[] = (() => {
    const map = new Map<string, SocialPost>();
    for (const p of firestoreHydrated.posts) map.set(p.id, p);
    for (const p of overview?.posts || []) map.set(p.id, p);
    return Array.from(map.values()).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  })();

  const mergedInbox: SocialInboxItem[] = (() => {
    const map = new Map<string, SocialInboxItem>();
    for (const i of firestoreHydrated.inbox) map.set(i.id, i);
    for (const i of overview?.inbox || []) map.set(i.id, i);
    return Array.from(map.values()).sort((a, b) => {
      if (a.escalated !== b.escalated) return a.escalated ? -1 : 1;
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });
  })();

  const filteredInbox = mergedInbox.filter((item) => {
    if (inboxFilter === 'escalated') return item.escalated;
    if (inboxFilter === 'open') return item.status === 'open';
    if (inboxFilter === 'replied') return item.status === 'replied';
    return true;
  });

  const escalatedCount = mergedInbox.filter((i) => i.escalated && i.status !== 'resolved').length;

  const mergedMonitorLogs: SocialMonitorLog[] = (() => {
    const map = new Map<string, SocialMonitorLog>();
    for (const l of firestoreHydrated.logs) map.set(l.id, l);
    for (const l of overview?.monitorLogs || []) map.set(l.id, l);
    return Array.from(map.values()).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  })();

  const postingAgents = mergedAgents.filter((a) => a.role === 'posting');
  const activeCountryProfile = overview?.countries?.[selectedCountry];
  const originUrl =
    typeof window !== 'undefined' && window.location.origin.startsWith('https://')
      ? window.location.origin
      : 'https://jarvis.mcpyourschool.uk';

  return (
    <div className="flex-1 overflow-y-auto p-6 max-w-7xl mx-auto w-full space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center"
            style={{ background: 'var(--color-accent-subtle)', color: 'var(--color-accent)' }}
          >
            <Sparkles size={20} />
          </div>
          <div>
            <h1 className="text-xl font-semibold" style={{ color: 'var(--color-text)' }}>
              Jarvis Social — Multi-Agent Platform
            </h1>
            <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
              12 Isolated Posting Agents (3×/day) · 24/7 Monitor · 24/7 Engagement · Zimbabwe (USD), Mozambique (MZN/PT), South Africa (ZAR)
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={busy === 'overview'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border cursor-pointer"
            style={{
              borderColor: 'var(--color-border)',
              background: 'var(--color-bg-secondary)',
              color: 'var(--color-text)',
            }}
          >
            {busy === 'overview' ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
            Refresh
          </button>
        </div>
      </div>

      {/* Golden Rules Guardrail Strip */}
      <div
        className="rounded-xl px-4 py-3 border flex flex-wrap items-center justify-between gap-3"
        style={{ background: 'rgba(16, 185, 129, 0.07)', borderColor: 'rgba(16, 185, 129, 0.3)' }}
      >
        <div className="flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--color-text)' }}>
          <ShieldCheck size={16} className="text-emerald-500 shrink-0" />
          <span>
            Hard-Coded Golden Rules Active: Zero refunds · Zero free shipping · 9 Official Brand Websites Only · Strict ZW / MZ / ZA Isolation
          </span>
        </div>
        <div className="text-[11px] font-mono" style={{ color: 'var(--color-text-secondary)' }}>
          Firestore Synced: {firestoreCounts.agents} agents · {firestoreCounts.posts} posts · {firestoreCounts.inbox} leads · {firestoreCounts.logs} logs
        </div>
      </div>

      {notice && (
        <div
          className="rounded-lg px-4 py-3 text-xs border flex items-center justify-between gap-3"
          style={{
            background: notice.type === 'ok' ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)',
            borderColor: notice.type === 'ok' ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)',
            color: 'var(--color-text)',
          }}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b pb-3" style={{ borderColor: 'var(--color-border)' }}>
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer"
              style={{
                background: active ? 'var(--color-accent)' : 'var(--color-bg-secondary)',
                color: active ? '#fff' : 'var(--color-text-secondary)',
                border: active ? '1px solid transparent' : '1px solid var(--color-border)',
              }}
            >
              <tab.icon size={14} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: AGENTS ROSTER */}
      {activeTab === 'roster' && overview && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold" style={{ color: 'var(--color-text)' }}>
                14 Dedicated Agents (One Agent Per Surface — Never Cross-Post)
              </h2>
              <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                Confirm each account&apos;s country and link its ViralDashboard Brand & Account IDs.
              </p>
            </div>
            <button
              type="button"
              disabled={busy === 'sync-all-agents'}
              onClick={() => void handleSyncAllAgentsToFirestore()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer disabled:opacity-50"
              style={{
                borderColor: 'var(--color-border)',
                background: 'var(--color-bg-secondary)',
                color: 'var(--color-text)',
              }}
            >
              {busy === 'sync-all-agents' ? <Loader2 size={13} className="animate-spin" /> : <Database size={13} />}
              Sync Roster to Firestore
            </button>
          </div>

          {/* Country Auto-Inference Helper */}
          <div
            className="rounded-xl p-4 border space-y-3"
            style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border)' }}
          >
            <div className="text-xs font-semibold flex items-center gap-1.5" style={{ color: 'var(--color-text)' }}>
              <Search size={14} style={{ color: 'var(--color-accent)' }} />
              Country / Location Identifier (Auto-Infer from Page Metadata)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              <input
                type="text"
                placeholder="Page Name (e.g. Dragon Fruit MZ)"
                value={inferInput.pageName}
                onChange={(e) => setInferInput((p) => ({ ...p, pageName: e.target.value }))}
                className="px-2.5 py-1.5 rounded-lg text-xs border outline-none"
                style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
              />
              <input
                type="text"
                placeholder="Handle (@handle)"
                value={inferInput.handle}
                onChange={(e) => setInferInput((p) => ({ ...p, handle: e.target.value }))}
                className="px-2.5 py-1.5 rounded-lg text-xs border outline-none"
                style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
              />
              <input
                type="text"
                placeholder="Phone (+263 / +258 / +27)"
                value={inferInput.phone}
                onChange={(e) => setInferInput((p) => ({ ...p, phone: e.target.value }))}
                className="px-2.5 py-1.5 rounded-lg text-xs border outline-none"
                style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
              />
              <input
                type="text"
                placeholder="Website or City"
                value={inferInput.location}
                onChange={(e) => setInferInput((p) => ({ ...p, location: e.target.value }))}
                className="px-2.5 py-1.5 rounded-lg text-xs border outline-none"
                style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
              />
              <button
                type="button"
                disabled={busy === 'infer'}
                onClick={() => void handleInferCountry()}
                className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--color-accent)', color: '#fff' }}
              >
                {busy === 'infer' ? 'Detecting...' : 'Identify Country'}
              </button>
            </div>
            {inferResult && (
              <div className="text-xs px-3 py-2 rounded-lg border" style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}>
                Detected: <strong>{inferResult.countryCode}</strong> ({inferResult.confidence} confidence)
                {Array.isArray(inferResult.reasons) && inferResult.reasons.length > 0 ? ` — ${inferResult.reasons.join(' · ')}` : ''}
              </div>
            )}
          </div>

          {/* Agent Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {mergedAgents.map((ag) => {
              const isEditing = editingAgent?.id === ag.id;
              const draft = isEditing ? editingAgent : ag;
              return (
                <div
                  key={ag.id}
                  className="rounded-xl p-4 border space-y-3 flex flex-col justify-between"
                  style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border)' }}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                          {ag.name}
                        </div>
                        <div className="text-[11px] font-mono" style={{ color: 'var(--color-text-tertiary)' }}>
                          {ag.id} · {ag.platform} · {ag.role === 'posting' ? `${ag.postsPerDay ?? 3}×/day` : '24/7 Always-On'}
                        </div>
                      </div>
                      <span
                        className="text-[10px] font-mono uppercase px-2 py-0.5 rounded border"
                        style={{
                          background: ag.countryConfirmed ? 'rgba(16,185,129,0.12)' : 'rgba(245,158,11,0.14)',
                          borderColor: ag.countryConfirmed ? 'rgba(16,185,129,0.35)' : 'rgba(245,158,11,0.4)',
                          color: ag.countryConfirmed ? '#10b981' : '#f59e0b',
                        }}
                      >
                        {ag.countryCode} {ag.countryConfirmed ? '✓ Confirmed' : 'Confirm?'}
                      </span>
                    </div>

                    {isEditing ? (
                      <div className="space-y-2 text-xs">
                        <input
                          type="text"
                          value={draft.accountHandle}
                          onChange={(e) => setEditingAgent({ ...draft, accountHandle: e.target.value })}
                          placeholder="Account / Page Handle"
                          className="w-full px-2.5 py-1.5 rounded border outline-none"
                          style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={draft.viralDashboardBrandId}
                            onChange={(e) => setEditingAgent({ ...draft, viralDashboardBrandId: e.target.value })}
                            placeholder="VD Brand ID"
                            className="px-2.5 py-1.5 rounded border outline-none font-mono"
                            style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                          />
                          <input
                            type="text"
                            value={draft.viralDashboardAccountId}
                            onChange={(e) => setEditingAgent({ ...draft, viralDashboardAccountId: e.target.value })}
                            placeholder="VD Account ID"
                            className="px-2.5 py-1.5 rounded border outline-none font-mono"
                            style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <select
                            value={draft.countryCode}
                            disabled={draft.role !== 'posting'}
                            onChange={(e) => setEditingAgent({ ...draft, countryCode: e.target.value as CountryCode })}
                            className="px-2.5 py-1.5 rounded border outline-none"
                            style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                          >
                            <option value="ZW">Zimbabwe (ZW · USD)</option>
                            <option value="MZ">Mozambique (MZ · MZN)</option>
                            <option value="ZA">South Africa (ZA · ZAR)</option>
                            {draft.role !== 'posting' && <option value="ALL">ALL Countries</option>}
                          </select>
                          <select
                            value={draft.status}
                            onChange={(e) =>
                              setEditingAgent({ ...draft, status: e.target.value as 'active' | 'paused' | 'attention' })
                            }
                            className="px-2.5 py-1.5 rounded border outline-none"
                            style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                          >
                            <option value="active">Active</option>
                            <option value="paused">Paused</option>
                            <option value="attention">Needs Attention</option>
                          </select>
                        </div>
                        <label className="inline-flex items-center gap-2 cursor-pointer" style={{ color: 'var(--color-text-secondary)' }}>
                          <input
                            type="checkbox"
                            checked={draft.countryConfirmed}
                            onChange={(e) => setEditingAgent({ ...draft, countryConfirmed: e.target.checked })}
                          />
                          Owner confirmed country & localization
                        </label>
                      </div>
                    ) : (
                      <div className="text-xs space-y-1" style={{ color: 'var(--color-text-secondary)' }}>
                        <div>Handle: <strong style={{ color: 'var(--color-text)' }}>{ag.accountHandle}</strong></div>
                        <div>Locale: {ag.language} · {ag.currency} · {ag.timezone}</div>
                        <div>Phone / City: {ag.phone} · {ag.city}</div>
                        <div className="text-[11px] font-mono">
                          VD Brand: {ag.viralDashboardBrandId || 'Not linked'} · Acc: {ag.viralDashboardAccountId || 'Not linked'}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t" style={{ borderColor: 'var(--color-border)' }}>
                    {isEditing ? (
                      <>
                        <button
                          type="button"
                          disabled={busy === `save-${ag.id}`}
                          onClick={() => void handleSaveAgent(draft)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
                          style={{ background: 'var(--color-accent)', color: '#fff' }}
                        >
                          <Save size={12} /> Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingAgent(null)}
                          className="px-3 py-1.5 rounded-lg text-xs border cursor-pointer"
                          style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-secondary)' }}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => setEditingAgent(ag)}
                          className="px-2.5 py-1.5 rounded-lg text-xs border cursor-pointer"
                          style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                        >
                          Configure
                        </button>
                        {!ag.countryConfirmed && (
                          <button
                            type="button"
                            disabled={busy === `save-${ag.id}`}
                            onClick={() => void handleSaveAgent({ ...ag, countryConfirmed: true })}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
                            style={{ background: 'rgba(16,185,129,0.15)', color: '#10b981' }}
                          >
                            <CheckCircle2 size={12} /> Confirm {ag.countryCode}
                          </button>
                        )}
                        {ag.role === 'posting' && (
                          <button
                            type="button"
                            disabled={busy === `gen-${ag.id}-daily3`}
                            onClick={() => void handleGeneratePosts(ag.id, 'daily3')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50 ml-auto"
                            style={{ background: 'var(--color-accent-subtle)', color: 'var(--color-accent)' }}
                          >
                            {busy === `gen-${ag.id}-daily3` ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                            Generate 3×/Day
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: PER-COUNTRY VIEWS */}
      {activeTab === 'countries' && overview && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {(['ZW', 'MZ', 'ZA'] as CountryCode[]).map((code) => {
              const c = overview.countries[code];
              const active = selectedCountry === code;
              const countryAgents = mergedAgents.filter((a) => a.countryCode === code);
              const countryPosts = mergedPosts.filter((p) => p.country === code);
              const countryLeads = mergedInbox.filter((i) => i.country === code);
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => setSelectedCountry(code)}
                  className="text-left rounded-xl p-4 border transition-all cursor-pointer space-y-2"
                  style={{
                    background: active ? 'var(--color-accent-subtle)' : 'var(--color-bg-secondary)',
                    borderColor: active ? 'var(--color-accent)' : 'var(--color-border)',
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-base font-semibold" style={{ color: 'var(--color-text)' }}>
                      {c.name} ({c.code})
                    </span>
                    <span className="text-xs font-mono font-semibold" style={{ color: 'var(--color-accent)' }}>
                      {c.currency} ({c.currencySymbol})
                    </span>
                  </div>
                  <div className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                    {c.languageName} · {c.timezone} · {c.defaultCity}
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-mono pt-1" style={{ color: 'var(--color-text-tertiary)' }}>
                    <span>{countryAgents.length} agents</span>
                    <span>{countryPosts.length} posts</span>
                    <span>{countryLeads.length} enquiries</span>
                  </div>
                </button>
              );
            })}
          </div>

          {activeCountryProfile && (
            <div
              className="rounded-xl p-5 border space-y-4"
              style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold" style={{ color: 'var(--color-text)' }}>
                  {activeCountryProfile.name} Isolated Operations ({activeCountryProfile.currency})
                </h3>
                <span className="text-xs font-mono" style={{ color: 'var(--color-accent)' }}>
                  WhatsApp Default: {activeCountryProfile.defaultWhatsappNumber}
                </span>
              </div>
              <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                {activeCountryProfile.deliveryNote}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {activeCountryProfile.hashtags.map((tag) => (
                  <span
                    key={tag}
                    className="text-xs font-mono px-2 py-0.5 rounded border"
                    style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                  >
                    {tag}
                  </span>
                ))}
              </div>
              <div className="space-y-1.5">
                <div className="text-xs font-medium" style={{ color: 'var(--color-text)' }}>
                  Approved Official Brand Domains for {activeCountryProfile.name}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {activeCountryProfile.brandDomains.map((d) => (
                    <span
                      key={d}
                      className="text-[11px] font-mono px-2.5 py-1 rounded border"
                      style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text-secondary)' }}
                    >
                      https://{d}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: CONTENT CALENDAR (3/DAY) */}
      {activeTab === 'calendar' && overview && (
        <div className="space-y-5">
          <div
            className="rounded-xl p-5 border space-y-4"
            style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border)' }}
          >
            <h2 className="text-base font-semibold" style={{ color: 'var(--color-text)' }}>
              Generate Platform-Formatted Posts via NVIDIA NIM (3×/Day: 09:00 · 13:00 · 17:00)
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <select
                value={selectedAgentId}
                onChange={(e) => setSelectedAgentId(e.target.value)}
                className="px-3 py-2 rounded-lg text-xs border outline-none"
                style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
              >
                {postingAgents.map((ag) => (
                  <option key={ag.id} value={ag.id}>
                    {ag.name} ({ag.countryCode} · {ag.platform})
                  </option>
                ))}
              </select>
              <select
                value={selectedSlot}
                onChange={(e) => setSelectedSlot(e.target.value as '09:00' | '13:00' | '17:00')}
                className="px-3 py-2 rounded-lg text-xs border outline-none"
                style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
              >
                <option value="09:00">09:00 Morning Slot</option>
                <option value="13:00">13:00 Midday Slot</option>
                <option value="17:00">17:00 Afternoon Slot</option>
              </select>
              <input
                type="text"
                value={topicHint}
                onChange={(e) => setTopicHint(e.target.value)}
                placeholder="Optional product / campaign angle..."
                className="px-3 py-2 rounded-lg text-xs border outline-none md:col-span-2"
                style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy === `gen-${selectedAgentId}-single`}
                onClick={() => void handleGeneratePosts(selectedAgentId, 'single')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--color-accent)', color: '#fff' }}
              >
                {busy === `gen-${selectedAgentId}-single` ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                Generate {selectedSlot} Post
              </button>
              <button
                type="button"
                disabled={busy === `gen-${selectedAgentId}-daily3`}
                onClick={() => void handleGeneratePosts(selectedAgentId, 'daily3')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium border cursor-pointer disabled:opacity-50"
                style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg)', color: 'var(--color-text)' }}
              >
                {busy === `gen-${selectedAgentId}-daily3` ? <Loader2 size={13} className="animate-spin" /> : <Calendar size={13} />}
                Generate Full Day (09:00 + 13:00 + 17:00)
              </button>
              <button
                type="button"
                disabled={busy === 'priority-cycle'}
                onClick={() => void handleRunPriorityPostingCycle()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium border cursor-pointer disabled:opacity-50"
                style={{ borderColor: 'rgba(16,185,129,0.45)', background: 'rgba(16,185,129,0.1)', color: '#10b981' }}
              >
                {busy === 'priority-cycle' ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                Run Priority Cycle ({selectedSlot} Batch)
              </button>
            </div>
          </div>

          {/* Posts Feed */}
          <div className="space-y-3">
            {mergedPosts.length === 0 ? (
              <div
                className="rounded-xl border border-dashed p-8 text-center text-xs"
                style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-tertiary)' }}
              >
                No scheduled posts yet. Pick any of the 12 posting agents above to generate 3×/day localized posts.
              </div>
            ) : (
              mergedPosts.map((post) => {
                const spec = overview.platformSpecs[post.platform];
                return (
                  <div
                    key={post.id}
                    className="rounded-xl p-4 border space-y-3"
                    style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border)' }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                          {post.account}
                        </span>
                        <span className="text-[11px] font-mono px-2 py-0.5 rounded border" style={{ borderColor: 'var(--color-border)', color: 'var(--color-accent)' }}>
                          {post.country} · {post.platform} · {post.slotLabel}
                        </span>
                        <span className="text-[11px] font-mono" style={{ color: 'var(--color-text-tertiary)' }}>
                          {post.content.length}/{spec?.maxChars || 2000} chars · {post.mediaSpec}
                        </span>
                      </div>
                      <span
                        className="text-[11px] font-mono uppercase px-2 py-0.5 rounded"
                        style={{
                          background: post.status === 'published' ? 'rgba(16,185,129,0.14)' : post.status === 'failed' ? 'rgba(239,68,68,0.14)' : 'var(--color-bg-tertiary)',
                          color: post.status === 'published' ? '#10b981' : post.status === 'failed' ? '#ef4444' : 'var(--color-text-secondary)',
                        }}
                      >
                        {post.status}
                      </span>
                    </div>

                    {post.title && (
                      <div className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                        Title: {post.title}
                      </div>
                    )}

                    <div
                      className="text-xs whitespace-pre-wrap rounded-lg p-3 border"
                      style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                    >
                      {post.content}
                    </div>

                    {(post.lastError || (post as { error?: string }).error) && (
                      <div className="text-xs text-red-500">Error: {post.lastError || (post as { error?: string }).error}</div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busy === `pub-${post.id}`}
                        onClick={() =>
                          setConfirmState({
                            open: true,
                            title: 'Publish Post via ViralDashboard',
                            description: `Send this ${post.country} ${post.platform} post to ViralDashboard for ${post.account}?`,
                            confirmLabel: 'Publish Now',
                            onConfirm: () => handlePublishPost(post, 'now'),
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
                        style={{ background: 'var(--color-accent)', color: '#fff' }}
                      >
                        {busy === `pub-${post.id}` ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
                        Publish via ViralDashboard
                      </button>
                      <button
                        type="button"
                        disabled={busy === `pub-${post.id}`}
                        onClick={() =>
                          setConfirmState({
                            open: true,
                            title: 'Schedule Post via ViralDashboard',
                            description: `Schedule this post for ${post.slotLabel} (${post.country}) in ViralDashboard?`,
                            confirmLabel: 'Schedule Post',
                            onConfirm: () => handlePublishPost(post, 'schedule'),
                          })
                        }
                        className="px-3 py-1.5 rounded-lg text-xs border cursor-pointer disabled:opacity-50"
                        style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                      >
                        Schedule Slot
                      </button>
                      {post.externalPostId && (
                        <button
                          type="button"
                          disabled={busy === `poll-${post.id}`}
                          onClick={() => void handlePollPost(post)}
                          className="px-3 py-1.5 rounded-lg text-xs border cursor-pointer disabled:opacity-50"
                          style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-secondary)' }}
                        >
                          Poll Status
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 4: UNIFIED INBOX & QR CALL ROUTER */}
      {activeTab === 'inbox' && overview && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left 2 cols: Unified Inbox + NIM Golden-Rule Assistant */}
          <div className="lg:col-span-2 space-y-5">
            <div
              className="rounded-xl p-5 border space-y-3"
              style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border)' }}
            >
              <h2 className="text-base font-semibold" style={{ color: 'var(--color-text)' }}>
                24/7 Engagement Agent — Log Lead & Generate Golden-Rule Reply
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <select
                  value={inboxForm.channel}
                  onChange={(e) => setInboxForm((p) => ({ ...p, channel: e.target.value }))}
                  className="px-3 py-2 rounded-lg text-xs border outline-none"
                  style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                >
                  {CHANNEL_OPTIONS.map((ch) => (
                    <option key={ch.value} value={ch.value}>
                      {ch.label}
                    </option>
                  ))}
                </select>
                <select
                  value={inboxForm.country}
                  onChange={(e) => setInboxForm((p) => ({ ...p, country: e.target.value as CountryCode }))}
                  className="px-3 py-2 rounded-lg text-xs border outline-none"
                  style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                >
                  <option value="ZA">South Africa (ZA · English · ZAR)</option>
                  <option value="ZW">Zimbabwe (ZW · English · USD)</option>
                  <option value="MZ">Mozambique (MZ · Português · MZN)</option>
                </select>
                <input
                  type="text"
                  placeholder="Customer Name"
                  value={inboxForm.customerName}
                  onChange={(e) => setInboxForm((p) => ({ ...p, customerName: e.target.value }))}
                  className="px-3 py-2 rounded-lg text-xs border outline-none"
                  style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                />
                <input
                  type="text"
                  placeholder="Contact (Phone / Email / Handle)"
                  value={inboxForm.contact}
                  onChange={(e) => setInboxForm((p) => ({ ...p, contact: e.target.value }))}
                  className="px-3 py-2 rounded-lg text-xs border outline-none"
                  style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                />
              </div>
              <textarea
                rows={3}
                placeholder="Customer message, comment, DM, or Dialora/QR call transcript..."
                value={inboxForm.question}
                onChange={(e) => setInboxForm((p) => ({ ...p, question: e.target.value }))}
                className="w-full rounded-lg p-3 text-xs border outline-none"
                style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
              />
              <button
                type="button"
                disabled={!inboxForm.question.trim() || busy === 'inbox-incoming'}
                onClick={() => void handleSubmitInboxEnquiry()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--color-accent)', color: '#fff' }}
              >
                {busy === 'inbox-incoming' ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                Log Lead & Draft Golden-Rule Reply
              </button>
            </div>

            {/* Priority Triage Filter Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: `All (${mergedInbox.length})` },
                    { id: 'escalated', label: `Priority Escalated (${escalatedCount})` },
                    { id: 'open', label: 'Open' },
                    { id: 'replied', label: 'Replied' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setInboxFilter(f.id)}
                    className="px-3 py-1 rounded-lg text-xs font-medium border cursor-pointer"
                    style={{
                      background:
                        inboxFilter === f.id
                          ? f.id === 'escalated'
                            ? 'rgba(239,68,68,0.18)'
                            : 'var(--color-accent-subtle)'
                          : 'var(--color-bg-secondary)',
                      borderColor:
                        inboxFilter === f.id
                          ? f.id === 'escalated'
                            ? 'rgba(239,68,68,0.5)'
                            : 'var(--color-accent)'
                          : 'var(--color-border)',
                      color:
                        inboxFilter === f.id && f.id === 'escalated'
                          ? '#ef4444'
                          : 'var(--color-text)',
                    }}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Inbox Thread List */}
            <div className="space-y-3">
              {filteredInbox.length === 0 ? (
                <div
                  className="rounded-xl border border-dashed p-8 text-center text-xs"
                  style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-tertiary)' }}
                >
                  Unified inbox is ready across Facebook, Instagram, Email, WhatsApp (Cloud + QR), and Dialora / QR calls.
                </div>
              ) : (
                filteredInbox.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl p-4 border space-y-2.5"
                    style={{
                      background: 'var(--color-bg-secondary)',
                      borderColor: item.escalated ? 'rgba(239,68,68,0.45)' : 'var(--color-border)',
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs">
                        <strong style={{ color: 'var(--color-text)' }}>{item.customerName}</strong>
                        <span className="font-mono text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                          {item.contact} · {item.sourceLabel} · {item.country}
                        </span>
                      </div>
                      <span
                        className="text-[10px] font-mono uppercase px-2 py-0.5 rounded"
                        style={{
                          background: item.escalated ? 'rgba(239,68,68,0.15)' : item.status === 'replied' ? 'rgba(16,185,129,0.15)' : 'var(--color-bg-tertiary)',
                          color: item.escalated ? '#ef4444' : item.status === 'replied' ? '#10b981' : 'var(--color-text-secondary)',
                        }}
                      >
                        {item.escalated ? 'ESCALATED TO OWNER' : item.status}
                      </span>
                    </div>
                    {item.escalationReason && (
                      <div className="text-xs text-red-500 flex items-center gap-1.5">
                        <AlertTriangle size={13} /> Escalation trigger: {item.escalationReason}
                      </div>
                    )}
                    <div className="text-xs p-2.5 rounded border" style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}>
                      <strong>Question:</strong> {item.question}
                    </div>
                    <div className="text-xs p-2.5 rounded border" style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text-secondary)' }}>
                      <strong style={{ color: 'var(--color-accent)' }}>Golden-Rule Reply:</strong> {item.sentReply || item.suggestedReply}
                    </div>
                    {item.status !== 'replied' && (
                      <button
                        type="button"
                        disabled={busy === `reply-${item.id}`}
                        onClick={() =>
                          setConfirmState({
                            open: true,
                            title: 'Dispatch Customer Reply',
                            description: `Send this Golden-Rule verified reply to ${item.customerName} via ${item.sourceLabel}?`,
                            confirmLabel: 'Send Reply',
                            onConfirm: () => handleDispatchReply(item),
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
                        style={{ background: 'var(--color-accent)', color: '#fff' }}
                      >
                        <Send size={12} /> Send Reply (AnyChat / Dialora)
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Right col: WhatsApp QR Call Router */}
          <div
            className="rounded-xl p-5 border space-y-4 h-fit"
            style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border)' }}
          >
            <div className="flex items-center gap-2">
              <QrCode size={18} style={{ color: 'var(--color-accent)' }} />
              <h2 className="text-base font-semibold" style={{ color: 'var(--color-text)' }}>
                QR Call Router (WhatsApp Default)
              </h2>
            </div>
            <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
              Generates a localized <code className="font-mono">wa.me</code> QR code tagged as <code className="font-mono">&quot;QR call&quot;</code>, plus an optional Dialora Voice AI call link.
            </p>
            <div className="space-y-2.5 text-xs">
              <select
                value={qrForm.country}
                onChange={(e) => {
                  const code = e.target.value as CountryCode;
                  const defPhone = overview.countries[code]?.defaultWhatsappNumber || '+27 83 447 4639';
                  setQrForm((p) => ({ ...p, country: code, whatsappNumber: defPhone }));
                }}
                className="w-full px-3 py-2 rounded-lg border outline-none"
                style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
              >
                <option value="ZA">South Africa (ZA)</option>
                <option value="ZW">Zimbabwe (ZW)</option>
                <option value="MZ">Mozambique (MZ · Português)</option>
              </select>
              <input
                type="text"
                value={qrForm.whatsappNumber}
                onChange={(e) => setQrForm((p) => ({ ...p, whatsappNumber: e.target.value }))}
                placeholder="WhatsApp Number (+27 83 447 4639)"
                className="w-full px-3 py-2 rounded-lg border outline-none font-mono"
                style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
              />
              <input
                type="url"
                value={qrForm.dialoraCallUrl}
                onChange={(e) => setQrForm((p) => ({ ...p, dialoraCallUrl: e.target.value }))}
                placeholder="Optional Dialora Call Link (https://...)"
                className="w-full px-3 py-2 rounded-lg border outline-none"
                style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
              />
              <button
                type="button"
                disabled={busy === 'qr-build'}
                onClick={() => void handleBuildQrCard()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg font-medium cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--color-accent)', color: '#fff' }}
              >
                {busy === 'qr-build' ? <Loader2 size={13} className="animate-spin" /> : <QrCode size={13} />}
                Generate QR Call Card
              </button>
            </div>

            {qrCard && (
              <div
                className="rounded-lg p-4 border text-center space-y-3"
                style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              >
                <img src={qrCard.qrDataUrl} alt={`QR call for ${qrCard.countryName}`} className="mx-auto w-44 h-44 rounded-lg bg-white p-2" />
                <div className="text-xs font-medium" style={{ color: 'var(--color-text)' }}>
                  {qrCard.countryName} · {qrCard.whatsappNumber}
                </div>
                <div className="text-[11px] font-mono" style={{ color: 'var(--color-text-tertiary)' }}>
                  Source Tag: {qrCard.sourceTag}
                </div>
                <div className="flex flex-col gap-1.5">
                  <a
                    href={qrCard.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium"
                    style={{ background: '#25D366', color: '#fff' }}
                  >
                    Open WhatsApp Link
                  </a>
                  {qrCard.dialoraCallUrl && (
                    <a
                      href={qrCard.dialoraCallUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border"
                      style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                    >
                      <PhoneCall size={12} /> Open Dialora Call Link
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: 24/7 MONITOR FEED */}
      {activeTab === 'monitor' && overview && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold" style={{ color: 'var(--color-text)' }}>
                24/7 Monitor Agent Feed & Daily Owner Summary
              </h2>
              <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                Watches post delivery, failures, escalations, ViralDashboard, AnyChat, Dialora, and Manus AI webhooks.
              </p>
            </div>
            <button
              type="button"
              disabled={busy === 'monitor-tick'}
              onClick={() => void handleRunMonitorTick()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
              style={{ background: 'var(--color-accent)', color: '#fff' }}
            >
              {busy === 'monitor-tick' ? <Loader2 size={13} className="animate-spin" /> : <Activity size={13} />}
              Run Monitor Tick & Daily Summary
            </button>
          </div>

          <div className="space-y-2">
            {mergedMonitorLogs.length === 0 ? (
              <div
                className="rounded-xl border border-dashed p-8 text-center text-xs"
                style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-tertiary)' }}
              >
                No monitor events yet. Click &quot;Run Monitor Tick &amp; Daily Summary&quot; above.
              </div>
            ) : (
              mergedMonitorLogs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-lg px-4 py-3 border flex flex-wrap items-center justify-between gap-2 text-xs"
                  style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border)' }}
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className="text-[10px] font-mono uppercase px-2 py-0.5 rounded"
                      style={{
                        background:
                          log.severity === 'critical'
                            ? 'rgba(239,68,68,0.15)'
                            : log.severity === 'warning'
                              ? 'rgba(245,158,11,0.15)'
                              : 'rgba(16,185,129,0.14)',
                        color:
                          log.severity === 'critical'
                            ? '#ef4444'
                            : log.severity === 'warning'
                              ? '#f59e0b'
                              : '#10b981',
                      }}
                    >
                      {log.severity}
                    </span>
                    <span className="font-mono text-[11px]" style={{ color: 'var(--color-accent)' }}>
                      [{log.country}] {log.category}
                    </span>
                    <span style={{ color: 'var(--color-text)' }}>{log.summary}</span>
                  </div>
                  <span className="text-[11px] font-mono" style={{ color: 'var(--color-text-tertiary)' }}>
                    {new Date(log.createdAt).toLocaleString()}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 6: SETTINGS & DEPLOY */}
      {activeTab === 'settings' && overview && (
        <div className="space-y-6">
          {/* Golden Rules + Knowledge Re-Index */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div
              className="rounded-xl p-5 border space-y-3"
              style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border)' }}
            >
              <h3 className="text-base font-semibold flex items-center gap-2" style={{ color: 'var(--color-text)' }}>
                <ShieldCheck size={17} className="text-emerald-500" />
                Hard-Coded 7 Golden Rules (Enforced Server-Side)
              </h3>
              <ul className="space-y-2 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                {overview.goldenRules.map((r, i) => (
                  <li key={i} className="p-2 rounded border" style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)' }}>
                    {r}
                  </li>
                ))}
              </ul>
            </div>

            <div
              className="rounded-xl p-5 border space-y-4"
              style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold" style={{ color: 'var(--color-text)' }}>
                  Server-Side Secrets & NIM Knowledge Index
                </h3>
                <button
                  type="button"
                  disabled={busy === 'reindex-nim'}
                  onClick={() => void handleReindexNim()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--color-accent)', color: '#fff' }}
                >
                  {busy === 'reindex-nim' ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                  Re-index 9 Sites (NIM)
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {Object.entries(overview.secretsStatus).map(([key, ready]) => (
                  <div
                    key={key}
                    className="flex items-center justify-between px-3 py-2 rounded-lg border text-xs font-mono"
                    style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                  >
                    <span style={{ color: 'var(--color-text)' }}>{key}</span>
                    <span style={{ color: ready ? '#10b981' : '#f59e0b' }}>{ready ? 'SET' : 'MISSING'}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-1.5 pt-2 border-t" style={{ borderColor: 'var(--color-border)' }}>
                <div className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                  Signed Inbound Webhook URLs
                </div>
                {[
                  { label: 'ViralDashboard', path: overview.webhooks.viraldashboard },
                  { label: 'AnyChat.one', path: overview.webhooks.anychat },
                  { label: 'Dialora Voice', path: overview.webhooks.dialora },
                  { label: 'Manus AI v2', path: '/webhooks/manus' },
                ].map((wh) => {
                  const full = `${originUrl}${wh.path}`;
                  return (
                    <div
                      key={wh.label}
                      className="flex items-center justify-between gap-2 px-3 py-1.5 rounded border text-xs"
                      style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
                    >
                      <span className="font-medium shrink-0" style={{ color: 'var(--color-text-secondary)' }}>
                        {wh.label}:
                      </span>
                      <code className="font-mono truncate flex-1" style={{ color: 'var(--color-text)' }}>
                        {full}
                      </code>
                      <button
                        type="button"
                        onClick={() => void copyText(wh.label, full)}
                        className="p-1 cursor-pointer"
                        style={{ color: 'var(--color-text-secondary)' }}
                      >
                        {copiedId === wh.label ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Cloud Run + Cloud Scheduler + Cloudflare Commands */}
          <div
            className="rounded-xl p-5 border space-y-3"
            style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border)' }}
          >
            <div className="flex items-center gap-2">
              <Cloud size={17} style={{ color: 'var(--color-accent)' }} />
              <h3 className="text-base font-semibold" style={{ color: 'var(--color-text)' }}>
                Cloud Run (min-instances=1) · Cloud Scheduler · Cloudflare (jarvis.mcpyourschool.uk)
              </h3>
            </div>
            {[
              {
                id: 'cloud-run',
                label: 'Deploy to Cloud Run (min-instances=1, port 8080)',
                cmd: 'gcloud run deploy jarvis-social --source . --region us-central1 --port 8080 --min-instances 1 --allow-unauthenticated',
              },
              {
                id: 'sched-post',
                label: 'Cloud Scheduler — 3×/Day Posting Cron (09:00, 13:00, 17:00)',
                cmd: 'gcloud scheduler jobs create http jarvis-social-posts --schedule="0 9,13,17 * * *" --time-zone="Africa/Johannesburg" --uri="https://jarvis.mcpyourschool.uk/api/jarvis-social/cron/post" --http-method=POST --headers="X-App-Api-Key=<APP_API_KEY>,Content-Type=application/json" --message-body=\'{"slotLabel":"09:00"}\'',
              },
              {
                id: 'sched-monitor',
                label: 'Cloud Scheduler — 24/7 Monitor & Daily Owner Summary (Every 15 min)',
                cmd: 'gcloud scheduler jobs create http jarvis-social-monitor --schedule="*/15 * * * *" --uri="https://jarvis.mcpyourschool.uk/api/jarvis-social/cron/monitor" --http-method=POST --headers="X-App-Api-Key=<APP_API_KEY>"',
              },
            ].map((item) => (
              <div
                key={item.id}
                className="rounded-lg p-3 border space-y-1.5"
                style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium" style={{ color: 'var(--color-text)' }}>
                    {item.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText(item.id, item.cmd)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] border cursor-pointer"
                    style={{ borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
                  >
                    {copiedId === item.id ? <Check size={11} className="text-emerald-500" /> : <Copy size={11} />}
                    Copy
                  </button>
                </div>
                <pre className="text-[11px] font-mono overflow-x-auto whitespace-pre-wrap" style={{ color: 'var(--color-text-secondary)' }}>
                  {item.cmd}
                </pre>
              </div>
            ))}
          </div>
        </div>
      )}

      {confirmState && (
        <ConfirmActionModal
          open={confirmState.open}
          title={confirmState.title}
          description={confirmState.description}
          confirmLabel={confirmState.confirmLabel}
          destructive={confirmState.destructive}
          onCancel={() => setConfirmState(null)}
          onConfirm={async () => {
            const fn = confirmState.onConfirm;
            setConfirmState(null);
            await fn();
          }}
        />
      )}
    </div>
  );
}
