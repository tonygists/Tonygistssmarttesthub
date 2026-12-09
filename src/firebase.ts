import { initializeApp } from 'firebase/app';
import { getAuth, setPersistence, browserLocalPersistence } from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';

import { getStorage } from './services/storage-adapter';
import { setAuthTokenProvider } from './services/firestore-adapter';

// Initialize Firebase App for client Auth
const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

setAuthTokenProvider(async (forceRefresh = false) => {
  try {
    if (typeof (auth as any).authStateReady === 'function') {
      await (auth as any).authStateReady().catch(() => {});
    }
    if (auth.currentUser) {
      return await auth.currentUser.getIdToken(forceRefresh);
    }
  } catch {
    // Ignore token fetch errors
  }
  if (typeof window !== 'undefined') {
    return localStorage.getItem('cbt_pin_session_token');
  }
  return null;
});

// Explicitly set browserLocalPersistence for Auth
if (typeof window !== 'undefined') {
  setPersistence(auth, browserLocalPersistence).catch((err) => {
    console.warn("Could not set auth local persistence:", err);
  });
}

// Re-export Data Engine SDK functions & instances
export const db: any = { name: 'server_db' };
export const storage = getStorage();

export { firebaseConfig };

export * from './services/firestore-adapter';
export * from './services/storage-adapter';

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

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Data Engine Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
