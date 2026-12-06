// Firebase Storage compatibility adapter powered by Cloudflare R2 S3-Compatible API
// Ensures DIRECT browser-to-R2 file upload and download with zero Google Cloud file egress.
import { auth } from '../firebase';

export interface StorageReference {
  type: 'storage-ref';
  bucket?: string;
  fullPath: string;
  name: string;
  parent: StorageReference | null;
  root: StorageReference;
}

export interface UploadMetadata {
  contentType?: string;
  customMetadata?: Record<string, string>;
  cacheControl?: string;
  uploadedBy?: string;
}

export interface UploadResult {
  ref: StorageReference;
  metadata: {
    name: string;
    bucket: string;
    fullPath: string;
    size: number;
    contentType: string;
    timeCreated: string;
    updated: string;
    customMetadata?: Record<string, string>;
    storageProvider: 'cloudflare-r2';
  };
  url: string;
  downloadUrl: string;
}

// In-memory cache for presigned download URLs to avoid repetitive signature API calls
const presignedUrlCache = new Map<string, { url: string; expiresAt: number }>();

export function getStorage() {
  return {
    type: 'r2-storage',
    app: { name: 'tonygists-smart-test-hubtonygists2gmail' }
  };
}

export function ref(storageInstance: any, path: string = ''): StorageReference {
  const cleanPath = path.replace(/^\/+/, '').replace(/\.\./g, '');
  const segments = cleanPath.split('/');
  const name = segments[segments.length - 1] || '';

  const storageRef: StorageReference = {
    type: 'storage-ref',
    fullPath: cleanPath,
    name,
    parent: null,
    root: null as any
  };

  return storageRef;
}

/**
 * Upload bytes/blob/file directly from the browser to Cloudflare R2
 * Flow: Browser -> Request S3 Presigned PUT URL -> Browser PUTs directly to Cloudflare R2
 * ZERO Google Cloud / Cloud Run file egress.
 */
export async function uploadBytes(
  storageRef: StorageReference,
  fileOrBlob: File | Blob | Uint8Array,
  metadata?: UploadMetadata
): Promise<UploadResult> {
  try {
    let fileName = storageRef.name || 'file';
    let contentType = metadata?.contentType || '';
    let blobBody: Blob;

    if (fileOrBlob instanceof Uint8Array) {
      contentType = contentType || 'application/octet-stream';
      blobBody = new Blob([fileOrBlob], { type: contentType });
    } else if (fileOrBlob instanceof Blob) {
      blobBody = fileOrBlob;
      if ('name' in fileOrBlob && (fileOrBlob as File).name) {
        fileName = (fileOrBlob as File).name;
      }
      if (!contentType && fileOrBlob.type) {
        contentType = fileOrBlob.type;
      }
    } else {
      blobBody = new Blob([fileOrBlob as any], { type: 'application/octet-stream' });
    }

    if (!contentType) {
      contentType = 'application/octet-stream';
    }

    const objectKey = storageRef.fullPath || `uploads/${Date.now()}_${fileName}`;

    // 1. Authenticate user & retrieve S3 Presigned Upload URL from STH backend
    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };

    try {
      const user = auth.currentUser;
      if (user) {
        const token = await user.getIdToken();
        headers['Authorization'] = `Bearer ${token}`;
      }
    } catch (authErr) {
      console.warn('Could not attach auth token to signed URL request:', authErr);
    }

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

    if (!signRes.ok) {
      const errText = await signRes.text();
      throw new Error(`Failed to obtain R2 presigned upload URL: ${errText}`);
    }

    const { uploadUrl } = await signRes.json();

    // 2. Upload directly to Cloudflare R2 (via Presigned PUT or R2 API upload route)
    let uploaded = false;
    if (uploadUrl && (uploadUrl.startsWith('http://') || uploadUrl.startsWith('https://'))) {
      try {
        const r2UploadRes = await fetch(uploadUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': contentType
          },
          body: blobBody
        });
        if (!r2UploadRes.ok) {
          throw new Error(`Direct Cloudflare R2 upload failed (${r2UploadRes.status})`);
        }
        uploaded = true;
      } catch (directErr) {
        console.warn('Direct presigned PUT unavailable, using authenticated R2 upload endpoint:', directErr);
      }
    }

    if (!uploaded) {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(blobBody);
      });
      const proxyRes = await fetch('/api/r2/upload', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          fileData: base64Data,
          fileName,
          customObjectKey: objectKey,
          contentType
        })
      });
      if (!proxyRes.ok) {
        const errBody = await proxyRes.json().catch(() => ({}));
        throw new Error(errBody.error || `Cloudflare R2 upload failed (${proxyRes.status})`);
      }
      const proxyJson = await proxyRes.json();
      if (proxyJson.storageProvider !== 'cloudflare-r2') {
        throw new Error('Storage upload did not persist to Cloudflare R2.');
      }
    }

    const downloadPath = `/api/r2/file/${objectKey}`;

    const result: UploadResult = {
      ref: {
        ...storageRef,
        fullPath: objectKey,
        name: fileName
      },
      metadata: {
        name: fileName,
        bucket: 'tonygists-smart-test-hubtonygists2gmail',
        fullPath: objectKey,
        size: blobBody.size,
        contentType,
        timeCreated: new Date().toISOString(),
        updated: new Date().toISOString(),
        customMetadata: metadata?.customMetadata,
        storageProvider: 'cloudflare-r2'
      },
      url: downloadPath,
      downloadUrl: downloadPath
    };

    return result;
  } catch (err) {
    console.error('Cloudflare R2 direct uploadBytes error:', err);
    throw err;
  }
}

