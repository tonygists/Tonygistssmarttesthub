/**
 * CLOUDFLARE WORKER FOR TONY GISTS SMART TEST HUB (STH)
 * 
 * Provides:
 * 1. Cloudflare D1 Relational & Structured Database API
 * 2. High-Concurrency PIN Validation & Atomic Redemptions (Zero Race Conditions)
 * 3. Cloudflare R2 Edge File Delivery, Uploads & Certificate PDFs
 * 4. Durable Object Live Classroom Coordination & WebRTC Signaling
 * 5. KV Caching for high-frequency lookups
 * 
 * Deployment:
 *  npx wrangler deploy
 */

export interface D1PreparedStatement {
  bind(...values: any[]): D1PreparedStatement;
  first<T = any>(colName?: string): Promise<T | null>;
  all<T = any>(): Promise<{ results: T[]; success: boolean; meta: any }>;
  run(): Promise<{ success: boolean; meta: any }>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch?(statements: D1PreparedStatement[]): Promise<any[]>;
  exec?(query: string): Promise<any>;
}

export type R2Bucket = any;
export type KVNamespace = any;
export type DurableObjectNamespace = any;
export type DurableObjectState = any;
export type ExecutionContext = any;
declare const WebSocketPair: any;

export interface Env {
  // D1 Database Binding
  DB: D1Database;
  // R2 Storage Binding
  STH_R2_BUCKET: R2Bucket;
  // KV Cache Binding
  CACHE_KV?: KVNamespace;
  // Durable Object Namespace for Live Classrooms
  CLASSROOM_ROOM?: DurableObjectNamespace;
  // Variables
  ENVIRONMENT?: string;
  APP_URL?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
  'Access-Control-Max-Age': '86400',
};

function jsonResponse(data: any, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
      ...headers
    }
  });
}

// Durable Object for Live Classroom Coordination
export class ClassroomRoom {
  state: DurableObjectState;
  sessions: Map<any, { participantId: string; userEmail: string; userName: string; role: string }>;
  signals: any[];
  materials: any[];

  constructor(state: DurableObjectState) {
    this.state = state;
    this.sessions = new Map();
    this.signals = [];
    this.materials = [];
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // WebSocket upgrade for live collaboration
    if (request.headers.get('Upgrade') === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair) as any[];

      await this.handleWebSocket(server, url);

      return new Response(null, {
        status: 101,
        webSocket: client,
        headers: CORS_HEADERS
      } as any);
    }

    // HTTP REST endpoints inside Durable Object
    if (request.method === 'GET' && url.pathname.endsWith('/presence')) {
      const activeList = Array.from(this.sessions.values());
      return jsonResponse({ success: true, count: activeList.length, participants: activeList });
    }

    if (request.method === 'POST' && url.pathname.endsWith('/broadcast-signal')) {
      const body: any = await request.json();
      this.signals.push(body);
      if (this.signals.length > 100) this.signals.shift();

      // Broadcast to matching WebSocket
      for (const [ws, meta] of this.sessions.entries()) {
        if (!body.receiverId || meta.participantId === body.receiverId) {
          try {
            ws.send(JSON.stringify({ type: 'signal', data: body }));
          } catch (e) {}
        }
      }
      return jsonResponse({ success: true });
    }

