import { describe, expect, it } from 'vitest';
import { CATEGORY_COLOR_PALETTE, FILAMENT_PRESET_COLORS } from '@/core/constants';
import { SCENE_HIGHLIGHT, sceneHighlight } from './sceneHighlight';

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

  it('stands out from the body when every highlight clashes with some part', () => {
    const [blue, amber, pink, green] = ['#3b82f6', '#f97316', '#d946ef', '#22c55e'];
    expect(sceneHighlight(blue, amber, pink, green)).toBe(sceneHighlight(blue, amber, pink));
    expect(sceneHighlight(blue, amber, pink, green)).not.toBe(SCENE_HIGHLIGHT);
    expect(sceneHighlight(pink, blue, amber)).not.toBe(pink);
    expect(sceneHighlight(amber, green, green, blue)).toBe(sceneHighlight(amber, green, blue));
  });
});
