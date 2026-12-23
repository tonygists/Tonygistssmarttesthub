/**
 * Shared runtime-neutral helpers for Tonygists Smart Test Hub Virtual Classrooms
 * and Cloudflare Realtime SFU integration.
 *
 * Works identically in Node.js/Express, Cloudflare Workers, and browsers.
 * ZERO Node-only imports. ZERO third-party TURN credentials.
 */

export const SIMULATION_CLASSROOM_IDS = new Set([
  'cls_k0xlk2a',
  'cls_bio720x',
  'cls_xc45jqr',
  'CLS-9844',
  'CLS-4210',
  'CLS-XC45'
]);

export interface PublishedTrackDescriptor {
  mid: string;
  trackName: string;
  kind: 'audio' | 'video';
  source: 'camera' | 'microphone' | 'screen';
  enabled: boolean;
  publishedAt: string;
}

export interface ClassroomParticipantRecord {
  id: string;
  classroomId: string;
  userId: string;
  userName: string;
  userEmail: string;
  userRole: 'teacher' | 'student' | 'admin' | 'observer';
  regNumber?: string;
  schoolId?: string;
  schoolName?: string;
  status: 'online' | 'reconnecting' | 'left' | 'kicked' | 'active';
  isAudioMuted: boolean;
  isVideoOn: boolean;
  isScreenSharing: boolean;
  isHandRaised: boolean;
  sfuSessionId?: string;
  publishedTracks?: PublishedTrackDescriptor[];
  connectionState?: string;
  joinedAt: string;
  lastSeenAt: string;
  durationSeconds?: number;
}

export interface NormalizedClassroom {
  id: string;
  classroomId: string;
  code: string;
  classroomCode: string;
  title: string;
  topic?: string;
  description: string;
  subject: string;
  level: string;
  staffId?: string;
  staffEmail: string;
  staffName: string;
  hostEmail: string;
  hostName: string;
  schoolId: string;
  schoolName: string;
  date: string;
  startTime: string;
  durationMinutes: number;
  scheduledAt: string;
  actualStartTime?: string;
  actualEndTime?: string;
  startedAt?: string;
  endedAt?: string;
  expiresAt?: string;
  status: 'scheduled' | 'live' | 'active' | 'paused' | 'ended' | 'cancelled' | 'deleted';
  isLocked: boolean;
  isDeleted: boolean;
  requireLogin?: boolean;
  requireRegNumber?: boolean;
  isAudioMutedAll?: boolean;
  isChatDisabled?: boolean;
  targetAudience?: {
    type?: 'all' | 'schools' | 'classes';
    schoolIds?: string[];
    classes?: string[];
  };
  connectedCount?: number;
  allowLinkJoin: boolean;
  activeParticipantsCount: number;
  totalAttendanceCount: number;
  lectureNotes?: string;
  whiteboardData?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
  deletedBy?: string;
}

export type ClassroomValidationState =
  | 'live'
  | 'scheduled'
  | 'ended'
  | 'cancelled'
  | 'deleted'
  | 'locked'
  | 'expired'
  | 'unauthorized'
  | 'not_found';

export interface CloudflareRealtimeConfig {
  configured: boolean;
  appId: string;
  appSecret: string;
  apiBaseUrl: string;
  provider: 'cloudflare-realtime-sfu';
  diagnosticMessage: string;
}

export const PARTICIPANT_STALE_MS = 45_000;
export const CLOUDFLARE_REALTIME_API_BASE = 'https://rtc.live.cloudflare.com/v1';

export function isSimulationClassroomRecord(c: any): boolean {
  if (!c) return false;
  const id = String(c.id || c.classroomId || '').toLowerCase().trim();
  const code = String(c.code || c.classroomCode || '').toUpperCase().trim();
  return SIMULATION_CLASSROOM_IDS.has(id) || SIMULATION_CLASSROOM_IDS.has(code);
}

/**
 * Extract clean identifier from a full URL, path, query string, or raw code.
 */
