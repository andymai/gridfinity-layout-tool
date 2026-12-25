import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_PREVIEW_COLOR,
  savePreviewColor,
} from '@/features/bin-designer/hooks/usePreviewColor';
import { CATEGORY_COLOR_PALETTE, FILAMENT_PRESET_COLORS } from '@/core/constants';
import { HIGHLIGHT, highlightFor, pathColorFor, splitColorFor, useHighlight } from './highlight';

const channels = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const distance = (a: string, b: string): number =>
  Math.hypot(...channels(a).map((v, i) => v - channels(b)[i]));

describe('the cutout board highlight', () => {
  afterEach(() => savePreviewColor(DEFAULT_PREVIEW_COLOR));

  it.each(['#d4d8dc', '#1f2937', '#3b82f6', '#22c55e', '#ef4444'])(
    'is the accent color on a %s bin',
    (color) => {
      expect(highlightFor(color).accent.getHexString()).toBe('f59e0b');
    }
  );

  it('follows the bin color', () => {
    const { result } = renderHook(() => useHighlight());
    expect(result.current).toBe(HIGHLIGHT);

    act(() => savePreviewColor('#f97316'));

    expect(result.current.accent.getHexString()).not.toBe(HIGHLIGHT.accent.getHexString());
    expect(result.current.handle.getHexString()).not.toBe(HIGHLIGHT.handle.getHexString());
  });

  it('hands out the same colors each time, so a memo can depend on them', () => {
    expect(highlightFor('#f97316')).toBe(highlightFor('#eab308'));
  });

  it('is easy to tell from every color a bin can be given', () => {
    for (const { color } of [...FILAMENT_PRESET_COLORS, ...CATEGORY_COLOR_PALETTE]) {
      const { accent, handle } = highlightFor(color);
      expect(distance(`#${accent.getHexString()}`, color), color).toBeGreaterThan(90);
      expect(distance(`#${handle.getHexString()}`, color), color).toBeGreaterThan(90);
    }
  });

  it('keeps a split line apart from the bin and from the selection', () => {
    for (const { color } of [...FILAMENT_PRESET_COLORS, ...CATEGORY_COLOR_PALETTE]) {
      const split = splitColorFor(color);
      expect(distance(split, color), color).toBeGreaterThan(90);
      expect(
        distance(split, `#${highlightFor(color).accent.getHexString()}`),
        color
      ).toBeGreaterThan(90);
    }
  });

  it('keeps path handles apart from the outline they sit on and from the bin', () => {
    for (const { color } of [...FILAMENT_PRESET_COLORS, ...CATEGORY_COLOR_PALETTE]) {
      const handle = `#${pathColorFor(color).getHexString()}`;
      expect(distance(handle, color), color).toBeGreaterThan(90);
      expect(
        distance(handle, `#${highlightFor(color).accent.getHexString()}`),
        color
      ).toBeGreaterThan(90);
    }
    expect(pathColorFor('#d4d8dc')).toBe(pathColorFor('#d4d8dc'));
  });
});
