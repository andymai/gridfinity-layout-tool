/**
 * HEIC photos, as an iPhone saves them, for the browsers that cannot open
 * them (Chrome and Firefox). heifer, a HEIC decoder built to WebAssembly by
 * scripts/vendor-heifer.sh, turns one into a JPEG that the rest of the scan
 * reads. It loads only when such a photo comes.
 */

/** The HEIF brands of a photo with HEVC in it. AVIF shares `mif1`, but a browser that reads AVIF never gets here. */
const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1']);

/** Whether `blob` is a HEIF photo, by its type, its name or its first bytes. */
export async function looksLikeHeic(blob: Blob): Promise<boolean> {
  if (/^image\/hei[cf]/i.test(blob.type)) return true;
  if (blob instanceof File && /\.hei[cf]$/i.test(blob.name)) return true;
  const head = new Uint8Array(await blob.slice(0, 64).arrayBuffer());
  if (head.length < 16) return false;
  const fourcc = (at: number) => String.fromCharCode(...head.subarray(at, at + 4));
  if (fourcc(4) !== 'ftyp') return false;
  // The ftyp box: its size, 'ftyp', the main brand, a version, then the compatible brands.
  const end = Math.min(head.length, new DataView(head.buffer).getUint32(0));
  if (HEIC_BRANDS.has(fourcc(8))) return true;
  for (let at = 16; at + 4 <= end; at += 4) if (HEIC_BRANDS.has(fourcc(at))) return true;
  return false;
}

/** Where scripts/vendor-heifer.sh puts the decoder; its version is in the path. */
const HEIFER = '/heifer/0.10.2/heifer_wasm.js';

/** Past this, a photo is refused rather than decoded: 64 MP holds a 48 MP iPhone photo. */
const MAX_PIXELS = 64_000_000;

interface Decoded {
  readonly width: number;
  readonly height: number;
  take_rgba(): Uint8Array<ArrayBuffer>;
  free(): void;
}

interface Heifer {
  default(): Promise<unknown>;
  decode_srgb_rgba8(bytes: Uint8Array, maxPixels: number): Decoded;
}

const isHeifer = (value: unknown): value is Heifer =>
  typeof value === 'object' && value !== null && 'default' in value && 'decode_srgb_rgba8' in value;

let loading: Promise<Heifer> | null = null;

function heifer(): Promise<Heifer> {
  loading ??= load().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

async function load(): Promise<Heifer> {
  // A file in public/, not part of the bundle. A full URL, because Vite's dev
  // server rewrites an import of a site path and will not serve public/ that way.
  const module: unknown = await import(/* @vite-ignore */ new URL(HEIFER, location.href).href);
  if (!isHeifer(module)) throw new Error('heifer did not load');
  // Finds its .wasm next to itself.
  await module.default();
  return module;
}

/**
 * The primary image of a HEIC photo as a JPEG at near full quality, or null
 * when heifer cannot read it. heifer applies the photo's crop, rotation and
 * mirror, and converts its colours to sRGB, as a browser shows them. The
 * pixels carry no metadata, as any redraw.
 */
export async function heicToJpeg(blob: Blob): Promise<Blob | null> {
  const decoder = await heifer();
  let decoded: Decoded;
  try {
    decoded = decoder.decode_srgb_rgba8(new Uint8Array(await blob.arrayBuffer()), MAX_PIXELS);
  } catch {
    return null;
  }
  try {
    const { width, height } = decoded;
    const rgba = decoded.take_rgba();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer), width, height), 0, 0);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.95));
  } finally {
    decoded.free();
  }
}
