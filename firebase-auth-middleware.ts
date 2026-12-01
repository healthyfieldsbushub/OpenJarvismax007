import type { Request, Response, NextFunction } from 'express';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import { extractOwnerSessionToken, verifyOwnerSessionToken } from './owner-auth.ts';

if (!getApps().length) {
  initializeApp({
    projectId: firebaseConfig.projectId,
  });
}

export const adminAuth = getAuth();

export interface FirebaseAuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
}

export async function requireFirebaseAuth(
  req: FirebaseAuthRequest,
  res: Response,
  next: NextFunction,
) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      return res.status(401).json({ error: 'Missing authentication token.' });
    }
    try {
      const decoded = await adminAuth.verifyIdToken(token);
      req.firebaseUser = decoded;
      return next();
    } catch {
      return res.status(401).json({ error: 'Invalid or expired authentication token. Please sign in again.' });
    }
  }

  // Fallback: if the owner has already unlocked the private workspace password gate,
  // allow owner-scoped server operations even when Google Sign-In OAuth is pending verification.
  const ownerToken = extractOwnerSessionToken(req);
  const ownerSession = verifyOwnerSessionToken(ownerToken);
  if (ownerSession) {
    req.firebaseUser = {
      uid: 'owner_workspace',
      email: 'owner@openjarvis.local',
      sub: 'owner_workspace',
    } as unknown as DecodedIdToken;
    return next();
  }

  return res.status(401).json({ error: 'Unlock your workspace or sign in with Google to perform this action.' });
}
