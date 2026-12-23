import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { uploadToR2, downloadFromR2, isR2Configured, getR2Config } from './r2-service';
import {
  verifyRequestAuth,
  canAccessReceipt,
  canAccessAdminFees,
  issuePinSessionToken
} from './server-auth';
import {
  APP_IDENTIFIER,
  GENERAL_HUB_DISPLAY_NAME,
  GENERIC_SCHOOL_IDS,
  PRODUCTION_CANONICAL_ORIGIN,
  RECEIPT_TEMPLATE_VERSION,
  validateAndNormalizeFeeStructure,
  inspectPaystackKeys,
  resolveDynamicAppDomain,
  parseForwardWebhookUrls,
  verifyPaystackLiveConnection,
  generateFeeReceiptPdfBytes,
  isValidPdfBytes,
  buildQrSvgDataUrl,
  buildReceiptVerificationUrl,
  drawVectorQrCodeOnPdf,
  maskEmailForPublicVerification,
  timingSafeEqualHex
} from '../utils/schoolFeesReceiptHelpers';

// Database persistence paths
const DB_PATH = path.join(process.cwd(), 'server_database.json');
const DEFAULT_LOGO_PATH = path.join(process.cwd(), 'src', 'assets', 'images', 'tonygists_logo_1781254317413.jpg');

let sharedDbDocs: Map<string, any> | null = null;
let sharedSaveDbFn: (() => void) | null = null;

function loadServerDb(): Map<string, any> {
  if (sharedDbDocs) {
    return sharedDbDocs;
  }
  const map = new Map<string, any>();
  try {
    if (fs.existsSync(DB_PATH)) {
      const data = JSON.parse(fs.readFileSync(DB_PATH, 'utf-8'));
      if (data && typeof data === 'object') {
        for (const [k, v] of Object.entries(data)) {
          map.set(k, v);
        }
      }
    }
  } catch (err) {
    console.error('Error loading server db for school fees:', err);
  }
  return map;
}

function saveServerDb(map: Map<string, any>) {
  try {
    if (sharedSaveDbFn && sharedDbDocs && map === sharedDbDocs) {
      sharedSaveDbFn();
      return;
    }
    const obj: Record<string, any> = {};
    for (const [k, v] of map.entries()) {
      obj[k] = v;
    }
    fs.writeFileSync(DB_PATH, JSON.stringify(obj, null, 2), 'utf-8');
  } catch (err) {
    console.error('Error saving server db for school fees:', err);
  }
}

export interface OfficialReceiptData {
  receiptTitle: string;
  receiptSubtitle?: string;
  receiptNumber: string;
  transactionReference: string;
  verificationCode: string;
  verificationUrl?: string;
  qrCodeDataUrl?: string;
  isRegisteredSchool: boolean;
  schoolId?: string;
  schoolName: string;
  schoolAddress?: string;
  schoolPhone?: string;
  schoolEmail?: string;
  schoolLogo?: string;
  studentName: string;
  regNumber: string;
  email: string;
  classLevel: string;
  department?: string;
  academicSession: string;
  term: string;
  paymentDescription: string;
  amountPaid: number;
  currency: string;
  totalFeeAmount: number | null;
  totalPaidToDate: number | null;
  outstandingBalance: number | null;
  overallFeeStatus: 'PAID' | 'PARTIALLY PAID' | 'UNPAID';
  paymentDate: string;
  paymentMethod: string;
  paymentStatus: 'PAID';
  verificationStatus: string;
  paystackTransactionId?: string | number | null;
  generatedAt: string;
  items: Array<{ category: string; amount: number }>;
  assessedFeeBreakdown?: Array<{ category: string; amount: number; mandatory?: boolean }>;
  r2ObjectKey?: string;
}

// RECEIPT_TEMPLATE_VERSION imported from shared schoolFeesReceiptHelpers (bursary-v8)

function isTonygistsSchoolName(name?: string): boolean {
  const clean = String(name || '').toLowerCase().trim();
  return clean.includes('tonygist') || clean.includes('tony gist');
}

function isGenericHubName(name?: string): boolean {
  const clean = String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return (
    clean === 'tonygists' ||
    clean === 'tonygist' ||
    clean === 'tonygistssmarttesthub' ||
    clean === 'tonygistsmarttesthub' ||
    clean === 'smarttesthub' ||
    clean === 'defaultschool'
  );
}

function isTonygistsHubSchoolDoc(schoolDoc: any): boolean {
  if (!schoolDoc) return false;
  const hasCustomLogo = Boolean(
    String(schoolDoc.logo || '').trim() || String(schoolDoc.logoMetadata?.objectKey || '').trim()
  );
  return isGenericHubName(schoolDoc.name) && !hasCustomLogo;
}

let cachedDefaultLogoDataUrl: string | null = null;
function getDefaultLogoDataUrl(): string {
  if (cachedDefaultLogoDataUrl) return cachedDefaultLogoDataUrl;
  try {
    if (fs.existsSync(DEFAULT_LOGO_PATH)) {
      const buf = fs.readFileSync(DEFAULT_LOGO_PATH);
      cachedDefaultLogoDataUrl = `data:image/jpeg;base64,${buf.toString('base64')}`;
      return cachedDefaultLogoDataUrl;
    }
  } catch (err) {
    console.warn('[RECEIPT LOGO] Failed loading default logo:', err);
  }
  return '';
}

async function streamToBuffer(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function detectImageMimeFromBuffer(buf: Buffer, fallbackMime = 'image/png'): string {
  if (buf.length >= 4) {
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
    if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return 'image/gif';
    if (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return 'image/webp';
    }
  }
  const head = buf.subarray(0, 120).toString('utf8').toLowerCase();
  if (head.includes('<svg')) return 'image/svg+xml';
  return fallbackMime.startsWith('image/') ? fallbackMime : 'image/png';
}

function getImageDimensionsFromDataUrl(dataUrl: string): { width: number; height: number } | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    const base64 = dataUrl.slice(commaIdx + 1);
    const buf = Buffer.from(base64, 'base64');

    if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      const width = buf.readUInt32BE(16);
      const height = buf.readUInt32BE(20);
      if (width > 0 && height > 0) return { width, height };
    }

    if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      let offset = 2;
      while (offset + 8 < buf.length) {
        if (buf[offset] !== 0xff) {
          offset++;
          continue;
        }
        const marker = buf[offset + 1];
        if (marker === 0xd8 || marker === 0xd9 || marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) {
          offset += 2;
          continue;
        }
        const segLen = buf.readUInt16BE(offset + 2);
        if (
          (marker >= 0xc0 && marker <= 0xc3) ||
          (marker >= 0xc5 && marker <= 0xc7) ||
          (marker >= 0xc9 && marker <= 0xcb) ||
          (marker >= 0xcd && marker <= 0xcf)
        ) {
          if (offset + 9 <= buf.length) {
            const height = buf.readUInt16BE(offset + 5);
            const width = buf.readUInt16BE(offset + 7);
            if (width > 0 && height > 0) return { width, height };
          }
          break;
        }
        if (segLen < 2) break;
        offset += 2 + segLen;
      }
    }
  } catch {
    // Ignore dimension parse errors
  }
  return null;
}

async function resolveLogoDataUrl(
  rawLogo?: string,
  fallbackLogoKey?: string,
  isRegisteredSchool = false,
  schoolName = ''
): Promise<string> {
  const candidates = [rawLogo, fallbackLogoKey]
    .map((v) => String(v || '').trim())
    .filter(Boolean);

  for (const candidate of candidates) {
    if (candidate.startsWith('data:image/')) {
      return candidate;
    }

    if (candidate.startsWith('/api/r2/file/') || candidate.startsWith('schools/') || candidate.startsWith('uploads/')) {
      try {
        const cleanKey = candidate.startsWith('/api/r2/file/')
          ? candidate.slice('/api/r2/file/'.length)
          : candidate;
        const safeKey = cleanKey.split('?')[0].replace(/\.\./g, '').replace(/^\/+/, '');
        const downloaded = await downloadFromR2(safeKey);
        let buf = downloaded.buffer;
        if (!buf && downloaded.stream) {
          buf = await streamToBuffer(downloaded.stream);
        }
        if (buf && buf.length > 0) {
          const mime = detectImageMimeFromBuffer(buf, downloaded.contentType || 'image/png');
          if (mime.startsWith('image/')) {
            return `data:${mime};base64,${buf.toString('base64')}`;
          }
        }
      } catch (err) {
        console.warn('[RECEIPT LOGO] Could not load school logo from R2:', err);
      }
    }

    if (candidate.startsWith('/uploads/')) {
      try {
        const localPath = path.resolve(process.cwd(), candidate.replace(/^\/+/, ''));
        const uploadsRoot = path.resolve(process.cwd(), 'uploads');
        if (localPath.startsWith(uploadsRoot) && fs.existsSync(localPath)) {
          const buf = fs.readFileSync(localPath);
          const mime = detectImageMimeFromBuffer(buf);
          if (mime.startsWith('image/')) {
            return `data:${mime};base64,${buf.toString('base64')}`;
          }
        }
      } catch {
        // Ignore local read failure
      }
    }

    if (candidate.startsWith('https://') || candidate.startsWith('http://')) {
      try {
        const u = new URL(candidate);
        const host = u.hostname.toLowerCase();
        if (
          host !== 'localhost' &&
          host !== '127.0.0.1' &&
          !host.startsWith('10.') &&
          !host.startsWith('192.168.') &&
          !host.startsWith('169.254.')
        ) {
          const resp = await fetch(u.toString(), { signal: AbortSignal.timeout(4000) });
          if (resp.ok) {
            const ct = resp.headers.get('content-type') || '';
            const ab = await resp.arrayBuffer();
            const buf = Buffer.from(ab);
            if (buf.length > 0 && buf.length < 4 * 1024 * 1024) {
              const mime = detectImageMimeFromBuffer(buf, ct || 'image/png');
              if (mime.startsWith('image/')) {
                return `data:${mime};base64,${buf.toString('base64')}`;
              }
            }
          }
        }
      } catch {
        // Ignore remote logo fetch failure
      }
    }
  }

  if (!isRegisteredSchool || isTonygistsSchoolName(schoolName)) {
    return getDefaultLogoDataUrl();
  }

  return '';
}

function findTransactionByRefOrId(dbDocs: Map<string, any>, refOrId: string): { key: string; tx: any } | null {
  const cleanRef = (refOrId || '').trim();
  if (!cleanRef) return null;

  const directKey = `feeTransactions/${cleanRef}`;
  if (dbDocs.has(directKey)) {
    return { key: directKey, tx: dbDocs.get(directKey) };
  }

  for (const [k, v] of dbDocs.entries()) {
    if (k.startsWith('feeTransactions/') && v) {
      if (String(v.reference || '').trim() === cleanRef || String(v.id || '').trim() === cleanRef) {
        return { key: k, tx: v };
      }
    }
  }
  return null;
}

function isSuccessfulTx(tx: any): boolean {
  if (!tx) return false;
  const st = String(tx.status || '').toLowerCase().trim();
  if (st === 'refunded' || st === 'failed' || st === 'cancelled') return false;
  return st === 'successful' || st === 'paid' || tx.paystackVerified === true;
}

function findRegisteredSchoolById(dbDocs: Map<string, any>, rawId: string): any | null {
  const cleanId = String(rawId || '').trim();
  if (!cleanId || GENERIC_SCHOOL_IDS.has(cleanId.toLowerCase())) {
    return null;
  }

  const direct = dbDocs.get(`schools/${cleanId}`);
  if (direct) {
    return { ...direct, id: direct.id || cleanId };
  }

  for (const [k, v] of dbDocs.entries()) {
    if (k.startsWith('schools/') && v) {
      const docKeyId = k.slice('schools/'.length);
      if (docKeyId === cleanId || v.id === cleanId || v.code === cleanId) {
        return { ...v, id: v.id || docKeyId };
      }
    }
  }
  return null;
}

