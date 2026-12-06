/**
 * Cloudflare Worker RFC 5321 SMTP Client over cloudflare:sockets
 *
 * Supports:
 * - Direct TLS connection on port 465 (SMTPS)
 * - Standard STARTTLS / plain authentication
 * - Base64 AUTH LOGIN
 * - RFC 2822 / 5322 MIME message formatting (HTML + Text + Attachments)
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

export interface SmtpSendResult {
  success: boolean;
  messageId?: string;
  message?: string;
  error?: string;
}

async function readUntilPromptOrDone(reader: ReadableStreamDefaultReader<Uint8Array>, buffer: { text: string }): Promise<string> {
  const decoder = new TextDecoder();
  while (true) {
    // Check if current buffer ends with a newline
    if (buffer.text.includes('\n')) {
      const lines = buffer.text.split('\r\n');
      // If last line is empty and we have at least one line
      const completeLines = lines.slice(0, -1);
      if (completeLines.length > 0) {
        const lastLine = completeLines[completeLines.length - 1];
        // Standard SMTP response: e.g. "250 OK" (not "250-")
        if (/^\d{3}\s/.test(lastLine)) {
          const matched = completeLines.join('\r\n');
          buffer.text = lines[lines.length - 1];
          return matched;
        }
      }
    }
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      buffer.text += decoder.decode(value, { stream: true });
    }
  }
  const remaining = buffer.text;
  buffer.text = '';
  return remaining;
}

export async function sendEmailViaWorkerSmtp(
  config: SmtpConfig,
  mail: SendMailOptions
): Promise<SmtpSendResult> {
  const host = (config.host || 'smtp.gmail.com').trim();
  const port = Number(config.port) || 465;
  const user = (config.user || '').trim();
  const pass = (config.pass || '').trim();
  const fromEmail = (mail.from || config.from || user).trim();
  const toEmail = mail.to.trim();

  if (!user || !pass) {
    return { success: false, error: 'SMTP user and password credentials are required' };
  }
  if (!toEmail) {
    return { success: false, error: 'Recipient email address is required' };
  }

  // Dynamically import cloudflare:sockets so it never breaks in non-worker environments
  let connectFn: any = null;
  try {
    // @ts-ignore
    const socketsModule = await import('cloudflare:sockets');
    connectFn = socketsModule.connect;
  } catch (err: any) {
    return { success: false, error: 'cloudflare:sockets not available in this runtime: ' + err.message };
  }

  if (typeof connectFn !== 'function') {
    return { success: false, error: 'cloudflare:sockets connect function is not available' };
  }

  // Port 465 uses direct SSL/TLS. If port is 587, we connect and use direct TLS or upgrade
  const isDirectTls = port === 465 || port === 2465;
  let socket: any = null;
  try {
    socket = connectFn(
      { hostname: host, port: isDirectTls ? 465 : port },
      { secureTransport: isDirectTls ? 'on' : 'starttls' }
    );
  } catch (err: any) {
    // Fallback: try direct TLS on port 465
    try {
      socket = connectFn({ hostname: host, port: 465 }, { secureTransport: 'on' });
    } catch (err2: any) {
      return { success: false, error: `Socket connection failed to ${host}:${port} — ${err?.message || err}` };
    }
  }

  const reader = socket.readable.getReader();
  const writer = socket.writable.getWriter();
  const encoder = new TextEncoder();
  const buffer = { text: '' };

  const sendCommand = async (cmd: string): Promise<string> => {
    await writer.write(encoder.encode(cmd + '\r\n'));
    return await readUntilPromptOrDone(reader, buffer);
  };

  try {
    // 1. Read greeting
    const greeting = await readUntilPromptOrDone(reader, buffer);
    if (!greeting.startsWith('220')) {
      throw new Error(`SMTP Greeting failed: ${greeting}`);
    }

    // 2. Send EHLO
    const ehloRes = await sendCommand('EHLO tonygists.name.ng');
    if (!ehloRes.startsWith('250')) {
      throw new Error(`EHLO failed: ${ehloRes}`);
    }

    // 3. AUTH LOGIN
    const authPrompt = await sendCommand('AUTH LOGIN');
    if (!authPrompt.startsWith('334')) {
      throw new Error(`AUTH LOGIN initiation rejected: ${authPrompt}`);
    }

    // 4. Send base64 username
    const userRes = await sendCommand(btoa(user));
    if (!userRes.startsWith('334')) {
      throw new Error(`Username rejected: ${userRes}`);
    }

    // 5. Send base64 password (app password)
    const passRes = await sendCommand(btoa(pass.replace(/\s+/g, '')));
    if (!passRes.startsWith('235')) {
      throw new Error(`Authentication failed for ${user}: ${passRes}. Please ensure you are using a 16-character Google App Password with 2-Step Verification enabled.`);
    }

    // 6. MAIL FROM
    // Extract raw email address from "Name <email@example.com>" if formatted
    const cleanFromMatch = fromEmail.match(/<([^>]+)>/);
    const cleanFrom = cleanFromMatch ? cleanFromMatch[1] : (fromEmail.includes('@') ? fromEmail : user);
    const mailFromRes = await sendCommand(`MAIL FROM:<${cleanFrom}>`);
    if (!mailFromRes.startsWith('250')) {
      throw new Error(`MAIL FROM failed: ${mailFromRes}`);
    }

    // 7. RCPT TO
    const cleanToMatch = toEmail.match(/<([^>]+)>/);
    const cleanTo = cleanToMatch ? cleanToMatch[1] : toEmail;
    const rcptToRes = await sendCommand(`RCPT TO:<${cleanTo}>`);
    if (!rcptToRes.startsWith('250')) {
      throw new Error(`RCPT TO failed for ${cleanTo}: ${rcptToRes}`);
    }

    // 8. DATA
    const dataPrompt = await sendCommand('DATA');
    if (!dataPrompt.startsWith('354')) {
      throw new Error(`DATA command rejected: ${dataPrompt}`);
    }

    // 9. Build MIME Message
    const messageId = `<sth_${Date.now()}_${Math.random().toString(36).substring(2, 9)}@tonygists.name.ng>`;
    const boundary = `boundary_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    const altBoundary = `alt_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

    const fromHeader = fromEmail.includes('<') ? fromEmail : `Tony Gists SmartTest Hub <${fromEmail}>`;
    const toHeader = toEmail.includes('<') ? toEmail : `<${toEmail}>`;

    let mime = '';
    mime += `From: ${fromHeader}\r\n`;
    mime += `To: ${toHeader}\r\n`;
    mime += `Subject: ${mail.subject}\r\n`;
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
        mime += `Content-Transfer-Encoding: 7bit\r\n\r\n`;
        mime += `${mail.text}\r\n\r\n`;
      }

      if (mail.html) {
        mime += `--${altBoundary}\r\n`;
        mime += `Content-Type: text/html; charset=UTF-8\r\n`;
        mime += `Content-Transfer-Encoding: 7bit\r\n\r\n`;
        mime += `${mail.html}\r\n\r\n`;
      }

      mime += `--${altBoundary}--\r\n\r\n`;

      // Attachments
      for (const att of mail.attachments || []) {
        const cleanContent = att.content.includes(',') ? att.content.split(',')[1] : att.content;
        mime += `--${boundary}\r\n`;
        mime += `Content-Type: ${att.contentType || 'application/octet-stream'}; name="${att.filename}"\r\n`;
        mime += `Content-Transfer-Encoding: base64\r\n`;
        mime += `Content-Disposition: attachment; filename="${att.filename}"\r\n\r\n`;
        // Format base64 in 76-char lines as per RFC 2045
        const chunked = cleanContent.match(/.{1,76}/g)?.join('\r\n') || cleanContent;
        mime += `${chunked}\r\n\r\n`;
      }

      mime += `--${boundary}--\r\n`;
    } else {
      mime += `Content-Type: multipart/alternative; boundary="${altBoundary}"\r\n\r\n`;

      if (mail.text) {
        mime += `--${altBoundary}\r\n`;
        mime += `Content-Type: text/plain; charset=UTF-8\r\n`;
        mime += `Content-Transfer-Encoding: 7bit\r\n\r\n`;
        mime += `${mail.text}\r\n\r\n`;
      }

      if (mail.html) {
        mime += `--${altBoundary}\r\n`;
        mime += `Content-Type: text/html; charset=UTF-8\r\n`;
        mime += `Content-Transfer-Encoding: 7bit\r\n\r\n`;
        mime += `${mail.html}\r\n\r\n`;
      }

      mime += `--${altBoundary}--\r\n`;
    }

    // 10. Send DATA payload ending with \r\n.\r\n
    await writer.write(encoder.encode(mime + '\r\n.\r\n'));
    const dataRes = await readUntilPromptOrDone(reader, buffer);
    if (!dataRes.startsWith('250')) {
      throw new Error(`Message data submission failed: ${dataRes}`);
    }

    // 11. QUIT gracefully
    await sendCommand('QUIT').catch(() => {});

    return {
      success: true,
      messageId,
      message: `Email successfully delivered to ${toEmail} via SMTP ${host}:${port}.`
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || String(err)
    };
  } finally {
    try {
      reader.releaseLock();
      writer.releaseLock();
      socket.close();
    } catch {}
  }
}
