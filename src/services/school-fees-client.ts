import { auth } from '../firebase';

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

export async function getSchoolFeesAuthToken(): Promise<string | null> {
  try {
    const currentUser = auth.currentUser;
    if (currentUser) {
      const idToken = await currentUser.getIdToken();
      if (idToken) return idToken;
    }
  } catch (err) {
    console.warn('[SCHOOL FEES CLIENT] Failed to retrieve Firebase ID token:', err);
  }

  try {
    const pinToken = localStorage.getItem('cbt_pin_session_token');
    if (pinToken && pinToken.startsWith('pin_sess_')) {
      return pinToken;
    }
  } catch {
    // Ignore storage errors
  }

  return null;
}

export async function fetchWithFeesAuth(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const token = await getSchoolFeesAuthToken();
  const headers = new Headers(init.headers || {});
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return fetch(input, {
    cache: 'no-store',
    ...init,
    headers
  });
}

export async function fetchOfficialReceipt(reference: string): Promise<OfficialReceiptData> {
  const res = await fetchWithFeesAuth(`/api/school-fees/receipt/${encodeURIComponent(reference)}`);
  const contentType = res.headers.get('content-type') || '';

  if (!contentType.includes('application/json')) {
    throw new Error('Unexpected response while retrieving receipt. Please refresh and sign in again.');
  }

  const data = await res.json();
  if (!res.ok || !data.success || !data.receipt) {
    throw new Error(data.error || data.message || `Unable to retrieve receipt (HTTP ${res.status}).`);
  }

  return data.receipt as OfficialReceiptData;
}

function assertValidPdfBytes(bytes: Uint8Array) {
  if (!bytes || bytes.length < 100) {
    throw new Error('Retrieved PDF document is empty.');
  }
  // Check %PDF- header bytes: 0x25 0x50 0x44 0x46 0x2D
  if (bytes[0] !== 0x25 || bytes[1] !== 0x50 || bytes[2] !== 0x44 || bytes[3] !== 0x46 || bytes[4] !== 0x2d) {
    throw new Error('Server returned invalid PDF content.');
  }
}

export async function fetchOfficialReceiptPdfBytes(
  reference: string,
  downloadFlag = false
): Promise<{ bytes: Uint8Array; storageProvider: string }> {
  const query = downloadFlag ? '?download=true' : '';
  const res = await fetchWithFeesAuth(`/api/school-fees/receipt/${encodeURIComponent(reference)}/pdf${query}`);
  const contentType = res.headers.get('content-type') || '';

  if (!res.ok) {
    if (contentType.includes('application/json')) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || errData.message || `Failed to load receipt PDF (HTTP ${res.status}).`);
    }
    throw new Error(`Failed to load receipt PDF (HTTP ${res.status}).`);
  }

  if (!contentType.includes('application/pdf')) {
    throw new Error('Server did not return a valid PDF document.');
  }

  const arrayBuffer = await res.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  assertValidPdfBytes(bytes);

  return {
    bytes,
    storageProvider: res.headers.get('x-receipt-storage') || 'cloudflare-r2'
  };
}

export async function downloadOfficialReceiptPdf(
  reference: string,
  receiptNumberHint?: string,
  preloadedBytes?: Uint8Array
): Promise<void> {
  const bytes = preloadedBytes
    ? (() => {
        assertValidPdfBytes(preloadedBytes);
        return preloadedBytes;
      })()
    : (await fetchOfficialReceiptPdfBytes(reference, true)).bytes;

  const blobBuffer = new Uint8Array(bytes.byteLength);
  blobBuffer.set(bytes);
  const blob = new Blob([blobBuffer.buffer], { type: 'application/pdf' });
  const blobUrl = URL.createObjectURL(blob);
  const safeName = (receiptNumberHint || reference).replace(/[^a-zA-Z0-9._-]/g, '-');
  const fileName = `School-Fees-Receipt-${safeName}.pdf`;

  try {
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = fileName;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 500);
  } finally {
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
  }
}
