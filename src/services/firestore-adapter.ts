// Custom client-side Firestore adapter to redirect all data queries to our server API
const API_BASE = '/api/db';

let authTokenProvider: ((forceRefresh?: boolean) => Promise<string | null>) | null = null;
export function setAuthTokenProvider(provider: (forceRefresh?: boolean) => Promise<string | null>) {
  authTokenProvider = provider;
}

export async function getAuthHeaders(includeJsonContentType = false, forceRefresh = false): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (includeJsonContentType) {
    headers['Content-Type'] = 'application/json';
  }
  try {
    if (authTokenProvider) {
      const token = await authTokenProvider(forceRefresh);
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
        return headers;
      }
    }
    if (typeof window !== 'undefined') {
      const pinToken = localStorage.getItem('cbt_pin_session_token');
      if (pinToken) {
        headers['Authorization'] = `Bearer ${pinToken}`;
      }
    }
  } catch {
    // Best-effort auth header
  }
  return headers;
}

let lastAuthExpiredDispatch = 0;
function dispatchAuthExpired(detail?: { url?: string; status?: number }) {
  if (typeof window === 'undefined') return;
  const hasActivePortalCache = Boolean(
    localStorage.getItem('cbt_user') || localStorage.getItem('cbt_pin_session_token')
  );
  if (!hasActivePortalCache) return;
  const now = Date.now();
  if (now - lastAuthExpiredDispatch < 3000) return;
  lastAuthExpiredDispatch = now;
  window.dispatchEvent(new CustomEvent('sth:auth-expired', { detail: detail || {} }));
}

export async function authFetch(
  input: string,
  init: RequestInit = {},
  includeJsonContentType = false
): Promise<Response> {
  const initialHeaders = await getAuthHeaders(includeJsonContentType, false);
  const mergedInitialHeaders = {
    ...initialHeaders,
    ...(init.headers && typeof init.headers === 'object' ? (init.headers as Record<string, string>) : {})
  };
  let res = await fetch(input, { ...init, headers: mergedInitialHeaders });

  if (res.status === 401 && authTokenProvider) {
    const refreshedToken = await authTokenProvider(true).catch(() => null);
    if (refreshedToken) {
      const refreshedHeaders: Record<string, string> = {
        ...mergedInitialHeaders,
        Authorization: `Bearer ${refreshedToken}`
      };
      if (includeJsonContentType) {
        refreshedHeaders['Content-Type'] = 'application/json';
      }
      res = await fetch(input, { ...init, headers: refreshedHeaders });
    }
    if (res.status === 401) {
      dispatchAuthExpired({ url: input, status: 401 });
    }
  }

  return res;
}

export function collection(dbInstance: any, path: string, ...segments: string[]): any {
  const fullPath = [path, ...segments].filter(Boolean).join('/');
  return {
    type: 'collection',
    path: fullPath
  };
}

export function doc(dbInstanceOrColRef: any, pathOrId: string, ...segments: string[]): any {
  let fullPath = '';
  if (dbInstanceOrColRef && dbInstanceOrColRef.type === 'collection') {
    fullPath = [dbInstanceOrColRef.path, pathOrId, ...segments].filter(Boolean).join('/');
  } else if (dbInstanceOrColRef && dbInstanceOrColRef.type === 'doc') {
    fullPath = [dbInstanceOrColRef.path, pathOrId, ...segments].filter(Boolean).join('/');
  } else {
    fullPath = [pathOrId, ...segments].filter(Boolean).join('/');
  }
  return {
    type: 'doc',
    path: fullPath,
    id: fullPath.split('/').pop() || ''
  };
}

export function query(collectionRef: any, ...constraints: any[]): any {
  return {
    type: 'query',
    path: collectionRef.path,
    constraints: constraints.filter(Boolean)
  };
}

export function where(field: string, op: string, value: any): any {
  return { type: 'where', field, op, value };
}

export function orderBy(field: string, direction: 'asc' | 'desc' = 'asc'): any {
  return { type: 'orderBy', field, direction };
}

export function limit(value: number): any {
  return { type: 'limit', value };
}

export function startAfter(value: any): any {
  return { type: 'startAfter', value };
}

// Special helpers matching Firebase behaviors
export function serverTimestamp(): any {
  return new Date().toISOString();
}

export function increment(value: number): any {
  return { _type: 'increment', value };
}

export function arrayUnion(...items: any[]) {
  return { _type: 'arrayUnion', items };
}

export function arrayRemove(...items: any[]) {
  return { _type: 'arrayRemove', items };
}

// Helper to convert arbitrary data to JSON-safe data
function serializeData(data: any): any {
  if (data === undefined) return null;
  if (data instanceof Date) return data.toISOString();
  if (Array.isArray(data)) return data.map(serializeData);
  if (data && typeof data === 'object') {
    const res: any = {};
    for (const k of Object.keys(data)) {
      res[k] = serializeData(data[k]);
    }
    return res;
  }
  return data;
}

