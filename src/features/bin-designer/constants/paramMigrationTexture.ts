import type { TextureConfig, WallTextureConfig } from '../types/texture';
import { TEXTURE_PATTERNS } from '../types/texture';
import type { WallPatternSides } from '../types/walls';

/** A stored texture in the current shape, or undefined where none can be read. */
export function migrateTexture(raw: unknown): TextureConfig | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const { pattern, scale, straightEdges } = raw as Partial<Record<keyof TextureConfig, unknown>>;
  const known = TEXTURE_PATTERNS.find((p) => p === pattern);
  if (!known) return undefined;
  const sized = typeof scale === 'number' && Number.isFinite(scale);
  return {
    pattern: known,
    ...(sized && { scale: Math.min(1, Math.max(0, scale)) }),
    ...(straightEdges === true && { straightEdges }),
  };
}

/** A side that is not off is on, and all four on is the same as no sides. */
export function migrateWallTexture(raw: unknown): WallTextureConfig | undefined {
  const texture = migrateTexture(raw);
  if (!texture) return undefined;
  const { sides } = raw as { readonly sides?: unknown };
  if (typeof sides !== 'object' || sides === null) return texture;
  const stored = sides as Partial<Record<keyof WallPatternSides, unknown>>;
  const on = {
    left: stored.left !== false,
    right: stored.right !== false,
    front: stored.front !== false,
    back: stored.back !== false,
  };
  return on.left && on.right && on.front && on.back ? texture : { ...texture, sides: on };
}
