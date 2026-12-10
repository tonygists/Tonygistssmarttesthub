import { Resend } from 'resend';
import nodemailer from 'nodemailer';

export interface EmailDispatchOptions {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  from?: string;
  replyTo?: string;
  attachments?: Array<{
    filename: string;
    content: Buffer | string;
    contentType?: string;
  }>;
}

export interface EmailDispatchResult {
  success: boolean;
  messageId?: string;
  provider: 'resend' | 'smtp' | 'mock';
  error?: string;
  isMock?: boolean;
}

export interface LoginAlertParams {
  name?: string;
  email: string;
  role?: string;
  regNumber?: string;
  department?: string;
  loginTime?: string;
  ipAddress?: string;
  userAgent?: string;
  browser?: string;
  os?: string;
  deviceType?: string;
  timezone?: string;
  appUrl?: string;
}

// In-memory debounce cache to prevent rapid duplicate login alert emails (e.g. from fast UI re-renders or page refreshes)
const loginAlertDebounceMap = new Map<string, number>();
const DEBOUNCE_WINDOW_MS = 20000; // 20 seconds debounce per user email

/**
 * Checks if a login alert was sent recently to prevent duplicate spam
 */
export function isLoginAlertDebounced(email: string): boolean {
  const normalized = (email || '').toLowerCase().trim();
  if (!normalized) return false;
  const lastSent = loginAlertDebounceMap.get(normalized);
  if (lastSent && Date.now() - lastSent < DEBOUNCE_WINDOW_MS) {
    return true;
  }
  return false;
}

/**
 * Marks that a login alert was sent for this email
 */
export function markLoginAlertSent(email: string): void {
  const normalized = (email || '').toLowerCase().trim();
  if (normalized) {
    loginAlertDebounceMap.set(normalized, Date.now());
  }
}

/**
 * Check if Resend API is configured with a valid API key
 */
export function isResendConfigured(): boolean {
  const key = process.env.RESEND_API_KEY;
  return Boolean(key && key.trim().length > 0 && !key.includes('placeholder'));
}

/**
 * Get the configured sender email address for Resend
 */
export function getResendFromAddress(): string {
  if (process.env.RESEND_FROM && process.env.RESEND_FROM.trim()) {
    return process.env.RESEND_FROM.trim();
  }
  if (process.env.EMAIL_FROM && process.env.EMAIL_FROM.trim()) {
    return process.env.EMAIL_FROM.trim();
  }
  // Default Resend onboarding sender for testing/unverified domains
  return 'Tony Gists SmartTest Hub <onboarding@resend.dev>';
}

/**
 * Get detailed Resend configuration telemetry for admin diagnostics (safely masked)
 */
export function getResendStatus(): {
  configured: boolean;
  hasKey: boolean;
  keyMasked: string;
  fromAddress: string;
  provider: string;
} {
  const key = process.env.RESEND_API_KEY || '';
  const configured = isResendConfigured();
  const keyMasked = key
    ? `${key.substring(0, 5)}...${key.substring(Math.max(0, key.length - 4))}`
    : 'Not Configured';

  return {
    configured,
    hasKey: Boolean(key),
    keyMasked,
    fromAddress: getResendFromAddress(),
    provider: configured ? 'resend' : (process.env.SMTP_PASS ? 'smtp' : 'mock')
  };
}

/**
 * Lazy-loaded SMTP transporter fallback if Resend is not configured
 */
let smtpTransporter: any = null;
function getSmtpFallbackTransporter() {
  if (!smtpTransporter) {
    const host = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
    const port = parseInt(process.env.SMTP_PORT || '587', 10) || 587;
    const user = (process.env.SMTP_USER || process.env.GMAIL_USER || '').trim();
    const rawPass = (process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || '').trim();
    const isGmail = host.toLowerCase().includes('gmail') || user.toLowerCase().includes('gmail.com');
    const pass = isGmail ? rawPass.replace(/\s+/g, '') : rawPass;

    if (!user || !pass) {
      smtpTransporter = null;
    } else {
      smtpTransporter = nodemailer.createTransport(
        isGmail
          ? {
              service: 'gmail',
              auth: { user, pass }
            }
          : {
              host,
              port,
              secure: port === 465,
              auth: { user, pass },
              tls: { rejectUnauthorized: false }
            }
      );
    }
  }
  return smtpTransporter;
}

