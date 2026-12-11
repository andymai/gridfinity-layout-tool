import { describe, it, expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { colorSafeFormat, isMultiColorDesign, showsColors } from './multiColorDesign';

describe('isMultiColorDesign', () => {
  it('is false for a default design', () => {
    expect(isMultiColorDesign(DEFAULT_BIN_PARAMS)).toBe(false);
  });

  it('is true when feature colors are on', () => {
    expect(
      isMultiColorDesign({
        ...DEFAULT_BIN_PARAMS,
        featureColors: { ...DEFAULT_BIN_PARAMS.featureColors, enabled: true },
      })
    ).toBe(true);
  });
});

describe('showsColors and colorSafeFormat', () => {
  const colored = {
    ...DEFAULT_BIN_PARAMS,
    featureColors: { ...DEFAULT_BIN_PARAMS.featureColors, enabled: true, body: '#ff0000' },
  };

  it('counts zone colors only when a zone differs from the body', () => {
    expect(showsColors(DEFAULT_BIN_PARAMS)).toBe(false);
    expect(
      showsColors({
        ...DEFAULT_BIN_PARAMS,
        featureColors: { ...DEFAULT_BIN_PARAMS.featureColors, enabled: true },
      })
    ).toBe(false);
    expect(showsColors(colored)).toBe(true);
  });

  it('moves STL and STEP to 3MF for a design that shows colors, as the export dialog does', () => {
    expect(colorSafeFormat(colored, 'stl')).toBe('3mf');
    expect(colorSafeFormat(colored, 'step')).toBe('3mf');
    expect(colorSafeFormat(colored, '3mf')).toBe('3mf');
    expect(colorSafeFormat(DEFAULT_BIN_PARAMS, 'stl')).toBe('stl');
    expect(colorSafeFormat(DEFAULT_BIN_PARAMS, 'step')).toBe('step');
  });
});
