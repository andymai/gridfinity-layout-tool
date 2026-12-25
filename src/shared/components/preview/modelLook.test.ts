import { describe, expect, it } from 'vitest';
import { CATEGORY_COLOR_PALETTE, FILAMENT_PRESET_COLORS } from '@/core/constants';
import { hexChannels, hexContrast, linearize } from '@/shared/utils/color';
import { edgeColorOn, glowOf, liftOf, seenThrough } from './modelLook';

const BLACK = '#1f2937';

describe('edgeColorOn', () => {
  it.each([BLACK, '#000000', '#374151', '#1e3a8a'])('is light on a %s model', (color) => {
    expect(edgeColorOn(color)).toBe('#6b7484');
  });

  it.each(['#d4d8dc', '#f5f5f5', '#6b7280', '#92400e', '#3b82f6'])(
    'stays black on a %s model',
    (color) => {
      expect(edgeColorOn(color)).toBe('#000000');
    }
  );

  it('stands out from every color a model can be given', () => {
    for (const { color } of [...FILAMENT_PRESET_COLORS, ...CATEGORY_COLOR_PALETTE]) {
      expect(hexContrast(edgeColorOn(color), color), color).toBeGreaterThan(2);
    }
  });
});

describe('seenThrough', () => {
  it('mixes the model and the backdrop as the canvas blends them', () => {
    expect(seenThrough('#000000', '#ffffff')).toBe('#b3b3b3');
    expect(seenThrough('#1f2937', '#1f2937')).toBe(BLACK);
  });

  it('gives a black model dark edges on a light backdrop, and light ones on a dark one', () => {
    expect(edgeColorOn(seenThrough(BLACK, '#edecea'))).toBe('#000000');
    expect(edgeColorOn(seenThrough(BLACK, '#0a0a0f'))).not.toBe('#000000');
  });
});

describe('the light a near-black model gives off', () => {
  const light = (hex: string) => hexChannels(hex).map(linearize);

  it('has no hue, and is strongest on pure black', () => {
    const [r, g, b] = light(liftOf(BLACK));
    expect(r).toBeGreaterThan(0);
    expect([g, b]).toEqual([r, r]);
    expect(light(liftOf('#000000'))[0]).toBeGreaterThan(r);
  });

  it.each(['#d4d8dc', '#6b7280', '#92400e'])('is absent on a %s model', (color) => {
    expect(liftOf(color)).toBe('#000000');
    expect(glowOf(color, 0.08)).toBe(color);
  });

  it('is about the same at any glow intensity', () => {
    for (const intensity of [0.08, 0.02]) {
      const extra = (light(glowOf(BLACK, intensity))[0] - light(BLACK)[0]) * intensity;
      expect(extra).toBeCloseTo(light(liftOf(BLACK))[0], 2);
    }
  });
});
