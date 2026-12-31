import { describe, expect, it } from 'vitest';
import { migrateTexture, migrateWallTexture } from './paramMigrationTexture';

describe('migrateTexture', () => {
  it.each([
    [{ pattern: 'ribs' }, { pattern: 'ribs' }],
    [
      { pattern: 'ribs', scale: 0.3 },
      { pattern: 'ribs', scale: 0.3 },
    ],
    [
      { pattern: 'diamond', scale: 7 },
      { pattern: 'diamond', scale: 1 },
    ],
    [{ pattern: 'diamond', scale: NaN }, { pattern: 'diamond' }],
    [{ pattern: 'diamond', scale: 'big', extra: 1 }, { pattern: 'diamond' }],
    [{ pattern: 'waves' }, undefined],
    [null, undefined],
    ['ribs', undefined],
  ])('reads %j as %j', (raw, expected) => {
    expect(migrateTexture(raw)).toEqual(expected);
  });
});

describe('migrateWallTexture', () => {
  const all = { left: true, right: true, front: true, back: true };

  it.each([
    [
      { pattern: 'ribs', scale: 7 },
      { pattern: 'ribs', scale: 1 },
    ],
    [{ pattern: 'ribs', sides: all }, { pattern: 'ribs' }],
    [{ pattern: 'ribs', sides: 'left' }, { pattern: 'ribs' }],
    [
      { pattern: 'ribs', sides: { left: false, right: 0, top: true } },
      { pattern: 'ribs', sides: { ...all, left: false } },
    ],
    [{ pattern: 'waves', sides: all }, undefined],
    [null, undefined],
  ])('reads %j as %j', (raw, expected) => {
    expect(migrateWallTexture(raw)).toEqual(expected);
  });
});