export function extractClassroomLookupKey(rawInput: string): string {
  let clean = String(rawInput || '').trim();
  if (!clean) return '';

  try {
    clean = decodeURIComponent(clean);
  } catch {
    // keep raw
  }

  if (clean.includes('/classroom/')) {
    clean = clean.split('/classroom/')[1]?.split('?')[0]?.split('#')[0]?.split('/')[0]?.trim() || clean;
  } else if (clean.startsWith('classroom/')) {
    clean = clean.replace(/^classroom\//, '').split('?')[0]?.split('#')[0]?.split('/')[0]?.trim() || clean;
  } else if (clean.includes('?classroom=')) {
    clean = clean.split('?classroom=')[1]?.split('&')[0]?.trim() || clean;
  } else if (clean.includes('?classroomId=')) {
    clean = clean.split('?classroomId=')[1]?.split('&')[0]?.trim() || clean;
  } else if (clean.includes('?code=')) {
    clean = clean.split('?code=')[1]?.split('&')[0]?.trim() || clean;
  }

  return clean.replace(/^[/"']+|[/"']+$/g, '').trim();
}

export function normalizeLookupToken(value: string): string {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Normalizes both D1 snake_case rows (with metadata_json) and Firestore/Express camelCase docs
 * into a single canonical LiveClassroom shape.
 */
export function normalizeClassroomRecord(raw: any): NormalizedClassroom | null {
  if (!raw || typeof raw !== 'object') return null;

  let meta: Record<string, any> = {};
  if (raw.metadata_json) {
    if (typeof raw.metadata_json === 'string') {
      try {
        const parsed = JSON.parse(raw.metadata_json);
        if (parsed && typeof parsed === 'object') meta = parsed;
      } catch {
        // ignore invalid json
      }
    } else if (typeof raw.metadata_json === 'object') {
      meta = raw.metadata_json;
    }
  }

  const merged: Record<string, any> = { ...meta, ...raw };
  const id = String(merged.id || merged.classroomId || merged.classroom_id || '').trim();
  const code = String(merged.code || merged.classroomCode || merged.classroom_code || id).trim();
  if (!id && !code) return null;

  const finalId = id || code;
  const finalCode = (code || finalId).toUpperCase();

  const rawStatus = String(merged.status || 'scheduled').toLowerCase().trim();
  const isDeleted =
    Boolean(merged.isDeleted) ||
    merged.is_deleted === 1 ||
    merged.is_deleted === true ||
    rawStatus === 'deleted';

  const allowedStatuses = new Set(['scheduled', 'live', 'active', 'paused', 'ended', 'cancelled', 'deleted']);
  const status = (isDeleted
    ? 'deleted'
    : allowedStatuses.has(rawStatus)
    ? rawStatus
    : 'scheduled') as NormalizedClassroom['status'];

  const hostEmail = String(merged.staffEmail || merged.hostEmail || merged.host_email || '').trim().toLowerCase();
  const hostName = String(merged.staffName || merged.hostName || merged.host_name || 'Instructor').trim();
  const scheduledAt = String(merged.scheduledAt || merged.scheduled_at || '').trim();
  const startedAt = String(merged.actualStartTime || merged.startedAt || merged.started_at || '').trim() || undefined;
  const endedAt = String(merged.actualEndTime || merged.endedAt || merged.ended_at || '').trim() || undefined;

  let date = String(merged.date || '').trim();
  let startTime = String(merged.startTime || '').trim();
  if ((!date || !startTime) && scheduledAt) {
    const parsed = new Date(scheduledAt);
    if (!Number.isNaN(parsed.getTime())) {
      if (!date) date = parsed.toISOString().slice(0, 10);
      if (!startTime) startTime = parsed.toISOString().slice(11, 16);
    }
  }
  if (!date && (merged.createdAt || merged.created_at)) {
    const parsed = new Date(String(merged.createdAt || merged.created_at));
    if (!Number.isNaN(parsed.getTime())) date = parsed.toISOString().slice(0, 10);
  }

  return {
    id: finalId,
    classroomId: String(merged.classroomId || finalId),
    code: finalCode,
    classroomCode: String(merged.classroomCode || finalCode).toUpperCase(),
    title: String(merged.title || merged.topic || 'Virtual Classroom').trim(),
    topic: merged.topic ? String(merged.topic).trim() : undefined,
    description: String(merged.description || ''),
    subject: String(merged.subject || 'General'),
    level: String(merged.level || merged.classLevel || merged.class_level || 'All Levels'),
    staffId: merged.staffId ? String(merged.staffId) : undefined,
    staffEmail: hostEmail,
    staffName: hostName,
    hostEmail,
    hostName,
    schoolId: String(merged.schoolId || merged.school_id || ''),
    schoolName: String(merged.schoolName || merged.school_name || 'Tonygists Smart Test Hub'),
    date,
    startTime: startTime || '00:00',
    durationMinutes: Number(merged.durationMinutes || merged.duration_minutes || 60) || 60,
    scheduledAt: scheduledAt || String(merged.createdAt || merged.created_at || new Date().toISOString()),
    actualStartTime: startedAt,
    actualEndTime: endedAt,
    startedAt,
    endedAt,
    expiresAt: merged.expiresAt ? String(merged.expiresAt) : undefined,
    status,
    isLocked: Boolean(merged.isLocked || merged.is_locked === 1 || merged.is_locked === true),
    isDeleted,
    requireLogin: Boolean(merged.requireLogin),
    requireRegNumber: Boolean(merged.requireRegNumber),
    isAudioMutedAll: Boolean(merged.isAudioMutedAll),
    isChatDisabled: Boolean(merged.isChatDisabled),
    targetAudience: merged.targetAudience && typeof merged.targetAudience === 'object' ? merged.targetAudience : undefined,
    connectedCount: typeof merged.connectedCount === 'number' ? merged.connectedCount : undefined,
    allowLinkJoin: merged.allowLinkJoin !== false,
    activeParticipantsCount: Number(merged.activeParticipantsCount ?? merged.connectedCount ?? 0) || 0,
    totalAttendanceCount: Number(merged.totalAttendanceCount ?? 0) || 0,
    lectureNotes: merged.lectureNotes ? String(merged.lectureNotes) : undefined,
    whiteboardData: merged.whiteboardData ? String(merged.whiteboardData) : undefined,
    createdAt: String(merged.createdAt || merged.created_at || new Date().toISOString()),
    updatedAt: String(merged.updatedAt || merged.updated_at || new Date().toISOString()),
    deletedAt: merged.deletedAt || merged.deleted_at ? String(merged.deletedAt || merged.deleted_at) : undefined,
    deletedBy: merged.deletedBy || merged.deleted_by ? String(merged.deletedBy || merged.deleted_by) : undefined
  };
}

export function matchesClassroomIdentifier(cls: NormalizedClassroom | any, rawInput: string): boolean {
  const key = extractClassroomLookupKey(rawInput);
  if (!key || !cls) return false;
  const targetNorm = normalizeLookupToken(key);
  if (!targetNorm) return false;

  const candidates = [
    cls.id,
    cls.classroomId,
    cls.classroom_id,
    cls.code,
    cls.classroomCode,
    cls.classroom_code
  ];

  return candidates.some((c) => c && normalizeLookupToken(String(c)) === targetNorm);
}

export function isClassroomLiveStatus(status?: string | null): boolean {
  const s = String(status || '').toLowerCase().trim();
  return s === 'live' || s === 'active' || s === 'paused';
}

export function isClassroomEndedStatus(status?: string | null): boolean {
  const s = String(status || '').toLowerCase().trim();
  return s === 'ended' || s === 'completed';
}

export function isClassroomExpired(cls: NormalizedClassroom): boolean {
  if (!cls.expiresAt) return false;
  const exp = new Date(cls.expiresAt).getTime();
  return !Number.isNaN(exp) && Date.now() > exp && !isClassroomLiveStatus(cls.status);
}

export function computeClassroomAnalytics(
  classrooms: NormalizedClassroom[],
  participantCountByRoom: Record<string, number> = {}
) {
  const activeRecords = classrooms.filter(
    (c) => c && !c.isDeleted && c.status !== 'deleted' && !isSimulationClassroomRecord(c)
  );

  let liveNow = 0;
  let scheduled = 0;
  let completed = 0;
  let cancelled = 0;
  let totalParticipants = 0;

  const enriched = activeRecords.map((c) => {
    const count =
      typeof participantCountByRoom[c.id] === 'number'
        ? participantCountByRoom[c.id]
        : typeof c.connectedCount === 'number'
        ? c.connectedCount
        : 0;

    if (isClassroomLiveStatus(c.status)) {
      liveNow++;
      totalParticipants += count;
    } else if (isClassroomEndedStatus(c.status)) {
      completed++;
    } else if (c.status === 'cancelled') {
      cancelled++;
    } else {
      scheduled++;
    }

    return {
      ...c,
      connectedCount: count
    };
  });

  enriched.sort((a, b) => {
    const aLive = isClassroomLiveStatus(a.status) ? 1 : 0;
    const bLive = isClassroomLiveStatus(b.status) ? 1 : 0;
    if (aLive !== bLive) return bLive - aLive;
    const aTime = String(a.actualStartTime || a.scheduledAt || a.createdAt || '');
    const bTime = String(b.actualStartTime || b.scheduledAt || b.createdAt || '');
    return bTime.localeCompare(aTime);
  });

  return {
    total: enriched.length,
    liveNow,
    scheduled,
    completed,
    cancelled,
    totalParticipants,
    classrooms: enriched
  };
}

export function buildClassroomJoinUrl(origin: string | undefined | null, cls: { id: string; code?: string }): string {
  const cleanOrigin = String(origin || 'https://sth.tonygists.name.ng').trim().replace(/\/+$/, '');
  const key = cls.id || cls.code || '';
  return `${cleanOrigin}/classroom/${encodeURIComponent(key)}`;
}

export function checkClassroomJoinAccess(params: {
  classroom: NormalizedClassroom | null;
  isDeleted?: boolean;
  user?: {
    uid?: string;
    email?: string;
    role?: string;
    schoolId?: string;
    classLevel?: string;
    isAdmin?: boolean;
  } | null;
}): { allowed: boolean; state: ClassroomValidationState; reason?: string } {
  const { classroom, isDeleted, user } = params;

  if (isDeleted || (classroom && (classroom.isDeleted || classroom.status === 'deleted'))) {
    return {
      allowed: false,
      state: 'deleted',
      reason: 'This classroom has been deleted by the host or administrator and is no longer available.'
    };
  }

  if (!classroom) {
    return {
      allowed: false,
      state: 'not_found',
      reason: 'This classroom link or code was not found. Please verify the link or ask your teacher for a valid code.'
    };
  }

  const userEmail = String(user?.email || '').trim().toLowerCase();
  const isAdmin = Boolean(user?.isAdmin || user?.role === 'admin' || user?.role === 'super_admin');
  const isHost = Boolean(
    isAdmin ||
      (userEmail && classroom.staffEmail && userEmail === classroom.staffEmail) ||
      (userEmail && classroom.hostEmail && userEmail === classroom.hostEmail)
  );

  if (isClassroomEndedStatus(classroom.status)) {
    return {
      allowed: false,
      state: 'ended',
      reason: 'This classroom session has ended and is no longer accepting participants.'
    };
  }

  if (classroom.status === 'cancelled') {
    return {
      allowed: false,
      state: 'cancelled',
      reason: 'This classroom session has been cancelled.'
    };
  }

  if (isClassroomExpired(classroom)) {
    return {
      allowed: false,
      state: 'expired',
      reason: 'This classroom link has expired.'
    };
  }

  if (!isHost && classroom.isLocked) {
    return {
      allowed: false,
      state: 'locked',
      reason: 'This classroom is currently locked by the teacher. Please wait until it is unlocked.'
    };
  }

  if (!isHost && classroom.requireLogin && !userEmail && !user?.uid) {
    return {
      allowed: false,
      state: 'unauthorized',
      reason: 'Please sign in with your Tonygists account to join this classroom.'
    };
  }

  if (!isHost && user?.schoolId && classroom.schoolId && classroom.targetAudience?.type === 'schools') {
    const allowedSchools = Array.isArray(classroom.targetAudience.schoolIds)
      ? classroom.targetAudience.schoolIds
      : [classroom.schoolId];
    if (!allowedSchools.includes(user.schoolId)) {
      return {
        allowed: false,
        state: 'unauthorized',
        reason: `Access restricted to students of ${classroom.schoolName || 'the hosting school'}.`
      };
    }
  }

  if (!isHost && user?.classLevel && classroom.targetAudience?.type === 'classes') {
    const allowedClasses = Array.isArray(classroom.targetAudience.classes)
      ? classroom.targetAudience.classes
      : [];
    if (allowedClasses.length > 0 && !allowedClasses.includes(user.classLevel)) {
      return {
        allowed: false,
        state: 'unauthorized',
        reason: `This classroom is restricted to: ${allowedClasses.join(', ')}.`
      };
    }
  }

  if (isClassroomLiveStatus(classroom.status)) {
    return { allowed: true, state: 'live' };
  }

  return {
    allowed: isHost,
    state: 'scheduled',
    reason: isHost
      ? undefined
      : 'Your teacher has not started this classroom yet. Stay on this page to enter automatically when it starts.'
  };
}

/**
 * Deduplicate classroom participants by email/userId/id and drop stale heartbeats (> 45s).
 */
export function deduplicateParticipants(
  rawList: any[],
  staleWindowMs: number = PARTICIPANT_STALE_MS
): ClassroomParticipantRecord[] {
  const now = Date.now();
  const result: ClassroomParticipantRecord[] = [];

  for (const item of rawList || []) {
    if (!item || typeof item !== 'object') continue;
    const status = String(item.status || 'online').toLowerCase();
    if (status === 'left' || status === 'kicked') continue;

    const lastSeenIso = String(item.lastSeenAt || item.last_seen_at || item.joinedAt || '');
    const lastSeenMs = lastSeenIso ? new Date(lastSeenIso).getTime() : now;
    if (!Number.isNaN(lastSeenMs) && now - lastSeenMs > staleWindowMs) continue;

    const email = String(item.userEmail || item.user_email || '').trim().toLowerCase();
    const userId = String(item.userId || item.user_id || '').trim();
    const id = String(item.id || userId || email).trim();
    if (!id) continue;

    const normalized: ClassroomParticipantRecord = {
      id,
      classroomId: String(item.classroomId || item.classroom_id || ''),
      userId: userId || id,
      userName: String(item.userName || item.user_name || (email ? email.split('@')[0] : 'Participant')),
      userEmail: email,
      userRole: (item.userRole || item.role || 'student') as ClassroomParticipantRecord['userRole'],
      regNumber: item.regNumber ? String(item.regNumber) : undefined,
      schoolId: item.schoolId ? String(item.schoolId) : undefined,
      schoolName: item.schoolName ? String(item.schoolName) : undefined,
      status: status === 'reconnecting' ? 'reconnecting' : 'online',
      isAudioMuted: Boolean(item.isAudioMuted),
      isVideoOn: item.isVideoOn !== false,
      isScreenSharing: Boolean(item.isScreenSharing),
      isHandRaised: Boolean(item.isHandRaised),
      sfuSessionId: item.sfuSessionId ? String(item.sfuSessionId) : undefined,
      publishedTracks: Array.isArray(item.publishedTracks) ? item.publishedTracks : undefined,
      connectionState: item.connectionState ? String(item.connectionState) : undefined,
      joinedAt: String(item.joinedAt || item.joined_at || new Date().toISOString()),
      lastSeenAt: lastSeenIso || new Date().toISOString(),
      durationSeconds: Number(item.durationSeconds || 0)
    };

    const existingIdx = result.findIndex((p) => {
      if (normalized.userEmail && p.userEmail && normalized.userEmail === p.userEmail) return true;
      if (normalized.userId && p.userId && normalized.userId === p.userId) return true;
      if (normalized.id === p.id) return true;
      return false;
    });

    if (existingIdx >= 0) {
      const existing = result[existingIdx];
      const existingTs = new Date(existing.lastSeenAt || 0).getTime();
      const incomingTs = new Date(normalized.lastSeenAt || 0).getTime();
      const mergedTracks = normalized.publishedTracks?.length
        ? normalized.publishedTracks
        : existing.publishedTracks;
      const mergedSfu = normalized.sfuSessionId || existing.sfuSessionId;
      result[existingIdx] =
        incomingTs >= existingTs
          ? {
              ...existing,
              ...normalized,
              userRole: existing.userRole === 'teacher' || normalized.userRole === 'teacher' ? 'teacher' : normalized.userRole,
              sfuSessionId: mergedSfu,
              publishedTracks: mergedTracks
            }
          : {
              ...normalized,
              ...existing,
              userRole: existing.userRole === 'teacher' || normalized.userRole === 'teacher' ? 'teacher' : existing.userRole,
              sfuSessionId: mergedSfu,
              publishedTracks: mergedTracks
            };
    } else {
      result.push(normalized);
    }
  }

  return result;
}

/**
 * Reads Cloudflare Realtime SFU credentials strictly from server-side env vars.
 * Never returns the appSecret in public diagnostics.
 */
function readEnvSecret(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (
    (raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2) ||
    (raw.startsWith("'") && raw.endsWith("'") && raw.length >= 2)
  ) {
    return raw.slice(1, -1).trim();
  }
  return raw;
}

export function parseCloudflareRealtimeConfig(env: {
  CLOUDFLARE_REALTIME_APP_ID?: string;
  CLOUDFLARE_REALTIME_APP_SECRET?: string;
  CLOUDFLARE_REALTIME_APP_TOKEN?: string;
  CLOUDFLARE_REALTIME_SECRET?: string;
  CF_REALTIME_APP_ID?: string;
  CF_REALTIME_APP_SECRET?: string;
  CF_REALTIME_APP_TOKEN?: string;
  CLOUDFLARE_CALLS_APP_ID?: string;
  CLOUDFLARE_CALLS_APP_SECRET?: string;
  CLOUDFLARE_CALLS_APP_TOKEN?: string;
  REALTIME_APP_ID?: string;
  REALTIME_APP_SECRET?: string;
  REALTIME_APP_TOKEN?: string;
}): CloudflareRealtimeConfig {
  const appId =
    readEnvSecret(env.CLOUDFLARE_REALTIME_APP_ID) ||
    readEnvSecret(env.CF_REALTIME_APP_ID) ||
    readEnvSecret(env.CLOUDFLARE_CALLS_APP_ID) ||
    readEnvSecret(env.REALTIME_APP_ID);
  const appSecret =
    readEnvSecret(env.CLOUDFLARE_REALTIME_APP_SECRET) ||
    readEnvSecret(env.CLOUDFLARE_REALTIME_APP_TOKEN) ||
    readEnvSecret(env.CLOUDFLARE_REALTIME_SECRET) ||
    readEnvSecret(env.CF_REALTIME_APP_SECRET) ||
    readEnvSecret(env.CF_REALTIME_APP_TOKEN) ||
    readEnvSecret(env.CLOUDFLARE_CALLS_APP_SECRET) ||
    readEnvSecret(env.CLOUDFLARE_CALLS_APP_TOKEN) ||
    readEnvSecret(env.REALTIME_APP_SECRET) ||
    readEnvSecret(env.REALTIME_APP_TOKEN);

  if (!appId && !appSecret) {
    return {
      configured: false,
      appId: '',
      appSecret: '',
      apiBaseUrl: CLOUDFLARE_REALTIME_API_BASE,
      provider: 'cloudflare-realtime-sfu',
      diagnosticMessage:
        'Cloudflare Realtime SFU is not configured. Set CLOUDFLARE_REALTIME_APP_ID and CLOUDFLARE_REALTIME_APP_SECRET on the server.'
    };
  }
  if (!appId) {
    return {
      configured: false,
      appId: '',
      appSecret: '',
      apiBaseUrl: CLOUDFLARE_REALTIME_API_BASE,
      provider: 'cloudflare-realtime-sfu',
      diagnosticMessage: 'Missing CLOUDFLARE_REALTIME_APP_ID on the server.'
    };
  }
  if (!appSecret) {
    return {
      configured: false,
      appId,
      appSecret: '',
      apiBaseUrl: CLOUDFLARE_REALTIME_API_BASE,
      provider: 'cloudflare-realtime-sfu',
      diagnosticMessage: 'Missing CLOUDFLARE_REALTIME_APP_SECRET on the server.'
    };
  }

  return {
    configured: true,
    appId,
    appSecret,
    apiBaseUrl: `${CLOUDFLARE_REALTIME_API_BASE}/apps/${encodeURIComponent(appId)}`,
    provider: 'cloudflare-realtime-sfu',
    diagnosticMessage: 'Cloudflare Realtime SFU configured and ready.'
  };
}

async function cfRealtimeRequest(
  config: CloudflareRealtimeConfig,
  path: string,
  method: 'POST' | 'PUT' | 'GET',
  body?: unknown,
  timeoutMs = 12_000
): Promise<{ ok: boolean; status: number; data: any; error?: string }> {
  if (!config.configured) {
    return { ok: false, status: 503, data: null, error: config.diagnosticMessage };
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const res = await fetch(`${config.apiBaseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${config.appSecret}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller?.signal
    });

    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        data,
        error: data?.errorDescription || data?.error || data?.message || `Cloudflare Realtime API error (${res.status})`
      };
    }

    if (data?.errorCode) {
      return {
        ok: false,
        status: 502,
        data,
        error: data?.errorDescription || data?.errorCode
      };
    }

    return { ok: true, status: res.status, data };
  } catch (err: any) {
    return {
      ok: false,
      status: err?.name === 'AbortError' ? 504 : 502,
      data: null,
      error: err?.name === 'AbortError'
        ? 'Cloudflare Realtime API timed out.'
        : err?.message || 'Unable to reach Cloudflare Realtime API.'
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function cfSfuCreateSession(config: CloudflareRealtimeConfig) {
  return cfRealtimeRequest(config, '/sessions/new', 'POST');
}

export async function cfSfuNewTracks(
  config: CloudflareRealtimeConfig,
  sessionId: string,
  payload: {
    sessionDescription?: { type: 'offer' | 'answer'; sdp: string };
    tracks: Array<{
      location: 'local' | 'remote';
      trackName: string;
      mid?: string;
      sessionId?: string;
    }>;
  }
) {
  return cfRealtimeRequest(
    config,
    `/sessions/${encodeURIComponent(sessionId)}/tracks/new`,
    'POST',
    payload
  );
}

export async function cfSfuRenegotiate(
  config: CloudflareRealtimeConfig,
  sessionId: string,
  sessionDescription: { type: 'answer' | 'offer'; sdp: string }
) {
  return cfRealtimeRequest(
    config,
    `/sessions/${encodeURIComponent(sessionId)}/renegotiate`,
    'PUT',
    { sessionDescription }
  );
}

export async function cfSfuCloseTracks(
  config: CloudflareRealtimeConfig,
  sessionId: string,
  tracks: Array<{ mid: string }>,
  force = true
) {
  return cfRealtimeRequest(
    config,
    `/sessions/${encodeURIComponent(sessionId)}/tracks/close`,
    'PUT',
    { tracks, force }
  );
}
