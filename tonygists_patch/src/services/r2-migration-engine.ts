import fs from 'fs';
import path from 'path';
import { uploadToR2, headR2Object, sanitizeObjectKey, isR2Configured, getR2Config } from './r2-service';
import type { R2MigrationItem, R2MigrationReport } from './r2-client';

const REPORT_FILE = path.join(process.cwd(), 'r2-migration-report.json');

let liveReport: R2MigrationReport = {
  totalDiscovered: 0,
  completed: 0,
  pending: 0,
  failed: 0,
  skipped: 0,
  totalBytes: 0,
  isRunning: false,
  items: [],
  errorLog: []
};

// Load previous report if exists
if (fs.existsSync(REPORT_FILE)) {
  try {
    liveReport = JSON.parse(fs.readFileSync(REPORT_FILE, 'utf-8'));
    liveReport.isRunning = false;
  } catch (err) {
    console.warn('Could not read existing migration report:', err);
  }
}

export function getMigrationReport(): R2MigrationReport {
  return liveReport;
}

export function saveMigrationReport() {
  try {
    fs.writeFileSync(REPORT_FILE, JSON.stringify(liveReport, null, 2));
  } catch (err) {
    console.error('Failed to write migration report to disk:', err);
  }
}

interface ScanTarget {
  collection: string;
  docId: string;
  field: string;
  category: string;
  subfolder: string;
  value: string;
}

/**
 * Scan database records in server_database.json (or Firestore) for files needing migration
 */
export function scanRecordsForMedia(dbDocs: Map<string, any>): ScanTarget[] {
  const targets: ScanTarget[] = [];

  for (const [key, docData] of dbDocs.entries()) {
    if (!docData || typeof docData !== 'object') continue;

    const [col, ...rest] = key.split('/');
    const docId = rest.join('/');

    // 1. Students collection
    if (col === 'students') {
      if (docData.passportPhoto && typeof docData.passportPhoto === 'string') {
        targets.push({
          collection: col,
          docId,
          field: 'passportPhoto',
          category: 'students',
          subfolder: 'profile',
          value: docData.passportPhoto
        });
      }
      if (docData.signature && typeof docData.signature === 'string') {
        targets.push({
          collection: col,
          docId,
          field: 'signature',
          category: 'students',
          subfolder: 'signature',
          value: docData.signature
        });
      }
    }

    // 2. Staff collection
    if (col === 'staff') {
      if (docData.passportPhoto && typeof docData.passportPhoto === 'string') {
        targets.push({
          collection: col,
          docId,
          field: 'passportPhoto',
          category: 'staff',
          subfolder: 'profile',
          value: docData.passportPhoto
        });
      }
      if (docData.profilePhoto && typeof docData.profilePhoto === 'string' && docData.profilePhoto !== docData.passportPhoto) {
        targets.push({
          collection: col,
          docId,
          field: 'profilePhoto',
          category: 'staff',
          subfolder: 'profile',
          value: docData.profilePhoto
        });
      }
      if (docData.profilePhotoUrl && typeof docData.profilePhotoUrl === 'string' && docData.profilePhotoUrl !== docData.passportPhoto) {
        targets.push({
          collection: col,
          docId,
          field: 'profilePhotoUrl',
          category: 'staff',
          subfolder: 'profile',
          value: docData.profilePhotoUrl
        });
      }
      if (docData.signature && typeof docData.signature === 'string') {
        targets.push({
          collection: col,
          docId,
          field: 'signature',
          category: 'staff',
          subfolder: 'signature',
          value: docData.signature
        });
      }
    }

    // 3. Users collection
    if (col === 'users') {
      if (docData.passportPhoto && typeof docData.passportPhoto === 'string') {
        targets.push({
          collection: col,
          docId,
          field: 'passportPhoto',
          category: 'users',
          subfolder: 'profile',
          value: docData.passportPhoto
        });
      }
      if (docData.signature && typeof docData.signature === 'string') {
        targets.push({
          collection: col,
          docId,
          field: 'signature',
          category: 'users',
          subfolder: 'signature',
          value: docData.signature
        });
      }
    }

    // 4. Schools collection
    if (col === 'schools') {
      if (docData.logo && typeof docData.logo === 'string') {
        targets.push({
          collection: col,
          docId,
          field: 'logo',
          category: 'schools',
          subfolder: 'logo',
          value: docData.logo
        });
      }
    }

    // 5. Certificates collection
    if (col === 'certificates') {
      if (docData.studentPassportPhoto && typeof docData.studentPassportPhoto === 'string') {
        targets.push({
          collection: col,
          docId,
          field: 'studentPassportPhoto',
          category: 'certificates',
          subfolder: 'student_photo',
          value: docData.studentPassportPhoto
        });
      }
      if (docData.studentSignature && typeof docData.studentSignature === 'string') {
        targets.push({
          collection: col,
          docId,
          field: 'studentSignature',
          category: 'certificates',
          subfolder: 'student_signature',
          value: docData.studentSignature
        });
      }
    }

    // 6. CBT Registrations
    if (col === 'cbt_registrations') {
      if (docData.passportPhoto && typeof docData.passportPhoto === 'string') {
        targets.push({
          collection: col,
          docId,
          field: 'passportPhoto',
          category: 'cbt_registrations',
          subfolder: 'passport',
          value: docData.passportPhoto
        });
      }
    }

    // 7. Submitted Questions
    if (col === 'submitted_questions') {
      if (docData.imageUrl && typeof docData.imageUrl === 'string') {
        targets.push({
          collection: col,
          docId,
          field: 'imageUrl',
          category: 'questions',
          subfolder: 'images',
          value: docData.imageUrl
        });
      }
      if (docData.pdfUrl && typeof docData.pdfUrl === 'string') {
        targets.push({
          collection: col,
          docId,
          field: 'pdfUrl',
          category: 'questions',
          subfolder: 'documents',
          value: docData.pdfUrl
        });
      }
    }

    // 8. Staff Leaves
    if (col === 'leave_requests') {
      if (docData.supportingDocumentUrl && typeof docData.supportingDocumentUrl === 'string') {
        targets.push({
          collection: col,
          docId,
          field: 'supportingDocumentUrl',
          category: 'staff_leaves',
          subfolder: 'documents',
          value: docData.supportingDocumentUrl
        });
      }
    }
  }

  return targets;
}

