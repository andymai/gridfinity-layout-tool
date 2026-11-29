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
  /** Where the next segment starts. */
  readonly end: number;
}

/** The segments in front of the image data, up to and not including the scan. */
function headerSegments(bytes: Uint8Array): { segments: Segment[]; scan: number } | null {
  if (!isJpeg(bytes)) return null;
  const segments: Segment[] = [];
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
    if (marker === SOS || marker === EOI) return { segments, scan: start };
    if (standalone(marker)) {
      at = start + 2;
      continue;
    }
    if (start + 3 >= bytes.length) return null;
    const length = (bytes[start + 2] << 8) | bytes[start + 3];
    const end = start + 2 + length;
    if (length < 2 || end > bytes.length) return null;
    segments.push({ marker, start, body: start + 4, end });
    at = end;
  }
  return null;
}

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
  const header = headerSegments(bytes);
  const exif = header?.segments.find((s) => isExif(bytes, s));
  if (!exif) return 1;
  const tiff = exif.body + EXIF_HEADER.length;
  return tiffOrientation(new DataView(bytes.buffer, bytes.byteOffset + tiff, exif.end - tiff));
}

/** Segments that hold metadata rather than anything the picture needs. */
const isMetadata = (marker: number): boolean =>
  marker === APP1 || marker === APP13 || marker === COM;

/**
 * The JPEG with its EXIF, XMP, IPTC and comment segments taken out, its
 * picture byte for byte the same. Null for bytes that are not a whole JPEG.
 */
export function withoutJpegMetadata(bytes: Uint8Array): Uint8Array | null {
  const header = headerSegments(bytes);
  if (!header) return null;
  const kept = header.segments.filter((s) => !isMetadata(s.marker));
  const parts = [bytes.subarray(0, 2), ...kept.map((s) => bytes.subarray(s.start, s.end))];
  parts.push(bytes.subarray(header.scan));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Whether the JPEG carries any segment `withoutJpegMetadata` takes out. */
export function hasJpegMetadata(bytes: Uint8Array): boolean {
  return headerSegments(bytes)?.segments.some((s) => isMetadata(s.marker)) ?? false;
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
