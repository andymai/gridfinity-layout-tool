import { describe, expect, it } from 'vitest';
import { THREE_COLORS } from '@/shared/hooks/useThemeEffect';
import { hexContrast, relativeLuminance } from '@/shared/utils/color';
import { PREVIEW_BACKGROUND_PRESETS } from '@/shared/utils/previewBackground';
import { chromeToneFor, previewPalette } from './previewPalette';

function luminance(hex: string): number {
  const c = (i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return relativeLuminance(c(0), c(1), c(2));
}

describe('previewPalette', () => {
  it('returns the theme palette itself for the theme default', () => {
    expect(previewPalette(THREE_COLORS.dark, 'theme')).toBe(THREE_COLORS.dark);
    expect(previewPalette(THREE_COLORS.light, 'theme')).toBe(THREE_COLORS.light);
  });

  it('builds the gradient around the chosen color, lighter at the top', () => {
    const palette = previewPalette(THREE_COLORS.dark, '#3d5a80');
    expect(palette.gradientMid).toBe('#3d5a80');
    expect(palette.canvasBg).toBe('#3d5a80');
    expect(luminance(palette.gradientTop)).toBeGreaterThan(luminance('#3d5a80'));
    expect(luminance(palette.gradientBottom)).toBeLessThan(luminance('#3d5a80'));
  });

  it('keeps the gradient inside the color range at white and black', () => {
    const white = previewPalette(THREE_COLORS.dark, '#ffffff');
    expect(white.gradientTop).toBe('#ffffff');
    expect(white.gradientBottom).toMatch(/^#[0-9a-f]{6}$/);
    const black = previewPalette(THREE_COLORS.light, '#000000');
    expect(black.gradientBottom).toBe('#000000');
    expect(black.gradientTop).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('takes the labels and lines that contrast with the backdrop, in either theme', () => {
    for (const theme of [THREE_COLORS.dark, THREE_COLORS.light]) {
      expect(previewPalette(theme, '#ffffff').labelColor).toBe(THREE_COLORS.light.labelColor);
      expect(previewPalette(theme, '#0b0b0d').labelColor).toBe(THREE_COLORS.dark.labelColor);
      expect(previewPalette(theme, '#ffffff').footprintLine).toBe(THREE_COLORS.light.footprintLine);
    }
  });

  it('keeps the theme lighting, so bin colors read the same on any backdrop', () => {
    const palette = previewPalette(THREE_COLORS.dark, '#ffffff');
    expect(palette.groundBounce).toBe(THREE_COLORS.dark.groundBounce);
    expect(palette.workshopPart).toBe(THREE_COLORS.dark.workshopPart);
  });

  it('gives every preset labels with at least 4.5:1 contrast', () => {
    for (const { value } of PREVIEW_BACKGROUND_PRESETS) {
      if (value === 'theme') continue;
      const palette = previewPalette(THREE_COLORS.dark, value);
      expect(hexContrast(value, palette.labelColor)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('chromeToneFor', () => {
  it('picks dark ink for light backdrops and light ink for dark ones', () => {
    expect(chromeToneFor('#e6dccb')).toBe('light');
    expect(chromeToneFor('#34363b')).toBe('dark');
  });
});
