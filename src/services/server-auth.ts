import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type express from 'express';

const CONFIG_PATH = path.join(process.cwd(), 'firebase-applet-config.json');
const SECRET_PATH = path.join(process.cwd(), '.session_secret');

function getFirebaseApiKey(): string {
  if (process.env.FIREBASE_WEB_API_KEY) {
    return process.env.FIREBASE_WEB_API_KEY;
  }
  if (process.env.VITE_FIREBASE_API_KEY) {
    return process.env.VITE_FIREBASE_API_KEY;
  }
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
      if (cfg?.apiKey) return String(cfg.apiKey);
    }
  } catch (err) {
    console.warn('[SERVER AUTH] Failed reading firebase-applet-config.json:', err);
  }
  return '';
}

let cachedSessionSecret: string | null = null;
function getSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }
  if (cachedSessionSecret) return cachedSessionSecret;

  try {
    if (fs.existsSync(SECRET_PATH)) {
      const existing = fs.readFileSync(SECRET_PATH, 'utf-8').trim();
      if (existing.length >= 32) {
        cachedSessionSecret = existing;
        return existing;
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SECRET_PATH, generated, { encoding: 'utf-8', mode: 0o600 });
    cachedSessionSecret = generated;
    return generated;
  } catch {
    cachedSessionSecret = crypto.randomBytes(32).toString('hex');
    return cachedSessionSecret;
  }
}

export interface AuthenticatedContext {
  uid: string;
  canonicalUid?: string;
  studentDocId?: string;
  selfIdentifiers: string[];
  email: string;
  role: string;
  permissions?: string[];
  schoolId?: string;
  schoolName?: string;
  studentId?: string;
  staffId?: string;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  authMethod: 'firebase' | 'pin_session';
}

let cachedJwksKeys: Record<string, any> = {};
let cachedJwksExpiresAt = 0;

async function fetchJwksUrl(url: string): Promise<Record<string, any>> {
  const res = await fetch(url);
  if (!res.ok) return {};
  const data: any = await res.json();
  const out: Record<string, any> = {};
  if (Array.isArray(data?.keys)) {
    for (const jwk of data.keys) {
      if (jwk?.kid) out[String(jwk.kid)] = jwk;
    }
  }
  return out;
}

async function getGooglePublicJwk(kid: string): Promise<any | null> {
  const now = Date.now();
  if (now < cachedJwksExpiresAt && cachedJwksKeys[kid]) {
    return cachedJwksKeys[kid];
  }
  try {
    const [secureTokenKeys, oauth2Keys] = await Promise.all([
      fetchJwksUrl('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com').catch(() => ({})),
      fetchJwksUrl('https://www.googleapis.com/oauth2/v3/certs').catch(() => ({}))
    ]);
    cachedJwksKeys = { ...secureTokenKeys, ...oauth2Keys };
    cachedJwksExpiresAt = now + 3600 * 1000;
    return cachedJwksKeys[kid] || null;
  } catch (err) {
    console.warn('[SERVER AUTH] Failed fetching Google JWKS:', err);
    return null;
  }
}

function getAllowedFirebaseAudiences(): Set<string> {
  const auds = new Set<string>([
    'tonygists-smart-test-hub',
    'ai-studio-tonygistssmartte-bf0106b2-f427-4750-82ec-28adc7be01fd',
    '180689358149',
    '180689358149-kkc14af3sbf37d1q6cksc5acvp9p4gs8.apps.googleusercontent.com'
  ]);
  if (process.env.FIREBASE_PROJECT_ID) auds.add(process.env.FIREBASE_PROJECT_ID.trim());
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
      if (cfg?.projectId) auds.add(String(cfg.projectId).trim());
      if (cfg?.oAuthClientId) auds.add(String(cfg.oAuthClientId).trim());
      if (cfg?.messagingSenderId) auds.add(String(cfg.messagingSenderId).trim());
    }
  } catch {}
  return auds;
}

async function verifyJwtWithGoogleJwks(token: string): Promise<{ uid: string; email: string } | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf-8'));
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf-8'));
    if (!header || header.alg !== 'RS256' || !header.kid || !claims) {
      return null;
    }

    const aud = typeof claims.aud === 'string' ? claims.aud.trim() : '';
    const iss = String(claims.iss || '').trim();
    const validAuds = getAllowedFirebaseAudiences();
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

    const jwk = await getGooglePublicJwk(String(header.kid));
    if (!jwk) return null;

    const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();

    const sigBytes = Buffer.from(parts[2], 'base64url');
    if (!verifier.verify(publicKey, sigBytes)) {
      return null;
    }

    return { uid, email };
  } catch {
    return null;
  }
}

