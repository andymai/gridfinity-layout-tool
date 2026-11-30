/**
 * Reading and removing the metadata a JPEG carries in front of its image
 * data, byte by byte, with no decoder: the EXIF orientation a camera writes,
 * and the segments that can hold where and when a photo was taken.
 */

const SOI = 0xd8;
const SOS = 0xda;
const EOI = 0xd9;
const APP1 = 0xe1;
const APP13 = 0xed;
const COM = 0xfe;
const ORIENTATION_TAG = 0x0112;

/** EXIF orientations 1 to 8; 1 is upright. */
export type ExifOrientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

const isJpeg = (bytes: Uint8Array): boolean =>
  bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === SOI;

/** Markers that stand alone, with no length after them. */
const standalone = (marker: number): boolean =>
  marker === 0x01 || marker === SOI || marker === EOI || (marker >= 0xd0 && marker <= 0xd7);

interface Segment {
  readonly marker: number;
  /** Where the segment's 0xFF starts. */
  readonly start: number;
  /** Where its payload starts, after the marker and the length. */
  readonly body: number;
  /** Where what follows it starts. */
  readonly end: number;
}

/** A run of the file, in order: a segment, or a scan's image data. */
type Part =
  | { readonly kind: 'segment'; readonly segment: Segment }
  | { readonly kind: 'data'; readonly start: number; readonly end: number };

/**
 * Where the scan's image data that starts at `from` ends: the first 0xFF of
 * the marker after it, or null with no marker. A stuffed 0x00 and a restart
 * marker are image data, and any run of fill bytes before either is too; each
 * byte is looked at once.
 */
function scanEnd(bytes: Uint8Array, from: number): number | null {
  let i = from;
  while (i < bytes.length) {
    if (bytes[i] !== 0xff) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < bytes.length && bytes[j] === 0xff) j++;
    if (j >= bytes.length) return null;
    if (bytes[j] !== 0x00 && !(bytes[j] >= 0xd0 && bytes[j] <= 0xd7)) return i;
    i = j + 1;
  }
  return null;
}

/**
 * Every segment and every scan's image data, from after SOI to EOI, and where
 * EOI starts. Null for bytes that are not a whole JPEG.
 */
function walk(bytes: Uint8Array): { parts: Part[]; eoi: number } | null {
  if (!isJpeg(bytes)) return null;
  const parts: Part[] = [];
  let at = 2;
  while (at + 1 < bytes.length) {
    if (bytes[at] !== 0xff) return null;
    let marker = bytes[at + 1];
    let start = at;
    // Any number of 0xFF may pad the space between segments.
    while (marker === 0xff && start + 2 < bytes.length) {
      start++;
      marker = bytes[start + 1];
    }
    if (marker === EOI) return { parts, eoi: start };
    if (standalone(marker)) {
      parts.push({ kind: 'data', start, end: start + 2 });
      at = start + 2;
      continue;
    }
    if (start + 3 >= bytes.length) return null;
    const length = (bytes[start + 2] << 8) | bytes[start + 3];
    const end = start + 2 + length;
    if (length < 2 || end > bytes.length) return null;
    parts.push({ kind: 'segment', segment: { marker, start, body: start + 4, end } });
    at = end;
    if (marker === SOS) {
      const i = scanEnd(bytes, end);
      if (i === null) return null;
      parts.push({ kind: 'data', start: end, end: i });
      at = i;
    }
  }
  return null;
}

const segmentsOf = (parts: readonly Part[]): Segment[] =>
  parts.flatMap((p) => (p.kind === 'segment' ? [p.segment] : []));

const EXIF_HEADER = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00];

function isExif(bytes: Uint8Array, s: Segment): boolean {
  return (
    s.marker === APP1 &&
    s.end - s.body >= EXIF_HEADER.length + 8 &&
    EXIF_HEADER.every((b, i) => bytes[s.body + i] === b)
  );
}

/** The orientation in a TIFF block (EXIF's body), or 1 when it holds none. */
function tiffOrientation(view: DataView): ExifOrientation {
  if (view.byteLength < 8) return 1;
  const order = view.getUint16(0);
  if (order !== 0x4949 && order !== 0x4d4d) return 1;
  const little = order === 0x4949;
  if (view.getUint16(2, little) !== 42) return 1;
  const ifd = view.getUint32(4, little);
  if (ifd + 2 > view.byteLength) return 1;
  const count = view.getUint16(ifd, little);
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > view.byteLength) return 1;
    if (view.getUint16(entry, little) !== ORIENTATION_TAG) continue;
    const value = view.getUint16(entry + 8, little);
    return value >= 1 && value <= 8 ? (value as ExifOrientation) : 1;
  }
  return 1;
}

