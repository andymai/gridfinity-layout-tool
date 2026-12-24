/**
 * The body color of the 3D preview, for the preview itself, the ghosts in it
 * and the 2D widgets that match it. It lives in localStorage. Other tabs hear
 * of a change through the storage event, which the tab that wrote it never gets.
 */

import { isHighlightLost, relativeLuminance, sceneHighlight } from '@/shared/utils/color';
import { useEffect, useState } from 'react';

const PREVIEW_COLOR_KEY = 'gridfinity-designer-preview-color';
const PREVIEW_COLOR_EVENT = 'preview-color-change';
export const DEFAULT_PREVIEW_COLOR = '#d4d8dc';

/** A color that storage did not take. It lasts as long as the page. */
let unsaved: string | null = null;

/** localStorage throws in private browsing and in sandboxed frames. */
export function readPreviewColor(): string {
  if (typeof window === 'undefined') return DEFAULT_PREVIEW_COLOR;
  if (unsaved !== null) return unsaved;
  try {
    return localStorage.getItem(PREVIEW_COLOR_KEY) ?? DEFAULT_PREVIEW_COLOR;
  } catch {
    return DEFAULT_PREVIEW_COLOR;
  }
}

export function savePreviewColor(color: string): void {
  try {
    localStorage.setItem(PREVIEW_COLOR_KEY, color);
    unsaved = null;
  } catch {
    unsaved = color;
  }
  window.dispatchEvent(new CustomEvent(PREVIEW_COLOR_EVENT, { detail: color }));
}

export function usePreviewColor(): string {
  const [color, setColor] = useState(readPreviewColor);

  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === PREVIEW_COLOR_KEY) {
        unsaved = null;
        setColor(e.newValue ?? DEFAULT_PREVIEW_COLOR);
      }
    };
    const handleColorChange = (e: CustomEvent<string>) => setColor(e.detail);
    window.addEventListener('storage', handleStorage);
    window.addEventListener(PREVIEW_COLOR_EVENT, handleColorChange as EventListener);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(PREVIEW_COLOR_EVENT, handleColorChange as EventListener);
    };
  }, []);

  return color;
}

export function useSceneHighlight(): string {
  return sceneHighlight(usePreviewColor());
}

/** `data-drawing` value for a 2D drawing filled with the preview color. */
export function drawingTone(previewColor: string): '' | 'on-blue' {
  return isHighlightLost(previewColor) ? 'on-blue' : '';
}

/** Convert hex color to HSL components. */
function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;

  if (max === min) return { h: 0, s: 0, l };

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;

  return { h: h * 360, s: s * 100, l: l * 100 };
}

/** Border color = preview color darkened by 25% luminance. */
export function getPreviewBorderColor(previewColor: string): string {
  const { h, s, l } = hexToHsl(previewColor);
  const borderL = Math.max(10, l - 25);
  return `hsl(${h}, ${s}%, ${borderL}%)`;
}

/**
 * Readable text color for a label drawn ON a compartment fill. The fill is the
 * filament/preview color (any hue or lightness), so a theme-fixed text color
 * can land white-on-white or black-on-black. Pick dark or light by the fill's
 * perceptual luminance instead — hue-aware, so bright yellow gets dark text.
 */
export function getContrastingTextColor(previewColor: string): string {
  const channel = (start: number): number =>
    parseInt(previewColor.slice(start, start + 2), 16) / 255;
  const luminance = relativeLuminance(channel(1), channel(3), channel(5));
  return luminance > 0.4 ? 'hsl(0, 0%, 13%)' : 'hsl(0, 0%, 98%)';
}

/**
 * Compartment fill color: preview color with a small per-id lightness
 * offset (±3%) so adjacent compartments are visually distinguishable
 * without breaking the unified palette.
 */
export function getCompartmentFill(id: number, previewColor: string): string {
  const { h, s, l } = hexToHsl(previewColor);
  const offset = ((id % 3) - 1) * 3;
  const adjustedL = Math.max(10, Math.min(95, l + offset));
  return `hsl(${h}, ${s}%, ${adjustedL}%)`;
}
