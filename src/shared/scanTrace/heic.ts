/**
 * HEIC photos, as an iPhone saves them, for the browsers that cannot open
 * them (Chrome and Firefox). heifer, a HEIC decoder built to WebAssembly by
 * scripts/vendor-heifer.sh, turns one into a JPEG that the rest of the scan
 * reads. It loads only when such a photo comes.
 */

import type { DecodeReply, DecodeRequest } from './heicDecode';

/** The HEIF brands of a photo with HEVC in it. AVIF shares `mif1`, but a browser that reads AVIF never gets here. */
const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1']);

/** Some systems give a HEIC photo no type, so its name has to count too. */
export const hasHeicName = (name: string): boolean => /\.hei[cf]$/i.test(name);

/** Whether `blob` is a HEIF photo, by its type, its name or its first bytes. */
export async function looksLikeHeic(blob: Blob): Promise<boolean> {
  if (/^image\/hei[cf]/i.test(blob.type)) return true;
  if (blob instanceof File && hasHeicName(blob.name)) return true;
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

/**
 * The longest side the decode keeps. The scan never uses more: the server
 * takes at most 4096 px, and the device traces a smaller copy.
 */
const MAX_EDGE = 4096;

/** An image that is not a grid is decoded whole first, and refused past this. */
const MAX_PIXELS = 64_000_000;

/**
 * Past this, a decode has stalled. A 48 MP photo takes about 1.3 s in
 * Chromium, and Firefox runs WebAssembly several times slower.
 */
const DECODE_TIMEOUT_MS = 60_000;

/**
 * The decoder's URL. A full URL, because Vite's dev server rewrites an import
 * of a site path and will not serve public/ that way.
 */
export const heiferUrl = (base: string): string => new URL(HEIFER, base).href;

/**
 * Decodes in a worker of its own, ended after the photo. A WebAssembly memory
 * never shrinks, so only an ended worker gives back what a large photo took,
 * and the page stays responsive meanwhile.
 */
function decodeInWorker(bytes: ArrayBuffer): Promise<DecodeReply> {
  return new Promise((resolve) => {
    const worker = new Worker(new URL('./heic.worker.ts', import.meta.url), { type: 'module' });
    const settle = (reply: DecodeReply) => {
      clearTimeout(timer);
      worker.terminate();
      resolve(reply);
    };
    const timer = setTimeout(() => settle({ kind: 'failed' }), DECODE_TIMEOUT_MS);
    worker.onmessage = (event: MessageEvent<DecodeReply>) => settle(event.data);
    worker.onerror = () => settle({ kind: 'failed' });
    worker.onmessageerror = () => settle({ kind: 'failed' });
    const request: DecodeRequest = {
      url: heiferUrl(location.href),
      bytes,
      maxEdge: MAX_EDGE,
      maxPixels: MAX_PIXELS,
    };
    worker.postMessage(request, { transfer: [bytes] });
  });
}

/**
 * The primary image of a HEIC photo as a JPEG at near full quality, at most
 * `MAX_EDGE` on its long side, or null when heifer cannot read it. heifer
 * applies the photo's crop, rotation and mirror, and converts its colours to
 * sRGB, as a browser shows them. The pixels carry no metadata, as any redraw.
 */
export async function heicToJpeg(blob: Blob): Promise<Blob | null> {
  const reply = await decodeInWorker(await blob.arrayBuffer());
  if (reply.kind !== 'decoded') return null;
  const { width, height, rgba } = reply;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.95));
}