/**
 * Core Email Dispatcher:
 * Sends email using Resend as the primary delivery provider.
 */
export async function sendEmail(options: EmailDispatchOptions): Promise<EmailDispatchResult> {
  const recipients = Array.isArray(options.to) ? options.to : [options.to];
  const targetEmail = recipients[0] || '';
  const resendApiKey = process.env.RESEND_API_KEY;

  console.log(`\n=========================================================`);
  console.log(`[EMAIL DISPATCH] RECIPIENT: ${targetEmail}`);
  console.log(`[EMAIL DISPATCH] SUBJECT: "${options.subject}"`);

  // 1. Primary Delivery Method: Cloudflare Resend API
  if (isResendConfigured() && resendApiKey) {
    console.log(`[EMAIL DISPATCH] Provider: RESEND (Active API Key detected)`);
    try {
      const resend = new Resend(resendApiKey.trim());
      const from = options.from || getResendFromAddress();

      // Format attachments for Resend if any
      let resendAttachments: any = undefined;
      if (options.attachments && options.attachments.length > 0) {
        resendAttachments = options.attachments.map((att) => ({
          filename: att.filename,
          content: Buffer.isBuffer(att.content) ? att.content : Buffer.from(att.content),
          contentType: att.contentType
        }));
      }

      console.log(`[RESEND DISPATCH] Sending from: ${from} to: ${recipients.join(', ')}`);
      
      const { data, error } = await resend.emails.send({
        from,
        to: recipients,
        subject: options.subject,
        html: options.html,
        text: options.text || '',
        replyTo: options.replyTo,
        attachments: resendAttachments
      });

      if (error) {
        console.error(`[RESEND API ERROR] Failed to deliver email to ${targetEmail}:`, {
          name: error.name,
          message: error.message
        });
        console.log(`=========================================================\n`);
        return {
          success: false,
          provider: 'resend',
          error: `Resend API Error: ${error.message} (${error.name})`
        };
      }

      console.log(`[RESEND SUCCESS] Message ID: ${data?.id}`);
      console.log(`=========================================================\n`);
      return {
        success: true,
        messageId: data?.id,
        provider: 'resend'
      };
    } catch (resendException: any) {
      console.error(`[RESEND EXCEPTION] Error calling Resend API:`, resendException.message || resendException);
      console.log(`=========================================================\n`);
      return {
        success: false,
        provider: 'resend',
        error: `Resend Exception: ${resendException.message || String(resendException)}`
      };
    }
  }

  // 2. Secondary Fallback: SMTP (if user provided SMTP credentials in environment)
  console.log(`[EMAIL DISPATCH] Provider: SMTP Fallback (RESEND_API_KEY not set)`);
  try {
    const transmitter = getSmtpFallbackTransporter();
    if (!transmitter) {
      return {
        success: false,
        provider: 'smtp',
        error: 'SENDER NOT CONFIGURED: SMTP_USER and SMTP_PASS (or RESEND_API_KEY) must be configured.'
      };
    }
    const rawEnvFrom = (process.env.SMTP_FROM || '').trim();
    const safeEnvFrom = rawEnvFrom.toLowerCase().includes('system-gatekeeper@tonygists.com') ? '' : rawEnvFrom;
    const from = options.from || safeEnvFrom || (process.env.SMTP_USER ? `Tony Gists SmartTest Hub <${process.env.SMTP_USER}>` : '');
    if (!from) {
      return {
        success: false,
        provider: 'smtp',
        error: 'SENDER NOT CONFIGURED: Sender email address is missing.'
      };
    }

    const info = await transmitter.sendMail({
      from,
      to: recipients,
      subject: options.subject,
      html: options.html,
      text: options.text,
      attachments: options.attachments
    });

    console.log(`[SMTP DISPATCH] Status: SENT - ID: ${info?.messageId}`);
    console.log(`=========================================================\n`);
    return {
      success: true,
      messageId: info?.messageId,
      provider: 'smtp'
    };
  } catch (smtpErr: any) {
    console.error(`[SMTP ERROR] Delivery failed to ${targetEmail}:`, smtpErr.message || smtpErr);
    console.log(`=========================================================\n`);
    return {
      success: false,
      provider: 'smtp',
      error: smtpErr.message || String(smtpErr)
    };
  }
}

