import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router';
import {
  collection,
  addDoc,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  orderBy,
} from 'firebase/firestore';
import {
  Mail,
  Calendar,
  HardDrive,
  FileSpreadsheet,
  FileText,
  Presentation,
  GraduationCap,
  CheckSquare,
  Users,
  Video,
  MessageSquare,
  StickyNote,
  RefreshCw,
  Send,
  Plus,
  Trash2,
  ExternalLink,
  LogOut,
  Loader2,
  Info,
} from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { db, FIREBASE_PROJECT_ID, OperationType, handleFirestoreError } from '../lib/firebase';
import { formatZar } from '../lib/currency';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { ConfirmActionModal } from '../components/ConfirmActionModal';
import {
  listGmailMessages,
  sendGmailMessage,
  listCalendarEvents,
  createCalendarEvent,
  deleteCalendarEvent,
  listDriveFiles,
  trashDriveFile,
  listSpreadsheets,
  createSpreadsheet,
  readSheetValues,
  listGoogleDocs,
  createGoogleDoc,
  listGoogleSlides,
  listClassroomCourses,
  listGoogleTasks,
  createGoogleTask,
  deleteGoogleTask,
  listGoogleContacts,
  createGoogleContact,
  createMeetSpace,
  listChatSpaces,
  sendChatMessage,
} from '../lib/workspace';

type WorkspaceTab =
  | 'gmail'
  | 'calendar'
  | 'drive'
  | 'sheets'
  | 'docs'
  | 'slides'
  | 'classroom'
  | 'tasks'
  | 'contacts'
  | 'meet'
  | 'chat'
  | 'keep';

interface FirestoreNote {
  id: string;
  uid: string;
  title: string;
  content: string;
  category: string;
  amountZar?: number;
  createdAt: string;
  updatedAt: string;
}

const TABS: Array<{ id: WorkspaceTab; label: string; icon: typeof Mail }> = [
  { id: 'gmail', label: 'Gmail', icon: Mail },
  { id: 'calendar', label: 'Calendar', icon: Calendar },
  { id: 'drive', label: 'Drive', icon: HardDrive },
  { id: 'sheets', label: 'Sheets', icon: FileSpreadsheet },
  { id: 'docs', label: 'Docs', icon: FileText },
  { id: 'slides', label: 'Slides', icon: Presentation },
  { id: 'classroom', label: 'Classroom', icon: GraduationCap },
  { id: 'tasks', label: 'Tasks', icon: CheckSquare },
  { id: 'contacts', label: 'Contacts', icon: Users },
  { id: 'meet', label: 'Meet', icon: Video },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'keep', label: 'Keep & ZAR Notes', icon: StickyNote },
];

