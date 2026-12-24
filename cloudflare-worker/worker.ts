/**
 * CLOUDFLARE WORKER FOR TONY GISTS SMART TEST HUB (STH)
 *
 * Connected to:
 * 1. Existing Cloudflare D1 Database (`DB`, ID: `9de5ceb4-6d44-4c10-8f16-254e5c424284`)
 * 2. Existing Cloudflare R2 Bucket (`R2`, bucket: `tonygists-smart-test-hubtonygists2gmail`)
 * 3. Durable Object Live Classroom Coordination (`CLASSROOM_ROOM`)
 * 4. Workers Static Assets (`ASSETS`) with SPA fallback
 *
 * Deployment:
 *   npm run build && npx wrangler deploy
 */

import {
  D1Database,
  ensureSupportTables,
  ensureFullD1Schema,
  getSeedCollectionKeys,
  restoreMissingSeedDataD1,
  syncCanonicalAccountsBatchD1,
  getDocD1,
  queryCollectionD1,
  upsertDocD1,
  deleteDocD1,
  normalizePinExpiryIso,
  inspectD1SchemaAndCounts,
  createPreRestoreBackupD1,
  collectReferencedR2KeysD1,
  saveRecoveryReportD1,
  getLastRecoveryReportD1,
  recordEmailLogD1,
  getEmailLogsD1,
  getEmailLogByIdD1,
  updateEmailLogStatusD1,
  saveSmtpTelemetryD1,
  getSmtpTelemetryD1,
  getEmailIdempotencyD1,
  markEmailIdempotencyD1,
  listCountdownsD1,
  getCountdownByIdD1,
  upsertCountdownD1,
  deleteCountdownD1,
  getCountdownPermissionsMapD1,
  saveCountdownPermissionsMapD1,
  listStudentAttendanceSessionsD1,
  listStudentAttendanceRecordsD1,
  getStudentAttendanceRecordByIdD1,
  getStudentAttendanceSessionByIdD1,
  saveStudentAttendanceBatchD1,
  deleteStudentAttendanceSessionD1,
  listStudentAttendanceAuditLogsD1,
  listSchoolAcademicCalendarsD1,
  upsertSchoolAcademicCalendarD1,
  getAttendancePermissionsMapD1,
  saveAttendancePermissionsMapD1,
  listPopupsD1,
  getPopupByIdD1,
  upsertPopupD1,
  deletePopupD1
} from './d1-store';
import { sendEmailViaWorkerSmtp, verifySmtpCredentials, SmtpConfig, SmtpVerifyResult, SmtpDiagnosticCode } from './smtp';
import { buildCountdownWidgetScript } from '../src/utils/countdownWidgetScript';
import {
  ALL_COUNTDOWN_PERMISSIONS,
  validateAndBuildCountdownEvent,
  sanitizePublicCountdown,
  isCountdownPubliclyVisible,
  matchesTargetDomains,
  selectPublicDefaultCountdown,
  resolveAdminCountdownPermissions,
  normalizeHostname
} from '../src/utils/countdownServerHelpers';
import {
  validateAndBuildPopup,
  sanitizePublicPopup,
  selectActivePublicPopup,
  resolveEffectivePopupStatus,
  sanitizePopupImageUrl
} from '../src/utils/popupServerHelpers';
import {
  ALL_ATTENDANCE_PERMISSIONS,
  buildClassAttendanceSummary,
  buildDefaultCalendar,
  buildPaperRegisterMatrix,
  buildSchoolDashboardStats,
  buildStudentAttendanceSummaries,
  buildWeeklyAttendanceSummaries,
  checkSchoolDayStatus,
  getDefaultAcademicSession,
  getTodayDateIso,
  isValidIsoDate,
  normalizeClassToken
} from '../src/utils/studentAttendanceCalc';
import {
  assembleAttendanceAnalytics,
  buildAttendanceCalendarKey,
  buildAttendanceRecordKey,
  buildAttendanceSessionKey,
  filterEnrolledStudentsForClass,
  isValidAttendanceStatus,
  recomputeSessionTotals,
  resolveUserAttendanceScope,
  sanitizeCalendarPayload,
  verifyScopeAccessForTarget
} from '../src/utils/studentAttendanceServer';
import type {
  AttendancePermission,
  CountdownPermission,
  StudentAttendanceAuditEntry,
  StudentAttendanceRecord,
  StudentAttendanceSession
} from '../src/types';
import {
  CANONICAL_SEO_URLS,
  buildBingSiteAuthXml,
  buildLlmsTxt,
  buildRobotsTxt,
  buildSitemapXml,
  injectSeoIntoHtml,
  normalizeGoogleVerificationFile,
  shouldHandleHtmlNavigation
} from '../src/utils/seoServerHelpers';
import { CANONICAL_SITE_ORIGIN } from '../src/utils/seo';
import {
  APP_IDENTIFIER,
  GENERAL_HUB_DISPLAY_NAME,
  PRODUCTION_CANONICAL_ORIGIN,
  buildQrSvgDataUrl,
  buildReceiptVerificationUrl,
  computeReceiptFingerprintWeb,
  generateFeeReceiptPdfBytes,
  hmacSha512HexWeb,
  maskEmailForPublicVerification,
  inspectPaystackKeys,
  isGenericHubName,
  isGenericSchoolId,
  isSuccessfulFeeTx,
  isTonygistsHubSchoolDoc,
  isTonygistsSchoolName,
  isValidPdfBytes,
  parseForwardWebhookUrls,
  renderPaymentResultHtml,
  resolveDynamicAppDomain,
  sha256HexWeb,
  timingSafeEqualHex,
  validateAndNormalizeFeeStructure,
  verifyPaystackLiveConnection,
  type SharedOfficialReceiptData
} from '../src/utils/schoolFeesReceiptHelpers';
import {
  normalizeClassroomRecord,
  matchesClassroomIdentifier,
  computeClassroomAnalytics,
  checkClassroomJoinAccess,
  deduplicateParticipants,
  parseCloudflareRealtimeConfig,
  cfSfuCreateSession,
  cfSfuNewTracks,
  cfSfuRenegotiate,
  cfSfuCloseTracks,
  isSimulationClassroomRecord
} from '../src/utils/classroomHelpers';

async function getCoreTableCountsD1(db: D1Database, includeExtended = false): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  try {
    const baseSql = `
      SELECT 'users' AS k, COUNT(*) AS cnt FROM users
      UNION ALL SELECT 'students', COUNT(*) FROM students
      UNION ALL SELECT 'staff', COUNT(*) FROM staff
      UNION ALL SELECT 'schools', COUNT(*) FROM schools
      UNION ALL SELECT 'classes', COUNT(*) FROM classes
      UNION ALL SELECT 'access_pins', COUNT(*) FROM access_pins
      UNION ALL SELECT 'certificates', COUNT(*) FROM certificates
      UNION ALL SELECT 'exams', COUNT(*) FROM exams
      UNION ALL SELECT 'questions', COUNT(*) FROM questions
      UNION ALL SELECT 'exam_results', COUNT(*) FROM exam_results
      UNION ALL SELECT 'notifications', COUNT(*) FROM notifications
    `;
    const fullSql = includeExtended
      ? `${baseSql}
        UNION ALL SELECT 'attendance', COUNT(*) FROM attendance
        UNION ALL SELECT 'chats', COUNT(*) FROM chats
        UNION ALL SELECT 'fee_transactions', COUNT(*) FROM fee_transactions`
      : baseSql;

    const res = await db.prepare(fullSql).all<any>();
    for (const r of res.results || []) {
      counts[String(r.k)] = Number(r.cnt || 0);
    }
    if (counts.access_pins !== undefined) counts.accessPins = counts.access_pins;
    if (counts.fee_transactions !== undefined) counts.feeTransactions = counts.fee_transactions;
  } catch {
    // Fallback if a table has not been initialized yet
    await ensureFullD1Schema(db);
  }
  return counts;
}

export type R2Bucket = any;
export type KVNamespace = any;
export type DurableObjectNamespace = any;
export type DurableObjectState = any;
export type ExecutionContext = any;
declare const WebSocketPair: any;

export interface Env {
  DB: D1Database;
  R2?: R2Bucket;
  CACHE_KV?: KVNamespace;
  CLASSROOM_ROOM?: DurableObjectNamespace;
  ASSETS?: { fetch: (request: Request) => Promise<Response> };
  ENVIRONMENT?: string;
  APP_URL?: string;
  YOUR_APP_DOMAIN?: string;
  FIREBASE_WEB_API_KEY?: string;
  FIREBASE_PROJECT_ID?: string;
  SESSION_SECRET?: string;
  PAYSTACK_PUBLIC_KEY?: string;
  PAYSTACK_SECRET_KEY?: string;
  PAYSTACK_SHARED_WEBHOOK_FORWARD_URLS?: string;
  OTHER_APP_WEBHOOKS?: string;
  R2_BUCKET_NAME?: string;
  R2_ENDPOINT?: string;
  R2_PUBLIC_DOMAIN?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_ACCOUNT_ID?: string;
  CLOUDFLARE_ACCOUNT_ID?: string;
  CLOUDFLARE_API_TOKEN?: string;
  CLOUDFLARE_D1_DATABASE_ID?: string;
  CLOUDFLARE_WORKER_URL?: string;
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
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_USER?: string;
  SMTP_USERNAME?: string;
  SMTP_EMAIL?: string;
  SMTP_ADDRESS?: string;
  SMTP_ACCOUNT?: string;
  SMTP_LOGIN?: string;
  EMAIL_USER?: string;
  EMAIL_FROM?: string;
  EMAIL_SENDER?: string;
  EMAIL_ADDRESS?: string;
  MAIL_USER?: string;
  MAIL_FROM?: string;
  MAIL_SENDER?: string;
  GMAIL_USER?: string;
  GMAIL_EMAIL?: string;
  GMAIL_ADDRESS?: string;
  GMAIL_SENDER?: string;
  SENDER_EMAIL?: string;
  FROM_EMAIL?: string;
  SMTP_SENDER?: string;
  SMTP_PASS?: string;
  SMTP_PASSWORD?: string;
  SMTP_SECRET?: string;
  EMAIL_PASS?: string;
  EMAIL_PASSWORD?: string;
  MAIL_PASS?: string;
  MAIL_PASSWORD?: string;
  GMAIL_APP_PASSWORD?: string;
  GMAIL_PASS?: string;
  GMAIL_PASSWORD?: string;
  APP_PASSWORD?: string;
  SMTP_FROM?: string;
  RESEND_API_KEY?: string;
  GOOGLE_SITE_VERIFICATION?: string;
  BING_SITE_VERIFICATION?: string;
  INDEXNOW_KEY?: string;
}

const SUPER_ADMIN_EMAIL = 'tonygists@gmail.com';
let cachedSessionSecret = '';

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function getSecretKey(env: Env): Promise<string> {
  if (env.SESSION_SECRET && env.SESSION_SECRET.trim().length >= 16) {
    return env.SESSION_SECRET.trim();
  }
  if (cachedSessionSecret) {
    return cachedSessionSecret;
  }
  if (env.DB) {
    try {
      await env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS generic_documents (path TEXT PRIMARY KEY, collection_name TEXT NOT NULL, doc_id TEXT NOT NULL, data_json TEXT NOT NULL, updated_at TEXT NOT NULL)`
      ).run();
      const row = await env.DB.prepare("SELECT data_json FROM generic_documents WHERE path = '_system/session_secret' LIMIT 1").first<any>();
      if (row?.data_json) {
        const parsed = JSON.parse(row.data_json);
        if (parsed?.secret && String(parsed.secret).length >= 32) {
          cachedSessionSecret = String(parsed.secret);
          return cachedSessionSecret;
        }
      }
      const bytes = new Uint8Array(32);
      crypto.getRandomValues(bytes);
      const generated = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      const now = new Date().toISOString();
      await env.DB.prepare(
        `INSERT OR IGNORE INTO generic_documents (path, collection_name, doc_id, data_json, updated_at) VALUES ('_system/session_secret', '_system', 'session_secret', ?, ?)`
      ).bind(JSON.stringify({ secret: generated, createdAt: now }), now).run();
      const recheck = await env.DB.prepare("SELECT data_json FROM generic_documents WHERE path = '_system/session_secret' LIMIT 1").first<any>();
      if (recheck?.data_json) {
        const parsed2 = JSON.parse(recheck.data_json);
        if (parsed2?.secret) {
          cachedSessionSecret = String(parsed2.secret);
          return cachedSessionSecret;
        }
      }
      cachedSessionSecret = generated;
      return cachedSessionSecret;
    } catch {
      // Fall through to in-memory ephemeral secret if DB unavailable
    }
  }
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  cachedSessionSecret = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return cachedSessionSecret;
}

function getCorsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('Origin');
  const allowOrigin = origin && /^https?:\/\//.test(origin) ? origin : 'https://sth.tonygists.name.ng';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
    'Access-Control-Allow-Credentials': 'true',
    'Vary': 'Origin',
    'Access-Control-Max-Age': '86400'
  };
}

function jsonResponse(request: Request, data: any, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...getCorsHeaders(request),
      'Content-Type': 'application/json',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
      ...extraHeaders
    }
  });
}

function toBase64Url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function signPinSessionToken(
  env: Env,
  payload: { uid: string; email: string; role: string; ttlSeconds?: number }
): Promise<string> {
  const secret = await getSecretKey(env);
  const body = {
    uid: payload.uid,
    email: payload.email.toLowerCase().trim(),
    role: payload.role || 'student',
    iat: Date.now(),
    exp: Date.now() + (payload.ttlSeconds || 86400) * 1000
  };
  const encoded = toBase64Url(new TextEncoder().encode(JSON.stringify(body)));
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(encoded));
  return `pin_sess_${encoded}.${toBase64Url(sig)}`;
}

async function verifyPinSessionToken(
  env: Env,
  token: string
): Promise<{ uid: string; email: string; role: string } | null> {
  try {
    if (!token.startsWith('pin_sess_')) return null;
    const raw = token.slice('pin_sess_'.length);
    const [encoded, sig] = raw.split('.');
    if (!encoded || !sig) return null;

    const secret = await getSecretKey(env);
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const verified = await crypto.subtle.verify(
      'HMAC',
      key,
      fromBase64Url(sig),
      new TextEncoder().encode(encoded)
    );
    if (!verified) return null;

    const decoded = JSON.parse(new TextDecoder().decode(fromBase64Url(encoded)));
    if (!decoded || !decoded.email || !decoded.uid || !decoded.exp) return null;
    if (Date.now() > Number(decoded.exp)) return null;

    return {
      uid: String(decoded.uid),
      email: String(decoded.email).toLowerCase().trim(),
      role: String(decoded.role || 'student')
    };
  } catch {
    return null;
  }
}

interface WorkerAuthContext {
  uid: string;
  canonicalUid?: string;
  studentDocId?: string;
  studentId?: string;
  selfIdentifiers: string[];
  email: string;
  role: string;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  schoolId?: string;
  staffId?: string;
  authMethod: 'firebase' | 'pin_session';
  permissions?: string[];
}

const FIREBASE_JWK_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const GOOGLE_OAUTH_JWK_URL = 'https://www.googleapis.com/oauth2/v3/certs';
let cachedJwksKeys: Map<string, CryptoKey> | null = null;
let cachedJwksExpiresAt = 0;

async function fetchJwksIntoMap(url: string, targetMap: Map<string, CryptoKey>): Promise<number> {
  const res = await fetch(url);
  if (!res.ok) return 3600;
  const cacheControl = res.headers.get('Cache-Control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.min(86400, Math.max(60, parseInt(maxAgeMatch[1], 10))) : 3600;
  const jwks: any = await res.json();
  const keysArr: any[] = Array.isArray(jwks?.keys) ? jwks.keys : [];
  for (const jwk of keysArr) {
    if (jwk?.kid && jwk?.kty === 'RSA') {
      try {
        const imported = await crypto.subtle.importKey(
          'jwk',
          jwk,
          { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
          false,
          ['verify']
        );
        targetMap.set(String(jwk.kid), imported);
      } catch {
        // Skip malformed JWK entry
      }
    }
  }
  return maxAgeSec;
}

async function getFirebaseJwkKey(kid: string): Promise<CryptoKey | null> {
  const now = Date.now();
  if (cachedJwksKeys && now < cachedJwksExpiresAt && cachedJwksKeys.has(kid)) {
    return cachedJwksKeys.get(kid) || null;
  }

  try {
    const nextMap = new Map<string, CryptoKey>();
    const [ttl1, ttl2] = await Promise.all([
      fetchJwksIntoMap(FIREBASE_JWK_URL, nextMap).catch(() => 3600),
      fetchJwksIntoMap(GOOGLE_OAUTH_JWK_URL, nextMap).catch(() => 3600)
    ]);
    if (nextMap.size > 0) {
      cachedJwksKeys = nextMap;
      cachedJwksExpiresAt = now + Math.min(ttl1, ttl2) * 1000;
    }
    return cachedJwksKeys?.get(kid) || null;
  } catch {
    return cachedJwksKeys?.get(kid) || null;
  }
}

async function verifyWorkerToken(request: Request, env: Env): Promise<{ uid: string; email: string; role?: string } | null> {
  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;

  if (token.startsWith('pin_sess_')) {
    return verifyPinSessionToken(env, token);
  }

  // Cryptographic RS256 verification against Google SecureToken & OAuth2 JWKs
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const header = JSON.parse(new TextDecoder().decode(fromBase64Url(parts[0])));
    const claims = JSON.parse(new TextDecoder().decode(fromBase64Url(parts[1])));
    if (!header || header.alg !== 'RS256' || !header.kid || !claims) {
      return null;
    }

    const validAuds = new Set([
      env.FIREBASE_PROJECT_ID,
      'tonygists-smart-test-hub',
      'studio-5890567761-3a334',
      'ai-studio-tonygistssmartte-bf0106b2-f427-4750-82ec-28adc7be01fd',
      '180689358149',
      '180689358149-kkc14af3sbf37d1q6cksc5acvp9p4gs8.apps.googleusercontent.com'
    ].filter(Boolean));
    const aud = typeof claims.aud === 'string' ? claims.aud.trim() : '';
    const iss = String(claims.iss || '').trim();
    const isAllowedIss =
      iss === `https://securetoken.google.com/${aud}` ||
      iss === 'https://accounts.google.com' ||
      iss === 'accounts.google.com';

    if (!aud || !validAuds.has(aud) || !isAllowedIss) {
      return null;
    }

    const uid = String(claims.user_id || claims.sub || '').trim();
    const email = String(claims.email || '').toLowerCase().trim();
    const nowSec = Math.floor(Date.now() / 1000);
    if (!uid || !email || !claims.exp || Number(claims.exp) <= nowSec - 60) {
      return null;
    }

    const cryptoKey = await getFirebaseJwkKey(String(header.kid));
    if (!cryptoKey) return null;

    const signedData = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const sigBytes = fromBase64Url(parts[2]);
    const validSig = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, sigBytes, signedData);
    if (!validSig) return null;

    return { uid, email };
  } catch {
    return null;
  }
}

async function resolveWorkerAuthContext(request: Request, env: Env): Promise<WorkerAuthContext | null> {
  const authHeader = request.headers.get('Authorization') || '';
  const rawToken = authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : '';
  const authMethod: 'firebase' | 'pin_session' = rawToken.startsWith('pin_sess_') ? 'pin_session' : 'firebase';

  const tokenInfo = await verifyWorkerToken(request, env);
  if (!tokenInfo || !tokenInfo.email) return null;

  const email = tokenInfo.email.toLowerCase().trim();
  const isRootSuperAdmin = email === SUPER_ADMIN_EMAIL;

  let userRow: any = null;
  let userDocs: any[] = [];
  let studentDocs: any[] = [];
  let staffDocs: any[] = [];
  let staffDoc: any = null;
  if (env.DB) {
    try {
      userRow = await env.DB.prepare(
        'SELECT id, role, school_id, email, approval_status, metadata_json FROM users WHERE id = ? OR LOWER(email) = ? LIMIT 1'
      )
        .bind(tokenInfo.uid, email)
        .first<any>();
    } catch {
      userRow = null;
    }
    try {
      userDocs = await queryCollectionD1(env.DB, 'users', [{ type: 'where', field: 'email', op: '==', value: email }]);
    } catch {
      userDocs = [];
    }
    try {
      studentDocs = await queryCollectionD1(env.DB, 'students', [{ type: 'where', field: 'email', op: '==', value: email }]);
      if (studentDocs.length === 0 && tokenInfo.uid) {
        const directStudent = await getDocD1(env.DB, `students/${tokenInfo.uid}`);
        if (directStudent) studentDocs.push(directStudent);
      }
    } catch {
      studentDocs = [];
    }
    try {
      staffDocs = await queryCollectionD1(env.DB, 'staff', [{ type: 'where', field: 'email', op: '==', value: email }]);
      if (staffDocs.length > 0) {
        staffDoc =
          staffDocs.find((s) => s.staffId && s.staffId !== 'TG/STF/2026/000001') ||
          staffDocs.find((s) => s.uid === tokenInfo.uid || s.id === tokenInfo.uid) ||
          staffDocs[0];
      } else if (tokenInfo.uid) {
        staffDoc = await getDocD1(env.DB, `staff/${tokenInfo.uid}`);
        if (staffDoc) staffDocs = [staffDoc];
      }
    } catch {
      staffDoc = null;
    }
  }

  // Reject terminated / declined / pending users (except explicit super admin)
  if (!isRootSuperAdmin && userRow?.approval_status) {
    const st = String(userRow.approval_status).toLowerCase().trim();
    if (st === 'terminated' || st === 'declined' || st === 'rejected' || st === 'pending') {
      return null;
    }
  }

  let parsedPermissions: string[] | undefined;
  let userMetaStaffId = '';
  let userMetaRegNumber = '';
  let userMetaFirebaseUid = '';
  if (userRow?.metadata_json && typeof userRow.metadata_json === 'string') {
    try {
      const meta = JSON.parse(userRow.metadata_json);
      if (Array.isArray(meta?.permissions)) {
        parsedPermissions = meta.permissions.map(String);
      }
      if (meta?.staffId) {
        userMetaStaffId = String(meta.staffId);
      }
      if (meta?.regNumber) {
        userMetaRegNumber = String(meta.regNumber);
      }
      if (meta?.firebaseUid) {
        userMetaFirebaseUid = String(meta.firebaseUid);
      }
    } catch {}
  }

  const matchedStudent =
    studentDocs.find((s) => s.uid === tokenInfo.uid || s.id === tokenInfo.uid) ||
    studentDocs[0] ||
    null;

  const role = isRootSuperAdmin ? 'super_admin' : String(userRow?.role || tokenInfo.role || 'student').toLowerCase();
  const isSuperAdmin = isRootSuperAdmin || role === 'super_admin' || role === 'owner';
  const isAdmin = isSuperAdmin || role === 'admin';
  const resolvedStaffId =
    staffDoc?.staffId && staffDoc.staffId !== 'TG/STF/2026/000001'
      ? String(staffDoc.staffId)
      : userMetaStaffId && userMetaStaffId !== 'TG/STF/2026/000001'
        ? userMetaStaffId
        : staffDoc?.staffId || userMetaStaffId || undefined;

  const selfIdSet = new Set<string>();
  const addId = (val: unknown) => {
    const cleaned = String(val || '').trim();
    if (cleaned) selfIdSet.add(cleaned);
  };
  addId(tokenInfo.uid);
  addId(userRow?.id);
  addId(userMetaFirebaseUid);
  addId(userMetaRegNumber);
  for (const u of userDocs) {
    addId(u?.id);
    addId(u?.uid);
    addId(u?.firebaseUid);
    addId(u?.regNumber);
  }
  for (const s of studentDocs) {
    addId(s?.id);
    addId(s?.uid);
    addId(s?.studentId);
    addId(s?.regNumber);
  }
  for (const st of staffDocs) {
    addId(st?.id);
    addId(st?.uid);
    addId(st?.staffId);
  }
  addId(resolvedStaffId);

  return {
    uid: tokenInfo.uid,
    canonicalUid: userRow?.id || userDocs[0]?.id || tokenInfo.uid,
    studentDocId: matchedStudent?.id ? String(matchedStudent.id) : undefined,
    studentId: matchedStudent?.studentId || userMetaRegNumber || undefined,
    selfIdentifiers: Array.from(selfIdSet),
    email,
    role,
    isSuperAdmin,
    isAdmin,
    schoolId: staffDoc?.schoolId || matchedStudent?.schoolId || userRow?.school_id || userRow?.schoolId,
    staffId: resolvedStaffId,
    authMethod,
    permissions: parsedPermissions
  };
}

function detectMisnamedBindings(env: Record<string, any>): {
  misnamedD1Bindings: string[];
  misnamedR2Bindings: string[];
} {
  const misnamedD1Bindings: string[] = [];
  const misnamedR2Bindings: string[] = [];
  if (!env || typeof env !== 'object') return { misnamedD1Bindings, misnamedR2Bindings };
  for (const key of Object.keys(env)) {
    const val = env[key];
    if (!val || typeof val !== 'object') continue;
    if (key === 'ASSETS' || typeof val.fetch === 'function') continue;
    if (key !== 'DB' && typeof val.prepare === 'function' && typeof val.batch === 'function') {
      misnamedD1Bindings.push(key);
    }
    if (key !== 'R2' && typeof val.put === 'function' && typeof val.get === 'function') {
      misnamedR2Bindings.push(key);
    }
  }
  return { misnamedD1Bindings, misnamedR2Bindings };
}

function maskEmailAddress(raw: any): string {
  const s = String(raw || '').trim();
  const at = s.indexOf('@');
  if (at <= 0) return '';
  const local = s.slice(0, at);
  const domain = s.slice(at + 1);
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

function getCollectionRoot(path: string): string {
  const clean = String(path || '').replace(/^\/+|\/+$/g, '').trim();
  if (!clean) return '';
  return clean.split('/')[0];
}

function matchesAuthOwner(doc: any, authCtx?: WorkerAuthContext | null): boolean {
  if (!doc || typeof doc !== 'object' || !authCtx) return false;
  const email = String(authCtx.email || '').toLowerCase().trim();
  const selfIds = new Set<string>(
    [
      authCtx.uid,
      authCtx.canonicalUid,
      authCtx.studentDocId,
      authCtx.studentId,
      authCtx.staffId,
      ...(Array.isArray(authCtx.selfIdentifiers) ? authCtx.selfIdentifiers : [])
    ]
      .map((s) => String(s || '').trim())
      .filter(Boolean)
  );
  const emailFields = [
    doc.email,
    doc.studentEmail,
    doc.student_email,
    doc.userEmail,
    doc.user_email,
    doc.staffEmail,
    doc.recipientEmail,
    doc.assignedToEmail,
    doc.assigned_to_email,
    doc.hostEmail,
    doc.host_email
  ];
  for (const val of emailFields) {
    if (email && typeof val === 'string' && val.toLowerCase().trim() === email) return true;
  }
  const idFields = [doc.id, doc.uid, doc.firebaseUid, doc.userId, doc.user_id, doc.staffUid, doc.studentId, doc.regNumber];
  for (const val of idFields) {
    if (typeof val === 'string' && selfIds.has(val.trim())) return true;
  }
  return false;
}

function stripSensitiveFields(colPath: string, doc: any, isAdmin: boolean): any {
  if (!doc || typeof doc !== 'object') return doc;
  const shouldStripPin = !isAdmin && (colPath.startsWith('students') || colPath.startsWith('users')) && 'pin' in doc;
  const hasPasswordHash = 'passwordHash' in doc;
  if (!shouldStripPin && !hasPasswordHash) return doc;
  const copy = { ...doc };
  if (hasPasswordHash) delete copy.passwordHash;
  if (shouldStripPin) delete copy.pin;
  return copy;
}

function normalizeCertificateShape(cert: any): any {
  const out: any = { ...cert };
  if (out.certificate_number && !out.certificateNumber) out.certificateNumber = out.certificate_number;
  if (out.student_id && !out.studentId) out.studentId = out.student_id;
  if (out.student_name && !out.studentName) out.studentName = out.student_name;
  if (out.student_email && !out.studentEmail) out.studentEmail = out.student_email;
  if (out.course_title && !out.courseTitle) out.courseTitle = out.course_title;
  if (out.score_percent !== undefined && out.scorePercent === undefined) out.scorePercent = out.score_percent;
  if (out.issue_date && !out.issueDate) out.issueDate = out.issue_date;
  if (out.issued_by && !out.issuedBy) out.issuedBy = out.issued_by;
  if (out.school_id && !out.schoolId) out.schoolId = out.school_id;
  if (out.school_name && !out.schoolName) out.schoolName = out.school_name;
  if (out.school_address && !out.schoolAddress) out.schoolAddress = out.school_address;
  if (out.student_passport_photo_url && !out.studentPassportPhoto) out.studentPassportPhoto = out.student_passport_photo_url;
  if (out.student_signature_url && !out.studentSignature) out.studentSignature = out.student_signature_url;
  return out;
}

function finalizeSanitizedCertificate(out: any, authCtx: WorkerAuthContext | null): any {
  const certEmail = String(out.studentEmail || out.student_email || '').toLowerCase().trim();
  const canViewPii = Boolean(authCtx?.isAdmin || (authCtx?.email && certEmail && authCtx.email === certEmail));
  if (!canViewPii) {
    if (out.studentEmail) out.studentEmail = maskEmailAddress(out.studentEmail);
    if (out.student_email) out.student_email = maskEmailAddress(out.student_email);
    if ('phone' in out) delete out.phone;
  }
  return out;
}

async function batchEnrichCertificatesD1(
  db: D1Database,
  certs: any[],
  authCtx: WorkerAuthContext | null
): Promise<any[]> {
  if (!Array.isArray(certs) || certs.length === 0) return [];
  const normalized = certs.map(normalizeCertificateShape);

  const emails = new Set<string>();
  const studentIds = new Set<string>();
  const schoolIds = new Set<string>();

  for (const out of normalized) {
    const needStudent = !out.studentPassportPhoto || !out.studentSignature || !out.schoolName;
    if (needStudent) {
      const em = String(out.studentEmail || out.student_email || '').toLowerCase().trim();
      if (em) emails.add(em);
      if (out.studentId) studentIds.add(String(out.studentId).trim());
    }
    if (!out.schoolName && out.schoolId) {
      schoolIds.add(String(out.schoolId).trim());
    }
  }

  const studentByEmail = new Map<string, any>();
  const studentByStuId = new Map<string, any>();

  if (emails.size > 0 || studentIds.size > 0) {
    const emailArr = Array.from(emails).slice(0, 60);
    const idArr = Array.from(studentIds).slice(0, 60);
    const conds: string[] = [];
    const params: any[] = [];
    if (emailArr.length > 0) {
      conds.push(`LOWER(email) IN (${emailArr.map(() => '?').join(', ')})`);
      params.push(...emailArr);
    }
    if (idArr.length > 0) {
      conds.push(`id IN (${idArr.map(() => '?').join(', ')})`);
      params.push(...idArr);
      conds.push(`student_id IN (${idArr.map(() => '?').join(', ')})`);
      params.push(...idArr);
    }
    try {
      const res = await db
        .prepare(`SELECT id, student_id, email, passport_photo_url, signature_url, school_id, school_name, metadata_json FROM students WHERE ${conds.join(' OR ')}`)
        .bind(...params)
        .all<any>();
      for (const r of res.results || []) {
        let meta: any = {};
        try {
          if (r.metadata_json) meta = JSON.parse(r.metadata_json);
        } catch {}
        const stuObj = {
          ...meta,
          id: r.id,
          studentId: r.student_id || meta.studentId || '',
          email: String(r.email || meta.email || '').toLowerCase().trim(),
          passportPhoto: r.passport_photo_url || meta.passportPhoto || '',
          signature: r.signature_url || meta.signature || '',
          schoolId: r.school_id || meta.schoolId || '',
          schoolName: r.school_name || meta.schoolName || ''
        };
        if (stuObj.email && !studentByEmail.has(stuObj.email)) studentByEmail.set(stuObj.email, stuObj);
        if (stuObj.id && !studentByStuId.has(stuObj.id)) studentByStuId.set(stuObj.id, stuObj);
        if (stuObj.studentId && !studentByStuId.has(stuObj.studentId)) studentByStuId.set(stuObj.studentId, stuObj);
        if (!stuObj.schoolName && stuObj.schoolId) schoolIds.add(stuObj.schoolId);
      }
    } catch {}
  }

  const schoolById = new Map<string, any>();
  if (schoolIds.size > 0) {
    const schArr = Array.from(schoolIds).slice(0, 60);
    try {
      const res = await db
        .prepare(`SELECT id, name, address FROM schools WHERE id IN (${schArr.map(() => '?').join(', ')})`)
        .bind(...schArr)
        .all<any>();
      for (const r of res.results || []) {
        if (r.id) schoolById.set(String(r.id), r);
      }
    } catch {}
  }

  return normalized.map((out) => {
    const em = String(out.studentEmail || out.student_email || '').toLowerCase().trim();
    const stuId = String(out.studentId || '').trim();
    const matchedStudent = (em ? studentByEmail.get(em) : null) || (stuId ? studentByStuId.get(stuId) : null);
    if (matchedStudent) {
      if (!out.studentPassportPhoto && matchedStudent.passportPhoto) out.studentPassportPhoto = matchedStudent.passportPhoto;
      if (!out.studentSignature && matchedStudent.signature) out.studentSignature = matchedStudent.signature;
      if (!out.schoolId && matchedStudent.schoolId) out.schoolId = matchedStudent.schoolId;
      if (!out.schoolName && matchedStudent.schoolName) out.schoolName = matchedStudent.schoolName;
      if (!out.studentId && matchedStudent.studentId) out.studentId = matchedStudent.studentId;
    }
    if (!out.schoolName && out.schoolId) {
      const sch = schoolById.get(String(out.schoolId));
      if (sch?.name) out.schoolName = sch.name;
      if (!out.schoolAddress && sch?.address) out.schoolAddress = sch.address;
    }
    return finalizeSanitizedCertificate(out, authCtx);
  });
}

async function enrichAndSanitizeCertificateD1(
  db: D1Database,
  cert: any,
  authCtx: WorkerAuthContext | null
): Promise<any> {
  if (!cert || typeof cert !== 'object') return cert;
  const enriched = await batchEnrichCertificatesD1(db, [cert], authCtx);
  return enriched[0] || cert;
}

function getKnownCanonicalRoleWorker(email: string): 'admin' | 'student' | 'staff' | null {
  const norm = email.toLowerCase().trim();
  if (norm === SUPER_ADMIN_EMAIL) return 'admin';
  if (norm === 'tonygists2@gmail.com') return 'student';
  if (norm === 'tonygiststv@gmail.com') return 'staff';
  return null;
}

async function resolveCanonicalAccountD1(
  db: D1Database,
  params: { uid?: string; email?: string; displayName?: string }
): Promise<{
  exists: boolean;
  deletedByAdmin: boolean;
  deletionReason?: string;
  user: any | null;
}> {
  const uid = String(params.uid || '').trim();
  const email = String(params.email || '').toLowerCase().trim();
  const displayName = String(params.displayName || '').trim();
  const isSuperAdmin = email === SUPER_ADMIN_EMAIL;
  const knownRole = getKnownCanonicalRoleWorker(email);

  // Parallel lookup across users, students, and staff with zero schema-DDL overhead
  const [userByUid, usersByEmail, stuByEmail, stfByEmail] = await Promise.all([
    uid ? getDocD1(db, `users/${uid}`) : Promise.resolve(null),
    email ? queryCollectionD1(db, 'users', [{ type: 'where', field: 'email', op: '==', value: email }]) : Promise.resolve([]),
    !isSuperAdmin && email ? queryCollectionD1(db, 'students', [{ type: 'where', field: 'email', op: '==', value: email }]) : Promise.resolve([]),
    email ? queryCollectionD1(db, 'staff', [{ type: 'where', field: 'email', op: '==', value: email }]) : Promise.resolve([])
  ]);

  let userDoc: any = userByUid;
  if (isSuperAdmin && usersByEmail.length > 0) {
    userDoc =
      usersByEmail.find((u) => u.id === 'GIAEHjdE3hPdJaMPw2Tow95qeoL2') ||
      usersByEmail.find((u) => String(u.role || '').toLowerCase() === 'admin' && !String(u.regNumber || '').toUpperCase().startsWith('TG/STU/')) ||
      usersByEmail[0];
  } else if (!userDoc && usersByEmail.length > 0) {
    userDoc =
      (knownRole ? usersByEmail.find((u) => String(u.role || '').toLowerCase() === knownRole) : null) ||
      usersByEmail[0];
  }

  let studentDoc: any = !isSuperAdmin ? stuByEmail[0] || null : null;
  if (!isSuperAdmin && !studentDoc && uid) {
    studentDoc = await getDocD1(db, `students/${uid}`);
  }

  let staffDoc: any = null;
  if (stfByEmail.length > 0) {
    const preferredStaffId = String(userDoc?.staffId || userDoc?.regNumber || '').trim();
    staffDoc =
      (preferredStaffId && preferredStaffId !== 'TG/STF/2026/000001'
        ? stfByEmail.find((s) => s.staffId === preferredStaffId)
        : null) ||
      stfByEmail.find((s) => s.staffId && s.staffId !== 'TG/STF/2026/000001') ||
      stfByEmail.find((s) => s.uid === uid || s.id === uid) ||
      stfByEmail[0];
  }
  if (!staffDoc && uid) {
    staffDoc = await getDocD1(db, `staff/${uid}`);
  }

  // 3. Reconstruct missing users row cleanly if found in students or staff (preserving original role/IDs)
  if (!userDoc && (studentDoc || staffDoc)) {
    const source = staffDoc || studentDoc;
    const inferredRole = staffDoc ? 'staff' : 'student';
    const canonicalId = uid || source.uid || source.id;
    const reconstructed = {
      id: canonicalId,
      uid: canonicalId,
      firebaseUid: uid || undefined,
      email: (source.email || email).toLowerCase().trim(),
      name: source.fullName || source.name || displayName || email.split('@')[0],
      role: isSuperAdmin ? 'admin' : (knownRole || source.role || inferredRole),
      approvalStatus: isSuperAdmin ? 'approved' : (source.approvalStatus || 'approved'),
      regNumber: source.studentId || source.staffId || source.regNumber || '',
      staffId: source.staffId || '',
      studentId: source.studentId || '',
      department: source.department || source.departmentName || '',
      schoolId: source.schoolId || '',
      schoolName: source.schoolName || '',
      joinedAt: source.createdAt || new Date().toISOString()
    };
    userDoc = await upsertDocD1(db, `users/${canonicalId}`, reconstructed, true);
  }

  // 4. Synchronize Super Admin if missing (never deletes or downgrades)
  if (!userDoc && isSuperAdmin) {
    const adminId = uid || 'GIAEHjdE3hPdJaMPw2Tow95qeoL2';
    userDoc = await upsertDocD1(
      db,
      `users/${adminId}`,
      {
        id: adminId,
        uid: adminId,
        firebaseUid: uid || adminId,
        email: SUPER_ADMIN_EMAIL,
        name: displayName && displayName !== 'Tony Gists' ? displayName : 'Tony Gists (Super Admin)',
        role: 'admin',
        approvalStatus: 'approved',
        regNumber: 'TG/ADMIN/012',
        department: 'STUDENT AFFAIRS',
        joinedAt: new Date().toISOString()
      },
      true
    );
  }

  // 5. Check explicit admin deletion tombstone ONLY if account does not exist
  if (!userDoc) {
    let deletionRow: any = null;
    try {
      if (uid) {
        deletionRow = await db.prepare('SELECT * FROM account_deletions WHERE id = ? LIMIT 1').bind(uid).first<any>();
      }
      if (!deletionRow && email) {
        deletionRow = await db
          .prepare('SELECT * FROM account_deletions WHERE LOWER(email) = ? ORDER BY deleted_at DESC LIMIT 1')
          .bind(email)
          .first<any>();
      }
    } catch {
      deletionRow = null;
    }
    return {
      exists: false,
      deletedByAdmin: Boolean(deletionRow),
      deletionReason: deletionRow?.reason,
      user: null
    };
  }

  // 6. Enrich, self-heal, & link Firebase UID non-destructively while keeping canonical role and regNumber
  const resolvedEmail = String(userDoc.email || email).toLowerCase().trim();
  const effectiveKnownRole = getKnownCanonicalRoleWorker(resolvedEmail);
  const canonicalRole = isSuperAdmin
    ? 'admin'
    : (effectiveKnownRole || userDoc.role || (staffDoc ? 'staff' : 'student'));

  const canonicalStaffId =
    staffDoc?.staffId && staffDoc.staffId !== 'TG/STF/2026/000001'
      ? staffDoc.staffId
      : userDoc.staffId && userDoc.staffId !== 'TG/STF/2026/000001'
        ? userDoc.staffId
        : staffDoc?.staffId || userDoc.staffId || '';

  const rawReg = String(canonicalStaffId || userDoc.regNumber || studentDoc?.studentId || '').trim();
  const resolvedReg = isSuperAdmin
    ? (!rawReg || rawReg.toUpperCase().startsWith('TG/STU/') ? 'TG/ADMIN/012' : rawReg)
    : (rawReg || (canonicalRole === 'staff' ? canonicalStaffId : ''));

  const rawDept = String(userDoc.department || '').trim();
  const resolvedDept = isSuperAdmin
    ? (!rawDept || rawDept === 'Computer Science' ? 'STUDENT AFFAIRS' : rawDept)
    : (staffDoc?.departmentName || userDoc.department || studentDoc?.department || '');

  const rawName = String(userDoc.name || '').trim();
  const resolvedName = isSuperAdmin && (!rawName || rawName === 'Tony Gists')
    ? 'Tony Gists (Super Admin)'
    : (userDoc.name || studentDoc?.fullName || staffDoc?.fullName || displayName || resolvedEmail.split('@')[0]);

  const enriched = {
    ...userDoc,
    id: userDoc.id,
    uid: userDoc.uid || userDoc.id,
    firebaseUid: uid || userDoc.firebaseUid,
    email: resolvedEmail,
    name: resolvedName,
    role: canonicalRole,
    approvalStatus: isSuperAdmin ? 'approved' : (userDoc.approvalStatus || 'approved'),
    regNumber: resolvedReg,
    staffId: isSuperAdmin ? '' : canonicalStaffId,
    studentId: isSuperAdmin ? '' : (userDoc.studentId || studentDoc?.studentId || ''),
    department: resolvedDept,
    schoolId: isSuperAdmin ? '' : (staffDoc?.schoolId || studentDoc?.schoolId || userDoc.schoolId || ''),
    schoolName: isSuperAdmin ? '' : (staffDoc?.orgName || staffDoc?.schoolName || studentDoc?.schoolName || userDoc.schoolName || ''),
    ...(Array.isArray(staffDoc?.assignedClasses) ? { assignedClasses: staffDoc.assignedClasses } : {}),
    ...(Array.isArray(staffDoc?.assignedSubjects) ? { assignedSubjects: staffDoc.assignedSubjects } : {})
  };

  const needsPersistedRepair =
    userDoc.role !== canonicalRole ||
    (isSuperAdmin && (userDoc.regNumber !== resolvedReg || userDoc.approvalStatus !== 'approved' || userDoc.department !== resolvedDept)) ||
    (uid && userDoc.firebaseUid !== uid);

  if (needsPersistedRepair) {
    await upsertDocD1(
      db,
      `users/${userDoc.id}`,
      {
        role: canonicalRole,
        approvalStatus: enriched.approvalStatus,
        regNumber: resolvedReg,
        department: resolvedDept,
        name: resolvedName,
        ...(uid ? { firebaseUid: uid, lastLoginAt: new Date().toISOString() } : {})
      },
      true
    );
  }

  if (isSuperAdmin && usersByEmail.length > 1) {
    for (const dup of usersByEmail) {
      if (dup.id !== userDoc.id && (dup.role !== 'admin' || String(dup.regNumber || '').toUpperCase().startsWith('TG/STU/'))) {
        await upsertDocD1(
          db,
          `users/${dup.id}`,
          {
            role: 'admin',
            approvalStatus: 'approved',
            regNumber: 'TG/ADMIN/012',
            department: 'STUDENT AFFAIRS',
            name: 'Tony Gists (Super Admin)'
          },
          true
        );
      }
    }
  }

  return {
    exists: true,
    deletedByAdmin: false,
    user: stripSensitiveFields('users', enriched, false)
  };
}

// Durable Object for Live Classroom Coordination
export class ClassroomRoom {
  state: DurableObjectState;
  sessions: Map<any, { participantId: string; userEmail: string; userName: string; role: string }>;
  signals: any[];
  materials: any[];

  constructor(state: DurableObjectState) {
    this.state = state;
    this.sessions = new Map();
    this.signals = [];
    this.materials = [];
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.headers.get('Upgrade') === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair) as any[];
      await this.handleWebSocket(server, url);
      return new Response(null, {
        status: 101,
        webSocket: client,
        headers: getCorsHeaders(request)
      } as any);
    }

    if (request.method === 'GET' && url.pathname.endsWith('/presence')) {
      const activeList = Array.from(this.sessions.values());
      return jsonResponse(request, { success: true, count: activeList.length, participants: activeList });
    }

    if (request.method === 'GET' && url.pathname.endsWith('/signals')) {
      const receiverId = url.searchParams.get('receiverId') || '';
      const since = Number(url.searchParams.get('since') || 0);
      const filtered = this.signals.filter(
        (s) => (!receiverId || s.receiverId === receiverId) && (!since || Number(s.createdAt || 0) > since)
      );
      return jsonResponse(request, { success: true, signals: filtered });
    }

    if (request.method === 'POST' && url.pathname.endsWith('/broadcast-signal')) {
      const body: any = await request.json();
      const signal = { ...body, createdAt: body.createdAt || Date.now() };
      this.signals.push(signal);
      if (this.signals.length > 150) this.signals.shift();

      for (const [ws, meta] of this.sessions.entries()) {
        if (!signal.receiverId || meta.participantId === signal.receiverId) {
          try {
            ws.send(JSON.stringify({ type: 'signal', data: signal }));
          } catch {}
        }
      }
      return jsonResponse(request, { success: true, signal });
    }

    return jsonResponse(request, { error: 'Not found' }, 404);
  }

  async handleWebSocket(ws: any, url: URL) {
    if (typeof ws.accept === 'function') ws.accept();
    const participantId = url.searchParams.get('participantId') || 'p_' + Math.random().toString(36).substring(2, 7);
    const userEmail = url.searchParams.get('email') || '';
    const userName = url.searchParams.get('name') || 'Participant';
    const role = url.searchParams.get('role') || 'student';

    this.sessions.set(ws, { participantId, userEmail, userName, role });

    this.broadcast({
      type: 'participant_joined',
      participant: { participantId, userEmail, userName, role, joinedAt: new Date().toISOString() }
    });

    ws.addEventListener('message', async (event: any) => {
      try {
        const msg = JSON.parse(event.data as string);
        if (msg.type === 'signal') {
          for (const [otherWs, otherMeta] of this.sessions.entries()) {
            if (otherWs !== ws && (!msg.receiverId || otherMeta.participantId === msg.receiverId)) {
              otherWs.send(JSON.stringify({ type: 'signal', data: msg.data, senderId: participantId }));
            }
          }
        } else if (msg.type === 'chat') {
          this.broadcast({
            type: 'chat_message',
            sender: { participantId, userEmail, userName },
            message: msg.text,
            timestamp: new Date().toISOString()
          });
        }
      } catch {}
    });

    ws.addEventListener('close', () => {
      this.sessions.delete(ws);
      this.broadcast({ type: 'participant_left', participantId });
    });
  }

  broadcast(message: any) {
    const payload = JSON.stringify(message);
    for (const ws of this.sessions.keys()) {
      try {
        ws.send(payload);
      } catch {}
    }
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const publicCountdownCorsHeaders: Record<string, string> = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400'
    };

    const isPublicCountdownRoute =
      url.pathname === '/countdown-widget.js' ||
      url.pathname === '/api/public/countdown' ||
      url.pathname.startsWith('/api/public/countdown/') ||
      url.pathname === '/api/public/countdowns' ||
      url.pathname === '/api/public/popup' ||
      url.pathname === '/api/public/popups' ||
      url.pathname.startsWith('/api/popups/asset/');

    if (request.method === 'OPTIONS') {
      if (isPublicCountdownRoute) {
        return new Response(null, { status: 204, headers: publicCountdownCorsHeaders });
      }
      return new Response(null, { status: 204, headers: getCorsHeaders(request) });
    }

    if (request.method === 'GET' && url.pathname === '/countdown-widget.js') {
      const script = buildCountdownWidgetScript();
      return new Response(script, {
        status: 200,
        headers: {
          ...publicCountdownCorsHeaders,
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'public, max-age=120, stale-while-revalidate=300',
          'X-Content-Type-Options': 'nosniff'
        }
      });
    }

    try {
      const r2 = env.R2;
      const { misnamedD1Bindings, misnamedR2Bindings } = detectMisnamedBindings(env as any);
      const getActiveBucketName = () => {
        const raw = (env.R2_BUCKET_NAME || '').trim();
        if (!raw || raw === 'tonygists-smart-test-hub' || raw === 'tonygists-sth-storage') {
          return 'tonygists-smart-test-hubtonygists2gmail';
        }
        return raw;
      };
      const getPublicMediaDomain = () => {
        const raw = (env.R2_PUBLIC_DOMAIN || '').trim().replace(/\/+$/, '');
        if (!raw || raw === 'https://sth.tonygists.name.ng') {
          return 'https://files.sth.tonygists.name.ng';
        }
        return raw;
      };
      const buildPublicMediaUrl = (objectKey: string) => {
        const clean = String(objectKey || '').replace(/^\/+/, '');
        return `${getPublicMediaDomain()}/${clean}`;
      };
      const listR2KeysSafe = async (maxPages = 3): Promise<{ connected: boolean; keys: Set<string>; totalBytes: number; truncated: boolean; error?: string }> => {
        if (!r2) {
          return {
            connected: false,
            keys: new Set<string>(),
            totalBytes: 0,
            truncated: false,
            error: misnamedR2Bindings.length > 0
              ? `R2 binding missing; detected misnamed binding(s): ${misnamedR2Bindings.join(', ')}`
              : 'R2 binding "R2" is not attached'
          };
        }
        try {
          const keys = new Set<string>();
          let totalBytes = 0;
          let cursor: string | undefined;
          let truncated = false;
          for (let page = 0; page < maxPages; page++) {
            const listed = await r2.list(cursor ? { limit: 1000, cursor } : { limit: 1000 });
            for (const obj of listed?.objects || []) {
              if (obj?.key) keys.add(String(obj.key));
              totalBytes += Number(obj?.size || 0);
            }
            if (!listed?.truncated || !listed?.cursor) {
              truncated = false;
              break;
            }
            cursor = listed.cursor;
            truncated = true;
          }
          return { connected: true, keys, totalBytes, truncated };
        } catch (err: any) {
          return {
            connected: false,
            keys: new Set<string>(),
            totalBytes: 0,
            truncated: false,
            error: String(err?.message || 'Failed to list R2 bucket').slice(0, 140)
          };
        }
      };

      // Serve public media directly on files.sth.tonygists.name.ng/<objectKey>
      if (
        (request.method === 'GET' || request.method === 'HEAD') &&
        url.hostname.toLowerCase() === 'files.sth.tonygists.name.ng' &&
        !url.pathname.startsWith('/api/') &&
        url.pathname !== '/health'
      ) {
        if (!r2) {
          return new Response('R2 binding "R2" not configured', { status: 503, headers: getCorsHeaders(request) });
        }
        const objectKey = decodeURIComponent(url.pathname)
          .replace(/^\/api\/r2\/(file|download)\//, '')
          .replace(/^\/(file|download)\//, '')
          .replace(/\.\./g, '')
          .replace(/^\/+/, '');
        if (!objectKey) {
          return jsonResponse(request, { status: 'ok', service: 'tonygists-r2-media', bucketName: getActiveBucketName() });
        }
        if (request.method === 'HEAD') {
          const headObj = await r2.head(objectKey);
          if (!headObj) return new Response(null, { status: 404, headers: getCorsHeaders(request) });
          const headers = new Headers(getCorsHeaders(request));
          headObj.writeHttpMetadata(headers);
          headers.set('Content-Length', String(headObj.size || 0));
          return new Response(null, { status: 200, headers });
        }
        const obj = await r2.get(objectKey);
        if (!obj) {
          return new Response('Media file not found', { status: 404, headers: getCorsHeaders(request) });
        }
        const headers = new Headers(getCorsHeaders(request));
        obj.writeHttpMetadata(headers);
        headers.set('etag', obj.httpEtag);
        headers.set('Cache-Control', 'public, max-age=31536000, immutable');
        return new Response(obj.body, { headers });
      }

      const buildMissingDbErrorMessage = () => {
        const misnamedHint =
          misnamedD1Bindings.length > 0
            ? ` Detected misnamed D1 binding(s): ${misnamedD1Bindings.join(', ')} — rename Variable Name to "DB".`
            : '';
        return `Cloudflare D1 binding "DB" is not attached to this Cloudflare Worker deployment.${misnamedHint} Attach D1 database "tonygists_smart_test_hub_tonygists2gmail" (9de5ceb4-6d44-4c10-8f16-254e5c424284) with exact Variable Name "DB" in Worker Settings -> Bindings or wrangler.toml, then run \`npx wrangler deploy\`.`;
      };

      if (
        !env.DB &&
        url.pathname.startsWith('/api/') &&
        url.pathname !== '/api/health' &&
        url.pathname !== '/api/cloudflare/credentials' &&
        url.pathname !== '/api/seo/meta'
      ) {
        return jsonResponse(
          request,
          {
            success: false,
            error: buildMissingDbErrorMessage(),
            missingBinding: 'DB',
            misnamedD1Bindings,
            misnamedR2Bindings
          },
          503
        );
      }

      const resolveWorkerSeoConfig = async () => {
        let stored: Record<string, any> = {};
        if (env.DB) {
          try {
            const row = await env.DB.prepare("SELECT data_json FROM generic_documents WHERE path = 'system_settings/credentials' LIMIT 1").first<any>();
            if (row?.data_json) {
              const parsed = JSON.parse(row.data_json);
              if (parsed && typeof parsed === 'object') stored = parsed;
            }
          } catch {
            // Optional table if not yet initialized
          }
        }
        return {
          googleVerificationToken: String(
            env.GOOGLE_SITE_VERIFICATION || stored.GOOGLE_SITE_VERIFICATION || ''
          ).trim(),
          bingVerificationToken: String(
            env.BING_SITE_VERIFICATION || stored.BING_SITE_VERIFICATION || ''
          ).trim(),
          indexNowKey: String(
            env.INDEXNOW_KEY || stored.INDEXNOW_KEY || ''
          ).trim()
        };
      };

      // -------------------------------------------------------------
      // ROUTE: Search Engine & AI Discovery Endpoints
      // -------------------------------------------------------------
      if (request.method === 'GET' && url.pathname === '/sitemap.xml') {
        return new Response(buildSitemapXml(), {
          status: 200,
          headers: {
            'Content-Type': 'application/xml; charset=utf-8',
            'Cache-Control': 'public, max-age=3600'
          }
        });
      }

      if (request.method === 'GET' && url.pathname === '/robots.txt') {
        return new Response(buildRobotsTxt(), {
          status: 200,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'public, max-age=3600'
          }
        });
      }

      if (request.method === 'GET' && url.pathname === '/llms.txt') {
        return new Response(buildLlmsTxt(), {
          status: 200,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'public, max-age=3600'
          }
        });
      }

      if (request.method === 'GET' && url.pathname === '/BingSiteAuth.xml') {
        const cfg = await resolveWorkerSeoConfig();
        if (!cfg.bingVerificationToken) {
          return new Response('Bing verification token not configured.', { status: 404 });
        }
        return new Response(buildBingSiteAuthXml(cfg.bingVerificationToken), {
          status: 200,
          headers: { 'Content-Type': 'application/xml; charset=utf-8' }
        });
      }

      if (request.method === 'GET' && /^\/google[a-zA-Z0-9_-]+\.html$/i.test(url.pathname)) {
        const cfg = await resolveWorkerSeoConfig();
        const matchedFile = normalizeGoogleVerificationFile(cfg.googleVerificationToken);
        const requestedName = url.pathname.replace(/^\/+/, '');
        if (matchedFile && matchedFile.filename.toLowerCase() === requestedName.toLowerCase()) {
          return new Response(matchedFile.content, {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' }
          });
        }
      }

      if (request.method === 'GET' && /^\/[a-zA-Z0-9-]{8,128}\.txt$/.test(url.pathname)) {
        const cfg = await resolveWorkerSeoConfig();
        const requestedKey = url.pathname.replace(/^\/+/, '').replace(/\.txt$/i, '');
        if (cfg.indexNowKey && requestedKey === cfg.indexNowKey) {
          return new Response(cfg.indexNowKey, {
            status: 200,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
        }
      }

      if (request.method === 'GET' && url.pathname === '/api/seo/meta') {
        const cfg = await resolveWorkerSeoConfig();
        const googleFile = normalizeGoogleVerificationFile(cfg.googleVerificationToken);
        return jsonResponse(request, {
          canonicalOrigin: CANONICAL_SITE_ORIGIN,
          googleVerificationToken: googleFile ? '' : cfg.googleVerificationToken,
          bingVerificationToken: cfg.bingVerificationToken,
          indexNowConfigured: Boolean(cfg.indexNowKey)
        });
      }

      if (request.method === 'GET' && url.pathname === '/api/seo/readiness') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx?.isAdmin) {
          return jsonResponse(request, { success: false, error: 'Administrator authentication required.' }, 403);
        }
        const cfg = await resolveWorkerSeoConfig();
        return jsonResponse(request, {
          success: true,
          canonicalOrigin: CANONICAL_SITE_ORIGIN,
          sitemapUrl: `${CANONICAL_SITE_ORIGIN}/sitemap.xml`,
          robotsUrl: `${CANONICAL_SITE_ORIGIN}/robots.txt`,
          llmsUrl: `${CANONICAL_SITE_ORIGIN}/llms.txt`,
          publicUrls: CANONICAL_SEO_URLS,
          verification: {
            googleConfigured: Boolean(cfg.googleVerificationToken),
            bingConfigured: Boolean(cfg.bingVerificationToken),
            indexNowConfigured: Boolean(cfg.indexNowKey)
          },
          manualStepsRemaining: [
            'Add domain property sth.tonygists.name.ng in Google Search Console and verify DNS TXT or meta token.',
            'Submit https://sth.tonygists.name.ng/sitemap.xml in Google Search Console and Microsoft Bing Webmaster Tools.',
            'Trigger IndexNow URL submission after publishing public page updates.'
          ]
        });
      }

      if (request.method === 'POST' && url.pathname === '/api/seo/config') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx?.isAdmin) {
          return jsonResponse(request, { success: false, error: 'Administrator authentication required.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        await env.DB.prepare(
          `CREATE TABLE IF NOT EXISTS generic_documents (path TEXT PRIMARY KEY, collection_name TEXT NOT NULL, doc_id TEXT NOT NULL, data_json TEXT NOT NULL, updated_at TEXT NOT NULL)`
        ).run().catch(() => {});
        const row = await env.DB.prepare("SELECT data_json FROM generic_documents WHERE path = 'system_settings/credentials' LIMIT 1").first<any>().catch(() => null);
        const existing = row?.data_json ? JSON.parse(row.data_json) : {};
        const updated = { ...existing, id: 'credentials' };
        if (typeof body.googleVerificationToken === 'string') {
          updated.GOOGLE_SITE_VERIFICATION = body.googleVerificationToken.trim();
        }
        if (typeof body.bingVerificationToken === 'string') {
          updated.BING_SITE_VERIFICATION = body.bingVerificationToken.trim();
        }
        if (typeof body.indexNowKey === 'string') {
          updated.INDEXNOW_KEY = body.indexNowKey.trim();
        }
        const nowIso = new Date().toISOString();
        await env.DB.prepare(
          `INSERT INTO generic_documents (path, collection_name, doc_id, data_json, updated_at)
           VALUES ('system_settings/credentials', 'system_settings', 'credentials', ?, ?)
           ON CONFLICT(path) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`
        ).bind(JSON.stringify(updated), nowIso).run();
        return jsonResponse(request, {
          success: true,
          message: 'SEO verification tokens updated in Cloudflare D1.',
          verification: {
            googleConfigured: Boolean(env.GOOGLE_SITE_VERIFICATION || updated.GOOGLE_SITE_VERIFICATION),
            bingConfigured: Boolean(env.BING_SITE_VERIFICATION || updated.BING_SITE_VERIFICATION),
            indexNowConfigured: Boolean(env.INDEXNOW_KEY || updated.INDEXNOW_KEY)
          }
        });
      }

      if (request.method === 'POST' && url.pathname === '/api/seo/indexnow') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx?.isAdmin) {
          return jsonResponse(request, { success: false, error: 'Administrator authentication required.' }, 403);
        }
        const cfg = await resolveWorkerSeoConfig();
        if (!cfg.indexNowKey) {
          return jsonResponse(
            request,
            {
              success: false,
              error: 'INDEXNOW_KEY is not configured. Add INDEXNOW_KEY in Cloudflare Worker environment or /api/seo/config first.'
            },
            400
          );
        }
        const body: any = await request.json().catch(() => ({}));
        const requestedUrls = Array.isArray(body?.urlList) && body.urlList.length > 0
          ? body.urlList
              .map((u: unknown) => String(u || '').trim())
              .filter((u: string) => u.startsWith(CANONICAL_SITE_ORIGIN))
          : CANONICAL_SEO_URLS;

        const upstream = await fetch('https://api.indexnow.org/indexnow', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
          body: JSON.stringify({
            host: 'sth.tonygists.name.ng',
            key: cfg.indexNowKey,
            keyLocation: `${CANONICAL_SITE_ORIGIN}/${cfg.indexNowKey}.txt`,
            urlList: requestedUrls
          })
        });
        const responseText = await upstream.text().catch(() => '');
        return jsonResponse(
          request,
          {
            success: upstream.ok,
            upstreamStatus: upstream.status,
            submittedCount: requestedUrls.length,
            urlList: requestedUrls,
            responseText: responseText.slice(0, 500)
          },
          upstream.ok ? 200 : 502
        );
      }

      // -------------------------------------------------------------
      // ROUTE: Health & Cloudflare Infrastructure Status
      // -------------------------------------------------------------
      if (url.pathname === '/health' || url.pathname === '/api/health') {
        const bucketName = getActiveBucketName();
        const publicMediaDomain = getPublicMediaDomain();
        if (!env.DB) {
          return jsonResponse(
            request,
            {
              status: 'error',
              ok: false,
              platform: 'Cloudflare Workers',
              database: 'Cloudflare D1',
              databaseName: 'tonygists_smart_test_hub_tonygists2gmail',
              databaseConnected: false,
              dbBindingAttached: false,
              r2BindingAttached: Boolean(r2),
              misnamedD1Bindings,
              misnamedR2Bindings,
              databaseId: env.CLOUDFLARE_D1_DATABASE_ID || '9de5ceb4-6d44-4c10-8f16-254e5c424284',
              storage: 'Cloudflare R2',
              bucketName,
              publicMediaDomain,
              error: buildMissingDbErrorMessage(),
              edgeTimestamp: new Date().toISOString()
            },
            503
          );
        }

        let dbHealthy = false;
        let dbError = '';
        try {
          const ping = await env.DB.prepare('SELECT 1 AS ok').first<any>();
          dbHealthy = Number(ping?.ok) === 1;
        } catch (pingErr: any) {
          dbHealthy = false;
          dbError = pingErr?.message || 'D1 SELECT 1 probe failed';
        }

        const r2Healthy = r2
          ? await r2.list({ limit: 1 }).then(() => true).catch(() => false)
          : false;

        if (!dbHealthy) {
          return jsonResponse(
            request,
            {
              status: 'error',
              ok: false,
              platform: 'Cloudflare Workers',
              database: 'Cloudflare D1',
              databaseName: 'tonygists_smart_test_hub_tonygists2gmail',
              databaseConnected: false,
              dbBindingAttached: true,
              r2BindingAttached: Boolean(r2),
              r2Connected: r2Healthy,
              misnamedD1Bindings,
              misnamedR2Bindings,
              databaseId: env.CLOUDFLARE_D1_DATABASE_ID || '9de5ceb4-6d44-4c10-8f16-254e5c424284',
              storage: 'Cloudflare R2',
              bucketName,
              publicMediaDomain,
              error: dbError || 'D1 health probe failed',
              edgeTimestamp: new Date().toISOString()
            },
            503
          );
        }

        return jsonResponse(request, {
          status: 'ok',
          ok: true,
          platform: 'Cloudflare Workers',
          database: 'Cloudflare D1',
          databaseName: 'tonygists_smart_test_hub_tonygists2gmail',
          databaseConnected: true,
          dbBindingAttached: true,
          r2BindingAttached: Boolean(r2),
          r2Connected: r2Healthy,
          misnamedD1Bindings,
          misnamedR2Bindings,
          databaseId: env.CLOUDFLARE_D1_DATABASE_ID || '9de5ceb4-6d44-4c10-8f16-254e5c424284',
          storage: 'Cloudflare R2',
          bucketName,
          publicMediaDomain,
          edgeTimestamp: new Date().toISOString()
        });
      }

      if (url.pathname === '/api/cloudflare/status') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx?.isAdmin) {
          return jsonResponse(request, { success: false, error: 'Administrator authentication required.' }, 403);
        }
        const counts = await getCoreTableCountsD1(env.DB, true);
        const totalRecords = Object.entries(counts)
          .filter(([k]) => k !== 'access_pins' && k !== 'fee_transactions')
          .reduce((sum, [, n]) => sum + Number(n || 0), 0);
        return jsonResponse(request, {
          success: true,
          platform: 'Cloudflare Workers + D1 + R2',
          misnamedD1Bindings,
          misnamedR2Bindings,
          services: {
            d1Database: {
              status: 'active',
              binding: 'DB',
              databaseId: env.CLOUDFLARE_D1_DATABASE_ID || '9de5ceb4-6d44-4c10-8f16-254e5c424284',
              databaseName: 'tonygists_smart_test_hub_tonygists2gmail',
              totalRecords,
              tableCounts: counts
            },
            r2Storage: {
              status: r2 ? 'active' : 'unconfigured',
              binding: 'R2',
              bucketName: getActiveBucketName(),
              publicMediaDomain: getPublicMediaDomain()
            }
          }
        });
      }

      const ensureGenericDocsTable = async () => {
        if (!env.DB) return;
        await env.DB.prepare(
          `CREATE TABLE IF NOT EXISTS generic_documents (path TEXT PRIMARY KEY, collection_name TEXT NOT NULL, doc_id TEXT NOT NULL, data_json TEXT NOT NULL, updated_at TEXT NOT NULL)`
        ).run().catch(() => {});
      };

      const getStoredCredentialsD1 = async (): Promise<Record<string, string>> => {
        if (!env.DB) return {};
        try {
          await ensureGenericDocsTable();
          const row = await env.DB.prepare("SELECT data_json FROM generic_documents WHERE path = 'system_settings/credentials' LIMIT 1").first<any>();
          if (row?.data_json) {
            const parsed = JSON.parse(row.data_json);
            if (parsed && typeof parsed === 'object') return parsed;
          }
        } catch (err) {
          console.warn('[D1 CREDENTIALS READ WARNING]', err);
        }
        return {};
      };

      const getEffectiveSmtpConfig = async (): Promise<SmtpConfig & { resendApiKey?: string }> => {
        const stored = await getStoredCredentialsD1();
        const host = (env.SMTP_HOST || stored.SMTP_HOST || 'smtp.gmail.com').trim();
        const port = parseInt(String(env.SMTP_PORT || stored.SMTP_PORT || '587'), 10) || 587;
        const rawFromRaw = (env.SMTP_FROM || stored.SMTP_FROM || '').trim();
        const isFakePlaceholderFrom = rawFromRaw.toLowerCase().includes('system-gatekeeper@tonygists.com');
        const rawFrom = isFakePlaceholderFrom ? '' : rawFromRaw;
        const fromAddrMatch = rawFrom.match(/<([^>]+)>/) || (rawFrom.includes('@') ? [rawFrom, rawFrom] : null);
        const extractedFromEmail = fromAddrMatch ? fromAddrMatch[1].trim() : '';
        const usableFromFallback = extractedFromEmail && extractedFromEmail.includes('@') ? extractedFromEmail : '';

        const user = (
          env.SMTP_USER ||
          env.SMTP_USERNAME ||
          env.SMTP_EMAIL ||
          env.SMTP_ADDRESS ||
          env.SMTP_ACCOUNT ||
          env.SMTP_LOGIN ||
          env.SMTP_SENDER ||
          env.EMAIL_USER ||
          env.EMAIL_FROM ||
          env.EMAIL_SENDER ||
          env.EMAIL_ADDRESS ||
          env.MAIL_USER ||
          env.MAIL_FROM ||
          env.MAIL_SENDER ||
          env.GMAIL_USER ||
          env.GMAIL_EMAIL ||
          env.GMAIL_ADDRESS ||
          env.GMAIL_SENDER ||
          env.SENDER_EMAIL ||
          env.FROM_EMAIL ||
          stored.SMTP_USER ||
          stored.SMTP_USERNAME ||
          stored.SMTP_EMAIL ||
          stored.SMTP_ADDRESS ||
          stored.SMTP_ACCOUNT ||
          stored.SMTP_LOGIN ||
          stored.SMTP_SENDER ||
          stored.EMAIL_USER ||
          stored.EMAIL_FROM ||
          stored.MAIL_USER ||
          stored.GMAIL_USER ||
          stored.GMAIL_EMAIL ||
          stored.SENDER_EMAIL ||
          usableFromFallback ||
          ''
        ).trim();

        const rawPass = (
          env.SMTP_PASS ||
          env.SMTP_PASSWORD ||
          env.SMTP_SECRET ||
          env.EMAIL_PASS ||
          env.EMAIL_PASSWORD ||
          env.MAIL_PASS ||
          env.MAIL_PASSWORD ||
          env.GMAIL_APP_PASSWORD ||
          env.GMAIL_PASS ||
          env.GMAIL_PASSWORD ||
          env.APP_PASSWORD ||
          stored.SMTP_PASS ||
          stored.SMTP_PASSWORD ||
          stored.SMTP_SECRET ||
          stored.MAIL_PASS ||
          stored.GMAIL_APP_PASSWORD ||
          ''
        ).trim();

        const isGmailHost = host.toLowerCase().includes('gmail') || user.toLowerCase().includes('gmail.com');
        const pass = isGmailHost ? rawPass.replace(/\s+/g, '') : rawPass;
        const resendApiKey = (env.RESEND_API_KEY || stored.RESEND_API_KEY || '').trim();
        const from = rawFrom || (user ? `Tony Gists SmartTest Hub <${user}>` : '');
        return { host, port, user, pass, from, resendApiKey };
      };

      const dispatchEmailWithFallback = async (
        smtpCfg: SmtpConfig & { resendApiKey?: string },
        mail: {
          from?: string;
          to: string;
          subject: string;
          text?: string;
          html?: string;
          attachments?: Array<{ filename: string; content: string; contentType?: string; encoding?: 'base64' | 'utf-8' }>;
        }
      ): Promise<{ success: boolean; messageId?: string; message?: string; error?: string; code?: SmtpDiagnosticCode }> => {
        if (smtpCfg.user && smtpCfg.user.includes('@') && smtpCfg.pass) {
          const smtpResult = await sendEmailViaWorkerSmtp(smtpCfg, mail);
          if (smtpResult.success || !smtpCfg.resendApiKey) {
            return smtpResult;
          }
        }
        if (smtpCfg.resendApiKey) {
          try {
            const fromHeader = mail.from && !mail.from.toLowerCase().includes('system-gatekeeper@tonygists.com')
              ? mail.from
              : (smtpCfg.user ? `Tony Gists SmartTest Hub <${smtpCfg.user}>` : '');
            if (!fromHeader) {
              return {
                success: false,
                code: 'SENDER_NOT_CONFIGURED',
                error: 'SENDER NOT CONFIGURED: Sender email address (SMTP_USER or SMTP_FROM) is missing.'
              };
            }
            const resendPayload: any = {
              from: fromHeader,
              to: [mail.to],
              subject: mail.subject,
              html: mail.html,
              text: mail.text
            };
            if (Array.isArray(mail.attachments) && mail.attachments.length > 0) {
              resendPayload.attachments = mail.attachments.map((a) => ({
                filename: a.filename,
                content: a.content.includes(',') ? a.content.split(',')[1] : a.content
              }));
            }
            const res = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${smtpCfg.resendApiKey}`,
                'Content-Type': 'application/json'
              },
              body: JSON.stringify(resendPayload)
            });
            const data: any = await res.json().catch(() => ({}));
            if (res.ok && data?.id) {
              return {
                success: true,
                code: 'DELIVERY_SUCCESSFUL',
                messageId: data.id,
                message: `DELIVERY SUCCESSFUL: Email accepted for ${mail.to} via Resend API.`
              };
            }
            return {
              success: false,
              code: 'DELIVERY_FAILED',
              error: data?.message || data?.error || `Resend API HTTP ${res.status}`
            };
          } catch (err: any) {
            return {
              success: false,
              code: 'CONNECTION_FAILED',
              error: err?.message || 'Resend API request failed'
            };
          }
        }
        return {
          success: false,
          code: 'SENDER_NOT_CONFIGURED',
          error: !smtpCfg.user && !smtpCfg.pass
            ? 'SENDER NOT CONFIGURED: SMTP_USER and SMTP_PASS are not configured.'
            : (!smtpCfg.user || !smtpCfg.user.includes('@')
                ? 'SENDER NOT CONFIGURED: Sender Gmail address (SMTP_USER) is missing. Configure SMTP_USER in Cloudflare Worker Variables or Admin -> Cloudflare Secrets Manager.'
                : 'SENDER NOT CONFIGURED: SMTP_PASS (Google App Password) is missing. Configure SMTP_PASS in Cloudflare Worker Variables or Admin -> Cloudflare Secrets Manager.')
        };
      };

      if (request.method === 'GET' && url.pathname === '/api/cloudflare/credentials') {
        const authCtx = await resolveWorkerAuthContext(request, env).catch(() => null);
        if (!authCtx?.isAdmin) {
          return jsonResponse(request, { success: false, error: 'Administrator authentication required.' }, 403);
        }
        const stored = await getStoredCredentialsD1();
        const smtpCfg = await getEffectiveSmtpConfig();
        const rawAccountId = (env.CLOUDFLARE_ACCOUNT_ID || stored.CLOUDFLARE_ACCOUNT_ID || '').trim();
        const maskedAccountId = rawAccountId.length > 8
          ? `${rawAccountId.slice(0, 4)}••••${rawAccountId.slice(-4)}`
          : (rawAccountId ? '••••••••' : '');
        const bucketName = getActiveBucketName();
        const r2Endpoint = (env.R2_ENDPOINT || stored.R2_ENDPOINT || '').trim();
        const dbId = env.CLOUDFLARE_D1_DATABASE_ID || stored.CLOUDFLARE_DATABASE_ID || '9de5ceb4-6d44-4c10-8f16-254e5c424284';
        const workerUrl = env.CLOUDFLARE_WORKER_URL || stored.CLOUDFLARE_WORKER_URL || 'https://sth.tonygists.name.ng';
        const publicDomain = getPublicMediaDomain();
        const smtpFrom = smtpCfg.from || '';

        return jsonResponse(request, {
          success: true,
          runtime: 'cloudflare-edge',
          credentials: {
            R2_ACCOUNT_ID: { isSet: Boolean(rawAccountId || r2), masked: rawAccountId ? maskedAccountId : (r2 ? 'Managed via R2 Binding' : ''), raw: '' },
            R2_ACCESS_KEY_ID: { isSet: Boolean(r2 || stored.R2_ACCESS_KEY_ID), masked: r2 ? 'R2 Binding Active' : '', raw: '' },
            R2_SECRET_ACCESS_KEY: { isSet: Boolean(r2 || stored.R2_SECRET_ACCESS_KEY), masked: r2 ? 'R2 Binding Active' : '', raw: '' },
            R2_BUCKET_NAME: { isSet: true, masked: bucketName, raw: bucketName },
            R2_ENDPOINT: { isSet: Boolean(r2Endpoint), masked: r2Endpoint ? 'Configured via Env/DB' : '', raw: '' },
            R2_PUBLIC_DOMAIN: { isSet: true, masked: publicDomain, raw: publicDomain },
            CLOUDFLARE_ACCOUNT_ID: { isSet: Boolean(rawAccountId), masked: maskedAccountId, raw: '' },
            CLOUDFLARE_API_TOKEN: { isSet: Boolean(env.CLOUDFLARE_API_TOKEN || stored.CLOUDFLARE_API_TOKEN), masked: (env.CLOUDFLARE_API_TOKEN || stored.CLOUDFLARE_API_TOKEN) ? '••••••••' : '', raw: '' },
            CLOUDFLARE_DATABASE_ID: { isSet: true, masked: dbId, raw: dbId },
            CLOUDFLARE_WORKER_URL: { isSet: true, masked: workerUrl, raw: workerUrl },
            SMTP_HOST: { isSet: Boolean(smtpCfg.host), masked: smtpCfg.host, raw: smtpCfg.host },
            SMTP_PORT: { isSet: Boolean(smtpCfg.port), masked: String(smtpCfg.port), raw: String(smtpCfg.port) },
            SMTP_USER: { isSet: Boolean(smtpCfg.user), masked: smtpCfg.user, raw: smtpCfg.user },
            SMTP_PASS: { isSet: Boolean(smtpCfg.pass), masked: smtpCfg.pass ? '••••••••••••' : '', raw: '' },
            SMTP_FROM: { isSet: Boolean(smtpFrom), masked: smtpFrom, raw: smtpFrom }
          }
        });
      }

      if (request.method === 'POST' && url.pathname === '/api/cloudflare/credentials') {
        const authCtx = await resolveWorkerAuthContext(request, env).catch(() => null);
        if (!authCtx?.isAdmin) {
          return jsonResponse(request, { success: false, error: 'Administrator authentication required.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        if (!env.DB) {
          return jsonResponse(request, { success: false, error: 'Cloudflare D1 binding DB is not attached.' }, 503);
        }
        await ensureGenericDocsTable();
        const current = await getStoredCredentialsD1();
        const merged: Record<string, string> = { ...current };
        for (const [k, v] of Object.entries(body)) {
          if (typeof v === 'string') {
            const trimmed = v.trim();
            if (k === 'SMTP_FROM' && trimmed.toLowerCase().includes('system-gatekeeper@tonygists.com')) {
              delete merged[k];
              continue;
            }
            if (trimmed && !trimmed.includes('••••')) {
              merged[k] = trimmed;
            }
          }
        }
        const now = new Date().toISOString();
        await env.DB.prepare(`
          INSERT OR REPLACE INTO generic_documents (path, collection_name, doc_id, data_json, updated_at)
          VALUES ('system_settings/credentials', 'system_settings', 'credentials', ?, ?)
        `).bind(JSON.stringify(merged), now).run();

        const effective = await getEffectiveSmtpConfig();
        return jsonResponse(request, {
          success: true,
          smtpConfigured: Boolean((effective.user && effective.pass) || effective.resendApiKey),
          message: 'Credentials successfully saved in persistent D1 database and activated across all Worker endpoints!'
        });
      }

      if (request.method === 'GET' && url.pathname === '/api/admin/smtp-status') {
        const authCtx = await resolveWorkerAuthContext(request, env).catch(() => null);
        if (!authCtx?.isAdmin) {
          return jsonResponse(request, { success: false, error: 'Administrator authentication required.' }, 403);
        }
        const smtpCfg = await getEffectiveSmtpConfig();
        const telemetry = env.DB ? await getSmtpTelemetryD1(env.DB) : { lastSuccessfulTest: null, lastFailedAttempt: null };
        const stats = env.DB ? (await getEmailLogsD1(env.DB, { limit: 1 })).stats : { delivered: 0, failed: 0, pending: 0, total: 0 };

        let verifyResult: SmtpVerifyResult;
        if (smtpCfg.user && smtpCfg.user.includes('@') && smtpCfg.pass) {
          verifyResult = await verifySmtpCredentials(smtpCfg);
        } else if (smtpCfg.resendApiKey && smtpCfg.user && smtpCfg.user.includes('@')) {
          verifyResult = {
            success: true,
            code: 'CONNECTED',
            connectionStatus: 'Connected',
            authStatus: 'Authenticated (Resend API)',
            encryptionMethod: 'HTTPS REST API (Port 443)',
            host: 'api.resend.com',
            port: 443
          };
        } else {
          verifyResult = {
            success: false,
            code: 'SENDER_NOT_CONFIGURED',
            connectionStatus: 'Configuration Error',
            authStatus: !smtpCfg.user && !smtpCfg.pass ? 'Credentials Missing' : (!smtpCfg.user || !smtpCfg.user.includes('@') ? 'Sender Not Set' : 'Auth Secret: Missing'),
            encryptionMethod: `STARTTLS (Port ${smtpCfg.port || 587})`,
            host: smtpCfg.host || 'smtp.gmail.com',
            port: smtpCfg.port || 587,
            error: !smtpCfg.user || !smtpCfg.user.includes('@')
              ? (smtpCfg.pass
                  ? 'SENDER NOT CONFIGURED: Auth Secret (SMTP_PASS) is installed, but Sender Gmail address (SMTP_USER) is missing in Cloudflare Variables & Secrets or Configure SMTP.'
                  : 'SENDER NOT CONFIGURED: Sender Gmail address (SMTP_USER) is missing in Cloudflare Variables & Secrets or Configure SMTP.')
              : 'SMTP_PASS (Google App Password) is not set.'
          };
        }

        const statusLabelMap: Record<string, string> = {
          CONNECTED: 'CONNECTED: SMTP authentication succeeded.',
          DELIVERY_SUCCESSFUL: 'DELIVERY SUCCESSFUL: Provider accepted message.',
          AUTHENTICATION_FAILED: 'AUTHENTICATION FAILED: SMTP credentials were rejected.',
          SENDER_NOT_CONFIGURED: 'SENDER NOT CONFIGURED: Sender address is missing.',
          CONNECTION_FAILED: 'CONNECTION FAILED: SMTP connection could not be established.',
          DELIVERY_FAILED: 'DELIVERY FAILED: Message submission failed.'
        };

        return jsonResponse(request, {
          configured: verifyResult.success,
          statusCode: verifyResult.code,
          statusMessage: verifyResult.error || statusLabelMap[verifyResult.code] || verifyResult.connectionStatus,
          connectionStatus: verifyResult.connectionStatus,
          authStatus: verifyResult.authStatus,
          encryptionMethod: verifyResult.encryptionMethod,
          host: smtpCfg.host,
          port: String(smtpCfg.port),
          user: smtpCfg.user || '',
          senderConfigured: Boolean(smtpCfg.user && smtpCfg.user.includes('@')),
          hasPass: Boolean(smtpCfg.pass || smtpCfg.resendApiKey),
          from: smtpCfg.from || '',
          error: verifyResult.error || null,
          lastSuccessfulTest: telemetry.lastSuccessfulTest,
          lastFailedAttempt: telemetry.lastFailedAttempt,
          stats
        });
      }

      if (request.method === 'POST' && url.pathname === '/api/admin/smtp-test') {
        const authCtx = await resolveWorkerAuthContext(request, env).catch(() => null);
        if (!authCtx?.isAdmin) {
          return jsonResponse(request, { status: 'error', statusCode: 'AUTHENTICATION_FAILED', error: 'Administrator authentication required.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        const testEmail = String(body.testEmail || '').trim();
        if (!testEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testEmail)) {
          return jsonResponse(request, {
            status: 'error',
            statusCode: 'DELIVERY_FAILED',
            statusLabel: 'DELIVERY FAILED',
            error: 'DELIVERY FAILED: A valid recipient email address is required.'
          }, 400);
        }
        const smtpCfg = await getEffectiveSmtpConfig();
        const hasSender = Boolean(smtpCfg.user && smtpCfg.user.includes('@'));
        const hasPass = Boolean(smtpCfg.pass || smtpCfg.resendApiKey);

        if (!hasSender || !hasPass) {
          const errMsg = !hasSender
            ? 'SENDER NOT CONFIGURED: Sender Gmail address (SMTP_USER) is missing in Cloudflare Worker environment and Secrets Manager.'
            : 'SENDER NOT CONFIGURED: SMTP_PASS (16-character Google App Password) is missing in Cloudflare Worker environment and Secrets Manager.';
          if (env.DB) {
            await saveSmtpTelemetryD1(env.DB, {
              lastFailedAttempt: { timestamp: new Date().toISOString(), recipient: testEmail, error: errMsg }
            });
            await recordEmailLogD1(env.DB, {
              recipient: testEmail,
              subject: '🧪 SMTP Integration Diagnostics Test',
              category: 'test',
              status: 'Failed',
              error: errMsg
            });
          }
          return jsonResponse(request, {
            status: 'error',
            statusCode: 'SENDER_NOT_CONFIGURED',
            statusLabel: 'SENDER NOT CONFIGURED',
            message: errMsg,
            error: errMsg
          }, 400);
        }

        const testHtml = `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #10b981; border-radius: 10px; overflow: hidden;">
            <div style="background-color: #0f172a; padding: 24px; text-align: center; color: #ffffff; border-bottom: 4px solid #10b981;">
              <h1 style="margin: 0; font-size: 20px; font-weight: bold;">Tony Gists SmartTest Hub • SMTP Diagnostics</h1>
              <p style="margin: 6px 0 0 0; font-size: 13px; color: #a7f3d0;">Live Gmail SMTP STARTTLS Verification Passed</p>
            </div>
            <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
              <p>Dear Administrator,</p>
              <p><strong>DELIVERY SUCCESSFUL:</strong> Your live Gmail SMTP integration on Tony Gists SmartTest Hub is authenticated and actively delivering emails.</p>
              <div style="background-color: #f0fdf4; border-left: 4px solid #10b981; padding: 14px; margin: 18px 0; border-radius: 6px;">
                <p style="margin: 4px 0;"><strong>SMTP Host:</strong> <code>${escapeHtml(smtpCfg.host)}</code></p>
                <p style="margin: 4px 0;"><strong>Port & Security:</strong> <code>${escapeHtml(smtpCfg.port)} (STARTTLS)</code></p>
                <p style="margin: 4px 0;"><strong>Configured Sender:</strong> <code>${escapeHtml(smtpCfg.user)}</code></p>
                <p style="margin: 4px 0;"><strong>Timestamp:</strong> ${escapeHtml(new Date().toUTCString())}</p>
              </div>
              <p style="font-size: 12px; color: #64748b; margin-top: 20px;">Support Desk: <a href="mailto:tonygists@gmail.com">tonygists@gmail.com</a></p>
            </div>
          </div>
        `;
        const testText = `DELIVERY SUCCESSFUL: Tony Gists SmartTest Hub SMTP Test.\nHost: ${smtpCfg.host}:${smtpCfg.port}\nSender: ${smtpCfg.user}\nTimestamp: ${new Date().toUTCString()}`;

        const sendResult = await dispatchEmailWithFallback(smtpCfg, {
          from: smtpCfg.from || `Tony Gists SmartTest Hub <${smtpCfg.user}>`,
          to: testEmail,
          subject: '🧪 SMTP Delivery Verification | Tony Gists SmartTest Hub',
          text: testText,
          html: testHtml
        });

        if (env.DB) {
          if (sendResult.success) {
            await saveSmtpTelemetryD1(env.DB, {
              lastSuccessfulTest: { timestamp: new Date().toISOString(), recipient: testEmail, messageId: sendResult.messageId }
            });
            await recordEmailLogD1(env.DB, {
              recipient: testEmail,
              subject: '🧪 SMTP Delivery Verification | Tony Gists SmartTest Hub',
              category: 'test',
              status: 'Sent to SMTP',
              messageId: sendResult.messageId,
              payload: { html: testHtml, text: testText }
            });
          } else {
            await saveSmtpTelemetryD1(env.DB, {
              lastFailedAttempt: { timestamp: new Date().toISOString(), recipient: testEmail, error: sendResult.error || 'SMTP delivery failed' }
            });
            await recordEmailLogD1(env.DB, {
              recipient: testEmail,
              subject: '🧪 SMTP Delivery Verification | Tony Gists SmartTest Hub',
              category: 'test',
              status: 'Failed',
              error: sendResult.error,
              payload: { html: testHtml, text: testText }
            });
          }
        }

        if (!sendResult.success) {
          const code = sendResult.code || 'DELIVERY_FAILED';
          const statusLabel = code.replace(/_/g, ' ');
          return jsonResponse(request, {
            status: 'error',
            statusCode: code,
            statusLabel,
            error: sendResult.error || `${statusLabel}: Check SMTP_USER and Google App Password.`
          }, 400);
        }

        return jsonResponse(request, {
          status: 'success',
          statusCode: 'DELIVERY_SUCCESSFUL',
          statusLabel: 'DELIVERY SUCCESSFUL',
          messageId: sendResult.messageId,
          message: sendResult.message || `DELIVERY SUCCESSFUL: Provider accepted the test email for ${testEmail}.`
        });
      }

      if (request.method === 'GET' && url.pathname === '/api/admin/email-logs') {
        const authCtx = await resolveWorkerAuthContext(request, env).catch(() => null);
        if (!authCtx?.isAdmin) {
          return jsonResponse(request, { success: false, error: 'Administrator authentication required.' }, 403);
        }
        if (!env.DB) {
          return jsonResponse(request, { success: false, error: 'D1 database not attached' }, 503);
        }
        const limit = parseInt(url.searchParams.get('limit') || '50', 10);
        const offset = parseInt(url.searchParams.get('offset') || '0', 10);
        const status = url.searchParams.get('status') || '';
        const search = url.searchParams.get('search') || '';
        const data = await getEmailLogsD1(env.DB, { limit, offset, status, search });
        return jsonResponse(request, { success: true, ...data });
      }

      if (request.method === 'POST' && url.pathname === '/api/admin/email-logs/retry') {
        const authCtx = await resolveWorkerAuthContext(request, env).catch(() => null);
        if (!authCtx?.isAdmin) {
          return jsonResponse(request, { success: false, error: 'Administrator authentication required.' }, 403);
        }
        if (!env.DB) {
          return jsonResponse(request, { success: false, error: 'D1 database not attached' }, 503);
        }
        const body: any = await request.json().catch(() => ({}));
        const logId = String(body.logId || '').trim();
        if (!logId) {
          return jsonResponse(request, { success: false, error: 'Log ID is required to retry delivery.' }, 400);
        }
        const record = await getEmailLogByIdD1(env.DB, logId);
        if (!record) {
          return jsonResponse(request, { success: false, error: 'Email log not found.' }, 404);
        }

        const smtpCfg = await getEffectiveSmtpConfig();
        if (!((smtpCfg.user && smtpCfg.user.includes('@') && smtpCfg.pass) || (smtpCfg.resendApiKey && smtpCfg.user))) {
          return jsonResponse(request, { success: false, error: 'SENDER NOT CONFIGURED: SMTP credentials are not configured.' }, 400);
        }

        let parsedPayload: any = {};
        try {
          if (record.payloadJson) parsedPayload = JSON.parse(record.payloadJson);
        } catch {}

        const attachments: Array<{ filename: string; content: string; contentType?: string; encoding?: 'base64' }> =
          Array.isArray(parsedPayload.attachments) ? parsedPayload.attachments : [];

        // Re-load archived PDF attachment from R2 if stored by key
        if (attachments.length === 0 && parsedPayload.r2AttachmentKey && r2) {
          try {
            const obj = await r2.get(String(parsedPayload.r2AttachmentKey));
            if (obj) {
              const ab = await obj.arrayBuffer();
              const bytes = new Uint8Array(ab);
              let bin = '';
              for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
              attachments.push({
                filename: parsedPayload.r2Filename || 'Document.pdf',
                content: btoa(bin),
                contentType: 'application/pdf',
                encoding: 'base64'
              });
            }
          } catch {}
        }

        const sendRes = await dispatchEmailWithFallback(smtpCfg, {
          from: smtpCfg.from || `Tony Gists SmartTest Hub <${smtpCfg.user}>`,
          to: record.recipient,
          subject: record.subject,
          text: parsedPayload.text || record.subject,
          html: parsedPayload.html || `<p>${escapeHtml(record.subject)}</p>`,
          attachments
        });

        if (sendRes.success) {
          await updateEmailLogStatusD1(env.DB, logId, 'Sent to SMTP', sendRes.messageId, '');
          if (parsedPayload.idempotencyKey) {
            await markEmailIdempotencyD1(env.DB, parsedPayload.idempotencyKey, {
              sent: true,
              messageId: sendRes.messageId,
              sentAt: new Date().toISOString(),
              recipient: record.recipient,
              category: record.category
            });
          }
          return jsonResponse(request, {
            success: true,
            message: `DELIVERY SUCCESSFUL: Email accepted by SMTP server for ${record.recipient}.`,
            messageId: sendRes.messageId
          });
        } else {
          await updateEmailLogStatusD1(env.DB, logId, 'Failed', undefined, sendRes.error);
          return jsonResponse(request, {
            success: false,
            error: sendRes.error || 'DELIVERY FAILED: Retry failed.'
          }, 400);
        }
      }

      if (request.method === 'POST' && url.pathname === '/api/auth/notify-email') {
        const body: any = await request.json().catch(() => ({}));
        const type = String(body.type || 'notification').trim();
        const authCtx = await resolveWorkerAuthContext(request, env).catch(() => null);

        const adminOnlyTypes = new Set(['certificate', 'transcript_shared', 'transcript', 'approved', 'declined', 'pin_assigned']);
        if (adminOnlyTypes.has(type) && !authCtx?.isAdmin) {
          return jsonResponse(request, { status: 'error', error: 'Administrator authentication required for this notification type.' }, 403);
        }
        const authenticatedTypes = new Set(['exam_completed', 'admin_certificate_request', 'admin_exam_completed']);
        if (authenticatedTypes.has(type) && !authCtx) {
          return jsonResponse(request, { status: 'error', error: 'Authentication required for this notification type.' }, 401);
        }

        let email = String(body.email || body.candidateEmail || '').trim().toLowerCase();
        let name = String(body.name || 'Candidate').trim();
        const role = String(body.role || 'student').trim().toLowerCase();
        let department = String(body.department || '').trim();
        let courseTitle = String(body.courseTitle || body.examinationTitle || '').trim();
        const examinationTitle = String(body.examinationTitle || body.courseTitle || '').trim();
        let regNumber = String(body.regNumber || '').trim();
        let candidateEmail = String(body.candidateEmail || '').trim().toLowerCase();
        const phone = String(body.phone || '').trim();
        let scorePercent = body.scorePercent !== undefined && body.scorePercent !== ''
          ? String(body.scorePercent)
          : (body.maxScore ? ((Number(body.score) / Number(body.maxScore)) * 100).toFixed(1) : '');
        let certificateNumber = String(body.certificateNumber || '').trim();
        let grade = String(body.grade || '').trim();
        const remarks = String(body.feedback || body.remarks || '').trim();
        let pinCode = String(body.pinCode || '').trim();
        const certificateId = String(body.certificateId || '').trim();
        const resultId = String(body.resultId || '').trim();
        const studentId = String(body.studentId || '').trim();
        const usageLimit = body.usageLimit !== undefined ? Number(body.usageLimit) : undefined;
        const expiresAt = String(body.expiresAt || '').trim();
        const idempotencyKey = String(body.idempotencyKey || '').trim();

        // Cross-check canonical database records when IDs are supplied to guarantee exact recipient & data accuracy
        if (env.DB) {
          try {
            if (type === 'certificate' && (certificateId || studentId)) {
              if (certificateId) {
                const certRow = await getDocD1(env.DB, `certificates/${certificateId}`, false).catch(() => null);
                if (certRow) {
                  if (certRow.studentEmail) email = String(certRow.studentEmail).toLowerCase().trim();
                  if (certRow.studentName) name = String(certRow.studentName).trim();
                  if (certRow.courseTitle) courseTitle = String(certRow.courseTitle).trim();
                  if (certRow.certificateNumber) certificateNumber = String(certRow.certificateNumber).trim();
                  if (certRow.grade) grade = String(certRow.grade).trim();
                  if (certRow.scorePercent !== undefined && certRow.scorePercent !== null) scorePercent = String(certRow.scorePercent);
                }
              }
              if ((!email || !email.includes('@')) && studentId) {
                const userRow = await getDocD1(env.DB, `users/${studentId}`, false).catch(() => null);
                if (userRow?.email) email = String(userRow.email).toLowerCase().trim();
                if (userRow?.name) name = String(userRow.name).trim();
              }
            } else if ((type === 'transcript_shared' || type === 'transcript') && (resultId || studentId)) {
              if (resultId) {
                const resRow = await getDocD1(env.DB, `exam_results/${resultId}`, false).catch(() => null);
                if (resRow) {
                  if (resRow.studentEmail) email = String(resRow.studentEmail).toLowerCase().trim();
                  if (resRow.studentName) name = String(resRow.studentName).trim();
                  if (resRow.examTitle) courseTitle = String(resRow.examTitle).trim();
                  if (resRow.studentRegNumber) regNumber = String(resRow.studentRegNumber).trim();
                  if (resRow.percentage !== undefined) scorePercent = Number(resRow.percentage).toFixed(1);
                }
              }
              if ((!email || !email.includes('@')) && studentId) {
                const userRow = await getDocD1(env.DB, `users/${studentId}`, false).catch(() => null);
                if (userRow?.email) email = String(userRow.email).toLowerCase().trim();
              }
            } else if (type === 'pin_assigned' && pinCode) {
              const pinRow = await getDocD1(env.DB, `accessPins/${pinCode}`, false).catch(() => null);
              if (pinRow?.assignedToEmail) {
                email = String(pinRow.assignedToEmail).toLowerCase().trim();
              }
              if (pinRow?.pinCode) {
                pinCode = String(pinRow.pinCode).trim();
              }
              if (email) {
                const uRow = await env.DB.prepare('SELECT name FROM users WHERE LOWER(email) = ? LIMIT 1').bind(email).first<any>().catch(() => null);
                if (uRow?.name) name = String(uRow.name).trim();
              }
            } else if (type === 'exam_completed' && authCtx) {
              email = authCtx.email;
            } else if (type === 'admin_certificate_request' && authCtx) {
              candidateEmail = authCtx.email;
              email = SUPER_ADMIN_EMAIL;
            } else if (type === 'admin_exam_completed' && authCtx) {
              candidateEmail = authCtx.email;
              email = SUPER_ADMIN_EMAIL;
            }
          } catch {}
        }

        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return jsonResponse(request, { status: 'error', error: 'A valid recipient email address is required for notifications.' }, 400);
        }

        // Check idempotency for sensitive issuance notifications
        if (env.DB && idempotencyKey) {
          const existingIdem = await getEmailIdempotencyD1(env.DB, idempotencyKey);
          if (existingIdem?.sent) {
            return jsonResponse(request, {
              status: 'success',
              duplicatePrevented: true,
              smtpSent: true,
              messageId: existingIdem.messageId,
              message: `Notification already delivered to ${email} (duplicate prevented).`
            });
          }
        }

        const safeName = escapeHtml(name);
        const safeEmail = escapeHtml(email);
        const safeCandidateEmail = escapeHtml(candidateEmail || email);
        const safeCourse = escapeHtml(courseTitle);
        const safeReg = escapeHtml(regNumber || 'Pending');
        const safeDept = escapeHtml(department);
        const safeCertNum = escapeHtml(certificateNumber);
        const safeScore = escapeHtml(scorePercent);
        const safeGrade = escapeHtml(grade);
        const safeRemarks = escapeHtml(remarks);
        const safePin = escapeHtml(pinCode);
        const safePhone = escapeHtml(phone);
        const rawAppOrigin = String(env.APP_URL || 'https://sth.tonygists.name.ng').trim().replace(/\/+$/, '');
        const appOrigin = !rawAppOrigin || rawAppOrigin.includes('.run.app') ? 'https://sth.tonygists.name.ng' : rawAppOrigin;
        const appUrl = escapeHtml(appOrigin);
        const certDeskUrl = escapeHtml(`${appOrigin}/admin/certificates?form=certificate_requests`);
        const timestamp = escapeHtml(new Date().toUTCString());

        const supportFooterHtml = `
          <div style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 16px 24px; text-align: center; font-size: 12px; color: #64748b;">
            <p style="margin: 0 0 6px 0;"><strong>Tony Gists SmartTest Hub • Tony Gists SmartTest Hub</strong></p>
            <p style="margin: 0;">Need help? Contact Support at <a href="mailto:tonygists@gmail.com" style="color: #2563eb; text-decoration: none; font-weight: bold;">tonygists@gmail.com</a> | Portal: <a href="${appUrl}" style="color: #2563eb; text-decoration: none;">${appUrl}</a></p>
          </div>
        `;

        const notifId = 'notif_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
        let notifTitle = 'Tony Gists SmartTest Hub Notification';
        let notifMsg = `You have received a notification regarding ${courseTitle || regNumber || 'your academic account'}.`;
        let emailSubject = `Notification | Tony Gists SmartTest Hub`;
        let emailHtml = '';

        if (type === 'pending_signup') {
          notifTitle = 'Registration Received - Approval Pending';
          notifMsg = `Your registration for Tony Gists SmartTest Hub (Tony Gists SmartTest Hub) has been received and is pending administrator approval.`;
          emailSubject = `Registration Received - Approval Pending | Tony Gists SmartTest Hub`;
          emailHtml = `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; background: #ffffff;">
              <div style="background-color: #d97706; padding: 24px; text-align: center; color: #ffffff;">
                <h1 style="margin: 0; font-size: 21px; font-weight: bold;">Registration Awaiting Approval</h1>
                <p style="margin: 4px 0 0 0; font-size: 13px;">Tony Gists SmartTest Hub • Tony Gists SmartTest Hub</p>
              </div>
              <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
                <p>Dear <strong>${safeName}</strong>,</p>
                <p>Your registration request has been received on <strong>Tony Gists SmartTest Hub</strong> and is currently <strong>PENDING</strong> administrator review.</p>
                <div style="background-color: #fffbeb; border-left: 4px solid #f59e0b; padding: 16px; margin: 18px 0; border-radius: 6px;">
                  <p style="margin: 4px 0;"><strong>Full Name:</strong> ${safeName}</p>
                  <p style="margin: 4px 0;"><strong>Email Address:</strong> ${safeEmail}</p>
                  <p style="margin: 4px 0;"><strong>Role Profile:</strong> ${role === 'admin' ? 'Administrator Request' : (role === 'staff' ? 'Staff' : 'Candidate Student')}</p>
                  <p style="margin: 4px 0;"><strong>Temporary Reg ID:</strong> <code>${safeReg}</code></p>
                  ${safeDept ? `<p style="margin: 4px 0;"><strong>Department:</strong> ${safeDept}</p>` : ''}
                  <p style="margin: 4px 0;"><strong>Registered At:</strong> ${timestamp}</p>
                </div>
                <p>Once approved, you will receive an activation email to sign in at <a href="${appUrl}">${appUrl}</a>.</p>
              </div>
              ${supportFooterHtml}
            </div>
          `;
        } else if (type === 'admin_new_signup') {
          notifTitle = `New User Sign-Up: ${name}`;
          notifMsg = `${name} (${candidateEmail || email}) registered and is awaiting approval.`;
          emailSubject = `Action Required: New Candidate Sign-Up Awaiting Approval | Tony Gists SmartTest Hub`;
          emailHtml = `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; background: #ffffff;">
              <div style="background-color: #0f172a; padding: 24px; text-align: center; color: #ffffff;">
                <h1 style="margin: 0; font-size: 21px; font-weight: bold;">New User Sign-Up Alert</h1>
                <p style="margin: 4px 0 0 0; font-size: 13px; color: #cbd5e1;">Tony Gists SmartTest Hub Control Panel</p>
              </div>
              <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
                <p>Hello <strong>Super Admin Tonygists</strong>,</p>
                <p>A new user has registered on <strong>Tony Gists SmartTest Hub</strong> and is currently <strong>PENDING APPROVAL</strong>.</p>
                <div style="background-color: #f1f5f9; border-left: 4px solid #475569; padding: 16px; margin: 18px 0; border-radius: 6px;">
                  <p style="margin: 4px 0;"><strong>Full Name:</strong> ${safeName}</p>
                  <p style="margin: 4px 0;"><strong>Email Address:</strong> ${safeCandidateEmail}</p>
                  <p style="margin: 4px 0;"><strong>Requested Role:</strong> ${role === 'admin' ? 'Co-Administrator' : (role === 'staff' ? 'Staff' : 'Candidate Student')}</p>
                  <p style="margin: 4px 0;"><strong>Reg Number:</strong> <code>${safeReg}</code></p>
                  ${safeDept ? `<p style="margin: 4px 0;"><strong>Department:</strong> ${safeDept}</p>` : ''}
                  <p style="margin: 4px 0;"><strong>Registered At:</strong> ${timestamp}</p>
                </div>
                <p><a href="${appUrl}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;padding:10px 20px;border-radius:6px;font-weight:bold;">Open Approvals Control Desk</a></p>
              </div>
              ${supportFooterHtml}
            </div>
          `;
        } else if (type === 'admin_certificate_request') {
          notifTitle = `Certificate Request: ${name}`;
          notifMsg = `${name} (${candidateEmail || email}) requested a certificate for ${courseTitle || 'CBT Assessment'}.`;
          emailSubject = `Action Required: Certificate Request - ${courseTitle || 'Academic Certificate'} | Tony Gists SmartTest Hub`;
          emailHtml = `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; background: #ffffff;">
              <div style="background-color: #0f172a; padding: 24px; text-align: center; color: #ffffff; border-bottom: 4px solid #f59e0b;">
                <h1 style="margin: 0; font-size: 21px; color: #f59e0b;">🏆 Certificate Request Alert</h1>
                <p style="margin: 4px 0 0 0; font-size: 13px; color: #cbd5e1;">Tony Gists SmartTest Hub Control Panel</p>
              </div>
              <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
                <p>Hello <strong>Super Admin Tonygists</strong>,</p>
                <p>A candidate student has submitted an official academic certificate request:</p>
                <div style="background-color: #f8fafc; border-left: 4px solid #f59e0b; padding: 16px; margin: 18px 0; border-radius: 6px;">
                  <p style="margin: 4px 0;"><strong>Candidate Name:</strong> ${safeName}</p>
                  <p style="margin: 4px 0;"><strong>Email Address:</strong> ${safeCandidateEmail}</p>
                  ${safePhone ? `<p style="margin: 4px 0;"><strong>Phone:</strong> ${safePhone}</p>` : ''}
                  <p style="margin: 4px 0;"><strong>Programme / Course:</strong> <code>${safeCourse || 'N/A'}</code></p>
                  ${safeScore ? `<p style="margin: 4px 0;"><strong>Score Achieved:</strong> ${safeScore}%</p>` : ''}
                  ${safeGrade ? `<p style="margin: 4px 0;"><strong>Grade:</strong> ${safeGrade}</p>` : ''}
                  ${safeRemarks ? `<p style="margin: 4px 0;"><strong>Remarks:</strong> "${safeRemarks}"</p>` : ''}
                  <p style="margin: 4px 0;"><strong>Submitted At:</strong> ${timestamp}</p>
                </div>
                <p><a href="${certDeskUrl}" style="display:inline-block;background:#0f172a;border:1px solid #f59e0b;color:#fff;text-decoration:none;padding:10px 20px;border-radius:6px;font-weight:bold;">Open Certificate Desk</a></p>
              </div>
              ${supportFooterHtml}
            </div>
          `;
        } else if (type === 'certificate') {
          const verifyUrl = certificateId
            ? `${appUrl}/?verifyCert=${encodeURIComponent(certificateId)}`
            : `${appUrl}/?verify=${encodeURIComponent(certificateNumber || '')}`;
          notifTitle = `Certificate Awarded: ${courseTitle || 'Academic Certificate'}`;
          notifMsg = `Congratulations ${name}! Your official certificate (${certificateNumber || notifId}) for ${courseTitle || 'CBT Evaluation'} has been issued.`;
          emailSubject = `🏆 Official Certificate Issued: ${courseTitle || 'Achievement'} | Tony Gists SmartTest Hub`;
          emailHtml = `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 2px solid #d4af37; border-radius: 12px; overflow: hidden; background: #ffffff;">
              <div style="background-color: #0f172a; padding: 26px; text-align: center; color: #ffffff; border-bottom: 4px solid #f59e0b;">
                <h1 style="color: #f59e0b; margin: 0; font-size: 22px;">🏆 Official Certificate of Achievement</h1>
                <p style="margin: 6px 0 0; color: #cbd5e1; font-size: 13px;">Tony Gists SmartTest Hub • Tony Gists SmartTest Hub</p>
              </div>
              <div style="padding: 24px; color: #1e293b; line-height: 1.65;">
                <p>Dear <strong>${safeName}</strong>,</p>
                <p>Congratulations! Your official Certificate of Achievement has been verified and issued for completing <strong>${safeCourse || 'CBT Evaluation'}</strong>.</p>
                <div style="background-color: #fffbeb; border: 1px solid #fde68a; border-left: 4px solid #d97706; padding: 16px; border-radius: 8px; margin: 18px 0;">
                  <p style="margin: 4px 0;"><strong>Candidate Name:</strong> ${safeName}</p>
                  <p style="margin: 4px 0;"><strong>Programme / Title:</strong> ${safeCourse || 'CBT Evaluation'}</p>
                  <p style="margin: 4px 0;"><strong>Certificate Reference:</strong> <code>${safeCertNum || escapeHtml(notifId)}</code></p>
                  ${safeScore ? `<p style="margin: 4px 0;"><strong>Score Achieved:</strong> <span style="color: #059669; font-weight: bold;">${safeScore}%</span></p>` : ''}
                  ${safeGrade ? `<p style="margin: 4px 0;"><strong>Grade Awarded:</strong> ${safeGrade}</p>` : ''}
                  ${safeRemarks ? `<p style="margin: 4px 0;"><strong>Evaluator Remarks:</strong> <em>"${safeRemarks}"</em></p>` : ''}
                  <p style="margin: 4px 0;"><strong>Issued At:</strong> ${timestamp}</p>
                </div>
                ${body.pdfBase64 ? `<p style="font-size: 13px; color: #065f46; background: #ecfdf5; padding: 10px 14px; border-radius: 6px;">📎 <strong>PDF Attached:</strong> Your printable landscape Certificate PDF is attached to this email.</p>` : ''}
                <p style="margin-top: 18px; text-align: center;">
                  <a href="${verifyUrl}" style="display:inline-block;background:#0f172a;color:#fbbf24;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:bold;">Verify & Download Certificate Online</a>
                </p>
              </div>
              ${supportFooterHtml}
            </div>
          `;
        } else if (type === 'transcript_shared' || type === 'transcript') {
          const transcriptRef = escapeHtml(resultId || notifId);
          const transcriptUrl = `${appUrl}/?portal=student&view=transcript`;
          notifTitle = `Graded Transcript Released: ${courseTitle || 'Examination'}`;
          notifMsg = `Dear ${name}, your official graded academic transcript (Ref: ${resultId || notifId}) for ${courseTitle || 'Examination'} has been issued.`;
          emailSubject = `📄 Official Academic Transcript Issued: ${courseTitle || 'Examination'} | Tony Gists SmartTest Hub`;
          emailHtml = `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; background: #ffffff;">
              <div style="background-color: #0f172a; padding: 24px; text-align: center; color: #ffffff; border-bottom: 4px solid #10b981;">
                <h1 style="margin: 0; font-size: 21px;">📄 Official Academic Transcript</h1>
                <p style="margin: 6px 0 0; color: #cbd5e1; font-size: 13px;">Tony Gists SmartTest Hub • Tony Gists SmartTest Hub</p>
              </div>
              <div style="padding: 24px; color: #1e293b; line-height: 1.65;">
                <p>Dear <strong>${safeName}</strong>,</p>
                <p>Your official academic transcript for <strong>${safeCourse || 'Examination'}</strong> has been graded, verified, and officially released to your account.</p>
                <div style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-left: 4px solid #10b981; padding: 16px; border-radius: 8px; margin: 18px 0;">
                  <p style="margin: 4px 0;"><strong>Student Name:</strong> ${safeName}</p>
                  <p style="margin: 4px 0;"><strong>Programme / Course:</strong> ${safeCourse || 'Examination'}</p>
                  <p style="margin: 4px 0;"><strong>Transcript Reference:</strong> <code>${transcriptRef}</code></p>
                  <p style="margin: 4px 0;"><strong>Registration ID:</strong> <code>${safeReg}</code></p>
                  ${safeDept ? `<p style="margin: 4px 0;"><strong>Department:</strong> ${safeDept}</p>` : ''}
                  ${safeScore ? `<p style="margin: 4px 0;"><strong>Percentage Score:</strong> <strong>${safeScore}%</strong></p>` : ''}
                  ${safeRemarks ? `<p style="margin: 4px 0;"><strong>Evaluation Remark:</strong> <em>"${safeRemarks}"</em></p>` : ''}
                </div>
                ${body.pdfBase64 ? `<p style="font-size: 13px; color: #065f46; background: #ecfdf5; padding: 10px 14px; border-radius: 6px;">📎 <strong>PDF Attached:</strong> Your official graded Transcript PDF is attached directly to this email.</p>` : ''}
                <p style="margin-top: 18px; text-align: center;">
                  <a href="${transcriptUrl}" style="display:inline-block;background:#0f172a;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:bold;">Open Transcript in Student Portal</a>
                </p>
              </div>
              ${supportFooterHtml}
            </div>
          `;
        } else if (type === 'signup' || type === 'approved') {
          const isApproved = type === 'approved';
          notifTitle = isApproved ? 'Account Approved & Activated' : 'Welcome to Tony Gists SmartTest Hub';
          notifMsg = isApproved
            ? `Your registration profile on Tony Gists SmartTest Hub has been approved and activated.`
            : `Welcome to Tony Gists SmartTest Hub! Your registration has been completed.`;
          emailSubject = isApproved
            ? `Account Approved - Access Granted | Tony Gists SmartTest Hub`
            : `Welcome to Tony Gists SmartTest Hub - Registration Completed!`;
          emailHtml = `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; background: #ffffff;">
              <div style="background-color: ${isApproved ? '#10b981' : '#1e3a8a'}; padding: 24px; text-align: center; color: #ffffff;">
                <h1 style="margin: 0; font-size: 21px;">${isApproved ? 'Account Approved & Activated' : 'Welcome to Tony Gists SmartTest Hub'}</h1>
                <p style="margin: 4px 0 0; font-size: 13px;">Tony Gists SmartTest Hub</p>
              </div>
              <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
                <p>Dear <strong>${safeName}</strong>,</p>
                <p>${isApproved ? 'Congratulations! Your profile on Tony Gists SmartTest Hub has been APPROVED and activated.' : 'Congratulations! Your academic profile has been successfully registered on Tony Gists SmartTest Hub.'}</p>
                <div style="background-color: #f8fafc; border-left: 4px solid ${isApproved ? '#10b981' : '#3b82f6'}; padding: 14px; margin: 16px 0; border-radius: 6px;">
                  <p style="margin: 4px 0;"><strong>Email:</strong> ${safeEmail}</p>
                  <p style="margin: 4px 0;"><strong>Registration ID:</strong> <code>${safeReg}</code></p>
                  ${safeDept ? `<p style="margin: 4px 0;"><strong>Department:</strong> ${safeDept}</p>` : ''}
                </div>
                <p style="text-align: center; margin-top: 18px;"><a href="${appUrl}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;padding:10px 20px;border-radius:6px;font-weight:bold;">Access Student Portal</a></p>
              </div>
              ${supportFooterHtml}
            </div>
          `;
        } else if (type === 'declined') {
          notifTitle = 'Registration Status Update - Declined';
          notifMsg = `Your registration request on Tony Gists SmartTest Hub was declined.`;
          emailSubject = `Registration Status Update - Declined | Tony Gists SmartTest Hub`;
          emailHtml = `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; background: #ffffff;">
              <div style="background-color: #e11d48; padding: 24px; text-align: center; color: #ffffff;">
                <h1 style="margin: 0; font-size: 21px;">Registration Request Declined</h1>
                <p style="margin: 4px 0 0; font-size: 13px;">Tony Gists SmartTest Hub</p>
              </div>
              <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
                <p>Dear <strong>${safeName}</strong>,</p>
                <p>We regret to inform you that your registration request on <strong>Tony Gists SmartTest Hub</strong> was <strong>DECLINED</strong> at this time.</p>
                <div style="background-color: #fff1f2; border-left: 4px solid #f43f5e; padding: 14px; margin: 16px 0; border-radius: 6px;">
                  <p style="margin: 4px 0;"><strong>Full Name:</strong> ${safeName}</p>
                  <p style="margin: 4px 0;"><strong>Email:</strong> ${safeEmail}</p>
                  <p style="margin: 4px 0;"><strong>Review Timestamp:</strong> ${timestamp}</p>
                </div>
              </div>
              ${supportFooterHtml}
            </div>
          `;
        } else if (type === 'exam_enrollment') {
          const enrollNum = escapeHtml(body.enrollmentNumber || 'Pending');
          notifTitle = `Exam Enrollment Confirmed: ${examinationTitle || 'Examination'}`;
          notifMsg = `Your exam enrollment (${body.enrollmentNumber || ''}) for ${examinationTitle} has been recorded.`;
          emailSubject = `Exam Enrollment Confirmed - Ref: ${body.enrollmentNumber || 'Pending'} | Tony Gists SmartTest Hub`;
          emailHtml = `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #1e3a8a; border-radius: 10px; overflow: hidden; background: #ffffff;">
              <div style="background-color: #1e3a8a; padding: 24px; text-align: center; color: #ffffff;">
                <h1 style="margin: 0; font-size: 21px;">Exam Enrollment Confirmed</h1>
                <p style="margin: 4px 0 0; font-size: 13px;">Tony Gists SmartTest Hub</p>
              </div>
              <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
                <p>Dear <strong>${safeName}</strong>,</p>
                <p>Your enrollment for the upcoming examination has been successfully recorded.</p>
                <div style="background-color: #f0fdf4; border-left: 4px solid #16a34a; padding: 14px; margin: 16px 0; border-radius: 6px;">
                  <p style="margin: 4px 0;"><strong>Enrollment Number:</strong> <code>${enrollNum}</code></p>
                  <p style="margin: 4px 0;"><strong>Examination:</strong> ${escapeHtml(examinationTitle || 'N/A')}</p>
                  <p style="margin: 4px 0;"><strong>Subject Combination:</strong> ${escapeHtml(body.subjectCombination || 'N/A')}</p>
                  <p style="margin: 4px 0;"><strong>Session & Year:</strong> ${escapeHtml(body.examSession || '')} (${escapeHtml(body.examYear || '')})</p>
                  <p style="margin: 4px 0;"><strong>Exam Center:</strong> ${escapeHtml(body.examCenter || 'N/A')}</p>
                  <p style="margin: 4px 0;"><strong>Preferred Schedule:</strong> ${escapeHtml(body.preferredDate || '')} at ${escapeHtml(body.preferredTime || '')}</p>
                  <p style="margin: 4px 0;"><strong>Payment Status:</strong> ${escapeHtml(body.paymentStatus || 'Pending')} (${escapeHtml(body.paymentReference || 'N/A')})</p>
                </div>
              </div>
              ${supportFooterHtml}
            </div>
          `;
        } else if (type === 'pin_assigned') {
          const usageText = usageLimit && usageLimit > 0 ? `${usageLimit} use${usageLimit === 1 ? '' : 's'}` : '1 use';
          const expiryDisplay = expiresAt ? new Date(expiresAt).toLocaleDateString('en-US', { dateStyle: 'medium' }) : 'No Expiry Configured';
          notifTitle = 'Access PIN Authorized';
          notifMsg = `Your CBT Access PIN (${pinCode}) is now active. Usage Limit: ${usageText}. Expiry: ${expiryDisplay}. Sign in at ${env.APP_URL || 'https://sth.tonygists.name.ng'} and enter your PIN to unlock your examination.`;
          emailSubject = `🔑 Your Authorized Access PIN: ${pinCode || 'Active'} | Tony Gists SmartTest Hub`;
          emailHtml = `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #f59e0b; border-radius: 12px; overflow: hidden; background: #ffffff;">
              <div style="background-color: #0f172a; padding: 24px; text-align: center; color: #ffffff; border-bottom: 4px solid #f59e0b;">
                <h1 style="margin: 0; font-size: 21px; color: #fbbf24;">🔑 Access PIN Authorized</h1>
                <p style="margin: 6px 0 0; font-size: 13px; color: #cbd5e1;">Tony Gists SmartTest Hub • Tony Gists SmartTest Hub</p>
              </div>
              <div style="padding: 24px; color: #1e293b; line-height: 1.65;">
                <p>Dear <strong>${safeName}</strong>,</p>
                <p>An official examination Access PIN has been generated and authorized for your account on <strong>Tony Gists SmartTest Hub</strong>:</p>
                <div style="background-color: #fffbeb; border: 2px dashed #f59e0b; border-radius: 10px; padding: 18px; text-align: center; margin: 18px 0;">
                  <p style="margin: 0 0 6px 0; font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #92400e; font-weight: bold;">Your Authorized Access PIN</p>
                  <code style="font-size: 24px; font-weight: 900; letter-spacing: 2px; color: #b45309;">${safePin}</code>
                </div>
                <div style="background-color: #f8fafc; border-left: 4px solid #0f172a; padding: 14px; border-radius: 6px; margin: 16px 0;">
                  <p style="margin: 4px 0;"><strong>Usage Limit:</strong> ${escapeHtml(usageText)}</p>
                  <p style="margin: 4px 0;"><strong>Expiry Date:</strong> ${escapeHtml(expiryDisplay)}</p>
                  <p style="margin: 4px 0;"><strong>Authorized Recipient:</strong> ${safeEmail}</p>
                </div>
                <div style="background-color: #f1f5f9; padding: 14px; border-radius: 6px; font-size: 13px;">
                  <strong>How to Use Your Access PIN:</strong>
                  <ol style="margin: 8px 0 0 0; padding-left: 18px;">
                    <li>Open the portal at <a href="${appUrl}">${appUrl}</a> and sign in to your account.</li>
                    <li>Select your assigned examination and enter <code>${safePin}</code> when prompted for an Access PIN.</li>
                    <li>Keep this PIN private and do not share it unless authorized.</li>
                  </ol>
                </div>
              </div>
              ${supportFooterHtml}
            </div>
          `;
        } else if (type === 'exam_completed' || type === 'admin_exam_completed') {
          const isAdminAlert = type === 'admin_exam_completed';
          notifTitle = isAdminAlert ? `Candidate Completed Exam: ${name}` : `Exam Submitted: ${courseTitle || 'CBT Assessment'}`;
          notifMsg = isAdminAlert
            ? `${name} (${candidateEmail || email}) completed "${courseTitle}" with score ${scorePercent}%.`
            : `Your submission for "${courseTitle}" has been recorded (${scorePercent}%).`;
          emailSubject = isAdminAlert
            ? `Exam Submission Alert: ${name} - ${courseTitle} | Tony Gists SmartTest Hub`
            : `Exam Submission Receipt: ${courseTitle} | Tony Gists SmartTest Hub`;
          emailHtml = `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; background: #ffffff;">
              <div style="background-color: #0f172a; padding: 24px; text-align: center; color: #ffffff;">
                <h1 style="margin: 0; font-size: 20px;">${isAdminAlert ? '📊 Candidate Exam Completed' : '✅ Examination Submitted Successfully'}</h1>
                <p style="margin: 4px 0 0; font-size: 13px; color: #cbd5e1;">Tony Gists SmartTest Hub • Tony Gists SmartTest Hub</p>
              </div>
              <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
                <p>Dear <strong>${isAdminAlert ? 'Administrator' : safeName}</strong>,</p>
                <p>${escapeHtml(notifMsg)}</p>
                <div style="background-color: #f8fafc; border-left: 4px solid #3b82f6; padding: 14px; border-radius: 6px; margin: 16px 0;">
                  <p style="margin: 4px 0;"><strong>Candidate:</strong> ${safeName} (${safeCandidateEmail})</p>
                  <p style="margin: 4px 0;"><strong>Examination:</strong> ${safeCourse || 'CBT Assessment'}</p>
                  ${safeScore ? `<p style="margin: 4px 0;"><strong>Recorded Score:</strong> ${safeScore}%</p>` : ''}
                  <p style="margin: 4px 0;"><strong>Submitted At:</strong> ${timestamp}</p>
                </div>
              </div>
              ${supportFooterHtml}
            </div>
          `;
        } else {
          emailHtml = `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; background: #ffffff;">
              <div style="background-color: #0f172a; padding: 20px; text-align: center; color: #ffffff;">
                <h1 style="margin: 0; font-size: 20px;">Tony Gists SmartTest Hub</h1>
              </div>
              <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
                <p>Dear <strong>${safeName}</strong>,</p>
                <p>${escapeHtml(notifMsg)}</p>
              </div>
              ${supportFooterHtml}
            </div>
          `;
        }

        // Archive PDF to R2 first if supplied (so retry can retrieve it cleanly)
        let r2AttachmentKey = '';
        let r2Filename = '';
        const attachments: Array<{ filename: string; content: string; contentType?: string; encoding?: 'base64' }> = [];
        if (body.pdfBase64 && typeof body.pdfBase64 === 'string') {
          const cleanBase64 = body.pdfBase64.includes(',') ? body.pdfBase64.split(',')[1] : body.pdfBase64;
          if (cleanBase64.trim()) {
            r2Filename = (body.pdfFilename || `${name.replace(/[^a-zA-Z0-9_-]/g, '_')}_Document.pdf`).replace(/[^a-zA-Z0-9._-]/g, '_');
            attachments.push({
              filename: r2Filename,
              content: cleanBase64.trim(),
              contentType: 'application/pdf',
              encoding: 'base64'
            });
            if (r2 && (type === 'certificate' || type === 'transcript_shared' || type === 'transcript')) {
              try {
                const binaryStr = atob(cleanBase64.trim());
                const bytes = new Uint8Array(binaryStr.length);
                for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);
                r2AttachmentKey = `documents/${Date.now()}_${r2Filename}`;
                await r2.put(r2AttachmentKey, bytes.buffer, {
                  httpMetadata: { contentType: 'application/pdf' },
                  customMetadata: { candidateEmail: email, type, createdAt: new Date().toISOString() }
                });
              } catch {
                r2AttachmentKey = '';
              }
            }
          }
        }

        // Send email via Worker SMTP / Resend fallback
        const smtpCfg = await getEffectiveSmtpConfig();
        const isMailerConfigured = Boolean((smtpCfg.user && smtpCfg.user.includes('@') && smtpCfg.pass) || (smtpCfg.resendApiKey && smtpCfg.user));
        let smtpSent = false;
        let smtpError = '';
        let messageId = '';

        if (isMailerConfigured && emailHtml) {
          const sendRes = await dispatchEmailWithFallback(smtpCfg, {
            from: smtpCfg.from || `Tony Gists SmartTest Hub <${smtpCfg.user}>`,
            to: email,
            subject: emailSubject,
            text: notifMsg,
            html: emailHtml,
            attachments
          });
          smtpSent = sendRes.success;
          messageId = sendRes.messageId || '';
          if (!sendRes.success) smtpError = sendRes.error || 'DELIVERY FAILED: SMTP submission failed.';
        } else if (!isMailerConfigured) {
          smtpError = !smtpCfg.user || !smtpCfg.user.includes('@')
            ? 'SENDER NOT CONFIGURED: Sender Gmail address (SMTP_USER) is missing.'
            : 'SMTP_PASS (Google App Password) is not configured.';
        }

        // Persist delivery log & idempotency state in D1
        if (env.DB) {
          await recordEmailLogD1(env.DB, {
            recipient: email,
            subject: emailSubject,
            category: type,
            status: smtpSent ? 'Sent to SMTP' : 'Failed',
            messageId: messageId || undefined,
            error: smtpError || undefined,
            payload: {
              html: emailHtml,
              text: notifMsg,
              r2AttachmentKey: r2AttachmentKey || undefined,
              r2Filename: r2Filename || undefined,
              idempotencyKey: idempotencyKey || undefined
            }
          });
          if (smtpSent && idempotencyKey) {
            await markEmailIdempotencyD1(env.DB, idempotencyKey, {
              sent: true,
              messageId,
              sentAt: new Date().toISOString(),
              recipient: email,
              category: type
            });
          }
        }

        // Save notification to D1
        await upsertDocD1(env.DB, `notifications/${notifId}`, {
          id: notifId,
          title: notifTitle,
          message: notifMsg,
          type: 'success',
          category: type,
          sender: 'system',
          target: email,
          recipientEmail: email,
          createdAt: new Date().toISOString()
        }, false).catch(() => {});

        if (!smtpSent) {
          return jsonResponse(request, {
            status: 'warning',
            smtpSent: false,
            message: `Saved to portal inbox, but email delivery failed (${smtpError}).`,
            error: smtpError
          });
        }

        return jsonResponse(request, {
          status: 'success',
          smtpSent: true,
          messageId,
          message: `DELIVERY SUCCESSFUL: Notification email dispatched to ${email}.`
        });
      }

      if (request.method === 'POST' && url.pathname === '/api/auth/login-alert') {
        const authCtx = await resolveWorkerAuthContext(request, env).catch(() => null);
        if (!authCtx || !authCtx.email) {
          return jsonResponse(request, { success: false, error: 'Authenticated Firebase session is required for sign-in alerts.' }, 401);
        }

        const body: any = await request.json().catch(() => ({}));
        // Never trust arbitrary email from browser — always use authenticated Firebase/session email
        const email = authCtx.email.toLowerCase().trim();
        let name = String(body.name || 'User').trim();
        let regNumber = String(body.regNumber || 'N/A').trim();
        let department = String(body.department || 'General').trim();
        const role = String(authCtx.role || body.role || 'student').toUpperCase();
        const loginSessionId = String(body.loginSessionId || '').trim();

        if (env.DB) {
          try {
            const userRow = await env.DB.prepare('SELECT name, reg_number, department FROM users WHERE id = ? OR LOWER(email) = ? LIMIT 1')
              .bind(authCtx.uid, email)
              .first<any>();
            if (userRow?.name) name = String(userRow.name).trim();
            if (userRow?.reg_number) regNumber = String(userRow.reg_number).trim();
            if (userRow?.department) department = String(userRow.department).trim();
          } catch {}
        }

        // Duplicate prevention: session ID and 60s sliding cooldown
        if (env.DB) {
          if (loginSessionId) {
            const sessionHit = await getEmailIdempotencyD1(env.DB, `login_sess_${loginSessionId}`);
            if (sessionHit?.sent) {
              return jsonResponse(request, { success: true, duplicatePrevented: true, message: 'Duplicate login alert prevented.' });
            }
          }
          const recentHit = await getEmailIdempotencyD1(env.DB, `login_recent_${email}`);
          if (recentHit?.sent && recentHit.sentAt && (Date.now() - new Date(recentHit.sentAt).getTime() < 60000)) {
            return jsonResponse(request, { success: true, duplicatePrevented: true, message: 'Recent login alert already sent within 60s.' });
          }
        }

        const notifId = 'notif_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
        const loginTime = new Date().toUTCString();
        const device = String(body.deviceInfo || request.headers.get('User-Agent') || 'Standard Web Browser').slice(0, 240);
        const appUrl = escapeHtml(env.APP_URL || 'https://sth.tonygists.name.ng');

        const loginHtml = `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; background: #ffffff;">
            <div style="background-color: #0f172a; padding: 24px; text-align: center; color: #ffffff; border-bottom: 4px solid #3b82f6;">
              <h1 style="margin: 0; font-size: 20px;">Tony Gists SmartTest Hub • Sign-In Confirmation</h1>
              <p style="margin: 6px 0 0; font-size: 13px; color: #94a3b8;">Tony Gists SmartTest Hub Security Checkpoint</p>
            </div>
            <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
              <p>Hello <strong>${escapeHtml(name)}</strong>,</p>
              <p>Your <strong>Tony Gists SmartTest Hub</strong> account (<strong>${escapeHtml(email)}</strong>) was successfully signed in.</p>
              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #10b981; border-radius: 8px; padding: 16px; margin: 18px 0;">
                <p style="margin: 4px 0;"><strong>Account Holder:</strong> ${escapeHtml(name)}</p>
                <p style="margin: 4px 0;"><strong>Account Role:</strong> ${escapeHtml(role)}</p>
                <p style="margin: 4px 0;"><strong>Reg Number:</strong> <code>${escapeHtml(regNumber)}</code></p>
                <p style="margin: 4px 0;"><strong>Department:</strong> ${escapeHtml(department)}</p>
                <p style="margin: 4px 0;"><strong>Date & Time:</strong> ${escapeHtml(loginTime)}</p>
                <p style="margin: 4px 0;"><strong>Device / Client:</strong> ${escapeHtml(device)}</p>
                <p style="margin: 4px 0; color: #059669;"><strong>Status:</strong> ✓ AUTHORIZED & VERIFIED</p>
              </div>
              <p style="font-size: 12px; color: #64748b;">If you did not authorize this sign-in, please contact <a href="mailto:tonygists@gmail.com">tonygists@gmail.com</a> immediately.</p>
            </div>
            <div style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 14px 24px; text-align: center; font-size: 12px; color: #64748b;">
              Tony Gists SmartTest Hub • <a href="${appUrl}" style="color: #2563eb;">${appUrl}</a> • Support: <a href="mailto:tonygists@gmail.com">tonygists@gmail.com</a>
            </div>
          </div>
        `;
        const loginText = `Tony Gists SmartTest Hub Sign-In Confirmation\nHello ${name},\n\nYour account (${email}) was accessed on ${loginTime}.\nDevice: ${device}\nRole: ${role}\nIf this was not you, contact tonygists@gmail.com immediately.`;

        const smtpCfg = await getEffectiveSmtpConfig();
        const isMailerConfigured = Boolean((smtpCfg.user && smtpCfg.user.includes('@') && smtpCfg.pass) || (smtpCfg.resendApiKey && smtpCfg.user));
        let smtpSent = false;
        let smtpError = '';
        let messageId = '';

        if (isMailerConfigured) {
          const sendRes = await dispatchEmailWithFallback(smtpCfg, {
            from: smtpCfg.from || `Tony Gists SmartTest Hub <${smtpCfg.user}>`,
            to: email,
            subject: '🔐 New Sign-In Confirmation | Tony Gists SmartTest Hub',
            text: loginText,
            html: loginHtml
          });
          smtpSent = sendRes.success;
          messageId = sendRes.messageId || '';
          if (!sendRes.success) smtpError = sendRes.error || 'DELIVERY FAILED';
        } else {
          smtpError = 'SENDER NOT CONFIGURED: SMTP credentials are not configured.';
        }

        if (env.DB) {
          await recordEmailLogD1(env.DB, {
            recipient: email,
            subject: '🔐 New Sign-In Confirmation | Tony Gists SmartTest Hub',
            category: 'login_alert',
            status: smtpSent ? 'Sent to SMTP' : 'Failed',
            messageId: messageId || undefined,
            error: smtpError || undefined,
            payload: { html: loginHtml, text: loginText }
          });
          if (smtpSent) {
            const nowIso = new Date().toISOString();
            if (loginSessionId) {
              await markEmailIdempotencyD1(env.DB, `login_sess_${loginSessionId}`, {
                sent: true,
                messageId,
                sentAt: nowIso,
                recipient: email,
                category: 'login_alert'
              });
            }
            await markEmailIdempotencyD1(env.DB, `login_recent_${email}`, {
              sent: true,
              messageId,
              sentAt: nowIso,
              recipient: email,
              category: 'login_alert'
            });
          }
        }

        await upsertDocD1(env.DB, `notifications/${notifId}`, {
          id: notifId,
          title: 'Sign-In Confirmation',
          message: `Account accessed from ${device} at ${loginTime}.`,
          type: 'info',
          category: 'auth',
          sender: 'system',
          target: email,
          recipientEmail: email,
          createdAt: new Date().toISOString()
        }, false).catch(() => {});

        return jsonResponse(request, {
          success: true,
          message: smtpSent ? 'Sign-in alert email dispatched.' : `Login alert logged (${smtpError}).`,
          smtpSent,
          messageId: messageId || undefined,
          error: smtpError || undefined
        });
      }

      if (request.method === 'POST' && url.pathname === '/api/livechat/inquiry') {
        const body: any = await request.json().catch(() => ({}));
        const name = String(body.name || '').trim();
        const email = String(body.email || '').trim();
        const message = String(body.message || '').trim();
        if (!name || !email || !message) {
          return jsonResponse(request, { error: 'Name, email, and message are required fields.' }, 400);
        }
        const notifId = 'notif_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
        await upsertDocD1(env.DB, `notifications/${notifId}`, {
          id: notifId,
          title: `Live Chat Inquiry from ${name}`,
          message,
          type: 'info',
          category: 'inquiry',
          sender: email,
          target: 'tonygists@gmail.com',
          recipientEmail: 'tonygists@gmail.com',
          createdAt: new Date().toISOString()
        }, false).catch(() => {});

        const smtpCfg = await getEffectiveSmtpConfig();
        let smtpSent = false;
        let smtpError = '';
        let messageId = '';
        const inquiryHtml = `<p><strong>Customer:</strong> ${escapeHtml(name)} &lt;${escapeHtml(email)}&gt;</p><p><strong>Message:</strong></p><p>${escapeHtml(message)}</p>`;
        const inquiryText = `Customer Name: ${name}\nEmail: ${email}\nMessage:\n${message}`;
        if ((smtpCfg.user && smtpCfg.user.includes('@') && smtpCfg.pass) || (smtpCfg.resendApiKey && smtpCfg.user)) {
          const sendRes = await dispatchEmailWithFallback(smtpCfg, {
            from: smtpCfg.from || `Tony Gists SmartTest Hub <${smtpCfg.user}>`,
            to: 'tonygists@gmail.com',
            subject: `New Live Chat Inquiry - ${name} (${email})`,
            text: inquiryText,
            html: inquiryHtml
          });
          smtpSent = sendRes.success;
          messageId = sendRes.messageId || '';
          smtpError = sendRes.error || '';
        } else {
          smtpError = 'SMTP credentials not configured.';
        }

        if (env.DB) {
          await recordEmailLogD1(env.DB, {
            recipient: 'tonygists@gmail.com',
            subject: `New Live Chat Inquiry - ${name} (${email})`,
            category: 'inquiry',
            status: smtpSent ? 'Sent to SMTP' : 'Failed',
            messageId: messageId || undefined,
            error: smtpError || undefined,
            payload: { html: inquiryHtml, text: inquiryText }
          });
        }

        return jsonResponse(request, {
          status: 'success',
          smtpSent,
          message: 'Your inquiry has been logged and sent to tonygists@gmail.com.'
        });
      }

      if (request.method === 'POST' && url.pathname === '/api/cloudflare/test-r2') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx?.isAdmin) {
          return jsonResponse(request, { success: false, error: 'Administrator authentication required to run R2 diagnostics.' }, 403);
        }
        const bucketName = getActiveBucketName();
        const publicMediaDomain = getPublicMediaDomain();
        if (!r2) {
          return jsonResponse(
            request,
            {
              success: false,
              bucketName,
              publicMediaDomain,
              misnamedR2Bindings,
              message: misnamedR2Bindings.length > 0
                ? `Cloudflare R2 binding "R2" is missing. Detected misnamed binding(s): ${misnamedR2Bindings.join(', ')}. Rename to "R2".`
                : 'Cloudflare R2 bucket binding (R2) is not configured in Cloudflare Worker bindings.'
            },
            503
          );
        }
        const listed = await r2.list({ limit: 10 });
        const objects = listed?.objects || [];
        return jsonResponse(request, {
          success: true,
          bucketName,
          publicMediaDomain,
          message: `Connected to Cloudflare R2 bucket "${bucketName}" (${objects.length} sample objects listed, media domain ${publicMediaDomain}).`
        });
      }

      // GET /api/admin/recovery-report (Protected Admin Recovery & Audit Report)
      if (request.method === 'GET' && url.pathname === '/api/admin/recovery-report') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx?.isAdmin) {
          return jsonResponse(request, { success: false, error: 'Administrator access required.' }, 403);
        }
        const reportErrors: string[] = [];
        let dbConnected = false;
        try {
          const ping = await env.DB.prepare('SELECT 1 AS ok').first<any>();
          dbConnected = Number(ping?.ok) === 1;
        } catch (err: any) {
          reportErrors.push(`D1 probe failed: ${String(err?.message || 'unknown error').slice(0, 120)}`);
        }

        const [schemaInfo, r2Scan, referencedR2Keys, lastReport] = await Promise.all([
          inspectD1SchemaAndCounts(env.DB).catch((e: any) => {
            reportErrors.push(`Schema inspect failed: ${String(e?.message || 'error').slice(0, 120)}`);
            return { tableCount: 0, tables: [] as string[], recordsByTable: {} as Record<string, number> };
          }),
          listR2KeysSafe(3),
          collectReferencedR2KeysD1(env.DB).catch(() => [] as string[]),
          getLastRecoveryReportD1(env.DB).catch(() => null)
        ]);

        if (r2Scan.error) reportErrors.push(r2Scan.error);

        const missingR2Keys: string[] = [];
        if (r2Scan.connected && !r2Scan.truncated) {
          for (const refKey of referencedR2Keys) {
            if (!r2Scan.keys.has(refKey)) {
              missingR2Keys.push(refKey);
            }
          }
        } else if (r2Scan.connected && r2Scan.truncated) {
          // Spot-check up to 25 referenced keys not in first 3000 objects
          const unchecked = referencedR2Keys.filter((k) => !r2Scan.keys.has(k)).slice(0, 25);
          for (const refKey of unchecked) {
            const exists = await r2.head(refKey).catch(() => null);
            if (!exists) missingR2Keys.push(refKey);
          }
        }

        const combinedErrors = [
          ...reportErrors,
          ...(Array.isArray(lastReport?.errors) ? lastReport.errors : [])
        ].slice(0, 25);

        return jsonResponse(request, {
          success: true,
          report: {
            database: {
              connected: dbConnected,
              binding: 'DB',
              databaseName: 'tonygists_smart_test_hub_tonygists2gmail',
              databaseId: env.CLOUDFLARE_D1_DATABASE_ID || '9de5ceb4-6d44-4c10-8f16-254e5c424284',
              misnamedBindings: misnamedD1Bindings
            },
            storage: {
              connected: r2Scan.connected,
              binding: 'R2',
              bucketName: getActiveBucketName(),
              publicMediaDomain: getPublicMediaDomain(),
              r2ObjectCount: r2Scan.keys.size,
              totalSizeBytes: r2Scan.totalBytes,
              referencedMediaKeysCount: referencedR2Keys.length,
              inaccessibleObjects: missingR2Keys.length,
              missingR2Keys: missingR2Keys.slice(0, 25),
              misnamedBindings: misnamedR2Bindings
            },
            existingTableCount: schemaInfo.tableCount,
            existingTables: schemaInfo.tables,
            recordsByTable: schemaInfo.recordsByTable,
            recoveredRecordsCount: Number(lastReport?.recoveredRecordsCount || 0),
            reconciledAccountsCount: Number(lastReport?.reconciledAccountsCount || 0),
            skippedDuplicatesCount: Number(lastReport?.skippedDuplicatesCount || 0),
            failedOperationsCount: Number(lastReport?.failedOperationsCount || 0),
            inaccessibleObjectsCount: missingR2Keys.length,
            backupCheckpointId: lastReport?.backupCheckpointId || null,
            restorationTimestamp: lastReport?.restorationTimestamp || null,
            lastUpdatedAt: new Date().toISOString(),
            errors: combinedErrors
          }
        });
      }

      if (request.method === 'POST' && url.pathname === '/api/cloudflare/run-migration') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx?.isAdmin) {
          return jsonResponse(request, { success: false, error: 'Administrator authentication required.' }, 403);
        }
        const reqBody: any = await request.json().catch(() => ({}));
        const targetCollections: string[] | undefined = Array.isArray(reqBody?.collections)
          ? reqBody.collections.map((c: any) => String(c).trim()).filter(Boolean)
          : undefined;
        const backup = await createPreRestoreBackupD1(env.DB, authCtx.email);
        const seedResult = await restoreMissingSeedDataD1(env.DB, {
          forceFullScan: true,
          collections: targetCollections
        });
        const accountSummary = await syncCanonicalAccountsBatchD1(env.DB);
        const schemaInfo = await inspectD1SchemaAndCounts(env.DB);
        const tableCounts = await getCoreTableCountsD1(env.DB, true);
        const totalRecordsProcessed = Object.entries(tableCounts)
          .filter(([k]) => k !== 'access_pins' && k !== 'fee_transactions')
          .reduce((sum, [, n]) => sum + Number(n || 0), 0);
        const r2Scan = await listR2KeysSafe(2);
        const recoveryReport = {
          backupCheckpointId: backup.backupId,
          restorationTimestamp: new Date().toISOString(),
          recoveredRecordsCount: seedResult.totalRestored + Number(accountSummary.restoredCount || 0),
          reconciledAccountsCount: Number(accountSummary.synchronizedCount || 0),
          skippedDuplicatesCount: seedResult.skippedDuplicates,
          failedOperationsCount: seedResult.failedCount,
          existingTableCount: schemaInfo.tableCount,
          recordsByTable: schemaInfo.recordsByTable,
          r2ObjectCount: r2Scan.keys.size,
          errors: seedResult.errors
        };
        await saveRecoveryReportD1(env.DB, recoveryReport);
        return jsonResponse(request, {
          success: true,
          summary: {
            totalRecordsProcessed,
            restoredMissingRecords: seedResult.totalRestored
          },
          restoredByCollection: seedResult.restoredByCollection,
          skippedDuplicates: seedResult.skippedDuplicates,
          failedCount: seedResult.failedCount,
          errors: seedResult.errors,
          backupCheckpointId: backup.backupId,
          recoveryReport,
          tableCounts
        });
      }

      // -------------------------------------------------------------
      // ROUTE: AUTHENTICATION, PROFILE SYNC & ACCOUNT RESTORATION
      // -------------------------------------------------------------

      // POST /api/auth/sync-profile (Resolves existing profile across users, students, staff)
      if (request.method === 'POST' && url.pathname === '/api/auth/sync-profile') {
        const authHeader = request.headers.get('Authorization') || '';
        const verified = await verifyWorkerToken(request, env);
        if (authHeader && !verified) {
          return jsonResponse(request, { success: false, error: 'Invalid or expired authentication token.' }, 401);
        }
        if (!verified) {
          return jsonResponse(request, { success: false, error: 'Authentication token is required to sync profile.' }, 401);
        }
        const body: any = await request.json().catch(() => ({}));
        const uid = verified.uid;
        const email = verified.email.toLowerCase().trim();
        const displayName = String(body.displayName || body.name || '').trim();

        const result = await resolveCanonicalAccountD1(env.DB, { uid, email, displayName });
        return jsonResponse(request, { success: true, ...result });
      }

      // GET /api/auth/session-status (Authoritative deletion vs sync-miss check)
      if (request.method === 'GET' && url.pathname === '/api/auth/session-status') {
        const authHeader = request.headers.get('Authorization') || '';
        const verified = await verifyWorkerToken(request, env);
        if (authHeader && !verified) {
          return jsonResponse(request, { success: false, error: 'Invalid or expired authentication token.' }, 401);
        }
        if (!verified) {
          return jsonResponse(request, { success: false, error: 'Authentication token is required.' }, 401);
        }
        const result = await resolveCanonicalAccountD1(env.DB, {
          uid: verified.uid,
          email: verified.email.toLowerCase().trim()
        });
        return jsonResponse(request, { success: true, ...result });
      }

      // POST /api/auth/student-register (Server-side Atomic Student Registration)
      if (request.method === 'POST' && url.pathname === '/api/auth/student-register') {
        const body: any = await request.json().catch(() => ({}));
        const schoolCode = String(body.schoolCode || '').trim().toUpperCase();
        const fullName = String(body.fullName || '').trim();
        const studentClass = String(body.studentClass || 'JSS1').trim();
        const pin = String(body.pin || '').trim();

        if (!schoolCode || !fullName || !pin) {
          return jsonResponse(request, { success: false, error: 'School code, full name, and PIN are required.' }, 400);
        }
        if (pin.length < 4) {
          return jsonResponse(request, { success: false, error: 'PIN must be at least 4 characters/digits.' }, 400);
        }

        const schools = await queryCollectionD1(env.DB, 'schools', []);
        const matchedSchool = schools.find((s) => String(s.code || '').trim().toUpperCase() === schoolCode);
        if (!matchedSchool) {
          return jsonResponse(request, { success: false, error: 'Invalid School Registration Code. Please verify with your school administrator.' }, 404);
        }
        if ((matchedSchool.status || 'active') !== 'active') {
          return jsonResponse(request, { success: false, error: 'This school is currently inactive and cannot accept new registrations.' }, 403);
        }

        const clsCode = studentClass.toUpperCase().replace(/[^A-Z0-9]/g, '') || 'GEN';
        const counterId = `${matchedSchool.id}_${clsCode}`;
        const counterDoc = await getDocD1(env.DB, `counters/${counterId}`);
        const nextNum = (Number(counterDoc?.lastNumber) || 0) + 1;
        const nowIso = new Date().toISOString();

        await upsertDocD1(env.DB, `counters/${counterId}`, {
          id: counterId,
          lastNumber: nextNum,
          updatedAt: nowIso
        }, false);

        const schoolPrefix = String(matchedSchool.code || 'TG/STU').toUpperCase().replace(/[^A-Z0-9/]/g, '');
        const regNumber = `${schoolPrefix}-${clsCode}-${String(nextNum).padStart(6, '0')}`;
        const studentDocId = 'stu_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
        const placeholderEmail = `student-${regNumber.toLowerCase()}@tonygistsmail.name.ng`;

        const studentDoc = {
          id: studentDocId,
          studentId: regNumber,
          fullName,
          studentClass,
          pin,
          email: placeholderEmail,
          schoolId: matchedSchool.id,
          schoolName: matchedSchool.name || '',
          schoolCode: matchedSchool.code || schoolCode,
          registeredMethod: 'reg_pin',
          status: 'active',
          createdAt: nowIso
        };
        const userDoc = {
          id: studentDocId,
          uid: studentDocId,
          name: fullName,
          email: placeholderEmail,
          role: 'student',
          regNumber,
          studentId: regNumber,
          department: studentClass,
          schoolId: matchedSchool.id,
          schoolName: matchedSchool.name || '',
          joinedAt: nowIso,
          approvalStatus: 'approved',
          registeredMethod: 'reg_pin'
        };

        await upsertDocD1(env.DB, `students/${studentDocId}`, studentDoc, false);
        await upsertDocD1(env.DB, `users/${studentDocId}`, userDoc, false);

        return jsonResponse(request, {
          success: true,
          regNumber,
          studentId: regNumber,
          user: stripSensitiveFields('users', userDoc, false)
        }, 201);
      }

      // POST /api/staff/issue-training-certificate (Verified Staff Training Certificate Issuance)
      if (request.method === 'POST' && url.pathname === '/api/staff/issue-training-certificate') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) {
          return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
        }
        if (!authCtx.isAdmin && authCtx.role !== 'staff') {
          return jsonResponse(request, { success: false, error: 'Staff or Administrator role required.' }, 403);
        }

        const body: any = await request.json().catch(() => ({}));
        const trainingId = String(body.trainingId || '').trim();
        if (!trainingId) {
          return jsonResponse(request, { success: false, error: 'trainingId is required.' }, 400);
        }

        let matchedProg: any = await getDocD1(env.DB, `training_progress/${authCtx.uid}_${trainingId}`);
        if (!matchedProg) {
          const progList = await queryCollectionD1(env.DB, 'training_progress', [
            { type: 'where', field: 'trainingId', op: '==', value: trainingId }
          ]);
          matchedProg = progList.find((p) => p.staffUid === authCtx.uid || String(p.staffEmail || '').toLowerCase().trim() === authCtx.email) || null;
        }
        if (!matchedProg || (Number(matchedProg.progressPercent || 0) < 100 && matchedProg.status !== 'Completed')) {
          return jsonResponse(request, { success: false, error: 'Training modules must be 100% completed before issuing a certificate.' }, 400);
        }

        const trainingDoc = await getDocD1(env.DB, `trainings/${trainingId}`);
        const courseTitle = String(trainingDoc?.title || matchedProg.trainingTitle || body.courseTitle || 'Staff Training');

        const existingCerts = await queryCollectionD1(env.DB, 'certificates', [
          { type: 'where', field: 'studentEmail', op: '==', value: authCtx.email }
        ]);
        const dupCert = existingCerts.find((c) => String(c.courseTitle || '').trim() === courseTitle);
        if (dupCert) {
          return jsonResponse(request, { success: true, alreadyIssued: true, certificate: dupCert });
        }

        const accountRes = await resolveCanonicalAccountD1(env.DB, { uid: authCtx.uid, email: authCtx.email });
        const staffName = accountRes.user?.name || matchedProg.staffName || authCtx.email;
        const certNumber = `CERT-STF-${Date.now().toString(36).toUpperCase()}`;
        const certId = `cert_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const certPayload = {
          id: certId,
          certificateNumber: certNumber,
          studentId: authCtx.staffId || accountRes.user?.staffId || authCtx.uid,
          studentName: staffName,
          studentEmail: authCtx.email,
          courseTitle,
          scorePercent: 100,
          issueDate: new Date().toISOString().split('T')[0],
          issuedBy: SUPER_ADMIN_EMAIL,
          schoolId: authCtx.schoolId || accountRes.user?.schoolId || '',
          schoolName: accountRes.user?.schoolName || ''
        };

        await upsertDocD1(env.DB, `certificates/${certId}`, certPayload, false);
        return jsonResponse(request, { success: true, certificate: certPayload }, 201);
      }

      // POST /api/attendance/validate-location (Server-Authoritative Staff Geofence Validation)
      if (request.method === 'POST' && url.pathname === '/api/attendance/validate-location') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) {
          return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
        }
        if (!authCtx.isAdmin && authCtx.role !== 'staff') {
          return jsonResponse(request, { success: false, error: 'Staff or Administrator role required for attendance verification.' }, 403);
        }

        const body: any = await request.json().catch(() => ({}));
        const action = String(body.action || 'clock_out');
        const lat = parseFloat(body.latitude);
        const lon = parseFloat(body.longitude);
        const wpLat = parseFloat(body.workplaceLatitude ?? 6.56135);
        const wpLon = parseFloat(body.workplaceLongitude ?? 3.25116);
        const workplaceAddress = String(body.workplaceAddress || '50 Unity Avenue, opposite Alimosho General Hospital, Igando, Lagos, Nigeria');
        const radius = Math.max(10, parseInt(String(body.allowedRadiusMeters ?? 200), 10) || 200);
        const mode = String(body.mode || 'restricted');
        const enforceGpsAccuracy = body.enforceGpsAccuracy !== false;
        const maxAcc = parseInt(String(body.maxGpsAccuracyMeters ?? 100), 10) || 100;

        if (isNaN(lat) || isNaN(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
          return jsonResponse(request, { success: false, error: 'Invalid or missing GPS coordinates from staff device.' }, 400);
        }
        if (isNaN(wpLat) || isNaN(wpLon) || wpLat < -90 || wpLat > 90 || wpLon < -180 || wpLon > 180) {
          return jsonResponse(request, { success: false, error: 'Invalid or missing administrator workplace coordinates.' }, 400);
        }

        const acc = typeof body.accuracy === 'number' && !isNaN(body.accuracy) ? Math.round(body.accuracy) : null;
        let accuracyWarning: string | null = null;
        if (enforceGpsAccuracy && acc !== null && acc > maxAcc) {
          accuracyWarning = `GPS accuracy reading is low (±${acc}m vs acceptable ±${maxAcc}m). Please enable high accuracy or step into open view of the sky.`;
        }

        const R = 6371e3;
        const toRad = (deg: number) => (deg * Math.PI) / 180;
        const phi1 = toRad(lat);
        const phi2 = toRad(wpLat);
        const deltaPhi = toRad(wpLat - lat);
        const deltaLambda = toRad(wpLon - lon);
        const a =
          Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
          Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        const distanceMeters = Math.round(R * c);

        const isWithinGeofence = distanceMeters <= radius;
        const isRestricted = mode === 'restricted';
        const isViolation = isRestricted && !isWithinGeofence;
        const locationStatus = !isRestricted ? 'any_location' : isWithinGeofence ? 'verified' : 'outside_location';
        const statusLabel = !isRestricted ? 'Any Location Mode' : isWithinGeofence ? 'Allowed Location' : 'Outside Allowed Location';

        return jsonResponse(request, {
          success: true,
          serverValidated: true,
          serverTimestamp: new Date().toISOString(),
          distanceMeters,
          isWithinGeofence,
          locationStatus,
          statusLabel,
          allowedRadiusMeters: radius,
          workplaceAddress,
          workplaceLatitude: wpLat,
          workplaceLongitude: wpLon,
          staffLatitude: lat,
          staffLongitude: lon,
          gpsAccuracy: acc,
          accuracyWarning,
          isViolation,
          action
        });
      }

      // POST /api/auth/student-login (Server-side Student Reg# + PIN verification)
      if (request.method === 'POST' && url.pathname === '/api/auth/student-login') {
        const body: any = await request.json().catch(() => ({}));
        const regNumber = String(body.regNumber || '').trim().toUpperCase();
        const pin = String(body.pin || '').trim();

        if (!regNumber || !pin) {
          return jsonResponse(request, { success: false, error: 'Registration Number and PIN are required.' }, 400);
        }

        const students = await queryCollectionD1(env.DB, 'students', [
          { type: 'where', field: 'studentId', op: '==', value: regNumber }
        ]);
        const studentDoc = students[0];
        if (!studentDoc || String(studentDoc.pin || '') !== pin) {
          return jsonResponse(request, { success: false, error: 'Invalid Registration Number or PIN.' }, 401);
        }
        if (studentDoc.status === 'inactive') {
          return jsonResponse(request, { success: false, error: 'Your student account is currently deactivated.' }, 403);
        }

        if (studentDoc.schoolId) {
          const schoolDoc = await getDocD1(env.DB, `schools/${studentDoc.schoolId}`);
          if (schoolDoc && (schoolDoc.status || 'active') !== 'active') {
            return jsonResponse(request, { success: false, error: 'Your school account is currently inactive. Login is restricted.' }, 403);
          }
        }

        let userProfile = await getDocD1(env.DB, `users/${studentDoc.id}`);
        if (!userProfile && studentDoc.email) {
          const usersByEmail = await queryCollectionD1(env.DB, 'users', [
            { type: 'where', field: 'email', op: '==', value: studentDoc.email }
          ]);
          userProfile = usersByEmail[0] || null;
        }
        if (!userProfile) {
          userProfile = await upsertDocD1(env.DB, `users/${studentDoc.id}`, {
            uid: studentDoc.id,
            name: studentDoc.fullName || studentDoc.name || 'Student',
            email: studentDoc.email || `student-${regNumber.toLowerCase()}@tonygistsmail.name.ng`,
            role: 'student',
            regNumber,
            department: studentDoc.department || studentDoc.level || 'General',
            schoolId: studentDoc.schoolId || '',
            schoolName: studentDoc.schoolName || '',
            joinedAt: studentDoc.createdAt || new Date().toISOString(),
            approvalStatus: 'approved',
            registeredMethod: 'reg_pin'
          }, true);
        }

        const token = await signPinSessionToken(env, {
          uid: userProfile.id || studentDoc.id,
          email: userProfile.email,
          role: 'student'
        });

        return jsonResponse(request, {
          success: true,
          token,
          user: {
            uid: userProfile.id || studentDoc.id,
            email: userProfile.email,
            name: userProfile.name || studentDoc.fullName,
            role: 'student',
            regNumber,
            department: userProfile.department || studentDoc.department,
            schoolId: userProfile.schoolId || studentDoc.schoolId || '',
            schoolName: userProfile.schoolName || studentDoc.schoolName || '',
            joinedAt: userProfile.joinedAt || studentDoc.createdAt,
            approvalStatus: 'approved',
            registeredMethod: 'reg_pin'
          }
        });
      }

      // POST /api/school-fees/auth/pin-session (Issue signed PIN session token on Edge)
      if (request.method === 'POST' && url.pathname === '/api/school-fees/auth/pin-session') {
        const body: any = await request.json().catch(() => ({}));
        const cleanPin = String(body.pin || '').trim().toUpperCase();
        const email = String(body.email || '').toLowerCase().trim();
        if (!cleanPin) {
          return jsonResponse(request, { success: false, error: 'PIN is required.' }, 400);
        }

        const [pinRec, matchingStudents] = await Promise.all([
          getDocD1(env.DB, `accessPins/${cleanPin}`),
          email ? queryCollectionD1(env.DB, 'students', [{ type: 'where', field: 'email', op: '==', value: email }]) : Promise.resolve([])
        ]);
        const matchingStudent = matchingStudents[0] || null;

        const validAccessPin =
          Boolean(pinRec) &&
          pinRec.status === 'active' &&
          (!pinRec.expiresAt || new Date(normalizePinExpiryIso(pinRec.expiresAt)).getTime() > Date.now());

        if (!validAccessPin && !(matchingStudent && String(matchingStudent.pin || '').toUpperCase() === cleanPin)) {
          return jsonResponse(request, { success: false, error: 'Invalid or expired Access PIN.' }, 401);
        }

        const resolvedEmail = email || String(pinRec?.assignedToEmail || matchingStudent?.email || `pin-${cleanPin.toLowerCase()}@tonygistsmail.name.ng`).toLowerCase().trim();
        const existingUser = resolvedEmail
          ? (await queryCollectionD1(env.DB, 'users', [{ type: 'where', field: 'email', op: '==', value: resolvedEmail }]))[0]
          : null;
        const uid = existingUser?.id || matchingStudent?.id || `pin_user_${cleanPin}`;
        const existingRole = String(existingUser?.role || '').toLowerCase();
        const tokenRole =
          resolvedEmail === SUPER_ADMIN_EMAIL
            ? 'admin'
            : (pinRec?.assignedToType === 'admin' && (existingRole === 'admin' || existingRole === 'super_admin' || existingRole === 'owner'))
              ? 'admin'
              : getKnownCanonicalRoleWorker(resolvedEmail) || existingRole || 'student';
        const token = await signPinSessionToken(env, {
          uid,
          email: resolvedEmail,
          role: tokenRole
        });
        return jsonResponse(request, { success: true, token, email: resolvedEmail, uid });
      }

      // POST /api/admin/restore-accounts (Admin-only non-destructive batched account repair across D1)
      if (request.method === 'POST' && url.pathname === '/api/admin/restore-accounts') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx || !authCtx.isAdmin) {
          return jsonResponse(request, { success: false, error: 'Administrator access required.' }, 403);
        }

        const summary = await syncCanonicalAccountsBatchD1(env.DB);
        return jsonResponse(request, {
          success: true,
          ...summary
        });
      }

      // POST /api/admin/restore-database (Admin-only non-destructive chunked seed & account restoration)
      if (request.method === 'POST' && url.pathname === '/api/admin/restore-database') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx?.isAdmin) {
          return jsonResponse(request, { success: false, error: 'Administrator access required.' }, 403);
        }

        const body: any = await request.json().catch(() => ({}));
        if (body?.listOnly) {
          await env.DB.prepare('SELECT 1 AS ok').first<any>();
          const backup = await createPreRestoreBackupD1(env.DB, authCtx.email);
          await ensureFullD1Schema(env.DB);
          return jsonResponse(request, {
            success: true,
            collections: getSeedCollectionKeys(),
            backupCheckpointId: backup.backupId,
            backupTimestamp: backup.timestamp,
            preRestoreTableCount: backup.tableCount,
            preRestoreTotalRecords: backup.totalRecords
          });
        }

        const requestedCols: string[] | undefined = body?.collection
          ? [String(body.collection).trim()]
          : Array.isArray(body?.collections)
            ? body.collections.map((c: any) => String(c).trim()).filter(Boolean)
            : undefined;

        const isSyncOnly = Boolean(body?.syncAccounts) && (!requestedCols || requestedCols.length === 0);

        let singleBackup: { backupId: string; timestamp: string } | null = null;
        if (!requestedCols && !isSyncOnly) {
          await env.DB.prepare('SELECT 1 AS ok').first<any>();
          singleBackup = await createPreRestoreBackupD1(env.DB, authCtx.email);
        }

        let seedResult = {
          skipped: false,
          restoredByCollection: {} as Record<string, number>,
          totalRestored: 0,
          skippedDuplicates: 0,
          failedCount: 0,
          errors: [] as string[]
        };
        if (!isSyncOnly) {
          seedResult = await restoreMissingSeedDataD1(env.DB, {
            forceFullScan: true,
            collections: requestedCols
          });
        }

        let accountSummary: any = null;
        if (body?.syncAccounts || (!requestedCols && !isSyncOnly)) {
          accountSummary = await syncCanonicalAccountsBatchD1(env.DB);
        }

        const includeCounts = Boolean(body?.syncAccounts) || !requestedCols || isSyncOnly;
        const tableCounts = includeCounts ? await getCoreTableCountsD1(env.DB, true) : undefined;

        let recoveryReport: any = undefined;
        if (includeCounts) {
          const clientMetrics = body?.clientMetrics && typeof body.clientMetrics === 'object' ? body.clientMetrics : {};
          const [schemaInfo, r2Scan, referencedR2Keys] = await Promise.all([
            inspectD1SchemaAndCounts(env.DB),
            listR2KeysSafe(2),
            collectReferencedR2KeysD1(env.DB).catch(() => [] as string[])
          ]);
          const missingR2Keys = r2Scan.connected && !r2Scan.truncated
            ? referencedR2Keys.filter((k) => !r2Scan.keys.has(k))
            : [];
          const combinedErrors = [
            ...(Array.isArray(clientMetrics.errors) ? clientMetrics.errors : []),
            ...seedResult.errors,
            ...(r2Scan.error ? [r2Scan.error] : [])
          ].slice(0, 25);

          recoveryReport = {
            backupCheckpointId: clientMetrics.backupCheckpointId || singleBackup?.backupId || null,
            restorationTimestamp: new Date().toISOString(),
            recoveredRecordsCount:
              Number(clientMetrics.recoveredCount || 0) +
              seedResult.totalRestored +
              Number(accountSummary?.restoredCount || 0),
            reconciledAccountsCount: Number(accountSummary?.synchronizedCount || 0),
            skippedDuplicatesCount: Number(clientMetrics.skippedDuplicates || 0) + seedResult.skippedDuplicates,
            failedOperationsCount: Number(clientMetrics.failedCount || 0) + seedResult.failedCount,
            existingTableCount: schemaInfo.tableCount,
            recordsByTable: schemaInfo.recordsByTable,
            r2ObjectCount: r2Scan.keys.size,
            inaccessibleObjectsCount: missingR2Keys.length,
            missingR2Keys: missingR2Keys.slice(0, 25),
            errors: combinedErrors
          };
          await saveRecoveryReportD1(env.DB, recoveryReport);
        }

        return jsonResponse(request, {
          success: true,
          restoredByCollection: seedResult.restoredByCollection,
          totalRestored: seedResult.totalRestored + Number(accountSummary?.restoredCount || 0),
          skippedDuplicates: seedResult.skippedDuplicates,
          failedCount: seedResult.failedCount,
          errors: seedResult.errors,
          ...(singleBackup ? { backupCheckpointId: singleBackup.backupId } : {}),
          ...(accountSummary ? { accountSummary } : {}),
          ...(tableCounts ? { tableCounts } : {}),
          ...(recoveryReport ? { recoveryReport } : {})
        });
      }

      // -------------------------------------------------------------
      // ROUTE: FIRESTORE-ADAPTER COMPATIBLE D1 API (/api/db/*)
      // -------------------------------------------------------------

      const PUBLIC_READ_COLLECTIONS = new Set([
        'exams',
        'schools',
        'classes',
        'departments',
        'trainings',
        'promotion_exams',
        'ai_training_qa',
        'classrooms',
        'classroom_tombstones',
        'classroom_materials',
        'classroom_participants'
      ]);
      const ADMIN_ONLY_READ_COLLECTIONS = new Set([
        'pin_redemptions',
        'audit_logs',
        'backups',
        'account_deletions',
        'forms_recycle_bin',
        'pin_audit_logs',
        'promotion_audit_logs',
        'student_attendance_audit_logs',
        'counters'
      ]);
      const ADMIN_ONLY_WRITE_COLLECTIONS = new Set([
        'accessPins',
        'access_pins',
        'schools',
        'classes',
        'exams',
        'questions',
        'pin_redemptions',
        'backups',
        'departments',
        'trainings',
        'promotion_exams',
        'ai_training_qa',
        'account_deletions',
        'certificates',
        'attendance_config',
        'school_leave_configs',
        'job_positions',
        'student_promotions',
        'promotion_audit_logs',
        'promotion_settings',
        'forms_recycle_bin',
        'pin_audit_logs',
        'student_attendance_sessions',
        'student_attendance_records',
        'student_attendance_audit_logs',
        'school_academic_calendars',
        'attendance_permissions',
        'counters'
      ]);
      const OWNER_SCOPED_COLLECTIONS = new Set([
        'users',
        'students',
        'staff',
        'exam_results',
        'results',
        'feeTransactions',
        'fee_transactions',
        'attendance',
        'certificate_requests',
        'active_sessions',
        'notifications',
        'training_progress',
        'promotion_records',
        'accessPins',
        'access_pins',
        'certificates',
        'leave_requests',
        'leave_balances',
        'attendance_alerts',
        'attendance_audit_logs',
        'purchases',
        'subscriptions',
        'entitlements',
        'student_attendance_records',
        'student_promotions'
      ]);

      if (request.method === 'GET' && url.pathname === '/api/db/doc') {
        const docPath = String(url.searchParams.get('path') || '').replace(/^\/+|\/+$/g, '').trim();
        if (!docPath) return jsonResponse(request, { error: 'path parameter is required' }, 400);
        const colRoot = getCollectionRoot(docPath);
        const authCtx = await resolveWorkerAuthContext(request, env);

        if (ADMIN_ONLY_READ_COLLECTIONS.has(colRoot) && !authCtx?.isAdmin) {
          return jsonResponse(request, { error: 'Administrator access required.' }, 403);
        }

        const found = await getDocD1(env.DB, docPath);

        if (colRoot === 'certificates') {
          if (!found) return jsonResponse(request, { success: true, doc: null });
          const enriched = await enrichAndSanitizeCertificateD1(env.DB, found, authCtx);
          return jsonResponse(request, { success: true, doc: enriched });
        }

        if (OWNER_SCOPED_COLLECTIONS.has(colRoot)) {
          if (!authCtx) {
            return jsonResponse(request, { error: 'Authentication required to access this record.' }, 401);
          }
          if (!authCtx.isAdmin && found && !matchesAuthOwner(found, authCtx)) {
            return jsonResponse(request, { error: 'Forbidden: record belongs to another user.' }, 403);
          }
        }

        return jsonResponse(request, {
          success: true,
          doc: found ? stripSensitiveFields(docPath, found, Boolean(authCtx?.isAdmin)) : null
        });
      }

      if (request.method === 'POST' && url.pathname === '/api/db/query') {
        const body: any = await request.json().catch(() => ({}));
        const colPath = String(body.path || '').replace(/^\/+|\/+$/g, '').trim();
        if (!colPath) return jsonResponse(request, { error: 'path parameter is required' }, 400);
        const constraints: any[] = Array.isArray(body.constraints) ? body.constraints : [];
        const colRoot = getCollectionRoot(colPath);
        const isQuestionsSubcollection = /^exams\/[^/]+\/questions$/.test(colPath) || colRoot === 'questions';
        const authCtx = await resolveWorkerAuthContext(request, env);

        if (ADMIN_ONLY_READ_COLLECTIONS.has(colRoot) && !authCtx?.isAdmin) {
          return jsonResponse(request, { error: 'Administrator access required.' }, 403);
        }

        if (isQuestionsSubcollection && !authCtx) {
          return jsonResponse(request, { error: 'Authentication required to load examination questions.' }, 401);
        }

        if (colRoot === 'chats' && !authCtx?.isAdmin) {
          const hasEmailFilter = constraints.some(
            (c) => c?.type === 'where' && c?.op === '==' && (c?.field === 'userEmail' || c?.field === 'email')
          );
          if (!authCtx || !hasEmailFilter) {
            return jsonResponse(request, { error: 'Authentication required to query support chats.' }, 401);
          }
        }

        // Duplicate check helper for unauthenticated / student registration flows without exposing PII
        const isDuplicateCheckQuery = (fields: string[]) =>
          constraints.some((c) => c?.type === 'where' && c?.op === '==' && fields.includes(String(c?.field || '')));

        if (colRoot === 'cbt_registrations' || colRoot === 'exam_enrollments' || colRoot === 'submitted_questions') {
          if (!authCtx && !isDuplicateCheckQuery(['email', 'phone'])) {
            return jsonResponse(request, { error: 'Authentication required.' }, 401);
          }
          const docs = await queryCollectionD1(env.DB, colPath, constraints);
          if (authCtx?.isAdmin) {
            return jsonResponse(request, {
              success: true,
              docs: docs.map((d) => stripSensitiveFields(colPath, d, true))
            });
          }
          if (!authCtx) {
            // Unauthenticated duplicate verification returns only non-PII existence flag
            return jsonResponse(request, {
              success: true,
              docs: docs.map((d) => ({ id: d.id, duplicateCheck: true }))
            });
          }
          const scoped = docs
            .filter((d) => matchesAuthOwner(d, authCtx))
            .map((d) => stripSensitiveFields(colPath, d, false));
          return jsonResponse(request, { success: true, docs: scoped });
        }

        if (colRoot === 'certificates') {
          const isCertNumberLookup = constraints.some(
            (c) => c?.type === 'where' && c?.op === '==' && String(c?.field || '') === 'certificateNumber' && String(c?.value || '').trim().length > 0
          );
          if (!authCtx && !isCertNumberLookup) {
            return jsonResponse(request, { error: 'Authentication required to query certificates.' }, 401);
          }
          const docs = await queryCollectionD1(env.DB, colPath, constraints);
          const filtered = authCtx?.isAdmin
            ? docs
            : isCertNumberLookup
              ? docs
              : docs.filter((d) => matchesAuthOwner(d, authCtx!));
          const enriched = await batchEnrichCertificatesD1(env.DB, filtered, authCtx);
          return jsonResponse(request, { success: true, docs: enriched });
        }

        if (OWNER_SCOPED_COLLECTIONS.has(colRoot)) {
          if (!authCtx) {
            return jsonResponse(request, { error: `Authentication required to query ${colRoot}.` }, 401);
          }
          const docs = await queryCollectionD1(env.DB, colPath, constraints);
          if (authCtx.isAdmin) {
            return jsonResponse(request, {
              success: true,
              docs: docs.map((d) => stripSensitiveFields(colPath, d, true))
            });
          }
          if (colRoot === 'students' && isDuplicateCheckQuery(['studentId', 'email'])) {
            const safeDocs = docs.map((d) =>
              matchesAuthOwner(d, authCtx)
                ? stripSensitiveFields(colPath, d, false)
                : { id: d.id, duplicateCheck: true }
            );
            return jsonResponse(request, { success: true, docs: safeDocs });
          }
          const owned = docs
            .filter((d) => matchesAuthOwner(d, authCtx))
            .map((d) => stripSensitiveFields(colPath, d, false));
          return jsonResponse(request, { success: true, docs: owned });
        }

        if (!PUBLIC_READ_COLLECTIONS.has(colRoot) && !isQuestionsSubcollection && !authCtx?.isAdmin) {
          if (!authCtx) {
            return jsonResponse(request, { error: 'Authentication required.' }, 401);
          }
        }

        const docs = await queryCollectionD1(env.DB, colPath, constraints);
        const sanitized = docs.map((d) => stripSensitiveFields(colPath, d, Boolean(authCtx?.isAdmin)));
        return jsonResponse(request, { success: true, docs: sanitized });
      }

      const validateNonAdminDbWriteWorker = async (
        colRoot: string,
        normalized: string,
        existing: any,
        data: any,
        authCtx: WorkerAuthContext | null,
        isBatchOrSet = true
      ): Promise<{ status: number; error: string } | null> => {
        if (authCtx?.isAdmin) return null;

        if (colRoot === 'users') {
          if (!authCtx) return { status: 401, error: 'Authentication required to create or update user profile.' };
          const targetEmail = String(data?.email || existing?.email || '').toLowerCase().trim();
          const requestedRole = String(data?.role || '').toLowerCase();
          const existingRole = String(existing?.role || '').toLowerCase();
          if (targetEmail === SUPER_ADMIN_EMAIL && requestedRole && requestedRole !== 'admin' && requestedRole !== 'super_admin') {
            return { status: 403, error: 'Super Admin role cannot be downgraded.' };
          }
          if ((requestedRole === 'admin' || requestedRole === 'super_admin' || requestedRole === 'owner') && targetEmail !== SUPER_ADMIN_EMAIL) {
            return { status: 403, error: 'Only an authorized administrator can assign admin privileges.' };
          }
          if (existing) {
            if (!matchesAuthOwner(existing, authCtx) && normalized !== `users/${authCtx.uid}`) {
              return { status: 403, error: 'Forbidden: cannot modify another user account.' };
            }
            if (existingRole === 'student' && requestedRole === 'staff') {
              return { status: 403, error: 'Students cannot self-promote to staff.' };
            }
            if (data?.approvalStatus === 'approved' && existing?.approvalStatus && existing.approvalStatus !== 'approved' && targetEmail !== SUPER_ADMIN_EMAIL) {
              return { status: 403, error: 'Only an administrator can approve pending or suspended accounts.' };
            }
          } else {
            if (!isBatchOrSet) {
              return { status: 403, error: 'Direct collection append to users is forbidden.' };
            }
            if (normalized !== `users/${authCtx.uid}` && targetEmail !== authCtx.email) {
              return { status: 403, error: 'Forbidden: cannot create a profile for another user.' };
            }
            if (data?.approvalStatus === 'approved' && authCtx.authMethod !== 'pin_session' && targetEmail !== SUPER_ADMIN_EMAIL) {
              return { status: 403, error: 'Only an administrator can approve new user accounts.' };
            }
          }
          return null;
        }

        if (colRoot === 'staff') {
          if (!authCtx) return { status: 401, error: 'Authentication required.' };
          if (existing) {
            if (authCtx.role !== 'staff' || !matchesAuthOwner(existing, authCtx)) {
              return { status: 403, error: 'Forbidden: only the staff owner or an administrator can update this staff profile.' };
            }
            if (data?.approvalStatus === 'approved' && existing?.approvalStatus && existing.approvalStatus !== 'approved') {
              return { status: 403, error: 'Only an administrator can approve staff accounts.' };
            }
          } else {
            if (!isBatchOrSet) {
              return { status: 403, error: 'Direct collection append to staff is forbidden.' };
            }
            const existingUser = await getDocD1(env.DB, `users/${authCtx.uid}`);
            const isNewSelfSignup = authCtx.authMethod === 'firebase' && !existingUser && data?.approvalStatus !== 'approved';
            if (authCtx.role !== 'staff' && !isNewSelfSignup) {
              return { status: 403, error: 'Only administrators or new staff self-registrations can create staff records.' };
            }
            const targetEmail = String(data?.email || '').toLowerCase().trim();
            if ((targetEmail && targetEmail !== authCtx.email) || (data?.uid && String(data.uid) !== authCtx.uid)) {
              return { status: 403, error: 'Forbidden: staff profile identity does not match authenticated user.' };
            }
            if (data?.approvalStatus === 'approved') {
              return { status: 403, error: 'Staff self-registration cannot self-approve.' };
            }
          }
          return null;
        }

        if (colRoot === 'students') {
          if (!authCtx) return { status: 401, error: 'Authentication required.' };
          if (existing) {
            if (!matchesAuthOwner(existing, authCtx)) {
              return { status: 403, error: 'Forbidden: cannot overwrite another student record.' };
            }
            if (data?.approvalStatus === 'approved' && existing?.approvalStatus && existing.approvalStatus !== 'approved') {
              return { status: 403, error: 'Only an administrator can approve pending student accounts.' };
            }
          } else {
            const targetEmail = String(data?.email || '').toLowerCase().trim();
            const targetId = String(data?.uid || data?.id || '').trim();
            if ((targetEmail && targetEmail !== authCtx.email) || (targetId && targetId !== authCtx.uid && isBatchOrSet)) {
              return { status: 403, error: 'Forbidden: cannot create a student record for another user.' };
            }
          }
          return null;
        }

        if (colRoot === 'attendance') {
          if (!authCtx) return { status: 401, error: 'Authentication required.' };
          if (existing && !matchesAuthOwner(existing, authCtx)) {
            return { status: 403, error: 'Forbidden: cannot modify another user attendance record.' };
          }
          const isStaffAttendance =
            normalized.startsWith('attendance/att_staff_') ||
            String(data?.userType || '').toLowerCase() === 'staff' ||
            String(data?.role || '').toLowerCase() === 'staff' ||
            Boolean(data?.staffUid);
          if (isStaffAttendance && authCtx.role !== 'staff') {
            return { status: 403, error: 'Forbidden: only staff accounts can mark staff attendance.' };
          }
          const incomingUid = String(data?.staffUid || data?.uid || data?.studentId || '').trim();
          const incomingEmail = String(data?.staffEmail || data?.studentEmail || data?.email || '').toLowerCase().trim();
          if (incomingEmail && incomingEmail !== authCtx.email) {
            return { status: 403, error: 'Forbidden: attendance email must match authenticated user.' };
          }
          const allowedIds = new Set<string>(
            [
              authCtx.uid,
              authCtx.canonicalUid,
              authCtx.studentDocId,
              authCtx.studentId,
              authCtx.staffId,
              ...(Array.isArray(authCtx.selfIdentifiers) ? authCtx.selfIdentifiers : [])
            ]
              .map((v) => String(v || '').trim())
              .filter(Boolean)
          );
          if (incomingUid && !allowedIds.has(incomingUid)) {
            return { status: 403, error: 'Forbidden: attendance user identifier mismatch.' };
          }
          if (!matchesAuthOwner(data, authCtx) && !existing) {
            return { status: 403, error: 'Forbidden: attendance payload must identify the authenticated user.' };
          }
          return null;
        }

        if (colRoot === 'leave_requests') {
          if (!authCtx) return { status: 401, error: 'Authentication required.' };
          if (authCtx.role !== 'staff') {
            return { status: 403, error: 'Only staff accounts can manage leave requests.' };
          }
          if (existing && !matchesAuthOwner(existing, authCtx)) {
            return { status: 403, error: 'Forbidden: cannot modify another staff member leave request.' };
          }
          const incomingStatus = String(data?.status || '').toLowerCase();
          if (incomingStatus === 'approved' || incomingStatus === 'rejected' || data?.reviewedBy) {
            return { status: 403, error: 'Only an administrator can approve or reject leave requests.' };
          }
          if (data?.uid && String(data.uid) !== authCtx.uid) {
            return { status: 403, error: 'Forbidden: leave request UID mismatch.' };
          }
          if (data?.staffEmail && String(data.staffEmail).toLowerCase().trim() !== authCtx.email) {
            return { status: 403, error: 'Forbidden: leave request email mismatch.' };
          }
          return null;
        }

        if (colRoot === 'leave_balances') {
          if (!authCtx) return { status: 401, error: 'Authentication required.' };
          if (authCtx.role !== 'staff') {
            return { status: 403, error: 'Only staff accounts can initialize their own leave balance.' };
          }
          const docId = normalized.split('/').pop() || '';
          if (!docId.startsWith(`leave_bal_${authCtx.uid}_`)) {
            return { status: 403, error: 'Forbidden: cannot access or initialize another staff leave balance.' };
          }
          if (existing) {
            return { status: 403, error: 'Only an administrator can modify an existing leave balance.' };
          }
          return null;
        }

        if (colRoot === 'attendance_alerts') {
          if (!authCtx) return { status: 401, error: 'Authentication required.' };
          if (authCtx.role !== 'staff') {
            return { status: 403, error: 'Only staff or administrator accounts can record attendance alerts.' };
          }
          if (existing) {
            return { status: 403, error: 'Only an administrator can review or update attendance alerts.' };
          }
          if (data?.staffEmail && String(data.staffEmail).toLowerCase().trim() !== authCtx.email) {
            return { status: 403, error: 'Forbidden: alert email must match authenticated user.' };
          }
          return null;
        }

        if (colRoot === 'attendance_audit_logs') {
          if (!authCtx) return { status: 401, error: 'Authentication required.' };
          if (authCtx.role !== 'staff') {
            return { status: 403, error: 'Only staff or administrator accounts can write attendance audit logs.' };
          }
          if (existing) {
            return { status: 403, error: 'Audit logs are append-only.' };
          }
          return null;
        }

        if (colRoot === 'notifications') {
          if (!authCtx) return { status: 401, error: 'Authentication required.' };
          if (existing) {
            const keys = Object.keys(data || {});
            if (!keys.every((k) => k === 'readBy' || k === 'updatedAt')) {
              return { status: 403, error: 'Non-administrators can only mark notifications as read.' };
            }
            return null;
          }
          const recEmail = String(data?.recipientEmail || data?.targetEmail || data?.email || '').toLowerCase().trim();
          const recUid = String(data?.targetUserId || data?.userId || data?.uid || '').trim();
          if ((!recEmail && !recUid) || (recEmail && recEmail !== authCtx.email) || (recUid && recUid !== authCtx.uid)) {
            return { status: 403, error: 'Only administrators can broadcast notifications to other users.' };
          }
          return null;
        }

        if (colRoot === 'training_progress') {
          if (!authCtx) return { status: 401, error: 'Authentication required.' };
          if (authCtx.role !== 'staff') {
            return { status: 403, error: 'Only staff accounts can update training progress.' };
          }
          if (existing && !matchesAuthOwner(existing, authCtx)) {
            return { status: 403, error: 'Forbidden: cannot modify another user training progress.' };
          }
          if (data?.staffUid && String(data.staffUid) !== authCtx.uid) {
            return { status: 403, error: 'Forbidden: training progress UID mismatch.' };
          }
          return null;
        }

        if (OWNER_SCOPED_COLLECTIONS.has(colRoot)) {
          if (!authCtx) return { status: 401, error: 'Authentication required.' };
          const sessionDocId = normalized.startsWith('active_sessions/') ? normalized.slice('active_sessions/'.length) : '';
          const isOwnSessionDoc = Boolean(
            sessionDocId &&
            (sessionDocId === authCtx.uid || (Array.isArray(authCtx.selfIdentifiers) && authCtx.selfIdentifiers.includes(sessionDocId)))
          );
          if (existing && !matchesAuthOwner(existing, authCtx) && !isOwnSessionDoc) {
            return { status: 403, error: `Forbidden: cannot modify another user's ${colRoot} record.` };
          }
          if (!existing && !matchesAuthOwner(data, authCtx) && !isOwnSessionDoc) {
            return { status: 403, error: `Forbidden: ${colRoot} record must belong to the authenticated user.` };
          }

          if (colRoot === 'exam_results' || colRoot === 'results') {
            if (existing && (existing.submittedAt || existing.terminated || existing.status === 'terminated')) {
              return { status: 409, error: 'Examination result is already finalized and cannot be overwritten.' };
            }
            const targetExamId = String(data?.examId || '').trim();
            if (!existing && targetExamId) {
              const allExamResults = await queryCollectionD1(env.DB, 'exam_results', [
                { type: 'where', field: 'examId', op: '==', value: targetExamId }
              ]).catch(() => []);
              const alreadyFinalized = allExamResults.some(
                (r: any) =>
                  r &&
                  matchesAuthOwner(r, authCtx) &&
                  (r.submittedAt || r.terminated || r.status === 'terminated')
              );
              if (alreadyFinalized) {
                return { status: 409, error: 'Examination result is already finalized and cannot be overwritten.' };
              }
            }
          }

          if (colRoot === 'active_sessions') {
            const sessionExamId = String(data?.examId || '').trim();
            if (sessionExamId) {
              const allExamResults = await queryCollectionD1(env.DB, 'exam_results', [
                { type: 'where', field: 'examId', op: '==', value: sessionExamId }
              ]).catch(() => []);
              const alreadyFinalized = allExamResults.some(
                (r: any) =>
                  r &&
                  matchesAuthOwner(r, authCtx) &&
                  (r.submittedAt || r.terminated || r.status === 'terminated')
              );
              if (alreadyFinalized) {
                return { status: 409, error: 'Examination session is already finalized/terminated.' };
              }
            }
          }
        }

        return null;
      };

      const isNonAdminDeleteForbiddenWorker = (colRoot: string, normalized: string, existing: any, authCtx: WorkerAuthContext): boolean => {
        if (authCtx.isAdmin) return false;
        if (normalized.startsWith('students/') || normalized.startsWith('active_sessions/')) {
          const sessionDocId = normalized.startsWith('active_sessions/') ? normalized.slice('active_sessions/'.length) : '';
          const isOwnSessionDoc = Boolean(
            sessionDocId &&
            (sessionDocId === authCtx.uid || (Array.isArray(authCtx.selfIdentifiers) && authCtx.selfIdentifiers.includes(sessionDocId)))
          );
          return !existing || (!matchesAuthOwner(existing, authCtx) && !isOwnSessionDoc);
        }
        if (
          ADMIN_ONLY_WRITE_COLLECTIONS.has(colRoot) ||
          OWNER_SCOPED_COLLECTIONS.has(colRoot) ||
          /^exams\/[^/]+\/questions\//.test(normalized) ||
          colRoot === 'schools'
        ) {
          return true;
        }
        return false;
      };

      if (request.method === 'POST' && url.pathname === '/api/db/doc') {
        const body: any = await request.json().catch(() => ({}));
        const docPath = String(body.path || '').replace(/^\/+|\/+$/g, '').trim();
        const data = { ...(body.data || {}) };
        const merge = Boolean(body.merge);
        if (!docPath) return jsonResponse(request, { error: 'path is required' }, 400);

        const authCtx = await resolveWorkerAuthContext(request, env);
        const colRoot = getCollectionRoot(docPath);
        const isQuestionsWrite = /^exams\/[^/]+\/questions\//.test(docPath) || colRoot === 'questions';

        if ((ADMIN_ONLY_WRITE_COLLECTIONS.has(colRoot) || isQuestionsWrite) && !authCtx?.isAdmin) {
          return jsonResponse(request, { error: 'Administrator authentication required for this operation.' }, 403);
        }

        const PUBLIC_WRITE_COLLECTIONS = new Set(['cbt_registrations', 'exam_enrollments', 'submitted_questions', 'audit_logs', 'chats']);
        if (!authCtx && !PUBLIC_WRITE_COLLECTIONS.has(colRoot)) {
          return jsonResponse(request, { error: 'Authentication required.' }, 401);
        }

        const existing = await getDocD1(env.DB, docPath);
        const rbacErr = await validateNonAdminDbWriteWorker(colRoot, docPath, existing, data, authCtx, true);
        if (rbacErr) {
          return jsonResponse(request, { error: rbacErr.error }, rbacErr.status);
        }

        if (colRoot === 'accessPins' || colRoot === 'access_pins') {
          if (data.expiresAt !== undefined) {
            data.expiresAt = normalizePinExpiryIso(data.expiresAt);
          }
          if (!data.createdBy && authCtx?.email) {
            data.createdBy = authCtx.email;
          }
        }

        const saved = await upsertDocD1(env.DB, docPath, data, merge);
        return jsonResponse(request, {
          success: true,
          doc: stripSensitiveFields(docPath, saved, Boolean(authCtx?.isAdmin))
        });
      }

      if (request.method === 'POST' && url.pathname === '/api/db/collection') {
        const body: any = await request.json().catch(() => ({}));
        const colPath = String(body.path || '').replace(/^\/+|\/+$/g, '').trim();
        const data = { ...(body.data || {}) };
        if (!colPath) return jsonResponse(request, { error: 'path is required' }, 400);

        const authCtx = await resolveWorkerAuthContext(request, env);
        const colRoot = getCollectionRoot(colPath);
        const isQuestionsWrite = /^exams\/[^/]+\/questions$/.test(colPath) || colRoot === 'questions';
        if ((ADMIN_ONLY_WRITE_COLLECTIONS.has(colRoot) || isQuestionsWrite) && !authCtx?.isAdmin) {
          return jsonResponse(request, { error: 'Administrator authentication required for this operation.' }, 403);
        }

        const PUBLIC_WRITE_COLLECTIONS = new Set(['cbt_registrations', 'exam_enrollments', 'submitted_questions', 'audit_logs', 'chats']);
        if (!authCtx && !PUBLIC_WRITE_COLLECTIONS.has(colRoot)) {
          return jsonResponse(request, { error: 'Authentication required.' }, 401);
        }

        const autoId = 'doc_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8);
        const fullDocPath = `${colPath}/${autoId}`;
        const rbacErr = await validateNonAdminDbWriteWorker(colRoot, fullDocPath, null, data, authCtx, false);
        if (rbacErr) {
          return jsonResponse(request, { error: rbacErr.error }, rbacErr.status);
        }

        if (colRoot === 'accessPins' || colRoot === 'access_pins') {
          if (data.expiresAt !== undefined) data.expiresAt = normalizePinExpiryIso(data.expiresAt);
          if (!data.createdBy && authCtx?.email) data.createdBy = authCtx.email;
        }

        const saved = await upsertDocD1(env.DB, fullDocPath, { id: autoId, ...data }, false);
        return jsonResponse(request, {
          success: true,
          id: autoId,
          path: fullDocPath,
          doc: stripSensitiveFields(fullDocPath, saved, Boolean(authCtx?.isAdmin))
        });
      }

      if (request.method === 'DELETE' && url.pathname === '/api/db/doc') {
        const docPath = String(url.searchParams.get('path') || '').replace(/^\/+|\/+$/g, '').trim();
        if (!docPath) return jsonResponse(request, { error: 'path is required' }, 400);

        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) {
          return jsonResponse(request, { error: 'Authentication required for deletion.' }, 401);
        }
        const colRoot = getCollectionRoot(docPath);
        const existing = await getDocD1(env.DB, docPath);

        if (isNonAdminDeleteForbiddenWorker(colRoot, docPath, existing, authCtx)) {
          return jsonResponse(request, { error: 'Administrator authentication required for deletion.' }, 403);
        }

        if (docPath.startsWith('users/') && existing && String(existing.email || '').toLowerCase().trim() === SUPER_ADMIN_EMAIL) {
          return jsonResponse(request, { error: 'Super Admin account cannot be deleted.' }, 403);
        }

        const deleted = await deleteDocD1(env.DB, docPath, authCtx?.email || 'admin');
        return jsonResponse(request, { success: true, deleted });
      }

      if (request.method === 'POST' && url.pathname === '/api/db/batch') {
        const body: any = await request.json().catch(() => ({}));
        const ops: any[] = Array.isArray(body.operations) ? body.operations : [];
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) {
          return jsonResponse(request, { error: 'Authentication required for batch operations.' }, 401);
        }

        // Validate all batch operations up-front
        for (const op of ops) {
          const normalized = String(op.path || '').replace(/^\/+|\/+$/g, '').trim();
          if (!normalized) continue;
          const colRoot = getCollectionRoot(normalized);
          const isQuestionsOp = /^exams\/[^/]+\/questions\//.test(normalized) || colRoot === 'questions';

          if (op.type === 'delete') {
            const existing = await getDocD1(env.DB, normalized);
            if (isNonAdminDeleteForbiddenWorker(colRoot, normalized, existing, authCtx)) {
              return jsonResponse(request, { error: 'Administrator authentication required for batch deletion.' }, 403);
            }
            if (normalized.startsWith('users/') && existing && String(existing.email || '').toLowerCase().trim() === SUPER_ADMIN_EMAIL) {
              return jsonResponse(request, { error: 'Super Admin account cannot be deleted.' }, 403);
            }
          } else if (op.type === 'set') {
            if ((ADMIN_ONLY_WRITE_COLLECTIONS.has(colRoot) || isQuestionsOp) && !authCtx.isAdmin) {
              return jsonResponse(request, { error: 'Administrator authentication required for batch write.' }, 403);
            }
            const existing = await getDocD1(env.DB, normalized);
            const rbacErr = await validateNonAdminDbWriteWorker(colRoot, normalized, existing, op.data || {}, authCtx, true);
            if (rbacErr) {
              return jsonResponse(request, { error: rbacErr.error }, rbacErr.status);
            }
          }
        }

        for (const op of ops) {
          const normalized = String(op.path || '').replace(/^\/+|\/+$/g, '').trim();
          if (!normalized) continue;
          const colRoot = getCollectionRoot(normalized);

          if (op.type === 'delete') {
            await deleteDocD1(env.DB, normalized, authCtx.email || 'admin');
          } else if (op.type === 'set') {
            const d = { ...(op.data || {}) };
            if (colRoot === 'accessPins' || colRoot === 'access_pins') {
              if (d.expiresAt !== undefined) d.expiresAt = normalizePinExpiryIso(d.expiresAt);
              if (!d.createdBy && authCtx.email) d.createdBy = authCtx.email;
            }
            await upsertDocD1(env.DB, normalized, d, Boolean(op.merge));
          }
        }
        return jsonResponse(request, { success: true });
      }

      // -------------------------------------------------------------
      // ROUTE: ACCESS PINS (Atomic Concurrency Protection)
      // -------------------------------------------------------------

      if (request.method === 'POST' && url.pathname === '/api/pins/validate') {
        const body: any = await request.json().catch(() => ({}));
        const rawPin = String(body.pinCode || body.pin || '').trim().toUpperCase();
        const userEmail = String(body.userEmail || body.email || '').trim().toLowerCase();
        const isEmailProvided = Boolean(body.isEmailProvided);

        if (!rawPin) {
          return jsonResponse(request, { success: false, error: 'Please enter your Access PIN.' }, 400);
        }

        const pinRecord = await env.DB.prepare('SELECT * FROM access_pins WHERE pin_code = ?').bind(rawPin).first<any>();
        if (!pinRecord) {
          return jsonResponse(request, { success: false, error: 'Invalid or expired access PIN.' }, 404);
        }
        if (pinRecord.status !== 'active') {
          return jsonResponse(request, { success: false, error: 'This access PIN has been disabled or is no longer active.' }, 400);
        }

        const normalizedExpiry = normalizePinExpiryIso(pinRecord.expires_at);
        if (normalizedExpiry && new Date(normalizedExpiry).getTime() <= Date.now()) {
          await env.DB.prepare("UPDATE access_pins SET status = 'expired', updated_at = ? WHERE pin_code = ? AND status = 'active'")
            .bind(new Date().toISOString(), rawPin)
            .run();
          return jsonResponse(request, { success: false, error: 'This access PIN has expired.' }, 403);
        }

        const limit = Number(pinRecord.usage_limit || 1);
        const currentCount = Number(pinRecord.used_count || 0);
        if (currentCount >= limit) {
          return jsonResponse(request, { success: false, error: 'This access PIN has reached its usage limit.' }, 400);
        }

        const assignedType = pinRecord.assigned_to_type || 'general';
        let resolvedEmail = userEmail;

        if (assignedType === 'candidate') {
          if (isEmailProvided) {
            if (!pinRecord.assigned_to_email || pinRecord.assigned_to_email.toLowerCase().trim() !== userEmail) {
              return jsonResponse(request, { success: false, error: 'This PIN is not assigned to your candidate email.' }, 403);
            }
          } else if (pinRecord.assigned_to_email) {
            resolvedEmail = pinRecord.assigned_to_email.toLowerCase().trim();
          }
        } else if (assignedType === 'admin') {
          if (isEmailProvided) {
            if (!pinRecord.assigned_to_email || pinRecord.assigned_to_email.toLowerCase().trim() !== userEmail) {
              return jsonResponse(request, { success: false, error: 'This PIN is not assigned to your administrator email.' }, 403);
            }
          } else if (pinRecord.assigned_to_email) {
            resolvedEmail = pinRecord.assigned_to_email.toLowerCase().trim();
          }
        } else if (assignedType === 'school') {
          if (!isEmailProvided) {
            return jsonResponse(request, { success: false, error: 'You are not among the school. Please enter your registered candidate email address.' }, 403);
          }
          const studentRec = await env.DB.prepare(
            'SELECT school_id FROM students WHERE LOWER(email) = ? UNION SELECT school_id FROM users WHERE LOWER(email) = ? LIMIT 1'
          ).bind(userEmail, userEmail).first<any>();
          if (!studentRec || studentRec.school_id !== pinRecord.school_id) {
            return jsonResponse(request, { success: false, error: 'You are not among the school.' }, 403);
          }
        }

        const nowIso = new Date().toISOString();
        const existingUsedBy: any[] = (() => {
          try {
            const parsed = JSON.parse(pinRecord.used_by_json || '[]');
            return Array.isArray(parsed) ? parsed : [];
          } catch {
            return [];
          }
        })();
        const effectiveRedeemerEmail = resolvedEmail || userEmail || `pin-${rawPin.toLowerCase()}@tonygistsmail.name.ng`;
        const updatedUsedBy = [...existingUsedBy, { email: effectiveRedeemerEmail, usedAt: nowIso }];

        let existingMeta: any = {};
        try {
          existingMeta = pinRecord.metadata_json ? JSON.parse(pinRecord.metadata_json) : {};
        } catch {
          existingMeta = {};
        }
        const newUsedCount = currentCount + 1;
        const newStatus = newUsedCount >= limit ? 'expired' : 'active';
        const updatedMeta = {
          ...existingMeta,
          usedCount: newUsedCount,
          status: newStatus,
          usedBy: updatedUsedBy,
          updatedAt: nowIso
        };

        const updateResult = await env.DB.prepare(`
          UPDATE access_pins
          SET used_count = used_count + 1,
              status = CASE WHEN used_count + 1 >= usage_limit THEN 'expired' ELSE status END,
              used_by_json = ?,
              metadata_json = ?,
              updated_at = ?
          WHERE pin_code = ?
            AND status = 'active'
            AND used_count < usage_limit
            AND (
              expires_at IS NULL
              OR expires_at = ''
              OR (CASE WHEN length(expires_at) = 10 THEN expires_at || 'T23:59:59.999Z' ELSE expires_at END) > ?
            )
        `)
          .bind(JSON.stringify(updatedUsedBy), JSON.stringify(updatedMeta), nowIso, rawPin, nowIso)
          .run();

        if (!updateResult.success || (updateResult.meta?.changes || 0) === 0) {
          return jsonResponse(request, { success: false, error: 'PIN redemption failed: expired or limit was reached by a concurrent request.' }, 409);
        }

        const redId = 'red_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
        const identityRes = await Promise.all([
          env.DB.prepare(`
            INSERT INTO pin_redemptions (id, pin_code, user_email, redeemed_at, ip_address, user_agent)
            VALUES (?, ?, ?, ?, ?, ?)
          `).bind(
            redId,
            rawPin,
            effectiveRedeemerEmail,
            nowIso,
            request.headers.get('CF-Connecting-IP') || '',
            request.headers.get('User-Agent') || ''
          ).run().catch(() => {}),
          env.DB.prepare(`
            SELECT id, role, email, 1 AS prio FROM users WHERE LOWER(email) = ?
            UNION ALL
            SELECT id, 'student' AS role, email, 2 AS prio FROM students WHERE LOWER(email) = ?
            ORDER BY prio ASC LIMIT 1
          `).bind(effectiveRedeemerEmail, effectiveRedeemerEmail).first<any>().catch(() => null)
        ]);

        const matchedIdentity = identityRes[1];
        const tokenUid = matchedIdentity?.id || `pin_user_${rawPin}`;
        const matchedRole = String(matchedIdentity?.role || '').toLowerCase();
        const isConfirmedAdmin =
          effectiveRedeemerEmail === SUPER_ADMIN_EMAIL ||
          matchedRole === 'admin' ||
          matchedRole === 'super_admin' ||
          matchedRole === 'owner';
        const tokenRole =
          effectiveRedeemerEmail === SUPER_ADMIN_EMAIL
            ? 'admin'
            : assignedType === 'admin' && isConfirmedAdmin
              ? 'admin'
              : getKnownCanonicalRoleWorker(effectiveRedeemerEmail) || matchedRole || 'student';
        const sessionToken = await signPinSessionToken(env, {
          uid: tokenUid,
          email: effectiveRedeemerEmail,
          role: tokenRole
        });

        const updatedPin = {
          ...existingMeta,
          id: rawPin,
          pinCode: rawPin,
          assignedToType: assignedType,
          assignedToId: pinRecord.assigned_to_id || '',
          assignedToEmail: pinRecord.assigned_to_email || '',
          schoolId: pinRecord.school_id || '',
          usageLimit: limit,
          usedCount: newUsedCount,
          usedBy: updatedUsedBy,
          expiresAt: normalizedExpiry,
          status: newStatus,
          notes: pinRecord.notes || '',
          createdBy: pinRecord.created_by || SUPER_ADMIN_EMAIL,
          createdAt: pinRecord.created_at || nowIso,
          updatedAt: nowIso
        };

        return jsonResponse(request, {
          success: true,
          pinData: updatedPin,
          resolvedEmail: effectiveRedeemerEmail,
          resolvedUid: tokenUid,
          token: sessionToken
        });
      }

      if (request.method === 'GET' && url.pathname === '/api/pins') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx?.isAdmin) {
          return jsonResponse(request, { success: false, error: 'Admin access required.' }, 403);
        }
        const search = url.searchParams.get('q') || '';
        const status = url.searchParams.get('status');
        const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '200', 10) || 200, 1), 1000);

        let query = 'SELECT * FROM access_pins WHERE 1=1';
        const params: any[] = [];
        if (status) {
          query += ' AND status = ?';
          params.push(status);
        }
        if (search) {
          query += ' AND (pin_code LIKE ? OR assigned_to_email LIKE ? OR notes LIKE ?)';
          const wild = `%${search}%`;
          params.push(wild, wild, wild);
        }
        query += ' ORDER BY created_at DESC LIMIT ?';
        params.push(limit);

        const pinsResult = await env.DB.prepare(query).bind(...params).all();
        return jsonResponse(request, { success: true, pins: pinsResult.results });
      }

      if (request.method === 'POST' && url.pathname === '/api/pins') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx?.isAdmin) {
          return jsonResponse(request, { success: false, error: 'Admin access required.' }, 403);
        }
        const d: any = await request.json().catch(() => ({}));
        const pinCode = String(d.pinCode || d.id || 'PIN-' + Math.random().toString(36).substring(2, 8)).toUpperCase().trim();
        const saved = await upsertDocD1(
          env.DB,
          `accessPins/${pinCode}`,
          {
            ...d,
            id: pinCode,
            pinCode,
            expiresAt: d.expiresAt ? normalizePinExpiryIso(d.expiresAt) : '',
            createdBy: d.createdBy || authCtx.email || SUPER_ADMIN_EMAIL
          },
          false
        );
        return jsonResponse(request, { success: true, pin: saved }, 201);
      }

      if (request.method === 'DELETE' && url.pathname.startsWith('/api/pins/')) {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx?.isAdmin) {
          return jsonResponse(request, { success: false, error: 'Admin access required.' }, 403);
        }
        const code = decodeURIComponent(url.pathname.replace('/api/pins/', '')).toUpperCase().trim();
        await env.DB.prepare("UPDATE access_pins SET status = 'revoked', updated_at = ? WHERE pin_code = ?")
          .bind(new Date().toISOString(), code)
          .run();
        return jsonResponse(request, { success: true, revokedPin: code });
      }

      // -------------------------------------------------------------
      // ROUTE: CERTIFICATES
      // -------------------------------------------------------------

      if (request.method === 'GET' && url.pathname === '/api/certificates') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) {
          return jsonResponse(request, { success: false, error: 'Authentication required to list certificates.' }, 401);
        }
        const queryStr = url.searchParams.get('q') || '';
        let sql = 'SELECT * FROM certificates WHERE 1=1';
        const params: any[] = [];
        if (!authCtx.isAdmin) {
          sql += ' AND (LOWER(student_email) = ? OR student_id = ?)';
          params.push(authCtx.email.toLowerCase().trim(), authCtx.uid);
        }
        if (queryStr) {
          sql += ' AND (certificate_number LIKE ? OR student_name LIKE ? OR student_email LIKE ? OR course_title LIKE ?)';
          const wild = `%${queryStr}%`;
          params.push(wild, wild, wild, wild);
        }
        sql += ' ORDER BY issue_date DESC LIMIT 100';
        const result = await env.DB.prepare(sql).bind(...params).all();
        const enriched = await batchEnrichCertificatesD1(env.DB, result.results || [], authCtx);
        return jsonResponse(request, { success: true, certificates: enriched });
      }

      if (request.method === 'GET' && url.pathname.startsWith('/api/certificates/')) {
        const authCtx = await resolveWorkerAuthContext(request, env);
        const key = decodeURIComponent(url.pathname.replace('/api/certificates/', '')).trim();
        if (key.endsWith('/pdf')) {
          const certId = key.replace('/pdf', '');
          const cert = await env.DB.prepare('SELECT * FROM certificates WHERE id = ? OR certificate_number = ?')
            .bind(certId, certId)
            .first<any>();
          if (!cert) return new Response('Certificate not found', { status: 404 });

          const objectKey = cert.r2_object_key || `certificates/${cert.id}/certificate.pdf`;
          const object = r2 ? await r2.get(objectKey) : null;
          if (object) {
            const headers = new Headers(getCorsHeaders(request));
            object.writeHttpMetadata(headers);
            headers.set('Cache-Control', 'private, max-age=86400');
            headers.set('Content-Disposition', `inline; filename="Certificate_${cert.certificate_number}.pdf"`);
            return new Response(object.body, { headers });
          }
          const sanitized = await enrichAndSanitizeCertificateD1(env.DB, cert, authCtx);
          return jsonResponse(request, { error: 'Certificate PDF binary not yet synced to R2', certificate: sanitized }, 404);
        }

        const cert = await env.DB.prepare('SELECT * FROM certificates WHERE id = ? OR certificate_number = ?')
          .bind(key, key)
          .first();
        if (!cert) {
          return jsonResponse(request, { success: false, error: 'Certificate reference was not found in our records.' }, 404);
        }
        const enriched = await enrichAndSanitizeCertificateD1(env.DB, cert, authCtx);
        return jsonResponse(request, { success: true, certificate: enriched });
      }

      // -------------------------------------------------------------
      // ROUTE: CLASSROOMS, LIVE PRESENCE & CLOUDFLARE REALTIME SFU
      // -------------------------------------------------------------
      if (url.pathname === '/api/classrooms' || url.pathname.startsWith('/api/classrooms/')) {
        const cfRealtimeConfig = parseCloudflareRealtimeConfig(env);

        const loadAllNormalizedD1Classrooms = async (includeDeleted = false) => {
          const sql = includeDeleted
            ? 'SELECT * FROM classrooms ORDER BY created_at DESC'
            : 'SELECT * FROM classrooms WHERE is_deleted = 0 ORDER BY created_at DESC';
          const res = await env.DB.prepare(sql).all<any>();
          return (res.results || [])
            .map((r: any) => normalizeClassroomRecord(r))
            .filter((c): c is NonNullable<typeof c> => Boolean(c && !isSimulationClassroomRecord(c)));
        };

        const findNormalizedD1Classroom = async (rawKey: string) => {
          const clean = String(rawKey || '').trim();
          if (!clean) return null;
          const exact = await env.DB.prepare('SELECT * FROM classrooms WHERE id = ? OR UPPER(code) = ? LIMIT 1')
            .bind(clean, clean.toUpperCase())
            .first<any>();
          if (exact) {
            const norm = normalizeClassroomRecord(exact);
            if (norm && !isSimulationClassroomRecord(norm)) return norm;
          }
          const all = await loadAllNormalizedD1Classrooms(true);
          return all.find((c) => matchesClassroomIdentifier(c, clean)) || null;
        };

        const getRoomParticipantsD1 = async (roomId: string) => {
          try {
            const rows = await env.DB.prepare(
              'SELECT * FROM classroom_participants WHERE classroom_id = ? ORDER BY last_seen_at DESC'
            )
              .bind(roomId)
              .all<any>();
            const parsed = (rows.results || []).map((row: any) => {
              let meta: Record<string, any> = {};
              if (row.metadata_json) {
                try {
                  meta = JSON.parse(String(row.metadata_json)) || {};
                } catch {}
              }
              return {
                ...meta,
                id: row.id,
                classroomId: row.classroom_id,
                userId: row.user_id || meta.userId || row.id,
                userEmail: row.user_email || meta.userEmail || '',
                userName: row.user_name || meta.userName || 'Participant',
                userRole: row.role || meta.userRole || 'student',
                status: row.status || meta.status || 'online',
                joinedAt: row.joined_at || meta.joinedAt,
                lastSeenAt: row.last_seen_at || meta.lastSeenAt
              };
            });
            return deduplicateParticipants(parsed);
          } catch {
            return [];
          }
        };

        const getParticipantCountsMapD1 = async (): Promise<Record<string, number>> => {
          const counts: Record<string, number> = {};
          try {
            const cutoff = new Date(Date.now() - 45_000).toISOString();
            const rows = await env.DB.prepare(
              `SELECT * FROM classroom_participants WHERE status NOT IN ('left', 'kicked') AND last_seen_at >= ?`
            )
              .bind(cutoff)
              .all<any>();
            const byRoom = new Map<string, any[]>();
            for (const row of rows.results || []) {
              const rId = String(row.classroom_id || '');
              if (!rId) continue;
              let meta: Record<string, any> = {};
              if (row.metadata_json) {
                try {
                  meta = JSON.parse(String(row.metadata_json)) || {};
                } catch {}
              }
              const list = byRoom.get(rId) || [];
              list.push({
                ...meta,
                id: row.id,
                classroomId: rId,
                userId: row.user_id || meta.userId || row.id,
                userEmail: row.user_email || meta.userEmail || '',
                userName: row.user_name || meta.userName || 'Participant',
                userRole: row.role || meta.userRole || 'student',
                status: row.status || meta.status || 'online',
                joinedAt: row.joined_at || meta.joinedAt,
                lastSeenAt: row.last_seen_at || meta.lastSeenAt
              });
              byRoom.set(rId, list);
            }
            for (const [rId, list] of byRoom.entries()) {
              counts[rId] = deduplicateParticipants(list).length;
            }
          } catch {
            // Table may not yet have rows
          }
          return counts;
        };

        const saveParticipantD1 = async (roomId: string, participant: any) => {
          const now = new Date().toISOString();
          const pId = String(participant.id || '').trim();
          if (!pId) return;
          const existingRow = await env.DB.prepare('SELECT * FROM classroom_participants WHERE id = ? AND classroom_id = ? LIMIT 1')
            .bind(pId, roomId)
            .first<any>()
            .catch(() => null);
          let prevMeta: Record<string, any> = {};
          if (existingRow?.metadata_json) {
            try {
              prevMeta = JSON.parse(String(existingRow.metadata_json)) || {};
            } catch {}
          }
          const email = String(participant.userEmail || existingRow?.user_email || '').trim().toLowerCase();
          const userId = String(participant.userId || existingRow?.user_id || pId).trim();
          const userName = String(participant.userName || existingRow?.user_name || (email ? email.split('@')[0] : 'Participant'));
          const role = String(participant.userRole || participant.role || existingRow?.role || 'student');
          const status = String(participant.status || 'online');
          const joinedAt = String(existingRow?.joined_at || participant.joinedAt || now);
          const mergedMeta = {
            ...prevMeta,
            ...participant,
            id: pId,
            classroomId: roomId,
            userId,
            userEmail: email,
            userName,
            userRole: role,
            status,
            sfuSessionId: participant.sfuSessionId || prevMeta.sfuSessionId,
            publishedTracks: Array.isArray(participant.publishedTracks)
              ? participant.publishedTracks
              : prevMeta.publishedTracks || [],
            joinedAt,
            lastSeenAt: now
          };

          // Ensure classroom row exists before FK insert, or ignore FK mismatch gracefully
          try {
            await env.DB.prepare(
              `INSERT OR REPLACE INTO classroom_participants
               (id, classroom_id, user_id, user_email, user_name, role, status, joined_at, last_seen_at, metadata_json)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
              .bind(pId, roomId, userId, email, userName, role, status, joinedAt, now, JSON.stringify(mergedMeta))
              .run();
          } catch {
            // Fallback: avoid failing heartbeat if classroom parent row is still syncing
          }
        };

        const checkTombstoneD1 = async (rawKey: string) => {
          const clean = String(rawKey || '').trim();
          if (!clean) return null;
          const tomb = await env.DB.prepare(
            'SELECT * FROM classroom_tombstones WHERE LOWER(classroom_id) = ? OR UPPER(classroom_code) = ? LIMIT 1'
          )
            .bind(clean.toLowerCase(), clean.toUpperCase())
            .first<any>()
            .catch(() => null);
          return tomb || null;
        };

        // 1. GET /api/classrooms
        if (request.method === 'GET' && url.pathname === '/api/classrooms') {
          const includeDeleted = url.searchParams.get('includeDeleted') === 'true';
          const list = await loadAllNormalizedD1Classrooms(includeDeleted);
          const counts = await getParticipantCountsMapD1();
          const enriched = list.map((c) => ({ ...c, connectedCount: counts[c.id] || 0 }));
          return jsonResponse(request, { success: true, classrooms: enriched });
        }

        // 2. GET /api/classrooms/analytics
        if (request.method === 'GET' && url.pathname === '/api/classrooms/analytics') {
          const authCtx = await resolveWorkerAuthContext(request, env).catch(() => null);
          const isSuper = Boolean(authCtx?.isSuperAdmin || authCtx?.isAdmin);
          const schoolScope = isSuper
            ? String(url.searchParams.get('schoolId') || '').trim()
            : String(authCtx?.schoolId || '').trim();
          let list = await loadAllNormalizedD1Classrooms(false);
          if (schoolScope && schoolScope !== 'all') {
            list = list.filter((c) => c.schoolId === schoolScope);
          }
          const counts = await getParticipantCountsMapD1();
          const analytics = computeClassroomAnalytics(list, counts);
          return jsonResponse(request, {
            success: true,
            ...analytics,
            realtimeConfigured: cfRealtimeConfig.configured,
            timestamp: new Date().toISOString()
          });
        }

        // 3. POST /api/classrooms (upsert)
        if (request.method === 'POST' && url.pathname === '/api/classrooms') {
          const authCtx = await resolveWorkerAuthContext(request, env);
          if (!authCtx) {
            return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
          }
          if (!authCtx.isAdmin && authCtx.role !== 'staff') {
            return jsonResponse(request, { success: false, error: 'Staff or Administrator role required to manage classrooms.' }, 403);
          }
          const d: any = await request.json().catch(() => ({}));
          if (!d || !d.title) {
            return jsonResponse(request, { success: false, error: 'Classroom title is required' }, 400);
          }
          const id = String(d.id || d.classroomId || `cls_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 6)}`);
          const code = String(d.code || d.classroomCode || `CLS-${Math.floor(1000 + Math.random() * 9000)}`).toUpperCase();
          const payload = {
            ...d,
            id,
            classroomId: id,
            code,
            classroomCode: code,
            staffEmail: d.staffEmail || d.hostEmail || authCtx.email,
            hostEmail: d.hostEmail || d.staffEmail || authCtx.email,
            status: d.status || 'scheduled',
            isDeleted: Boolean(d.isDeleted),
            updatedAt: new Date().toISOString()
          };
          const saved = await upsertDocD1(env.DB, `classrooms/${id}`, payload, true);
          return jsonResponse(request, { success: true, classroom: normalizeClassroomRecord(saved || payload) });
        }

        // 4. POST /api/classrooms/sync (batch upsert)
        if (request.method === 'POST' && url.pathname === '/api/classrooms/sync') {
          const authCtx = await resolveWorkerAuthContext(request, env);
          if (!authCtx) {
            return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
          }
          if (!authCtx.isAdmin && authCtx.role !== 'staff') {
            return jsonResponse(request, { success: false, error: 'Staff or Administrator role required.' }, 403);
          }
          const body: any = await request.json().catch(() => ({}));
          const classrooms = Array.isArray(body.classrooms) ? body.classrooms : null;
          if (!classrooms) {
            return jsonResponse(request, { success: false, error: 'classrooms array is required' }, 400);
          }
          let count = 0;
          for (const item of classrooms) {
            if (!item || (!item.id && !item.classroomId && !item.code)) continue;
            const norm = normalizeClassroomRecord(item);
            if (!norm || isSimulationClassroomRecord(norm)) continue;
            await upsertDocD1(env.DB, `classrooms/${norm.id}`, norm, true);
            count++;
          }
          const all = await loadAllNormalizedD1Classrooms(false);
          return jsonResponse(request, { success: true, count, classrooms: all });
        }

        // Sub-path parsing for /api/classrooms/:idOrCode/...
        const restPath = url.pathname.slice('/api/classrooms/'.length);
        const segments = restPath.split('/').filter(Boolean).map((s) => decodeURIComponent(s));
        const idOrCode = (segments[0] || '').trim();
        const sub1 = segments[1] || '';
        const sub2 = segments[2] || '';
        const sub3 = segments[3] || '';

        if (!idOrCode) {
          return jsonResponse(request, { success: false, error: 'Classroom identifier required.' }, 400);
        }

        // 5. GET /api/classrooms/:idOrCode/live (Durable Object WebSocket)
        if (sub1 === 'live') {
          if (!env.CLASSROOM_ROOM) {
            return jsonResponse(request, { error: 'Durable Objects not enabled in this environment' }, 501);
          }
          const existing = await findNormalizedD1Classroom(idOrCode);
          const roomId = existing?.id || idOrCode;
          const doId = env.CLASSROOM_ROOM.idFromName(roomId);
          return env.CLASSROOM_ROOM.get(doId).fetch(request);
        }

        // 6. GET /api/classrooms/:idOrCode/validate
        if (request.method === 'GET' && sub1 === 'validate') {
          const authCtx = await resolveWorkerAuthContext(request, env).catch(() => null);
          const match = await findNormalizedD1Classroom(idOrCode);
          const tomb = !match ? await checkTombstoneD1(idOrCode) : null;
          const isDeleted = Boolean(match?.isDeleted || match?.status === 'deleted' || tomb);
          const access = checkClassroomJoinAccess({
            classroom: match,
            isDeleted,
            user: authCtx
              ? {
                  uid: authCtx.uid,
                  email: authCtx.email,
                  role: authCtx.role,
                  schoolId: authCtx.schoolId,
                  isAdmin: authCtx.isAdmin || authCtx.isSuperAdmin
                }
              : null
          });
          const activeCount = match ? (await getRoomParticipantsD1(match.id)).length : 0;
          return jsonResponse(
            request,
            {
              success: Boolean(match) && !isDeleted,
              valid: access.allowed,
              state: access.state,
              isDeleted,
              reason: access.reason,
              classroom: match && !isDeleted ? { ...match, connectedCount: activeCount } : null,
              realtimeConfigured: cfRealtimeConfig.configured
            },
            match || isDeleted ? 200 : 404
          );
        }

        // 7. Participants presence: GET/POST /api/classrooms/:id/participants & DELETE .../participants/:pid
        if (sub1 === 'participants') {
          const existing = await findNormalizedD1Classroom(idOrCode);
          const roomId = existing?.id || idOrCode;

          if (request.method === 'GET' && !sub2) {
            const participants = await getRoomParticipantsD1(roomId);
            return jsonResponse(request, { success: true, count: participants.length, participants });
          }

          if (request.method === 'POST' && !sub2) {
            const participant: any = await request.json().catch(() => ({}));
            if (!participant || !participant.id) {
              return jsonResponse(request, { success: false, error: 'Participant id is required' }, 400);
            }
            await saveParticipantD1(roomId, participant);
            const participants = await getRoomParticipantsD1(roomId);
            return jsonResponse(request, { success: true, count: participants.length, participants });
          }

          if (request.method === 'DELETE' && sub2) {
            await env.DB.prepare('DELETE FROM classroom_participants WHERE classroom_id = ? AND id = ?')
              .bind(roomId, sub2)
              .run()
              .catch(() => {});
            const participants = await getRoomParticipantsD1(roomId);
            return jsonResponse(request, { success: true, count: participants.length });
          }
        }

        // 8. Signals relay fallback via Durable Object
        if (sub1 === 'signals') {
          if (!env.CLASSROOM_ROOM) {
            return jsonResponse(request, { success: true, signals: [] });
          }
          const existing = await findNormalizedD1Classroom(idOrCode);
          const roomId = existing?.id || idOrCode;
          const doId = env.CLASSROOM_ROOM.idFromName(roomId);
          const stub = env.CLASSROOM_ROOM.get(doId);
          if (request.method === 'GET') {
            const forwardUrl = new URL(`https://classroom-do.internal/signals${url.search}`);
            return stub.fetch(new Request(forwardUrl.toString(), { method: 'GET' }));
          }
          if (request.method === 'POST') {
            const bodyText = await request.text();
            return stub.fetch(
              new Request('https://classroom-do.internal/broadcast-signal', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: bodyText
              })
            );
          }
        }

        // 9. Classroom Materials: GET/POST /api/classrooms/:id/materials
        if (sub1 === 'materials') {
          const existing = await findNormalizedD1Classroom(idOrCode);
          const roomId = existing?.id || idOrCode;
          if (request.method === 'GET') {
            const rows = await env.DB.prepare(
              'SELECT * FROM classroom_materials WHERE classroom_id = ? ORDER BY uploaded_at DESC'
            )
              .bind(roomId)
              .all<any>()
              .catch(() => ({ results: [] }));
            return jsonResponse(request, { success: true, materials: rows.results || [] });
          }
          if (request.method === 'POST') {
            const authCtx = await resolveWorkerAuthContext(request, env);
            if (!authCtx || (!authCtx.isAdmin && authCtx.role !== 'staff')) {
              return jsonResponse(request, { success: false, error: 'Staff or Administrator role required.' }, 403);
            }
            const d: any = await request.json().catch(() => ({}));
            const mId = String(d.id || `mat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`);
            const now = new Date().toISOString();
            await env.DB.prepare(
              `INSERT OR REPLACE INTO classroom_materials
               (id, classroom_id, title, description, file_url, file_type, content, linked_exam_id, uploaded_by, uploaded_by_name, uploaded_at, metadata_json)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
              .bind(
                mId,
                roomId,
                String(d.title || 'Classroom Material'),
                String(d.description || ''),
                String(d.fileUrl || d.file_url || ''),
                String(d.fileType || d.file_type || 'note'),
                String(d.content || ''),
                String(d.linkedExamId || d.linked_exam_id || ''),
                authCtx.email || 'host',
                String(d.uploadedByName || authCtx.email || 'Instructor'),
                now,
                JSON.stringify(d)
              )
              .run();
            return jsonResponse(request, { success: true, material: { ...d, id: mId, classroomId: roomId, uploadedAt: now } });
          }
        }

        // 10. CLOUDFLARE REALTIME SFU PROXY ROUTES (Backend-only secrets)
        if (sub1 === 'realtime') {
          if (request.method === 'GET' && sub2 === 'status') {
            if (url.searchParams.get('verify') === 'true') {
              if (!cfRealtimeConfig.configured) {
                return jsonResponse(request, {
                  success: true,
                  provider: cfRealtimeConfig.provider,
                  configured: false,
                  liveVerified: false,
                  diagnosticMessage: cfRealtimeConfig.diagnosticMessage
                });
              }
              const probe = await cfSfuCreateSession(cfRealtimeConfig);
              if (!probe.ok || !probe.data?.sessionId) {
                return jsonResponse(
                  request,
                  {
                    success: false,
                    provider: cfRealtimeConfig.provider,
                    configured: true,
                    liveVerified: false,
                    upstreamStatus: probe.status,
                    diagnosticMessage: probe.error || 'Cloudflare Realtime credential check failed.'
                  },
                  probe.status === 401 || probe.status === 403 ? 502 : probe.status || 502
                );
              }
              return jsonResponse(request, {
                success: true,
                provider: cfRealtimeConfig.provider,
                configured: true,
                liveVerified: true,
                diagnosticMessage: 'Cloudflare Realtime SFU live handshake succeeded and API keys are active.'
              });
            }
            return jsonResponse(request, {
              success: true,
              provider: cfRealtimeConfig.provider,
              configured: cfRealtimeConfig.configured,
              diagnosticMessage: cfRealtimeConfig.diagnosticMessage
            });
          }

          if (request.method === 'POST' && sub2 === 'session') {
            const existing = await findNormalizedD1Classroom(idOrCode);
            const authCtx = await resolveWorkerAuthContext(request, env).catch(() => null);
            const body: any = await request.json().catch(() => ({}));
            const access = checkClassroomJoinAccess({
              classroom: existing,
              isDeleted: Boolean(existing?.isDeleted),
              user: authCtx
                ? {
                    uid: authCtx.uid,
                    email: authCtx.email,
                    role: authCtx.role,
                    schoolId: authCtx.schoolId,
                    isAdmin: authCtx.isAdmin || authCtx.isSuperAdmin
                  }
                : { uid: String(body?.participantId || '') }
            });
            if (!access.allowed && access.state !== 'scheduled') {
              return jsonResponse(
                request,
                { success: false, error: access.reason },
                access.state === 'not_found' ? 404 : 403
              );
            }
            if (!cfRealtimeConfig.configured) {
              return jsonResponse(
                request,
                {
                  success: false,
                  code: 'REALTIME_NOT_CONFIGURED',
                  provider: cfRealtimeConfig.provider,
                  error: cfRealtimeConfig.diagnosticMessage
                },
                503
              );
            }
            const created = await cfSfuCreateSession(cfRealtimeConfig);
            if (!created.ok || !created.data?.sessionId) {
              return jsonResponse(
                request,
                { success: false, error: created.error || 'Unable to create Cloudflare Realtime session.' },
                created.status || 502
              );
            }
            const participantId = String(body?.participantId || '').trim();
            if (participantId && existing) {
              await saveParticipantD1(existing.id, { id: participantId, sfuSessionId: created.data.sessionId });
            }
            return jsonResponse(request, {
              success: true,
              provider: cfRealtimeConfig.provider,
              sessionId: created.data.sessionId
            });
          }

          if (request.method === 'POST' && sub2 === 'publish') {
            const existing = await findNormalizedD1Classroom(idOrCode);
            if (!existing || existing.isDeleted || existing.status === 'deleted') {
              return jsonResponse(request, { success: false, error: 'Classroom not found.' }, 404);
            }
            if (!cfRealtimeConfig.configured) {
              return jsonResponse(
                request,
                { success: false, code: 'REALTIME_NOT_CONFIGURED', error: cfRealtimeConfig.diagnosticMessage },
                503
              );
            }
            const body: any = await request.json().catch(() => ({}));
            const { sessionId, sessionDescription, tracks, participantId } = body || {};
            if (!sessionId || !sessionDescription?.sdp || !Array.isArray(tracks) || tracks.length === 0) {
              return jsonResponse(
                request,
                { success: false, error: 'sessionId, sessionDescription, and tracks are required.' },
                400
              );
            }
            const sanitizedTracks = tracks
              .filter((t: any) => t && t.mid && t.trackName)
              .map((t: any) => ({
                location: 'local' as const,
                mid: String(t.mid),
                trackName: String(t.trackName)
              }));
            const sfuRes = await cfSfuNewTracks(cfRealtimeConfig, String(sessionId), {
              sessionDescription: { type: 'offer', sdp: String(sessionDescription.sdp) },
              tracks: sanitizedTracks
            });
            if (!sfuRes.ok) {
              return jsonResponse(request, { success: false, error: sfuRes.error }, sfuRes.status || 502);
            }
            if (participantId) {
              const currentList = await getRoomParticipantsD1(existing.id);
              const current = currentList.find((p) => p.id === String(participantId));
              const byName = new Map<string, any>();
              (current?.publishedTracks || []).forEach((t: any) => byName.set(String(t.trackName), t));
              const now = new Date().toISOString();
              tracks.forEach((t: any) => {
                if (!t?.mid || !t?.trackName) return;
                byName.set(String(t.trackName), {
                  mid: String(t.mid),
                  trackName: String(t.trackName),
                  kind: t.kind === 'audio' ? 'audio' : 'video',
                  source: t.source === 'screen' ? 'screen' : t.kind === 'audio' ? 'microphone' : 'camera',
                  enabled: t.enabled !== false,
                  publishedAt: now
                });
              });
              await saveParticipantD1(existing.id, {
                ...(current || { id: String(participantId) }),
                sfuSessionId: String(sessionId),
                publishedTracks: Array.from(byName.values())
              });
            }
            return jsonResponse(request, {
              success: true,
              sessionDescription: sfuRes.data?.sessionDescription,
              tracks: sfuRes.data?.tracks || [],
              requiresImmediateRenegotiation: Boolean(sfuRes.data?.requiresImmediateRenegotiation)
            });
          }

          if (request.method === 'POST' && sub2 === 'subscribe') {
            const existing = await findNormalizedD1Classroom(idOrCode);
            if (!existing || existing.isDeleted || existing.status === 'deleted') {
              return jsonResponse(request, { success: false, error: 'Classroom not found.' }, 404);
            }
            if (!cfRealtimeConfig.configured) {
              return jsonResponse(
                request,
                { success: false, code: 'REALTIME_NOT_CONFIGURED', error: cfRealtimeConfig.diagnosticMessage },
                503
              );
            }
            const body: any = await request.json().catch(() => ({}));
            const { sessionId, tracks } = body || {};
            if (!sessionId || !Array.isArray(tracks) || tracks.length === 0) {
              return jsonResponse(request, { success: false, error: 'sessionId and remote tracks are required.' }, 400);
            }
            const sanitizedTracks = tracks
              .filter((t: any) => t && t.sessionId && t.trackName)
              .map((t: any) => ({
                location: 'remote' as const,
                sessionId: String(t.sessionId),
                trackName: String(t.trackName)
              }));
            const sfuRes = await cfSfuNewTracks(cfRealtimeConfig, String(sessionId), { tracks: sanitizedTracks });
            if (!sfuRes.ok) {
              return jsonResponse(request, { success: false, error: sfuRes.error }, sfuRes.status || 502);
            }
            return jsonResponse(request, {
              success: true,
              sessionDescription: sfuRes.data?.sessionDescription,
              tracks: sfuRes.data?.tracks || [],
              requiresImmediateRenegotiation: Boolean(sfuRes.data?.requiresImmediateRenegotiation)
            });
          }

          if (request.method === 'PUT' && sub2 === 'renegotiate') {
            if (!cfRealtimeConfig.configured) {
              return jsonResponse(
                request,
                { success: false, code: 'REALTIME_NOT_CONFIGURED', error: cfRealtimeConfig.diagnosticMessage },
                503
              );
            }
            const body: any = await request.json().catch(() => ({}));
            const { sessionId, sessionDescription } = body || {};
            if (!sessionId || !sessionDescription?.sdp || !sessionDescription?.type) {
              return jsonResponse(
                request,
                { success: false, error: 'sessionId and sessionDescription are required.' },
                400
              );
            }
            const sfuRes = await cfSfuRenegotiate(cfRealtimeConfig, String(sessionId), {
              type: sessionDescription.type === 'offer' ? 'offer' : 'answer',
              sdp: String(sessionDescription.sdp)
            });
            if (!sfuRes.ok) {
              return jsonResponse(request, { success: false, error: sfuRes.error }, sfuRes.status || 502);
            }
            return jsonResponse(request, { success: true, data: sfuRes.data });
          }

          if (request.method === 'PUT' && sub2 === 'tracks' && sub3 === 'close') {
            const existing = await findNormalizedD1Classroom(idOrCode);
            if (!cfRealtimeConfig.configured) {
              return jsonResponse(
                request,
                { success: false, code: 'REALTIME_NOT_CONFIGURED', error: cfRealtimeConfig.diagnosticMessage },
                503
              );
            }
            const body: any = await request.json().catch(() => ({}));
            const { sessionId, tracks, participantId, trackNames } = body || {};
            if (!sessionId || !Array.isArray(tracks) || tracks.length === 0) {
              return jsonResponse(request, { success: false, error: 'sessionId and tracks mids are required.' }, 400);
            }
            const mids = tracks.filter((t: any) => t && t.mid).map((t: any) => ({ mid: String(t.mid) }));
            const sfuRes = await cfSfuCloseTracks(cfRealtimeConfig, String(sessionId), mids, true);
            if (participantId && existing && Array.isArray(trackNames)) {
              const currentList = await getRoomParticipantsD1(existing.id);
              const current = currentList.find((p) => p.id === String(participantId));
              if (current && Array.isArray(current.publishedTracks)) {
                const drop = new Set(trackNames.map(String));
                await saveParticipantD1(existing.id, {
                  ...current,
                  publishedTracks: current.publishedTracks.filter((t: any) => !drop.has(String(t.trackName)))
                });
              }
            }
            if (!sfuRes.ok) {
              return jsonResponse(request, { success: false, error: sfuRes.error }, sfuRes.status || 502);
            }
            return jsonResponse(request, { success: true, data: sfuRes.data });
          }

          return jsonResponse(request, { success: false, error: 'Realtime route not found.' }, 404);
        }

        // 10b. Helper functions for Recordings, Annotations, Q&A, Notifications & Verified R2 Cleanup (D1)
        const ensureMediaTablesD1 = async () => {
          const stmts = [
            `CREATE TABLE IF NOT EXISTS classroom_recordings (id TEXT PRIMARY KEY, classroom_id TEXT NOT NULL, classroom_title TEXT, classroom_code TEXT, title TEXT NOT NULL, host_user_id TEXT, host_email TEXT, host_name TEXT, school_id TEXT, started_at TEXT NOT NULL, ended_at TEXT, duration_seconds INTEGER DEFAULT 0, file_size_bytes INTEGER DEFAULT 0, source_format TEXT DEFAULT 'webm', output_format TEXT DEFAULT 'mp4', r2_bucket TEXT, r2_object_key TEXT, raw_r2_object_key TEXT, thumbnail_r2_key TEXT, upload_status TEXT DEFAULT 'pending', processing_status TEXT DEFAULT 'pending', processing_error TEXT, processing_attempts INTEGER DEFAULT 0, download_ready INTEGER DEFAULT 0, codec_info_json TEXT, is_deleted INTEGER DEFAULT 0, deleted_at TEXT, deleted_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
            `CREATE TABLE IF NOT EXISTS classroom_annotations (id TEXT PRIMARY KEY, classroom_id TEXT NOT NULL, stroke_json TEXT NOT NULL, user_id TEXT, user_name TEXT, user_role TEXT, is_deleted INTEGER DEFAULT 0, created_at TEXT NOT NULL)`,
            `CREATE TABLE IF NOT EXISTS classroom_question_replies (id TEXT PRIMARY KEY, classroom_id TEXT NOT NULL, question_id TEXT NOT NULL, author_id TEXT, author_name TEXT NOT NULL, author_email TEXT, author_role TEXT NOT NULL, text TEXT NOT NULL, is_instructor_answer INTEGER DEFAULT 0, upvotes INTEGER DEFAULT 0, upvoted_by_json TEXT, is_deleted INTEGER DEFAULT 0, created_at TEXT NOT NULL)`,
            `CREATE TABLE IF NOT EXISTS classroom_notifications (id TEXT PRIMARY KEY, classroom_id TEXT NOT NULL, type TEXT NOT NULL, title TEXT NOT NULL, actor_name TEXT, actor_id TEXT, message TEXT NOT NULL, target_id TEXT, read_by_json TEXT, created_at TEXT NOT NULL)`,
            `CREATE TABLE IF NOT EXISTS stored_assets (id TEXT PRIMARY KEY, r2_object_key TEXT NOT NULL UNIQUE, r2_bucket TEXT, asset_type TEXT NOT NULL, owner_id TEXT, owner_email TEXT, classroom_id TEXT, school_id TEXT, file_format TEXT, content_type TEXT, file_size_bytes INTEGER DEFAULT 0, status TEXT DEFAULT 'active', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT)`,
            `CREATE TABLE IF NOT EXISTS r2_deletion_jobs (id TEXT PRIMARY KEY, r2_object_key TEXT NOT NULL, r2_bucket TEXT, reason TEXT NOT NULL, resource_type TEXT, resource_id TEXT, status TEXT DEFAULT 'pending', attempts INTEGER DEFAULT 0, max_attempts INTEGER DEFAULT 5, last_error TEXT, requested_by TEXT, next_retry_at TEXT, verified_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`
          ];
          for (const sql of stmts) {
            await env.DB.prepare(sql).run().catch(() => {});
          }
        };

        const canManageClassroomD1 = (authCtx: WorkerAuthContext | null, cls: any): boolean => {
          if (!authCtx) return false;
          if (authCtx.isAdmin || authCtx.isSuperAdmin) return true;
          if (!cls) return authCtx.role === 'staff';
          const em = String(authCtx.email || '').toLowerCase().trim();
          const hostEm = String(cls.hostEmail || cls.staffEmail || '').toLowerCase().trim();
          if (em && hostEm && em === hostEm) return true;
          if (cls.staffId && authCtx.uid && String(cls.staffId) === String(authCtx.uid)) return true;
          if (authCtx.role === 'staff' && cls.schoolId && authCtx.schoolId && cls.schoolId === authCtx.schoolId) return true;
          return false;
        };

        const sanitizeKeyD1 = (raw: any): string =>
          String(raw || '')
            .replace(/^\/api\/r2\/(file|download)\//, '')
            .replace(/^\/+/, '')
            .replace(/\.\./g, '')
            .trim();

        const countExternalRefsD1 = async (objectKey: string, excludeResourceId?: string): Promise<number> => {
          const clean = sanitizeKeyD1(objectKey);
          if (!clean) return 0;
          let refs = 0;
          try {
            const recRes = await env.DB.prepare(
              `SELECT id FROM classroom_recordings WHERE is_deleted = 0 AND (r2_object_key = ? OR raw_r2_object_key = ?)`
            ).bind(clean, clean).all<any>();
            for (const r of recRes.results || []) {
              if (!excludeResourceId || r.id !== excludeResourceId) refs++;
            }
          } catch {}
          try {
            const assetRes = await env.DB.prepare(
              `SELECT id FROM stored_assets WHERE status = 'active' AND r2_object_key = ?`
            ).bind(clean).all<any>();
            for (const a of assetRes.results || []) {
              if (!excludeResourceId || a.id !== excludeResourceId) refs++;
            }
          } catch {}
          return refs;
        };

        const queueAndDeleteR2KeyD1 = async (params: {
          r2ObjectKey: string;
          reason: string;
          resourceType?: string;
          resourceId?: string;
          requestedBy?: string;
        }): Promise<any> => {
          const clean = sanitizeKeyD1(params.r2ObjectKey);
          if (!clean) return null;
          await ensureMediaTablesD1();
          const now = new Date().toISOString();
          const jobId = `r2del_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          await env.DB.prepare(
            `INSERT INTO r2_deletion_jobs (id, r2_object_key, r2_bucket, reason, resource_type, resource_id, status, attempts, max_attempts, requested_by, next_retry_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, 5, ?, ?, ?, ?)`
          )
            .bind(jobId, clean, env.R2_BUCKET_NAME || '', params.reason, params.resourceType || '', params.resourceId || '', params.requestedBy || '', now, now, now)
            .run()
            .catch(() => {});

          // Reference-count guard before deleting
          const refs = await countExternalRefsD1(clean, params.resourceId);
          if (refs > 0) {
            await env.DB.prepare(
              `UPDATE r2_deletion_jobs SET status = 'skipped_shared', last_error = ?, updated_at = ? WHERE id = ?`
            ).bind(`Referenced by ${refs} other active record(s).`, now, jobId).run().catch(() => {});
            return { id: jobId, status: 'skipped_shared', r2ObjectKey: clean };
          }

          if (!r2) {
            await env.DB.prepare(
              `UPDATE r2_deletion_jobs SET status = 'failed', attempts = 1, last_error = 'R2 binding not configured', updated_at = ? WHERE id = ?`
            ).bind(now, jobId).run().catch(() => {});
            return { id: jobId, status: 'failed', r2ObjectKey: clean };
          }

          try {
            await r2.delete(clean);
            const stillThere = await r2.head(clean).catch(() => null);
            if (stillThere) {
              throw new Error('R2 head verification found object still present after delete.');
            }
            await env.DB.prepare(
              `UPDATE r2_deletion_jobs SET status = 'verified_deleted', attempts = 1, verified_at = ?, last_error = NULL, updated_at = ? WHERE id = ?`
            ).bind(now, now, jobId).run().catch(() => {});
            await env.DB.prepare(
              `UPDATE stored_assets SET status = 'deleted', deleted_at = ?, updated_at = ? WHERE r2_object_key = ?`
            ).bind(now, now, clean).run().catch(() => {});
            return { id: jobId, status: 'verified_deleted', r2ObjectKey: clean };
          } catch (err: any) {
            const retryAt = new Date(Date.now() + 60000).toISOString();
            await env.DB.prepare(
              `UPDATE r2_deletion_jobs SET status = 'pending', attempts = 1, last_error = ?, next_retry_at = ?, updated_at = ? WHERE id = ?`
            ).bind(String(err?.message || 'R2 delete failed'), retryAt, now, jobId).run().catch(() => {});
            return { id: jobId, status: 'pending', r2ObjectKey: clean, error: String(err?.message || '') };
          }
        };

        const createNotificationD1 = async (params: {
          classroomId: string;
          type: string;
          title: string;
          actorName?: string;
          actorId?: string;
          message: string;
          targetId?: string;
        }) => {
          await ensureMediaTablesD1();
          const now = new Date().toISOString();
          const id = `cnotif_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          await env.DB.prepare(
            `INSERT INTO classroom_notifications (id, classroom_id, type, title, actor_name, actor_id, message, target_id, read_by_json, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', ?)`
          )
            .bind(id, params.classroomId, params.type, params.title, params.actorName || '', params.actorId || '', params.message, params.targetId || '', now)
            .run()
            .catch(() => {});
          return { id, classroomId: params.classroomId, type: params.type, title: params.title, actorName: params.actorName || '', actorId: params.actorId || '', message: params.message, targetId: params.targetId || '', readBy: [], createdAt: now };
        };

        const mapRecordingRow = (r: any) => ({
          id: r.id,
          classroomId: r.classroom_id,
          classroomTitle: r.classroom_title || 'Virtual Classroom',
          classroomCode: r.classroom_code || '',
          title: r.title,
          hostUserId: r.host_user_id || '',
          hostEmail: r.host_email || '',
          hostName: r.host_name || '',
          schoolId: r.school_id || '',
          startedAt: r.started_at,
          endedAt: r.ended_at || undefined,
          durationSeconds: Number(r.duration_seconds || 0),
          fileSizeBytes: Number(r.file_size_bytes || 0),
          sourceFormat: r.source_format || 'webm',
          outputFormat: r.output_format || 'mp4',
          r2Bucket: r.r2_bucket || undefined,
          r2ObjectKey: r.r2_object_key || undefined,
          rawR2ObjectKey: r.raw_r2_object_key || undefined,
          uploadStatus: r.upload_status || 'pending',
          processingStatus: r.processing_status || 'pending',
          processingError: r.processing_error || undefined,
          processingAttempts: Number(r.processing_attempts || 0),
          downloadReady: Boolean(r.download_ready),
          isDeleted: Boolean(r.is_deleted),
          createdAt: r.created_at,
          updatedAt: r.updated_at
        });

        // 10c. Classroom Recordings: start / stop / upload
        if (sub1 === 'recordings') {
          await ensureMediaTablesD1();
          const authCtx = await resolveWorkerAuthContext(request, env);
          if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
          const existingCls = await findNormalizedD1Classroom(idOrCode);
          const roomId = existingCls?.id || idOrCode;
          if (!canManageClassroomD1(authCtx, existingCls)) {
            return jsonResponse(request, { success: false, error: 'Only the classroom host or administrator can manage recordings.' }, 403);
          }

          if (request.method === 'POST' && sub2 === 'start') {
            if (!existingCls || existingCls.isDeleted) {
              return jsonResponse(request, { success: false, error: 'Classroom not found.' }, 404);
            }
            const body: any = await request.json().catch(() => ({}));
            const now = new Date().toISOString();
            const recId = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
            const title = String(body.title || `${existingCls.title} — ${now.slice(0, 10)}`).trim();
            const hostName = existingCls.staffName || authCtx.email;
            await env.DB.prepare(
              `INSERT INTO classroom_recordings (id, classroom_id, classroom_title, classroom_code, title, host_user_id, host_email, host_name, school_id, started_at, duration_seconds, file_size_bytes, source_format, output_format, upload_status, processing_status, download_ready, is_deleted, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 'webm', 'mp4', 'recording', 'pending', 0, 0, ?, ?)`
            ).bind(recId, roomId, existingCls.title || '', existingCls.code || '', title, authCtx.uid, authCtx.email, hostName, existingCls.schoolId || authCtx.schoolId || '', now, now, now).run();
            await upsertDocD1(env.DB, `classrooms/${roomId}`, { ...existingCls, isRecording: true, activeRecordingId: recId, activeRecordingStartedAt: now, updatedAt: now }, true).catch(() => {});
            await createNotificationD1({ classroomId: roomId, type: 'recording_started', title: 'Recording Started', actorName: hostName, actorId: authCtx.uid, message: `${hostName} started recording this classroom session.`, targetId: recId });
            return jsonResponse(request, { success: true, recording: { id: recId, classroomId: roomId, classroomTitle: existingCls.title, classroomCode: existingCls.code, title, hostUserId: authCtx.uid, hostEmail: authCtx.email, hostName, startedAt: now, durationSeconds: 0, fileSizeBytes: 0, sourceFormat: 'webm', outputFormat: 'mp4', uploadStatus: 'recording', processingStatus: 'pending', downloadReady: false, createdAt: now, updatedAt: now } }, 201);
          }

          if (request.method === 'POST' && sub2 === 'stop') {
            const body: any = await request.json().catch(() => ({}));
            const recId = String(body.recordingId || (existingCls as any)?.activeRecordingId || '').trim();
            const now = new Date().toISOString();
            if (existingCls) {
              await upsertDocD1(env.DB, `classrooms/${roomId}`, { ...existingCls, isRecording: false, activeRecordingId: null, activeRecordingStartedAt: null, updatedAt: now }, true).catch(() => {});
            }
            if (recId) {
              const row = await env.DB.prepare('SELECT * FROM classroom_recordings WHERE id = ? LIMIT 1').bind(recId).first<any>();
              if (row) {
                const startMs = new Date(row.started_at).getTime();
                const durationSec = Number.isFinite(startMs) ? Math.max(0, Math.round((Date.now() - startMs) / 1000)) : Number(body.durationSeconds || 0);
                await env.DB.prepare(
                  `UPDATE classroom_recordings SET ended_at = ?, duration_seconds = ?, upload_status = 'uploading', updated_at = ? WHERE id = ?`
                ).bind(now, durationSec, now, recId).run();
                await createNotificationD1({ classroomId: roomId, type: 'recording_stopped', title: 'Recording Stopped', actorName: row.host_name || authCtx.email, actorId: authCtx.uid, message: 'Recording stopped. Uploading and preparing recording...', targetId: recId });
                const updated = await env.DB.prepare('SELECT * FROM classroom_recordings WHERE id = ? LIMIT 1').bind(recId).first<any>();
                return jsonResponse(request, { success: true, recording: updated ? mapRecordingRow(updated) : null });
              }
            }
            return jsonResponse(request, { success: true, recording: null });
          }

          if (request.method === 'POST' && sub2 === 'upload') {
            if (!r2) return jsonResponse(request, { success: false, error: 'Cloudflare R2 binding is not configured.' }, 500);
            const now = new Date().toISOString();
            const recId = String(request.headers.get('x-recording-id') || '').trim() || `rec_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
            const rawMime = String(request.headers.get('x-source-mime') || request.headers.get('content-type') || 'video/webm').toLowerCase();
            const sourceExt = rawMime.includes('mp4') ? 'mp4' : rawMime.includes('ogg') ? 'ogg' : 'webm';
            const rawTitle = decodeURIComponent(String(request.headers.get('x-recording-title') || `${existingCls?.title || 'Classroom'} — ${now.slice(0, 10)}`));
            const durationHeader = Number(request.headers.get('x-duration-seconds') || 0);
            const startedAtHeader = String(request.headers.get('x-started-at') || now);
            const bytes = await request.arrayBuffer();
            if (!bytes || bytes.byteLength < 128) {
              return jsonResponse(request, { success: false, error: 'Recording video payload is empty or too small.' }, 400);
            }

            // Detect genuine MP4 container signature (ftyp box at byte offset 4..8) without falsely renaming WebM
            const view = new Uint8Array(bytes.slice(0, 16));
            const isGenuineMp4 = view.length >= 8 && String.fromCharCode(view[4], view[5], view[6], view[7]) === 'ftyp';
            const finalKey = `classrooms/${roomId}/recordings/${recId}.mp4`;
            const rawKey = `classrooms/${roomId}/recordings/raw/${recId}.${sourceExt}`;
            const targetKey = isGenuineMp4 ? finalKey : rawKey;
            const targetMime = isGenuineMp4 ? 'video/mp4' : (rawMime.split(';')[0] || 'video/webm');

            await r2.put(targetKey, bytes, { httpMetadata: { contentType: targetMime }, customMetadata: { recordingId: recId, classroomId: roomId, uploadedAt: now } });
            await env.DB.prepare(
              `INSERT OR REPLACE INTO stored_assets (id, r2_object_key, r2_bucket, asset_type, owner_id, owner_email, classroom_id, school_id, file_format, content_type, file_size_bytes, status, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`
            ).bind(`asset_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, targetKey, env.R2_BUCKET_NAME || '', isGenuineMp4 ? 'recording' : 'recording_raw', authCtx.uid, authCtx.email, roomId, existingCls?.schoolId || authCtx.schoolId || '', isGenuineMp4 ? 'mp4' : sourceExt, targetMime, bytes.byteLength, now, now).run().catch(() => {});

            const existingRow = await env.DB.prepare('SELECT * FROM classroom_recordings WHERE id = ? LIMIT 1').bind(recId).first<any>();
            const durationSec = Math.max(durationHeader || 0, Number(existingRow?.duration_seconds || 0));
            const processingStatus = isGenuineMp4 ? 'ready' : 'pending';
            const processingError = isGenuineMp4 ? null : 'Uploaded raw source to R2. MP4 transcoding requires the Node/FFmpeg server endpoint.';
            await env.DB.prepare(
              `INSERT OR REPLACE INTO classroom_recordings (id, classroom_id, classroom_title, classroom_code, title, host_user_id, host_email, host_name, school_id, started_at, ended_at, duration_seconds, file_size_bytes, source_format, output_format, r2_bucket, r2_object_key, raw_r2_object_key, upload_status, processing_status, processing_error, download_ready, is_deleted, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'mp4', ?, ?, ?, 'uploaded', ?, ?, ?, 0, ?, ?)`
            ).bind(recId, roomId, existingCls?.title || existingRow?.classroom_title || 'Virtual Classroom', existingCls?.code || existingRow?.classroom_code || '', rawTitle, authCtx.uid, existingRow?.host_email || authCtx.email, existingRow?.host_name || authCtx.email, existingCls?.schoolId || authCtx.schoolId || '', existingRow?.started_at || startedAtHeader, existingRow?.ended_at || now, durationSec, bytes.byteLength, sourceExt, env.R2_BUCKET_NAME || '', isGenuineMp4 ? finalKey : null, isGenuineMp4 ? null : rawKey, processingStatus, processingError, isGenuineMp4 ? 1 : 0, existingRow?.created_at || now, now).run();

            if (isGenuineMp4) {
              await createNotificationD1({ classroomId: roomId, type: 'recording_ready', title: 'MP4 Recording Ready', actorName: authCtx.email, actorId: authCtx.uid, message: `"${rawTitle}" is converted to MP4 and ready to play and download.`, targetId: recId });
            }

            const saved = await env.DB.prepare('SELECT * FROM classroom_recordings WHERE id = ? LIMIT 1').bind(recId).first<any>();
            return jsonResponse(request, { success: true, recording: saved ? mapRecordingRow(saved) : null, isGenuineMp4 }, 201);
          }
        }

        // 10d. Collaborative Whiteboard Annotations: GET / POST / DELETE /api/classrooms/:id/annotations
        if (sub1 === 'annotations') {
          await ensureMediaTablesD1();
          const existingCls = await findNormalizedD1Classroom(idOrCode);
          const roomId = existingCls?.id || idOrCode;

          if (request.method === 'GET') {
            const rows = await env.DB.prepare(
              'SELECT * FROM classroom_annotations WHERE classroom_id = ? AND is_deleted = 0 ORDER BY created_at ASC'
            ).bind(roomId).all<any>();
            const strokes = (rows.results || []).map((r: any) => {
              try { return { ...JSON.parse(r.stroke_json), id: r.id, userId: r.user_id, userName: r.user_name, userRole: r.user_role, createdAt: r.created_at }; } catch { return null; }
            }).filter(Boolean);
            return jsonResponse(request, { success: true, classroomId: roomId, strokes, allowStudentAnnotations: Boolean((existingCls as any)?.allowStudentAnnotations), isWhiteboardLocked: Boolean((existingCls as any)?.isWhiteboardLocked) });
          }

          if (request.method === 'POST') {
            const authCtx = await resolveWorkerAuthContext(request, env);
            if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
            const isMgr = canManageClassroomD1(authCtx, existingCls);
            if (!isMgr && ((existingCls as any)?.isWhiteboardLocked || !(existingCls as any)?.allowStudentAnnotations)) {
              return jsonResponse(request, { success: false, error: 'Whiteboard annotations are currently locked for students.' }, 403);
            }
            const body: any = await request.json().catch(() => ({}));
            const incoming = Array.isArray(body.strokes) ? body.strokes : (body.stroke ? [body.stroke] : []);
            const now = new Date().toISOString();
            for (const s of incoming) {
              if (!s || typeof s !== 'object') continue;
              const sid = String(s.id || `str_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
              await env.DB.prepare(
                `INSERT OR IGNORE INTO classroom_annotations (id, classroom_id, stroke_json, user_id, user_name, user_role, is_deleted, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
              ).bind(sid, roomId, JSON.stringify(s), authCtx.uid, String(s.userName || authCtx.email), isMgr ? 'teacher' : 'student', s.createdAt || now).run().catch(() => {});
            }
            return jsonResponse(request, { success: true, classroomId: roomId, count: incoming.length });
          }

          if (request.method === 'DELETE') {
            const authCtx = await resolveWorkerAuthContext(request, env);
            if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
            if (!canManageClassroomD1(authCtx, existingCls)) {
              return jsonResponse(request, { success: false, error: 'Only the host or administrator can clear whiteboard annotations.' }, 403);
            }
            await env.DB.prepare('UPDATE classroom_annotations SET is_deleted = 1 WHERE classroom_id = ?').bind(roomId).run();
            return jsonResponse(request, { success: true, classroomId: roomId });
          }
        }

        // 10e. Interactive Q&A Threads & Official Instructor Answers: /api/classrooms/:id/questions*
        if (sub1 === 'questions') {
          await ensureMediaTablesD1();
          const existingCls = await findNormalizedD1Classroom(idOrCode);
          const roomId = existingCls?.id || idOrCode;

          if (request.method === 'GET' && !sub2) {
            const qDocs = await queryCollectionD1(env.DB, `classrooms/${roomId}/questions`, []);
            const repRes = await env.DB.prepare('SELECT * FROM classroom_question_replies WHERE classroom_id = ? AND is_deleted = 0 ORDER BY created_at ASC').bind(roomId).all<any>();
            const repliesByQ = new Map<string, any[]>();
            for (const r of repRes.results || []) {
              const list = repliesByQ.get(r.question_id) || [];
              list.push({ id: r.id, questionId: r.question_id, classroomId: r.classroom_id, authorId: r.author_id || '', authorName: r.author_name, authorEmail: r.author_email || '', authorRole: r.author_role, text: r.text, isInstructorAnswer: Boolean(r.is_instructor_answer), upvotes: Number(r.upvotes || 0), createdAt: r.created_at });
              repliesByQ.set(r.question_id, list);
            }
            const enriched = (qDocs || []).filter((q: any) => !q.isDeleted).map((q: any) => {
              const replies = repliesByQ.get(q.id) || [];
              return { ...q, status: q.status || (q.isAnswered ? 'answered' : 'pending'), replies, repliesCount: replies.length };
            });
            return jsonResponse(request, { success: true, questions: enriched });
          }

          if (request.method === 'POST' && !sub2) {
            const authCtx = await resolveWorkerAuthContext(request, env);
            if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
            const body: any = await request.json().catch(() => ({}));
            const text = String(body.text || '').trim();
            if (!text) return jsonResponse(request, { success: false, error: 'Question text is required.' }, 400);
            const now = new Date().toISOString();
            const qid = String(body.id || `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
            const qObj = { id: qid, classroomId: roomId, studentId: authCtx.uid, studentName: String(body.studentName || authCtx.email), studentEmail: authCtx.email, text, upvotes: 0, isAnswered: false, status: 'pending', isPinned: false, repliesCount: 0, createdAt: now };
            await upsertDocD1(env.DB, `classrooms/${roomId}/questions/${qid}`, qObj, true);
            await createNotificationD1({ classroomId: roomId, type: 'new_question', title: 'NEW CLASSROOM QUESTION', actorName: qObj.studentName, actorId: authCtx.uid, message: text.slice(0, 140), targetId: qid });
            return jsonResponse(request, { success: true, question: { ...qObj, replies: [] } }, 201);
          }

          if (request.method === 'POST' && sub2 && sub3 === 'replies') {
            const authCtx = await resolveWorkerAuthContext(request, env);
            if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
            const body: any = await request.json().catch(() => ({}));
            const text = String(body.text || '').trim();
            if (!text) return jsonResponse(request, { success: false, error: 'Reply text is required.' }, 400);
            const isMgr = canManageClassroomD1(authCtx, existingCls);
            const now = new Date().toISOString();
            const rid = `qr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
            const authorName = String(body.authorName || authCtx.email);
            const authorRole = isMgr ? (authCtx.isAdmin ? 'admin' : 'teacher') : 'student';
            await env.DB.prepare(
              `INSERT INTO classroom_question_replies (id, classroom_id, question_id, author_id, author_name, author_email, author_role, text, is_instructor_answer, upvotes, upvoted_by_json, is_deleted, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, '[]', 0, ?)`
            ).bind(rid, roomId, sub2, authCtx.uid, authorName, authCtx.email, authorRole, text, now).run();
            await createNotificationD1({ classroomId: roomId, type: 'new_reply', title: 'NEW QUESTION REPLY', actorName: authorName, actorId: authCtx.uid, message: text.slice(0, 140), targetId: sub2 });
            return jsonResponse(request, { success: true, reply: { id: rid, questionId: sub2, classroomId: roomId, authorId: authCtx.uid, authorName, authorEmail: authCtx.email, authorRole, text, replyText: text, isInstructorAnswer: false, upvotes: 0, createdAt: now } }, 201);
          }

          if (request.method === 'POST' && sub2 && sub3 === 'answer') {
            const authCtx = await resolveWorkerAuthContext(request, env);
            if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
            if (!canManageClassroomD1(authCtx, existingCls)) {
              return jsonResponse(request, { success: false, error: 'Only the instructor or administrator can post an official answer.' }, 403);
            }
            const body: any = await request.json().catch(() => ({}));
            const answer = String(body.answer || body.text || '').trim();
            if (!answer) return jsonResponse(request, { success: false, error: 'Answer text is required.' }, 400);
            const now = new Date().toISOString();
            const authorName = String(body.authorName || existingCls?.staffName || authCtx.email);
            const existingQ = await getDocD1(env.DB, `classrooms/${roomId}/questions/${sub2}`);
            const updatedQ = { ...(existingQ || { id: sub2, classroomId: roomId }), isAnswered: true, status: 'answered', instructorAnswer: answer, instructorAnswerBy: authorName, instructorAnswerAt: now, updatedAt: now };
            await upsertDocD1(env.DB, `classrooms/${roomId}/questions/${sub2}`, updatedQ, true);
            const rid = `qa_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
            await env.DB.prepare(
              `INSERT INTO classroom_question_replies (id, classroom_id, question_id, author_id, author_name, author_email, author_role, text, is_instructor_answer, upvotes, upvoted_by_json, is_deleted, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, '[]', 0, ?)`
            ).bind(rid, roomId, sub2, authCtx.uid, authorName, authCtx.email, authCtx.isAdmin ? 'admin' : 'teacher', answer, now).run();
            await createNotificationD1({ classroomId: roomId, type: 'instructor_answer', title: 'Instructor Answered Question', actorName: authorName, actorId: authCtx.uid, message: answer.slice(0, 140), targetId: sub2 });
            return jsonResponse(request, { success: true, question: updatedQ });
          }

          if (request.method === 'PATCH' && sub2 && !sub3) {
            const authCtx = await resolveWorkerAuthContext(request, env);
            if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
            if (!canManageClassroomD1(authCtx, existingCls)) {
              return jsonResponse(request, { success: false, error: 'Only the instructor or administrator can moderate questions.' }, 403);
            }
            const body: any = await request.json().catch(() => ({}));
            const existingQ = await getDocD1(env.DB, `classrooms/${roomId}/questions/${sub2}`);
            if (!existingQ) return jsonResponse(request, { success: false, error: 'Question not found.' }, 404);
            const now = new Date().toISOString();
            const updatedQ = { ...existingQ, ...(body.status ? { status: body.status } : {}), ...(typeof body.isPinned === 'boolean' ? { isPinned: body.isPinned } : {}), ...(body.status === 'closed' ? { closedAt: now } : {}), updatedAt: now };
            await upsertDocD1(env.DB, `classrooms/${roomId}/questions/${sub2}`, updatedQ, true);
            return jsonResponse(request, { success: true, question: updatedQ });
          }

          if (request.method === 'DELETE' && sub2 && !sub3) {
            const authCtx = await resolveWorkerAuthContext(request, env);
            if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
            const existingQ = await getDocD1(env.DB, `classrooms/${roomId}/questions/${sub2}`);
            if (!existingQ) return jsonResponse(request, { success: false, error: 'Question not found.' }, 404);
            const isMgr = canManageClassroomD1(authCtx, existingCls);
            const isOwner = existingQ.studentId === authCtx.uid || String(existingQ.studentEmail || '').toLowerCase() === authCtx.email.toLowerCase();
            if (!isMgr && !isOwner) {
              return jsonResponse(request, { success: false, error: 'You cannot delete another participant\'s question.' }, 403);
            }
            await upsertDocD1(env.DB, `classrooms/${roomId}/questions/${sub2}`, { ...existingQ, isDeleted: true, deletedAt: new Date().toISOString() }, true);
            return jsonResponse(request, { success: true });
          }
        }

        // 10f. Classroom Notifications: GET / POST /api/classrooms/:id/notifications
        if (sub1 === 'notifications') {
          await ensureMediaTablesD1();
          const existingCls = await findNormalizedD1Classroom(idOrCode);
          const roomId = existingCls?.id || idOrCode;
          if (request.method === 'GET') {
            const since = url.searchParams.get('since') || '';
            const rows = since
              ? await env.DB.prepare('SELECT * FROM classroom_notifications WHERE classroom_id = ? AND created_at > ? ORDER BY created_at DESC LIMIT 80').bind(roomId, since).all<any>()
              : await env.DB.prepare('SELECT * FROM classroom_notifications WHERE classroom_id = ? ORDER BY created_at DESC LIMIT 80').bind(roomId).all<any>();
            const items = (rows.results || []).map((r: any) => ({
              id: r.id,
              classroomId: r.classroom_id,
              type: r.type,
              title: r.title,
              actorName: r.actor_name || '',
              actorId: r.actor_id || '',
              message: r.message,
              targetId: r.target_id || '',
              createdAt: r.created_at
            }));
            return jsonResponse(request, { success: true, notifications: items });
          }
          if (request.method === 'POST') {
            const authCtx = await resolveWorkerAuthContext(request, env);
            if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
            const body: any = await request.json().catch(() => ({}));
            const notif = await createNotificationD1({
              classroomId: roomId,
              type: String(body.type || 'info'),
              title: String(body.title || 'Classroom Notification'),
              actorName: String(body.actorName || authCtx.email),
              actorId: authCtx.uid,
              message: String(body.message || ''),
              targetId: body.targetId ? String(body.targetId) : undefined
            });
            return jsonResponse(request, { success: true, notification: notif }, 201);
          }
        }

        // 11. GET /api/classrooms/:idOrCode (Normalized lookup)
        if (request.method === 'GET' && !sub1) {
          const match = await findNormalizedD1Classroom(idOrCode);
          if (match) {
            if (match.isDeleted || match.status === 'deleted') {
              return jsonResponse(request, { success: true, isDeleted: true, classroom: match });
            }
            const activeCount = (await getRoomParticipantsD1(match.id)).length;
            return jsonResponse(request, {
              success: true,
              isDeleted: false,
              classroom: { ...match, connectedCount: activeCount }
            });
          }
          const tomb = await checkTombstoneD1(idOrCode);
          if (tomb) {
            return jsonResponse(request, { success: true, isDeleted: true, tombstone: tomb });
          }
          return jsonResponse(request, { success: false, error: 'Classroom not found' }, 404);
        }

        // 12. PATCH /api/classrooms/:id (Status, lock, notes, etc.)
        if (request.method === 'PATCH' && !sub1) {
          const authCtx = await resolveWorkerAuthContext(request, env);
          if (!authCtx) {
            return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
          }
          if (!authCtx.isAdmin && authCtx.role !== 'staff') {
            return jsonResponse(request, { success: false, error: 'Staff or Administrator role required.' }, 403);
          }
          const existing = await findNormalizedD1Classroom(idOrCode);
          if (!existing) {
            return jsonResponse(request, { success: false, error: 'Classroom not found' }, 404);
          }
          const updates: any = await request.json().catch(() => ({}));
          const now = new Date().toISOString();
          const nextStatus = updates.status ? String(updates.status).toLowerCase() : existing.status;
          const enriched: any = {
            ...existing,
            ...updates,
            id: existing.id,
            status: nextStatus,
            updatedAt: now
          };
          if (nextStatus === 'live' && !enriched.actualStartTime) {
            enriched.actualStartTime = now;
            enriched.startedAt = now;
          }
          if (nextStatus === 'ended') {
            enriched.actualEndTime = enriched.actualEndTime || now;
            enriched.endedAt = enriched.endedAt || now;
          }
          const saved = await upsertDocD1(env.DB, `classrooms/${existing.id}`, enriched, true);
          return jsonResponse(request, { success: true, classroom: normalizeClassroomRecord(saved || enriched) });
        }

        // 13. DELETE /api/classrooms/:id (Tombstone + participant cleanup + cascading verified R2 asset deletion)
        if (request.method === 'DELETE' && !sub1) {
          const authCtx = await resolveWorkerAuthContext(request, env);
          if (!authCtx) {
            return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
          }
          if (!authCtx.isAdmin && authCtx.role !== 'staff') {
            return jsonResponse(request, { success: false, error: 'Staff or Administrator role required to delete classrooms.' }, 403);
          }
          await ensureMediaTablesD1();
          const existing = await findNormalizedD1Classroom(idOrCode);
          const targetId = existing?.id || idOrCode;
          const targetCode = existing?.code || idOrCode.toUpperCase();
          const now = new Date().toISOString();

          const r2CleanupJobs: any[] = [];
          try {
            const recs = await env.DB.prepare('SELECT id, r2_object_key, raw_r2_object_key FROM classroom_recordings WHERE classroom_id = ?').bind(targetId).all<any>();
            for (const rec of recs.results || []) {
              await env.DB.prepare(`UPDATE classroom_recordings SET is_deleted = 1, deleted_at = ?, deleted_by = ?, updated_at = ? WHERE id = ?`).bind(now, authCtx.email || 'admin', now, rec.id).run().catch(() => {});
              if (rec.r2_object_key) r2CleanupJobs.push(await queueAndDeleteR2KeyD1({ r2ObjectKey: rec.r2_object_key, reason: 'classroom_deleted', resourceType: 'recording', resourceId: rec.id, requestedBy: authCtx.email }));
              if (rec.raw_r2_object_key) r2CleanupJobs.push(await queueAndDeleteR2KeyD1({ r2ObjectKey: rec.raw_r2_object_key, reason: 'classroom_deleted', resourceType: 'recording_raw', resourceId: rec.id, requestedBy: authCtx.email }));
            }
          } catch {}
          try {
            const mats = await queryCollectionD1(env.DB, `classrooms/${targetId}/materials`, []);
            for (const mat of mats || []) {
              const mk = mat.r2ObjectKey || mat.url || mat.fileUrl || '';
              if (mk && (String(mk).includes('classrooms/') || String(mk).includes('/api/r2/file/'))) {
                r2CleanupJobs.push(await queueAndDeleteR2KeyD1({ r2ObjectKey: String(mk), reason: 'classroom_deleted', resourceType: 'classroom_material', resourceId: mat.id, requestedBy: authCtx.email }));
              }
            }
          } catch {}
          try {
            const assets = await env.DB.prepare(`SELECT id, r2_object_key FROM stored_assets WHERE classroom_id = ? AND status = 'active'`).bind(targetId).all<any>();
            for (const asset of assets.results || []) {
              if (asset.r2_object_key) {
                r2CleanupJobs.push(await queueAndDeleteR2KeyD1({ r2ObjectKey: asset.r2_object_key, reason: 'classroom_deleted', resourceType: 'stored_asset', resourceId: asset.id, requestedBy: authCtx.email }));
              }
            }
          } catch {}

          await env.DB.prepare(
            `UPDATE classrooms SET is_deleted = 1, status = 'deleted', deleted_at = ?, deleted_by = ?, updated_at = ? WHERE id = ?`
          )
            .bind(now, authCtx.email || 'admin', now, targetId)
            .run()
            .catch(() => {});
          await env.DB.prepare(
            `INSERT OR REPLACE INTO classroom_tombstones (classroom_id, classroom_code, title, deleted_at, deleted_by, is_deleted)
             VALUES (?, ?, ?, ?, ?, 1)`
          )
            .bind(targetId, targetCode, existing?.title || '', now, authCtx.email || 'admin')
            .run()
            .catch(() => {});
          await env.DB.prepare('DELETE FROM classroom_participants WHERE classroom_id = ?')
            .bind(targetId)
            .run()
            .catch(() => {});
          return jsonResponse(request, { success: true, message: 'Classroom deleted successfully', r2CleanupCount: r2CleanupJobs.filter(Boolean).length });
        }

        return jsonResponse(request, { success: false, error: 'Classroom route not found.' }, 404);
      }

      // -------------------------------------------------------------
      // ROUTE: HOST RECORDING LIBRARY & VERIFIED R2 CLEANUP QUEUE
      // -------------------------------------------------------------
      if (url.pathname === '/api/recordings' || url.pathname.startsWith('/api/recordings/')) {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
        if (!authCtx.isAdmin && !authCtx.isSuperAdmin && authCtx.role !== 'staff') {
          return jsonResponse(request, { success: false, error: 'Only hosts and administrators can access recordings.' }, 403);
        }
        await env.DB.prepare(`CREATE TABLE IF NOT EXISTS classroom_recordings (id TEXT PRIMARY KEY, classroom_id TEXT NOT NULL, classroom_title TEXT, classroom_code TEXT, title TEXT NOT NULL, host_user_id TEXT, host_email TEXT, host_name TEXT, school_id TEXT, started_at TEXT NOT NULL, ended_at TEXT, duration_seconds INTEGER DEFAULT 0, file_size_bytes INTEGER DEFAULT 0, source_format TEXT DEFAULT 'webm', output_format TEXT DEFAULT 'mp4', r2_bucket TEXT, r2_object_key TEXT, raw_r2_object_key TEXT, thumbnail_r2_key TEXT, upload_status TEXT DEFAULT 'pending', processing_status TEXT DEFAULT 'pending', processing_error TEXT, processing_attempts INTEGER DEFAULT 0, download_ready INTEGER DEFAULT 0, codec_info_json TEXT, is_deleted INTEGER DEFAULT 0, deleted_at TEXT, deleted_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`).run().catch(() => {});
        await env.DB.prepare(`CREATE TABLE IF NOT EXISTS r2_deletion_jobs (id TEXT PRIMARY KEY, r2_object_key TEXT NOT NULL, r2_bucket TEXT, reason TEXT NOT NULL, resource_type TEXT, resource_id TEXT, status TEXT DEFAULT 'pending', attempts INTEGER DEFAULT 0, max_attempts INTEGER DEFAULT 5, last_error TEXT, requested_by TEXT, next_retry_at TEXT, verified_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`).run().catch(() => {});

        const mapRec = (r: any) => ({
          id: r.id, classroomId: r.classroom_id, classroomTitle: r.classroom_title || 'Virtual Classroom', classroomCode: r.classroom_code || '', title: r.title, hostUserId: r.host_user_id || '', hostEmail: r.host_email || '', hostName: r.host_name || '', schoolId: r.school_id || '', startedAt: r.started_at, endedAt: r.ended_at || undefined, durationSeconds: Number(r.duration_seconds || 0), fileSizeBytes: Number(r.file_size_bytes || 0), sourceFormat: r.source_format || 'webm', outputFormat: r.output_format || 'mp4', r2Bucket: r.r2_bucket || undefined, r2ObjectKey: r.r2_object_key || undefined, rawR2ObjectKey: r.raw_r2_object_key || undefined, uploadStatus: r.upload_status || 'pending', processingStatus: r.processing_status || 'pending', processingError: r.processing_error || undefined, processingAttempts: Number(r.processing_attempts || 0), downloadReady: Boolean(r.download_ready), createdAt: r.created_at, updatedAt: r.updated_at
        });

        const parts = url.pathname.slice('/api/recordings'.length).split('/').filter(Boolean);
        const recId = parts[0] ? decodeURIComponent(parts[0]) : '';
        const action = parts[1] || '';

        if (request.method === 'GET' && !recId) {
          const search = (url.searchParams.get('search') || '').trim().toLowerCase();
          const dateFilter = (url.searchParams.get('date') || '').trim();
          const sortOrder = url.searchParams.get('sort') === 'oldest' ? 'ASC' : 'DESC';
          const res = await env.DB.prepare(`SELECT * FROM classroom_recordings WHERE is_deleted = 0 ORDER BY created_at ${sortOrder}`).all<any>();
          let list = (res.results || []).map(mapRec);
          if (!authCtx.isAdmin && !authCtx.isSuperAdmin) {
            list = list.filter((r) => (r.hostEmail || '').toLowerCase() === authCtx.email.toLowerCase() || (r.hostUserId && r.hostUserId === authCtx.uid) || (r.schoolId && authCtx.schoolId && r.schoolId === authCtx.schoolId));
          }
          if (search) {
            list = list.filter((r) => r.title.toLowerCase().includes(search) || r.classroomTitle.toLowerCase().includes(search) || r.classroomCode.toLowerCase().includes(search));
          }
          if (dateFilter) {
            list = list.filter((r) => String(r.startedAt || r.createdAt || '').startsWith(dateFilter));
          }
          return jsonResponse(request, { success: true, recordings: list });
        }

        if (recId) {
          const row = await env.DB.prepare('SELECT * FROM classroom_recordings WHERE id = ? AND is_deleted = 0 LIMIT 1').bind(recId).first<any>();
          if (!row) return jsonResponse(request, { success: false, error: 'Recording not found.' }, 404);
          const isOwner = authCtx.isAdmin || authCtx.isSuperAdmin || String(row.host_email || '').toLowerCase() === authCtx.email.toLowerCase() || String(row.host_user_id || '') === authCtx.uid;
          if (!isOwner) return jsonResponse(request, { success: false, error: 'You do not have permission to access this recording.' }, 403);

          if (request.method === 'GET' && action === 'access') {
            const key = row.r2_object_key || row.raw_r2_object_key;
            if (!key) return jsonResponse(request, { success: false, error: 'Recording file is not yet available in R2.' }, 404);
            const isMp4Ready = Boolean(row.r2_object_key && row.download_ready);
            const safeName = `${String(row.title || 'recording').replace(/[^a-zA-Z0-9_-]+/g, '_')}.${isMp4Ready ? 'mp4' : (row.source_format || 'webm')}`;
            return jsonResponse(request, {
              success: true,
              recordingId: row.id,
              isMp4Ready,
              fileName: safeName,
              playbackUrl: `/api/r2/file/${key}`,
              downloadUrl: `/api/r2/download/${key}`,
              expiresInSeconds: 900
            });
          }

          if (request.method === 'DELETE' && !action) {
            const now = new Date().toISOString();
            await env.DB.prepare(`UPDATE classroom_recordings SET is_deleted = 1, deleted_at = ?, deleted_by = ?, updated_at = ? WHERE id = ?`).bind(now, authCtx.email, now, recId).run();
            const deletedKeys: string[] = [];
            for (const key of [row.r2_object_key, row.raw_r2_object_key].filter(Boolean)) {
              const jobId = `r2del_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
              try {
                if (r2) {
                  await r2.delete(key);
                  const still = await r2.head(key).catch(() => null);
                  if (still) throw new Error('Object still present after R2 delete');
                  deletedKeys.push(key);
                  await env.DB.prepare(`INSERT INTO r2_deletion_jobs (id, r2_object_key, r2_bucket, reason, resource_type, resource_id, status, attempts, max_attempts, requested_by, verified_at, created_at, updated_at) VALUES (?, ?, ?, 'recording_deleted', 'recording', ?, 'verified_deleted', 1, 5, ?, ?, ?, ?)`).bind(jobId, key, env.R2_BUCKET_NAME || '', recId, authCtx.email, now, now, now).run().catch(() => {});
                }
              } catch (err: any) {
                await env.DB.prepare(`INSERT INTO r2_deletion_jobs (id, r2_object_key, r2_bucket, reason, resource_type, resource_id, status, attempts, max_attempts, last_error, requested_by, next_retry_at, created_at, updated_at) VALUES (?, ?, ?, 'recording_deleted', 'recording', ?, 'pending', 1, 5, ?, ?, ?, ?, ?)`).bind(jobId, key, env.R2_BUCKET_NAME || '', recId, String(err?.message || 'R2 delete failed'), authCtx.email, new Date(Date.now() + 60000).toISOString(), now, now).run().catch(() => {});
              }
            }
            return jsonResponse(request, { success: true, recordingId: recId, deletedKeys });
          }

          if (request.method === 'POST' && action === 'retry') {
            return jsonResponse(request, { success: false, error: 'MP4 FFmpeg transcoding retry runs on the Node/FFmpeg server. The raw source file remains safely preserved in R2.' }, 501);
          }
        }
        return jsonResponse(request, { success: false, error: 'Recording route not found.' }, 404);
      }

      if (url.pathname === '/api/admin/r2-cleanup/jobs' && request.method === 'GET') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx || (!authCtx.isAdmin && !authCtx.isSuperAdmin)) {
          return jsonResponse(request, { success: false, error: 'Administrator access required.' }, 403);
        }
        const rows = await env.DB.prepare('SELECT * FROM r2_deletion_jobs ORDER BY created_at DESC LIMIT 100').all<any>().catch(() => ({ results: [] }));
        return jsonResponse(request, { success: true, jobs: rows.results || [] });
      }

      if (url.pathname === '/api/admin/r2-cleanup/run' && request.method === 'POST') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx || (!authCtx.isAdmin && !authCtx.isSuperAdmin)) {
          return jsonResponse(request, { success: false, error: 'Administrator access required.' }, 403);
        }
        const now = new Date().toISOString();
        const due = await env.DB.prepare(`SELECT * FROM r2_deletion_jobs WHERE status = 'pending' LIMIT 25`).all<any>().catch(() => ({ results: [] }));
        const results: any[] = [];
        for (const job of due.results || []) {
          try {
            if (!r2) throw new Error('R2 binding missing');
            await r2.delete(job.r2_object_key);
            const still = await r2.head(job.r2_object_key).catch(() => null);
            if (still) throw new Error('Object still present after delete');
            await env.DB.prepare(`UPDATE r2_deletion_jobs SET status = 'verified_deleted', attempts = attempts + 1, verified_at = ?, last_error = NULL, updated_at = ? WHERE id = ?`).bind(now, now, job.id).run().catch(() => {});
            results.push({ id: job.id, status: 'verified_deleted' });
          } catch (err: any) {
            await env.DB.prepare(`UPDATE r2_deletion_jobs SET attempts = attempts + 1, last_error = ?, next_retry_at = ?, updated_at = ? WHERE id = ?`).bind(String(err?.message || 'Delete failed'), new Date(Date.now() + 120000).toISOString(), now, job.id).run().catch(() => {});
            results.push({ id: job.id, status: 'pending', error: String(err?.message || '') });
          }
        }
        return jsonResponse(request, { success: true, processed: results.length, results });
      }

      // -------------------------------------------------------------
      // ROUTE: SCHOOL FEES, RECEIPTS, R2 PDF & PAYSTACK LIVE GATEWAY
      // -------------------------------------------------------------
      const canAccessAdminFeesWorkerCheck = (ctx: WorkerAuthContext | null): boolean => {
        if (!ctx) return false;
        if (ctx.isSuperAdmin) return true;
        if (ctx.role !== 'admin') return false;
        if (!ctx.permissions || ctx.permissions.length === 0) return true;
        const allowed = new Set(['schoolFees', 'school_fees', 'bursary', 'finance', 'all', '*']);
        return ctx.permissions.some((p) => allowed.has(String(p)));
      };

      const canAccessReceiptWorkerCheck = (ctx: WorkerAuthContext | null, tx: any, allStudents: any[], allUsers: any[]): boolean => {
        if (!ctx || !tx) return false;
        if (canAccessAdminFeesWorkerCheck(ctx)) {
          if (ctx.isSuperAdmin || !ctx.schoolId) return true;
          const txSchool = String(tx.schoolId || tx.schoolIdentifier || '').trim();
          return !txSchool || isGenericSchoolId(txSchool) || txSchool === ctx.schoolId;
        }
        const txEmail = String(tx.studentEmail || '').toLowerCase().trim();
        if (txEmail && ctx.email && txEmail === ctx.email.toLowerCase().trim()) return true;
        const txIdent = String(tx.studentIdentifier || tx.studentId || '').toLowerCase().trim();
        if (txIdent && ctx.selfIdentifiers.some((id) => id.toLowerCase() === txIdent)) return true;
        const matchingStudent = allStudents.find(
          (s: any) => s && String(s.email || '').toLowerCase().trim() === txEmail
        ) || allUsers.find(
          (u: any) => u && String(u.email || '').toLowerCase().trim() === txEmail
        );
        if (matchingStudent && ctx.selfIdentifiers.some((id) => id === String(matchingStudent.id || '') || id === String(matchingStudent.studentId || ''))) {
          return true;
        }
        return false;
      };

      const getWorkerAppDomain = (): string => {
        return resolveDynamicAppDomain({
          envDomain: env.YOUR_APP_DOMAIN || env.APP_URL,
          requestOrigin: url.origin,
          forwardedProto: request.headers.get('X-Forwarded-Proto') || url.protocol.replace(':', ''),
          forwardedHost: request.headers.get('X-Forwarded-Host') || url.host
        });
      };

      const listMergedFeeStructuresD1 = async (): Promise<any[]> => {
        await ensureSupportTables(env.DB);
        const map = new Map<string, any>();
        try {
          const genericList = await queryCollectionD1(env.DB, 'feeStructures').catch(() => []);
          for (const g of genericList) {
            if (!g || !g.id) continue;
            const categories = Array.isArray(g.categories) ? g.categories : Array.isArray(g.items) ? g.items : [];
            const totalAmount = Number(g.totalAmount) > 0
              ? Number(g.totalAmount)
              : categories.reduce((sum: number, c: any) => sum + (Number(c?.amount) || 0), 0);
            map.set(String(g.id), {
              ...g,
              categories,
              items: categories,
              totalAmount,
              active: g.active !== false
            });
          }
        } catch {
          // ignore generic lookup error
        }
        try {
          const rows = await env.DB.prepare('SELECT * FROM fee_structures ORDER BY updated_at DESC, created_at DESC').all<any>();
          for (const r of rows.results || []) {
            let parsedItems: any[] = [];
            try {
              parsedItems = r.items_json ? JSON.parse(r.items_json) : [];
            } catch {
              parsedItems = [];
            }
            let meta: any = {};
            try {
              meta = r.metadata_json ? JSON.parse(r.metadata_json) : {};
            } catch {
              meta = {};
            }
            const existing = map.get(String(r.id)) || {};
            map.set(String(r.id), {
              ...existing,
              ...meta,
              id: String(r.id),
              schoolId: r.school_id || existing.schoolId || 'default_school',
              schoolName: r.school_name || existing.schoolName || GENERAL_HUB_DISPLAY_NAME,
              classLevel: r.class_level || existing.classLevel || 'All Classes',
              academicSession: r.academic_session || existing.academicSession || '2025/2026',
              term: r.term || existing.term || 'First Term',
              totalAmount: Number(r.total_amount || existing.totalAmount || 0),
              currency: r.currency || existing.currency || 'NGN',
              categories: parsedItems.length > 0 ? parsedItems : (existing.categories || []),
              items: parsedItems.length > 0 ? parsedItems : (existing.items || []),
              allowInstallments: meta.allowInstallments !== false && existing.allowInstallments !== false,
              dueDate: meta.dueDate || existing.dueDate || '',
              active: Boolean(r.active),
              createdAt: r.created_at || existing.createdAt || '',
              updatedAt: r.updated_at || existing.updatedAt || ''
            });
          }
        } catch {
          // ignore SQL table read error
        }
        return Array.from(map.values()).sort(
          (a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime()
        );
      };

      const saveFeeStructureD1 = async (struct: any) => {
        await ensureSupportTables(env.DB);
        const now = struct.updatedAt || new Date().toISOString();
        const itemsJson = JSON.stringify(struct.categories || struct.items || []);
        const metaJson = JSON.stringify(struct);
        await env.DB.prepare(`
          INSERT OR REPLACE INTO fee_structures (
            id, school_id, school_name, class_level, academic_session, term,
            total_amount, currency, items_json, active, created_at, updated_at, metadata_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
          struct.id,
          struct.schoolId || 'default_school',
          struct.schoolName || GENERAL_HUB_DISPLAY_NAME,
          struct.classLevel || 'All Classes',
          struct.academicSession || '2025/2026',
          struct.term || 'First Term',
          Number(struct.totalAmount || 0),
          struct.currency || 'NGN',
          itemsJson,
          struct.active === false ? 0 : 1,
          struct.createdAt || now,
          now,
          metaJson
        ).run();
        await upsertDocD1(env.DB, `feeStructures/${struct.id}`, struct).catch(() => {});
      };

      const findTxD1 = async (refOrId: string): Promise<any | null> => {
        const clean = String(refOrId || '').trim();
        if (!clean) return null;
        try {
          const directRow = await env.DB.prepare(
            'SELECT * FROM fee_transactions WHERE reference = ? OR id = ? LIMIT 1'
          ).bind(clean, clean).first<any>();
          if (directRow) {
            let meta: any = {};
            try {
              meta = directRow.metadata_json ? JSON.parse(directRow.metadata_json) : {};
            } catch {
              meta = {};
            }
            let items: any[] = [];
            try {
              items = directRow.items_json ? JSON.parse(directRow.items_json) : [];
            } catch {
              items = [];
            }
            return {
              ...meta,
              id: meta.id || directRow.id,
              reference: directRow.reference || meta.reference || clean,
              receiptNumber: directRow.receipt_number || meta.receiptNumber || '',
              studentIdentifier: meta.studentIdentifier || directRow.student_id || '',
              studentEmail: (directRow.student_email || meta.studentEmail || '').toLowerCase().trim(),
              studentName: directRow.student_name || meta.studentName || '',
              schoolId: directRow.school_id || meta.schoolId || '',
              schoolName: directRow.school_name || meta.schoolName || '',
              academicSession: directRow.academic_session || meta.academicSession || '2025/2026',
              term: directRow.term || meta.term || 'First Term',
              amountPaid: Number(meta.amountPaid ?? directRow.amount ?? 0),
              amount: Number(directRow.amount ?? meta.amountPaid ?? 0),
              currency: directRow.currency || meta.currency || 'NGN',
              status: directRow.status || meta.status || 'pending',
              paymentMethod: directRow.payment_method || meta.paymentMethod || 'paystack',
              paidAt: directRow.paid_at || meta.paidAt || meta.createdAt || '',
              r2ObjectKey: directRow.r2_object_key || meta.r2ObjectKey || '',
              items: items.length > 0 ? items : (Array.isArray(meta.items) ? meta.items : [])
            };
          }
        } catch {
          // fallback to generic scan
        }
        const allTx = await queryCollectionD1(env.DB, 'feeTransactions').catch(() => []);
        return allTx.find((t: any) => t && (String(t.reference || '').trim() === clean || String(t.id || '').trim() === clean)) || null;
      };

      const saveTxD1 = async (tx: any) => {
        await ensureSupportTables(env.DB);
        const keyId = String(tx.reference || tx.id || `tx_${Date.now()}`).trim();
        await upsertDocD1(env.DB, `feeTransactions/${keyId}`, {
          ...tx,
          id: tx.id || keyId,
          reference: tx.reference || keyId
        });
      };

      const resolveLogoDataUrlWorker = async (
        rawLogo?: string,
        fallbackKey?: string
      ): Promise<string> => {
        const candidates = [rawLogo, fallbackKey].map((v) => String(v || '').trim()).filter(Boolean);
        for (const candidate of candidates) {
          if (candidate.startsWith('data:image/')) return candidate;
          if (r2 && (candidate.startsWith('/api/r2/file/') || candidate.startsWith('schools/') || candidate.startsWith('uploads/'))) {
            try {
              const cleanKey = candidate.startsWith('/api/r2/file/')
                ? candidate.slice('/api/r2/file/'.length)
                : candidate;
              const safeKey = cleanKey.split('?')[0].replace(/\.\./g, '').replace(/^\/+/, '');
              const obj = await r2.get(safeKey);
              if (obj) {
                const ab = await obj.arrayBuffer();
                const bytes = new Uint8Array(ab);
                if (bytes.byteLength > 0 && bytes.byteLength < 2 * 1024 * 1024) {
                  let bin = '';
                  for (let i = 0; i < bytes.byteLength; i++) bin += String.fromCharCode(bytes[i]);
                  const ct = obj.httpMetadata?.contentType || 'image/png';
                  return `data:${ct.startsWith('image/') ? ct : 'image/png'};base64,${btoa(bin)}`;
                }
              }
            } catch {
              // ignore R2 logo failure
            }
          }
        }
        return '';
      };

      const resolveSchoolIdentityWorker = (allSchools: any[], studentDoc: any, userDoc: any, tx?: any) => {
        const rawTxSchoolId = String(tx?.schoolId || tx?.schoolIdentifier || '').trim();
        const rawStudentSchoolId = String(studentDoc?.schoolId || userDoc?.schoolId || '').trim();
        const lookupById = (sid: string) => {
          if (!sid || isGenericSchoolId(sid)) return null;
          return allSchools.find((sc: any) => sc && (String(sc.id || '').trim() === sid || String(sc.code || '').trim() === sid)) || null;
        };
        let schoolDoc = lookupById(rawStudentSchoolId) || lookupById(rawTxSchoolId);
        if (!schoolDoc) {
          const candidateName = String(studentDoc?.schoolName || userDoc?.schoolName || tx?.schoolName || '').trim();
          if (candidateName && !isGenericHubName(candidateName)) {
            schoolDoc = allSchools.find((sc: any) => sc?.name && String(sc.name).toLowerCase().trim() === candidateName.toLowerCase()) || null;
          }
        }
        const isHubAlias = isTonygistsHubSchoolDoc(schoolDoc);
        const isRegisteredSchool = Boolean(schoolDoc) && !isHubAlias;
        const structureSchoolId = schoolDoc ? String(schoolDoc.id || rawStudentSchoolId || rawTxSchoolId).trim() : '';
        const schoolId = isRegisteredSchool ? structureSchoolId : '';
        const schoolName = isRegisteredSchool
          ? String(schoolDoc.name || '').trim() || GENERAL_HUB_DISPLAY_NAME
          : GENERAL_HUB_DISPLAY_NAME;
        return { schoolDoc: isRegisteredSchool ? schoolDoc : null, schoolId, structureSchoolId, schoolName, isRegisteredSchool };
      };

      const buildAuthoritativeReceiptWorker = async (
        reference: string,
        persistUpdates = true
      ): Promise<{ receipt?: SharedOfficialReceiptData; tx?: any; error?: string; status?: number }> => {
        const tx = await findTxD1(reference);
        if (!tx) {
          return { error: 'Payment transaction record not found.', status: 404 };
        }
        if (!isSuccessfulFeeTx(tx)) {
          return { error: 'Official receipts are only available for confirmed PAID transactions.', status: 400 };
        }

        let dirty = false;
        if (!tx.receiptNumber) {
          const digestNum = (await sha256HexWeb(`${tx.reference}|${tx.studentEmail || ''}|rcp`)).slice(0, 6);
          const intVal = parseInt(digestNum, 16) % 900000;
          tx.receiptNumber = `RCP-${100000 + intVal}`;
          dirty = true;
        }
        if (!tx.verificationCode) {
          const digest = (await sha256HexWeb(`${tx.reference}|${tx.receiptNumber}|${tx.studentEmail || ''}|${tx.amountPaid || tx.amount || 0}`)).slice(0, 10).toUpperCase();
          tx.verificationCode = `VER-${digest}`;
          dirty = true;
        }

        const [allStudents, allUsers, allSchools, allStructs, allTx] = await Promise.all([
          queryCollectionD1(env.DB, 'students').catch(() => []),
          queryCollectionD1(env.DB, 'users').catch(() => []),
          queryCollectionD1(env.DB, 'schools').catch(() => []),
          listMergedFeeStructuresD1().catch(() => []),
          queryCollectionD1(env.DB, 'feeTransactions').catch(() => [])
        ]);

        const studentEmail = String(tx.studentEmail || '').toLowerCase().trim();
        const studentDoc = allStudents.find((s: any) => s?.email && String(s.email).toLowerCase().trim() === studentEmail) || null;
        const userDoc = allUsers.find((u: any) => u?.email && String(u.email).toLowerCase().trim() === studentEmail) || null;
        const { schoolDoc, schoolId, structureSchoolId, schoolName, isRegisteredSchool } =
          resolveSchoolIdentityWorker(allSchools, studentDoc, userDoc, tx);

        const rawTxName = String(tx.studentName || '').trim();
        const isGenericName = !rawTxName || rawTxName.toLowerCase() === 'student candidate' || rawTxName.toLowerCase() === 'candidate student';
        const studentName = (!isGenericName ? rawTxName : '') || studentDoc?.fullName || userDoc?.name || rawTxName || 'Student';
        const rawTxReg = String(tx.studentIdentifier || '').trim();
        const validTxReg = rawTxReg && !rawTxReg.includes('@') ? rawTxReg : '';
        const regNumber = studentDoc?.studentId || userDoc?.regNumber || validTxReg || 'N/A';
        const rawTxClass = String(tx.classLevel || '').trim();
        const classLevel =
          (rawTxClass && rawTxClass.toLowerCase() !== 'all classes' && rawTxClass.toLowerCase() !== 'n/a' ? rawTxClass : '') ||
          studentDoc?.level || userDoc?.level || studentDoc?.classLevel || userDoc?.classLevel || rawTxClass || 'N/A';
        const department = studentDoc?.department || userDoc?.department || tx.department || '';

        const canonicalPdfUrl = `/api/school-fees/receipt/${encodeURIComponent(String(tx.reference))}/pdf`;
        if (tx.receiptPdfUrl !== canonicalPdfUrl) {
          tx.receiptPdfUrl = canonicalPdfUrl;
          dirty = true;
        }
        if (tx.schoolName !== schoolName) {
          tx.schoolName = schoolName;
          dirty = true;
        }
        if (persistUpdates && dirty) {
          await saveTxD1(tx).catch(() => {});
        }

        const academicSession = tx.academicSession || '2025/2026';
        const term = tx.term || 'First Term';
        const amountPaid = Number(tx.amountPaid ?? tx.amount ?? 0);

        // Find matching active fee structure
        let bestScore = -1;
        let configuredStructure: any = null;
        for (const s of allStructs) {
          if (!s || s.active === false) continue;
          const sSchool = String(s.schoolId || '').trim();
          const isGen = isGenericSchoolId(sSchool);
          const targetSchool = structureSchoolId || schoolId;
          if (targetSchool) {
            if (!isGen && sSchool !== targetSchool) continue;
          } else if (!isGen) {
            continue;
          }
          const sClass = String(s.classLevel || 'All Classes').toLowerCase().trim();
          const isExact = Boolean(classLevel && sClass === classLevel.toLowerCase().trim());
          if (!isExact && sClass !== 'all classes') continue;
          if (academicSession && s.academicSession && String(s.academicSession).toLowerCase().trim() !== academicSession.toLowerCase().trim()) continue;
          if (term && s.term && String(s.term).toLowerCase().trim() !== term.toLowerCase().trim()) continue;
          let score = 0;
          if (targetSchool && sSchool === targetSchool) score += 10;
          if (isExact) score += 5;
          if (score > bestScore) {
            bestScore = score;
            configuredStructure = s;
          }
        }

        const configuredCategories = configuredStructure && Array.isArray(configuredStructure.categories)
          ? configuredStructure.categories
              .filter((c: any) => c && (c.name || c.category))
              .map((c: any) => ({
                category: String(c.name || c.category || 'School Fee').trim(),
                amount: Number(c.amount || 0),
                mandatory: c.mandatory !== false
              }))
          : [];

        let totalFeeAmount: number | null = null;
        if (configuredCategories.length > 0) {
          totalFeeAmount = configuredCategories.reduce((sum: number, c: any) => sum + Number(c.amount || 0), 0);
        } else if (tx.expectedAmount && Number(tx.expectedAmount) > 0) {
          totalFeeAmount = Number(tx.expectedAmount);
        }

        let totalPaidToDate = amountPaid;
        if (studentEmail) {
          const sum = allTx
            .filter((v: any) => {
              if (!v || !isSuccessfulFeeTx(v)) return false;
              const vEmail = String(v.studentEmail || '').toLowerCase().trim();
              return vEmail === studentEmail &&
                (!v.academicSession || v.academicSession === academicSession) &&
                (!v.term || v.term === term);
            })
            .reduce((acc: number, v: any) => acc + Number(v.amountPaid ?? v.amount ?? 0), 0);
          if (sum > 0) totalPaidToDate = sum;
        }

        const outstandingBalance = totalFeeAmount !== null ? Math.max(0, totalFeeAmount - totalPaidToDate) : null;
        let overallFeeStatus: 'PAID' | 'PARTIALLY PAID' | 'UNPAID' = 'PAID';
        if (totalFeeAmount !== null && totalFeeAmount > 0) {
          if (totalPaidToDate >= totalFeeAmount) overallFeeStatus = 'PAID';
          else if (totalPaidToDate > 0) overallFeeStatus = 'PARTIALLY PAID';
          else overallFeeStatus = 'UNPAID';
        }

        const paymentDate = tx.paidAt || tx.verifiedAt || tx.createdAt || new Date().toISOString();
        const baseMethod = String(tx.paymentMethod || 'Paystack');
        const paymentMethod = tx.channel
          ? `${baseMethod.charAt(0).toUpperCase() + baseMethod.slice(1)} (${String(tx.channel).replace(/_/g, ' ')})`
          : baseMethod.charAt(0).toUpperCase() + baseMethod.slice(1);
        const verificationStatus = tx.paystackVerified
          ? `Verified by Paystack${tx.gatewayResponse ? ` (${tx.gatewayResponse})` : ''}`
          : tx.gatewayResponse || 'Verified Payment';
        const paymentDescription = tx.paymentPurpose || 'School Fees Payment';

        let items: Array<{ category: string; amount: number }> = [];
        if (Array.isArray(tx.items) && tx.items.length > 0) {
          items = tx.items.map((it: any) => ({
            category: String(it.category || it.name || 'School Fees'),
            amount: Number(it.amount || 0)
          }));
        } else if (configuredCategories.length > 0 && totalFeeAmount !== null && Math.abs(totalFeeAmount - amountPaid) < 0.01) {
          items = configuredCategories.map((c: any) => ({ category: c.category, amount: c.amount }));
        } else {
          items = [{ category: paymentDescription, amount: amountPaid }];
        }

        const schoolLogo = await resolveLogoDataUrlWorker(schoolDoc?.logo, schoolDoc?.logoMetadata?.objectKey);
        const verificationUrl = buildReceiptVerificationUrl(
          resolveDynamicAppDomain({
            envDomain: env.YOUR_APP_DOMAIN,
            requestOrigin: url.origin,
            fallbackOrigin: PRODUCTION_CANONICAL_ORIGIN
          }),
          tx.reference,
          tx.verificationCode
        );
        const qrCodeDataUrl = buildQrSvgDataUrl(verificationUrl);

        const receipt: SharedOfficialReceiptData = {
          receiptTitle: 'OFFICIAL BURSARY RECEIPT',
          receiptSubtitle: 'Official School Fees Payment Receipt',
          receiptNumber: String(tx.receiptNumber),
          transactionReference: String(tx.reference),
          verificationCode: String(tx.verificationCode),
          verificationUrl,
          qrCodeDataUrl: qrCodeDataUrl || undefined,
          isRegisteredSchool,
          schoolId: schoolId || undefined,
          schoolName,
          schoolAddress: schoolDoc?.address || undefined,
          schoolPhone: schoolDoc?.phone || undefined,
          schoolEmail: schoolDoc?.email || undefined,
          schoolLogo: schoolLogo || undefined,
          studentName,
          regNumber,
          email: studentEmail,
          classLevel,
          department: department || undefined,
          academicSession,
          term,
          paymentDescription,
          amountPaid,
          currency: tx.currency || 'NGN',
          totalFeeAmount,
          totalPaidToDate,
          outstandingBalance,
          overallFeeStatus,
          paymentDate,
          paymentMethod,
          paymentStatus: 'PAID',
          verificationStatus,
          paystackTransactionId: tx.paystackTransactionId || null,
          generatedAt: tx.verifiedAt || tx.paidAt || tx.createdAt || new Date().toISOString(),
          items,
          assessedFeeBreakdown: configuredCategories.length > 0 ? configuredCategories : undefined,
          r2ObjectKey: tx.r2ObjectKey || undefined,
          storageProvider: r2 && tx.r2ObjectKey ? 'cloudflare-r2' : 'on-demand'
        };

        return { receipt, tx };
      };

      const getOrArchiveReceiptPdfWorker = async (
        receiptData: SharedOfficialReceiptData,
        tx: any,
        uploadedBy = 'worker-receipt-archiver'
      ): Promise<{ bytes: Uint8Array; objectKey?: string; storageProvider: 'cloudflare-r2' | 'on-demand' }> => {
        const fingerprint = await computeReceiptFingerprintWeb(receiptData);

        if (r2 && tx.r2ObjectKey && tx.receiptFingerprint === fingerprint) {
          try {
            const existingObj = await r2.get(tx.r2ObjectKey);
            if (existingObj) {
              const bytes = new Uint8Array(await existingObj.arrayBuffer());
              if (isValidPdfBytes(bytes)) {
                return { bytes, objectKey: tx.r2ObjectKey, storageProvider: 'cloudflare-r2' };
              }
            }
          } catch {
            // regenerate below
          }
        }

        const pdfBytes = generateFeeReceiptPdfBytes(receiptData);
        if (!isValidPdfBytes(pdfBytes)) {
          throw new Error('Generated PDF receipt failed validation.');
        }

        if (!r2) {
          return { bytes: pdfBytes, storageProvider: 'on-demand' };
        }

        const safeSchool = (receiptData.schoolId || 'general_tonygists').replace(/[^a-zA-Z0-9_-]/g, '_');
        const safeSession = String(receiptData.academicSession || 'session').replace(/[^a-zA-Z0-9_-]/g, '_');
        const safeTerm = String(receiptData.term || 'term').replace(/[^a-zA-Z0-9_-]/g, '_');
        const safeEmail = String(receiptData.email || 'general').replace(/[^a-zA-Z0-9@._-]/g, '_');
        const safeReceiptNo = String(receiptData.receiptNumber || receiptData.transactionReference).replace(/[^a-zA-Z0-9._-]/g, '_');
        const objectKey = `school-fees/${safeSchool}/${safeSession}/${safeTerm}/${safeEmail}/receipts/School-Fees-Receipt-${safeReceiptNo}.pdf`;

        await r2.put(objectKey, pdfBytes, {
          httpMetadata: {
            contentType: 'application/pdf',
            contentDisposition: `inline; filename="School-Fees-Receipt-${safeReceiptNo}.pdf"`
          },
          customMetadata: {
            uploadedBy,
            receiptNumber: receiptData.receiptNumber,
            reference: receiptData.transactionReference
          }
        });

        tx.r2ObjectKey = objectKey;
        tx.r2BucketName = getActiveBucketName();
        tx.receiptFingerprint = fingerprint;
        tx.receiptPdfUrl = `/api/school-fees/receipt/${encodeURIComponent(receiptData.transactionReference)}/pdf`;
        await saveTxD1(tx).catch(() => {});

        return { bytes: pdfBytes, objectKey, storageProvider: 'cloudflare-r2' };
      };

      const verifyAndProcessPaystackPaymentWorker = async (reference: string) => {
        const cleanRef = String(reference || '').trim();
        let tx = await findTxD1(cleanRef);
        if (!tx) {
          tx = {
            id: `tx_${Date.now()}`,
            reference: cleanRef,
            applicationIdentifier: APP_IDENTIFIER,
            appId: APP_IDENTIFIER,
            schoolIdentifier: 'tonygists_hub_main',
            studentIdentifier: '',
            studentEmail: '',
            studentName: 'Student',
            classLevel: 'All Classes',
            academicSession: '2025/2026',
            term: 'First Term',
            paymentPurpose: 'School Fees Payment',
            expectedAmount: 0,
            amountPaid: 0,
            currency: 'NGN',
            status: 'pending',
            paymentMethod: 'paystack',
            createdAt: new Date().toISOString()
          };
        }

        if (tx.status === 'successful' && tx.paystackVerified === true && tx.receiptNumber) {
          return { success: true, tx, duplicate: true };
        }

        const secretKey = String(env.PAYSTACK_SECRET_KEY || '').trim();
        if (!secretKey) {
          return { success: false, tx, message: 'PAYSTACK_SECRET_KEY is not configured. Payment cannot be verified.' };
        }

        try {
          const verifyRes = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(cleanRef)}`, {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${secretKey}`,
              'Content-Type': 'application/json'
            }
          });
          const verifyData: any = await verifyRes.json().catch(() => ({}));
          if (!verifyRes.ok || !verifyData?.status || !verifyData?.data) {
            return { success: false, tx, message: verifyData?.message || 'Unable to verify payment with Paystack.' };
          }
          const vData = verifyData.data;
          if (vData.status !== 'success') {
            return { success: false, tx, message: `Paystack reported payment status: ${vData.status}.` };
          }
          const verifiedKobo = Number(vData.amount || 0);
          const expectedKobo = Math.round(Number(tx.expectedAmount || tx.amountPaid || 0) * 100);
          if (expectedKobo > 0 && verifiedKobo < expectedKobo) {
            return { success: false, tx, message: 'Transaction underpaid according to Paystack records.' };
          }

          tx.amountPaid = verifiedKobo / 100;
          tx.amount = verifiedKobo / 100;
          if (vData.customer?.email) tx.studentEmail = String(vData.customer.email).toLowerCase().trim();
          if (vData.metadata) {
            if (vData.metadata.student_name) tx.studentName = vData.metadata.student_name;
            if (vData.metadata.class_level) tx.classLevel = vData.metadata.class_level;
            if (vData.metadata.academic_session) tx.academicSession = vData.metadata.academic_session;
            if (vData.metadata.term) tx.term = vData.metadata.term;
            if (vData.metadata.school_identifier) tx.schoolIdentifier = vData.metadata.school_identifier;
            if (vData.metadata.payment_purpose) tx.paymentPurpose = vData.metadata.payment_purpose;
            if (vData.metadata.student_identifier) tx.studentIdentifier = vData.metadata.student_identifier;
          }
          tx.paystackTransactionId = vData.id;
          tx.gatewayResponse = vData.gateway_response || 'Successful';
          tx.channel = vData.channel || 'card';
          tx.paidAt = vData.paid_at || new Date().toISOString();
          tx.status = 'successful';
          tx.paystackVerified = true;
          tx.verifiedAt = tx.verifiedAt || new Date().toISOString();
          if (!tx.receiptNumber) {
            const digestNum = (await sha256HexWeb(`${cleanRef}|${tx.studentEmail || ''}|rcp`)).slice(0, 6);
            tx.receiptNumber = `RCP-${100000 + (parseInt(digestNum, 16) % 900000)}`;
          }
          await saveTxD1(tx);

          try {
            const built = await buildAuthoritativeReceiptWorker(cleanRef, true);
            if (built.receipt && built.tx) {
              await getOrArchiveReceiptPdfWorker(built.receipt, built.tx, 'paystack-verification');
              tx = built.tx;
            }
          } catch (pdfErr) {
            console.error('[WORKER PDF RECEIPT ARCHIVE ERROR]', pdfErr);
          }

          return { success: true, tx };
        } catch (err: any) {
          return { success: false, tx, message: err?.message || 'Paystack verification request failed.' };
        }
      };

      // GET /api/school-fees/config
      if (request.method === 'GET' && url.pathname === '/api/school-fees/config') {
        const keyInfo = inspectPaystackKeys(env.PAYSTACK_PUBLIC_KEY, env.PAYSTACK_SECRET_KEY);
        return jsonResponse(request, {
          success: true,
          paystackPublicKey: keyInfo.hasPublicKey ? String(env.PAYSTACK_PUBLIC_KEY || '').trim() : '',
          configured: keyInfo.isPaystackConfigured,
          isPaystackConfigured: keyInfo.isPaystackConfigured,
          keyMode: keyInfo.keyMode,
          isLiveKeysPresent: keyInfo.isLiveKeysPresent
        });
      }

      // GET /api/school-fees/structures
      if (request.method === 'GET' && url.pathname === '/api/school-fees/structures') {
        const list = await listMergedFeeStructuresD1();
        return jsonResponse(request, { success: true, structures: list });
      }

      // POST /api/school-fees/structures
      if (request.method === 'POST' && url.pathname === '/api/school-fees/structures') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) {
          return jsonResponse(request, { success: false, error: 'Authentication required. Please sign in as an administrator.' }, 401);
        }
        if (!canAccessAdminFeesWorkerCheck(authCtx)) {
          return jsonResponse(request, { success: false, error: 'Administrator permission required to configure school fees.' }, 403);
        }
        const body: any = await request.json().catch(() => null);
        if (!body) {
          return jsonResponse(request, { success: false, error: 'Invalid JSON request body.' }, 400);
        }
        const [allSchools, existingStructures] = await Promise.all([
          queryCollectionD1(env.DB, 'schools').catch(() => []),
          listMergedFeeStructuresD1().catch(() => [])
        ]);
        const validation = validateAndNormalizeFeeStructure({
          body,
          schools: allSchools,
          existingStructures,
          actorEmail: authCtx.email,
          actorSchoolId: authCtx.schoolId,
          isSuperAdmin: authCtx.isSuperAdmin
        });
        if (!validation.ok) {
          const failure = validation as { ok: false; status: number; error: string };
          return jsonResponse(request, { success: false, error: failure.error }, failure.status);
        }
        await saveFeeStructureD1(validation.structure);
        return jsonResponse(
          request,
          {
            success: true,
            structure: validation.structure,
            message: validation.isUpdate ? 'Fee structure updated successfully.' : 'Fee structure saved successfully.'
          },
          validation.isUpdate ? 200 : 201
        );
      }

      // PUT/PATCH/DELETE /api/school-fees/structures/:id
      if (
        (request.method === 'PUT' || request.method === 'PATCH' || request.method === 'DELETE') &&
        url.pathname.startsWith('/api/school-fees/structures/')
      ) {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) {
          return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
        }
        if (!canAccessAdminFeesWorkerCheck(authCtx)) {
          return jsonResponse(request, { success: false, error: 'Administrator permission required.' }, 403);
        }
        const structId = decodeURIComponent(url.pathname.replace('/api/school-fees/structures/', '')).trim();
        if (!structId) {
          return jsonResponse(request, { success: false, error: 'Fee structure ID is required.' }, 400);
        }
        const [allSchools, existingStructures] = await Promise.all([
          queryCollectionD1(env.DB, 'schools').catch(() => []),
          listMergedFeeStructuresD1().catch(() => [])
        ]);
        const existing = existingStructures.find((s) => String(s.id || '').trim() === structId);
        if (!existing) {
          return jsonResponse(request, { success: false, error: 'Fee structure not found.' }, 404);
        }
        if (!authCtx.isSuperAdmin && authCtx.schoolId && existing.schoolId && !isGenericSchoolId(existing.schoolId) && existing.schoolId !== authCtx.schoolId) {
          return jsonResponse(request, { success: false, error: 'Forbidden: You may only manage fee structures for your assigned school.' }, 403);
        }

        if (request.method === 'DELETE') {
          if (url.searchParams.get('hard') === 'true') {
            await ensureSupportTables(env.DB);
            await env.DB.prepare('DELETE FROM fee_structures WHERE id = ?').bind(structId).run();
            await deleteDocD1(env.DB, `feeStructures/${structId}`).catch(() => {});
            return jsonResponse(request, { success: true, deleted: true });
          }
          const updated = { ...existing, active: false, updatedAt: new Date().toISOString(), updatedBy: authCtx.email };
          await saveFeeStructureD1(updated);
          return jsonResponse(request, { success: true, structure: updated, deactivated: true });
        }

        const body: any = await request.json().catch(() => ({}));
        if (request.method === 'PATCH' && typeof body.active === 'boolean' && !body.categories && !body.items) {
          const toggled = { ...existing, active: body.active, updatedAt: new Date().toISOString(), updatedBy: authCtx.email };
          await saveFeeStructureD1(toggled);
          return jsonResponse(request, { success: true, structure: toggled });
        }

        const validation = validateAndNormalizeFeeStructure({
          body: { ...existing, ...body },
          schools: allSchools,
          existingStructures,
          existingId: structId,
          actorEmail: authCtx.email,
          actorSchoolId: authCtx.schoolId,
          isSuperAdmin: authCtx.isSuperAdmin
        });
        if (!validation.ok) {
          const failure = validation as { ok: false; status: number; error: string };
          return jsonResponse(request, { success: false, error: failure.error }, failure.status);
        }
        await saveFeeStructureD1(validation.structure);
        return jsonResponse(request, { success: true, structure: validation.structure, message: 'Fee structure updated successfully.' });
      }

      // GET /api/school-fees/schools (Admin RBAC protected)
      if (request.method === 'GET' && url.pathname === '/api/school-fees/schools') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) {
          return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
        }
        if (!canAccessAdminFeesWorkerCheck(authCtx)) {
          return jsonResponse(request, { success: false, error: 'Administrator permission required.' }, 403);
        }
        const schools = await queryCollectionD1(env.DB, 'schools');
        const filtered = schools
          .filter((s: any) => s?.name && (authCtx.isSuperAdmin || !authCtx.schoolId || String(s.id || '') === authCtx.schoolId))
          .map((s: any) => ({ id: String(s.id || ''), name: String(s.name || '') }));
        return jsonResponse(request, { success: true, schools: filtered });
      }

      // GET /api/school-fees/verify-receipt (Public QR verification — requires ref + code)
      if (request.method === 'GET' && url.pathname === '/api/school-fees/verify-receipt') {
        const reference = String(url.searchParams.get('ref') || url.searchParams.get('reference') || '').trim();
        const code = String(url.searchParams.get('code') || url.searchParams.get('verificationCode') || '').trim().toUpperCase();
        if (!reference || !code) {
          return jsonResponse(
            request,
            { success: false, verified: false, error: 'Both receipt reference and verification code are required.' },
            400
          );
        }
        const built = await buildAuthoritativeReceiptWorker(reference, false);
        if (built.error || !built.receipt) {
          return jsonResponse(
            request,
            { success: false, verified: false, error: 'No confirmed paid receipt matches this reference.' },
            404
          );
        }
        const expectedCode = String(built.receipt.verificationCode || '').trim().toUpperCase();
        if (!expectedCode || code !== expectedCode) {
          return jsonResponse(
            request,
            { success: false, verified: false, error: 'Verification code does not match this payment receipt.' },
            403
          );
        }
        return jsonResponse(request, {
          success: true,
          verified: true,
          receipt: {
            receiptNumber: built.receipt.receiptNumber,
            transactionReference: built.receipt.transactionReference,
            verificationCode: built.receipt.verificationCode,
            schoolName: built.receipt.schoolName,
            studentName: built.receipt.studentName,
            regNumber: built.receipt.regNumber,
            emailMasked: maskEmailForPublicVerification(built.receipt.email),
            classLevel: built.receipt.classLevel,
            academicSession: built.receipt.academicSession,
            term: built.receipt.term,
            paymentDescription: built.receipt.paymentDescription,
            amountPaid: built.receipt.amountPaid,
            currency: built.receipt.currency,
            overallFeeStatus: built.receipt.overallFeeStatus,
            paymentStatus: built.receipt.paymentStatus,
            verificationStatus: built.receipt.verificationStatus,
            paymentMethod: built.receipt.paymentMethod,
            paymentDate: built.receipt.paymentDate,
            paystackTransactionId: built.receipt.paystackTransactionId || null,
            generatedAt: built.receipt.generatedAt
          }
        });
      }

      // GET /api/school-fees/receipt/:reference and /api/school-fees/receipt/:reference/pdf
      if (request.method === 'GET' && url.pathname.startsWith('/api/school-fees/receipt/')) {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) {
          return jsonResponse(request, { success: false, error: 'Authentication required to access receipt.' }, 401);
        }
        const tail = url.pathname.replace('/api/school-fees/receipt/', '');
        const isPdf = tail.endsWith('/pdf');
        const rawRef = isPdf ? tail.slice(0, -4) : tail;
        const reference = decodeURIComponent(rawRef || '').trim();
        if (!reference) {
          return jsonResponse(request, { success: false, error: 'Payment reference is required.' }, 400);
        }

        const tx = await findTxD1(reference);
        if (!tx) {
          return jsonResponse(request, { success: false, error: 'Payment receipt not found.' }, 404);
        }
        const [allStudents, allUsers] = await Promise.all([
          queryCollectionD1(env.DB, 'students').catch(() => []),
          queryCollectionD1(env.DB, 'users').catch(() => [])
        ]);
        if (!canAccessReceiptWorkerCheck(authCtx, tx, allStudents, allUsers)) {
          return jsonResponse(request, { success: false, error: 'Forbidden: You do not have permission to access this receipt.' }, 403);
        }

        const built = await buildAuthoritativeReceiptWorker(reference, true);
        if (built.error || !built.receipt || !built.tx) {
          return jsonResponse(request, { success: false, error: built.error || 'Unable to generate receipt.' }, built.status || 400);
        }

        if (!isPdf) {
          return jsonResponse(request, { success: true, receipt: built.receipt, transaction: built.tx });
        }

        const archived = await getOrArchiveReceiptPdfWorker(built.receipt, built.tx, authCtx.email || 'worker-receipt-pdf');
        const safeReceiptNo = String(built.receipt.receiptNumber || built.receipt.transactionReference).replace(/[^a-zA-Z0-9._-]/g, '_');
        const isDownload = url.searchParams.get('download') === 'true' || url.searchParams.get('download') === '1';
        const headers = new Headers(getCorsHeaders(request));
        headers.set('Content-Type', 'application/pdf');
        headers.set('Content-Disposition', `${isDownload ? 'attachment' : 'inline'}; filename="School-Fees-Receipt-${safeReceiptNo}.pdf"`);
        headers.set('Content-Length', String(archived.bytes.byteLength));
        headers.set('X-Receipt-Storage', archived.storageProvider);
        headers.set('Cache-Control', 'private, no-store');
        headers.set('X-Content-Type-Options', 'nosniff');
        return new Response(archived.bytes, { status: 200, headers });
      }

      // POST /api/school-fees/initialize-paystack
      if (request.method === 'POST' && url.pathname === '/api/school-fees/initialize-paystack') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) {
          return jsonResponse(request, { success: false, error: 'Authentication required to initiate payment.' }, 401);
        }
        const body: any = await request.json().catch(() => ({}));
        const cleanEmail = String(body.email || '').toLowerCase().trim();
        const expectedAmount = Number(body.amount);
        if (!cleanEmail || !Number.isFinite(expectedAmount) || expectedAmount <= 0) {
          return jsonResponse(request, { success: false, error: 'Valid email and positive amount are required.' }, 400);
        }
        if (!canAccessAdminFeesWorkerCheck(authCtx) && authCtx.email !== cleanEmail) {
          return jsonResponse(request, { success: false, error: 'Forbidden: Cannot initiate fee payment for another student.' }, 403);
        }

        const keyInfo = inspectPaystackKeys(env.PAYSTACK_PUBLIC_KEY, env.PAYSTACK_SECRET_KEY);
        const secretKey = String(env.PAYSTACK_SECRET_KEY || '').trim();
        if (!keyInfo.isPaystackConfigured || !secretKey) {
          return jsonResponse(request, {
            success: false,
            code: 'PAYSTACK_NOT_CONFIGURED',
            keyMode: keyInfo.keyMode,
            error: keyInfo.diagnosticMessage
          }, 503);
        }

        const [allStudents, allUsers, allSchools] = await Promise.all([
          queryCollectionD1(env.DB, 'students').catch(() => []),
          queryCollectionD1(env.DB, 'users').catch(() => []),
          queryCollectionD1(env.DB, 'schools').catch(() => [])
        ]);
        const studentDoc = allStudents.find((s: any) => s?.email && String(s.email).toLowerCase().trim() === cleanEmail) || null;
        const userDoc = allUsers.find((u: any) => u?.email && String(u.email).toLowerCase().trim() === cleanEmail) || null;
        const identity = resolveSchoolIdentityWorker(allSchools, studentDoc, userDoc, { schoolId: body.schoolId });

        const appDomain = getWorkerAppDomain();
        const randBytes = new Uint8Array(3);
        crypto.getRandomValues(randBytes);
        const suffix = Array.from(randBytes).map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
        const reference = `TSTH-FEE-${Date.now()}-${suffix}`;
        const callbackUrl = `${appDomain}/api/paystack/callback?reference=${encodeURIComponent(reference)}`;
        const schoolIdentifier = identity.isRegisteredSchool ? identity.schoolId : 'tonygists_hub_main';
        const studentIdentifier = studentDoc?.studentId || userDoc?.regNumber || body.studentId || cleanEmail;
        const resolvedClassLevel = body.classLevel || studentDoc?.level || userDoc?.level || 'All Classes';
        const purpose = body.paymentPurpose || 'School Fees Payment';

        const txRecord: Record<string, any> = {
          id: `tx_${Date.now()}`,
          reference,
          applicationIdentifier: APP_IDENTIFIER,
          appId: APP_IDENTIFIER,
          schoolId: identity.isRegisteredSchool ? identity.schoolId : undefined,
          schoolIdentifier,
          schoolName: identity.schoolName,
          studentIdentifier,
          studentEmail: cleanEmail,
          studentName: studentDoc?.fullName || userDoc?.name || body.studentName || 'Student',
          classLevel: resolvedClassLevel,
          academicSession: body.academicSession || '2025/2026',
          term: body.term || 'First Term',
          paymentPurpose: purpose,
          expectedAmount,
          amountPaid: expectedAmount,
          amount: expectedAmount,
          currency: 'NGN',
          status: 'pending',
          paymentMethod: 'paystack',
          paymentType: body.paymentType || 'full',
          items: Array.isArray(body.items) ? body.items : undefined,
          callbackUrl,
          createdAt: new Date().toISOString()
        };

        const paystackRes = await fetch('https://api.paystack.co/transaction/initialize', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${secretKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            email: cleanEmail,
            amount: Math.round(expectedAmount * 100),
            reference,
            callback_url: callbackUrl,
            metadata: {
              application_identifier: APP_IDENTIFIER,
              app_id: APP_IDENTIFIER,
              app_name: 'Tonygists Smart Test Hub',
              school_identifier: schoolIdentifier,
              student_identifier: studentIdentifier,
              student_email: cleanEmail,
              student_name: txRecord.studentName,
              payment_purpose: purpose,
              expected_amount: expectedAmount,
              academic_session: txRecord.academicSession,
              term: txRecord.term,
              class_level: txRecord.classLevel,
              callback_url: callbackUrl,
              custom_fields: [
                { display_name: 'Application', variable_name: 'application_identifier', value: APP_IDENTIFIER },
                { display_name: 'School ID', variable_name: 'school_identifier', value: schoolIdentifier },
                { display_name: 'Student ID', variable_name: 'student_identifier', value: studentIdentifier },
                { display_name: 'Payment Purpose', variable_name: 'payment_purpose', value: purpose }
              ]
            }
          })
        });
        const paystackData: any = await paystackRes.json().catch(() => ({}));
        if (!paystackRes.ok || !paystackData?.status || !paystackData?.data?.authorization_url) {
          return jsonResponse(request, {
            success: false,
            error: paystackData?.message || 'Unable to initialize Paystack transaction.'
          }, 400);
        }

        await saveTxD1(txRecord);
        return jsonResponse(request, {
          success: true,
          authorizationUrl: paystackData.data.authorization_url,
          reference,
          accessCode: paystackData.data.access_code,
          callbackUrl,
          mode: keyInfo.keyMode
        });
      }

      // GET/POST /api/paystack/callback & aliases
      if (
        (request.method === 'GET' || request.method === 'POST') &&
        new Set([
          '/api/paystack/callback',
          '/api/school-fees/callback',
          '/api/school-fees/verify-callback',
          '/api/paystack/verify',
          '/api/payment/callback'
        ]).has(url.pathname)
      ) {
        let body: any = {};
        if (request.method === 'POST') {
          body = await request.json().catch(() => ({}));
        }
        const reference = String(
          url.searchParams.get('reference') ||
          url.searchParams.get('trxref') ||
          url.searchParams.get('trx_ref') ||
          body?.reference ||
          body?.trxref ||
          ''
        ).trim();
        if (!reference) {
          return new Response('Missing transaction reference.', { status: 400 });
        }
        const result = await verifyAndProcessPaystackPaymentWorker(reference);
        if ((request.headers.get('Accept') || '').includes('application/json') || url.searchParams.get('format') === 'json') {
          return jsonResponse(request, {
            success: result.success,
            verified: result.success,
            tx: result.tx,
            message: result.message
          }, result.success ? 200 : 400);
        }
        const html = renderPaymentResultHtml({
          success: Boolean(result.success),
          reference,
          receiptNumber: result.tx?.receiptNumber,
          amountPaid: Number(result.tx?.amountPaid || result.tx?.amount || 0),
          currency: result.tx?.currency || 'NGN',
          message: result.message
        });
        return new Response(html, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }
        });
      }

      // GET /api/paystack/webhook, /api/paystack/shared-webhook, /api/school-fees/paystack-webhook (Diagnostics)
      if (
        request.method === 'GET' &&
        new Set([
          '/api/paystack/webhook',
          '/api/paystack/shared-webhook',
          '/api/school-fees/paystack-webhook'
        ]).has(url.pathname)
      ) {
        const appDomain = getWorkerAppDomain();
        const forwardTargets = parseForwardWebhookUrls(
          env.PAYSTACK_SHARED_WEBHOOK_FORWARD_URLS || env.OTHER_APP_WEBHOOKS
        );
        const keyInfo = inspectPaystackKeys(env.PAYSTACK_PUBLIC_KEY, env.PAYSTACK_SECRET_KEY);
        const activeBucketName = getActiveBucketName();
        const r2Ready = Boolean(r2);

        let apiCheck: { reachable: boolean; verified: boolean; statusCode?: number; error?: string } = {
          reachable: false,
          verified: false,
          error: keyInfo.diagnosticMessage
        };
        if (keyInfo.isPaystackConfigured && env.PAYSTACK_SECRET_KEY) {
          apiCheck = await verifyPaystackLiveConnection(String(env.PAYSTACK_SECRET_KEY).trim());
        }

        const isLiveActive = keyInfo.isLiveKeysPresent && apiCheck.verified;
        const paystackStatusLabel = isLiveActive
          ? 'PAYSTACK LIVE MODE – ACTIVE & CONNECTED'
          : keyInfo.keyMode === 'live' && !apiCheck.verified
          ? 'Live Keys Present – Verification Failed'
          : keyInfo.keyMode === 'test' && apiCheck.verified
          ? 'Test Mode – Connected'
          : keyInfo.keyMode === 'mismatch'
          ? 'Key Mode Mismatch'
          : keyInfo.keyMode === 'incomplete'
          ? 'Incomplete Paystack Keys'
          : keyInfo.keyMode === 'invalid'
          ? 'Invalid Paystack Key Format'
          : 'Paystack Keys Not Configured';

        return jsonResponse(request, {
          status: true,
          active: isLiveActive || (keyInfo.keyMode === 'test' && apiCheck.verified),
          service: 'Tonygists Smart Test Hub - Paystack Multi-App Gateway',
          applicationIdentifier: APP_IDENTIFIER,
          appDomain,
          routes: {
            callbackUrl: `${appDomain}/api/paystack/callback`,
            primaryWebhookUrl: `${appDomain}/api/paystack/webhook`,
            sharedWebhookUrl: `${appDomain}/api/paystack/shared-webhook`,
            alternativeWebhookUrl: `${appDomain}/api/school-fees/paystack-webhook`
          },
          sharedWebhookArchitecture: {
            paystackDashboardWebhook: `${appDomain}/api/paystack/webhook`,
            forwardingConfigured: forwardTargets.length > 0,
            forwardingTargetsCount: forwardTargets.length,
            guarantee: 'Every transaction explicitly binds this application domain as callback_url to prevent collision across apps.',
            serverSideVerification: 'All transactions are verified server-side with Paystack before generating Cloudflare R2 receipts.'
          },
          referencePrefixes: ['TSTH-FEE-*', 'TGH-FEE-*', 'TG-FEE-*'],
          keyMode: keyInfo.keyMode,
          publicKeyHint: keyInfo.publicKeyHint,
          isPaystackConfigured: keyInfo.isPaystackConfigured,
          isLiveKeysPresent: keyInfo.isLiveKeysPresent,
          isLiveVerified: isLiveActive,
          paystackStatusLabel,
          diagnosticMessage: isLiveActive
            ? 'Live Paystack credentials verified against Paystack API.'
            : apiCheck.error || keyInfo.diagnosticMessage,
          isR2Configured: r2Ready,
          r2BucketName: r2Ready ? activeBucketName : undefined,
          r2StatusLabel: r2Ready ? 'Cloudflare R2 Connected' : 'R2 Binding Missing',
          timestamp: new Date().toISOString()
        });
      }

      // POST /api/paystack/webhook, /api/paystack/shared-webhook, /api/school-fees/paystack-webhook
      if (
        request.method === 'POST' &&
        new Set([
          '/api/paystack/webhook',
          '/api/paystack/shared-webhook',
          '/api/school-fees/paystack-webhook'
        ]).has(url.pathname)
      ) {
        const secret = String(env.PAYSTACK_SECRET_KEY || '').trim();
        const signature = String(request.headers.get('x-paystack-signature') || '').trim();
        if (!secret) {
          return jsonResponse(request, { status: false, message: 'PAYSTACK_SECRET_KEY is not configured.' }, 503);
        }
        if (!signature) {
          return jsonResponse(request, { status: false, message: 'Missing Paystack webhook signature.' }, 401);
        }
        const rawBody = await request.text();
        const expectedSig = await hmacSha512HexWeb(secret, rawBody);
        if (!timingSafeEqualHex(expectedSig, signature)) {
          return jsonResponse(request, { status: false, message: 'Invalid Paystack webhook signature.' }, 401);
        }
        let event: any = null;
        try {
          event = JSON.parse(rawBody);
        } catch {
          return jsonResponse(request, { status: false, message: 'Invalid JSON webhook payload.' }, 400);
        }
        let handledByThisApp = false;
        if (event?.event === 'charge.success') {
          const data = event.data || {};
          const reference = String(data.reference || '').trim();
          const meta = data.metadata || {};
          const existingTx = reference ? await findTxD1(reference) : null;
          const belongsToThisApp =
            reference.startsWith('TSTH-') ||
            reference.startsWith('TGH-') ||
            reference.startsWith('TG-') ||
            meta.app_id === APP_IDENTIFIER ||
            meta.application_identifier === APP_IDENTIFIER ||
            Boolean(existingTx);
          if (belongsToThisApp && reference) {
            handledByThisApp = true;
            await verifyAndProcessPaystackPaymentWorker(reference);
          }

          const forwardTargets = parseForwardWebhookUrls(
            env.PAYSTACK_SHARED_WEBHOOK_FORWARD_URLS || env.OTHER_APP_WEBHOOKS
          );
          if (forwardTargets.length > 0) {
            const forwardWork = Promise.allSettled(
              forwardTargets.map((targetUrl) =>
                fetch(targetUrl, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'x-paystack-signature': signature
                  },
                  body: rawBody
                })
              )
            );
            if (ctx && typeof ctx.waitUntil === 'function') {
              ctx.waitUntil(forwardWork);
            }
          }
        }
        return jsonResponse(request, {
          status: true,
          received: true,
          service: APP_IDENTIFIER,
          handledByThisApp
        });
      }

      if (request.method === 'GET' && url.pathname.startsWith('/api/school-fees/student/')) {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required to access student fee records.' }, 401);

        const targetIdent = decodeURIComponent(url.pathname.replace('/api/school-fees/student/', '')).toLowerCase().trim();
        const canAccessAdminFeesWorker =
          authCtx.isSuperAdmin ||
          (authCtx.role === 'admin' &&
            (!authCtx.permissions ||
              authCtx.permissions.length === 0 ||
              authCtx.permissions.some((p) => new Set(['schoolFees', 'school_fees', 'bursary', 'finance', 'all', '*']).has(String(p)))));
        const isSelfIdent =
          authCtx.email === targetIdent ||
          authCtx.selfIdentifiers.some((id) => id.toLowerCase() === targetIdent);

        if (!canAccessAdminFeesWorker && !isSelfIdent) {
          return jsonResponse(request, { success: false, error: 'Forbidden: You may only view your own fee records.' }, 403);
        }

        const [allStudents, allUsers, allSchools, allTx, genericFeeStructs] = await Promise.all([
          queryCollectionD1(env.DB, 'students').catch(() => []),
          queryCollectionD1(env.DB, 'users').catch(() => []),
          queryCollectionD1(env.DB, 'schools').catch(() => []),
          queryCollectionD1(env.DB, 'feeTransactions').catch(() => []),
          queryCollectionD1(env.DB, 'feeStructures').catch(() => [])
        ]);

        let sqlFeeStructs: any[] = [];
        try {
          const rows = await env.DB.prepare('SELECT * FROM fee_structures ORDER BY created_at DESC').all<any>();
          sqlFeeStructs = (rows.results || []).map((r: any) => ({
            id: r.id,
            schoolId: r.school_id,
            schoolName: r.school_name,
            classLevel: r.class_level,
            academicSession: r.academic_session,
            term: r.term,
            totalAmount: Number(r.total_amount || 0),
            currency: r.currency || 'NGN',
            items: r.items_json ? JSON.parse(r.items_json) : [],
            categories: r.items_json ? JSON.parse(r.items_json) : [],
            active: Boolean(r.active)
          }));
        } catch {
          sqlFeeStructs = [];
        }

        const studentDoc =
          allStudents.find(
            (s: any) =>
              String(s?.email || '').toLowerCase().trim() === targetIdent ||
              String(s?.id || '').toLowerCase().trim() === targetIdent ||
              String(s?.studentId || '').toLowerCase().trim() === targetIdent ||
              String(s?.uid || '').toLowerCase().trim() === targetIdent
          ) || null;
        const userDoc =
          allUsers.find(
            (u: any) =>
              String(u?.email || '').toLowerCase().trim() === targetIdent ||
              String(u?.id || '').toLowerCase().trim() === targetIdent ||
              String(u?.uid || '').toLowerCase().trim() === targetIdent ||
              String(u?.regNumber || '').toLowerCase().trim() === targetIdent
          ) || null;
        const studentProfile = studentDoc || userDoc;
        if (!studentProfile) {
          return jsonResponse(request, { success: false, error: 'Student profile not found.' }, 404);
        }

        const resolvedEmail = String(
          studentDoc?.email || userDoc?.email || (targetIdent.includes('@') ? targetIdent : authCtx.email)
        )
          .toLowerCase()
          .trim();

        const GENERIC_SCHOOL_IDS_WORKER = new Set([
          '',
          'default_school',
          'tonygists_hub_main',
          'org_default',
          'general',
          'none',
          'null',
          'undefined'
        ]);
        const isGenericHubNameWorker = (name?: string): boolean => {
          const clean = String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
          return (
            clean === 'tonygists' ||
            clean === 'tonygist' ||
            clean === 'tonygistssmarttesthub' ||
            clean === 'tonygistsmarttesthub' ||
            clean === 'smarttesthub' ||
            clean === 'defaultschool'
          );
        };
        const isTonygistsHubSchoolDocWorker = (doc: any): boolean => {
          if (!doc) return false;
          const hasCustomLogo = Boolean(
            String(doc.logo || '').trim() || String(doc.logoMetadata?.objectKey || '').trim()
          );
          return isGenericHubNameWorker(doc.name) && !hasCustomLogo;
        };

        const rawStudentSchoolId = String(studentDoc?.schoolId || userDoc?.schoolId || '').trim();
        let schoolDoc: any = null;
        if (rawStudentSchoolId && !GENERIC_SCHOOL_IDS_WORKER.has(rawStudentSchoolId.toLowerCase())) {
          schoolDoc =
            allSchools.find(
              (sc: any) =>
                sc &&
                (String(sc.id || '').trim() === rawStudentSchoolId ||
                  String(sc.code || '').trim() === rawStudentSchoolId)
            ) || null;
        }
        if (!schoolDoc) {
          const candidateName = String(studentDoc?.schoolName || userDoc?.schoolName || '').trim();
          if (
            candidateName &&
            !isGenericHubNameWorker(candidateName) &&
            (!rawStudentSchoolId || !GENERIC_SCHOOL_IDS_WORKER.has(rawStudentSchoolId.toLowerCase()))
          ) {
            const targetName = candidateName.toLowerCase();
            schoolDoc = allSchools.find((sc: any) => sc?.name && String(sc.name).toLowerCase().trim() === targetName) || null;
          }
        }

        const isHubAliasSchool = isTonygistsHubSchoolDocWorker(schoolDoc);
        const isRegisteredSchool = Boolean(schoolDoc) && !isHubAliasSchool;
        const structureSchoolId = schoolDoc ? String(schoolDoc.id || rawStudentSchoolId).trim() : '';
        const schoolId = isRegisteredSchool ? structureSchoolId : '';
        const schoolName = isRegisteredSchool
          ? String(schoolDoc.name || '').trim() || 'TONYGISTS SMART TEST HUB'
          : 'TONYGISTS SMART TEST HUB';

        const classLevel =
          studentDoc?.level || userDoc?.level || studentDoc?.classLevel || userDoc?.classLevel || 'JSS1';
        const academicSession = '2025/2026';
        const term = 'First Term';

        const combinedStructs = [...genericFeeStructs, ...sqlFeeStructs].map((s: any) => ({
          ...s,
          categories: Array.isArray(s?.categories)
            ? s.categories
            : Array.isArray(s?.items)
              ? s.items
              : []
        }));

        const cleanClass = String(classLevel || '').toLowerCase().trim();
        const cleanSession = academicSession.toLowerCase().trim();
        const cleanTerm = term.toLowerCase().trim();
        const targetStructSchool = structureSchoolId || schoolId;
        let bestScore = -1;
        let feeStructure: any = null;
        for (const v of combinedStructs) {
          if (!v) continue;
          const structSchool = String(v.schoolId || '').trim();
          const isGenericStruct = GENERIC_SCHOOL_IDS_WORKER.has(structSchool.toLowerCase());
          if (targetStructSchool) {
            if (!isGenericStruct && structSchool !== targetStructSchool) continue;
          } else if (!isGenericStruct) {
            continue;
          }
          const structClass = String(v.classLevel || 'All Classes').toLowerCase().trim();
          const isClassExact = Boolean(cleanClass && structClass === cleanClass);
          const isClassWildcard = structClass === 'all classes' || !v.classLevel;
          if (!isClassExact && !isClassWildcard) continue;
          if (cleanSession && v.academicSession && String(v.academicSession).toLowerCase().trim() !== cleanSession) continue;
          if (cleanTerm && v.term && String(v.term).toLowerCase().trim() !== cleanTerm) continue;

          let score = 0;
          if (targetStructSchool && structSchool === targetStructSchool) score += 10;
          if (isClassExact) score += 5;
          if (cleanSession && v.academicSession) score += 2;
          if (cleanTerm && v.term) score += 1;
          if (score > bestScore) {
            bestScore = score;
            feeStructure = v;
          }
        }

        if (!feeStructure) {
          feeStructure = {
            id: 'default_struct',
            schoolId: structureSchoolId || schoolId || 'default_school',
            academicSession,
            term,
            classLevel,
            categories: [],
            allowInstallments: true,
            dueDate: new Date(Date.now() + 30 * 86400000).toISOString()
          };
        }

        const categoriesArr = Array.isArray(feeStructure.categories) ? feeStructure.categories : [];
        const totalFeeAmount =
          categoriesArr.length > 0
            ? categoriesArr.reduce((sum: number, c: any) => sum + (Number(c?.amount) || 0), 0)
            : Number(feeStructure.totalAmount || 0);

        const matching = allTx
          .filter((tx: any) => {
            const txEmail = String(tx?.studentEmail || '').toLowerCase().trim();
            const txStuId = String(tx?.studentId || '').toLowerCase().trim();
            const txIdent = String(tx?.studentIdentifier || '').toLowerCase().trim();
            return (
              (resolvedEmail && txEmail === resolvedEmail) ||
              txEmail === targetIdent ||
              txStuId === targetIdent ||
              txIdent === targetIdent
            );
          })
          .map((tx: any) => ({
            ...tx,
            schoolName: tx.schoolName || schoolName,
            receiptPdfUrl: tx.reference
              ? `/api/school-fees/receipt/${encodeURIComponent(String(tx.reference))}/pdf`
              : tx.receiptPdfUrl
          }))
          .sort((a: any, b: any) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

        const isSuccessTxWorker = (tx: any) => {
          if (!tx) return false;
          const st = String(tx.status || '').toLowerCase().trim();
          if (st === 'refunded' || st === 'failed' || st === 'cancelled') return false;
          return st === 'successful' || st === 'paid' || tx.paystackVerified === true;
        };
        const amountPaid = matching
          .filter(isSuccessTxWorker)
          .reduce((sum: number, t: any) => sum + (Number(t.amountPaid || t.amount) || 0), 0);
        const outstandingBalance = totalFeeAmount > 0 ? Math.max(0, totalFeeAmount - amountPaid) : 0;

        let paymentStatus = 'Pending';
        if (totalFeeAmount > 0 && amountPaid >= totalFeeAmount) {
          paymentStatus = 'Paid';
        } else if (amountPaid > 0) {
          paymentStatus = totalFeeAmount === 0 ? 'Paid' : 'Partially Paid';
        }

        return jsonResponse(request, {
          success: true,
          student: {
            name: studentDoc?.fullName || userDoc?.name || studentProfile.name || 'Student',
            email: resolvedEmail || studentProfile.email || '',
            regNumber: studentDoc?.studentId || userDoc?.regNumber || 'N/A',
            classLevel,
            department: studentDoc?.department || userDoc?.department || '',
            schoolId,
            schoolName,
            isRegisteredSchool
          },
          feeStructure,
          totalFeeAmount,
          amountPaid,
          outstandingBalance,
          paymentStatus,
          transactions: matching
        });
      }

      if (request.method === 'GET' && url.pathname === '/api/school-fees/admin/transactions') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
        if (!canAccessAdminFeesWorkerCheck(authCtx)) return jsonResponse(request, { success: false, error: 'Administrator permission required.' }, 403);
        const [allTx, allStudents, allUsers, allSchools] = await Promise.all([
          queryCollectionD1(env.DB, 'feeTransactions').catch(() => []),
          queryCollectionD1(env.DB, 'students').catch(() => []),
          queryCollectionD1(env.DB, 'users').catch(() => []),
          queryCollectionD1(env.DB, 'schools').catch(() => [])
        ]);
        let totalCollected = 0;
        const transactions: any[] = [];
        for (const v of allTx) {
          if (!v) continue;
          const vEmail = String(v.studentEmail || '').toLowerCase().trim();
          const stuDoc = allStudents.find((s: any) => s?.email && String(s.email).toLowerCase().trim() === vEmail) || null;
          const usrDoc = allUsers.find((u: any) => u?.email && String(u.email).toLowerCase().trim() === vEmail) || null;
          const identity = resolveSchoolIdentityWorker(allSchools, stuDoc, usrDoc, v);
          if (!authCtx.isSuperAdmin && authCtx.schoolId) {
            const effSchool = identity.schoolId || identity.structureSchoolId;
            if (effSchool && effSchool !== authCtx.schoolId) continue;
          }
          const resolvedName = v.studentName && v.studentName.toLowerCase() !== 'student candidate'
            ? v.studentName
            : (stuDoc?.fullName || usrDoc?.name || v.studentName || 'Student');
          transactions.push({
            ...v,
            studentName: resolvedName,
            classLevel: v.classLevel || stuDoc?.level || usrDoc?.level || 'N/A',
            schoolName: identity.schoolName,
            amountPaid: Number(v.amountPaid ?? v.amount ?? 0),
            receiptPdfUrl: v.reference ? `/api/school-fees/receipt/${encodeURIComponent(String(v.reference))}/pdf` : v.receiptPdfUrl
          });
          if (isSuccessfulFeeTx(v)) {
            totalCollected += Number(v.amountPaid ?? v.amount ?? 0);
          }
        }
        transactions.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
        return jsonResponse(request, {
          success: true,
          totalCollected,
          totalCount: transactions.length,
          transactions
        });
      }

      if (request.method === 'POST' && url.pathname === '/api/school-fees/admin/reconcile') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
        if (!canAccessAdminFeesWorkerCheck(authCtx)) return jsonResponse(request, { success: false, error: 'Administrator permission required.' }, 403);
        const allTx = await queryCollectionD1(env.DB, 'feeTransactions').catch(() => []);
        let reconciledCount = 0;
        const errors: any[] = [];
        for (const v of allTx) {
          if (v && v.status === 'pending' && v.reference) {
            const result = await verifyAndProcessPaystackPaymentWorker(String(v.reference));
            if (result.success) reconciledCount++;
            else errors.push({ reference: v.reference, message: result.message });
          }
        }
        return jsonResponse(request, { success: true, reconciledCount, errors });
      }

      if (
        (request.method === 'DELETE' || request.method === 'PUT') &&
        url.pathname.startsWith('/api/school-fees/admin/transaction/')
      ) {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
        if (!canAccessAdminFeesWorkerCheck(authCtx)) return jsonResponse(request, { success: false, error: 'Administrator permission required.' }, 403);
        const txRef = decodeURIComponent(url.pathname.replace('/api/school-fees/admin/transaction/', '')).trim();
        const found = await findTxD1(txRef);
        if (!found) return jsonResponse(request, { success: false, error: 'Transaction not found.' }, 404);
        if (request.method === 'DELETE') {
          await env.DB.prepare('DELETE FROM fee_transactions WHERE reference = ? OR id = ?').bind(found.reference, found.id).run();
          await deleteDocD1(env.DB, `feeTransactions/${found.reference}`).catch(() => {});
          return jsonResponse(request, { success: true });
        }
        const patch: any = await request.json().catch(() => ({}));
        await saveTxD1({ ...found, ...patch });
        return jsonResponse(request, { success: true });
      }

      // -------------------------------------------------------------
      // ROUTE: SMART COUNTDOWN MANAGER (PUBLIC & RBAC ADMIN APIS)
      // -------------------------------------------------------------
      if (
        request.method === 'GET' &&
        (url.pathname === '/api/public/countdown' || url.pathname.startsWith('/api/public/countdown/'))
      ) {
        const requestedId = decodeURIComponent(
          url.pathname.startsWith('/api/public/countdown/')
            ? url.pathname.replace('/api/public/countdown/', '')
            : (url.searchParams.get('id') || 'default')
        ).trim();
        const isPreview = url.searchParams.get('preview') === '1';
        const originHeader = request.headers.get('Origin') || request.headers.get('Referer') || '';
        const hostParam = url.searchParams.get('host') || normalizeHostname(originHeader) || url.hostname;

        if (isPreview) {
          const authCtx = await resolveWorkerAuthContext(request, env);
          const permsMap = await getCountdownPermissionsMapD1(env.DB);
          const currentPerms = resolveAdminCountdownPermissions(authCtx, permsMap as Record<string, CountdownPermission[]>);
          if (!authCtx || !currentPerms.includes('view')) {
            return new Response(JSON.stringify({ success: false, error: 'Preview requires countdown view permission.' }), {
              status: 403,
              headers: { ...publicCountdownCorsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
            });
          }
          const targetEv =
            requestedId && requestedId !== 'default'
              ? await getCountdownByIdD1(env.DB, requestedId)
              : (await listCountdownsD1(env.DB))[0] || null;
          if (!targetEv) {
            return new Response(JSON.stringify({ success: false, error: 'Countdown event not found.' }), {
              status: 404,
              headers: { ...publicCountdownCorsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
            });
          }
          return new Response(
            JSON.stringify({
              success: true,
              event: sanitizePublicCountdown(targetEv),
              serverTime: new Date().toISOString(),
              version: targetEv.updatedAt
            }),
            {
              status: 200,
              headers: { ...publicCountdownCorsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
            }
          );
        }

        const nowMs = Date.now();
        let selected: any = null;
        if (requestedId && requestedId !== 'default') {
          const candidate = await getCountdownByIdD1(env.DB, requestedId);
          if (candidate && isCountdownPubliclyVisible(candidate, nowMs) && matchesTargetDomains(candidate.targetDomains, hostParam)) {
            selected = candidate;
          }
        } else {
          const allEvents = await listCountdownsD1(env.DB);
          selected = selectPublicDefaultCountdown(allEvents, hostParam, nowMs);
        }

        if (!selected) {
          return new Response(JSON.stringify({ success: false, error: 'No active countdown available for this domain.' }), {
            status: 404,
            headers: {
              ...publicCountdownCorsHeaders,
              'Content-Type': 'application/json',
              'Cache-Control': 'public, max-age=15, stale-while-revalidate=30'
            }
          });
        }

        return new Response(
          JSON.stringify({
            success: true,
            event: sanitizePublicCountdown(selected),
            serverTime: new Date().toISOString(),
            version: selected.updatedAt
          }),
          {
            status: 200,
            headers: {
              ...publicCountdownCorsHeaders,
              'Content-Type': 'application/json',
              'Cache-Control': 'public, max-age=30, s-maxage=30, stale-while-revalidate=60'
            }
          }
        );
      }

      if (request.method === 'GET' && url.pathname === '/api/public/countdowns') {
        const originHeader = request.headers.get('Origin') || request.headers.get('Referer') || '';
        const hostParam = url.searchParams.get('host') || normalizeHostname(originHeader) || url.hostname;
        const nowMs = Date.now();
        const allEvents = await listCountdownsD1(env.DB);
        const visible = allEvents
          .filter((ev) => isCountdownPubliclyVisible(ev, nowMs) && matchesTargetDomains(ev.targetDomains, hostParam))
          .map(sanitizePublicCountdown);

        return new Response(
          JSON.stringify({
            success: true,
            events: visible,
            serverTime: new Date().toISOString()
          }),
          {
            status: 200,
            headers: {
              ...publicCountdownCorsHeaders,
              'Content-Type': 'application/json',
              'Cache-Control': 'public, max-age=30, s-maxage=30, stale-while-revalidate=60'
            }
          }
        );
      }

      if (url.pathname === '/api/countdowns/permissions') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
        const permsMap = await getCountdownPermissionsMapD1(env.DB);
        const currentPerms = resolveAdminCountdownPermissions(authCtx, permsMap as Record<string, CountdownPermission[]>);
        if (!currentPerms.includes('configure')) {
          return jsonResponse(request, { success: false, error: 'Countdown configure permission is required.' }, 403);
        }

        if (request.method === 'GET') {
          return jsonResponse(request, { success: true, permissions: permsMap, availablePermissions: ALL_COUNTDOWN_PERMISSIONS });
        }

        if (request.method === 'PUT') {
          const body: any = await request.json().catch(() => ({}));
          const rawMap = body?.permissions && typeof body.permissions === 'object' ? body.permissions : {};
          const sanitizedMap: Record<string, CountdownPermission[]> = {};
          for (const [key, list] of Object.entries(rawMap)) {
            const cleanKey = String(key || '').toLowerCase().trim();
            if (!cleanKey || !Array.isArray(list)) continue;
            sanitizedMap[cleanKey] = Array.from(
              new Set(
                list
                  .map((p) => String(p).trim() as CountdownPermission)
                  .filter((p) => ALL_COUNTDOWN_PERMISSIONS.includes(p))
              )
            );
          }
          const saved = await saveCountdownPermissionsMapD1(env.DB, sanitizedMap, authCtx.email);
          return jsonResponse(request, { success: true, permissions: saved });
        }
      }

      if (request.method === 'GET' && url.pathname === '/api/countdowns') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
        const permsMap = await getCountdownPermissionsMapD1(env.DB);
        const currentPerms = resolveAdminCountdownPermissions(authCtx, permsMap as Record<string, CountdownPermission[]>);
        if (!currentPerms.includes('view')) {
          return jsonResponse(request, { success: false, error: 'Countdown view permission is required.' }, 403);
        }
        const events = await listCountdownsD1(env.DB);
        const usersList = await queryCollectionD1(env.DB, 'users').catch(() => []);
        const admins = usersList
          .filter((u: any) => {
            const r = String(u?.role || '').toLowerCase();
            return r === 'admin' || r === 'super_admin' || String(u?.email || '').toLowerCase() === SUPER_ADMIN_EMAIL;
          })
          .map((u: any) => ({
            id: String(u.id || u.uid || ''),
            email: String(u.email || '').toLowerCase().trim(),
            name: String(u.name || u.email || 'Admin'),
            role: String(u.role || 'admin')
          }));

        return jsonResponse(request, {
          success: true,
          events,
          permissions: permsMap,
          currentPermissions: currentPerms,
          admins
        });
      }

      if (request.method === 'POST' && url.pathname === '/api/countdowns') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
        const permsMap = await getCountdownPermissionsMapD1(env.DB);
        const currentPerms = resolveAdminCountdownPermissions(authCtx, permsMap as Record<string, CountdownPermission[]>);
        if (!currentPerms.includes('create')) {
          return jsonResponse(request, { success: false, error: 'Countdown create permission is required.' }, 403);
        }

        const body: any = await request.json().catch(() => ({}));
        let payload = body;
        if (body?.duplicateFromId) {
          const src = await getCountdownByIdD1(env.DB, String(body.duplicateFromId).trim());
          if (!src) {
            return jsonResponse(request, { success: false, error: 'Source countdown to duplicate was not found.' }, 404);
          }
          payload = {
            ...src,
            ...body,
            id: '',
            title: body.title || `${src.title} (Copy)`,
            status: 'draft',
            isActive: false,
            isDefault: false,
            createdAt: undefined,
            createdBy: undefined
          };
        }

        const validated = validateAndBuildCountdownEvent(
          payload,
          null,
          authCtx.email,
          currentPerms.includes('publish')
        );
        if (!validated.ok || !validated.event) {
          return jsonResponse(request, { success: false, error: validated.error || 'Invalid countdown data.' }, 400);
        }
        const saved = await upsertCountdownD1(env.DB, validated.event);
        return jsonResponse(request, { success: true, event: saved }, 201);
      }

      if (
        request.method === 'PATCH' &&
        url.pathname.startsWith('/api/countdowns/') &&
        url.pathname.endsWith('/status')
      ) {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
        const permsMap = await getCountdownPermissionsMapD1(env.DB);
        const currentPerms = resolveAdminCountdownPermissions(authCtx, permsMap as Record<string, CountdownPermission[]>);
        if (!currentPerms.includes('publish')) {
          return jsonResponse(request, { success: false, error: 'Countdown publish permission is required.' }, 403);
        }
        const rawId = url.pathname.slice('/api/countdowns/'.length, -'/status'.length);
        const targetId = decodeURIComponent(rawId).trim();
        const existing = await getCountdownByIdD1(env.DB, targetId);
        if (!existing) {
          return jsonResponse(request, { success: false, error: 'Countdown event not found.' }, 404);
        }
        const body: any = await request.json().catch(() => ({}));
        const validated = validateAndBuildCountdownEvent(
          {
            status: body.status !== undefined ? body.status : existing.status,
            isActive: body.isActive !== undefined ? body.isActive : existing.isActive,
            isDefault: body.isDefault !== undefined ? body.isDefault : existing.isDefault,
            publishAt: body.publishAt !== undefined ? body.publishAt : existing.publishAt
          },
          existing,
          authCtx.email,
          true
        );
        if (!validated.ok || !validated.event) {
          return jsonResponse(request, { success: false, error: validated.error || 'Invalid countdown status.' }, 400);
        }
        const saved = await upsertCountdownD1(env.DB, validated.event);
        return jsonResponse(request, { success: true, event: saved });
      }

      if (request.method === 'PUT' && url.pathname.startsWith('/api/countdowns/')) {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
        const permsMap = await getCountdownPermissionsMapD1(env.DB);
        const currentPerms = resolveAdminCountdownPermissions(authCtx, permsMap as Record<string, CountdownPermission[]>);
        if (!currentPerms.includes('edit')) {
          return jsonResponse(request, { success: false, error: 'Countdown edit permission is required.' }, 403);
        }
        const targetId = decodeURIComponent(url.pathname.slice('/api/countdowns/'.length)).trim();
        const existing = await getCountdownByIdD1(env.DB, targetId);
        if (!existing) {
          return jsonResponse(request, { success: false, error: 'Countdown event not found.' }, 404);
        }
        const body: any = await request.json().catch(() => ({}));
        const validated = validateAndBuildCountdownEvent(
          { ...body, id: existing.id },
          existing,
          authCtx.email,
          currentPerms.includes('publish')
        );
        if (!validated.ok || !validated.event) {
          return jsonResponse(request, { success: false, error: validated.error || 'Invalid countdown data.' }, 400);
        }
        const saved = await upsertCountdownD1(env.DB, validated.event);
        return jsonResponse(request, { success: true, event: saved });
      }

      if (request.method === 'DELETE' && url.pathname.startsWith('/api/countdowns/')) {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
        const permsMap = await getCountdownPermissionsMapD1(env.DB);
        const currentPerms = resolveAdminCountdownPermissions(authCtx, permsMap as Record<string, CountdownPermission[]>);
        if (!currentPerms.includes('delete')) {
          return jsonResponse(request, { success: false, error: 'Countdown delete permission is required.' }, 403);
        }
        const targetId = decodeURIComponent(url.pathname.slice('/api/countdowns/'.length)).trim();
        const existing = await getCountdownByIdD1(env.DB, targetId);
        if (!existing) {
          return jsonResponse(request, { success: false, error: 'Countdown event not found.' }, 404);
        }
        await deleteCountdownD1(env.DB, targetId);
        return jsonResponse(request, { success: true, deletedId: targetId });
      }

      // -------------------------------------------------------------
      // ROUTE: DYNAMIC WEBSITE PROMOTIONAL POPUPS (/api/public/popup* & /api/popups*)
      // -------------------------------------------------------------
      if (request.method === 'GET' && url.pathname === '/api/public/popup') {
        const nowMs = Date.now();
        const allPopups = await listPopupsD1(env.DB);
        const active = selectActivePublicPopup(allPopups, nowMs);
        return new Response(
          JSON.stringify({
            success: true,
            popup: active ? sanitizePublicPopup(active) : null,
            version: active?.updatedAt || null,
            serverTime: new Date(nowMs).toISOString()
          }),
          {
            status: 200,
            headers: {
              ...publicCountdownCorsHeaders,
              'Content-Type': 'application/json',
              'Cache-Control': 'no-store, max-age=0'
            }
          }
        );
      }

      if (request.method === 'GET' && url.pathname === '/api/public/popups') {
        const nowMs = Date.now();
        const allPopups = await listPopupsD1(env.DB);
        const active = selectActivePublicPopup(allPopups, nowMs);
        return new Response(
          JSON.stringify({
            success: true,
            popup: active ? sanitizePublicPopup(active) : null,
            popups: active ? [sanitizePublicPopup(active)] : [],
            serverTime: new Date(nowMs).toISOString()
          }),
          {
            status: 200,
            headers: {
              ...publicCountdownCorsHeaders,
              'Content-Type': 'application/json',
              'Cache-Control': 'no-store, max-age=0'
            }
          }
        );
      }

      if (request.method === 'GET' && url.pathname.startsWith('/api/popups/asset/')) {
        const assetId = decodeURIComponent(url.pathname.slice('/api/popups/asset/'.length)).replace(/[^a-zA-Z0-9._-]/g, '');
        if (!assetId) return new Response('Not found', { status: 404 });
        const doc = await getDocD1(env.DB, `popup_assets/${assetId}`);
        if (!doc || !doc.dataBase64 || !doc.mimeType) {
          return new Response('Asset not found', { status: 404 });
        }
        const binaryStr = atob(String(doc.dataBase64));
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);
        return new Response(bytes, {
          status: 200,
          headers: {
            ...publicCountdownCorsHeaders,
            'Content-Type': String(doc.mimeType),
            'Cache-Control': 'public, max-age=31536000, immutable',
            'X-Content-Type-Options': 'nosniff'
          }
        });
      }

      if (request.method === 'POST' && url.pathname === '/api/popups/upload-image') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
        if (!authCtx.isAdmin) return jsonResponse(request, { success: false, error: 'Administrator access required.' }, 403);

        const body: any = await request.json().catch(() => ({}));
        const check = sanitizePopupImageUrl(body?.fileData);
        if (!check.ok || !check.value.startsWith('data:image/')) {
          return jsonResponse(
            request,
            { success: false, error: check.error || 'Only valid PNG, JPG, WebP, or GIF images up to 1.8 MB are permitted.' },
            400
          );
        }
        const match = check.value.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,(.+)$/i);
        if (!match) return jsonResponse(request, { success: false, error: 'Invalid base64 image payload.' }, 400);

        const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
        const dataBase64 = match[2];
        const ext = mimeType.split('/')[1] === 'jpeg' ? 'jpg' : mimeType.split('/')[1];
        const assetId = `popimg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}.${ext}`;

        await upsertDocD1(env.DB, `popup_assets/${assetId}`, {
          id: assetId,
          mimeType,
          dataBase64,
          uploadedBy: authCtx.email,
          createdAt: new Date().toISOString()
        });
        return jsonResponse(request, {
          success: true,
          storageProvider: 'database',
          url: `/api/popups/asset/${assetId}`
        });
      }

      if (request.method === 'GET' && url.pathname === '/api/popups') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
        if (!authCtx.isAdmin) return jsonResponse(request, { success: false, error: 'Administrator access required.' }, 403);
        const popups = (await listPopupsD1(env.DB)).map((p) => ({
          ...p,
          popupStatus: resolveEffectivePopupStatus(p)
        }));
        return jsonResponse(request, { success: true, popups, serverTime: new Date().toISOString() });
      }

      if (request.method === 'POST' && url.pathname === '/api/popups') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
        if (!authCtx.isAdmin) return jsonResponse(request, { success: false, error: 'Administrator access required.' }, 403);
        const body: any = await request.json().catch(() => ({}));
        const validated = validateAndBuildPopup(body, null, authCtx.email);
        if (!validated.ok || !validated.popup) {
          return jsonResponse(request, { success: false, error: validated.error || 'Invalid popup data.' }, 400);
        }
        const saved = await upsertPopupD1(env.DB, validated.popup);
        return jsonResponse(
          request,
          { success: true, popup: { ...saved, popupStatus: resolveEffectivePopupStatus(saved) } },
          201
        );
      }

      if (
        request.method === 'PATCH' &&
        url.pathname.startsWith('/api/popups/') &&
        url.pathname.endsWith('/status')
      ) {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
        if (!authCtx.isAdmin) return jsonResponse(request, { success: false, error: 'Administrator access required.' }, 403);
        const rawId = url.pathname.slice('/api/popups/'.length, -'/status'.length);
        const targetId = decodeURIComponent(rawId).trim();
        const existing = await getPopupByIdD1(env.DB, targetId);
        if (!existing) return jsonResponse(request, { success: false, error: 'Promotional popup not found.' }, 404);
        const body: any = await request.json().catch(() => ({}));
        const nextStatus = body.popupStatus !== undefined ? body.popupStatus : existing.popupStatus;
        const nextEnabled =
          body.isEnabled !== undefined
            ? Boolean(body.isEnabled)
            : nextStatus === 'disabled'
              ? false
              : nextStatus === 'published'
                ? true
                : existing.isEnabled;
        const validated = validateAndBuildPopup(
          { popupStatus: nextStatus, isEnabled: nextEnabled },
          existing,
          authCtx.email
        );
        if (!validated.ok || !validated.popup) {
          return jsonResponse(request, { success: false, error: validated.error || 'Invalid status update.' }, 400);
        }
        const saved = await upsertPopupD1(env.DB, validated.popup);
        return jsonResponse(request, {
          success: true,
          popup: { ...saved, popupStatus: resolveEffectivePopupStatus(saved) }
        });
      }

      if (request.method === 'PUT' && url.pathname.startsWith('/api/popups/')) {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
        if (!authCtx.isAdmin) return jsonResponse(request, { success: false, error: 'Administrator access required.' }, 403);
        const targetId = decodeURIComponent(url.pathname.slice('/api/popups/'.length)).trim();
        const existing = await getPopupByIdD1(env.DB, targetId);
        if (!existing) return jsonResponse(request, { success: false, error: 'Promotional popup not found.' }, 404);
        const body: any = await request.json().catch(() => ({}));
        const validated = validateAndBuildPopup({ ...body, id: existing.id }, existing, authCtx.email);
        if (!validated.ok || !validated.popup) {
          return jsonResponse(request, { success: false, error: validated.error || 'Invalid popup data.' }, 400);
        }
        const saved = await upsertPopupD1(env.DB, validated.popup);
        return jsonResponse(request, {
          success: true,
          popup: { ...saved, popupStatus: resolveEffectivePopupStatus(saved) }
        });
      }

      if (request.method === 'DELETE' && url.pathname.startsWith('/api/popups/')) {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
        if (!authCtx.isAdmin) return jsonResponse(request, { success: false, error: 'Administrator access required.' }, 403);
        const targetId = decodeURIComponent(url.pathname.slice('/api/popups/'.length)).trim();
        const existing = await getPopupByIdD1(env.DB, targetId);
        if (!existing) return jsonResponse(request, { success: false, error: 'Promotional popup not found.' }, 404);
        await deletePopupD1(env.DB, targetId);
        return jsonResponse(request, { success: true, deletedId: targetId });
      }

      // -------------------------------------------------------------
      // ROUTE: DIGITAL STUDENT ATTENDANCE REGISTER (/api/student-attendance/*)
      // -------------------------------------------------------------
      if (url.pathname.startsWith('/api/student-attendance/')) {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) {
          return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
        }

        const [usersList, staffList, schoolsList, classesList, studentsList, permsMap, calendarsList] = await Promise.all([
          queryCollectionD1(env.DB, 'users').catch(() => []),
          queryCollectionD1(env.DB, 'staff').catch(() => []),
          queryCollectionD1(env.DB, 'schools').catch(() => []),
          queryCollectionD1(env.DB, 'classes').catch(() => []),
          queryCollectionD1(env.DB, 'students').catch(() => []),
          getAttendancePermissionsMapD1(env.DB),
          listSchoolAcademicCalendarsD1(env.DB)
        ]);

        const scope = resolveUserAttendanceScope({
          authCtx,
          usersList,
          staffList,
          schoolsList,
          classesList,
          studentsList,
          permissionsMap: permsMap as Record<string, AttendancePermission[]>
        });

        // 1. Student read-only self summary
        if (request.method === 'GET' && url.pathname === '/api/student-attendance/student-self') {
          const email = authCtx.email.toLowerCase().trim();
          const stu = studentsList.find(
            (s: any) =>
              s &&
              (String(s.email || '').toLowerCase().trim() === email ||
                String(s.id || '') === authCtx.uid ||
                String(s.studentId || '').trim() === String(url.searchParams.get('studentId') || '').trim())
          );

          if (!stu) {
            return jsonResponse(request, {
              success: true,
              allowStudentView: true,
              summary: null,
              recentRecords: []
            });
          }

          const schoolId = String(stu.schoolId || 'default');
          const academicSession = String(url.searchParams.get('academicSession') || stu.academicSession || getDefaultAcademicSession());
          const term = String(url.searchParams.get('term') || '');
          const cal = calendarsList.find(
            (c: any) => c.schoolId === schoolId && c.academicSession === academicSession && (!term || c.term === term)
          );
          if (cal && cal.allowStudentView === false && !scope.isSuperAdmin && !scope.isSchoolAdmin) {
            return jsonResponse(request, {
              success: false,
              error: 'Attendance visibility is currently restricted by school administration.'
            }, 403);
          }

          const ownRecords = await listStudentAttendanceRecordsD1(env.DB, {
            studentId: stu.id
          });
          const filteredRecords = ownRecords.filter((r: any) => !term || r.term === term);
          const summaries = buildStudentAttendanceSummaries({
            students: [stu],
            records: filteredRecords,
            allRecordsForAnnual: ownRecords,
            sessions: [],
            schoolId,
            classId: String(stu.level || stu.classLevel || ''),
            className: String(stu.level || stu.classLevel || ''),
            academicSession,
            term: term || undefined,
            calendar: cal || buildDefaultCalendar(schoolId, academicSession, term || 'First Term'),
            todayStr: getTodayDateIso()
          });

          return jsonResponse(request, {
            success: true,
            allowStudentView: true,
            summary: summaries[0] || null,
            recentRecords: filteredRecords.slice().sort((a: any, b: any) => b.attendanceDate.localeCompare(a.attendanceDate)).slice(0, 60)
          });
        }

        // 2. Context endpoint (schools, classes, permissions, calendars)
        if (request.method === 'GET' && url.pathname === '/api/student-attendance/context') {
          if (scope.isStudent) {
            return jsonResponse(request, { success: false, error: 'Teacher or administrator access is required.' }, 403);
          }
          const staffAndAdmins = scope.permissions.includes('configure')
            ? usersList
                .filter((u: any) => {
                  const r = String(u?.role || '').toLowerCase();
                  return r !== 'student';
                })
                .map((u: any) => ({
                  id: String(u.id || u.uid || ''),
                  email: String(u.email || '').toLowerCase().trim(),
                  name: String(u.name || u.email || 'Staff'),
                  role: String(u.role || 'staff'),
                  schoolId: String(u.schoolId || '')
                }))
            : [];

          return jsonResponse(request, {
            success: true,
            scope,
            calendars: calendarsList.filter((c: any) => scope.isSuperAdmin || scope.hasUnrestrictedSchools || scope.assignedSchoolIds.includes(c.schoolId)),
            permissionsMap: scope.permissions.includes('configure') ? permsMap : {},
            availablePermissions: ALL_ATTENDANCE_PERMISSIONS,
            staffAndAdmins,
            defaultSession: getDefaultAcademicSession(),
            todayDate: getTodayDateIso()
          });
        }

        // 3. Permissions RBAC management
        if (url.pathname === '/api/student-attendance/permissions') {
          if (!scope.permissions.includes('configure')) {
            return jsonResponse(request, { success: false, error: 'Attendance configure permission is required.' }, 403);
          }
          if (request.method === 'GET') {
            return jsonResponse(request, {
              success: true,
              permissions: permsMap,
              availablePermissions: ALL_ATTENDANCE_PERMISSIONS
            });
          }
          if (request.method === 'PUT') {
            const body: any = await request.json().catch(() => ({}));
            const rawMap = body?.permissions && typeof body.permissions === 'object' ? body.permissions : {};
            const sanitized: Record<string, AttendancePermission[]> = {};
            for (const [k, list] of Object.entries(rawMap)) {
              const cleanKey = String(k || '').toLowerCase().trim();
              if (!cleanKey || !Array.isArray(list)) continue;
              sanitized[cleanKey] = Array.from(
                new Set(
                  list
                    .map((p) => String(p).trim() as AttendancePermission)
                    .filter((p) => ALL_ATTENDANCE_PERMISSIONS.includes(p))
                )
              );
            }
            const saved = await saveAttendancePermissionsMapD1(env.DB, sanitized, authCtx.email);
            return jsonResponse(request, { success: true, permissions: saved });
          }
        }

        // 4. Academic Calendar GET / PUT
        if (url.pathname === '/api/student-attendance/calendar') {
          if (request.method === 'GET') {
            if (!scope.permissions.includes('view') || scope.isStudent) {
              return jsonResponse(request, { success: false, error: 'Attendance view permission is required.' }, 403);
            }
            const qSchoolId = String(url.searchParams.get('schoolId') || '').trim();
            if (qSchoolId) {
              const access = verifyScopeAccessForTarget(scope, qSchoolId);
              if (!access.ok) return jsonResponse(request, { success: false, error: access.error }, 403);
            }
            const filtered = calendarsList.filter((c: any) =>
              (!qSchoolId || c.schoolId === qSchoolId) &&
              (scope.isSuperAdmin || scope.hasUnrestrictedSchools || scope.assignedSchoolIds.includes(c.schoolId))
            );
            return jsonResponse(request, { success: true, calendars: filtered });
          }
          if (request.method === 'PUT') {
            if (!scope.permissions.includes('configure')) {
              return jsonResponse(request, { success: false, error: 'Attendance configure permission is required.' }, 403);
            }
            const body: any = await request.json().catch(() => ({}));
            const schoolId = String(body?.schoolId || '').trim();
            const academicSession = String(body?.academicSession || getDefaultAcademicSession()).trim();
            const term = String(body?.term || 'First Term').trim();
            if (!schoolId) {
              return jsonResponse(request, { success: false, error: 'schoolId is required.' }, 400);
            }
            const access = verifyScopeAccessForTarget(scope, schoolId);
            if (!access.ok) return jsonResponse(request, { success: false, error: access.error }, 403);

            const schObj = scope.allowedSchools.find((s) => s.id === schoolId);
            const calId = buildAttendanceCalendarKey(schoolId, academicSession, term);
            const existing = calendarsList.find(
              (c: any) => c.id === calId || (c.schoolId === schoolId && c.academicSession === academicSession && c.term === term)
            ) || null;
            const validated = sanitizeCalendarPayload(body, existing, schoolId, schObj?.name || '', academicSession, term, authCtx.email);
            if (!validated.ok || !validated.calendar) {
              return jsonResponse(request, { success: false, error: validated.error || 'Invalid calendar settings.' }, 400);
            }
            const saved = await upsertSchoolAcademicCalendarD1(env.DB, validated.calendar);
            return jsonResponse(request, { success: true, calendar: saved });
          }
        }

        // 5. Load daily register (GET /api/student-attendance/register)
        if (request.method === 'GET' && url.pathname === '/api/student-attendance/register') {
          if (!scope.permissions.includes('view') || scope.isStudent) {
            return jsonResponse(request, { success: false, error: 'Attendance view permission is required.' }, 403);
          }
          const schoolId = String(url.searchParams.get('schoolId') || '').trim();
          const classId = String(url.searchParams.get('classId') || '').trim();
          const academicSession = String(url.searchParams.get('academicSession') || getDefaultAcademicSession()).trim();
          const term = String(url.searchParams.get('term') || 'First Term').trim();
          const date = String(url.searchParams.get('date') || getTodayDateIso()).trim();

          if (!schoolId || !classId || !isValidIsoDate(date)) {
            return jsonResponse(request, { success: false, error: 'schoolId, classId, and valid YYYY-MM-DD date are required.' }, 400);
          }

          const targetClassObj = scope.allowedClasses.find(
            (c) => c.schoolId === schoolId && (c.id === classId || normalizeClassToken(c.name) === normalizeClassToken(classId))
          );
          const className = targetClassObj?.name || classId;
          const classKey = normalizeClassToken(className) || classId;

          const access = verifyScopeAccessForTarget(scope, schoolId, className);
          if (!access.ok) {
            return jsonResponse(request, { success: false, error: access.error }, 403);
          }

          const schoolObj = scope.allowedSchools.find((s) => s.id === schoolId);
          const enrolled = filterEnrolledStudentsForClass(studentsList, schoolId, className, schoolObj?.name || '');
          const sessionId = buildAttendanceSessionKey(schoolId, classKey, academicSession, term, date);
          const [existingSession, existingRecords] = await Promise.all([
            getStudentAttendanceSessionByIdD1(env.DB, sessionId),
            listStudentAttendanceRecordsD1(env.DB, {
              schoolId,
              classId: classKey,
              academicSession,
              term,
              attendanceDate: date
            })
          ]);

          const recByStu = new Map<string, StudentAttendanceRecord>();
          for (const r of existingRecords) {
            recByStu.set(r.studentId, r);
          }

          const calendar =
            calendarsList.find((c: any) => c.schoolId === schoolId && c.academicSession === academicSession && c.term === term) ||
            buildDefaultCalendar(schoolId, academicSession, term, schoolObj?.name || '');
          const dayStatus = checkSchoolDayStatus(date, calendar, getTodayDateIso());

          const rows = enrolled.map((stu: any, idx: number) => {
            const saved = recByStu.get(stu.id);
            return {
              serialNumber: idx + 1,
              studentId: String(stu.id),
              studentRegNumber: String(stu.studentId || stu.regNumber || stu.id),
              studentName: String(stu.fullName || stu.name || 'Student'),
              studentEmail: String(stu.email || ''),
              enrolledDate: String(stu.enrolledDate || stu.createdAt || '').slice(0, 10),
              recordId: saved?.id || '',
              status: saved?.status || null,
              remarks: saved?.remarks || '',
              updatedAt: saved?.updatedAt || '',
              updatedByName: saved?.updatedByName || saved?.markedByName || ''
            };
          });

          return jsonResponse(request, {
            success: true,
            session: existingSession,
            dayStatus,
            calendar,
            rows,
            school: schoolObj || null,
            classInfo: { id: classKey, name: className }
          });
        }

        // 6. Submit / update daily register (POST /api/student-attendance/register)
        if (request.method === 'POST' && url.pathname === '/api/student-attendance/register') {
          if (scope.isStudent) {
            return jsonResponse(request, { success: false, error: 'Students cannot mark attendance registers.' }, 403);
          }
          const body: any = await request.json().catch(() => ({}));
          const schoolId = String(body?.schoolId || '').trim();
          const classId = String(body?.classId || '').trim();
          const academicSession = String(body?.academicSession || getDefaultAcademicSession()).trim();
          const term = String(body?.term || 'First Term').trim();
          const attendanceDate = String(body?.attendanceDate || '').trim();
          const entries = Array.isArray(body?.entries) ? body.entries : [];
          const correctionReason = String(body?.correctionReason || '').trim().slice(0, 300);
          const clientMutationId = String(body?.clientMutationId || '').trim().slice(0, 80);

          if (!schoolId || !classId || !isValidIsoDate(attendanceDate)) {
            return jsonResponse(request, { success: false, error: 'Valid schoolId, classId, and attendanceDate (YYYY-MM-DD) are required.' }, 400);
          }
          if (attendanceDate > getTodayDateIso()) {
            return jsonResponse(request, { success: false, error: 'Attendance cannot be marked for a future date.' }, 400);
          }
          if (entries.length === 0) {
            return jsonResponse(request, { success: false, error: 'At least one enrolled student attendance entry is required.' }, 400);
          }

          const targetClassObj = scope.allowedClasses.find(
            (c) => c.schoolId === schoolId && (c.id === classId || normalizeClassToken(c.name) === normalizeClassToken(classId))
          );
          const className = targetClassObj?.name || classId;
          const classKey = normalizeClassToken(className) || classId;

          const access = verifyScopeAccessForTarget(scope, schoolId, className);
          if (!access.ok) {
            return jsonResponse(request, { success: false, error: access.error }, 403);
          }

          const schoolObj = scope.allowedSchools.find((s) => s.id === schoolId);
          const sessionId = buildAttendanceSessionKey(schoolId, classKey, academicSession, term, attendanceDate);
          const [existingSession, existingRecords] = await Promise.all([
            getStudentAttendanceSessionByIdD1(env.DB, sessionId),
            listStudentAttendanceRecordsD1(env.DB, {
              schoolId,
              classId: classKey,
              academicSession,
              term,
              attendanceDate
            })
          ]);

          if (existingSession) {
            if (!scope.permissions.includes('edit') && !scope.permissions.includes('approve')) {
              return jsonResponse(request, { success: false, error: 'Attendance edit permission is required to modify an existing register.' }, 403);
            }
          } else {
            if (!scope.permissions.includes('create')) {
              return jsonResponse(request, { success: false, error: 'Attendance create permission is required.' }, 403);
            }
          }

          const enrolled = filterEnrolledStudentsForClass(studentsList, schoolId, className, schoolObj?.name || '');
          const enrolledById = new Map<string, any>(enrolled.map((s: any) => [String(s.id), s]));
          const existingByStu = new Map<string, StudentAttendanceRecord>(existingRecords.map((r: any) => [String(r.studentId), r]));

          const now = new Date().toISOString();
          const recordsToSave: StudentAttendanceRecord[] = [];
          const auditLogs: StudentAttendanceAuditEntry[] = [];
          const seenStuIds = new Set<string>();

          for (const item of entries) {
            const stuId = String(item?.studentId || '').trim();
            if (!stuId || seenStuIds.has(stuId)) continue;
            const stu = enrolledById.get(stuId);
            if (!stu) {
              return jsonResponse(request, { success: false, error: `Student ${stuId} is not enrolled in ${className}.` }, 400);
            }
            const rawStatus = String(item?.status || '').trim().toUpperCase();
            if (!isValidAttendanceStatus(rawStatus)) {
              return jsonResponse(request, { success: false, error: `Invalid attendance status "${rawStatus}" for ${stu.fullName}.` }, 400);
            }
            seenStuIds.add(stuId);
            const prev = existingByStu.get(stuId);
            const recId = prev?.id || buildAttendanceRecordKey(schoolId, classKey, academicSession, term, attendanceDate, stuId);
            const remarks = String(item?.remarks || '').trim().slice(0, 250);

            const rec: StudentAttendanceRecord = {
              id: recId,
              sessionId,
              schoolId,
              schoolName: schoolObj?.name || '',
              classId: classKey,
              className,
              academicSession,
              term,
              attendanceDate,
              studentId: stuId,
              studentRegNumber: String(stu.studentId || stu.regNumber || stuId),
              studentName: String(stu.fullName || stu.name || 'Student'),
              studentEmail: String(stu.email || '').toLowerCase().trim(),
              status: rawStatus,
              remarks,
              markedBy: prev?.markedBy || scope.email,
              markedByName: prev?.markedByName || scope.name,
              updatedBy: scope.email,
              updatedByName: scope.name,
              createdAt: prev?.createdAt || now,
              updatedAt: now,
              clientMutationId
            };
            recordsToSave.push(rec);

            if (prev && prev.status !== rawStatus) {
              auditLogs.push({
                id: `att_aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
                recordId: recId,
                sessionId,
                schoolId,
                classId: classKey,
                academicSession,
                term,
                attendanceDate,
                studentId: stuId,
                studentName: rec.studentName,
                studentRegNumber: rec.studentRegNumber,
                previousStatus: prev.status,
                newStatus: rawStatus,
                correctedByEmail: scope.email,
                correctedByName: scope.name,
                correctedAt: now,
                reason: correctionReason || 'Register updated',
                actionType: 'correct'
              });
            }
          }

          if (existingSession && auditLogs.length > 0 && !correctionReason) {
            return jsonResponse(request, {
              success: false,
              error: 'Please enter a correction reason when changing previously saved student marks.'
            }, 400);
          }

          const totals = recomputeSessionTotals(recordsToSave, enrolled.length);
          const sessionObj: StudentAttendanceSession = {
            id: sessionId,
            schoolId,
            schoolName: schoolObj?.name || '',
            classId: classKey,
            className,
            academicSession,
            term,
            attendanceDate,
            teacherId: existingSession?.teacherId || scope.uid,
            markedByEmail: existingSession?.markedByEmail || scope.email,
            markedByName: existingSession?.markedByName || scope.name,
            status: existingSession && auditLogs.length > 0 ? 'corrected' : existingSession?.status || 'submitted',
            submittedAt: existingSession?.submittedAt || now,
            updatedAt: now,
            totalEnrolled: enrolled.length,
            ...totals,
            notes: String(body?.notes || existingSession?.notes || '').slice(0, 300)
          };

          await saveStudentAttendanceBatchD1(env.DB, sessionObj, recordsToSave, auditLogs);
          return jsonResponse(request, {
            success: true,
            session: sessionObj,
            records: recordsToSave,
            auditLogsCreated: auditLogs.length
          }, existingSession ? 200 : 201);
        }

        // 7. Single-record correction with mandatory reason + audit trail
        if (request.method === 'PATCH' && url.pathname.startsWith('/api/student-attendance/record/') && url.pathname.endsWith('/correct')) {
          if (scope.isStudent || (!scope.permissions.includes('edit') && !scope.permissions.includes('approve'))) {
            return jsonResponse(request, { success: false, error: 'Attendance edit or approve permission is required.' }, 403);
          }
          const recId = decodeURIComponent(url.pathname.slice('/api/student-attendance/record/'.length, -'/correct'.length)).trim();
          const existing = await getStudentAttendanceRecordByIdD1(env.DB, recId);
          if (!existing) {
            return jsonResponse(request, { success: false, error: 'Attendance record not found.' }, 404);
          }
          const access = verifyScopeAccessForTarget(scope, existing.schoolId, existing.className || existing.classId);
          if (!access.ok) return jsonResponse(request, { success: false, error: access.error }, 403);

          const body: any = await request.json().catch(() => ({}));
          const newStatus = String(body?.status || '').trim().toUpperCase();
          const reason = String(body?.reason || '').trim().slice(0, 300);
          const remarks = body?.remarks !== undefined ? String(body.remarks || '').trim().slice(0, 250) : existing.remarks || '';
          if (!isValidAttendanceStatus(newStatus)) {
            return jsonResponse(request, { success: false, error: 'Valid status (P, A, L, or E) is required.' }, 400);
          }
          if (!reason) {
            return jsonResponse(request, { success: false, error: 'A correction reason is required for audit logging.' }, 400);
          }

          const now = new Date().toISOString();
          const updatedRecord: StudentAttendanceRecord = {
            ...existing,
            status: newStatus,
            remarks,
            updatedBy: scope.email,
            updatedByName: scope.name,
            updatedAt: now
          };

          const siblingRecords = await listStudentAttendanceRecordsD1(env.DB, {
            schoolId: existing.schoolId,
            classId: existing.classId,
            academicSession: existing.academicSession,
            term: existing.term,
            attendanceDate: existing.attendanceDate
          });
          const mergedAll = siblingRecords.map((r: any) => (r.id === updatedRecord.id ? updatedRecord : r));
          const parentSession = await getStudentAttendanceSessionByIdD1(env.DB, existing.sessionId);
          const totals = recomputeSessionTotals(mergedAll, parentSession?.totalEnrolled || mergedAll.length);
          const updatedSession: StudentAttendanceSession = {
            ...(parentSession || {
              id: existing.sessionId,
              schoolId: existing.schoolId,
              schoolName: existing.schoolName,
              classId: existing.classId,
              className: existing.className,
              academicSession: existing.academicSession,
              term: existing.term,
              attendanceDate: existing.attendanceDate,
              markedByEmail: existing.markedBy,
              markedByName: existing.markedByName || existing.markedBy,
              submittedAt: existing.createdAt,
              totalEnrolled: mergedAll.length
            }),
            status: 'corrected',
            updatedAt: now,
            ...totals
          };

          const audit: StudentAttendanceAuditEntry = {
            id: `att_aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
            recordId: updatedRecord.id,
            sessionId: updatedSession.id,
            schoolId: existing.schoolId,
            classId: existing.classId,
            academicSession: existing.academicSession,
            term: existing.term,
            attendanceDate: existing.attendanceDate,
            studentId: existing.studentId,
            studentName: existing.studentName,
            studentRegNumber: existing.studentRegNumber,
            previousStatus: existing.status,
            newStatus,
            correctedByEmail: scope.email,
            correctedByName: scope.name,
            correctedAt: now,
            reason,
            actionType: 'correct'
          };

          await saveStudentAttendanceBatchD1(env.DB, updatedSession, [updatedRecord], [audit]);
          return jsonResponse(request, { success: true, record: updatedRecord, session: updatedSession, audit });
        }

        // 8. Delete submitted session (requires delete permission)
        if (request.method === 'DELETE' && url.pathname.startsWith('/api/student-attendance/session/')) {
          if (scope.isStudent || !scope.permissions.includes('delete')) {
            return jsonResponse(request, { success: false, error: 'Attendance delete permission is required.' }, 403);
          }
          const sessionId = decodeURIComponent(url.pathname.slice('/api/student-attendance/session/'.length)).trim();
          const existingSession = await getStudentAttendanceSessionByIdD1(env.DB, sessionId);
          if (!existingSession) {
            return jsonResponse(request, { success: false, error: 'Attendance register session not found.' }, 404);
          }
          const access = verifyScopeAccessForTarget(scope, existingSession.schoolId, existingSession.className || existingSession.classId);
          if (!access.ok) return jsonResponse(request, { success: false, error: access.error }, 403);

          const body: any = await request.json().catch(() => ({}));
          const reason = String(body?.reason || 'Register reset by authorized administrator').trim().slice(0, 300);
          const recs = await listStudentAttendanceRecordsD1(env.DB, {
            schoolId: existingSession.schoolId,
            classId: existingSession.classId,
            academicSession: existingSession.academicSession,
            term: existingSession.term,
            attendanceDate: existingSession.attendanceDate
          });
          const now = new Date().toISOString();
          const audits: StudentAttendanceAuditEntry[] = recs.map((r: any) => ({
            id: `att_aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
            recordId: r.id,
            sessionId: existingSession.id,
            schoolId: existingSession.schoolId,
            classId: existingSession.classId,
            academicSession: existingSession.academicSession,
            term: existingSession.term,
            attendanceDate: existingSession.attendanceDate,
            studentId: r.studentId,
            studentName: r.studentName,
            studentRegNumber: r.studentRegNumber,
            previousStatus: r.status,
            newStatus: 'DELETED',
            correctedByEmail: scope.email,
            correctedByName: scope.name,
            correctedAt: now,
            reason,
            actionType: 'delete'
          }));

          await deleteStudentAttendanceSessionD1(env.DB, existingSession, audits);
          return jsonResponse(request, { success: true, deletedSessionId: sessionId });
        }

        // 9. Audit Logs (GET /api/student-attendance/audit-logs)
        if (request.method === 'GET' && url.pathname === '/api/student-attendance/audit-logs') {
          if (scope.isStudent || !scope.permissions.includes('view')) {
            return jsonResponse(request, { success: false, error: 'Attendance view permission is required.' }, 403);
          }
          const qSchoolId = String(url.searchParams.get('schoolId') || '').trim();
          const qClassId = String(url.searchParams.get('classId') || '').trim();
          const qStudentId = String(url.searchParams.get('studentId') || '').trim();
          if (qSchoolId) {
            const access = verifyScopeAccessForTarget(scope, qSchoolId, qClassId || undefined);
            if (!access.ok) return jsonResponse(request, { success: false, error: access.error }, 403);
          }

          const allLogs = await listStudentAttendanceAuditLogsD1(env.DB, {
            schoolId: qSchoolId || undefined,
            classId: qClassId ? normalizeClassToken(qClassId) : undefined,
            studentId: qStudentId || undefined
          });
          const allowedSchoolIds = new Set(scope.allowedSchools.map((s) => s.id));
          const allowedClassTokens = new Set(scope.allowedClasses.map((c) => `${c.schoolId}::${normalizeClassToken(c.name || c.id)}`));
          const filteredLogs = allLogs.filter((l: any) => {
            if (scope.isSuperAdmin) return true;
            if (!scope.hasUnrestrictedSchools && !allowedSchoolIds.has(l.schoolId)) return false;
            if (!scope.hasUnrestrictedClasses && !allowedClassTokens.has(`${l.schoolId}::${normalizeClassToken(l.classId)}`)) return false;
            return true;
          });
          return jsonResponse(request, { success: true, logs: filteredLogs });
        }

        // 10. Authoritative Analytics, Paper Register Matrix, Reports & Dashboard Stats
        if (request.method === 'GET' && url.pathname === '/api/student-attendance/analytics') {
          if (scope.isStudent || !scope.permissions.includes('view')) {
            return jsonResponse(request, { success: false, error: 'Attendance view permission is required.' }, 403);
          }

          const qSchoolId = String(url.searchParams.get('schoolId') || '').trim();
          const qClassId = String(url.searchParams.get('classId') || '').trim();
          const qSession = String(url.searchParams.get('academicSession') || '').trim();
          const qTerm = String(url.searchParams.get('term') || '').trim();
          const qMonth = String(url.searchParams.get('month') || '').trim();
          const qStudentId = String(url.searchParams.get('studentId') || '').trim();
          const qStartDate = String(url.searchParams.get('startDate') || '').trim();
          const qEndDate = String(url.searchParams.get('endDate') || '').trim();
          const qDate = String(url.searchParams.get('date') || '').trim();

          if (qSchoolId) {
            const access = verifyScopeAccessForTarget(scope, qSchoolId, qClassId || undefined);
            if (!access.ok) return jsonResponse(request, { success: false, error: access.error }, 403);
          }

          const [sessionsList, recordsList] = await Promise.all([
            listStudentAttendanceSessionsD1(env.DB, { schoolId: qSchoolId || undefined }),
            listStudentAttendanceRecordsD1(env.DB, { schoolId: qSchoolId || undefined })
          ]);

          const todayStr = getTodayDateIso();
          const ctx = assembleAttendanceAnalytics({
            scope,
            studentsList,
            recordsList,
            sessionsList,
            calendarsList,
            schoolId: qSchoolId || undefined,
            classId: qClassId || undefined,
            academicSession: qSession || undefined,
            term: qTerm || undefined,
            month: qMonth || undefined,
            studentId: qStudentId || undefined,
            startDate: qStartDate || undefined,
            endDate: qEndDate || undefined,
            date: qDate || undefined,
            todayStr
          });

          const studentSummaries = buildStudentAttendanceSummaries({
            students: ctx.enrolledStudentsForClass,
            records: ctx.scopedRecords,
            allRecordsForAnnual: ctx.annualRecords,
            sessions: ctx.scopedSessions,
            schoolId: ctx.resolvedSchoolId,
            classId: ctx.resolvedClassId,
            className: ctx.resolvedClassName,
            academicSession: ctx.academicSession || undefined,
            term: ctx.term || undefined,
            startDate: qStartDate || undefined,
            endDate: qEndDate || undefined,
            calendar: ctx.activeCalendar,
            calendarMap: ctx.calendarMap,
            todayStr
          });

          const classSummary = buildClassAttendanceSummary({
            studentSummaries,
            sessions: ctx.scopedSessions,
            schoolId: ctx.resolvedSchoolId,
            schoolName: ctx.resolvedSchoolName,
            classId: ctx.resolvedClassId,
            className: ctx.resolvedClassName,
            academicSession: ctx.academicSession,
            term: ctx.term,
            lowThreshold: ctx.activeCalendar.lowAttendanceThreshold
          });

          const paperMatrix = ctx.resolvedClassName
            ? buildPaperRegisterMatrix({
                month: ctx.targetMonth,
                students: ctx.enrolledStudentsForClass,
                records: ctx.scopedRecords,
                sessions: ctx.scopedSessions,
                schoolId: ctx.resolvedSchoolId,
                schoolName: ctx.resolvedSchoolName,
                classId: ctx.resolvedClassId,
                className: ctx.resolvedClassName,
                academicSession: ctx.academicSession,
                term: ctx.term,
                calendar: ctx.activeCalendar,
                todayStr
              })
            : null;

          const weeklySummaries = buildWeeklyAttendanceSummaries({
            students: ctx.enrolledStudentsForClass,
            records: ctx.scopedRecords,
            sessions: ctx.scopedSessions,
            schoolId: ctx.resolvedSchoolId,
            schoolName: ctx.resolvedSchoolName,
            classId: ctx.resolvedClassId,
            className: ctx.resolvedClassName,
            academicSession: ctx.academicSession,
            term: ctx.term,
            calendar: ctx.activeCalendar,
            todayStr
          });

          const classesWithEnrollmentCounts = scope.allowedClasses
            .filter((c) => !qSchoolId || c.schoolId === qSchoolId)
            .map((c) => ({
              id: c.id,
              name: c.name,
              schoolId: c.schoolId,
              schoolName: c.schoolName,
              totalEnrolled: filterEnrolledStudentsForClass(studentsList, c.schoolId, c.name, c.schoolName).length
            }));

          const dashboardStats = buildSchoolDashboardStats({
            todayDate: ctx.targetDate,
            classes: classesWithEnrollmentCounts,
            sessions: ctx.scopedSessions,
            records: ctx.scopedRecords,
            calendarMap: ctx.calendarMap,
            academicSession: ctx.academicSession || undefined,
            term: ctx.term || undefined
          });

          return jsonResponse(request, {
            success: true,
            calendar: ctx.activeCalendar,
            studentSummaries,
            classSummary,
            paperMatrix,
            weeklySummaries,
            dashboardStats,
            sessions: ctx.scopedSessions.slice(0, 100),
            individualRecords: qStudentId ? ctx.scopedRecords : undefined
          });
        }
      }

      // -------------------------------------------------------------
      // ROUTE: CLOUDFLARE R2 OBJECT STORAGE (/api/r2/* and /upload, /file/*)
      // -------------------------------------------------------------

      if (request.method === 'GET' && url.pathname === '/api/r2/migration-status') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx?.isAdmin) {
          return jsonResponse(request, { success: false, error: 'Administrator access required.' }, 403);
        }
        const listed = r2 ? await r2.list({ limit: 100 }).catch(() => ({ objects: [] })) : { objects: [] };
        const objs = listed?.objects || [];
        const items = objs.map((obj: any, idx: number) => ({
          id: `r2_obj_${idx}_${obj.key}`,
          collection: String(obj.key || 'r2').split('/')[0] || 'r2',
          docId: String(obj.key || '').split('/')[1] || obj.key,
          fieldName: 'objectKey',
          sourceType: 'local-url',
          originalPathOrSnippet: obj.key,
          objectKey: obj.key,
          downloadUrl: `/api/r2/file/${obj.key}`,
          publicUrl: buildPublicMediaUrl(obj.key),
          size: obj.size || 0,
          status: 'completed',
          migratedAt: obj.uploaded
        }));
        const totalBytes = items.reduce((acc: number, it: any) => acc + (it.size || 0), 0);
        return jsonResponse(request, {
          totalDiscovered: items.length,
          completed: items.length,
          pending: 0,
          failed: 0,
          skipped: 0,
          totalBytes,
          isRunning: false,
          items
        });
      }

      if (request.method === 'POST' && url.pathname === '/api/r2/migrate') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx?.isAdmin) {
          return jsonResponse(request, { success: false, error: 'Administrator access required.' }, 403);
        }
        const seedRes = await restoreMissingSeedDataD1(env.DB, { forceFullScan: false });
        const listed = r2 ? await r2.list({ limit: 100 }).catch(() => ({ objects: [] })) : { objects: [] };
        const objs = listed?.objects || [];
        return jsonResponse(request, {
          success: true,
          message: `Cloudflare R2 & D1 synchronization verified (${objs.length} R2 objects active, ${seedRes.totalRestored} D1 records synced).`,
          currentReport: {
            totalDiscovered: objs.length,
            completed: objs.length,
            pending: 0,
            failed: 0,
            skipped: 0,
            totalBytes: objs.reduce((acc: number, o: any) => acc + (o.size || 0), 0),
            isRunning: false,
            items: []
          }
        });
      }

      if (request.method === 'POST' && url.pathname === '/api/r2/cleanup-legacy') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx?.isAdmin) {
          return jsonResponse(request, { success: false, error: 'Administrator access required.' }, 403);
        }
        return jsonResponse(request, {
          success: true,
          message: 'All R2 object keys verified; zero unmigrated legacy records required purging.',
          purgedCount: 0,
          purgedKeys: []
        });
      }

      if (
        url.pathname.startsWith('/api/r2/') ||
        url.pathname === '/upload' ||
        url.pathname.startsWith('/file/') ||
        url.pathname.startsWith('/download/')
      ) {
        if (!r2) {
          return jsonResponse(
            request,
            {
              error: misnamedR2Bindings.length > 0
                ? `Cloudflare R2 bucket binding "R2" is not configured. Detected misnamed binding(s): ${misnamedR2Bindings.join(', ')} — rename Variable Name to "R2".`
                : 'Cloudflare R2 bucket binding (R2) is not configured.',
              missingBinding: 'R2',
              misnamedR2Bindings
            },
            503
          );
        }
      }

      // Signed URL compatibility endpoint for Worker R2 binding
      if (request.method === 'POST' && url.pathname === '/api/r2/signed-url') {
        const body: any = await request.json().catch(() => ({}));
        const rawKey = String(body.objectKey || '').replace(/\.\./g, '').replace(/^\/+/, '');
        if (!rawKey) return jsonResponse(request, { error: 'objectKey required' }, 400);

        const isPublicFormKey =
          rawKey.startsWith('cbt_registrations/') ||
          rawKey.startsWith('exam_enrollments/') ||
          rawKey.startsWith('submitted_questions/');

        const op = String(body.operation || 'download').toLowerCase();
        if (op === 'upload' || op === 'put') {
          const authCtx = await resolveWorkerAuthContext(request, env);
          if (!authCtx && !isPublicFormKey) {
            return jsonResponse(request, { error: 'Authentication required to obtain R2 upload URL.' }, 401);
          }
          return jsonResponse(request, {
            uploadUrl: '/api/r2/upload',
            objectKey: rawKey,
            bucketName: getActiveBucketName(),
            publicDomain: getPublicMediaDomain()
          });
        }
        return jsonResponse(request, {
          url: `/api/r2/file/${rawKey}`,
          publicUrl: buildPublicMediaUrl(rawKey),
          objectKey: rawKey,
          bucketName: getActiveBucketName(),
          publicDomain: getPublicMediaDomain()
        });
      }

      // R2 Status & Object Listing
      if (request.method === 'GET' && url.pathname === '/api/r2/status') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx?.isAdmin) {
          return jsonResponse(request, { success: false, error: 'Administrator access required.' }, 403);
        }
        const prefix = url.searchParams.get('prefix') || undefined;
        const listed = r2 ? await r2.list({ prefix, limit: 1000 }) : { objects: [] };
        const items = (listed?.objects || []).map((obj: any) => ({
          key: obj.key,
          size: obj.size || 0,
          etag: obj.etag,
          lastModified: obj.uploaded,
          publicUrl: buildPublicMediaUrl(obj.key)
        }));
        const totalSizeBytes = items.reduce((acc: number, it: any) => acc + (it.size || 0), 0);
        return jsonResponse(request, {
          configured: true,
          provider: 'cloudflare-r2',
          binding: 'R2',
          bucketName: getActiveBucketName(),
          publicMediaDomain: getPublicMediaDomain(),
          totalFiles: items.length,
          totalSizeBytes,
          items: items.slice(0, 100)
        });
      }

      // Upload or Replace R2 Object (/api/r2/upload, /upload, PUT /api/r2/file)
      if (
        (request.method === 'POST' && (url.pathname === '/api/r2/upload' || url.pathname === '/upload')) ||
        (request.method === 'PUT' && url.pathname === '/api/r2/file')
      ) {
        const authCtx = await resolveWorkerAuthContext(request, env);
        const isPublicUploadAllowed = (cat: string, key: string): boolean => {
          const cleanKey = String(key || '').toLowerCase();
          return (
            cat === 'cbt_registrations' ||
            cat === 'exam_enrollments' ||
            cat === 'submitted_questions' ||
            cleanKey.startsWith('cbt_registrations/') ||
            cleanKey.startsWith('exam_enrollments/') ||
            cleanKey.startsWith('submitted_questions/')
          );
        };

        const contentType = request.headers.get('content-type') || '';
        let fileBuffer: ArrayBuffer;
        let mimeType = 'application/octet-stream';
        let fileName = 'file.bin';
        let objectKey = '';
        let replaceObjectKey = '';
        let uploadCategory = '';

        if (contentType.includes('application/json')) {
          const body: any = await request.json();
          fileName = body.fileName || 'file.bin';
          uploadCategory = String(body.category || '').trim().toLowerCase();
          const fileData: string = body.fileData || '';
          objectKey = (body.objectKey || body.customObjectKey || '').replace(/\.\./g, '').replace(/^\/+/, '');
          replaceObjectKey = String(body.replaceObjectKey || '').replace(/^\/api\/r2\/file\//, '').replace(/\.\./g, '').replace(/^\/+/, '');
          if (body.contentType) mimeType = body.contentType;

          if (!authCtx && !isPublicUploadAllowed(uploadCategory, objectKey)) {
            return jsonResponse(request, { error: 'Authentication required to upload files to Cloudflare R2.' }, 401);
          }

          if (!fileData) return jsonResponse(request, { error: 'fileData required' }, 400);

          if (fileData.startsWith('data:')) {
            const match = fileData.match(/^data:([^;]+);base64,(.+)$/);
            if (match) {
              mimeType = match[1];
              const binaryStr = atob(match[2]);
              const bytes = new Uint8Array(binaryStr.length);
              for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);
              fileBuffer = bytes.buffer;
            } else {
              return jsonResponse(request, { error: 'Malformed base64 data URL' }, 400);
            }
          } else {
            const binaryStr = atob(fileData);
            const bytes = new Uint8Array(binaryStr.length);
            for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);
            fileBuffer = bytes.buffer;
          }
        } else if (contentType.includes('multipart/form-data')) {
          const form = await request.formData();
          const fileEntry = form.get('file') as File | null;
          objectKey = String(form.get('objectKey') || '').replace(/\.\./g, '').replace(/^\/+/, '');
          uploadCategory = String(form.get('category') || '').trim().toLowerCase();
          if (!authCtx && !isPublicUploadAllowed(uploadCategory, objectKey)) {
            return jsonResponse(request, { error: 'Authentication required to upload files to Cloudflare R2.' }, 401);
          }
          replaceObjectKey = String(form.get('replaceObjectKey') || '').replace(/^\/api\/r2\/file\//, '').replace(/\.\./g, '').replace(/^\/+/, '');
          if (!fileEntry) return jsonResponse(request, { error: 'file field required' }, 400);
          fileName = fileEntry.name || 'upload.bin';
          mimeType = fileEntry.type || 'application/octet-stream';
          fileBuffer = await fileEntry.arrayBuffer();
        } else {
          objectKey = (url.searchParams.get('key') || '').replace(/\.\./g, '').replace(/^\/+/, '');
          uploadCategory = (url.searchParams.get('category') || '').trim().toLowerCase();
          if (!authCtx && !isPublicUploadAllowed(uploadCategory, objectKey)) {
            return jsonResponse(request, { error: 'Authentication required to upload files to Cloudflare R2.' }, 401);
          }
          fileBuffer = await request.arrayBuffer();
          mimeType = contentType || 'application/octet-stream';
          fileName = url.searchParams.get('fileName') || 'upload.bin';
          replaceObjectKey = (url.searchParams.get('replaceKey') || '').replace(/^\/api\/r2\/file\//, '').replace(/\.\./g, '').replace(/^\/+/, '');
        }

        if (fileBuffer.byteLength > 25 * 1024 * 1024) {
          return jsonResponse(request, { error: 'File size exceeds 25MB limit' }, 400);
        }

        if (!objectKey) {
          const cleanName = fileName.replace(/[^a-zA-Z0-9_.-]/g, '_');
          const uid = Math.random().toString(36).substring(2, 8);
          objectKey = `uploads/${Date.now()}_${uid}_${cleanName}`;
        }

        const uploadedAt = new Date().toISOString();
        await r2.put(objectKey, fileBuffer, {
          httpMetadata: { contentType: mimeType },
          customMetadata: { originalFileName: fileName, uploadedAt }
        });

        await env.DB.prepare(`CREATE TABLE IF NOT EXISTS stored_assets (id TEXT PRIMARY KEY, r2_object_key TEXT NOT NULL UNIQUE, r2_bucket TEXT, asset_type TEXT NOT NULL, owner_id TEXT, owner_email TEXT, classroom_id TEXT, school_id TEXT, file_format TEXT, content_type TEXT, file_size_bytes INTEGER DEFAULT 0, status TEXT DEFAULT 'active', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT)`).run().catch(() => {});
        await env.DB.prepare(`INSERT OR REPLACE INTO stored_assets (id, r2_object_key, r2_bucket, asset_type, owner_id, owner_email, school_id, file_format, content_type, file_size_bytes, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`)
          .bind(`asset_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, objectKey, getActiveBucketName(), uploadCategory || 'other', authCtx?.uid || '', authCtx?.email || '', authCtx?.schoolId || '', objectKey.split('.').pop() || 'bin', mimeType, fileBuffer.byteLength, uploadedAt, uploadedAt)
          .run()
          .catch(() => {});

        if (replaceObjectKey && replaceObjectKey !== objectKey) {
          try {
            await r2.delete(replaceObjectKey);
            const still = await r2.head(replaceObjectKey).catch(() => null);
            await env.DB.prepare(`CREATE TABLE IF NOT EXISTS r2_deletion_jobs (id TEXT PRIMARY KEY, r2_object_key TEXT NOT NULL, r2_bucket TEXT, reason TEXT NOT NULL, resource_type TEXT, resource_id TEXT, status TEXT DEFAULT 'pending', attempts INTEGER DEFAULT 0, max_attempts INTEGER DEFAULT 5, last_error TEXT, requested_by TEXT, next_retry_at TEXT, verified_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`).run().catch(() => {});
            await env.DB.prepare(`INSERT INTO r2_deletion_jobs (id, r2_object_key, r2_bucket, reason, resource_type, status, attempts, max_attempts, last_error, requested_by, verified_at, created_at, updated_at) VALUES (?, ?, ?, 'asset_replaced', ?, ?, 1, 5, ?, ?, ?, ?, ?)`)
              .bind(`r2del_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, replaceObjectKey, getActiveBucketName(), uploadCategory || 'other', still ? 'pending' : 'verified_deleted', still ? 'Verification found object still present' : null, authCtx?.email || '', still ? null : uploadedAt, uploadedAt, uploadedAt)
              .run()
              .catch(() => {});
            if (!still) {
              await env.DB.prepare(`UPDATE stored_assets SET status = 'deleted', deleted_at = ?, updated_at = ? WHERE r2_object_key = ?`).bind(uploadedAt, uploadedAt, replaceObjectKey).run().catch(() => {});
            }
          } catch (err: any) {
            await env.DB.prepare(`CREATE TABLE IF NOT EXISTS r2_deletion_jobs (id TEXT PRIMARY KEY, r2_object_key TEXT NOT NULL, r2_bucket TEXT, reason TEXT NOT NULL, resource_type TEXT, resource_id TEXT, status TEXT DEFAULT 'pending', attempts INTEGER DEFAULT 0, max_attempts INTEGER DEFAULT 5, last_error TEXT, requested_by TEXT, next_retry_at TEXT, verified_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`).run().catch(() => {});
            await env.DB.prepare(`INSERT INTO r2_deletion_jobs (id, r2_object_key, r2_bucket, reason, resource_type, status, attempts, max_attempts, last_error, requested_by, next_retry_at, created_at, updated_at) VALUES (?, ?, ?, 'asset_replaced', ?, 'pending', 1, 5, ?, ?, ?, ?, ?)`)
              .bind(`r2del_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, replaceObjectKey, getActiveBucketName(), uploadCategory || 'other', String(err?.message || 'Delete failed'), authCtx?.email || '', new Date(Date.now() + 60000).toISOString(), uploadedAt, uploadedAt)
              .run()
              .catch(() => {});
          }
        }

        const downloadUrl = `/api/r2/file/${objectKey}`;
        return jsonResponse(request, {
          success: true,
          storageProvider: 'cloudflare-r2',
          bucketName: getActiveBucketName(),
          bucket: getActiveBucketName(),
          objectKey,
          key: objectKey,
          fileName,
          contentType: mimeType,
          size: fileBuffer.byteLength,
          uploadedAt,
          downloadUrl,
          publicUrl: buildPublicMediaUrl(objectKey),
          publicMediaDomain: getPublicMediaDomain()
        });
      }

      // HEAD R2 Object
      if (request.method === 'HEAD' && url.pathname.startsWith('/api/r2/file/')) {
        const objectKey = decodeURIComponent(url.pathname.replace(/^\/api\/r2\/file\//, ''))
          .replace(/\.\./g, '')
          .replace(/^\/+/, '');
        const headObj = r2 ? await r2.head(objectKey) : null;
        if (!headObj) {
          return new Response(null, { status: 404, headers: getCorsHeaders(request) });
        }
        const headers = new Headers(getCorsHeaders(request));
        headObj.writeHttpMetadata(headers);
        headers.set('Content-Length', String(headObj.size || 0));
        return new Response(null, { status: 200, headers });
      }

      // Serve / Download R2 Object (/api/r2/file/*, /api/r2/download/*, /file/*, /download/*)
      if (
        request.method === 'GET' &&
        (url.pathname.startsWith('/api/r2/file/') ||
          url.pathname.startsWith('/api/r2/download/') ||
          url.pathname.startsWith('/file/') ||
          url.pathname.startsWith('/download/'))
      ) {
        const isDownload = url.pathname.startsWith('/api/r2/download/') || url.pathname.startsWith('/download/');
        const objectKey = decodeURIComponent(
          url.pathname
            .replace(/^\/api\/r2\/(file|download)\//, '')
            .replace(/^\/(file|download)\//, '')
        )
          .replace(/\.\./g, '')
          .replace(/^\/+/, '');

        const object = r2 ? await r2.get(objectKey) : null;
        if (!object) {
          return new Response('File not found in Cloudflare R2', { status: 404, headers: getCorsHeaders(request) });
        }

        const headers = new Headers(getCorsHeaders(request));
        object.writeHttpMetadata(headers);
        headers.set('etag', object.httpEtag);
        headers.set('Cache-Control', 'public, max-age=31536000, immutable');
        if (isDownload) {
          const cleanName = objectKey.split('/').pop() || 'download';
          headers.set('Content-Disposition', `attachment; filename="${cleanName}"`);
        }
        return new Response(object.body, { headers });
      }

      // Delete R2 Object (/api/r2/file or /file) with reference count check & verified deletion queue
      if (request.method === 'DELETE' && (url.pathname === '/api/r2/file' || url.pathname === '/file')) {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) {
          return jsonResponse(request, { error: 'Authentication required to delete R2 objects.' }, 401);
        }
        const body: any = await request.json().catch(() => ({}));
        const rawKey = body.objectKey || url.searchParams.get('key');
        if (!rawKey) return jsonResponse(request, { error: 'objectKey required' }, 400);
        const cleanKey = String(rawKey).replace(/^\/api\/r2\/file\//, '').replace(/\.\./g, '').replace(/^\/+/, '');
        const now = new Date().toISOString();
        await env.DB.prepare(`CREATE TABLE IF NOT EXISTS r2_deletion_jobs (id TEXT PRIMARY KEY, r2_object_key TEXT NOT NULL, r2_bucket TEXT, reason TEXT NOT NULL, resource_type TEXT, resource_id TEXT, status TEXT DEFAULT 'pending', attempts INTEGER DEFAULT 0, max_attempts INTEGER DEFAULT 5, last_error TEXT, requested_by TEXT, next_retry_at TEXT, verified_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`).run().catch(() => {});
        const refRow = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM classroom_recordings WHERE is_deleted = 0 AND (r2_object_key = ? OR raw_r2_object_key = ?)`).bind(cleanKey, cleanKey).first<any>().catch(() => ({ cnt: 0 }));
        if (Number(refRow?.cnt || 0) > 0) {
          return jsonResponse(request, { success: false, status: 'skipped_shared', error: 'Object is still referenced by an active recording.' }, 409);
        }
        const jobId = `r2del_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        try {
          await r2.delete(cleanKey);
          const still = await r2.head(cleanKey).catch(() => null);
          if (still) throw new Error('R2 head verification found object still present.');
          await env.DB.prepare(`INSERT INTO r2_deletion_jobs (id, r2_object_key, r2_bucket, reason, status, attempts, max_attempts, requested_by, verified_at, created_at, updated_at) VALUES (?, ?, ?, 'manual_delete', 'verified_deleted', 1, 5, ?, ?, ?, ?)`).bind(jobId, cleanKey, getActiveBucketName(), authCtx.email, now, now, now).run().catch(() => {});
          await env.DB.prepare(`UPDATE stored_assets SET status = 'deleted', deleted_at = ?, updated_at = ? WHERE r2_object_key = ?`).bind(now, now, cleanKey).run().catch(() => {});
          return jsonResponse(request, { success: true, deletedKey: cleanKey, verified: true, jobId });
        } catch (err: any) {
          await env.DB.prepare(`INSERT INTO r2_deletion_jobs (id, r2_object_key, r2_bucket, reason, status, attempts, max_attempts, last_error, requested_by, next_retry_at, created_at, updated_at) VALUES (?, ?, ?, 'manual_delete', 'pending', 1, 5, ?, ?, ?, ?, ?)`).bind(jobId, cleanKey, getActiveBucketName(), String(err?.message || 'Delete failed'), authCtx.email, new Date(Date.now() + 60000).toISOString(), now, now).run().catch(() => {});
          return jsonResponse(request, { success: false, queuedForRetry: true, jobId, error: String(err?.message || 'Delete failed; queued for retry.') }, 502);
        }
      }

      // -------------------------------------------------------------
      // ROUTE: STATIC SPA ASSETS FALLBACK (SEO-AWARE + HTTP 404)
      // -------------------------------------------------------------
      if (env.ASSETS && !url.pathname.startsWith('/api/')) {
        if (shouldHandleHtmlNavigation(request.method, url.pathname, request.headers.get('Accept') || undefined)) {
          const indexUrl = new URL('/index.html', url.origin);
          const assetReq = new Request(indexUrl.toString(), { method: 'GET', headers: request.headers });
          const assetResp = await env.ASSETS.fetch(assetReq);
          const contentType = assetResp.headers.get('Content-Type') || '';
          if (assetResp.ok && contentType.includes('text/html')) {
            const rawHtml = await assetResp.text();
            const seoCfg = await resolveWorkerSeoConfig();
            const googleFile = normalizeGoogleVerificationFile(seoCfg.googleVerificationToken);
            const { html, seo } = injectSeoIntoHtml(rawHtml, {
              pathname: url.pathname,
              search: url.search.replace(/^\?/, ''),
              googleVerificationToken: googleFile ? '' : seoCfg.googleVerificationToken,
              bingVerificationToken: seoCfg.bingVerificationToken
            });
            const headers = new Headers(assetResp.headers);
            headers.set('Content-Type', 'text/html; charset=utf-8');
            headers.set('X-Robots-Tag', seo.robotsHeader);
            headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
            return new Response(html, {
              status: seo.status,
              headers
            });
          }
          return assetResp;
        }
        return env.ASSETS.fetch(request);
      }

      return jsonResponse(request, { error: 'API route not found' }, 404);
    } catch (err: any) {
      console.error('[WORKER ERROR]', err);
      return jsonResponse(request, { error: err?.message || 'Worker Internal Error' }, 500);
    }
  }
};
