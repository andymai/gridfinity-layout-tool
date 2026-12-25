import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { isUntouchedDefault } from './untouchedDesign';

describe('isUntouchedDefault', () => {
  it('recognises the default params', () => {
    expect(isUntouchedDefault({ ...DEFAULT_BIN_PARAMS })).toBe(true);
  });

  it('ignores the fields that settings and the layout write', () => {
    expect(
      isUntouchedDefault({
        ...DEFAULT_BIN_PARAMS,
        nozzleSizeMm: 0.6,
        magnetAnchor: 'center',
        base: { ...DEFAULT_BIN_PARAMS.base, lowProfile: true },
      })
    ).toBe(true);
  });

  it('ignores the remembered magnet clearance until the bin has magnets', () => {
    const base = { ...DEFAULT_BIN_PARAMS.base, magnetDiameter: 6.3 };
    expect(isUntouchedDefault({ ...DEFAULT_BIN_PARAMS, base })).toBe(true);
    expect(isUntouchedDefault({ ...DEFAULT_BIN_PARAMS, base: { ...base, style: 'magnet' } })).toBe(
      false
    );
  });

  it('sees an edit to the part', () => {
    expect(isUntouchedDefault({ ...DEFAULT_BIN_PARAMS, height: 6 })).toBe(false);
    expect(
      isUntouchedDefault({
        ...DEFAULT_BIN_PARAMS,
        scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: !DEFAULT_BIN_PARAMS.scoop.enabled },
      })
    ).toBe(false);
  });
});

describe('isUntouchedDefault, for fields written without an edit', () => {
  it('ignores the layout units, as the unit sync writes them', () => {
    expect(
      isUntouchedDefault({
        ...DEFAULT_BIN_PARAMS,
        gridUnitMm: 40,
        gridUnitMmY: 41,
        heightUnitMm: 6,
        lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: false, heightUnits: 2 },
      })
    ).toBe(true);
  });

  it('ignores text defaults, which migration fills on an older design', () => {
    expect(
      isUntouchedDefault({
        ...DEFAULT_BIN_PARAMS,
        textDefaults: { ...DEFAULT_BIN_PARAMS.textDefaults, font: 'atkinson' },
      })
    ).toBe(true);
  });

  it('still sees an enabled lid as an edit', () => {
    expect(
      isUntouchedDefault({
        ...DEFAULT_BIN_PARAMS,
        lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      })
    ).toBe(false);
  });
});

describe('isUntouchedDefault, for edits outside the obvious fields', () => {
  it('sees an interior fillet as an edit', () => {
    expect(isUntouchedDefault({ ...DEFAULT_BIN_PARAMS, interiorFilletMm: 2 })).toBe(false);
  });

  it('sees any field it was not told to ignore, so a new feature counts at once', () => {
    const later = { ...DEFAULT_BIN_PARAMS, wallLabelSlots: { enabled: true } };
    expect(isUntouchedDefault(later as unknown as typeof DEFAULT_BIN_PARAMS)).toBe(false);
  });
});
