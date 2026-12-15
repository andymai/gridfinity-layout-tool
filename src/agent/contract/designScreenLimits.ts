/** The bounds of the design read's screen block. Apart from its schema, so the designer adapter loads without zod. */
export const DESIGN_SCREEN_LIMITS = {
  WARNINGS: 24,
  LOCKED: 24,
  MESSAGE: 300,
  REASON: 200,
  KEY: 64,
  BLOCKERS: 8,
} as const;
