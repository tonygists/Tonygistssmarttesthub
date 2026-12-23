import { 
  doc, 
  setDoc, 
  updateDoc, 
  deleteDoc, 
  getDoc, 
  getDocs, 
  collection, 
  addDoc,
  query, 
  where,
  db 
} from '../firebase';
import { LiveClassroom } from '../types';
import { getAuthHeaders } from './firestore-adapter';
import {
  extractClassroomLookupKey,
  matchesClassroomIdentifier,
  normalizeClassroomRecord,
  isSimulationClassroomRecord,
  checkClassroomJoinAccess,
  type ClassroomValidationState,
  type NormalizedClassroom
} from '../utils/classroomHelpers';

const STORAGE_KEY = 'tg_virtual_classrooms_v1';
const TOMBSTONES_KEY = 'tg_deleted_classrooms_v1';
const LOOKUP_TIMEOUT_MS = 6000;

export interface ClassroomTombstone {
  classroomId: string;
  classroomCode?: string;
  title?: string;
  deletedAt: string;
  isDeleted: boolean;
}

export interface ClassroomValidationResult {
  success: boolean;
  valid: boolean;
  state: ClassroomValidationState | 'network_error';
  isDeleted: boolean;
  reason?: string;
  classroom: LiveClassroom | null;
  realtimeConfigured?: boolean;
  networkError?: boolean;
}

export interface ClassroomAnalyticsResponse {
  success: boolean;
  total: number;
  liveNow: number;
  scheduled: number;
  completed: number;
  cancelled: number;
  totalParticipants: number;
  classrooms: LiveClassroom[];
  realtimeConfigured?: boolean;
  timestamp?: string;
}

async function fetchWithTimeout(url: string, init?: RequestInit, timeoutMs = LOOKUP_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs = LOOKUP_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Lookup timeout')), timeoutMs);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

export const DEFAULT_SEED_CLASSROOMS: LiveClassroom[] = [];

export function isSimulationClassroom(c: any): boolean {
  return isSimulationClassroomRecord(c);
}

export function cleanObject<T extends Record<string, any>>(obj: T): T {
  const result: any = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        result[key] = cleanObject(value);
      } else {
        result[key] = value;
      }
    }
  }
  return result;
}

export const getStoredTombstones = (): ClassroomTombstone[] => {
  try {
    const raw = localStorage.getItem(TOMBSTONES_KEY);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch {
    return [];
  }
};

export const persistTombstoneLocally = (tombstone: ClassroomTombstone) => {
  try {
    const existing = getStoredTombstones();
    const updated = [tombstone, ...existing.filter(t => t.classroomId !== tombstone.classroomId)];
    localStorage.setItem(TOMBSTONES_KEY, JSON.stringify(updated));
  } catch (err) {
    console.warn('Failed to save tombstone locally:', err);
  }
};

export const getStoredClassrooms = (): LiveClassroom[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    let parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const tombstones = getStoredTombstones();
    const tombstoneIds = new Set(tombstones.map(t => t.classroomId));

    parsed = parsed.filter((c: LiveClassroom) =>
      c &&
      !isSimulationClassroom(c) &&
      !c.isDeleted &&
      c.status !== 'deleted' &&
      !tombstoneIds.has(c.id) &&
      !tombstoneIds.has(c.classroomId || '')
    );

    localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
    return parsed;
  } catch (err) {
    console.warn('Failed to parse cached classrooms:', err);
    return [];
  }
};

export const persistClassroomsToStorage = (classrooms: LiveClassroom[]) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(classrooms));
    window.dispatchEvent(new CustomEvent('tg_classrooms_updated', { detail: classrooms }));
  } catch (err) {
    console.warn('Failed to store classrooms locally:', err);
  }
};

export const upsertLocalClassroom = (classroom: LiveClassroom) => {
  const existing = getStoredClassrooms();
  const idx = existing.findIndex(c => c.id === classroom.id || (c.classroomId && c.classroomId === classroom.id));
  let updatedList: LiveClassroom[];
  if (idx >= 0) {
    updatedList = [...existing];
    updatedList[idx] = { ...updatedList[idx], ...classroom };
  } else {
    updatedList = [classroom, ...existing];
  }
  persistClassroomsToStorage(updatedList);
};

