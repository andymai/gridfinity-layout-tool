import { describe, it, expect } from 'vitest';
import {
  hasJpegMetadata,
  jpegOrientation,
  withJpegOrientation,
  withoutJpegMetadata,
} from './jpegMetadata';
import {
  commentSegment,
  containsText,
  iccSegment,
  jpegFile,
  jpegMarkers,
  phoneExifSegment,
  pngFile,
  xmpSegment,
} from './testing/photoFixtures';

const phonePhoto = (orientation: number) =>
  jpegFile(64, 48, [
    phoneExifSegment(orientation),
    xmpSegment('<x:xmpmeta><exif:GPSLatitude>51,30N</exif:GPSLatitude></x:xmpmeta>'),
    iccSegment(),
    commentSegment('taken at home'),
  ]);

describe('jpegOrientation', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('reads orientation %i from a phone’s EXIF', (o) => {
    expect(jpegOrientation(phonePhoto(o))).toBe(o);
  });

  it('reads a JPEG with no EXIF, a PNG and an out-of-range value as upright', () => {
    expect(jpegOrientation(jpegFile(16, 16))).toBe(1);
    expect(jpegOrientation(pngFile(4, 4, () => [0, 0, 0]))).toBe(1);
    expect(jpegOrientation(phonePhoto(9))).toBe(1);
    expect(jpegOrientation(new Uint8Array([0xff, 0xd8, 0xff]))).toBe(1);
  });
});

describe('withoutJpegMetadata', () => {
  it('takes out EXIF, XMP and comments and keeps the picture and its colour profile', () => {
    const photo = phonePhoto(6);
    const clean = withoutJpegMetadata(photo);
    if (!clean) throw new Error('not a JPEG');
    expect(jpegMarkers(photo)).toEqual([
      0xe0, 0xe1, 0xe1, 0xe2, 0xfe, 0xdb, 0xc0, 0xc4, 0xc4, 0xda,
    ]);
    expect(jpegMarkers(clean)).toEqual([0xe0, 0xe2, 0xdb, 0xc0, 0xc4, 0xc4, 0xda]);
    expect(containsText(photo, 'Phone')).toBe(true);
    for (const leak of ['Phone', 'Exif', 'GPSLatitude', 'taken at home']) {
      expect(containsText(clean, leak)).toBe(false);
    }
    expect(hasJpegMetadata(photo)).toBe(true);
    expect(hasJpegMetadata(clean)).toBe(false);
    // The scan and everything after it is untouched.
    const scanAt = (bytes: Uint8Array) =>
      bytes.findIndex((b, i) => b === 0xff && bytes[i + 1] === 0xda);
    expect(clean.subarray(scanAt(clean))).toEqual(photo.subarray(scanAt(photo)));
    expect(jpegOrientation(clean)).toBe(1);
  });

  it('gives a JPEG with nothing to take out back the same', () => {
    const plain = jpegFile(32, 32);
    expect(withoutJpegMetadata(plain)).toEqual(plain);
  });

  it('refuses bytes that are not a whole JPEG', () => {
    expect(withoutJpegMetadata(pngFile(2, 2, () => [1, 2, 3]))).toBeNull();
    expect(withoutJpegMetadata(jpegFile(16, 16).subarray(0, 30))).toBeNull();
  });
});

describe('withJpegOrientation', () => {
  it('writes an orientation that reads back, in front of the other segments', () => {
    const turned = withJpegOrientation(jpegFile(16, 8), 6);
    if (!turned) throw new Error('not a JPEG');
    expect(jpegOrientation(turned)).toBe(6);
    expect(jpegMarkers(turned)[0]).toBe(0xe1);
    expect(withoutJpegMetadata(turned)).toEqual(jpegFile(16, 8));
  });
});
