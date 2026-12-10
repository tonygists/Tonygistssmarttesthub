import nodemailer from 'nodemailer';
import { readR2ObjectAsText, saveR2TextObject, isR2Configured } from './r2-service';

export interface LoginAlertParams {
  email: string;
  name?: string;
  role?: string;
  loginTime?: string;
  deviceInfo?: string;
  ip?: string;
  userAgent?: string;
  loginSessionId?: string;
  regNumber?: string;
  department?: string;
  browser?: string;
  os?: string;
  deviceType?: string;
}

export interface LoginAlertResult {
  success: boolean;
  messageId?: string;
  duplicatePrevented?: boolean;
  templateSource: 'cloudflare-r2' | 'seeded-to-r2' | 'fallback-builtin';
  message: string;
  error?: string;
}

// In-memory deduplication cache with sliding window (60 seconds per user/session)
interface DeduplicationRecord {
  timestamp: number;
  loginSessionId?: string;
}

const recentLoginAlerts = new Map<string, DeduplicationRecord>();
const DEDUPLICATION_WINDOW_MS = 60 * 1000; // 60 seconds

// Cleanup stale deduplication records every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [key, record] of recentLoginAlerts.entries()) {
    if (now - record.timestamp > DEDUPLICATION_WINDOW_MS * 5) {
      recentLoginAlerts.delete(key);
    }
  }
}, 5 * 60 * 1000);

// In-memory cache for the R2 email template (TTL: 10 minutes)
let cachedTemplate: { html: string; fetchedAt: number } | null = null;
const TEMPLATE_CACHE_TTL_MS = 10 * 60 * 1000;
const R2_TEMPLATE_OBJECT_KEY = 'templates/email/login-alert.html';

export const DEFAULT_LOGIN_ALERT_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Security Notification</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
  <div style="max-width: 600px; margin: 30px auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
    
    <!-- Header -->
    <div style="background-color: #0f172a; padding: 24px; text-align: center; color: #ffffff;">
      <h1 style="margin: 0; font-size: 22px; font-weight: 700;">Tony Gists SmartTest Hub</h1>
      <p style="margin: 4px 0 0 0; font-size: 13px; color: #94a3b8;">Nigeria's Secure CBT Stage • Security Control Tower</p>
    </div>

    <!-- Body -->
    <div style="padding: 24px; line-height: 1.6;">
      <div style="display: inline-flex; align-items: center; background-color: #f1f5f9; padding: 6px 12px; border-radius: 6px; font-size: 12px; font-weight: 600; margin-bottom: 20px; color: #475569;">
        🎓 STUDENT PORTAL CHECKPOINT
      </div>
      <p style="font-size: 15px; margin: 0 0 16px 0;">Hello <strong>{{USER_NAME}}</strong>,</p>
      <p style="font-size: 14px; margin: 0 0 24px 0; color: #475569;">
        This is an official security confirmation that your <strong>Tony Gists SmartTest Hub</strong> account ({{USER_EMAIL}}) was successfully accessed.
      </p>

      <!-- Authentication Details Card -->
      <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 20px;">
        <h2 style="margin: 0 0 16px 0; font-size: 16px; font-weight: 700; color: #0f172a;">AUTHENTICATION SESSION DETAILS</h2>
        <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
          <tr><td style="padding: 6px 0; color: #64748b;">Account Identity:</td><td style="padding: 6px 0; font-weight: 600;">{{USER_NAME}}</td></tr>
          <tr><td style="padding: 6px 0; color: #64748b;">Account Role:</td><td style="padding: 6px 0; font-weight: 600; color: #3b82f6;">{{ROLE}}</td></tr>
          <tr><td style="padding: 6px 0; color: #64748b;">System ID / Reg #:</td><td style="padding: 6px 0; font-weight: 600;">{{REG_NUMBER}}</td></tr>
          <tr><td style="padding: 6px 0; color: #64748b;">Department / Unit:</td><td style="padding: 6px 0; font-weight: 600;">{{DEPARTMENT}}</td></tr>
          <tr><td style="padding: 6px 0; color: #64748b;">Session Time:</td><td style="padding: 6px 0; font-weight: 600;">{{LOGIN_TIME}}</td></tr>
          <tr><td style="padding: 6px 0; color: #64748b;">Access Client:</td><td style="padding: 6px 0; font-weight: 600;">{{DEVICE_INFO}}</td></tr>
          <tr><td style="padding: 6px 0; color: #64748b;">Status:</td><td style="padding: 6px 0; font-weight: 600; color: #10b981;">✓ AUTHORIZED & VERIFIED</td></tr>
        </table>
      </div>
      
      <p style="font-size: 12px; color: #64748b; margin-top: 24px; text-align: center;">
        Verified and authenticated by Super Administrator Tony Gists (<a href="mailto:tonygists@gmail.com?subject=Smart%20Test%20Hub%20-%20Suspicious%20Login%20Report" style="color: #3b82f6;">tonygists@gmail.com</a>).
      </p>
    </div>
  </div>
