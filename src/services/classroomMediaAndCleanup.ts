import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { R2DeletionJob, StoredAssetRecord } from '../types';

const execFileAsync = promisify(execFile);

export const RECORDING_TMP_ROOT = path.resolve(os.tmpdir(), 'tg-classroom-recordings');

export function ensureRecordingTmpDir(): string {
  if (!fs.existsSync(RECORDING_TMP_ROOT)) {
    fs.mkdirSync(RECORDING_TMP_ROOT, { recursive: true });
  }
  return RECORDING_TMP_ROOT;
}

export function resolveSafeTmpPath(filename: string): string {
  const base = ensureRecordingTmpDir();
  const safeName = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_');
  const resolved = path.resolve(base, safeName);
  if (!resolved.startsWith(base + path.sep)) {
    throw new Error('Unsafe temporary file path rejected.');
  }
  return resolved;
}

export function sanitizeR2Key(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^https?:\/\/[^/]+\/api\/r2\/file\//i, '')
    .replace(/^\/api\/r2\/file\//i, '')
    .replace(/^\/+/, '')
    .replace(/\.\./g, '')
    .replace(/\\/g, '/');
}

export function formatDurationHMS(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

export interface MediaProbeResult {
  formatName: string;
  videoCodec: string;
  audioCodec: string;
  durationSeconds: number;
  sizeBytes: number;
  isValidMp4: boolean;
}

/**
 * Inspect media container, codecs, duration, and size with ffprobe (no shell).
 */
export async function probeMediaFile(filePath: string): Promise<MediaProbeResult> {
  const safe = path.resolve(filePath);
  const stat = fs.statSync(safe);
  const { stdout } = await execFileAsync('ffprobe', [
    '-v', 'error',
    '-print_format', 'json',
    '-show_format',
    '-show_streams',
    safe
  ], { timeout: 30_000 });

  const parsed = JSON.parse(stdout || '{}');
  const formatName = String(parsed?.format?.format_name || '').toLowerCase();
  const streams: any[] = Array.isArray(parsed?.streams) ? parsed.streams : [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');
  const durationSeconds = Math.max(0, Math.round(Number(parsed?.format?.duration || videoStream?.duration || 0)));
  const videoCodec = String(videoStream?.codec_name || '');
  const audioCodec = String(audioStream?.codec_name || '');
  const isValidMp4 = Boolean(
    (formatName.includes('mp4') || formatName.includes('mov')) &&
    stat.size > 0 &&
    (videoCodec === 'h264' || videoCodec === 'avc1' || videoCodec === 'hevc' || Boolean(audioCodec))
  );

  return {
    formatName,
    videoCodec,
    audioCodec,
    durationSeconds,
    sizeBytes: stat.size,
    isValidMp4
  };
}

/**
 * Genuine transcode/remux to H.264/AAC fast-start MP4 using FFmpeg (no shell execution).
 */
export async function transcodeToMp4WithFfmpeg(
  inputPath: string,
  outputPath: string
): Promise<MediaProbeResult> {
  const inSafe = path.resolve(inputPath);
  const outSafe = path.resolve(outputPath);

  // Check whether input contains an audio stream so we handle video-only recordings gracefully
  const inputProbe = await probeMediaFile(inSafe).catch(() => ({
    formatName: '',
    videoCodec: '',
    audioCodec: '',
    durationSeconds: 0,
    sizeBytes: 0,
    isValidMp4: false
  }));

  const args: string[] = [
    '-y',
    '-i', inSafe,
    '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-crf', '24',
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart'
  ];

  if (inputProbe.audioCodec) {
    args.push('-c:a', 'aac', '-b:a', '128k', '-ac', '2');
  } else {
    args.push('-an');
  }

  args.push(outSafe);

  await execFileAsync('ffmpeg', args, { timeout: 180_000, maxBuffer: 8 * 1024 * 1024 });

  const outProbe = await probeMediaFile(outSafe);
  if (!outProbe.isValidMp4) {
    throw new Error('Output MP4 validation failed after FFmpeg transcoding.');
  }
  return outProbe;
}

export async function isFfmpegAvailable(): Promise<boolean> {
  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 5_000 });
    return true;
  } catch {
    return false;
  }
}

export interface AssetStoreLike {
  getDoc: (key: string) => any;
  setDoc: (key: string, doc: any) => void;
  deleteDoc: (key: string) => void;
  listByPrefix: (prefix: string) => Array<{ key: string; doc: any }>;
}

export interface R2Ops {
  isConfigured: () => boolean;
  deleteObject: (key: string) => Promise<boolean>;
  headObject: (key: string) => Promise<{ key: string; size: number } | null>;
}

/**
 * Registers or increments reference count for an object stored in Cloudflare R2.
 */
