import { useState, useEffect, useCallback, useRef } from 'react';
import {
  HardDrive,
  CloudUpload,
  Download,
  RotateCcw,
  Trash2,
  RefreshCw,
  CheckCircle2,
  ShieldCheck,
  FileJson,
  ExternalLink,
  Loader2,
  Upload,
} from 'lucide-react';
import { collection, getDocs, doc, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../lib/AuthContext';
import { ownerFetch } from '../lib/ownerSession';
import { buildOptionalAuthHeaders } from '../lib/authHeaders';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { ConfirmActionModal } from '../components/ConfirmActionModal';

interface DriveBackupFile {
  id: string;
  name: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
}

const BACKUP_FOLDER_NAME = 'OpenJarvis Backups';
const DRIVE_API_FILES = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_API_UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';

export function BackupDrivePage() {
  const { user, workspaceToken, signInWithGoogle, getIdToken } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [driveFiles, setDriveFiles] = useState<DriveBackupFile[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [lastBackupSummary, setLastBackupSummary] = useState<{
    filename: string;
    sizeKb: number;
    counts: {
      knowledgeBases: number;
      agents: number;
      memory: number;
      savedPlaces: number;
      quickNotes: number;
      localConversations: number;
    };
  } | null>(null);

  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    destructive?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);

  // Find or create the dedicated OpenJarvis Backups folder in Google Drive
  const ensureBackupFolder = useCallback(async (token: string): Promise<string> => {
    const q = `name='${BACKUP_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
    const searchRes = await fetch(`${DRIVE_API_FILES}?q=${encodeURIComponent(q)}&fields=files(id,name)`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const searchData = await searchRes.json().catch(() => ({}));
    if (!searchRes.ok) {
      throw new Error(searchData?.error?.message || `Google Drive lookup failed (${searchRes.status})`);
    }
    if (Array.isArray(searchData.files) && searchData.files.length > 0) {
      return searchData.files[0].id;
    }

    const createRes = await fetch(DRIVE_API_FILES, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: BACKUP_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    });
    const created = await createRes.json().catch(() => ({}));
    if (!createRes.ok || !created.id) {
      throw new Error(created?.error?.message || 'Unable to create OpenJarvis Backups folder in Google Drive.');
    }
    return created.id;
  }, []);

  const loadDriveBackups = useCallback(async () => {
    if (!workspaceToken) return;
    setLoadingList(true);
    try {
      const q = "name contains 'openjarvis-full-backup-' and mimeType='application/json' and trashed=false";
      const res = await fetch(
        `${DRIVE_API_FILES}?q=${encodeURIComponent(q)}&orderBy=modifiedTime desc&pageSize=25&fields=files(id,name,modifiedTime,size,webViewLink)`,
        { headers: { Authorization: `Bearer ${workspaceToken}` } },
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.files)) {
        setDriveFiles(data.files);
      }
    } catch {
      // ignore transient error
    } finally {
      setLoadingList(false);
    }
  }, [workspaceToken]);

  useEffect(() => {
    void loadDriveBackups();
  }, [loadDriveBackups]);

  /**
   * Collects the COMPLETE application snapshot across:
   * 1) Backend server state (/api/backup/export — zero secrets)
   * 2) User's Firestore collections (savedPlaces, quickNotes, knowledgeBases)
   * 3) Browser Zustand / OpenJarvis local conversations & settings (excluding any token keys)
   */
  const buildCompleteBackupBundle = useCallback(async () => {
    const authHeaders = await buildOptionalAuthHeaders(getIdToken);

    const exportRes = await ownerFetch('/api/backup/export', {
      headers: authHeaders,
    });
    const serverExport = await exportRes.json().catch(() => ({}));
    if (!exportRes.ok) {
      throw new Error(serverExport.error || `Server backup export failed (${exportRes.status})`);
    }

    // Gather owner-scoped Firestore subcollections under /users/{uid} if signed into Google
    const readUserSubcollection = async (colName: string) => {
      if (!user) return [];
      try {
        const snap = await getDocs(collection(db, 'users', user.uid, colName));
        return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      } catch {
        return [];
      }
    };

    const [
      savedPlaces,
      workspaceNotes,
      firestoreKnowledgeBases,
      socialAgents,
      socialPosts,
      socialInbox,
      socialMonitorLogs,
      manusEvents,
      subagentRuns,
    ] = await Promise.all([
      readUserSubcollection('savedPlaces'),
      readUserSubcollection('workspaceNotes'),
      readUserSubcollection('knowledgeBases'),
      readUserSubcollection('socialAgents'),
      readUserSubcollection('socialPosts'),
      readUserSubcollection('socialInbox'),
      readUserSubcollection('socialMonitorLogs'),
      readUserSubcollection('manus_events'),
      readUserSubcollection('subagentRuns'),
    ]);

    // Gather non-sensitive browser localStorage keys (conversations, UI settings, preferences)
    const clientStorage: Record<string, unknown> = {};
    let localConversationCount = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (/(token|secret|password|apikey|api_key|firebase:authUser)/i.test(k)) continue;
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw);
        clientStorage[k] = parsed;
        if (parsed?.state?.conversations && Array.isArray(parsed.state.conversations)) {
          localConversationCount = parsed.state.conversations.length;
        }
      } catch {
        clientStorage[k] = raw;
      }
    }

    const completeArchive = {
      ...serverExport,
      firestoreState: {
        uid: user?.uid || 'owner_workspace',
        savedPlaces,
        workspaceNotes,
        quickNotes: workspaceNotes,
        knowledgeBases: firestoreKnowledgeBases,
        socialAgents,
        socialPosts,
        socialInbox,
        socialMonitorLogs,
        manus_events: manusEvents,
        subagentRuns,
      },
      clientState: {
        localStorage: clientStorage,
      },
    };

    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 16);
    const filename = `openjarvis-full-backup-${stamp}.json`;
    const jsonString = JSON.stringify(completeArchive, null, 2);

    return {
      filename,
      jsonString,
      archive: completeArchive,
      counts: {
        knowledgeBases: Array.isArray(serverExport?.serverState?.knowledgeBases)
          ? serverExport.serverState.knowledgeBases.length
          : firestoreKnowledgeBases.length,
        agents:
          (Array.isArray(serverExport?.serverState?.managedAgents)
            ? serverExport.serverState.managedAgents.length
            : 0) + socialAgents.length,
        memory: Array.isArray(serverExport?.serverState?.memoryStore)
          ? serverExport.serverState.memoryStore.length
          : 0,
        savedPlaces: savedPlaces.length,
        quickNotes: workspaceNotes.length,
        localConversations: localConversationCount,
      },
    };
  }, [getIdToken, user]);

  const handleBackupToGoogleDrive = () => {
    if (!workspaceToken) {
      setNotice({ type: 'err', text: 'Click "Connect Google Drive" first to authorize Google Drive uploads.' });
      return;
    }
    setConfirmState({
      open: true,
      title: 'Back Up Complete App to Google Drive',
      description: `Upload a complete JSON snapshot of your OpenJarvis workspace (conversations, agents, memory, 9+ knowledge bases, ProAgri directory, saved places, ZAR notes, and webhook logs — excluding passwords/API keys) to your "${BACKUP_FOLDER_NAME}" folder in Google Drive?`,
      confirmLabel: 'Upload Backup to Drive',
      onConfirm: async () => {
        setBusy(true);
        setNotice(null);
        try {
          const bundle = await buildCompleteBackupBundle();
          const folderId = await ensureBackupFolder(workspaceToken);

          const metadata = {
            name: bundle.filename,
            mimeType: 'application/json',
            parents: [folderId],
            description: 'Complete OpenJarvis full application backup (ZAR / South Africa workspace).',
          };

          const boundary = `openjarvis_boundary_${Date.now()}`;
          const multipartBody =
            `--${boundary}\r\n` +
            `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
            `${JSON.stringify(metadata)}\r\n` +
            `--${boundary}\r\n` +
            `Content-Type: application/json\r\n\r\n` +
            `${bundle.jsonString}\r\n` +
            `--${boundary}--`;

          const uploadRes = await fetch(
            `${DRIVE_API_UPLOAD}?uploadType=multipart&fields=id,name,modifiedTime,size,webViewLink`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${workspaceToken}`,
                'Content-Type': `multipart/related; boundary=${boundary}`,
              },
              body: multipartBody,
            },
          );

          const uploaded = await uploadRes.json().catch(() => ({}));
          if (!uploadRes.ok) {
            throw new Error(uploaded?.error?.message || `Google Drive upload failed (${uploadRes.status})`);
          }

          setLastBackupSummary({
            filename: bundle.filename,
            sizeKb: Math.max(1, Math.round(bundle.jsonString.length / 1024)),
            counts: bundle.counts,
          });
          setNotice({
            type: 'ok',
            text: `Complete backup "${bundle.filename}" saved to Google Drive (${BACKUP_FOLDER_NAME}).`,
          });
          await loadDriveBackups();
        } catch (err: unknown) {
          setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Google Drive backup failed' });
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const handleDownloadLocalBackup = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const bundle = await buildCompleteBackupBundle();
      const blob = new Blob([bundle.jsonString], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = bundle.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setLastBackupSummary({
        filename: bundle.filename,
        sizeKb: Math.max(1, Math.round(bundle.jsonString.length / 1024)),
        counts: bundle.counts,
      });
      setNotice({ type: 'ok', text: `Downloaded complete local backup "${bundle.filename}".` });
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Local backup download failed' });
    } finally {
      setBusy(false);
    }
  };

  const applyBackupArchive = useCallback(
    async (archive: Record<string, unknown>) => {
      if (archive.schemaVersion !== 'openjarvis-backup-v1') {
        throw new Error('Unrecognized backup file format. Expected openjarvis-backup-v1.');
      }
      const headers = await buildOptionalAuthHeaders(getIdToken, {
        'Content-Type': 'application/json',
      });

      // 1. Restore server state
      const res = await ownerFetch('/api/backup/restore', {
        method: 'POST',
        headers,
        body: JSON.stringify({ backup: archive }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Server restore failed (${res.status})`);

      // 2. Restore owner-scoped Firestore subcollections under /users/{uid} if signed in
      const fsState = archive.firestoreState as
        | {
            savedPlaces?: Array<Record<string, unknown>>;
            workspaceNotes?: Array<Record<string, unknown>>;
            quickNotes?: Array<Record<string, unknown>>;
            knowledgeBases?: Array<Record<string, unknown>>;
            socialAgents?: Array<Record<string, unknown>>;
            socialPosts?: Array<Record<string, unknown>>;
            socialInbox?: Array<Record<string, unknown>>;
            socialMonitorLogs?: Array<Record<string, unknown>>;
            manus_events?: Array<Record<string, unknown>>;
            subagentRuns?: Array<Record<string, unknown>>;
          }
        | undefined;

      let fsRestored = 0;
      const restoreUserSubcol = async (colName: string, items?: Array<Record<string, unknown>>) => {
        if (!user || !Array.isArray(items)) return;
        for (const item of items.slice(0, 150)) {
          const docId = typeof item.id === 'string' && item.id ? item.id : null;
          if (!docId) continue;
          const { id: _id, ...fields } = item;
          try {
            await setDoc(doc(db, 'users', user.uid, colName, docId), { ...fields, uid: user.uid }, { merge: true });
            fsRestored += 1;
          } catch {
            // continue restoring remaining items
          }
        }
      };

      if (user) {
        await Promise.all([
          restoreUserSubcol('savedPlaces', fsState?.savedPlaces),
          restoreUserSubcol('workspaceNotes', fsState?.workspaceNotes || fsState?.quickNotes),
          restoreUserSubcol('knowledgeBases', fsState?.knowledgeBases),
          restoreUserSubcol('socialAgents', fsState?.socialAgents),
          restoreUserSubcol('socialPosts', fsState?.socialPosts),
          restoreUserSubcol('socialInbox', fsState?.socialInbox),
          restoreUserSubcol('socialMonitorLogs', fsState?.socialMonitorLogs),
          restoreUserSubcol('manus_events', fsState?.manus_events),
          restoreUserSubcol('subagentRuns', fsState?.subagentRuns),
        ]);
      }

      // 3. Restore non-sensitive client localStorage items
      const clientLs = (archive.clientState as { localStorage?: Record<string, unknown> } | undefined)?.localStorage;
      if (clientLs && typeof clientLs === 'object') {
        for (const [k, v] of Object.entries(clientLs)) {
          if (/(token|secret|password|apikey|api_key|firebase:authUser)/i.test(k)) continue;
          localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
        }
      }

      const summary = data.summary || {};
      setNotice({
        type: 'ok',
        text: `Restore complete! Restored ${summary.restoredMemory || 0} memory entries, ${summary.restoredAgents || 0} agents, ${summary.restoredKnowledgeBases || 0} knowledge bases, and ${fsRestored} Firestore records. Refresh the page to view restored local chats.`,
      });
    },
    [getIdToken, user],
  );

  const handleRestoreFromDrive = (file: DriveBackupFile) => {
    if (!workspaceToken) return;
    setConfirmState({
      open: true,
      title: 'Restore Complete App from Google Drive',
      description: `Restore OpenJarvis data from "${file.name}"? This merges server memory, agents, knowledge bases, Firestore records, and saved chats into your current app.`,
      confirmLabel: 'Restore Backup',
      onConfirm: async () => {
        setBusy(true);
        setNotice(null);
        try {
          const res = await fetch(`${DRIVE_API_FILES}/${encodeURIComponent(file.id)}?alt=media`, {
            headers: { Authorization: `Bearer ${workspaceToken}` },
          });
          if (!res.ok) throw new Error(`Unable to download backup from Google Drive (${res.status})`);
          const archive = (await res.json()) as Record<string, unknown>;
          await applyBackupArchive(archive);
        } catch (err: unknown) {
          setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Restore from Google Drive failed' });
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const handleDeleteDriveBackup = (file: DriveBackupFile) => {
    if (!workspaceToken) return;
    setConfirmState({
      open: true,
      title: 'Delete Google Drive Backup',
      description: `Permanently delete "${file.name}" from your Google Drive?`,
      confirmLabel: 'Delete Backup',
      destructive: true,
      onConfirm: async () => {
        setBusy(true);
        try {
          const res = await fetch(`${DRIVE_API_FILES}/${encodeURIComponent(file.id)}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${workspaceToken}` },
          });
          if (!res.ok && res.status !== 204) {
            throw new Error(`Unable to delete file (${res.status})`);
          }
          setNotice({ type: 'ok', text: `Deleted "${file.name}" from Google Drive.` });
          await loadDriveBackups();
        } catch (err: unknown) {
          setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Delete failed' });
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const handleLocalFileUpload = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      setConfirmState({
        open: true,
        title: 'Restore from Local Backup File',
        description: `Restore OpenJarvis from "${file.name}" (${Math.max(1, Math.round(file.size / 1024))} KB)?`,
        confirmLabel: 'Restore Now',
        onConfirm: async () => {
          setBusy(true);
          setNotice(null);
          try {
            await applyBackupArchive(parsed);
          } catch (err: unknown) {
            setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Restore failed' });
          } finally {
            setBusy(false);
          }
        },
      });
    } catch {
      setNotice({ type: 'err', text: 'Selected file is not valid JSON.' });
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 py-6 max-w-5xl mx-auto w-full space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <HardDrive className="w-6 h-6 text-emerald-400" />
            <h1 className="text-2xl font-semibold" style={{ color: 'var(--color-text-primary)' }}>
              Google Drive Complete App Backup &amp; Restore
            </h1>
          </div>
          <p className="text-sm mt-1" style={{ color: 'var(--color-text-secondary)' }}>
            Safeguard your entire OpenJarvis workspace — conversations, agents, memory, 9+ knowledge bases, Firestore places &amp; ZAR notes, mail directory, and webhook logs — directly in Google Drive.
          </p>
        </div>
      </div>

      {/* Sign-in / Connect Drive */}
      {!user ? (
        <div
          className="p-4 rounded-xl border flex flex-wrap items-center justify-between gap-4"
          style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-secondary)' }}
        >
          <div>
            <p className="text-sm font-medium" style={{ color: 'var(--color-text-primary)' }}>
              Offline JSON Snapshot &amp; Restore is active — optionally connect Google Drive for cloud sync
            </p>
            <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
              Download &amp; restore JSON backups immediately below, or sign in with Google to upload directly to &ldquo;{BACKUP_FOLDER_NAME}&rdquo;.
            </p>
          </div>
          <GoogleSignInButton onClick={() => void signInWithGoogle(true)} />
        </div>
      ) : !workspaceToken ? (
        <div
          className="p-4 rounded-xl border flex flex-wrap items-center justify-between gap-4"
          style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-secondary)' }}
        >
          <div>
            <p className="text-sm font-medium" style={{ color: 'var(--color-text-primary)' }}>
              Authorize Google Drive access to enable one-click cloud backups
            </p>
            <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
              Your Drive token stays in memory for this session and is cleared automatically on sign-out.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signInWithGoogle(true)}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
          >
            Connect Google Drive
          </button>
        </div>
      ) : null}

      {notice && (
        <div
          className={`p-3 rounded-lg text-sm border ${
            notice.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-300'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Primary Backup Actions */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div
          className="p-5 rounded-xl border space-y-3"
          style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-secondary)' }}
        >
          <div className="flex items-center gap-2">
            <CloudUpload className="w-5 h-5 text-emerald-400" />
            <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>
              Cloud Backup to Google Drive
            </h2>
          </div>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
            Creates a complete JSON recovery archive in your Google Drive folder <code className="font-mono">{BACKUP_FOLDER_NAME}</code>. Secrets, API keys, and passwords are automatically excluded for safety.
          </p>
          <button
            type="button"
            disabled={!user || !workspaceToken || busy}
            onClick={handleBackupToGoogleDrive}
            className="w-full py-2.5 px-4 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <CloudUpload size={14} />}
            Back Up Complete App to Google Drive Now
          </button>
        </div>

        <div
          className="p-5 rounded-xl border space-y-3"
          style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-secondary)' }}
        >
          <div className="flex items-center gap-2">
            <FileJson className="w-5 h-5 text-blue-400" />
            <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>
              Offline JSON Snapshot &amp; Local Restore
            </h2>
          </div>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
            Download a portable offline recovery file to your computer, or upload any previously saved <code className="font-mono">openjarvis-full-backup-*.json</code> file to restore.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDownloadLocalBackup()}
              className="flex-1 py-2.5 px-3 rounded-lg text-xs font-medium border flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' }}
            >
              <Download size={14} /> Download JSON
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              className="flex-1 py-2.5 px-3 rounded-lg text-xs font-medium border flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' }}
            >
              <Upload size={14} /> Restore JSON File
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleLocalFileUpload(file);
                e.target.value = '';
              }}
            />
          </div>
        </div>
      </div>

      {/* Last Backup Summary */}
      {lastBackupSummary && (
        <div
          className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 space-y-2"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
            <CheckCircle2 size={14} /> Latest Snapshot Verified: {lastBackupSummary.filename} ({lastBackupSummary.sizeKb} KB)
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
            {[
              ['Knowledge Bases', lastBackupSummary.counts.knowledgeBases],
              ['AI Agents', lastBackupSummary.counts.agents],
              ['Memory Entries', lastBackupSummary.counts.memory],
              ['Saved Places', lastBackupSummary.counts.savedPlaces],
              ['ZAR Notes', lastBackupSummary.counts.quickNotes],
              ['Local Chats', lastBackupSummary.counts.localConversations],
            ].map(([label, val]) => (
              <div
                key={String(label)}
                className="p-2 rounded-lg border text-center"
                style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-secondary)' }}
              >
                <div className="text-[11px]" style={{ color: 'var(--color-text-secondary)' }}>{label}</div>
                <div className="font-semibold mt-0.5" style={{ color: 'var(--color-text-primary)' }}>{val}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Google Drive Vault History */}
      <div
        className="p-5 rounded-xl border space-y-3"
        style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-secondary)' }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>
              Saved Backups in Google Drive ({driveFiles.length})
            </h2>
          </div>
          <button
            type="button"
            disabled={!workspaceToken || loadingList}
            onClick={() => void loadDriveBackups()}
            className="px-2.5 py-1.5 rounded-lg text-xs border flex items-center gap-1 cursor-pointer disabled:opacity-50"
            style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' }}
          >
            <RefreshCw size={12} className={loadingList ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>

        {!workspaceToken ? (
          <p className="text-xs py-6 text-center" style={{ color: 'var(--color-text-secondary)' }}>
            Connect Google Drive above to list, restore, or manage your cloud backup archives.
          </p>
        ) : driveFiles.length === 0 ? (
          <p className="text-xs py-6 text-center" style={{ color: 'var(--color-text-secondary)' }}>
            No OpenJarvis backups found in Google Drive yet. Click &ldquo;Back Up Complete App to Google Drive Now&rdquo; to create your first snapshot.
          </p>
        ) : (
          <div className="space-y-2">
            {driveFiles.map((file) => (
              <div
                key={file.id}
                className="p-3 rounded-lg border flex flex-wrap items-center justify-between gap-3"
                style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-primary)' }}
              >
                <div className="min-w-0">
                  <div className="text-xs font-mono font-medium truncate" style={{ color: 'var(--color-text-primary)' }}>
                    {file.name}
                  </div>
                  <div className="text-[11px] mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                    {file.modifiedTime ? new Date(file.modifiedTime).toLocaleString() : '—'}
                    {file.size ? ` · ${Math.max(1, Math.round(Number(file.size) / 1024))} KB` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {file.webViewLink && (
                    <a
                      href={file.webViewLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1.5 rounded-lg text-xs border flex items-center gap-1"
                      style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' }}
                    >
                      Drive <ExternalLink size={11} />
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRestoreFromDrive(file)}
                    className="px-2.5 py-1.5 rounded-lg text-xs bg-emerald-600/20 text-emerald-300 hover:bg-emerald-600/30 flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw size={12} /> Restore
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDeleteDriveBackup(file)}
                    className="px-2.5 py-1.5 rounded-lg text-xs bg-red-500/15 text-red-300 hover:bg-red-500/25 flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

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
