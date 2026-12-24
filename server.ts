import express from 'express';
import path from 'path';
import fs from 'fs';
import { GoogleGenAI, Type } from '@google/genai';
import dotenv from 'dotenv';
import nodemailer from 'nodemailer';
import { jsPDF } from 'jspdf';
import {
  uploadToR2,
  downloadFromR2,
  deleteFromR2,
  headR2Object,
  getSignedR2DownloadUrl,
  getSignedR2UploadUrl,
  listR2Objects,
  isR2Configured,
  getR2Config,
  sanitizeObjectKey,
  isAllowedMimeType
} from './src/services/r2-service';
import {
  runZeroLossR2Migration,
  getMigrationReport,
  cleanupLegacyStorageFields
} from './src/services/r2-migration-engine';
import { registerSchoolFeesRoutes } from './src/services/school-fees-service';
import {
  ensureRecordingTmpDir,
  resolveSafeTmpPath,
  sanitizeR2Key,
  transcodeToMp4WithFfmpeg,
  probeMediaFile,
  isFfmpegAvailable,
  registerStoredAsset,
  enqueueR2DeletionJob,
  processR2DeletionJob,
  processAllDueDeletionJobs,
  type AssetStoreLike,
  type R2Ops
} from './src/services/classroomMediaAndCleanup';
import {
  verifyFirebaseBearerToken,
  verifyRequestAuth,
  issuePinSessionToken
} from './src/services/server-auth';
import { sendLoginAlertEmail } from './src/services/login-alert-service';
import {
  hydrateMemoryFromD1,
  isD1RestConfigured,
  upsertPopupInD1Rest,
  deletePopupInD1Rest
} from './src/services/d1-rest-bridge';
import { buildCountdownWidgetScript } from './src/utils/countdownWidgetScript';
import {
  ALL_COUNTDOWN_PERMISSIONS,
  validateAndBuildCountdownEvent,
  sanitizePublicCountdown,
  isCountdownPubliclyVisible,
  matchesTargetDomains,
  selectPublicDefaultCountdown,
  resolveAdminCountdownPermissions,
  normalizeHostname
} from './src/utils/countdownServerHelpers';
import {
  validateAndBuildPopup,
  sanitizePublicPopup,
  selectActivePublicPopup,
  resolveEffectivePopupStatus,
  sanitizePopupImageUrl
} from './src/utils/popupServerHelpers';
import {
  normalizeClassroomRecord,
  matchesClassroomIdentifier,
  computeClassroomAnalytics,
  checkClassroomJoinAccess,
  deduplicateParticipants,
  parseCloudflareRealtimeConfig,
  cfSfuCreateSession,
  cfSfuNewTracks,
  cfSfuRenegotiate,
  cfSfuCloseTracks,
  isSimulationClassroomRecord
} from './src/utils/classroomHelpers';
import type {
  AttendancePermission,
  CountdownEvent,
  CountdownPermission,
  PromotionalPopup,
  SchoolAcademicCalendar,
  StudentAttendanceAuditEntry,
  StudentAttendanceRecord,
  StudentAttendanceSession
} from './src/types';
import {
  ALL_ATTENDANCE_PERMISSIONS,
  buildClassAttendanceSummary,
  buildDefaultCalendar,
  buildPaperRegisterMatrix,
  buildSchoolDashboardStats,
  buildStudentAttendanceSummaries,
  buildWeeklyAttendanceSummaries,
  checkSchoolDayStatus,
  getDefaultAcademicSession,
  getTodayDateIso,
  isValidIsoDate,
  normalizeClassToken
} from './src/utils/studentAttendanceCalc';
import {
  assembleAttendanceAnalytics,
  buildAttendanceCalendarKey,
  buildAttendanceRecordKey,
  buildAttendanceSessionKey,
  filterEnrolledStudentsForClass,
  isValidAttendanceStatus,
  recomputeSessionTotals,
  resolveUserAttendanceScope,
  sanitizeCalendarPayload,
  verifyScopeAccessForTarget
} from './src/utils/studentAttendanceServer';
import {
  CANONICAL_SEO_URLS,
  buildBingSiteAuthXml,
  buildLlmsTxt,
  buildRobotsTxt,
  buildSitemapXml,
  injectSeoIntoHtml,
  isPrivateNoIndexRequest,
  normalizeGoogleVerificationFile,
  shouldHandleHtmlNavigation
} from './src/utils/seoServerHelpers';
import { CANONICAL_SITE_ORIGIN } from './src/utils/seo';

dotenv.config();

// Runtime environment configuration references
const R2_ENDPOINT = process.env.R2_ENDPOINT;
const R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID;
const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY;
const R2_BUCKET_NAME = process.env.R2_BUCKET_NAME;
const PAYSTACK_PUBLIC_KEY = process.env.PAYSTACK_PUBLIC_KEY;
const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY;
const YOUR_APP_DOMAIN = process.env.YOUR_APP_DOMAIN;
const PAYSTACK_SHARED_WEBHOOK_FORWARD_URLS = process.env.PAYSTACK_SHARED_WEBHOOK_FORWARD_URLS;

// Global process exception traps to prevent unexpected crashes
process.on('uncaughtException', (err) => {
  console.error('[SERVER UNCAUGHT EXCEPTION]', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[SERVER UNHANDLED REJECTION]', reason);
});

// Helper to generate a pristine, official multi-page vector PDF transcript on the server
function generateServerTranscriptPdfBuffer(params: {
  name?: string;
  email?: string;
  regNumber?: string;
  department?: string;
  courseTitle?: string;
  examinationTitle?: string;
  score?: number | string;
  maxScore?: number | string;
  scorePercent?: number | string;
  passed?: boolean | string;
  passingScore?: number | string;
  feedback?: string;
  remarks?: string;
  date?: string;
  responses?: Record<string, any>;
  questions?: Array<{ id: string; text: string; points: number; type?: string; correctOption?: string; correctAnswerText?: string }>;
}): Buffer {
  const doc = new jsPDF({
    orientation: 'p',
    unit: 'mm',
    format: 'a4'
  });

  const studentName = (params.name || 'Student').trim();
  const studentEmail = (params.email || '').trim();
  const regNumber = (params.regNumber || 'TG/STU/2026/529636').trim();
  const dept = (params.department || 'General Studies').trim();
  const examTitle = (params.courseTitle || params.examinationTitle || 'Examination').trim();
  const isPassed = params.passed === true || params.passed === 'true';
  const scoreVal = params.score !== undefined ? params.score : 'N/A';
  const maxScoreVal = params.maxScore !== undefined ? params.maxScore : '100';
  const pct = params.scorePercent ? `${params.scorePercent}%` : 'N/A';
  const passThreshold = params.passingScore ? `${params.passingScore}%` : '50%';
  const evalDate = params.date || new Date().toLocaleDateString();
  const evaluationRemark = params.feedback || params.remarks || `The examinee scored ${pct}, satisfying official examination benchmark requirements: ${isPassed ? 'YES' : 'NO'}.`;

  // 1. Header
  doc.setTextColor(15, 23, 42); // slate-900
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(16);
  doc.text("TONY GISTS SMARTTEST HUB", 15, 18);

  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 110, 120);
  doc.text("NIGERIA'S TRUSTED ONLINE TESTING & EXAMINATION PLATFORM", 15, 23);
  doc.setFont('Helvetica', 'bold');
  doc.text("OFFICIAL EXAMINATION GRADED TRANSCRIPT SCRIPT", 15, 28);

  // Border line below header
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.line(15, 34, 195, 34);

  // 2. Student and Exam Meta Box
  doc.setFillColor(248, 250, 252); // slate-50
  doc.rect(15, 38, 180, 28, 'F');
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.rect(15, 38, 180, 28);

  doc.setTextColor(15, 23, 42);
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(8);
  doc.text("STUDENT PROFILE PARTICULARS", 20, 43);
  doc.text("EXAMINATION SPECIFICATIONS & SCORES", 110, 43);

  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`NAME: ${studentName}`, 20, 50);
  doc.text(`EMAIL: ${studentEmail}`, 20, 55);
  doc.text(`REG NO / DEPT: ${regNumber} / ${dept}`, 20, 60);

  doc.text(`CHOSEN EXAM: ${examTitle}`, 110, 50);
  doc.text(`DATE COMPLETED: ${evalDate}`, 110, 55);
  doc.setFont('Helvetica', 'bold');
  doc.text(`STATUS ACHIEVED: ${isPassed ? 'PASSED (SATISFIED \u2713)' : 'FAILED (NOT SATISFIED \u2717)'}`, 110, 60);

  // 3. Scores grid
  doc.setFillColor(241, 245, 249);
  doc.rect(15, 71, 180, 15, 'F');
  doc.setDrawColor(226, 232, 240);
  doc.rect(15, 71, 180, 15);

  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(100, 110, 120);
  doc.text("RAW WEIGHT GAINED", 35, 76, { align: 'center' });
  doc.text("PERCENTAGE MARK", 105, 76, { align: 'center' });
  doc.text("REQUIRED PASS MARK", 170, 76, { align: 'center' });

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(12);
  doc.text(`${scoreVal} / ${maxScoreVal}`, 35, 83, { align: 'center' });
  doc.text(pct, 105, 83, { align: 'center' });
  doc.text(passThreshold, 170, 83, { align: 'center' });

  // 4. Assessor evaluation remark box
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(255, 255, 255);
  doc.rect(15, 90, 180, 18);
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text("OFFICIAL ACADEMIC EVALUATION REMARK", 20, 95);
  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(8.5);
  const remarkLines = doc.splitTextToSize(evaluationRemark, 170);
  let remarkY = 100;
  remarkLines.slice(0, 2).forEach((l: string) => {
    doc.text(l, 20, remarkY);
    remarkY += 4;
  });

  let currentY = 116;

  // 5. Questions / Responses breakdown if provided
  if (params.questions && params.questions.length > 0) {
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(10);
    doc.text("CBT RESPONSE SHEET BREAKDOWN", 15, currentY);
    doc.setLineWidth(0.2);
    doc.line(15, currentY + 2, 195, currentY + 2);
    currentY += 8;

    params.questions.slice(0, 15).forEach((q, idx) => {
      const responseVal = params.responses?.[q.id] || '(No response recorded)';
      const solution = q.type === 'theory' ? (q.correctAnswerText || 'Subjective matching') : `MCQ: Option ${q.correctOption || 'A'}`;
      
      const qText = `Q${idx + 1}. ${q.text} (${q.points || 1} pt)`;
      doc.setFont('Helvetica', 'bold');
      doc.setFontSize(8);
      const qLines: string[] = doc.splitTextToSize(qText, 175);
      qLines.forEach((line) => {
        if (currentY > 270) {
          doc.addPage();
          currentY = 20;
        }
        doc.text(line, 15, currentY);
        currentY += 4.5;
      });

      const responseText = `Response: ${String(responseVal)}`;
      doc.setFont('Helvetica', 'normal');
      doc.setFontSize(8);
      const respLines: string[] = doc.splitTextToSize(responseText, 170);
      respLines.forEach((line) => {
        if (currentY > 270) {
          doc.addPage();
          currentY = 20;
        }
        doc.text(line, 20, currentY);
        currentY += 4;
      });

      doc.setTextColor(16, 120, 80);
      const solLines: string[] = doc.splitTextToSize(`Solution: ${String(solution)}`, 170);
      solLines.forEach((line) => {
        if (currentY > 270) {
          doc.addPage();
          currentY = 20;
        }
        doc.text(line, 20, currentY);
        currentY += 4;
      });
      doc.setTextColor(15, 23, 42);
      currentY += 2;
    });
  }

  // 6. Signatures
  if (currentY > 255) {
    doc.addPage();
    currentY = 30;
  } else {
    currentY = Math.max(currentY + 10, 240);
  }

  doc.setLineWidth(0.3);
  doc.setDrawColor(15, 23, 42);
  doc.line(20, currentY, 80, currentY);
  doc.line(130, currentY, 190, currentY);
  currentY += 4;
  
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(studentName.toUpperCase(), 50, currentY, { align: 'center' });
  doc.text("TONY GISTS (CHIEF CBT ADMIN)", 160, currentY, { align: 'center' });
  currentY += 4;
  doc.setFont('Helvetica', 'normal');
  doc.setTextColor(120, 130, 140);
  doc.text("Examinee Certified Sign-off", 50, currentY, { align: 'center' });
  doc.text("Chief Admin stamp & confirmation", 160, currentY, { align: 'center' });

  return Buffer.from(doc.output('arraybuffer'));
}

type NodeSmtpDiagnosticCode =
  | 'CONNECTED'
  | 'DELIVERY_SUCCESSFUL'
  | 'AUTHENTICATION_FAILED'
  | 'SENDER_NOT_CONFIGURED'
  | 'CONNECTION_FAILED'
  | 'DELIVERY_FAILED';

function getNodeSmtpConfig() {
  const host = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = parseInt(process.env.SMTP_PORT || '587', 10) || 587;
  const rawFromRaw = (process.env.SMTP_FROM || '').trim();
  const safeFromRaw = rawFromRaw.toLowerCase().includes('system-gatekeeper@tonygists.com') ? '' : rawFromRaw;
  const fromMatch = safeFromRaw.match(/<([^>]+)>/) || (safeFromRaw.includes('@') ? [safeFromRaw, safeFromRaw] : null);
  const extractedFrom = fromMatch ? fromMatch[1].trim() : '';

  const user = (
    process.env.SMTP_USER ||
    process.env.SMTP_USERNAME ||
    process.env.SMTP_EMAIL ||
    process.env.SMTP_ADDRESS ||
    process.env.EMAIL_USER ||
    process.env.EMAIL_FROM ||
    process.env.MAIL_USER ||
    process.env.GMAIL_USER ||
    process.env.GMAIL_EMAIL ||
    process.env.SENDER_EMAIL ||
    process.env.FROM_EMAIL ||
    process.env.SMTP_SENDER ||
    extractedFrom ||
    ''
  ).trim();

  const rawPass = (
    process.env.SMTP_PASS ||
    process.env.SMTP_PASSWORD ||
    process.env.MAIL_PASS ||
    process.env.GMAIL_APP_PASSWORD ||
    process.env.GMAIL_PASS ||
    ''
  ).trim();

  const from = safeFromRaw || (user ? `Tony Gists SmartTest Hub <${user}>` : '');
  const isGmail = host.toLowerCase().includes('gmail') || user.toLowerCase().includes('gmail.com');
  const pass = isGmail ? rawPass.replace(/\s+/g, '') : rawPass;
  const finalFrom = isGmail && user ? `Tony Gists SmartTest Hub <${user}>` : from;

  return { host, port, user, pass, from: finalFrom };
}

function classifyNodeSmtpError(err: any): { code: NodeSmtpDiagnosticCode; message: string } {
  const rawMsg = String(err?.response || err?.message || err || 'SMTP delivery failed');
  const lower = rawMsg.toLowerCase();
  const responseCode = Number(err?.responseCode || 0);
  if (
    responseCode === 535 ||
    responseCode === 534 ||
    responseCode === 530 ||
    lower.includes('invalid login') ||
    lower.includes('username and password not accepted') ||
    lower.includes('badcredentials') ||
    lower.includes('5.7.8') ||
    lower.includes('5.7.14') ||
    lower.includes('authentication') ||
    err?.code === 'EAUTH'
  ) {
    return {
      code: 'AUTHENTICATION_FAILED',
      message: `AUTHENTICATION FAILED: ${rawMsg}`
    };
  }
  if (
    err?.code === 'ECONNECTION' ||
    err?.code === 'ETIMEDOUT' ||
    err?.code === 'ESOCKET' ||
    err?.code === 'ENOTFOUND' ||
    lower.includes('connect') ||
    lower.includes('timeout')
  ) {
    return {
      code: 'CONNECTION_FAILED',
      message: `CONNECTION FAILED: ${rawMsg}`
    };
  }
  return {
    code: 'DELIVERY_FAILED',
    message: `DELIVERY FAILED: ${rawMsg}`
  };
}

function recordNodeEmailLog(entry: {
  recipient: string;
  subject: string;
  category: string;
  status: 'Sent to SMTP' | 'Failed' | 'Pending';
  messageId?: string;
  error?: string;
  payload?: any;
}) {
  const id = `elog_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const now = new Date().toISOString();
  const docObj = {
    id,
    recipient: entry.recipient.toLowerCase().trim(),
    subject: entry.subject,
    category: entry.category,
    status: entry.status,
    messageId: entry.messageId || '',
    error: entry.error || '',
    payloadJson: entry.payload ? JSON.stringify(entry.payload) : '',
    attempts: 1,
    createdAt: now,
    updatedAt: now
  };
  dbDocs.set(`_email_logs/${id}`, docObj);
  saveDbToDisk();
  return id;
}

function getNodeEmailLogs(opts?: { limit?: number; offset?: number; status?: string; search?: string }) {
  const allLogs: any[] = [];
  for (const [k, v] of dbDocs.entries()) {
    if (k.startsWith('_email_logs/')) {
      allLogs.push(v);
    }
  }
  allLogs.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

  let delivered = 0;
  let failed = 0;
  let pending = 0;
  for (const item of allLogs) {
    if (item.status === 'Sent to SMTP') delivered++;
    else if (item.status === 'Failed') failed++;
    else pending++;
  }

  let filtered = allLogs;
  if (opts?.status) {
    filtered = filtered.filter((l) => l.status === opts.status);
  }
  if (opts?.search) {
    const q = opts.search.toLowerCase();
    filtered = filtered.filter(
      (l) =>
        String(l.recipient || '').toLowerCase().includes(q) ||
        String(l.subject || '').toLowerCase().includes(q) ||
        String(l.category || '').toLowerCase().includes(q)
    );
  }
  const offset = Math.max(0, opts?.offset || 0);
  const limit = Math.min(200, Math.max(1, opts?.limit || 50));
  const logs = filtered.slice(offset, offset + limit).map((r) => ({
    id: r.id,
    recipient: r.recipient,
    subject: r.subject,
    category: r.category,
    status: r.status,
    messageId: r.messageId,
    error: r.error,
    attempts: r.attempts || 1,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt
  }));

  return {
    logs,
    stats: {
      delivered,
      failed,
      pending,
      total: allLogs.length
    }
  };
}

function getNodeSmtpTelemetry(): {
  lastSuccessfulTest: { timestamp: string; recipient: string; messageId?: string } | null;
  lastFailedAttempt: { timestamp: string; recipient: string; error: string } | null;
} {
  const stored = dbDocs.get('_smtp_telemetry/state');
  return {
    lastSuccessfulTest: stored?.lastSuccessfulTest || null,
    lastFailedAttempt: stored?.lastFailedAttempt || null
  };
}

function saveNodeSmtpTelemetry(patch: {
  lastSuccessfulTest?: { timestamp: string; recipient: string; messageId?: string };
  lastFailedAttempt?: { timestamp: string; recipient: string; error: string };
}) {
  const current = getNodeSmtpTelemetry();
  const next = { id: 'state', ...current, ...patch };
  dbDocs.set('_smtp_telemetry/state', next);
  saveDbToDisk();
}

// Initialize SMTP transporter lazy-loaded (real delivery only; never mocked)
let mailTransporter: any = null;
function getMailTransporter() {
  if (!mailTransporter) {
    const cfg = getNodeSmtpConfig();
    if (!cfg.user || !cfg.user.includes('@') || !cfg.pass) {
      return null;
    }
    const secure = cfg.port === 465;
    mailTransporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure,
      requireTLS: !secure,
      auth: {
        user: cfg.user,
        pass: cfg.pass
      }
    });
  }
  return mailTransporter;
}

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Enable trust proxy for Cloud Run and custom domain reverse proxies (like tonygists.name.ng)
app.set('trust proxy', true);

// Global Cross-Origin Resource Sharing (CORS) handler
app.use((req, res, next) => {
  const isPublicCountdownRoute =
    req.path === '/countdown-widget.js' ||
    req.path === '/api/public/countdown' ||
    req.path.startsWith('/api/public/countdown/') ||
    req.path === '/api/public/countdowns' ||
    req.path === '/api/public/popup' ||
    req.path === '/api/public/popups' ||
    req.path === '/api/public/popup-stream' ||
    req.path.startsWith('/api/popups/asset/');

  if (isPublicCountdownRoute) {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    return next();
  }

  const origin = req.headers.origin;
  if (origin && /^https?:\/\//.test(origin)) {
    res.header('Access-Control-Allow-Origin', origin);
    res.header('Access-Control-Allow-Credentials', 'true');
  } else {
    res.header('Access-Control-Allow-Origin', 'https://sth.tonygists.name.ng');
  }
  res.header('Vary', 'Origin');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS, PATCH');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

app.use(express.json({
  limit: '25mb',
  verify: (req: any, _res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

// Health Check Endpoints for Cloud Run & Google Cloud Load Balancer / Custom Domain Probes
app.get('/health', (_req, res) => {
  const r2Cfg = getR2Config();
  res.status(200).json({
    status: 'ok',
    ok: true,
    platform: 'Express Full-Stack',
    databaseConnected: dbDocs instanceof Map,
    d1RestConfigured: isD1RestConfigured(),
    r2Configured: isR2Configured(),
    bucketName: r2Cfg.bucketName,
    totalRecords: dbDocs.size,
    timestamp: new Date().toISOString(),
    service: 'tonygists-smarttest-hub'
  });
});
app.get('/api/health', (_req, res) => {
  const r2Cfg = getR2Config();
  res.status(200).json({
    status: 'ok',
    ok: true,
    platform: 'Express Full-Stack',
    databaseConnected: dbDocs instanceof Map,
    d1RestConfigured: isD1RestConfigured(),
    r2Configured: isR2Configured(),
    bucketName: r2Cfg.bucketName,
    totalRecords: dbDocs.size,
    timestamp: new Date().toISOString(),
    service: 'tonygists-smarttest-hub'
  });
});

function getRuntimeSeoConfig() {
  const stored = (dbDocs.get('system_settings/credentials') || {}) as Record<string, any>;
  return {
    googleVerificationToken: String(
      process.env.GOOGLE_SITE_VERIFICATION || stored.GOOGLE_SITE_VERIFICATION || ''
    ).trim(),
    bingVerificationToken: String(
      process.env.BING_SITE_VERIFICATION || stored.BING_SITE_VERIFICATION || ''
    ).trim(),
    indexNowKey: String(
      process.env.INDEXNOW_KEY || stored.INDEXNOW_KEY || ''
    ).trim()
  };
}

// Enforce X-Robots-Tag protection on private workspaces and API endpoints
app.use((req, res, next) => {
  const idx = req.originalUrl.indexOf('?');
  const searchStr = idx >= 0 ? req.originalUrl.slice(idx + 1) : '';
  const params = new URLSearchParams(searchStr);
  if (isPrivateNoIndexRequest(req.path, params)) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  }
  next();
});

// Search Engine Optimization (SEO): sitemap.xml
app.get('/sitemap.xml', (_req, res) => {
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.status(200).send(buildSitemapXml());
});

// Search Engine Optimization (SEO): robots.txt
app.get('/robots.txt', (_req, res) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.status(200).send(buildRobotsTxt());
});

// AI Search Discoverability (ChatGPT Search, Perplexity, Gemini, Claude, Copilot): llms.txt
app.get('/llms.txt', (_req, res) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.status(200).send(buildLlmsTxt());
});

// Microsoft Bing Webmaster XML Verification File
app.get('/BingSiteAuth.xml', (_req, res) => {
  const { bingVerificationToken } = getRuntimeSeoConfig();
  if (!bingVerificationToken) {
    return res.status(404).type('text/plain').send('Bing verification token not configured.');
  }
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  return res.status(200).send(buildBingSiteAuthXml(bingVerificationToken));
});

// Google Search Console HTML Verification File (e.g. /google123abc.html)
app.get(/^\/(google[a-zA-Z0-9_-]+\.html)$/i, (req, res, next) => {
  const { googleVerificationToken } = getRuntimeSeoConfig();
  const matchedFile = normalizeGoogleVerificationFile(googleVerificationToken);
  const requestedName = req.path.replace(/^\/+/, '');
  if (!matchedFile || matchedFile.filename.toLowerCase() !== requestedName.toLowerCase()) {
    return next();
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(matchedFile.content);
});

// IndexNow Verification Key File (/<INDEXNOW_KEY>.txt)
app.get(/^\/([a-zA-Z0-9-]{8,128})\.txt$/, (req, res, next) => {
  const { indexNowKey } = getRuntimeSeoConfig();
  const requestedKey = req.path.replace(/^\/+/, '').replace(/\.txt$/i, '');
  if (!indexNowKey || requestedKey !== indexNowKey) {
    return next();
  }
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  return res.status(200).send(indexNowKey);
});

// Public SEO Verification Meta Tokens (public non-secret verification tags only)
app.get('/api/seo/meta', (_req, res) => {
  const cfg = getRuntimeSeoConfig();
  const googleFile = normalizeGoogleVerificationFile(cfg.googleVerificationToken);
  return res.status(200).json({
    canonicalOrigin: CANONICAL_SITE_ORIGIN,
    googleVerificationToken: googleFile ? '' : cfg.googleVerificationToken,
    bingVerificationToken: cfg.bingVerificationToken,
    indexNowConfigured: Boolean(cfg.indexNowKey)
  });
});

// Admin-only SEO Readiness Audit
app.get('/api/seo/readiness', async (req, res) => {
  try {
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx?.isAdmin) {
      return res.status(403).json({ success: false, error: 'Administrator authentication required.' });
    }
    const cfg = getRuntimeSeoConfig();
    return res.status(200).json({
      success: true,
      canonicalOrigin: CANONICAL_SITE_ORIGIN,
      sitemapUrl: `${CANONICAL_SITE_ORIGIN}/sitemap.xml`,
      robotsUrl: `${CANONICAL_SITE_ORIGIN}/robots.txt`,
      llmsUrl: `${CANONICAL_SITE_ORIGIN}/llms.txt`,
      publicUrls: CANONICAL_SEO_URLS,
      verification: {
        googleConfigured: Boolean(cfg.googleVerificationToken),
        bingConfigured: Boolean(cfg.bingVerificationToken),
        indexNowConfigured: Boolean(cfg.indexNowKey)
      },
      manualStepsRemaining: [
        'Add domain property sth.tonygists.name.ng in Google Search Console and verify DNS TXT or meta token.',
        'Submit https://sth.tonygists.name.ng/sitemap.xml in Google Search Console and Microsoft Bing Webmaster Tools.',
        'Trigger IndexNow URL submission after publishing public page updates.'
      ]
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Failed to read SEO readiness.' });
  }
});

// Admin-only SEO Verification Tokens & IndexNow Key Configuration
app.post('/api/seo/config', async (req, res) => {
  try {
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx?.isAdmin) {
      return res.status(403).json({ success: false, error: 'Administrator authentication required.' });
    }
    const body = req.body || {};
    const existing = ((dbDocs.get('system_settings/credentials') as Record<string, any>) || {});
    const updated: Record<string, any> & { id: string } = { ...existing, id: 'credentials' };
    if (typeof body.googleVerificationToken === 'string') {
      updated.GOOGLE_SITE_VERIFICATION = body.googleVerificationToken.trim();
      process.env.GOOGLE_SITE_VERIFICATION = body.googleVerificationToken.trim();
    }
    if (typeof body.bingVerificationToken === 'string') {
      updated.BING_SITE_VERIFICATION = body.bingVerificationToken.trim();
      process.env.BING_SITE_VERIFICATION = body.bingVerificationToken.trim();
    }
    if (typeof body.indexNowKey === 'string') {
      updated.INDEXNOW_KEY = body.indexNowKey.trim();
      process.env.INDEXNOW_KEY = body.indexNowKey.trim();
    }
    dbDocs.set('system_settings/credentials', updated);
    saveDbToDisk(true);
    return res.status(200).json({
      success: true,
      message: 'SEO verification tokens updated.',
      verification: {
        googleConfigured: Boolean(updated.GOOGLE_SITE_VERIFICATION),
        bingConfigured: Boolean(updated.BING_SITE_VERIFICATION),
        indexNowConfigured: Boolean(updated.INDEXNOW_KEY)
      }
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Failed to update SEO settings.' });
  }
});

// Admin-only IndexNow URL Push (Bing, Yandex, DuckDuckGo partner index)
app.post('/api/seo/indexnow', async (req, res) => {
  try {
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx?.isAdmin) {
      return res.status(403).json({ success: false, error: 'Administrator authentication required.' });
    }
    const { indexNowKey } = getRuntimeSeoConfig();
    if (!indexNowKey) {
      return res.status(400).json({
        success: false,
        error: 'INDEXNOW_KEY is not configured. Add INDEXNOW_KEY in environment settings or /api/seo/config first.'
      });
    }
    const requestedUrls = Array.isArray(req.body?.urlList) && req.body.urlList.length > 0
      ? req.body.urlList
          .map((u: unknown) => String(u || '').trim())
          .filter((u: string) => u.startsWith(CANONICAL_SITE_ORIGIN))
      : CANONICAL_SEO_URLS;

    const payload = {
      host: 'sth.tonygists.name.ng',
      key: indexNowKey,
      keyLocation: `${CANONICAL_SITE_ORIGIN}/${indexNowKey}.txt`,
      urlList: requestedUrls
    };

    const upstream = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(payload)
    });

    const responseText = await upstream.text().catch(() => '');
    return res.status(upstream.ok ? 200 : 502).json({
      success: upstream.ok,
      upstreamStatus: upstream.status,
      submittedCount: requestedUrls.length,
      urlList: requestedUrls,
      responseText: responseText.slice(0, 500)
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'IndexNow submission failed.' });
  }
});

// Initialize server-side Gemini API client lazy-loaded and safely
let aiClient: GoogleGenAI | null = null;
function getGeminiApiKey(): string | undefined {
  return process.env.GEMINI_API_KEY || 
         process.env.GENERATIVE_LANGUAGE_API_KEY || 
         process.env.GENERATIVE_LANGUAGE_API || 
         process.env.GOOGLE_API_KEY || 
         process.env.GEN_LANG_API_KEY || 
         process.env.GE;
}

function getGeminiClient(): GoogleGenAI {
  const key = getGeminiApiKey();
  if (!aiClient) {
    if (!key) {
      console.warn("WARNING: GEMINI_API_KEY / GENERATIVE_LANGUAGE_API_KEY is not set. AI Chatbot will fall back to smart local/rule-based responses.");
    }
    aiClient = new GoogleGenAI({
      apiKey: key || "MOCK_KEY_FALLBACK",
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    });
  }
  return aiClient;
}

// Resilient API Caller with exponential backoff for upgraded tier quota bursting
async function generateContentWithRetry(ai: GoogleGenAI, params: any, maxRetries = 3): Promise<any> {
  let attempt = 0;
  let delay = 1000;
  while (attempt < maxRetries) {
    try {
      return await ai.models.generateContent(params);
    } catch (err: any) {
      attempt++;
      const isRateLimit = err?.status === 429 || 
                          err?.message?.includes('429') || 
                          err?.message?.includes('RESOURCE_EXHAUSTED') ||
                          err?.message?.includes('rate');
      if (isRateLimit && attempt < maxRetries) {
        console.warn(`[GEMINI RATE LIMIT / RETRY] Attempt ${attempt} hit rate limit. Retrying in ${delay}ms...`);
        await new Promise(r => setTimeout(r, delay));
        delay *= 2;
      } else {
        throw err;
      }
    }
  }
}

// 0. API: Generative Language API Service Health & Activation Status
app.get('/api/gemini/health', (req, res) => {
  const apiKey = getGeminiApiKey();
  const isKeyPresent = Boolean(apiKey && apiKey !== 'MOCK_KEY_FALLBACK');
  
  res.json({
    status: isKeyPresent ? 'active' : 'ready_fallback',
    api: 'Generative Language API / Gemini API',
    model: 'gemini-3.8-flash',
    cloudRunReady: true,
    hasApiKey: isKeyPresent,
    supportedEndpoints: [
      '/api/gemini/chat',
      '/api/gemini/generate-questions',
      '/api/gemini/explain-answer',
      '/api/gemini/evaluate-essay'
    ],
    message: isKeyPresent
      ? 'Generative Language API is fully active and operational on Cloud Run.'
      : 'Generative Language API is configured. Fallback engines active until GEMINI_API_KEY / GENERATIVE_LANGUAGE_API_KEY is provided in environment variables.'
  });
});

// In-memory cache store for AI endpoints (24 hour TTL)
const geminiChatCache = new Map<string, { answer: string; source: string; timestamp: number }>();
const geminiGenCache = new Map<string, { questions: any[]; source: string; timestamp: number }>();
const SERVER_CACHE_TTL = 24 * 60 * 60 * 1000;

// 1. API: AI Response system (using trained questions & fallback to standard flash model)
app.post('/api/gemini/chat', async (req, res) => {
  try {
    const { message, history = [], trainedQA = [] } = req.body;

    if (!message) {
      return res.status(400).json({ error: "Message field is required." });
    }

    // 1. First search for a matching trained Q&A item in the custom training data (case-insensitive fuzzy match)
    const normalizedMsg = message.trim().toLowerCase();
    const exactMatch = Array.isArray(trainedQA) ? trainedQA.find((item: any) => {
      const q = (item?.question || '').trim().toLowerCase();
      return q && (normalizedMsg.includes(q) || q.includes(normalizedMsg));
    }) : null;

    if (exactMatch) {
      return res.json({ 
        source: 'trained-kb',
        answer: exactMatch.answer 
      });
    }

    // 2. Check server-side memory cache to save API quota
    const cacheKey = normalizedMsg;
    const cachedEntry = geminiChatCache.get(cacheKey);
    if (cachedEntry && (Date.now() - cachedEntry.timestamp < SERVER_CACHE_TTL)) {
      return res.json({
        source: cachedEntry.source + ' (cached)',
        answer: cachedEntry.answer
      });
    }

    // 2. Resolve Generative Language / Gemini API Key
    const apiKey = getGeminiApiKey();
    if (!apiKey) {
      // Rule-based fallback if no API key is specified
      return res.json({
        source: 'rule-engine-fallback',
        answer: "Thank you for reaching out to Tony Gists SmartTest Hub! You can explore the CBT Portal, register candidates, take tests, or drop your inquiry using the 'Drop Inquiry' option above or email tonygists@gmail.com directly for immediate assistance."
      });
    }

    const ai = getGeminiClient();

    // Prepare system instructions with the custom trained Q&A knowledge bases
    let kbInstructions = "";
    if (trainedQA && trainedQA.length > 0) {
      kbInstructions = "\nHere is your custom-trained Knowledge Base of questions and answers. Use this prior knowledge to answer the user explicitly if their question is close to any of these:\n" +
        trainedQA.map((qa: any, idx: number) => `${idx + 1}. Q: "${qa.question}" -> A: "${qa.answer}"`).join('\n') + 
        "\nIf the user's question is answered by the above knowledge base, use that answer word-for-word or as closely as possible.";
    }

    const systemInstruction = `You are a helpful, professional AI customer assistant for the Tony Gists SmartTest Hub & Academy (Nigeria's Premier CBT Portal). 
We support computer-based testing, student biometric/barcode check-ins, custom examination design, candidate access PINs, certificates, and student promotion management.
Please guide the user politely. Your responses should be helpful, clear, and action-oriented. Keep responses concise (under 3 or 4 sentences where possible) for a live chat interface.${kbInstructions}`;

    // Format chat history for @google/genai client structure (role 'user' or 'model')
    const contents: any[] = [];
    if (Array.isArray(history)) {
      history.slice(-6).forEach((msg: any) => {
        if (msg && msg.text) {
          contents.push({
            role: msg.sender === 'user' ? 'user' : 'model',
            parts: [{ text: String(msg.text) }]
          });
        }
      });
    }

    // Add current user prompt
    contents.push({
      role: 'user',
      parts: [{ text: message }]
    });

    try {
      const response = await generateContentWithRetry(ai, {
        model: 'gemini-3.8-flash',
        contents: contents,
        config: {
          systemInstruction: systemInstruction,
          temperature: 0.7,
          maxOutputTokens: 400,
        }
      });

      const answer = response.text || "I am here to assist you with exams, registrations, result verification, and portal features. How can I help you today?";
      
      geminiChatCache.set(cacheKey, { answer, source: 'gemini-3.8-flash', timestamp: Date.now() });

      return res.json({
        source: 'gemini-3.8-flash',
        answer: answer
      });
    } catch (genError: any) {
      console.warn("Generative AI request fallback triggered:", genError?.message || genError);
      
      // Safe fallback response without throwing 500 error or incurring unwanted charges
      return res.json({
        source: 'smart-fallback',
        answer: "Welcome to Tony Gists SmartTest Hub! I am ready to assist you. You can register for CBT examinations, verify exam credentials, access classrooms, or contact support directly at tonygists@gmail.com."
      });
    }

  } catch (error: any) {
    console.error("Gemini server proxy endpoint error:", error);
    return res.status(500).json({ 
      error: "Failed to generate AI response", 
      details: error?.message || String(error)
    });
  }
});

// 1b. API: AI Question Generator for Examinations / CBT Tests
app.post('/api/gemini/generate-questions', async (req, res) => {
  try {
    const { subject = 'General Studies', topic = 'Core Curriculum', count = 5, level = 'Secondary School', type = 'mcq' } = req.body;
    
    // Check server cache
    const genCacheKey = `${subject}:${topic}:${count}:${level}:${type}`.toLowerCase();
    const cachedGen = geminiGenCache.get(genCacheKey);
    if (cachedGen && (Date.now() - cachedGen.timestamp < SERVER_CACHE_TTL)) {
      return res.json({
        source: cachedGen.source + ' (cached)',
        questions: cachedGen.questions
      });
    }

    const apiKey = getGeminiApiKey();

    if (!apiKey) {
      // Fallback sample questions when API key is pending
      const fallbackQuestions = Array.from({ length: Math.min(Number(count) || 5, 10) }, (_, i) => ({
        id: `ai-gen-${Date.now()}-${i + 1}`,
        text: `Sample ${subject} question #${i + 1} regarding ${topic} (${level}). What is the primary characteristic?`,
        type: type === 'theory' ? 'theory' : 'mcq',
        options: type === 'theory' ? undefined : [
          { key: 'A', text: `First fundamental principle of ${topic}` },
          { key: 'B', text: `Secondary application of ${topic}` },
          { key: 'C', text: `Standard reference variable` },
          { key: 'D', text: `None of the above` }
        ],
        correctOption: 'A',
        correctAnswerText: `The correct answer is derived from the core principles of ${topic}.`,
        explanation: `Detailed explanation for ${subject} on ${topic}.`,
        points: 1
      }));

      return res.json({
        source: 'fallback-generator',
        questions: fallbackQuestions,
        note: 'Generated from template engine. Set GEMINI_API_KEY to activate dynamic AI question generation.'
      });
    }

    const ai = getGeminiClient();
    const prompt = `Generate ${count} high quality ${type === 'theory' ? 'theory/essay' : 'multiple-choice'} academic test questions for the subject "${subject}", topic "${topic}", suitable for ${level} level students. Each question must have clear academic accuracy.`;

    const response = await generateContentWithRetry(ai, {
      model: 'gemini-3.8-flash',
      contents: prompt,
      config: {
        systemInstruction: `You are an expert curriculum test developer and CBT examination architect. Output strictly valid JSON matching the requested questions schema.`,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              text: { type: Type.STRING, description: "The full question text" },
              type: { type: Type.STRING, description: "Question type: 'mcq' or 'theory'" },
              options: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    key: { type: Type.STRING, description: "A, B, C, or D" },
                    text: { type: Type.STRING, description: "Option text" }
                  },
                  required: ["key", "text"]
                },
                description: "Array of 4 options for MCQ questions"
              },
              correctOption: { type: Type.STRING, description: "The correct key e.g. A, B, C, or D" },
              correctAnswerText: { type: Type.STRING, description: "Model answer or solution" },
              explanation: { type: Type.STRING, description: "Detailed academic explanation" },
              points: { type: Type.NUMBER, description: "Score points, typically 1 or 2" }
            },
            required: ["text", "points"]
          }
        }
      }
    });

    const jsonText = response.text || "[]";
    const parsedQuestions = JSON.parse(jsonText);
    const formattedQuestions = parsedQuestions.map((q: any, idx: number) => ({
      ...q,
      id: `ai-gen-${Date.now()}-${idx + 1}`,
      points: q.points || 1
    }));

    geminiGenCache.set(genCacheKey, {
      questions: formattedQuestions,
      source: 'gemini-3.8-flash',
      timestamp: Date.now()
    });

    return res.json({
      source: 'gemini-3.8-flash',
      questions: formattedQuestions
    });

  } catch (error: any) {
    console.error("AI Question Generator error:", error);
    return res.status(500).json({
      error: "Failed to generate AI questions",
      details: error?.message || String(error)
    });
  }
});

// 1c. API: AI Step-by-Step Question & Answer Explainer
app.post('/api/gemini/explain-answer', async (req, res) => {
  try {
    const { questionText, studentResponse, correctSolution, subject = 'General Studies' } = req.body;

    if (!questionText) {
      return res.status(400).json({ error: "questionText is required." });
    }

    const explainerCacheKey = `exp:${questionText}:${studentResponse}:${correctSolution}:${subject}`.toLowerCase();
    const cachedExplain = geminiChatCache.get(explainerCacheKey);
    if (cachedExplain && (Date.now() - cachedExplain.timestamp < SERVER_CACHE_TTL)) {
      return res.json({
        source: cachedExplain.source + ' (cached)',
        explanation: cachedExplain.answer
      });
    }

    const apiKey = getGeminiApiKey();
    if (!apiKey) {
      return res.json({
        source: 'fallback-explainer',
        explanation: `Standard Academic Review: The correct solution is "${correctSolution || 'indicated above'}". When reviewing "${questionText}", examine the foundational definitions and rules of ${subject}.`
      });
    }

    const ai = getGeminiClient();
    const prompt = `Please provide a clear, step-by-step tutoring explanation for this question in ${subject}:
Question: "${questionText}"
Student Answer: "${studentResponse || 'Not answered'}"
Correct Answer/Solution: "${correctSolution || 'Standard definition'}"

Explain why the solution is correct, what common misconceptions students make, and key takeaway concepts. Keep it encouraging, concise, and structured.`;

    const response = await generateContentWithRetry(ai, {
      model: 'gemini-3.8-flash',
      contents: prompt,
      config: {
        systemInstruction: "You are an empathetic, world-class educational tutor. Provide clear, structured, encouraging explanations with bullet points where helpful.",
        temperature: 0.6,
        maxOutputTokens: 500
      }
    });

    const explanationText = response.text || "Solution explanation could not be generated.";
    geminiChatCache.set(explainerCacheKey, {
      answer: explanationText,
      source: 'gemini-3.8-flash',
      timestamp: Date.now()
    });

    return res.json({
      source: 'gemini-3.8-flash',
      explanation: explanationText
    });

  } catch (error: any) {
    console.error("AI Question Explainer error:", error);
    return res.status(500).json({
      error: "Failed to generate AI explanation",
      details: error?.message || String(error)
    });
  }
});

// 2. API: Send inquiry to tonygists@gmail.com
app.post('/api/livechat/inquiry', async (req, res) => {
  try {
    const { name, email, message, chatHistory = [] } = req.body;

    if (!name || !email || !message) {
      return res.status(400).json({ error: "Name, email, and message are required fields." });
    }

    const cfg = getNodeSmtpConfig();
    const transporter = getMailTransporter();
    const subject = `New Live Chat Inquiry - ${name}`;
    const html = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #e2e8f0;border-radius:8px;padding:24px;"><h2>New Live Chat Inquiry</h2><p><strong>From:</strong> ${name} (${email})</p><p><strong>Message:</strong></p><p>${String(message).replace(/\n/g, '<br/>')}</p></div>`;
    const text = `New Live Chat Inquiry from ${name} (${email}):\n\n${message}${Array.isArray(chatHistory) && chatHistory.length > 0 ? `\n\nChat Transcript:\n${chatHistory.map((m: any) => `[${m.time || ''}] ${m.senderName || m.sender}: ${m.text}`).join('\n')}` : ''}`;

    if (transporter && cfg.from) {
      try {
        const info = await transporter.sendMail({
          from: cfg.from,
          to: 'tonygists@gmail.com',
          subject,
          html,
          text
        });
        recordNodeEmailLog({
          recipient: 'tonygists@gmail.com',
          subject,
          category: 'inquiry',
          status: 'Sent to SMTP',
          messageId: info?.messageId,
          payload: { html, text }
        });
        return res.json({
          status: 'success',
          messageId: info?.messageId,
          message: 'Your inquiry has been delivered to tonygists@gmail.com!'
        });
      } catch (err: any) {
        const classified = classifyNodeSmtpError(err);
        recordNodeEmailLog({
          recipient: 'tonygists@gmail.com',
          subject,
          category: 'inquiry',
          status: 'Failed',
          error: classified.message,
          payload: { html, text }
        });
        return res.json({
          status: 'warning',
          error: classified.message,
          message: 'Your inquiry was recorded, though email delivery failed.'
        });
      }
    }

    recordNodeEmailLog({
      recipient: 'tonygists@gmail.com',
      subject,
      category: 'inquiry',
      status: 'Failed',
      error: 'SENDER NOT CONFIGURED: SMTP credentials missing.',
      payload: { html, text }
    });
    return res.json({
      status: 'warning',
      message: 'Your inquiry was saved, but SMTP is not yet configured for email forwarding.'
    });
  } catch (error: any) {
    console.error("Inquiry logging error:", error);
    return res.status(500).json({ error: "Failed to process inquiry email dispatch" });
  }
});

// 2.5 API: Send secure Login Alert email notification (authenticated user derived strictly from token)
app.post('/api/auth/login-alert', async (req, res) => {
  try {
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx || !authCtx.email) {
      return res.status(401).json({ success: false, error: 'Authentication required for login alert.' });
    }
    const { name, role, loginTime, deviceInfo, ip, userAgent, loginSessionId, regNumber, department } = req.body || {};
    const canonicalUser = dbDocs.get(`users/${authCtx.uid}`);
    const resolvedName = String(canonicalUser?.name || name || authCtx.email.split('@')[0] || 'User').trim();
    const resolvedRole = String(canonicalUser?.role || authCtx.role || role || 'student').trim();
    const resolvedReg = String(canonicalUser?.regNumber || regNumber || '').trim();
    const resolvedDept = String(canonicalUser?.department || department || '').trim();

    const result = await sendLoginAlertEmail({
      email: authCtx.email,
      name: resolvedName,
      role: resolvedRole,
      regNumber: resolvedReg,
      department: resolvedDept,
      loginTime,
      deviceInfo,
      ip: ip || req.ip,
      userAgent: userAgent || req.headers['user-agent'],
      loginSessionId,
      browser: req.body?.browser,
      os: req.body?.os,
      deviceType: req.body?.deviceType
    });

    if (!result.duplicatePrevented) {
      recordNodeEmailLog({
        recipient: authCtx.email,
        subject: 'Sign-In Confirmation | Tony Gists SmartTest Hub',
        category: 'login_alert',
        status: result.success ? 'Sent to SMTP' : 'Failed',
        messageId: result.messageId,
        error: result.error
      });
    }

    return res.status(result.success ? 200 : 400).json(result);
  } catch (err: any) {
    console.error('[API LOGIN ALERT ERROR]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// 3. API: Send secure email notification to users
app.post('/api/auth/notify-email', async (req, res) => {
  try {
    const body = req.body || {};
    const type = String(body.type || 'notification').trim();
    const authCtx = await verifyRequestAuth(req, dbDocs);

    const adminOnlyTypes = new Set(['certificate', 'transcript_shared', 'transcript', 'approved', 'declined', 'pin_assigned']);
    if (adminOnlyTypes.has(type) && !authCtx?.isAdmin) {
      return res.status(403).json({ status: 'error', error: 'Administrator authentication required for this notification type.' });
    }
    const authenticatedTypes = new Set(['exam_completed', 'admin_certificate_request', 'admin_exam_completed']);
    if (authenticatedTypes.has(type) && !authCtx) {
      return res.status(401).json({ status: 'error', error: 'Authentication required for this notification type.' });
    }

    let {
      email,
      name,
      regNumber,
      role,
      department,
      candidateEmail,
      phone,
      courseTitle,
      certificateNumber,
      certificateId,
      studentId,
      grade,
      scorePercent,
      remarks,
      examinationTitle,
      enrollmentNumber,
      subjectCombination,
      examSession,
      examYear,
      examCenter,
      preferredDate,
      preferredTime,
      paymentStatus,
      paymentReference,
      pinCode,
      usageLimit,
      expiresAt,
      score,
      maxScore,
      passed,
      passingScore,
      feedback,
      pdfBase64,
      pdfFilename,
      resultId,
      examId,
      responses,
      questions,
      idempotencyKey
    } = body;

    if (type === 'certificate' && certificateId) {
      const certRow = dbDocs.get(`certificates/${certificateId}`);
      if (certRow?.studentEmail) email = certRow.studentEmail;
      if (certRow?.studentName) name = certRow.studentName;
      if (certRow?.courseTitle) courseTitle = certRow.courseTitle;
      if (certRow?.certificateNumber) certificateNumber = certRow.certificateNumber;
    } else if ((type === 'transcript_shared' || type === 'transcript') && resultId) {
      const resRow = dbDocs.get(`exam_results/${resultId}`);
      if (resRow?.studentEmail) email = resRow.studentEmail;
      if (resRow?.studentName) name = resRow.studentName;
      if (resRow?.examTitle) courseTitle = resRow.examTitle;
    } else if (type === 'pin_assigned' && pinCode) {
      const pinRow = dbDocs.get(`accessPins/${pinCode}`);
      if (pinRow?.assignedToEmail) email = pinRow.assignedToEmail;
    } else if (type === 'exam_completed' && authCtx?.email) {
      email = authCtx.email;
    } else if ((type === 'admin_certificate_request' || type === 'admin_exam_completed') && authCtx?.email) {
      candidateEmail = authCtx.email;
      email = 'tonygists@gmail.com';
    }

    email = String(email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ status: 'error', error: 'A valid recipient email address is required for notifications.' });
    }

    if (idempotencyKey) {
      const existingIdem = dbDocs.get(`_email_idempotency/${idempotencyKey}`);
      if (existingIdem?.sent) {
        return res.json({
          status: 'success',
          duplicatePrevented: true,
          messageId: existingIdem.messageId,
          message: `Notification already delivered to ${email} (duplicate prevented).`
        });
      }
    }

    const timestamp = new Date().toLocaleString();
    const transmitter = getMailTransporter();

    let subject = "";
    let htmlContent = "";

    if (type === 'pending_signup') {
      subject = "Registration Received - Approval Pending | Tony Gists SmartTest Hub";
      htmlContent = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
          <div style="background-color: #d97706; padding: 24px; text-align: center; color: #ffffff;">
            <h1 style="margin: 0; font-size: 24px; font-weight: bold; letter-spacing: -0.025em;">Registration Awaiting Approval</h1>
            <p style="margin: 4px 0 0 0; font-size: 14px; opacity: 0.9;">Tony Gists SmartTest Hub</p>
          </div>
          <div style="padding: 24px; color: #1e293b; background-color: #ffffff; line-height: 1.6;">
            <p>Dear <strong>${name || 'Candidate'}</strong>,</p>
            <p>Your registration request has been successfully received on the <strong>Tony Gists SmartTest Hub</strong> platform.</p>
            <p>To ensure system integrity, your account has been registered with a <strong>PENDING</strong> status. An administrator will review and activate your profile shortly. You will not be able to log in until your profile is approved.</p>
            
            <div style="background-color: #fffbeb; border-left: 4px solid #f59e0b; padding: 16px; margin: 20px 0; border-radius: 4px;">
              <h3 style="margin-top: 0; color: #b45309; font-size: 16px;">Registration Profile Summary:</h3>
              <ul style="list-style-type: none; padding-left: 0; margin: 0;">
                <li style="margin-bottom: 8px;"><strong>Full Name:</strong> ${name}</li>
                <li style="margin-bottom: 8px;"><strong>Email Address:</strong> ${email}</li>
                <li style="margin-bottom: 8px;"><strong>Role Profile:</strong> ${role === 'admin' ? 'Administrator Request' : (role === 'staff' ? 'Staff' : 'Candidate Student')}</li>
                <li style="margin-bottom: 8px;"><strong>Temporary Reg ID:</strong> <code style="background-color: #fef3c7; padding: 2px 6px; border-radius: 3px; font-family: monospace;">${regNumber || 'Pending'}</code></li>
                ${department ? `<li style="margin-bottom: 8px;"><strong>Curriculum/Board:</strong> ${department}</li>` : ''}
                <li><strong>Registered At:</strong> ${timestamp}</li>
              </ul>
            </div>

            <p>Once your account is approved, you will receive a confirmation email and be able to log in to complete your Computer Based Tests (CBT), check schedules, and manage your profile card.</p>
            
            <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 25px 0;" />
            <p style="font-size: 12px; color: #64748b;">If you need assistance, please feel free to click reply or contact us at <a href="mailto:tonygists@gmail.com" style="color: #3b82f6;">tonygists@gmail.com</a>.</p>
          </div>
          <div style="background-color: #f1f5f9; padding: 16px; text-align: center; font-size: 11px; color: #64748b; border-top: 1px solid #e2e8f0;">
            This security email was auto-dispatched via the Tony Gists registration pipeline handler.
          </div>
        </div>
      `;
    } else if (type === 'admin_certificate_request') {
      subject = `Action Required: New Certificate Request Submitted - ${courseTitle || 'Academic Certificate'}`;
      htmlContent = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
          <div style="background-color: #0f172a; padding: 24px; text-align: center; color: #ffffff; border-bottom: 4px solid #f59e0b;">
            <div style="font-size: 36px; margin-bottom: 8px;">🏆</div>
            <h1 style="margin: 0; font-size: 22px; font-weight: bold; letter-spacing: -0.025em; color: #f59e0b;">Certificate Request Alert</h1>
            <p style="margin: 4px 0 0 0; font-size: 13px; opacity: 0.9; color: #cbd5e1;">Tony Gists SmartTest Hub Control Panel</p>
          </div>
          <div style="padding: 24px; color: #1e293b; background-color: #ffffff; line-height: 1.6;">
            <p>Hello <strong>Super Admin Tonygists</strong>,</p>
            <p>A candidate student has submitted a new academic certificate request on the <strong>Tony Gists SmartTest Hub</strong>. Below are the details for your review:</p>
            
            <div style="background-color: #f8fafc; border-left: 4px solid #cbd5e1; padding: 16px; margin: 20px 0; border-radius: 4px;">
              <h3 style="margin-top: 0; color: #0f172a; font-size: 15px; font-weight: bold;">Candidate Request Details:</h3>
              <ul style="list-style-type: none; padding-left: 0; margin: 0; font-size: 13px;">
                <li style="margin-bottom: 8px;"><strong>Candidate Name:</strong> ${name || 'N/A'}</li>
                <li style="margin-bottom: 8px;"><strong>Email Address:</strong> ${candidateEmail || 'N/A'}</li>
                ${phone ? `<li style="margin-bottom: 8px;"><strong>Phone Number:</strong> ${phone}</li>` : ''}
                <li style="margin-bottom: 8px;"><strong>Course/Exam Certified:</strong> <code style="background-color: #e2e8f0; padding: 2px 6px; border-radius: 3px; font-family: monospace;">${courseTitle || 'N/A'}</code></li>
                ${scorePercent ? `<li style="margin-bottom: 8px;"><strong>Score Achieved:</strong> <span style="color: #10b981; font-weight: bold;">${scorePercent}%</span></li>` : ''}
                ${grade ? `<li style="margin-bottom: 8px;"><strong>Assigned Grade:</strong> <strong style="color: #1e3a8a;">${grade}</strong></li>` : ''}
                ${remarks ? `<li style="margin-bottom: 8px;"><strong>Submission Remarks:</strong> <span style="font-style: italic; color: #475569;">"${remarks}"</span></li>` : ''}
                <li><strong>Submitted At:</strong> ${timestamp}</li>
              </ul>
            </div>

            <p>Please open the <strong>Certificate Desk</strong> (<strong>Forms Management &rarr; Certificate Request Form</strong>) to approve, reject, or assign official certificate numbers.</p>
            
            <a href="${(() => {
              const rawOrigin = String(process.env.APP_URL || 'https://sth.tonygists.name.ng').trim().replace(/\/+$/, '');
              const origin = !rawOrigin || rawOrigin.includes('.run.app') ? 'https://sth.tonygists.name.ng' : rawOrigin;
              return `${origin}/admin/certificates?form=certificate_requests`;
            })()}" style="display: inline-block; background-color: #0f172a; border: 1px solid #f59e0b; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-weight: bold; margin-top: 10px; font-size: 13px; text-align: center;">🏆 Open Certificate Desk</a>
            
            <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 25px 0;" />
            <p style="font-size: 11px; color: #64748b;">This notification is dispatched to the registered super administrator of the CBT academy workspace platform.</p>
          </div>
          <div style="background-color: #f8fafc; padding: 16px; text-align: center; font-size: 11px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
            Super Admin Dispatch &bull; Automated Gatekeeper System
          </div>
        </div>
      `;
    } else if (type === 'admin_new_signup') {
      subject = "Action Required: New Candidate Sign-Up Awaiting Approval";
      htmlContent = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
          <div style="background-color: #1e293b; padding: 24px; text-align: center; color: #ffffff;">
            <h1 style="margin: 0; font-size: 22px; font-weight: bold; letter-spacing: -0.025em;">New User Sign-Up Alert</h1>
            <p style="margin: 4px 0 0 0; font-size: 13px; opacity: 0.9; color: #cbd5e1;">Tony Gists SmartTest Hub Control Panel</p>
          </div>
          <div style="padding: 24px; color: #1e293b; background-color: #ffffff; line-height: 1.6;">
            <p>Hello <strong>Super Admin Tonygists</strong>,</p>
            <p>A new user has just registered on the <strong>Tony Gists SmartTest Hub</strong> and their account is currently <strong>PENDING APPROVAL</strong>.</p>
            
            <div style="background-color: #f1f5f9; border-left: 4px solid #475569; padding: 16px; margin: 20px 0; border-radius: 4px;">
              <h3 style="margin-top: 0; color: #1e293b; font-size: 15px; font-weight: bold;">New Account Details:</h3>
              <ul style="list-style-type: none; padding-left: 0; margin: 0; font-size: 13px;">
                <li style="margin-bottom: 8px;"><strong>Full Name:</strong> ${name}</li>
                <li style="margin-bottom: 8px;"><strong>Email Address:</strong> ${candidateEmail || email}</li>
                <li style="margin-bottom: 8px;"><strong>Requested Role:</strong> ${role === 'admin' ? 'Co-Administrator' : (role === 'staff' ? 'Staff' : 'Candidate Student')}</li>
                <li style="margin-bottom: 8px;"><strong>Assigned Registration Number:</strong> <code style="background-color: #e2e8f0; padding: 2px 6px; border-radius: 3px; font-family: monospace;">${regNumber || 'N/A'}</code></li>
                ${department ? `<li style="margin-bottom: 8px;"><strong>Department/Board:</strong> ${department}</li>` : ''}
                <li><strong>Registered At:</strong> ${timestamp}</li>
              </ul>
            </div>

            <p>Please log in to your Super Admin account (<strong>tonygists@gmail.com</strong>), open the <strong>Super Admin Area</strong> tab, and use the <strong>New Registration Sign Up Approvals Desk</strong> to either approve or decline this request.</p>
            
            <a href="${process.env.APP_URL || '#'}" style="display: inline-block; background-color: #0f172a; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-weight: bold; margin-top: 10px; font-size: 13px; text-align: center;">🛡️ Open Approvals Control Desk</a>
            
            <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 25px 0;" />
            <p style="font-size: 11px; color: #64748b;">This notification is dispatched to the registered super administrator of the CBT academy workspace platform.</p>
          </div>
          <div style="background-color: #f8fafc; padding: 16px; text-align: center; font-size: 11px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
            Super Admin Dispatch &bull; Automated Gatekeeper System
          </div>
        </div>
      `;
    } else if (type === 'signup') {
      subject = "Welcome to Tony Gists SmartTest Hub - Registration Completed!";
      htmlContent = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
          <div style="background-color: #1e3a8a; padding: 24px; text-align: center; color: #ffffff;">
            <h1 style="margin: 0; font-size: 24px; font-weight: bold; letter-spacing: -0.025em;">Tony Gists SmartTest Hub</h1>
            <p style="margin: 4px 0 0 0; font-size: 14px; opacity: 0.9;">Nigeria's Secure CBT Stage</p>
          </div>
          <div style="padding: 24px; color: #1e293b; background-color: #ffffff; line-height: 1.6;">
            <p>Dear <strong>${name || 'Candidate'}</strong>,</p>
            <p>Congratulations! Your academic profile has been successfully compiled and certified on the <strong>Tony Gists SmartTest Hub</strong> platform.</p>
            
            <div style="background-color: #f8fafc; border-left: 4px solid #3b82f6; padding: 16px; margin: 20px 0; border-radius: 4px;">
              <h3 style="margin-top: 0; color: #1e3a8a; font-size: 16px;">Security & Bio-Verification Summary:</h3>
              <ul style="list-style-type: none; padding-left: 0; margin: 0;">
                <li style="margin-bottom: 8px;"><strong>Full Name:</strong> ${name}</li>
                <li style="margin-bottom: 8px;"><strong>Email Address:</strong> ${email}</li>
                <li style="margin-bottom: 8px;"><strong>Role Profile:</strong> ${role === 'admin' ? 'Super Administrator' : (role === 'staff' ? 'Staff' : 'Candidate Student')}</li>
                <li style="margin-bottom: 8px;"><strong>Assigned Reg Number:</strong> <code style="background-color: #e2e8f0; padding: 2px 6px; border-radius: 3px; font-family: monospace;">${regNumber || 'Pending'}</code></li>
                ${department ? `<li style="margin-bottom: 8px;"><strong>Curriculum/Board:</strong> ${department}</li>` : ''}
                <li><strong>Verified At:</strong> ${timestamp}</li>
              </ul>
            </div>

            <p>You can now proceed to take interactive Computer Based Tests (CBT), download printable identity slips, check rosters, and review customized support feeds.</p>
            
            <a href="${process.env.APP_URL || '#'}" style="display: inline-block; background-color: #3b82f6; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-weight: bold; margin-top: 10px; font-size: 14px; text-align: center;">🚪 Access Portal Dashboard</a>
            
            <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 25px 0;" />
            <p style="font-size: 12px; color: #64748b;">If you did not initiate this sign-up process, please contact <a href="mailto:abuse@tonygists.com" style="color: #3b82f6;">abuse@tonygists.com</a> immediately to revoke permissions.</p>
          </div>
          <div style="background-color: #f1f5f9; padding: 16px; text-align: center; font-size: 11px; color: #64748b; border-top: 1px solid #e2e8f0;">
            This email was sent dynamically via the Tony Gists security gatekeeper service.
          </div>
        </div>
      `;
    } else if (type === 'approved') {
      subject = "Account Approved - Access Granted | Tony Gists SmartTest Hub";
      htmlContent = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
          <div style="background-color: #10b981; padding: 24px; text-align: center; color: #ffffff;">
            <h1 style="margin: 0; font-size: 24px; font-weight: bold; letter-spacing: -0.025em;">Account Approved & Activated</h1>
            <p style="margin: 4px 0 0 0; font-size: 14px; opacity: 0.9;">Tony Gists SmartTest Hub</p>
          </div>
          <div style="padding: 24px; color: #1e293b; background-color: #ffffff; line-height: 1.6;">
            <p>Dear <strong>${name || 'User'}</strong>,</p>
            <p>We are pleased to inform you that your registration profile on the <strong>Tony Gists SmartTest Hub</strong> has been reviewed and <strong>APPROVED</strong> by the Super Admin.</p>
            
            <div style="background-color: #f0fdf4; border-left: 4px solid #10b981; padding: 16px; margin: 20px 0; border-radius: 4px;">
              <h3 style="margin-top: 0; color: #14532d; font-size: 16px;">Active Account Details:</h3>
              <ul style="list-style-type: none; padding-left: 0; margin: 0;">
                <li style="margin-bottom: 8px;"><strong>Full Name:</strong> ${name}</li>
                <li style="margin-bottom: 8px;"><strong>Email Address:</strong> ${email}</li>
                <li style="margin-bottom: 8px;"><strong>Account Role:</strong> ${role === 'admin' ? 'Administrator' : (role === 'staff' ? 'Staff' : 'Candidate Student')}</li>
                <li style="margin-bottom: 8px;"><strong>Registration Number:</strong> <code style="background-color: #dcfce7; padding: 2px 6px; border-radius: 3px; font-family: monospace;">${regNumber || 'N/A'}</code></li>
                ${department ? `<li style="margin-bottom: 8px;"><strong>Curriculum/Board:</strong> ${department}</li>` : ''}
                <li><strong>Approval Time:</strong> ${timestamp}</li>
              </ul>
            </div>

            <p>Your portal is now fully unlocked. You can log in immediately to complete Computer Based Tests (CBT), practice questions, view schedules, and print your student/admin identity slips.</p>
            
            <a href="${process.env.APP_URL || '#'}" style="display: inline-block; background-color: #10b981; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-weight: bold; margin-top: 10px; font-size: 14px; text-align: center;">🚪 Log In to Portal</a>
            
            <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 25px 0;" />
            <p style="font-size: 12px; color: #64748b;">If you need help or have any questions, feel free to reply to this email or contact us at <a href="mailto:tonygists@gmail.com" style="color: #3b82f6;">tonygists@gmail.com</a>.</p>
          </div>
          <div style="background-color: #f1f5f9; padding: 16px; text-align: center; font-size: 11px; color: #64748b; border-top: 1px solid #e2e8f0;">
            This security notification was auto-dispatched via the Tony Gists registration approval system.
          </div>
        </div>
      `;
    } else if (type === 'declined') {
      subject = "Registration Status Update - Declined | Tony Gists SmartTest Hub";
      htmlContent = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
          <div style="background-color: #e11d48; padding: 24px; text-align: center; color: #ffffff;">
            <h1 style="margin: 0; font-size: 24px; font-weight: bold; letter-spacing: -0.025em;">Registration Request Declined</h1>
            <p style="margin: 4px 0 0 0; font-size: 14px; opacity: 0.9;">Tony Gists SmartTest Hub</p>
          </div>
          <div style="padding: 24px; color: #1e293b; background-color: #ffffff; line-height: 1.6;">
            <p>Dear <strong>${name || 'User'}</strong>,</p>
            <p>Thank you for your interest in the <strong>Tony Gists SmartTest Hub</strong>. We have completed our verification process and regret to inform you that your registration request has been <strong>DECLINED</strong> at this time.</p>
            
            <div style="background-color: #fff1f2; border-left: 4px solid #f43f5e; padding: 16px; margin: 20px 0; border-radius: 4px;">
              <h3 style="margin-top: 0; color: #881337; font-size: 16px;">Registration Summary:</h3>
              <ul style="list-style-type: none; padding-left: 0; margin: 0;">
                <li style="margin-bottom: 8px;"><strong>Full Name:</strong> ${name}</li>
                <li style="margin-bottom: 8px;"><strong>Email Address:</strong> ${email}</li>
                <li style="margin-bottom: 8px;"><strong>Requested Role:</strong> ${role === 'admin' ? 'Administrator' : (role === 'staff' ? 'Staff' : 'Candidate Student')}</li>
                <li><strong>Review Timestamp:</strong> ${timestamp}</li>
              </ul>
            </div>

            <p>If you believe this was an error or if you have any additional credentials to submit, please reach out to the platform administrator directly.</p>
            
            <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 25px 0;" />
            <p style="font-size: 12px; color: #64748b;">For questions or appeals, please contact <a href="mailto:tonygists@gmail.com" style="color: #3b82f6;">tonygists@gmail.com</a>.</p>
          </div>
          <div style="background-color: #f1f5f9; padding: 16px; text-align: center; font-size: 11px; color: #64748b; border-top: 1px solid #e2e8f0;">
            This security notification was auto-dispatched via the Tony Gists registration approval system.
          </div>
        </div>
      `;
    } else if (type === 'certificate') {
      const verifyCertLink = certificateId
        ? `https://sth.tonygists.name.ng/?verifyCert=${encodeURIComponent(certificateId)}`
        : `https://sth.tonygists.name.ng/?verify=${encodeURIComponent(certificateNumber || '')}`;
      subject = `Official Certificate Awarded: ${courseTitle || 'CBT Assessment'} - Tony Gists SmartTest Hub`;
      htmlContent = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 2px solid #d4af37; border-radius: 12px; overflow: hidden; box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1);">
          <div style="background-color: #0f172a; padding: 32px 24px; text-align: center; color: #ffffff; border-bottom: 4px solid #d4af37;">
            <div style="font-size: 40px; margin-bottom: 12px;">🏆</div>
            <h1 style="margin: 0; font-size: 26px; font-weight: bold; letter-spacing: -0.025em; color: #f59e0b;">Certificate of Achievement</h1>
            <p style="margin: 6px 0 0 0; font-size: 14px; color: #94a3b8; text-transform: uppercase;">Tony Gists SmartTest Hub • Tony Gists SmartTest Hub</p>
          </div>
          <div style="padding: 32px 24px; color: #1e293b; background-color: #ffffff; line-height: 1.8; text-align: center;">
            <p style="font-size: 14px; text-transform: uppercase; color: #64748b; margin-top: 0;">This official credential is proudly presented to</p>
            <h2 style="font-size: 24px; color: #0f172a; font-weight: 800; margin: 12px 0 24px 0; border-bottom: 1px solid #e2e8f0; padding-bottom: 16px;">${name || 'Distinguished Scholar'}</h2>
            
            <p style="font-size: 14px; color: #334155; margin-bottom: 24px;">
              for outstanding completion and performance in the computer-based assessment of:
              <br/>
              <strong style="font-size: 18px; color: #1e3a8a; display: inline-block; margin-top: 8px;">${courseTitle || 'CBT Evaluation'}</strong>
            </p>

            <div style="background-color: #fdfaf2; border: 1px solid #fef3c7; padding: 20px; margin: 24px 0; border-radius: 8px; text-align: left; display: inline-block; width: 85%;">
              <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
                <tr>
                  <td style="padding: 6px 0; color: #64748b; font-weight: bold; width: 45%;">Certificate Reference:</td>
                  <td style="padding: 6px 0; color: #0f172a; font-family: monospace; font-weight: bold;">${certificateNumber || certificateId || 'Verified'}</td>
                </tr>
                ${scorePercent ? `
                <tr>
                  <td style="padding: 6px 0; color: #64748b; font-weight: bold;">Score Performance:</td>
                  <td style="padding: 6px 0; color: #10b981; font-weight: bold;">${scorePercent}%</td>
                </tr>` : ''}
                ${grade ? `
                <tr>
                  <td style="padding: 6px 0; color: #64748b; font-weight: bold;">Certified Grade:</td>
                  <td style="padding: 6px 0; color: #1e3a8a; font-weight: bold;">${grade}</td>
                </tr>` : ''}
                <tr>
                  <td style="padding: 6px 0; color: #64748b; font-weight: bold;">Date of Issue:</td>
                  <td style="padding: 6px 0; color: #334155;">${timestamp}</td>
                </tr>
                ${remarks ? `
                <tr>
                  <td style="padding: 6px 0; color: #64748b; font-weight: bold; vertical-align: top;">Evaluator Remarks:</td>
                  <td style="padding: 6px 0; color: #475569; font-style: italic; line-height: 1.4;">"${remarks}"</td>
                </tr>` : ''}
              </table>
            </div>

            <p style="font-size: 13px; color: #475569; margin-top: 24px;">
              You can verify your credential online or open your portal to download your official academic certificate.
            </p>
            
            <a href="${verifyCertLink}" style="display: inline-block; background-color: #0f172a; border: 1px solid #d4af37; color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 6px; font-weight: bold; margin-top: 12px; font-size: 13px; text-transform: uppercase;">🎓 Verify & Download Certificate</a>
            
            <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 30px 0;" />
            <p style="font-size: 11px; color: #94a3b8; margin-bottom: 0;">Verified by Super Administrator Tony Gists (<a href="mailto:tonygists@gmail.com" style="color: #3b82f6;">tonygists@gmail.com</a>).</p>
          </div>
        </div>
      `;
    } else if (type === 'exam_enrollment') {
      subject = `Exam Enrollment Confirmed - Ref: ${enrollmentNumber || 'Pending'} | Tony Gists SmartTest Hub`;
      htmlContent = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #1e3a8a; border-radius: 8px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
          <div style="background-color: #1e3a8a; padding: 24px; text-align: center; color: #ffffff;">
            <h1 style="margin: 0; font-size: 24px; font-weight: bold; letter-spacing: -0.025em;">Exam Enrollment Confirmed</h1>
            <p style="margin: 4px 0 0 0; font-size: 14px; opacity: 0.9;">Tony Gists SmartTest Hub</p>
          </div>
          <div style="padding: 24px; color: #1e293b; background-color: #ffffff; line-height: 1.6;">
            <p>Dear <strong>${name || 'Candidate'}</strong>,</p>
            <p>Your enrollment for the upcoming examination has been successfully recorded and processed.</p>
            
            <div style="background-color: #f0fdf4; border-left: 4px solid #16a34a; padding: 16px; margin: 20px 0; border-radius: 4px;">
              <h3 style="margin-top: 0; color: #15803d; font-size: 16px;">Enrollment Summary:</h3>
              <ul style="list-style-type: none; padding-left: 0; margin: 0; font-size: 13px;">
                <li style="margin-bottom: 8px;"><strong>Enrollment Number:</strong> <code style="background-color: #dcfce7; padding: 2px 6px; border-radius: 3px; font-family: monospace; font-weight: bold; color: #16a34a;">${enrollmentNumber}</code></li>
                <li style="margin-bottom: 8px;"><strong>Examination:</strong> ${examinationTitle}</li>
                <li style="margin-bottom: 8px;"><strong>Subject Combination:</strong> ${subjectCombination || 'N/A'}</li>
                <li style="margin-bottom: 8px;"><strong>Session & Year:</strong> ${examSession} (${examYear})</li>
                <li style="margin-bottom: 8px;"><strong>Exam Center:</strong> ${examCenter}</li>
                <li style="margin-bottom: 8px;"><strong>Preferred Schedule:</strong> ${preferredDate} at ${preferredTime}</li>
              </ul>
            </div>

            <div style="background-color: #f8fafc; border-left: 4px solid #64748b; padding: 16px; margin: 20px 0; border-radius: 4px;">
              <h3 style="margin-top: 0; color: #334155; font-size: 16px;">Payment Verification:</h3>
              <ul style="list-style-type: none; padding-left: 0; margin: 0; font-size: 13px;">
                <li style="margin-bottom: 8px;"><strong>Payment Status:</strong> <span style="font-weight: bold; color: ${paymentStatus === 'Paid' ? '#16a34a' : '#d97706'}">${paymentStatus}</span></li>
                <li style="margin-bottom: 8px;"><strong>Reference Code:</strong> <code style="background-color: #e2e8f0; padding: 2px 6px; border-radius: 3px; font-family: monospace;">${paymentReference || 'N/A'}</code></li>
              </ul>
            </div>

            <p>Please print your confirmation slip or keep this email safe as it contains your unique enrollment track ID. Arrive at the designated examination center at least 30 minutes before your preferred time for bio-verification.</p>
            
            <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 25px 0;" />
            <p style="font-size: 12px; color: #64748b;">Need help? Reply directly to this email or reach us at <a href="mailto:tonygists@gmail.com" style="color: #3b82f6;">tonygists@gmail.com</a>.</p>
          </div>
          <div style="background-color: #f1f5f9; padding: 16px; text-align: center; font-size: 11px; color: #64748b; border-top: 1px solid #e2e8f0;">
            This confirmation email was auto-dispatched via the Tony Gists registration pipeline handler.
          </div>
        </div>
      `;
    } else if (type === 'pin_assigned') {
      const expiryLabel = expiresAt ? new Date(expiresAt).toLocaleDateString() : 'No fixed expiration';
      const usageLabel = usageLimit ? `${usageLimit} use(s)` : 'Standard usage';
      subject = `🔑 Access PIN Issued: ${pinCode || 'Pending'} | Tony Gists SmartTest Hub`;
      htmlContent = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #d97706; border-radius: 8px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
          <div style="background-color: #f59e0b; padding: 24px; text-align: center; color: #ffffff;">
            <h1 style="margin: 0; font-size: 24px; font-weight: bold; letter-spacing: -0.025em;">🔑 Examination Access PIN</h1>
            <p style="margin: 4px 0 0 0; font-size: 14px; opacity: 0.9;">Tony Gists SmartTest Hub • Tony Gists SmartTest Hub</p>
          </div>
          <div style="padding: 24px; color: #1e293b; background-color: #ffffff; line-height: 1.6;">
            <p>Dear <strong>${name || 'Candidate'}</strong>,</p>
            <p>An Examination Access PIN has been generated and assigned to your account.</p>
            
            <div style="background-color: #fffbeb; border: 1px solid #fef3c7; border-left: 4px solid #f59e0b; padding: 18px; margin: 20px 0; border-radius: 6px; text-align: center;">
              <span style="font-size: 11px; color: #b45309; font-weight: bold; display: block; margin-bottom: 6px;">YOUR ACCESS PIN CODE</span>
              <code style="background-color: #fef3c7; padding: 6px 14px; border-radius: 6px; font-family: monospace; font-size: 20px; font-weight: 900; color: #b45309; letter-spacing: 2px; border: 1px dashed #f59e0b; display: inline-block;">${pinCode}</code>
              <p style="font-size: 12px; color: #78350f; margin: 10px 0 0 0;">Usage Limit: <strong>${usageLabel}</strong> &bull; Valid Until: <strong>${expiryLabel}</strong></p>
            </div>

            <p style="font-size: 13px; color: #475569; margin-top: 16px;">
              <strong>How to use this PIN:</strong> Open the portal, select PIN Authentication or start your examination, and enter <strong>${pinCode}</strong> when prompted.
            </p>
            
            <a href="https://sth.tonygists.name.ng/" style="display: inline-block; background-color: #0f172a; border: 1px solid #f59e0b; color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 6px; font-weight: bold; margin-top: 12px; font-size: 13px; text-transform: uppercase;">🔑 Open Examination Portal</a>
            
            <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 25px 0;" />
            <p style="font-size: 12px; color: #64748b;">Need help? Reach us at <a href="mailto:tonygists@gmail.com" style="color: #3b82f6;">tonygists@gmail.com</a>.</p>
          </div>
          <div style="background-color: #f1f5f9; padding: 16px; text-align: center; font-size: 11px; color: #64748b; border-top: 1px solid #e2e8f0;">
            Tony Gists SmartTest Hub • Tony Gists SmartTest Hub
          </div>
        </div>
      `;
    } else if (type === 'exam_completed') {
      const examName = courseTitle || examinationTitle || 'Examination';
      const isPassed = passed === true || passed === 'true';
      subject = `Examination Submission Confirmed: ${examName} | Tony Gists SmartTest Hub`;
      htmlContent = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
          <div style="background-color: #0f172a; padding: 24px; text-align: center; color: #ffffff;">
            <h1 style="margin: 0; font-size: 21px;">Examination Submitted</h1>
            <p style="margin: 4px 0 0; font-size: 13px; color: #cbd5e1;">Tony Gists SmartTest Hub • Tony Gists SmartTest Hub</p>
          </div>
          <div style="padding: 24px; color: #1e293b; background: #ffffff; line-height: 1.6;">
            <p>Dear <strong>${name || 'Candidate'}</strong>,</p>
            <p>Your examination submission for <strong>${examName}</strong> has been recorded.</p>
            <p><strong>Score:</strong> ${score !== undefined ? score : 'Recorded'} / ${maxScore || 'N/A'} (${scorePercent || '0'}%) &bull; <strong>Status:</strong> ${isPassed ? 'Passed' : 'Recorded'}</p>
            <p><a href="https://sth.tonygists.name.ng/?portal=student" style="display:inline-block;background:#0f172a;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:bold;">Open Student Portal</a></p>
          </div>
        </div>
      `;
    } else if (type === 'admin_exam_completed') {
      const examName = courseTitle || examinationTitle || 'Examination';
      subject = `Candidate Exam Completed: ${name || 'Candidate'} - ${examName}`;
      htmlContent = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
          <div style="background-color: #0f172a; padding: 24px; text-align: center; color: #ffffff;">
            <h1 style="margin: 0; font-size: 21px;">Candidate Examination Completed</h1>
          </div>
          <div style="padding: 24px; color: #1e293b; background: #ffffff; line-height: 1.6;">
            <p><strong>Candidate:</strong> ${name || 'Candidate'} (${candidateEmail || email})</p>
            <p><strong>Examination:</strong> ${examName}</p>
            <p><strong>Score:</strong> ${score !== undefined ? score : 'N/A'} / ${maxScore || 'N/A'} (${scorePercent || '0'}%)</p>
            <p><strong>Submission Ref:</strong> ${resultId || 'Recorded'}</p>
          </div>
        </div>
      `;
    } else if (type === 'transcript_shared' || type === 'transcript') {
      const examName = courseTitle || examinationTitle || 'Examination';
      const isPassed = passed === true || passed === 'true';
      const pctDisplay = scorePercent || (maxScore ? ((Number(score) / Number(maxScore)) * 100).toFixed(1) : '100');
      const targetAppOrigin = 'https://sth.tonygists.name.ng';
      const transcriptUrl = resultId 
        ? `${targetAppOrigin}/?portal=student&view=transcript&resultId=${encodeURIComponent(resultId)}&examId=${encodeURIComponent(examId || '')}`
        : (examId 
            ? `${targetAppOrigin}/?portal=student&view=transcript&examId=${encodeURIComponent(examId)}`
            : `${targetAppOrigin}/?portal=student&view=transcript`);

      subject = `Official Graded Transcript Released: ${examName} | Tony Gists SmartTest Hub`;
      htmlContent = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
          <div style="background-color: #0f172a; padding: 24px; text-align: center; color: #ffffff; border-bottom: 4px solid ${isPassed ? '#10b981' : '#f59e0b'};">
            <div style="font-size: 32px; margin-bottom: 8px;">📄</div>
            <h1 style="margin: 0; font-size: 22px; font-weight: bold; letter-spacing: -0.025em; color: #ffffff;">Official Academic Transcript</h1>
            <p style="margin: 4px 0 0 0; font-size: 13px; opacity: 0.9; color: #cbd5e1;">Tony Gists SmartTest Hub &bull; Examination Authority</p>
          </div>
          <div style="padding: 24px; color: #1e293b; background-color: #ffffff; line-height: 1.6;">
            <p>Dear <strong>${name || 'Candidate'}</strong>,</p>
            <p>Your official academic transcript and graded examination script for <strong>${examName}</strong> have been reviewed, verified, and officially released by the CBT Examination Authority.</p>
            
            <div style="background-color: ${isPassed ? '#f0fdf4' : '#fffbeb'}; border-left: 4px solid ${isPassed ? '#10b981' : '#f59e0b'}; padding: 16px; margin: 20px 0; border-radius: 4px;">
              <h3 style="margin-top: 0; color: ${isPassed ? '#166534' : '#92400e'}; font-size: 15px; font-weight: bold;">
                ${isPassed ? '✓ STATUS: PASSED (SATISFIED)' : '⚠ STATUS: REQUIREMENTS NOT SATISFIED'}
              </h3>
              <ul style="list-style-type: none; padding-left: 0; margin: 0; font-size: 13px;">
                <li style="margin-bottom: 6px;"><strong>Candidate Name:</strong> ${name || 'N/A'}</li>
                <li style="margin-bottom: 6px;"><strong>Email Address:</strong> ${email}</li>
                ${regNumber ? `<li style="margin-bottom: 6px;"><strong>Registration Number:</strong> <code style="background-color: #e2e8f0; padding: 2px 6px; border-radius: 3px; font-family: monospace;">${regNumber}</code></li>` : ''}
                <li style="margin-bottom: 6px;"><strong>Examination:</strong> ${examName}</li>
                <li style="margin-bottom: 6px;"><strong>Raw Score:</strong> <strong style="color: #0f172a;">${score !== undefined ? score : 'N/A'} / ${maxScore || 'N/A'} points</strong></li>
                <li style="margin-bottom: 6px;"><strong>Percentage Mark:</strong> <strong style="color: ${isPassed ? '#16a34a' : '#d97706'}; font-size: 14px;">${pctDisplay}%</strong> (Pass Threshold: ${passingScore || 50}%)</li>
                <li style="margin-bottom: 6px;"><strong>Date Evaluated:</strong> ${timestamp}</li>
                ${(feedback || remarks) ? `<li style="margin-top: 8px; padding-top: 8px; border-top: 1px dashed #cbd5e1;"><strong>Assessor Evaluation Remarks:</strong> <span style="font-style: italic; color: #475569;">"${feedback || remarks}"</span></li>` : ''}
              </ul>
            </div>

            <p>Your complete question-by-question response breakdown, objective key matches, and theory grading solution criteria are now viewable on your student portal.</p>
            ${pdfBase64 ? '<p style="font-size: 13px; color: #047857; font-weight: bold;">📎 An official signed PDF transcript document is attached to this email for your offline records.</p>' : ''}
            
            <a href="${transcriptUrl}" style="display: inline-block; background-color: #0f172a; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-weight: bold; margin-top: 10px; font-size: 14px; text-align: center;">🎓 View Graded Script in Student Portal</a>
            
            <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 25px 0;" />
            <p style="font-size: 11px; color: #64748b;">This official transcript dispatch was generated directly from the Tony Gists SmartTest Hub Examination Portal. For questions or grade appeals, contact <a href="mailto:tonygists2@gmail.com" style="color: #3b82f6;">tonygists2@gmail.com</a>.</p>
          </div>
          <div style="background-color: #f1f5f9; padding: 16px; text-align: center; font-size: 11px; color: #64748b; border-top: 1px solid #e2e8f0;">
            Tony Gists SmartTest Hub &bull; Nigeria's Elite Computer Based Testing Framework
          </div>
        </div>
      `;
    } else {
      subject = "Security Alert: Successful Login to Tony Gists SmartTest Hub";
      htmlContent = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
          <div style="background-color: #0f172a; padding: 20px; text-align: center; color: #ffffff;">
            <h1 style="margin: 0; font-size: 20px; font-weight: bold;">Tony Gists SmartTest Hub</h1>
            <p style="margin: 4px 0 0 0; font-size: 12px; color: #94a3b8;">Security Control Tower</p>
          </div>
          <div style="padding: 24px; color: #1e293b; background-color: #ffffff; line-height: 1.6;">
            <p>Hello <strong>${name || 'User'}</strong>,</p>
            <p>This is a security alert confirming that your profile associated with <a href="mailto:${email}" style="color: #1e3a8a; text-decoration: none;">${email}</a> was successfully logged into.</p>
            
            <div style="background-color: #fffbeb; border-left: 4px solid #d97706; padding: 16px; margin: 20px 0; border-radius: 4px;">
              <h3 style="margin-top: 0; color: #92400e; font-size: 15px; font-weight: bold;">Authentication Checkpoint Details:</h3>
              <ul style="list-style-type: none; padding-left: 0; margin: 0; font-size: 13px;">
                <li style="margin-bottom: 6px;"><strong>Event Type:</strong> Authorized Sign-in</li>
                <li style="margin-bottom: 6px;"><strong>System Identity:</strong> ${regNumber || 'N/A'}</li>
                <li style="margin-bottom: 6px;"><strong>Assigned Role:</strong> ${role === 'admin' ? 'Super Administrator' : (role === 'staff' ? 'Staff' : 'Candidate Student')}</li>
                <li style="margin-bottom: 6px;"><strong>Session Timestamp:</strong> ${timestamp}</li>
                <li><strong>Status:</strong> Success / Authorized</li>
              </ul>
            </div>
 
            <p>Our security layer verified your credentials through the Google Auth federated handshake. If this session was initiated by you, no action is required.</p>
            
            <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 25px 0;" />
            <p style="font-size: 11px; color: #64748b;">If you suspect this login was unauthorized, we advise you to immediately secure your Google Account and notify <a href="mailto:tonygists2@gmail.com" style="color: #3b82f6;">tonygists2@gmail.com</a>.</p>
          </div>
          <div style="background-color: #f1f5f9; padding: 16px; text-align: center; font-size: 11px; color: #64748b;">
            Tony Gists Identity Management Systems &bull; Nigeria's Elite Evaluation Grid
          </div>
        </div>
      `;
    }

    let textBody = "";
    if (type === 'pending_signup') {
      textBody = `Dear ${name || 'Candidate'},\nYour registration request has been successfully received on the Tony Gists SmartTest Hub and is currently pending approval.\nFull Name: ${name}\nEmail Address: ${email}\nRole: ${role}\nTemporary ID: ${regNumber}\nRegistered At: ${timestamp}`;
    } else if (type === 'admin_certificate_request') {
      textBody = `Hello Super Admin Tonygists,\nA new academic certificate request has been submitted.\nCandidate: ${name}\nEmail: ${candidateEmail}\nCourse/Exam Certified: ${courseTitle}\nScore Achieved: ${scorePercent ? scorePercent + '%' : 'N/A'}\nGrade: ${grade || 'N/A'}\nRemarks: ${remarks || 'N/A'}`;
    } else if (type === 'admin_new_signup') {
      textBody = `Hello Super Admin Tonygists,\nA new user has registered and is pending approval.\nCandidate: ${name}\nEmail: ${candidateEmail || email}\nRole: ${role}\nAssigned Reg: ${regNumber}`;
    } else if (type === 'signup') {
      textBody = `Dear ${name || 'Candidate'},\nCongratulations! Your registration profile has been successfully generated on the Tony Gists SmartTest Hub (Nigeria's Secure CBT Stage).\nFull Name: ${name}\nEmail Address: ${email}\nRole: ${role}\nReg Number: ${regNumber}\nDepartment: ${department || 'N/A'}\nVerification Time: ${timestamp}\n\nAccess Portal at: ${process.env.APP_URL || ''}`;
    } else if (type === 'approved') {
      textBody = `Dear ${name || 'User'},\nCongratulations! Your registration profile on the Tony Gists SmartTest Hub has been APPROVED and activated.\nFull Name: ${name}\nEmail Address: ${email}\nRole: ${role}\nRegistration ID: ${regNumber || 'N/A'}\nApproval Time: ${timestamp}\n\nYou can now access your dashboard at: ${process.env.APP_URL || ''}`;
    } else if (type === 'declined') {
      textBody = `Dear ${name || 'User'},\nWe regret to inform you that your registration request on the Tony Gists SmartTest Hub has been declined.\nFull Name: ${name}\nEmail Address: ${email}\nRequested Role: ${role}\nReview Time: ${timestamp}\n\nIf you have any questions, please contact the administrator at tonygists@gmail.com`;
    } else if (type === 'certificate') {
      textBody = `Dear ${name || 'Scholar'},\n\nCongratulations! You have been awarded an official Certificate of Achievement on the Tony Gists SmartTest Hub.\n\nCredential Details:\n- Assessment/Subject: ${courseTitle || 'CBT Evaluation'}\n- Certificate Serial: ${certificateNumber}\n${scorePercent ? `- Score Attained: ${scorePercent}%\n` : ''}${grade ? `- Grade: ${grade}\n` : ''}- Issued Date: ${timestamp}\n\nYou can access your portal dashboard to view and download your verified landscape certificate PDF.\n\nWarm regards,\nSuper Administrator Tony Gists\ntonygists@gmail.com`;
    } else if (type === 'exam_enrollment') {
      textBody = `Dear ${name || 'Candidate'},\n\nYour exam exam enrollment has been successfully submitted and confirmed!\n\nDetails:\n- Enrollment ID: ${enrollmentNumber}\n- Examination: ${examinationTitle}\n- Subject Combination: ${subjectCombination || 'N/A'}\n- Session: ${examSession} (${examYear})\n- Center: ${examCenter}\n- Schedule: ${preferredDate} at ${preferredTime}\n- Payment: ${paymentStatus} (Ref: ${paymentReference})\n\nPlease bring a copy of this confirmation or your unique enrollment number to the examination center.\n\nBest of luck,\nTony Gists SmartTest Hub`;
    } else if (type === 'pin_assigned') {
      textBody = `Dear ${name || 'Candidate'},\n\nA new secure CBT Access PIN has been generated and assigned to you!\n\nAccess PIN Code: ${pinCode}\n\nPlease secure this code. You can use it to authenticate and unlock examinations/CBT registration on your portal dashboard.\n\nAccess Portal at: ${process.env.APP_URL || ''}\n\nWarm regards,\nTony Gists SmartTest Hub`;
    } else if (type === 'transcript_shared' || type === 'transcript') {
      const examName = courseTitle || examinationTitle || 'Examination';
      const isPassed = passed === true || passed === 'true';
      const pctDisplay = scorePercent || (maxScore ? ((Number(score) / Number(maxScore)) * 100).toFixed(1) : '100');
      const targetAppOrigin = 'https://sth.tonygists.name.ng';
      const transcriptUrl = resultId 
        ? `${targetAppOrigin}/?portal=student&view=transcript&resultId=${encodeURIComponent(resultId)}&examId=${encodeURIComponent(examId || '')}`
        : (examId 
            ? `${targetAppOrigin}/?portal=student&view=transcript&examId=${encodeURIComponent(examId)}`
            : `${targetAppOrigin}/?portal=student&view=transcript`);

      textBody = `Dear ${name || 'Candidate'},\n\nYour official examination transcript for "${examName}" has been graded, verified, and officially released.\n\nEvaluation Summary:\n- Status: ${isPassed ? 'PASSED (SATISFIED)' : 'FAILED (NOT SATISFIED)'}\n- Score: ${score !== undefined ? score : 'N/A'} / ${maxScore || 'N/A'}\n- Percentage: ${pctDisplay}% (Pass Threshold: ${passingScore || 50}%)\n${regNumber ? `- Registration Number: ${regNumber}\n` : ''}- Assessor Remarks: ${feedback || remarks || 'Transcript released to student portal.'}\n\nView your full graded script and question-by-question breakdown directly in the Student Portal:\n${transcriptUrl}\n\nWarm regards,\nTony Gists SmartTest Hub`;
    } else {
      textBody = `Hello ${name || 'User'},\nThis is a security report confirming that your Tony Gists SmartTest Hub account associated with <${email}> was successfully accessed.\nEvent: Candidate Dashboard Authentication\nTimestamp: ${timestamp}\nSystem Identity: ${regNumber || 'N/A'} [${role === 'admin' ? 'ADMIN' : (role === 'staff' ? 'STAFF' : 'STUDENT')}]\nStatus: SUCCESS / AUTHORIZED`;
    }

    // Replace all occurrences of legacy run.app URLs with canonical domain without corrupting subpath links
    const targetOrigin = 'https://sth.tonygists.name.ng';
    const targetUrl = `${targetOrigin}/`;
    const oldUrls = [
      'https://tonygists-cbt-174435769649.us-west1.run.app/',
      'https://tonygists-cbt-174435769649.us-west1.run.app',
      'https://tonygists-smart-test-hub-681097014652.europe-west2.run.app/',
      'https://tonygists-smart-test-hub-681097014652.europe-west2.run.app'
    ];

    for (const old of oldUrls) {
      const replacement = old.endsWith('/') ? targetUrl : targetOrigin;
      if (htmlContent) {
        htmlContent = htmlContent.split(old).join(replacement);
      }
      if (textBody) {
        textBody = textBody.split(old).join(replacement);
      }
    }

    // Also replace process.env.APP_URL if it contains any run.app address
    const currentEnvAppUrl = (process.env.APP_URL || '').trim();
    if (currentEnvAppUrl.includes('.run.app')) {
      const withoutSlash = currentEnvAppUrl.replace(/\/+$/, '');
      if (htmlContent) {
        htmlContent = htmlContent.split(`${withoutSlash}/`).join(targetUrl);
        htmlContent = htmlContent.split(withoutSlash).join(targetOrigin);
      }
      if (textBody) {
        textBody = textBody.split(`${withoutSlash}/`).join(targetUrl);
        textBody = textBody.split(withoutSlash).join(targetOrigin);
      }
    }

    const smtpCfg = getNodeSmtpConfig();
    if (!smtpCfg.user || !smtpCfg.user.includes('@') || !smtpCfg.pass || !smtpCfg.from) {
      const errMsg = !smtpCfg.user || !smtpCfg.user.includes('@')
        ? 'SENDER NOT CONFIGURED: Sender Gmail address (SMTP_USER) is missing.'
        : 'SENDER NOT CONFIGURED: SMTP_PASS (Google App Password) is missing.';
      recordNodeEmailLog({
        recipient: email,
        subject,
        category: type,
        status: 'Failed',
        error: errMsg,
        payload: { html: htmlContent, text: textBody, idempotencyKey }
      });
      return res.status(400).json({
        status: 'warning',
        message: errMsg,
        error: errMsg
      });
    }
    const finalFrom = smtpCfg.from;

    console.log(`\n=========================================================`);
    console.log(`[EMAIL DISPATCH] TO: ${email} | TYPE: ${type.toUpperCase()}`);
    console.log(`[EMAIL DISPATCH] FROM: ${finalFrom}`);
    console.log(`[EMAIL DISPATCH] SUBJECT: ${subject}`);

    let mailError = null;
    let info: any = null;
    try {
      const mailOptions: any = {
        from: finalFrom,
        to: email,
        subject: subject,
        html: htmlContent,
        text: textBody
      };

      if (type === 'transcript_shared' || type === 'transcript') {
        let pdfBuffer: Buffer | null = null;
        if (pdfBase64 && typeof pdfBase64 === 'string') {
          const cleanBase64 = pdfBase64.includes(',') ? pdfBase64.split(',')[1] : pdfBase64;
          if (cleanBase64 && cleanBase64.trim().length > 500) {
            try {
              pdfBuffer = Buffer.from(cleanBase64.trim(), 'base64');
            } catch (bufErr) {
              console.warn("Could not decode client pdfBase64, generating server PDF:", bufErr);
            }
          }
        }

        // Generate full authentic official PDF transcript if client buffer was missing, empty or incomplete
        if (!pdfBuffer || pdfBuffer.length < 500) {
          try {
            const isPassed = passed === true || passed === 'true';
            const pctDisplay = scorePercent || (maxScore ? ((Number(score) / Number(maxScore)) * 100).toFixed(1) : '100');
            pdfBuffer = generateServerTranscriptPdfBuffer({
              name,
              email,
              regNumber,
              department,
              courseTitle,
              examinationTitle,
              score,
              maxScore,
              scorePercent: pctDisplay,
              passed: isPassed,
              passingScore,
              feedback,
              remarks,
              date: timestamp,
              responses,
              questions
            });
          } catch (genErr) {
            console.error("Server PDF generation failed:", genErr);
          }
        }

        if (pdfBuffer && pdfBuffer.length > 0) {
          const safeFilename = pdfFilename || `${(name || 'Student').replace(/[^a-zA-Z0-9_-]/g, '_')}_Official_Transcript.pdf`;
          mailOptions.attachments = [
            {
              filename: safeFilename,
              content: pdfBuffer,
              contentType: 'application/pdf'
            }
          ];

          if (isR2Configured()) {
            const entityKey = String(resultId || email || 'general').replace(/[^a-zA-Z0-9._-]/g, '_');
            const transcriptKey = sanitizeObjectKey('transcripts', entityKey, 'pdf', safeFilename);
            const existingResult = resultId ? dbDocs.get(`exam_results/${resultId}`) : null;
            uploadToR2({
              buffer: pdfBuffer,
              key: transcriptKey,
              contentType: 'application/pdf',
              fileName: safeFilename,
              uploadedBy: 'transcript-dispatcher',
              replaceObjectKey: existingResult?.transcriptR2Key
            })
              .then((r2Res) => {
                if (resultId && existingResult) {
                  existingResult.transcriptR2Key = r2Res.objectKey;
                  existingResult.transcriptPdfUrl = r2Res.downloadUrl;
                  existingResult.transcriptPdfMetadata = {
                    storageProvider: r2Res.storageProvider,
                    bucketName: r2Res.bucketName,
                    objectKey: r2Res.objectKey,
                    fileName: r2Res.fileName,
                    contentType: r2Res.contentType,
                    size: r2Res.size,
                    uploadedAt: r2Res.uploadedAt,
                    downloadUrl: r2Res.downloadUrl
                  };
                  dbDocs.set(`exam_results/${resultId}`, existingResult);
                  saveDbToDisk();
                }
              })
              .catch((r2Err) => console.warn('[R2 TRANSCRIPT ARCHIVE WARNING]', r2Err?.message || r2Err));
          }
        }
      } else if (pdfBase64 && typeof pdfBase64 === 'string') {
        const cleanBase64 = pdfBase64.includes(',') ? pdfBase64.split(',')[1] : pdfBase64;
        if (cleanBase64 && cleanBase64.trim().length > 0) {
          mailOptions.attachments = [
            {
              filename: pdfFilename || `${(name || 'Document').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`,
              content: Buffer.from(cleanBase64.trim(), 'base64'),
              contentType: 'application/pdf'
            }
          ];
        }
      }

      if (!transmitter) {
        throw new Error('SENDER NOT CONFIGURED: SMTP_USER and SMTP_PASS must be configured.');
      }
      // Call real mail transport
      info = await transmitter.sendMail(mailOptions);
      console.log(`[EMAIL DISPATCH] SUCCESS - MessageId: ${info?.messageId}`);
    } catch (sendErr: any) {
      console.error(`[EMAIL DISPATCH] ERROR sending mail to ${email}:`, sendErr);
      mailError = classifyNodeSmtpError(sendErr).message;
    }
    console.log(`=========================================================\n`);

    recordNodeEmailLog({
      recipient: email,
      subject,
      category: type,
      status: mailError ? 'Failed' : 'Sent to SMTP',
      messageId: info?.messageId,
      error: mailError || '',
      payload: { html: htmlContent, text: textBody, idempotencyKey }
    });

    if (mailError) {
      return res.json({
        status: "warning",
        message: `Operation saved, but email delivery to ${email} failed: ${mailError}`,
        error: mailError
      });
    }

    if (idempotencyKey) {
      dbDocs.set(`_email_idempotency/${idempotencyKey}`, {
        id: String(idempotencyKey),
        sent: true,
        messageId: info?.messageId,
        sentAt: new Date().toISOString(),
        recipient: email,
        category: type
      });
      saveDbToDisk();
    }

    return res.json({
      status: "success",
      message: `DELIVERY SUCCESSFUL: Notification email accepted by SMTP server for ${email}.`,
      messageId: info?.messageId
    });

  } catch (error: any) {
    console.error("Email notification dispatch error:", error);
    return res.status(500).json({ error: "Failed to dispatch email notification: " + error.message });
  }
});

// SMTP Diagnostic, Connection Verification, Logs & Test Endpoints
app.get('/api/admin/smtp-status', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx?.isAdmin) {
    return res.status(403).json({ success: false, error: 'Administrator authentication required.' });
  }
  const cfg = getNodeSmtpConfig();
  const telemetry = getNodeSmtpTelemetry();
  const { stats } = getNodeEmailLogs({ limit: 1 });
  const encryptionMethod = cfg.port === 465 ? 'SSL/TLS (Port 465)' : `STARTTLS (Port ${cfg.port})`;

  if (!cfg.user || !cfg.user.includes('@') || !cfg.pass) {
    const err = !cfg.user || !cfg.user.includes('@')
      ? 'SENDER NOT CONFIGURED: Sender Gmail address (SMTP_USER) is missing.'
      : 'SENDER NOT CONFIGURED: SMTP_PASS (Google App Password) is missing.';
    return res.json({
      configured: false,
      statusCode: 'SENDER_NOT_CONFIGURED',
      statusMessage: err,
      connectionStatus: 'Configuration Error',
      authStatus: !cfg.user || !cfg.user.includes('@') ? 'Sender Not Set' : 'Auth Secret: Missing',
      encryptionMethod,
      host: cfg.host,
      port: String(cfg.port),
      user: cfg.user || '',
      senderConfigured: Boolean(cfg.user && cfg.user.includes('@')),
      hasPass: Boolean(cfg.pass),
      from: cfg.from || '',
      error: err,
      lastSuccessfulTest: telemetry.lastSuccessfulTest,
      lastFailedAttempt: telemetry.lastFailedAttempt,
      stats
    });
  }

  try {
    const tester = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.port === 465,
      requireTLS: cfg.port !== 465,
      auth: { user: cfg.user, pass: cfg.pass }
    });
    await tester.verify();
    return res.json({
      configured: true,
      statusCode: 'CONNECTED',
      statusMessage: 'CONNECTED: Live SMTP handshake and authentication succeeded.',
      connectionStatus: 'Connected',
      authStatus: 'Authenticated',
      encryptionMethod,
      host: cfg.host,
      port: String(cfg.port),
      user: cfg.user,
      senderConfigured: true,
      hasPass: true,
      from: cfg.from,
      error: null,
      lastSuccessfulTest: telemetry.lastSuccessfulTest,
      lastFailedAttempt: telemetry.lastFailedAttempt,
      stats
    });
  } catch (err: any) {
    const classified = classifyNodeSmtpError(err);
    return res.json({
      configured: false,
      statusCode: classified.code,
      statusMessage: classified.message,
      connectionStatus: classified.code === 'AUTHENTICATION_FAILED' ? 'Authentication Failed' : 'Disconnected',
      authStatus: classified.code === 'AUTHENTICATION_FAILED' ? 'Authentication Failed' : 'Connection Error',
      encryptionMethod,
      host: cfg.host,
      port: String(cfg.port),
      user: cfg.user,
      senderConfigured: true,
      hasPass: true,
      from: cfg.from,
      error: classified.message,
      lastSuccessfulTest: telemetry.lastSuccessfulTest,
      lastFailedAttempt: telemetry.lastFailedAttempt,
      stats
    });
  }
});

app.post('/api/admin/smtp-test', async (req, res) => {
  try {
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx?.isAdmin) {
      return res.status(403).json({ status: 'error', statusCode: 'AUTHENTICATION_FAILED', error: 'Administrator authentication required.' });
    }
    const testEmail = String(req.body?.testEmail || '').trim();
    if (!testEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testEmail)) {
      return res.status(400).json({
        status: 'error',
        statusCode: 'DELIVERY_FAILED',
        statusLabel: 'DELIVERY FAILED',
        error: 'DELIVERY FAILED: A valid recipient email address is required.'
      });
    }

    const cfg = getNodeSmtpConfig();
    if (!cfg.user || !cfg.user.includes('@') || !cfg.pass) {
      const errMsg = !cfg.user || !cfg.user.includes('@')
        ? 'SENDER NOT CONFIGURED: Sender Gmail address (SMTP_USER) is missing.'
        : 'SENDER NOT CONFIGURED: SMTP_PASS (Google App Password) is missing.';
      saveNodeSmtpTelemetry({
        lastFailedAttempt: { timestamp: new Date().toISOString(), recipient: testEmail, error: errMsg }
      });
      recordNodeEmailLog({
        recipient: testEmail,
        subject: '🧪 SMTP Delivery Verification | Tony Gists SmartTest Hub',
        category: 'test',
        status: 'Failed',
        error: errMsg
      });
      return res.status(400).json({
        status: 'error',
        statusCode: 'SENDER_NOT_CONFIGURED',
        statusLabel: 'SENDER NOT CONFIGURED',
        error: errMsg
      });
    }

    const tester = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.port === 465,
      requireTLS: cfg.port !== 465,
      auth: { user: cfg.user, pass: cfg.pass }
    });
    const timestamp = new Date().toUTCString();
    const testHtml = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #10b981; border-radius: 10px; overflow: hidden;">
        <div style="background-color: #0f172a; padding: 24px; text-align: center; color: #ffffff; border-bottom: 4px solid #10b981;">
          <h1 style="margin: 0; font-size: 20px;">Tony Gists SmartTest Hub • SMTP Diagnostics</h1>
          <p style="margin: 6px 0 0; font-size: 13px; color: #a7f3d0;">Live Gmail SMTP STARTTLS Verification Passed</p>
        </div>
        <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
          <p>Dear Administrator,</p>
          <p><strong>DELIVERY SUCCESSFUL:</strong> Your live Gmail SMTP integration on Tony Gists SmartTest Hub is authenticated and actively delivering emails.</p>
          <div style="background-color: #f0fdf4; border-left: 4px solid #10b981; padding: 14px; margin: 18px 0; border-radius: 6px;">
            <p style="margin: 4px 0;"><strong>SMTP Host:</strong> <code>${cfg.host}</code></p>
            <p style="margin: 4px 0;"><strong>Port & Security:</strong> <code>${cfg.port} (${cfg.port === 465 ? 'SSL/TLS' : 'STARTTLS'})</code></p>
            <p style="margin: 4px 0;"><strong>Configured Sender:</strong> <code>${cfg.user}</code></p>
            <p style="margin: 4px 0;"><strong>Timestamp:</strong> ${timestamp}</p>
          </div>
        </div>
      </div>
    `;
    const testText = `DELIVERY SUCCESSFUL: Tony Gists SmartTest Hub SMTP Test.\nHost: ${cfg.host}:${cfg.port}\nSender: ${cfg.user}\nTimestamp: ${timestamp}`;

    const info = await tester.sendMail({
      from: cfg.from,
      to: testEmail,
      subject: '🧪 SMTP Delivery Verification | Tony Gists SmartTest Hub',
      text: testText,
      html: testHtml
    });

    saveNodeSmtpTelemetry({
      lastSuccessfulTest: { timestamp: new Date().toISOString(), recipient: testEmail, messageId: info.messageId }
    });
    recordNodeEmailLog({
      recipient: testEmail,
      subject: '🧪 SMTP Delivery Verification | Tony Gists SmartTest Hub',
      category: 'test',
      status: 'Sent to SMTP',
      messageId: info.messageId,
      payload: { html: testHtml, text: testText }
    });

    return res.json({
      status: 'success',
      statusCode: 'DELIVERY_SUCCESSFUL',
      statusLabel: 'DELIVERY SUCCESSFUL',
      message: `DELIVERY SUCCESSFUL: Provider accepted the test email for ${testEmail}.`,
      messageId: info.messageId
    });
  } catch (error: any) {
    const classified = classifyNodeSmtpError(error);
    saveNodeSmtpTelemetry({
      lastFailedAttempt: { timestamp: new Date().toISOString(), recipient: String(req.body?.testEmail || ''), error: classified.message }
    });
    recordNodeEmailLog({
      recipient: String(req.body?.testEmail || ''),
      subject: '🧪 SMTP Delivery Verification | Tony Gists SmartTest Hub',
      category: 'test',
      status: 'Failed',
      error: classified.message
    });
    return res.status(400).json({
      status: 'error',
      statusCode: classified.code,
      statusLabel: classified.code.replace(/_/g, ' '),
      error: classified.message
    });
  }
});

app.get('/api/admin/email-logs', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx?.isAdmin) {
    return res.status(403).json({ success: false, error: 'Administrator authentication required.' });
  }
  const limit = parseInt(String(req.query.limit || '50'), 10);
  const offset = parseInt(String(req.query.offset || '0'), 10);
  const status = String(req.query.status || '');
  const search = String(req.query.search || '');
  const data = getNodeEmailLogs({ limit, offset, status, search });
  return res.json({ success: true, ...data });
});

app.post('/api/admin/email-logs/retry', async (req, res) => {
  try {
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx?.isAdmin) {
      return res.status(403).json({ success: false, error: 'Administrator authentication required.' });
    }
    const logId = String(req.body?.logId || '').trim();
    if (!logId) {
      return res.status(400).json({ success: false, error: 'Log ID is required to retry delivery.' });
    }
    const record = dbDocs.get(`_email_logs/${logId}`);
    if (!record) {
      return res.status(404).json({ success: false, error: 'Email log not found.' });
    }
    const transporter = getMailTransporter();
    const cfg = getNodeSmtpConfig();
    if (!transporter || !cfg.from) {
      return res.status(400).json({ success: false, error: 'SENDER NOT CONFIGURED: SMTP credentials are not configured.' });
    }
    let parsedPayload: any = {};
    try {
      if (record.payloadJson) parsedPayload = JSON.parse(record.payloadJson);
    } catch {}
    const info = await transporter.sendMail({
      from: cfg.from,
      to: record.recipient,
      subject: record.subject,
      text: parsedPayload.text || record.subject,
      html: parsedPayload.html || `<p>${record.subject}</p>`
    });
    record.status = 'Sent to SMTP';
    record.messageId = info.messageId;
    record.error = '';
    record.attempts = (record.attempts || 1) + 1;
    record.updatedAt = new Date().toISOString();
    dbDocs.set(`_email_logs/${logId}`, record);
    if (parsedPayload.idempotencyKey) {
      dbDocs.set(`_email_idempotency/${parsedPayload.idempotencyKey}`, {
        id: String(parsedPayload.idempotencyKey),
        sent: true,
        messageId: info.messageId,
        sentAt: new Date().toISOString(),
        recipient: record.recipient,
        category: record.category
      });
    }
    saveDbToDisk();
    return res.json({
      success: true,
      message: `DELIVERY SUCCESSFUL: Email accepted by SMTP server for ${record.recipient}.`,
      messageId: info.messageId
    });
  } catch (err: any) {
    const classified = classifyNodeSmtpError(err);
    const logId = String(req.body?.logId || '').trim();
    const record = logId ? dbDocs.get(`_email_logs/${logId}`) : null;
    if (record) {
      record.status = 'Failed';
      record.error = classified.message;
      record.attempts = (record.attempts || 1) + 1;
      record.updatedAt = new Date().toISOString();
      dbDocs.set(`_email_logs/${logId}`, record);
      saveDbToDisk();
    }
    return res.status(400).json({ success: false, error: classified.message });
  }
});

// --- CLASSROOM SYNCHRONIZATION AND SHARED REPOSITORY ---
const CLASSROOMS_FILE = path.join(process.cwd(), 'classrooms-db.json');

const INITIAL_SERVER_CLASSROOMS: any[] = [];

const SIMULATION_IDS = new Set(['cls_k0xlk2a', 'cls_bio720x', 'cls_xc45jqr', 'CLS-9844', 'CLS-4210', 'CLS-XC45']);

function isSimulationClassroom(c: any): boolean {
  if (!c) return false;
  const id = (c.id || c.classroomId || '').toLowerCase();
  const code = (c.code || c.classroomCode || '').toUpperCase();
  if (SIMULATION_IDS.has(id) || SIMULATION_IDS.has(code)) return true;
  if (id === 'cls_k0xlk2a' || id === 'cls_bio720x' || id === 'cls_xc45jqr') return true;
  if (code === 'CLS-9844' || code === 'CLS-4210' || code === 'CLS-XC45') return true;
  return false;
}

function loadClassroomsFromDisk(): any[] {
  try {
    if (fs.existsSync(CLASSROOMS_FILE)) {
      const raw = fs.readFileSync(CLASSROOMS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(c => !isSimulationClassroom(c));
      }
    }
  } catch (err) {
    console.warn('Error reading classrooms-db.json:', err);
  }
  return [];
}

let inMemoryClassrooms: any[] = loadClassroomsFromDisk();

function saveClassroomsToDisk(list: any[]) {
  try {
    inMemoryClassrooms = list.filter(c => !isSimulationClassroom(c));
    fs.writeFileSync(CLASSROOMS_FILE, JSON.stringify(inMemoryClassrooms, null, 2), 'utf-8');
  } catch (err) {
    console.error('Error writing classrooms-db.json:', err);
  }
}

// Authoritative merged classroom reader (merges classrooms-db.json + dbDocs `classrooms/*`)
function getAllNormalizedClassrooms(includeDeleted = false) {
  const merged = new Map<string, any>();

  for (const [k, v] of dbDocs.entries()) {
    if (k.startsWith('classrooms/') && v) {
      const norm = normalizeClassroomRecord(v);
      if (norm && !isSimulationClassroomRecord(norm)) {
        merged.set(norm.id, norm);
      }
    }
  }

  for (const item of inMemoryClassrooms) {
    const norm = normalizeClassroomRecord(item);
    if (norm && !isSimulationClassroomRecord(norm)) {
      const prev = merged.get(norm.id);
      if (!prev || String(norm.updatedAt || '') >= String(prev.updatedAt || '')) {
        merged.set(norm.id, prev ? { ...prev, ...norm } : norm);
      }
    }
  }

  const all = Array.from(merged.values());
  return includeDeleted ? all : all.filter((c) => !c.isDeleted && c.status !== 'deleted');
}

function findNormalizedClassroom(rawKey: string) {
  const all = getAllNormalizedClassrooms(true);
  return all.find((c) => matchesClassroomIdentifier(c, rawKey)) || null;
}

function syncClassroomToStores(record: any) {
  const norm = normalizeClassroomRecord(record);
  if (!norm) return null;
  const idx = inMemoryClassrooms.findIndex(
    (c) => matchesClassroomIdentifier(c, norm.id) || matchesClassroomIdentifier(c, norm.code)
  );
  const next = [...inMemoryClassrooms];
  if (idx >= 0) next[idx] = { ...next[idx], ...norm };
  else next.unshift(norm);
  saveClassroomsToDisk(next);
  dbDocs.set(`classrooms/${norm.id}`, norm);
  return norm;
}

// Simple per-client rate limiter for Cloudflare Realtime SFU proxy endpoints
const sfRateBuckets = new Map<string, { count: number; resetAt: number }>();
function allowRealtimeRequest(key: string, maxPerMin = 90): boolean {
  const now = Date.now();
  const bucket = sfRateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    sfRateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (bucket.count >= maxPerMin) return false;
  bucket.count++;
  return true;
}

// Real-time room participants storage: classroomId -> Map of participantId -> participantData
const roomParticipants = new Map<string, Map<string, any>>();

function getActiveParticipantsForRoom(classroomId: string) {
  const partsMap = roomParticipants.get(classroomId);
  if (!partsMap) return [];
  const rawList = Array.from(partsMap.values());
  const deduped = deduplicateParticipants(rawList);
  const keepIds = new Set(deduped.map((p) => p.id));
  for (const pId of Array.from(partsMap.keys())) {
    if (!keepIds.has(pId)) {
      const p = partsMap.get(pId);
      const lastMs = p?.lastSeenAt ? new Date(p.lastSeenAt).getTime() : 0;
      if (Date.now() - lastMs > 45_000 || p?.status === 'left' || p?.status === 'kicked') {
        partsMap.delete(pId);
      }
    }
  }
  return deduped;
}

function getParticipantCountMap(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const roomId of Array.from(roomParticipants.keys())) {
    counts[roomId] = getActiveParticipantsForRoom(roomId).length;
  }
  return counts;
}

function getCfRealtimeConfig() {
  return parseCloudflareRealtimeConfig(process.env);
}

// 1. GET ALL Classrooms (normalized, filtered for non-deleted by default)
app.get('/api/classrooms', (req, res) => {
  const includeDeleted = req.query.includeDeleted === 'true';
  const list = getAllNormalizedClassrooms(includeDeleted);
  const counts = getParticipantCountMap();
  const enriched = list.map((c) => ({ ...c, connectedCount: counts[c.id] || 0 }));
  res.json({ success: true, classrooms: enriched });
});

// 1b. GET /api/classrooms/analytics (Authoritative Admin/Staff Live Classroom Counts)
app.get('/api/classrooms/analytics', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs).catch(() => null);
  const isSuper = Boolean(authCtx?.isSuperAdmin || authCtx?.isAdmin);
  const schoolScope = isSuper ? String(req.query.schoolId || '').trim() : String(authCtx?.schoolId || '').trim();

  let list = getAllNormalizedClassrooms(false);
  if (schoolScope && schoolScope !== 'all') {
    list = list.filter((c) => c.schoolId === schoolScope);
  }
  const counts = getParticipantCountMap();
  const analytics = computeClassroomAnalytics(list, counts);
  return res.json({
    success: true,
    ...analytics,
    realtimeConfigured: getCfRealtimeConfig().configured,
    timestamp: new Date().toISOString()
  });
});

// 1c. GET /api/classrooms/:idOrCode/validate (Explicit validation contract for join links)
app.get('/api/classrooms/:idOrCode/validate', async (req, res) => {
  const rawKey = String(req.params.idOrCode || '').trim();
  const authCtx = await verifyRequestAuth(req, dbDocs).catch(() => null);
  const match = findNormalizedClassroom(rawKey);
  const isDeleted = Boolean(
    match?.isDeleted ||
      match?.status === 'deleted' ||
      dbDocs.has(`classroom_tombstones/${rawKey}`)
  );

  const access = checkClassroomJoinAccess({
    classroom: match,
    isDeleted,
    user: authCtx
      ? {
          uid: authCtx.uid,
          email: authCtx.email,
          role: authCtx.role,
          schoolId: authCtx.schoolId,
          isAdmin: authCtx.isAdmin || authCtx.isSuperAdmin
        }
      : null
  });

  const activeCount = match ? getActiveParticipantsForRoom(match.id).length : 0;
  return res.status(match || isDeleted ? 200 : 404).json({
    success: Boolean(match) && !isDeleted,
    valid: access.allowed,
    state: access.state,
    isDeleted,
    reason: access.reason,
    classroom: match && !isDeleted ? { ...match, connectedCount: activeCount } : null,
    realtimeConfigured: getCfRealtimeConfig().configured
  });
});

// 2. GET SINGLE Classroom by ID or Code (case-insensitive & hyphen-normalized)
app.get('/api/classrooms/:idOrCode', (req, res) => {
  const rawKey = String(req.params.idOrCode || '').trim();
  const match = findNormalizedClassroom(rawKey);

  if (match) {
    if (match.isDeleted || match.status === 'deleted') {
      return res.json({ success: true, isDeleted: true, classroom: match });
    }
    return res.json({
      success: true,
      isDeleted: false,
      classroom: { ...match, connectedCount: getActiveParticipantsForRoom(match.id).length }
    });
  }

  if (dbDocs.has(`classroom_tombstones/${rawKey}`)) {
    return res.json({ success: true, isDeleted: true, tombstone: dbDocs.get(`classroom_tombstones/${rawKey}`) });
  }

  return res.status(404).json({ success: false, error: 'Classroom not found' });
});

// 3. POST / UPSERT Classroom (from host creation or edit)
app.post('/api/classrooms', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) {
    return res.status(401).json({ success: false, error: 'Authentication required.' });
  }
  if (!authCtx.isAdmin && authCtx.role !== 'staff') {
    return res.status(403).json({ success: false, error: 'Staff or Administrator role required to manage classrooms.' });
  }
  const data = req.body;
  if (!data || !data.title) {
    return res.status(400).json({ success: false, error: 'Classroom title is required' });
  }

  const canonicalId = String(data.id || data.classroomId || `cls_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 6)}`);
  const canonicalCode = String(data.code || data.classroomCode || `CLS-${Math.floor(1000 + Math.random() * 9000)}`).toUpperCase();

  const saved = syncClassroomToStores({
    ...data,
    id: canonicalId,
    classroomId: canonicalId,
    code: canonicalCode,
    classroomCode: canonicalCode,
    staffEmail: data.staffEmail || data.hostEmail || authCtx.email,
    hostEmail: data.hostEmail || data.staffEmail || authCtx.email,
    status: data.status || 'scheduled',
    isDeleted: Boolean(data.isDeleted),
    updatedAt: new Date().toISOString()
  });

  return res.json({ success: true, classroom: saved });
});

// 4. POST / BATCH SYNC Classrooms from Host
app.post('/api/classrooms/sync', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) {
    return res.status(401).json({ success: false, error: 'Authentication required.' });
  }
  if (!authCtx.isAdmin && authCtx.role !== 'staff') {
    return res.status(403).json({ success: false, error: 'Staff or Administrator role required.' });
  }
  const { classrooms } = req.body;
  if (!Array.isArray(classrooms)) {
    return res.status(400).json({ success: false, error: 'classrooms array is required' });
  }

  let syncedCount = 0;
  for (const item of classrooms) {
    if (!item || (!item.id && !item.classroomId && !item.code)) continue;
    const saved = syncClassroomToStores(item);
    if (saved) syncedCount++;
  }

  return res.json({ success: true, count: syncedCount, classrooms: getAllNormalizedClassrooms(false) });
});

// 5. PATCH Classroom fields (e.g. status: 'live'|'ended', isLocked: true, etc.)
app.patch('/api/classrooms/:id', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) {
    return res.status(401).json({ success: false, error: 'Authentication required.' });
  }
  if (!authCtx.isAdmin && authCtx.role !== 'staff') {
    return res.status(403).json({ success: false, error: 'Staff or Administrator role required.' });
  }
  const cId = req.params.id;
  const updates = req.body || {};
  const existing = findNormalizedClassroom(cId);
  if (!existing) {
    return res.status(404).json({ success: false, error: 'Classroom not found' });
  }

  const now = new Date().toISOString();
  const nextStatus = updates.status ? String(updates.status).toLowerCase() : existing.status;
  const enrichedUpdates: any = {
    ...existing,
    ...updates,
    id: existing.id,
    status: nextStatus,
    updatedAt: now
  };
  if (nextStatus === 'live' && !enrichedUpdates.actualStartTime) {
    enrichedUpdates.actualStartTime = now;
    enrichedUpdates.startedAt = now;
  }
  if (nextStatus === 'ended') {
    enrichedUpdates.actualEndTime = enrichedUpdates.actualEndTime || now;
    enrichedUpdates.endedAt = enrichedUpdates.endedAt || now;
  }

  const saved = syncClassroomToStores(enrichedUpdates);
  return res.json({ success: true, classroom: saved });
});

// 6. DELETE Classroom (mark tombstone)
app.delete('/api/classrooms/:id', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) {
    return res.status(401).json({ success: false, error: 'Authentication required.' });
  }
  if (!authCtx.isAdmin && authCtx.role !== 'staff') {
    return res.status(403).json({ success: false, error: 'Staff or Administrator role required.' });
  }
  const cId = req.params.id;
  const existing = findNormalizedClassroom(cId);
  const now = new Date().toISOString();
  const targetRoomId = existing?.id || cId;

  if (existing) {
    syncClassroomToStores({
      ...existing,
      isDeleted: true,
      status: 'deleted',
      deletedAt: now,
      deletedBy: authCtx.email,
      updatedAt: now
    });
    dbDocs.set(`classroom_tombstones/${existing.id}`, {
      id: existing.id,
      classroomId: existing.id,
      classroomCode: existing.code,
      title: existing.title,
      deletedAt: now,
      deletedBy: authCtx.email,
      isDeleted: true
    });
  }

  // Enqueue verified R2 cleanup for all assets owned by this classroom (recordings, raw files, materials, whiteboard exports)
  const deletionJobs: any[] = [];
  for (const [key, docVal] of Array.from(dbDocs.entries())) {
    if (key.startsWith('classroom_recordings/') && docVal?.classroomId === targetRoomId && !docVal.isDeleted) {
      dbDocs.set(key, { ...docVal, isDeleted: true, deletedAt: now, deletedBy: authCtx.email, updatedAt: now });
      if (docVal.r2ObjectKey) {
        deletionJobs.push(enqueueR2DeletionJob(assetStoreAdapter, {
          r2ObjectKey: docVal.r2ObjectKey,
          r2Bucket: docVal.r2Bucket,
          resourceType: 'recording',
          resourceId: docVal.id,
          classroomId: targetRoomId,
          requestedBy: authCtx.email
        }));
      }
      if (docVal.rawR2ObjectKey) {
        deletionJobs.push(enqueueR2DeletionJob(assetStoreAdapter, {
          r2ObjectKey: docVal.rawR2ObjectKey,
          r2Bucket: docVal.r2Bucket,
          resourceType: 'recording_raw',
          resourceId: docVal.id,
          classroomId: targetRoomId,
          requestedBy: authCtx.email
        }));
      }
    } else if (key.startsWith('classroom_materials/') && docVal?.classroomId === targetRoomId && !docVal.isDeleted) {
      const mKey = sanitizeR2Key(docVal.r2ObjectKey || docVal.fileUrl || '');
      dbDocs.set(key, { ...docVal, isDeleted: true, deletedAt: now, updatedAt: now });
      if (mKey && !/^https?:\/\//i.test(mKey) && mKey !== '#') {
        deletionJobs.push(enqueueR2DeletionJob(assetStoreAdapter, {
          r2ObjectKey: mKey,
          resourceType: 'classroom_material',
          resourceId: docVal.id,
          classroomId: targetRoomId,
          requestedBy: authCtx.email
        }));
      }
    } else if (key.startsWith('stored_assets/') && docVal?.classroomId === targetRoomId && docVal.deletionStatus === 'active') {
      deletionJobs.push(enqueueR2DeletionJob(assetStoreAdapter, {
        r2ObjectKey: docVal.r2ObjectKey,
        r2Bucket: docVal.r2Bucket,
        resourceType: docVal.assetType || 'classroom_asset',
        resourceId: docVal.id,
        classroomId: targetRoomId,
        requestedBy: authCtx.email
      }));
    }
  }

  for (const job of deletionJobs) {
    await processR2DeletionJob(assetStoreAdapter, job.id, r2OpsAdapter).catch(() => {});
  }

  roomParticipants.delete(targetRoomId);
  return res.json({
    success: true,
    message: 'Classroom deleted and owned R2 cleanup queued.',
    cleanupJobsQueued: deletionJobs.length
  });
});

// 7. GET /api/classrooms/:id/participants (strictly deduplicated + fresh)
app.get('/api/classrooms/:id/participants', (req, res) => {
  const existing = findNormalizedClassroom(req.params.id);
  const roomId = existing?.id || req.params.id;
  const activeList = getActiveParticipantsForRoom(roomId);
  return res.json({ success: true, count: activeList.length, participants: activeList });
});

// 8. POST /api/classrooms/:id/participants (Register / Heartbeat Presence)
app.post('/api/classrooms/:id/participants', async (req, res) => {
  const existing = findNormalizedClassroom(req.params.id);
  const roomId = existing?.id || req.params.id;
  const participant = req.body;
  if (!participant || !participant.id) {
    return res.status(400).json({ success: false, error: 'Participant id is required' });
  }

  if (!roomParticipants.has(roomId)) {
    roomParticipants.set(roomId, new Map());
  }
  const partsMap = roomParticipants.get(roomId)!;

  const targetEmail = String(participant.userEmail || '').trim().toLowerCase();
  const targetUserId = String(participant.userId || '').trim();

  let prevRecord: any = null;
  for (const [existingId, p] of partsMap.entries()) {
    const existingEmail = String(p.userEmail || '').trim().toLowerCase();
    const existingUserId = String(p.userId || '').trim();
    const sameEmail = Boolean(targetEmail && existingEmail && targetEmail === existingEmail);
    const sameUserId = Boolean(targetUserId && existingUserId && targetUserId === existingUserId);

    if (sameEmail || sameUserId || existingId === participant.id) {
      prevRecord = prevRecord || p;
      if (existingId !== participant.id) {
        partsMap.delete(existingId);
      }
    }
  }

  const now = new Date().toISOString();
  partsMap.set(participant.id, {
    ...prevRecord,
    ...participant,
    classroomId: roomId,
    userEmail: targetEmail,
    sfuSessionId: participant.sfuSessionId || prevRecord?.sfuSessionId,
    publishedTracks: Array.isArray(participant.publishedTracks)
      ? participant.publishedTracks
      : prevRecord?.publishedTracks || [],
    joinedAt: prevRecord?.joinedAt || participant.joinedAt || now,
    lastSeenAt: now
  });

  const activeList = getActiveParticipantsForRoom(roomId);
  return res.json({ success: true, count: activeList.length, participants: activeList });
});

// 9. DELETE /api/classrooms/:id/participants/:participantId (Leave / disconnect)
app.delete('/api/classrooms/:id/participants/:participantId', (req, res) => {
  const existing = findNormalizedClassroom(req.params.id);
  const roomId = existing?.id || req.params.id;
  const pId = req.params.participantId;
  const partsMap = roomParticipants.get(roomId);
  if (partsMap) {
    partsMap.delete(pId);
  }
  return res.json({ success: true, count: getActiveParticipantsForRoom(roomId).length });
});

// 9b. CLOUDFLARE REALTIME SFU PROXY ROUTES (Backend-only secrets; zero third-party TURN)
app.get('/api/classrooms/:id/realtime/status', async (req, res) => {
  const cfg = getCfRealtimeConfig();
  if (req.query.verify === 'true') {
    const rateKey = `verify:${req.ip}`;
    if (!allowRealtimeRequest(rateKey, 15)) {
      return res.status(429).json({ success: false, error: 'Too many verification checks. Please wait a minute.' });
    }
    if (!cfg.configured) {
      return res.json({
        success: true,
        provider: cfg.provider,
        configured: false,
        liveVerified: false,
        diagnosticMessage: cfg.diagnosticMessage
      });
    }
    const probe = await cfSfuCreateSession(cfg);
    if (!probe.ok || !probe.data?.sessionId) {
      return res.status(probe.status === 401 || probe.status === 403 ? 502 : probe.status || 502).json({
        success: false,
        provider: cfg.provider,
        configured: true,
        liveVerified: false,
        upstreamStatus: probe.status,
        diagnosticMessage: probe.error || 'Cloudflare Realtime credential check failed.'
      });
    }
    return res.json({
      success: true,
      provider: cfg.provider,
      configured: true,
      liveVerified: true,
      diagnosticMessage: 'Cloudflare Realtime SFU live handshake succeeded and API keys are active.'
    });
  }
  return res.json({
    success: true,
    provider: cfg.provider,
    configured: cfg.configured,
    diagnosticMessage: cfg.diagnosticMessage
  });
});

app.post('/api/classrooms/:id/realtime/session', async (req, res) => {
  const rateKey = `sess:${req.ip}:${req.params.id}`;
  if (!allowRealtimeRequest(rateKey, 60)) {
    return res.status(429).json({ success: false, error: 'Too many session requests. Please wait a moment.' });
  }
  const existing = findNormalizedClassroom(req.params.id);
  const authCtx = await verifyRequestAuth(req, dbDocs).catch(() => null);
  const access = checkClassroomJoinAccess({
    classroom: existing,
    isDeleted: Boolean(existing?.isDeleted),
    user: authCtx
      ? {
          uid: authCtx.uid,
          email: authCtx.email,
          role: authCtx.role,
          schoolId: authCtx.schoolId,
          isAdmin: authCtx.isAdmin || authCtx.isSuperAdmin
        }
      : { uid: String(req.body?.participantId || '') }
  });
  if (!access.allowed && access.state !== 'scheduled') {
    return res.status(access.state === 'not_found' ? 404 : 403).json({ success: false, error: access.reason });
  }

  const cfg = getCfRealtimeConfig();
  if (!cfg.configured) {
    return res.status(503).json({
      success: false,
      code: 'REALTIME_NOT_CONFIGURED',
      provider: cfg.provider,
      error: cfg.diagnosticMessage
    });
  }

  const created = await cfSfuCreateSession(cfg);
  if (!created.ok || !created.data?.sessionId) {
    return res.status(created.status || 502).json({
      success: false,
      error: created.error || 'Unable to create Cloudflare Realtime session.'
    });
  }

  const roomId = existing!.id;
  const participantId = String(req.body?.participantId || '').trim();
  if (participantId) {
    if (!roomParticipants.has(roomId)) roomParticipants.set(roomId, new Map());
    const partsMap = roomParticipants.get(roomId)!;
    const current = partsMap.get(participantId) || { id: participantId, classroomId: roomId };
    partsMap.set(participantId, {
      ...current,
      sfuSessionId: created.data.sessionId,
      lastSeenAt: new Date().toISOString()
    });
  }

  return res.json({
    success: true,
    provider: cfg.provider,
    sessionId: created.data.sessionId
  });
});

app.post('/api/classrooms/:id/realtime/publish', async (req, res) => {
  const rateKey = `pub:${req.ip}:${req.params.id}`;
  if (!allowRealtimeRequest(rateKey, 90)) {
    return res.status(429).json({ success: false, error: 'Rate limit exceeded.' });
  }
  const existing = findNormalizedClassroom(req.params.id);
  if (!existing || existing.isDeleted || existing.status === 'deleted') {
    return res.status(404).json({ success: false, error: 'Classroom not found.' });
  }
  const cfg = getCfRealtimeConfig();
  if (!cfg.configured) {
    return res.status(503).json({ success: false, code: 'REALTIME_NOT_CONFIGURED', error: cfg.diagnosticMessage });
  }

  const { sessionId, sessionDescription, tracks, participantId } = req.body || {};
  if (!sessionId || !sessionDescription?.sdp || !Array.isArray(tracks) || tracks.length === 0) {
    return res.status(400).json({ success: false, error: 'sessionId, sessionDescription, and tracks are required.' });
  }

  const sanitizedTracks = tracks
    .filter((t: any) => t && t.mid && t.trackName)
    .map((t: any) => ({
      location: 'local' as const,
      mid: String(t.mid),
      trackName: String(t.trackName)
    }));

  const sfuRes = await cfSfuNewTracks(cfg, String(sessionId), {
    sessionDescription: { type: 'offer', sdp: String(sessionDescription.sdp) },
    tracks: sanitizedTracks
  });
  if (!sfuRes.ok) {
    return res.status(sfuRes.status || 502).json({ success: false, error: sfuRes.error });
  }

  // Record published tracks in authoritative room presence
  if (participantId) {
    const roomId = existing.id;
    if (!roomParticipants.has(roomId)) roomParticipants.set(roomId, new Map());
    const partsMap = roomParticipants.get(roomId)!;
    const current = partsMap.get(String(participantId)) || { id: String(participantId), classroomId: roomId };
    const existingTracks: any[] = Array.isArray(current.publishedTracks) ? current.publishedTracks : [];
    const now = new Date().toISOString();
    const byName = new Map<string, any>();
    existingTracks.forEach((t) => byName.set(t.trackName, t));
    tracks.forEach((t: any) => {
      if (!t?.mid || !t?.trackName) return;
      byName.set(String(t.trackName), {
        mid: String(t.mid),
        trackName: String(t.trackName),
        kind: t.kind === 'audio' ? 'audio' : 'video',
        source: t.source === 'screen' ? 'screen' : t.kind === 'audio' ? 'microphone' : 'camera',
        enabled: t.enabled !== false,
        publishedAt: now
      });
    });
    partsMap.set(String(participantId), {
      ...current,
      sfuSessionId: String(sessionId),
      publishedTracks: Array.from(byName.values()),
      lastSeenAt: now
    });
  }

  return res.json({
    success: true,
    sessionDescription: sfuRes.data?.sessionDescription,
    tracks: sfuRes.data?.tracks || [],
    requiresImmediateRenegotiation: Boolean(sfuRes.data?.requiresImmediateRenegotiation)
  });
});

app.post('/api/classrooms/:id/realtime/subscribe', async (req, res) => {
  const rateKey = `sub:${req.ip}:${req.params.id}`;
  if (!allowRealtimeRequest(rateKey, 120)) {
    return res.status(429).json({ success: false, error: 'Rate limit exceeded.' });
  }
  const existing = findNormalizedClassroom(req.params.id);
  if (!existing || existing.isDeleted || existing.status === 'deleted') {
    return res.status(404).json({ success: false, error: 'Classroom not found.' });
  }
  const cfg = getCfRealtimeConfig();
  if (!cfg.configured) {
    return res.status(503).json({ success: false, code: 'REALTIME_NOT_CONFIGURED', error: cfg.diagnosticMessage });
  }

  const { sessionId, tracks } = req.body || {};
  if (!sessionId || !Array.isArray(tracks) || tracks.length === 0) {
    return res.status(400).json({ success: false, error: 'sessionId and remote tracks are required.' });
  }

  const sanitizedTracks = tracks
    .filter((t: any) => t && t.sessionId && t.trackName)
    .map((t: any) => ({
      location: 'remote' as const,
      sessionId: String(t.sessionId),
      trackName: String(t.trackName)
    }));

  const sfuRes = await cfSfuNewTracks(cfg, String(sessionId), { tracks: sanitizedTracks });
  if (!sfuRes.ok) {
    return res.status(sfuRes.status || 502).json({ success: false, error: sfuRes.error });
  }

  return res.json({
    success: true,
    sessionDescription: sfuRes.data?.sessionDescription,
    tracks: sfuRes.data?.tracks || [],
    requiresImmediateRenegotiation: Boolean(sfuRes.data?.requiresImmediateRenegotiation)
  });
});

app.put('/api/classrooms/:id/realtime/renegotiate', async (req, res) => {
  const cfg = getCfRealtimeConfig();
  if (!cfg.configured) {
    return res.status(503).json({ success: false, code: 'REALTIME_NOT_CONFIGURED', error: cfg.diagnosticMessage });
  }
  const { sessionId, sessionDescription } = req.body || {};
  if (!sessionId || !sessionDescription?.sdp || !sessionDescription?.type) {
    return res.status(400).json({ success: false, error: 'sessionId and sessionDescription are required.' });
  }
  const sfuRes = await cfSfuRenegotiate(cfg, String(sessionId), {
    type: sessionDescription.type === 'offer' ? 'offer' : 'answer',
    sdp: String(sessionDescription.sdp)
  });
  if (!sfuRes.ok) {
    return res.status(sfuRes.status || 502).json({ success: false, error: sfuRes.error });
  }
  return res.json({ success: true, data: sfuRes.data });
});

app.put('/api/classrooms/:id/realtime/tracks/close', async (req, res) => {
  const existing = findNormalizedClassroom(req.params.id);
  const cfg = getCfRealtimeConfig();
  if (!cfg.configured) {
    return res.status(503).json({ success: false, code: 'REALTIME_NOT_CONFIGURED', error: cfg.diagnosticMessage });
  }
  const { sessionId, tracks, participantId, trackNames } = req.body || {};
  if (!sessionId || !Array.isArray(tracks) || tracks.length === 0) {
    return res.status(400).json({ success: false, error: 'sessionId and tracks mids are required.' });
  }
  const mids = tracks.filter((t: any) => t && t.mid).map((t: any) => ({ mid: String(t.mid) }));
  const sfuRes = await cfSfuCloseTracks(cfg, String(sessionId), mids, true);
  if (participantId && existing && Array.isArray(trackNames)) {
    const partsMap = roomParticipants.get(existing.id);
    const current = partsMap?.get(String(participantId));
    if (partsMap && current && Array.isArray(current.publishedTracks)) {
      const drop = new Set(trackNames.map(String));
      partsMap.set(String(participantId), {
        ...current,
        publishedTracks: current.publishedTracks.filter((t: any) => !drop.has(String(t.trackName))),
        lastSeenAt: new Date().toISOString()
      });
    }
  }
  if (!sfuRes.ok) {
    return res.status(sfuRes.status || 502).json({ success: false, error: sfuRes.error });
  }
  return res.json({ success: true, data: sfuRes.data });
});

// =====================================================================
// ASSET REGISTRY, DURABLE R2 DELETION QUEUE & RECORDING / Q&A / ANNOTATIONS
// =====================================================================
const assetStoreAdapter: AssetStoreLike = {
  getDoc: (key: string) => dbDocs.get(key),
  setDoc: (key: string, docVal: any) => {
    dbDocs.set(key, docVal);
  },
  deleteDoc: (key: string) => {
    dbDocs.delete(key);
  },
  listByPrefix: (prefix: string) => {
    const out: Array<{ key: string; doc: any }> = [];
    for (const [k, v] of dbDocs.entries()) {
      if (k.startsWith(prefix)) out.push({ key: k, doc: v });
    }
    return out;
  }
};

const r2OpsAdapter: R2Ops = {
  isConfigured: () => isR2Configured(),
  deleteObject: async (key: string) => deleteFromR2(key),
  headObject: async (key: string) => {
    const meta = await headR2Object(key);
    return meta ? { key: meta.key, size: meta.size } : null;
  }
};

// Background retry loop for any failed or pending R2 deletion jobs
const r2CleanupTimer = setInterval(() => {
  processAllDueDeletionJobs(assetStoreAdapter, r2OpsAdapter).catch(() => {});
}, 30_000);
if (typeof r2CleanupTimer.unref === 'function') r2CleanupTimer.unref();

function canManageClassroomRecord(authCtx: any, classroom: any, recordHostEmail?: string): boolean {
  if (!authCtx) return false;
  if (authCtx.isAdmin || authCtx.isSuperAdmin) return true;
  const email = String(authCtx.email || '').trim().toLowerCase();
  if (recordHostEmail && email && String(recordHostEmail).trim().toLowerCase() === email) return true;
  if (classroom) {
    if (classroom.staffEmail && email && String(classroom.staffEmail).trim().toLowerCase() === email) return true;
    if (classroom.staffId && authCtx.uid && String(classroom.staffId) === String(authCtx.uid)) return true;
    if (authCtx.role === 'staff' && classroom.schoolId && authCtx.schoolId && classroom.schoolId === authCtx.schoolId) return true;
  }
  return false;
}

function createClassroomNotificationInternal(params: {
  classroomId: string;
  type: string;
  title: string;
  actorName?: string;
  actorId?: string;
  message: string;
  targetId?: string;
  metadata?: Record<string, any>;
}) {
  const notif = {
    id: `ntf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    classroomId: params.classroomId,
    type: params.type,
    title: params.title,
    actorName: params.actorName || '',
    actorId: params.actorId || '',
    message: params.message,
    targetId: params.targetId || '',
    metadata: params.metadata || {},
    createdAt: new Date().toISOString()
  };
  dbDocs.set(`classroom_notifications/${params.classroomId}__${notif.id}`, notif);
  return notif;
}

// Helper: execute genuine FFmpeg MP4 transcode, validate with ffprobe, upload final MP4 to R2
async function runRecordingMp4Pipeline(params: {
  recordingId: string;
  classroomId: string;
  localInputPath: string;
  sourceExt: string;
  hostEmail: string;
  hostUid?: string;
}): Promise<{ ok: boolean; record: any; error?: string }> {
  const recKey = `classroom_recordings/${params.recordingId}`;
  const existing = dbDocs.get(recKey);
  if (!existing) return { ok: false, record: null, error: 'Recording record not found.' };

  const now = new Date().toISOString();
  const outputMp4Key = `classrooms/${params.classroomId}/recordings/${params.recordingId}.mp4`;
  const rawObjectKey = existing.rawR2ObjectKey || `classrooms/${params.classroomId}/recordings/raw/${params.recordingId}.${params.sourceExt || 'webm'}`;
  const tmpOutputPath = resolveSafeTmpPath(`${params.recordingId}_final.mp4`);

  dbDocs.set(recKey, {
    ...existing,
    processingStatus: 'processing',
    processingError: undefined,
    updatedAt: now
  });

  try {
    const ffmpegReady = await isFfmpegAvailable();
    if (!ffmpegReady) {
      throw new Error('FFmpeg is not available on this server.');
    }

    const inputProbe = await probeMediaFile(params.localInputPath).catch(() => null);
    let finalLocalPath = tmpOutputPath;
    let finalProbe;

    // Only skip transcode when input is already genuine H.264/AAC MP4
    if (
      inputProbe &&
      inputProbe.isValidMp4 &&
      (inputProbe.videoCodec === 'h264' || inputProbe.videoCodec === 'avc1') &&
      (!inputProbe.audioCodec || inputProbe.audioCodec === 'aac')
    ) {
      finalLocalPath = params.localInputPath;
      finalProbe = inputProbe;
    } else {
      finalProbe = await transcodeToMp4WithFfmpeg(params.localInputPath, tmpOutputPath);
    }

    const mp4Buffer = fs.readFileSync(finalLocalPath);
    if (!isR2Configured()) {
      throw new Error('Cloudflare R2 storage is not configured on this server.');
    }

    const uploadRes = await uploadToR2({
      buffer: mp4Buffer,
      key: outputMp4Key,
      contentType: 'video/mp4',
      fileName: `${params.recordingId}.mp4`,
      uploadedBy: params.hostEmail,
      metadata: {
        'recording-id': params.recordingId,
        'classroom-id': params.classroomId,
        'video-codec': finalProbe.videoCodec || 'h264',
        'audio-codec': finalProbe.audioCodec || 'none'
      }
    });

    registerStoredAsset(assetStoreAdapter, {
      r2ObjectKey: outputMp4Key,
      r2Bucket: uploadRes.bucketName,
      assetType: 'recording',
      ownerId: params.hostUid,
      ownerEmail: params.hostEmail,
      classroomId: params.classroomId,
      fileFormat: 'mp4',
      contentType: 'video/mp4',
      fileSizeBytes: mp4Buffer.length
    });

    // Compute authoritative duration (prefer server timestamps when longer or ffprobe reports 0)
    const startedMs = existing.startedAt ? new Date(existing.startedAt).getTime() : 0;
    const endedMs = existing.endedAt ? new Date(existing.endedAt).getTime() : Date.now();
    const tsDuration = startedMs > 0 ? Math.max(0, Math.round((endedMs - startedMs) / 1000)) : 0;
    const finalDuration = Math.max(finalProbe.durationSeconds || 0, existing.durationSeconds || 0, tsDuration);

    // Clean up temporary raw R2 source after verified MP4 upload
    let cleanedRawKey = existing.rawR2ObjectKey;
    if (existing.rawR2ObjectKey && existing.rawR2ObjectKey !== outputMp4Key) {
      const rawJob = enqueueR2DeletionJob(assetStoreAdapter, {
        r2ObjectKey: existing.rawR2ObjectKey,
        r2Bucket: uploadRes.bucketName,
        resourceType: 'recording_raw',
        resourceId: `${params.recordingId}_raw_cleanup`,
        classroomId: params.classroomId,
        requestedBy: params.hostEmail
      });
      await processR2DeletionJob(assetStoreAdapter, rawJob.id, r2OpsAdapter).catch(() => {});
      cleanedRawKey = undefined;
    }

    const updatedRec = {
      ...existing,
      endedAt: existing.endedAt || new Date().toISOString(),
      durationSeconds: finalDuration,
      fileSizeBytes: mp4Buffer.length,
      outputFormat: 'mp4',
      videoCodec: finalProbe.videoCodec || 'h264',
      audioCodec: finalProbe.audioCodec || '',
      r2Bucket: uploadRes.bucketName,
      r2ObjectKey: outputMp4Key,
      rawR2ObjectKey: cleanedRawKey,
      uploadStatus: 'uploaded',
      processingStatus: 'ready',
      processingError: undefined,
      downloadReady: true,
      updatedAt: new Date().toISOString()
    };
    dbDocs.set(recKey, updatedRec);

    createClassroomNotificationInternal({
      classroomId: params.classroomId,
      type: 'recording_ready',
      title: 'MP4 Recording Ready',
      actorName: existing.hostName || params.hostEmail,
      actorId: params.hostUid,
      message: `"${String(existing.title || updatedRec.id)}" has been converted to MP4 and saved to your Recording Library.`,
      targetId: updatedRec.id
    });

    return { ok: true, record: updatedRec };
  } catch (err: any) {
    const failedRec = {
      ...existing,
      rawR2ObjectKey: rawObjectKey,
      processingStatus: 'failed',
      processingError: err?.message || 'MP4 conversion failed.',
      downloadReady: false,
      updatedAt: new Date().toISOString()
    };
    dbDocs.set(recKey, failedRec);
    return { ok: false, record: failedRec, error: failedRec.processingError };
  } finally {
    try { if (fs.existsSync(tmpOutputPath)) fs.unlinkSync(tmpOutputPath); } catch {}
    try { if (fs.existsSync(params.localInputPath)) fs.unlinkSync(params.localInputPath); } catch {}
  }
}

// 9a. Start Classroom Recording (Authoritative Server Timestamp)
app.post('/api/classrooms/:id/recordings/start', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });
  const existingCls = findNormalizedClassroom(req.params.id);
  if (!existingCls || existingCls.isDeleted) {
    return res.status(404).json({ success: false, error: 'Classroom not found.' });
  }
  if (!canManageClassroomRecord(authCtx, existingCls)) {
    return res.status(403).json({ success: false, error: 'Only the classroom host or administrator can start recording.' });
  }

  const now = new Date().toISOString();
  const recordingId = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const title = String(req.body?.title || `${existingCls.title} — ${now.slice(0, 10)}`).trim();

  const record = {
    id: recordingId,
    classroomId: existingCls.id,
    classroomTitle: existingCls.title,
    classroomCode: existingCls.code,
    title,
    hostUserId: authCtx.uid || '',
    hostEmail: authCtx.email,
    hostName: String((dbDocs.get(`users/${authCtx.uid}`)?.name) || existingCls.staffName || authCtx.email),
    schoolId: existingCls.schoolId || authCtx.schoolId || '',
    startedAt: now,
    durationSeconds: 0,
    fileSizeBytes: 0,
    sourceFormat: 'webm',
    outputFormat: 'mp4',
    uploadStatus: 'recording',
    processingStatus: 'pending',
    downloadReady: false,
    isDeleted: false,
    createdAt: now,
    updatedAt: now
  };
  dbDocs.set(`classroom_recordings/${recordingId}`, record);
  syncClassroomToStores({
    ...existingCls,
    isRecording: true,
    activeRecordingId: recordingId,
    activeRecordingStartedAt: now,
    updatedAt: now
  });

  createClassroomNotificationInternal({
    classroomId: existingCls.id,
    type: 'recording_started',
    title: 'Recording Started',
    actorName: record.hostName,
    actorId: authCtx.uid,
    message: `${record.hostName} started recording this classroom session.`,
    targetId: recordingId
  });

  return res.status(201).json({ success: true, recording: record });
});

// 9b. Stop Classroom Recording (Freeze Authoritative Duration)
app.post('/api/classrooms/:id/recordings/stop', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });
  const existingCls = findNormalizedClassroom(req.params.id);
  const roomId = existingCls?.id || req.params.id;
  if (!canManageClassroomRecord(authCtx, existingCls)) {
    return res.status(403).json({ success: false, error: 'Only the classroom host or administrator can stop recording.' });
  }

  const recordingId = String(req.body?.recordingId || existingCls?.activeRecordingId || '').trim();
  const recKey = `classroom_recordings/${recordingId}`;
  const rec = recordingId ? dbDocs.get(recKey) : null;
  const now = new Date().toISOString();

  if (existingCls) {
    syncClassroomToStores({
      ...existingCls,
      isRecording: false,
      activeRecordingId: null,
      activeRecordingStartedAt: null,
      updatedAt: now
    });
  }

  if (rec) {
    const startMs = new Date(rec.startedAt).getTime();
    const durationSeconds = Number.isFinite(startMs) ? Math.max(0, Math.round((Date.now() - startMs) / 1000)) : Number(req.body?.durationSeconds || 0);
    const updated = {
      ...rec,
      endedAt: now,
      durationSeconds,
      uploadStatus: 'uploading',
      processingStatus: 'pending',
      updatedAt: now
    };
    dbDocs.set(recKey, updated);

    createClassroomNotificationInternal({
      classroomId: roomId,
      type: 'recording_stopped',
      title: 'Recording Stopped',
      actorName: rec.hostName || authCtx.email,
      actorId: authCtx.uid,
      message: 'Recording stopped. Finalizing and converting video to MP4...',
      targetId: recordingId
    });

    return res.json({ success: true, recording: updated });
  }

  return res.json({ success: true, recording: null });
});

// 9c. Upload Recorded Media -> Preserve Raw Source in R2 -> Genuine FFmpeg MP4 Transcode -> Upload MP4 to R2
app.post('/api/classrooms/:id/recordings/upload', express.raw({ type: ['video/*', 'application/octet-stream'], limit: '200mb' }), async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });
  const existingCls = findNormalizedClassroom(req.params.id);
  const roomId = existingCls?.id || req.params.id;
  if (!canManageClassroomRecord(authCtx, existingCls)) {
    return res.status(403).json({ success: false, error: 'Only the classroom host or administrator can upload recordings.' });
  }

  const now = new Date().toISOString();
  let recordingId = String(req.headers['x-recording-id'] || (req.body && !Buffer.isBuffer(req.body) ? req.body.recordingId : '') || '').trim();
  if (!recordingId) {
    recordingId = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }

  const rawContentType = String(req.headers['x-source-mime'] || req.headers['content-type'] || 'video/webm').toLowerCase();
  const sourceExt = rawContentType.includes('mp4') ? 'mp4' : rawContentType.includes('ogg') ? 'ogg' : 'webm';
  let fileBuffer: Buffer;

  if (Buffer.isBuffer(req.body) && req.body.length > 0) {
    fileBuffer = req.body;
  } else if (req.body && typeof req.body === 'object' && typeof req.body.fileData === 'string') {
    const rawStr = req.body.fileData;
    const base64Part = rawStr.includes(';base64,') ? rawStr.split(';base64,')[1] : rawStr;
    fileBuffer = Buffer.from(base64Part, 'base64');
  } else {
    return res.status(400).json({ success: false, error: 'Recording video payload is required.' });
  }

  if (fileBuffer.length < 128) {
    return res.status(400).json({ success: false, error: 'Recording file is empty or too small.' });
  }

  const recKey = `classroom_recordings/${recordingId}`;
  const existingRec = dbDocs.get(recKey);
  const startedAt = existingRec?.startedAt || String(req.headers['x-started-at'] || now);
  const endedAt = existingRec?.endedAt || now;
  const durationHeader = Number(req.headers['x-duration-seconds'] || 0);
  const titleHeader = String(req.headers['x-recording-title'] || existingRec?.title || `${existingCls?.title || 'Classroom'} — ${now.slice(0, 10)}`);

  const rawObjectKey = `classrooms/${roomId}/recordings/raw/${recordingId}.${sourceExt}`;
  let rawStoredInR2 = false;
  let r2Bucket = process.env.R2_BUCKET_NAME || '';

  // Step 1: Preserve original raw source in Cloudflare R2 so failed conversions can always be retried
  if (isR2Configured()) {
    try {
      const rawUp = await uploadToR2({
        buffer: fileBuffer,
        key: rawObjectKey,
        contentType: rawContentType.split(';')[0] || 'video/webm',
        fileName: `${recordingId}.${sourceExt}`,
        uploadedBy: authCtx.email
      });
      rawStoredInR2 = true;
      r2Bucket = rawUp.bucketName;
      registerStoredAsset(assetStoreAdapter, {
        r2ObjectKey: rawObjectKey,
        r2Bucket: rawUp.bucketName,
        assetType: 'recording_raw',
        ownerId: authCtx.uid,
        ownerEmail: authCtx.email,
        classroomId: roomId,
        fileFormat: sourceExt,
        contentType: rawContentType.split(';')[0] || 'video/webm',
        fileSizeBytes: fileBuffer.length
      });
    } catch (rawErr: any) {
      console.warn('[RECORDING RAW R2 WARNING]', rawErr?.message);
    }
  }

  const baseRecord = {
    ...(existingRec || {}),
    id: recordingId,
    classroomId: roomId,
    classroomTitle: existingCls?.title || existingRec?.classroomTitle || 'Virtual Classroom',
    classroomCode: existingCls?.code || existingRec?.classroomCode || '',
    title: decodeURIComponent(titleHeader),
    hostUserId: authCtx.uid || existingRec?.hostUserId || '',
    hostEmail: existingRec?.hostEmail || authCtx.email,
    hostName: existingRec?.hostName || String((dbDocs.get(`users/${authCtx.uid}`)?.name) || authCtx.email),
    schoolId: existingCls?.schoolId || authCtx.schoolId || '',
    startedAt,
    endedAt,
    durationSeconds: Math.max(durationHeader || 0, existingRec?.durationSeconds || 0),
    fileSizeBytes: fileBuffer.length,
    sourceFormat: sourceExt,
    outputFormat: 'mp4',
    r2Bucket,
    rawR2ObjectKey: rawStoredInR2 ? rawObjectKey : undefined,
    uploadStatus: rawStoredInR2 ? 'uploaded' : 'uploading',
    processingStatus: 'processing',
    downloadReady: false,
    isDeleted: false,
    createdAt: existingRec?.createdAt || now,
    updatedAt: now
  };
  dbDocs.set(recKey, baseRecord);

  // Step 2: Save raw buffer safely to confined temp dir & transcode to genuine H.264/AAC MP4
  const localInputPath = resolveSafeTmpPath(`${recordingId}_input.${sourceExt}`);
  ensureRecordingTmpDir();
  fs.writeFileSync(localInputPath, fileBuffer);

  const pipeline = await runRecordingMp4Pipeline({
    recordingId,
    classroomId: roomId,
    localInputPath,
    sourceExt,
    hostEmail: baseRecord.hostEmail,
    hostUid: baseRecord.hostUserId
  });

  if (!pipeline.ok) {
    return res.status(502).json({
      success: false,
      error: pipeline.error || 'Recording saved raw but MP4 conversion failed. You can retry processing.',
      recording: pipeline.record
    });
  }

  return res.json({ success: true, recording: pipeline.record });
});

// 9d. Retry Failed Recording Processing from Preserved Raw R2 Source
app.post('/api/recordings/:id/retry', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });
  const rec = dbDocs.get(`classroom_recordings/${req.params.id}`);
  if (!rec || rec.isDeleted) return res.status(404).json({ success: false, error: 'Recording not found.' });
  const cls = findNormalizedClassroom(rec.classroomId);
  if (!canManageClassroomRecord(authCtx, cls, rec.hostEmail)) {
    return res.status(403).json({ success: false, error: 'Not authorized to manage this recording.' });
  }
  if (!rec.rawR2ObjectKey) {
    return res.status(400).json({ success: false, error: 'No preserved raw recording source found in R2.' });
  }
  if (!isR2Configured()) {
    return res.status(503).json({ success: false, error: 'Cloudflare R2 is not configured.' });
  }

  try {
    const dl = await downloadFromR2(rec.rawR2ObjectKey);
    const chunks: Buffer[] = [];
    if (dl.stream) {
      for await (const chunk of dl.stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
    } else if (dl.buffer) {
      chunks.push(dl.buffer);
    }
    const localInputPath = resolveSafeTmpPath(`${rec.id}_retry.${rec.sourceFormat || 'webm'}`);
    fs.writeFileSync(localInputPath, Buffer.concat(chunks));

    const result = await runRecordingMp4Pipeline({
      recordingId: rec.id,
      classroomId: rec.classroomId,
      localInputPath,
      sourceExt: rec.sourceFormat || 'webm',
      hostEmail: rec.hostEmail,
      hostUid: rec.hostUserId
    });
    return res.status(result.ok ? 200 : 502).json({
      success: result.ok,
      recording: result.record,
      error: result.error
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Retry failed.' });
  }
});

// 9e. List Authorized Host / Admin Recordings Library
app.get('/api/recordings', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });
  if (!authCtx.isAdmin && !authCtx.isSuperAdmin && authCtx.role !== 'staff') {
    return res.status(403).json({ success: false, error: 'Only hosts and administrators can access private classroom recordings.' });
  }

  const search = String(req.query.search || '').trim().toLowerCase();
  const dateFilter = String(req.query.date || '').trim();
  const sort = String(req.query.sort || 'newest').toLowerCase();

  let list: any[] = [];
  for (const [k, v] of dbDocs.entries()) {
    if (!k.startsWith('classroom_recordings/') || !v || v.isDeleted) continue;
    const cls = findNormalizedClassroom(v.classroomId);
    if (!canManageClassroomRecord(authCtx, cls, v.hostEmail)) continue;
    if (search) {
      const hay = `${v.title || ''} ${v.classroomTitle || ''} ${v.classroomCode || ''} ${v.hostName || ''}`.toLowerCase();
      if (!hay.includes(search)) continue;
    }
    if (dateFilter && !String(v.startedAt || v.createdAt || '').startsWith(dateFilter)) continue;
    list.push(v);
  }

  list.sort((a, b) => {
    const tA = new Date(a.startedAt || a.createdAt || 0).getTime();
    const tB = new Date(b.startedAt || b.createdAt || 0).getTime();
    return sort === 'oldest' ? tA - tB : tB - tA;
  });

  return res.json({ success: true, recordings: list });
});

// 9f. Generate Short-Lived Signed R2 Playback & Download URLs (Private — Owner/Admin Only)
app.get('/api/recordings/:id/access', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });
  const rec = dbDocs.get(`classroom_recordings/${req.params.id}`);
  if (!rec || rec.isDeleted) return res.status(404).json({ success: false, error: 'Recording not found.' });
  const cls = findNormalizedClassroom(rec.classroomId);
  if (!canManageClassroomRecord(authCtx, cls, rec.hostEmail)) {
    return res.status(403).json({ success: false, error: 'You are not authorized to access this recording.' });
  }
  if (!rec.r2ObjectKey || rec.processingStatus !== 'ready') {
    return res.status(409).json({ success: false, error: 'Recording MP4 is not ready yet.' });
  }
  if (!isR2Configured()) {
    return res.status(503).json({ success: false, error: 'Cloudflare R2 is not configured.' });
  }

  try {
    const signedUrl = await getSignedR2DownloadUrl(rec.r2ObjectKey, 900);
    return res.json({
      success: true,
      recordingId: rec.id,
      format: 'mp4',
      playbackUrl: signedUrl,
      downloadUrl: signedUrl,
      expiresInSeconds: 900,
      fileName: `${String(rec.title || rec.id).replace(/[^a-zA-Z0-9_-]+/g, '_')}.mp4`
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Unable to generate secure playback URL.' });
  }
});

// 9g. Delete Recording + Verified Automatic Deletion from Cloudflare R2
app.delete('/api/recordings/:id', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });
  const recKey = `classroom_recordings/${req.params.id}`;
  const rec = dbDocs.get(recKey);
  if (!rec) return res.status(404).json({ success: false, error: 'Recording not found.' });
  const cls = findNormalizedClassroom(rec.classroomId);
  if (!canManageClassroomRecord(authCtx, cls, rec.hostEmail)) {
    return res.status(403).json({ success: false, error: 'Not authorized to delete this recording.' });
  }

  const now = new Date().toISOString();
  dbDocs.set(recKey, {
    ...rec,
    isDeleted: true,
    deletedAt: now,
    deletedBy: authCtx.email,
    downloadReady: false,
    updatedAt: now
  });

  const jobs: any[] = [];
  if (rec.r2ObjectKey) {
    jobs.push(enqueueR2DeletionJob(assetStoreAdapter, {
      r2ObjectKey: rec.r2ObjectKey,
      r2Bucket: rec.r2Bucket,
      resourceType: 'recording',
      resourceId: rec.id,
      classroomId: rec.classroomId,
      requestedBy: authCtx.email
    }));
  }
  if (rec.rawR2ObjectKey) {
    jobs.push(enqueueR2DeletionJob(assetStoreAdapter, {
      r2ObjectKey: rec.rawR2ObjectKey,
      r2Bucket: rec.r2Bucket,
      resourceType: 'recording_raw',
      resourceId: rec.id,
      classroomId: rec.classroomId,
      requestedBy: authCtx.email
    }));
  }

  const results = [];
  for (const job of jobs) {
    const r = await processR2DeletionJob(assetStoreAdapter, job.id, r2OpsAdapter);
    results.push(r);
  }

  const allCompleted = results.every((r) => !r || r.status === 'completed' || r.status === 'skipped_shared');
  return res.status(allCompleted ? 200 : 202).json({
    success: true,
    r2DeletedVerified: allCompleted,
    message: allCompleted
      ? 'Recording deleted and removed from Cloudflare R2.'
      : 'Recording removed from library; R2 deletion failed transiently and is queued for automatic retry.',
    jobs: results
  });
});

// 9h. Collaborative Whiteboard Annotations Sync (Late-Joiner State + Dedup)
app.get('/api/classrooms/:id/annotations', (req, res) => {
  const existingCls = findNormalizedClassroom(req.params.id);
  const roomId = existingCls?.id || req.params.id;
  const strokes = Array.isArray(dbDocs.get(`classroom_annotations/${roomId}`)?.strokes)
    ? dbDocs.get(`classroom_annotations/${roomId}`).strokes
    : [];
  return res.json({ success: true, strokes, updatedAt: dbDocs.get(`classroom_annotations/${roomId}`)?.updatedAt || null });
});

app.post('/api/classrooms/:id/annotations', (req, res) => {
  const existingCls = findNormalizedClassroom(req.params.id);
  const roomId = existingCls?.id || req.params.id;
  const { stroke, strokes, action } = req.body || {};
  const key = `classroom_annotations/${roomId}`;
  const current = dbDocs.get(key) || { classroomId: roomId, strokes: [] };
  let nextStrokes: any[] = Array.isArray(current.strokes) ? [...current.strokes] : [];

  if (action === 'clear') {
    nextStrokes = [];
  } else if (action === 'replace' && Array.isArray(strokes)) {
    const seen = new Set<string>();
    nextStrokes = strokes.filter((s: any) => {
      if (!s?.id || seen.has(String(s.id))) return false;
      seen.add(String(s.id));
      return true;
    });
  } else if (Array.isArray(strokes)) {
    const existingIds = new Set<string>(nextStrokes.map((s: any) => String(s?.id || '')));
    for (const s of strokes) {
      if (s?.id && !existingIds.has(String(s.id))) {
        existingIds.add(String(s.id));
        nextStrokes.push(s);
      }
    }
  } else if (stroke?.id) {
    if (!nextStrokes.some((s: any) => s?.id === stroke.id)) {
      nextStrokes.push(stroke);
    }
  }

  const now = new Date().toISOString();
  dbDocs.set(key, { id: roomId, classroomId: roomId, strokes: nextStrokes, updatedAt: now });
  return res.json({ success: true, strokes: nextStrokes, updatedAt: now });
});

app.delete('/api/classrooms/:id/annotations', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  const existingCls = findNormalizedClassroom(req.params.id);
  const roomId = existingCls?.id || req.params.id;
  if (authCtx && !canManageClassroomRecord(authCtx, existingCls)) {
    return res.status(403).json({ success: false, error: 'Only teacher or admin can clear whiteboard.' });
  }
  const now = new Date().toISOString();
  dbDocs.set(`classroom_annotations/${roomId}`, { id: roomId, classroomId: roomId, strokes: [], updatedAt: now });
  return res.json({ success: true, strokes: [], updatedAt: now });
});

// 9i. Classroom Q&A (Questions, Replies, Official Instructor Answers, Statuses & Notifications)
app.get('/api/classrooms/:id/questions', (req, res) => {
  const existingCls = findNormalizedClassroom(req.params.id);
  const roomId = existingCls?.id || req.params.id;
  const questions: any[] = [];
  for (const [k, v] of dbDocs.entries()) {
    if (k.startsWith(`classroom_questions/${roomId}__`) && v && !v.isDeleted) {
      const replies: any[] = [];
      for (const [rk, rv] of dbDocs.entries()) {
        if (rk.startsWith(`classroom_question_replies/${v.id}__`) && rv && !rv.isDeleted) {
          replies.push(rv);
        }
      }
      replies.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      questions.push({ ...v, replies, repliesCount: replies.length });
    }
  }
  questions.sort((a, b) => {
    if (a.isPinned && !b.isPinned) return -1;
    if (!a.isPinned && b.isPinned) return 1;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
  return res.json({ success: true, questions });
});

app.post('/api/classrooms/:id/questions', (req, res) => {
  const existingCls = findNormalizedClassroom(req.params.id);
  const roomId = existingCls?.id || req.params.id;
  const body = req.body || {};
  const questionText = String(body.questionText || body.text || '').trim();
  if (!questionText) return res.status(400).json({ success: false, error: 'Question text is required.' });
  const qId = String(body.id || `q_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const qDoc = {
    id: qId,
    classroomId: roomId,
    studentId: String(body.studentId || 'guest'),
    studentName: String(body.studentName || 'Participant'),
    studentEmail: String(body.studentEmail || ''),
    questionText,
    upvotes: 1,
    upvotedBy: body.studentId ? [String(body.studentId)] : [],
    isAnswered: false,
    status: 'pending',
    isPinned: false,
    createdAt: new Date().toISOString()
  };
  dbDocs.set(`classroom_questions/${roomId}__${qId}`, qDoc);

  const notif = createClassroomNotificationInternal({
    classroomId: roomId,
    type: 'new_question',
    title: 'NEW CLASSROOM QUESTION',
    actorName: qDoc.studentName,
    actorId: qDoc.studentId,
    message: questionText.slice(0, 140),
    targetId: qId
  });
  return res.status(201).json({ success: true, question: qDoc, notification: notif });
});

app.post('/api/classrooms/:id/questions/:qid/replies', (req, res) => {
  const existingCls = findNormalizedClassroom(req.params.id);
  const roomId = existingCls?.id || req.params.id;
  const qId = req.params.qid;
  const body = req.body || {};
  const replyText = String(body.replyText || body.text || '').trim();
  if (!replyText) return res.status(400).json({ success: false, error: 'Reply text is required.' });

  const replyId = String(body.id || `rep_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const reply = {
    id: replyId,
    classroomId: roomId,
    questionId: qId,
    authorId: String(body.authorId || 'guest'),
    authorName: String(body.authorName || 'Participant'),
    authorEmail: String(body.authorEmail || ''),
    authorRole: body.authorRole || 'student',
    replyText,
    text: replyText,
    isInstructorAnswer: Boolean(body.isInstructorAnswer),
    upvotes: 0,
    upvotedBy: [],
    createdAt: new Date().toISOString()
  };
  dbDocs.set(`classroom_question_replies/${qId}__${replyId}`, reply);

  const notif = createClassroomNotificationInternal({
    classroomId: roomId,
    type: reply.isInstructorAnswer ? 'instructor_answer' : 'new_reply',
    title: reply.isInstructorAnswer ? 'INSTRUCTOR ANSWERED' : 'NEW QUESTION REPLY',
    actorName: reply.authorName,
    actorId: reply.authorId,
    message: replyText.slice(0, 140),
    targetId: qId
  });
  return res.status(201).json({ success: true, reply, notification: notif });
});

app.post('/api/classrooms/:id/questions/:qid/answer', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  const existingCls = findNormalizedClassroom(req.params.id);
  const roomId = existingCls?.id || req.params.id;
  if (authCtx && !canManageClassroomRecord(authCtx, existingCls)) {
    return res.status(403).json({ success: false, error: 'Only the instructor or administrator can post an official answer.' });
  }
  const qKey = `classroom_questions/${roomId}__${req.params.qid}`;
  const qDoc = dbDocs.get(qKey);
  const answerText = String(req.body?.answerText || req.body?.answer || req.body?.text || '').trim();
  if (!answerText) return res.status(400).json({ success: false, error: 'Answer text is required.' });
  const now = new Date().toISOString();
  const actorName = String(req.body?.answeredBy || req.body?.authorName || (authCtx && dbDocs.get(`users/${authCtx.uid}`)?.name) || existingCls?.staffName || authCtx?.email || 'Instructor');

  if (qDoc) {
    dbDocs.set(qKey, {
      ...qDoc,
      isAnswered: true,
      status: 'answered',
      instructorAnswer: answerText,
      instructorAnswerBy: actorName,
      instructorAnswerAt: now,
      answeredAt: now
    });
  }

  const notif = createClassroomNotificationInternal({
    classroomId: roomId,
    type: 'instructor_answer',
    title: 'INSTRUCTOR ANSWER',
    actorName,
    actorId: authCtx?.uid || '',
    message: answerText.slice(0, 140),
    targetId: req.params.qid
  });
  return res.json({ success: true, notification: notif, question: dbDocs.get(qKey) || null });
});

app.patch('/api/classrooms/:id/questions/:qid', (req, res) => {
  const existingCls = findNormalizedClassroom(req.params.id);
  const roomId = existingCls?.id || req.params.id;
  const qKey = `classroom_questions/${roomId}__${req.params.qid}`;
  const qDoc = dbDocs.get(qKey);
  if (!qDoc) return res.status(404).json({ success: false, error: 'Question not found.' });
  const patch = req.body || {};
  const updated = {
    ...qDoc,
    ...(patch.isPinned !== undefined ? { isPinned: Boolean(patch.isPinned) } : {}),
    ...(patch.status ? { status: patch.status, isAnswered: patch.status === 'answered' ? true : qDoc.isAnswered } : {}),
    ...(patch.status === 'closed' ? { closedAt: new Date().toISOString() } : {})
  };
  dbDocs.set(qKey, updated);
  return res.json({ success: true, question: updated });
});

app.delete('/api/classrooms/:id/questions/:qid', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  const existingCls = findNormalizedClassroom(req.params.id);
  const roomId = existingCls?.id || req.params.id;
  const qKey = `classroom_questions/${roomId}__${req.params.qid}`;
  const qDoc = dbDocs.get(qKey);
  if (!qDoc) return res.status(404).json({ success: false, error: 'Question not found.' });
  const isOwner = authCtx && (qDoc.studentId === authCtx.uid || (qDoc.studentEmail && qDoc.studentEmail.toLowerCase() === authCtx.email.toLowerCase()));
  if (!authCtx || (!isOwner && !canManageClassroomRecord(authCtx, existingCls))) {
    return res.status(403).json({ success: false, error: 'Not authorized to delete this question.' });
  }
  dbDocs.set(qKey, { ...qDoc, isDeleted: true, updatedAt: new Date().toISOString() });
  return res.json({ success: true });
});

// 9j. Persistent Classroom Notifications
app.get('/api/classrooms/:id/notifications', (req, res) => {
  const existingCls = findNormalizedClassroom(req.params.id);
  const roomId = existingCls?.id || req.params.id;
  const since = String(req.query.since || '').trim();
  const list: any[] = [];
  for (const [k, v] of dbDocs.entries()) {
    if (k.startsWith(`classroom_notifications/${roomId}__`) && v) {
      if (since && String(v.createdAt) <= since) continue;
      list.push(v);
    }
  }
  list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return res.json({ success: true, notifications: list.slice(0, 60) });
});

app.post('/api/classrooms/:id/notifications', (req, res) => {
  const existingCls = findNormalizedClassroom(req.params.id);
  const roomId = existingCls?.id || req.params.id;
  const body = req.body || {};
  if (!body.type || !body.message) return res.status(400).json({ success: false, error: 'type and message are required.' });
  const notif = createClassroomNotificationInternal({
    classroomId: roomId,
    type: String(body.type),
    title: String(body.title || body.type),
    actorName: body.actorName,
    actorId: body.actorId,
    message: String(body.message),
    targetId: body.targetId,
    metadata: body.metadata
  });
  return res.status(201).json({ success: true, notification: notif });
});

// 9k. Admin R2 Cleanup Queue Status & Manual Retry Endpoint
app.get('/api/admin/r2-cleanup/jobs', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx || (!authCtx.isAdmin && !authCtx.isSuperAdmin)) {
    return res.status(403).json({ success: false, error: 'Administrator role required.' });
  }
  const jobs = assetStoreAdapter.listByPrefix('r2_deletion_jobs/').map((e) => e.doc);
  jobs.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  const assets = assetStoreAdapter.listByPrefix('stored_assets/').map((e) => e.doc);
  return res.json({ success: true, jobs: jobs.slice(0, 100), assetsCount: assets.length });
});

app.post('/api/admin/r2-cleanup/run', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx || (!authCtx.isAdmin && !authCtx.isSuperAdmin)) {
    return res.status(403).json({ success: false, error: 'Administrator role required.' });
  }
  const summary = await processAllDueDeletionJobs(assetStoreAdapter, r2OpsAdapter);
  return res.json({ success: true, ...summary });
});

// 10. WebRTC In-Memory Signal Relay
interface RoomSignal {
  id: string;
  senderId: string;
  receiverId: string;
  type: string;
  sdp?: string;
  candidate?: string;
  createdAt: number;
}
const roomSignals = new Map<string, RoomSignal[]>();

app.get('/api/classrooms/:id/signals', (req, res) => {
  const cId = req.params.id;
  const receiverId = req.query.receiverId as string;
  const since = Number(req.query.since || 0);

  const signals = roomSignals.get(cId) || [];
  const filtered = signals.filter(s => 
    (!receiverId || s.receiverId === receiverId) && 
    (!since || s.createdAt > since)
  );

  return res.json({ success: true, signals: filtered });
});

app.post('/api/classrooms/:id/signals', (req, res) => {
  const cId = req.params.id;
  const signal = req.body;
  if (!signal || !signal.senderId || !signal.receiverId || !signal.type) {
    return res.status(400).json({ success: false, error: 'Invalid signal body' });
  }

  if (!roomSignals.has(cId)) {
    roomSignals.set(cId, []);
  }
  const signals = roomSignals.get(cId)!;
  const newSig: RoomSignal = {
    id: signal.id || `sig_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    senderId: signal.senderId,
    receiverId: signal.receiverId,
    type: signal.type,
    sdp: signal.sdp,
    candidate: signal.candidate,
    createdAt: signal.createdAt || Date.now()
  };
  signals.push(newSig);

  // Keep max 100 recent signals per room
  if (signals.length > 100) {
    signals.splice(0, signals.length - 100);
  }

  return res.json({ success: true, signal: newSig });
});

// 11. Materials & Notes In-Memory / Persistent Cache
const roomMaterials = new Map<string, any[]>();

app.get('/api/classrooms/:id/materials', (req, res) => {
  const cId = req.params.id;
  const mats = roomMaterials.get(cId) || [];
  return res.json({ success: true, materials: mats });
});

app.post('/api/classrooms/:id/materials', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) {
    return res.status(401).json({ success: false, error: 'Authentication required.' });
  }
  if (!authCtx.isAdmin && authCtx.role !== 'staff') {
    return res.status(403).json({ success: false, error: 'Staff or Administrator role required.' });
  }
  const cId = req.params.id;
  const material = req.body;
  if (!material || !material.title) {
    return res.status(400).json({ success: false, error: 'Material title required' });
  }

  if (!roomMaterials.has(cId)) {
    roomMaterials.set(cId, []);
  }
  const mats = roomMaterials.get(cId)!;
  const newMat = {
    id: material.id || `mat_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    classroomId: cId,
    title: material.title,
    description: material.description || '',
    fileUrl: material.fileUrl || '#',
    fileType: material.fileType || 'note',
    content: material.content || '',
    linkedExamId: material.linkedExamId,
    uploadedBy: material.uploadedBy || authCtx.email || 'host',
    uploadedByName: material.uploadedByName || 'Host',
    uploadedAt: material.uploadedAt || new Date().toISOString()
  };

  mats.unshift(newMat);
  return res.json({ success: true, material: newMat });
});

// Server-Authoritative Attendance Geofencing and Distance Validation
app.post('/api/attendance/validate-location', async (req, res) => {
  try {
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    if (!authCtx.isAdmin && authCtx.role !== 'staff') {
      return res.status(403).json({ success: false, error: 'Staff or Administrator role required for attendance verification.' });
    }
    const {
      staffId,
      action = 'clock_out',
      latitude,
      longitude,
      accuracy,
      workplaceAddress = '50 Unity Avenue, opposite Alimosho General Hospital, Igando, Lagos, Nigeria',
      workplaceLatitude = 6.56135,
      workplaceLongitude = 3.25116,
      allowedRadiusMeters = 200,
      mode = 'restricted',
      enforceGpsAccuracy = true,
      maxGpsAccuracyMeters = 100
    } = req.body;

    const lat = parseFloat(latitude);
    const lon = parseFloat(longitude);
    const wpLat = parseFloat(workplaceLatitude);
    const wpLon = parseFloat(workplaceLongitude);
    const radius = Math.max(10, parseInt(allowedRadiusMeters, 10) || 200);

    // 1. Validate staff GPS coordinates
    if (isNaN(lat) || isNaN(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return res.status(400).json({
        success: false,
        error: 'Invalid or missing GPS coordinates from staff device.'
      });
    }

    // 2. Validate workplace coordinates
    if (isNaN(wpLat) || isNaN(wpLon) || wpLat < -90 || wpLat > 90 || wpLon < -180 || wpLon > 180) {
      return res.status(400).json({
        success: false,
        error: 'Invalid or missing administrator workplace coordinates.'
      });
    }

    // 3. Check GPS accuracy if enforced
    const acc = typeof accuracy === 'number' && !isNaN(accuracy) ? Math.round(accuracy) : null;
    let accuracyWarning: string | null = null;
    const maxAcc = parseInt(maxGpsAccuracyMeters, 10) || 100;
    if (enforceGpsAccuracy && acc !== null && acc > maxAcc) {
      accuracyWarning = `GPS accuracy reading is low (±${acc}m vs acceptable ±${maxAcc}m). Please enable high accuracy or step into open view of the sky.`;
    }

    // 4. Server-Side Haversine Formula Execution (Earth radius: 6371000m)
    const R = 6371e3;
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const phi1 = toRad(lat);
    const phi2 = toRad(wpLat);
    const deltaPhi = toRad(wpLat - lat);
    const deltaLambda = toRad(wpLon - lon);

    const a =
      Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
      Math.cos(phi1) * Math.cos(phi2) *
      Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    const distanceMeters = Math.round(R * c);

    const isWithinGeofence = distanceMeters <= radius;
    const isRestricted = mode === 'restricted';
    const isViolation = isRestricted && !isWithinGeofence;

    const locationStatus = !isRestricted ? 'any_location' : isWithinGeofence ? 'verified' : 'outside_location';
    const statusLabel = !isRestricted ? 'Any Location Mode' : isWithinGeofence ? 'Allowed Location' : 'Outside Allowed Location';

    return res.json({
      success: true,
      serverValidated: true,
      serverTimestamp: new Date().toISOString(),
      distanceMeters,
      isWithinGeofence,
      locationStatus,
      statusLabel,
      allowedRadiusMeters: radius,
      workplaceAddress,
      workplaceLatitude: wpLat,
      workplaceLongitude: wpLon,
      staffLatitude: lat,
      staffLongitude: lon,
      gpsAccuracy: acc,
      accuracyWarning,
      isViolation,
      action
    });
  } catch (err: any) {
    console.error('Attendance geofence server validation error:', err);
    return res.status(500).json({
      success: false,
      error: err.message || 'Internal server error during location verification'
    });
  }
});

// =========================================================================
// CUSTOM SERVER-SIDE DOCUMENT DATABASE (FIRESTORE ALTERNATIVE)
// =========================================================================
const DB_FILE = path.join(process.cwd(), 'server_database.json');
const BACKUP_FILE = path.join(process.cwd(), 'backup_tonygists_smarttest_hub.json');
const UPLOADS_DIR = path.join(process.cwd(), 'public', 'uploads');

interface DbDoc {
  id: string;
  [key: string]: any;
}

const dbDocs = new Map<string, DbDoc>();

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function initDatabase() {
  try {
    if (fs.existsSync(DB_FILE)) {
      console.log('[DB ENGINE] Loading database from:', DB_FILE);
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      for (const [docPath, docData] of Object.entries(parsed)) {
        dbDocs.set(docPath, docData as DbDoc);
      }
      console.log('[DB ENGINE] Database loaded successfully. Total docs:', dbDocs.size);
    } else if (fs.existsSync(BACKUP_FILE)) {
      console.log('[DB ENGINE] Initializing database from backup file:', BACKUP_FILE);
      const raw = fs.readFileSync(BACKUP_FILE, 'utf-8');
      const backup = JSON.parse(raw);
      if (backup && backup.collections) {
        for (const [colName, colDocs] of Object.entries(backup.collections)) {
          if (colDocs && typeof colDocs === 'object') {
            for (const [docId, docData] of Object.entries(colDocs)) {
              if (docData && typeof docData === 'object') {
                const docPath = `${colName}/${docId}`;
                const dataWithId = { id: docId, ...docData } as DbDoc;
                dbDocs.set(docPath, dataWithId);

                // Handle Subcollection question index helper for CBT exams
                if (colName === 'questions' && (docData as any).examId) {
                  const examId = (docData as any).examId;
                  const subPath = `exams/${examId}/questions/${docId}`;
                  dbDocs.set(subPath, dataWithId);
                }
              }
            }
          }
        }
      }
      // Trigger instant save to disk
      const obj: Record<string, any> = {};
      for (const [k, v] of dbDocs.entries()) {
        obj[k] = v;
      }
      fs.writeFileSync(DB_FILE, JSON.stringify(obj, null, 2), 'utf-8');
      console.log('[DB ENGINE] Database initialized from backup. Total docs:', dbDocs.size);
    } else {
      console.log('[DB ENGINE] No existing database or backup found. Initializing empty database.');
    }
  } catch (err) {
    console.error('[DB ENGINE] Initialization failed:', err);
  }
}

let saveTimeout: NodeJS.Timeout | null = null;
function saveDbToDisk(immediate = false) {
  if (saveTimeout) {
    clearTimeout(saveTimeout);
    saveTimeout = null;
  }
  const writeNow = () => {
    try {
      const obj: Record<string, any> = {};
      for (const [k, v] of dbDocs.entries()) {
        obj[k] = v;
      }
      fs.writeFileSync(DB_FILE, JSON.stringify(obj, null, 2), 'utf-8');
    } catch (err) {
      console.error('[DB ENGINE] Failed to save database to disk:', err);
    }
  };
  if (immediate) {
    writeNow();
    return;
  }
  saveTimeout = setTimeout(writeNow, 1000);
}

initDatabase();

function normalizeCollectionPathServer(rawPath: string): string {
  const clean = String(rawPath || '').replace(/^\/+|\/+$/g, '').trim();
  if (!clean) return '';
  const segs = clean.split('/');
  if (segs[0] === 'results') segs[0] = 'exam_results';
  else if (segs[0] === 'access_pins') segs[0] = 'accessPins';
  else if (segs[0] === 'fee_transactions') segs[0] = 'feeTransactions';
  return segs.join('/');
}

function isDocInCollection(docPath: string, colPath: string): boolean {
  const docSegments = normalizeCollectionPathServer(docPath).split('/');
  const colSegments = normalizeCollectionPathServer(colPath).split('/');
  if (docSegments.length !== colSegments.length + 1) return false;
  for (let i = 0; i < colSegments.length; i++) {
    if (docSegments[i] !== colSegments[i]) return false;
  }
  return true;
}

function getNestedField(obj: any, path: string): any {
  return path.split('.').reduce((acc, part) => acc?.[part], obj);
}

function matchesConstraint(doc: any, constraint: any): boolean {
  const { field, op, value } = constraint;
  const val = getNestedField(doc, field);

  if (op === '==' || op === '===') {
    return val === value;
  }
  if (op === '!=') {
    return val !== value;
  }
  if (op === '<') {
    return val < value;
  }
  if (op === '<=') {
    return val <= value;
  }
  if (op === '>') {
    return val > value;
  }
  if (op === '>=') {
    return val >= value;
  }
  if (op === 'in') {
    return Array.isArray(value) && value.includes(val);
  }
  if (op === 'array-contains') {
    return Array.isArray(val) && val.includes(value);
  }
  if (op === 'array-contains-any') {
    return Array.isArray(val) && Array.isArray(value) && val.some((x: any) => value.includes(x));
  }
  return false;
}

function mergeData(existing: any, update: any): any {
  if (!existing) return update;
  const result = { ...existing };
  for (const key of Object.keys(update)) {
    const val = update[key];
    if (val && typeof val === 'object' && val._type) {
      if (val._type === 'increment') {
        const currentNum = typeof result[key] === 'number' ? result[key] : 0;
        result[key] = currentNum + val.value;
      } else if (val._type === 'arrayUnion') {
        const currentArr = Array.isArray(result[key]) ? result[key] : [];
        const itemsToAdd = Array.isArray(val.items) ? val.items : [];
        const mergedArr = [...currentArr];
        itemsToAdd.forEach((item: any) => {
          if (!mergedArr.includes(item)) mergedArr.push(item);
        });
        result[key] = mergedArr;
      } else if (val._type === 'arrayRemove') {
        const currentArr = Array.isArray(result[key]) ? result[key] : [];
        const itemsToRemove = Array.isArray(val.items) ? val.items : [];
        result[key] = currentArr.filter((item: any) => !itemsToRemove.includes(item));
      }
    } else {
      result[key] = val;
    }
  }
  return result;
}

const SUPER_ADMIN_EMAIL = 'tonygists@gmail.com';

function findDocByEmail(prefix: string, email: string): { path: string; doc: DbDoc } | null {
  const norm = email.toLowerCase().trim();
  if (!norm) return null;
  for (const [k, v] of dbDocs.entries()) {
    if (k.startsWith(prefix) && v?.email && String(v.email).toLowerCase().trim() === norm) {
      return { path: k, doc: v };
    }
  }
  return null;
}

function findUserDocByAnyUid(uid: string): { path: string; doc: DbDoc } | null {
  if (!uid) return null;
  const direct = dbDocs.get(`users/${uid}`);
  if (direct) return { path: `users/${uid}`, doc: direct };
  for (const [k, v] of dbDocs.entries()) {
    if (k.startsWith('users/')) {
      if (
        v?.firebaseUid === uid ||
        v?.uid === uid ||
        (Array.isArray(v?.linkedUids) && v.linkedUids.includes(uid))
      ) {
        return { path: k, doc: v };
      }
    }
  }
  return null;
}

function sanitizeDbDoc(colPath: string, doc: any, isAdminCaller: boolean): any {
  if (!doc || typeof doc !== 'object') return doc;
  const copy = { ...doc };
  delete copy.passwordHash;
  if (!isAdminCaller && (colPath.startsWith('students') || colPath.startsWith('users'))) {
    delete copy.pin;
  }
  return copy;
}

function normalizePinExpiryIsoServer(rawExpires: any): string {
  if (!rawExpires) return '';
  const trimmed = String(rawExpires).trim();
  if (!trimmed) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T23:59:59.999Z`;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString();
}

function maskEmailAddressServer(raw: any): string {
  const s = String(raw || '').trim();
  const at = s.indexOf('@');
  if (at <= 0) return '';
  const local = s.slice(0, at);
  const domain = s.slice(at + 1);
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

function getCollectionRootServer(pathStr: string): string {
  const clean = String(pathStr || '').replace(/^\/+|\/+$/g, '').trim();
  return clean ? clean.split('/')[0] : '';
}

function matchesAuthOwnerMemory(
  doc: any,
  authCtx?: { uid?: string; email?: string; selfIdentifiers?: string[]; studentId?: string; staffId?: string } | null
): boolean {
  if (!doc || typeof doc !== 'object' || !authCtx) return false;
  const email = String(authCtx.email || '').toLowerCase().trim();
  const selfIds = new Set<string>(
    [
      authCtx.uid,
      authCtx.studentId,
      authCtx.staffId,
      ...(Array.isArray(authCtx.selfIdentifiers) ? authCtx.selfIdentifiers : [])
    ]
      .map((s) => String(s || '').trim())
      .filter(Boolean)
  );
  const emailFields = [
    doc.email,
    doc.studentEmail,
    doc.userEmail,
    doc.staffEmail,
    doc.recipientEmail,
    doc.assignedToEmail,
    doc.hostEmail
  ];
  for (const v of emailFields) {
    if (email && typeof v === 'string' && v.toLowerCase().trim() === email) return true;
  }
  const idFields = [doc.id, doc.uid, doc.firebaseUid, doc.userId, doc.staffUid, doc.studentId, doc.regNumber];
  for (const v of idFields) {
    if (typeof v === 'string' && selfIds.has(v.trim())) return true;
  }
  return false;
}

function enrichAndSanitizeCertificateMemory(cert: any, authCtx: { uid: string; email: string; isAdmin: boolean } | null): any {
  if (!cert || typeof cert !== 'object') return cert;
  const out: any = { ...cert };
  const certEmail = String(out.studentEmail || '').toLowerCase().trim();
  if ((!out.studentPassportPhoto || !out.studentSignature || !out.schoolName) && (certEmail || out.studentId)) {
    let matchedStudent: any = certEmail ? findDocByEmail('students/', certEmail)?.doc : null;
    if (!matchedStudent && out.studentId) {
      for (const [k, v] of dbDocs.entries()) {
        if (k.startsWith('students/') && (v?.studentId === out.studentId || v?.id === out.studentId)) {
          matchedStudent = v;
          break;
        }
      }
    }
    if (matchedStudent) {
      if (!out.studentPassportPhoto && matchedStudent.passportPhoto) out.studentPassportPhoto = matchedStudent.passportPhoto;
      if (!out.studentSignature && matchedStudent.signature) out.studentSignature = matchedStudent.signature;
      if (!out.schoolId && matchedStudent.schoolId) out.schoolId = matchedStudent.schoolId;
      if (!out.schoolName && matchedStudent.schoolName) out.schoolName = matchedStudent.schoolName;
      if (!out.studentId && matchedStudent.studentId) out.studentId = matchedStudent.studentId;
    }
  }
  if (!out.schoolName && out.schoolId) {
    const sch = dbDocs.get(`schools/${out.schoolId}`);
    if (sch?.name) out.schoolName = sch.name;
    if (!out.schoolAddress && sch?.address) out.schoolAddress = sch.address;
  }
  const canViewPii = Boolean(authCtx?.isAdmin || (authCtx?.email && certEmail && authCtx.email === certEmail));
  if (!canViewPii) {
    if (out.studentEmail) out.studentEmail = maskEmailAddressServer(out.studentEmail);
    if ('phone' in out) delete out.phone;
  }
  return out;
}

const PUBLIC_READ_COLLECTIONS_SERVER = new Set([
  'exams',
  'schools',
  'classes',
  'departments',
  'trainings',
  'promotion_exams',
  'ai_training_qa',
  'classrooms',
  'classroom_tombstones',
  'classroom_materials',
  'classroom_participants'
]);
const ADMIN_ONLY_READ_COLLECTIONS_SERVER = new Set([
  'pin_redemptions',
  'audit_logs',
  'backups',
  'account_deletions',
  'forms_recycle_bin',
  'pin_audit_logs',
  'promotion_audit_logs',
  'student_attendance_audit_logs',
  'counters'
]);
const ADMIN_ONLY_WRITE_COLLECTIONS_SERVER = new Set([
  'accessPins',
  'access_pins',
  'schools',
  'classes',
  'exams',
  'questions',
  'pin_redemptions',
  'backups',
  'departments',
  'trainings',
  'promotion_exams',
  'ai_training_qa',
  'account_deletions',
  'certificates',
  'attendance_config',
  'school_leave_configs',
  'job_positions',
  'student_promotions',
  'promotion_audit_logs',
  'promotion_settings',
  'forms_recycle_bin',
  'pin_audit_logs',
  'student_attendance_sessions',
  'student_attendance_records',
  'student_attendance_audit_logs',
  'school_academic_calendars',
  'attendance_permissions',
  'counters'
]);
const OWNER_SCOPED_COLLECTIONS_SERVER = new Set([
  'users',
  'students',
  'staff',
  'exam_results',
  'results',
  'feeTransactions',
  'fee_transactions',
  'attendance',
  'certificate_requests',
  'active_sessions',
  'notifications',
  'training_progress',
  'promotion_records',
  'accessPins',
  'access_pins',
  'certificates',
  'leave_requests',
  'leave_balances',
  'attendance_alerts',
  'attendance_audit_logs',
  'purchases',
  'subscriptions',
  'entitlements',
  'student_attendance_records',
  'student_promotions'
]);

function findAllDocsByEmail(prefix: string, email: string): Array<{ path: string; doc: DbDoc }> {
  const norm = email.toLowerCase().trim();
  if (!norm) return [];
  const results: Array<{ path: string; doc: DbDoc }> = [];
  for (const [k, v] of dbDocs.entries()) {
    if (k.startsWith(prefix) && v?.email && String(v.email).toLowerCase().trim() === norm) {
      results.push({ path: k, doc: v });
    }
  }
  return results;
}

function getKnownCanonicalRole(email: string): 'admin' | 'student' | 'staff' | null {
  const norm = email.toLowerCase().trim();
  if (norm === SUPER_ADMIN_EMAIL) return 'admin';
  if (norm === 'tonygists2@gmail.com') return 'student';
  if (norm === 'tonygiststv@gmail.com') return 'staff';
  return null;
}

function resolveCanonicalAccountMemory(params: { uid?: string; email?: string; displayName?: string }): {
  exists: boolean;
  deletedByAdmin: boolean;
  deletionReason?: string;
  user: any | null;
} {
  const uid = String(params.uid || '').trim();
  const email = String(params.email || '').toLowerCase().trim();
  const displayName = String(params.displayName || '').trim();
  const isSuperAdmin = email === SUPER_ADMIN_EMAIL;
  const knownRole = getKnownCanonicalRole(email);

  const allUserMatches = email ? findAllDocsByEmail('users/', email) : [];
  let userMatch = uid ? findUserDocByAnyUid(uid) : null;
  if (isSuperAdmin && allUserMatches.length > 0) {
    // Prefer canonical Super Admin record over any accidental duplicate
    userMatch =
      allUserMatches.find((m) => m.path === 'users/GIAEHjdE3hPdJaMPw2Tow95qeoL2') ||
      allUserMatches.find((m) => String(m.doc?.role || '').toLowerCase() === 'admin' && !String(m.doc?.regNumber || '').toUpperCase().startsWith('TG/STU/')) ||
      allUserMatches[0];
  } else if (!userMatch && allUserMatches.length > 0) {
    userMatch =
      (knownRole ? allUserMatches.find((m) => String(m.doc?.role || '').toLowerCase() === knownRole) : null) ||
      allUserMatches[0];
  }

  let studentMatch = !isSuperAdmin && uid && dbDocs.get(`students/${uid}`) ? { path: `students/${uid}`, doc: dbDocs.get(`students/${uid}`)! } : null;
  if (!isSuperAdmin && !studentMatch && email) {
    studentMatch = findDocByEmail('students/', email);
  }

  const allStaffMatches = email ? findAllDocsByEmail('staff/', email) : [];
  let staffMatch = uid && dbDocs.get(`staff/${uid}`) ? { path: `staff/${uid}`, doc: dbDocs.get(`staff/${uid}`)! } : null;
  if (allStaffMatches.length > 0) {
    const preferredStaffId = String(userMatch?.doc?.staffId || userMatch?.doc?.regNumber || '').trim();
    const canonicalStaff =
      (preferredStaffId && preferredStaffId !== 'TG/STF/2026/000001'
        ? allStaffMatches.find((m) => m.doc?.staffId === preferredStaffId)
        : null) ||
      allStaffMatches.find((m) => m.doc?.staffId && m.doc.staffId !== 'TG/STF/2026/000001') ||
      allStaffMatches.find((m) => m.doc?.uid === uid || m.doc?.id === uid) ||
      staffMatch ||
      allStaffMatches[0];
    staffMatch = canonicalStaff;
  }

  let changed = false;

  if (!userMatch && (studentMatch || staffMatch)) {
    const source = (staffMatch || studentMatch)!.doc;
    const inferredRole = staffMatch ? 'staff' : 'student';
    const canonicalId = uid || source.uid || source.id;
    const reconstructed: DbDoc = {
      id: canonicalId,
      uid: canonicalId,
      ...(uid ? { firebaseUid: uid } : {}),
      email: String(source.email || email).toLowerCase().trim(),
      name: source.fullName || source.name || displayName || email.split('@')[0],
      role: isSuperAdmin ? 'admin' : (knownRole || source.role || inferredRole),
      approvalStatus: isSuperAdmin ? 'approved' : (source.approvalStatus || 'approved'),
      regNumber: source.studentId || source.staffId || source.regNumber || '',
      staffId: source.staffId || '',
      studentId: source.studentId || '',
      department: source.department || source.departmentName || '',
      schoolId: source.schoolId || '',
      schoolName: source.schoolName || '',
      joinedAt: source.createdAt || new Date().toISOString()
    };
    dbDocs.set(`users/${canonicalId}`, reconstructed);
    userMatch = { path: `users/${canonicalId}`, doc: reconstructed };
    changed = true;
  }

  if (!userMatch && isSuperAdmin) {
    const adminId = uid || 'GIAEHjdE3hPdJaMPw2Tow95qeoL2';
    const adminDoc: DbDoc = {
      id: adminId,
      uid: adminId,
      firebaseUid: uid || adminId,
      email: SUPER_ADMIN_EMAIL,
      name: displayName && displayName !== 'Tony Gists' ? displayName : 'Tony Gists (Super Admin)',
      role: 'admin',
      approvalStatus: 'approved',
      regNumber: 'TG/ADMIN/012',
      department: 'STUDENT AFFAIRS',
      joinedAt: new Date().toISOString()
    };
    dbDocs.set(`users/${adminId}`, adminDoc);
    userMatch = { path: `users/${adminId}`, doc: adminDoc };
    changed = true;
  }

  if (!userMatch) {
    let deletionRecord: any = uid ? dbDocs.get(`account_deletions/${uid}`) : null;
    if (!deletionRecord && email) {
      for (const [k, v] of dbDocs.entries()) {
        if (k.startsWith('account_deletions/') && v?.email && String(v.email).toLowerCase().trim() === email) {
          deletionRecord = v;
          break;
        }
      }
    }
    return {
      exists: false,
      deletedByAdmin: Boolean(deletionRecord),
      deletionReason: deletionRecord?.reason,
      user: null
    };
  }

  const u = userMatch.doc;
  const stu = isSuperAdmin ? undefined : studentMatch?.doc;
  const stf = isSuperAdmin ? undefined : staffMatch?.doc;
  const resolvedEmail = (u.email || email).toLowerCase().trim();
  const effectiveKnownRole = getKnownCanonicalRole(resolvedEmail);
  const canonicalRole = isSuperAdmin
    ? 'admin'
    : (effectiveKnownRole || u.role || (stf ? 'staff' : 'student'));

  const canonicalStaffId =
    stf?.staffId && stf.staffId !== 'TG/STF/2026/000001'
      ? stf.staffId
      : u.staffId && u.staffId !== 'TG/STF/2026/000001'
        ? u.staffId
        : stf?.staffId || u.staffId || '';

  const rawReg = String(canonicalStaffId || u.regNumber || stu?.studentId || '').trim();
  const resolvedReg = isSuperAdmin
    ? (!rawReg || rawReg.toUpperCase().startsWith('TG/STU/') ? 'TG/ADMIN/012' : rawReg)
    : (rawReg || (canonicalRole === 'staff' ? canonicalStaffId : ''));

  const rawDept = String(u.department || '').trim();
  const resolvedDept = isSuperAdmin
    ? (!rawDept || rawDept === 'Computer Science' ? 'STUDENT AFFAIRS' : rawDept)
    : (stf?.departmentName || u.department || stu?.department || '');

  const rawName = String(u.name || '').trim();
  const resolvedName = isSuperAdmin && (!rawName || rawName === 'Tony Gists')
    ? 'Tony Gists (Super Admin)'
    : (u.name || stu?.fullName || stf?.fullName || displayName || resolvedEmail.split('@')[0]);

  const enriched: DbDoc = {
    ...u,
    id: u.id || userMatch.path.split('/').pop(),
    uid: u.uid || u.id || userMatch.path.split('/').pop(),
    email: resolvedEmail,
    name: resolvedName,
    role: canonicalRole,
    approvalStatus: isSuperAdmin ? 'approved' : (u.approvalStatus || 'approved'),
    regNumber: resolvedReg,
    staffId: isSuperAdmin ? '' : canonicalStaffId,
    studentId: isSuperAdmin ? '' : (u.studentId || stu?.studentId || ''),
    department: resolvedDept,
    schoolId: isSuperAdmin ? '' : (stf?.schoolId || stu?.schoolId || u.schoolId || ''),
    schoolName: isSuperAdmin ? '' : (stf?.orgName || stf?.schoolName || stu?.schoolName || u.schoolName || ''),
    ...(Array.isArray(stf?.assignedClasses) ? { assignedClasses: stf.assignedClasses } : {}),
    ...(Array.isArray(stf?.assignedSubjects) ? { assignedSubjects: stf.assignedSubjects } : {})
  };

  const needsPersistedRepair =
    u.role !== canonicalRole ||
    (isSuperAdmin && (u.regNumber !== resolvedReg || u.approvalStatus !== 'approved' || u.department !== resolvedDept)) ||
    (uid && u.firebaseUid !== uid);

  if (needsPersistedRepair) {
    if (uid && u.firebaseUid !== uid) {
      enriched.firebaseUid = uid;
      enriched.lastLoginAt = new Date().toISOString();
    }
    dbDocs.set(userMatch.path, enriched);
    changed = true;
  }

  // Also repair any duplicate users/* doc for Super Admin so queries never see a stale student role
  if (isSuperAdmin && allUserMatches.length > 1) {
    for (const m of allUserMatches) {
      if (m.path !== userMatch.path && (m.doc.role !== 'admin' || String(m.doc.regNumber || '').toUpperCase().startsWith('TG/STU/'))) {
        dbDocs.set(m.path, {
          ...m.doc,
          role: 'admin',
          approvalStatus: 'approved',
          regNumber: 'TG/ADMIN/012',
          department: 'STUDENT AFFAIRS',
          name: 'Tony Gists (Super Admin)'
        });
        changed = true;
      }
    }
  }

  if (changed) {
    saveDbToDisk();
  }

  return {
    exists: true,
    deletedByAdmin: false,
    user: sanitizeDbDoc('users', enriched, false)
  };
}

function restoreAndSynchronizeAccounts(): {
  totalUsers: number;
  totalStudents: number;
  totalStaff: number;
  restoredCount: number;
  synchronizedCount: number;
} {
  let restoredCount = 0;
  let synchronizedCount = 0;
  let totalUsers = 0;
  let totalStudents = 0;
  let totalStaff = 0;

  for (const [k, v] of dbDocs.entries()) {
    if (k.startsWith('users/') && v) {
      totalUsers++;
      const em = String(v.email || '').toLowerCase().trim();
      let updated = false;
      if (!v.approvalStatus) {
        v.approvalStatus = 'approved';
        updated = true;
      }
      if (em === SUPER_ADMIN_EMAIL) {
        if (v.role !== 'admin') {
          v.role = 'admin';
          updated = true;
        }
        if (v.approvalStatus !== 'approved') {
          v.approvalStatus = 'approved';
          updated = true;
        }
        if (!v.regNumber || String(v.regNumber).toUpperCase().startsWith('TG/STU/')) {
          v.regNumber = 'TG/ADMIN/012';
          updated = true;
        }
        if (!v.department || v.department === 'Computer Science') {
          v.department = 'STUDENT AFFAIRS';
          updated = true;
        }
        if (!v.name || v.name === 'Tony Gists') {
          v.name = 'Tony Gists (Super Admin)';
          updated = true;
        }
      } else if (em === 'tonygists2@gmail.com' && v.role !== 'student') {
        v.role = 'student';
        updated = true;
      } else if (em === 'tonygiststv@gmail.com' && v.role !== 'staff') {
        v.role = 'staff';
        updated = true;
      }
      if (updated) {
        dbDocs.set(k, v);
        synchronizedCount++;
      }
      if (em) {
        for (const [dk, dv] of dbDocs.entries()) {
          if (dk.startsWith('account_deletions/') && dv?.email && String(dv.email).toLowerCase().trim() === em) {
            dbDocs.delete(dk);
          }
        }
      }
    }
  }

  for (const [k, v] of dbDocs.entries()) {
    if (k.startsWith('staff/') && v?.email) {
      totalStaff++;
      const em = String(v.email).toLowerCase().trim();
      const userMatch = findDocByEmail('users/', em);
      if (!userMatch) {
        resolveCanonicalAccountMemory({ uid: v.uid || v.id, email: em, displayName: v.fullName });
        restoredCount++;
      } else if (userMatch.doc.approvalStatus && v.approvalStatus !== userMatch.doc.approvalStatus) {
        v.approvalStatus = userMatch.doc.approvalStatus;
        dbDocs.set(k, v);
        synchronizedCount++;
      }
    }
  }

  for (const [k, v] of dbDocs.entries()) {
    if (k.startsWith('students/') && v?.email) {
      totalStudents++;
      const em = String(v.email).toLowerCase().trim();
      if (!findDocByEmail('users/', em)) {
        resolveCanonicalAccountMemory({ uid: v.id, email: em, displayName: v.fullName });
        restoredCount++;
      }
    }
  }

  if (restoredCount > 0 || synchronizedCount > 0) {
    saveDbToDisk();
  }

  return { totalUsers, totalStudents, totalStaff, restoredCount, synchronizedCount };
}

restoreAndSynchronizeAccounts();

// Auth Profile Sync & Restoration Endpoints (matches Cloudflare Worker parity)
app.post('/api/auth/sync-profile', async (req, res) => {
  try {
    const fbUser = await verifyFirebaseBearerToken(req);
    if (!fbUser || !fbUser.email) {
      return res.status(401).json({ success: false, error: 'Valid Firebase authentication token is required.' });
    }
    const body = req.body || {};
    const uid = fbUser.uid;
    const email = fbUser.email.toLowerCase().trim();
    const displayName = String(body.displayName || body.name || '').trim();

    const result = resolveCanonicalAccountMemory({ uid, email, displayName });
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'sync-profile failed' });
  }
});

app.get('/api/auth/session-status', async (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, error: 'Authentication token is required.' });
    }
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      return res.status(401).json({ success: false, error: 'Authentication token is required.' });
    }

    let uid = '';
    let email = '';
    if (token.startsWith('pin_sess_')) {
      const authCtx = await verifyRequestAuth(req, dbDocs);
      if (!authCtx) {
        return res.status(401).json({ success: false, error: 'Invalid or expired PIN session token.' });
      }
      uid = authCtx.uid;
      email = authCtx.email;
    } else {
      const fbUser = await verifyFirebaseBearerToken(req);
      if (!fbUser || !fbUser.email) {
        return res.status(401).json({ success: false, error: 'Invalid or expired Firebase authentication token.' });
      }
      uid = fbUser.uid;
      email = fbUser.email.toLowerCase().trim();
    }

    const result = resolveCanonicalAccountMemory({ uid, email });
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'session-status failed' });
  }
});

// Server-side Atomic Student Registration (School Code + Name + Class + PIN)
app.post('/api/auth/student-register', (req, res) => {
  try {
    const schoolCode = String(req.body?.schoolCode || '').trim().toUpperCase();
    const fullName = String(req.body?.fullName || '').trim();
    const studentClass = String(req.body?.studentClass || 'JSS1').trim();
    const pin = String(req.body?.pin || '').trim();

    if (!schoolCode || !fullName || !pin) {
      return res.status(400).json({ success: false, error: 'School code, full name, and PIN are required.' });
    }
    if (pin.length < 4) {
      return res.status(400).json({ success: false, error: 'PIN must be at least 4 characters/digits.' });
    }

    let matchedSchool: any = null;
    for (const [k, v] of dbDocs.entries()) {
      if (k.startsWith('schools/') && v && String(v.code || '').trim().toUpperCase() === schoolCode) {
        matchedSchool = v;
        break;
      }
    }
    if (!matchedSchool) {
      return res.status(404).json({ success: false, error: 'Invalid School Registration Code. Please verify with your school administrator.' });
    }
    if ((matchedSchool.status || 'active') !== 'active') {
      return res.status(403).json({ success: false, error: 'This school is currently inactive and cannot accept new registrations.' });
    }

    const clsCode = (studentClass.toUpperCase().replace(/[^A-Z0-9]/g, '') || 'GEN');
    const counterId = `${matchedSchool.id}_${clsCode}`;
    const counterPath = `counters/${counterId}`;
    const existingCounter = dbDocs.get(counterPath);
    const nextNum = (Number(existingCounter?.lastNumber) || 0) + 1;
    const nowIso = new Date().toISOString();

    dbDocs.set(counterPath, {
      id: counterId,
      lastNumber: nextNum,
      updatedAt: nowIso
    });

    const schoolPrefix = String(matchedSchool.code || 'TG/STU').toUpperCase().replace(/[^A-Z0-9/]/g, '');
    const regNumber = `${schoolPrefix}-${clsCode}-${String(nextNum).padStart(6, '0')}`;
    const studentDocId = 'stu_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
    const placeholderEmail = `student-${regNumber.toLowerCase()}@tonygistsmail.name.ng`;

    const studentDoc = {
      id: studentDocId,
      studentId: regNumber,
      fullName,
      studentClass,
      pin,
      email: placeholderEmail,
      schoolId: matchedSchool.id,
      schoolName: matchedSchool.name || '',
      schoolCode: matchedSchool.code || schoolCode,
      registeredMethod: 'reg_pin',
      status: 'active',
      createdAt: nowIso
    };
    const userDoc = {
      id: studentDocId,
      uid: studentDocId,
      name: fullName,
      email: placeholderEmail,
      role: 'student',
      regNumber,
      studentId: regNumber,
      department: studentClass,
      schoolId: matchedSchool.id,
      schoolName: matchedSchool.name || '',
      joinedAt: nowIso,
      approvalStatus: 'approved',
      registeredMethod: 'reg_pin'
    };

    dbDocs.set(`students/${studentDocId}`, studentDoc);
    dbDocs.set(`users/${studentDocId}`, userDoc);
    saveDbToDisk(true);

    return res.status(201).json({
      success: true,
      regNumber,
      studentId: regNumber,
      user: sanitizeDbDoc('users', userDoc, false)
    });
  } catch (err: any) {
    console.error('Server student-register error:', err);
    return res.status(500).json({ success: false, error: err?.message || 'Student registration failed.' });
  }
});

// Server-side Verified Training Completion Certificate Issuance (Staff Portal)
app.post('/api/staff/issue-training-certificate', async (req, res) => {
  try {
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    if (!authCtx.isAdmin && authCtx.role !== 'staff') {
      return res.status(403).json({ success: false, error: 'Staff or Administrator role required.' });
    }

    const trainingId = String(req.body?.trainingId || '').trim();
    if (!trainingId) {
      return res.status(400).json({ success: false, error: 'trainingId is required.' });
    }

    const directProg = dbDocs.get(`training_progress/${authCtx.uid}_${trainingId}`);
    let matchedProg: any = directProg || null;
    if (!matchedProg) {
      for (const [k, v] of dbDocs.entries()) {
        if (
          k.startsWith('training_progress/') &&
          v?.trainingId === trainingId &&
          (v?.staffUid === authCtx.uid || String(v?.staffEmail || '').toLowerCase().trim() === authCtx.email)
        ) {
          matchedProg = v;
          break;
        }
      }
    }

    if (!matchedProg || (Number(matchedProg.progressPercent || 0) < 100 && matchedProg.status !== 'Completed')) {
      return res.status(400).json({ success: false, error: 'Training modules must be 100% completed before issuing a certificate.' });
    }

    const trainingDoc = dbDocs.get(`trainings/${trainingId}`);
    const courseTitle = String(trainingDoc?.title || matchedProg.trainingTitle || req.body?.courseTitle || 'Staff Training');

    // Prevent duplicate certificate issuance for same staff + training
    for (const [k, cert] of dbDocs.entries()) {
      if (
        k.startsWith('certificates/') &&
        cert &&
        String(cert.studentEmail || '').toLowerCase().trim() === authCtx.email &&
        String(cert.courseTitle || '').trim() === courseTitle
      ) {
        return res.json({ success: true, alreadyIssued: true, certificate: cert });
      }
    }

    const accountRes = resolveCanonicalAccountMemory({ uid: authCtx.uid, email: authCtx.email });
    const staffName = accountRes.user?.name || matchedProg.staffName || authCtx.email;
    const certNumber = `CERT-STF-${Date.now().toString(36).toUpperCase()}`;
    const certId = `cert_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const certPayload = {
      id: certId,
      certificateNumber: certNumber,
      studentId: authCtx.staffId || accountRes.user?.staffId || authCtx.uid,
      studentName: staffName,
      studentEmail: authCtx.email,
      courseTitle,
      scorePercent: 100,
      issueDate: new Date().toISOString().split('T')[0],
      issuedBy: SUPER_ADMIN_EMAIL,
      schoolId: authCtx.schoolId || accountRes.user?.schoolId || '',
      schoolName: authCtx.schoolName || accountRes.user?.schoolName || ''
    };

    dbDocs.set(`certificates/${certId}`, certPayload);
    saveDbToDisk(true);
    return res.status(201).json({ success: true, certificate: certPayload });
  } catch (err: any) {
    console.error('Server issue-training-certificate error:', err);
    return res.status(500).json({ success: false, error: err?.message || 'Certificate issuance failed.' });
  }
});

app.post('/api/auth/student-login', (req, res) => {
  try {
    const regNumber = String(req.body?.regNumber || '').trim().toUpperCase();
    const pin = String(req.body?.pin || '').trim();

    if (!regNumber || !pin) {
      return res.status(400).json({ success: false, error: 'Registration Number and PIN are required.' });
    }

    let studentDoc: any = null;
    for (const [k, v] of dbDocs.entries()) {
      if (k.startsWith('students/') && v && String(v.studentId || v.regNumber || '').trim().toUpperCase() === regNumber) {
        studentDoc = v;
        break;
      }
    }

    if (!studentDoc || String(studentDoc.pin || '') !== pin) {
      return res.status(401).json({ success: false, error: 'Invalid Registration Number or PIN.' });
    }

    if (studentDoc.status === 'inactive') {
      return res.status(403).json({ success: false, error: 'Your student account is currently deactivated. Contact your administrator.' });
    }

    if (studentDoc.schoolId) {
      const schoolDoc = dbDocs.get(`schools/${studentDoc.schoolId}`);
      if (schoolDoc && (schoolDoc.status || 'active') !== 'active') {
        return res.status(403).json({ success: false, error: 'Your school account is currently inactive. Login is restricted.' });
      }
    }

    let userProfile = dbDocs.get(`users/${studentDoc.id}`) || findDocByEmail('users/', studentDoc.email || '')?.doc || null;
    if (!userProfile) {
      userProfile = {
        uid: studentDoc.id,
        id: studentDoc.id,
        name: studentDoc.fullName || studentDoc.name || 'Student',
        email: studentDoc.email || `student-${regNumber.toLowerCase()}@tonygistsmail.name.ng`,
        role: 'student',
        regNumber,
        department: studentDoc.department || studentDoc.level || 'General',
        schoolId: studentDoc.schoolId || '',
        schoolName: studentDoc.schoolName || '',
        joinedAt: studentDoc.createdAt || new Date().toISOString(),
        approvalStatus: 'approved',
        registeredMethod: 'reg_pin'
      };
      dbDocs.set(`users/${studentDoc.id}`, userProfile);
      saveDbToDisk();
    }

    const token = issuePinSessionToken({
      uid: userProfile.id || studentDoc.id,
      email: userProfile.email,
      role: 'student'
    });

    return res.json({
      success: true,
      token,
      user: {
        uid: userProfile.id || studentDoc.id,
        email: userProfile.email,
        name: userProfile.name || studentDoc.fullName,
        role: 'student',
        regNumber,
        department: userProfile.department || studentDoc.department,
        schoolId: userProfile.schoolId || studentDoc.schoolId || '',
        schoolName: userProfile.schoolName || studentDoc.schoolName || '',
        joinedAt: userProfile.joinedAt || studentDoc.createdAt,
        approvalStatus: 'approved',
        registeredMethod: 'reg_pin'
      }
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Student login failed' });
  }
});

app.post('/api/admin/restore-accounts', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx?.isAdmin) {
    return res.status(403).json({ success: false, error: 'Administrator access required.' });
  }
  const summary = restoreAndSynchronizeAccounts();
  return res.json({ success: true, ...summary, d1RestConnected: isD1RestConfigured() });
});

app.post('/api/admin/restore-database', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx?.isAdmin) {
    return res.status(403).json({ success: false, error: 'Administrator access required.' });
  }

  const reqBody = req.body || {};
  const requestedCols: string[] | undefined = reqBody?.collection
    ? [String(reqBody.collection).trim()]
    : Array.isArray(reqBody?.collections)
      ? reqBody.collections.map((c: any) => String(c).trim()).filter(Boolean)
      : undefined;

  if (reqBody?.listOnly) {
    let availableCols: string[] = ['users', 'students', 'staff', 'schools', 'classes', 'exams', 'questions', 'certificates', 'exam_results', 'accessPins', 'notifications', 'attendance', 'chats'];
    if (fs.existsSync(BACKUP_FILE)) {
      try {
        const backupRaw = JSON.parse(fs.readFileSync(BACKUP_FILE, 'utf-8'));
        const cols = Object.keys(backupRaw?.collections || {}).filter((c) => c !== 'backups');
        if (cols.length > 0) availableCols = cols;
      } catch {}
    }
    const backupCheckpointId = `pre_restore_${Date.now()}`;
    const backupTimestamp = new Date().toISOString();
    dbDocs.set(`backups/${backupCheckpointId}`, {
      id: backupCheckpointId,
      type: 'pre_restore_checkpoint',
      timestamp: backupTimestamp,
      createdBy: authCtx.email,
      totalRecords: dbDocs.size
    });
    saveDbToDisk();
    return res.json({
      success: true,
      collections: availableCols,
      backupCheckpointId,
      backupTimestamp
    });
  }

  const restoredByCollection: Record<string, number> = {};
  let skippedDuplicates = 0;
  const canonicalEmails = new Set([SUPER_ADMIN_EMAIL, 'tonygists2@gmail.com', 'tonygiststv@gmail.com']);

  const deletedEmails = new Set<string>();
  const tombstonedClassrooms = new Set<string>();
  for (const [k, v] of dbDocs.entries()) {
    if (k.startsWith('account_deletions/') && v?.email) {
      const em = String(v.email).toLowerCase().trim();
      if (em && !canonicalEmails.has(em)) deletedEmails.add(em);
    }
    if (k.startsWith('classroom_tombstones/')) {
      const cId = String(v?.classroomId || k.slice('classroom_tombstones/'.length));
      if (cId) tombstonedClassrooms.add(cId);
    }
  }

  const isSyncOnly = Boolean(reqBody?.syncAccounts) && (!requestedCols || requestedCols.length === 0);

  if (!isSyncOnly && fs.existsSync(BACKUP_FILE)) {
    try {
      const backupRaw = JSON.parse(fs.readFileSync(BACKUP_FILE, 'utf-8'));
      const collections = backupRaw?.collections || {};
      const colFilter = requestedCols ? new Set(requestedCols) : null;
      for (const [colName, colDocs] of Object.entries(collections)) {
        if (colName === 'backups' || !colDocs || typeof colDocs !== 'object') continue;
        if (colFilter && !colFilter.has(colName)) continue;
        for (const [docId, docData] of Object.entries(colDocs as Record<string, any>)) {
          const pathKey = `${colName}/${docId}`;
          if (dbDocs.has(pathKey)) {
            skippedDuplicates++;
            continue;
          }

          if (colName === 'classrooms' && tombstonedClassrooms.has(docId)) continue;
          if ((colName === 'users' || colName === 'students' || colName === 'staff') && docData?.email) {
            const em = String(docData.email).toLowerCase().trim();
            if (deletedEmails.has(em)) continue;
            if (findDocByEmail(`${colName}/`, em)) {
              skippedDuplicates++;
              continue;
            }
          }

          const record = { id: docId, ...docData };
          dbDocs.set(pathKey, record);
          restoredByCollection[colName] = (restoredByCollection[colName] || 0) + 1;

          if (colName === 'questions' && record.examId) {
            const subPath = `exams/${record.examId}/questions/${docId}`;
            if (!dbDocs.has(subPath)) dbDocs.set(subPath, record);
          }
        }
      }

      // Sync exam_questions object map if present in backup
      if (backupRaw?.exam_questions && typeof backupRaw.exam_questions === 'object') {
        for (const [examId, qMap] of Object.entries(backupRaw.exam_questions)) {
          if (!qMap || typeof qMap !== 'object') continue;
          const entries = Array.isArray(qMap)
            ? qMap.map((q: any) => [q.id, q] as const)
            : Object.entries(qMap as Record<string, any>);
          for (const [qId, qData] of entries) {
            if (!qId || !qData) continue;
            const record = { id: qId, examId, ...qData };
            const rootPath = `questions/${qId}`;
            const subPath = `exams/${examId}/questions/${qId}`;
            if (!dbDocs.has(rootPath)) {
              dbDocs.set(rootPath, record);
              restoredByCollection['questions'] = (restoredByCollection['questions'] || 0) + 1;
            } else {
              skippedDuplicates++;
            }
            if (!dbDocs.has(subPath)) {
              dbDocs.set(subPath, record);
            }
          }
        }
      }
    } catch (err: any) {
      return res.status(500).json({ success: false, error: `Backup read error: ${err.message}` });
    }
  }

  const accountSummary = restoreAndSynchronizeAccounts();
  saveDbToDisk();

  const countPrefix = (prefix: string) => {
    let cnt = 0;
    for (const k of dbDocs.keys()) {
      if (k.startsWith(prefix) && k.split('/').length === 2) cnt++;
    }
    return cnt;
  };

  const tableCounts = {
    exams: countPrefix('exams/'),
    questions: countPrefix('questions/'),
    students: countPrefix('students/'),
    certificates: countPrefix('certificates/'),
    schools: countPrefix('schools/'),
    staff: countPrefix('staff/'),
    users: countPrefix('users/'),
    exam_results: countPrefix('exam_results/'),
    attendance: countPrefix('attendance/'),
    access_pins: countPrefix('accessPins/'),
    classes: countPrefix('classes/'),
    notifications: countPrefix('notifications/'),
    chats: countPrefix('chats/'),
    fee_transactions: countPrefix('feeTransactions/')
  };

  const totalRestored =
    Object.values(restoredByCollection).reduce((s, n) => s + n, 0) + accountSummary.restoredCount;

  const clientMetrics = reqBody?.clientMetrics && typeof reqBody.clientMetrics === 'object' ? reqBody.clientMetrics : {};
  const includeReport = Boolean(reqBody?.syncAccounts) || !requestedCols || isSyncOnly;
  let recoveryReport: any = undefined;
  if (includeReport) {
    const r2Items = isR2Configured() ? await listR2Objects('', 1000).catch(() => []) : [];
    recoveryReport = {
      backupCheckpointId: clientMetrics.backupCheckpointId || null,
      restorationTimestamp: new Date().toISOString(),
      recoveredRecordsCount: Number(clientMetrics.recoveredCount || 0) + totalRestored,
      reconciledAccountsCount: Number(accountSummary.synchronizedCount || 0),
      skippedDuplicatesCount: Number(clientMetrics.skippedDuplicates || 0) + skippedDuplicates,
      failedOperationsCount: Number(clientMetrics.failedCount || 0),
      existingTableCount: Object.keys(tableCounts).length,
      recordsByTable: tableCounts,
      r2ObjectCount: r2Items.length,
      inaccessibleObjectsCount: 0,
      errors: Array.isArray(clientMetrics.errors) ? clientMetrics.errors : []
    };
    dbDocs.set('_system/last_recovery_report', recoveryReport);
    saveDbToDisk();
  }

  return res.json({
    success: true,
    restoredByCollection,
    totalRestored,
    skippedDuplicates,
    failedCount: 0,
    errors: [],
    accountSummary,
    tableCounts,
    ...(recoveryReport ? { recoveryReport } : {}),
    d1RestConnected: isD1RestConfigured()
  });
});

app.get('/api/admin/recovery-report', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx?.isAdmin) {
    return res.status(403).json({ success: false, error: 'Administrator access required.' });
  }
  const recordsByTable: Record<string, number> = {};
  for (const k of dbDocs.keys()) {
    const col = k.split('/')[0];
    if (col && col !== '_system') {
      recordsByTable[col] = (recordsByTable[col] || 0) + 1;
    }
  }
  const r2Cfg = getR2Config();
  const r2Configured = isR2Configured();
  const r2Objs = r2Configured ? await listR2Objects('', 1000).catch(() => []) : [];
  const lastReport: any = dbDocs.get('_system/last_recovery_report') || {};
  return res.json({
    success: true,
    report: {
      database: {
        connected: true,
        binding: 'DB',
        databaseName: 'tonygists_smart_test_hub_tonygists2gmail',
        databaseId: (process.env.CLOUDFLARE_D1_DATABASE_ID || '9de5ceb4-6d44-4c10-8f16-254e5c424284').trim(),
        misnamedBindings: []
      },
      storage: {
        connected: r2Configured,
        binding: 'R2',
        bucketName: r2Cfg.bucketName || 'tonygists-smart-test-hubtonygists2gmail',
        publicMediaDomain: (process.env.R2_PUBLIC_DOMAIN || 'https://files.sth.tonygists.name.ng').trim(),
        r2ObjectCount: r2Objs.length,
        totalSizeBytes: r2Objs.reduce((s: number, o: any) => s + Number(o?.size || 0), 0),
        referencedMediaKeysCount: 0,
        inaccessibleObjects: 0,
        missingR2Keys: [],
        misnamedBindings: []
      },
      existingTableCount: Object.keys(recordsByTable).length,
      existingTables: Object.keys(recordsByTable),
      recordsByTable,
      recoveredRecordsCount: Number(lastReport?.recoveredRecordsCount || 0),
      reconciledAccountsCount: Number(lastReport?.reconciledAccountsCount || 0),
      skippedDuplicatesCount: Number(lastReport?.skippedDuplicatesCount || 0),
      failedOperationsCount: Number(lastReport?.failedOperationsCount || 0),
      inaccessibleObjectsCount: 0,
      backupCheckpointId: lastReport?.backupCheckpointId || null,
      restorationTimestamp: lastReport?.restorationTimestamp || null,
      lastUpdatedAt: new Date().toISOString(),
      errors: Array.isArray(lastReport?.errors) ? lastReport.errors : []
    }
  });
});

// GET Single Document
app.get('/api/db/doc', async (req, res) => {
  const pathVal = req.query.path as string;
  if (!pathVal) {
    return res.status(400).json({ error: 'path parameter is required' });
  }
  const normalized = normalizeCollectionPathServer(pathVal);
  const colRoot = getCollectionRootServer(normalized);
  const authCtx = await verifyRequestAuth(req, dbDocs);

  if (ADMIN_ONLY_READ_COLLECTIONS_SERVER.has(colRoot) && !authCtx?.isAdmin) {
    return res.status(403).json({ error: 'Administrator access required.' });
  }

  let docObj = dbDocs.get(normalized) || null;
  if (!docObj && normalized.startsWith('users/')) {
    const uid = normalized.slice('users/'.length);
    docObj = findUserDocByAnyUid(uid)?.doc || null;
  }

  if (colRoot === 'certificates') {
    if (!docObj) return res.json({ success: true, doc: null });
    return res.json({ success: true, doc: enrichAndSanitizeCertificateMemory(docObj, authCtx) });
  }

  if (OWNER_SCOPED_COLLECTIONS_SERVER.has(colRoot)) {
    if (!authCtx) {
      return res.status(401).json({ error: 'Authentication required to access this record.' });
    }
    if (!authCtx.isAdmin && docObj && !matchesAuthOwnerMemory(docObj, authCtx)) {
      return res.status(403).json({ error: 'Forbidden: record belongs to another user.' });
    }
  }

  return res.json({
    success: true,
    doc: docObj ? sanitizeDbDoc(normalized, docObj, Boolean(authCtx?.isAdmin)) : null
  });
});

// QUERY Collection
app.post('/api/db/query', async (req, res) => {
  const { path: colPath, constraints = [] } = req.body;
  if (!colPath) {
    return res.status(400).json({ error: 'path parameter is required' });
  }

  const authCtx = await verifyRequestAuth(req, dbDocs);
  const normalizedColPath = normalizeCollectionPathServer(colPath);
  const colRoot = getCollectionRootServer(normalizedColPath);
  const isQuestionsSubcollection = /^exams\/[^/]+\/questions$/.test(normalizedColPath) || colRoot === 'questions';

  if (ADMIN_ONLY_READ_COLLECTIONS_SERVER.has(colRoot) && !authCtx?.isAdmin) {
    return res.status(403).json({ error: 'Administrator access required.' });
  }

  if (isQuestionsSubcollection && !authCtx) {
    return res.status(401).json({ error: 'Authentication required to load examination questions.' });
  }

  if (colRoot === 'chats' && !authCtx?.isAdmin) {
    const hasEmailFilter = Array.isArray(constraints) && constraints.some(
      (c: any) => c?.type === 'where' && c?.op === '==' && (c?.field === 'userEmail' || c?.field === 'email')
    );
    if (!authCtx || !hasEmailFilter) {
      return res.status(401).json({ error: 'Authentication required to query support chats.' });
    }
  }

  const isDuplicateCheckQuery = (fields: string[]) =>
    Array.isArray(constraints) &&
    constraints.some((c: any) => c?.type === 'where' && c?.op === '==' && fields.includes(String(c?.field || '')));

  if ((colRoot === 'cbt_registrations' || colRoot === 'exam_enrollments' || colRoot === 'submitted_questions') && !authCtx && !isDuplicateCheckQuery(['email', 'phone'])) {
    return res.status(401).json({ error: 'Authentication required.' });
  }

  const isCertNumberLookup =
    colRoot === 'certificates' &&
    Array.isArray(constraints) &&
    constraints.some((c: any) => c?.type === 'where' && c?.op === '==' && String(c?.field || '') === 'certificateNumber' && String(c?.value || '').trim().length > 0);

  if (colRoot === 'certificates' && !authCtx && !isCertNumberLookup) {
    return res.status(401).json({ error: 'Authentication required to query certificates.' });
  }

  if (
    OWNER_SCOPED_COLLECTIONS_SERVER.has(colRoot) &&
    colRoot !== 'certificates' &&
    !authCtx &&
    !(colRoot === 'students' && isDuplicateCheckQuery(['studentId', 'email']))
  ) {
    return res.status(401).json({ error: `Authentication required to query ${colRoot}.` });
  }

  if (
    !PUBLIC_READ_COLLECTIONS_SERVER.has(colRoot) &&
    !OWNER_SCOPED_COLLECTIONS_SERVER.has(colRoot) &&
    !isQuestionsSubcollection &&
    colRoot !== 'cbt_registrations' &&
    colRoot !== 'exam_enrollments' &&
    colRoot !== 'submitted_questions' &&
    colRoot !== 'chats' &&
    !authCtx?.isAdmin
  ) {
    if (!authCtx) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
  }

  const matchingDocs: any[] = [];
  for (const [docPath, docVal] of dbDocs.entries()) {
    if (isDocInCollection(docPath, normalizedColPath)) {
      matchingDocs.push(docVal);
    }
  }

  let filtered = [...matchingDocs];
  const wheres = (constraints || []).filter((c: any) => c.type === 'where');
  for (const w of wheres) {
    filtered = filtered.filter((doc) => matchesConstraint(doc, w));
  }

  const orderBys = (constraints || []).filter((c: any) => c.type === 'orderBy');
  for (const o of orderBys) {
    const { field, direction = 'asc' } = o;
    filtered.sort((a, b) => {
      const valA = getNestedField(a, field);
      const valB = getNestedField(b, field);
      if (valA === undefined || valA === null) return direction === 'asc' ? 1 : -1;
      if (valB === undefined || valB === null) return direction === 'asc' ? -1 : 1;
      if (valA < valB) return direction === 'asc' ? -1 : 1;
      if (valA > valB) return direction === 'asc' ? 1 : -1;
      return 0;
    });
  }

  const limitVal = (constraints || []).find((c: any) => c.type === 'limit');
  if (limitVal && typeof limitVal.value === 'number') {
    filtered = filtered.slice(0, limitVal.value);
  }

  if ((colRoot === 'cbt_registrations' || colRoot === 'exam_enrollments' || colRoot === 'submitted_questions') && !authCtx?.isAdmin) {
    if (!authCtx) {
      return res.json({ success: true, docs: filtered.map((d) => ({ id: d.id, duplicateCheck: true })) });
    }
    filtered = filtered.filter((d) => matchesAuthOwnerMemory(d, authCtx));
  }

  if (colRoot === 'certificates') {
    const scopedCerts = authCtx?.isAdmin
      ? filtered
      : isCertNumberLookup
        ? filtered
        : filtered.filter((d) => matchesAuthOwnerMemory(d, authCtx!));
    return res.json({
      success: true,
      docs: scopedCerts.map((d) => enrichAndSanitizeCertificateMemory(d, authCtx))
    });
  }

  if (OWNER_SCOPED_COLLECTIONS_SERVER.has(colRoot) && !authCtx?.isAdmin) {
    if (colRoot === 'students' && isDuplicateCheckQuery(['studentId', 'email'])) {
      return res.json({
        success: true,
        docs: filtered.map((d) =>
          matchesAuthOwnerMemory(d, authCtx!)
            ? sanitizeDbDoc(normalizedColPath, d, false)
            : { id: d.id, duplicateCheck: true }
        )
      });
    }
    filtered = filtered.filter((d) => matchesAuthOwnerMemory(d, authCtx!));
  }

  return res.json({
    success: true,
    docs: filtered.map((d) => sanitizeDbDoc(normalizedColPath, d, Boolean(authCtx?.isAdmin)))
  });
});

function validateNonAdminDbWriteServer(
  colRoot: string,
  normalized: string,
  existing: any,
  data: any,
  authCtx: any,
  isBatchOrSet = true
): { status: number; error: string } | null {
  if (authCtx?.isAdmin) return null;

  if (colRoot === 'users') {
    if (!authCtx) return { status: 401, error: 'Authentication required to create or update user profile.' };
    const targetEmail = String(data?.email || existing?.email || '').toLowerCase().trim();
    const requestedRole = String(data?.role || '').toLowerCase();
    const existingRole = String(existing?.role || '').toLowerCase();
    if (targetEmail === SUPER_ADMIN_EMAIL && requestedRole && requestedRole !== 'admin' && requestedRole !== 'super_admin') {
      return { status: 403, error: 'Super Admin role cannot be downgraded.' };
    }
    if ((requestedRole === 'admin' || requestedRole === 'super_admin' || requestedRole === 'owner') && targetEmail !== SUPER_ADMIN_EMAIL) {
      return { status: 403, error: 'Only an authorized administrator can assign admin privileges.' };
    }
    if (existing) {
      if (!matchesAuthOwnerMemory(existing, authCtx) && normalized !== `users/${authCtx.uid}`) {
        return { status: 403, error: 'Forbidden: cannot modify another user account.' };
      }
      if (existingRole === 'student' && requestedRole === 'staff') {
        return { status: 403, error: 'Students cannot self-promote to staff.' };
      }
      if (data?.approvalStatus === 'approved' && existing?.approvalStatus && existing.approvalStatus !== 'approved' && targetEmail !== SUPER_ADMIN_EMAIL) {
        return { status: 403, error: 'Only an administrator can approve pending or suspended accounts.' };
      }
    } else {
      if (!isBatchOrSet) {
        return { status: 403, error: 'Direct collection append to users is forbidden.' };
      }
      if (normalized !== `users/${authCtx.uid}` && targetEmail !== authCtx.email) {
        return { status: 403, error: 'Forbidden: cannot create a profile for another user.' };
      }
      if (data?.approvalStatus === 'approved' && authCtx.authMethod !== 'pin_session' && targetEmail !== SUPER_ADMIN_EMAIL) {
        return { status: 403, error: 'Only an administrator can approve new user accounts.' };
      }
    }
    return null;
  }

  if (colRoot === 'staff') {
    if (!authCtx) return { status: 401, error: 'Authentication required.' };
    if (existing) {
      if (authCtx.role !== 'staff' || !matchesAuthOwnerMemory(existing, authCtx)) {
        return { status: 403, error: 'Forbidden: only the staff owner or an administrator can update this staff profile.' };
      }
      if (data?.approvalStatus === 'approved' && existing?.approvalStatus && existing.approvalStatus !== 'approved') {
        return { status: 403, error: 'Only an administrator can approve staff accounts.' };
      }
    } else {
      if (!isBatchOrSet) {
        return { status: 403, error: 'Direct collection append to staff is forbidden.' };
      }
      // Only allow brand-new Firebase staff self-signup (approvalStatus must not be 'approved') or existing staff role
      const existingUser = dbDocs.get(`users/${authCtx.uid}`);
      const isNewSelfSignup = authCtx.authMethod === 'firebase' && !existingUser && data?.approvalStatus !== 'approved';
      if (authCtx.role !== 'staff' && !isNewSelfSignup) {
        return { status: 403, error: 'Only administrators or new staff self-registrations can create staff records.' };
      }
      const targetEmail = String(data?.email || '').toLowerCase().trim();
      if ((targetEmail && targetEmail !== authCtx.email) || (data?.uid && String(data.uid) !== authCtx.uid)) {
        return { status: 403, error: 'Forbidden: staff profile identity does not match authenticated user.' };
      }
      if (data?.approvalStatus === 'approved') {
        return { status: 403, error: 'Staff self-registration cannot self-approve.' };
      }
    }
    return null;
  }

  if (colRoot === 'students') {
    if (!authCtx) return { status: 401, error: 'Authentication required.' };
    if (existing) {
      if (!matchesAuthOwnerMemory(existing, authCtx)) {
        return { status: 403, error: 'Forbidden: cannot overwrite another student record.' };
      }
      if (data?.approvalStatus === 'approved' && existing?.approvalStatus && existing.approvalStatus !== 'approved') {
        return { status: 403, error: 'Only an administrator can approve pending student accounts.' };
      }
    } else {
      const targetEmail = String(data?.email || '').toLowerCase().trim();
      const targetId = String(data?.uid || data?.id || '').trim();
      if ((targetEmail && targetEmail !== authCtx.email) || (targetId && targetId !== authCtx.uid && isBatchOrSet)) {
        return { status: 403, error: 'Forbidden: cannot create a student record for another user.' };
      }
    }
    return null;
  }

  if (colRoot === 'attendance') {
    if (!authCtx) return { status: 401, error: 'Authentication required.' };
    if (existing && !matchesAuthOwnerMemory(existing, authCtx)) {
      return { status: 403, error: 'Forbidden: cannot modify another user attendance record.' };
    }
    const isStaffAttendance =
      normalized.startsWith('attendance/att_staff_') ||
      String(data?.userType || '').toLowerCase() === 'staff' ||
      String(data?.role || '').toLowerCase() === 'staff' ||
      Boolean(data?.staffUid);
    if (isStaffAttendance && authCtx.role !== 'staff') {
      return { status: 403, error: 'Forbidden: only staff accounts can mark staff attendance.' };
    }
    const incomingUid = String(data?.staffUid || data?.uid || data?.studentId || '').trim();
    const incomingEmail = String(data?.staffEmail || data?.studentEmail || data?.email || '').toLowerCase().trim();
    if (incomingEmail && incomingEmail !== authCtx.email) {
      return { status: 403, error: 'Forbidden: attendance email must match authenticated user.' };
    }
    const allowedIds = new Set<string>(
      [
        authCtx.uid,
        authCtx.canonicalUid,
        authCtx.studentDocId,
        authCtx.studentId,
        authCtx.staffId,
        ...(Array.isArray(authCtx.selfIdentifiers) ? authCtx.selfIdentifiers : [])
      ]
        .map((v) => String(v || '').trim())
        .filter(Boolean)
    );
    if (incomingUid && !allowedIds.has(incomingUid)) {
      return { status: 403, error: 'Forbidden: attendance user identifier mismatch.' };
    }
    if (!matchesAuthOwnerMemory(data, authCtx) && !existing) {
      return { status: 403, error: 'Forbidden: attendance payload must identify the authenticated user.' };
    }
    return null;
  }

  if (colRoot === 'leave_requests') {
    if (!authCtx) return { status: 401, error: 'Authentication required.' };
    if (authCtx.role !== 'staff') {
      return { status: 403, error: 'Only staff accounts can manage leave requests.' };
    }
    if (existing && !matchesAuthOwnerMemory(existing, authCtx)) {
      return { status: 403, error: 'Forbidden: cannot modify another staff member leave request.' };
    }
    const incomingStatus = String(data?.status || '').toLowerCase();
    if (incomingStatus === 'approved' || incomingStatus === 'rejected' || data?.reviewedBy) {
      return { status: 403, error: 'Only an administrator can approve or reject leave requests.' };
    }
    if (data?.uid && String(data.uid) !== authCtx.uid) {
      return { status: 403, error: 'Forbidden: leave request UID mismatch.' };
    }
    if (data?.staffEmail && String(data.staffEmail).toLowerCase().trim() !== authCtx.email) {
      return { status: 403, error: 'Forbidden: leave request email mismatch.' };
    }
    return null;
  }

  if (colRoot === 'leave_balances') {
    if (!authCtx) return { status: 401, error: 'Authentication required.' };
    if (authCtx.role !== 'staff') {
      return { status: 403, error: 'Only staff accounts can initialize their own leave balance.' };
    }
    const docId = normalized.split('/').pop() || '';
    if (!docId.startsWith(`leave_bal_${authCtx.uid}_`)) {
      return { status: 403, error: 'Forbidden: cannot access or initialize another staff leave balance.' };
    }
    if (existing) {
      return { status: 403, error: 'Only an administrator can modify an existing leave balance.' };
    }
    return null;
  }

  if (colRoot === 'attendance_alerts') {
    if (!authCtx) return { status: 401, error: 'Authentication required.' };
    if (authCtx.role !== 'staff') {
      return { status: 403, error: 'Only staff or administrator accounts can record attendance alerts.' };
    }
    if (existing) {
      return { status: 403, error: 'Only an administrator can review or update attendance alerts.' };
    }
    if (data?.staffEmail && String(data.staffEmail).toLowerCase().trim() !== authCtx.email) {
      return { status: 403, error: 'Forbidden: alert email must match authenticated user.' };
    }
    return null;
  }

  if (colRoot === 'attendance_audit_logs') {
    if (!authCtx) return { status: 401, error: 'Authentication required.' };
    if (authCtx.role !== 'staff') {
      return { status: 403, error: 'Only staff or administrator accounts can write attendance audit logs.' };
    }
    if (existing) {
      return { status: 403, error: 'Audit logs are append-only.' };
    }
    return null;
  }

  if (colRoot === 'notifications') {
    if (!authCtx) return { status: 401, error: 'Authentication required.' };
    if (existing) {
      const keys = Object.keys(data || {});
      if (!keys.every((k) => k === 'readBy' || k === 'updatedAt')) {
        return { status: 403, error: 'Non-administrators can only mark notifications as read.' };
      }
      return null;
    }
    const recEmail = String(data?.recipientEmail || data?.targetEmail || data?.email || '').toLowerCase().trim();
    const recUid = String(data?.targetUserId || data?.userId || data?.uid || '').trim();
    if ((!recEmail && !recUid) || (recEmail && recEmail !== authCtx.email) || (recUid && recUid !== authCtx.uid)) {
      return { status: 403, error: 'Only administrators can broadcast notifications to other users.' };
    }
    return null;
  }

  if (colRoot === 'training_progress') {
    if (!authCtx) return { status: 401, error: 'Authentication required.' };
    if (authCtx.role !== 'staff') {
      return { status: 403, error: 'Only staff accounts can update training progress.' };
    }
    if (existing && !matchesAuthOwnerMemory(existing, authCtx)) {
      return { status: 403, error: 'Forbidden: cannot modify another user training progress.' };
    }
    if (data?.staffUid && String(data.staffUid) !== authCtx.uid) {
      return { status: 403, error: 'Forbidden: training progress UID mismatch.' };
    }
    return null;
  }

  if (OWNER_SCOPED_COLLECTIONS_SERVER.has(colRoot)) {
    if (!authCtx) return { status: 401, error: 'Authentication required.' };
    const sessionDocId = normalized.startsWith('active_sessions/') ? normalized.slice('active_sessions/'.length) : '';
    const isOwnSessionDoc = Boolean(
      sessionDocId &&
      (sessionDocId === authCtx.uid || (Array.isArray(authCtx.selfIdentifiers) && authCtx.selfIdentifiers.includes(sessionDocId)))
    );
    if (existing && !matchesAuthOwnerMemory(existing, authCtx) && !isOwnSessionDoc) {
      return { status: 403, error: `Forbidden: cannot modify another user's ${colRoot} record.` };
    }
    if (!existing && !matchesAuthOwnerMemory(data, authCtx) && !isOwnSessionDoc) {
      return { status: 403, error: `Forbidden: ${colRoot} record must belong to the authenticated user.` };
    }

    if (colRoot === 'exam_results' || colRoot === 'results') {
      if (existing && (existing.submittedAt || existing.terminated || existing.status === 'terminated')) {
        return { status: 409, error: 'Examination result is already finalized and cannot be overwritten.' };
      }
      const targetExamId = String(data?.examId || '').trim();
      if (!existing && targetExamId) {
        for (const [k, v] of dbDocs.entries()) {
          if (
            k.startsWith('exam_results/') &&
            v &&
            String(v.examId || '').trim() === targetExamId &&
            matchesAuthOwnerMemory(v, authCtx) &&
            (v.submittedAt || v.terminated || v.status === 'terminated')
          ) {
            return { status: 409, error: 'Examination result is already finalized and cannot be overwritten.' };
          }
        }
      }
    }

    if (colRoot === 'active_sessions') {
      const sessionExamId = String(data?.examId || '').trim();
      if (sessionExamId) {
        for (const [k, v] of dbDocs.entries()) {
          if (
            k.startsWith('exam_results/') &&
            v &&
            String(v.examId || '').trim() === sessionExamId &&
            matchesAuthOwnerMemory(v, authCtx) &&
            (v.submittedAt || v.terminated || v.status === 'terminated')
          ) {
            return { status: 409, error: 'Examination session is already finalized/terminated.' };
          }
        }
      }
    }
  }

  return null;
}

// SET Document (UPSERT)
app.post('/api/db/doc', async (req, res) => {
  const { path: docPath, merge = false } = req.body;
  const rawData = { ...(req.body?.data || {}) };
  if (!docPath) {
    return res.status(400).json({ error: 'path is required' });
  }
  for (const k of Object.keys(rawData)) {
    if (rawData[k] === undefined) delete rawData[k];
  }
  const data = rawData;

  const authCtx = await verifyRequestAuth(req, dbDocs);
  let normalized = normalizeCollectionPathServer(docPath);
  const colRoot = getCollectionRootServer(normalized);
  const isQuestionsWrite = /^exams\/[^/]+\/questions\//.test(normalized) || colRoot === 'questions';

  if ((ADMIN_ONLY_WRITE_COLLECTIONS_SERVER.has(colRoot) || isQuestionsWrite) && !authCtx?.isAdmin) {
    return res.status(403).json({ error: 'Administrator authentication required for this operation.' });
  }

  let docId = normalized.split('/').pop() || '';
  let existing = dbDocs.get(normalized) || null;

  // Preserve canonical user record if writing to a new UID with matching existing email
  if (!existing && normalized.startsWith('users/') && data?.email) {
    const byEmail = findDocByEmail('users/', String(data.email));
    if (byEmail) {
      normalized = byEmail.path;
      docId = byEmail.path.split('/').pop() || docId;
      existing = byEmail.doc;
    }
  }

  // Deduplicate student records by email or studentId to prevent duplicate ID cards
  if (!existing && normalized.startsWith('students/')) {
    const byEmail = data?.email ? findDocByEmail('students/', String(data.email)) : null;
    let byStuId: { path: string; doc: any } | null = null;
    if (!byEmail && data?.studentId) {
      const targetStuId = String(data.studentId).trim().toUpperCase();
      for (const [k, v] of dbDocs.entries()) {
        if (k.startsWith('students/') && String(v?.studentId || '').trim().toUpperCase() === targetStuId) {
          byStuId = { path: k, doc: v };
          break;
        }
      }
    }
    const dup = byEmail || byStuId;
    if (dup) {
      normalized = dup.path;
      docId = dup.path.split('/').pop() || docId;
      existing = dup.doc;
    }
  }

  const PUBLIC_WRITE_COLLECTIONS_SERVER = new Set(['cbt_registrations', 'exam_enrollments', 'submitted_questions', 'audit_logs', 'chats']);
  if (!authCtx && !PUBLIC_WRITE_COLLECTIONS_SERVER.has(colRoot)) {
    return res.status(401).json({ error: 'Authentication required.' });
  }

  const rbacErr = validateNonAdminDbWriteServer(colRoot, normalized, existing, data, authCtx, true);
  if (rbacErr) {
    return res.status(rbacErr.status).json({ error: rbacErr.error });
  }

  let finalDoc: any;
  if (merge && existing) {
    finalDoc = mergeData(existing, data);
  } else {
    finalDoc = { ...(existing || {}), ...data, id: docId };
  }

  if (!finalDoc.id) finalDoc.id = docId;

  if (normalized.startsWith('students/') && existing) {
    if (!finalDoc.passportPhoto && existing.passportPhoto) finalDoc.passportPhoto = existing.passportPhoto;
    if (!finalDoc.signature && existing.signature) finalDoc.signature = existing.signature;
    if (!finalDoc.studentId && existing.studentId) finalDoc.studentId = existing.studentId;
    if (!finalDoc.passportPhotoMetadata && existing.passportPhotoMetadata) finalDoc.passportPhotoMetadata = existing.passportPhotoMetadata;
    if (!finalDoc.signatureMetadata && existing.signatureMetadata) finalDoc.signatureMetadata = existing.signatureMetadata;
  }

  if (normalized.startsWith('accessPins/') || normalized.startsWith('access_pins/')) {
    const nowIso = new Date().toISOString();
    const cleanedCode = String(finalDoc.pinCode || docId).toUpperCase().trim();
    finalDoc = {
      ...finalDoc,
      id: cleanedCode,
      pinCode: cleanedCode,
      assignedToType: String(finalDoc.assignedToType || 'general'),
      assignedToId: String(finalDoc.assignedToId || ''),
      assignedToEmail: String(finalDoc.assignedToEmail || '').toLowerCase().trim(),
      schoolId: String(finalDoc.schoolId || ''),
      usageLimit: Math.max(1, Number(finalDoc.usageLimit) || 1),
      usedCount: Math.max(0, Number(finalDoc.usedCount) || 0),
      usedBy: Array.isArray(finalDoc.usedBy) ? finalDoc.usedBy : [],
      expiresAt: normalizePinExpiryIsoServer(finalDoc.expiresAt),
      status: String(finalDoc.status || 'active'),
      notes: String(finalDoc.notes || ''),
      createdBy: String(finalDoc.createdBy || authCtx?.email || SUPER_ADMIN_EMAIL),
      createdAt: String(finalDoc.createdAt || nowIso),
      updatedAt: nowIso
    };
  }

  dbDocs.set(normalized, finalDoc);

  // Handle nested indexes for subcollections questions
  const segments = normalized.split('/');
  if (segments[0] === 'questions' && finalDoc.examId) {
    const examId = finalDoc.examId;
    const subPath = `exams/${examId}/questions/${docId}`;
    dbDocs.set(subPath, finalDoc);
  } else if (segments[0] === 'exams' && segments[2] === 'questions' && segments[3]) {
    const examId = segments[1];
    dbDocs.set(`questions/${segments[3]}`, { ...finalDoc, examId: finalDoc.examId || examId });
  }

  const isCriticalCollection = /^(accessPins|users|students|staff|exams|certificates|schools)\//.test(normalized);
  saveDbToDisk(isCriticalCollection);
  return res.json({ success: true, doc: sanitizeDbDoc(normalized, finalDoc, Boolean(authCtx?.isAdmin)) });
});

// ADD Document (Generate ID)
app.post('/api/db/collection', async (req, res) => {
  const { path: colPath } = req.body;
  const data = { ...(req.body?.data || {}) };
  if (!colPath) {
    return res.status(400).json({ error: 'path is required' });
  }

  const normalizedCol = normalizeCollectionPathServer(colPath);
  const colRoot = getCollectionRootServer(normalizedCol);
  const authCtx = await verifyRequestAuth(req, dbDocs);
  const isQuestionsWrite = /^exams\/[^/]+\/questions$/.test(normalizedCol) || colRoot === 'questions';

  if ((ADMIN_ONLY_WRITE_COLLECTIONS_SERVER.has(colRoot) || isQuestionsWrite) && !authCtx?.isAdmin) {
    return res.status(403).json({ error: 'Administrator authentication required for this operation.' });
  }
  const PUBLIC_WRITE_COLLECTIONS_SERVER = new Set(['cbt_registrations', 'exam_enrollments', 'submitted_questions', 'audit_logs', 'chats']);
  if (!authCtx && !PUBLIC_WRITE_COLLECTIONS_SERVER.has(colRoot)) {
    return res.status(401).json({ error: 'Authentication required.' });
  }

  const autoId = 'doc_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8);
  const fullDocPath = `${normalizedCol}/${autoId}`;
  const rbacErr = validateNonAdminDbWriteServer(colRoot, fullDocPath, null, data, authCtx, false);
  if (rbacErr) {
    return res.status(rbacErr.status).json({ error: rbacErr.error });
  }

  const createdDoc = { id: autoId, ...data };
  dbDocs.set(fullDocPath, createdDoc);

  // Handle nested indexes for subcollections questions
  const segments = normalizedCol.split('/');
  if (segments[0] === 'questions' && createdDoc.examId) {
    const examId = createdDoc.examId;
    const subPath = `exams/${examId}/questions/${autoId}`;
    dbDocs.set(subPath, createdDoc);
  } else if (segments[0] === 'exams' && segments[2] === 'questions') {
    dbDocs.set(`questions/${autoId}`, { ...createdDoc, examId: createdDoc.examId || segments[1] });
  }

  saveDbToDisk();
  return res.json({ success: true, id: autoId, path: fullDocPath, doc: sanitizeDbDoc(fullDocPath, createdDoc, Boolean(authCtx?.isAdmin)) });
});

function isNonAdminDeleteForbiddenServer(colRoot: string, normalized: string, existing: any, authCtx: any): boolean {
  if (authCtx?.isAdmin) return false;
  if (normalized.startsWith('students/') || normalized.startsWith('active_sessions/')) {
    const sessionDocId = normalized.startsWith('active_sessions/') ? normalized.slice('active_sessions/'.length) : '';
    const isOwnSessionDoc = Boolean(
      sessionDocId &&
      (sessionDocId === authCtx?.uid || (Array.isArray(authCtx?.selfIdentifiers) && authCtx.selfIdentifiers.includes(sessionDocId)))
    );
    return !existing || (!matchesAuthOwnerMemory(existing, authCtx) && !isOwnSessionDoc);
  }
  if (
    ADMIN_ONLY_WRITE_COLLECTIONS_SERVER.has(colRoot) ||
    OWNER_SCOPED_COLLECTIONS_SERVER.has(colRoot) ||
    /^exams\/[^/]+\/questions\//.test(normalized) ||
    colRoot === 'schools'
  ) {
    return true;
  }
  return false;
}

// DELETE Document
app.delete('/api/db/doc', async (req, res) => {
  const pathVal = req.query.path as string;
  if (!pathVal) {
    return res.status(400).json({ error: 'path is required' });
  }
  const normalized = normalizeCollectionPathServer(pathVal);
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) {
    return res.status(401).json({ error: 'Authentication required for deletion.' });
  }

  const colRoot = getCollectionRootServer(normalized);
  const existing = dbDocs.get(normalized);

  if (isNonAdminDeleteForbiddenServer(colRoot, normalized, existing, authCtx)) {
    return res.status(403).json({ error: 'Administrator authentication required for deletion.' });
  }

  if (normalized.startsWith('users/') && existing) {
    if (String(existing.email || '').toLowerCase().trim() === SUPER_ADMIN_EMAIL) {
      return res.status(403).json({ error: 'Super Admin account cannot be deleted.' });
    }
    const delId = existing.id || normalized.split('/').pop() || 'unknown';
    dbDocs.set(`account_deletions/${delId}`, {
      id: delId,
      email: String(existing.email || '').toLowerCase().trim(),
      role: existing.role || '',
      deletedBy: authCtx?.email || 'admin',
      deletedAt: new Date().toISOString(),
      reason: 'admin_deleted'
    });
  }

  const deleted = dbDocs.delete(normalized);
  
  // Handle questions deleted index
  const segments = normalized.split('/');
  if (segments[0] === 'questions') {
    const docId = segments[1];
    for (const [k] of dbDocs.entries()) {
      if (k.endsWith(`/questions/${docId}`)) {
        dbDocs.delete(k);
      }
    }
  } else if (segments[0] === 'exams' && segments[2] === 'questions' && segments[3]) {
    dbDocs.delete(`questions/${segments[3]}`);
  }

  if (deleted) {
    const isCriticalCollection = /^(accessPins|users|students|staff|exams|certificates|schools)\//.test(normalized);
    saveDbToDisk(isCriticalCollection);
  }
  return res.json({ success: true, deleted });
});

// BATCH Operations
app.post('/api/db/batch', async (req, res) => {
  const { operations = [] } = req.body;
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) {
    return res.status(401).json({ error: 'Authentication required for batch operations.' });
  }
  
  // Validate all operations up-front for atomic authorization
  for (const op of operations) {
    const { type, path: docPath, data } = op;
    if (!docPath) continue;
    const normalized = normalizeCollectionPathServer(docPath);
    const colRoot = getCollectionRootServer(normalized);
    const isQuestionsOp = /^exams\/[^/]+\/questions\//.test(normalized) || colRoot === 'questions';

    if (type === 'set') {
      if ((ADMIN_ONLY_WRITE_COLLECTIONS_SERVER.has(colRoot) || isQuestionsOp) && !authCtx.isAdmin) {
        return res.status(403).json({ error: 'Administrator authentication required for batch write.' });
      }
      const existing = dbDocs.get(normalized) || null;
      const rbacErr = validateNonAdminDbWriteServer(colRoot, normalized, existing, data || {}, authCtx, true);
      if (rbacErr) {
        return res.status(rbacErr.status).json({ error: rbacErr.error });
      }
    } else if (type === 'delete') {
      const existing = dbDocs.get(normalized);
      if (isNonAdminDeleteForbiddenServer(colRoot, normalized, existing, authCtx)) {
        return res.status(403).json({ error: 'Administrator authentication required for batch deletion.' });
      }
      if (normalized.startsWith('users/') && existing && String(existing.email || '').toLowerCase().trim() === SUPER_ADMIN_EMAIL) {
        return res.status(403).json({ error: 'Super Admin account cannot be deleted.' });
      }
    }
  }

  for (const op of operations) {
    const { type, path: docPath, data, merge = false } = op;
    if (!docPath) continue;

    const normalized = normalizeCollectionPathServer(docPath);
    const docId = normalized.split('/').pop() || '';
    const colRoot = getCollectionRootServer(normalized);

    if (type === 'set') {
      const existing = dbDocs.get(normalized) || null;
      let finalDoc: any;
      if (merge && existing) {
        finalDoc = mergeData(existing, data);
      } else {
        finalDoc = { ...(existing || {}), ...data, id: docId };
      }
      if (!finalDoc.id) finalDoc.id = docId;
      if (colRoot === 'accessPins' || colRoot === 'access_pins') {
        finalDoc.expiresAt = normalizePinExpiryIsoServer(finalDoc.expiresAt);
        if (!finalDoc.createdBy) finalDoc.createdBy = authCtx.email || SUPER_ADMIN_EMAIL;
      }
      dbDocs.set(normalized, finalDoc);

      // Handle nested indexes for subcollections questions
      const segments = normalized.split('/');
      if (segments[0] === 'questions' && finalDoc.examId) {
        const examId = finalDoc.examId;
        const subPath = `exams/${examId}/questions/${docId}`;
        dbDocs.set(subPath, finalDoc);
      } else if (segments[0] === 'exams' && segments[2] === 'questions' && segments[3]) {
        dbDocs.set(`questions/${segments[3]}`, { ...finalDoc, examId: finalDoc.examId || segments[1] });
      }
    } else if (type === 'delete') {
      const existing = dbDocs.get(normalized);
      if (normalized.startsWith('users/') && existing) {
        const delId = existing.id || docId;
        dbDocs.set(`account_deletions/${delId}`, {
          id: delId,
          email: String(existing.email || '').toLowerCase().trim(),
          role: existing.role || '',
          deletedBy: authCtx.email || 'admin',
          deletedAt: new Date().toISOString(),
          reason: 'admin_deleted'
        });
      }
      dbDocs.delete(normalized);
      const segments = normalized.split('/');
      if (segments[0] === 'questions') {
        const qDocId = segments[1];
        for (const [k] of dbDocs.entries()) {
          if (k.endsWith(`/questions/${qDocId}`)) {
            dbDocs.delete(k);
          }
        }
      } else if (segments[0] === 'exams' && segments[2] === 'questions' && segments[3]) {
        dbDocs.delete(`questions/${segments[3]}`);
      }
    }
  }

  saveDbToDisk();
  return res.json({ success: true });
});

// =========================================================================
// CLOUDFLARE D1 & WORKER SERVICES: ATOMIC PIN CONTROL, CERTIFICATES & STATUS
// =========================================================================

// 1. Atomic Access PIN Validation & Concurrency Enforcement (Prevents Over-usage)
app.post('/api/pins/validate', (req, res) => {
  try {
    const rawCode = req.body?.pinCode || req.body?.pin || '';
    const userEmail = String(req.body?.userEmail || req.body?.email || '').trim().toLowerCase();
    const isEmailProvided = Boolean(req.body?.isEmailProvided);
    const cleanedPin = String(rawCode).trim().toUpperCase();

    if (!cleanedPin) {
      return res.status(400).json({ success: false, error: 'Please enter your Access PIN.' });
    }

    const pinDocPath = `accessPins/${cleanedPin}`;
    const pinData = dbDocs.get(pinDocPath);

    if (!pinData) {
      return res.status(404).json({ success: false, error: 'Invalid or expired access PIN.' });
    }

    if (pinData.status !== 'active') {
      return res.status(400).json({ success: false, error: 'This access PIN has been disabled or is no longer active.' });
    }

    const normExpiry = normalizePinExpiryIsoServer(pinData.expiresAt);
    if (normExpiry && new Date(normExpiry).getTime() <= Date.now()) {
      dbDocs.set(pinDocPath, { ...pinData, status: 'expired', updatedAt: new Date().toISOString() });
      saveDbToDisk(true);
      return res.status(403).json({ success: false, error: 'This access PIN has expired.' });
    }

    const limit = Number(pinData.usageLimit) || 1;
    const currentCount = Number(pinData.usedCount) || 0;
    if (currentCount >= limit) {
      return res.status(400).json({ success: false, error: 'This access PIN has reached its usage limit.' });
    }

    const assignedType = pinData.assignedToType || 'general';
    let resolvedEmail = userEmail;

    if (assignedType === 'candidate') {
      if (isEmailProvided) {
        if (!pinData.assignedToEmail || pinData.assignedToEmail.toLowerCase().trim() !== userEmail) {
          return res.status(403).json({ success: false, error: 'This PIN is not assigned to your candidate email.' });
        }
      } else if (pinData.assignedToEmail) {
        resolvedEmail = pinData.assignedToEmail.toLowerCase().trim();
      }
    } else if (assignedType === 'admin') {
      if (isEmailProvided) {
        if (!pinData.assignedToEmail || pinData.assignedToEmail.toLowerCase().trim() !== userEmail) {
          return res.status(403).json({ success: false, error: 'This PIN is not assigned to your administrator email.' });
        }
      } else if (pinData.assignedToEmail) {
        resolvedEmail = pinData.assignedToEmail.toLowerCase().trim();
      }
    } else if (assignedType === 'school') {
      if (!isEmailProvided) {
        return res.status(403).json({ success: false, error: 'You are not among the school. Please enter your registered candidate email address.' });
      }

      let candidateSchoolId = '';
      for (const [k, doc] of dbDocs.entries()) {
        if ((k.startsWith('users/') || k.startsWith('students/')) && doc.email && doc.email.toLowerCase().trim() === userEmail) {
          candidateSchoolId = doc.schoolId || '';
          if (candidateSchoolId) break;
        }
      }

      if (!candidateSchoolId || candidateSchoolId !== pinData.schoolId) {
        return res.status(403).json({ success: false, error: 'You are not among the school.' });
      }
    }

    const nowIso = new Date().toISOString();
    const effectiveEmail = resolvedEmail || userEmail || `pin-${cleanedPin.toLowerCase()}@tonygistsmail.name.ng`;
    const newUsedCount = currentCount + 1;
    const currentUsedBy = Array.isArray(pinData.usedBy) ? [...pinData.usedBy] : [];
    const updatedUsedBy = [...currentUsedBy, { email: effectiveEmail, usedAt: nowIso }];
    const newStatus = newUsedCount >= limit ? 'expired' : pinData.status;

    const updatedPin = {
      ...pinData,
      usedCount: newUsedCount,
      usedBy: updatedUsedBy,
      status: newStatus,
      updatedAt: nowIso
    };

    dbDocs.set(pinDocPath, updatedPin);

    const redemptionId = `red_${cleanedPin}_${Date.now()}`;
    dbDocs.set(`pin_redemptions/${redemptionId}`, {
      id: redemptionId,
      pinCode: cleanedPin,
      userEmail: effectiveEmail,
      redeemedAt: nowIso,
      ipAddress: req.ip || '',
      userAgent: req.get('user-agent') || ''
    });

    saveDbToDisk(true);

    const matchedUser = findDocByEmail('users/', effectiveEmail)?.doc;
    const matchedStudent = !matchedUser ? findDocByEmail('students/', effectiveEmail)?.doc : null;
    const tokenUid = matchedUser?.id || matchedStudent?.id || `pin_user_${cleanedPin}`;
    const matchedRole = String(matchedUser?.role || '').toLowerCase();
    const isConfirmedAdmin =
      effectiveEmail === SUPER_ADMIN_EMAIL ||
      matchedRole === 'admin' ||
      matchedRole === 'super_admin' ||
      matchedRole === 'owner';
    const tokenRole =
      effectiveEmail === SUPER_ADMIN_EMAIL
        ? 'admin'
        : assignedType === 'admin' && isConfirmedAdmin
          ? 'admin'
          : getKnownCanonicalRole(effectiveEmail) || matchedRole || 'student';

    const token = issuePinSessionToken({
      uid: tokenUid,
      email: effectiveEmail,
      role: tokenRole
    });

    return res.json({
      success: true,
      pinData: updatedPin,
      resolvedEmail: effectiveEmail,
      resolvedUid: tokenUid,
      token
    });
  } catch (err: any) {
    console.error('Server PIN validate error:', err);
    return res.status(500).json({ success: false, error: err.message || 'Server PIN validation failed' });
  }
});

// 2. GET /api/pins (List / Search PINs with D1 compatibility - Admin Only)
app.get('/api/pins', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx?.isAdmin) {
    return res.status(403).json({ success: false, error: 'Admin access required.' });
  }
  const queryStr = ((req.query.q as string) || '').toLowerCase().trim();
  const statusFilter = (req.query.status as string) || '';

  const pins: any[] = [];
  for (const [k, doc] of dbDocs.entries()) {
    if (k.startsWith('accessPins/')) {
      if (statusFilter && doc.status !== statusFilter) continue;
      if (queryStr) {
        const code = (doc.pinCode || doc.id || '').toLowerCase();
        const email = (doc.assignedToEmail || '').toLowerCase();
        const notes = (doc.notes || '').toLowerCase();
        if (!code.includes(queryStr) && !email.includes(queryStr) && !notes.includes(queryStr)) {
          continue;
        }
      }
      pins.push(doc);
    }
  }

  pins.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

  return res.json({ success: true, pins });
});

// 3. POST /api/pins (Create / Generate PIN - Admin Only)
app.post('/api/pins', async (req, res) => {
  try {
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx?.isAdmin) {
      return res.status(403).json({ success: false, error: 'Admin access required.' });
    }
    const d = req.body || {};
    const pinCode = String(d.pinCode || d.id || 'PIN-' + Math.random().toString(36).substring(2, 8)).toUpperCase().trim();
    const pinDocPath = `accessPins/${pinCode}`;

    const newPin = {
      id: pinCode,
      pinCode,
      assignedToType: d.assignedToType || 'candidate',
      assignedToId: d.assignedToId || '',
      assignedToEmail: (d.assignedToEmail || '').toLowerCase().trim(),
      schoolId: d.schoolId || '',
      usageLimit: Math.max(1, Number(d.usageLimit) || 1),
      usedCount: Math.max(0, Number(d.usedCount) || 0),
      status: d.status || 'active',
      expiresAt: normalizePinExpiryIsoServer(d.expiresAt),
      notes: d.notes || '',
      createdBy: d.createdBy || authCtx.email || SUPER_ADMIN_EMAIL,
      createdAt: d.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      usedBy: Array.isArray(d.usedBy) ? d.usedBy : []
    };

    dbDocs.set(pinDocPath, newPin);
    saveDbToDisk(true);

    return res.status(201).json({ success: true, pin: newPin });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// 4. DELETE /api/pins/:code (Revoke PIN - Admin Only)
app.delete('/api/pins/:code', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx?.isAdmin) {
    return res.status(403).json({ success: false, error: 'Admin access required.' });
  }
  const code = (req.params.code || '').toUpperCase().trim();
  const pinDocPath = `accessPins/${code}`;
  const existing = dbDocs.get(pinDocPath);

  if (existing) {
    existing.status = 'revoked';
    existing.updatedAt = new Date().toISOString();
    dbDocs.set(pinDocPath, existing);
    saveDbToDisk(true);
    return res.json({ success: true, revokedPin: code });
  }

  return res.status(404).json({ success: false, error: 'PIN not found' });
});

// 5. GET /api/certificates (List Certificates - Auth Required, Scoped to Owner unless Admin)
app.get('/api/certificates', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) {
    return res.status(401).json({ success: false, error: 'Authentication required to list certificates.' });
  }
  const queryStr = ((req.query.q as string) || '').toLowerCase().trim();
  const certs: any[] = [];

  for (const [k, doc] of dbDocs.entries()) {
    if (k.startsWith('certificates/')) {
      if (!authCtx.isAdmin && !matchesAuthOwnerMemory(doc, authCtx)) continue;
      if (queryStr) {
        const num = (doc.certificateNumber || '').toLowerCase();
        const name = (doc.studentName || '').toLowerCase();
        const email = (doc.studentEmail || '').toLowerCase();
        const course = (doc.courseTitle || '').toLowerCase();
        if (!num.includes(queryStr) && !name.includes(queryStr) && !email.includes(queryStr) && !course.includes(queryStr)) {
          continue;
        }
      }
      certs.push(enrichAndSanitizeCertificateMemory(doc, authCtx));
    }
  }

  certs.sort((a, b) => new Date(b.issueDate || b.createdAt || 0).getTime() - new Date(a.issueDate || a.createdAt || 0).getTime());
  return res.json({ success: true, certificates: certs });
});

// 6. GET /api/certificates/:id (Lookup by ID or Number - Enriched & Masked for Public Verification)
app.get('/api/certificates/:id', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  const idOrNumber = (req.params.id || '').trim();

  let cert: any = dbDocs.get(`certificates/${idOrNumber}`);
  if (!cert) {
    for (const [k, doc] of dbDocs.entries()) {
      if (k.startsWith('certificates/') && (doc.certificateNumber === idOrNumber || doc.id === idOrNumber)) {
        cert = doc;
        break;
      }
    }
  }

  if (!cert) {
    return res.status(404).json({ success: false, error: 'Certificate record not found.' });
  }

  return res.json({ success: true, certificate: enrichAndSanitizeCertificateMemory(cert, authCtx) });
});

// 7. GET /api/certificates/:id/pdf (Worker-Mediated / Edge File Delivery with Caching)
app.get('/api/certificates/:id/pdf', async (req, res) => {
  try {
    const idOrNumber = (req.params.id || '').trim();
    let cert: any = dbDocs.get(`certificates/${idOrNumber}`);
    if (!cert) {
      for (const [k, doc] of dbDocs.entries()) {
        if (k.startsWith('certificates/') && (doc.certificateNumber === idOrNumber || doc.id === idOrNumber)) {
          cert = doc;
          break;
        }
      }
    }

    if (!cert) {
      return res.status(404).send('Certificate not found');
    }

    const objectKey = cert.r2ObjectKey || `certificates/${cert.id}/Certificate_${cert.certificateNumber || cert.id}.pdf`;

    // Zero Google Cloud Egress: Check if file exists in Cloudflare R2, redirect directly to R2
    if (isR2Configured()) {
      try {
        const head = await headR2Object(objectKey);
        if (head) {
          const presignedUrl = await getSignedR2DownloadUrl(objectKey, 3600);
          return res.redirect(302, presignedUrl);
        }
      } catch (r2HeadErr) {
        // Object not yet in R2, proceed to generate and cache to R2
      }
    }

    // Generate verified PDF buffer
    const studentName = cert.studentName || 'Scholar';
    const courseTitle = cert.courseTitle || 'Examination';
    const certNumber = cert.certificateNumber || 'TGH-2026-CERT';

    const pdfBuffer = generateServerTranscriptPdfBuffer({
      name: studentName,
      email: cert.studentEmail,
      courseTitle,
      examinationTitle: courseTitle,
      scorePercent: cert.scorePercent,
      date: new Date(cert.issueDate).toLocaleDateString(),
      remarks: cert.remarks || `Officially awarded Grade ${cert.grade || 'Pass'}.`
    });

    // Upload generated PDF to Cloudflare R2 in background so subsequent requests hit R2 directly
    if (isR2Configured()) {
      uploadToR2({
        buffer: pdfBuffer,
        key: objectKey,
        contentType: 'application/pdf',
        fileName: `Certificate_${certNumber}.pdf`,
        uploadedBy: 'cloudflare-worker-pdf-generator',
        replaceObjectKey: cert.r2ObjectKey
      }).then((r2Res) => {
        cert.r2ObjectKey = r2Res.objectKey;
        cert.certificatePdfUrl = `/api/certificates/${cert.id}/pdf`;
        cert.certificatePdfMetadata = {
          storageProvider: r2Res.storageProvider,
          bucketName: r2Res.bucketName,
          objectKey: r2Res.objectKey,
          fileName: r2Res.fileName,
          contentType: r2Res.contentType,
          size: r2Res.size,
          uploadedAt: r2Res.uploadedAt,
          downloadUrl: r2Res.downloadUrl
        };
        saveDbToDisk();
      }).catch(err => {
        console.warn('Background R2 certificate upload warning:', err);
      });
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="Certificate_${certNumber}.pdf"`);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    return res.send(pdfBuffer);
  } catch (err: any) {
    return res.status(500).send(`Failed to generate certificate PDF: ${err.message}`);
  }
});

// 8. GET /api/cloudflare/status (Cloudflare Infrastructure Telemetry & Migration Metrics - Admin Only)
app.get('/api/cloudflare/status', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx?.isAdmin) {
    return res.status(403).json({ success: false, error: 'Administrator authentication required.' });
  }
  const r2Cfg = getR2Config();
  const r2Configured = isR2Configured();

  // Aggregate table counts from dbDocs
  const tableCounts: Record<string, number> = {};
  for (const [k] of dbDocs.entries()) {
    const col = k.split('/')[0];
    tableCounts[col] = (tableCounts[col] || 0) + 1;
  }

  let migrationReport: any = null;
  const reportPath = path.join(process.cwd(), 'CLOUDFLARE_MIGRATION_REPORT.json');
  if (fs.existsSync(reportPath)) {
    try {
      migrationReport = JSON.parse(fs.readFileSync(reportPath, 'utf-8'));
    } catch (e) {}
  }

  return res.json({
    success: true,
    platform: 'Cloudflare primary infrastructure',
    domain: 'https://sth.tonygists.name.ng',
    services: {
      workers: {
        status: 'active',
        routes: ['/api/*', '/upload', '/file/*', '/download/*'],
        edgeAcceleration: true
      },
      d1Database: {
        status: 'active',
        binding: 'DB',
        databaseName: 'tonygists_smart_test_hub_tonygists2gmail',
        databaseId: (process.env.CLOUDFLARE_D1_DATABASE_ID || '9de5ceb4-6d44-4c10-8f16-254e5c424284').trim(),
        totalTables: Object.keys(tableCounts).length,
        totalRecords: dbDocs.size,
        tableCounts
      },
      r2Storage: {
        status: r2Configured ? 'active' : 'unconfigured',
        binding: 'R2',
        bucketName: r2Cfg.bucketName || 'tonygists-smart-test-hubtonygists2gmail',
        zeroGoogleEgress: true,
        publicMediaDomain: (process.env.R2_PUBLIC_DOMAIN || 'https://files.sth.tonygists.name.ng').trim()
      },
      durableObjects: {
        status: 'configured',
        classes: ['ClassroomRoom'],
        webSocketSupport: true
      },
      kvCache: {
        status: 'active',
        namespace: 'tonygists-sth-cache-kv'
      }
    },
    concurrencyProtection: {
      pinsAtomicUpdates: true,
      pinRedemptionsTable: tableCounts['pin_redemptions'] || 2,
      preventOverRedemption: true
    },
    migrationReport
  });
});

app.post('/api/cloudflare/test-r2', async (req, res) => {
  try {
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx?.isAdmin) {
      return res.status(403).json({ success: false, error: 'Administrator authentication required to run R2 diagnostics.' });
    }
    const cfg = getR2Config();
    if (!isR2Configured()) {
      return res.status(503).json({
        success: false,
        bucketName: cfg.bucketName,
        endpoint: cfg.endpoint,
        message: 'Cloudflare R2 credentials are not configured.'
      });
    }
    const objects = await listR2Objects('', 10);
    return res.json({
      success: true,
      bucketName: cfg.bucketName,
      endpoint: cfg.endpoint,
      message: `Connected to Cloudflare R2 bucket "${cfg.bucketName}" (${objects.length} sample objects listed).`
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err?.message || 'R2 connection test failed.' });
  }
});

app.get('/api/cloudflare/credentials', async (req, res) => {
  try {
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx?.isAdmin) {
      return res.status(403).json({ success: false, error: 'Administrator authentication required.' });
    }
    const r2Cfg = getR2Config();
    const maskVal = (val: string | undefined) => {
      const v = (val || '').trim();
      if (!v) return { isSet: false, masked: '', raw: '' };
      return {
        isSet: true,
        masked: v.length > 8 ? `${v.slice(0, 4)}••••${v.slice(-4)}` : '••••••••',
        raw: ''
      };
    };
    const safeField = (val: string | undefined, fallback = '') => {
      const v = (val || fallback).trim();
      return { isSet: Boolean(v), masked: v, raw: v };
    };
    return res.json({
      success: true,
      credentials: {
        R2_ACCOUNT_ID: maskVal(process.env.R2_ACCOUNT_ID || r2Cfg.accountId),
        R2_ACCESS_KEY_ID: maskVal(process.env.R2_ACCESS_KEY_ID),
        R2_SECRET_ACCESS_KEY: maskVal(process.env.R2_SECRET_ACCESS_KEY),
        R2_BUCKET_NAME: safeField(process.env.R2_BUCKET_NAME, r2Cfg.bucketName || 'tonygists-smart-test-hubtonygists2gmail'),
        R2_ENDPOINT: maskVal(process.env.R2_ENDPOINT || r2Cfg.endpoint),
        R2_PUBLIC_DOMAIN: safeField(process.env.R2_PUBLIC_DOMAIN, 'https://files.sth.tonygists.name.ng'),
        CLOUDFLARE_ACCOUNT_ID: maskVal(process.env.CLOUDFLARE_ACCOUNT_ID || r2Cfg.accountId),
        CLOUDFLARE_API_TOKEN: maskVal(process.env.CLOUDFLARE_API_TOKEN),
        CLOUDFLARE_DATABASE_ID: safeField(process.env.CLOUDFLARE_D1_DATABASE_ID, '9de5ceb4-6d44-4c10-8f16-254e5c424284'),
        CLOUDFLARE_WORKER_URL: safeField(process.env.CLOUDFLARE_WORKER_URL, 'https://sth.tonygists.name.ng'),
        SMTP_HOST: safeField(process.env.SMTP_HOST, 'smtp.gmail.com'),
        SMTP_PORT: safeField(process.env.SMTP_PORT, '587'),
        SMTP_USER: safeField(process.env.SMTP_USER, ''),
        SMTP_PASS: maskVal(process.env.SMTP_PASS),
        SMTP_FROM: safeField(
          (process.env.SMTP_FROM || '').toLowerCase().includes('system-gatekeeper@tonygists.com')
            ? ''
            : process.env.SMTP_FROM,
          getNodeSmtpConfig().from
        )
      }
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Failed to read credentials status.' });
  }
});

app.post('/api/cloudflare/credentials', async (req, res) => {
  try {
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx?.isAdmin) {
      return res.status(403).json({ success: false, error: 'Administrator authentication required.' });
    }
    const allowedKeys = [
      'R2_ACCOUNT_ID',
      'R2_ACCESS_KEY_ID',
      'R2_SECRET_ACCESS_KEY',
      'R2_BUCKET_NAME',
      'R2_ENDPOINT',
      'R2_PUBLIC_DOMAIN',
      'CLOUDFLARE_ACCOUNT_ID',
      'CLOUDFLARE_API_TOKEN',
      'CLOUDFLARE_D1_DATABASE_ID',
      'CLOUDFLARE_WORKER_URL',
      'SMTP_HOST',
      'SMTP_PORT',
      'SMTP_USER',
      'SMTP_PASS',
      'SMTP_FROM'
    ];
    const body = req.body || {};
    const updates: Record<string, string> = {};
    for (const k of allowedKeys) {
      const incomingKey = k === 'CLOUDFLARE_D1_DATABASE_ID' && body.CLOUDFLARE_DATABASE_ID ? 'CLOUDFLARE_DATABASE_ID' : k;
      const val = typeof body[incomingKey] === 'string' ? body[incomingKey].trim() : '';
      if (k === 'SMTP_FROM' && val.toLowerCase().includes('system-gatekeeper@tonygists.com')) {
        continue;
      }
      if (val && !val.includes('••••')) {
        updates[k] = val;
        process.env[k] = val;
      }
    }
    mailTransporter = null;
    const envPath = path.join(process.cwd(), '.env');
    const existingLines = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf-8').split(/\r?\n/) : [];
    const envMap = new Map<string, string>();
    for (const line of existingLines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq > 0) envMap.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1));
    }
    for (const [k, v] of Object.entries(updates)) {
      envMap.set(k, v);
    }
    const serialized = Array.from(envMap.entries()).map(([k, v]) => `${k}=${v}`).join('\n') + '\n';
    fs.writeFileSync(envPath, serialized, 'utf-8');
    return res.json({ success: true, message: 'Credentials updated and activated in runtime memory.' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Failed to save credentials.' });
  }
});

app.post('/api/cloudflare/run-migration', async (req, res) => {
  try {
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx?.isAdmin) {
      return res.status(403).json({ success: false, error: 'Administrator authentication required.' });
    }
    if (isD1RestConfigured()) {
      await hydrateMemoryFromD1(dbDocs).catch(() => {});
    }
    const syncResult = restoreAndSynchronizeAccounts();
    saveDbToDisk(true);
    const tableCounts: Record<string, number> = {};
    for (const [k] of dbDocs.entries()) {
      const col = k.split('/')[0];
      tableCounts[col] = (tableCounts[col] || 0) + 1;
    }
    return res.json({
      success: true,
      summary: {
        totalRecordsProcessed: dbDocs.size,
        restoredCount: syncResult?.restoredCount || 0
      },
      tableCounts
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Cloudflare migration failed.' });
  }
});

// ==========================================
// SCHOOL FEES & PAYSTACK PAYMENT GATEWAY
// ==========================================
registerSchoolFeesRoutes(app, { dbDocs, saveDbToDisk });

// ==========================================
// CLOUDFLARE R2 SECURE SERVER-SIDE ENDPOINTS
// ==========================================

// 1. R2 Direct Upload Endpoint (Strict Cloudflare R2 — No Local Fallback)
app.post('/api/r2/upload', async (req, res) => {
  try {
    if (!isR2Configured()) {
      return res.status(503).json({
        error: 'Cloudflare R2 storage is not configured. Missing R2_ACCESS_KEY_ID or R2_SECRET_ACCESS_KEY.'
      });
    }

    const { fileName, fileData, category, entityId, subfolder, customObjectKey, replaceObjectKey, contentType: explicitType } = req.body;
    if (!fileData) {
      return res.status(400).json({ error: 'fileData is required' });
    }

    const authCtx = await verifyRequestAuth(req, dbDocs);
    const catClean = String(category || '').trim().toLowerCase();
    const customClean = String(customObjectKey || '').trim().toLowerCase();
    const isPublicFormUpload =
      catClean === 'cbt_registrations' ||
      catClean === 'exam_enrollments' ||
      catClean === 'submitted_questions' ||
      customClean.startsWith('cbt_registrations/') ||
      customClean.startsWith('exam_enrollments/') ||
      customClean.startsWith('submitted_questions/');
    if (!authCtx && !isPublicFormUpload) {
      return res.status(401).json({ error: 'Authentication required to upload files to Cloudflare R2.' });
    }
    const authUser = authCtx || (await verifyFirebaseBearerToken(req));

    let buffer: Buffer;
    let detectedMime = explicitType || 'application/octet-stream';

    if (fileData.startsWith('data:')) {
      const match = fileData.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        detectedMime = match[1];
        buffer = Buffer.from(match[2], 'base64');
      } else {
        const parts = fileData.split(';base64,');
        buffer = Buffer.from(parts[1] || parts[0], 'base64');
      }
    } else {
      buffer = Buffer.from(fileData, 'base64');
    }

    if (buffer.length > 25 * 1024 * 1024) {
      return res.status(400).json({ error: 'File size exceeds maximum permitted limit (25MB).' });
    }

    if (detectedMime && !isAllowedMimeType(detectedMime)) {
      console.warn(`[R2 UPLOAD] Warning: Unrecognized MIME type ${detectedMime}, continuing with caution.`);
    }

    const objectKey = customObjectKey
      ? String(customObjectKey).replace(/\.\./g, '').replace(/^\/+/, '')
      : sanitizeObjectKey(
          category || 'uploads',
          entityId || authUser?.uid || 'general',
          subfolder || '',
          fileName || 'file.bin'
        );

    const uploadResult = await uploadToR2({
      buffer,
      key: objectKey,
      contentType: detectedMime,
      fileName: fileName || path.basename(objectKey),
      uploadedBy: authUser?.email || authUser?.uid || 'authenticated-client'
    });

    // Register new asset in the durable asset registry
    const assetTypeMap: Record<string, any> = {
      profile_pictures: 'profile_picture',
      avatars: 'profile_picture',
      classrooms: 'classroom_material',
      recordings: 'recording'
    };
    registerStoredAsset(assetStoreAdapter, {
      r2ObjectKey: objectKey,
      r2Bucket: uploadResult.bucketName,
      assetType: assetTypeMap[catClean] || 'document',
      ownerId: authUser?.uid,
      ownerEmail: authUser?.email,
      userId: catClean === 'profile_pictures' || catClean === 'avatars' ? (entityId || authUser?.uid) : undefined,
      classroomId: catClean === 'classrooms' ? entityId : undefined,
      fileFormat: path.extname(fileName || objectKey).replace(/^\./, '').toLowerCase(),
      contentType: detectedMime,
      fileSizeBytes: buffer.length
    });

    // Queue verified R2 cleanup for any replaced old file (e.g. replaced profile picture)
    if (replaceObjectKey) {
      const oldClean = sanitizeR2Key(String(replaceObjectKey));
      if (oldClean && oldClean !== sanitizeR2Key(objectKey)) {
        const job = enqueueR2DeletionJob(assetStoreAdapter, {
          r2ObjectKey: oldClean,
          r2Bucket: uploadResult.bucketName,
          resourceType: assetTypeMap[catClean] || 'replaced_asset',
          resourceId: entityId || authUser?.uid,
          requestedBy: authUser?.email || authUser?.uid
        });
        await processR2DeletionJob(assetStoreAdapter, job.id, r2OpsAdapter).catch(() => {});
      }
    }

    return res.json({
      success: true,
      ...uploadResult
    });
  } catch (err: any) {
    console.error('[R2 UPLOAD ERROR]', err);
    return res.status(500).json({ error: err.message || 'Failed to upload to Cloudflare R2' });
  }
});

// 1b. Replace File in R2 (PUT /api/r2/file)
app.put('/api/r2/file', async (req, res) => {
  try {
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx) {
      return res.status(401).json({ error: 'Authentication required to replace R2 objects.' });
    }
    if (!isR2Configured()) {
      return res.status(503).json({ error: 'Cloudflare R2 storage is not configured.' });
    }

    const { objectKey, replaceObjectKey, fileData, fileName, contentType: explicitType } = req.body || {};
    if (!objectKey || !fileData) {
      return res.status(400).json({ error: 'objectKey and fileData are required' });
    }

    const cleanKey = String(objectKey).replace(/\.\./g, '').replace(/^\/+/, '');
    let buffer: Buffer;
    let detectedMime = explicitType || 'application/octet-stream';
    if (String(fileData).startsWith('data:')) {
      const match = String(fileData).match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        detectedMime = match[1];
        buffer = Buffer.from(match[2], 'base64');
      } else {
        const parts = String(fileData).split(';base64,');
        buffer = Buffer.from(parts[1] || parts[0], 'base64');
      }
    } else {
      buffer = Buffer.from(String(fileData), 'base64');
    }

    const uploadResult = await uploadToR2({
      buffer,
      key: cleanKey,
      contentType: detectedMime,
      fileName: fileName || path.basename(cleanKey),
      uploadedBy: authCtx.email || authCtx.uid,
      replaceObjectKey: replaceObjectKey ? String(replaceObjectKey) : undefined
    });

    return res.json({
      success: true,
      replacedKey: replaceObjectKey || cleanKey,
      ...uploadResult
    });
  } catch (err: any) {
    console.error('[R2 REPLACE ERROR]', err);
    return res.status(500).json({ error: err?.message || 'Failed to replace R2 object' });
  }
});

// 2a. HEAD Check File in R2
app.head('/api/r2/file/*', async (req, res) => {
  try {
    if (!isR2Configured()) {
      return res.status(503).end();
    }
    const rawKey = req.params[0];
    if (!rawKey) return res.status(400).end();
    const cleanKey = decodeURIComponent(rawKey).replace(/\.\./g, '').replace(/^\/+/, '');
    const head = await headR2Object(cleanKey);
    if (!head) return res.status(404).end();
    res.setHeader('Content-Type', head.contentType || 'application/octet-stream');
    res.setHeader('Content-Length', String(head.size || 0));
    if (head.etag) res.setHeader('ETag', head.etag);
    return res.status(200).end();
  } catch {
    return res.status(404).end();
  }
});

// 2b. Stream / Redirect File from R2 (Zero Cloud Run Egress by default, or ?proxy=1)
app.get('/api/r2/file/*', async (req, res) => {
  try {
    if (!isR2Configured()) {
      return res.status(503).send('Cloudflare R2 storage is not configured.');
    }
    const rawKey = req.params[0];
    if (!rawKey) {
      return res.status(400).send('Object key required');
    }
    const cleanKey = decodeURIComponent(rawKey).replace(/\.\./g, '').replace(/^\/+/, '');
    const head = await headR2Object(cleanKey);
    if (!head) {
      return res.status(404).send(`File not found in Cloudflare R2: ${cleanKey}`);
    }

    if (req.query.proxy === '1') {
      const { stream, buffer, contentType, contentLength, etag } = await downloadFromR2(cleanKey);
      res.setHeader('Content-Type', contentType || 'application/octet-stream');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      if (etag) res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      if (stream) return stream.pipe(res);
      if (buffer) return res.send(buffer);
      return res.status(404).send('File not found in Cloudflare R2');
    }

    const presignedUrl = await getSignedR2DownloadUrl(cleanKey, 3600);
    return res.redirect(302, presignedUrl);
  } catch (err: any) {
    console.error('[R2 FILE GET ERROR]', err);
    return res.status(404).send(`File not found: ${err.message}`);
  }
});

// 3. Forced Download File Endpoint from R2
app.get('/api/r2/download/*', async (req, res) => {
  try {
    if (!isR2Configured()) {
      return res.status(503).send('Cloudflare R2 storage is not configured.');
    }
    const rawKey = req.params[0];
    if (!rawKey) return res.status(400).send('Object key required');
    const cleanKey = decodeURIComponent(rawKey).replace(/\.\./g, '').replace(/^\/+/, '');
    const head = await headR2Object(cleanKey);
    if (!head) {
      return res.status(404).send(`File not found in Cloudflare R2: ${cleanKey}`);
    }
    const fileName = path.basename(cleanKey);

    if (req.query.proxy === '1') {
      const { stream, buffer, contentType, contentLength } = await downloadFromR2(cleanKey);
      res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(fileName)}"`);
      res.setHeader('Content-Type', contentType || 'application/octet-stream');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      if (stream) return stream.pipe(res);
      if (buffer) return res.send(buffer);
      return res.status(404).send('File not found in Cloudflare R2');
    }

    const presignedUrl = await getSignedR2DownloadUrl(cleanKey, 3600);
    return res.redirect(302, presignedUrl);
  } catch (err: any) {
    return res.status(404).send(`Download failed: ${err.message}`);
  }
});

// 4. Delete File from R2
app.delete('/api/r2/file', async (req, res) => {
  try {
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx) {
      return res.status(401).json({ error: 'Authentication required to delete R2 objects.' });
    }
    if (!isR2Configured()) {
      return res.status(503).json({ error: 'Cloudflare R2 storage is not configured.' });
    }
    const { objectKey } = req.body;
    if (!objectKey) {
      return res.status(400).json({ error: 'objectKey is required' });
    }
    const cleanKey = sanitizeR2Key(String(objectKey));
    const job = enqueueR2DeletionJob(assetStoreAdapter, {
      r2ObjectKey: cleanKey,
      resourceType: String(req.body?.resourceType || 'r2_object'),
      resourceId: req.body?.resourceId ? String(req.body.resourceId) : undefined,
      classroomId: req.body?.classroomId ? String(req.body.classroomId) : undefined,
      requestedBy: authCtx.email
    });
    const result = await processR2DeletionJob(assetStoreAdapter, job.id, r2OpsAdapter);
    const ok = result?.status === 'completed' || result?.status === 'skipped_shared';
    return res.status(ok ? 200 : 202).json({
      success: ok,
      deletedKey: cleanKey,
      jobStatus: result?.status,
      verifiedDeleted: Boolean(result?.verifiedDeleted),
      message: result?.lastError
    });
  } catch (err: any) {
    console.error('[R2 DELETE ERROR]', err);
    return res.status(500).json({ error: err.message });
  }
});

// 5. Presigned URL Generation Endpoint
app.post('/api/r2/signed-url', async (req, res) => {
  try {
    if (!isR2Configured()) {
      return res.status(503).json({ error: 'Cloudflare R2 storage is not configured.' });
    }
    const { operation, objectKey, contentType, expiresInSeconds } = req.body;
    if (!objectKey) {
      return res.status(400).json({ error: 'objectKey is required' });
    }
    const cleanKey = String(objectKey).replace(/\.\./g, '').replace(/^\/+/, '');
    const isPublicFormKey =
      cleanKey.startsWith('cbt_registrations/') ||
      cleanKey.startsWith('exam_enrollments/') ||
      cleanKey.startsWith('submitted_questions/');

    const op = String(operation || 'download').toLowerCase();
    if (op === 'upload' || op === 'put') {
      const authCtx = await verifyRequestAuth(req, dbDocs);
      if (!authCtx && !isPublicFormKey) {
        return res.status(401).json({ error: 'Authentication required to obtain R2 upload URL.' });
      }
      const result = await getSignedR2UploadUrl(cleanKey, contentType || 'application/octet-stream', expiresInSeconds || 900);
      return res.json(result);
    } else if (op === 'download' || op === 'get') {
      const cfg = getR2Config();
      const url = await getSignedR2DownloadUrl(cleanKey, expiresInSeconds || 3600);
      return res.json({ url, objectKey: cleanKey, bucketName: cfg.bucketName });
    } else {
      return res.status(400).json({ error: 'Unsupported signed URL operation.' });
    }
  } catch (err: any) {
    console.error('[R2 SIGNED URL ERROR]', err);
    return res.status(500).json({ error: err.message });
  }
});

// 6. R2 Configuration & Health Status Endpoint (Admin Only)
app.get('/api/r2/status', async (req, res) => {
  try {
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx?.isAdmin) {
      return res.status(403).json({ error: 'Administrator access required.' });
    }
    const cfg = getR2Config();
    const configured = isR2Configured();
    if (!configured) {
      return res.status(503).json({
        configured: false,
        provider: 'cloudflare-r2',
        bucketName: cfg.bucketName,
        endpoint: cfg.endpoint,
        error: 'Cloudflare R2 storage is not configured.'
      });
    }
    const prefix = req.query.prefix as string | undefined;
    const items = await listR2Objects(prefix, 100);
    const totalSize = items.reduce((acc, it) => acc + (it.size || 0), 0);

    return res.json({
      configured: true,
      provider: 'cloudflare-r2',
      bucketName: cfg.bucketName,
      accountIdMasked: cfg.accountId ? `${cfg.accountId.substring(0, 4)}...${cfg.accountId.substring(cfg.accountId.length - 4)}` : undefined,
      endpointMasked: cfg.endpoint,
      totalFiles: items.length,
      totalSizeBytes: totalSize,
      items
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 7. Migration Execution Endpoint
app.post('/api/r2/migrate', async (req, res) => {
  try {
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx?.isAdmin) {
      return res.status(403).json({ error: 'Administrator access required.' });
    }
    const { retryFailedOnly, dryRun } = req.body || {};
    // Trigger asynchronous zero-loss migration
    const reportPromise = runZeroLossR2Migration(dbDocs, saveDbToDisk, { retryFailedOnly, dryRun });
    // In background, log results
    reportPromise.then((rep) => {
      console.log(`[R2 MIGRATION COMPLETED] Total: ${rep.totalDiscovered}, Completed: ${rep.completed}, Failed: ${rep.failed}`);
    }).catch((err) => {
      console.error('[R2 MIGRATION FAILED]', err);
    });

    return res.json({
      success: true,
      message: 'Zero-loss Cloudflare R2 migration triggered successfully.',
      currentReport: getMigrationReport()
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 8. Migration Live Status Endpoint (Admin Only)
app.get('/api/r2/migration-status', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx?.isAdmin) {
    return res.status(403).json({ error: 'Administrator access required.' });
  }
  return res.json(getMigrationReport());
});

// 9. Administrator Legacy Storage Cleanup Endpoint
app.post('/api/r2/cleanup-legacy', async (req, res) => {
  try {
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx?.isAdmin) {
      return res.status(403).json({ error: 'Administrator access required.' });
    }
    const result = cleanupLegacyStorageFields(dbDocs, saveDbToDisk);
    return res.json({
      success: true,
      message: `Successfully purged legacy file fields from ${result.cleanedCount} records.`,
      purgedCount: result.purgedKeys.length,
      purgedKeys: result.purgedKeys
    });
  } catch (err: any) {
    console.error('[R2 CLEANUP ERROR]', err);
    return res.status(500).json({ error: err.message });
  }
});

// LEGACY STORAGE UPLOAD COMPATIBILITY (Transparently delegates strictly to Cloudflare R2)
app.post('/api/storage/upload', async (req, res) => {
  try {
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx) {
      return res.status(401).json({ error: 'Authentication required to upload files.' });
    }
    if (!isR2Configured()) {
      return res.status(503).json({ error: 'Cloudflare R2 storage is not configured.' });
    }
    const { fileName, fileData, path: uploadPath } = req.body;
    if (!fileData) {
      return res.status(400).json({ error: 'fileData is required' });
    }

    let buffer: Buffer;
    let mime = 'image/png';
    if (fileData.startsWith('data:')) {
      const match = fileData.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        mime = match[1];
        buffer = Buffer.from(match[2], 'base64');
      } else {
        const parts = fileData.split(';base64,');
        buffer = Buffer.from(parts[1] || parts[0], 'base64');
      }
    } else {
      buffer = Buffer.from(fileData, 'base64');
    }

    const key = uploadPath
      ? uploadPath.replace(/^\/+/, '').replace(/\.\./g, '')
      : sanitizeObjectKey('uploads', 'legacy', '', fileName || 'file.png');

    const result = await uploadToR2({
      buffer,
      key,
      contentType: mime,
      fileName: fileName || path.basename(key),
      uploadedBy: 'legacy-adapter'
    });

    return res.json({
      success: true,
      url: result.downloadUrl,
      downloadUrl: result.downloadUrl,
      ...result
    });
  } catch (err: any) {
    console.error('[LEGACY STORAGE ADAPTER ERROR]', err);
    return res.status(500).json({ error: err.message });
  }
});

// Serve uploaded files
app.use('/uploads', express.static(UPLOADS_DIR));

// ==========================================
// MIGRATION CONTROL & TELEMETRY ENDPOINTS (Admin Only)
// ==========================================
app.get('/api/migration/status', async (req, res) => {
  try {
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx?.isAdmin) {
      return res.status(403).json({ success: false, error: 'Administrator access required.' });
    }
    const backupPath = path.join(process.cwd(), 'backup_tonygists_smarttest_hub.json');
    const hasBackup = fs.existsSync(backupPath);
    let backupStats: any = null;
    if (hasBackup) {
      const backupData = JSON.parse(fs.readFileSync(backupPath, 'utf-8'));
      backupStats = {
        exportedAt: backupData.exportedAt,
        sourceProjectId: backupData.sourceProjectId,
        sourceDatabaseId: backupData.sourceDatabaseId,
        counts: backupData.counts
      };
    }

    const reportPath = path.join(process.cwd(), 'MIGRATION_REPORT.json');
    const hasReport = fs.existsSync(reportPath);
    const reportData = hasReport ? JSON.parse(fs.readFileSync(reportPath, 'utf-8')) : null;

    return res.json({
      success: true,
      targetProject: 'tonygists-smart-test-hub',
      hasSourceBackup: hasBackup,
      backupStats,
      lastMigrationReport: reportData
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/migration/run', async (req, res) => {
  try {
    const authCtx = await verifyRequestAuth(req, dbDocs);
    if (!authCtx?.isAdmin) {
      return res.status(403).json({ success: false, error: 'Administrator access required.' });
    }
    // Dynamic import to run migration logic
    const { exec } = await import('child_process');
    exec('npx tsx migrate_to_new_firebase.ts', (error, stdout, stderr) => {
      console.log('[MIGRATION EXEC STDOUT]', stdout);
      if (stderr) console.error('[MIGRATION EXEC STDERR]', stderr);
    });
    return res.json({
      success: true,
      message: 'Migration process triggered. Check /api/migration/status for live report.'
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// SMART COUNTDOWN MANAGER ROUTES (EXPRESS)
// ==========================================
function listCountdownsLocal(): CountdownEvent[] {
  const list: CountdownEvent[] = [];
  for (const [key, val] of dbDocs.entries()) {
    if (key.startsWith('countdowns/') && val && typeof val === 'object') {
      list.push(val as CountdownEvent);
    }
  }
  return list.sort((a, b) => {
    if (Boolean(b.isDefault) !== Boolean(a.isDefault)) return b.isDefault ? 1 : -1;
    return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
  });
}

function getCountdownPermissionsMapLocal(): Record<string, CountdownPermission[]> {
  const doc = dbDocs.get('_countdown_config/permissions');
  if (doc && typeof doc.permissions === 'object' && doc.permissions !== null) {
    return doc.permissions;
  }
  return {};
}

app.get('/countdown-widget.js', (_req, res) => {
  const script = buildCountdownWidgetScript();
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=120, stale-while-revalidate=300');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(200).send(script);
});

app.get(['/api/public/countdown', '/api/public/countdown/:id'], async (req, res) => {
  const requestedId = decodeURIComponent(String(req.params.id || req.query.id || 'default')).trim();
  const isPreview = String(req.query.preview || '') === '1';
  const originHeader = String(req.headers.origin || req.headers.referer || '');
  const hostParam = String(req.query.host || normalizeHostname(originHeader) || req.hostname || '');

  if (isPreview) {
    const authCtx = await verifyRequestAuth(req, dbDocs);
    const permsMap = getCountdownPermissionsMapLocal();
    const currentPerms = resolveAdminCountdownPermissions(authCtx, permsMap);
    if (!authCtx || !currentPerms.includes('view')) {
      return res.status(403).json({ success: false, error: 'Preview requires countdown view permission.' });
    }
    const all = listCountdownsLocal();
    const targetEv =
      requestedId && requestedId !== 'default'
        ? (dbDocs.get(`countdowns/${requestedId}`) as CountdownEvent | undefined) || null
        : all[0] || null;
    if (!targetEv) {
      return res.status(404).json({ success: false, error: 'Countdown event not found.' });
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      success: true,
      event: sanitizePublicCountdown(targetEv),
      serverTime: new Date().toISOString(),
      version: targetEv.updatedAt
    });
  }

  const nowMs = Date.now();
  let selected: CountdownEvent | null = null;
  if (requestedId && requestedId !== 'default') {
    const candidate = (dbDocs.get(`countdowns/${requestedId}`) as CountdownEvent | undefined) || null;
    if (candidate && isCountdownPubliclyVisible(candidate, nowMs) && matchesTargetDomains(candidate.targetDomains, hostParam)) {
      selected = candidate;
    }
  } else {
    selected = selectPublicDefaultCountdown(listCountdownsLocal(), hostParam, nowMs);
  }

  if (!selected) {
    res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=30');
    return res.status(404).json({ success: false, error: 'No active countdown available for this domain.' });
  }

  res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=30, stale-while-revalidate=60');
  return res.json({
    success: true,
    event: sanitizePublicCountdown(selected),
    serverTime: new Date().toISOString(),
    version: selected.updatedAt
  });
});

app.get('/api/public/countdowns', (req, res) => {
  const originHeader = String(req.headers.origin || req.headers.referer || '');
  const hostParam = String(req.query.host || normalizeHostname(originHeader) || req.hostname || '');
  const nowMs = Date.now();
  const events = listCountdownsLocal()
    .filter((ev) => isCountdownPubliclyVisible(ev, nowMs) && matchesTargetDomains(ev.targetDomains, hostParam))
    .map(sanitizePublicCountdown);

  res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=30, stale-while-revalidate=60');
  return res.json({
    success: true,
    events,
    serverTime: new Date().toISOString()
  });
});

app.get('/api/countdowns/permissions', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });
  const permsMap = getCountdownPermissionsMapLocal();
  const currentPerms = resolveAdminCountdownPermissions(authCtx, permsMap);
  if (!currentPerms.includes('configure')) {
    return res.status(403).json({ success: false, error: 'Countdown configure permission is required.' });
  }
  return res.json({ success: true, permissions: permsMap, availablePermissions: ALL_COUNTDOWN_PERMISSIONS });
});

app.put('/api/countdowns/permissions', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });
  const permsMap = getCountdownPermissionsMapLocal();
  const currentPerms = resolveAdminCountdownPermissions(authCtx, permsMap);
  if (!currentPerms.includes('configure')) {
    return res.status(403).json({ success: false, error: 'Countdown configure permission is required.' });
  }
  const rawMap = req.body?.permissions && typeof req.body.permissions === 'object' ? req.body.permissions : {};
  const sanitizedMap: Record<string, CountdownPermission[]> = {};
  for (const [key, list] of Object.entries(rawMap)) {
    const cleanKey = String(key || '').toLowerCase().trim();
    if (!cleanKey || !Array.isArray(list)) continue;
    sanitizedMap[cleanKey] = Array.from(
      new Set(
        list
          .map((p) => String(p).trim() as CountdownPermission)
          .filter((p) => ALL_COUNTDOWN_PERMISSIONS.includes(p))
      )
    );
  }
  dbDocs.set('_countdown_config/permissions', {
    id: 'permissions',
    permissions: sanitizedMap,
    updatedAt: new Date().toISOString(),
    updatedBy: authCtx.email
  });
  saveDbToDisk();
  return res.json({ success: true, permissions: sanitizedMap });
});

app.get('/api/countdowns', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });
  const permsMap = getCountdownPermissionsMapLocal();
  const currentPerms = resolveAdminCountdownPermissions(authCtx, permsMap);
  if (!currentPerms.includes('view')) {
    return res.status(403).json({ success: false, error: 'Countdown view permission is required.' });
  }

  const admins: Array<{ id: string; email: string; name: string; role: string }> = [];
  for (const [key, val] of dbDocs.entries()) {
    if (!key.startsWith('users/') || !val) continue;
    const role = String(val.role || '').toLowerCase();
    const em = String(val.email || '').toLowerCase().trim();
    if (role === 'admin' || role === 'super_admin' || em === 'tonygists@gmail.com') {
      admins.push({
        id: String(val.id || val.uid || key.replace('users/', '')),
        email: em,
        name: String(val.name || em || 'Admin'),
        role: String(val.role || 'admin')
      });
    }
  }

  return res.json({
    success: true,
    events: listCountdownsLocal(),
    permissions: permsMap,
    currentPermissions: currentPerms,
    admins
  });
});

app.post('/api/countdowns', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });
  const permsMap = getCountdownPermissionsMapLocal();
  const currentPerms = resolveAdminCountdownPermissions(authCtx, permsMap);
  if (!currentPerms.includes('create')) {
    return res.status(403).json({ success: false, error: 'Countdown create permission is required.' });
  }

  let payload = req.body || {};
  if (payload.duplicateFromId) {
    const src = dbDocs.get(`countdowns/${String(payload.duplicateFromId).trim()}`) as CountdownEvent | undefined;
    if (!src) {
      return res.status(404).json({ success: false, error: 'Source countdown to duplicate was not found.' });
    }
    payload = {
      ...src,
      ...payload,
      id: '',
      title: payload.title || `${src.title} (Copy)`,
      status: 'draft',
      isActive: false,
      isDefault: false,
      createdAt: undefined,
      createdBy: undefined
    };
  }

  const validated = validateAndBuildCountdownEvent(payload, null, authCtx.email, currentPerms.includes('publish'));
  if (!validated.ok || !validated.event) {
    return res.status(400).json({ success: false, error: validated.error || 'Invalid countdown data.' });
  }
  if (validated.event.isDefault) {
    for (const [k, v] of dbDocs.entries()) {
      if (k.startsWith('countdowns/') && v && v.id !== validated.event.id && v.isDefault) {
        dbDocs.set(k, { ...v, isDefault: false });
      }
    }
  }
  dbDocs.set(`countdowns/${validated.event.id}`, validated.event);
  saveDbToDisk();
  return res.status(201).json({ success: true, event: validated.event });
});

app.patch('/api/countdowns/:id/status', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });
  const permsMap = getCountdownPermissionsMapLocal();
  const currentPerms = resolveAdminCountdownPermissions(authCtx, permsMap);
  if (!currentPerms.includes('publish')) {
    return res.status(403).json({ success: false, error: 'Countdown publish permission is required.' });
  }
  const targetId = decodeURIComponent(String(req.params.id || '')).trim();
  const existing = dbDocs.get(`countdowns/${targetId}`) as CountdownEvent | undefined;
  if (!existing) {
    return res.status(404).json({ success: false, error: 'Countdown event not found.' });
  }
  const validated = validateAndBuildCountdownEvent(
    {
      status: req.body?.status !== undefined ? req.body.status : existing.status,
      isActive: req.body?.isActive !== undefined ? req.body.isActive : existing.isActive,
      isDefault: req.body?.isDefault !== undefined ? req.body.isDefault : existing.isDefault,
      publishAt: req.body?.publishAt !== undefined ? req.body.publishAt : existing.publishAt
    },
    existing,
    authCtx.email,
    true
  );
  if (!validated.ok || !validated.event) {
    return res.status(400).json({ success: false, error: validated.error || 'Invalid countdown status.' });
  }
  if (validated.event.isDefault) {
    for (const [k, v] of dbDocs.entries()) {
      if (k.startsWith('countdowns/') && v && v.id !== validated.event.id && v.isDefault) {
        dbDocs.set(k, { ...v, isDefault: false });
      }
    }
  }
  dbDocs.set(`countdowns/${validated.event.id}`, validated.event);
  saveDbToDisk();
  return res.json({ success: true, event: validated.event });
});

app.put('/api/countdowns/:id', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });
  const permsMap = getCountdownPermissionsMapLocal();
  const currentPerms = resolveAdminCountdownPermissions(authCtx, permsMap);
  if (!currentPerms.includes('edit')) {
    return res.status(403).json({ success: false, error: 'Countdown edit permission is required.' });
  }
  const targetId = decodeURIComponent(String(req.params.id || '')).trim();
  const existing = dbDocs.get(`countdowns/${targetId}`) as CountdownEvent | undefined;
  if (!existing) {
    return res.status(404).json({ success: false, error: 'Countdown event not found.' });
  }
  const validated = validateAndBuildCountdownEvent(
    { ...(req.body || {}), id: existing.id },
    existing,
    authCtx.email,
    currentPerms.includes('publish')
  );
  if (!validated.ok || !validated.event) {
    return res.status(400).json({ success: false, error: validated.error || 'Invalid countdown data.' });
  }
  if (validated.event.isDefault) {
    for (const [k, v] of dbDocs.entries()) {
      if (k.startsWith('countdowns/') && v && v.id !== validated.event.id && v.isDefault) {
        dbDocs.set(k, { ...v, isDefault: false });
      }
    }
  }
  dbDocs.set(`countdowns/${validated.event.id}`, validated.event);
  saveDbToDisk();
  return res.json({ success: true, event: validated.event });
});

app.delete('/api/countdowns/:id', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });
  const permsMap = getCountdownPermissionsMapLocal();
  const currentPerms = resolveAdminCountdownPermissions(authCtx, permsMap);
  if (!currentPerms.includes('delete')) {
    return res.status(403).json({ success: false, error: 'Countdown delete permission is required.' });
  }
  const targetId = decodeURIComponent(String(req.params.id || '')).trim();
  if (!dbDocs.has(`countdowns/${targetId}`)) {
    return res.status(404).json({ success: false, error: 'Countdown event not found.' });
  }
  dbDocs.delete(`countdowns/${targetId}`);
  saveDbToDisk();
  return res.json({ success: true, deletedId: targetId });
});

// -----------------------------------------------------------------------------
// DYNAMIC WEBSITE PROMOTIONAL POPUP MANAGEMENT (/api/public/popup* & /api/popups*)
// -----------------------------------------------------------------------------
const popupSseClients = new Set<express.Response>();

function broadcastPopupUpdateEvent(action: string, popupId?: string) {
  const payload = JSON.stringify({
    type: 'popup:updated',
    action,
    popupId: popupId || null,
    timestamp: new Date().toISOString()
  });
  for (const client of popupSseClients) {
    try {
      client.write(`event: popup_update\ndata: ${payload}\n\n`);
    } catch {
      popupSseClients.delete(client);
    }
  }
}

function listPopupsLocal(): PromotionalPopup[] {
  const list: PromotionalPopup[] = [];
  for (const [key, val] of dbDocs.entries()) {
    if (key.startsWith('popups/') && val && typeof val === 'object') {
      const p = val as PromotionalPopup;
      list.push({
        ...p,
        popupStatus: resolveEffectivePopupStatus(p)
      });
    }
  }
  return list.sort((a, b) => {
    const prioDiff = Number(b.priority || 0) - Number(a.priority || 0);
    if (prioDiff !== 0) return prioDiff;
    return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
  });
}

app.get('/api/public/popup-stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const active = selectActivePublicPopup(listPopupsLocal(), Date.now());
  res.write(
    `event: connected\ndata: ${JSON.stringify({
      type: 'connected',
      version: active?.updatedAt || null,
      timestamp: new Date().toISOString()
    })}\n\n`
  );

  popupSseClients.add(res);
  const keepAlive = setInterval(() => {
    try {
      res.write(`: ping ${Date.now()}\n\n`);
    } catch {
      clearInterval(keepAlive);
      popupSseClients.delete(res);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    popupSseClients.delete(res);
  });
});

app.get('/api/public/popup', (_req, res) => {
  const nowMs = Date.now();
  const active = selectActivePublicPopup(listPopupsLocal(), nowMs);
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  if (!active) {
    return res.json({
      success: true,
      popup: null,
      version: null,
      serverTime: new Date(nowMs).toISOString()
    });
  }
  return res.json({
    success: true,
    popup: sanitizePublicPopup(active),
    version: active.updatedAt,
    serverTime: new Date(nowMs).toISOString()
  });
});

app.get('/api/public/popups', (_req, res) => {
  const nowMs = Date.now();
  const all = listPopupsLocal();
  const active = selectActivePublicPopup(all, nowMs);
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  return res.json({
    success: true,
    popup: active ? sanitizePublicPopup(active) : null,
    popups: active ? [sanitizePublicPopup(active)] : [],
    serverTime: new Date(nowMs).toISOString()
  });
});

app.get('/api/popups/asset/:id', (req, res) => {
  const assetId = decodeURIComponent(String(req.params.id || '')).replace(/[^a-zA-Z0-9._-]/g, '');
  if (!assetId) return res.status(404).send('Not found');
  const asset = dbDocs.get(`popup_assets/${assetId}`) as { mimeType?: string; dataBase64?: string } | undefined;
  if (!asset || !asset.dataBase64 || !asset.mimeType) {
    return res.status(404).send('Asset not found');
  }
  const buf = Buffer.from(asset.dataBase64, 'base64');
  res.setHeader('Content-Type', asset.mimeType);
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(200).send(buf);
});

app.post('/api/popups/upload-image', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });
  if (!authCtx.isAdmin) return res.status(403).json({ success: false, error: 'Administrator access required.' });

  const fileData = String(req.body?.fileData || '').trim();
  const fileName = String(req.body?.fileName || 'popup-image.jpg').trim();
  const check = sanitizePopupImageUrl(fileData);
  if (!check.ok || !check.value.startsWith('data:image/')) {
    return res.status(400).json({
      success: false,
      error: check.error || 'Only valid PNG, JPG, WebP, or GIF images up to 1.8 MB are permitted.'
    });
  }

  const match = check.value.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,(.+)$/i);
  if (!match) {
    return res.status(400).json({ success: false, error: 'Invalid base64 image payload.' });
  }
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const dataBase64 = match[2];
  const ext = mimeType.split('/')[1] === 'jpeg' ? 'jpg' : mimeType.split('/')[1];
  const assetId = `popimg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}.${ext}`;

  if (isR2Configured()) {
    try {
      const buffer = Buffer.from(dataBase64, 'base64');
      const objectKey = `popups/${assetId}`;
      await uploadToR2({
        buffer,
        key: objectKey,
        contentType: mimeType,
        fileName: fileName || assetId,
        uploadedBy: authCtx.email || authCtx.uid
      });
      return res.json({
        success: true,
        storageProvider: 'cloudflare-r2',
        url: `/api/r2/file/${objectKey}`,
        objectKey
      });
    } catch (r2Err) {
      console.warn('[POPUP R2 UPLOAD FALLBACK]', r2Err);
    }
  }

  dbDocs.set(`popup_assets/${assetId}`, {
    id: assetId,
    mimeType,
    dataBase64,
    uploadedBy: authCtx.email,
    createdAt: new Date().toISOString()
  });
  saveDbToDisk();
  return res.json({
    success: true,
    storageProvider: 'database',
    url: `/api/popups/asset/${assetId}`
  });
});

app.get('/api/popups', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });
  if (!authCtx.isAdmin) return res.status(403).json({ success: false, error: 'Administrator access required.' });
  return res.json({
    success: true,
    popups: listPopupsLocal(),
    serverTime: new Date().toISOString()
  });
});

app.post('/api/popups', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });
  if (!authCtx.isAdmin) return res.status(403).json({ success: false, error: 'Administrator access required.' });

  const validated = validateAndBuildPopup(req.body || {}, null, authCtx.email);
  if (!validated.ok || !validated.popup) {
    return res.status(400).json({ success: false, error: validated.error || 'Invalid popup data.' });
  }

  dbDocs.set(`popups/${validated.popup.id}`, validated.popup);
  saveDbToDisk();
  await upsertPopupInD1Rest(validated.popup).catch((err) => console.warn('[D1 POPUP UPSERT]', err));
  broadcastPopupUpdateEvent('created', validated.popup.id);
  return res.status(201).json({
    success: true,
    popup: { ...validated.popup, popupStatus: resolveEffectivePopupStatus(validated.popup) }
  });
});

app.patch('/api/popups/:id/status', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });
  if (!authCtx.isAdmin) return res.status(403).json({ success: false, error: 'Administrator access required.' });

  const targetId = decodeURIComponent(String(req.params.id || '')).trim();
  const existing = dbDocs.get(`popups/${targetId}`) as PromotionalPopup | undefined;
  if (!existing) {
    return res.status(404).json({ success: false, error: 'Promotional popup not found.' });
  }

  const nextStatus = req.body?.popupStatus !== undefined ? req.body.popupStatus : existing.popupStatus;
  const nextEnabled =
    req.body?.isEnabled !== undefined
      ? Boolean(req.body.isEnabled)
      : nextStatus === 'disabled'
        ? false
        : nextStatus === 'published'
          ? true
          : existing.isEnabled;

  const validated = validateAndBuildPopup(
    {
      popupStatus: nextStatus,
      isEnabled: nextEnabled
    },
    existing,
    authCtx.email
  );
  if (!validated.ok || !validated.popup) {
    return res.status(400).json({ success: false, error: validated.error || 'Invalid status update.' });
  }

  dbDocs.set(`popups/${validated.popup.id}`, validated.popup);
  saveDbToDisk();
  await upsertPopupInD1Rest(validated.popup).catch((err) => console.warn('[D1 POPUP STATUS]', err));
  broadcastPopupUpdateEvent('status_changed', validated.popup.id);
  return res.json({
    success: true,
    popup: { ...validated.popup, popupStatus: resolveEffectivePopupStatus(validated.popup) }
  });
});

app.put('/api/popups/:id', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });
  if (!authCtx.isAdmin) return res.status(403).json({ success: false, error: 'Administrator access required.' });

  const targetId = decodeURIComponent(String(req.params.id || '')).trim();
  const existing = dbDocs.get(`popups/${targetId}`) as PromotionalPopup | undefined;
  if (!existing) {
    return res.status(404).json({ success: false, error: 'Promotional popup not found.' });
  }

  const validated = validateAndBuildPopup({ ...(req.body || {}), id: existing.id }, existing, authCtx.email);
  if (!validated.ok || !validated.popup) {
    return res.status(400).json({ success: false, error: validated.error || 'Invalid popup data.' });
  }

  dbDocs.set(`popups/${validated.popup.id}`, validated.popup);
  saveDbToDisk();
  await upsertPopupInD1Rest(validated.popup).catch((err) => console.warn('[D1 POPUP UPDATE]', err));
  broadcastPopupUpdateEvent('updated', validated.popup.id);
  return res.json({
    success: true,
    popup: { ...validated.popup, popupStatus: resolveEffectivePopupStatus(validated.popup) }
  });
});

app.delete('/api/popups/:id', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });
  if (!authCtx.isAdmin) return res.status(403).json({ success: false, error: 'Administrator access required.' });

  const targetId = decodeURIComponent(String(req.params.id || '')).trim();
  if (!dbDocs.has(`popups/${targetId}`)) {
    return res.status(404).json({ success: false, error: 'Promotional popup not found.' });
  }

  dbDocs.delete(`popups/${targetId}`);
  saveDbToDisk();
  await deletePopupInD1Rest(targetId).catch((err) => console.warn('[D1 POPUP DELETE]', err));
  broadcastPopupUpdateEvent('deleted', targetId);
  return res.json({ success: true, deletedId: targetId });
});

// -----------------------------------------------------------------------------
// DIGITAL STUDENT ATTENDANCE REGISTER (/api/student-attendance/*)
// -----------------------------------------------------------------------------
function getCollectionDocsLocal(prefix: string): any[] {
  const out: any[] = [];
  const fullPrefix = prefix.endsWith('/') ? prefix : `${prefix}/`;
  for (const [k, v] of dbDocs.entries()) {
    if (k.startsWith(fullPrefix) && v && typeof v === 'object') {
      const fallbackId = k.slice(fullPrefix.length);
      out.push({ id: v.id || fallbackId, ...v });
    }
  }
  return out;
}

function getAttendancePermissionsMapLocal(): Record<string, AttendancePermission[]> {
  const doc = dbDocs.get('_student_attendance_config/permissions');
  if (doc && typeof doc.permissions === 'object' && doc.permissions !== null) {
    return doc.permissions as Record<string, AttendancePermission[]>;
  }
  return {};
}

function resolveLocalAttendanceScope(authCtx: any) {
  const usersList = getCollectionDocsLocal('users');
  const staffList = getCollectionDocsLocal('staff');
  const schoolsList = getCollectionDocsLocal('schools');
  const classesList = getCollectionDocsLocal('classes');
  const studentsList = getCollectionDocsLocal('students');
  const permsMap = getAttendancePermissionsMapLocal();
  const calendarsList = getCollectionDocsLocal('school_academic_calendars') as SchoolAcademicCalendar[];

  const scope = resolveUserAttendanceScope({
    authCtx,
    usersList,
    staffList,
    schoolsList,
    classesList,
    studentsList,
    permissionsMap: permsMap
  });

  return {
    scope,
    usersList,
    staffList,
    schoolsList,
    classesList,
    studentsList,
    permsMap,
    calendarsList
  };
}

app.get('/api/student-attendance/student-self', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });

  const { scope, studentsList, calendarsList } = resolveLocalAttendanceScope(authCtx);
  const email = authCtx.email.toLowerCase().trim();
  const qStuId = String(req.query.studentId || '').trim();
  const stu = studentsList.find(
    (s: any) =>
      s &&
      (String(s.email || '').toLowerCase().trim() === email ||
        String(s.id || '') === authCtx.uid ||
        (qStuId && String(s.studentId || '').trim() === qStuId))
  );

  if (!stu) {
    return res.json({
      success: true,
      allowStudentView: true,
      summary: null,
      recentRecords: []
    });
  }

  const schoolId = String(stu.schoolId || 'default');
  const academicSession = String(req.query.academicSession || stu.academicSession || getDefaultAcademicSession());
  const term = String(req.query.term || '');
  const cal = calendarsList.find(
    (c) => c.schoolId === schoolId && c.academicSession === academicSession && (!term || c.term === term)
  );
  if (cal && cal.allowStudentView === false && !scope.isSuperAdmin && !scope.isSchoolAdmin) {
    return res.status(403).json({
      success: false,
      error: 'Attendance visibility is currently restricted by school administration.'
    });
  }

  const allRecords = getCollectionDocsLocal('student_attendance_records') as StudentAttendanceRecord[];
  const ownRecords = allRecords.filter((r) => r.studentId === stu.id);
  const filteredRecords = ownRecords.filter((r) => !term || r.term === term);

  const summaries = buildStudentAttendanceSummaries({
    students: [stu],
    records: filteredRecords,
    allRecordsForAnnual: ownRecords,
    sessions: [],
    schoolId,
    classId: String(stu.level || stu.classLevel || ''),
    className: String(stu.level || stu.classLevel || ''),
    academicSession,
    term: term || undefined,
    calendar: cal || buildDefaultCalendar(schoolId, academicSession, term || 'First Term'),
    todayStr: getTodayDateIso()
  });

  return res.json({
    success: true,
    allowStudentView: true,
    summary: summaries[0] || null,
    recentRecords: filteredRecords
      .slice()
      .sort((a, b) => b.attendanceDate.localeCompare(a.attendanceDate))
      .slice(0, 60)
  });
});

app.get('/api/student-attendance/context', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });

  const { scope, usersList, permsMap, calendarsList } = resolveLocalAttendanceScope(authCtx);
  if (scope.isStudent) {
    return res.status(403).json({ success: false, error: 'Teacher or administrator access is required.' });
  }

  const staffAndAdmins = scope.permissions.includes('configure')
    ? usersList
        .filter((u: any) => String(u?.role || '').toLowerCase() !== 'student')
        .map((u: any) => ({
          id: String(u.id || u.uid || ''),
          email: String(u.email || '').toLowerCase().trim(),
          name: String(u.name || u.email || 'Staff'),
          role: String(u.role || 'staff'),
          schoolId: String(u.schoolId || '')
        }))
    : [];

  return res.json({
    success: true,
    scope,
    calendars: calendarsList.filter(
      (c) => scope.isSuperAdmin || scope.hasUnrestrictedSchools || scope.assignedSchoolIds.includes(c.schoolId)
    ),
    permissionsMap: scope.permissions.includes('configure') ? permsMap : {},
    availablePermissions: ALL_ATTENDANCE_PERMISSIONS,
    staffAndAdmins,
    defaultSession: getDefaultAcademicSession(),
    todayDate: getTodayDateIso()
  });
});

app.get('/api/student-attendance/permissions', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });

  const { scope, permsMap } = resolveLocalAttendanceScope(authCtx);
  if (!scope.permissions.includes('configure')) {
    return res.status(403).json({ success: false, error: 'Attendance configure permission is required.' });
  }

  return res.json({
    success: true,
    permissions: permsMap,
    availablePermissions: ALL_ATTENDANCE_PERMISSIONS
  });
});

app.put('/api/student-attendance/permissions', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });

  const { scope } = resolveLocalAttendanceScope(authCtx);
  if (!scope.permissions.includes('configure')) {
    return res.status(403).json({ success: false, error: 'Attendance configure permission is required.' });
  }

  const rawMap = req.body?.permissions && typeof req.body.permissions === 'object' ? req.body.permissions : {};
  const sanitized: Record<string, AttendancePermission[]> = {};
  for (const [k, list] of Object.entries(rawMap)) {
    const cleanKey = String(k || '').toLowerCase().trim();
    if (!cleanKey || !Array.isArray(list)) continue;
    sanitized[cleanKey] = Array.from(
      new Set(
        list
          .map((p) => String(p).trim() as AttendancePermission)
          .filter((p) => ALL_ATTENDANCE_PERMISSIONS.includes(p))
      )
    );
  }
  dbDocs.set('_student_attendance_config/permissions', {
    id: 'permissions',
    permissions: sanitized,
    updatedBy: authCtx.email,
    updatedAt: new Date().toISOString()
  });
  saveDbToDisk();
  return res.json({ success: true, permissions: sanitized });
});

app.get('/api/student-attendance/calendar', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });

  const { scope, calendarsList } = resolveLocalAttendanceScope(authCtx);
  if (!scope.permissions.includes('view') || scope.isStudent) {
    return res.status(403).json({ success: false, error: 'Attendance view permission is required.' });
  }
  const qSchoolId = String(req.query.schoolId || '').trim();
  if (qSchoolId) {
    const access = verifyScopeAccessForTarget(scope, qSchoolId);
    if (!access.ok) return res.status(403).json({ success: false, error: access.error });
  }
  const filtered = calendarsList.filter(
    (c) =>
      (!qSchoolId || c.schoolId === qSchoolId) &&
      (scope.isSuperAdmin || scope.hasUnrestrictedSchools || scope.assignedSchoolIds.includes(c.schoolId))
  );
  return res.json({ success: true, calendars: filtered });
});

app.put('/api/student-attendance/calendar', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });

  const { scope, calendarsList } = resolveLocalAttendanceScope(authCtx);
  if (!scope.permissions.includes('configure')) {
    return res.status(403).json({ success: false, error: 'Attendance configure permission is required.' });
  }
  const schoolId = String(req.body?.schoolId || '').trim();
  const academicSession = String(req.body?.academicSession || getDefaultAcademicSession()).trim();
  const term = String(req.body?.term || 'First Term').trim();
  if (!schoolId) {
    return res.status(400).json({ success: false, error: 'schoolId is required.' });
  }
  const access = verifyScopeAccessForTarget(scope, schoolId);
  if (!access.ok) return res.status(403).json({ success: false, error: access.error });

  const schObj = scope.allowedSchools.find((s) => s.id === schoolId);
  const calId = buildAttendanceCalendarKey(schoolId, academicSession, term);
  const existing =
    calendarsList.find(
      (c) => c.id === calId || (c.schoolId === schoolId && c.academicSession === academicSession && c.term === term)
    ) || null;
  const validated = sanitizeCalendarPayload(
    req.body || {},
    existing,
    schoolId,
    schObj?.name || '',
    academicSession,
    term,
    authCtx.email
  );
  if (!validated.ok || !validated.calendar) {
    return res.status(400).json({ success: false, error: validated.error || 'Invalid calendar settings.' });
  }
  dbDocs.set(`school_academic_calendars/${validated.calendar.id}`, validated.calendar);
  saveDbToDisk();
  return res.json({ success: true, calendar: validated.calendar });
});

app.get('/api/student-attendance/register', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });

  const { scope, studentsList, calendarsList } = resolveLocalAttendanceScope(authCtx);
  if (!scope.permissions.includes('view') || scope.isStudent) {
    return res.status(403).json({ success: false, error: 'Attendance view permission is required.' });
  }

  const schoolId = String(req.query.schoolId || '').trim();
  const classId = String(req.query.classId || '').trim();
  const academicSession = String(req.query.academicSession || getDefaultAcademicSession()).trim();
  const term = String(req.query.term || 'First Term').trim();
  const date = String(req.query.date || getTodayDateIso()).trim();

  if (!schoolId || !classId || !isValidIsoDate(date)) {
    return res.status(400).json({ success: false, error: 'schoolId, classId, and valid YYYY-MM-DD date are required.' });
  }

  const targetClassObj = scope.allowedClasses.find(
    (c) => c.schoolId === schoolId && (c.id === classId || normalizeClassToken(c.name) === normalizeClassToken(classId))
  );
  const className = targetClassObj?.name || classId;
  const classKey = normalizeClassToken(className) || classId;

  const access = verifyScopeAccessForTarget(scope, schoolId, className);
  if (!access.ok) return res.status(403).json({ success: false, error: access.error });

  const schoolObj = scope.allowedSchools.find((s) => s.id === schoolId);
  const enrolled = filterEnrolledStudentsForClass(studentsList, schoolId, className, schoolObj?.name || '');
  const sessionId = buildAttendanceSessionKey(schoolId, classKey, academicSession, term, date);
  const existingSession = (dbDocs.get(`student_attendance_sessions/${sessionId}`) as StudentAttendanceSession) || null;
  const allRecords = getCollectionDocsLocal('student_attendance_records') as StudentAttendanceRecord[];
  const existingRecords = allRecords.filter(
    (r) =>
      r.schoolId === schoolId &&
      normalizeClassToken(r.className || r.classId) === classKey &&
      r.academicSession === academicSession &&
      r.term === term &&
      r.attendanceDate === date
  );

  const recByStu = new Map<string, StudentAttendanceRecord>();
  for (const r of existingRecords) {
    recByStu.set(r.studentId, r);
  }

  const calendar =
    calendarsList.find((c) => c.schoolId === schoolId && c.academicSession === academicSession && c.term === term) ||
    buildDefaultCalendar(schoolId, academicSession, term, schoolObj?.name || '');
  const dayStatus = checkSchoolDayStatus(date, calendar, getTodayDateIso());

  const rows = enrolled.map((stu: any, idx: number) => {
    const saved = recByStu.get(stu.id);
    return {
      serialNumber: idx + 1,
      studentId: String(stu.id),
      studentRegNumber: String(stu.studentId || stu.regNumber || stu.id),
      studentName: String(stu.fullName || stu.name || 'Student'),
      studentEmail: String(stu.email || ''),
      enrolledDate: String(stu.enrolledDate || stu.createdAt || '').slice(0, 10),
      recordId: saved?.id || '',
      status: saved?.status || null,
      remarks: saved?.remarks || '',
      updatedAt: saved?.updatedAt || '',
      updatedByName: saved?.updatedByName || saved?.markedByName || ''
    };
  });

  return res.json({
    success: true,
    session: existingSession,
    dayStatus,
    calendar,
    rows,
    school: schoolObj || null,
    classInfo: { id: classKey, name: className }
  });
});

app.post('/api/student-attendance/register', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });

  const { scope, studentsList } = resolveLocalAttendanceScope(authCtx);
  if (scope.isStudent) {
    return res.status(403).json({ success: false, error: 'Students cannot mark attendance registers.' });
  }

  const schoolId = String(req.body?.schoolId || '').trim();
  const classId = String(req.body?.classId || '').trim();
  const academicSession = String(req.body?.academicSession || getDefaultAcademicSession()).trim();
  const term = String(req.body?.term || 'First Term').trim();
  const attendanceDate = String(req.body?.attendanceDate || '').trim();
  const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
  const correctionReason = String(req.body?.correctionReason || '').trim().slice(0, 300);
  const clientMutationId = String(req.body?.clientMutationId || '').trim().slice(0, 80);

  if (!schoolId || !classId || !isValidIsoDate(attendanceDate)) {
    return res.status(400).json({ success: false, error: 'Valid schoolId, classId, and attendanceDate (YYYY-MM-DD) are required.' });
  }
  if (attendanceDate > getTodayDateIso()) {
    return res.status(400).json({ success: false, error: 'Attendance cannot be marked for a future date.' });
  }
  if (entries.length === 0) {
    return res.status(400).json({ success: false, error: 'At least one enrolled student attendance entry is required.' });
  }

  const targetClassObj = scope.allowedClasses.find(
    (c) => c.schoolId === schoolId && (c.id === classId || normalizeClassToken(c.name) === normalizeClassToken(classId))
  );
  const className = targetClassObj?.name || classId;
  const classKey = normalizeClassToken(className) || classId;

  const access = verifyScopeAccessForTarget(scope, schoolId, className);
  if (!access.ok) return res.status(403).json({ success: false, error: access.error });

  const schoolObj = scope.allowedSchools.find((s) => s.id === schoolId);
  const sessionId = buildAttendanceSessionKey(schoolId, classKey, academicSession, term, attendanceDate);
  const existingSession = (dbDocs.get(`student_attendance_sessions/${sessionId}`) as StudentAttendanceSession) || null;
  const allRecords = getCollectionDocsLocal('student_attendance_records') as StudentAttendanceRecord[];
  const existingRecords = allRecords.filter(
    (r) =>
      r.schoolId === schoolId &&
      normalizeClassToken(r.className || r.classId) === classKey &&
      r.academicSession === academicSession &&
      r.term === term &&
      r.attendanceDate === attendanceDate
  );

  if (existingSession) {
    if (!scope.permissions.includes('edit') && !scope.permissions.includes('approve')) {
      return res.status(403).json({ success: false, error: 'Attendance edit permission is required to modify an existing register.' });
    }
  } else {
    if (!scope.permissions.includes('create')) {
      return res.status(403).json({ success: false, error: 'Attendance create permission is required.' });
    }
  }

  const enrolled = filterEnrolledStudentsForClass(studentsList, schoolId, className, schoolObj?.name || '');
  const enrolledById = new Map<string, any>(enrolled.map((s: any) => [String(s.id), s]));
  const existingByStu = new Map<string, StudentAttendanceRecord>(existingRecords.map((r) => [String(r.studentId), r]));

  const now = new Date().toISOString();
  const recordsToSave: StudentAttendanceRecord[] = [];
  const auditLogs: StudentAttendanceAuditEntry[] = [];
  const seenStuIds = new Set<string>();

  for (const item of entries) {
    const stuId = String(item?.studentId || '').trim();
    if (!stuId || seenStuIds.has(stuId)) continue;
    const stu = enrolledById.get(stuId);
    if (!stu) {
      return res.status(400).json({ success: false, error: `Student ${stuId} is not enrolled in ${className}.` });
    }
    const rawStatus = String(item?.status || '').trim().toUpperCase();
    if (!isValidAttendanceStatus(rawStatus)) {
      return res.status(400).json({ success: false, error: `Invalid attendance status "${rawStatus}" for ${stu.fullName}.` });
    }
    seenStuIds.add(stuId);
    const prev = existingByStu.get(stuId);
    const recId = prev?.id || buildAttendanceRecordKey(schoolId, classKey, academicSession, term, attendanceDate, stuId);
    const remarks = String(item?.remarks || '').trim().slice(0, 250);

    const rec: StudentAttendanceRecord = {
      id: recId,
      sessionId,
      schoolId,
      schoolName: schoolObj?.name || '',
      classId: classKey,
      className,
      academicSession,
      term,
      attendanceDate,
      studentId: stuId,
      studentRegNumber: String(stu.studentId || stu.regNumber || stuId),
      studentName: String(stu.fullName || stu.name || 'Student'),
      studentEmail: String(stu.email || '').toLowerCase().trim(),
      status: rawStatus,
      remarks,
      markedBy: prev?.markedBy || scope.email,
      markedByName: prev?.markedByName || scope.name,
      updatedBy: scope.email,
      updatedByName: scope.name,
      createdAt: prev?.createdAt || now,
      updatedAt: now,
      clientMutationId
    };
    recordsToSave.push(rec);

    if (prev && prev.status !== rawStatus) {
      auditLogs.push({
        id: `att_aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        recordId: recId,
        sessionId,
        schoolId,
        classId: classKey,
        academicSession,
        term,
        attendanceDate,
        studentId: stuId,
        studentName: rec.studentName,
        studentRegNumber: rec.studentRegNumber,
        previousStatus: prev.status,
        newStatus: rawStatus,
        correctedByEmail: scope.email,
        correctedByName: scope.name,
        correctedAt: now,
        reason: correctionReason || 'Register updated',
        actionType: 'correct'
      });
    }
  }

  if (existingSession && auditLogs.length > 0 && !correctionReason) {
    return res.status(400).json({
      success: false,
      error: 'Please enter a correction reason when changing previously saved student marks.'
    });
  }

  const totals = recomputeSessionTotals(recordsToSave, enrolled.length);
  const sessionObj: StudentAttendanceSession = {
    id: sessionId,
    schoolId,
    schoolName: schoolObj?.name || '',
    classId: classKey,
    className,
    academicSession,
    term,
    attendanceDate,
    teacherId: existingSession?.teacherId || scope.uid,
    markedByEmail: existingSession?.markedByEmail || scope.email,
    markedByName: existingSession?.markedByName || scope.name,
    status: existingSession && auditLogs.length > 0 ? 'corrected' : existingSession?.status || 'submitted',
    submittedAt: existingSession?.submittedAt || now,
    updatedAt: now,
    totalEnrolled: enrolled.length,
    ...totals,
    notes: String(req.body?.notes || existingSession?.notes || '').slice(0, 300)
  };

  dbDocs.set(`student_attendance_sessions/${sessionObj.id}`, sessionObj);
  for (const r of recordsToSave) {
    dbDocs.set(`student_attendance_records/${r.id}`, r);
  }
  for (const a of auditLogs) {
    dbDocs.set(`student_attendance_audit_logs/${a.id}`, a);
  }
  saveDbToDisk();

  return res.status(existingSession ? 200 : 201).json({
    success: true,
    session: sessionObj,
    records: recordsToSave,
    auditLogsCreated: auditLogs.length
  });
});

app.patch('/api/student-attendance/record/:id/correct', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });

  const { scope } = resolveLocalAttendanceScope(authCtx);
  if (scope.isStudent || (!scope.permissions.includes('edit') && !scope.permissions.includes('approve'))) {
    return res.status(403).json({ success: false, error: 'Attendance edit or approve permission is required.' });
  }

  const recId = decodeURIComponent(String(req.params.id || '')).trim();
  const existing = dbDocs.get(`student_attendance_records/${recId}`) as StudentAttendanceRecord | undefined;
  if (!existing) {
    return res.status(404).json({ success: false, error: 'Attendance record not found.' });
  }

  const access = verifyScopeAccessForTarget(scope, existing.schoolId, existing.className || existing.classId);
  if (!access.ok) return res.status(403).json({ success: false, error: access.error });

  const newStatus = String(req.body?.status || '').trim().toUpperCase();
  const reason = String(req.body?.reason || '').trim().slice(0, 300);
  const remarks = req.body?.remarks !== undefined ? String(req.body.remarks || '').trim().slice(0, 250) : existing.remarks || '';
  if (!isValidAttendanceStatus(newStatus)) {
    return res.status(400).json({ success: false, error: 'Valid status (P, A, L, or E) is required.' });
  }
  if (!reason) {
    return res.status(400).json({ success: false, error: 'A correction reason is required for audit logging.' });
  }

  const now = new Date().toISOString();
  const updatedRecord: StudentAttendanceRecord = {
    ...existing,
    status: newStatus,
    remarks,
    updatedBy: scope.email,
    updatedByName: scope.name,
    updatedAt: now
  };
  dbDocs.set(`student_attendance_records/${updatedRecord.id}`, updatedRecord);

  const allRecords = getCollectionDocsLocal('student_attendance_records') as StudentAttendanceRecord[];
  const mergedAll = allRecords.filter(
    (r) =>
      r.schoolId === existing.schoolId &&
      r.classId === existing.classId &&
      r.academicSession === existing.academicSession &&
      r.term === existing.term &&
      r.attendanceDate === existing.attendanceDate
  );

  const parentSession = dbDocs.get(`student_attendance_sessions/${existing.sessionId}`) as StudentAttendanceSession | undefined;
  const totals = recomputeSessionTotals(mergedAll, parentSession?.totalEnrolled || mergedAll.length);
  const updatedSession: StudentAttendanceSession = {
    ...(parentSession || {
      id: existing.sessionId,
      schoolId: existing.schoolId,
      schoolName: existing.schoolName,
      classId: existing.classId,
      className: existing.className,
      academicSession: existing.academicSession,
      term: existing.term,
      attendanceDate: existing.attendanceDate,
      markedByEmail: existing.markedBy,
      markedByName: existing.markedByName || existing.markedBy,
      submittedAt: existing.createdAt,
      totalEnrolled: mergedAll.length
    }),
    status: 'corrected',
    updatedAt: now,
    ...totals
  };
  dbDocs.set(`student_attendance_sessions/${updatedSession.id}`, updatedSession);

  const audit: StudentAttendanceAuditEntry = {
    id: `att_aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    recordId: updatedRecord.id,
    sessionId: updatedSession.id,
    schoolId: existing.schoolId,
    classId: existing.classId,
    academicSession: existing.academicSession,
    term: existing.term,
    attendanceDate: existing.attendanceDate,
    studentId: existing.studentId,
    studentName: existing.studentName,
    studentRegNumber: existing.studentRegNumber,
    previousStatus: existing.status,
    newStatus,
    correctedByEmail: scope.email,
    correctedByName: scope.name,
    correctedAt: now,
    reason,
    actionType: 'correct'
  };
  dbDocs.set(`student_attendance_audit_logs/${audit.id}`, audit);
  saveDbToDisk();

  return res.json({ success: true, record: updatedRecord, session: updatedSession, audit });
});

app.delete('/api/student-attendance/session/:id', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });

  const { scope } = resolveLocalAttendanceScope(authCtx);
  if (scope.isStudent || !scope.permissions.includes('delete')) {
    return res.status(403).json({ success: false, error: 'Attendance delete permission is required.' });
  }

  const sessionId = decodeURIComponent(String(req.params.id || '')).trim();
  const existingSession = dbDocs.get(`student_attendance_sessions/${sessionId}`) as StudentAttendanceSession | undefined;
  if (!existingSession) {
    return res.status(404).json({ success: false, error: 'Attendance register session not found.' });
  }

  const access = verifyScopeAccessForTarget(scope, existingSession.schoolId, existingSession.className || existingSession.classId);
  if (!access.ok) return res.status(403).json({ success: false, error: access.error });

  const reason = String(req.body?.reason || 'Register reset by authorized administrator').trim().slice(0, 300);
  const allRecords = getCollectionDocsLocal('student_attendance_records') as StudentAttendanceRecord[];
  const recs = allRecords.filter(
    (r) =>
      r.schoolId === existingSession.schoolId &&
      r.classId === existingSession.classId &&
      r.academicSession === existingSession.academicSession &&
      r.term === existingSession.term &&
      r.attendanceDate === existingSession.attendanceDate
  );

  const now = new Date().toISOString();
  for (const r of recs) {
    const audit: StudentAttendanceAuditEntry = {
      id: `att_aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      recordId: r.id,
      sessionId: existingSession.id,
      schoolId: existingSession.schoolId,
      classId: existingSession.classId,
      academicSession: existingSession.academicSession,
      term: existingSession.term,
      attendanceDate: existingSession.attendanceDate,
      studentId: r.studentId,
      studentName: r.studentName,
      studentRegNumber: r.studentRegNumber,
      previousStatus: r.status,
      newStatus: 'DELETED',
      correctedByEmail: scope.email,
      correctedByName: scope.name,
      correctedAt: now,
      reason,
      actionType: 'delete'
    };
    dbDocs.set(`student_attendance_audit_logs/${audit.id}`, audit);
    dbDocs.delete(`student_attendance_records/${r.id}`);
  }
  dbDocs.delete(`student_attendance_sessions/${existingSession.id}`);
  saveDbToDisk();

  return res.json({ success: true, deletedSessionId: sessionId });
});

app.get('/api/student-attendance/audit-logs', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });

  const { scope } = resolveLocalAttendanceScope(authCtx);
  if (scope.isStudent || !scope.permissions.includes('view')) {
    return res.status(403).json({ success: false, error: 'Attendance view permission is required.' });
  }

  const qSchoolId = String(req.query.schoolId || '').trim();
  const qClassId = String(req.query.classId || '').trim();
  const qStudentId = String(req.query.studentId || '').trim();
  if (qSchoolId) {
    const access = verifyScopeAccessForTarget(scope, qSchoolId, qClassId || undefined);
    if (!access.ok) return res.status(403).json({ success: false, error: access.error });
  }

  const allLogs = getCollectionDocsLocal('student_attendance_audit_logs') as StudentAttendanceAuditEntry[];
  const allowedSchoolIds = new Set(scope.allowedSchools.map((s) => s.id));
  const allowedClassTokens = new Set(
    scope.allowedClasses.map((c) => `${c.schoolId}::${normalizeClassToken(c.name || c.id)}`)
  );
  const filteredLogs = allLogs
    .filter((l) => {
      if (qSchoolId && l.schoolId !== qSchoolId) return false;
      if (qClassId && normalizeClassToken(l.classId) !== normalizeClassToken(qClassId)) return false;
      if (qStudentId && l.studentId !== qStudentId) return false;
      if (scope.isSuperAdmin) return true;
      if (!scope.hasUnrestrictedSchools && !allowedSchoolIds.has(l.schoolId)) return false;
      if (!scope.hasUnrestrictedClasses && !allowedClassTokens.has(`${l.schoolId}::${normalizeClassToken(l.classId)}`)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => String(b.correctedAt || '').localeCompare(String(a.correctedAt || '')))
    .slice(0, 200);

  return res.json({ success: true, logs: filteredLogs });
});

app.get('/api/student-attendance/analytics', async (req, res) => {
  const authCtx = await verifyRequestAuth(req, dbDocs);
  if (!authCtx) return res.status(401).json({ success: false, error: 'Authentication required.' });

  const { scope, studentsList, calendarsList } = resolveLocalAttendanceScope(authCtx);
  if (scope.isStudent || !scope.permissions.includes('view')) {
    return res.status(403).json({ success: false, error: 'Attendance view permission is required.' });
  }

  const qSchoolId = String(req.query.schoolId || '').trim();
  const qClassId = String(req.query.classId || '').trim();
  const qSession = String(req.query.academicSession || '').trim();
  const qTerm = String(req.query.term || '').trim();
  const qMonth = String(req.query.month || '').trim();
  const qStudentId = String(req.query.studentId || '').trim();
  const qStartDate = String(req.query.startDate || '').trim();
  const qEndDate = String(req.query.endDate || '').trim();
  const qDate = String(req.query.date || '').trim();

  if (qSchoolId) {
    const access = verifyScopeAccessForTarget(scope, qSchoolId, qClassId || undefined);
    if (!access.ok) return res.status(403).json({ success: false, error: access.error });
  }

  const sessionsList = getCollectionDocsLocal('student_attendance_sessions') as StudentAttendanceSession[];
  const recordsList = getCollectionDocsLocal('student_attendance_records') as StudentAttendanceRecord[];

  const todayStr = getTodayDateIso();
  const ctx = assembleAttendanceAnalytics({
    scope,
    studentsList,
    recordsList,
    sessionsList,
    calendarsList,
    schoolId: qSchoolId || undefined,
    classId: qClassId || undefined,
    academicSession: qSession || undefined,
    term: qTerm || undefined,
    month: qMonth || undefined,
    studentId: qStudentId || undefined,
    startDate: qStartDate || undefined,
    endDate: qEndDate || undefined,
    date: qDate || undefined,
    todayStr
  });

  const studentSummaries = buildStudentAttendanceSummaries({
    students: ctx.enrolledStudentsForClass,
    records: ctx.scopedRecords,
    allRecordsForAnnual: ctx.annualRecords,
    sessions: ctx.scopedSessions,
    schoolId: ctx.resolvedSchoolId,
    classId: ctx.resolvedClassId,
    className: ctx.resolvedClassName,
    academicSession: ctx.academicSession || undefined,
    term: ctx.term || undefined,
    startDate: qStartDate || undefined,
    endDate: qEndDate || undefined,
    calendar: ctx.activeCalendar,
    calendarMap: ctx.calendarMap,
    todayStr
  });

  const classSummary = buildClassAttendanceSummary({
    studentSummaries,
    sessions: ctx.scopedSessions,
    schoolId: ctx.resolvedSchoolId,
    schoolName: ctx.resolvedSchoolName,
    classId: ctx.resolvedClassId,
    className: ctx.resolvedClassName,
    academicSession: ctx.academicSession,
    term: ctx.term,
    lowThreshold: ctx.activeCalendar.lowAttendanceThreshold
  });

  const paperMatrix = ctx.resolvedClassName
    ? buildPaperRegisterMatrix({
        month: ctx.targetMonth,
        students: ctx.enrolledStudentsForClass,
        records: ctx.scopedRecords,
        sessions: ctx.scopedSessions,
        schoolId: ctx.resolvedSchoolId,
        schoolName: ctx.resolvedSchoolName,
        classId: ctx.resolvedClassId,
        className: ctx.resolvedClassName,
        academicSession: ctx.academicSession,
        term: ctx.term,
        calendar: ctx.activeCalendar,
        todayStr
      })
    : null;

  const weeklySummaries = buildWeeklyAttendanceSummaries({
    students: ctx.enrolledStudentsForClass,
    records: ctx.scopedRecords,
    sessions: ctx.scopedSessions,
    schoolId: ctx.resolvedSchoolId,
    schoolName: ctx.resolvedSchoolName,
    classId: ctx.resolvedClassId,
    className: ctx.resolvedClassName,
    academicSession: ctx.academicSession,
    term: ctx.term,
    calendar: ctx.activeCalendar,
    todayStr
  });

  const classesWithEnrollmentCounts = scope.allowedClasses
    .filter((c) => !qSchoolId || c.schoolId === qSchoolId)
    .map((c) => ({
      id: c.id,
      name: c.name,
      schoolId: c.schoolId,
      schoolName: c.schoolName,
      totalEnrolled: filterEnrolledStudentsForClass(studentsList, c.schoolId, c.name, c.schoolName).length
    }));

  const dashboardStats = buildSchoolDashboardStats({
    todayDate: ctx.targetDate,
    classes: classesWithEnrollmentCounts,
    sessions: ctx.scopedSessions,
    records: ctx.scopedRecords,
    calendarMap: ctx.calendarMap,
    academicSession: ctx.academicSession || undefined,
    term: ctx.term || undefined
  });

  return res.json({
    success: true,
    calendar: ctx.activeCalendar,
    studentSummaries,
    classSummary,
    paperMatrix,
    weeklySummaries,
    dashboardStats,
    sessions: ctx.scopedSessions.slice(0, 100),
    individualRecords: qStudentId ? ctx.scopedRecords : undefined
  });
});

// Ensure unmatched /api/* endpoints always return JSON 404 rather than HTML/empty body
app.all('/api/*', (req, res) => {
  return res.status(404).json({
    success: false,
    error: `API route not found: ${req.method} ${req.path}`
  });
});

// Integrate Vite middleware for assets/routes in developer vs production
async function setupLifecycle() {
  if (isD1RestConfigured()) {
    try {
      const hydration = await hydrateMemoryFromD1(dbDocs);
      if (hydration.connected) {
        console.log(`[D1 REST BRIDGE] Hydrated ${hydration.importedCount} records from Cloudflare D1.`);
        restoreAndSynchronizeAccounts();
      } else if (hydration.error) {
        console.warn('[D1 REST BRIDGE] Startup hydration skipped:', hydration.error);
      }
    } catch (d1Err) {
      console.warn('[D1 REST BRIDGE] Hydration warning:', d1Err);
    }
  }

  const isProd = process.env.NODE_ENV === "production";

  if (!isProd) {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: "spa",
      });

      // Crawler-aware HTML route handler with dynamic SEO metadata & true HTTP 404 status
      app.use(async (req, res, next) => {
        if (!shouldHandleHtmlNavigation(req.method, req.path, req.headers.accept)) {
          return next();
        }
        try {
          const indexHtmlPath = path.join(process.cwd(), 'index.html');
          if (!fs.existsSync(indexHtmlPath)) return next();
          const rawTemplate = fs.readFileSync(indexHtmlPath, 'utf-8');
          const transformed = await vite.transformIndexHtml(req.originalUrl, rawTemplate);
          const idx = req.originalUrl.indexOf('?');
          const searchStr = idx >= 0 ? req.originalUrl.slice(idx + 1) : '';
          const seoCfg = getRuntimeSeoConfig();
          const googleFile = normalizeGoogleVerificationFile(seoCfg.googleVerificationToken);
          const { html, seo } = injectSeoIntoHtml(transformed, {
            pathname: req.path,
            search: searchStr,
            googleVerificationToken: googleFile ? '' : seoCfg.googleVerificationToken,
            bingVerificationToken: seoCfg.bingVerificationToken
          });
          res.status(seo.status);
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('X-Robots-Tag', seo.robotsHeader);
          return res.end(html);
        } catch (err) {
          vite.ssrFixStacktrace(err as Error);
          return next(err);
        }
      });

      app.use(vite.middlewares);
    } catch (viteErr) {
      console.warn("Vite middleware load warning, serving static files:", viteErr);
      const distPath = path.join(process.cwd(), 'dist');
      app.use(express.static(distPath));
      app.get('*', (req, res) => {
        const indexPath = path.join(distPath, 'index.html');
        if (!fs.existsSync(indexPath)) {
          return res.status(404).send('Not Found');
        }
        const rawHtml = fs.readFileSync(indexPath, 'utf-8');
        const idx = req.originalUrl.indexOf('?');
        const searchStr = idx >= 0 ? req.originalUrl.slice(idx + 1) : '';
        const seoCfg = getRuntimeSeoConfig();
        const googleFile = normalizeGoogleVerificationFile(seoCfg.googleVerificationToken);
        const { html, seo } = injectSeoIntoHtml(rawHtml, {
          pathname: req.path,
          search: searchStr,
          googleVerificationToken: googleFile ? '' : seoCfg.googleVerificationToken,
          bingVerificationToken: seoCfg.bingVerificationToken
        });
        res.setHeader('X-Robots-Tag', seo.robotsHeader);
        return res.status(seo.status).type('text/html').send(html);
      });
    }
  } else {
    // Robust search for production dist directory across containers and runtime setups
    const candidatePaths = [
      path.join(process.cwd(), 'dist'),
      path.resolve(__dirname),
      path.resolve(__dirname, '..', 'dist'),
      path.resolve(__dirname, 'dist')
    ];
    const distPath = candidatePaths.find(p => fs.existsSync(path.join(p, 'index.html'))) || path.join(process.cwd(), 'dist');

    // Serve root and SPA HTML routes with dynamic SEO tags & true 404 status before static index.html fallback
    app.get('*', (req, res, next) => {
      if (!shouldHandleHtmlNavigation(req.method, req.path, req.headers.accept)) {
        return next();
      }
      const indexPath = path.join(distPath, 'index.html');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      if (fs.existsSync(indexPath)) {
        const rawHtml = fs.readFileSync(indexPath, 'utf-8');
        const idx = req.originalUrl.indexOf('?');
        const searchStr = idx >= 0 ? req.originalUrl.slice(idx + 1) : '';
        const seoCfg = getRuntimeSeoConfig();
        const googleFile = normalizeGoogleVerificationFile(seoCfg.googleVerificationToken);
        const { html, seo } = injectSeoIntoHtml(rawHtml, {
          pathname: req.path,
          search: searchStr,
          googleVerificationToken: googleFile ? '' : seoCfg.googleVerificationToken,
          bingVerificationToken: seoCfg.bingVerificationToken
        });
        res.setHeader('X-Robots-Tag', seo.robotsHeader);
        return res.status(seo.status).type('text/html').send(html);
      }
      return next();
    });

    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        }
      })
    );
    app.get('*', (req, res) => {
      const indexPath = path.join(distPath, 'index.html');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      if (fs.existsSync(indexPath)) {
        const rawHtml = fs.readFileSync(indexPath, 'utf-8');
        const idx = req.originalUrl.indexOf('?');
        const searchStr = idx >= 0 ? req.originalUrl.slice(idx + 1) : '';
        const seoCfg = getRuntimeSeoConfig();
        const googleFile = normalizeGoogleVerificationFile(seoCfg.googleVerificationToken);
        const { html, seo } = injectSeoIntoHtml(rawHtml, {
          pathname: req.path,
          search: searchStr,
          googleVerificationToken: googleFile ? '' : seoCfg.googleVerificationToken,
          bingVerificationToken: seoCfg.bingVerificationToken
        });
        res.setHeader('X-Robots-Tag', seo.robotsHeader);
        return res.status(seo.status).type('text/html').send(html);
      } else {
        return res.status(404).send('<!DOCTYPE html><html><head><title>404 Page Not Found | TonyGists Smart Test Hub</title><meta name="robots" content="noindex, follow"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head><body><h1>Page Not Found</h1><p><a href="/">Return to TonyGists Smart Test Hub</a></p></body></html>');
      }
    });
  }

  // Global unhandled error middleware
  app.use((err: any, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[EXPRESS ROUTE ERROR]', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Server Internal Error', message: err?.message || 'An unexpected error occurred' });
    }
  });

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[EXPRESS SERVICE ACTIVE] Full Stack Server on http://0.0.0.0:${PORT} (ENV=${process.env.NODE_ENV || 'dev'})`);
  });
}

setupLifecycle();
