import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import path from 'path';
import { Readable } from 'stream';

export const TARGET_R2_BUCKET_NAME = 'tonygists-smart-test-hubtonygists2gmail';
export const TARGET_R2_PUBLIC_DOMAIN = 'https://files.sth.tonygists.name.ng';

const DISALLOWED_LEGACY_BUCKETS = new Set([
  'tonygists-smart-test-hub',
  'tonygists-sth-storage'
]);

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  endpoint: string;
  publicDomain: string;
}

export interface R2UploadResult {
  storageProvider: 'cloudflare-r2';
  bucketName: string;
  objectKey: string;
  fileName: string;
  contentType: string;
  size: number;
  uploadedAt: string;
  uploadedBy?: string;
  downloadUrl: string;
  publicUrl?: string;
  etag?: string;
}

export interface R2ObjectMetadata {
  key: string;
  size: number;
  lastModified?: Date;
  contentType?: string;
  etag?: string;
}

let s3ClientInstance: S3Client | null = null;
let cachedConfig: R2Config | null = null;

export function getR2Config(): R2Config {
  let accountId = (process.env.R2_ACCOUNT_ID || process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const rawEndpoint = (process.env.R2_ENDPOINT || '').trim();
  const endpoint = rawEndpoint || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '');

  if (endpoint && !accountId) {
    const match = endpoint.match(/https?:\/\/([a-zA-Z0-9_-]+)\.r2\.cloudflarestorage\.com/);
    if (match) accountId = match[1];
  }

  const rawBucket = (process.env.R2_BUCKET_NAME || '').trim();
  const bucketName =
    rawBucket && !DISALLOWED_LEGACY_BUCKETS.has(rawBucket)
      ? rawBucket
      : TARGET_R2_BUCKET_NAME;

  const publicDomain = (process.env.R2_PUBLIC_DOMAIN || '').trim() || TARGET_R2_PUBLIC_DOMAIN;

  return {
    accountId,
    accessKeyId: (process.env.R2_ACCESS_KEY_ID || '').trim(),
    secretAccessKey: (process.env.R2_SECRET_ACCESS_KEY || '').trim(),
    bucketName,
    endpoint,
    publicDomain
  };
}

export function isR2Configured(): boolean {
  const cfg = getR2Config();
  return Boolean(cfg.accessKeyId && cfg.secretAccessKey && cfg.bucketName && cfg.endpoint);
}

export function getR2Client(): S3Client | null {
  const cfg = getR2Config();
  if (!isR2Configured()) {
    return null;
  }

  if (
    !s3ClientInstance ||
    cachedConfig?.accountId !== cfg.accountId ||
    cachedConfig?.accessKeyId !== cfg.accessKeyId ||
    cachedConfig?.secretAccessKey !== cfg.secretAccessKey ||
    cachedConfig?.endpoint !== cfg.endpoint
  ) {
    cachedConfig = { ...cfg };
    s3ClientInstance = new S3Client({
      region: 'auto',
      endpoint: cfg.endpoint,
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey
      }
    });
  }

  return s3ClientInstance;
}

function requireConfiguredR2(): { client: S3Client; cfg: R2Config } {
  const cfg = getR2Config();
  const client = getR2Client();
  if (!client || !isR2Configured()) {
    throw new Error(
      `Cloudflare R2 storage is not configured for bucket "${cfg.bucketName}". Missing R2_ACCESS_KEY_ID or R2_SECRET_ACCESS_KEY.`
    );
  }
  return { client, cfg };
}

/**
 * Clean & sanitize object key to prevent path traversal or malformed characters.
 */
export function sanitizeObjectKey(
  category: 'students' | 'staff' | 'schools' | 'exams' | 'questions' | 'learning-materials' | 'certificates' | 'transcripts' | 'reports' | 'uploads' | string,
  entityId: string,
  subfolder: string,
  fileName: string
): string {
  const cleanCat = category.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase() || 'uploads';
  const cleanEntity = entityId.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase() || 'general';
  const cleanSub = subfolder ? subfolder.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase() : '';

  const ext = path.extname(fileName) || '.bin';
  const baseName = path.basename(fileName, ext).replace(/[^a-zA-Z0-9_-]/g, '_') || 'file';
  const uniqueSuffix = Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 7);
  const cleanFileName = `${baseName}_${uniqueSuffix}${ext}`;

  if (cleanSub) {
    return `${cleanCat}/${cleanEntity}/${cleanSub}/${cleanFileName}`;
  }
  return `${cleanCat}/${cleanEntity}/${cleanFileName}`;
}

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/svg+xml',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'video/mp4',
  'video/webm'
]);

export function isAllowedMimeType(mimeType: string): boolean {
  if (!mimeType) return false;
  const clean = mimeType.split(';')[0].trim().toLowerCase();
  return ALLOWED_MIME_TYPES.has(clean);
}

/**
 * Upload a file/buffer strictly to Cloudflare R2 via S3-compatible PutObjectCommand.
 * Never falls back to local or temporary storage.
 */