/**
 * Execute the zero-data-loss migration of all detected file targets to Cloudflare R2
 */
export async function runZeroLossR2Migration(
  dbDocs: Map<string, any>,
  saveDbToDisk: () => void,
  options?: { retryFailedOnly?: boolean; dryRun?: boolean }
): Promise<R2MigrationReport> {
  if (liveReport.isRunning) {
    return liveReport;
  }

  liveReport.isRunning = true;
  liveReport.startedAt = new Date().toISOString();
  liveReport.errorLog = liveReport.errorLog || [];

  try {
    const targets = scanRecordsForMedia(dbDocs);
    liveReport.totalDiscovered = targets.length;

    console.log(`[R2 MIGRATION] Found ${targets.length} candidates for Cloudflare R2 migration.`);

    for (const target of targets) {
      const itemId = `${target.collection}_${target.docId}_${target.field}`;
      let item = liveReport.items.find((i) => i.id === itemId);

      if (!item) {
        item = {
          id: itemId,
          collection: target.collection,
          docId: target.docId,
          fieldName: target.field,
          sourceType: target.value.startsWith('data:')
            ? 'base64'
            : target.value.includes('firebasestorage')
            ? 'firebase-storage'
            : 'local-url',
          originalPathOrSnippet: target.value.substring(0, 80),
          status: 'pending'
        };
        liveReport.items.push(item);
      }

      // Check if already completed and valid
      if (item.status === 'completed' && !options?.retryFailedOnly) {
        liveReport.skipped++;
        continue;
      }

      // If already an R2 URL in the database document, mark completed
      if (target.value.startsWith('/api/r2/file/')) {
        item.status = 'completed';
        item.downloadUrl = target.value;
        liveReport.completed++;
        continue;
      }

      item.status = 'migrating';

      try {
        let buffer: Buffer | null = null;
        let contentType = 'application/octet-stream';
        let originalFileName = `${target.field}.bin`;

        // 1. Handle Base64 Data URLs
        if (target.value.startsWith('data:')) {
          const match = target.value.match(/^data:([^;]+);base64,(.+)$/);
          if (match) {
            contentType = match[1];
            buffer = Buffer.from(match[2], 'base64');
            const ext = contentType.includes('png')
              ? '.png'
              : contentType.includes('jpeg') || contentType.includes('jpg')
              ? '.jpg'
              : contentType.includes('pdf')
              ? '.pdf'
              : '.bin';
            originalFileName = `${target.field}${ext}`;
          }
        } else if (target.value.startsWith('/uploads/')) {
          // 2. Handle Local Uploads Directory
          const localPath = path.join(process.cwd(), target.value);
          if (fs.existsSync(localPath)) {
            buffer = fs.readFileSync(localPath);
            originalFileName = path.basename(localPath);
            contentType = originalFileName.endsWith('.png')
              ? 'image/png'
              : originalFileName.endsWith('.jpg') || originalFileName.endsWith('.jpeg')
              ? 'image/jpeg'
              : originalFileName.endsWith('.pdf')
              ? 'application/pdf'
              : 'application/octet-stream';
          }
        } else if (target.value.startsWith('http://') || target.value.startsWith('https://')) {
          // 3. Handle Firebase Storage or remote HTTP URLs
          try {
            const res = await fetch(target.value);
            if (res.ok) {
              const arrayBuf = await res.arrayBuffer();
              buffer = Buffer.from(arrayBuf);
              contentType = res.headers.get('content-type') || contentType;
              originalFileName = `${target.field}_${Date.now()}`;
            } else {
              throw new Error(`Remote source responded with status ${res.status}`);
            }
          } catch (fetchErr: any) {
            console.warn(`[R2 MIGRATION] Could not fetch remote URL for ${itemId}:`, fetchErr.message);
          }
        }

        if (!buffer || buffer.length === 0) {
          item.status = 'skipped';
          item.error = 'No accessible source file bytes could be extracted';
          liveReport.skipped++;
          continue;
        }

        // Generate clean R2 object key
        const objectKey = sanitizeObjectKey(
          target.category,
          target.docId,
          target.subfolder,
          originalFileName
        );

        if (options?.dryRun) {
          item.status = 'completed';
          item.objectKey = objectKey;
          item.size = buffer.length;
          liveReport.completed++;
          continue;
        }

        // Upload to Cloudflare R2
        const uploadResult = await uploadToR2({
          buffer,
          key: objectKey,
          contentType,
          fileName: originalFileName,
          uploadedBy: 'system-migration',
          metadata: {
            'migrated-from-collection': target.collection,
            'migrated-from-docid': target.docId,
            'migrated-field': target.field
          }
        });

        // Verify upload in R2
        const headCheck = await headR2Object(objectKey);
        if (!headCheck || headCheck.size === 0) {
          throw new Error('Upload verification failed: R2 object head check returned null or 0 bytes.');
        }

        // Update Firestore document record safely
        const docKey = `${target.collection}/${target.docId}`;
        const docData = dbDocs.get(docKey);
        if (docData) {
          // Backup original value in record to ensure zero data loss
          if (!docData[`_legacy_${target.field}`]) {
            docData[`_legacy_${target.field}`] = target.value;
          }

          // Replace field with safe R2 download URL
          docData[target.field] = uploadResult.downloadUrl;

          // Store standard R2 metadata in Firestore record
          docData[`${target.field}Metadata`] = {
            storageProvider: uploadResult.storageProvider,
            objectKey: uploadResult.objectKey,
            fileName: uploadResult.fileName,
            contentType: uploadResult.contentType,
            size: uploadResult.size,
            uploadedAt: uploadResult.uploadedAt,
            uploadedBy: 'system-migration',
            downloadUrl: uploadResult.downloadUrl
          };

          dbDocs.set(docKey, docData);
        }

        item.status = 'completed';
        item.objectKey = objectKey;
        item.downloadUrl = uploadResult.downloadUrl;
        item.size = buffer.length;
        item.migratedAt = new Date().toISOString();
        item.error = undefined;

        liveReport.completed++;
        liveReport.totalBytes += buffer.length;
      } catch (err: any) {
        console.error(`[R2 MIGRATION ERROR] Failed on ${itemId}:`, err);
        item.status = 'failed';
        item.error = err.message || String(err);
        liveReport.failed++;
        liveReport.errorLog?.push(`[${new Date().toISOString()}] ${itemId}: ${err.message}`);
      }
    }

    // Persist updated database records to disk
    saveDbToDisk();
  } catch (globalErr: any) {
    console.error('[R2 MIGRATION GLOBAL ERROR]', globalErr);
    liveReport.errorLog?.push(`[${new Date().toISOString()}] GLOBAL ERROR: ${globalErr.message}`);
  } finally {
    liveReport.isRunning = false;
    liveReport.finishedAt = new Date().toISOString();
    saveMigrationReport();
  }

  return liveReport;
}

/**
 * Administrator-controlled cleanup: Purges historical base64 strings and legacy storage backups from Firestore records after R2 migration is verified
 */
export function cleanupLegacyStorageFields(
  dbDocs: Map<string, any>,
  saveDbToDisk: () => void
): { cleanedCount: number; purgedKeys: string[] } {
  let cleanedCount = 0;
  const purgedKeys: string[] = [];

  for (const [key, docData] of dbDocs.entries()) {
    if (!docData || typeof docData !== 'object') continue;

    let modified = false;
    for (const field of Object.keys(docData)) {
      if (field.startsWith('_legacy_')) {
        delete docData[field];
        modified = true;
        purgedKeys.push(`${key}.${field}`);
      }
    }

    if (modified) {
      cleanedCount++;
      dbDocs.set(key, docData);
    }
  }

  if (cleanedCount > 0) {
    saveDbToDisk();
  }

  return { cleanedCount, purgedKeys };
}