function resolveMergedStudentAndSchool(dbDocs: Map<string, any>, email: string, tx?: any) {
  const cleanEmail = (email || '').toLowerCase().trim();
  let studentDoc: any = null;
  let userDoc: any = null;

  if (cleanEmail) {
    for (const [k, v] of dbDocs.entries()) {
      if (k.startsWith('students/') && v?.email && String(v.email).toLowerCase().trim() === cleanEmail) {
        studentDoc = v;
        break;
      }
    }
    for (const [k, v] of dbDocs.entries()) {
      if (k.startsWith('users/') && v?.email && String(v.email).toLowerCase().trim() === cleanEmail) {
        userDoc = v;
        break;
      }
    }
  }

  if (!studentDoc && tx?.studentIdentifier) {
    const ident = String(tx.studentIdentifier).trim().toLowerCase();
    for (const [k, v] of dbDocs.entries()) {
      if (
        k.startsWith('students/') &&
        v &&
        (String(v.studentId || '').toLowerCase() === ident || String(v.id || '').toLowerCase() === ident)
      ) {
        studentDoc = v;
        break;
      }
    }
  }

  if (!userDoc && tx?.studentIdentifier) {
    const ident = String(tx.studentIdentifier).trim().toLowerCase();
    for (const [k, v] of dbDocs.entries()) {
      if (
        k.startsWith('users/') &&
        v &&
        (String(v.uid || '').toLowerCase() === ident || String(v.regNumber || '').toLowerCase() === ident)
      ) {
        userDoc = v;
        break;
      }
    }
  }

  const rawTxSchoolId = String(tx?.schoolId || tx?.schoolIdentifier || '').trim();
  const rawStudentSchoolId = String(studentDoc?.schoolId || userDoc?.schoolId || '').trim();

  // Priority: student's registered school ID first, then explicit school assigned to the payment
  let schoolDoc: any =
    findRegisteredSchoolById(dbDocs, rawStudentSchoolId) ||
    findRegisteredSchoolById(dbDocs, rawTxSchoolId);

  if (!schoolDoc) {
    const candidateName = String(studentDoc?.schoolName || userDoc?.schoolName || tx?.schoolName || '').trim();
    if (
      candidateName &&
      !isGenericHubName(candidateName) &&
      (!rawStudentSchoolId || !GENERIC_SCHOOL_IDS.has(rawStudentSchoolId.toLowerCase()))
    ) {
      const targetName = candidateName.toLowerCase();
      for (const [k, v] of dbDocs.entries()) {
        if (k.startsWith('schools/') && v?.name && String(v.name).toLowerCase().trim() === targetName) {
          const docKeyId = k.slice('schools/'.length);
          schoolDoc = { ...v, id: v.id || docKeyId };
          break;
        }
      }
    }
  }

  const isHubAliasSchool = isTonygistsHubSchoolDoc(schoolDoc);
  const isRegisteredSchool = Boolean(schoolDoc) && !isHubAliasSchool;
  const structureSchoolId = schoolDoc
    ? String(schoolDoc.id || rawStudentSchoolId || rawTxSchoolId).trim()
    : '';
  const schoolId = isRegisteredSchool ? structureSchoolId : '';
  const schoolName = isRegisteredSchool
    ? String(schoolDoc.name || '').trim() || GENERAL_HUB_DISPLAY_NAME
    : GENERAL_HUB_DISPLAY_NAME;

  return {
    studentDoc,
    userDoc,
    schoolDoc: isRegisteredSchool ? schoolDoc : null,
    schoolId,
    structureSchoolId,
    schoolName,
    isRegisteredSchool
  };
}

function findConfiguredFeeStructure(
  dbDocs: Map<string, any>,
  schoolId: string,
  classLevel: string,
  academicSession?: string,
  term?: string
): any | null {
  const cleanClass = (classLevel || '').toLowerCase().trim();
  const cleanSession = (academicSession || '').toLowerCase().trim();
  const cleanTerm = (term || '').toLowerCase().trim();

  let bestScore = -1;
  let bestStruct: any = null;

  for (const [k, v] of dbDocs.entries()) {
    if ((k.startsWith('feeStructures/') || k.startsWith('school_fees_structures/')) && v) {
      const structSchool = String(v.schoolId || '').trim();
      const isGenericStruct = GENERIC_SCHOOL_IDS.has(structSchool.toLowerCase());

      if (schoolId) {
        if (!isGenericStruct && structSchool !== schoolId) continue;
      } else {
        if (!isGenericStruct) continue;
      }

      const structClass = String(v.classLevel || 'All Classes').toLowerCase().trim();
      const isClassExact = Boolean(cleanClass && structClass === cleanClass);
      const isClassWildcard = structClass === 'all classes' || !v.classLevel;
      if (!isClassExact && !isClassWildcard) continue;

      if (cleanSession && v.academicSession && String(v.academicSession).toLowerCase().trim() !== cleanSession) {
        continue;
      }
      if (cleanTerm && v.term && String(v.term).toLowerCase().trim() !== cleanTerm) {
        continue;
      }

      let score = 0;
      if (schoolId && structSchool === schoolId) score += 10;
      if (isClassExact) score += 5;
      if (cleanSession && v.academicSession) score += 2;
      if (cleanTerm && v.term) score += 1;

      if (score > bestScore) {
        bestScore = score;
        bestStruct = v;
      }
    }
  }
  return bestStruct;
}

export async function buildAuthoritativeReceiptData(
  dbDocs: Map<string, any>,
  refOrId: string,
  persistUpdates = true
): Promise<{ receipt?: OfficialReceiptData; tx?: any; txKey?: string; error?: string; status?: number }> {
  const found = findTransactionByRefOrId(dbDocs, refOrId);
  if (!found) {
    return { error: 'Payment transaction record not found.', status: 404 };
  }

  const { key, tx } = found;
  if (!isSuccessfulTx(tx)) {
    return { error: 'Official receipts are only available for confirmed PAID transactions.', status: 400 };
  }

  let dbDirty = false;
  if (!tx.receiptNumber) {
    tx.receiptNumber = 'RCP-' + Math.floor(100000 + Math.random() * 900000);
    dbDirty = true;
  }

  if (!tx.verificationCode) {
    const digest = crypto
      .createHash('sha256')
      .update(`${tx.reference}|${tx.receiptNumber}|${tx.studentEmail || ''}|${tx.amountPaid || tx.amount || 0}`)
      .digest('hex')
      .slice(0, 10)
      .toUpperCase();
    tx.verificationCode = `VER-${digest}`;
    dbDirty = true;
  }

  const studentEmail = String(tx.studentEmail || '').toLowerCase().trim();
  const { studentDoc, userDoc, schoolDoc, schoolId, structureSchoolId, schoolName, isRegisteredSchool } =
    resolveMergedStudentAndSchool(dbDocs, studentEmail, tx);

  const rawTxName = String(tx.studentName || '').trim();
  const isGenericName =
    !rawTxName || rawTxName.toLowerCase() === 'student candidate' || rawTxName.toLowerCase() === 'candidate student';
  const studentName = (!isGenericName ? rawTxName : '') || studentDoc?.fullName || userDoc?.name || rawTxName || 'Student';

  const rawTxReg = String(tx.studentIdentifier || '').trim();
  const validTxReg = rawTxReg && !rawTxReg.includes('@') ? rawTxReg : '';
  const regNumber = studentDoc?.studentId || userDoc?.regNumber || validTxReg || 'N/A';

  const rawTxClass = String(tx.classLevel || '').trim();
  const classLevel =
    (rawTxClass && rawTxClass.toLowerCase() !== 'all classes' && rawTxClass.toLowerCase() !== 'n/a' ? rawTxClass : '') ||
    studentDoc?.level ||
    userDoc?.level ||
    studentDoc?.classLevel ||
    userDoc?.classLevel ||
    rawTxClass ||
    'N/A';

  const department = studentDoc?.department || userDoc?.department || tx.department || '';

  if (isGenericName && studentName && studentName !== rawTxName) {
    tx.studentName = studentName;
    dbDirty = true;
  }
  if ((!rawTxClass || rawTxClass.toLowerCase() === 'all classes' || rawTxClass.toLowerCase() === 'n/a') && classLevel && classLevel !== rawTxClass) {
    tx.classLevel = classLevel;
    dbDirty = true;
  }
  if (department && !tx.department) {
    tx.department = department;
    dbDirty = true;
  }
  if (regNumber !== 'N/A' && (!rawTxReg || rawTxReg.includes('@'))) {
    tx.studentIdentifier = regNumber;
    dbDirty = true;
  }
  if (tx.schoolName !== schoolName) {
    tx.schoolName = schoolName;
    dbDirty = true;
  }
  if (
    isRegisteredSchool &&
    schoolId &&
    (tx.schoolId !== schoolId || GENERIC_SCHOOL_IDS.has(String(tx.schoolIdentifier || '').toLowerCase().trim()))
  ) {
    tx.schoolId = schoolId;
    tx.schoolIdentifier = schoolId;
    dbDirty = true;
  }
  const canonicalReceiptPdfUrl = `/api/school-fees/receipt/${encodeURIComponent(String(tx.reference || refOrId))}/pdf`;
  if (tx.receiptPdfUrl !== canonicalReceiptPdfUrl) {
    tx.receiptPdfUrl = canonicalReceiptPdfUrl;
    dbDirty = true;
  }

  if (persistUpdates && dbDirty) {
    dbDocs.set(key, tx);
    saveServerDb(dbDocs);
  }

  const schoolAddress = schoolDoc?.address || '';
  const schoolPhone = schoolDoc?.phone || '';
  const schoolEmail = schoolDoc?.email || '';
  const schoolLogo = await resolveLogoDataUrl(
    schoolDoc?.logo,
    schoolDoc?.logoMetadata?.objectKey,
    isRegisteredSchool,
    schoolName
  );

  const academicSession = tx.academicSession || '2025/2026';
  const term = tx.term || 'First Term';
  const amountPaid = Number(tx.amountPaid ?? tx.amount ?? 0);

  const configuredStructure = findConfiguredFeeStructure(
    dbDocs,
    structureSchoolId || schoolId,
    classLevel,
    academicSession,
    term
  );
  const configuredCategories: Array<{ category: string; amount: number; mandatory?: boolean }> =
    configuredStructure && Array.isArray(configuredStructure.categories)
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
    totalFeeAmount = configuredCategories.reduce((sum, c) => sum + Number(c.amount || 0), 0);
  } else if (tx.expectedAmount && Number(tx.expectedAmount) > 0) {
    totalFeeAmount = Number(tx.expectedAmount);
  }

  let totalPaidToDate = amountPaid;
  if (studentEmail) {
    let sum = 0;
    for (const [k, v] of dbDocs.entries()) {
      if (k.startsWith('feeTransactions/') && v && isSuccessfulTx(v)) {
        const vEmail = String(v.studentEmail || '').toLowerCase().trim();
        const sameSession = !v.academicSession || v.academicSession === academicSession;
        const sameTerm = !v.term || v.term === term;
        if (vEmail === studentEmail && sameSession && sameTerm) {
          sum += Number(v.amountPaid ?? v.amount ?? 0);
        }
      }
    }
    if (sum > 0) totalPaidToDate = sum;
  }

  const outstandingBalance =
    totalFeeAmount !== null ? Math.max(0, totalFeeAmount - totalPaidToDate) : null;

  let overallFeeStatus: 'PAID' | 'PARTIALLY PAID' | 'UNPAID' = 'PAID';
  if (totalFeeAmount !== null && totalFeeAmount > 0) {
    if (totalPaidToDate >= totalFeeAmount) {
      overallFeeStatus = 'PAID';
    } else if (totalPaidToDate > 0) {
      overallFeeStatus = 'PARTIALLY PAID';
    } else {
      overallFeeStatus = 'UNPAID';
    }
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
  } else if (
    configuredCategories.length > 0 &&
    totalFeeAmount !== null &&
    Math.abs(totalFeeAmount - amountPaid) < 0.01
  ) {
    items = configuredCategories.map((c) => ({ category: c.category, amount: c.amount }));
  } else {
    items = [{ category: paymentDescription, amount: amountPaid }];
  }

  const verificationUrl = buildReceiptVerificationUrl(
    PRODUCTION_CANONICAL_ORIGIN,
    tx.reference,
    tx.verificationCode
  );

  let qrCodeDataUrl = buildQrSvgDataUrl(verificationUrl);
  if (!qrCodeDataUrl) {
    try {
      qrCodeDataUrl = await QRCode.toDataURL(verificationUrl, {
        width: 320,
        margin: 4,
        errorCorrectionLevel: 'M',
        color: { dark: '#000000', light: '#FFFFFF' }
      });
    } catch (qrErr) {
      console.warn('[RECEIPT QR] Failed generating QR code:', qrErr);
    }
  }

  const receipt: OfficialReceiptData = {
    receiptTitle: 'OFFICIAL BURSARY RECEIPT',
    receiptSubtitle: 'Official School Fees Payment Receipt',
    receiptNumber: String(tx.receiptNumber),
    transactionReference: String(tx.reference),
    verificationCode: String(tx.verificationCode),
    verificationUrl,
    qrCodeDataUrl,
    isRegisteredSchool,
    schoolId: schoolId || undefined,
    schoolName,
    schoolAddress: schoolAddress || undefined,
    schoolPhone: schoolPhone || undefined,
    schoolEmail: schoolEmail || undefined,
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
    r2ObjectKey: tx.r2ObjectKey || undefined
  };

  return { receipt, tx, txKey: key };
}