export function registerStoredAsset(
  store: AssetStoreLike,
  params: {
    r2ObjectKey: string;
    r2Bucket?: string;
    assetType: StoredAssetRecord['assetType'];
    ownerId?: string;
    ownerEmail?: string;
    classroomId?: string;
    userId?: string;
    fileFormat?: string;
    contentType?: string;
    fileSizeBytes?: number;
  }
): StoredAssetRecord {
  const cleanKey = sanitizeR2Key(params.r2ObjectKey);
  const now = new Date().toISOString();
  const docKey = `stored_assets/${encodeURIComponent(cleanKey)}`;
  const existing = store.getDoc(docKey) as StoredAssetRecord | undefined;

  if (existing && existing.deletionStatus === 'active') {
    const updated: StoredAssetRecord = {
      ...existing,
      fileSizeBytes: params.fileSizeBytes ?? existing.fileSizeBytes,
      contentType: params.contentType || existing.contentType,
      referenceCount: Math.max(1, (existing.referenceCount || 1) + 1),
      updatedAt: now
    };
    store.setDoc(docKey, updated);
    return updated;
  }

  const record: StoredAssetRecord = {
    id: `ast_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    ownerId: params.ownerId,
    ownerEmail: params.ownerEmail,
    assetType: params.assetType,
    classroomId: params.classroomId,
    userId: params.userId,
    r2Bucket: params.r2Bucket || process.env.R2_BUCKET_NAME || '',
    r2ObjectKey: cleanKey,
    fileFormat: params.fileFormat,
    contentType: params.contentType,
    fileSizeBytes: params.fileSizeBytes || 0,
    referenceCount: 1,
    deletionStatus: 'active',
    createdAt: now,
    updatedAt: now
  };
  store.setDoc(docKey, record);
  return record;
}

/**
 * Counts active references across recordings, materials, and stored_assets to prevent
 * accidentally deleting a shared object that another resource still points to.
 */
export function countExternalReferences(
  store: AssetStoreLike,
  r2ObjectKey: string,
  excludeResourceId?: string
): number {
  const cleanKey = sanitizeR2Key(r2ObjectKey);
  if (!cleanKey) return 0;

  let refs = 0;

  // Recordings
  for (const { doc } of store.listByPrefix('classroom_recordings/')) {
    if (!doc || doc.isDeleted) continue;
    if (excludeResourceId && doc.id === excludeResourceId) continue;
    if (sanitizeR2Key(doc.r2ObjectKey || '') === cleanKey || sanitizeR2Key(doc.rawR2ObjectKey || '') === cleanKey) {
      refs++;
    }
  }

  // Classroom materials
  for (const { doc } of store.listByPrefix('classroom_materials/')) {
    if (!doc || doc.isDeleted) continue;
    if (excludeResourceId && doc.id === excludeResourceId) continue;
    const matKey = sanitizeR2Key(doc.r2ObjectKey || doc.fileUrl || '');
    if (matKey === cleanKey) refs++;
  }

  // User profile pictures
  for (const { doc } of store.listByPrefix('users/')) {
    if (!doc || doc.isDeleted) continue;
    if (excludeResourceId && (doc.id === excludeResourceId || doc.uid === excludeResourceId)) continue;
    const avatarKey = sanitizeR2Key(doc.photoR2Key || doc.photoURL || doc.avatarUrl || '');
    if (avatarKey === cleanKey) refs++;
  }

  return refs;
}

/**
 * Enqueues a durable deletion job in the asset registry + deletion queue.
 */
export function enqueueR2DeletionJob(
  store: AssetStoreLike,
  params: {
    r2ObjectKey: string;
    r2Bucket?: string;
    resourceType: string;
    resourceId?: string;
    classroomId?: string;
    requestedBy?: string;
  }
): R2DeletionJob {
  const cleanKey = sanitizeR2Key(params.r2ObjectKey);
  const now = new Date().toISOString();
  const assetDocKey = `stored_assets/${encodeURIComponent(cleanKey)}`;
  const asset = store.getDoc(assetDocKey) as StoredAssetRecord | undefined;

  if (asset) {
    store.setDoc(assetDocKey, {
      ...asset,
      deletionStatus: 'pending_deletion',
      updatedAt: now
    });
  }

  const job: R2DeletionJob = {
    id: `del_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    assetId: asset?.id,
    r2Bucket: params.r2Bucket || asset?.r2Bucket || process.env.R2_BUCKET_NAME || '',
    r2ObjectKey: cleanKey,
    resourceType: params.resourceType,
    resourceId: params.resourceId,
    classroomId: params.classroomId,
    requestedBy: params.requestedBy,
    status: 'pending',
    attempts: 0,
    maxAttempts: 5,
    verifiedDeleted: false,
    nextRetryAt: now,
    createdAt: now,
    updatedAt: now
  };
  store.setDoc(`r2_deletion_jobs/${job.id}`, job);
  return job;
}

/**
 * Executes a single R2 deletion job with shared-asset protection, R2 deletion verification,
 * and exponential backoff retry scheduling on transient errors.
 */
