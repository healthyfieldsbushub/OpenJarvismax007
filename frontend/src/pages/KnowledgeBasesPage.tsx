import { useState, useEffect, useCallback } from 'react';
import {
  collection,
  addDoc,
  onSnapshot,
  query,
  orderBy,
} from 'firebase/firestore';
import {
  BookOpen,
  RefreshCw,
  Search,
  Plus,
  ExternalLink,
  Trash2,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Clock,
} from 'lucide-react';
import { getBase } from '../lib/api';
import { ownerFetch } from '../lib/ownerSession';
import { db, OperationType, handleFirestoreError } from '../lib/firebase';
import { useAuth } from '../lib/AuthContext';

interface KnowledgeBaseSummary {
  id: string;
  url: string;
  domain: string;
  title: string;
  category: string;
  description: string;
  status: 'ready' | 'synced' | 'error';
  lastSyncedAt: string | null;
  httpStatus: number | null;
  error: string | null;
  chunkCount: number;
  preview?: string;
}

interface SearchHit {
  id: string;
  kbId: string;
  title: string;
  url: string;
  content: string;
  score: number;
}

export function KnowledgeBasesPage() {
  const { user, authReady } = useAuth();
  const [items, setItems] = useState<KnowledgeBaseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [newUrl, setNewUrl] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [adding, setAdding] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);

  const [cloudUrls, setCloudUrls] = useState<string[]>([]);

  const loadList = useCallback(async () => {
    try {
      const res = await ownerFetch(`${getBase()}/api/knowledge-bases`);
      if (!res.ok) throw new Error('Failed to load knowledge bases');
      const data = await res.json();
      setItems(data.knowledgeBases || []);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to fetch knowledge bases');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  // Listen to user's saved knowledge base URLs in Firestore
  useEffect(() => {
    if (!authReady || !user) {
      setCloudUrls([]);
      return;
    }
    const path = `users/${user.uid}/knowledgeBases`;
    const q = query(collection(db, 'users', user.uid, 'knowledgeBases'), orderBy('createdAt', 'desc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setCloudUrls(snap.docs.map((d) => String(d.data().url || '')).filter(Boolean));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path),
    );
    return () => unsub();
  }, [authReady, user]);

  const handleSyncOne = async (id: string) => {
    setSyncingId(id);
    setError(null);
    try {
      const res = await ownerFetch(`${getBase()}/api/knowledge-bases/${encodeURIComponent(id)}/sync`, {
        method: 'POST',
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || 'Sync failed');
      }
      await loadList();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setSyncingId(null);
    }
  };

  const handleSyncAll = async () => {
    setSyncingAll(true);
    setError(null);
    try {
      const res = await ownerFetch(`${getBase()}/api/knowledge-bases/sync-all`, { method: 'POST' });
      if (!res.ok) throw new Error('Bulk sync failed');
      const data = await res.json();
      setItems(data.knowledgeBases || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Bulk sync failed');
    } finally {
      setSyncingAll(false);
    }
  };

  const handleAddUrl = async () => {
    if (!newUrl.trim()) return;
    setAdding(true);
    setError(null);
    try {
      const res = await ownerFetch(`${getBase()}/api/knowledge-bases`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: newUrl.trim(),
          title: newTitle.trim() || undefined,
          category: newCategory.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not add URL');

      if (user && !cloudUrls.includes(data.url)) {
        const path = `users/${user.uid}/knowledgeBases`;
        const now = new Date().toISOString();
        try {
          await addDoc(collection(db, 'users', user.uid, 'knowledgeBases'), {
            uid: user.uid,
            url: String(data.url).slice(0, 500),
            domain: String(data.domain).slice(0, 253),
            title: String(data.title).slice(0, 200),
            summary: String(data.description || '').slice(0, 2000),
            status: 'ready',
            chunkCount: Number(data.chunkCount || 1),
            createdAt: now,
            updatedAt: now,
          });
        } catch (fsErr) {
          handleFirestoreError(fsErr, OperationType.CREATE, path);
        }
      }

      setNewUrl('');
      setNewTitle('');
      setNewCategory('');
      await loadList();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not add URL');
    } finally {
      setAdding(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await ownerFetch(`${getBase()}/api/knowledge-bases/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await loadList();
    } catch {
      // ignore
    }
  };

  const handleSearch = async () => {
    if (!searchQuery.trim()) {
      setSearchResults([]);
      return;
    }
    setSearching(true);
    try {
      const res = await ownerFetch(`${getBase()}/api/knowledge-bases/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: searchQuery.trim(), topK: 8 }),
      });
      const data = await res.json();
      setSearchResults(data.results || []);
    } finally {
      setSearching(false);
    }
  };

  const totalChunks = items.reduce((sum, item) => sum + item.chunkCount, 0);

  return (
    <div className="flex-1 overflow-y-auto px-6 py-8">
      <div className="max-w-6xl mx-auto flex flex-col gap-5">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <BookOpen size={18} style={{ color: 'var(--color-accent)' }} />
              <h1 className="text-lg font-semibold" style={{ color: 'var(--color-text)' }}>
                Company Knowledge Bases
              </h1>
            </div>
            <p className="text-xs mt-1" style={{ color: 'var(--color-text-secondary)' }}>
              {items.length} website sources ({totalChunks} indexed chunks) automatically available to Chat &amp; Deep Research.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleSyncAll()}
            disabled={syncingAll}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium cursor-pointer"
            style={{ background: 'var(--color-accent)', color: '#fff', opacity: syncingAll ? 0.6 : 1 }}
          >
            <RefreshCw size={13} className={syncingAll ? 'animate-spin' : ''} />
            {syncingAll ? 'Crawling All Sites…' : 'Sync All Websites Live'}
          </button>
        </header>

        {error && (
          <div className="text-xs px-4 py-2.5 rounded-lg" style={{ background: 'rgba(239,68,68,0.1)', color: 'var(--color-error)' }}>
            {error}
          </div>
        )}

        {/* Search & Add URL row */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="hud-panel p-4 flex flex-col gap-2.5">
            <div className="text-xs font-semibold">Search Indexed Knowledge Bases</div>
            <div className="flex gap-2">
              <div
                className="flex-1 flex items-center gap-2 px-3 py-2 rounded-lg"
                style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
              >
                <Search size={13} style={{ color: 'var(--color-text-tertiary)' }} />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSearch();
                  }}
                  placeholder="Search dragon fruit, ProAgri CRM, nutra, BusinessOS…"
                  className="flex-1 bg-transparent outline-none text-xs"
                  style={{ color: 'var(--color-text)' }}
                />
              </div>
              <button
                type="button"
                onClick={() => void handleSearch()}
                disabled={searching}
                className="px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer"
                style={{ background: 'var(--color-accent)', color: '#fff' }}
              >
                {searching ? 'Searching…' : 'Search'}
              </button>
            </div>
            {searchResults.length > 0 && (
              <div className="flex flex-col gap-2 mt-1 max-h-56 overflow-y-auto">
                {searchResults.map((hit) => (
                  <div key={hit.id} className="p-2.5 rounded-lg text-xs" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{hit.title}</span>
                      <span className="text-[10px]" style={{ color: 'var(--color-success)' }}>
                        {(hit.score * 100).toFixed(0)}% match
                      </span>
                    </div>
                    <p className="text-[11px] mt-1 line-clamp-3" style={{ color: 'var(--color-text-secondary)' }}>
                      {hit.content}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="hud-panel p-4 flex flex-col gap-2.5">
            <div className="text-xs font-semibold">Add Additional Website URL</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                placeholder="https://example.company/"
                className="sm:col-span-2 px-3 py-2 rounded-lg text-xs bg-transparent"
                style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
              />
              <input
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Title (optional)"
                className="px-3 py-2 rounded-lg text-xs bg-transparent"
                style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
              />
              <input
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                placeholder="Category (optional)"
                className="px-3 py-2 rounded-lg text-xs bg-transparent"
                style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
              />
            </div>
            <button
              type="button"
              onClick={() => void handleAddUrl()}
              disabled={adding || !newUrl.trim()}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer"
              style={{ background: 'var(--color-accent)', color: '#fff', opacity: adding || !newUrl.trim() ? 0.6 : 1 }}
            >
              <Plus size={13} />
              {adding ? 'Adding…' : 'Add Knowledge Base URL'}
            </button>
          </div>
        </div>

        {/* Website Grid */}
        {loading ? (
          <div className="hud-panel p-8 flex items-center justify-center gap-2 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
            <Loader2 size={14} className="animate-spin" />
            Loading knowledge bases…
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {items.map((kb) => (
              <div key={kb.id} className="hud-panel p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate" style={{ color: 'var(--color-text)' }}>
                        {kb.title}
                      </div>
                      <a
                        href={kb.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] truncate max-w-full hover:underline"
                        style={{ color: 'var(--color-accent)' }}
                      >
                        {kb.domain}
                        <ExternalLink size={10} />
                      </a>
                    </div>
                    <span
                      className="text-[10px] px-2 py-0.5 rounded font-medium shrink-0"
                      style={{ background: 'var(--color-bg-secondary)', color: 'var(--color-text-secondary)' }}
                    >
                      {kb.category}
                    </span>
                  </div>

                  <p className="text-xs mt-2 line-clamp-3" style={{ color: 'var(--color-text-secondary)' }}>
                    {kb.description}
                  </p>

                  {kb.error && (
                    <div className="mt-2 text-[11px] flex items-center gap-1" style={{ color: 'var(--color-error)' }}>
                      <AlertCircle size={12} className="shrink-0" />
                      <span className="truncate">{kb.error}</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-2.5" style={{ borderTop: '1px solid var(--color-border)' }}>
                  <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                    {kb.status === 'synced' ? (
                      <CheckCircle2 size={12} style={{ color: 'var(--color-success)' }} />
                    ) : kb.status === 'error' ? (
                      <AlertCircle size={12} style={{ color: 'var(--color-error)' }} />
                    ) : (
                      <Clock size={12} />
                    )}
                    <span>{kb.chunkCount} chunk{kb.chunkCount === 1 ? '' : 's'}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleSyncOne(kb.id)}
                      disabled={syncingId === kb.id}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer"
                      style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                    >
                      <RefreshCw size={11} className={syncingId === kb.id ? 'animate-spin' : ''} />
                      {syncingId === kb.id ? 'Syncing…' : 'Sync'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(kb.id)}
                      className="p-1 rounded cursor-pointer"
                      style={{ color: 'var(--color-text-tertiary)' }}
                      title="Remove URL"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
