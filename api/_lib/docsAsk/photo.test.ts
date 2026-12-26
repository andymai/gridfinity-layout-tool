import { createHash } from 'crypto';
import { describe, expect, it } from 'vitest';
import { jpegFile, pngFile } from '../../../src/shared/photo/testing/photoFixtures.js';
import { MAX_PHOTO_TOKENS, photoNoteText, photoSchema, photoTokens, readPhoto } from './photo.js';

const base64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');
const sent = (bytes: Uint8Array) => ({ mediaType: 'image/jpeg' as const, data: base64(bytes) });

describe('a photo from the panel', () => {
  it('reads a JPEG to its hash and size, from the bytes and not from the client', () => {
    const bytes = jpegFile(1568, 1176);
    expect(readPhoto(sent(bytes))).toEqual({
      sha256: createHash('sha256').update(bytes).digest('hex'),
      width: 1568,
      height: 1176,
      data: base64(bytes),
    });
  });

  it('refuses another type, bad base64, a file past the size limit and a long edge past the cap', () => {
    expect(photoSchema.safeParse({ ...sent(jpegFile(8, 8)), mediaType: 'image/png' }).success).toBe(
      false
    );
    expect(photoSchema.safeParse({ mediaType: 'image/jpeg', data: 'a b=' }).success).toBe(false);
    expect(
      photoSchema.safeParse({ mediaType: 'image/jpeg', data: 'A'.repeat(2_000_004) }).success
    ).toBe(false);
    expect(photoSchema.safeParse({ ...sent(jpegFile(8, 8)), name: 'x' }).success).toBe(false);
    expect(
      readPhoto({ mediaType: 'image/jpeg', data: base64(jpegFile(8, 8)).slice(0, -1) })
    ).toBeNull();
    expect(readPhoto(sent(pngFile(8, 8, () => [0, 0, 0])))).toBeNull();
    expect(readPhoto(sent(jpegFile(1569, 100)))).toBeNull();
    expect(readPhoto(sent(jpegFile(100, 1569)))).toBeNull();
    const big = new Uint8Array(1_500_001);
    big.set(jpegFile(8, 8));
    expect(readPhoto(sent(big))).toBeNull();
    expect(readPhoto({ mediaType: 'image/jpeg', data: '' })).toBeNull();
  });

  it('prices a photo by its pixels, as the API does, and words its note from its size', () => {
    expect(photoTokens({ width: 1568, height: 1176 })).toBe(Math.ceil((1568 * 1176) / 750));
    expect(MAX_PHOTO_TOKENS).toBe(Math.ceil((1568 * 1568) / 750));
    expect(photoNoteText({ width: 640, height: 480 })).toMatch(/photo, 640 × 480 px.*see_photo/);
  });
});
