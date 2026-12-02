import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasHeicName, heicToJpeg, heiferUrl, looksLikeHeic } from './heic';

/** An ISO BMFF file head: an ftyp box with `main` and the `compatible` brands, then `extra` bytes. */
function ftyp(main: string, compatible: string[], extra = 16): Uint8Array<ArrayBuffer> {
  const size = 16 + compatible.length * 4;
  const bytes = new Uint8Array(size + extra);
  new DataView(bytes.buffer).setUint32(0, size);
  const put = (at: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) bytes[at + i] = text.charCodeAt(i);
  };
  put(4, 'ftyp');
  put(8, main);
  compatible.forEach((brand, i) => put(16 + i * 4, brand));
  // A brand past the box, which is not the file's.
  put(size + 4, 'heic');
  return bytes;
}

describe('hasHeicName', () => {
  it.each([['IMG_4890.HEIC'], ['photo.heif'], ['a.HeIc']])('knows %s', (name) => {
    expect(hasHeicName(name)).toBe(true);
  });

  it.each([['photo.jpg'], ['heic.png'], ['photo.heic.txt']])('leaves %s', (name) => {
    expect(hasHeicName(name)).toBe(false);
  });
});

describe('heiferUrl', () => {
  it('finds the decoder from the site root, wherever the page is', () => {
    expect(heiferUrl('https://example.test/designer')).toBe(
      'https://example.test/heifer/0.10.2/heifer_wasm.js'
    );
  });
});

describe('looksLikeHeic', () => {
  it.each([['image/heic'], ['image/heif'], ['image/HEIC']])(
    'knows a photo typed %s',
    async (type) => {
      expect(await looksLikeHeic(new Blob(['x'], { type }))).toBe(true);
    }
  );

  it('knows a photo by its name when the system gives it no type', async () => {
    expect(await looksLikeHeic(new File(['x'], 'IMG_4890.HEIC'))).toBe(true);
  });

  it('knows an iPhone photo by its main brand, or by a compatible one', async () => {
    expect(await looksLikeHeic(new Blob([ftyp('heic', ['mif1', 'heic'])]))).toBe(true);
    expect(await looksLikeHeic(new Blob([ftyp('abcd', ['isom', 'msf1'])]))).toBe(true);
  });

  it('reads no brand past the ftyp box', async () => {
    expect(await looksLikeHeic(new Blob([ftyp('isom', ['iso2', 'mp41'])]))).toBe(false);
  });

  it.each([
    ['a JPEG', [0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1]],
    ['a PNG', [0x89, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]],
    ['a few bytes', [0, 0, 0]],
  ])('takes %s for what it is', async (_, bytes) => {
    expect(await looksLikeHeic(new Blob([new Uint8Array(bytes)], { type: '' }))).toBe(false);
  });
});

describe('heicToJpeg', () => {
  /** A worker that takes the photo and never answers, unless a test makes it. */
  class SilentWorker {
    static last: SilentWorker | null = null;
    onmessage: ((event: MessageEvent) => void) | null = null;
    onerror: (() => void) | null = null;
    onmessageerror: (() => void) | null = null;
    readonly terminate = vi.fn();
    constructor() {
      SilentWorker.last = this;
    }
    postMessage(): void {}
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const start = () => {
    SilentWorker.last = null;
    vi.stubGlobal('Worker', SilentWorker);
    vi.stubGlobal('location', { href: 'https://example.test/designer' });
    return heicToJpeg(new Blob(['heic']));
  };

  it('gives up on a worker that never answers, and ends it', async () => {
    vi.useFakeTimers();
    const jpeg = start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await jpeg).toBeNull();
    expect(SilentWorker.last?.terminate).toHaveBeenCalledTimes(1);
  });

  it('gives up on a reply the page cannot read', async () => {
    const jpeg = start();
    await vi.waitFor(() => expect(SilentWorker.last?.onmessageerror).toBeTypeOf('function'));
    SilentWorker.last?.onmessageerror?.();
    expect(await jpeg).toBeNull();
  });
});
