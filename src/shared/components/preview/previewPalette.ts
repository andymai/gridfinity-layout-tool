import { THREE_COLORS, type ThreeColors } from '@/shared/hooks/useThemeEffect';
import { hexContrast } from '@/shared/utils/color';
import type { PreviewBackground } from '@/shared/utils/previewBackground';

/** How far the gradient's top and bottom move from the chosen color, toward white and black. */
const GRADIENT_SPREAD = 0.035;

function channel(hex: string, index: number): number {
  return parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);
}

function mixHex(hex: string, target: number, amount: number): string {
  let out = '#';
  for (let i = 0; i < 3; i++) {
    const c = channel(hex, i);
    out += Math.round(c + (target - c) * amount)
      .toString(16)
      .padStart(2, '0');
  }
  return out;
}

/**
 * The color that the theme backdrop shows on screen. The backdrop shader skips
 * the output color-space step, so a theme stop displays as its linear value.
 */
export function displayedThemeBackdrop(theme: ThreeColors): string {
  let out = '#';
  for (let i = 0; i < 3; i++) {
    const c = channel(theme.gradientMid, i) / 255;
    const linear = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    out += Math.round(linear * 255)
      .toString(16)
      .padStart(2, '0');
  }
  return out;
}

/** The theme palette whose labels and lines read better on this background. */
export function chromeToneFor(hex: string): 'light' | 'dark' {
  const darkInk = hexContrast(hex, THREE_COLORS.light.labelColor);
  const lightInk = hexContrast(hex, THREE_COLORS.dark.labelColor);
  return darkInk >= lightInk ? 'light' : 'dark';
}

/**
 * Scene colors for a preview drawn on `background`. The lighting fields stay
 * the theme's, so a bin keeps its true filament color on any backdrop.
 */
export function previewPalette(theme: ThreeColors, background: PreviewBackground): ThreeColors {
  if (background === 'theme') return theme;
  const chrome = THREE_COLORS[chromeToneFor(background)];
  return {
    ...theme,
    canvasBg: background,
    gradientTop: mixHex(background, 255, GRADIENT_SPREAD),
    gradientMid: background,
    gradientBottom: mixHex(background, 0, GRADIENT_SPREAD),
    labelColor: chrome.labelColor,
    lineColor: chrome.lineColor,
    lineOpacity: chrome.lineOpacity,
    footprintLine: chrome.footprintLine,
    gridLine: chrome.gridLine,
    gridLineOpacity: chrome.gridLineOpacity,
    gridEdgeOpacity: chrome.gridEdgeOpacity,
  };
}