function formatPdfCurrency(amount: number, currency = 'NGN'): string {
  const num = Number(amount || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return `${currency} ${num}`;
}

function sanitizePdfText(val: string | undefined | null): string {
  return String(val || '')
    .replace(/₦/g, 'NGN ')
    .replace(/✓/g, 'Verified')
    .replace(/[^\x20-\x7E]/g, ' ')
    .trim();
}

function computeReceiptFingerprint(receiptData: OfficialReceiptData): string {
  const logoHash = receiptData.schoolLogo
    ? crypto.createHash('sha1').update(receiptData.schoolLogo).digest('hex').slice(0, 12)
    : 'crest';
  return crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        v: RECEIPT_TEMPLATE_VERSION,
        receiptNumber: receiptData.receiptNumber,
        ref: receiptData.transactionReference,
        verificationCode: receiptData.verificationCode,
        isRegisteredSchool: receiptData.isRegisteredSchool,
        schoolId: receiptData.schoolId || '',
        schoolName: receiptData.schoolName,
        schoolAddress: receiptData.schoolAddress || '',
        schoolPhone: receiptData.schoolPhone || '',
        schoolEmail: receiptData.schoolEmail || '',
        logoHash,
        studentName: receiptData.studentName,
        regNumber: receiptData.regNumber,
        classLevel: receiptData.classLevel,
        department: receiptData.department || '',
        academicSession: receiptData.academicSession,
        term: receiptData.term,
        amountPaid: receiptData.amountPaid,
        totalFeeAmount: receiptData.totalFeeAmount,
        totalPaidToDate: receiptData.totalPaidToDate,
        outstandingBalance: receiptData.outstandingBalance,
        overallFeeStatus: receiptData.overallFeeStatus,
        items: receiptData.items,
        assessedFeeBreakdown: receiptData.assessedFeeBreakdown || []
      })
    )
    .digest('hex')
    .slice(0, 16);
}

