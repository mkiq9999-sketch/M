import crypto from 'crypto';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const DEFAULT_TTL_MS = 2 * 60 * 1000; // 2 minutes
const MAX_CACHE_ENTRIES = 64;

const responseCache = new Map<string, CacheEntry<unknown>>();

export function buildResponseCacheKey(parts: {
  userId: string;
  task: string;
  requestText: string;
  previousLetter: string;
  learningVersion: number;
  staffHash: string;
  vehicleCount: number;
}): string {
  const hash = crypto
    .createHash('sha256')
    .update(
      JSON.stringify([
        parts.userId,
        parts.task,
        parts.requestText.trim().replace(/\s+/g, ' '),
        parts.previousLetter.trim().slice(0, 400),
        parts.learningVersion,
        parts.staffHash,
        parts.vehicleCount,
      ]),
    )
    .digest('hex');
  return hash.slice(0, 32);
}

export function getCachedResponse<T>(key: string): T | null {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    responseCache.delete(key);
    return null;
  }
  // Refresh LRU recency
  responseCache.delete(key);
  responseCache.set(key, entry);
  return entry.value as T;
}

export function setCachedResponse<T>(key: string, value: T, ttlMs = DEFAULT_TTL_MS): void {
  if (responseCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey) responseCache.delete(oldestKey);
  }
  responseCache.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
  });
}

export function clearResponseCache(): void {
  responseCache.clear();
}
