/**
 * Content hash over BinParams for identical-remix detection. `stableJson` makes
 * a params object that went through the server hash the same as the local copy.
 */
import type { BinParams } from '@/shared/types/bin';
import { stableJson } from '@/shared/utils/stableJson';

export function hashBinParams(params: BinParams): string {
  return hashDesignContent(params);
}

/** Same stable FNV-1a digest over any design content shape (assembly envelope + structure included). */
export function hashDesignContent(content: unknown): string {
  return fnv1a(stableJson(content));
}

/** FNV-1a string hash as unsigned 32-bit hex. */
export function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
