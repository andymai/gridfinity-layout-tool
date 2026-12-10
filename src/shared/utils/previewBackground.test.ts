import { describe, expect, it } from 'vitest';
import {
  PREVIEW_BACKGROUND_PRESETS,
  isPreviewBackground,
  parsePreviewBackgroundHex,
} from './previewBackground';

describe('isPreviewBackground', () => {
  it.each(['theme', '#ffffff', '#3d5a80'])('accepts %s', (value) => {
    expect(isPreviewBackground(value)).toBe(true);
  });

  it.each([['#FFFFFF'], ['#fff'], ['ffffff'], ['#gggggg'], ['dark'], [''], [null], [42]])(
    'refuses %s',
    (value) => {
      expect(isPreviewBackground(value)).toBe(false);
    }
  );
});

describe('parsePreviewBackgroundHex', () => {
  it.each([
    ['#3D5A80', '#3d5a80'],
    ['3d5a80', '#3d5a80'],
    ['  #abc ', '#aabbcc'],
    ['FFF', '#ffffff'],
  ])('reads %s as %s', (input, expected) => {
    expect(parsePreviewBackgroundHex(input)).toBe(expected);
  });

  it.each(['', '#12345', '#1234567', 'blue', '#xyzxyz', 'theme'])('refuses %s', (input) => {
    expect(parsePreviewBackgroundHex(input)).toBeNull();
  });
});

describe('PREVIEW_BACKGROUND_PRESETS', () => {
  it('starts with the theme default and holds only valid, distinct values', () => {
    expect(PREVIEW_BACKGROUND_PRESETS[0]?.value).toBe('theme');
    const values = PREVIEW_BACKGROUND_PRESETS.map((p) => p.value);
    expect(values.every(isPreviewBackground)).toBe(true);
    expect(new Set(values).size).toBe(values.length);
  });
});
