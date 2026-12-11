/**
 * Canonical list of wall pattern types — the single source the union type,
 * the persisted-value allowlist (VALID_WALL_PATTERNS), the registry and the
 * Ask AI design read all derive from, so a new pattern can't ship in the
 * picker while migration still coerces its saved designs back to honeycomb.
 */
export const WALL_PATTERN_TYPES = [
  'honeycomb',
  'round',
  'diamond',
  'triangle',
  'slots',
  'mitsukude',
  'goma',
  'asanoha',
  'sakura',
  'rindo',
  'mikado',
  'tsumiishi-kikko',
] as const;

/**
 * Kumiko wrapped-lattice pattern types — built by the perimeter-wrap pipeline
 * (continuous lattice around all four walls and corners) rather than the
 * per-wall stamp pipeline. Drives UI grouping and generation-cost budgeting.
 */
export const KUMIKO_PATTERN_TYPES = [
  'mitsukude',
  'goma',
  'asanoha',
  'sakura',
  'rindo',
  'mikado',
  'tsumiishi-kikko',
] as const satisfies readonly (typeof WALL_PATTERN_TYPES)[number][];