function getSchoolMonogramInitials(schoolName: string): string {
  const words = String(schoolName || '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0 && !['of', 'and', 'the', 'for'].includes(w.toLowerCase()));
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return String(schoolName || 'SC').slice(0, 2).toUpperCase();
}

/**
 * Official A4 Financial PDF Bursary Fee Receipt Generator
 */
export async function generateFeeReceiptPdfBuffer(receiptData: OfficialReceiptData): Promise<Buffer> {
  const doc = new jsPDF({
    orientation: 'p',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = 210;
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const leftX = margin + 2;

  const drawPageChrome = () => {
    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, 210, 297, 'F');
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.4);
    doc.rect(10, 10, 190, 277);
    doc.setFillColor(15, 23, 42);
    doc.rect(10, 10, 190, 3.5, 'F');
  };

  drawPageChrome();

  // School Logo or Academic Monogram Crest (top-left, aspect-ratio preserved)
  const drawMonogramCrest = () => {
    const crestX = leftX;
    const crestY = 17.5;
    doc.setFillColor(15, 23, 42);
    doc.roundedRect(crestX, crestY, 21, 21, 3, 3, 'F');
    doc.setDrawColor(16, 185, 129);
    doc.setLineWidth(0.6);
    doc.roundedRect(crestX + 1.2, crestY + 1.2, 18.6, 18.6, 2.2, 2.2, 'S');
    doc.setTextColor(255, 255, 255);
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(getSchoolMonogramInitials(receiptData.schoolName), crestX + 10.5, crestY + 12.8, { align: 'center' });
    return leftX + 25;
  };

  let textStartX = leftX;
  const logoSrc = receiptData.schoolLogo || '';
  const canEmbedRasterLogo =
    logoSrc.startsWith('data:image/') && !logoSrc.startsWith('data:image/svg');

  if (canEmbedRasterLogo) {
    try {
      const boxSize = 22;
      const boxX = leftX;
      const boxY = 17.5;
      const dims = getImageDimensionsFromDataUrl(logoSrc);
      let drawW = boxSize - 2;
      let drawH = boxSize - 2;
      if (dims && dims.width > 0 && dims.height > 0) {
        const scale = Math.min((boxSize - 2.5) / dims.width, (boxSize - 2.5) / dims.height);
        drawW = dims.width * scale;
        drawH = dims.height * scale;
      }
      const drawX = boxX + (boxSize - drawW) / 2;
      const drawY = boxY + (boxSize - drawH) / 2;
      const imgFormat = logoSrc.includes('image/png') ? 'PNG' : logoSrc.includes('image/webp') ? 'WEBP' : 'JPEG';

      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.3);
      doc.roundedRect(boxX, boxY, boxSize, boxSize, 2, 2, 'FD');
      doc.addImage(logoSrc, imgFormat, drawX, drawY, drawW, drawH);
      textStartX = leftX + 26;
    } catch (imgErr) {
      console.warn('[PDF RECEIPT] Logo embed warning, falling back to school crest:', imgErr);
      textStartX = drawMonogramCrest();
    }
  } else {
    textStartX = drawMonogramCrest();
  }

  // School Name & Contact Info
  const maxHeaderTextW = Math.max(70, 148 - textStartX - 10);
  doc.setTextColor(15, 23, 42);
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(12.5);
  const schoolNameLines = doc.splitTextToSize(sanitizePdfText(receiptData.schoolName).toUpperCase(), maxHeaderTextW);
  doc.text(schoolNameLines, textStartX, 22.5);

  let headerY = 22.5 + schoolNameLines.length * 4.8;
  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(71, 85, 105);
  if (receiptData.schoolAddress) {
    const addrLines = doc.splitTextToSize(sanitizePdfText(receiptData.schoolAddress), maxHeaderTextW);
    doc.text(addrLines, textStartX, headerY);
    headerY += addrLines.length * 3.8;
  }
  const contactParts = [receiptData.schoolPhone, receiptData.schoolEmail].filter(Boolean).map(sanitizePdfText);
  if (contactParts.length > 0) {
    const contactLines = doc.splitTextToSize(contactParts.join('  |  '), maxHeaderTextW);
    doc.text(contactLines, textStartX, headerY);
    headerY += contactLines.length * 3.8;
  }

  // Top-Right PAID Status Badge & Receipt Number Box
  doc.setFillColor(236, 253, 245);
  doc.setDrawColor(16, 185, 129);
  doc.setLineWidth(0.5);
  doc.roundedRect(148, 17.5, 46, 22, 2, 2, 'FD');

  doc.setTextColor(5, 150, 105);
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('STATUS: PAID', 171, 24.5, { align: 'center' });

  doc.setTextColor(71, 85, 105);
  doc.setFontSize(7.5);
  doc.text('RECEIPT NUMBER', 171, 30.5, { align: 'center' });
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9.5);
  doc.text(sanitizePdfText(receiptData.receiptNumber), 171, 35.8, { align: 'center' });

  // Official Bursary Receipt Title Banner
  const titleY = Math.max(44, headerY + 3.5);
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.rect(leftX, titleY, contentWidth - 4, 12, 'FD');
  doc.setTextColor(15, 23, 42);
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('OFFICIAL BURSARY RECEIPT', pageWidth / 2, titleY + 5.3, { align: 'center' });
  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  doc.text('OFFICIAL SCHOOL FEES PAYMENT RECEIPT', pageWidth / 2, titleY + 9.8, { align: 'center' });

  // Prominent Amount Paid Banner
  const amountBannerY = titleY + 15;
  doc.setFillColor(236, 253, 245);
  doc.setDrawColor(167, 243, 208);
  doc.setLineWidth(0.4);
  doc.roundedRect(leftX, amountBannerY, contentWidth - 4, 15, 2, 2, 'FD');

  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(6, 95, 70);
  doc.text('TOTAL AMOUNT PAID THIS TRANSACTION', leftX + 4, amountBannerY + 5.5);
  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(4, 120, 87);
  doc.text(
    sanitizePdfText(`${receiptData.paymentDescription} | ${receiptData.academicSession} (${receiptData.term})`),
    leftX + 4,
    amountBannerY + 10.8
  );

  const boxRightInnerX = leftX + contentWidth - 9;
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(5, 150, 105);
  doc.text(formatPdfCurrency(receiptData.amountPaid, receiptData.currency), boxRightInnerX - 2, amountBannerY + 9.4, {
    align: 'right'
  });

  // Two-Column Student Information & Transaction Details
  const infoTopY = amountBannerY + 18.5;
  const colWidth = (contentWidth - 8) / 2;
  const rightX = leftX + colWidth + 4;
  const boxHeight = 43;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(leftX, infoTopY, colWidth, boxHeight, 1.5, 1.5, 'FD');
  doc.roundedRect(rightX, infoTopY, colWidth, boxHeight, 1.5, 1.5, 'FD');

  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  doc.text('STUDENT INFORMATION', leftX + 4, infoTopY + 5.5);
  doc.text('TRANSACTION DETAILS', rightX + 4, infoTopY + 5.5);

  doc.setDrawColor(226, 232, 240);
  doc.line(leftX + 4, infoTopY + 7.5, leftX + colWidth - 4, infoTopY + 7.5);
  doc.line(rightX + 4, infoTopY + 7.5, rightX + colWidth - 4, infoTopY + 7.5);

  const drawField = (x: number, y: number, label: string, value: string, maxW: number) => {
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(7.3);
    doc.setTextColor(100, 116, 139);
    doc.text(label, x, y);
    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    const valText = doc.splitTextToSize(sanitizePdfText(value), maxW)[0] || '-';
    doc.text(valText, x + 26, y);
  };

  const maxFieldValW = colWidth - 31;
  drawField(leftX + 4, infoTopY + 13, 'Full Name:', receiptData.studentName, maxFieldValW);
  drawField(leftX + 4, infoTopY + 19, 'Reg Number:', receiptData.regNumber, maxFieldValW);
  drawField(leftX + 4, infoTopY + 25, 'Class / Level:', receiptData.classLevel, maxFieldValW);
  drawField(leftX + 4, infoTopY + 31, 'Department:', receiptData.department || 'General Studies', maxFieldValW);
  drawField(leftX + 4, infoTopY + 37, 'Email:', receiptData.email || '-', maxFieldValW);

  const formattedPaidDate = new Date(receiptData.paymentDate).toLocaleString('en-GB', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });

  drawField(rightX + 4, infoTopY + 13, 'Reference ID:', receiptData.transactionReference, maxFieldValW);
  drawField(rightX + 4, infoTopY + 19, 'Session:', receiptData.academicSession, maxFieldValW);
  drawField(rightX + 4, infoTopY + 25, 'Term / Sem:', receiptData.term, maxFieldValW);
  drawField(rightX + 4, infoTopY + 31, 'Date Paid:', formattedPaidDate, maxFieldValW);
  drawField(rightX + 4, infoTopY + 37, 'Method:', receiptData.paymentMethod, maxFieldValW);

  // Payment Line Items Table
  let tableY = infoTopY + boxHeight + 6;
  const ensureSpace = (neededMm: number) => {
    if (tableY + neededMm > 274) {
      doc.addPage();
      drawPageChrome();
      tableY = 20;
    }
  };

  doc.setFillColor(15, 23, 42);
  doc.rect(leftX, tableY, contentWidth - 4, 8.5, 'F');
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text('FEE / SERVICE PAID FOR', leftX + 4, tableY + 5.6);
  doc.text('SESSION / TERM', leftX + 94, tableY + 5.6);
  doc.text('STATUS', leftX + 131, tableY + 5.6);
  doc.text('AMOUNT PAID', boxRightInnerX, tableY + 5.6, { align: 'right' });

  tableY += 8.5;
  const items =
    receiptData.items && receiptData.items.length > 0
      ? receiptData.items
      : [{ category: receiptData.paymentDescription || 'School Fees Payment', amount: receiptData.amountPaid }];

  items.forEach((item, idx) => {
    ensureSpace(9);
    const rowH = 8.2;
    doc.setFillColor(idx % 2 === 0 ? 255 : 248, idx % 2 === 0 ? 255 : 250, idx % 2 === 0 ? 255 : 252);
    doc.setDrawColor(226, 232, 240);
    doc.rect(leftX, tableY, contentWidth - 4, rowH, 'FD');

    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    const desc = doc.splitTextToSize(sanitizePdfText(item.category), 86)[0] || 'School Fees';
    doc.text(desc, leftX + 4, tableY + 5.4);
    doc.text(sanitizePdfText(`${receiptData.academicSession} (${receiptData.term})`), leftX + 94, tableY + 5.4);

    doc.setFont('Helvetica', 'bold');
    doc.setTextColor(5, 150, 105);
    doc.text('PAID', leftX + 131, tableY + 5.4);

    doc.setTextColor(15, 23, 42);
    doc.text(formatPdfCurrency(item.amount, receiptData.currency), boxRightInnerX, tableY + 5.4, {
      align: 'right'
    });
    tableY += rowH;
  });

  const assessed = receiptData.assessedFeeBreakdown || [];
  const showAssessedSchedule =
    assessed.length > 0 &&
    (assessed.length !== items.length ||
      assessed.some((a, i) => a.category !== items[i]?.category || Math.abs(a.amount - (items[i]?.amount || 0)) > 0.01));

  if (showAssessedSchedule) {
    tableY += 4;
    ensureSpace(14 + assessed.length * 6);
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.rect(leftX, tableY, contentWidth - 4, 6.5, 'FD');
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(51, 65, 85);
    doc.text('ASSESSED FEE SCHEDULE BREAKDOWN', leftX + 4, tableY + 4.4);
    doc.text('ASSESSED AMOUNT', boxRightInnerX, tableY + 4.4, { align: 'right' });
    tableY += 6.5;

    assessed.forEach((cat) => {
      ensureSpace(6.5);
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(226, 232, 240);
      doc.rect(leftX, tableY, contentWidth - 4, 6, 'FD');
      doc.setFont('Helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(71, 85, 105);
      doc.text(
        sanitizePdfText(`${cat.category}${cat.mandatory === false ? ' (Optional)' : ''}`),
        leftX + 4,
        tableY + 4.2
      );
      doc.text(formatPdfCurrency(cat.amount, receiptData.currency), boxRightInnerX, tableY + 4.2, {
        align: 'right'
      });
      tableY += 6;
    });
  }

  // Prominent Amount Paid & Summary Totals Box + Clear PAID Stamp Seal
  tableY += 6;
  ensureSpace(30);

  doc.setDrawColor(16, 185, 129);
  doc.setFillColor(236, 253, 245);
  doc.setLineWidth(0.8);
  doc.roundedRect(leftX + 2, tableY - 2, 46, 20, 2, 2, 'FD');
  doc.setDrawColor(5, 150, 105);
  doc.setLineWidth(0.25);
  doc.roundedRect(leftX + 3.5, tableY - 0.5, 43, 17, 1.5, 1.5, 'S');
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(5, 150, 105);
  doc.text('PAID', leftX + 25, tableY + 6.8, { align: 'center' });
  doc.setFontSize(6.5);
  doc.setTextColor(6, 95, 70);
  doc.text('OFFICIALLY VERIFIED', leftX + 25, tableY + 11.5, { align: 'center' });
  doc.text(sanitizePdfText(receiptData.receiptNumber), leftX + 25, tableY + 15, { align: 'center' });

  const summaryWidth = 102;
  const summaryX = leftX + contentWidth - 4 - summaryWidth;
  let sumY = tableY + 1;

  if (receiptData.totalFeeAmount !== null) {
    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Total Amount Payable:', summaryX, sumY);
    doc.text(formatPdfCurrency(receiptData.totalFeeAmount, receiptData.currency), boxRightInnerX, sumY, {
      align: 'right'
    });
    sumY += 5.5;
  }

  doc.setFillColor(236, 253, 245);
  doc.setDrawColor(16, 185, 129);
  doc.setLineWidth(0.4);
  doc.roundedRect(summaryX - 3, sumY - 4, summaryWidth + 3, 8.5, 1.5, 1.5, 'FD');
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(6, 95, 70);
  doc.text('AMOUNT PAID (THIS RECEIPT):', summaryX, sumY + 1.5);
  doc.text(formatPdfCurrency(receiptData.amountPaid, receiptData.currency), boxRightInnerX, sumY + 1.5, {
    align: 'right'
  });
  sumY += 8.5;

  if (
    receiptData.totalPaidToDate !== null &&
    Math.abs(receiptData.totalPaidToDate - receiptData.amountPaid) > 0.01
  ) {
    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(51, 65, 85);
    doc.text('Total Paid To Date:', summaryX, sumY);
    doc.text(formatPdfCurrency(receiptData.totalPaidToDate, receiptData.currency), boxRightInnerX, sumY, {
      align: 'right'
    });
    sumY += 5;
  }

  if (receiptData.outstandingBalance !== null) {
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(
      receiptData.outstandingBalance > 0 ? 190 : 5,
      receiptData.outstandingBalance > 0 ? 18 : 150,
      receiptData.outstandingBalance > 0 ? 60 : 105
    );
    doc.text('Outstanding Balance:', summaryX, sumY);
    doc.text(formatPdfCurrency(receiptData.outstandingBalance, receiptData.currency), boxRightInnerX, sumY, {
      align: 'right'
    });
    sumY += 5;
  }

  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text('Fee Account Status:', summaryX, sumY);
  doc.setTextColor(
    receiptData.overallFeeStatus === 'PAID' ? 5 : 180,
    receiptData.overallFeeStatus === 'PAID' ? 150 : 83,
    receiptData.overallFeeStatus === 'PAID' ? 105 : 9
  );
  doc.text(receiptData.overallFeeStatus, boxRightInnerX, sumY, { align: 'right' });

  tableY = Math.max(tableY + 24, sumY + 8);

  // Verification & QR Code Section
  ensureSpace(78);
  const verifyY = Math.max(tableY, 192);
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(leftX, verifyY, contentWidth - 4, 40, 2, 2, 'FD');

  const qrVerifyUrl =
    receiptData.verificationUrl ||
    buildReceiptVerificationUrl(PRODUCTION_CANONICAL_ORIGIN, receiptData.transactionReference, receiptData.verificationCode);

  // Crisp bright pure-white frame behind vector QR code for instant scanning
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.roundedRect(leftX + 3, verifyY + 3, 34, 34, 1.2, 1.2, 'FD');
  drawVectorQrCodeOnPdf(doc, qrVerifyUrl, leftX + 3.5, verifyY + 3.5, 33);

  const verTextX = leftX + 41;
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('PAYMENT VERIFICATION & AUTHENTICITY', verTextX, verifyY + 8.5);

  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(51, 65, 85);
  doc.text(`Verification Status: ${sanitizePdfText(receiptData.verificationStatus)}`, verTextX, verifyY + 14.3);
  doc.text(`Verification Code: ${sanitizePdfText(receiptData.verificationCode)}`, verTextX, verifyY + 19.6);
  if (receiptData.paystackTransactionId) {
    doc.text(`Gateway Transaction ID: ${sanitizePdfText(String(receiptData.paystackTransactionId))}`, verTextX, verifyY + 24.8);
  }
  doc.text(
    `Receipt Generated: ${new Date(receiptData.generatedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'medium' })}`,
    verTextX,
    verifyY + 30
  );
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(5, 150, 105);
  doc.text('Scan QR code with any camera to verify this receipt online.', verTextX, verifyY + 35.2);

  // Authorized Bursary Signature Section
  const sigY = verifyY + 46;
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.35);
  doc.line(leftX + 4, sigY + 12, leftX + 74, sigY + 12);
  doc.line(leftX + contentWidth - 78, sigY + 12, leftX + contentWidth - 8, sigY + 12);

  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(15, 23, 42);
  doc.text('ELECTRONICALLY VERIFIED', leftX + 39, sigY + 9.5, { align: 'center' });
  doc.text('BURSAR / ACCOUNTS OFFICE', leftX + contentWidth - 43, sigY + 9.5, { align: 'center' });

  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text(sanitizePdfText(receiptData.schoolName).toUpperCase().slice(0, 38), leftX + 39, sigY + 16, {
    align: 'center'
  });
  doc.text('Authorized Bursary Signature', leftX + contentWidth - 43, sigY + 16, { align: 'center' });

  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(100, 116, 139);
  doc.text('Official Institution Seal & Verification', leftX + 39, sigY + 19.8, { align: 'center' });
  doc.text('Bursary & Revenue Department', leftX + contentWidth - 43, sigY + 19.8, { align: 'center' });

  // Thank-you & Official School-Branded Footer
  const footerY = Math.max(sigY + 24, 265);
  doc.setDrawColor(226, 232, 240);
  doc.line(leftX, footerY, leftX + contentWidth - 4, footerY);

  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Thank you for your payment!', pageWidth / 2, footerY + 5.5, { align: 'center' });

  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139);
  const footerAttr = doc.splitTextToSize(
    `This is an official computer-generated bursary payment receipt issued by ${sanitizePdfText(receiptData.schoolName)}.`,
    contentWidth - 8
  );
  doc.text(footerAttr, pageWidth / 2, footerY + 10.5, { align: 'center' });
  doc.text(
    `Verify authenticity with Receipt No ${sanitizePdfText(receiptData.receiptNumber)} & Code ${sanitizePdfText(receiptData.verificationCode)}`,
    pageWidth / 2,
    footerY + 15.2,
    { align: 'center' }
  );

  return Buffer.from(doc.output('arraybuffer'));
}

function isValidPdfBuffer(buf?: Buffer | null): buf is Buffer {
  if (!buf || buf.length < 500) return false;
  return buf.subarray(0, 5).toString('ascii') === '%PDF-';
}

async function getOrArchiveReceiptPdfBuffer(
  dbDocs: Map<string, any>,
  receiptData: OfficialReceiptData,
  tx: any,
  txKey: string,
  uploadedBy = 'receipt-archiver'
): Promise<{
  buffer: Buffer;
  objectKey?: string;
  storageProvider: 'cloudflare-r2' | 'on-demand';
  storageError?: string;
}> {
  const fingerprint = computeReceiptFingerprint(receiptData);
  const r2Ready = isR2Configured();

  if (tx.r2ObjectKey && tx.receiptFingerprint === fingerprint && r2Ready) {
    try {
      const downloaded = await downloadFromR2(tx.r2ObjectKey);
      let buf = downloaded.buffer;
      if (!buf && downloaded.stream) {
        buf = await streamToBuffer(downloaded.stream);
      }
      if (isValidPdfBuffer(buf)) {
        return {
          buffer: buf,
          objectKey: tx.r2ObjectKey,
          storageProvider: 'cloudflare-r2'
        };
      }
    } catch (r2ReadErr) {
      console.warn('[RECEIPT ARCHIVE] Existing R2 PDF missing or unreadable, regenerating:', r2ReadErr);
    }
  }

  const pdfBytes = generateFeeReceiptPdfBytes(receiptData as any);
  const pdfBuffer = Buffer.from(pdfBytes);
  if (!isValidPdfBytes(pdfBytes) || !isValidPdfBuffer(pdfBuffer)) {
    throw new Error('Generated PDF receipt buffer failed validation.');
  }

  if (!r2Ready) {
    // R2 credentials are not set in this local Node environment; return valid PDF honestly marked on-demand.
    return {
      buffer: pdfBuffer,
      storageProvider: 'on-demand'
    };
  }

  const previousObjectKey = String(tx.r2ObjectKey || '').trim();
  const safeSchool = (receiptData.schoolId || 'general_tonygists').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeSession = String(receiptData.academicSession || 'session').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeTerm = String(receiptData.term || 'term').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeEmail = String(receiptData.email || 'general').replace(/[^a-zA-Z0-9@._-]/g, '_');
  const safeReceiptNo = String(receiptData.receiptNumber || receiptData.transactionReference).replace(/[^a-zA-Z0-9._-]/g, '_');
  const objectKey = `school-fees/${safeSchool}/${safeSession}/${safeTerm}/${safeEmail}/receipts/School-Fees-Receipt-${safeReceiptNo}.pdf`;

  const uploadRes = await uploadToR2({
    buffer: pdfBuffer,
    key: objectKey,
    contentType: 'application/pdf',
    fileName: `School-Fees-Receipt-${safeReceiptNo}.pdf`,
    uploadedBy,
    replaceObjectKey: previousObjectKey && previousObjectKey.startsWith('school-fees/') ? previousObjectKey : undefined
  });

  tx.r2ObjectKey = uploadRes.objectKey;
  tx.r2BucketName = uploadRes.bucketName;
  tx.receiptFingerprint = fingerprint;
  tx.receiptPdfUrl = `/api/school-fees/receipt/${encodeURIComponent(receiptData.transactionReference)}/pdf`;
  dbDocs.set(txKey, tx);
  saveServerDb(dbDocs);
  return {
    buffer: pdfBuffer,
    objectKey: uploadRes.objectKey,
    storageProvider: uploadRes.storageProvider
  };
}