/**
 * Generates the official, high-security New Login Alert HTML Email
 */
export function generateLoginAlertHtml(params: LoginAlertParams): string {
  const {
    name,
    email,
    role = 'User',
    regNumber,
    department,
    loginTime = new Date().toLocaleString('en-US', { timeZoneName: 'short' }),
    ipAddress = 'Recorded via Security Gateway',
    browser = 'Standard Browser',
    os = 'Operating System',
    deviceType = 'Authenticated Device',
    appUrl = 'https://sth.tonygists.name.ng/'
  } = params;

  const roleLabel = role === 'admin' ? 'Super Administrator' : (role === 'staff' ? 'Staff Member' : 'Candidate Student');

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>New Login Alert - Tony Gists SmartTest Hub</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #f1f5f9; padding: 30px 10px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width: 600px; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(15, 23, 42, 0.08), 0 8px 10px -6px rgba(15, 23, 42, 0.04); border: 1px solid #e2e8f0;">
          
          <!-- Header Banner -->
          <tr>
            <td style="background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%); padding: 32px 24px; text-align: center; border-bottom: 3px solid #f59e0b;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td align="center">
                    <div style="display: inline-block; background-color: #f59e0b; color: #0f172a; padding: 6px 14px; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 12px;">
                      🛡️ Security Notification
                    </div>
                    <h1 style="margin: 0; color: #ffffff; font-size: 22px; font-weight: 800; letter-spacing: -0.025em;">
                      New Login Alert
                    </h1>
                    <p style="margin: 6px 0 0 0; color: #cbd5e1; font-size: 13px; font-weight: 500;">
                      Tony Gists SmartTest Hub (STH) Security Checkpoint
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Content Body -->
          <tr>
            <td style="padding: 32px 28px; color: #334155; line-height: 1.6; font-size: 14px;">
              <p style="margin-top: 0; font-size: 15px; color: #0f172a;">
                Hello <strong>${name || 'User'}</strong>,
              </p>
              
              <p style="color: #475569; margin-bottom: 24px;">
                This security alert confirms that your Tony Gists SmartTest Hub account associated with <strong><a href="mailto:${email}" style="color: #2563eb; text-decoration: none;">${email}</a></strong> was successfully logged into.
              </p>

              <!-- Session Details Card -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 20px;">
                    <h2 style="margin: 0 0 14px 0; font-size: 13px; font-weight: 800; color: #0f172a; text-transform: uppercase; letter-spacing: 0.5px; border-bottom: 1px solid #e2e8f0; padding-bottom: 8px;">
                      📊 Authentication Details
                    </h2>
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="4" border="0" style="font-size: 13px;">
                      <tr>
                        <td width="38%" style="color: #64748b; font-weight: 600;">Date & Time:</td>
                        <td width="62%" style="color: #0f172a; font-weight: 700; font-family: monospace;">${loginTime}</td>
                      </tr>
                      <tr>
                        <td style="color: #64748b; font-weight: 600;">Account Profile:</td>
                        <td style="color: #0f172a; font-weight: 600;">${name || email} (${roleLabel})</td>
                      </tr>
                      ${regNumber ? `
                      <tr>
                        <td style="color: #64748b; font-weight: 600;">Reg ID / Identifier:</td>
                        <td style="color: #0f172a; font-family: monospace; font-weight: 700;">${regNumber}</td>
                      </tr>` : ''}
                      ${department ? `
                      <tr>
                        <td style="color: #64748b; font-weight: 600;">Department/Class:</td>
                        <td style="color: #0f172a; font-weight: 600;">${department}</td>
                      </tr>` : ''}
                      <tr>
                        <td style="color: #64748b; font-weight: 600;">Device Type:</td>
                        <td style="color: #0f172a; font-weight: 600;">${deviceType} (${os})</td>
                      </tr>
                      <tr>
                        <td style="color: #64748b; font-weight: 600;">Web Browser:</td>
                        <td style="color: #0f172a; font-weight: 600;">${browser}</td>
                      </tr>
                      <tr>
                        <td style="color: #64748b; font-weight: 600;">Network IP Address:</td>
                        <td style="color: #0f172a; font-family: monospace; font-weight: 600;">${ipAddress}</td>
                      </tr>
                      <tr>
                        <td style="color: #64748b; font-weight: 600;">Status:</td>
                        <td style="color: #16a34a; font-weight: 800;">✓ Authorized / Successful</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- Security Advisory Warning Box -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #fffbeb; border-left: 4px solid #f59e0b; border-radius: 8px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 16px 18px;">
                    <h3 style="margin: 0 0 6px 0; font-size: 13px; font-weight: 800; color: #b45309;">
                      ⚠️ Did you not make this login?
                    </h3>
                    <p style="margin: 0; font-size: 12px; color: #92400e; line-height: 1.5;">
                      If this was you, you can safely ignore this notification. However, <strong>if you did not initiate this sign-in</strong>, your account credentials may be compromised. Please secure your account immediately by changing your password or contacting the platform administrator at <a href="mailto:tonygists@gmail.com?subject=Smart%20Test%20Hub%20-%20Suspicious%20Login%20Report" style="color: #b45309; font-weight: bold; text-decoration: underline;">tonygists@gmail.com</a>.
                    </p>
                  </td>
                </tr>
              </table>

              <!-- Action Button -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="text-align: center; margin: 28px 0 12px 0;">
                <tr>
                  <td align="center">
                    <a href="${appUrl}" style="display: inline-block; background-color: #0f172a; color: #ffffff; text-decoration: none; padding: 14px 28px; border-radius: 10px; font-weight: 700; font-size: 13px; letter-spacing: 0.25px; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
                      🚪 Access Dashboard & Account Settings
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #f8fafc; padding: 20px 24px; text-align: center; font-size: 11px; color: #64748b; border-top: 1px solid #e2e8f0;">
              <p style="margin: 0 0 4px 0;">
                Tony Gists SmartTest Hub &bull; Nigeria's Elite Computer Based Testing Framework
              </p>
              <p style="margin: 0; color: #94a3b8;">
                This automated security dispatch was sent to ${email} via the Resend API delivery pipeline.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim();
}

