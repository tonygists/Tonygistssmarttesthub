/**
 * Cloudflare Worker RFC 5321 SMTP Client over cloudflare:sockets
 *
 * Supports:
 * - Direct TLS connection on port 465 (SMTPS)
 * - RFC 3207 STARTTLS upgrade on port 587 (with automatic port 465 TLS fallback)
 * - Base64 AUTH LOGIN
 * - RFC 2822 / 5322 MIME message formatting (HTML + Text + Base64 Attachments)
 * - RFC 2047 UTF-8 Subject encoding & RFC 5321 dot-stuffing
 */

export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
  from?: string;
  secure?: boolean;
}

export interface SendMailOptions {
  from?: string;
  to: string;
  subject: string;
  text?: string;
  html?: string;
  attachments?: Array<{
    filename: string;
    content: string; // base64 string or plain text
    contentType?: string;
    encoding?: 'base64' | 'utf-8';
  }>;
}

export type SmtpDiagnosticCode =
  | 'CONNECTED'
  | 'DELIVERY_SUCCESSFUL'
  | 'AUTHENTICATION_FAILED'
  | 'SENDER_NOT_CONFIGURED'
  | 'CONNECTION_FAILED'
  | 'DELIVERY_FAILED';

export interface SmtpSendResult {
  success: boolean;
  code?: SmtpDiagnosticCode;
  messageId?: string;
  message?: string;
  error?: string;
}

const SMTP_IO_TIMEOUT_MS = 15000;

async function readWithTimeout(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  timeoutMs = SMTP_IO_TIMEOUT_MS
): Promise<{ value?: Uint8Array; done: boolean }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      reader.read(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`SMTP server timed out after ${Math.round(timeoutMs / 1000)}s`)), timeoutMs);
      })
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function readSmtpResponse(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  buffer: { text: string }
): Promise<string> {
  const decoder = new TextDecoder();
  while (true) {
    if (buffer.text.includes('\n')) {
      const lines = buffer.text.split(/\r?\n/);
      const completeLines = lines.slice(0, -1);
      if (completeLines.length > 0) {
        const lastLine = completeLines[completeLines.length - 1];
        // Final SMTP response line starts with 3 digits followed by a space (not '-')
        if (/^\d{3}(\s|$)/.test(lastLine)) {
          const matched = completeLines.join('\r\n');
          buffer.text = lines[lines.length - 1];
          return matched;
        }
      }
    }
    const { value, done } = await readWithTimeout(reader);
    if (done) break;
    if (value) {
      buffer.text += decoder.decode(value, { stream: true });
    }
  }
  const remaining = buffer.text.trim();
  buffer.text = '';
  return remaining;
}

