/**
 * Cloudflare Worker for Tonygists Smart Test Hub (STH) R2 File Storage
 * 
 * Provides edge-accelerated upload, download, streaming, and deletion
 * directly backed by Cloudflare R2 bucket binding without exposing credentials.
 * 
 * Deployment:
 *  npx wrangler deploy
 */

type R2Bucket = any;
type ExecutionContext = any;

export interface Env {
  // R2 Bucket binding defined in wrangler.toml
  STH_R2_BUCKET: R2Bucket;
  // Optional shared secret or API key for service-to-service validation
  R2_SECRET_KEY?: string;
  // Firebase Web API Key for verifying user tokens
  FIREBASE_API_KEY?: string;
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
  'text/plain',
  'text/csv',
  'audio/mpeg',
  'video/mp4'
]);

function getCorsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('Origin');
  const allowOrigin = origin && /^https?:\/\//.test(origin) ? origin : 'https://sth.tonygists.name.ng';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
    'Vary': 'Origin',
    'Access-Control-Max-Age': '86400'
  };
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const corsHeaders = getCorsHeaders(request);

    // 1. Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    if (!env.STH_R2_BUCKET) {
      return new Response(
        JSON.stringify({ error: 'Cloudflare R2 bucket binding (STH_R2_BUCKET) is not configured.' }),
        { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    try {
      // 2. Route: POST /upload or PUT /file (upload / replace)
      if ((request.method === 'POST' && url.pathname === '/upload') || (request.method === 'PUT' && url.pathname === '/file')) {
        const contentType = request.headers.get('content-type') || '';
        let fileBuffer: ArrayBuffer;
        let mimeType = 'application/octet-stream';
        let fileName = 'file.bin';
        let objectKey = '';
        let replaceObjectKey = '';

        if (contentType.includes('application/json')) {
          const body: any = await request.json();
          fileName = body.fileName || 'file.bin';
          const fileData: string = body.fileData || '';
          objectKey = (body.objectKey || body.customObjectKey || '').replace(/\.\./g, '').replace(/^\/+/, '');
          replaceObjectKey = String(body.replaceObjectKey || '').replace(/^\/api\/r2\/file\//, '').replace(/\.\./g, '').replace(/^\/+/, '');

          if (!fileData) {
            return new Response(JSON.stringify({ error: 'fileData required' }), {
              status: 400,
              headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });
          }

          if (fileData.startsWith('data:')) {
            const match = fileData.match(/^data:([^;]+);base64,(.+)$/);
            if (match) {
              mimeType = match[1];
              const binaryStr = atob(match[2]);
              const bytes = new Uint8Array(binaryStr.length);
              for (let i = 0; i < binaryStr.length; i++) {
                bytes[i] = binaryStr.charCodeAt(i);
              }
              fileBuffer = bytes.buffer;
            } else {
              return new Response(JSON.stringify({ error: 'Malformed base64 data URL' }), {
                status: 400,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
              });
            }
          } else {
            const binaryStr = atob(fileData);
            const bytes = new Uint8Array(binaryStr.length);
            for (let i = 0; i < binaryStr.length; i++) {
              bytes[i] = binaryStr.charCodeAt(i);
            }
            fileBuffer = bytes.buffer;
          }
        } else {
          // Direct binary upload
          fileBuffer = await request.arrayBuffer();
          mimeType = contentType || 'application/octet-stream';
          fileName = url.searchParams.get('fileName') || 'upload.bin';
          objectKey = (url.searchParams.get('key') || '').replace(/\.\./g, '').replace(/^\/+/, '');
          replaceObjectKey = (url.searchParams.get('replaceKey') || '').replace(/\.\./g, '').replace(/^\/+/, '');
        }

        // Limit size: 25MB max
        if (fileBuffer.byteLength > 25 * 1024 * 1024) {
          return new Response(JSON.stringify({ error: 'File size exceeds 25MB limit' }), {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          });
        }

        // Generate sanitized key if not provided
        if (!objectKey) {
          const cleanName = fileName.replace(/[^a-zA-Z0-9_.-]/g, '_');
          const uid = Math.random().toString(36).substring(2, 8);
          objectKey = `uploads/${Date.now()}_${uid}_${cleanName}`;
        }

        // Write directly to R2 bucket
        await env.STH_R2_BUCKET.put(objectKey, fileBuffer, {
          httpMetadata: {
            contentType: mimeType
          },
          customMetadata: {
            originalFileName: fileName,
            uploadedAt: new Date().toISOString()
          }
        });

        if (replaceObjectKey && replaceObjectKey !== objectKey) {
          await env.STH_R2_BUCKET.delete(replaceObjectKey).catch(() => {});
        }

        const downloadUrl = `/file/${objectKey}`;

        return new Response(
          JSON.stringify({
            success: true,
            storageProvider: 'cloudflare-r2',
            bucketName: 'tonygists-smart-test-hubtonygists2gmail',
            objectKey,
            fileName,
            contentType: mimeType,
            size: fileBuffer.byteLength,
            uploadedAt: new Date().toISOString(),
            downloadUrl
          }),
          {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          }
        );
      }

      // 3. Route: GET /file/* or /download/*
      if (request.method === 'GET' && (url.pathname.startsWith('/file/') || url.pathname.startsWith('/download/'))) {
        const isDownload = url.pathname.startsWith('/download/');
        const objectKey = url.pathname.replace(/^\/(file|download)\//, '').replace(/\.\./g, '').replace(/^\/+/, '');

        const object = await env.STH_R2_BUCKET.get(objectKey);
        if (!object) {
          return new Response('File not found', {
            status: 404,
            headers: corsHeaders
          });
        }

        const headers = new Headers(corsHeaders);
        object.writeHttpMetadata(headers);
        headers.set('etag', object.httpEtag);
        headers.set('Cache-Control', 'public, max-age=31536000, immutable');

        if (isDownload) {
          const cleanName = objectKey.split('/').pop() || 'download';
          headers.set('Content-Disposition', `attachment; filename="${cleanName}"`);
        }

        return new Response(object.body, { headers });
      }

      // 4. Route: DELETE /file
      if (request.method === 'DELETE' && url.pathname === '/file') {
        const authHeader = request.headers.get('Authorization') || '';
        if (!authHeader.startsWith('Bearer ')) {
          return new Response(JSON.stringify({ error: 'Authentication required' }), {
            status: 401,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          });
        }
        const body: any = await request.json().catch(() => ({}));
        const objectKey = body.objectKey || url.searchParams.get('key');
        if (!objectKey) {
          return new Response(JSON.stringify({ error: 'objectKey required' }), {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          });
        }

        await env.STH_R2_BUCKET.delete(objectKey.replace(/\.\./g, '').replace(/^\/+/, ''));
        return new Response(JSON.stringify({ success: true, deletedKey: objectKey }), {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }

      // 5. Default route
      return new Response(
        JSON.stringify({
          service: 'Tonygists Smart Test Hub R2 Storage Worker',
          bucketName: 'tonygists-smart-test-hubtonygists2gmail',
          status: 'online',
          timestamp: new Date().toISOString()
        }),
        {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        }
      );
    } catch (err: any) {
      return new Response(JSON.stringify({ error: err.message || 'Worker internal error' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }
  }
};