/**
 * Generates the plain text version of the New Login Alert
 */
export function generateLoginAlertText(params: LoginAlertParams): string {
  const {
    name,
    email,
    role = 'User',
    regNumber,
    department,
    loginTime = new Date().toLocaleString(),
    ipAddress = 'Security Gateway',
    browser = 'Browser',
    os = 'OS',
    deviceType = 'Device',
    appUrl = 'https://sth.tonygists.name.ng/'
  } = params;

  return `
=====================================================
NEW LOGIN ALERT - TONY GISTS SMARTTEST HUB
=====================================================

Hello ${name || 'User'},

This is a security alert confirming that your account associated with <${email}> was successfully logged into.

AUTHENTICATION DETAILS:
-----------------------------------------------------
- Date & Time:    ${loginTime}
- User Name:      ${name || email}
- User Role:      ${role}
${regNumber ? `- Reg ID:         ${regNumber}\n` : ''}${department ? `- Department:     ${department}\n` : ''}- Device Type:    ${deviceType} (${os})
- Web Browser:    ${browser}
- Network IP:     ${ipAddress}
- Status:         SUCCESS / AUTHORIZED

=====================================================
SECURITY ADVISORY:
=====================================================
If this was you, you can safely ignore this email.

IF YOU DID NOT INITIATE THIS LOGIN:
Your account may be compromised. Please secure your account immediately:
1. Change your account password immediately.
2. Review your recent activity.
3. Contact the Super Administrator at tonygists@gmail.com.

Access Portal Dashboard:
${appUrl}

-----------------------------------------------------
Tony Gists SmartTest Hub • Automated Security Gatekeeper
Sent to: ${email}
=====================================================
  `.trim();
}