</body>
</html>`;

/**
 * Parses user-agent string into human-readable device and browser representation
 */
export function parseUserAgentString(ua: string | undefined): string {
  if (!ua || typeof ua !== 'string') return 'Standard Web Browser';
  const cleanUa = ua.trim();
  if (!cleanUa) return 'Standard Web Browser';

  let browser = 'Browser';
  if (/Edg\//i.test(cleanUa)) browser = 'Microsoft Edge';
  else if (/Chrome\//i.test(cleanUa) && !/Edg\//i.test(cleanUa)) browser = 'Google Chrome';
  else if (/Safari\//i.test(cleanUa) && !/Chrome\//i.test(cleanUa)) browser = 'Apple Safari';
  else if (/Firefox\//i.test(cleanUa)) browser = 'Mozilla Firefox';
  else if (/OPR\//i.test(cleanUa) || /Opera/i.test(cleanUa)) browser = 'Opera';

  let os = 'Unknown OS';
  if (/Windows NT 10.0/i.test(cleanUa)) os = 'Windows 10/11';
  else if (/Windows NT/i.test(cleanUa)) os = 'Windows';
  else if (/Macintosh|Mac OS X/i.test(cleanUa)) os = 'macOS';
  else if (/iPhone/i.test(cleanUa)) os = 'iPhone (iOS)';
  else if (/iPad/i.test(cleanUa)) os = 'iPad (iPadOS)';
  else if (/Android/i.test(cleanUa)) os = 'Android Device';
  else if (/Linux/i.test(cleanUa)) os = 'Linux';

  const isMobile = /Mobile|Android|iPhone|iPad/i.test(cleanUa);
  return `${browser} on ${os} (${isMobile ? 'Mobile' : 'Desktop'})`;
}

/**
 * Retrieves the email template from Cloudflare R2, auto-seeding it if missing
 */
export async function getLoginAlertTemplateFromR2(): Promise<{
  html: string;
  source: 'cloudflare-r2' | 'seeded-to-r2' | 'fallback-builtin';
}> {
  const now = Date.now();
  if (cachedTemplate && now - cachedTemplate.fetchedAt < TEMPLATE_CACHE_TTL_MS) {
    return { html: cachedTemplate.html, source: 'cloudflare-r2' };
  }

  try {
    const existingR2Template = await readR2ObjectAsText(R2_TEMPLATE_OBJECT_KEY);
    if (existingR2Template && existingR2Template.trim().length > 100) {
      cachedTemplate = { html: existingR2Template, fetchedAt: now };
      return { html: existingR2Template, source: 'cloudflare-r2' };
    }

    // Seed default template into Cloudflare R2 if not yet present
    if (isR2Configured()) {
      const seeded = await saveR2TextObject(R2_TEMPLATE_OBJECT_KEY, DEFAULT_LOGIN_ALERT_HTML, 'text/html');
      if (seeded) {
        console.log(`[R2 EMAIL TEMPLATES] Successfully seeded ${R2_TEMPLATE_OBJECT_KEY} into Cloudflare R2 bucket.`);
        cachedTemplate = { html: DEFAULT_LOGIN_ALERT_HTML, fetchedAt: now };
        return { html: DEFAULT_LOGIN_ALERT_HTML, source: 'seeded-to-r2' };
      }
    }
  } catch (err: any) {
    console.warn('[R2 EMAIL TEMPLATES] Could not load or seed template from R2, using fallback:', err.message);
  }

  return { html: DEFAULT_LOGIN_ALERT_HTML, source: 'fallback-builtin' };
}

/**
 * Configures the real SMTP transporter using server-side configuration
 */
export function createSmtpTransporter() {
  const host = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = parseInt(process.env.SMTP_PORT || '587', 10) || 587;
  const user = (process.env.SMTP_USER || process.env.SMTP_EMAIL || process.env.GMAIL_USER || '').trim();
  const rawPass = process.env.SMTP_PASSWORD || process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || '';
  const isGmail = host.toLowerCase().includes('gmail') || user.toLowerCase().includes('gmail.com');
  const pass = isGmail ? rawPass.replace(/\s+/g, '') : rawPass.trim();

  if (!user || !user.includes('@') || !pass) {
    return {
      transporter: null,
      error: !user || !user.includes('@')
        ? 'SENDER NOT CONFIGURED: Sender Gmail address (SMTP_USER) is missing.'
        : 'SENDER NOT CONFIGURED: SMTP_PASS (Google App Password) is missing.'
    };
  }

  // Port 465 uses direct SSL/TLS; port 587 uses STARTTLS
  const secure = port === 465;

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    requireTLS: !secure,
    auth: {
      user,
      pass
    }
  });

  return { transporter, error: null };
}

/**
 * Handles the complete secure login-alert email process:
 * 1. Checks deduplication (prevents duplicates from re-renders/listeners)
 * 2. Retrieves template from Cloudflare R2
 * 3. Builds email content with required fields
 * 4. Sends real email via SMTP
 */
export async function sendLoginAlertEmail(params: LoginAlertParams): Promise<LoginAlertResult> {
  const normalizedEmail = (params.email || '').trim().toLowerCase();
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    return {
      success: false,
      templateSource: 'fallback-builtin',
      message: 'Invalid recipient email address'
    };
  }

  const dedupKey = params.loginSessionId ? `sess:${params.loginSessionId}` : `email:${normalizedEmail}`;
  const existingDedup = recentLoginAlerts.get(dedupKey) || recentLoginAlerts.get(`email:${normalizedEmail}`);
  if (existingDedup && Date.now() - existingDedup.timestamp < DEDUPLICATION_WINDOW_MS) {
    return {
      success: true,
      duplicatePrevented: true,
      templateSource: 'fallback-builtin',
      message: 'Login notification already dispatched for this active sign-in session.'
    };
  }

  // 2. Retrieve template from Cloudflare R2
  const { html: rawTemplate, source: templateSource } = await getLoginAlertTemplateFromR2();

  // 3. Format placeholders
  const userName = (params.name || 'User').trim();
  const loginTimeDisplay = params.loginTime
    ? new Date(params.loginTime).toUTCString()
    : new Date().toUTCString();
  const parsedDevice = (params.browser && params.os) ? `${params.browser} on ${params.os}` : (params.deviceInfo || parseUserAgentString(params.userAgent));
  const ipDisplay = params.ip || 'Remote IP Protected';
  const roleDisplay = (params.role || 'Student / Candidate').toUpperCase();
  const supportEmail = 'tonygists@gmail.com';

  const suspiciousLoginMailto = 'mailto:tonygists@gmail.com?subject=Smart%20Test%20Hub%20-%20Suspicious%20Login%20Report';

  const htmlContent = rawTemplate
    .replace(/href=(["'])mailto:(?:\{\{SUPPORT_EMAIL\}\}|tonygists@gmail\.com)\1/gi, `href=$1${suspiciousLoginMailto}$1`)
    .replace(/>\{\{SUPPORT_EMAIL\}\}</g, '>tonygists@gmail.com<')
    .replace(/\{\{SUPPORT_EMAIL\}\}/g, `<a href="${suspiciousLoginMailto}">tonygists@gmail.com</a>`)
    .replace(/\{\{USER_NAME\}\}/g, userName)
    .replace(/\{\{USER_EMAIL\}\}/g, normalizedEmail)
    .replace(/\{\{LOGIN_TIME\}\}/g, loginTimeDisplay)
    .replace(/\{\{DEVICE_INFO\}\}/g, parsedDevice)
    .replace(/\{\{IP_ADDRESS\}\}/g, ipDisplay)
    .replace(/\{\{REG_NUMBER\}\}/g, params.regNumber || 'N/A')
    .replace(/\{\{DEPARTMENT\}\}/g, params.department || 'N/A')
    .replace(/\{\{ROLE\}\}/g, roleDisplay)
    .split(/(<a\b[^>]*>[\s\S]*?<\/a>|<[^>]+>)/gi)
    .map((segment, idx) =>
      idx % 2 === 1
        ? segment
        : segment.replace(/tonygists@gmail\.com/gi, `<a href="${suspiciousLoginMailto}">tonygists@gmail.com</a>`)
    )
    .join('');

  const textContent = `Sign-In Notification - Tony Gists SmartTest Hub (Tony Gists SmartTest Hub)\n\n` +
    `Hello ${userName},\n\n` +
    `Your account (${normalizedEmail}) was signed in.\n\n` +
    `Login Event Details:\n` +
    `- Account: ${normalizedEmail}\n` +
    `- Role: ${roleDisplay}\n` +
    `- Date & Time: ${loginTimeDisplay}\n` +
    `- Device / Browser: ${parsedDevice}\n` +
    `- Network / IP: ${ipDisplay}\n\n` +
    `If this wasn't you, contact support immediately at ${supportEmail}.`;

  // 4. Configure SMTP Transporter & From Address
  const { transporter, error: transporterError } = createSmtpTransporter();
  if (!transporter) {
    console.error('[LOGIN ALERT SMTP] Cannot send email:', transporterError);
    return {
      success: false,
      templateSource,
      message: transporterError || 'SENDER NOT CONFIGURED: SMTP credentials missing.',
      error: transporterError || 'SMTP credentials missing'
    };
  }

  const host = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const smtpUser = (process.env.SMTP_USER || process.env.SMTP_EMAIL || '').trim();
  const rawFrom = (process.env.SMTP_FROM || '').trim();
  const safeFrom = rawFrom.toLowerCase().includes('system-gatekeeper@tonygists.com') ? '' : rawFrom;
  let finalFrom = safeFrom || `Tony Gists SmartTest Hub <${smtpUser}>`;

  // Google/Gmail SMTP requires sender to match authenticated user
  if (smtpUser && (smtpUser.toLowerCase().includes('gmail') || host.toLowerCase().includes('gmail'))) {
    finalFrom = `Tony Gists SmartTest Hub <${smtpUser}>`;
  }

  // 5. Send Real Email
  try {
    console.log(`[LOGIN ALERT SMTP] Sending "New Login Alert" to ${normalizedEmail} via ${host}...`);
    const info = await transporter.sendMail({
      from: finalFrom,
      to: normalizedEmail,
      subject: 'Sign-In Confirmation | Tony Gists SmartTest Hub',
      html: htmlContent,
      text: textContent
    });

    recentLoginAlerts.set(`email:${normalizedEmail}`, { timestamp: Date.now(), loginSessionId: params.loginSessionId });
    if (params.loginSessionId) {
      recentLoginAlerts.set(`sess:${params.loginSessionId}`, { timestamp: Date.now(), loginSessionId: params.loginSessionId });
    }

    console.log(`[LOGIN ALERT SMTP SUCCESS] Email delivered to ${normalizedEmail}. MessageId: ${info.messageId}`);
    return {
      success: true,
      messageId: info.messageId,
      templateSource,
      message: `Login alert successfully delivered to ${normalizedEmail}`
    };
  } catch (smtpErr: any) {
    // Log technical error securely without revealing credentials
    console.error('[LOGIN ALERT SMTP ERROR]', {
      recipient: normalizedEmail,
      host,
      code: smtpErr.code,
      responseCode: smtpErr.responseCode,
      command: smtpErr.command,
      message: smtpErr.message
    });

    return {
      success: false,
      templateSource,
      message: `Failed to deliver login alert via SMTP: ${smtpErr.message}`,
      error: smtpErr.message || String(smtpErr)
    };
  }
}
