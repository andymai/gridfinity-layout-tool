import { describe, expect, it } from 'vitest';
import { cutPanelPlace } from './cutPanelPlace';

describe('cutPanelPlace', () => {
  it('moves the panel further in for each slider', () => {
    const places = [0, 1, 2, 3].map((n) => cutPanelPlace(false, Array(n).fill(true)));
    expect(new Set(places.map(({ className }) => className)).size).toBe(4);
    expect(places.some(({ hidesSliders }) => hidesSliders)).toBe(false);
  });

  it('takes the place of the sliders on a phone', () => {
    expect(cutPanelPlace(true, [true])).toEqual({
      className: 'absolute inset-x-2 bottom-2 z-30',
      hidesSliders: true,
    });
  });
});