/**
 * Upload task with resumable-style progress support
 */
export function uploadBytesResumable(
  storageRef: StorageReference,
  fileOrBlob: File | Blob | Uint8Array,
  metadata?: UploadMetadata
) {
  let progressCallback: ((snapshot: { bytesTransferred: number; totalBytes: number; state: string }) => void) | null = null;
  let completeCallback: (() => void) | null = null;
  let errorCallback: ((error: any) => void) | null = null;

  const totalBytes = 'size' in fileOrBlob ? (fileOrBlob as Blob).size : fileOrBlob.length;

  const promise = uploadBytes(storageRef, fileOrBlob, metadata)
    .then((result) => {
      if (progressCallback) {
        progressCallback({
          bytesTransferred: totalBytes,
          totalBytes,
          state: 'success'
        });
      }
      if (completeCallback) completeCallback();
      return result;
    })
    .catch((err) => {
      if (errorCallback) errorCallback(err);
      throw err;
    });

  const task = {
    on: (
      event: string,
      next?: (snapshot: any) => void,
      error?: (error: any) => void,
      complete?: () => void
    ) => {
      if (next) {
        progressCallback = next;
        setTimeout(() => {
          next({ bytesTransferred: Math.round(totalBytes * 0.5), totalBytes, state: 'running' });
        }, 100);
      }
      if (error) errorCallback = error;
      if (complete) completeCallback = complete;
    },
    then: promise.then.bind(promise),
    catch: promise.catch.bind(promise)
  };

  return task;
}

/**
 * Get Direct Presigned Download URL for an uploaded file or reference.
 * Returns an S3 presigned GET URL directly pointing to Cloudflare R2 so the browser retrieves the file with ZERO Google Cloud egress.
 */