export async function uploadToR2(params: {
  buffer: Buffer;
  key: string;
  contentType: string;
  fileName: string;
  uploadedBy?: string;
  metadata?: Record<string, string>;
  replaceObjectKey?: string;
}): Promise<R2UploadResult> {
  const { buffer, key, contentType, fileName, uploadedBy, metadata, replaceObjectKey } = params;
  const { client, cfg } = requireConfiguredR2();
  const uploadedAt = new Date().toISOString();

  const command = new PutObjectCommand({
    Bucket: cfg.bucketName,
    Key: key,
    Body: buffer,
    ContentType: contentType,
    ContentLength: buffer.length,
    Metadata: {
      'original-filename': encodeURIComponent(fileName),
      'uploaded-by': uploadedBy || 'anonymous',
      'uploaded-at': uploadedAt,
      ...(metadata || {})
    }
  });

  const response = await client.send(command);

  if (replaceObjectKey && replaceObjectKey !== key) {
    const cleanOld = replaceObjectKey.replace(/^\/api\/r2\/file\//, '').replace(/\.\./g, '').replace(/^\/+/, '');
    if (cleanOld && cleanOld !== key) {
      await client
        .send(new DeleteObjectCommand({ Bucket: cfg.bucketName, Key: cleanOld }))
        .catch((delErr) => console.warn(`[R2 REPLACE WARNING] Could not delete old key ${cleanOld}:`, delErr?.message));
    }
  }

  return {
    storageProvider: 'cloudflare-r2',
    bucketName: cfg.bucketName,
    objectKey: key,
    fileName,
    contentType,
    size: buffer.length,
    uploadedAt,
    uploadedBy,
    downloadUrl: `/api/r2/file/${key}`,
    etag: response.ETag
  };
}

/**
 * Download/stream object directly from Cloudflare R2 via GetObjectCommand.
 */
export async function downloadFromR2(key: string): Promise<{
  stream?: Readable;
  buffer?: Buffer;
  contentType: string;
  contentLength: number;
  etag?: string;
}> {
  const { client, cfg } = requireConfiguredR2();
  const command = new GetObjectCommand({
    Bucket: cfg.bucketName,
    Key: key
  });

  const response = await client.send(command);
  return {
    stream: response.Body as Readable,
    contentType: response.ContentType || 'application/octet-stream',
    contentLength: response.ContentLength || 0,
    etag: response.ETag
  };
}

/**
 * Delete an object directly from Cloudflare R2 via DeleteObjectCommand.
 */
export async function deleteFromR2(key: string): Promise<boolean> {
  const { client, cfg } = requireConfiguredR2();
  const command = new DeleteObjectCommand({
    Bucket: cfg.bucketName,
    Key: key
  });
  await client.send(command);
  return true;
}

/**
 * Head check: verifies if object exists in R2 and returns metadata via HeadObjectCommand.
 */
export async function headR2Object(key: string): Promise<R2ObjectMetadata | null> {
  const { client, cfg } = requireConfiguredR2();
  try {
    const command = new HeadObjectCommand({
      Bucket: cfg.bucketName,
      Key: key
    });
    const res = await client.send(command);
    return {
      key,
      size: res.ContentLength || 0,
      lastModified: res.LastModified,
      contentType: res.ContentType,
      etag: res.ETag
    };
  } catch {
    return null;
  }
}

/**
 * Generate a short-lived S3 presigned URL for downloading private files directly from R2.
 */
export async function getSignedR2DownloadUrl(key: string, expiresInSeconds: number = 3600): Promise<string> {
  const { client, cfg } = requireConfiguredR2();
  const command = new GetObjectCommand({
    Bucket: cfg.bucketName,
    Key: key
  });
  return await getSignedUrl(client, command, { expiresIn: expiresInSeconds });
}

/**
 * Generate a short-lived S3 presigned URL for direct uploads to R2.
 */
export async function getSignedR2UploadUrl(
  key: string,
  contentType: string,
  expiresInSeconds: number = 900
): Promise<{ uploadUrl: string; objectKey: string; bucketName: string }> {
  const { client, cfg } = requireConfiguredR2();
  const command = new PutObjectCommand({
    Bucket: cfg.bucketName,
    Key: key,
    ContentType: contentType
  });
  const uploadUrl = await getSignedUrl(client, command, { expiresIn: expiresInSeconds });
  return { uploadUrl, objectKey: key, bucketName: cfg.bucketName };
}

/**
 * List objects in Cloudflare R2 via ListObjectsV2Command.
 */
export async function listR2Objects(prefix?: string, maxKeys: number = 100): Promise<R2ObjectMetadata[]> {
  const { client, cfg } = requireConfiguredR2();
  const command = new ListObjectsV2Command({
    Bucket: cfg.bucketName,
    Prefix: prefix,
    MaxKeys: maxKeys
  });
  const res = await client.send(command);
  return (res.Contents || []).map((item) => ({
    key: item.Key || '',
    size: item.Size || 0,
    lastModified: item.LastModified,
    etag: item.ETag
  }));
}

/**
 * Read an object from Cloudflare R2 as a UTF-8 text string (e.g. email templates).
 */
export async function readR2ObjectAsText(key: string): Promise<string | null> {
  const { client, cfg } = requireConfiguredR2();
  try {
    const command = new GetObjectCommand({
      Bucket: cfg.bucketName,
      Key: key
    });
    const response = await client.send(command);
    if (response.Body && typeof (response.Body as any).transformToString === 'function') {
      return await (response.Body as any).transformToString();
    }
    return null;
  } catch (err: any) {
    if (err.name === 'NoSuchKey' || err.$metadata?.httpStatusCode === 404) {
      return null;
    }
    throw err;
  }
}

/**
 * Save a text string to Cloudflare R2 (e.g. storing email templates).
 */
export async function saveR2TextObject(
  key: string,
  content: string,
  contentType: string = 'text/html'
): Promise<boolean> {
  const { client, cfg } = requireConfiguredR2();
  const command = new PutObjectCommand({
    Bucket: cfg.bucketName,
    Key: key,
    Body: Buffer.from(content, 'utf8'),
    ContentType: contentType
  });
  await client.send(command);
  return true;
}
