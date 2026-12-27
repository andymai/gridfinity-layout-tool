/**
 * Cache key utilities for the generation worker's LRU caches.
 *
 * Provides deterministic key generation so that semantically identical
 * parameters always produce the same cache key, regardless of property
 * insertion order or IEEE 754 floating-point drift.
 */

/** Character length above which keys are hashed to keep Map overhead low. */
export const KEY_HASH_THRESHOLD = 200;

/**
 * Quantize a float to 2 decimal places to eliminate IEEE 754 drift.
 *
 * Example: `quantize(0.1 + 0.2)` → `0.3`
 */
export function quantize(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * FNV-1a 32-bit hash — fast, non-cryptographic, good distribution.
 * Used internally by `compactKey` when a serialized key exceeds the threshold.
 */
function fnv1a32(str: string): number {
  let hash = 0x811c9dc5; // FNV offset basis
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193); // FNV prime
  }
  return hash >>> 0; // Ensure unsigned
}

/**
 * JSON with sorted keys and numbers quantized to 2 decimal places, so that the
 * same value always reads the same. Strings keep their quotes: a key can hold
 * text that a person typed, with any delimiter in it.
 */
export function stableSerialize(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (typeof value === 'number') return String(quantize(value));
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(',')}]`;
  const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableSerialize(item)}`).join(',')}}`;
}

/**
 * If the key exceeds `KEY_HASH_THRESHOLD` characters, replace it with
 * an FNV-1a 32-bit hex hash prefixed by `#`. Short keys pass through unchanged.
 */
export function compactKey(key: string): string {
  if (key.length > KEY_HASH_THRESHOLD) {
    return `#${fnv1a32(key).toString(16)}`;
  }
  return key;
}

/**
 * Build a versioned, pipe-delimited cache key.
 *
 * Numbers are quantized to avoid float drift; all segments are stringified. A
 * pipe inside a segment is escaped, since a segment can be a key itself: two
 * different lists of segments never give the same key.
 *
 * @example
 * buildCacheKey('v1', 'socket', 2, 3, true) → 'v1|socket|2|3|true'
 */
export function buildCacheKey(
  version: string,
  ...segments: Array<string | number | boolean>
): string {
  return [version, ...segments]
    .map((s) => (typeof s === 'number' ? String(quantize(s)) : String(s)))
    .map((s) => s.replace(/[\\|]/g, '\\$&'))
    .join('|');
}