// Document Snapshot Interface
class DocumentSnapshot {
  id: string;
  ref: any;
  _data: any;
  _fromError?: boolean;
  _errorMessage?: string;

  constructor(id: string, ref: any, data: any, fromError = false, errorMessage?: string) {
    this.id = id;
    this.ref = ref;
    this._data = data;
    this._fromError = fromError;
    this._errorMessage = errorMessage;
  }

  exists() {
    return this._data !== null && this._data !== undefined;
  }

  data() {
    return this._data;
  }

  get(fieldPath: string) {
    return this._data?.[fieldPath];
  }
}

// Query Snapshot Interface
class QuerySnapshot {
  docs: DocumentSnapshot[];
  empty: boolean;
  size: number;
  _fromError?: boolean;
  _errorMessage?: string;

  constructor(docs: DocumentSnapshot[], fromError = false, errorMessage?: string) {
    this.docs = docs;
    this.empty = docs.length === 0;
    this.size = docs.length;
    this._fromError = fromError;
    this._errorMessage = errorMessage;
  }

  forEach(callback: (doc: DocumentSnapshot) => void) {
    this.docs.forEach(callback);
  }

  docChanges() {
    // Return all added changes by default
    return this.docs.map(doc => ({
      type: 'added',
      doc
    }));
  }
}

// Helper to extract detailed error messages from API responses
async function extractErrorMessage(action: string, res: Response): Promise<string> {
  let details = '';
  try {
    const text = await res.text();
    try {
      const json = JSON.parse(text);
      details = json.error || json.message || json.details || text;
    } catch {
      details = text;
    }
  } catch {
    details = res.statusText || `HTTP ${res.status}`;
  }
  if (!details || details.trim() === '') {
    if (res.status === 405) {
      details = 'HTTP 405 Method Not Allowed (API backend unavailable on static host; ensure Cloudflare Pages Functions or Worker/Express server is active)';
    } else {
      details = res.statusText ? `HTTP ${res.status} ${res.statusText}` : `HTTP ${res.status}`;
    }
  }
  return `${action} failed (${res.status}): ${details}`;
}

// REST call helpers
export async function getDoc(docRef: any) {
  try {
    const res = await authFetch(`${API_BASE}/doc?path=${encodeURIComponent(docRef.path)}`, {}, false);
    if (!res.ok) {
      if (res.status === 404) return new DocumentSnapshot(docRef.id, docRef, null, false);
      const errMsg = await extractErrorMessage('getDoc', res);
      throw new Error(errMsg);
    }
    const body = await res.json();
    return new DocumentSnapshot(docRef.id, docRef, body.doc, false);
  } catch (err: any) {
    console.error('getDoc error:', err);
    return new DocumentSnapshot(docRef.id, docRef, null, true, err?.message || 'Database getDoc failed');
  }
}

export async function getDocs(queryOrColRef: any) {
  try {
    const isQuery = queryOrColRef.type === 'query';
    const path = queryOrColRef.path;
    const body: any = { path };
    if (isQuery) {
      body.constraints = queryOrColRef.constraints;
    }

    const res = await authFetch(
      `${API_BASE}/query`,
      {
        method: 'POST',
        body: JSON.stringify(body)
      },
      true
    );

    if (!res.ok) {
      const errMsg = await extractErrorMessage('getDocs', res);
      throw new Error(errMsg);
    }
    const data = await res.json();
    const docs = (data.docs || []).map((d: any) => {
      const id = d.id || d.uid || d.classroomId || d.examId || '';
      return new DocumentSnapshot(id, doc(null, `${path}/${id}`), d, false);
    });
    return new QuerySnapshot(docs, false);
  } catch (err: any) {
    console.error('getDocs error:', err);
    return new QuerySnapshot([], true, err?.message || 'Database query failed');
  }
}

export async function setDoc(docRef: any, data: any, options?: { merge?: boolean }) {
  try {
    const serialized = serializeData(data);
    const res = await authFetch(
      `${API_BASE}/doc`,
      {
        method: 'POST',
        body: JSON.stringify({
          path: docRef.path,
          data: serialized,
          merge: options?.merge ?? false
        })
      },
      true
    );
    if (!res.ok) {
      const errMsg = await extractErrorMessage('setDoc', res);
      throw new Error(errMsg);
    }
    const result = await res.json();
    
    // Notify onSnapshot listeners
    triggerSnapshotListeners(docRef.path);
    return result;
  } catch (err) {
    console.error('setDoc error:', err);
    throw err;
  }
}

export async function addDoc(colRef: any, data: any) {
  try {
    const serialized = serializeData(data);
    const res = await authFetch(
      `${API_BASE}/collection`,
      {
        method: 'POST',
        body: JSON.stringify({
          path: colRef.path,
          data: serialized
        })
      },
      true
    );
    if (!res.ok) {
      const errMsg = await extractErrorMessage('addDoc', res);
      throw new Error(errMsg);
    }
    const result = await res.json();
    
    // Notify onSnapshot listeners
    triggerSnapshotListeners(colRef.path);
    return {
      id: result.id,
      path: result.path
    };
  } catch (err) {
    console.error('addDoc error:', err);
    throw err;
  }
}

