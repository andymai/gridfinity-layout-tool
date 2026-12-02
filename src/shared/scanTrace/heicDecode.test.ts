import { describe, expect, it, vi } from 'vitest';
import { decodeHeic, type DecodeRequest } from './heicDecode';

const request: DecodeRequest = {
  url: 'https://example.test/heifer/0.10.2/heifer_wasm.js',
  bytes: new ArrayBuffer(8),
  maxEdge: 4096,
  maxPixels: 64_000_000,
};

function fakeHeifer(decode: () => unknown) {
  return { default: vi.fn(() => Promise.resolve()), decode_preview_srgb_rgba8: vi.fn(decode) };
}

describe('decodeHeic', () => {
  it('hands back the pixels with their size, and frees the decoder its image', async () => {
    const free = vi.fn();
    const rgba = new Uint8Array([1, 2, 3, 4]);
    const heifer = fakeHeifer(() => ({ width: 1, height: 1, take_rgba: () => rgba, free }));
    const load = vi.fn(() => Promise.resolve(heifer));

    const reply = await decodeHeic(request, load);

    expect(load).toHaveBeenCalledWith(request.url);
    expect(heifer.default).toHaveBeenCalledBefore(heifer.decode_preview_srgb_rgba8);
    expect(heifer.decode_preview_srgb_rgba8).toHaveBeenCalledWith(
      new Uint8Array(request.bytes),
      4096,
      64_000_000
    );
    expect(reply).toEqual({ kind: 'decoded', width: 1, height: 1, rgba: rgba.buffer });
    expect(free).toHaveBeenCalledTimes(1);
  });

  it('fails when the decoder does not load, is not heifer, or cannot read the photo', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const unreadable = fakeHeifer(() => {
      throw new Error('container: unexpected end of data');
    });

    expect(await decodeHeic(request, () => Promise.reject(new Error('offline')))).toEqual({
      kind: 'failed',
    });
    expect(await decodeHeic(request, () => Promise.resolve({}))).toEqual({ kind: 'failed' });
    expect(await decodeHeic(request, () => Promise.resolve(unreadable))).toEqual({
      kind: 'failed',
    });
    // The reason why stays in the console.
    expect(warn).toHaveBeenCalledWith(
      'heifer could not decode a HEIC photo',
      new Error('container: unexpected end of data')
    );
    warn.mockRestore();
  });
});
