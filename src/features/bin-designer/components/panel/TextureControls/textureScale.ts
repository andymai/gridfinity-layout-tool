/** The stored size (0 to 1) for a percentage from the slider. Null for a value that is no number. */
export function textureScale(percent: number): number | null {
  return Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) / 100 : null;
}
