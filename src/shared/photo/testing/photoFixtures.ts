/**
 * Real image files built byte by byte, for tests that need a JPEG or a PNG a
 * browser would open: no binary fixtures in the repo, and every byte known.
 */

import { crc32, deflateSync } from 'node:zlib';

type Rgb = readonly [number, number, number];

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(
    Array.from(type, (c) => c.charCodeAt(0)),
    4
  );
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

const concat = (parts: readonly Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

/** An 8-bit RGB PNG, each pixel the colour `at` gives it. */
export function pngFile(
  width: number,
  height: number,
  at: (x: number, y: number) => Rgb
): Uint8Array {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = new Uint8Array(height * (1 + 3 * width));
  for (let y = 0; y < height; y++) {
    const row = y * (1 + 3 * width);
    for (let x = 0; x < width; x++) rows.set(at(x, y), row + 1 + 3 * x);
  }
  return concat([
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(rows)),
    pngChunk('IEND', new Uint8Array()),
  ]);
}

const segment = (marker: number, payload: readonly number[]): number[] => {
  const length = payload.length + 2;
  return [0xff, marker, length >> 8, length & 0xff, ...payload];
};

/**
 * A baseline greyscale JPEG of a flat mid-grey picture. Every 8×8 block holds
 * only its average, so one Huffman code serves the DC and one the end of
 * block: two zero bits a block.
 */
export function jpegFile(
  width: number,
  height: number,
  extra: readonly number[][] = []
): Uint8Array {
  const blocks = Math.ceil(width / 8) * Math.ceil(height / 8);
  const scanBits = 2 * blocks;
  const scan = new Uint8Array(Math.ceil(scanBits / 8));
  // The last byte's unused bits are ones, as the standard pads them.
  const spare = scan.length * 8 - scanBits;
  if (spare > 0) scan[scan.length - 1] = (1 << spare) - 1;
  const oneCode = (tableClass: number, symbol: number) => [
    (tableClass << 4) | 0,
    1,
    ...new Array<number>(15).fill(0),
    symbol,
  ];
  return new Uint8Array([
    0xff,
    0xd8,
    ...segment(
      0xe0,
      [0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0, 0]
    ),
    ...extra.flat(),
    ...segment(0xdb, [0x00, ...new Array<number>(64).fill(1)]),
    ...segment(0xc0, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, 1, 1, 0x11, 0]),
    ...segment(0xc4, oneCode(0, 0)),
    ...segment(0xc4, oneCode(1, 0)),
    ...segment(0xda, [1, 1, 0x00, 0, 63, 0]),
    ...scan,
    0xff,
    0xd9,
  ]);
}

/** A comment segment, as an editor leaves one. */
export const commentSegment = (text: string): number[] =>
  segment(
    0xfe,
    Array.from(text, (c) => c.charCodeAt(0))
  );

/** An XMP packet segment, where a phone can write where a photo was taken. */
export const xmpSegment = (xml: string): number[] =>
  segment(0xe1, [
    ...Array.from('http://ns.adobe.com/xap/1.0/\0', (c) => c.charCodeAt(0)),
    ...Array.from(xml, (c) => c.charCodeAt(0)),
  ]);

/** An ICC profile segment: colour data the picture needs, kept. */
export const iccSegment = (): number[] =>
  segment(0xe2, [...Array.from('ICC_PROFILE\0', (c) => c.charCodeAt(0)), 1, 1, 0, 0, 0, 0]);

/**
 * An EXIF segment as a phone writes one: little-endian, the camera's make
 * first, then the orientation, then a pointer to where the photo was taken,
 * whose latitude and longitude follow.
 */
export function phoneExifSegment(orientation: number): number[] {
  const tiff: number[] = [];
  const u16 = (v: number) => tiff.push(v & 0xff, v >> 8);
  const u32 = (v: number) => tiff.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, v >>> 24);
  tiff.push(0x49, 0x49);
  u16(42);
  u32(8);
  // IFD0 at 8: three entries, then the next-IFD offset.
  const make = 8 + 2 + 3 * 12 + 4;
  const gps = make + 8;
  u16(3);
  u16(0x010f);
  u16(2);
  u32(6);
  u32(make);
  u16(0x0112);
  u16(3);
  u32(1);
  u16(orientation);
  u16(0);
  u16(0x8825);
  u16(4);
  u32(1);
  u32(gps);
  u32(0);
  tiff.push(...Array.from('Phone\0\0\0', (c) => c.charCodeAt(0)));
  // GPS IFD: latitude reference and latitude.
  const latitude = gps + 2 + 2 * 12 + 4;
  u16(2);
  u16(0x0001);
  u16(2);
  u32(2);
  tiff.push(0x4e, 0, 0, 0);
  u16(0x0002);
  u16(5);
  u32(3);
  u32(latitude);
  u32(0);
  for (const [n, d] of [
    [51, 1],
    [30, 1],
    [1234, 100],
  ]) {
    u32(n);
    u32(d);
  }
  return segment(0xe1, [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]);
}

/** Every marker in the JPEG's header, in order, up to the scan. */
export function jpegMarkers(bytes: Uint8Array): number[] {
  const markers: number[] = [];
  let at = 2;
  while (at + 3 < bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1];
    markers.push(marker);
    if (marker === 0xda) break;
    at += 2 + ((bytes[at + 2] << 8) | bytes[at + 3]);
  }
  return markers;
}

/** Whether the bytes hold this text anywhere, as a leak of metadata would. */
export function containsText(bytes: Uint8Array, text: string): boolean {
  const needle = Array.from(text, (c) => c.charCodeAt(0));
  outer: for (let i = 0; i + needle.length <= bytes.length; i++) {
    for (let k = 0; k < needle.length; k++) if (bytes[i + k] !== needle[k]) continue outer;
    return true;
  }
  return false;
}
