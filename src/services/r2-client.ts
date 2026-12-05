import { auth } from '../firebase';

export interface R2UploadResponse {
  success: boolean;
  storageProvider: 'cloudflare-r2';
  bucketName?: string;
  objectKey: string;
  fileName: string;
  contentType: string;
  size: number;
  uploadedAt: string;
  uploadedBy?: string;
  downloadUrl: string;
  etag?: string;
  error?: string;
}

export interface R2StorageStatus {
  configured: boolean;
  provider: 'cloudflare-r2';
  bucketName: string;
  accountIdMasked?: string;
  endpointMasked?: string;
  totalFiles: number;
  totalSizeBytes: number;
}

export interface R2MigrationItem {
  id: string;
  collection: string;
  docId: string;
  fieldName: string;
  sourceType: 'base64' | 'firebase-storage' | 'local-url';
  originalPathOrSnippet: string;
  objectKey?: string;
  downloadUrl?: string;
  size?: number;
  status: 'pending' | 'migrating' | 'completed' | 'failed' | 'skipped';
  error?: string;
  migratedAt?: string;
}

export interface R2MigrationReport {
  totalDiscovered: number;
  completed: number;
  pending: number;
  failed: number;
  skipped: number;
  totalBytes: number;
  startedAt?: string;
  finishedAt?: string;
  isRunning: boolean;
  items: R2MigrationItem[];
  errorLog?: string[];
}

/**
 * In-memory cache for presigned download URLs
 */
const downloadUrlCache = new Map<string, { url: string; expiresAt: number }>();

/**
 * Get the current user's Firebase Auth ID token if signed in
 */
export async function getCurrentUserToken(): Promise<string | null> {
  try {
    const user = auth.currentUser;
    if (user) {
      return await user.getIdToken();
    }
    if (typeof window !== 'undefined') {
      return localStorage.getItem('cbt_pin_session_token');
    }
  } catch (err) {
    console.warn('Could not retrieve current user token:', err);
  }
  return null;
}

/**
 * Convert base64 data URL to a binary Blob
 */
function dataURLtoBlob(dataurl: string): { blob: Blob; contentType: string } {
  const arr = dataurl.split(',');
  const mimeMatch = arr[0].match(/:(.*?);/);
  const contentType = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return { blob: new Blob([u8arr], { type: contentType }), contentType };
}

/**
 * Generate sanitized object key
 */
function buildObjectKey(
  category: string = 'uploads',
  entityId: string = 'general',
  subfolder: string = '',
  fileName: string = 'file.bin'
): string {
  const cleanCat = category.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase() || 'uploads';
  const cleanEntity = entityId.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase() || 'general';
  const cleanSub = subfolder ? subfolder.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase() : '';
  const cleanFileName = fileName.replace(/[^a-zA-Z0-9_.-]/g, '_');
  const uid = Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 7);
  const finalName = `${pathWithoutExt(cleanFileName)}_${uid}${pathExt(cleanFileName)}`;

  if (cleanSub) {
    return `${cleanCat}/${cleanEntity}/${cleanSub}/${finalName}`;
  }
  return `${cleanCat}/${cleanEntity}/${finalName}`;
}

function pathExt(name: string): string {
  const i = name.lastIndexOf('.');
  return i !== -1 ? name.substring(i) : '.bin';
}

function pathWithoutExt(name: string): string {
  const i = name.lastIndexOf('.');
  return i !== -1 ? name.substring(0, i) : name;
}

/**
 * Upload a file, Blob, or base64 data directly to Cloudflare R2 using S3 Presigned PUT URL
 * or the authenticated R2 upload proxy (never falls back to local disk).
 */
