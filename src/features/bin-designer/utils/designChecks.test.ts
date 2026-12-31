import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { checkDesignOnBed, checkDesignOnBedMembers } from './designChecks';

describe('checkDesignOnBed', () => {
  const params = DEFAULT_BIN_PARAMS;

  it('finds nothing in the default bin', () => {
    expect(checkDesignOnBed(params, 256, 256)).toEqual([]);
  });

  it('reads the bed from its arguments, each side apart', () => {
    const long = { ...params, width: 6, depth: 2 };
    expect(checkDesignOnBed(long, 256, 256)).toEqual([]);
    expect(checkDesignOnBed(long, 180, 180)).toEqual([
      { code: 'needsSplit', severity: 'warning', mm: 180 },
    ]);
    expect(checkDesignOnBed(long, 300, 100)).toEqual([]);
    expect(checkDesignOnBed({ ...long, depth: 3 }, 300, 100)).toEqual([
      { code: 'needsSplit', severity: 'warning', mm: 300 },
    ]);
  });

  it('reports a bin that stays whole and is larger than the bed as a problem', () => {
    expect(
      checkDesignOnBed({ ...params, width: 8, depth: 8, splitToFitBed: false }, 256, 256)
    ).toEqual([{ code: 'partOverBed', severity: 'problem', mm: 256 }]);
  });

  it('names the setting that is outside its range', () => {
    expect(checkDesignOnBed({ ...params, width: 60 }, 256, 256)).toContainEqual({
      code: 'sizeOutOfRange',
      severity: 'problem',
      key: 'width',
    });
  });

  it('gives a size that is not on a step with its value and its nearest step', () => {
    const found = (sizes: Partial<typeof params>) =>
      checkDesignOnBed({ ...params, ...sizes }, 400, 400);
    const odd = { code: 'sizeOutOfRange', severity: 'problem' };
    expect(found({ width: 1.72, depth: 6.6 })).toEqual([
      { ...odd, key: 'width', value: 1.72, nearestStep: 1.5 },
      { ...odd, key: 'depth', value: 6.6, nearestStep: 6.5 },
    ]);
    expect(found({ height: 4.37505 })).toEqual([
      { ...odd, key: 'height', value: 4.37505, nearestStep: 4.3751 },
    ]);
    expect(found({ height: 4.37502 })).toEqual([
      { ...odd, key: 'height', value: 4.37502, nearestStep: 4.375 },
    ]);
    expect(found({ height: NaN })).toContainEqual({ ...odd, key: 'height' });
    const wallPattern = { ...params.wallPattern, enabled: true };
    expect(found({ width: 6.6, depth: 18, wallPattern }).slice(0, 2)).toEqual([
      { ...odd, key: 'width' },
      { ...odd, key: 'width', value: 6.6, nearestStep: 6.5 },
    ]);
  });

  it('warns of a setting that is on and prints nothing', () => {
    const slots = { ...params, wallPattern: { ...params.wallPattern, enabled: true } };
    expect(
      checkDesignOnBed({ ...slots, wallTexture: { pattern: 'diamond' } }, 256, 256)
    ).toContainEqual({ code: 'featureUnavailable', severity: 'warning', key: 'wallTexture' });
  });

  it('gives each finding no members, so a comparison keys it by its code and key', () => {
    const wide = { ...params, width: 60 };
    expect(checkDesignOnBedMembers(wide, 256, 256)).toEqual(
      checkDesignOnBed(wide, 256, 256).map((finding) => ({ finding, members: [] }))
    );
  });
});
