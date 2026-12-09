import { describe, expect, it, vi } from 'vitest';
import { err, ok } from '@/core/result';
import { downscalePhoto } from '@/shared/photo';
import { originalOf, readyPhoto, toBase64 } from './askAiPhoto';

vi.mock('@/shared/photo', () => ({ downscalePhoto: vi.fn() }));

describe('a photo for Ask AI', () => {
  it('encodes the bytes as base64 in parts, for a photo past what one call can take', () => {
    const bytes = Uint8Array.from({ length: 300_001 }, (_, i) => (i * 7) % 256);
    expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
  });

  it('scales the file and keeps its base64 and size, or says why it cannot go', async () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    vi.mocked(downscalePhoto).mockResolvedValueOnce(
      ok({ bytes, size: 4, sha256: 'a'.repeat(64), width: 640, height: 480, quality: 0.9 })
    );
    const file = new Blob(['x'], { type: 'image/heic' });
    const ready = await readyPhoto(file);
    expect(ready).toEqual({ data: '/9j/2Q==', width: 640, height: 480 });
    // The page keeps the file as picked beside the photo, for a trace at its full size.
    expect(typeof ready === 'string' ? undefined : originalOf(ready)).toBe(file);
    expect(originalOf({ data: '/9j/2Q==', width: 640, height: 480 })).toBeUndefined();
    vi.mocked(downscalePhoto).mockResolvedValueOnce(err({ code: 'TOO_LARGE' }));
    expect(await readyPhoto(file)).toBe('tooLarge');
    vi.mocked(downscalePhoto).mockResolvedValueOnce(err({ code: 'UNREADABLE' }));
    expect(await readyPhoto(file)).toBe('unreadable');
    expect(await readyPhoto(new Blob(['x'], { type: 'text/plain' }))).toBe('unreadable');
    expect(downscalePhoto).toHaveBeenCalledTimes(3);
  });
});
