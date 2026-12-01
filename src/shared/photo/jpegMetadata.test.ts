import { describe, it, expect } from 'vitest';
import {
  hasJpegMetadata,
  jpegOrientation,
  jpegSize,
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
import { timeBudget } from '@/test/timeBudget';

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

describe('withoutJpegMetadata, past the first scan', () => {
  // A second scan after a comment and an EXIF segment, as a progressive JPEG
  // can carry them, then bytes after the end of the image. The scan holds a
  // stuffed 0xFF and a restart marker, which are image data, not markers.
  const first = jpegFile(32, 16);
  const scan = [0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56];
  const photo = new Uint8Array([
    ...first.subarray(0, first.length - 2),
    ...commentSegment('second scan, taken at 51.5N'),
    ...phoneExifSegment(1),
    0xff,
    0xda,
    0x00,
    0x08,
    0x01,
    0x01,
    0x00,
    0x00,
    0x3f,
    0x00,
    ...scan,
    0xff,
    0xd9,
    ...Array.from('GPS 51.5N 0.1W', (c) => c.charCodeAt(0)),
  ]);

  it('takes out metadata between scans and after the end of the image', () => {
    expect(hasJpegMetadata(photo)).toBe(true);
    const clean = withoutJpegMetadata(photo);
    if (!clean) throw new Error('not a JPEG');
    expect(hasJpegMetadata(clean)).toBe(false);
    expect(containsText(clean, '51.5N')).toBe(false);
    expect(containsText(clean, 'Exif')).toBe(false);
    // Both scans stay, byte for byte, and the image still ends at its EOI.
    expect([...clean.subarray(-scan.length - 2)]).toEqual([...scan, 0xff, 0xd9]);
    expect(clean.subarray(0, first.length - 2)).toEqual(first.subarray(0, first.length - 2));
  });

  it('reads a restart marker with fill bytes in front of it as image data', () => {
    const padded = [0x12, 0xff, 0xff, 0xff, 0xd0, 0x34, 0x56];
    const exif = phoneExifSegment(6);
    const file = new Uint8Array([
      ...first.subarray(0, first.length - 2 - 1),
      ...padded,
      0xff,
      0xd9,
    ]);
    const withExif = new Uint8Array([...file.subarray(0, 2), ...exif, ...file.subarray(2)]);
    expect(jpegOrientation(withExif)).toBe(6);
    const clean = withoutJpegMetadata(withExif);
    expect(clean).toEqual(file);
  });

  it('reads a long run of fill bytes in one pass', () => {
    // 200,000 fill bytes before a restart: a parser that looks ahead from
    // every one of them makes 2 × 10^10 steps and never finishes the test.
    const run = new Uint8Array(200_000).fill(0xff);
    const file = new Uint8Array([
      ...first.subarray(0, first.length - 2),
      ...run,
      0xd0,
      0x12,
      0xff,
      0xd9,
    ]);
    const started = performance.now();
    expect(withoutJpegMetadata(file)).toEqual(file);
    expect(performance.now() - started).toBeLessThan(timeBudget(1000));
  });

  it('counts bytes after the end of the image as metadata', () => {
    const trailing = new Uint8Array([...first, 0x47, 0x50, 0x53]);
    expect(hasJpegMetadata(first)).toBe(false);
    expect(hasJpegMetadata(trailing)).toBe(true);
    expect(withoutJpegMetadata(trailing)).toEqual(first);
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

describe('jpegSize', () => {
  it('reads the frame size from the header, after any segment, and from the header alone', () => {
    expect(jpegSize(jpegFile(1568, 1176))).toEqual({ width: 1568, height: 1176 });
    const phone = phonePhoto(6);
    expect(jpegSize(phone)).toEqual({ width: 64, height: 48 });
    expect(jpegSize(phone.subarray(0, phone.length - 20))).toEqual({ width: 64, height: 48 });
  });

  it('gives null for a file that is not a JPEG, a header cut before its frame, or a zero size', () => {
    expect(jpegSize(pngFile(4, 4, () => [0, 0, 0]))).toBeNull();
    expect(jpegSize(jpegFile(64, 48).subarray(0, 30))).toBeNull();
    expect(jpegSize(jpegFile(0, 48))).toBeNull();
    expect(jpegSize(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]))).toBeNull();
  });

  it('gives null when the image ends, or starts again, before its frame header', () => {
    const frame = jpegFile(640, 480).subarray(2);
    const after = (marker: number): Uint8Array =>
      new Uint8Array([0xff, 0xd8, 0xff, marker, ...frame]);
    expect(jpegSize(after(0xd9))).toBeNull();
    expect(jpegSize(after(0xd8))).toBeNull();
    expect(jpegSize(new Uint8Array([0xff, 0xd8, ...frame]))).toEqual({ width: 640, height: 480 });
  });

  it('gives null for a frame header without its components, or with a length that does not fit them', () => {
    const bare = [0xff, 0xd8, 0xff, 0xc0, 0x00, 0x07, 0x08, 0x00, 0x01, 0x00, 0x01];
    expect(jpegSize(new Uint8Array(bare))).toBeNull();
    const none = [0xff, 0xd8, 0xff, 0xc0, 0x00, 0x08, 0x08, 0x00, 0x01, 0x00, 0x01, 0x00];
    expect(jpegSize(new Uint8Array(none))).toBeNull();
    const short = [0xff, 0xd8, 0xff, 0xc0, 0x00, 0x08, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01];
    expect(jpegSize(new Uint8Array(short))).toBeNull();
    const cut = [...short.slice(0, 5), 0x0b, ...short.slice(6), 0x01, 0x11];
    expect(jpegSize(new Uint8Array(cut))).toBeNull();
    const whole = [...cut, 0x00];
    expect(jpegSize(new Uint8Array(whole))).toEqual({ width: 1, height: 1 });
  });
});
