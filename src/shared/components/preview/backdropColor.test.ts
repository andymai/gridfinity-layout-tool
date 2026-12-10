import { describe, expect, it } from 'vitest';
import { LinearSRGBColorSpace } from 'three';
import { THREE_COLORS } from '@/shared/hooks/useThemeEffect';
import { backdropColor } from './backdropColor';
import { displayedThemeBackdrop } from './previewPalette';

// The shader writes its uniform straight to the screen, so the uniform's raw
// channels, read without a conversion, are the color that shows.
const shown = (hex: string, picked: boolean) =>
  `#${backdropColor(hex, picked).getHexString(LinearSRGBColorSpace)}`;

describe('backdropColor', () => {
  it('shows a picked color as picked', () => {
    for (const hex of ['#3d5a80', '#e6dccb', '#8c8f94', '#ffffff', '#0b0b0d']) {
      expect(shown(hex, true)).toBe(hex);
    }
  });

  it('keeps the darker look that the theme stops were tuned for', () => {
    expect(shown('#ffffff', false)).toBe('#ffffff');
    expect(shown('#808080', false)).toBe('#373737');
  });

  it('agrees with the swatch that stands for the theme backdrop', () => {
    for (const theme of [THREE_COLORS.dark, THREE_COLORS.light]) {
      expect(displayedThemeBackdrop(theme)).toBe(shown(theme.gradientMid, false));
    }
  });
});
