/**
 * Marks what is selected, being edited or proposed in a 3D scene. Fixed, not the
 * accent, so it reads the same on every backdrop and never as part of the model.
 */
export const SCENE_HIGHLIGHT = '#3b82f6';
export const SCENE_HIGHLIGHT_ON_BLUE = '#f59e0b';
/** For a mark that crosses both a blue part and an amber one. */
export const SCENE_HIGHLIGHT_ON_BOTH = '#d946ef';

/** Hue in degrees, or null for a color too gray to have one. */
function hueOf(hexColor: string): number | null {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hexColor.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const chroma = max - Math.min(r, g, b);
  if (chroma < 0.25) return null;
  if (max === r) return (60 * ((g - b) / chroma) + 360) % 360;
  return max === g ? 120 + (60 * (b - r)) / chroma : 240 + (60 * (r - g)) / chroma;
}

export function hasHueBetween(hexColor: string, from: number, to: number): boolean {
  const hue = hueOf(hexColor);
  return hue !== null && hue > from && hue < to;
}

/** Whether the scene highlight would disappear against a model of this color. */
export function isHighlightLost(modelColor: string): boolean {
  return hasHueBetween(modelColor, 185, 250);
}

/** A highlight that none of the colors it is drawn over would swallow. */
export function sceneHighlight(...under: readonly string[]): string {
  if (!under.some(isHighlightLost)) return SCENE_HIGHLIGHT;
  return under.some((color) => hasHueBetween(color, 15, 65))
    ? SCENE_HIGHLIGHT_ON_BOTH
    : SCENE_HIGHLIGHT_ON_BLUE;
}

/**
 * Text color options for bin labels based on background luminance.
 */
export interface BinTextColors {
  primary: string; // Main text (label or dimensions)
  secondary: string; // Muted text (secondary info)
  shadow: string; // Subtle text-shadow for depth
}

/**
 * Calculate relative luminance of a hex color.
 */
function getLuminance(hexColor: string): number {
  let hex = hexColor.replace('#', '');
  // Expand 3-char hex to 6-char (#abc → aabbcc)
  if (hex.length === 3) {
    hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
  }
  const r = parseInt(hex.substring(0, 2), 16);
  const g = parseInt(hex.substring(2, 4), 16);
  const b = parseInt(hex.substring(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/**
 * Calculate optimal text color based on background luminance.
 * Returns a CSS variable for light or dark text.
 */
export function getContrastColor(hexColor: string): string {
  return getLuminance(hexColor) > 0.5 ? 'var(--text-on-light)' : 'var(--text-on-dark)';
}

/**
 * Pattern stroke color for the category-pattern overlay, chosen to stay visible
 * on top of the bin fill: a translucent dark ink on light fills, light ink on
 * dark fills. Alpha is kept moderate so the pattern reads as texture without
 * obscuring labels.
 */
export function getBinPatternColor(hexColor: string): string {
  return getLuminance(hexColor) > 0.5 ? 'rgba(0, 0, 0, 0.42)' : 'rgba(255, 255, 255, 0.48)';
}

/**
 * Get adaptive text colors for bin labels.
 * Returns softer colors with primary/secondary/shadow variants.
 */
export function getBinTextColors(hexColor: string): BinTextColors {
  const isLight = getLuminance(hexColor) > 0.5;

  if (isLight) {
    return {
      primary: 'var(--text-on-light)',
      secondary: 'var(--text-on-light-muted)',
      shadow: 'rgba(255, 255, 255, 0.25)',
    };
  } else {
    return {
      primary: 'var(--text-on-dark)',
      secondary: 'var(--text-on-dark-muted)',
      shadow: 'rgba(0, 0, 0, 0.35)',
    };
  }
}

/** Per-channel sRGB (0..1) to linear, for WCAG relative luminance. */
function linearize(channel: number): number {
  return channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
}

/** WCAG relative luminance of an sRGB triple in [0, 1]. */
export function relativeLuminance(r: number, g: number, b: number): number {
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

/** WCAG contrast ratio between two relative luminances (order-independent). */
export function luminanceContrast(l1: number, l2: number): number {
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

/** WCAG contrast ratio between two `#rgb` / `#rrggbb` colours. */
export function hexContrast(a: string, b: string): number {
  const lum = (hexColor: string): number => {
    let hex = hexColor.replace('#', '');
    if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    const channel = (i: number): number => parseInt(hex.substring(i, i + 2), 16) / 255;
    return relativeLuminance(channel(0), channel(2), channel(4));
  };
  return luminanceContrast(lum(a), lum(b));
}