export const normalizeClassroomCode = (raw: string): string => {
  if (!raw) return '';
  let clean = raw.trim().toUpperCase();
  if (/^CLS\s+\d+$/i.test(clean)) {
    clean = clean.replace(/\s+/, '-');
  }
  return clean;
};

/**
 * Authoritative server analytics for Admin Panel & dashboards.
 */
export const fetchClassroomsAnalytics = async (schoolId?: string): Promise<ClassroomAnalyticsResponse | null> => {
  try {
    const authHeaders = await getAuthHeaders(false).catch(() => ({} as Record<string, string>));
    const qs = schoolId && schoolId !== 'all' ? `?schoolId=${encodeURIComponent(schoolId)}` : '';
    const res = await fetchWithTimeout(`/api/classrooms/analytics${qs}`, {
      method: 'GET',
      headers: authHeaders,
      cache: 'no-store'
    }, 8000);
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data || !data.success) return null;
    return {
      success: true,
      total: Number(data.total || 0),
      liveNow: Number(data.liveNow || 0),
      scheduled: Number(data.scheduled || 0),
      completed: Number(data.completed || 0),
      cancelled: Number(data.cancelled || 0),
      totalParticipants: Number(data.totalParticipants || 0),
      classrooms: Array.isArray(data.classrooms)
        ? data.classrooms.map((c: any) => (normalizeClassroomRecord(c) || c) as LiveClassroom)
        : [],
      realtimeConfigured: Boolean(data.realtimeConfigured),
      timestamp: data.timestamp
    };
  } catch (err) {
    console.warn('Classroom analytics fetch warning:', err);
    return null;
  }
};

/**
 * Timeout-guarded validation of a classroom link/ID/code.
 * Checks /api/classrooms/:id/validate first, then bounded Firestore lookup, then local cache.
 */
