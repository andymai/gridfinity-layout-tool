import { describe, expect, it } from 'vitest';
import { migrateTexture } from './paramMigrationTexture';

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
