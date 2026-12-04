import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  endpoint: string;
}

export interface R2UploadResult {
  storageProvider: 'cloudflare-r2' | 'local-storage-fallback';
  objectKey: string;
  fileName: string;
  contentType: string;
  size: number;
  uploadedAt: string;
  uploadedBy?: string;
  downloadUrl: string;
  etag?: string;
}

export interface R2ObjectMetadata {
  key: string;
  size: number;
  lastModified?: Date;
  contentType?: string;
  etag?: string;
}

// Fallback directory for local development/preview when live R2 credentials are not yet set
const LOCAL_STORAGE_DIR = path.join(process.cwd(), 'uploads', 'r2_storage');
if (!fs.existsSync(LOCAL_STORAGE_DIR)) {
  fs.mkdirSync(LOCAL_STORAGE_DIR, { recursive: true });
}

let s3ClientInstance: S3Client | null = null;
let cachedConfig: R2Config | null = null;

export function getR2Config(): R2Config {
  const endpoint = process.env.R2_ENDPOINT || 'https://2acd3a796a735eb6444a2a9ebf71218d.r2.cloudflarestorage.com';
  let accountId = process.env.R2_ACCOUNT_ID || '2acd3a796a735eb6444a2a9ebf71218d';
  if (!accountId && endpoint) {
    const match = endpoint.match(/https?:\/\/([a-zA-Z0-9_-]+)\.r2\.cloudflarestorage\.com/);
    if (match) accountId = match[1];
  }
  return {
    accountId: accountId,
    accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
    bucketName: process.env.R2_BUCKET_NAME || 'tonygists-smart-test-hub',
    endpoint: endpoint,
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

  // Re-instantiate if config changed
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
        secretAccessKey: cfg.secretAccessKey,
      },
    });
  }

  return s3ClientInstance;
}

/**
 * Clean & sanitize object key to prevent path traversal or malformed characters.
 * Enforces predictable structure:
 *  - students/{studentId}/profile/{fileName}
 *  - staff/{staffId}/profile/{fileName}
 *  - schools/{schoolId}/logo/{fileName}
 *  - exams/{examId}/attachments/{fileName}
 *  - learning-materials/{materialId}/{fileName}
 *  - certificates/{certificateId}/{fileName}
 *  - reports/{reportId}/{fileName}
 *  - uploads/{userId}/{fileName}
 */
