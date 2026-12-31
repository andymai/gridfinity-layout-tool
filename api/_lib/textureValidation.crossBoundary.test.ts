/**
 * The server's texture patterns are hand-copied from the client, since api/
 * cannot import src/ at runtime. A client pattern without this file makes every
 * synced or shared bin that uses it silently lose its texture.
 */
import { describe, expect, it } from 'vitest';

import { TEXTURE_PATTERNS, TEXTURE_SIDES, withSanitizedTextures } from './textureValidation.js';
import * as client from '@/shared/types/bin';

describe('withSanitizedTextures', () => {
  it('knows each pattern of the client', () => {
    expect([...TEXTURE_PATTERNS]).toEqual([...client.TEXTURE_PATTERNS]);
  });

  it.each([
    { pattern: 'diamond' },
    { pattern: 'ribs', scale: 0 },
    { pattern: 'ribs', scale: 1 },
    { pattern: 'diamond', scale: 0.5, straightEdges: true },
  ])('keeps %j', (floorTexture) => {
    expect(withSanitizedTextures({ width: 2, floorTexture })).toEqual({ width: 2, floorTexture });
  });

  it.each([
    ['an unknown pattern', { pattern: 'waves' }],
    ['a size past the range', { pattern: 'ribs', scale: 1.1 }],
    ['a size that is no number', { pattern: 'ribs', scale: '1' }],
    ['an edge setting that is no switch', { pattern: 'ribs', straightEdges: 'yes' }],
    ['an unknown field', { pattern: 'ribs', depth: 1 }],
    ['a value that is no object', 'ribs'],
  ])('drops %s and keeps the design', (_name, floorTexture) => {
    expect(withSanitizedTextures({ width: 2, floorTexture })).toEqual({ width: 2 });
  });

  it('keeps the texture of a lid, and drops a bad one without the rest of the lid', () => {
    const lid = { enabled: true, texture: { pattern: 'ribs', scale: 1 } };
    expect(withSanitizedTextures({ lid })).toEqual({ lid });
    expect(withSanitizedTextures({ lid: { ...lid, texture: { pattern: 'waves' } } })).toEqual({
      lid: { enabled: true },
    });
  });

  const sides = { left: true, right: false, front: true, back: false };

  it('keeps a wall texture, with its sides', () => {
    expect([...TEXTURE_SIDES]).toEqual([...client.WALL_PATTERN_SIDES]);
    for (const wallTexture of [
      { pattern: 'ribs' },
      { pattern: 'diamond', scale: 1, straightEdges: true, sides },
    ]) {
      expect(withSanitizedTextures({ wallTexture })).toEqual({ wallTexture });
    }
  });

  it.each([
    ['an unknown side', { ...sides, top: true }],
    ['a side that is missing', { left: true }],
    ['a side that is no switch', { ...sides, left: 1 }],
    ['sides that are no object', 'left'],
  ])('drops a wall texture with %s and keeps the design', (_name, bad) => {
    const wallTexture = { pattern: 'ribs', sides: bad };
    const floorTexture = { pattern: 'ribs' };
    expect(withSanitizedTextures({ floorTexture, wallTexture })).toEqual({ floorTexture });
  });
});