export const validateClassroomLink = async (
  rawInput: string,
  user?: {
    uid?: string;
    email?: string;
    role?: string;
    schoolId?: string;
    classLevel?: string;
    isAdmin?: boolean;
  } | null
): Promise<ClassroomValidationResult> => {
  const clean = extractClassroomLookupKey(rawInput);
  if (!clean) {
    return {
      success: false,
      valid: false,
      state: 'not_found',
      isDeleted: false,
      reason: 'Please enter a valid classroom link or code.',
      classroom: null
    };
  }

  let hadNetworkError = false;

  // 1. Authoritative backend validation endpoint (Express or Cloudflare Worker D1)
  try {
    const authHeaders = await getAuthHeaders(false).catch(() => ({} as Record<string, string>));
    const res = await fetchWithTimeout(`/api/classrooms/${encodeURIComponent(clean)}/validate`, {
      method: 'GET',
      headers: authHeaders,
      cache: 'no-store'
    }, LOOKUP_TIMEOUT_MS);

    const data = await res.json().catch(() => null);
    if (data && typeof data === 'object' && 'state' in data) {
      const normalizedCls = data.classroom ? (normalizeClassroomRecord(data.classroom) as LiveClassroom | null) : null;
      if (data.isDeleted) {
        return {
          success: false,
          valid: false,
          state: 'deleted',
          isDeleted: true,
          reason: data.reason || 'This classroom has been deleted and is no longer available.',
          classroom: null,
          realtimeConfigured: Boolean(data.realtimeConfigured)
        };
      }
      if (normalizedCls) {
        upsertLocalClassroom(normalizedCls);
        return {
          success: true,
          valid: Boolean(data.valid),
          state: (data.state || 'live') as ClassroomValidationState,
          isDeleted: false,
          reason: data.reason,
          classroom: normalizedCls,
          realtimeConfigured: Boolean(data.realtimeConfigured)
        };
      }
      // Server explicitly returned not_found (404) — still check Firestore fallback once in case host wrote only to Firestore
      if (res.status !== 404) {
        hadNetworkError = true;
      }
    } else if (!res.ok && res.status !== 404) {
      hadNetworkError = true;
    }
  } catch (err) {
    hadNetworkError = true;
    console.warn('Classroom validate API unreachable (trying bounded cloud/local lookup):', err);
  }

  // 2. Bounded Firestore fallback (parallel direct lookups + single fallback scan, all under 6s timeout)
  try {
    const directRes = await withTimeout(
      Promise.allSettled([
        getDoc(doc(db, 'classrooms', clean)),
        getDoc(doc(db, 'classroom_tombstones', clean)),
        getDocs(query(collection(db, 'classrooms'), where('code', '==', clean.toUpperCase())))
      ]),
      LOOKUP_TIMEOUT_MS
    );

    const [docSnapRes, tombSnapRes, codeSnapRes] = directRes;
    if (tombSnapRes.status === 'fulfilled' && tombSnapRes.value.exists()) {
      return {
        success: false,
        valid: false,
        state: 'deleted',
        isDeleted: true,
        reason: 'This classroom has been deleted and is no longer available.',
        classroom: null
      };
    }

    let foundRaw: any = null;
    if (docSnapRes.status === 'fulfilled' && docSnapRes.value.exists()) {
      foundRaw = { id: docSnapRes.value.id, ...docSnapRes.value.data() };
    } else if (codeSnapRes.status === 'fulfilled' && !codeSnapRes.value.empty) {
      const first = codeSnapRes.value.docs[0];
      foundRaw = { id: first.id, ...first.data() };
    } else {
      // Single bounded collection check for case/hyphen-insensitive matches
      const allSnap = await withTimeout(getDocs(collection(db, 'classrooms')), LOOKUP_TIMEOUT_MS);
      allSnap.forEach((d) => {
        if (foundRaw) return;
        const candidate = { id: d.id, ...d.data() };
        if (matchesClassroomIdentifier(candidate, clean)) {
          foundRaw = candidate;
        }
      });
    }

    if (foundRaw) {
      const normalized = normalizeClassroomRecord(foundRaw);
      const access = checkClassroomJoinAccess({
        classroom: normalized,
        isDeleted: Boolean(normalized?.isDeleted || normalized?.status === 'deleted'),
        user
      });
      if (access.state === 'deleted') {
        return {
          success: false,
          valid: false,
          state: 'deleted',
          isDeleted: true,
          reason: access.reason,
          classroom: null
        };
      }
      if (normalized) {
        upsertLocalClassroom(normalized as LiveClassroom);
        return {
          success: true,
          valid: access.allowed,
          state: access.state,
          isDeleted: false,
          reason: access.reason,
          classroom: normalized as LiveClassroom
        };
      }
    }
  } catch (cloudErr) {
    hadNetworkError = true;
    console.warn('Classroom bounded Firestore lookup warning:', cloudErr);
  }

  // 3. Local Tombstones & Cache fallback
  const localTombstone = getStoredTombstones().find((t) =>
    matchesClassroomIdentifier({ id: t.classroomId, code: t.classroomCode }, clean)
  );
  if (localTombstone) {
    return {
      success: false,
      valid: false,
      state: 'deleted',
      isDeleted: true,
      reason: 'This classroom has been deleted and is no longer available.',
      classroom: null
    };
  }

  const localMatch = getStoredClassrooms().find((c) => matchesClassroomIdentifier(c, clean));
  if (localMatch) {
    const normalized = normalizeClassroomRecord(localMatch) as NormalizedClassroom | null;
    const access = checkClassroomJoinAccess({
      classroom: normalized,
      isDeleted: Boolean(normalized?.isDeleted || normalized?.status === 'deleted'),
      user
    });
    return {
      success: access.state !== 'deleted',
      valid: access.allowed,
      state: access.state,
      isDeleted: access.state === 'deleted',
      reason: access.reason,
      classroom: access.state === 'deleted' ? null : (normalized as LiveClassroom)
    };
  }

  if (hadNetworkError) {
    return {
      success: false,
      valid: false,
      state: 'network_error',
      isDeleted: false,
      networkError: true,
      reason: 'Unable to reach the classroom server right now. Please check your connection and retry.',
      classroom: null
    };
  }

  return {
    success: false,
    valid: false,
    state: 'not_found',
    isDeleted: false,
    reason: 'This classroom link or code was not found. Please verify the link or enter a valid classroom code.',
    classroom: null
  };
};

