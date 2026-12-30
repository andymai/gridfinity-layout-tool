/**
 * The server's texture patterns are hand-copied from the client, since api/
 * cannot import src/ at runtime. A client pattern without this file makes every
 * synced or shared bin that uses it silently lose its texture.
 */
import { describe, expect, it } from 'vitest';

import { TEXTURE_PATTERNS, withSanitizedTextures } from './textureValidation.js';
import * as client from '@/shared/types/bin';

describe('withSanitizedTextures', () => {
  it('knows each pattern of the client', () => {
    expect([...TEXTURE_PATTERNS]).toEqual([...client.TEXTURE_PATTERNS]);
  });

  it.each([{ pattern: 'diamond' }, { pattern: 'ribs', scale: 0 }, { pattern: 'ribs', scale: 1 }])(
    'keeps %j',
    (floorTexture) => {
      expect(withSanitizedTextures({ width: 2, floorTexture })).toEqual({ width: 2, floorTexture });
    }
  );

  it.each([
    ['an unknown pattern', { pattern: 'waves' }],
    ['a size past the range', { pattern: 'ribs', scale: 1.1 }],
    ['a size that is no number', { pattern: 'ribs', scale: '1' }],
    ['an unknown field', { pattern: 'ribs', depth: 1 }],
    ['a value that is no object', 'ribs'],
  ])('drops %s and keeps the design', (_name, floorTexture) => {
    expect(withSanitizedTextures({ width: 2, floorTexture })).toEqual({ width: 2 });
  });
});
