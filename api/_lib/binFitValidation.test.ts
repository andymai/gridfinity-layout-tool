import { describe, expect, it } from 'vitest';

import { sanitizeBinFitFields } from './binFitValidation.js';

const taper = { profile: 'fillet', bandHeight: 12, enabled: true, flare: 3 };
const wallTaper = {
  enabled: true,
  profile: 'fillet',
  bandHeight: 9,
  left: 0,
  right: 3,
  front: 0,
  back: 0,
};
const overhang = {
  enabled: true,
  left: 4.5,
  right: 0,
  front: 0,
  back: 21,
  feet: false,
  taper: wallTaper,
};

describe('sanitizeBinFitFields', () => {
  it('keeps the overhang and its taper when the band rises past 350 mm on a tall wall', () => {
    const tall = { ...overhang, taper: { ...wallTaper, bandHeight: 400 } };
    expect(sanitizeBinFitFields({ overhang: tall })).toEqual({ overhang: tall });
  });

  it('keeps well-formed values exactly', () => {
    expect(
      sanitizeBinFitFields({
        clearanceHeight: 2,
        extendToMargin: true,
        marginTaper: taper,
        overhang,
      })
    ).toEqual({ clearanceHeight: 2, extendToMargin: true, marginTaper: taper, overhang });
  });

  it('returns nothing for a bin that carries none of them', () => {
    expect(sanitizeBinFitFields({ id: 'b', label: 'x' })).toEqual({});
  });

  it.each([
    ['a negative clearance', { clearanceHeight: -1 }],
    ['a non-finite clearance', { clearanceHeight: Number.POSITIVE_INFINITY }],
    ['a string clearance', { clearanceHeight: '2' }],
    ['a truthy non-boolean margin flag', { extendToMargin: 'yes' }],
    ['an unknown taper profile', { marginTaper: { ...taper, profile: 'bevel' } }],
    ['a taper band past the ceiling', { marginTaper: { ...taper, bandHeight: 1101 } }],
    ['a taper without a band', { marginTaper: { profile: 'chamfer' } }],
    ['an overhang side past one grid unit', { overhang: { ...overhang, back: 43 } }],
    ['a negative overhang side', { overhang: { ...overhang, left: -1 } }],
    ['an overhang missing a side', { overhang: { left: 1, right: 1, front: 1 } }],
    ['an array overhang', { overhang: [1, 1, 1, 1] }],
  ])('drops %s', (_name, bin) => {
    expect(sanitizeBinFitFields(bin)).toEqual({});
  });

  it('drops only the malformed optional parts of a taper and an overhang', () => {
    expect(
      sanitizeBinFitFields({
        marginTaper: { profile: 'chamfer', bandHeight: 8, enabled: 'no', flare: 99 },
        overhang: { left: 1, right: 2, front: 3, back: 4, enabled: 1, feet: 'true' },
      })
    ).toEqual({
      marginTaper: { profile: 'chamfer', bandHeight: 8 },
      overhang: { left: 1, right: 2, front: 3, back: 4 },
    });
  });

  it('keeps a draft margin lean, and drops a lean past 45 degrees alone', () => {
    const draft = { profile: 'draft', bandHeight: 0, enabled: true };
    expect(sanitizeBinFitFields({ marginTaper: { ...draft, angleDeg: 5 } })).toEqual({
      marginTaper: { ...draft, angleDeg: 5 },
    });
    expect(sanitizeBinFitFields({ marginTaper: { ...draft, angleDeg: 46 } })).toEqual({
      marginTaper: draft,
    });
  });

  it('keeps a false margin flag, which is how a bin turns the margin off', () => {
    expect(sanitizeBinFitFields({ extendToMargin: false })).toEqual({ extendToMargin: false });
  });

  it('keeps a half turn, and drops anything else in its place', () => {
    expect(sanitizeBinFitFields({ halfTurned: true })).toEqual({ halfTurned: true });
    expect(sanitizeBinFitFields({ halfTurned: 'yes' })).toEqual({});
  });

  it('keeps the cells of a custom shape, and drops a malformed mask alone', () => {
    const cellMask = { cols: 2, rows: 2, cells: [1, 1, 1, 0] };
    expect(sanitizeBinFitFields({ cellMask })).toEqual({ cellMask });
    expect(sanitizeBinFitFields({ cellMask: { cols: 2, rows: 2, cells: [1, 2, 1, 0] } })).toEqual(
      {}
    );
    expect(sanitizeBinFitFields({ cellMask: { cols: 2, rows: 2, cells: [1] } })).toEqual({});
    expect(sanitizeBinFitFields({ cellMask: 'L' })).toEqual({});
  });

  it('drops a malformed overhang taper and keeps the overhang under it', () => {
    const { taper: _taper, ...plain } = overhang;
    for (const taper of [
      { ...wallTaper, profile: 'bevel' },
      { ...wallTaper, right: 43 },
      { ...wallTaper, bandHeight: -1 },
      'fillet',
    ]) {
      expect(sanitizeBinFitFields({ overhang: { ...overhang, taper } })).toEqual({
        overhang: plain,
      });
    }
  });

  it('keeps a rim past one grid unit when that side’s flare accounts for it', () => {
    const flared = {
      left: 0,
      right: 60,
      front: 0,
      back: 0,
      taper: { ...wallTaper, right: 30 },
    };
    expect(sanitizeBinFitFields({ overhang: flared })).toEqual({ overhang: flared });
    expect(sanitizeBinFitFields({ overhang: { ...flared, right: 73 } })).toEqual({});
  });

  it('keeps a draft with its angles, and drops only a malformed angle set', () => {
    const draft = {
      ...wallTaper,
      profile: 'draft',
      right: 1.29,
      angleDeg: { left: 0, right: 2, front: 0, back: 0 },
    };
    const drafted = { ...overhang, right: 1.29, taper: draft };
    expect(sanitizeBinFitFields({ overhang: drafted })).toEqual({ overhang: drafted });

    const { angleDeg: _angles, ...noAngles } = draft;
    for (const angleDeg of [{ ...draft.angleDeg, right: 46 }, { left: 0 }, 'steep']) {
      expect(
        sanitizeBinFitFields({ overhang: { ...drafted, taper: { ...draft, angleDeg } } })
      ).toEqual({ overhang: { ...drafted, taper: noAngles } });
    }
  });

  it('keeps one field when its neighbour is malformed', () => {
    expect(sanitizeBinFitFields({ clearanceHeight: 1.5, overhang: { left: 'wide' } })).toEqual({
      clearanceHeight: 1.5,
    });
  });

  it('drops keys a taper or overhang does not define', () => {
    const result = sanitizeBinFitFields({
      marginTaper: { ...taper, extra: 1 },
      overhang: { ...overhang, extra: 1 },
    });
    expect(Object.keys(result.marginTaper ?? {}).sort()).toEqual(
      ['bandHeight', 'enabled', 'flare', 'profile'].sort()
    );
    expect(result.overhang).not.toHaveProperty('extra');
  });

  it('keeps the marker that lets an overhang grow a custom shape', () => {
    const marked = { ...overhang, customShape: true };
    expect(sanitizeBinFitFields({ overhang: marked })).toEqual({ overhang: marked });
  });
});