async function upgradeExistingFeeReceiptsOnBoot() {
  try {
    const dbDocs = loadServerDb();
    const refs: string[] = [];
    for (const [k, v] of dbDocs.entries()) {
      if (k.startsWith('feeTransactions/') && isSuccessfulTx(v) && v.reference) {
        refs.push(String(v.reference));
      }
    }
    for (const ref of refs) {
      try {
        const built = await buildAuthoritativeReceiptData(dbDocs, ref, true);
        if (built.receipt && built.tx && built.txKey) {
          await getOrArchiveReceiptPdfBuffer(
            dbDocs,
            built.receipt,
            built.tx,
            built.txKey,
            'boot-receipt-upgrade'
          );
        }
      } catch (itemErr) {
        console.warn(`[RECEIPT UPGRADE] Could not refresh receipt ${ref}:`, itemErr);
      }
    }
    if (refs.length > 0) {
      console.log(`[RECEIPT UPGRADE] Verified & synchronized ${refs.length} official bursary receipt(s).`);
    }
  } catch (err) {
    console.warn('[RECEIPT UPGRADE] Boot receipt sync error:', err);
  }
}

/**
 * Register School Fees Express API routes into server.ts
 */
export function registerSchoolFeesRoutes(
  app: any,
  options?: { dbDocs?: Map<string, any>; saveDbToDisk?: () => void }
) {
  if (options?.dbDocs) {
    sharedDbDocs = options.dbDocs;
    sharedSaveDbFn = options.saveDbToDisk || null;
  }

  // Upgrade all existing historical paid receipts & R2 PDFs on startup so old & new match
  setTimeout(() => {
    upgradeExistingFeeReceiptsOnBoot();
  }, 500);
  let liveCheckCache: { at: number; secretHash: string; result: { reachable: boolean; verified: boolean; statusCode?: number; error?: string } } | null = null;

  async function getCachedPaystackVerification(secretKey: string) {
    const secretHash = crypto.createHash('sha256').update(secretKey).digest('hex').slice(0, 12);
    if (liveCheckCache && liveCheckCache.secretHash === secretHash && Date.now() - liveCheckCache.at < 5 * 60 * 1000) {
      return liveCheckCache.result;
    }
    const result = await verifyPaystackLiveConnection(secretKey);
    liveCheckCache = { at: Date.now(), secretHash, result };
    return result;
  }

  // 0. GET /api/school-fees/config (Public non-secret payment gateway configuration)
  app.get('/api/school-fees/config', (req: any, res: any) => {
    const keyInfo = inspectPaystackKeys(process.env.PAYSTACK_PUBLIC_KEY, process.env.PAYSTACK_SECRET_KEY);
    return res.json({
      success: true,
      paystackPublicKey: keyInfo.hasPublicKey ? String(process.env.PAYSTACK_PUBLIC_KEY || '').trim() : '',
      isPaystackConfigured: keyInfo.isPaystackConfigured,
      keyMode: keyInfo.keyMode,
      isLiveKeysPresent: keyInfo.isLiveKeysPresent
    });
  });

  // 0b. POST /api/school-fees/auth/pin-session (Issue HMAC-signed session token for verified PIN users)
  app.post('/api/school-fees/auth/pin-session', (req: any, res: any) => {
    try {
      const { pin, email } = req.body || {};
      const cleanPin = String(pin || '').trim().toUpperCase();
      const cleanEmail = String(email || '').trim().toLowerCase();

      if (!cleanPin || !cleanEmail) {
        return res.status(400).json({ success: false, error: 'PIN and email are required.' });
      }

      const dbDocs = loadServerDb();
      let pinValid = false;
      for (const [k, v] of dbDocs.entries()) {
        if (k.startsWith('accessPins/') && v && String(v.pin || '').trim().toUpperCase() === cleanPin) {
          const usedByList = Array.isArray(v.usedBy) ? v.usedBy : [];
          const usedByEmail = usedByList.some((u: any) => String(u.email || '').toLowerCase().trim() === cleanEmail);
          const assignedEmail = String(v.assignedEmail || '').toLowerCase().trim() === cleanEmail;
          if (usedByEmail || assignedEmail || v.status === 'active') {
            pinValid = true;
            break;
          }
        }
      }

      if (!pinValid) {
        return res.status(401).json({ success: false, error: 'Invalid PIN session verification.' });
      }

      let matchedUser: any = null;
      for (const [k, v] of dbDocs.entries()) {
        if (k.startsWith('users/') && v?.email && String(v.email).toLowerCase().trim() === cleanEmail) {
          matchedUser = v;
          break;
        }
      }

      const canonicalPinRole =
        cleanEmail === 'tonygists@gmail.com'
          ? 'admin'
          : cleanEmail === 'tonygists2@gmail.com'
          ? 'student'
          : cleanEmail === 'tonygiststv@gmail.com'
          ? 'staff'
          : (matchedUser?.role || 'student');

      const token = issuePinSessionToken({
        uid: matchedUser?.uid || `pin_user_${cleanPin}`,
        email: cleanEmail,
        role: canonicalPinRole
      });

      return res.json({ success: true, token });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1. GET /api/school-fees/structures (List fee structures / categories)
  app.get('/api/school-fees/structures', (req: any, res: any) => {
    const dbDocs = loadServerDb();
    const structures: any[] = [];
    for (const [k, v] of dbDocs.entries()) {
      if ((k.startsWith('feeStructures/') || k.startsWith('school_fees_structures/')) && v) {
        const categories = Array.isArray(v.categories)
          ? v.categories
          : Array.isArray(v.items)
          ? v.items
          : [];
        const totalAmount =
          typeof v.totalAmount === 'number' && v.totalAmount > 0
            ? v.totalAmount
            : categories.reduce((sum: number, c: any) => sum + (Number(c?.amount) || 0), 0);
        structures.push({
          ...v,
          categories,
          items: categories,
          totalAmount,
          active: v.active !== false
        });
      }
    }
    structures.sort((a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime());
    return res.json({ success: true, structures });
  });

  // 1b. GET /api/school-fees/schools (Admin list of registered schools for fee assignment)
  app.get('/api/school-fees/schools', async (req: any, res: any) => {
    try {
      const dbDocs = loadServerDb();
      const authCtx = await verifyRequestAuth(req, dbDocs);
      if (!authCtx) {
        return res.status(401).json({ success: false, error: 'Authentication required.' });
      }
      if (!canAccessAdminFees(authCtx)) {
        return res.status(403).json({ success: false, error: 'Administrator permission required.' });
      }
      const schools: Array<{ id: string; name: string }> = [];
      for (const [k, v] of dbDocs.entries()) {
        if (k.startsWith('schools/') && v?.name) {
          const sId = String(v.id || k.slice('schools/'.length));
          if (!authCtx.isSuperAdmin && authCtx.schoolId && sId !== authCtx.schoolId) continue;
          schools.push({
            id: sId,
            name: String(v.name)
          });
        }
      }
      return res.json({ success: true, schools });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  const listSchoolsAndStructuresForValidation = (dbDocs: Map<string, any>) => {
    const schools: Array<{ id: string; name?: string; code?: string }> = [];
    const existingStructures: any[] = [];
    for (const [k, v] of dbDocs.entries()) {
      if (k.startsWith('schools/') && v) {
        schools.push({ id: String(v.id || k.slice('schools/'.length)), name: v.name, code: v.code });
      }
      if ((k.startsWith('feeStructures/') || k.startsWith('school_fees_structures/')) && v) {
        existingStructures.push(v);
      }
    }
    return { schools, existingStructures };
  };

  // 2. POST /api/school-fees/structures (Admin create/update fee structure)
  app.post('/api/school-fees/structures', async (req: any, res: any) => {
    try {
      const dbDocs = loadServerDb();
      const authCtx = await verifyRequestAuth(req, dbDocs);
      if (!authCtx) {
        return res.status(401).json({ success: false, error: 'Authentication required. Please sign in as an administrator.' });
      }
      if (!canAccessAdminFees(authCtx)) {
        return res.status(403).json({ success: false, error: 'Administrator permission required to configure school fees.' });
      }

      const { schools, existingStructures } = listSchoolsAndStructuresForValidation(dbDocs);
      const validation = validateAndNormalizeFeeStructure({
        body: req.body,
        schools,
        existingStructures,
        actorEmail: authCtx.email,
        actorSchoolId: authCtx.schoolId,
        isSuperAdmin: authCtx.isSuperAdmin
      });
      if (!validation.ok) {
        const failure = validation as { ok: false; status: number; error: string };
        return res.status(failure.status).json({ success: false, error: failure.error });
      }

      dbDocs.set(`feeStructures/${validation.structure.id}`, validation.structure);
      saveServerDb(dbDocs);

      return res.status(validation.isUpdate ? 200 : 201).json({
        success: true,
        structure: validation.structure,
        message: validation.isUpdate ? 'Fee structure updated successfully.' : 'Fee structure saved successfully.'
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Unable to save fee structure.' });
    }
  });

  // 2b. PUT/PATCH /api/school-fees/structures/:id (Edit or activate/deactivate existing structure)
  const updateFeeStructureHandler = async (req: any, res: any) => {
    try {
      const dbDocs = loadServerDb();
      const authCtx = await verifyRequestAuth(req, dbDocs);
      if (!authCtx) {
        return res.status(401).json({ success: false, error: 'Authentication required.' });
      }
      if (!canAccessAdminFees(authCtx)) {
        return res.status(403).json({ success: false, error: 'Administrator permission required.' });
      }

      const id = decodeURIComponent(req.params.id || '').trim();
      const existingKey = dbDocs.has(`feeStructures/${id}`)
        ? `feeStructures/${id}`
        : dbDocs.has(`school_fees_structures/${id}`)
        ? `school_fees_structures/${id}`
        : '';
      if (!existingKey) {
        return res.status(404).json({ success: false, error: 'Fee structure not found.' });
      }
      const existing = dbDocs.get(existingKey);
      if (!authCtx.isSuperAdmin && authCtx.schoolId && existing.schoolId && existing.schoolId !== authCtx.schoolId) {
        return res.status(403).json({ success: false, error: 'Forbidden: You may only manage fee structures for your assigned school.' });
      }

      // Allow quick active/inactive toggle with PATCH
      if (req.method === 'PATCH' && req.body && typeof req.body.active === 'boolean' && !req.body.categories && !req.body.items) {
        const toggled = {
          ...existing,
          active: req.body.active,
          updatedAt: new Date().toISOString(),
          updatedBy: authCtx.email
        };
        dbDocs.set(existingKey, toggled);
        saveServerDb(dbDocs);
        return res.json({ success: true, structure: toggled });
      }

      const { schools, existingStructures } = listSchoolsAndStructuresForValidation(dbDocs);
      const validation = validateAndNormalizeFeeStructure({
        body: { ...existing, ...(req.body || {}) },
        schools,
        existingStructures,
        existingId: id,
        actorEmail: authCtx.email,
        actorSchoolId: authCtx.schoolId,
        isSuperAdmin: authCtx.isSuperAdmin
      });
      if (!validation.ok) {
        const failure = validation as { ok: false; status: number; error: string };
        return res.status(failure.status).json({ success: false, error: failure.error });
      }

      dbDocs.set(existingKey, validation.structure);
      saveServerDb(dbDocs);
      return res.json({ success: true, structure: validation.structure, message: 'Fee structure updated successfully.' });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Unable to update fee structure.' });
    }
  };
  app.put('/api/school-fees/structures/:id', updateFeeStructureHandler);
  app.patch('/api/school-fees/structures/:id', updateFeeStructureHandler);

  // 2c. DELETE /api/school-fees/structures/:id (Deactivate by default, or hard delete with ?hard=true)
  app.delete('/api/school-fees/structures/:id', async (req: any, res: any) => {
    try {
      const dbDocs = loadServerDb();
      const authCtx = await verifyRequestAuth(req, dbDocs);
      if (!authCtx) {
        return res.status(401).json({ success: false, error: 'Authentication required.' });
      }
      if (!canAccessAdminFees(authCtx)) {
        return res.status(403).json({ success: false, error: 'Administrator permission required.' });
      }
      const id = decodeURIComponent(req.params.id || '').trim();
      const existingKey = dbDocs.has(`feeStructures/${id}`)
        ? `feeStructures/${id}`
        : dbDocs.has(`school_fees_structures/${id}`)
        ? `school_fees_structures/${id}`
        : '';
      if (!existingKey) {
        return res.status(404).json({ success: false, error: 'Fee structure not found.' });
      }
      const existing = dbDocs.get(existingKey);
      if (!authCtx.isSuperAdmin && authCtx.schoolId && existing.schoolId && existing.schoolId !== authCtx.schoolId) {
        return res.status(403).json({ success: false, error: 'Forbidden: You may only manage fee structures for your assigned school.' });
      }

      if (req.query.hard === 'true') {
        dbDocs.delete(existingKey);
        saveServerDb(dbDocs);
        return res.json({ success: true, deleted: true });
      }
      const updated = { ...existing, active: false, updatedAt: new Date().toISOString(), updatedBy: authCtx.email };
      dbDocs.set(existingKey, updated);
      saveServerDb(dbDocs);
      return res.json({ success: true, structure: updated, deactivated: true });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Unable to deactivate fee structure.' });
    }
  });

  // 3. GET /api/school-fees/student/:email (Get student fees assignment, payments, and balance)
  app.get('/api/school-fees/student/:email', async (req: any, res: any) => {
    try {
      const email = decodeURIComponent(req.params.email).toLowerCase().trim();
      const dbDocs = loadServerDb();

      const authCtx = await verifyRequestAuth(req, dbDocs);
      if (!authCtx) {
        return res.status(401).json({ success: false, error: 'Authentication required to access student fee records.' });
      }
      if (!canAccessAdminFees(authCtx) && authCtx.email !== email) {
        return res.status(403).json({ success: false, error: 'Forbidden: You may only view your own fee records.' });
      }

      const { studentDoc, userDoc, schoolId, structureSchoolId, schoolName, isRegisteredSchool } =
        resolveMergedStudentAndSchool(dbDocs, email);
      const studentProfile = studentDoc || userDoc;

      if (!studentProfile) {
        return res.status(404).json({ success: false, error: 'Student profile not found.' });
      }

      const classLevel = studentDoc?.level || userDoc?.level || studentDoc?.classLevel || userDoc?.classLevel || 'JSS1';
      const academicSession = '2025/2026';
      const term = 'First Term';

      let feeStructure = findConfiguredFeeStructure(
        dbDocs,
        structureSchoolId || schoolId,
        classLevel,
        academicSession,
        term
      );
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

      const totalFeeAmount = (feeStructure.categories || []).reduce((sum: number, c: any) => sum + Number(c.amount || 0), 0);

      // Fetch student transactions with normalized canonical receipt metadata
      const transactions: any[] = [];
      for (const [k, v] of dbDocs.entries()) {
        if (k.startsWith('feeTransactions/') && v.studentEmail && v.studentEmail.toLowerCase().trim() === email) {
          const identity = resolveMergedStudentAndSchool(dbDocs, email, v);
          transactions.push({
            ...v,
            schoolName: identity.schoolName,
            receiptPdfUrl: v.reference
              ? `/api/school-fees/receipt/${encodeURIComponent(String(v.reference))}/pdf`
              : v.receiptPdfUrl
          });
        }
      }

      const successfulPayments = transactions.filter(t => isSuccessfulTx(t));
      const amountPaid = successfulPayments.reduce((sum, t) => sum + Number(t.amountPaid || t.amount || 0), 0);
      const outstandingBalance = totalFeeAmount > 0 ? Math.max(0, totalFeeAmount - amountPaid) : 0;

      let paymentStatus = 'Pending';
      if (totalFeeAmount > 0 && amountPaid >= totalFeeAmount) {
        paymentStatus = 'Paid';
      } else if (amountPaid > 0) {
        paymentStatus = totalFeeAmount === 0 ? 'Paid' : 'Partially Paid';
      }

      return res.json({
        success: true,
        student: {
          name: studentDoc?.fullName || userDoc?.name || studentProfile.name,
          email: studentProfile.email,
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
        transactions: transactions.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 3a. GET /api/school-fees/verify-receipt (Public QR Code Verification Endpoint — requires ref + code)
  app.get('/api/school-fees/verify-receipt', async (req: any, res: any) => {
    try {
      const reference = String(req.query.ref || req.query.reference || '').trim();
      const code = String(req.query.code || req.query.verificationCode || '').trim().toUpperCase();
      if (!reference || !code) {
        return res.status(400).json({
          success: false,
          verified: false,
          error: 'Both receipt reference and verification code are required.'
        });
      }

      const dbDocs = loadServerDb();
      const built = await buildAuthoritativeReceiptData(dbDocs, reference, false);
      if (built.error || !built.receipt) {
        return res.status(404).json({
          success: false,
          verified: false,
          error: 'No confirmed paid receipt matches this reference.'
        });
      }

      const expectedCode = String(built.receipt.verificationCode || '').trim().toUpperCase();
      if (!expectedCode || code !== expectedCode) {
        return res.status(403).json({
          success: false,
          verified: false,
          error: 'Verification code does not match this payment receipt.'
        });
      }

      return res.json({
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
    } catch (err: any) {
      console.error('[VERIFY RECEIPT ERROR]', err);
      return res.status(500).json({ success: false, verified: false, error: 'Unable to verify receipt right now.' });
    }
  });

  // 3b. GET /api/school-fees/receipt/:reference (Authoritative Receipt JSON Endpoint)
  app.get('/api/school-fees/receipt/:reference', async (req: any, res: any) => {
    try {
      const reference = decodeURIComponent(req.params.reference || '').trim();
      if (!reference) {
        return res.status(400).json({ success: false, error: 'Payment reference is required.' });
      }

      const dbDocs = loadServerDb();
      const authCtx = await verifyRequestAuth(req, dbDocs);
      if (!authCtx) {
        return res.status(401).json({ success: false, error: 'Authentication required to view receipt.' });
      }

      const found = findTransactionByRefOrId(dbDocs, reference);
      if (!found) {
        return res.status(404).json({ success: false, error: 'Payment receipt not found.' });
      }

      if (!canAccessReceipt(authCtx, found.tx, dbDocs)) {
        return res.status(403).json({ success: false, error: 'Forbidden: You do not have permission to access this receipt.' });
      }

      const built = await buildAuthoritativeReceiptData(dbDocs, reference, true);
      if (built.error || !built.receipt) {
        return res.status(built.status || 400).json({ success: false, error: built.error || 'Unable to generate receipt.' });
      }

      return res.json({
        success: true,
        receipt: built.receipt,
        transaction: built.tx
      });
    } catch (err: any) {
      console.error('[RECEIPT JSON ERROR]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 3c. GET /api/school-fees/receipt/:reference/pdf (Authoritative Binary PDF Receipt Endpoint)
  app.get('/api/school-fees/receipt/:reference/pdf', async (req: any, res: any) => {
    try {
      const reference = decodeURIComponent(req.params.reference || '').trim();
      if (!reference) {
        return res.status(400).json({ success: false, error: 'Payment reference is required.' });
      }

      const dbDocs = loadServerDb();
      const authCtx = await verifyRequestAuth(req, dbDocs);
      if (!authCtx) {
        return res.status(401).json({ success: false, error: 'Authentication required to download receipt PDF.' });
      }

      const found = findTransactionByRefOrId(dbDocs, reference);
      if (!found) {
        return res.status(404).json({ success: false, error: 'Payment transaction not found.' });
      }

      if (!canAccessReceipt(authCtx, found.tx, dbDocs)) {
        return res.status(403).json({ success: false, error: 'Forbidden: You do not have permission to download this receipt.' });
      }

      const built = await buildAuthoritativeReceiptData(dbDocs, reference, true);
      if (built.error || !built.receipt || !built.tx || !built.txKey) {
        return res.status(built.status || 400).json({ success: false, error: built.error || 'Unable to generate receipt PDF.' });
      }

      const archived = await getOrArchiveReceiptPdfBuffer(
        dbDocs,
        built.receipt,
        built.tx,
        built.txKey,
        authCtx.email || 'receipt-pdf-endpoint'
      );
      const safeReceiptNo = String(built.receipt.receiptNumber || built.receipt.transactionReference).replace(/[^a-zA-Z0-9._-]/g, '_');
      const isDownload = req.query.download === 'true' || req.query.download === '1';

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `${isDownload ? 'attachment' : 'inline'}; filename="School-Fees-Receipt-${safeReceiptNo}.pdf"`
      );
      res.setHeader('Content-Length', archived.buffer.length);
      res.setHeader('X-Receipt-Storage', archived.storageProvider);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      return res.send(archived.buffer);
    } catch (err: any) {
      console.error('[RECEIPT PDF ERROR]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // Helper: Resolve canonical domain dynamically (respecting YOUR_APP_DOMAIN without stale preview placeholder)
  function getAppDomain(req?: any): string {
    return resolveDynamicAppDomain({
      envDomain: process.env.YOUR_APP_DOMAIN || process.env.APP_URL,
      forwardedProto: req?.headers?.['x-forwarded-proto'] || (req?.secure ? 'https' : 'http'),
      forwardedHost: req?.headers?.['x-forwarded-host'] || req?.get?.('host')
    });
  }

  // 4. POST /api/school-fees/initialize-paystack (Initialize Paystack payment)
  app.post('/api/school-fees/initialize-paystack', async (req: any, res: any) => {
    try {
      const dbDocs = loadServerDb();
      const authCtx = await verifyRequestAuth(req, dbDocs);
      if (!authCtx) {
        return res.status(401).json({ success: false, error: 'Authentication required to initiate payment.' });
      }

      const {
        email,
        amount,
        studentName,
        studentId,
        schoolId,
        classLevel,
        academicSession,
        term,
        paymentType,
        paymentPurpose,
        items
      } = req.body;

      const cleanEmail = (email || '').toLowerCase().trim();
      if (!cleanEmail || !amount || Number(amount) <= 0) {
        return res.status(400).json({ success: false, error: 'Valid email and positive amount are required.' });
      }

      if (!canAccessAdminFees(authCtx) && authCtx.email !== cleanEmail) {
        return res.status(403).json({ success: false, error: 'Forbidden: Cannot initiate fee payment for another student.' });
      }

      const resolvedIdentity = resolveMergedStudentAndSchool(dbDocs, cleanEmail, { schoolId });
      const resolvedSchoolId = resolvedIdentity.isRegisteredSchool ? resolvedIdentity.schoolId : '';

      const appDomain = getAppDomain(req);
      const appIdentifier = 'tonygists-smart-test-hub';
      const schoolIdentifier = resolvedSchoolId || 'tonygists_hub_main';
      const studentIdentifier =
        resolvedIdentity.studentDoc?.studentId ||
        resolvedIdentity.userDoc?.regNumber ||
        studentId ||
        authCtx.studentId ||
        cleanEmail;
      const resolvedClassLevel =
        classLevel ||
        resolvedIdentity.studentDoc?.level ||
        resolvedIdentity.userDoc?.level ||
        'All Classes';
      const purpose = paymentPurpose || 'School Fees Payment';
      const expectedAmount = Number(amount);

      const sanitizedItems = Array.isArray(items) && items.length > 0
        ? items
            .filter((it: any) => it && (it.name || it.category) && Number(it.amount || 0) > 0)
            .map((it: any) => ({
              category: String(it.name || it.category).trim(),
              amount: Number(it.amount || 0)
            }))
        : undefined;

      const uniqueSuffix = crypto.randomBytes(3).toString('hex').toUpperCase();
      const reference = `TSTH-FEE-${Date.now()}-${uniqueSuffix}`;
      const amountKobo = Math.round(expectedAmount * 100);

      const callbackUrl = `${appDomain}/api/paystack/callback?reference=${encodeURIComponent(reference)}`;

      const txId = 'tx_' + Date.now();
      const transactionRecord: Record<string, any> = {
        id: txId,
        reference,
        applicationIdentifier: appIdentifier,
        appId: appIdentifier,
        schoolId: resolvedSchoolId || undefined,
        schoolIdentifier,
        schoolName: resolvedIdentity.schoolName,
        studentIdentifier,
        studentEmail: cleanEmail,
        studentName: resolvedIdentity.studentDoc?.fullName || resolvedIdentity.userDoc?.name || studentName || 'Student',
        classLevel: resolvedClassLevel,
        academicSession: academicSession || '2025/2026',
        term: term || 'First Term',
        paymentPurpose: purpose,
        expectedAmount,
        amountPaid: expectedAmount,
        currency: 'NGN',
        status: 'pending',
        paymentMethod: 'paystack',
        paymentType: paymentType || 'full',
        items: sanitizedItems,
        callbackUrl,
        createdAt: new Date().toISOString()
      };

      dbDocs.set(`feeTransactions/${reference}`, transactionRecord);
      saveServerDb(dbDocs);

      const keyInfo = inspectPaystackKeys(process.env.PAYSTACK_PUBLIC_KEY, process.env.PAYSTACK_SECRET_KEY);
      const paystackSecretKey = String(process.env.PAYSTACK_SECRET_KEY || '').trim();

      if (!keyInfo.isPaystackConfigured || !paystackSecretKey) {
        dbDocs.delete(`feeTransactions/${reference}`);
        saveServerDb(dbDocs);
        return res.status(503).json({
          success: false,
          code: 'PAYSTACK_NOT_CONFIGURED',
          keyMode: keyInfo.keyMode,
          error: keyInfo.diagnosticMessage
        });
      }

      const paystackRes = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${paystackSecretKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          email: cleanEmail,
          amount: amountKobo,
          reference,
          callback_url: callbackUrl,
          metadata: {
            application_identifier: appIdentifier,
            app_id: appIdentifier,
            app_name: 'Tonygists Smart Test Hub',
            school_identifier: schoolIdentifier,
            student_identifier: studentIdentifier,
            student_email: cleanEmail,
            student_name: transactionRecord.studentName,
            payment_purpose: purpose,
            expected_amount: expectedAmount,
            academic_session: transactionRecord.academicSession,
            term: transactionRecord.term,
            class_level: transactionRecord.classLevel,
            callback_url: callbackUrl,
            custom_fields: [
              { display_name: 'Application', variable_name: 'application_identifier', value: appIdentifier },
              { display_name: 'School ID', variable_name: 'school_identifier', value: schoolIdentifier },
              { display_name: 'Student ID', variable_name: 'student_identifier', value: studentIdentifier },
              { display_name: 'Payment Purpose', variable_name: 'payment_purpose', value: purpose },
              { display_name: 'Expected Amount', variable_name: 'expected_amount', value: `NGN ${expectedAmount.toLocaleString()}` }
            ]
          }
        })
      });

      const paystackData = await paystackRes.json().catch(() => ({}));
      if (paystackRes.ok && paystackData?.status && paystackData?.data?.authorization_url) {
        return res.json({
          success: true,
          authorizationUrl: paystackData.data.authorization_url,
          reference,
          accessCode: paystackData.data.access_code,
          callbackUrl,
          mode: keyInfo.keyMode
        });
      }
      console.warn('[PAYSTACK INITIALIZE WARNING]', paystackData?.message);
      return res.status(400).json({
        success: false,
        error: paystackData?.message || 'Unable to initialize Paystack transaction.'
      });
    } catch (err: any) {
      console.error('[PAYSTACK INITIALIZE ERROR]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // Helper to verify payment with Paystack API server-side & archive certified R2 PDF receipt
  async function handlePaymentVerificationAndReceipt(reference: string) {
    const dbDocs = loadServerDb();
    let tx = dbDocs.get(`feeTransactions/${reference}`);

    if (!tx) {
      tx = {
        id: 'tx_' + Date.now(),
        reference,
        applicationIdentifier: 'tonygists-smart-test-hub',
        appId: 'tonygists-smart-test-hub',
        schoolIdentifier: 'tonygists_hub_main',
        studentIdentifier: '',
        studentEmail: '',
        studentName: 'Student Candidate',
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

    const paystackSecretKey = String(process.env.PAYSTACK_SECRET_KEY || '').trim();
    let paystackVerified = false;

    if (tx.status === 'successful' && tx.paystackVerified === true && tx.receiptNumber) {
      return { success: true, tx, duplicate: true };
    }

    if (!paystackSecretKey) {
      return {
        success: false,
        tx,
        message: 'PAYSTACK_SECRET_KEY is not configured. Payment cannot be verified.'
      };
    }

    try {
      const verifyRes = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${paystackSecretKey}`,
          'Content-Type': 'application/json'
        }
      });
      const verifyData = await verifyRes.json().catch(() => ({}));
      if (verifyRes.ok && verifyData && verifyData.status && verifyData.data) {
        const vData = verifyData.data;
        if (vData.status === 'success') {
          const verifiedKobo = Number(vData.amount || 0);
          const expectedKobo = Math.round(Number(tx.expectedAmount || tx.amountPaid || 0) * 100);

          if (expectedKobo > 0 && verifiedKobo < expectedKobo) {
            console.warn(`[PAYSTACK VERIFICATION WARNING] Received ${verifiedKobo} kobo < expected ${expectedKobo} kobo`);
            return { success: false, tx, message: 'Transaction underpaid according to Paystack records.' };
          }

          paystackVerified = true;
          tx.amountPaid = verifiedKobo / 100;
          if (vData.customer?.email) {
            tx.studentEmail = vData.customer.email.toLowerCase().trim();
          }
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
        } else {
          console.warn(`[PAYSTACK VERIFICATION STATUS] Paystack reported status: ${vData.status}`);
          return { success: false, tx, message: `Paystack reported payment status: ${vData.status}.` };
        }
      } else {
        console.warn('[PAYSTACK VERIFICATION FAILED]', verifyData?.message);
        return { success: false, tx, message: verifyData?.message || 'Unable to verify payment with Paystack.' };
      }
    } catch (err: any) {
      console.error('[PAYSTACK API VERIFY EXCEPTION]', err);
      return { success: false, tx, message: err?.message || 'Paystack verification request failed.' };
    }

    if (paystackVerified || tx.status === 'successful' || tx.status === 'paid') {
      tx.status = 'successful';
      tx.paystackVerified = true;
      tx.verifiedAt = tx.verifiedAt || new Date().toISOString();
      if (!tx.receiptNumber) {
        tx.receiptNumber = 'RCP-' + Math.floor(100000 + Math.random() * 900000);
      }

      dbDocs.set(`feeTransactions/${reference}`, tx);
      saveServerDb(dbDocs);

      // Build authoritative receipt and archive PDF to R2 (or local storage fallback)
      try {
        const built = await buildAuthoritativeReceiptData(dbDocs, reference, true);
        if (built.receipt && built.tx && built.txKey) {
          await getOrArchiveReceiptPdfBuffer(
            dbDocs,
            built.receipt,
            built.tx,
            built.txKey,
            'paystack-verification'
          );
          tx = built.tx;
        }
      } catch (pdfErr) {
        console.error('[PDF RECEIPT GENERATION ERROR]', pdfErr);
      }

      dbDocs.set(`feeTransactions/${reference}`, tx);
      saveServerDb(dbDocs);
      return { success: true, tx };
    }

    return { success: false, tx, message: 'Transaction could not be verified by Paystack' };
  }

  function escapeHtml(raw: string): string {
    return String(raw || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderPaymentSuccessHtml(tx: any) {
    const portalReceiptUrl = `/student/fees?payment_success=true&reference=${encodeURIComponent(tx.reference || '')}`;
    return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Payment Successful - Tony Gists Smart Test Hub</title>
    <style>
      body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 20px; box-sizing: border-box; }
      .card { max-width: 460px; width: 100%; background: #1e293b; border: 1px solid #334155; border-radius: 24px; padding: 36px 28px; text-align: center; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.5); }
      .icon-badge { width: 68px; height: 68px; border-radius: 50%; background: rgba(16, 185, 129, 0.15); border: 2px solid #10b981; display: inline-flex; align-items: center; justify-content: center; font-size: 32px; margin-bottom: 20px; }
      h2 { color: #34d399; margin: 0 0 6px 0; font-size: 22px; font-weight: 800; letter-spacing: -0.5px; }
      .subtext { color: #94a3b8; font-size: 13px; margin: 0 0 24px 0; }
      .receipt-box { background: #0f172a; border: 1px solid #334155; border-radius: 16px; padding: 18px; text-align: left; font-size: 13px; margin-bottom: 24px; }
      .receipt-row { display: flex; justify-content: space-between; margin-bottom: 10px; gap: 8px; }
      .receipt-row:last-child { margin-bottom: 0; }
      .label { color: #64748b; font-size: 11px; text-transform: uppercase; font-weight: 700; letter-spacing: 0.5px; }
      .val { color: #f1f5f9; font-weight: 700; font-family: ui-monospace, monospace; text-align: right; word-break: break-all; }
      .val-amount { color: #10b981; font-size: 16px; }
      .btn-download { display: block; width: 100%; background: linear-gradient(135deg, #4f46e5, #4338ca); color: #fff; text-decoration: none; padding: 13px 0; border-radius: 12px; font-weight: 700; font-size: 13px; margin-bottom: 12px; transition: opacity 0.2s; box-sizing: border-box; }
      .btn-return { display: block; width: 100%; background: #334155; color: #e2e8f0; text-decoration: none; padding: 12px 0; border-radius: 12px; font-weight: 600; font-size: 13px; transition: background 0.2s; box-sizing: border-box; }
      .btn-download:hover, .btn-return:hover { opacity: 0.9; }
      .stamp { font-size: 10px; color: #475569; margin-top: 18px; font-weight: 500; }
    </style>
  </head>
  <body>
    <div class="card">
      <div class="icon-badge">✓</div>
      <h2>Payment Successful!</h2>
      <p class="subtext">Your school fees payment was authoritatively verified with Paystack.</p>
      <div class="receipt-box">
        <div class="receipt-row">
          <span class="label">Reference</span>
          <span class="val">${escapeHtml(tx.reference)}</span>
        </div>
        <div class="receipt-row">
          <span class="label">Receipt No</span>
          <span class="val" style="color:#818cf8;">${escapeHtml(tx.receiptNumber || 'N/A')}</span>
        </div>
        <div class="receipt-row">
          <span class="label">Amount Paid</span>
          <span class="val val-amount">₦${Number(tx.amountPaid || 0).toLocaleString()}</span>
        </div>
        <div class="receipt-row">
          <span class="label">Status</span>
          <span class="val" style="color:#34d399;">PAID &amp; VERIFIED</span>
        </div>
      </div>
      <a href="${portalReceiptUrl}" class="btn-download">View, Print &amp; Download Official Receipt</a>
      <a href="/student/fees" class="btn-return">Return to School Fees Portal</a>
      <div class="stamp">Tony Gists Smart Test Hub &bull; Bursary Revenue System</div>
    </div>
  </body>
</html>`;
  }

  // 5. GET/POST /api/paystack/callback & aliases
  const callbackHandler = async (req: any, res: any) => {
    try {
      const reference = (
        req.query.reference ||
        req.query.trxref ||
        req.query.trx_ref ||
        req.body?.reference ||
        req.body?.trxref ||
        ''
      ).toString().trim();

      if (!reference) {
        return res.status(400).send('Missing transaction reference or trxref.');
      }

      const result = await handlePaymentVerificationAndReceipt(reference);

      if (req.headers.accept?.includes('application/json') || req.query.format === 'json') {
        return res.json({
          success: result.success,
          verified: result.success,
          tx: result.tx,
          message: result.message
        });
      }

      if (result.success && result.tx) {
        return res.send(renderPaymentSuccessHtml(result.tx));
      } else {
        return res.send(`
          <!DOCTYPE html>
          <html lang="en">
            <head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width, initial-scale=1.0"/><title>Payment Verification - Tony Gists Smart Test Hub</title></head>
            <body style="font-family:sans-serif; text-align:center; padding-top:60px; background:#0f172a; color:#f8fafc;">
              <div style="max-width:450px; margin:auto; background:#1e293b; padding:40px; border-radius:24px; border:1px solid #334155;">
                <div style="font-size:48px; margin-bottom:15px;">⚠️</div>
                <h2 style="color:#f87171;">Payment Verification Pending</h2>
                <p style="color:#94a3b8; font-size:14px;">We received reference: <code>${escapeHtml(reference)}</code>. If you completed payment, please refresh or return to your portal.</p>
                <a href="/student/fees" style="display:inline-block; margin-top:20px; background:#4f46e5; color:#fff; text-decoration:none; padding:12px 24px; border-radius:12px; font-weight:bold;">Return to Portal</a>
              </div>
            </body>
          </html>
        `);
      }
    } catch (err: any) {
      console.error('[CALLBACK HANDLER ERROR]', err);
      return res.status(500).send('Callback verification error: ' + err.message);
    }
  };

  app.get('/api/paystack/callback', callbackHandler);
  app.post('/api/paystack/callback', callbackHandler);
  app.get('/api/school-fees/callback', callbackHandler);
  app.post('/api/school-fees/callback', callbackHandler);
  app.get('/api/school-fees/verify-callback', callbackHandler);
  app.post('/api/school-fees/verify-callback', callbackHandler);
  app.get('/api/paystack/verify', callbackHandler);
  app.post('/api/paystack/verify', callbackHandler);
  app.get('/api/payment/callback', callbackHandler);
  app.post('/api/payment/callback', callbackHandler);
  app.get('/api/school-fees/simulate-success', callbackHandler);

  // 6. Shared Webhook Architecture for Multi-Application Merchant Accounts
  const webhookHandler = async (req: any, res: any) => {
    try {
      const secret = String(process.env.PAYSTACK_SECRET_KEY || '').trim();
      const signature = String(req.headers['x-paystack-signature'] || '').trim();

      if (!secret) {
        return res.status(503).json({ status: false, message: 'PAYSTACK_SECRET_KEY is not configured.' });
      }
      if (!signature) {
        return res.status(401).json({ status: false, message: 'Missing Paystack webhook signature.' });
      }
      const payloadBuf = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
      const hash = crypto.createHmac('sha512', secret).update(payloadBuf).digest('hex');
      if (!timingSafeEqualHex(hash, signature)) {
        console.warn('[PAYSTACK SHARED WEBHOOK] Signature mismatch rejected');
        return res.status(401).json({ status: false, message: 'Invalid Paystack webhook signature.' });
      }

      const event = req.body;
      let handledByThisApp = false;

      if (event && event.event === 'charge.success') {
        const data = event.data;
        const reference = (data?.reference || '').toString().trim();
        const meta = data?.metadata || {};

        const belongsToThisApp =
          reference.startsWith('TSTH-') ||
          reference.startsWith('TGH-') ||
          reference.startsWith('TG-') ||
          meta.app_id === APP_IDENTIFIER ||
          meta.application_identifier === APP_IDENTIFIER ||
          (reference && loadServerDb().has(`feeTransactions/${reference}`));

        if (belongsToThisApp && reference) {
          handledByThisApp = true;
          console.log(`[PAYSTACK SHARED WEBHOOK] Matched Tonygists Smart Test Hub transaction: ${reference}`);
          await handlePaymentVerificationAndReceipt(reference);
        } else {
          console.log(`[PAYSTACK SHARED WEBHOOK] Event reference ${reference} is for another application`);
        }

        const forwardTargets = parseForwardWebhookUrls(
          process.env.PAYSTACK_SHARED_WEBHOOK_FORWARD_URLS || process.env.OTHER_APP_WEBHOOKS
        );

        if (forwardTargets.length > 0) {
          for (const targetUrl of forwardTargets) {
            fetch(targetUrl, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-paystack-signature': signature
              },
              body: req.rawBody || JSON.stringify(req.body)
            }).catch((fErr) => {
              console.error(`[PAYSTACK DISPATCH ERROR to ${targetUrl}]:`, fErr.message);
            });
          }
        }
      }

      return res.status(200).json({
        status: true,
        received: true,
        service: APP_IDENTIFIER,
        handledByThisApp
      });
    } catch (err: any) {
      console.error('[PAYSTACK WEBHOOK ERROR]', err);
      return res.status(500).json({ status: false, error: err.message });
    }
  };

  app.post('/api/paystack/webhook', webhookHandler);
  app.post('/api/school-fees/paystack-webhook', webhookHandler);
  app.post('/api/paystack/shared-webhook', webhookHandler);

  const webhookDiagnostics = async (req: any, res: any) => {
    const appDomain = getAppDomain(req);
    const forwardTargets = parseForwardWebhookUrls(
      process.env.PAYSTACK_SHARED_WEBHOOK_FORWARD_URLS || process.env.OTHER_APP_WEBHOOKS
    );
    const keyInfo = inspectPaystackKeys(process.env.PAYSTACK_PUBLIC_KEY, process.env.PAYSTACK_SECRET_KEY);
    const r2Cfg = getR2Config();
    const r2Ready = isR2Configured();

    let apiCheck: { reachable: boolean; verified: boolean; statusCode?: number; error?: string } = {
      reachable: false,
      verified: false,
      error: keyInfo.diagnosticMessage
    };
    if (keyInfo.isPaystackConfigured && process.env.PAYSTACK_SECRET_KEY) {
      apiCheck = await getCachedPaystackVerification(String(process.env.PAYSTACK_SECRET_KEY).trim());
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

    const diagnosticMessage = isLiveActive
      ? 'Live Paystack credentials verified against Paystack API.'
      : apiCheck.error || keyInfo.diagnosticMessage;

    return res.json({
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
        guarantee: 'Every transaction explicitly sends this application domain as callback_url, preventing dashboard collision across apps',
        serverSideVerification: 'All transactions verified server-side with Paystack before generating Cloudflare R2 receipts'
      },
      referencePrefixes: ['TSTH-FEE-*', 'TGH-FEE-*', 'TG-FEE-*'],
      keyMode: keyInfo.keyMode,
      publicKeyHint: keyInfo.publicKeyHint,
      isPaystackConfigured: keyInfo.isPaystackConfigured,
      isLiveKeysPresent: keyInfo.isLiveKeysPresent,
      isLiveVerified: isLiveActive,
      paystackStatusLabel,
      diagnosticMessage,
      isR2Configured: r2Ready,
      r2BucketName: r2Ready ? r2Cfg.bucketName : undefined,
      r2StatusLabel: r2Ready ? 'Cloudflare R2 Connected' : 'Not Configured in Local Dev',
      timestamp: new Date().toISOString()
    });
  };

  app.get('/api/paystack/webhook', webhookDiagnostics);
  app.get('/api/paystack/shared-webhook', webhookDiagnostics);
  app.get('/api/school-fees/paystack-webhook', webhookDiagnostics);

  // 7. GET /api/school-fees/admin/transactions (Admin RBAC protected)
  app.get('/api/school-fees/admin/transactions', async (req: any, res: any) => {
    const dbDocs = loadServerDb();
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    if (!canAccessAdminFees(authCtx)) {
      return res.status(403).json({ success: false, error: 'Administrator permission required.' });
    }

    const transactions: any[] = [];
    let totalCollected = 0;

    for (const [k, v] of dbDocs.entries()) {
      if (k.startsWith('feeTransactions/')) {
        const identity = resolveMergedStudentAndSchool(dbDocs, v.studentEmail, v);
        if (!authCtx.isSuperAdmin && authCtx.schoolId) {
          const txEffectiveSchool = identity.schoolId || identity.structureSchoolId;
          if (txEffectiveSchool && txEffectiveSchool !== authCtx.schoolId) continue;
        }
        const rawName = String(v.studentName || '').trim();
        const isGeneric =
          !rawName || rawName.toLowerCase() === 'student candidate' || rawName.toLowerCase() === 'candidate student';
        const resolvedName =
          (!isGeneric ? rawName : '') || identity.studentDoc?.fullName || identity.userDoc?.name || rawName || 'Student';
        const rawClass = String(v.classLevel || '').trim();
        const resolvedClass =
          (rawClass && rawClass.toLowerCase() !== 'all classes' ? rawClass : '') ||
          identity.studentDoc?.level ||
          identity.userDoc?.level ||
          rawClass ||
          'N/A';

        transactions.push({
          ...v,
          studentName: resolvedName,
          classLevel: resolvedClass,
          schoolName: identity.schoolName,
          receiptPdfUrl: v.reference
            ? `/api/school-fees/receipt/${encodeURIComponent(String(v.reference))}/pdf`
            : v.receiptPdfUrl
        });
        if (isSuccessfulTx(v)) {
          totalCollected += Number(v.amountPaid || v.amount || 0);
        }
      }
    }

    transactions.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

    return res.json({
      success: true,
      totalCollected,
      totalCount: transactions.length,
      transactions
    });
  });

  // 8. POST /api/school-fees/admin/reconcile
  app.post('/api/school-fees/admin/reconcile', async (req: any, res: any) => {
    const dbDocs = loadServerDb();
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    if (!canAccessAdminFees(authCtx)) {
      return res.status(403).json({ success: false, error: 'Administrator permission required.' });
    }

    let reconciledCount = 0;
    const errors: any[] = [];

    for (const [k, v] of dbDocs.entries()) {
      if (k.startsWith('feeTransactions/') && v.status === 'pending' && v.reference) {
        try {
          const result = await handlePaymentVerificationAndReceipt(v.reference);
          if (result.success) reconciledCount++;
          else errors.push({ reference: v.reference, message: result.message });
        } catch (err: any) {
          errors.push({ reference: v.reference, message: err.message });
        }
      }
    }

    return res.json({ success: true, reconciledCount, errors });
  });

  // 9. DELETE /api/school-fees/admin/transaction/:id
  app.delete('/api/school-fees/admin/transaction/:id', async (req: any, res: any) => {
    const dbDocs = loadServerDb();
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    if (!canAccessAdminFees(authCtx)) {
      return res.status(403).json({ success: false, error: 'Administrator permission required.' });
    }

    const id = decodeURIComponent(req.params.id);
    const found = findTransactionByRefOrId(dbDocs, id);
    if (found) {
      dbDocs.delete(found.key);
      saveServerDb(dbDocs);
      return res.json({ success: true });
    }
    return res.status(404).json({ success: false, error: 'Transaction not found' });
  });

  // 10. PUT /api/school-fees/admin/transaction/:id
  app.put('/api/school-fees/admin/transaction/:id', async (req: any, res: any) => {
    const dbDocs = loadServerDb();
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    if (!canAccessAdminFees(authCtx)) {
      return res.status(403).json({ success: false, error: 'Administrator permission required.' });
    }

    const id = decodeURIComponent(req.params.id);
    const data = req.body;
    const found = findTransactionByRefOrId(dbDocs, id);
    if (found) {
      dbDocs.set(found.key, { ...found.tx, ...data });
      saveServerDb(dbDocs);
      return res.json({ success: true });
    }
    return res.status(404).json({ success: false, error: 'Transaction not found' });
  });
}