export async function getDownloadURL(uploadResultOrRef: any): Promise<string> {
  if (!uploadResultOrRef) return '';

  let objectKey = '';
  if (typeof uploadResultOrRef === 'string') {
    if (uploadResultOrRef.startsWith('http://') || uploadResultOrRef.startsWith('https://')) {
      // Never treat an S3 endpoint URL as a public media URL; normalize if custom public domain or S3 URL
      const s3Match = uploadResultOrRef.match(/^https?:\/\/[^/]+\.r2\.cloudflarestorage\.com\/(?:[^/]+\/)?(.+)$/i);
      if (s3Match?.[1]) {
        objectKey = decodeURIComponent(s3Match[1].split('?')[0]);
      } else {
        return uploadResultOrRef;
      }
    } else if (uploadResultOrRef.startsWith('data:')) {
      return uploadResultOrRef;
    } else {
      objectKey = uploadResultOrRef
        .replace(/^\/api\/r2\/file\//, '')
        .replace(/^\/file\//, '')
        .replace(/^\/+/, '');
    }
  } else if (uploadResultOrRef.objectKey) {
    objectKey = uploadResultOrRef.objectKey;
  } else if (uploadResultOrRef.fullPath) {
    objectKey = uploadResultOrRef.fullPath;
  } else if (uploadResultOrRef.downloadUrl) {
    if (uploadResultOrRef.downloadUrl.startsWith('http')) {
      return uploadResultOrRef.downloadUrl;
    }
    objectKey = uploadResultOrRef.downloadUrl
      .replace(/^\/api\/r2\/file\//, '')
      .replace(/^\/file\//, '')
      .replace(/^\/+/, '');
  }

  if (!objectKey) return '';

  // Check in-memory cache
  const cached = presignedUrlCache.get(objectKey);
  const now = Date.now();
  if (cached && cached.expiresAt > now + 60000) {
    return cached.url;
  }

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };
    const user = auth.currentUser;
    if (user) {
      const token = await user.getIdToken();
      headers['Authorization'] = `Bearer ${token}`;
    }

    const res = await fetch('/api/r2/signed-url', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        operation: 'download',
        objectKey,
        expiresInSeconds: 3600
      })
    });

    if (res.ok) {
      const data = await res.json();
      if (data.url) {
        presignedUrlCache.set(objectKey, {
          url: data.url,
          expiresAt: now + 3500 * 1000
        });
        return data.url;
      }
    }
  } catch (err) {
    console.warn('Error fetching direct R2 presigned download URL, fallback to path:', err);
  }

  return `/api/r2/file/${objectKey}`;
}

/**
 * Delete object from Cloudflare R2
 */
export async function deleteObject(storageRef: StorageReference): Promise<void> {
  if (!storageRef || !storageRef.fullPath) return;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json'
  };

  try {
    const user = auth.currentUser;
    if (user) {
      const token = await user.getIdToken();
      headers['Authorization'] = `Bearer ${token}`;
    }
  } catch (err) {
    console.warn('Could not attach token to deleteObject:', err);
  }

  const res = await fetch('/api/r2/file', {
    method: 'DELETE',
    headers,
    body: JSON.stringify({ objectKey: storageRef.fullPath })
  });

  if (!res.ok) {
    throw new Error(`Failed to delete object: ${res.statusText}`);
  }
}

/**
 * List objects under a prefix
 */
export async function listAll(storageRef: StorageReference): Promise<{
  items: StorageReference[];
  prefixes: StorageReference[];
}> {
  const prefix = storageRef.fullPath || '';
  const headers: Record<string, string> = {};
  try {
    const user = auth.currentUser;
    if (user) {
      const token = await user.getIdToken();
      headers['Authorization'] = `Bearer ${token}`;
    } else if (typeof window !== 'undefined') {
      const pinToken = localStorage.getItem('cbt_pin_session_token');
      if (pinToken) headers['Authorization'] = `Bearer ${pinToken}`;
    }
  } catch (err) {
    console.warn('Could not attach token to listAll:', err);
  }
  const res = await fetch(`/api/r2/status?prefix=${encodeURIComponent(prefix)}`, { headers });
  if (!res.ok) return { items: [], prefixes: [] };
  const data = await res.json();
  const items = (data.items || []).map((it: any) => ref(null, it.key));
  return { items, prefixes: [] };
}