export function issuePinSessionToken(payload: {
  uid: string;
  email: string;
  role: string;
  ttlSeconds?: number;
}): string {
  const secret = getSessionSecret();
  const data = {
    uid: payload.uid,
    email: payload.email.toLowerCase().trim(),
    role: payload.role || 'student',
    iat: Date.now(),
    exp: Date.now() + (payload.ttlSeconds || 86400) * 1000
  };
  const encoded = Buffer.from(JSON.stringify(data), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `pin_sess_${encoded}.${sig}`;
}

function verifyPinSessionToken(token: string): { uid: string; email: string; role: string } | null {
  try {
    if (!token.startsWith('pin_sess_')) return null;
    const raw = token.slice('pin_sess_'.length);
    const parts = raw.split('.');
    if (parts.length !== 2) return null;
    const [encoded, providedSig] = parts;
    if (!encoded || !providedSig) return null;

    const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
    const a = Buffer.from(providedSig, 'utf-8');
    const b = Buffer.from(expectedSig, 'utf-8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }

    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8'));
    if (!parsed || !parsed.email || !parsed.uid || !parsed.exp) return null;
    if (Date.now() > Number(parsed.exp)) return null;

    return {
      uid: String(parsed.uid),
      email: String(parsed.email).toLowerCase().trim(),
      role: String(parsed.role || 'student')
    };
  } catch {
    return null;
  }
}

export async function verifyFirebaseBearerToken(req: express.Request): Promise<{ uid: string; email?: string } | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token.startsWith('pin_sess_')) return null;

  // Primary cryptographic local RS256 verification against Google SecureToken / OAuth2 JWKS
  const jwksVerified = await verifyJwtWithGoogleJwks(token);
  if (jwksVerified) {
    return jwksVerified;
  }

  // Fallback verification via Firebase IdentityToolkit lookup endpoint
  const apiKey = getFirebaseApiKey();
  if (apiKey) {
    try {
      const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token })
      });
      if (res.ok) {
        const data: any = await res.json();
        if (data.users && data.users.length > 0 && data.users[0].email) {
          return {
            uid: String(data.users[0].localId),
            email: String(data.users[0].email).toLowerCase().trim()
          };
        }
      }
    } catch (err) {
      console.warn('[SERVER AUTH] Firebase token check failed:', err);
    }
  }

  return null;
}

export async function verifyRequestAuth(
  req: express.Request,
  dbDocs: Map<string, any>
): Promise<AuthenticatedContext | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;

  let uid = '';
  let email = '';
  let authMethod: 'firebase' | 'pin_session' = 'firebase';

  if (token.startsWith('pin_sess_')) {
    const pinAuth = verifyPinSessionToken(token);
    if (!pinAuth) return null;
    uid = pinAuth.uid;
    email = pinAuth.email;
    authMethod = 'pin_session';
  } else {
    const fbAuth = await verifyFirebaseBearerToken(req);
    if (!fbAuth || !fbAuth.email) return null;
    uid = fbAuth.uid;
    email = fbAuth.email.toLowerCase().trim();
    authMethod = 'firebase';
  }

  // Resolve canonical user, student, and staff records from DB
  const matchedUsers: any[] = [];
  const directUser = dbDocs.get(`users/${uid}`);
  if (directUser) matchedUsers.push(directUser);
  for (const [k, v] of dbDocs.entries()) {
    if (k.startsWith('users/') && v?.email && String(v.email).toLowerCase().trim() === email) {
      if (!matchedUsers.includes(v)) matchedUsers.push(v);
    }
  }
  const dbUser: any =
    directUser ||
    matchedUsers.find((u) => u.firebaseUid === uid || u.uid === uid) ||
    matchedUsers[0] ||
    null;

  const matchedStudents: any[] = [];
  const directStudent = dbDocs.get(`students/${uid}`);
  if (directStudent) matchedStudents.push(directStudent);
  for (const [k, v] of dbDocs.entries()) {
    if (
      k.startsWith('students/') &&
      v &&
      ((v.email && String(v.email).toLowerCase().trim() === email) ||
        v.uid === uid ||
        v.id === uid)
    ) {
      if (!matchedStudents.includes(v)) matchedStudents.push(v);
    }
  }
  const dbStudent: any =
    matchedStudents.find((s) => s.uid === uid || s.id === uid) ||
    matchedStudents[0] ||
    null;

  const staffCandidates: any[] = [];
  for (const [k, v] of dbDocs.entries()) {
    if (k.startsWith('staff/') && v?.email && String(v.email).toLowerCase().trim() === email) {
      staffCandidates.push(v);
    }
  }
  const directStaff = dbDocs.get(`staff/${uid}`);
  if (directStaff && !staffCandidates.includes(directStaff)) {
    staffCandidates.push(directStaff);
  }
  const dbStaff =
    staffCandidates.find((s) => s.staffId && s.staffId !== 'TG/STF/2026/000001') ||
    staffCandidates.find((s) => s.uid === uid || s.id === uid) ||
    staffCandidates[0] ||
    null;

  // Reject terminated / declined / pending users (except explicit super admin)
  const isRootSuperAdmin = email === 'tonygists@gmail.com';
  if (!isRootSuperAdmin && dbUser?.approvalStatus) {
    const st = String(dbUser.approvalStatus).toLowerCase();
    if (st === 'terminated' || st === 'declined' || st === 'rejected' || st === 'pending') {
      return null;
    }
  }

  const role = isRootSuperAdmin ? 'super_admin' : String(dbUser?.role || 'student').toLowerCase();
  const isSuperAdmin = isRootSuperAdmin || role === 'super_admin' || role === 'owner';
  const isAdmin = isSuperAdmin || role === 'admin';
  const resolvedStaffId =
    dbStaff?.staffId && dbStaff.staffId !== 'TG/STF/2026/000001'
      ? String(dbStaff.staffId)
      : dbUser?.staffId && dbUser.staffId !== 'TG/STF/2026/000001'
        ? String(dbUser.staffId)
        : dbStaff?.staffId || dbUser?.staffId || undefined;

  const selfIdSet = new Set<string>();
  const addId = (val: unknown) => {
    const cleaned = String(val || '').trim();
    if (cleaned) selfIdSet.add(cleaned);
  };
  addId(uid);
  for (const u of matchedUsers) {
    addId(u?.id);
    addId(u?.uid);
    addId(u?.firebaseUid);
    addId(u?.regNumber);
  }
  for (const s of matchedStudents) {
    addId(s?.id);
    addId(s?.uid);
    addId(s?.studentId);
    addId(s?.regNumber);
  }
  for (const st of staffCandidates) {
    addId(st?.id);
    addId(st?.uid);
    addId(st?.staffId);
  }
  addId(resolvedStaffId);

  return {
    uid,
    canonicalUid: dbUser?.id || dbUser?.uid || uid,
    studentDocId: dbStudent?.id ? String(dbStudent.id) : undefined,
    selfIdentifiers: Array.from(selfIdSet),
    email,
    role,
    permissions: Array.isArray(dbUser?.permissions) ? dbUser.permissions : undefined,
    schoolId: dbStaff?.schoolId || dbStudent?.schoolId || dbUser?.schoolId,
    schoolName: dbStaff?.orgName || dbStaff?.schoolName || dbStudent?.schoolName || dbUser?.schoolName,
    studentId: dbStudent?.studentId || dbUser?.regNumber,
    staffId: resolvedStaffId,
    isSuperAdmin,
    isAdmin,
    authMethod
  };
}

