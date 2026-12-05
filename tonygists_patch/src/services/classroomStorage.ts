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

const STORAGE_KEY = 'tg_virtual_classrooms_v1';
const TOMBSTONES_KEY = 'tg_deleted_classrooms_v1';

export interface ClassroomTombstone {
  classroomId: string;
  classroomCode?: string;
  title?: string;
  deletedAt: string;
  isDeleted: boolean;
}

export const DEFAULT_SEED_CLASSROOMS: LiveClassroom[] = [];

const SIMULATION_IDS = new Set(['cls_k0xlk2a', 'cls_bio720x', 'cls_xc45jqr', 'CLS-9844', 'CLS-4210', 'CLS-XC45']);

export function isSimulationClassroom(c: any): boolean {
  if (!c) return false;
  const id = (c.id || c.classroomId || '').toLowerCase();
  const code = (c.code || c.classroomCode || '').toUpperCase();
  if (SIMULATION_IDS.has(id) || SIMULATION_IDS.has(code)) return true;
  if (id === 'cls_k0xlk2a' || id === 'cls_bio720x' || id === 'cls_xc45jqr') return true;
  if (code === 'CLS-9844' || code === 'CLS-4210' || code === 'CLS-XC45') return true;
  return false;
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
  } catch (err) {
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
    if (!raw) {
      return [];
    }
    let parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }

    // 1. Get tombstone IDs to exclude deleted items
    const tombstones = getStoredTombstones();
    const tombstoneIds = new Set(tombstones.map(t => t.classroomId));

    // 2. Filter out tombstones, simulation records, and deleted records
    parsed = parsed.filter((c: LiveClassroom) => 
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

/**
 * Normalizes user-entered classroom code to a standard uppercase format (e.g. 'CLS-9844')
 */
export const normalizeClassroomCode = (raw: string): string => {
  if (!raw) return '';
  let clean = raw.trim().toUpperCase();
  // Handle space separated like "CLS 9844" -> "CLS-9844"
  if (/^CLS\s+\d+$/i.test(clean)) {
    clean = clean.replace(/\s+/, '-');
  }
  return clean;
};

/**
 * Single source of truth lookup for both shareable URL / ID (e.g. cls_k0xlk2a) and code (e.g. CLS-9844)
 */
export const findClassroomByIdOrCode = async (
  rawInput: string
): Promise<{ classroom: LiveClassroom | null; isDeleted?: boolean; notFound?: boolean }> => {
  if (!rawInput || !rawInput.trim()) {
    return { classroom: null, notFound: true };
  }

  let clean = rawInput.trim();

  // If a full URL or path was passed (e.g., https://.../classroom/cls_k0xlk2a or /classroom/cls_k0xlk2a or ?classroom=cls_k0xlk2a)
  if (clean.includes('/classroom/')) {
    clean = clean.split('/classroom/')[1]?.split('?')[0]?.split('/')[0]?.trim() || clean;
  } else if (clean.startsWith('classroom/')) {
    clean = clean.replace(/^classroom\//, '').split('?')[0]?.split('/')[0]?.trim();
  } else if (clean.includes('?classroom=')) {
    clean = clean.split('?classroom=')[1]?.split('&')[0]?.trim() || clean;
  } else if (clean.includes('?classroomId=')) {
    clean = clean.split('?classroomId=')[1]?.split('&')[0]?.trim() || clean;
  } else if (clean.includes('?code=')) {
    clean = clean.split('?code=')[1]?.split('&')[0]?.trim() || clean;
  }

  // Clean trailing and leading slashes/quotes
  clean = clean.replace(/^[/"']+|[/"']+$/g, '').trim();

  if (!clean) {
    return { classroom: null, notFound: true };
  }

  const normalizedCode = clean.toUpperCase().replace(/\s+/g, '');
  const normalizedNoHyphen = normalizedCode.replace(/-/g, '');

  // 1. FIRST: Query Shared Server API Endpoint (Instant across all devices, public links, and students)
  try {
    const serverRes = await fetch(`/api/classrooms/${encodeURIComponent(clean)}`);
    if (serverRes.ok) {
      const serverData = await serverRes.json();
      if (serverData.success && serverData.classroom) {
        if (serverData.isDeleted || serverData.classroom.isDeleted || serverData.classroom.status === 'deleted') {
          return { classroom: null, isDeleted: true };
        }
        upsertLocalClassroom(serverData.classroom);
        return { classroom: serverData.classroom };
      }
    }
  } catch (serverErr) {
    console.warn('Classroom server API query warning (falling back to cloud/local):', serverErr);
  }

  // 2. SECOND: Query Cloud Firestore (Authoritative Cloud Layer)
  try {
    // 2a. Direct doc lookup in classrooms collection
    const directDocSnap = await getDoc(doc(db, 'classrooms', clean));
    if (directDocSnap.exists()) {
      const data = { id: directDocSnap.id, ...directDocSnap.data() } as LiveClassroom;
      if (data.isDeleted || data.status === 'deleted') {
        return { classroom: null, isDeleted: true };
      }
      upsertLocalClassroom(data);
      return { classroom: data };
    }

    // 1b. Direct doc lookup in classroom_tombstones collection
    const tombSnap = await getDoc(doc(db, 'classroom_tombstones', clean));
    if (tombSnap.exists()) {
      return { classroom: null, isDeleted: true };
    }

    // 1c. Query by id or classroomId field directly in classrooms collection
    const qById = query(collection(db, 'classrooms'), where('id', '==', clean));
    const snapById = await getDocs(qById);
    if (!snapById.empty) {
      const data = { id: snapById.docs[0].id, ...snapById.docs[0].data() } as LiveClassroom;
      if (data.isDeleted || data.status === 'deleted') {
        return { classroom: null, isDeleted: true };
      }
      upsertLocalClassroom(data);
      return { classroom: data };
    }

    const qByClassroomId = query(collection(db, 'classrooms'), where('classroomId', '==', clean));
    const snapByClassroomId = await getDocs(qByClassroomId);
    if (!snapByClassroomId.empty) {
      const data = { id: snapByClassroomId.docs[0].id, ...snapByClassroomId.docs[0].data() } as LiveClassroom;
      if (data.isDeleted || data.status === 'deleted') {
        return { classroom: null, isDeleted: true };
      }
      upsertLocalClassroom(data);
      return { classroom: data };
    }

    // 1d. Query by code or classroomCode in classrooms
    const qByCode = query(collection(db, 'classrooms'), where('code', '==', clean.toUpperCase()));
    const snapByCode = await getDocs(qByCode);
    if (!snapByCode.empty) {
      const data = { id: snapByCode.docs[0].id, ...snapByCode.docs[0].data() } as LiveClassroom;
      if (data.isDeleted || data.status === 'deleted') {
        return { classroom: null, isDeleted: true };
      }
      upsertLocalClassroom(data);
      return { classroom: data };
    }

    const qByClassroomCode = query(collection(db, 'classrooms'), where('classroomCode', '==', clean.toUpperCase()));
    const snapByClassroomCode = await getDocs(qByClassroomCode);
    if (!snapByClassroomCode.empty) {
      const data = { id: snapByClassroomCode.docs[0].id, ...snapByClassroomCode.docs[0].data() } as LiveClassroom;
      if (data.isDeleted || data.status === 'deleted') {
        return { classroom: null, isDeleted: true };
      }
      upsertLocalClassroom(data);
      return { classroom: data };
    }

    // 1e. Check tombstones by classroomCode
    const qTombByCode = query(collection(db, 'classroom_tombstones'), where('classroomCode', '==', clean.toUpperCase()));
    const snapTombByCode = await getDocs(qTombByCode);
    if (!snapTombByCode.empty) {
      return { classroom: null, isDeleted: true };
    }

    // 1f. Fallback: Query all classrooms for case-insensitive / space-normalized match
    const allSnap = await getDocs(collection(db, 'classrooms'));
    let foundDoc: LiveClassroom | null = null;
    allSnap.forEach(d => {
      const dData = { id: d.id, ...d.data() } as LiveClassroom;
      const matchId = (dData.id && dData.id.toLowerCase() === clean.toLowerCase()) ||
                      (dData.classroomId && dData.classroomId.toLowerCase() === clean.toLowerCase());
      const dCode = (dData.code || dData.classroomCode || '').toUpperCase().replace(/\s+/g, '');
      const dCodeNoHyphen = dCode.replace(/-/g, '');
      if (matchId || dCode === normalizedCode || dCodeNoHyphen === normalizedNoHyphen) {
        foundDoc = dData;
      }
    });

    if (foundDoc) {
      const docItem = foundDoc as LiveClassroom;
      if (docItem.isDeleted || docItem.status === 'deleted') {
        return { classroom: null, isDeleted: true };
      }
      upsertLocalClassroom(docItem);
      return { classroom: docItem };
    }

    // 1g. Fallback: Query all tombstones
    const allTombsSnap = await getDocs(collection(db, 'classroom_tombstones'));
    let foundTomb = false;
    allTombsSnap.forEach(d => {
      const tData = d.data();
      const matchId = (tData.classroomId && tData.classroomId.toLowerCase() === clean.toLowerCase()) || d.id.toLowerCase() === clean.toLowerCase();
      const tCode = (tData.classroomCode || '').toUpperCase().replace(/\s+/g, '');
      const tCodeNoHyphen = tCode.replace(/-/g, '');
      if (matchId || tCode === normalizedCode || tCodeNoHyphen === normalizedNoHyphen) {
        foundTomb = true;
      }
    });

    if (foundTomb) {
      return { classroom: null, isDeleted: true };
    }

  } catch (cloudErr) {
    console.warn('Classroom lookup cloud query warning:', cloudErr);
  }

  // 2. SECOND: Check Local Tombstone Records
  const localTombstones = getStoredTombstones();
  const tombstoneMatch = localTombstones.find(t => 
    t.classroomId?.toLowerCase() === clean.toLowerCase() ||
    (t.classroomCode && t.classroomCode.toUpperCase().replace(/\s+/g, '') === normalizedCode) ||
    (t.classroomCode && t.classroomCode.toUpperCase().replace(/[-\s]/g, '') === normalizedNoHyphen)
  );
  if (tombstoneMatch) {
    return { classroom: null, isDeleted: true };
  }

  // 3. THIRD: Check Local Stored Classrooms (Fallback if offline)
  const localClassrooms = getStoredClassrooms();
  const localMatch = localClassrooms.find(c => {
    const matchId = (c.id && c.id.toLowerCase() === clean.toLowerCase()) || 
                    (c.classroomId && c.classroomId.toLowerCase() === clean.toLowerCase());
    const cCode = (c.code || c.classroomCode || '').toUpperCase().replace(/\s+/g, '');
    const cCodeNoHyphen = cCode.replace(/-/g, '');
    const matchCode = cCode === normalizedCode || cCodeNoHyphen === normalizedNoHyphen;
    return matchId || matchCode;
  });

  if (localMatch) {
    if (localMatch.isDeleted || localMatch.status === 'deleted') {
      return { classroom: null, isDeleted: true };
    }
    return { classroom: localMatch };
  }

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
