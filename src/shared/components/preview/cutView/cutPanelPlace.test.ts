import { describe, expect, it } from 'vitest';
import { cutPanelPlace } from './cutPanelPlace';

describe('cutPanelPlace', () => {
  it('moves the panel further in for each slider', () => {
    const places = [0, 1, 2, 3].map((n) => cutPanelPlace(false, Array(n).fill(true)).panel);
    expect(new Set(places).size).toBe(4);
  });

  it('hides the sliders at the width where the panel can no longer clear them', () => {
    for (const n of [1, 2, 3]) {
      const { panel, sliders } = cutPanelPlace(false, Array(n).fill(true));
      const [, least, right] = /@min-\[(\d+)px\]:right-(\d+)/.exec(panel) ?? [];
      expect(Number(least)).toBe(240 + Number(right) * 4 + 8);
      expect(sliders).toBe(`hidden @min-[${least}px]:contents`);
    }
  });

  it('starts lower under a bar with room for a finger', () => {
    expect(cutPanelPlace(false, [], true).panel).toContain('pointer-coarse:top-17');
    expect(cutPanelPlace(false, []).panel).not.toContain('pointer-coarse');
  });

  it('takes the place of the sliders on a phone', () => {
    expect(cutPanelPlace(true, [true])).toEqual({
      panel: 'absolute inset-x-2 bottom-2 z-30',
      sliders: 'hidden',
    });
  });
});
