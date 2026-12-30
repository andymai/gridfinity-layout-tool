import type { TextureConfig } from '../types/texture';
import { TEXTURE_PATTERNS } from '../types/texture';

/** A stored texture in the current shape, or undefined where none can be read. */
export function migrateTexture(raw: unknown): TextureConfig | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const { pattern, scale } = raw as { readonly pattern?: unknown; readonly scale?: unknown };
  const known = TEXTURE_PATTERNS.find((p) => p === pattern);
  if (!known) return undefined;
  if (typeof scale !== 'number' || !Number.isFinite(scale)) return { pattern: known };
  return { pattern: known, scale: Math.min(1, Math.max(0, scale)) };
}