export async function uploadToR2(options: {
  fileOrBlob?: File | Blob;
  base64Data?: string;
  fileName: string;
  category?: 'students' | 'staff' | 'schools' | 'exams' | 'questions' | 'learning-materials' | 'certificates' | 'transcripts' | 'reports' | 'uploads' | string;
  entityId?: string;
  subfolder?: string;
  customObjectKey?: string;
  replaceObjectKey?: string;
}): Promise<R2UploadResponse> {
  const token = await getCurrentUserToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json'
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let blob: Blob;
  let contentType = 'application/octet-stream';

  if (options.fileOrBlob) {
    blob = options.fileOrBlob;
    contentType = options.fileOrBlob.type || 'application/octet-stream';
  } else if (options.base64Data) {
    const res = dataURLtoBlob(options.base64Data);
    blob = res.blob;
    contentType = res.contentType;
  } else {
    throw new Error('No file, blob, or base64 data provided for upload.');
  }

  const objectKey = options.customObjectKey || buildObjectKey(
    options.category || 'uploads',
    options.entityId || auth.currentUser?.uid || 'general',
    options.subfolder || '',
    options.fileName
  );

  try {
    // 1. Request presigned upload URL from backend
    const signRes = await fetch('/api/r2/signed-url', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        operation: 'upload',
        objectKey,
        contentType,
        expiresInSeconds: 900
      })
    });

    if (signRes.ok) {
      const { uploadUrl, bucketName } = await signRes.json();

      // 2. Direct browser-to-R2 upload via HTTP PUT
      if (uploadUrl && (uploadUrl.startsWith('http://') || uploadUrl.startsWith('https://'))) {
        const r2Res = await fetch(uploadUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': contentType
          },
          body: blob
        });

        if (r2Res.ok) {
          if (options.replaceObjectKey && options.replaceObjectKey !== objectKey) {
            const oldKey = options.replaceObjectKey.replace(/^\/api\/r2\/file\//, '').replace(/^\/+/, '');
            if (oldKey && oldKey !== objectKey) {
              await deleteFromR2(oldKey).catch(() => false);
            }
          }
          const downloadUrl = `/api/r2/file/${objectKey}`;
          return {
            success: true,
            storageProvider: 'cloudflare-r2',
            bucketName: bucketName || 'tonygists-smart-test-hubtonygists2gmail',
            objectKey,
            fileName: options.fileName,
            contentType,
            size: blob.size,
            uploadedAt: new Date().toISOString(),
            uploadedBy: auth.currentUser?.email || auth.currentUser?.uid || 'authenticated-user',
            downloadUrl
          };
        }
      }
    }
  } catch (directErr) {
    console.warn('Direct presigned R2 PUT skipped (using R2 server proxy):', directErr);
  }

  let base64String = options.base64Data;
  if (!base64String && options.fileOrBlob) {
    base64String = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(options.fileOrBlob!);
    });
  }

  const res = await fetch('/api/r2/upload', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      fileData: base64String,
      fileName: options.fileName,
      category: options.category || 'uploads',
      entityId: options.entityId || auth.currentUser?.uid || 'general',
      subfolder: options.subfolder || '',
      customObjectKey: objectKey,
      replaceObjectKey: options.replaceObjectKey,
      contentType
    })
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || `Cloudflare R2 upload failed with HTTP status ${res.status}`);
  }

  const result = await res.json();
  if (result.storageProvider !== 'cloudflare-r2') {
    throw new Error('Upload did not target Cloudflare R2 storage.');
  }
  return result;
}

/**
 * Upload file directly to Cloudflare R2 using a temporary S3 presigned PUT URL
 */
export async function uploadDirectWithPresignedUrl(options: {
  file: File | Blob;
  objectKey: string;
  contentType: string;
}): Promise<{ success: boolean; objectKey: string; downloadUrl: string }> {
  return uploadToR2({
    fileOrBlob: options.file,
    customObjectKey: options.objectKey,
    fileName: options.objectKey.split('/').pop() || 'file.bin'
  });
}

/**
 * Delete a file from Cloudflare R2 via secure backend API
 */
export async function deleteFromR2(objectKey: string): Promise<boolean> {
  const token = await getCurrentUserToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json'
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch('/api/r2/file', {
    method: 'DELETE',
    headers,
    body: JSON.stringify({ objectKey })
  });

  return res.ok;
}

/**
 * Get short-lived S3 presigned download URL for private files.
 * Browser retrieves the file bytes directly from Cloudflare R2 with ZERO Google Cloud egress.
 */
export async function getSignedR2DownloadUrl(objectKey: string, expiresInSeconds: number = 3600): Promise<string> {
  const cleanKey = objectKey.replace(/^\/api\/r2\/file\//, '').replace(/^\/+/, '');
  if (!cleanKey) return '';

  const now = Date.now();
  const cached = downloadUrlCache.get(cleanKey);
  if (cached && cached.expiresAt > now + 60000) {
    return cached.url;
  }

  const token = await getCurrentUserToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json'
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch('/api/r2/signed-url', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      operation: 'download',
      objectKey: cleanKey,
      expiresInSeconds
    })
  });

  if (!res.ok) {
    return `/api/r2/file/${cleanKey}`;
  }

  const data = await res.json();
  const finalUrl = data.url || `/api/r2/file/${cleanKey}`;

  downloadUrlCache.set(cleanKey, {
    url: finalUrl,
    expiresAt: now + (expiresInSeconds - 60) * 1000
  });

  return finalUrl;
}

/**
 * Fetch R2 connection and health status
 */
export async function getR2Status(): Promise<R2StorageStatus> {
  const token = await getCurrentUserToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch('/api/r2/status', { headers });
  if (!res.ok) {
    throw new Error('Failed to retrieve R2 storage status');
  }
  return await res.json();
}

/**
 * Fetch migration status & reports
 */
export async function getR2MigrationStatus(): Promise<R2MigrationReport> {
  const token = await getCurrentUserToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch('/api/r2/migration-status', { headers });
  if (!res.ok) {
    throw new Error('Failed to retrieve R2 migration status');
  }
  return await res.json();
}

/**
 * Trigger the Admin Zero-Loss R2 Migration
 */
export async function triggerR2Migration(options?: { retryFailedOnly?: boolean; dryRun?: boolean }): Promise<{ success: boolean; message: string }> {
  const token = await getCurrentUserToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json'
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch('/api/r2/migrate', {
    method: 'POST',
    headers,
    body: JSON.stringify(options || {})
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || 'Failed to trigger R2 migration');
  }

  return await res.json();
}