    return jsonResponse({ error: 'Not found' }, 404);
  }

  async handleWebSocket(ws: any, url: URL) {
    if (typeof ws.accept === 'function') ws.accept();
    const participantId = url.searchParams.get('participantId') || 'p_' + Math.random().toString(36).substring(2, 7);
    const userEmail = url.searchParams.get('email') || '';
    const userName = url.searchParams.get('name') || 'Participant';
    const role = url.searchParams.get('role') || 'student';

    this.sessions.set(ws, { participantId, userEmail, userName, role });

    // Broadcast join event
    this.broadcast({
      type: 'participant_joined',
      participant: { participantId, userEmail, userName, role, joinedAt: new Date().toISOString() }
    });

    ws.addEventListener('message', async (event) => {
      try {
        const msg = JSON.parse(event.data as string);
        if (msg.type === 'signal') {
          // Relay WebRTC signal to target peer
          for (const [otherWs, otherMeta] of this.sessions.entries()) {
            if (otherWs !== ws && (!msg.receiverId || otherMeta.participantId === msg.receiverId)) {
              otherWs.send(JSON.stringify({ type: 'signal', data: msg.data, senderId: participantId }));
            }
          }
        } else if (msg.type === 'chat') {
          this.broadcast({
            type: 'chat_message',
            sender: { participantId, userEmail, userName },
            message: msg.text,
            timestamp: new Date().toISOString()
          });
        }
      } catch (err) {}
    });

    ws.addEventListener('close', () => {
      this.sessions.delete(ws);
      this.broadcast({
        type: 'participant_left',
        participantId
      });
    });
  }

  broadcast(message: any) {
    const payload = JSON.stringify(message);
    for (const ws of this.sessions.keys()) {
      try {
        ws.send(payload);
      } catch (err) {}
    }
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // 1. CORS Preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: CORS_HEADERS });
    }

    try {
      // -------------------------------------------------------------
      // ROUTE: Health & Overview Status
      // -------------------------------------------------------------
      if (url.pathname === '/health' || url.pathname === '/api/health') {
        return jsonResponse({
          status: 'ok',
          platform: 'Cloudflare Workers',
          database: 'Cloudflare D1',
          storage: 'Cloudflare R2',
          edgeTimestamp: new Date().toISOString()
        });
      }

      // -------------------------------------------------------------
      // ROUTE: ACCESS PINS (Atomic Concurrency Protection)
      // -------------------------------------------------------------
      
      // 1. Atomic PIN Validation & Redemption (PREVENTS OVER-USAGE)
      if (request.method === 'POST' && url.pathname === '/api/pins/validate') {
        const body: any = await request.json();
        const rawPin = (body.pinCode || body.pin || '').trim().toUpperCase();
        const userEmail = (body.userEmail || body.email || '').trim().toLowerCase();
        const isEmailProvided = Boolean(body.isEmailProvided);

        if (!rawPin) {
          return jsonResponse({ success: false, error: 'Please enter your Access PIN.' }, 400);
        }

        // Fetch PIN record from D1
        const pinRecord = await env.DB.prepare(
          'SELECT * FROM access_pins WHERE pin_code = ?'
        ).bind(rawPin).first<any>();

        if (!pinRecord) {
          return jsonResponse({ success: false, error: 'Invalid or expired access PIN.' }, 404);
        }

        // Check status
        if (pinRecord.status !== 'active') {
          return jsonResponse({ success: false, error: 'This access PIN has been disabled or is no longer active.' }, 400);
        }

        // Check expiration
        if (pinRecord.expires_at) {
          const expiryTime = new Date(pinRecord.expires_at).getTime();
          if (expiryTime <= Date.now()) {
            return jsonResponse({ success: false, error: 'This access PIN has expired.' }, 400);
          }
        }

        // Check usage limits
        const limit = pinRecord.usage_limit || 1;
        const currentCount = pinRecord.used_count || 0;
        if (currentCount >= limit) {
          return jsonResponse({ success: false, error: 'This access PIN has reached its usage limit.' }, 400);
        }

        // Validate assignment scope: candidate, school, admin, general
        const assignedType = pinRecord.assigned_to_type;
        let resolvedEmail = userEmail;

        if (assignedType === 'candidate') {
          if (isEmailProvided) {
            if (!pinRecord.assigned_to_email || pinRecord.assigned_to_email.toLowerCase().trim() !== userEmail) {
              return jsonResponse({ success: false, error: 'This PIN is not assigned to your candidate email.' }, 403);
            }
          } else if (pinRecord.assigned_to_email) {
            resolvedEmail = pinRecord.assigned_to_email.toLowerCase().trim();
          }
        } else if (assignedType === 'admin') {
          if (isEmailProvided) {
            if (!pinRecord.assigned_to_email || pinRecord.assigned_to_email.toLowerCase().trim() !== userEmail) {
              return jsonResponse({ success: false, error: 'This PIN is not assigned to your administrator email.' }, 403);
            }
          } else if (pinRecord.assigned_to_email) {
            resolvedEmail = pinRecord.assigned_to_email.toLowerCase().trim();
          }
        } else if (assignedType === 'school') {
          if (!isEmailProvided) {
            return jsonResponse({ success: false, error: 'You are not among the school. Please enter your registered candidate email address.' }, 403);
          }
          // Check user school
          const studentRec = await env.DB.prepare(
            'SELECT school_id FROM students WHERE email = ? UNION SELECT school_id FROM users WHERE email = ?'
          ).bind(userEmail, userEmail).first<any>();

          if (!studentRec || studentRec.school_id !== pinRecord.school_id) {
            return jsonResponse({ success: false, error: 'You are not among the school.' }, 403);
          }
        }

        // ATOMIC D1 UPDATE: Prevents concurrent race condition from exceeding limit
        const updateResult = await env.DB.prepare(`
          UPDATE access_pins 
          SET used_count = used_count + 1,
              status = CASE WHEN used_count + 1 >= usage_limit THEN 'expired' ELSE status END,
              updated_at = ?
          WHERE pin_code = ? AND status = 'active' AND used_count < usage_limit
        `).bind(new Date().toISOString(), rawPin).run();

        if (!updateResult.success || (updateResult.meta.changes || 0) === 0) {
          return jsonResponse({ success: false, error: 'PIN redemption failed: limit was reached by a concurrent request.' }, 409);
        }

        // Record redemption audit trail
        const redId = 'red_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
        await env.DB.prepare(`
          INSERT INTO pin_redemptions (id, pin_code, user_email, redeemed_at, ip_address, user_agent)
          VALUES (?, ?, ?, ?, ?, ?)
        `).bind(
          redId,
          rawPin,
          resolvedEmail || userEmail,
          new Date().toISOString(),
          request.headers.get('CF-Connecting-IP') || '',
          request.headers.get('User-Agent') || ''
        ).run();

        // Retrieve updated record
        const updatedPin = await env.DB.prepare(
          'SELECT * FROM access_pins WHERE pin_code = ?'
        ).bind(rawPin).first<any>();

        return jsonResponse({
          success: true,
          pinData: updatedPin,
          resolvedEmail: resolvedEmail || userEmail
        });
      }

      // 2. GET /api/pins (List / Search PINs)
      if (request.method === 'GET' && url.pathname === '/api/pins') {
        const search = url.searchParams.get('q') || '';
        const status = url.searchParams.get('status');
        const limit = parseInt(url.searchParams.get('limit') || '100');

        let query = 'SELECT * FROM access_pins WHERE 1=1';
        const params: any[] = [];

        if (status) {
          query += ' AND status = ?';
          params.push(status);
        }
        if (search) {
          query += ' AND (pin_code LIKE ? OR assigned_to_email LIKE ? OR notes LIKE ?)';
          const wild = `%${search}%`;
          params.push(wild, wild, wild);
        }

        query += ' ORDER BY created_at DESC LIMIT ?';
        params.push(limit);

        const pinsResult = await env.DB.prepare(query).bind(...params).all();
        return jsonResponse({ success: true, pins: pinsResult.results });
      }

      // 3. POST /api/pins (Generate / Create PIN)
      if (request.method === 'POST' && url.pathname === '/api/pins') {
        const d: any = await request.json();
        const pinCode = (d.pinCode || d.id || 'PIN-' + Math.random().toString(36).substring(2, 8)).toUpperCase().trim();
        const id = pinCode;
        const assignedToType = d.assignedToType || 'candidate';
        const assignedToId = d.assignedToId || '';
        const assignedToEmail = (d.assignedToEmail || '').toLowerCase().trim();
        const schoolId = d.schoolId || '';
        const usageLimit = Number(d.usageLimit) || 1;
        const usedCount = Number(d.usedCount) || 0;
        const status = d.status || 'active';
        const expiresAt = d.expiresAt || '';
        const notes = d.notes || '';
        const createdBy = d.createdBy || 'tonygists@gmail.com';
        const now = new Date().toISOString();

        await env.DB.prepare(`
          INSERT INTO access_pins (id, pin_code, assigned_to_type, assigned_to_id, assigned_to_email, school_id, usage_limit, used_count, status, expires_at, notes, created_by, created_at, updated_at, used_by_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
          id, pinCode, assignedToType, assignedToId, assignedToEmail, schoolId,
          usageLimit, usedCount, status, expiresAt, notes, createdBy, now, now, '[]'
        ).run();

        const created = await env.DB.prepare('SELECT * FROM access_pins WHERE id = ?').bind(id).first();
        return jsonResponse({ success: true, pin: created }, 201);
      }

      // 4. DELETE /api/pins/:code (Revoke PIN)
      if (request.method === 'DELETE' && url.pathname.startsWith('/api/pins/')) {
        const code = decodeURIComponent(url.pathname.replace('/api/pins/', '')).toUpperCase().trim();
        await env.DB.prepare("UPDATE access_pins SET status = 'revoked', updated_at = ? WHERE pin_code = ?").bind(new Date().toISOString(), code).run();
        return jsonResponse({ success: true, revokedPin: code });
      }

      // -------------------------------------------------------------
      // ROUTE: CERTIFICATES (Structured in D1, PDFs in R2)
      // -------------------------------------------------------------

      // 1. GET /api/certificates
      if (request.method === 'GET' && url.pathname === '/api/certificates') {
        const queryStr = url.searchParams.get('q') || '';
        let sql = 'SELECT * FROM certificates WHERE 1=1';
        const params: any[] = [];

        if (queryStr) {
          sql += ' AND (certificate_number LIKE ? OR student_name LIKE ? OR student_email LIKE ? OR course_title LIKE ?)';
          const wild = `%${queryStr}%`;
          params.push(wild, wild, wild, wild);
        }

        sql += ' ORDER BY issue_date DESC LIMIT 100';
        const result = await env.DB.prepare(sql).bind(...params).all();
        return jsonResponse({ success: true, certificates: result.results });
      }

      // 2. GET /api/certificates/:idOrNumber (Lookup & Public Verification)
      if (request.method === 'GET' && url.pathname.startsWith('/api/certificates/')) {
        const key = decodeURIComponent(url.pathname.replace('/api/certificates/', '')).trim();

        // Worker-mediated PDF download route: /api/certificates/:id/pdf
        if (key.endsWith('/pdf')) {
          const certId = key.replace('/pdf', '');
          const cert = await env.DB.prepare('SELECT * FROM certificates WHERE id = ? OR certificate_number = ?').bind(certId, certId).first<any>();
          if (!cert) return new Response('Certificate not found', { status: 404 });

          const objectKey = cert.r2_object_key || `certificates/${cert.id}/certificate.pdf`;
          const object = await env.STH_R2_BUCKET.get(objectKey);

          if (object) {
            const headers = new Headers(CORS_HEADERS);
            object.writeHttpMetadata(headers);
            headers.set('Cache-Control', 'private, max-age=86400');
            headers.set('Content-Disposition', `inline; filename="Certificate_${cert.certificate_number}.pdf"`);
            return new Response(object.body, { headers });
          } else {
            return jsonResponse({ error: 'Certificate PDF binary not yet synced to R2', certificate: cert }, 404);
          }
        }

        // Retrieve certificate record
        const cert = await env.DB.prepare(
          'SELECT * FROM certificates WHERE id = ? OR certificate_number = ?'
        ).bind(key, key).first();

        if (!cert) {
          return jsonResponse({ success: false, error: 'Certificate reference was not found in our records.' }, 404);
        }

        return jsonResponse({ success: true, certificate: cert });
      }

      // -------------------------------------------------------------
      // ROUTE: CLASSROOMS & LIVE SESSIONS
      // -------------------------------------------------------------

      // 1. GET /api/classrooms
      if (request.method === 'GET' && url.pathname === '/api/classrooms') {
        const list = await env.DB.prepare('SELECT * FROM classrooms WHERE is_deleted = 0 ORDER BY created_at DESC').all();
        return jsonResponse({ success: true, classrooms: list.results });
      }

      // 2. GET /api/classrooms/:idOrCode
      if (request.method === 'GET' && url.pathname.startsWith('/api/classrooms/')) {
        const idOrCode = decodeURIComponent(url.pathname.replace('/api/classrooms/', '')).trim();

        // Forward to Durable Object for live WebSockets
        if (url.pathname.endsWith('/live')) {
          if (!env.CLASSROOM_ROOM) {
            return jsonResponse({ error: 'Durable Objects not enabled in this environment' }, 501);
          }
          const roomId = idOrCode.replace('/live', '');
          const doId = env.CLASSROOM_ROOM.idFromName(roomId);
          const roomObj = env.CLASSROOM_ROOM.get(doId);
          return roomObj.fetch(request);
        }

        // Check tombstones first
        const tomb = await env.DB.prepare(
          'SELECT * FROM classroom_tombstones WHERE classroom_id = ? OR classroom_code = ?'
        ).bind(idOrCode, idOrCode.toUpperCase()).first();

        if (tomb) {
          return jsonResponse({ success: true, isDeleted: true, tombstone: tomb });
        }

        // Query classroom
        const cls = await env.DB.prepare(
          'SELECT * FROM classrooms WHERE id = ? OR code = ?'
        ).bind(idOrCode, idOrCode.toUpperCase()).first<any>();

        if (cls) {
          if (cls.is_deleted === 1 || cls.status === 'deleted') {
            return jsonResponse({ success: true, isDeleted: true, classroom: cls });
          }
          return jsonResponse({ success: true, isDeleted: false, classroom: cls });
        }

        return jsonResponse({ success: false, error: 'Classroom not found' }, 404);
      }

      // 3. POST /api/classrooms (Create / Upsert)
      if (request.method === 'POST' && url.pathname === '/api/classrooms') {
        const d: any = await request.json();
        const id = d.id || d.classroomId || 'cls_' + Math.random().toString(36).substring(2, 9);
        const code = (d.code || d.classroomCode || 'CLS-' + Math.floor(1000 + Math.random() * 9000)).toUpperCase().trim();
        const title = d.title || 'Virtual Classroom';
        const now = new Date().toISOString();

        await env.DB.prepare(`
          INSERT INTO classrooms (id, code, title, description, subject, class_level, host_email, host_name, is_locked, status, is_deleted, created_at, updated_at, metadata_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            description = excluded.description,
            subject = excluded.subject,
            updated_at = excluded.updated_at
        `).bind(
          id, code, title, d.description || '', d.subject || '', d.classLevel || '',
          d.hostEmail || '', d.hostName || '', d.isLocked ? 1 : 0, d.status || 'scheduled',
          d.isDeleted ? 1 : 0, now, now, JSON.stringify(d)
        ).run();

        const created = await env.DB.prepare('SELECT * FROM classrooms WHERE id = ?').bind(id).first();
        return jsonResponse({ success: true, classroom: created });
      }

      // 4. DELETE /api/classrooms/:id (Tombstone)
      if (request.method === 'DELETE' && url.pathname.startsWith('/api/classrooms/')) {
        const cId = decodeURIComponent(url.pathname.replace('/api/classrooms/', '')).trim();
        const now = new Date().toISOString();

        await env.DB.prepare(`
          UPDATE classrooms SET is_deleted = 1, status = 'deleted', deleted_at = ?, updated_at = ? WHERE id = ?
        `).bind(now, now, cId).run();

        await env.DB.prepare(`
          INSERT OR REPLACE INTO classroom_tombstones (classroom_id, classroom_code, deleted_at, is_deleted)
          VALUES (?, ?, ?, 1)
        `).bind(cId, cId, now).run();

        return jsonResponse({ success: true, message: 'Classroom tombstoned successfully' });
      }

      // -------------------------------------------------------------
      // ROUTE: CLOUDFLARE R2 OBJECT STORAGE (/upload, /file/*, /download/*)
      // -------------------------------------------------------------

      // 1. Direct Binary or Base64 Upload to R2
      if (request.method === 'POST' && url.pathname === '/upload') {
        const contentType = request.headers.get('content-type') || '';
        let fileBuffer: ArrayBuffer;
        let mimeType = 'application/octet-stream';
        let fileName = 'file.bin';
        let objectKey = '';

        if (contentType.includes('application/json')) {
          const body: any = await request.json();
          fileName = body.fileName || 'file.bin';
          const fileData: string = body.fileData || '';
          objectKey = body.objectKey || body.customObjectKey || '';

          if (!fileData) {
            return jsonResponse({ error: 'fileData required' }, 400);
          }

          if (fileData.startsWith('data:')) {
            const match = fileData.match(/^data:([^;]+);base64,(.+)$/);
            if (match) {
              mimeType = match[1];
              const binaryStr = atob(match[2]);
              const bytes = new Uint8Array(binaryStr.length);
              for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);
              fileBuffer = bytes.buffer;
            } else {
              return jsonResponse({ error: 'Malformed base64 data URL' }, 400);
            }
          } else {
            const binaryStr = atob(fileData);
            const bytes = new Uint8Array(binaryStr.length);
            for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);
            fileBuffer = bytes.buffer;
          }
        } else {
          fileBuffer = await request.arrayBuffer();
          mimeType = contentType || 'application/octet-stream';
          fileName = url.searchParams.get('fileName') || 'upload.bin';
          objectKey = url.searchParams.get('key') || '';
        }

        if (fileBuffer.byteLength > 25 * 1024 * 1024) {
          return jsonResponse({ error: 'File size exceeds 25MB limit' }, 400);
        }

        if (!objectKey) {
          const cleanName = fileName.replace(/[^a-zA-Z0-9_.-]/g, '_');
          const uid = Math.random().toString(36).substring(2, 8);
          objectKey = `uploads/${Date.now()}_${uid}_${cleanName}`;
        }

        await env.STH_R2_BUCKET.put(objectKey, fileBuffer, {
          httpMetadata: { contentType: mimeType },
          customMetadata: { originalFileName: fileName, uploadedAt: new Date().toISOString() }
        });

        const downloadUrl = `/file/${objectKey}`;
        return jsonResponse({
          success: true,
          storageProvider: 'cloudflare-r2',
          objectKey,
          fileName,
          contentType: mimeType,
          size: fileBuffer.byteLength,
          downloadUrl
        });
      }

      // 2. GET /file/* or /download/* (Direct R2 Edge Delivery with Caching)
      if (request.method === 'GET' && (url.pathname.startsWith('/file/') || url.pathname.startsWith('/download/'))) {
        const isDownload = url.pathname.startsWith('/download/');
        const objectKey = url.pathname.replace(/^\/(file|download)\//, '').replace(/\.\./g, '');

        const object = await env.STH_R2_BUCKET.get(objectKey);
        if (!object) {
          return new Response('File not found in Cloudflare R2', { status: 404, headers: CORS_HEADERS });
        }

        const headers = new Headers(CORS_HEADERS);
        object.writeHttpMetadata(headers);
        headers.set('etag', object.httpEtag);
        headers.set('Cache-Control', 'public, max-age=31536000, immutable');

        if (isDownload) {
          const cleanName = objectKey.split('/').pop() || 'download';
          headers.set('Content-Disposition', `attachment; filename="${cleanName}"`);
        }

        return new Response(object.body, { headers });
      }

      // 3. DELETE /file
      if (request.method === 'DELETE' && url.pathname === '/file') {
        const body: any = await request.json().catch(() => ({}));
        const objectKey = body.objectKey || url.searchParams.get('key');
        if (!objectKey) return jsonResponse({ error: 'objectKey required' }, 400);
        await env.STH_R2_BUCKET.delete(objectKey.replace(/\.\./g, ''));
        return jsonResponse({ success: true, deletedKey: objectKey });
      }

      // Default Fallback
      return jsonResponse({
        service: 'Tonygists Smart Test Hub Cloudflare Edge Router',
        status: 'online',
        endpoints: [
          '/api/pins/validate',
          '/api/pins',
          '/api/certificates',
          '/api/classrooms',
          '/upload',
          '/file/*',
          '/health'
        ]
      });

    } catch (err: any) {
      console.error('[WORKER ERROR]', err);
      return jsonResponse({ error: err.message || 'Worker Internal Error' }, 500);
    }
  }
};