/**
 * Single source of truth lookup (backwards compatible wrapper over validateClassroomLink).
 */
export const findClassroomByIdOrCode = async (
  rawInput: string
): Promise<{ classroom: LiveClassroom | null; isDeleted?: boolean; notFound?: boolean; networkError?: boolean }> => {
  const result = await validateClassroomLink(rawInput);
  if (result.isDeleted) return { classroom: null, isDeleted: true };
  if (result.classroom) return { classroom: result.classroom };
  if (result.networkError) return { classroom: null, networkError: true };
  return { classroom: null, notFound: true };
};

/**
 * Creates or updates a classroom record with synchronized classroomId and classroomCode
 */
export const upsertClassroom = async (classroom: LiveClassroom): Promise<{ success: boolean; syncedToCloud: boolean; error?: string }> => {
  const canonicalId = classroom.id || classroom.classroomId || ('cls_' + Math.random().toString(36).substring(2, 9));
  const canonicalCode = classroom.code || classroom.classroomCode || ('CLS-' + Math.floor(1000 + Math.random() * 9000));

  let safeScheduledAt = new Date().toISOString();
  if (classroom.scheduledAt) {
    safeScheduledAt = classroom.scheduledAt;
  } else if (classroom.date) {
    try {
      const timePart = classroom.startTime ? (classroom.startTime.includes(':') ? classroom.startTime : '10:00') : '10:00';
      const parsed = new Date(`${classroom.date}T${timePart}:00`);
      if (!isNaN(parsed.getTime())) {
        safeScheduledAt = parsed.toISOString();
      }
    } catch {
      safeScheduledAt = new Date().toISOString();
    }
  }

  const synchronizedData: LiveClassroom = {
    ...classroom,
    id: canonicalId,
    classroomId: canonicalId,
    code: canonicalCode,
    classroomCode: canonicalCode,
    status: classroom.status || 'scheduled',
    isDeleted: false,
    scheduledAt: safeScheduledAt,
    updatedAt: new Date().toISOString()
  };

  // 1. Immediately persist to localStorage for zero-latency UI reactivity
  upsertLocalClassroom(synchronizedData);

  const cleanData = cleanObject(synchronizedData);

  // 2. Persist to Shared Server API (Instant sync across all devices, students & public links)
  try {
    const headers = await getAuthHeaders(true);
    await fetch('/api/classrooms', {
      method: 'POST',
      headers,
      body: JSON.stringify(cleanData)
    });
  } catch (serverErr) {
    console.warn('Classroom server API sync warning:', serverErr);
  }

  // 3. Attempt Firestore Cloud Persistence
  try {
    const clsRef = doc(db, 'classrooms', canonicalId);
    await setDoc(clsRef, cleanData, { merge: true });
    return { success: true, syncedToCloud: true };
  } catch (err: any) {
    console.warn('Classroom cloud sync encountered an issue (saved locally and on server):', err?.message || err);
    return { 
      success: true, 
      syncedToCloud: false, 
      error: err?.message || 'Saved locally on this device. Cloud sync will retry.' 
    };
  }
};

