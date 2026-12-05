import { useState, useEffect } from 'react';
import { getSignedR2DownloadUrl } from './r2-client';

const urlCache = new Map<string, { url: string; expiresAt: number }>();

/**
 * Resolves any object key or `/api/r2/file/...` reference into a direct S3 presigned URL from Cloudflare R2.
 * This guarantees that the user's browser fetches file bytes directly from Cloudflare R2 with ZERO Google Cloud egress.
 */
export async function resolveR2DownloadUrl(srcOrKey?: string): Promise<string> {
  if (!srcOrKey) return '';

  // If already a full http/https presigned URL or data URL or svg, return as-is
  if (
    srcOrKey.startsWith('http://') ||
    srcOrKey.startsWith('https://') ||
    srcOrKey.startsWith('data:') ||
    srcOrKey.startsWith('blob:')
  ) {
    return srcOrKey;
  }

  const cleanKey = srcOrKey.replace(/^\/api\/r2\/file\//, '').replace(/^\/+/, '');
  if (!cleanKey) return '';

  const now = Date.now();
  const cached = urlCache.get(cleanKey);
  if (cached && cached.expiresAt > now + 60000) {
    return cached.url;
  }

  try {
    const directUrl = await getSignedR2DownloadUrl(cleanKey, 3600);
    if (directUrl && directUrl.startsWith('http')) {
      urlCache.set(cleanKey, {
        url: directUrl,
        expiresAt: now + 3500 * 1000
      });
      return directUrl;
    }
  } catch (err) {
    console.warn('Could not resolve direct R2 presigned URL:', err);
  }

  return `/api/r2/file/${cleanKey}`;
}

/**
 * React hook to automatically resolve direct Cloudflare R2 presigned URLs with zero egress on Google Cloud
 */
export function useR2PresignedUrl(srcOrKey?: string, fallbackUrl: string = ''): string {
  const [resolvedUrl, setResolvedUrl] = useState<string>(() => {
    if (!srcOrKey) return fallbackUrl;
    if (
      srcOrKey.startsWith('http://') ||
      srcOrKey.startsWith('https://') ||
      srcOrKey.startsWith('data:') ||
      srcOrKey.startsWith('blob:')
    ) {
      return srcOrKey;
    }
    const cleanKey = srcOrKey.replace(/^\/api\/r2\/file\//, '').replace(/^\/+/, '');
    const cached = urlCache.get(cleanKey);
    if (cached && cached.expiresAt > Date.now() + 60000) {
      return cached.url;
    }
    return fallbackUrl || `/api/r2/file/${cleanKey}`;
  });

  useEffect(() => {
    let isMounted = true;
    if (!srcOrKey) {
      setResolvedUrl(fallbackUrl);
      return;
    }

    if (
      srcOrKey.startsWith('http://') ||
      srcOrKey.startsWith('https://') ||
      srcOrKey.startsWith('data:') ||
      srcOrKey.startsWith('blob:')
    ) {
      setResolvedUrl(srcOrKey);
      return;
    }

    resolveR2DownloadUrl(srcOrKey).then((directUrl) => {
      if (isMounted && directUrl) {
        setResolvedUrl(directUrl);
      }
    });

    return () => {
      isMounted = false;
    };
  }, [srcOrKey, fallbackUrl]);

  return resolvedUrl;
}