export function sanitizeObjectKey(
  category: 'students' | 'staff' | 'schools' | 'exams' | 'questions' | 'learning-materials' | 'certificates' | 'reports' | 'uploads' | string,
  entityId: string,
  subfolder: string,
  fileName: string
): string {
  // Sanitize parts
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

/**
 * Validate MIME types against strict allowed list
 */
const ALLOWED_MIME_TYPES = new Set([
  // Images
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/svg+xml',
  // Documents
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
  // Audio/Video for multimedia questions/learning
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'video/mp4',
  'video/webm',
]);

export function isAllowedMimeType(mimeType: string): boolean {
  if (!mimeType) return false;
  const clean = mimeType.split(';')[0].trim().toLowerCase();
  return ALLOWED_MIME_TYPES.has(clean);
}

/**
 * Upload a file/buffer to Cloudflare R2 via S3-compatible PutObjectCommand (or fallback in dev)
 */
export async function uploadToR2(params: {
  buffer: Buffer;
  key: string;
  contentType: string;
  fileName: string;
  uploadedBy?: string;
  metadata?: Record<string, string>;
}): Promise<R2UploadResult> {
  const { buffer, key, contentType, fileName, uploadedBy, metadata } = params;
  const cfg = getR2Config();
  const client = getR2Client();
  const uploadedAt = new Date().toISOString();

  if (client && isR2Configured()) {
    // Cloudflare R2 Upload via AWS S3 SDK PutObjectCommand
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
        ...(metadata || {}),
      },
    });

    const response = await client.send(command);

    return {
      storageProvider: 'cloudflare-r2',
      objectKey: key,
      fileName,
      contentType,
      size: buffer.length,
      uploadedAt,
      uploadedBy,
      downloadUrl: `/api/r2/file/${key}`,
      etag: response.ETag,
    };
  } else {
    // Fallback mode for local development/preview when R2 secrets are not yet configured in UI
    const localFilePath = path.join(LOCAL_STORAGE_DIR, key.replace(/\//g, '_'));
    fs.writeFileSync(localFilePath, buffer);

    return {
      storageProvider: 'local-storage-fallback',
      objectKey: key,
      fileName,
      contentType,
      size: buffer.length,
      uploadedAt,
      uploadedBy,
      downloadUrl: `/api/r2/file/${key}`,
    };
  }
}

/**
 * Download/stream object from Cloudflare R2 via GetObjectCommand (or fallback)
 */
export async function downloadFromR2(key: string): Promise<{
  stream?: Readable;
  buffer?: Buffer;
  contentType: string;
  contentLength: number;
  etag?: string;
}> {
  const client = getR2Client();
  const cfg = getR2Config();

  if (client && isR2Configured()) {
    const command = new GetObjectCommand({
      Bucket: cfg.bucketName,
      Key: key,
    });

    const response = await client.send(command);
    return {
      stream: response.Body as Readable,
      contentType: response.ContentType || 'application/octet-stream',
      contentLength: response.ContentLength || 0,
      etag: response.ETag,
    };
  } else {
    // Fallback mode
    const localFilePath = path.join(LOCAL_STORAGE_DIR, key.replace(/\//g, '_'));
    if (!fs.existsSync(localFilePath)) {
      // Check in legacy uploads dir as well
      const legacyPath = path.join(process.cwd(), 'uploads', path.basename(key));
      if (fs.existsSync(legacyPath)) {
        const buffer = fs.readFileSync(legacyPath);
        return {
          buffer,
          contentType: getMimeTypeFromExt(key),
          contentLength: buffer.length,
        };
      }
      throw new Error(`Object not found: ${key}`);
    }
    const buffer = fs.readFileSync(localFilePath);
    return {
      buffer,
      contentType: getMimeTypeFromExt(key),
      contentLength: buffer.length,
    };
  }
}

/**
 * Delete an object from Cloudflare R2 via DeleteObjectCommand (or fallback)
 */
export async function deleteFromR2(key: string): Promise<boolean> {
  const client = getR2Client();
  const cfg = getR2Config();

  if (client && isR2Configured()) {
    const command = new DeleteObjectCommand({
      Bucket: cfg.bucketName,
      Key: key,
    });
    await client.send(command);
    return true;
  } else {
    const localFilePath = path.join(LOCAL_STORAGE_DIR, key.replace(/\//g, '_'));
    if (fs.existsSync(localFilePath)) {
      fs.unlinkSync(localFilePath);
      return true;
    }
    return false;
  }
}

/**
 * Head check: verifies if object exists in R2 and returns metadata via HeadObjectCommand
 */
export async function headR2Object(key: string): Promise<R2ObjectMetadata | null> {
  const client = getR2Client();
  const cfg = getR2Config();

  if (client && isR2Configured()) {
    try {
      const command = new HeadObjectCommand({
        Bucket: cfg.bucketName,
        Key: key,
      });
      const res = await client.send(command);
      return {
        key,
        size: res.ContentLength || 0,
        lastModified: res.LastModified,
        contentType: res.ContentType,
        etag: res.ETag,
      };
    } catch {
      return null;
    }
  } else {
    const localFilePath = path.join(LOCAL_STORAGE_DIR, key.replace(/\//g, '_'));
    if (fs.existsSync(localFilePath)) {
      const stats = fs.statSync(localFilePath);
      return {
        key,
        size: stats.size,
        lastModified: stats.mtime,
        contentType: getMimeTypeFromExt(key),
      };
    }
    return null;
  }
}

/**
 * Generate a short-lived S3 presigned URL for downloading private files from R2
 */
export async function getSignedR2DownloadUrl(key: string, expiresInSeconds: number = 3600): Promise<string> {
  const client = getR2Client();
  const cfg = getR2Config();

  if (client && isR2Configured()) {
    const command = new GetObjectCommand({
      Bucket: cfg.bucketName,
      Key: key,
    });
    return await getSignedUrl(client, command, { expiresIn: expiresInSeconds });
  }

  // Fallback to local server streaming route with expiry token
  const exp = Math.floor(Date.now() / 1000) + expiresInSeconds;
  return `/api/r2/file/${key}?token=fallback_${exp}&exp=${exp}`;
}

/**
 * Generate a short-lived S3 presigned URL for direct uploads to R2
 */
export async function getSignedR2UploadUrl(
  key: string,
  contentType: string,
  expiresInSeconds: number = 900
): Promise<{ uploadUrl: string; objectKey: string }> {
  const client = getR2Client();
  const cfg = getR2Config();

  if (client && isR2Configured()) {
    const command = new PutObjectCommand({
      Bucket: cfg.bucketName,
      Key: key,
      ContentType: contentType,
    });
    const uploadUrl = await getSignedUrl(client, command, { expiresIn: expiresInSeconds });
    return { uploadUrl, objectKey: key };
  }

  // Fallback route
  return {
    uploadUrl: `/api/r2/upload`,
    objectKey: key,
  };
}

/**
 * List objects in Cloudflare R2 via ListObjectsV2Command
 */
export async function listR2Objects(prefix?: string, maxKeys: number = 100): Promise<R2ObjectMetadata[]> {
  const client = getR2Client();
  const cfg = getR2Config();

  if (client && isR2Configured()) {
    const command = new ListObjectsV2Command({
      Bucket: cfg.bucketName,
      Prefix: prefix,
      MaxKeys: maxKeys,
    });
    const res = await client.send(command);
    return (res.Contents || []).map((item) => ({
      key: item.Key || '',
      size: item.Size || 0,
      lastModified: item.LastModified,
      etag: item.ETag,
    }));
  } else {
    // List from local storage
    if (!fs.existsSync(LOCAL_STORAGE_DIR)) return [];
    const files = fs.readdirSync(LOCAL_STORAGE_DIR);
    return files.map((f) => {
      const p = path.join(LOCAL_STORAGE_DIR, f);
      const st = fs.statSync(p);
      return {
        key: f.replace(/_/g, '/'),
        size: st.size,
        lastModified: st.mtime,
      };
    });
  }
}

function getMimeTypeFromExt(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.png':
      return 'image/png';
    case '.gif':
      return 'image/gif';
    case '.webp':
      return 'image/webp';
    case '.svg':
      return 'image/svg+xml';
    case '.pdf':
      return 'application/pdf';
    case '.doc':
      return 'application/msword';
    case '.docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case '.xls':
      return 'application/vnd.ms-excel';
    case '.xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case '.csv':
      return 'text/csv';
    case '.txt':
      return 'text/plain';
    case '.mp3':
      return 'audio/mpeg';
    case '.mp4':
      return 'video/mp4';
    default:
      return 'application/octet-stream';
  }
}

/**
 * Read an object from Cloudflare R2 as a UTF-8 text string (e.g. for email templates)
 */
export async function readR2ObjectAsText(key: string): Promise<string | null> {
  const client = getR2Client();
  const cfg = getR2Config();

  if (client && isR2Configured()) {
    try {
      const command = new GetObjectCommand({
        Bucket: cfg.bucketName,
        Key: key,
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
      console.warn(`[R2 READ TEXT WARNING] Failed reading ${key}:`, err.message);
      return null;
    }
  } else {
    const localFilePath = path.join(LOCAL_STORAGE_DIR, key.replace(/\//g, '_'));
    if (fs.existsSync(localFilePath)) {
      return fs.readFileSync(localFilePath, 'utf8');
    }
    return null;
  }
}

/**
 * Save a text string to Cloudflare R2 (e.g. storing or seeding email templates)
 */
export async function saveR2TextObject(
  key: string,
  content: string,
  contentType: string = 'text/html'
): Promise<boolean> {
  const client = getR2Client();
  const cfg = getR2Config();

  if (client && isR2Configured()) {
    try {
      const command = new PutObjectCommand({
        Bucket: cfg.bucketName,
        Key: key,
        Body: Buffer.from(content, 'utf8'),
        ContentType: contentType,
      });
      await client.send(command);
      return true;
    } catch (err: any) {
      console.error(`[R2 SAVE TEXT ERROR] Failed saving ${key}:`, err.message);
      return false;
    }
  } else {
    const localFilePath = path.join(LOCAL_STORAGE_DIR, key.replace(/\//g, '_'));
    fs.writeFileSync(localFilePath, content, 'utf8');
    return true;
  }
}

