import { describe, it, expect } from 'vitest';
import { CATEGORY_COLOR_PALETTE, FILAMENT_PRESET_COLORS } from '@/core/constants';
import { getContrastColor, getBinPatternColor } from '@/shared/utils';
import { SCENE_HIGHLIGHT, sceneHighlight } from './color';

describe('getContrastColor', () => {
  describe('light backgrounds should return dark text', () => {
    it('returns dark text for white', () => {
      expect(getContrastColor('#ffffff')).toBe('var(--text-on-light)');
    });

    it('returns dark text for light gray', () => {
      expect(getContrastColor('#cccccc')).toBe('var(--text-on-light)');
    });

    it('returns dark text for light yellow', () => {
      expect(getContrastColor('#ffff00')).toBe('var(--text-on-light)');
    });

    it('returns dark text for light cyan', () => {
      expect(getContrastColor('#00ffff')).toBe('var(--text-on-light)');
    });
  });

  describe('dark backgrounds should return light text', () => {
    it('returns light text for black', () => {
      expect(getContrastColor('#000000')).toBe('var(--text-on-dark)');
    });

    it('returns light text for dark gray', () => {
      expect(getContrastColor('#333333')).toBe('var(--text-on-dark)');
    });

    it('returns light text for dark blue', () => {
      expect(getContrastColor('#000080')).toBe('var(--text-on-dark)');
    });

    it('returns light text for dark red', () => {
      expect(getContrastColor('#800000')).toBe('var(--text-on-dark)');
    });
  });

  describe('edge cases', () => {
    it('handles hex without # prefix', () => {
      expect(getContrastColor('ffffff')).toBe('var(--text-on-light)');
      expect(getContrastColor('000000')).toBe('var(--text-on-dark)');
    });

    it('handles mid-gray (boundary case)', () => {
      // RGB 128,128,128 has luminance ~0.502 (slightly above 0.5)
      // Luminance = (0.299*128 + 0.587*128 + 0.114*128) / 255 ≈ 0.502
      const result = getContrastColor('#808080');
      // Since luminance > 0.5, it returns dark text for light background
      expect(result).toBe('var(--text-on-light)');
    });

    it('handles primary colors', () => {
      // Pure red: luminance = 0.299 * 255 / 255 = 0.299 (dark)
      expect(getContrastColor('#ff0000')).toBe('var(--text-on-dark)');
      // Pure green: luminance = 0.587 * 255 / 255 = 0.587 (light)
      expect(getContrastColor('#00ff00')).toBe('var(--text-on-light)');
      // Pure blue: luminance = 0.114 * 255 / 255 = 0.114 (dark)
      expect(getContrastColor('#0000ff')).toBe('var(--text-on-dark)');
    });

    it('handles 3-char hex colors', () => {
      // #fff should be treated as #ffffff (white → dark text)
      expect(getContrastColor('#fff')).toBe('var(--text-on-light)');
      // #000 should be treated as #000000 (black → light text)
      expect(getContrastColor('#000')).toBe('var(--text-on-dark)');
      // #f00 should be treated as #ff0000 (red → light text)
      expect(getContrastColor('#f00')).toBe('var(--text-on-dark)');
    });
  });
});

describe('getBinPatternColor', () => {
  it('uses dark ink on light fills so the texture stays visible', () => {
    expect(getBinPatternColor('#ffffff')).toBe('rgba(0, 0, 0, 0.42)');
    expect(getBinPatternColor('#ffff00')).toBe('rgba(0, 0, 0, 0.42)'); // yellow reads as light
  });

  it('uses light ink on dark fills', () => {
    expect(getBinPatternColor('#000000')).toBe('rgba(255, 255, 255, 0.48)');
    expect(getBinPatternColor('#0000ff')).toBe('rgba(255, 255, 255, 0.48)'); // blue reads as dark
  });

  it('handles 3-char hex colors', () => {
    expect(getBinPatternColor('#fff')).toBe('rgba(0, 0, 0, 0.42)');
    expect(getBinPatternColor('#000')).toBe('rgba(255, 255, 255, 0.48)');
  });
});

describe('sceneHighlight', () => {
  const isMoved = (hex: string): boolean => sceneHighlight(hex) !== SCENE_HIGHLIGHT;

  it.each(['#3b82f6', '#0ea5e9', '#06b6d4', '#1e3a8a'])('moves off blue on a %s model', (color) => {
    expect(isMoved(color)).toBe(true);
  });

  it.each(['#d4d8dc', '#f5f5f5', '#6b7280', '#1f2937', '#a855f7', '#22c55e', '#ef4444', '#f97316'])(
    'stays blue on a %s model',
    (color) => {
      expect(isMoved(color)).toBe(false);
    }
  );

  it('is easy to tell from every color a bin can be given', () => {
    const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    for (const { color } of [...FILAMENT_PRESET_COLORS, ...CATEGORY_COLOR_PALETTE]) {
      const other = channels(color);
      const distance = Math.hypot(...channels(sceneHighlight(color)).map((v, i) => v - other[i]));
      expect(distance, color).toBeGreaterThan(90);
    }
  });
});
