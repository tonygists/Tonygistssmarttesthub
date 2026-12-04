// Client-side API caching utility to prevent redundant network requests and conserve quota

interface CacheEntry<T> {
  data: T;
  timestamp: number;
}

const memoryCache = new Map<string, CacheEntry<any>>();

/**
 * Cached fetch helper for GET/POST requests or idempotent API calls.
 * @param url The endpoint URL
 * @param options Standard Fetch options
 * @param ttlMs Time-to-live in milliseconds (default: 5 minutes)
 * @param forceRefresh If true, bypasses cache and makes a fresh request
 */
export async function fetchWithCache<T = any>(
  url: string,
  options?: RequestInit,
  ttlMs = 300000, // 5 minutes default
  forceRefresh = false
): Promise<T> {
  const cacheKey = `${options?.method || 'GET'}:${url}:${JSON.stringify(options?.body || '')}`;
  const now = Date.now();

  // 1. Check in-memory cache
  if (!forceRefresh && memoryCache.has(cacheKey)) {
    const entry = memoryCache.get(cacheKey)!;
    if (now - entry.timestamp < ttlMs) {
      return entry.data;
    }
  }

  // 2. Check sessionStorage cache
  if (!forceRefresh) {
    try {
      const stored = sessionStorage.getItem(`tg_cache_${cacheKey}`);
      if (stored) {
        const parsed: CacheEntry<T> = JSON.parse(stored);
        if (now - parsed.timestamp < ttlMs) {
          memoryCache.set(cacheKey, parsed);
          return parsed.data;
        }
      }
    } catch (e) {
      // Ignore storage error
    }
  }

  // 3. Make explicit API fetch
  const response = await fetch(url, options);
  if (!response.ok) {
    throw new Error(`API request failed with status ${response.status}`);
  }

  const data: T = await response.json();

  // 4. Save into cache
  const cacheEntry: CacheEntry<T> = { data, timestamp: now };
  memoryCache.set(cacheKey, cacheEntry);
  try {
    sessionStorage.setItem(`tg_cache_${cacheKey}`, JSON.stringify(cacheEntry));
  } catch (e) {
    // SessionStorage limit exception
  }

  return data;
}

/**
 * Clear cache for a specific key pattern or all entries
 */
export function clearApiCache(urlPattern?: string) {
  if (!urlPattern) {
    memoryCache.clear();
    try {
      Object.keys(sessionStorage).forEach(key => {
        if (key.startsWith('tg_cache_')) sessionStorage.removeItem(key);
      });
    } catch (e) {}
    return;
  }

  for (const key of memoryCache.keys()) {
    if (key.includes(urlPattern)) {
      memoryCache.delete(key);
    }
  }
  try {
    Object.keys(sessionStorage).forEach(key => {
      if (key.startsWith('tg_cache_') && key.includes(urlPattern)) {
        sessionStorage.removeItem(key);
      }
    });
  } catch (e) {}
}
