import { jsPDF } from 'jspdf';
// @ts-ignore - pure core QR matrix module with zero Node fs/pngjs dependencies
import QRCore from 'qrcode/lib/core/qrcode.js';

export const APP_IDENTIFIER = 'tonygists-smart-test-hub';
export const GENERAL_HUB_DISPLAY_NAME = 'TONYGISTS SMART TEST HUB';
export const RECEIPT_TEMPLATE_VERSION = 'bursary-v8';
export const PRODUCTION_CANONICAL_ORIGIN = 'https://sth.tonygists.name.ng';

export const GENERIC_SCHOOL_IDS = new Set([
  '',
  'default_school',
  'tonygists_hub_main',
  'org_default',
  'general',
  'all',
  'all_schools',
  'none',
  'null',
  'undefined'
]);

export interface FeeCategoryItem {
  name: string;
  amount: number;
  mandatory: boolean;
}

export interface NormalizedFeeStructure {
  id: string;
  schoolId: string;
  schoolName: string;
  classLevel: string;
  academicSession: string;
  term: string;
  categories: FeeCategoryItem[];
  items: FeeCategoryItem[];
  totalAmount: number;
  currency: string;
  allowInstallments: boolean;
  dueDate: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface SharedOfficialReceiptData {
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
  storageProvider?: 'cloudflare-r2' | 'on-demand';
}

export type PaystackKeyMode = 'live' | 'test' | 'mismatch' | 'incomplete' | 'invalid' | 'unconfigured';

export interface PaystackKeyInspection {
  keyMode: PaystackKeyMode;
  hasPublicKey: boolean;
  hasSecretKey: boolean;
  publicKeyHint: string;
  isPaystackConfigured: boolean;
  isLiveKeysPresent: boolean;
  diagnosticMessage: string;
}

export function isTonygistsSchoolName(name?: string): boolean {
  const clean = String(name || '').toLowerCase().trim();
  return clean.includes('tonygist') || clean.includes('tony gist');
}

export function isGenericHubName(name?: string): boolean {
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

export function isGenericSchoolId(rawId?: string): boolean {
  const clean = String(rawId || '').trim().toLowerCase();
  return GENERIC_SCHOOL_IDS.has(clean);
}

export function isTonygistsHubSchoolDoc(schoolDoc: any): boolean {
  if (!schoolDoc) return false;
  const hasCustomLogo = Boolean(
    String(schoolDoc.logo || '').trim() || String(schoolDoc.logoMetadata?.objectKey || '').trim()
  );
  return isGenericHubName(schoolDoc.name) && !hasCustomLogo;
}

export function isSuccessfulFeeTx(tx: any): boolean {
  if (!tx) return false;
  const st = String(tx.status || '').toLowerCase().trim();
  if (st === 'refunded' || st === 'failed' || st === 'cancelled' || st === 'abandoned') return false;
  return st === 'successful' || st === 'paid' || tx.paystackVerified === true;
}

export function inspectPaystackKeys(publicKeyRaw?: string, secretKeyRaw?: string): PaystackKeyInspection {
  const pk = String(publicKeyRaw || '').trim();
  const sk = String(secretKeyRaw || '').trim();
  const hasPublicKey = pk.length > 0;
  const hasSecretKey = sk.length > 0;

  const publicKeyHint = pk
    ? `${pk.slice(0, Math.min(8, pk.length))}…${pk.length > 4 ? pk.slice(-4) : ''}`
    : '';

  if (!hasPublicKey && !hasSecretKey) {
    return {
      keyMode: 'unconfigured',
      hasPublicKey: false,
      hasSecretKey: false,
      publicKeyHint: '',
      isPaystackConfigured: false,
      isLiveKeysPresent: false,
      diagnosticMessage: 'PAYSTACK_PUBLIC_KEY and PAYSTACK_SECRET_KEY are not set in this environment.'
    };
  }

  if (!hasPublicKey || !hasSecretKey) {
    const missing = !hasPublicKey ? 'PAYSTACK_PUBLIC_KEY' : 'PAYSTACK_SECRET_KEY';
    return {
      keyMode: 'incomplete',
      hasPublicKey,
      hasSecretKey,
      publicKeyHint,
      isPaystackConfigured: false,
      isLiveKeysPresent: false,
      diagnosticMessage: `Missing ${missing}. Both public and secret Paystack keys are required.`
    };
  }

  const pkLive = pk.startsWith('pk_live_');
  const pkTest = pk.startsWith('pk_test_');
  const skLive = sk.startsWith('sk_live_');
  const skTest = sk.startsWith('sk_test_');

  if (!pkLive && !pkTest) {
    return {
      keyMode: 'invalid',
      hasPublicKey,
      hasSecretKey,
      publicKeyHint,
      isPaystackConfigured: false,
      isLiveKeysPresent: false,
      diagnosticMessage: 'PAYSTACK_PUBLIC_KEY must start with pk_live_ or pk_test_.'
    };
  }

  if (!skLive && !skTest) {
    return {
      keyMode: 'invalid',
      hasPublicKey,
      hasSecretKey,
      publicKeyHint,
      isPaystackConfigured: false,
      isLiveKeysPresent: false,
      diagnosticMessage: 'PAYSTACK_SECRET_KEY must start with sk_live_ or sk_test_.'
    };
  }

  if ((pkLive && skTest) || (pkTest && skLive)) {
    return {
      keyMode: 'mismatch',
      hasPublicKey,
      hasSecretKey,
      publicKeyHint,
      isPaystackConfigured: false,
      isLiveKeysPresent: false,
      diagnosticMessage: `Key mode mismatch: public key is ${pkLive ? 'LIVE' : 'TEST'} while secret key is ${skLive ? 'LIVE' : 'TEST'}. Both keys must be from the same mode.`
    };
  }

  if (pkLive && skLive) {
    return {
      keyMode: 'live',
      hasPublicKey,
      hasSecretKey,
      publicKeyHint,
      isPaystackConfigured: true,
      isLiveKeysPresent: true,
      diagnosticMessage: 'Live Paystack keys detected. Verifying connection with Paystack API.'
    };
  }

  return {
    keyMode: 'test',
    hasPublicKey,
    hasSecretKey,
    publicKeyHint,
    isPaystackConfigured: true,
    isLiveKeysPresent: false,
    diagnosticMessage: 'Paystack TEST keys are configured (not live keys).'
  };
}

function isPreviewPlaceholderHost(urlStr: string): boolean {
  const lower = urlStr.toLowerCase();
  return lower.includes('ais-pre-') && lower.includes('.run.app');
}

export function resolveDynamicAppDomain(params: {
  envDomain?: string;
  requestOrigin?: string;
  forwardedProto?: string;
  forwardedHost?: string;
  fallbackOrigin?: string;
}): string {
  const envClean = String(params.envDomain || '').trim().replace(/\/+$/, '');
  const reqOriginClean = String(params.requestOrigin || '').trim().replace(/\/+$/, '');
  const fwdHost = String(params.forwardedHost || '').split(',')[0].trim();
  const fwdProto = String(params.forwardedProto || '').split(',')[0].trim() || 'https';
  const headerOrigin = fwdHost ? `${fwdProto}://${fwdHost}`.replace(/\/+$/, '') : '';
  const liveRequestOrigin = headerOrigin || reqOriginClean;

  if (envClean && /^https?:\/\//i.test(envClean) && !isPreviewPlaceholderHost(envClean)) {
    return envClean;
  }

  if (liveRequestOrigin && /^https?:\/\//i.test(liveRequestOrigin)) {
    const lowerHost = liveRequestOrigin.toLowerCase();
    if (!lowerHost.includes('127.0.0.1') && !lowerHost.includes('localhost')) {
      return liveRequestOrigin;
    }
    return liveRequestOrigin;
  }

  if (envClean && /^https?:\/\//i.test(envClean)) {
    return envClean;
  }

  return String(params.fallbackOrigin || PRODUCTION_CANONICAL_ORIGIN).trim().replace(/\/+$/, '');
}

export function parseForwardWebhookUrls(raw?: string): string[] {
  if (!raw) return [];
  return String(raw)
    .split(',')
    .map((u) => u.trim())
    .filter((u) => {
      if (!u) return false;
      try {
        const parsed = new URL(u);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
      } catch {
        return false;
      }
    });
}

export function validateAndNormalizeFeeStructure(params: {
  body: any;
  schools: Array<{ id: string; name?: string; code?: string }>;
  existingStructures: any[];
  existingId?: string;
  actorEmail?: string;
  actorSchoolId?: string;
  isSuperAdmin?: boolean;
}):
  | { ok: true; structure: NormalizedFeeStructure; isUpdate: boolean }
  | { ok: false; status: number; error: string } {
  const d = params.body && typeof params.body === 'object' ? params.body : {};
  const rawSchoolId = String(d.schoolId || '').trim();
  const effectiveSchoolInput = !params.isSuperAdmin && params.actorSchoolId
    ? params.actorSchoolId
    : rawSchoolId || 'default_school';

  let resolvedSchoolId = 'default_school';
  let resolvedSchoolName = GENERAL_HUB_DISPLAY_NAME;

  if (!isGenericSchoolId(effectiveSchoolInput)) {
    const foundSchool = params.schools.find(
      (s) =>
        s &&
        (String(s.id || '').trim() === effectiveSchoolInput ||
          String(s.code || '').trim() === effectiveSchoolInput)
    );
    if (!foundSchool) {
      return {
        ok: false,
        status: 400,
        error: `Selected school ("${effectiveSchoolInput}") was not found. Please select a valid registered school.`
      };
    }
    resolvedSchoolId = String(foundSchool.id || effectiveSchoolInput).trim();
    resolvedSchoolName = String(foundSchool.name || '').trim() || GENERAL_HUB_DISPLAY_NAME;
  }

  const classLevel = String(d.classLevel || '').trim();
  if (!classLevel) {
    return { ok: false, status: 400, error: 'Please select a valid class level.' };
  }

  const academicSession = String(d.academicSession || '2025/2026').trim();
  if (!academicSession || academicSession.length < 4) {
    return { ok: false, status: 400, error: 'Please enter a valid academic session (e.g., 2025/2026).' };
  }

  const term = String(d.term || 'First Term').trim();
  if (!term) {
    return { ok: false, status: 400, error: 'Please select a valid academic term.' };
  }

  const rawItems = Array.isArray(d.categories)
    ? d.categories
    : Array.isArray(d.items)
    ? d.items
    : [];

  if (rawItems.length === 0) {
    return { ok: false, status: 400, error: 'At least one fee category item is required.' };
  }

  const categories: FeeCategoryItem[] = [];
  for (let i = 0; i < rawItems.length; i++) {
    const item = rawItems[i];
    const name = String(item?.name || item?.category || '').trim();
    const amount = Number(item?.amount);
    if (!name) {
      return { ok: false, status: 400, error: `Fee item #${i + 1} is missing a category name.` };
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return { ok: false, status: 400, error: `Fee item "${name}" must have an amount greater than 0.` };
    }
    categories.push({
      name,
      amount: Math.round(amount * 100) / 100,
      mandatory: item?.mandatory !== false
    });
  }

  const totalAmount = Math.round(categories.reduce((sum, c) => sum + c.amount, 0) * 100) / 100;
  if (totalAmount <= 0) {
    return { ok: false, status: 400, error: 'Total assessed payable must be greater than 0.' };
  }

  const currency = String(d.currency || 'NGN').trim().toUpperCase() || 'NGN';
  const allowInstallments = d.allowInstallments !== false;
  const active = d.active !== false;
  const now = new Date().toISOString();

  let dueDate = String(d.dueDate || '').trim();
  if (dueDate) {
    const parsedDue = new Date(dueDate);
    if (Number.isNaN(parsedDue.getTime())) {
      return { ok: false, status: 400, error: 'Invalid payment due date.' };
    }
    dueDate = parsedDue.toISOString();
  } else {
    dueDate = new Date(Date.now() + 30 * 86400000).toISOString();
  }

  const requestedId = String(params.existingId || d.id || '').trim();
  const isUpdate = Boolean(requestedId);

  const duplicate = params.existingStructures.find((s) => {
    if (!s || s.active === false) return false;
    if (requestedId && String(s.id || '').trim() === requestedId) return false;
    const sSchool = isGenericSchoolId(s.schoolId) ? 'default_school' : String(s.schoolId || '').trim();
    const sClass = String(s.classLevel || '').trim().toLowerCase();
    const sSession = String(s.academicSession || '').trim().toLowerCase();
    const sTerm = String(s.term || '').trim().toLowerCase();
    return (
      sSchool === resolvedSchoolId &&
      sClass === classLevel.toLowerCase() &&
      sSession === academicSession.toLowerCase() &&
      sTerm === term.toLowerCase()
    );
  });

  if (duplicate && d.allowReplace !== true && d.replaceExisting !== true) {
    return {
      ok: false,
      status: 409,
      error: `An active fee structure already exists for ${resolvedSchoolName} — ${classLevel} (${academicSession}, ${term}). Edit the existing structure or enable overwrite.`
    };
  }

  const existingMatch = requestedId
    ? params.existingStructures.find((s) => s && String(s.id || '').trim() === requestedId)
    : duplicate && (d.allowReplace === true || d.replaceExisting === true)
    ? duplicate
    : null;

  const finalId = requestedId || (existingMatch ? String(existingMatch.id) : `fee_struct_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);

  const structure: NormalizedFeeStructure = {
    id: finalId,
    schoolId: resolvedSchoolId,
    schoolName: resolvedSchoolName,
    classLevel,
    academicSession,
    term,
    categories,
    items: categories,
    totalAmount,
    currency,
    allowInstallments,
    dueDate,
    active,
    createdAt: String(existingMatch?.createdAt || d.createdAt || now),
    updatedAt: now,
    updatedBy: params.actorEmail || undefined
  };

  return { ok: true, structure, isUpdate: Boolean(isUpdate || existingMatch) };
}

export function buildReceiptVerificationUrl(
  origin: string | undefined | null,
  reference: string | undefined | null,
  verificationCode: string | undefined | null
): string {
  const cleanRef = String(reference || '').trim();
  const cleanCode = String(verificationCode || '').trim();
  const rawOrigin = String(origin || '').trim().replace(/\/+$/, '');
  const isLocalOrPlaceholder =
    !rawOrigin ||
    rawOrigin.includes('localhost') ||
    rawOrigin.includes('127.0.0.1') ||
    rawOrigin.includes('ais-pre-');
  const baseOrigin = isLocalOrPlaceholder ? PRODUCTION_CANONICAL_ORIGIN : rawOrigin;
  const params = new URLSearchParams();
  if (cleanRef) params.set('verifyReceipt', cleanRef);
  if (cleanCode) params.set('code', cleanCode);
  return `${baseOrigin}/?${params.toString()}`;
}

export function maskEmailForPublicVerification(email: string | undefined | null): string {
  const clean = String(email || '').trim().toLowerCase();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return '';
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

export function buildQrSvgDataUrl(payload: string): string {
  try {
    const qr = QRCore.create(payload, { errorCorrectionLevel: 'M' });
    const size = qr.modules.size;
    // ISO/IEC 18004 standard requires a 4-module quiet zone for reliable camera scanning
    const quiet = 4;
    const dim = size + quiet * 2;
    const rects: string[] = [];
    for (let r = 0; r < size; r++) {
      let runStart = -1;
      for (let c = 0; c <= size; c++) {
        const isDark = c < size ? Boolean(qr.modules.get(r, c)) : false;
        if (isDark && runStart === -1) {
          runStart = c;
        } else if (!isDark && runStart !== -1) {
          rects.push(`<rect x="${runStart + quiet}" y="${r + quiet}" width="${c - runStart}" height="1"/>`);
          runStart = -1;
        }
      }
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="320" height="320" shape-rendering="crispEdges"><rect width="${dim}" height="${dim}" fill="#FFFFFF"/><g fill="#000000">${rects.join('')}</g></svg>`;
    const bytes = new TextEncoder().encode(svg);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    return `data:image/svg+xml;base64,${btoa(bin)}`;
  } catch {
    return '';
  }
}

export function drawVectorQrCodeOnPdf(doc: jsPDF, payload: string, x: number, y: number, sizeMm: number) {
  try {
    const qr = QRCore.create(payload, { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    // ISO/IEC 18004 standard 4-module quiet zone on pure white background
    const quiet = 4;
    const totalUnits = count + quiet * 2;
    const cell = sizeMm / totalUnits;

    doc.setFillColor(255, 255, 255);
    doc.rect(x, y, sizeMm, sizeMm, 'F');

    // Pure black modules, row-merged horizontally with zero bleed so white gaps stay bright & razor sharp
    doc.setFillColor(0, 0, 0);
    for (let r = 0; r < count; r++) {
      let runStart = -1;
      for (let c = 0; c <= count; c++) {
        const isDark = c < count ? Boolean(qr.modules.get(r, c)) : false;
        if (isDark && runStart === -1) {
          runStart = c;
        } else if (!isDark && runStart !== -1) {
          const rx = x + (runStart + quiet) * cell;
          const ry = y + (r + quiet) * cell;
          const rw = (c - runStart) * cell;
          doc.rect(rx, ry, rw, cell, 'F');
          runStart = -1;
        }
      }
    }
    return true;
  } catch {
    return false;
  }
}

export async function sha256HexWeb(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function hmacSha512HexWeb(secret: string, rawBody: string | Uint8Array): Promise<string> {
  const keyBytes = new TextEncoder().encode(secret);
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
  const dataBytes = typeof rawBody === 'string' ? new TextEncoder().encode(rawBody) : rawBody;
  const sig = await crypto.subtle.sign('HMAC', key, dataBytes as any);
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  const sa = String(a || '').toLowerCase().trim();
  const sb = String(b || '').toLowerCase().trim();
  if (sa.length !== sb.length || sa.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

export async function computeReceiptFingerprintWeb(receiptData: SharedOfficialReceiptData): Promise<string> {
  const logoHash = receiptData.schoolLogo
    ? (await sha256HexWeb(receiptData.schoolLogo)).slice(0, 12)
    : 'crest';
  const digest = await sha256HexWeb(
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
  );
  return digest.slice(0, 16);
}

export function isValidPdfBytes(bytes?: Uint8Array | null): boolean {
  if (!bytes || bytes.byteLength < 500) return false;
  return (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  );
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

function base64ToBytesWeb(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function getImageDimensionsFromDataUrlWeb(dataUrl: string): { width: number; height: number } | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    const buf = base64ToBytesWeb(dataUrl.slice(commaIdx + 1));

    if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      const width = ((buf[16] << 24) | (buf[17] << 16) | (buf[18] << 8) | buf[19]) >>> 0;
      const height = ((buf[20] << 24) | (buf[21] << 16) | (buf[22] << 8) | buf[23]) >>> 0;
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
        const segLen = (buf[offset + 2] << 8) | buf[offset + 3];
        if (
          (marker >= 0xc0 && marker <= 0xc3) ||
          (marker >= 0xc5 && marker <= 0xc7) ||
          (marker >= 0xc9 && marker <= 0xcb) ||
          (marker >= 0xcd && marker <= 0xcf)
        ) {
          if (offset + 9 <= buf.length) {
            const height = (buf[offset + 5] << 8) | buf[offset + 6];
            const width = (buf[offset + 7] << 8) | buf[offset + 8];
            if (width > 0 && height > 0) return { width, height };
          }
          break;
        }
        if (segLen < 2) break;
        offset += 2 + segLen;
      }
    }
  } catch {
    // Ignore parse errors
  }
  return null;
}

/**
 * Runtime-neutral A4 Official Bursary Fee Receipt PDF Generator.
 * Runs identically in both Node.js Express and Cloudflare Workers.
 */
export function generateFeeReceiptPdfBytes(receiptData: SharedOfficialReceiptData): Uint8Array {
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
  const canEmbedRasterLogo = logoSrc.startsWith('data:image/') && !logoSrc.startsWith('data:image/svg');

  if (canEmbedRasterLogo) {
    try {
      const boxSize = 22;
      const boxX = leftX;
      const boxY = 17.5;
      const dims = getImageDimensionsFromDataUrlWeb(logoSrc);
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
    } catch {
      textStartX = drawMonogramCrest();
    }
  } else {
    textStartX = drawMonogramCrest();
  }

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

  return new Uint8Array(doc.output('arraybuffer'));
}

export async function verifyPaystackLiveConnection(secretKey?: string): Promise<{
  reachable: boolean;
  verified: boolean;
  statusCode?: number;
  error?: string;
}> {
  const sk = String(secretKey || '').trim();
  if (!sk) {
    return { reachable: false, verified: false, error: 'PAYSTACK_SECRET_KEY is not configured.' };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch('https://api.paystack.co/transaction?perPage=1', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${sk}`,
        'Content-Type': 'application/json'
      },
      signal: controller.signal
    });
    clearTimeout(timer);
    const data: any = await resp.json().catch(() => ({}));
    if (resp.ok && data?.status === true) {
      return { reachable: true, verified: true, statusCode: resp.status };
    }
    return {
      reachable: true,
      verified: false,
      statusCode: resp.status,
      error: data?.message || `Paystack API rejected credentials (HTTP ${resp.status}).`
    };
  } catch (err: any) {
    return {
      reachable: false,
      verified: false,
      error: err?.name === 'AbortError'
        ? 'Timed out while verifying Paystack API connectivity.'
        : (err?.message || 'Unable to reach Paystack API.')
    };
  }
}

export function escapeHtmlServer(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderPaymentResultHtml(params: {
  success: boolean;
  reference: string;
  receiptNumber?: string;
  amountPaid?: number;
  currency?: string;
  message?: string;
}): string {
  const portalReceiptUrl = `/student/fees?payment_success=true&reference=${encodeURIComponent(params.reference || '')}`;
  if (params.success) {
    return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Payment Successful - Tonygists Smart Test Hub</title>
    <style>
      body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 20px; box-sizing: border-box; }
      .card { max-width: 460px; width: 100%; background: #1e293b; border: 1px solid #334155; border-radius: 24px; padding: 36px 28px; text-align: center; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.5); }
      .icon-badge { width: 68px; height: 68px; border-radius: 50%; background: rgba(16, 185, 129, 0.15); border: 2px solid #10b981; display: inline-flex; align-items: center; justify-content: center; font-size: 32px; margin-bottom: 20px; color: #34d399; }
      h2 { color: #34d399; margin: 0 0 6px 0; font-size: 22px; font-weight: 800; letter-spacing: -0.5px; }
      .subtext { color: #94a3b8; font-size: 13px; margin: 0 0 24px 0; }
      .receipt-box { background: #0f172a; border: 1px solid #334155; border-radius: 16px; padding: 18px; text-align: left; font-size: 13px; margin-bottom: 24px; }
      .receipt-row { display: flex; justify-content: space-between; margin-bottom: 10px; gap: 8px; }
      .receipt-row:last-child { margin-bottom: 0; }
      .label { color: #64748b; font-size: 11px; text-transform: uppercase; font-weight: 700; letter-spacing: 0.5px; }
      .val { color: #f1f5f9; font-weight: 700; font-family: ui-monospace, monospace; text-align: right; word-break: break-all; }
      .val-amount { color: #10b981; font-size: 16px; }
      .btn-download { display: block; width: 100%; background: linear-gradient(135deg, #059669, #047857); color: #fff; text-decoration: none; padding: 13px 0; border-radius: 12px; font-weight: 700; font-size: 13px; margin-bottom: 12px; box-sizing: border-box; }
      .btn-return { display: block; width: 100%; background: #334155; color: #e2e8f0; text-decoration: none; padding: 12px 0; border-radius: 12px; font-weight: 600; font-size: 13px; box-sizing: border-box; }
      .stamp { font-size: 10px; color: #64748b; margin-top: 18px; font-weight: 500; }
    </style>
  </head>
  <body>
    <div class="card">
      <div class="icon-badge">&#10003;</div>
      <h2>Payment Successful!</h2>
      <p class="subtext">Your school fees payment was verified with Paystack.</p>
      <div class="receipt-box">
        <div class="receipt-row">
          <span class="label">Reference</span>
          <span class="val">${escapeHtmlServer(params.reference)}</span>
        </div>
        <div class="receipt-row">
          <span class="label">Receipt No</span>
          <span class="val" style="color:#6ee7b7;">${escapeHtmlServer(params.receiptNumber || 'N/A')}</span>
        </div>
        <div class="receipt-row">
          <span class="label">Amount Paid</span>
          <span class="val val-amount">${escapeHtmlServer(params.currency === 'NGN' || !params.currency ? '₦' : `${params.currency} `)}${Number(params.amountPaid || 0).toLocaleString()}</span>
        </div>
        <div class="receipt-row">
          <span class="label">Status</span>
          <span class="val" style="color:#34d399;">PAID &amp; VERIFIED</span>
        </div>
      </div>
      <a href="${portalReceiptUrl}" class="btn-download">View, Print &amp; Download Official Receipt</a>
      <a href="/student/fees" class="btn-return">Return to School Fees Portal</a>
      <div class="stamp">Tonygists Smart Test Hub &bull; Bursary Revenue System</div>
    </div>
  </body>
</html>`;
  }

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8"/>
    <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
    <title>Payment Verification - Tonygists Smart Test Hub</title>
  </head>
  <body style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;text-align:center;padding:48px 16px;background:#0f172a;color:#f8fafc;">
    <div style="max-width:450px;margin:auto;background:#1e293b;padding:36px 28px;border-radius:24px;border:1px solid #334155;">
      <div style="font-size:44px;margin-bottom:12px;">&#9888;&#65039;</div>
      <h2 style="color:#f87171;margin:0 0 8px 0;">Payment Not Verified</h2>
      <p style="color:#cbd5e1;font-size:13px;line-height:1.5;">${escapeHtmlServer(params.message || 'Transaction could not be verified with Paystack.')}</p>
      <p style="color:#94a3b8;font-size:12px;">Reference: <code style="font-family:monospace;color:#e2e8f0;">${escapeHtmlServer(params.reference)}</code></p>
      <a href="/student/fees" style="display:inline-block;margin-top:20px;background:#059669;color:#fff;text-decoration:none;padding:12px 24px;border-radius:12px;font-weight:bold;font-size:13px;">Return to Fees Portal</a>
    </div>
  </body>
</html>`;
}
