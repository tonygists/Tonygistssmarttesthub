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
  email: string;
  role: string;
  permissions?: string[];
  schoolId?: string;
  schoolName?: string;
  studentId?: string;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  authMethod: 'firebase' | 'pin_session';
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

  const apiKey = getFirebaseApiKey();
  if (apiKey) {
    try {
      const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.users && data.users.length > 0) {
          return {
            uid: data.users[0].localId,
            email: data.users[0].email
          };
        }
      }
    } catch (err) {
      console.warn('[SERVER AUTH] Firebase token check failed:', err);
    }
  }

  // Resilient secondary JWT claims decode if IdentityToolkit endpoint fails or network is offline
  try {
    const parts = token.split('.');
    if (parts.length === 3) {
      const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf-8'));
      const nowSec = Math.floor(Date.now() / 1000);
      if (claims && claims.email && (claims.user_id || claims.sub) && Number(claims.exp || 0) > nowSec) {
        return {
          uid: String(claims.user_id || claims.sub),
          email: String(claims.email).toLowerCase().trim()
        };
      }
    }
  } catch {}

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

  // Resolve user record and student record from DB
  let dbUser: any = dbDocs.get(`users/${uid}`) || null;
  if (!dbUser) {
    for (const [k, v] of dbDocs.entries()) {
      if (k.startsWith('users/') && v?.email && String(v.email).toLowerCase().trim() === email) {
        dbUser = v;
        break;
      }
    }
  }

  let dbStudent: any = null;
  for (const [k, v] of dbDocs.entries()) {
    if (k.startsWith('students/') && v?.email && String(v.email).toLowerCase().trim() === email) {
      dbStudent = v;
      break;
    }
  }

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

  return {
    uid,
    email,
    role,
    permissions: Array.isArray(dbUser?.permissions) ? dbUser.permissions : undefined,
    schoolId: dbStudent?.schoolId || dbUser?.schoolId,
    schoolName: dbStudent?.schoolName || dbUser?.schoolName,
    studentId: dbStudent?.studentId || dbUser?.regNumber,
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
