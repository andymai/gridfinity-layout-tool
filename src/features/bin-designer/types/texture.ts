/** Relief that a surface can carry: rows of small pyramids, or diagonal bars. */
export const TEXTURE_PATTERNS = ['diamond', 'ribs'] as const;

export type TexturePattern = (typeof TEXTURE_PATTERNS)[number];

export interface TextureConfig {
  /** `diamond` is rows of small pyramids. `ribs` is diagonal bars. */
  readonly pattern: TexturePattern;
  /** Size of the relief, from fine (0) to bold (1). Its height follows. */
  readonly scale?: number;
}

export const DEFAULT_TEXTURE_SCALE = 0.5;
