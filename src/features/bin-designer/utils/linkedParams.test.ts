import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import type { BinParams } from '../types';
import { linkedParams } from './linkedParams';

const meshCutout = {
  id: 'c1',
  shape: 'mesh',
  meshId: 'tool',
  x: 5,
  y: 5,
  width: 30,
  depth: 30,
  cutDepth: 10,
} as const;

describe('linkedParams', () => {
  it('keeps settings that the designer can make', () => {
    expect(linkedParams({ ...DEFAULT_BIN_PARAMS, width: 3 })?.width).toBe(3);
  });

  it('keeps the unit sizes that the designer controls can set', () => {
    const params = { ...DEFAULT_BIN_PARAMS, gridUnitMm: 100, gridUnitMmY: 150, heightUnitMm: 25 };
    expect(linkedParams(params)).toEqual(params);
  });

  it('refuses a mesh entry of the wrong kind', () => {
    const params = { ...DEFAULT_BIN_PARAMS, meshAssets: { tool: null } } as unknown as BinParams;
    expect(linkedParams(params)).toBeNull();
  });

  it('gives a low-profile design standard feet', () => {
    const base = { ...DEFAULT_BIN_PARAMS.base, lowProfile: true };
    expect(linkedParams({ ...DEFAULT_BIN_PARAMS, base })?.base).not.toHaveProperty('lowProfile');
  });

  it.each([
    ['a size past what the designer makes', { ...DEFAULT_BIN_PARAMS, width: 400 }],
    ['a grid unit past what the designer takes', { ...DEFAULT_BIN_PARAMS, gridUnitMm: 5000 }],
    ['a second grid unit past it', { ...DEFAULT_BIN_PARAMS, gridUnitMmY: 0.5 }],
    ['a height unit past it', { ...DEFAULT_BIN_PARAMS, heightUnitMm: 51 }],
    ['a height unit that is not a number', { ...DEFAULT_BIN_PARAMS, heightUnitMm: Number.NaN }],
  ])('refuses %s', (_name, params) => {
    expect(linkedParams(params)).toBeNull();
  });

  it('refuses a setting of the wrong type', () => {
    const label = { ...DEFAULT_BIN_PARAMS.label, edges: 'x' } as unknown as BinParams['label'];
    expect(linkedParams({ ...DEFAULT_BIN_PARAMS, label })).toBeNull();
  });

  it('refuses a mesh that only another device holds, and keeps one that the link carries', () => {
    const asset = { name: 'Tool', triangleCount: 12, sizeMm: { x: 30, y: 30, z: 10 } };
    const withMesh = (entry: object): BinParams =>
      ({
        ...DEFAULT_BIN_PARAMS,
        style: 'solid',
        cutouts: [meshCutout],
        meshAssets: { tool: entry },
      }) as unknown as BinParams;
    expect(linkedParams(withMesh({ ...asset, hash: 'abc', bytes: 684 }))).toBeNull();
    const inline = { ...asset, data: 'AAAA', outlines: [] };
    expect(linkedParams(withMesh(inline))?.meshAssets?.tool).toEqual(inline);
  });
});
