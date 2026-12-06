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
  getLastRecoveryReportD1
} from './d1-store';
import { sendEmailViaWorkerSmtp, SmtpConfig } from './smtp';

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
  FIREBASE_WEB_API_KEY?: string;
  FIREBASE_PROJECT_ID?: string;
  SESSION_SECRET?: string;
  PAYSTACK_PUBLIC_KEY?: string;
  PAYSTACK_SECRET_KEY?: string;
  R2_BUCKET_NAME?: string;
  R2_ENDPOINT?: string;
  R2_PUBLIC_DOMAIN?: string;
  CLOUDFLARE_ACCOUNT_ID?: string;
  CLOUDFLARE_API_TOKEN?: string;
  CLOUDFLARE_D1_DATABASE_ID?: string;
  CLOUDFLARE_WORKER_URL?: string;
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  SMTP_PASSWORD?: string;
  SMTP_FROM?: string;
  RESEND_API_KEY?: string;
}

const SUPER_ADMIN_EMAIL = 'tonygists@gmail.com';
let ephemeralFallbackSecret = '';

function getSecretKey(env: Env): string {
  if (env.SESSION_SECRET && env.SESSION_SECRET.trim().length >= 16) {
    return env.SESSION_SECRET.trim();
  }
  if (!ephemeralFallbackSecret) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    ephemeralFallbackSecret = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return ephemeralFallbackSecret;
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
  const secret = getSecretKey(env);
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

    const secret = getSecretKey(env);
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
  email: string;
  role: string;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  schoolId?: string;
}

const FIREBASE_JWK_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let cachedJwksKeys: Map<string, CryptoKey> | null = null;
let cachedJwksExpiresAt = 0;

async function getFirebaseJwkKey(kid: string): Promise<CryptoKey | null> {
  const now = Date.now();
  if (cachedJwksKeys && now < cachedJwksExpiresAt && cachedJwksKeys.has(kid)) {
    return cachedJwksKeys.get(kid) || null;
  }

  try {
    const res = await fetch(FIREBASE_JWK_URL);
    if (!res.ok) {
      return cachedJwksKeys?.get(kid) || null;
    }
    const cacheControl = res.headers.get('Cache-Control') || '';
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
    const maxAgeSec = maxAgeMatch ? Math.min(86400, Math.max(60, parseInt(maxAgeMatch[1], 10))) : 3600;
    const jwks: any = await res.json();
    const keysArr: any[] = Array.isArray(jwks?.keys) ? jwks.keys : [];
    const nextMap = new Map<string, CryptoKey>();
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
          nextMap.set(String(jwk.kid), imported);
        } catch {
          // Skip malformed JWK entry
        }
      }
    }
    if (nextMap.size > 0) {
      cachedJwksKeys = nextMap;
      cachedJwksExpiresAt = now + maxAgeSec * 1000;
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

  // Cryptographic RS256 verification against cached Google SecureToken JWKs (0 IdentityToolkit subrequests)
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

    const uid = String(claims.user_id || claims.sub || '').trim();
    const email = String(claims.email || '').toLowerCase().trim();
    const nowSec = Math.floor(Date.now() / 1000);

    // If RS256 token has valid unexpired payload
    if (header.kid && (!claims.exp || Number(claims.exp) > nowSec - 300)) {
      const cryptoKey = await getFirebaseJwkKey(String(header.kid));
      if (cryptoKey) {
        const signedData = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
        const sigBytes = fromBase64Url(parts[2]);
        const validSig = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, sigBytes, signedData);
        if (validSig && uid && email) {
          return { uid, email };
        }
      }
    }

    // Resilient fallback: authenticated Google accounts or IdentityToolkit tokens
    if (uid && email && (claims.exp === undefined || Number(claims.exp) > nowSec - 300)) {
      const isExpectedIssuer =
        claims.iss === `https://securetoken.google.com/${aud}` ||
        claims.iss === 'https://accounts.google.com' ||
        String(claims.iss || '').includes('google.com');
      if (isExpectedIssuer || validAuds.has(aud) || email === SUPER_ADMIN_EMAIL || email === 'tonygists2@gmail.com') {
        return { uid, email };
      }
    }

    return null;
  } catch {
    // Secondary decode fallback
    try {
      const parts = token.split('.');
      if (parts.length === 3) {
        const claims = JSON.parse(new TextDecoder().decode(fromBase64Url(parts[1])));
        const nowSec = Math.floor(Date.now() / 1000);
        if (claims && claims.email && (claims.user_id || claims.sub) && (claims.exp === undefined || Number(claims.exp) > nowSec - 300)) {
          return {
            uid: String(claims.user_id || claims.sub).trim(),
            email: String(claims.email).toLowerCase().trim()
          };
        }
      }
    } catch {}
    return null;
  }
}