export const updateClassroomFields = async (classroomId: string, fields: Partial<LiveClassroom>): Promise<void> => {
  const cleanFields = cleanObject(fields);

  // 1. Update localStorage
  const existing = getStoredClassrooms();
  const updatedList = existing.map(c => {
    if (c.id === classroomId || c.classroomId === classroomId) {
      return { ...c, ...cleanFields, updatedAt: new Date().toISOString() };
    }
    return c;
  });
  persistClassroomsToStorage(updatedList);

  // 2. Update Shared Server API
  try {
    const headers = await getAuthHeaders(true);
    await fetch(`/api/classrooms/${encodeURIComponent(classroomId)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(cleanFields)
    });
  } catch (serverErr) {
    console.warn('Server classroom patch warning:', serverErr);
  }

  // 3. Update Firestore
  try {
    const clsRef = doc(db, 'classrooms', classroomId);
    await updateDoc(clsRef, { ...cleanFields, updatedAt: new Date().toISOString() });
  } catch (err) {
    console.warn('Classroom update cloud sync warning:', err);
  }
};

/**
 * Syncs all locally cached classrooms to the shared server repository
 */
export const syncAllLocalClassroomsToServer = async (): Promise<void> => {
  try {
    const local = getStoredClassrooms();
    if (local && local.length > 0) {
      const headers = await getAuthHeaders(true);
      await fetch('/api/classrooms/sync', {
        method: 'POST',
        headers,
        body: JSON.stringify({ classrooms: cleanObject(local) })
      });
    }
  } catch (err) {
    console.warn('Failed to sync local classrooms to server:', err);
  }
};

/**
 * Handles deletion with tombstone persistence so deleted links/codes show 'Classroom Deleted'
 */
export const removeClassroom = async (
  classroomId: string, 
  code?: string, 
  title?: string, 
  deletedByEmail?: string
): Promise<void> => {
  const existing = getStoredClassrooms();
  const found = existing.find(c => c.id === classroomId || c.classroomId === classroomId);
  const resolvedCode = code || found?.code || found?.classroomCode || '';
  const resolvedTitle = title || found?.title || '';
  const operator = deletedByEmail || found?.staffEmail || 'Admin/Host';

  const tombstone: ClassroomTombstone = {
    classroomId,
    classroomCode: resolvedCode,
    title: resolvedTitle,
    deletedAt: new Date().toISOString(),
    isDeleted: true
  };

  // 1. Save tombstone locally & remove from active local store
  persistTombstoneLocally(tombstone);
  const updatedList = existing.filter(c => c.id !== classroomId && c.classroomId !== classroomId);
  persistClassroomsToStorage(updatedList);

  // 2. Delete / Tombstone on Shared Server API
  try {
    const headers = await getAuthHeaders(false);
    await fetch(`/api/classrooms/${encodeURIComponent(classroomId)}`, {
      method: 'DELETE',
      headers
    });
  } catch (serverErr) {
    console.warn('Server classroom delete warning:', serverErr);
  }

  // 3. Update Firestore with tombstone record, update status to 'deleted', and dispatch notification
  try {
    // Write tombstone doc
    await setDoc(doc(db, 'classroom_tombstones', classroomId), tombstone);

    // Update classroom doc with isDeleted and status 'deleted' so all live subscribers receive the event immediately
    await setDoc(doc(db, 'classrooms', classroomId), {
      id: classroomId,
      classroomId,
      title: resolvedTitle,
      code: resolvedCode,
      isDeleted: true,
      status: 'deleted',
      deletedAt: new Date().toISOString(),
      deletedBy: operator,
      updatedAt: new Date().toISOString()
    }, { merge: true });

    // Also delete document if needed or keep marked as deleted
    deleteDoc(doc(db, 'classrooms', classroomId)).catch(() => {});

    // 3. Dispatch Notification to Admin and All Users
    const notificationPayload = {
      title: `Classroom Deleted: ${resolvedTitle || resolvedCode || classroomId}`,
      message: `Virtual classroom "${resolvedTitle || resolvedCode}" (${resolvedCode}) was deleted by ${operator}.`,
      type: 'classroom_deleted',
      category: 'classroom',
      sender: operator,
      target: 'all',
      createdAt: new Date().toISOString(),
      readBy: []
    };

    await addDoc(collection(db, 'notifications'), notificationPayload).catch((err) => {
      console.warn('Admin notification creation warning:', err);
    });
  } catch (err) {
    console.warn('Classroom delete cloud sync warning:', err);
  }
};
