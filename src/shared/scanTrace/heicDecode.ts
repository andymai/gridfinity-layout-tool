/** The worker side of a HEIC decode, apart from the worker so a test can run it. */

/** One decoded photo, as heifer's WebAssembly hands it over. */
interface Decoded {
  readonly width: number;
  readonly height: number;
  take_rgba(): Uint8Array<ArrayBuffer>;
  free(): void;
}

/** heifer's exports, as scripts/vendor-heifer.sh builds them. */
interface Heifer {
  default(): Promise<unknown>;
  decode_preview_srgb_rgba8(bytes: Uint8Array, maxEdge: number, maxPixels: number): Decoded;
}

const isHeifer = (value: unknown): value is Heifer =>
  typeof value === 'object' &&
  value !== null &&
  'default' in value &&
  'decode_preview_srgb_rgba8' in value;

export interface DecodeRequest {
  readonly url: string;
  readonly bytes: ArrayBuffer;
  readonly maxEdge: number;
  readonly maxPixels: number;
}

export type DecodeReply =
  | {
      readonly kind: 'decoded';
      readonly width: number;
      readonly height: number;
      readonly rgba: ArrayBuffer;
    }
  | { readonly kind: 'failed' };

/** Loads heifer from `request.url` and decodes the photo; any failure is `failed`. */
export async function decodeHeic(
  request: DecodeRequest,
  load: (url: string) => Promise<unknown>
): Promise<DecodeReply> {
  try {
    const module = await load(request.url);
    if (!isHeifer(module)) return { kind: 'failed' };
    // Finds its .wasm next to itself.
    await module.default();
    const decoded = module.decode_preview_srgb_rgba8(
      new Uint8Array(request.bytes),
      request.maxEdge,
      request.maxPixels
    );
    try {
      const { width, height } = decoded;
      return { kind: 'decoded', width, height, rgba: decoded.take_rgba().buffer };
    } finally {
      decoded.free();
    }
  } catch (error) {
    // The scan shows only that the photo could not be read; the reason stays here.
    console.warn('heifer could not decode a HEIC photo', error);
    return { kind: 'failed' };
  }
}