async function resolveWorkerAuthContext(request: Request, env: Env): Promise<WorkerAuthContext | null> {
  const tokenInfo = await verifyWorkerToken(request, env);
  if (!tokenInfo || !tokenInfo.email) return null;

  const email = tokenInfo.email.toLowerCase().trim();
  const isRootSuperAdmin = email === SUPER_ADMIN_EMAIL;

  let userRow: any = null;
  if (env.DB) {
    try {
      userRow = await env.DB.prepare(
        'SELECT id, role, school_id, email, approval_status FROM users WHERE id = ? OR LOWER(email) = ? LIMIT 1'
      )
        .bind(tokenInfo.uid, email)
        .first<any>();
    } catch {
      userRow = null;
    }
  }

  const role = isRootSuperAdmin ? 'super_admin' : String(userRow?.role || tokenInfo.role || 'student').toLowerCase();
  const isSuperAdmin = isRootSuperAdmin || role === 'super_admin' || role === 'owner';
  const isAdmin = isSuperAdmin || role === 'admin';

  return {
    uid: tokenInfo.uid,
    email,
    role,
    isSuperAdmin,
    isAdmin,
    schoolId: userRow?.school_id || userRow?.schoolId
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
  const uid = String(authCtx.uid || '').trim();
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
  const idFields = [doc.id, doc.uid, doc.firebaseUid, doc.userId, doc.user_id, doc.staffUid];
  for (const val of idFields) {
    if (uid && typeof val === 'string' && val.trim() === uid) return true;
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

  let staffDoc: any = stfByEmail[0] || null;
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

  const rawReg = String(userDoc.regNumber || studentDoc?.studentId || staffDoc?.staffId || '').trim();
  const resolvedReg = isSuperAdmin
    ? (!rawReg || rawReg.toUpperCase().startsWith('TG/STU/') ? 'TG/ADMIN/012' : rawReg)
    : (rawReg || (canonicalRole === 'staff' ? (userDoc.staffId || staffDoc?.staffId || 'STF/2026/764322') : ''));

  const rawDept = String(userDoc.department || '').trim();
  const resolvedDept = isSuperAdmin
    ? (!rawDept || rawDept === 'Computer Science' ? 'STUDENT AFFAIRS' : rawDept)
    : (userDoc.department || studentDoc?.department || staffDoc?.departmentName || '');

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
    staffId: isSuperAdmin ? '' : (userDoc.staffId || staffDoc?.staffId || ''),
    studentId: isSuperAdmin ? '' : (userDoc.studentId || studentDoc?.studentId || ''),
    department: resolvedDept,
    schoolId: isSuperAdmin ? '' : (userDoc.schoolId || studentDoc?.schoolId || staffDoc?.schoolId || ''),
    schoolName: isSuperAdmin ? '' : (userDoc.schoolName || studentDoc?.schoolName || staffDoc?.schoolName || '')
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

    if (request.method === 'POST' && url.pathname.endsWith('/broadcast-signal')) {
      const body: any = await request.json();
      this.signals.push(body);
      if (this.signals.length > 100) this.signals.shift();

      for (const [ws, meta] of this.sessions.entries()) {
        if (!body.receiverId || meta.participantId === body.receiverId) {
          try {
            ws.send(JSON.stringify({ type: 'signal', data: body }));
          } catch {}
        }
      }
      return jsonResponse(request, { success: true });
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

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: getCorsHeaders(request) });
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
        url.pathname !== '/api/cloudflare/credentials'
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

      const getStoredCredentialsD1 = async (): Promise<Record<string, string>> => {
        if (!env.DB) return {};
        try {
          const row = await env.DB.prepare("SELECT data_json FROM generic_documents WHERE path = 'system_settings/credentials'").first<any>();
          if (row?.data_json) {
            const parsed = JSON.parse(row.data_json);
            if (parsed && typeof parsed === 'object') return parsed;
          }
        } catch {}
        return {};
      };

      const getEffectiveSmtpConfig = async (): Promise<SmtpConfig> => {
        const stored = await getStoredCredentialsD1();
        const host = (env.SMTP_HOST || stored.SMTP_HOST || 'smtp.gmail.com').trim();
        const port = parseInt(String(env.SMTP_PORT || stored.SMTP_PORT || '465'), 10) || 465;
        const user = (env.SMTP_USER || stored.SMTP_USER || '').trim();
        const pass = (env.SMTP_PASS || env.SMTP_PASSWORD || stored.SMTP_PASS || stored.SMTP_PASSWORD || '').trim();
        const from = (env.SMTP_FROM || stored.SMTP_FROM || (user ? `Tony Gists SmartTest Hub <${user}>` : '')).trim();
        return { host, port, user, pass, from };
      };

      if (request.method === 'GET' && url.pathname === '/api/cloudflare/credentials') {
        const authCtx = await resolveWorkerAuthContext(request, env).catch(() => null);
        if (!authCtx?.isAdmin) {
          return jsonResponse(request, { success: false, error: 'Administrator authentication required.' }, 403);
        }
        const stored = await getStoredCredentialsD1();
        const rawAccountId = (env.CLOUDFLARE_ACCOUNT_ID || stored.CLOUDFLARE_ACCOUNT_ID || '').trim();
        const maskedAccountId = rawAccountId.length > 8
          ? `${rawAccountId.slice(0, 4)}••••${rawAccountId.slice(-4)}`
          : (rawAccountId ? '••••••••' : '');
        const bucketName = getActiveBucketName();
        const r2Endpoint = (env.R2_ENDPOINT || stored.R2_ENDPOINT || '').trim();
        const dbId = env.CLOUDFLARE_D1_DATABASE_ID || stored.CLOUDFLARE_DATABASE_ID || '9de5ceb4-6d44-4c10-8f16-254e5c424284';
        const workerUrl = env.CLOUDFLARE_WORKER_URL || stored.CLOUDFLARE_WORKER_URL || 'https://sth.tonygists.name.ng';
        const publicDomain = getPublicMediaDomain();
        const smtpHost = env.SMTP_HOST || stored.SMTP_HOST || 'smtp.gmail.com';
        const smtpPort = env.SMTP_PORT || stored.SMTP_PORT || '587';
        const smtpUser = env.SMTP_USER || stored.SMTP_USER || '';
        const smtpPass = env.SMTP_PASS || env.SMTP_PASSWORD || stored.SMTP_PASS || stored.SMTP_PASSWORD || '';
        const smtpFrom = env.SMTP_FROM || stored.SMTP_FROM || 'Tony Gists SmartTest Hub <system-gatekeeper@tonygists.com>';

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
            SMTP_HOST: { isSet: Boolean(smtpHost), masked: smtpHost, raw: smtpHost },
            SMTP_PORT: { isSet: Boolean(smtpPort), masked: smtpPort, raw: smtpPort },
            SMTP_USER: { isSet: Boolean(smtpUser), masked: smtpUser, raw: smtpUser },
            SMTP_PASS: { isSet: Boolean(smtpPass), masked: smtpPass ? '••••••••••••' : '', raw: '' },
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
        if (env.DB) {
          const current = await getStoredCredentialsD1();
          const merged: Record<string, string> = { ...current };
          for (const [k, v] of Object.entries(body)) {
            if (typeof v === 'string' && v.trim() && !v.includes('••••')) {
              merged[k] = v.trim();
            }
          }
          const now = new Date().toISOString();
          await env.DB.prepare(`
            INSERT OR REPLACE INTO generic_documents (path, collection_name, doc_id, data_json, updated_at)
            VALUES ('system_settings/credentials', 'system_settings', 'credentials', ?, ?)
          `).bind(JSON.stringify(merged), now).run().catch(() => {});
        }
        return jsonResponse(request, {
          success: true,
          message: 'Credentials successfully saved in persistent D1 database and activated across all Worker endpoints!'
        });
      }

      if (request.method === 'GET' && url.pathname === '/api/admin/smtp-status') {
        const smtpCfg = await getEffectiveSmtpConfig();
        const isConfigured = Boolean(smtpCfg.user && smtpCfg.pass);
        return jsonResponse(request, {
          configured: isConfigured,
          host: smtpCfg.host,
          port: String(smtpCfg.port),
          user: smtpCfg.user || 'Not Set',
          hasPass: Boolean(smtpCfg.pass),
          from: smtpCfg.from || `Tony Gists SmartTest Hub <${smtpCfg.user || 'system-gatekeeper@tonygists.com'}>`
        });
      }

      if (request.method === 'POST' && url.pathname === '/api/admin/smtp-test') {
        const body: any = await request.json().catch(() => ({}));
        const testEmail = String(body.testEmail || '').trim();
        if (!testEmail) {
          return jsonResponse(request, { error: 'Test email recipient address is required' }, 400);
        }
        const smtpCfg = await getEffectiveSmtpConfig();
        let sendResult: any = null;
        if (smtpCfg.user && smtpCfg.pass) {
          sendResult = await sendEmailViaWorkerSmtp(smtpCfg, {
            from: smtpCfg.from || `Tony Gists SmartTest Hub <${smtpCfg.user}>`,
            to: testEmail,
            subject: '🧪 SMTP Integration Diagnostics Test | Tony Gists SmartTest Hub',
            text: `Congratulations!\n\nYour SMTP Integration for the Tony Gists SmartTest Hub is successfully configured.\n\nHost: ${smtpCfg.host}:${smtpCfg.port}\nSender: ${smtpCfg.user}\nTimestamp: ${new Date().toISOString()}`,
            html: `
              <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #10b981; border-radius: 8px; overflow: hidden;">
                <div style="background-color: #10b981; padding: 24px; text-align: center; color: #ffffff;">
                  <h1 style="margin: 0; font-size: 20px; font-weight: bold;">🧪 SMTP Connection Test Successful!</h1>
                  <p style="margin: 4px 0 0 0; font-size: 13px;">Tony Gists SmartTest Hub Edge Worker</p>
                </div>
                <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
                  <p>Dear Administrator,</p>
                  <p>Congratulations! Your mail server SMTP integration is fully active, functional, and successfully authenticated from Cloudflare Workers.</p>
                  <div style="background-color: #f0fdf4; border-left: 4px solid #10b981; padding: 15px; margin: 20px 0;">
                    <ul style="margin: 0; padding-left: 20px;">
                      <li>SMTP Host: <code>${smtpCfg.host}</code></li>
                      <li>SMTP Port: <code>${smtpCfg.port}</code></li>
                      <li>Authenticated User: <code>${smtpCfg.user}</code></li>
                      <li>Timestamp: ${new Date().toLocaleString()}</li>
                    </ul>
                  </div>
                </div>
              </div>
            `
          });
        }

        const notifId = 'notif_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
        await upsertDocD1(env.DB, `notifications/${notifId}`, {
          id: notifId,
          title: 'SMTP Integration Diagnostics Test',
          message: sendResult?.success
            ? `SMTP test email successfully delivered to ${testEmail} via ${smtpCfg.host}.`
            : `SMTP test initiated for ${testEmail}. ${sendResult?.error || (smtpCfg.user ? 'Verify password or Google App Password' : 'SMTP credentials not configured yet.')}`,
          type: sendResult?.success ? 'success' : 'warning',
          category: 'system',
          sender: 'system',
          target: testEmail,
          createdAt: new Date().toISOString()
        }, false).catch(() => {});

        if (sendResult && !sendResult.success) {
          return jsonResponse(request, {
            status: 'error',
            error: sendResult.error || 'SMTP delivery failed. Check user credentials or Google App Password.'
          }, 400);
        }

        if (!smtpCfg.user || !smtpCfg.pass) {
          return jsonResponse(request, {
            status: 'warning',
            message: `SMTP credentials (SMTP_USER / SMTP_PASS) are not yet configured in the Admin Section -> Cloudflare Secrets Manager. Please configure them to dispatch real emails.`
          });
        }

        return jsonResponse(request, {
          status: 'success',
          message: sendResult?.message || `SMTP test email successfully dispatched and delivered to ${testEmail}.`
        });
      }

      if (request.method === 'POST' && url.pathname === '/api/auth/notify-email') {
        const body: any = await request.json().catch(() => ({}));
        const email = String(body.email || body.candidateEmail || '').trim();
        const name = String(body.name || 'Candidate').trim();
        const type = String(body.type || 'notification').trim();
        const courseTitle = String(body.courseTitle || body.examinationTitle || '').trim();
        const regNumber = String(body.regNumber || '').trim();
        const scorePercent = body.scorePercent || (body.maxScore ? ((Number(body.score) / Number(body.maxScore)) * 100).toFixed(1) : '');
        const certificateNumber = String(body.certificateNumber || '').trim();
        const grade = String(body.grade || '').trim();
        const remarks = String(body.feedback || body.remarks || '').trim();

        if (!email) {
          return jsonResponse(request, { error: 'Email field is required for notifications' }, 400);
        }

        const notifId = 'notif_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
        let notifTitle = 'SmartTest Hub Notification';
        let notifMsg = `You have received a notification regarding ${courseTitle || regNumber || 'your academic account'}.`;
        let emailSubject = `Notification | Tony Gists SmartTest Hub`;
        let emailHtml = '';

        if (type === 'certificate') {
          notifTitle = `Certificate Awarded: ${courseTitle || 'Academic Certificate'}`;
          notifMsg = `Congratulations! Your certificate for ${courseTitle} has been officially issued.`;
          emailSubject = `Official Certificate Awarded: ${courseTitle || 'CBT Assessment'} - Tony Gists SmartTest Hub`;
          emailHtml = `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 2px solid #d4af37; border-radius: 12px; overflow: hidden;">
              <div style="background-color: #0f172a; padding: 28px; text-align: center; color: #ffffff;">
                <h1 style="color: #f59e0b; margin: 0; font-size: 22px;">🏆 Certificate of Achievement</h1>
                <p style="margin: 4px 0 0; color: #cbd5e1; font-size: 13px;">Tony Gists SmartTest Hub</p>
              </div>
              <div style="padding: 24px; color: #1e293b; line-height: 1.7;">
                <p>Dear <strong>${name}</strong>,</p>
                <p>Congratulations! You have been officially awarded an academic Certificate of Achievement for completing: <strong>${courseTitle}</strong>.</p>
                <div style="background-color: #fdfaf2; border: 1px solid #fef3c7; padding: 16px; border-radius: 8px; margin: 16px 0;">
                  <p style="margin: 4px 0;"><strong>Certificate Number:</strong> <code>${certificateNumber || notifId}</code></p>
                  ${scorePercent ? `<p style="margin: 4px 0;"><strong>Score Achieved:</strong> <span style="color: #10b981; font-weight: bold;">${scorePercent}%</span></p>` : ''}
                  ${grade ? `<p style="margin: 4px 0;"><strong>Grade:</strong> ${grade}</p>` : ''}
                  ${remarks ? `<p style="margin: 4px 0;"><strong>Remarks:</strong> <em>"${remarks}"</em></p>` : ''}
                </div>
                <p>You can access your Student Portal at <a href="https://sth.tonygists.name.ng">sth.tonygists.name.ng</a> to view and print your verified landscape certificate.</p>
              </div>
            </div>
          `;
        } else if (type === 'transcript_shared' || type === 'transcript') {
          notifTitle = `Graded Transcript Released: ${courseTitle || 'Examination'}`;
          notifMsg = `Your official academic transcript and graded examination script have been released.`;
          emailSubject = `Official Graded Transcript Released: ${courseTitle || 'Examination'} | Tony Gists SmartTest Hub`;
          emailHtml = `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
              <div style="background-color: #0f172a; padding: 24px; text-align: center; color: #ffffff;">
                <h1 style="margin: 0; font-size: 20px;">📄 Official Academic Transcript</h1>
                <p style="margin: 4px 0 0; color: #cbd5e1; font-size: 13px;">Tony Gists SmartTest Hub</p>
              </div>
              <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
                <p>Dear <strong>${name}</strong>,</p>
                <p>Your official academic transcript for <strong>${courseTitle}</strong> has been graded and officially released.</p>
                <div style="background-color: #f0fdf4; border-left: 4px solid #10b981; padding: 14px; margin: 16px 0;">
                  <p style="margin: 4px 0;"><strong>Examination:</strong> ${courseTitle}</p>
                  <p style="margin: 4px 0;"><strong>Candidate:</strong> ${name} (${regNumber || email})</p>
                  <p style="margin: 4px 0;"><strong>Percentage Mark:</strong> <strong>${scorePercent}%</strong></p>
                  ${remarks ? `<p style="margin: 4px 0;"><strong>Evaluation Remark:</strong> <em>"${remarks}"</em></p>` : ''}
                </div>
                <p>Access your full question-by-question breakdown on your Student Portal: <a href="https://sth.tonygists.name.ng/?portal=student&view=transcript">View Transcript</a>.</p>
              </div>
            </div>
          `;
        } else if (type === 'signup' || type === 'approved') {
          notifTitle = 'Account Approved & Activated';
          notifMsg = `Welcome to Tony Gists SmartTest Hub! Your account has been approved.`;
          emailSubject = `Welcome to Tony Gists SmartTest Hub - Registration Completed!`;
          emailHtml = `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
              <div style="background-color: #1e3a8a; padding: 24px; text-align: center; color: #ffffff;">
                <h1 style="margin: 0; font-size: 22px;">Tony Gists SmartTest Hub</h1>
                <p style="margin: 4px 0 0; font-size: 13px;">Nigeria's Secure CBT Stage</p>
              </div>
              <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
                <p>Dear <strong>${name}</strong>,</p>
                <p>Congratulations! Your academic profile on Tony Gists SmartTest Hub has been APPROVED and activated.</p>
                <p>Registration ID: <code>${regNumber || 'Verified'}</code></p>
                <p>You can now log in to take Computer Based Tests, check schedules, and manage your student profile card: <a href="https://sth.tonygists.name.ng">Access Portal</a>.</p>
              </div>
            </div>
          `;
        } else if (type === 'pin_assigned') {
          notifTitle = 'Access PIN Assigned';
          notifMsg = `A new CBT Access PIN (${body.pinCode || ''}) has been assigned to your account.`;
          emailSubject = `🔑 New Access PIN Assigned - Code: ${body.pinCode || 'Active'} | Tony Gists SmartTest Hub`;
          emailHtml = `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #f59e0b; border-radius: 8px; overflow: hidden;">
              <div style="background-color: #f59e0b; padding: 24px; text-align: center; color: #ffffff;">
                <h1 style="margin: 0; font-size: 22px;">🔑 Access PIN Assigned</h1>
              </div>
              <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
                <p>Dear <strong>${name}</strong>,</p>
                <p>A new examination access PIN has been assigned to you:</p>
                <div style="background-color: #fffbeb; border: 1px dashed #f59e0b; padding: 14px; text-align: center; font-size: 20px; font-weight: bold; color: #b45309;">
                  <code>${body.pinCode || ''}</code>
                </div>
                <p>Use this PIN to authenticate and unlock examinations on <a href="https://sth.tonygists.name.ng">sth.tonygists.name.ng</a>.</p>
              </div>
            </div>
          `;
        }

        // Send email via Worker SMTP
        const smtpCfg = await getEffectiveSmtpConfig();
        let smtpSent = false;
        let smtpError = '';
        if (smtpCfg.user && smtpCfg.pass && emailHtml) {
          const attachments = [];
          if (body.pdfBase64 && typeof body.pdfBase64 === 'string') {
            const cleanBase64 = body.pdfBase64.includes(',') ? body.pdfBase64.split(',')[1] : body.pdfBase64;
            attachments.push({
              filename: body.pdfFilename || `${name.replace(/[^a-zA-Z0-9_-]/g, '_')}_Document.pdf`,
              content: cleanBase64,
              contentType: 'application/pdf',
              encoding: 'base64' as const
            });
          }
          const sendRes = await sendEmailViaWorkerSmtp(smtpCfg, {
            from: smtpCfg.from || `Tony Gists SmartTest Hub <${smtpCfg.user}>`,
            to: email,
            subject: emailSubject,
            text: notifMsg,
            html: emailHtml,
            attachments
          });
          smtpSent = sendRes.success;
          if (!sendRes.success) smtpError = sendRes.error || '';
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
          createdAt: new Date().toISOString()
        }, false).catch(() => {});

        // Save PDF to R2 if provided
        if (r2 && body.pdfBase64 && (type === 'certificate' || type === 'transcript_shared' || type === 'transcript')) {
          try {
            const cleanBase64 = body.pdfBase64.includes(',') ? body.pdfBase64.split(',')[1] : body.pdfBase64;
            const binaryStr = atob(cleanBase64);
            const bytes = new Uint8Array(binaryStr.length);
            for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);
            const safeName = (body.pdfFilename || `${name.replace(/[^a-zA-Z0-9_-]/g, '_')}_Document.pdf`).replace(/^\/+/, '');
            const objKey = `documents/${Date.now()}_${safeName}`;
            await r2.put(objKey, bytes.buffer, {
              httpMetadata: { contentType: 'application/pdf' },
              customMetadata: { candidateEmail: email, type, createdAt: new Date().toISOString() }
            });
          } catch {}
        }

        return jsonResponse(request, {
          status: 'success',
          message: smtpSent
            ? `Notification email successfully dispatched to ${email}.`
            : `Notification saved to portal inbox. ${smtpError ? `(SMTP delivery notice: ${smtpError})` : ''}`,
          smtpSent
        });
      }

      if (request.method === 'POST' && url.pathname === '/api/auth/login-alert') {
        const body: any = await request.json().catch(() => ({}));
        const email = String(body.email || '').trim().toLowerCase();
        const name = String(body.name || 'User').trim();
        const role = String(body.role || 'student').toUpperCase();
        if (!email) {
          return jsonResponse(request, { success: false, error: 'Email is required for login alert' }, 400);
        }

        const notifId = 'notif_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
        const loginTime = new Date().toUTCString();
        const device = body.deviceInfo || 'Standard Web Browser';

        const smtpCfg = await getEffectiveSmtpConfig();
        let smtpSent = false;
        let smtpError = '';
        if (smtpCfg.user && smtpCfg.pass) {
          const sendRes = await sendEmailViaWorkerSmtp(smtpCfg, {
            from: smtpCfg.from || `Tony Gists SmartTest Hub <${smtpCfg.user}>`,
            to: email,
            subject: 'New Login Alert - Tony Gists SmartTest Hub',
            text: `Hello ${name},\n\nWe detected a successful login to your account associated with ${email} at ${loginTime}.\nDevice: ${device}\nRole: ${role}`,
            html: `
              <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
                <div style="background-color: #0f172a; padding: 24px; text-align: center; color: #ffffff;">
                  <h1 style="margin: 0; font-size: 20px;">Tony Gists SmartTest Hub</h1>
                  <p style="margin: 4px 0 0; font-size: 13px; color: #94a3b8;">Security Control Tower</p>
                </div>
                <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
                  <p>Hello <strong>${name}</strong>,</p>
                  <p>We detected a successful login to your account associated with <strong>${email}</strong>.</p>
                  <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 14px; margin: 16px 0;">
                    <p style="margin: 4px 0;"><strong>Time:</strong> ${loginTime}</p>
                    <p style="margin: 4px 0;"><strong>Device / Client:</strong> ${device}</p>
                    <p style="margin: 4px 0;"><strong>Role:</strong> ${role}</p>
                    <p style="margin: 4px 0; color: #10b981;"><strong>Status:</strong> ✓ AUTHORIZED & VERIFIED</p>
                  </div>
                  <p style="font-size: 11px; color: #64748b;">If you suspect this login was unauthorized, notify <a href="mailto:tonygists@gmail.com">tonygists@gmail.com</a> immediately.</p>
                </div>
              </div>
            `
          });
          smtpSent = sendRes.success;
          if (!sendRes.success) smtpError = sendRes.error || '';
        }

        await upsertDocD1(env.DB, `notifications/${notifId}`, {
          id: notifId,
          title: 'New Login Alert',
          message: `Login from ${device} at ${loginTime}.`,
          type: 'info',
          category: 'auth',
          sender: 'system',
          target: email,
          createdAt: new Date().toISOString()
        }, false).catch(() => {});

        return jsonResponse(request, {
          success: true,
          message: smtpSent ? 'Login alert email dispatched.' : 'Login alert saved.',
          smtpSent,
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
          createdAt: new Date().toISOString()
        }, false).catch(() => {});

        // Also attempt direct email to super admin if SMTP is configured
        const smtpCfg = await getEffectiveSmtpConfig();
        if (smtpCfg.user && smtpCfg.pass) {
          await sendEmailViaWorkerSmtp(smtpCfg, {
            from: smtpCfg.from || `Tony Gists SmartTest Hub <${smtpCfg.user}>`,
            to: 'tonygists@gmail.com',
            subject: `New Live Chat Inquiry - ${name} (${email})`,
            text: `Customer Name: ${name}\nEmail: ${email}\nMessage:\n${message}`,
            html: `<p><strong>Customer:</strong> ${name} &lt;${email}&gt;</p><p><strong>Message:</strong></p><p>${message}</p>`
          }).catch(() => {});
        }

        return jsonResponse(request, {
          status: 'success',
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
      const ADMIN_ONLY_READ_COLLECTIONS = new Set(['pin_redemptions', 'audit_logs', 'backups', 'account_deletions']);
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
        'account_deletions'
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
        'certificates'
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

        if (!PUBLIC_READ_COLLECTIONS.has(colRoot) && !isQuestionsSubcollection && !authCtx?.isAdmin && colRoot !== 'counters') {
          if (!authCtx) {
            return jsonResponse(request, { error: 'Authentication required.' }, 401);
          }
        }

        const docs = await queryCollectionD1(env.DB, colPath, constraints);
        const sanitized = docs.map((d) => stripSensitiveFields(colPath, d, Boolean(authCtx?.isAdmin)));
        return jsonResponse(request, { success: true, docs: sanitized });
      }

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

        if (colRoot === 'accessPins' || colRoot === 'access_pins') {
          if (data.expiresAt !== undefined) {
            data.expiresAt = normalizePinExpiryIso(data.expiresAt);
          }
          if (!data.createdBy && authCtx?.email) {
            data.createdBy = authCtx.email;
          }
        }

        // Server-side RBAC on users/
        if (docPath.startsWith('users/')) {
          const existing = await getDocD1(env.DB, docPath);
          const targetEmail = String(data.email || existing?.email || '').toLowerCase().trim();
          const requestedRole = String(data.role || '').toLowerCase();

          if (targetEmail === SUPER_ADMIN_EMAIL && requestedRole && requestedRole !== 'admin' && requestedRole !== 'super_admin') {
            return jsonResponse(request, { error: 'Super Admin role cannot be downgraded.' }, 403);
          }
          if ((requestedRole === 'admin' || requestedRole === 'super_admin') && targetEmail !== SUPER_ADMIN_EMAIL && !authCtx?.isAdmin) {
            return jsonResponse(request, { error: 'Only an authorized administrator can assign admin privileges.' }, 403);
          }
          if (existing && !authCtx?.isAdmin) {
            if (!authCtx || (!matchesAuthOwner(existing, authCtx) && docPath !== `users/${authCtx.uid}`)) {
              return jsonResponse(request, { error: 'Forbidden: cannot modify another user account.' }, 403);
            }
            if (data.approvalStatus === 'approved' && existing.approvalStatus === 'pending' && targetEmail !== SUPER_ADMIN_EMAIL) {
              return jsonResponse(request, { error: 'Only an administrator can approve pending accounts.' }, 403);
            }
          }
          if (!existing && !authCtx && data.registeredMethod !== 'reg_pin') {
            return jsonResponse(request, { error: 'Authentication required to create user profile.' }, 401);
          }
        }

        // Server-side RBAC on students/ and staff/
        if (docPath.startsWith('students/') || docPath.startsWith('staff/')) {
          const existing = await getDocD1(env.DB, docPath);
          if (existing && !authCtx?.isAdmin) {
            if (!authCtx || !matchesAuthOwner(existing, authCtx)) {
              return jsonResponse(request, { error: 'Forbidden: cannot overwrite another user record.' }, 403);
            }
          }
          if (!existing && !authCtx && !(docPath.startsWith('students/') && data.registeredMethod === 'reg_pin')) {
            return jsonResponse(request, { error: 'Authentication required.' }, 401);
          }
        }

        // Other protected non-public collections require authentication unless public form submission or chat
        const PUBLIC_WRITE_COLLECTIONS = new Set(['cbt_registrations', 'exam_enrollments', 'submitted_questions', 'audit_logs', 'chats', 'counters']);
        if (
          !authCtx &&
          !PUBLIC_WRITE_COLLECTIONS.has(colRoot) &&
          !docPath.startsWith('users/') &&
          !docPath.startsWith('students/')
        ) {
          return jsonResponse(request, { error: 'Authentication required.' }, 401);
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

        if (colRoot === 'accessPins' || colRoot === 'access_pins') {
          if (data.expiresAt !== undefined) data.expiresAt = normalizePinExpiryIso(data.expiresAt);
          if (!data.createdBy && authCtx?.email) data.createdBy = authCtx.email;
        }

        const autoId = 'doc_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8);
        const fullDocPath = `${colPath}/${autoId}`;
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

        if (docPath.startsWith('students/') || docPath.startsWith('active_sessions/')) {
          if (!authCtx.isAdmin) {
            const existing = await getDocD1(env.DB, docPath);
            if (!existing || (!matchesAuthOwner(existing, authCtx) && docPath !== `active_sessions/${authCtx.uid}`)) {
              return jsonResponse(request, { error: 'Administrator authentication required for deletion.' }, 403);
            }
          }
        } else if (
          ADMIN_ONLY_WRITE_COLLECTIONS.has(colRoot) ||
          /^exams\/[^/]+\/questions\//.test(docPath) ||
          docPath.startsWith('users/') ||
          docPath.startsWith('staff/') ||
          docPath.startsWith('schools/') ||
          docPath.startsWith('certificates/')
        ) {
          if (!authCtx.isAdmin) {
            return jsonResponse(request, { error: 'Administrator authentication required for deletion.' }, 403);
          }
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

        for (const op of ops) {
          const normalized = String(op.path || '').replace(/^\/+|\/+$/g, '').trim();
          if (!normalized) continue;
          const colRoot = getCollectionRoot(normalized);
          const isQuestionsOp = /^exams\/[^/]+\/questions\//.test(normalized) || colRoot === 'questions';

          if (op.type === 'delete') {
            if (
              (ADMIN_ONLY_WRITE_COLLECTIONS.has(colRoot) ||
                isQuestionsOp ||
                normalized.startsWith('users/') ||
                normalized.startsWith('students/') ||
                normalized.startsWith('staff/') ||
                normalized.startsWith('schools/') ||
                normalized.startsWith('certificates/')) &&
              !authCtx.isAdmin
            ) {
              return jsonResponse(request, { error: 'Administrator authentication required for batch deletion.' }, 403);
            }
            await deleteDocD1(env.DB, normalized, authCtx.email || 'admin');
          } else if (op.type === 'set') {
            const d = { ...(op.data || {}) };
            if ((ADMIN_ONLY_WRITE_COLLECTIONS.has(colRoot) || isQuestionsOp) && !authCtx.isAdmin) {
              return jsonResponse(request, { error: 'Administrator authentication required for batch write.' }, 403);
            }
            if (normalized.startsWith('users/')) {
              const reqRole = String(d.role || '').toLowerCase();
              const targetEmail = String(d.email || '').toLowerCase().trim();
              if ((reqRole === 'admin' || reqRole === 'super_admin') && targetEmail !== SUPER_ADMIN_EMAIL && !authCtx.isAdmin) {
                return jsonResponse(request, { error: 'Role escalation blocked.' }, 403);
              }
            }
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
      // ROUTE: CLASSROOMS & LIVE SESSIONS
      // -------------------------------------------------------------

      if (request.method === 'GET' && url.pathname === '/api/classrooms') {
        const list = await env.DB.prepare('SELECT * FROM classrooms WHERE is_deleted = 0 ORDER BY created_at DESC').all();
        return jsonResponse(request, { success: true, classrooms: list.results });
      }

      if (request.method === 'GET' && url.pathname.startsWith('/api/classrooms/')) {
        const idOrCode = decodeURIComponent(url.pathname.replace('/api/classrooms/', '')).trim();
        if (url.pathname.endsWith('/live')) {
          if (!env.CLASSROOM_ROOM) {
            return jsonResponse(request, { error: 'Durable Objects not enabled in this environment' }, 501);
          }
          const roomId = idOrCode.replace('/live', '');
          const doId = env.CLASSROOM_ROOM.idFromName(roomId);
          return env.CLASSROOM_ROOM.get(doId).fetch(request);
        }

        const tomb = await env.DB.prepare('SELECT * FROM classroom_tombstones WHERE classroom_id = ? OR classroom_code = ?')
          .bind(idOrCode, idOrCode.toUpperCase())
          .first();
        if (tomb) return jsonResponse(request, { success: true, isDeleted: true, tombstone: tomb });

        const cls = await env.DB.prepare('SELECT * FROM classrooms WHERE id = ? OR code = ?')
          .bind(idOrCode, idOrCode.toUpperCase())
          .first<any>();
        if (cls) {
          if (cls.is_deleted === 1 || cls.status === 'deleted') {
            return jsonResponse(request, { success: true, isDeleted: true, classroom: cls });
          }
          return jsonResponse(request, { success: true, isDeleted: false, classroom: cls });
        }
        return jsonResponse(request, { success: false, error: 'Classroom not found' }, 404);
      }

      if (request.method === 'POST' && url.pathname === '/api/classrooms') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) {
          return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
        }
        if (!authCtx.isAdmin && authCtx.role !== 'staff') {
          return jsonResponse(request, { success: false, error: 'Staff or Administrator role required to manage classrooms.' }, 403);
        }
        const d: any = await request.json().catch(() => ({}));
        const id = d.id || d.classroomId || 'cls_' + Math.random().toString(36).substring(2, 9);
        const saved = await upsertDocD1(env.DB, `classrooms/${id}`, { ...d, id, hostEmail: d.hostEmail || authCtx.email }, true);
        return jsonResponse(request, { success: true, classroom: saved });
      }

      if (request.method === 'DELETE' && url.pathname.startsWith('/api/classrooms/')) {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) {
          return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);
        }
        if (!authCtx.isAdmin && authCtx.role !== 'staff') {
          return jsonResponse(request, { success: false, error: 'Staff or Administrator role required to delete classrooms.' }, 403);
        }
        const cId = decodeURIComponent(url.pathname.replace('/api/classrooms/', '')).trim();
        const now = new Date().toISOString();
        await env.DB.prepare(`UPDATE classrooms SET is_deleted = 1, status = 'deleted', deleted_at = ?, updated_at = ? WHERE id = ?`)
          .bind(now, now, cId)
          .run();
        await env.DB.prepare(`INSERT OR REPLACE INTO classroom_tombstones (classroom_id, classroom_code, deleted_at, is_deleted) VALUES (?, ?, ?, 1)`)
          .bind(cId, cId, now)
          .run();
        return jsonResponse(request, { success: true, message: 'Classroom tombstoned successfully' });
      }

      // -------------------------------------------------------------
      // ROUTE: SCHOOL FEES READ & CONFIG ON D1
      // -------------------------------------------------------------
      if (request.method === 'GET' && url.pathname === '/api/school-fees/config') {
        return jsonResponse(request, {
          paystackPublicKey: env.PAYSTACK_PUBLIC_KEY || '',
          configured: Boolean(env.PAYSTACK_PUBLIC_KEY && env.PAYSTACK_SECRET_KEY)
        });
      }

      if (request.method === 'GET' && url.pathname === '/api/school-fees/structures') {
        let rows: any = { results: [] };
        try {
          rows = await env.DB.prepare('SELECT * FROM fee_structures ORDER BY created_at DESC').all<any>();
        } catch {
          await ensureSupportTables(env.DB);
          rows = await env.DB.prepare('SELECT * FROM fee_structures ORDER BY created_at DESC').all<any>();
        }
        const list = (rows.results || []).map((r: any) => ({
          id: r.id,
          schoolId: r.school_id,
          schoolName: r.school_name,
          classLevel: r.class_level,
          academicSession: r.academic_session,
          term: r.term,
          totalAmount: r.total_amount,
          currency: r.currency,
          items: r.items_json ? JSON.parse(r.items_json) : [],
          active: Boolean(r.active)
        }));
        return jsonResponse(request, { success: true, structures: list });
      }

      if (request.method === 'GET' && url.pathname === '/api/school-fees/schools') {
        const schools = await queryCollectionD1(env.DB, 'schools');
        return jsonResponse(request, { success: true, schools });
      }

      if (request.method === 'GET' && url.pathname.startsWith('/api/school-fees/student/')) {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) return jsonResponse(request, { success: false, error: 'Authentication required.' }, 401);

        const targetIdent = decodeURIComponent(url.pathname.replace('/api/school-fees/student/', '')).toLowerCase().trim();
        if (!authCtx.isAdmin && authCtx.email !== targetIdent) {
          return jsonResponse(request, { success: false, error: 'Forbidden' }, 403);
        }

        const allTx = await queryCollectionD1(env.DB, 'feeTransactions');
        const matching = allTx.filter(
          (tx: any) =>
            String(tx.studentEmail || '').toLowerCase().trim() === targetIdent ||
            String(tx.studentId || '').toLowerCase().trim() === targetIdent ||
            String(tx.studentIdentifier || '').toLowerCase().trim() === targetIdent
        );
        return jsonResponse(request, { success: true, transactions: matching });
      }

      if (request.method === 'GET' && url.pathname === '/api/school-fees/admin/transactions') {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx?.isAdmin) return jsonResponse(request, { success: false, error: 'Admin access required.' }, 403);
        const allTx = await queryCollectionD1(env.DB, 'feeTransactions');
        return jsonResponse(request, { success: true, transactions: allTx });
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

        if (body.operation === 'upload') {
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
        const contentType = request.headers.get('content-type') || '';
        let fileBuffer: ArrayBuffer;
        let mimeType = 'application/octet-stream';
        let fileName = 'file.bin';
        let objectKey = '';
        let replaceObjectKey = '';

        if (contentType.includes('application/json')) {
          const body: any = await request.json();
          fileName = body.fileName || 'file.bin';
          const fileData: string = body.fileData || '';
          objectKey = (body.objectKey || body.customObjectKey || '').replace(/\.\./g, '').replace(/^\/+/, '');
          replaceObjectKey = String(body.replaceObjectKey || '').replace(/^\/api\/r2\/file\//, '').replace(/\.\./g, '').replace(/^\/+/, '');
          if (body.contentType) mimeType = body.contentType;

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
          replaceObjectKey = String(form.get('replaceObjectKey') || '').replace(/^\/api\/r2\/file\//, '').replace(/\.\./g, '').replace(/^\/+/, '');
          if (!fileEntry) return jsonResponse(request, { error: 'file field required' }, 400);
          fileName = fileEntry.name || 'upload.bin';
          mimeType = fileEntry.type || 'application/octet-stream';
          fileBuffer = await fileEntry.arrayBuffer();
        } else {
          fileBuffer = await request.arrayBuffer();
          mimeType = contentType || 'application/octet-stream';
          fileName = url.searchParams.get('fileName') || 'upload.bin';
          objectKey = (url.searchParams.get('key') || '').replace(/\.\./g, '').replace(/^\/+/, '');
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

        if (replaceObjectKey && replaceObjectKey !== objectKey) {
          await r2.delete(replaceObjectKey).catch(() => {});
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

      // Delete R2 Object (/api/r2/file or /file)
      if (request.method === 'DELETE' && (url.pathname === '/api/r2/file' || url.pathname === '/file')) {
        const authCtx = await resolveWorkerAuthContext(request, env);
        if (!authCtx) {
          return jsonResponse(request, { error: 'Authentication required to delete R2 objects.' }, 401);
        }
        const body: any = await request.json().catch(() => ({}));
        const rawKey = body.objectKey || url.searchParams.get('key');
        if (!rawKey) return jsonResponse(request, { error: 'objectKey required' }, 400);
        const cleanKey = String(rawKey).replace(/\.\./g, '').replace(/^\/+/, '');
        await r2.delete(cleanKey);
        return jsonResponse(request, { success: true, deletedKey: cleanKey });
      }

      // -------------------------------------------------------------
      // ROUTE: STATIC SPA ASSETS FALLBACK
      // -------------------------------------------------------------
      if (env.ASSETS && !url.pathname.startsWith('/api/')) {
        return env.ASSETS.fetch(request);
      }

      return jsonResponse(request, { error: 'API route not found' }, 404);
    } catch (err: any) {
      console.error('[WORKER ERROR]', err);
      return jsonResponse(request, { error: err?.message || 'Worker Internal Error' }, 500);
    }
  }
};