export async function updateDoc(docRef: any, data: any) {
  // updateDoc is equivalent to setDoc with merge: true
  return setDoc(docRef, data, { merge: true });
}

export async function deleteDoc(docRef: any) {
  try {
    const res = await authFetch(
      `${API_BASE}/doc?path=${encodeURIComponent(docRef.path)}`,
      { method: 'DELETE' },
      false
    );
    if (!res.ok) {
      const errMsg = await extractErrorMessage('deleteDoc', res);
      throw new Error(errMsg);
    }
    const result = await res.json();
    
    // Notify onSnapshot listeners
    triggerSnapshotListeners(docRef.path);
    return result;
  } catch (err) {
    console.error('deleteDoc error:', err);
    throw err;
  }
}

// Transaction API support
export async function runTransaction(dbInstance: any, updateFn: any): Promise<any> {
  const transactionObject = {
    get: async (docRef: any) => {
      return getDoc(docRef);
    },
    set: async (docRef: any, data: any, options?: any) => {
      return setDoc(docRef, data, options);
    },
    update: async (docRef: any, data: any) => {
      return updateDoc(docRef, data);
    },
    delete: async (docRef: any) => {
      return deleteDoc(docRef);
    }
  };
  return updateFn(transactionObject);
}

// WriteBatch API support
export function writeBatch(dbInstance: any): any {
  const ops: any[] = [];
  return {
    set(docRef: any, data: any, options?: any) {
      ops.push({ type: 'set', path: docRef.path, data: serializeData(data), merge: options?.merge ?? false });
    },
    update(docRef: any, data: any) {
      ops.push({ type: 'set', path: docRef.path, data: serializeData(data), merge: true });
    },
    delete(docRef: any) {
      ops.push({ type: 'delete', path: docRef.path });
    },
    async commit() {
      try {
        const res = await authFetch(
          `${API_BASE}/batch`,
          {
            method: 'POST',
            body: JSON.stringify({ operations: ops })
          },
          true
        );
        if (!res.ok) {
          const errMsg = await extractErrorMessage('batch commit', res);
          throw new Error(errMsg);
        }
        
        // Notify listeners for all updated paths
        ops.forEach(op => triggerSnapshotListeners(op.path));
      } catch (err) {
        console.error('Batch commit error:', err);
        throw err;
      }
    }
  };
}

// onSnapshot Implementation with immediate query fetch and lightweight real-time polling updates
const snapshotListeners = new Map<string, Set<() => void>>();

function triggerSnapshotListeners(path: string) {
  // Trigger listeners matching the exact path, parent paths, or collection paths
  const segments = path.split('/');
  for (let i = segments.length; i > 0; i--) {
    const parentPath = segments.slice(0, i).join('/');
    const listeners = snapshotListeners.get(parentPath);
    if (listeners) {
      listeners.forEach(cb => cb());
    }
  }
}

export function refreshAllSnapshotListeners() {
  snapshotListeners.forEach((listeners) => {
    listeners.forEach((cb) => cb());
  });
}

export function onSnapshot(queryOrDocRef: any, onNext: any, onError?: any): any {
  const path = queryOrDocRef.path;
  const isDoc = queryOrDocRef.type === 'doc';

  const runUpdate = async () => {
    try {
      if (isDoc) {
        const snap = await getDoc(queryOrDocRef);
        if (snap._fromError) {
          if (onError) onError(new Error(snap._errorMessage || 'Transient database error fetching document snapshot'));
          return;
        }
        onNext(snap);
      } else {
        const snap = await getDocs(queryOrDocRef);
        if (snap._fromError) {
          if (onError) onError(new Error(snap._errorMessage || `Transient database error fetching ${path} snapshot`));
          return;
        }
        onNext(snap);
      }
    } catch (err) {
      if (onError) onError(err);
    }
  };

  // Immediate execution
  runUpdate();

  // Register in listener directory
  if (!snapshotListeners.has(path)) {
    snapshotListeners.set(path, new Set());
  }
  snapshotListeners.get(path)!.add(runUpdate);

  // Visibility-aware 20s polling to keep multi-user sync active without Worker subrequest storms
  const pollInterval = setInterval(() => {
    if (typeof document !== 'undefined' && document.hidden) return;
    runUpdate();
  }, 20000);

  return () => {
    clearInterval(pollInterval);
    const listeners = snapshotListeners.get(path);
    if (listeners) {
      listeners.delete(runUpdate);
      if (listeners.size === 0) {
        snapshotListeners.delete(path);
      }
    }
  };
}

// Initialize placeholder function matching standard Firestore SDK setups
export function initializeFirestore(app: any, config: any, databaseId?: string): any {
  return { type: 'db' };
}

export function getFirestore(app: any): any {
  return { type: 'db' };
}

export function persistentLocalCache(options: any): any {
  return {};
}

export function persistentMultipleTabManager(): any {
  return {};
}
