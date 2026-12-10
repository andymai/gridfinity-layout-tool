import { Color } from 'three';

/**
 * A uniform color for the backdrop shaders. They write no output color-space
 * step, and the theme stops were tuned through that, so a theme stop goes
 * through the sRGB decode. A picked color takes its channels as they are, so
 * it shows as picked.
 */
export function backdropColor(hex: string, picked: boolean): Color {
  if (!picked) return new Color(hex);
  const n = parseInt(hex.slice(1), 16);
  return new Color(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}