/** The EXIF orientation a JPEG carries, or 1 for an upright one or any other file. */
export function jpegOrientation(bytes: Uint8Array): ExifOrientation {
  const stream = walk(bytes);
  const exif = stream && segmentsOf(stream.parts).find((s) => isExif(bytes, s));
  if (!exif) return 1;
  const tiff = exif.body + EXIF_HEADER.length;
  return tiffOrientation(new DataView(bytes.buffer, bytes.byteOffset + tiff, exif.end - tiff));
}

/** The frame headers: C0 to CF, but for the Huffman (C4), arithmetic (CC) and reserved (C8) tables. */
const isFrame = (marker: number): boolean =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;

/**
 * The picture's size from its frame header, read from the header alone, so
 * the first bytes of a file are enough. Null for bytes that are not a JPEG,
 * or with no frame before the scan.
 */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (!isJpeg(bytes)) return null;
  let at = 2;
  while (at + 3 < bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1];
    // An image that ends or starts again before its frame has no size of its own.
    if (marker === EOI || marker === SOI) return null;
    if (marker === 0xff || standalone(marker)) {
      at += marker === 0xff ? 1 : 2;
      continue;
    }
    if (marker === SOS) return null;
    const length = (bytes[at + 2] << 8) | bytes[at + 3];
    if (length < 2) return null;
    if (isFrame(marker)) {
      // A frame header holds its size, then one 3-byte entry for each of its
      // components, and its length says exactly that much.
      if (at + 9 >= bytes.length) return null;
      const components = bytes[at + 9];
      if (components === 0 || length !== 8 + 3 * components) return null;
      if (at + 2 + length > bytes.length) return null;
      const height = (bytes[at + 5] << 8) | bytes[at + 6];
      const width = (bytes[at + 7] << 8) | bytes[at + 8];
      return width > 0 && height > 0 ? { width, height } : null;
    }
    at += 2 + length;
  }
  return null;
}

/** Segments that hold metadata rather than anything the picture needs. */
const isMetadata = (marker: number): boolean =>
  marker === APP1 || marker === APP13 || marker === COM;

/**
 * The JPEG with its EXIF, XMP, IPTC and comment segments taken out wherever
 * they sit, and anything after the end of the image dropped, its picture byte
 * for byte the same. Null for bytes that are not a whole JPEG.
 */
export function withoutJpegMetadata(bytes: Uint8Array): Uint8Array<ArrayBuffer> | null {
  const stream = walk(bytes);
  if (!stream) return null;
  const kept = stream.parts.flatMap((p) => {
    if (p.kind === 'data') return [bytes.subarray(p.start, p.end)];
    const { marker, start, end } = p.segment;
    return isMetadata(marker) ? [] : [bytes.subarray(start, end)];
  });
  const parts = [bytes.subarray(0, 2), ...kept, bytes.subarray(stream.eoi, stream.eoi + 2)];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Whether the JPEG carries anything `withoutJpegMetadata` takes out. */
export function hasJpegMetadata(bytes: Uint8Array): boolean {
  const stream = walk(bytes);
  if (!stream) return false;
  return (
    stream.eoi + 2 < bytes.length || segmentsOf(stream.parts).some((s) => isMetadata(s.marker))
  );
}

/**
 * The JPEG with an EXIF segment that holds only `orientation`, in front of
 * every other segment. Null for bytes that are not a JPEG.
 */
export function withJpegOrientation(
  bytes: Uint8Array,
  orientation: ExifOrientation
): Uint8Array | null {
  if (!isJpeg(bytes)) return null;
  // Big-endian TIFF, one IFD with one SHORT entry and no next IFD.
  const tiff = [
    0x4d,
    0x4d,
    0x00,
    0x2a,
    0x00,
    0x00,
    0x00,
    0x08,
    0x00,
    0x01,
    0x01,
    0x12,
    0x00,
    0x03,
    0x00,
    0x00,
    0x00,
    0x01,
    0x00,
    orientation,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
  ];
  const payload = [...EXIF_HEADER, ...tiff];
  const length = payload.length + 2;
  const segment = [0xff, APP1, length >> 8, length & 0xff, ...payload];
  const out = new Uint8Array(bytes.length + segment.length);
  out.set(bytes.subarray(0, 2), 0);
  out.set(segment, 2);
  out.set(bytes.subarray(2), 2 + segment.length);
  return out;
}
