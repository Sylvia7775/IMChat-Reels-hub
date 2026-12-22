import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
void setPersistence(auth, browserLocalPersistence).catch(() => {});
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function isFirestoreQuotaError(error: unknown): boolean {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : JSON.stringify(error || '');
  return /quota\s*(limit\s*)?exceeded|resource[-_ ]exhausted|free daily read units|free tier database/i.test(
    raw
  );
}

export function formatFriendlyError(
  error: unknown,
  fallback = 'Something went wrong. Please try again.'
): string {
  if (isFirestoreQuotaError(error)) {
    return 'Daily database quota reached. Your post was kept locally and cloud sync will resume once quota resets.';
  }

  let message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : fallback;

  // Unwrap legacy JSON error envelopes so raw JSON / authInfo never appear in UI
  const trimmed = message.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: unknown; message?: unknown };
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        message = parsed.error.trim();
      } else if (typeof parsed.message === 'string' && parsed.message.trim()) {
        message = parsed.message.trim();
      } else {
        message = fallback;
      }
    } catch {
      message = fallback;
    }
  }

  if (isFirestoreQuotaError(message)) {
    return 'Daily database quota reached. Your post was kept locally and cloud sync will resume once quota resets.';
  }

  if (/missing or insufficient permissions|permission[-_ ]denied/i.test(message)) {
    return 'You do not have permission to perform this action right now. Please sign in and try again.';
  }

  return message || fallback;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const errInfo: FirestoreErrorInfo = {
    error: rawMessage,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));

  if (isFirestoreQuotaError(rawMessage)) {
    const quotaErr = new Error(
      'Daily database quota reached. Please try again after quota resets.'
    );
    quotaErr.name = 'FirestoreQuotaError';
    throw quotaErr;
  }

  throw new Error(formatFriendlyError(rawMessage, 'Database request failed. Please try again.'));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

