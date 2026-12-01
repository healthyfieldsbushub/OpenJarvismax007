import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import {
  auth,
  db,
  createGoogleWorkspaceProvider,
  OperationType,
  handleFirestoreError,
  testFirestoreConnection,
} from './firebase';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  workspaceToken: string | null;
  signingIn: boolean;
  authError: string | null;
  signInWithGoogle: (withWorkspaceScopes?: boolean) => Promise<void>;
  signOutUser: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function ensureUserProfile(user: User) {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const now = new Date().toISOString();
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email: user.email || '',
        displayName: user.displayName || '',
        currency: 'ZAR',
        createdAt: now,
        updatedAt: now,
      });
    } else {
      const existing = snap.data();
      await setDoc(
        ref,
        {
          uid: user.uid,
          email: user.email || existing.email || '',
          displayName: user.displayName || existing.displayName || '',
          currency: existing.currency || 'ZAR',
          createdAt: existing.createdAt || now,
          updatedAt: now,
        },
        { merge: false },
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  // Strictly in-memory OAuth access token (never stored in localStorage/sessionStorage)
  const [workspaceToken, setWorkspaceToken] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    void testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setWorkspaceToken(null);
      } else {
        ensureUserProfile(nextUser).catch((err) => {
          console.error('Failed to sync user profile:', err);
        });
      }
    });
    return () => unsub();
  }, []);

  const signInWithGoogle = useCallback(async (withWorkspaceScopes = false) => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const provider = createGoogleWorkspaceProvider(withWorkspaceScopes);
      const result = await signInWithPopup(auth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        setWorkspaceToken(credential.accessToken);
      }
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : 'Google Sign-In failed.';
      let friendly = raw;
      if (/access_denied|verification process|test/i.test(raw)) {
        friendly =
          'Google OAuth is still in Testing mode on project "anychat-sheets-bot". Add healthyfields.bus.hub@gmail.com to Test Users (or click Publish App) in Google Cloud Console -> Google Auth Platform -> Audience. Meanwhile, all workspace apps, AI chat, webhooks, and in-app browser work via your Kyknet.01 owner session.';
      } else if (/popup-closed-by-user/i.test(raw)) {
        friendly =
          'Google Sign-In popup closed (or blocked by Google OAuth verification in Testing mode). Add your Gmail to Test Users in Google Cloud Console -> Audience, or continue using your unlocked Kyknet.01 session.';
      } else if (/popup-blocked/i.test(raw)) {
        friendly = 'Sign-in popup was blocked by your browser. Allow popups for this site and try again.';
      }
      setAuthError(friendly);
      throw err;
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setWorkspaceToken(null);
    await signOut(auth);
  }, []);

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        workspaceToken,
        signingIn,
        authError,
        signInWithGoogle,
        signOutUser,
        getIdToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