export function WorkspacePage() {
  const navigate = useNavigate();
  const { user, authReady, workspaceToken, signingIn, authError, signInWithGoogle, signOutUser } = useAuth();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('gmail');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Per-service state
  const [emails, setEmails] = useState<Array<{ id: string; subject: string; from: string; date: string; snippet: string }>>([]);
  const [gmailTo, setGmailTo] = useState('');
  const [gmailSubject, setGmailSubject] = useState('');
  const [gmailBody, setGmailBody] = useState('');

  const [events, setEvents] = useState<Array<{ id: string; summary?: string; start?: { dateTime?: string; date?: string }; htmlLink?: string }>>([]);
  const [evSummary, setEvSummary] = useState('');
  const [evStart, setEvStart] = useState(() => new Date(Date.now() + 3600_000).toISOString().slice(0, 16));

  const [driveFiles, setDriveFiles] = useState<Array<{ id: string; name: string; mimeType: string; webViewLink?: string }>>([]);
  const [driveQuery, setDriveQuery] = useState('');

  const [sheets, setSheets] = useState<Array<{ id: string; name: string; webViewLink?: string }>>([]);
  const [newSheetTitle, setNewSheetTitle] = useState('');
  const [sheetPreview, setSheetPreview] = useState<{ name: string; rows: string[][] } | null>(null);

  const [docsList, setDocsList] = useState<Array<{ id: string; name: string; webViewLink?: string }>>([]);
  const [newDocTitle, setNewDocTitle] = useState('');

  const [slidesList, setSlidesList] = useState<Array<{ id: string; name: string; webViewLink?: string }>>([]);
  const [courses, setCourses] = useState<Array<{ id: string; name: string; section?: string; courseState?: string; alternateLink?: string }>>([]);

  const [tasks, setTasks] = useState<Array<{ id: string; title: string; status: string; notes?: string }>>([]);
  const [newTaskTitle, setNewTaskTitle] = useState('');

  const [contacts, setContacts] = useState<Array<{ resourceName: string; name: string; email: string; phone: string }>>([]);
  const [newContactName, setNewContactName] = useState('');
  const [newContactEmail, setNewContactEmail] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('');

  const [createdMeeting, setCreatedMeeting] = useState<{ meetingUri: string; meetingCode: string } | null>(null);

  const [chatSpaces, setChatSpaces] = useState<Array<{ name: string; displayName?: string; spaceType?: string }>>([]);
  const [chatSpaceSelected, setChatSpaceSelected] = useState('');
  const [chatMessageText, setChatMessageText] = useState('');
  const [chatNotFound, setChatNotFound] = useState(false);

  // Firestore Quick Notes + ZAR Expense Ledger (Keep tab)
  const [notes, setNotes] = useState<FirestoreNote[]>([]);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteAmountZar, setNoteAmountZar] = useState('');

  // Mandatory confirmation modal for mutating/destructive Workspace calls
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    destructive?: boolean;
    run: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Real-time Firestore notes listener
  useEffect(() => {
    if (!authReady || !user) {
      setNotes([]);
      return;
    }
    const path = `users/${user.uid}/workspaceNotes`;
    const q = query(collection(db, 'users', user.uid, 'workspaceNotes'), orderBy('createdAt', 'desc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setNotes(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<FirestoreNote, 'id'>),
          })),
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path),
    );
    return () => unsub();
  }, [authReady, user]);

  const loadActiveTab = useCallback(async () => {
    if (!workspaceToken || activeTab === 'keep' || activeTab === 'meet') return;
    setLoading(true);
    setError(null);
    setStatusMsg(null);
    setChatNotFound(false);
    try {
      if (activeTab === 'gmail') {
        setEmails(await listGmailMessages(workspaceToken));
      } else if (activeTab === 'calendar') {
        setEvents(await listCalendarEvents(workspaceToken));
      } else if (activeTab === 'drive') {
        setDriveFiles(await listDriveFiles(workspaceToken, driveQuery));
      } else if (activeTab === 'sheets') {
        setSheets(await listSpreadsheets(workspaceToken));
      } else if (activeTab === 'docs') {
        setDocsList(await listGoogleDocs(workspaceToken));
      } else if (activeTab === 'slides') {
        setSlidesList(await listGoogleSlides(workspaceToken));
      } else if (activeTab === 'classroom') {
        setCourses(await listClassroomCourses(workspaceToken));
      } else if (activeTab === 'tasks') {
        setTasks(await listGoogleTasks(workspaceToken));
      } else if (activeTab === 'contacts') {
        setContacts(await listGoogleContacts(workspaceToken));
      } else if (activeTab === 'chat') {
        const spaces = await listChatSpaces(workspaceToken);
        setChatSpaces(spaces);
        if (spaces.length > 0 && !chatSpaceSelected) setChatSpaceSelected(spaces[0].name);
      }
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (activeTab === 'chat' && status === 404) {
        setChatNotFound(true);
      }
      setError(err instanceof Error ? err.message : 'Unable to load Google Workspace data.');
    } finally {
      setLoading(false);
    }
  }, [workspaceToken, activeTab, driveQuery, chatSpaceSelected]);

  useEffect(() => {
    void loadActiveTab();
  }, [loadActiveTab]);

  const executeConfirmed = async () => {
    if (!pendingConfirm) return;
    setConfirmBusy(true);
    setError(null);
    try {
      await pendingConfirm.run();
      setPendingConfirm(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Action failed.');
      setPendingConfirm(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleAddFirestoreNote = async () => {
    if (!user || !noteTitle.trim()) return;
    const path = `users/${user.uid}/workspaceNotes`;
    const parsedAmount = noteAmountZar.trim() ? Number(noteAmountZar) : undefined;
    const now = new Date().toISOString();
    try {
      const payload: Record<string, unknown> = {
        uid: user.uid,
        title: noteTitle.trim().slice(0, 200),
        content: noteContent.trim().slice(0, 10000),
        category: parsedAmount !== undefined && Number.isFinite(parsedAmount) ? 'ZAR Ledger' : 'Quick Note',
        createdAt: now,
        updatedAt: now,
      };
      if (parsedAmount !== undefined && Number.isFinite(parsedAmount)) {
        payload.amountZar = parsedAmount;
      }
      await addDoc(collection(db, 'users', user.uid, 'workspaceNotes'), payload);
      setNoteTitle('');
      setNoteContent('');
      setNoteAmountZar('');
      setStatusMsg('Saved note to Firestore.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleDeleteNote = async (id: string) => {
    if (!user) return;
    const path = `users/${user.uid}/workspaceNotes/${id}`;
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'workspaceNotes', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const totalLedgerZar = notes.reduce((acc, n) => acc + (typeof n.amountZar === 'number' ? n.amountZar : 0), 0);
  const chatConsoleUrl = `https://console.cloud.google.com/apis/api/chat.googleapis.com/hangouts-chat?project=${encodeURIComponent(FIREBASE_PROJECT_ID)}`;

  return (
    <div className="flex-1 overflow-y-auto px-6 py-8">
      <div className="max-w-6xl mx-auto flex flex-col gap-5">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold" style={{ color: 'var(--color-text)' }}>
              Google Workspace Hub
            </h1>
            <p className="text-xs mt-1" style={{ color: 'var(--color-text-secondary)' }}>
              Gmail, Calendar, Drive, Sheets, Docs, Slides, Classroom, Tasks, Contacts, Meet, Chat, and Firestore ZAR Notes.
            </p>
          </div>

          <div className="flex items-center gap-3">
            {user ? (
              <>
                <div className="text-right">
                  <div className="text-xs font-medium" style={{ color: 'var(--color-text)' }}>
                    {user.displayName || user.email}
                  </div>
                  <div className="text-[10px]" style={{ color: workspaceToken ? 'var(--color-success)' : 'var(--color-warning)' }}>
                    {workspaceToken ? 'Workspace OAuth active (in-memory)' : 'Re-authenticate to refresh Workspace access'}
                  </div>
                </div>
                {!workspaceToken && (
                  <GoogleSignInButton
                    onClick={() => void signInWithGoogle(true)}
                    disabled={signingIn}
                    label={signingIn ? 'Connecting…' : 'Grant Workspace Access'}
                  />
                )}
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs cursor-pointer"
                  style={{ border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)' }}
                >
                  <LogOut size={13} />
                  Sign out
                </button>
              </>
            ) : (
              <GoogleSignInButton
                onClick={() => void signInWithGoogle(true)}
                disabled={signingIn}
                label={signingIn ? 'Signing in…' : 'Sign in with Google'}
              />
            )}
          </div>
        </header>

        {authError && (
          <div className="text-xs px-4 py-2.5 rounded-lg" style={{ background: 'rgba(239,68,68,0.1)', color: 'var(--color-error)' }}>
            {authError}
          </div>
        )}

        {/* Service Tab Bar */}
        <div className="flex flex-wrap gap-1.5">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setActiveTab(t.id);
                  setError(null);
                  setStatusMsg(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer"
                style={{
                  background: active ? 'var(--color-accent)' : 'var(--color-bg-secondary)',
                  color: active ? '#ffffff' : 'var(--color-text-secondary)',
                  border: active ? '1px solid var(--color-accent)' : '1px solid var(--color-border)',
                }}
              >
                <Icon size={13} />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Main Content Panel */}
        <div className="hud-panel p-5 flex flex-col gap-4">
          {!workspaceToken && activeTab !== 'keep' ? (
            <div className="py-10 text-center flex flex-col items-center gap-3">
              <p className="text-sm font-medium" style={{ color: 'var(--color-text)' }}>
                Connect your Google account to access {TABS.find((t) => t.id === activeTab)?.label}
              </p>
              <p className="text-xs max-w-md" style={{ color: 'var(--color-text-secondary)' }}>
                OAuth tokens are held strictly in memory for your active session and cleared automatically when you sign out.
              </p>
              <GoogleSignInButton
                onClick={() => void signInWithGoogle(true)}
                disabled={signingIn}
                label={signingIn ? 'Signing in…' : 'Sign in with Google'}
              />
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                  {TABS.find((t) => t.id === activeTab)?.label}
                </h2>
                {activeTab !== 'keep' && activeTab !== 'meet' && (
                  <button
                    type="button"
                    onClick={() => void loadActiveTab()}
                    disabled={loading}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs cursor-pointer"
                    style={{ border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)' }}
                  >
                    <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
                    Refresh
                  </button>
                )}
              </div>

              {statusMsg && (
                <div className="text-xs px-3 py-2 rounded-lg" style={{ background: 'rgba(16,185,129,0.12)', color: 'var(--color-success)' }}>
                  {statusMsg}
                </div>
              )}

              {error && (
                <div className="text-xs px-3 py-2 rounded-lg" style={{ background: 'rgba(239,68,68,0.1)', color: 'var(--color-error)' }}>
                  {error}
                </div>
              )}

              {loading && (
                <div className="flex items-center gap-2 text-xs py-4" style={{ color: 'var(--color-text-secondary)' }}>
                  <Loader2 size={14} className="animate-spin" />
                  Loading from Google Workspace…
                </div>
              )}

              {/* GMAIL */}
              {activeTab === 'gmail' && workspaceToken && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div className="flex flex-col gap-2">
                    <div className="text-xs font-medium" style={{ color: 'var(--color-text-secondary)' }}>Recent Inbox Messages</div>
                    {emails.length === 0 && !loading ? (
                      <div className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>No messages loaded yet.</div>
                    ) : (
                      emails.map((m) => (
                        <div key={m.id} className="p-3 rounded-lg" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                          <div className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>{m.subject}</div>
                          <div className="text-[11px] mt-0.5" style={{ color: 'var(--color-text-tertiary)' }}>{m.from}</div>
                          <div className="text-xs mt-1 line-clamp-2" style={{ color: 'var(--color-text-secondary)' }}>{m.snippet}</div>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="flex flex-col gap-2.5 p-4 rounded-lg" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                    <div className="text-xs font-semibold">Compose &amp; Send Email</div>
                    <input
                      value={gmailTo}
                      onChange={(e) => setGmailTo(e.target.value)}
                      placeholder="Recipient email"
                      className="px-3 py-2 rounded-md text-xs bg-transparent"
                      style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                    />
                    <input
                      value={gmailSubject}
                      onChange={(e) => setGmailSubject(e.target.value)}
                      placeholder="Subject"
                      className="px-3 py-2 rounded-md text-xs bg-transparent"
                      style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                    />
                    <textarea
                      rows={5}
                      value={gmailBody}
                      onChange={(e) => setGmailBody(e.target.value)}
                      placeholder="Message body…"
                      className="px-3 py-2 rounded-md text-xs bg-transparent"
                      style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                    />
                    <button
                      type="button"
                      disabled={!gmailTo.trim() || !gmailSubject.trim() || !gmailBody.trim()}
                      onClick={() =>
                        setPendingConfirm({
                          title: 'Send Gmail Message',
                          description: `Send an email to ${gmailTo.trim()} with subject "${gmailSubject.trim()}"?`,
                          confirmLabel: 'Send Email',
                          run: async () => {
                            await sendGmailMessage(workspaceToken, gmailTo.trim(), gmailSubject.trim(), gmailBody.trim());
                            setGmailTo('');
                            setGmailSubject('');
                            setGmailBody('');
                            setStatusMsg('Email sent via Gmail.');
                            await loadActiveTab();
                          },
                        })
                      }
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium cursor-pointer"
                      style={{ background: 'var(--color-accent)', color: '#fff' }}
                    >
                      <Send size={13} />
                      Review &amp; Send
                    </button>
                  </div>
                </div>
              )}

              {/* CALENDAR */}
              {activeTab === 'calendar' && workspaceToken && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div className="flex flex-col gap-2">
                    <div className="text-xs font-medium" style={{ color: 'var(--color-text-secondary)' }}>Upcoming Events</div>
                    {events.map((ev) => (
                      <div key={ev.id} className="p-3 rounded-lg flex items-center justify-between gap-2" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate">{ev.summary || 'Untitled Event'}</div>
                          <div className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                            {ev.start?.dateTime || ev.start?.date || ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingConfirm({
                              title: 'Delete Calendar Event',
                              description: `Permanently delete "${ev.summary || 'Untitled Event'}" from your primary Google Calendar?`,
                              confirmLabel: 'Delete Event',
                              destructive: true,
                              run: async () => {
                                await deleteCalendarEvent(workspaceToken, ev.id);
                                setStatusMsg('Calendar event deleted.');
                                await loadActiveTab();
                              },
                            })
                          }
                          className="p-1.5 rounded cursor-pointer"
                          style={{ color: 'var(--color-text-tertiary)' }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-col gap-2.5 p-4 rounded-lg" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                    <div className="text-xs font-semibold">Create Calendar Event</div>
                    <input
                      value={evSummary}
                      onChange={(e) => setEvSummary(e.target.value)}
                      placeholder="Event title"
                      className="px-3 py-2 rounded-md text-xs bg-transparent"
                      style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                    />
                    <input
                      type="datetime-local"
                      value={evStart}
                      onChange={(e) => setEvStart(e.target.value)}
                      className="px-3 py-2 rounded-md text-xs bg-transparent"
                      style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                    />
                    <button
                      type="button"
                      disabled={!evSummary.trim()}
                      onClick={() =>
                        setPendingConfirm({
                          title: 'Create Calendar Event',
                          description: `Schedule "${evSummary.trim()}" on your primary Google Calendar starting at ${new Date(evStart).toLocaleString()}?`,
                          confirmLabel: 'Create Event',
                          run: async () => {
                            const start = new Date(evStart);
                            const end = new Date(start.getTime() + 3600_000);
                            await createCalendarEvent(workspaceToken, evSummary.trim(), start.toISOString(), end.toISOString());
                            setEvSummary('');
                            setStatusMsg('Calendar event created.');
                            await loadActiveTab();
                          },
                        })
                      }
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium cursor-pointer"
                      style={{ background: 'var(--color-accent)', color: '#fff' }}
                    >
                      <Plus size={13} />
                      Add Event
                    </button>
                  </div>
                </div>
              )}

              {/* DRIVE */}
              {activeTab === 'drive' && workspaceToken && (
                <div className="flex flex-col gap-3">
                  <div className="flex gap-2">
                    <input
                      value={driveQuery}
                      onChange={(e) => setDriveQuery(e.target.value)}
                      placeholder="Filter Drive files by name…"
                      className="flex-1 px-3 py-2 rounded-md text-xs bg-transparent"
                      style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                    />
                    <button
                      type="button"
                      onClick={() => void loadActiveTab()}
                      className="px-3 py-2 rounded-md text-xs font-medium cursor-pointer"
                      style={{ background: 'var(--color-accent)', color: '#fff' }}
                    >
                      Search
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {driveFiles.map((f) => (
                      <div key={f.id} className="p-3 rounded-lg flex items-center justify-between gap-2" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate">{f.name}</div>
                          <div className="text-[10px] truncate" style={{ color: 'var(--color-text-tertiary)' }}>{f.mimeType}</div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {f.webViewLink && (
                            <a href={f.webViewLink} target="_blank" rel="noopener noreferrer" className="p-1" style={{ color: 'var(--color-accent)' }}>
                              <ExternalLink size={13} />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setPendingConfirm({
                                title: 'Move Drive File to Trash',
                                description: `Move "${f.name}" to your Google Drive Trash?`,
                                confirmLabel: 'Move to Trash',
                                destructive: true,
                                run: async () => {
                                  await trashDriveFile(workspaceToken, f.id);
                                  setStatusMsg(`Moved "${f.name}" to Trash.`);
                                  await loadActiveTab();
                                },
                              })
                            }
                            className="p-1 cursor-pointer"
                            style={{ color: 'var(--color-text-tertiary)' }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* SHEETS */}
              {activeTab === 'sheets' && workspaceToken && (
                <div className="flex flex-col gap-3">
                  <div className="flex gap-2">
                    <input
                      value={newSheetTitle}
                      onChange={(e) => setNewSheetTitle(e.target.value)}
                      placeholder="New spreadsheet title (e.g. ProAgri ZAR Sales Tracker)"
                      className="flex-1 px-3 py-2 rounded-md text-xs bg-transparent"
                      style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                    />
                    <button
                      type="button"
                      disabled={!newSheetTitle.trim()}
                      onClick={() =>
                        setPendingConfirm({
                          title: 'Create Google Spreadsheet',
                          description: `Create a new Google Sheet named "${newSheetTitle.trim()}" in your Google Drive?`,
                          confirmLabel: 'Create Sheet',
                          run: async () => {
                            await createSpreadsheet(workspaceToken, newSheetTitle.trim());
                            setNewSheetTitle('');
                            setStatusMsg('Created Google Sheet.');
                            await loadActiveTab();
                          },
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium cursor-pointer"
                      style={{ background: 'var(--color-accent)', color: '#fff' }}
                    >
                      <Plus size={13} />
                      Create Sheet
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {sheets.map((s) => (
                      <div key={s.id} className="p-3 rounded-lg flex items-center justify-between gap-2" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                        <span className="text-xs font-medium truncate">{s.name}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={async () => {
                              const rows = await readSheetValues(workspaceToken, s.id);
                              setSheetPreview({ name: s.name, rows });
                            }}
                            className="text-[11px] underline cursor-pointer"
                            style={{ color: 'var(--color-accent)' }}
                          >
                            Preview A1:F15
                          </button>
                          {s.webViewLink && (
                            <a href={s.webViewLink} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--color-accent)' }}>
                              <ExternalLink size={13} />
                            </a>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  {sheetPreview && (
                    <div className="p-3 rounded-lg overflow-x-auto" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                      <div className="text-xs font-semibold mb-2">Preview: {sheetPreview.name}</div>
                      {sheetPreview.rows.length === 0 ? (
                        <div className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>No cell values in A1:F15.</div>
                      ) : (
                        <table className="w-full text-xs border-collapse">
                          <tbody>
                            {sheetPreview.rows.map((row, rIdx) => (
                              <tr key={rIdx} style={{ borderBottom: '1px solid var(--color-border)' }}>
                                {row.map((cell, cIdx) => (
                                  <td key={cIdx} className="py-1 px-2">{cell}</td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* DOCS */}
              {activeTab === 'docs' && workspaceToken && (
                <div className="flex flex-col gap-3">
                  <div className="flex gap-2">
                    <input
                      value={newDocTitle}
                      onChange={(e) => setNewDocTitle(e.target.value)}
                      placeholder="New Google Doc title…"
                      className="flex-1 px-3 py-2 rounded-md text-xs bg-transparent"
                      style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                    />
                    <button
                      type="button"
                      disabled={!newDocTitle.trim()}
                      onClick={() =>
                        setPendingConfirm({
                          title: 'Create Google Doc',
                          description: `Create a new Google Doc titled "${newDocTitle.trim()}"?`,
                          confirmLabel: 'Create Doc',
                          run: async () => {
                            await createGoogleDoc(workspaceToken, newDocTitle.trim());
                            setNewDocTitle('');
                            setStatusMsg('Created Google Doc.');
                            await loadActiveTab();
                          },
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium cursor-pointer"
                      style={{ background: 'var(--color-accent)', color: '#fff' }}
                    >
                      <Plus size={13} />
                      Create Doc
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {docsList.map((d) => (
                      <div key={d.id} className="p-3 rounded-lg flex items-center justify-between gap-2" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                        <span className="text-xs font-medium truncate">{d.name}</span>
                        {d.webViewLink && (
                          <a href={d.webViewLink} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--color-accent)' }}>
                            <ExternalLink size={13} />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* SLIDES */}
              {activeTab === 'slides' && workspaceToken && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {slidesList.length === 0 && !loading ? (
                    <div className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>No Google Slides presentations found.</div>
                  ) : (
                    slidesList.map((p) => (
                      <div key={p.id} className="p-3 rounded-lg flex items-center justify-between gap-2" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                        <span className="text-xs font-medium truncate">{p.name}</span>
                        {p.webViewLink && (
                          <a href={p.webViewLink} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--color-accent)' }}>
                            <ExternalLink size={13} />
                          </a>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* CLASSROOM */}
              {activeTab === 'classroom' && workspaceToken && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {courses.length === 0 && !loading ? (
                    <div className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>No Google Classroom courses found for this account.</div>
                  ) : (
                    courses.map((c) => (
                      <div key={c.id} className="p-3 rounded-lg flex items-center justify-between gap-2" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate">{c.name}</div>
                          <div className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                            {c.section || c.courseState || 'Active'}
                          </div>
                        </div>
                        {c.alternateLink && (
                          <a href={c.alternateLink} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--color-accent)' }}>
                            <ExternalLink size={13} />
                          </a>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* TASKS */}
              {activeTab === 'tasks' && workspaceToken && (
                <div className="flex flex-col gap-3">
                  <div className="flex gap-2">
                    <input
                      value={newTaskTitle}
                      onChange={(e) => setNewTaskTitle(e.target.value)}
                      placeholder="New Google Task title…"
                      className="flex-1 px-3 py-2 rounded-md text-xs bg-transparent"
                      style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                    />
                    <button
                      type="button"
                      disabled={!newTaskTitle.trim()}
                      onClick={() =>
                        setPendingConfirm({
                          title: 'Create Google Task',
                          description: `Add task "${newTaskTitle.trim()}" to your default Google Tasks list?`,
                          confirmLabel: 'Create Task',
                          run: async () => {
                            await createGoogleTask(workspaceToken, newTaskTitle.trim());
                            setNewTaskTitle('');
                            setStatusMsg('Task added to Google Tasks.');
                            await loadActiveTab();
                          },
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium cursor-pointer"
                      style={{ background: 'var(--color-accent)', color: '#fff' }}
                    >
                      <Plus size={13} />
                      Add Task
                    </button>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {tasks.map((t) => (
                      <div key={t.id} className="p-3 rounded-lg flex items-center justify-between gap-2" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                        <div>
                          <div className="text-xs font-medium">{t.title}</div>
                          <div className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>{t.status}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingConfirm({
                              title: 'Delete Google Task',
                              description: `Delete task "${t.title}" from Google Tasks?`,
                              confirmLabel: 'Delete Task',
                              destructive: true,
                              run: async () => {
                                await deleteGoogleTask(workspaceToken, t.id);
                                setStatusMsg('Task deleted.');
                                await loadActiveTab();
                              },
                            })
                          }
                          className="p-1 cursor-pointer"
                          style={{ color: 'var(--color-text-tertiary)' }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* CONTACTS */}
              {activeTab === 'contacts' && workspaceToken && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div className="flex flex-col gap-2">
                    <div className="text-xs font-medium" style={{ color: 'var(--color-text-secondary)' }}>Google Contacts</div>
                    {contacts.map((c) => (
                      <div key={c.resourceName} className="p-3 rounded-lg" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                        <div className="text-xs font-semibold">{c.name}</div>
                        <div className="text-[11px]" style={{ color: 'var(--color-text-secondary)' }}>
                          {[c.email, c.phone].filter(Boolean).join(' · ') || 'No contact details'}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-col gap-2.5 p-4 rounded-lg" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                    <div className="text-xs font-semibold">Add Contact</div>
                    <input
                      value={newContactName}
                      onChange={(e) => setNewContactName(e.target.value)}
                      placeholder="Full name"
                      className="px-3 py-2 rounded-md text-xs bg-transparent"
                      style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                    />
                    <input
                      value={newContactEmail}
                      onChange={(e) => setNewContactEmail(e.target.value)}
                      placeholder="Email address"
                      className="px-3 py-2 rounded-md text-xs bg-transparent"
                      style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                    />
                    <input
                      value={newContactPhone}
                      onChange={(e) => setNewContactPhone(e.target.value)}
                      placeholder="Phone number (+27…)"
                      className="px-3 py-2 rounded-md text-xs bg-transparent"
                      style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                    />
                    <button
                      type="button"
                      disabled={!newContactName.trim()}
                      onClick={() =>
                        setPendingConfirm({
                          title: 'Create Google Contact',
                          description: `Save "${newContactName.trim()}" (${newContactEmail.trim() || 'no email'}) to Google Contacts?`,
                          confirmLabel: 'Create Contact',
                          run: async () => {
                            await createGoogleContact(
                              workspaceToken,
                              newContactName.trim(),
                              newContactEmail.trim(),
                              newContactPhone.trim(),
                            );
                            setNewContactName('');
                            setNewContactEmail('');
                            setNewContactPhone('');
                            setStatusMsg('Contact saved to Google Contacts.');
                            await loadActiveTab();
                          },
                        })
                      }
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium cursor-pointer"
                      style={{ background: 'var(--color-accent)', color: '#fff' }}
                    >
                      <Plus size={13} />
                      Save Contact
                    </button>
                  </div>
                </div>
              )}

              {/* MEET */}
              {activeTab === 'meet' && workspaceToken && (
                <div className="flex flex-col gap-3">
                  <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                    Generate a new Google Meet meeting space directly from OpenJarvis or launch the In-App Video &amp; Sound Studio to check microphone/speaker levels and host calls inside the app.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setPendingConfirm({
                          title: 'Create Google Meet Space',
                          description: 'Create a new Google Meet video conference room under your signed-in Google account?',
                          confirmLabel: 'Create Meeting',
                          run: async () => {
                            const space = await createMeetSpace(workspaceToken);
                            setCreatedMeeting({
                              meetingUri: space.meetingUri,
                              meetingCode: space.meetingCode,
                            });
                            setStatusMsg('Google Meet space created.');
                          },
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
                      style={{ background: 'var(--color-accent)', color: '#fff' }}
                    >
                      <Video size={14} />
                      Create Instant Meet Space
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/education')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
                      style={{
                        border: '1px solid var(--color-border)',
                        color: 'var(--color-text)',
                        background: 'var(--color-bg)',
                      }}
                    >
                      <Video size={14} />
                      Open Video &amp; Sound Studio
                    </button>
                  </div>
                  {createdMeeting && (
                    <div className="p-4 rounded-lg" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                      <div className="text-xs font-semibold">Meeting Code: {createdMeeting.meetingCode}</div>
                      <a
                        href={createdMeeting.meetingUri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs underline mt-1"
                        style={{ color: 'var(--color-accent)' }}
                      >
                        {createdMeeting.meetingUri}
                        <ExternalLink size={12} />
                      </a>
                    </div>
                  )}
                </div>
              )}

              {/* CHAT */}
              {activeTab === 'chat' && workspaceToken && (
                <div className="flex flex-col gap-3">
                  <div
                    className="p-3 rounded-lg text-xs flex items-start gap-2"
                    style={{ background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.35)', color: 'var(--color-text)' }}
                  >
                    <Info size={14} className="shrink-0 mt-0.5" style={{ color: '#f59e0b' }} />
                    <div>
                      <strong>Google Chat prerequisite:</strong> Google Chat API requires a Google Workspace Business/Enterprise account and a one-time Chat App configuration in Google Cloud Console.{' '}
                      <a href={chatConsoleUrl} target="_blank" rel="noopener noreferrer" className="underline" style={{ color: 'var(--color-accent)' }}>
                        Configure Google Chat App →
                      </a>
                    </div>
                  </div>
                  {chatNotFound && (
                    <div className="text-xs px-3 py-2 rounded-lg" style={{ background: 'rgba(239,68,68,0.1)', color: 'var(--color-error)' }}>
                      Google Chat returned 404 (Chat app not configured for project {FIREBASE_PROJECT_ID}). Open the Console link above to complete one-time Chat app setup.
                    </div>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1.5">
                      <div className="text-xs font-medium" style={{ color: 'var(--color-text-secondary)' }}>Spaces</div>
                      {chatSpaces.map((s) => (
                        <button
                          key={s.name}
                          type="button"
                          onClick={() => setChatSpaceSelected(s.name)}
                          className="text-left p-2.5 rounded-lg text-xs cursor-pointer"
                          style={{
                            background: chatSpaceSelected === s.name ? 'var(--color-accent-subtle)' : 'var(--color-bg)',
                            border: '1px solid var(--color-border)',
                          }}
                        >
                          <div className="font-medium">{s.displayName || s.name}</div>
                          <div className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>{s.spaceType}</div>
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-col gap-2">
                      <div className="text-xs font-medium" style={{ color: 'var(--color-text-secondary)' }}>Post Message to Selected Space</div>
                      <textarea
                        rows={4}
                        value={chatMessageText}
                        onChange={(e) => setChatMessageText(e.target.value)}
                        placeholder="Type message…"
                        className="px-3 py-2 rounded-md text-xs bg-transparent"
                        style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                      />
                      <button
                        type="button"
                        disabled={!chatSpaceSelected || !chatMessageText.trim()}
                        onClick={() =>
                          setPendingConfirm({
                            title: 'Post Google Chat Message',
                            description: `Send this message to space ${chatSpaceSelected}?`,
                            confirmLabel: 'Post Message',
                            run: async () => {
                              await sendChatMessage(workspaceToken, chatSpaceSelected, chatMessageText.trim());
                              setChatMessageText('');
                              setStatusMsg('Posted message to Google Chat.');
                            },
                          })
                        }
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium cursor-pointer"
                        style={{ background: 'var(--color-accent)', color: '#fff' }}
                      >
                        <Send size={13} />
                        Post Message
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* KEEP + FIRESTORE ZAR NOTES */}
              {activeTab === 'keep' && (
                <div className="flex flex-col gap-4">
                  <div
                    className="p-3 rounded-lg text-xs flex items-start gap-2"
                    style={{ background: 'rgba(59,130,246,0.1)', border: '1px solid rgba(59,130,246,0.3)', color: 'var(--color-text)' }}
                  >
                    <Info size={14} className="shrink-0 mt-0.5" style={{ color: 'var(--color-accent)' }} />
                    <div>
                      <strong>Google Keep API note:</strong> Google restricts the official Keep API to Google Workspace Enterprise accounts using service-account domain-wide delegation (it is unavailable to standard browser OAuth). Use the synced <strong>Firestore Quick Notes &amp; ZAR Ledger</strong> below for instant cross-device notes and South African Rand tracking.
                    </div>
                  </div>

                  {!user ? (
                    <div className="py-6 text-center">
                      <p className="text-xs mb-3" style={{ color: 'var(--color-text-secondary)' }}>
                        Sign in with Google to sync your private notes and ZAR ledger in Firebase Firestore.
                      </p>
                      <GoogleSignInButton onClick={() => void signInWithGoogle(true)} disabled={signingIn} />
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                      <div className="flex flex-col gap-2.5 p-4 rounded-lg" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                        <div className="text-xs font-semibold">New Note / ZAR Entry</div>
                        <input
                          value={noteTitle}
                          onChange={(e) => setNoteTitle(e.target.value)}
                          placeholder="Title (e.g. Dragon Fruit Export Deposit)"
                          className="px-3 py-2 rounded-md text-xs bg-transparent"
                          style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                        />
                        <input
                          type="number"
                          step="0.01"
                          value={noteAmountZar}
                          onChange={(e) => setNoteAmountZar(e.target.value)}
                          placeholder="Optional Amount in ZAR (e.g. 2450.00)"
                          className="px-3 py-2 rounded-md text-xs bg-transparent"
                          style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                        />
                        <textarea
                          rows={4}
                          value={noteContent}
                          onChange={(e) => setNoteContent(e.target.value)}
                          placeholder="Notes…"
                          className="px-3 py-2 rounded-md text-xs bg-transparent"
                          style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                        />
                        <button
                          type="button"
                          disabled={!noteTitle.trim()}
                          onClick={() => void handleAddFirestoreNote()}
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium cursor-pointer"
                          style={{ background: 'var(--color-accent)', color: '#fff' }}
                        >
                          <Plus size={13} />
                          Save Note
                        </button>
                      </div>

                      <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium" style={{ color: 'var(--color-text-secondary)' }}>
                            Saved Notes ({notes.length})
                          </span>
                          <span className="font-semibold" style={{ color: 'var(--color-success)' }}>
                            Total: {formatZar(totalLedgerZar)}
                          </span>
                        </div>
                        {notes.map((n) => (
                          <div key={n.id} className="p-3 rounded-lg flex items-start justify-between gap-2" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold">{n.title}</span>
                                {typeof n.amountZar === 'number' && (
                                  <span className="text-[11px] font-mono" style={{ color: 'var(--color-success)' }}>
                                    {formatZar(n.amountZar)}
                                  </span>
                                )}
                              </div>
                              {n.content && (
                                <p className="text-xs mt-1 whitespace-pre-wrap" style={{ color: 'var(--color-text-secondary)' }}>
                                  {n.content}
                                </p>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleDeleteNote(n.id)}
                              className="p-1 cursor-pointer"
                              style={{ color: 'var(--color-text-tertiary)' }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <ConfirmActionModal
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title || ''}
        description={pendingConfirm?.description || ''}
        confirmLabel={pendingConfirm?.confirmLabel || 'Confirm'}
        destructive={pendingConfirm?.destructive}
        busy={confirmBusy}
        onConfirm={() => void executeConfirmed()}
        onCancel={() => setPendingConfirm(null)}
      />
    </div>
  );
}