function encodeUtf8Base64(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function encodeHeaderValue(val: string): string {
  const cleaned = String(val || '').replace(/[\r\n]+/g, ' ').trim();
  if (/^[\x20-\x7E]*$/.test(cleaned)) return cleaned;
  return `=?UTF-8?B?${encodeUtf8Base64(cleaned)}?=`;
}

function buildMimePayload(
  fromHeader: string,
  toHeader: string,
  mail: SendMailOptions,
  messageId: string
): string {
  const boundary = `boundary_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  const altBoundary = `alt_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

  let mime = '';
  mime += `From: ${fromHeader}\r\n`;
  mime += `To: ${toHeader}\r\n`;
  mime += `Subject: ${encodeHeaderValue(mail.subject)}\r\n`;
  mime += `Message-ID: ${messageId}\r\n`;
  mime += `Date: ${new Date().toUTCString()}\r\n`;
  mime += `MIME-Version: 1.0\r\n`;

  const hasAttachments = Array.isArray(mail.attachments) && mail.attachments.length > 0;

  if (hasAttachments) {
    mime += `Content-Type: multipart/mixed; boundary="${boundary}"\r\n\r\n`;
    mime += `--${boundary}\r\n`;
    mime += `Content-Type: multipart/alternative; boundary="${altBoundary}"\r\n\r\n`;

    if (mail.text) {
      mime += `--${altBoundary}\r\n`;
      mime += `Content-Type: text/plain; charset=UTF-8\r\n`;
      mime += `Content-Transfer-Encoding: 8bit\r\n\r\n`;
      mime += `${mail.text}\r\n\r\n`;
    }

    if (mail.html) {
      mime += `--${altBoundary}\r\n`;
      mime += `Content-Type: text/html; charset=UTF-8\r\n`;
      mime += `Content-Transfer-Encoding: 8bit\r\n\r\n`;
      mime += `${mail.html}\r\n\r\n`;
    }

    mime += `--${altBoundary}--\r\n\r\n`;

    for (const att of mail.attachments || []) {
      const cleanContent = att.content.includes(',') ? att.content.split(',')[1] : att.content;
      const safeFilename = String(att.filename || 'attachment.pdf').replace(/["\r\n]/g, '_');
      mime += `--${boundary}\r\n`;
      mime += `Content-Type: ${att.contentType || 'application/octet-stream'}; name="${safeFilename}"\r\n`;
      mime += `Content-Transfer-Encoding: base64\r\n`;
      mime += `Content-Disposition: attachment; filename="${safeFilename}"\r\n\r\n`;
      const chunked = cleanContent.match(/.{1,76}/g)?.join('\r\n') || cleanContent;
      mime += `${chunked}\r\n\r\n`;
    }

    mime += `--${boundary}--\r\n`;
  } else {
    mime += `Content-Type: multipart/alternative; boundary="${altBoundary}"\r\n\r\n`;

    if (mail.text) {
      mime += `--${altBoundary}\r\n`;
      mime += `Content-Type: text/plain; charset=UTF-8\r\n`;
      mime += `Content-Transfer-Encoding: 8bit\r\n\r\n`;
      mime += `${mail.text}\r\n\r\n`;
    }

    if (mail.html) {
      mime += `--${altBoundary}\r\n`;
      mime += `Content-Type: text/html; charset=UTF-8\r\n`;
      mime += `Content-Transfer-Encoding: 8bit\r\n\r\n`;
      mime += `${mail.html}\r\n\r\n`;
    }

    mime += `--${altBoundary}--\r\n`;
  }

  // Normalize CRLF and apply RFC 5321 dot-stuffing
  const normalized = mime.replace(/\r?\n/g, '\r\n').replace(/\r\n\./g, '\r\n..');
  return normalized;
}

class SmtpAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SmtpAuthError';
  }
}

class SmtpDeliveryRejectedError extends Error {
  isPermanent: boolean;
  constructor(message: string, isPermanent = true) {
    super(message);
    this.name = 'SmtpDeliveryRejectedError';
    this.isPermanent = isPermanent;
  }
}

async function executeSmtpTransaction(
  connectFn: any,
  params: {
    host: string;
    port: number;
    useStartTls: boolean;
    user: string;
    pass: string;
    fromHeader: string;
    cleanFrom: string;
    cleanTo: string;
    toHeader: string;
    mail: SendMailOptions;
  }
): Promise<SmtpSendResult> {
  const { host, port, useStartTls, user, pass, fromHeader, cleanFrom, cleanTo, toHeader, mail } = params;
  const encoder = new TextEncoder();

  let socket: any = connectFn(
    { hostname: host, port },
    { secureTransport: useStartTls ? 'starttls' : 'on' }
  );
  let reader: ReadableStreamDefaultReader<Uint8Array> = socket.readable.getReader();
  let writer: WritableStreamDefaultWriter<Uint8Array> = socket.writable.getWriter();
  const buffer = { text: '' };

  const sendCommand = async (cmd: string): Promise<string> => {
    await writer.write(encoder.encode(cmd + '\r\n'));
    return await readSmtpResponse(reader, buffer);
  };

  try {
    // 1. Server greeting (220)
    const greeting = await readSmtpResponse(reader, buffer);
    if (!greeting.startsWith('220')) {
      throw new Error(`SMTP Greeting failed (${host}:${port}): ${greeting || 'Empty response'}`);
    }

    // 2. Initial EHLO
    const ehlo1 = await sendCommand('EHLO sth.tonygists.name.ng');
    if (!ehlo1.startsWith('250')) {
      throw new Error(`EHLO failed (${host}:${port}): ${ehlo1}`);
    }

    // 3. Upgrade plaintext socket to TLS via STARTTLS when using port 587 / starttls
    if (useStartTls) {
      const startTlsRes = await sendCommand('STARTTLS');
      if (!startTlsRes.startsWith('220')) {
        throw new Error(`STARTTLS upgrade rejected by ${host}:${port}: ${startTlsRes}`);
      }
      if (typeof socket.startTls !== 'function') {
        throw new Error('Cloudflare socket.startTls() is not available in this runtime.');
      }
      reader.releaseLock();
      writer.releaseLock();
      socket = socket.startTls();
      reader = socket.readable.getReader();
      writer = socket.writable.getWriter();
      buffer.text = '';

      // Re-issue EHLO over encrypted TLS channel as required by RFC 3207
      const ehlo2 = await sendCommand('EHLO sth.tonygists.name.ng');
      if (!ehlo2.startsWith('250')) {
        throw new Error(`Post-STARTTLS EHLO failed (${host}:${port}): ${ehlo2}`);
      }
    }

    // 4. AUTH LOGIN
    const authPrompt = await sendCommand('AUTH LOGIN');
    if (!authPrompt.startsWith('334')) {
      throw new SmtpAuthError(`AUTH LOGIN initiation rejected: ${authPrompt}`);
    }

    const userRes = await sendCommand(encodeUtf8Base64(user));
    if (!userRes.startsWith('334')) {
      throw new SmtpAuthError(`SMTP username rejected (${user}): ${userRes}`);
    }

    const normalizedPass = (host.toLowerCase().includes('gmail') || user.toLowerCase().includes('gmail.com'))
      ? pass.replace(/\s+/g, '')
      : pass;
    const passRes = await sendCommand(encodeUtf8Base64(normalizedPass));
    if (!passRes.startsWith('235')) {
      throw new SmtpAuthError(
        `AUTHENTICATION FAILED for ${user}: ${passRes}. For Gmail, ensure 2-Step Verification is enabled and use a 16-character Google App Password.`
      );
    }

    // 5. MAIL FROM / RCPT TO / DATA
    const mailFromRes = await sendCommand(`MAIL FROM:<${cleanFrom}>`);
    if (!mailFromRes.startsWith('250')) {
      throw new SmtpDeliveryRejectedError(`MAIL FROM rejected (<${cleanFrom}>): ${mailFromRes}`, !mailFromRes.startsWith('4'));
    }

    const rcptToRes = await sendCommand(`RCPT TO:<${cleanTo}>`);
    if (!rcptToRes.startsWith('250') && !rcptToRes.startsWith('251')) {
      throw new SmtpDeliveryRejectedError(`RCPT TO rejected (<${cleanTo}>): ${rcptToRes}`, !rcptToRes.startsWith('4'));
    }

    const dataPrompt = await sendCommand('DATA');
    if (!dataPrompt.startsWith('354')) {
      throw new SmtpDeliveryRejectedError(`DATA command rejected: ${dataPrompt}`, !dataPrompt.startsWith('4'));
    }

    const messageId = `<sth_${Date.now()}_${Math.random().toString(36).substring(2, 9)}@tonygists.name.ng>`;
    const mimePayload = buildMimePayload(fromHeader, toHeader, mail, messageId);
    await writer.write(encoder.encode(mimePayload + '\r\n.\r\n'));

    const dataRes = await readSmtpResponse(reader, buffer);
    if (!dataRes.startsWith('250')) {
      throw new SmtpDeliveryRejectedError(`Message data submission failed: ${dataRes}`, !dataRes.startsWith('4'));
    }

    await sendCommand('QUIT').catch(() => {});

    return {
      success: true,
      code: 'DELIVERY_SUCCESSFUL',
      messageId,
      message: `DELIVERY SUCCESSFUL: Email accepted by ${host}:${port} (${useStartTls ? 'STARTTLS' : 'TLS'}) for ${cleanTo}.`
    };
  } finally {
    try {
      reader.releaseLock();
    } catch {}
    try {
      writer.releaseLock();
    } catch {}
    try {
      await socket.close();
    } catch {}
  }
}

export async function sendEmailViaWorkerSmtp(
  config: SmtpConfig,
  mail: SendMailOptions
): Promise<SmtpSendResult> {
  const host = (config.host || 'smtp.gmail.com').trim();
  const configuredPort = Number(config.port) || 587;
  const user = (config.user || '').trim();
  const pass = (config.pass || '').trim();
  const rawFrom = (mail.from || config.from || user).trim();
  const toEmail = (mail.to || '').trim();

  if (!user || !user.includes('@')) {
    return {
      success: false,
      code: 'SENDER_NOT_CONFIGURED',
      error: 'SENDER NOT CONFIGURED: Sender Gmail address (SMTP_USER) is missing or invalid.'
    };
  }
  if (!pass) {
    return {
      success: false,
      code: 'SENDER_NOT_CONFIGURED',
      error: 'SMTP_PASS (Google App Password) is not configured.'
    };
  }
  if (!toEmail || !toEmail.includes('@')) {
    return {
      success: false,
      code: 'DELIVERY_FAILED',
      error: 'DELIVERY FAILED: A valid recipient email address is required.'
    };
  }

  let connectFn: any = null;
  try {
    // @ts-ignore
    const socketsModule = await import('cloudflare:sockets');
    connectFn = socketsModule.connect;
  } catch (err: any) {
    return {
      success: false,
      code: 'CONNECTION_FAILED',
      error: 'CONNECTION FAILED: cloudflare:sockets unavailable in this runtime: ' + (err?.message || String(err))
    };
  }

  if (typeof connectFn !== 'function') {
    return {
      success: false,
      code: 'CONNECTION_FAILED',
      error: 'CONNECTION FAILED: cloudflare:sockets connect function is not available'
    };
  }

  const isGmail = host.toLowerCase().includes('gmail') || user.toLowerCase().includes('gmail.com');
  const rawFromMatch = rawFrom.match(/<([^>]+)>/);
  const extractedFromAddr = rawFromMatch ? rawFromMatch[1].trim() : (rawFrom.includes('@') ? rawFrom : user);
  const isDefaultPlaceholderFrom = extractedFromAddr.toLowerCase() === 'system-gatekeeper@tonygists.com';

  // Gmail rejects unverified From/MAIL FROM addresses; align sender with authenticated Gmail account
  const cleanFrom = isGmail || isDefaultPlaceholderFrom ? user : extractedFromAddr;
  const fromHeader = isGmail || isDefaultPlaceholderFrom
    ? `Tony Gists SmartTest Hub <${cleanFrom}>`
    : (rawFrom.includes('<') ? rawFrom : `Tony Gists SmartTest Hub <${cleanFrom}>`);

  const cleanToMatch = toEmail.match(/<([^>]+)>/);
  const cleanTo = cleanToMatch ? cleanToMatch[1].trim() : toEmail;
  const toHeader = toEmail.includes('<') ? toEmail : `<${cleanTo}>`;

  const useDirectTlsFirst = configuredPort === 465 || configuredPort === 2465 || config.secure === true;
  const txBase = { host, user, pass, fromHeader, cleanFrom, cleanTo, toHeader, mail };

  const attemptSend = async (port: number, useStartTls: boolean) => {
    return await executeSmtpTransaction(connectFn, { ...txBase, port, useStartTls });
  };

  try {
    return await attemptSend(configuredPort, !useDirectTlsFirst);
  } catch (primaryErr: any) {
    if (primaryErr instanceof SmtpAuthError) {
      return { success: false, code: 'AUTHENTICATION_FAILED', error: primaryErr.message };
    }
    if (primaryErr instanceof SmtpDeliveryRejectedError && primaryErr.isPermanent) {
      return { success: false, code: 'DELIVERY_FAILED', error: `DELIVERY FAILED: ${primaryErr.message}` };
    }

    // Retry once on transient failure after brief backoff, then fallback to port 465
    await new Promise((r) => setTimeout(r, 600));
    try {
      return await attemptSend(configuredPort, !useDirectTlsFirst);
    } catch (retryErr: any) {
      if (retryErr instanceof SmtpAuthError) {
        return { success: false, code: 'AUTHENTICATION_FAILED', error: retryErr.message };
      }
      if (!useDirectTlsFirst) {
        try {
          return await attemptSend(465, false);
        } catch (fallbackErr: any) {
          if (fallbackErr instanceof SmtpAuthError) {
            return { success: false, code: 'AUTHENTICATION_FAILED', error: fallbackErr.message };
          }
          const isRejection = fallbackErr instanceof SmtpDeliveryRejectedError;
          return {
            success: false,
            code: isRejection ? 'DELIVERY_FAILED' : 'CONNECTION_FAILED',
            error: `${retryErr?.message || retryErr} | Port 465 fallback: ${fallbackErr?.message || fallbackErr}`
          };
        }
      }
      const isRejection = retryErr instanceof SmtpDeliveryRejectedError;
      return {
        success: false,
        code: isRejection ? 'DELIVERY_FAILED' : 'CONNECTION_FAILED',
        error: retryErr?.message || String(retryErr)
      };
    }
  }
}

export interface SmtpVerifyResult {
  success: boolean;
  code: SmtpDiagnosticCode;
  connectionStatus: 'Connected' | 'Disconnected' | 'Authentication Failed' | 'Configuration Error' | 'Delivery Failed';
  authStatus: string;
  encryptionMethod: string;
  host: string;
  port: number;
  error?: string;
}

export async function verifySmtpCredentials(config: SmtpConfig): Promise<SmtpVerifyResult> {
  const host = (config.host || 'smtp.gmail.com').trim();
  const configuredPort = Number(config.port) || 587;
  const user = (config.user || '').trim();
  const pass = (config.pass || '').trim();
  const encryptionMethod = (configuredPort === 465 || configuredPort === 2465 || config.secure === true)
    ? `Direct SSL/TLS (Port ${configuredPort})`
    : `STARTTLS (Port ${configuredPort})`;

  if (!user || !user.includes('@') || !pass) {
    return {
      success: false,
      code: 'SENDER_NOT_CONFIGURED',
      connectionStatus: 'Configuration Error',
      authStatus: !user && !pass ? 'Credentials Missing' : (!user || !user.includes('@') ? 'Sender Not Set' : 'Auth Secret: Missing'),
      encryptionMethod,
      host,
      port: configuredPort,
      error: !user && !pass
        ? 'SMTP username and password are not configured.'
        : (!user || !user.includes('@') ? 'SENDER NOT CONFIGURED: Sender Gmail address (SMTP_USER) is missing.' : 'SMTP_PASS (Google App Password) is not configured.')
    };
  }

  let connectFn: any = null;
  try {
    // @ts-ignore
    const socketsModule = await import('cloudflare:sockets');
    connectFn = socketsModule.connect;
  } catch (err: any) {
    return {
      success: false,
      code: 'CONNECTION_FAILED',
      connectionStatus: 'Disconnected',
      authStatus: 'Sockets Unavailable',
      encryptionMethod,
      host,
      port: configuredPort,
      error: 'cloudflare:sockets not available: ' + (err?.message || String(err))
    };
  }

  if (typeof connectFn !== 'function') {
    return {
      success: false,
      code: 'CONNECTION_FAILED',
      connectionStatus: 'Disconnected',
      authStatus: 'Sockets Unavailable',
      encryptionMethod,
      host,
      port: configuredPort,
      error: 'cloudflare:sockets connect function is not available'
    };
  }

  const probeTransaction = async (targetPort: number, useStartTls: boolean): Promise<SmtpVerifyResult> => {
    const encoder = new TextEncoder();
    let socket: any = null;
    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
    let writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
    const buffer = { text: '' };

    try {
      socket = connectFn(
        { hostname: host, port: targetPort },
        { secureTransport: useStartTls ? 'starttls' : 'on' }
      );
      reader = socket.readable.getReader();
      writer = socket.writable.getWriter();

      const sendCmd = async (cmd: string): Promise<string> => {
        await writer!.write(encoder.encode(cmd + '\r\n'));
        return await readSmtpResponse(reader!, buffer);
      };

      // 1. Read greeting
      const greeting = await readSmtpResponse(reader, buffer);
      if (!greeting.startsWith('220')) {
        return {
          success: false,
          code: 'CONNECTION_FAILED',
          connectionStatus: 'Disconnected',
          authStatus: 'Greeting Failed',
          encryptionMethod,
          host,
          port: targetPort,
          error: `SMTP server greeting failed: ${greeting || 'Timeout'}`
        };
      }

      // 2. Initial EHLO
      const ehlo1 = await sendCmd('EHLO sth.tonygists.name.ng');
      if (!ehlo1.startsWith('250')) {
        return {
          success: false,
          code: 'CONNECTION_FAILED',
          connectionStatus: 'Disconnected',
          authStatus: 'EHLO Failed',
          encryptionMethod,
          host,
          port: targetPort,
          error: `EHLO command failed: ${ehlo1}`
        };
      }

      // 3. STARTTLS upgrade if port 587
      if (useStartTls) {
        const startTlsRes = await sendCmd('STARTTLS');
        if (!startTlsRes.startsWith('220')) {
          return {
            success: false,
            code: 'CONNECTION_FAILED',
            connectionStatus: 'Disconnected',
            authStatus: 'STARTTLS Rejected',
            encryptionMethod,
            host,
            port: targetPort,
            error: `STARTTLS command rejected: ${startTlsRes}`
          };
        }
        if (typeof socket.startTls !== 'function') {
          return {
            success: false,
            code: 'CONNECTION_FAILED',
            connectionStatus: 'Disconnected',
            authStatus: 'TLS Incompatible',
            encryptionMethod,
            host,
            port: targetPort,
            error: 'Socket startTls() is not supported in this runtime environment.'
          };
        }
        reader.releaseLock();
        writer.releaseLock();
        socket = socket.startTls();
        reader = socket.readable.getReader();
        writer = socket.writable.getWriter();
        buffer.text = '';

        const ehlo2 = await sendCmd('EHLO sth.tonygists.name.ng');
        if (!ehlo2.startsWith('250')) {
          return {
            success: false,
            code: 'CONNECTION_FAILED',
            connectionStatus: 'Disconnected',
            authStatus: 'Post-TLS Failed',
            encryptionMethod,
            host,
            port: targetPort,
            error: `Post-STARTTLS EHLO failed: ${ehlo2}`
          };
        }
      }

      // 4. AUTH LOGIN
      const authPrompt = await sendCmd('AUTH LOGIN');
      if (!authPrompt.startsWith('334')) {
        return {
          success: false,
          code: 'AUTHENTICATION_FAILED',
          connectionStatus: 'Authentication Failed',
          authStatus: 'AUTH LOGIN Rejected',
          encryptionMethod,
          host,
          port: targetPort,
          error: `Server rejected AUTH LOGIN command: ${authPrompt}`
        };
      }

      const userRes = await sendCmd(encodeUtf8Base64(user));
      if (!userRes.startsWith('334')) {
        return {
          success: false,
          code: 'AUTHENTICATION_FAILED',
          connectionStatus: 'Authentication Failed',
          authStatus: 'Username Rejected',
          encryptionMethod,
          host,
          port: targetPort,
          error: `Server rejected username (${user}): ${userRes}`
        };
      }

      const normalizedPass = (host.toLowerCase().includes('gmail') || user.toLowerCase().includes('gmail.com'))
        ? pass.replace(/\s+/g, '')
        : pass;
      const passRes = await sendCmd(encodeUtf8Base64(normalizedPass));
      if (!passRes.startsWith('235')) {
        return {
          success: false,
          code: 'AUTHENTICATION_FAILED',
          connectionStatus: 'Authentication Failed',
          authStatus: 'Authentication Failed',
          encryptionMethod,
          host,
          port: targetPort,
          error: `AUTHENTICATION FAILED for ${user}: ${passRes}. Ensure 2-Step Verification is enabled and you use a 16-character Google App Password.`
        };
      }

      await sendCmd('QUIT').catch(() => {});

      return {
        success: true,
        code: 'CONNECTED',
        connectionStatus: 'Connected',
        authStatus: 'Authenticated',
        encryptionMethod: useStartTls ? `STARTTLS (Port ${targetPort})` : `Direct SSL/TLS (Port ${targetPort})`,
        host,
        port: targetPort
      };
    } finally {
      try {
        reader?.releaseLock();
      } catch {}
      try {
        writer?.releaseLock();
      } catch {}
      try {
        await socket?.close();
      } catch {}
    }
  };

  const useDirectTls = configuredPort === 465 || configuredPort === 2465 || config.secure === true;
  try {
    const primaryResult = await probeTransaction(configuredPort, !useDirectTls);
    if (primaryResult.success || primaryResult.connectionStatus === 'Authentication Failed') {
      return primaryResult;
    }
    // If STARTTLS on 587 had socket/network failure, try direct TLS on 465 fallback
    if (!useDirectTls) {
      try {
        const fallbackResult = await probeTransaction(465, false);
        if (fallbackResult.success || fallbackResult.connectionStatus === 'Authentication Failed') {
          return fallbackResult;
        }
      } catch {}
    }
    return primaryResult;
  } catch (err: any) {
    return {
      success: false,
      code: 'CONNECTION_FAILED',
      connectionStatus: 'Disconnected',
      authStatus: 'Connection Error',
      encryptionMethod,
      host,
      port: configuredPort,
      error: err?.message || String(err)
    };
  }
}

