/** The bounds of the design read's screen block. Apart from its schema, so the designer adapter loads without zod. */
export const DESIGN_SCREEN_LIMITS = {
  WARNINGS: 24,
  MESSAGE: 300,
  REASON: 300,
  /** The pocket ids that a warning names. */
  POCKET_IDS: 8,
} as const;

/**
 * How long the result of a design Apply waits for the bin designer's build of
 * it. Most builds end in seconds; this leaves room for a browser that runs the
 * 3D engine several times slower.
 */
export const APPLIED_BUILD_WAIT_MS = 60_000;