export async function processR2DeletionJob(
  store: AssetStoreLike,
  jobId: string,
  r2Ops: R2Ops
): Promise<R2DeletionJob | null> {
  const jobKey = `r2_deletion_jobs/${jobId}`;
  const job = store.getDoc(jobKey) as R2DeletionJob | undefined;
  if (!job || job.status === 'completed' || job.status === 'skipped_shared') return job || null;

  const now = new Date().toISOString();
  const cleanKey = sanitizeR2Key(job.r2ObjectKey);
  if (!cleanKey) {
    const invalid: R2DeletionJob = {
      ...job,
      status: 'completed',
      verifiedDeleted: true,
      completedAt: now,
      updatedAt: now
    };
    store.setDoc(jobKey, invalid);
    return invalid;
  }

  // Shared-asset guard: never delete if another active resource references this R2 key
  const remainingRefs = countExternalReferences(store, cleanKey, job.resourceId);
  if (remainingRefs > 0) {
    const skipped: R2DeletionJob = {
      ...job,
      status: 'skipped_shared',
      lastError: `Skipped physical deletion because ${remainingRefs} other active resource(s) still reference this object.`,
      completedAt: now,
      updatedAt: now
    };
    store.setDoc(jobKey, skipped);
    const assetDocKey = `stored_assets/${encodeURIComponent(cleanKey)}`;
    const asset = store.getDoc(assetDocKey) as StoredAssetRecord | undefined;
    if (asset) {
      store.setDoc(assetDocKey, {
        ...asset,
        referenceCount: remainingRefs,
        deletionStatus: 'active',
        updatedAt: now
      });
    }
    return skipped;
  }

  if (!r2Ops.isConfigured()) {
    const attempts = (job.attempts || 0) + 1;
    const retryDelayMs = Math.min(30 * 60_000, 30_000 * Math.pow(2, attempts - 1));
    const pending: R2DeletionJob = {
      ...job,
      status: 'failed',
      attempts,
      lastError: 'Cloudflare R2 is not configured on this server; deletion queued for retry.',
      nextRetryAt: new Date(Date.now() + retryDelayMs).toISOString(),
      updatedAt: now
    };
    store.setDoc(jobKey, pending);
    return pending;
  }

  const attempts = (job.attempts || 0) + 1;
  store.setDoc(jobKey, { ...job, status: 'processing', attempts, updatedAt: now });

  try {
    await r2Ops.deleteObject(cleanKey);
    // Verify the object is actually gone from R2
    const stillExists = await r2Ops.headObject(cleanKey).catch(() => null);
    if (stillExists) {
      throw new Error(`Object ${cleanKey} still exists in R2 after delete call.`);
    }

    const completed: R2DeletionJob = {
      ...job,
      status: 'completed',
      attempts,
      verifiedDeleted: true,
      lastError: undefined,
      completedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    store.setDoc(jobKey, completed);

    const assetDocKey = `stored_assets/${encodeURIComponent(cleanKey)}`;
    const asset = store.getDoc(assetDocKey) as StoredAssetRecord | undefined;
    if (asset) {
      store.setDoc(assetDocKey, {
        ...asset,
        referenceCount: 0,
        deletionStatus: 'deleted',
        deletedAt: completed.completedAt,
        updatedAt: completed.updatedAt
      });
    }
    return completed;
  } catch (err: any) {
    const retryDelayMs = Math.min(30 * 60_000, 15_000 * Math.pow(2, attempts - 1));
    const failed: R2DeletionJob = {
      ...job,
      status: 'failed',
      attempts,
      lastError: err?.message || 'R2 deletion failed.',
      nextRetryAt: new Date(Date.now() + retryDelayMs).toISOString(),
      verifiedDeleted: false,
      updatedAt: new Date().toISOString()
    };
    store.setDoc(jobKey, failed);

    const assetDocKey = `stored_assets/${encodeURIComponent(cleanKey)}`;
    const asset = store.getDoc(assetDocKey) as StoredAssetRecord | undefined;
    if (asset) {
      store.setDoc(assetDocKey, {
        ...asset,
        deletionStatus: 'failed',
        updatedAt: failed.updatedAt
      });
    }
    return failed;
  }
}

export async function processAllDueDeletionJobs(
  store: AssetStoreLike,
  r2Ops: R2Ops
): Promise<{ processed: number; completed: number; failed: number }> {
  const nowMs = Date.now();
  const entries = store.listByPrefix('r2_deletion_jobs/');
  let processed = 0;
  let completed = 0;
  let failed = 0;

  for (const { doc } of entries) {
    if (!doc) continue;
    if (doc.status !== 'pending' && doc.status !== 'failed') continue;
    if ((doc.attempts || 0) >= (doc.maxAttempts || 5)) continue;
    if (doc.nextRetryAt && new Date(doc.nextRetryAt).getTime() > nowMs) continue;

    processed++;
    const result = await processR2DeletionJob(store, doc.id, r2Ops);
    if (result?.status === 'completed' || result?.status === 'skipped_shared') completed++;
    else failed++;
  }

  return { processed, completed, failed };
}