export function canAccessAdminFees(authCtx: AuthenticatedContext | null): boolean {
  if (!authCtx) return false;
  if (authCtx.isSuperAdmin) return true;
  if (authCtx.role === 'admin') {
    if (!authCtx.permissions || authCtx.permissions.length === 0) {
      return true;
    }
    const allowed = new Set(['schoolFees', 'school_fees', 'bursary', 'finance', 'all', '*']);
    return authCtx.permissions.some((p) => allowed.has(String(p)));
  }
  return false;
}

export function canAccessReceipt(
  authCtx: AuthenticatedContext | null,
  tx: any,
  dbDocs: Map<string, any>
): boolean {
  if (!authCtx || !tx) return false;

  // Super Admin has full audit visibility
  if (authCtx.isSuperAdmin) return true;

  // Authorized admin check (scoped to school if non-super admin has a schoolId assigned)
  if (canAccessAdminFees(authCtx)) {
    if (!authCtx.schoolId) return true;
    const txSchoolId = resolveTxSchoolId(tx, dbDocs);
    if (!txSchoolId || txSchoolId === authCtx.schoolId) {
      return true;
    }
    return false;
  }

  // Student ownership check: must strictly match authenticated student email, uid, or studentId
  const callerEmail = authCtx.email.toLowerCase().trim();
  const txEmail = String(tx.studentEmail || '').toLowerCase().trim();
  if (txEmail && txEmail === callerEmail) {
    return true;
  }

  const txStudentIdent = String(tx.studentIdentifier || '').trim();
  if (txStudentIdent) {
    if (txStudentIdent.toLowerCase() === callerEmail) return true;
    if (txStudentIdent === authCtx.uid) return true;
    if (authCtx.studentId && txStudentIdent.toLowerCase() === authCtx.studentId.toLowerCase()) return true;
  }

  return false;
}

function resolveTxSchoolId(tx: any, dbDocs: Map<string, any>): string {
  const txEmail = String(tx.studentEmail || '').toLowerCase().trim();
  if (txEmail) {
    for (const [k, v] of dbDocs.entries()) {
      if (k.startsWith('students/') && v?.email && String(v.email).toLowerCase().trim() === txEmail && v.schoolId) {
        return String(v.schoolId);
      }
    }
    for (const [k, v] of dbDocs.entries()) {
      if (k.startsWith('users/') && v?.email && String(v.email).toLowerCase().trim() === txEmail && v.schoolId) {
        return String(v.schoolId);
      }
    }
  }
  const raw = String(tx.schoolIdentifier || tx.schoolId || '');
  if (raw && raw !== 'default_school' && raw !== 'tonygists_hub_main') {
    return raw;
  }
  return '';
}
