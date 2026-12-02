/**
 * HEIC photos, as an iPhone saves them, for the browsers that cannot open
 * them (Chrome and Firefox). libheif, built to WebAssembly, turns one into a
 * JPEG that the rest of the scan reads. It loads only when such a photo comes.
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

interface Pixels {
  readonly data: Uint8ClampedArray<ArrayBuffer>;
  readonly width: number;
  readonly height: number;
}

interface HeifImage {
  get_width(): number;
  get_height(): number;
  display(target: Pixels, done: (pixels: Pixels | null) => void): void;
  free(): void;
}

interface Libheif {
  readonly HeifDecoder: new () => { decode(data: Uint8Array): HeifImage[] };
}

const isLibheif = (value: unknown): value is Libheif =>
  typeof value === 'object' && value !== null && 'HeifDecoder' in value;

let loading: Promise<Libheif> | null = null;

function libheif(): Promise<Libheif> {
  loading ??= load().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

async function load(): Promise<Libheif> {
  const [{ default: factory }, { default: wasmUrl }] = await Promise.all([
    import('libheif-js/libheif-wasm/libheif.js'),
    import('libheif-js/libheif-wasm/libheif.wasm?url'),
  ]);
  // This build compiles its WebAssembly at once, so it needs the bytes in hand.
  const response = await fetch(wasmUrl);
  if (!response.ok) throw new Error(`libheif.wasm: ${response.status}`);
  const wasmBinary = new Uint8Array(await response.arrayBuffer());
  let ready = () => {};
  const initialized = new Promise<void>((resolve) => (ready = resolve));
  const lib: unknown = factory({ wasmBinary, onRuntimeInitialized: () => ready() });
  await initialized;
  if (!isLibheif(lib)) throw new Error('libheif did not load');
  return lib;
}

/**
 * The first image of a HEIC photo as a JPEG at near full quality, or null
 * when libheif cannot read it. Its pixels carry no metadata, as any redraw.
 */
export async function heicToJpeg(blob: Blob): Promise<Blob | null> {
  const lib = await libheif();
  const images = new lib.HeifDecoder().decode(new Uint8Array(await blob.arrayBuffer()));
  const image = images.at(0);
  if (!image) return null;
  try {
    const width = image.get_width();
    const height = image.get_height();
    const pixels = await new Promise<Pixels | null>((resolve) =>
      image.display({ data: new Uint8ClampedArray(width * height * 4), width, height }, resolve)
    );
    if (!pixels) return null;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.putImageData(new ImageData(pixels.data, width, height), 0, 0);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.95));
  } finally {
    for (const each of images) each.free();
  }
}
