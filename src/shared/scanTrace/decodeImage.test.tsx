import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeImageToCanvas, decodedPhoto } from './decodeImage';

const heic = vi.hoisted(() => ({ looksLikeHeic: vi.fn(), heicToJpeg: vi.fn() }));
vi.mock('./heic', () => heic);

const bitmap = { width: 4032, height: 3024, close: vi.fn() };
const createImageBitmap = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('createImageBitmap', createImageBitmap);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('decodeImageToCanvas', () => {
  it('decodes a photo the browser reads, and keeps it as given', async () => {
    const photo = new Blob(['jpeg'], { type: 'image/jpeg' });
    createImageBitmap.mockResolvedValue(bitmap);

    const canvas = await decodeImageToCanvas(photo);

    expect(decodedPhoto(canvas)).toEqual({ blob: photo, width: 4032, height: 3024 });
    expect(heic.looksLikeHeic).not.toHaveBeenCalled();
  });

  it('reads a HEIC photo this browser cannot, as a JPEG that the scan then keeps', async () => {
    const photo = new File(['heic'], 'IMG_4890.heic');
    const jpeg = new Blob(['jpeg'], { type: 'image/jpeg' });
    createImageBitmap.mockRejectedValueOnce(new DOMException('bad', 'InvalidStateError'));
    createImageBitmap.mockResolvedValueOnce(bitmap);
    heic.looksLikeHeic.mockResolvedValue(true);
    heic.heicToJpeg.mockResolvedValue(jpeg);

    const canvas = await decodeImageToCanvas(photo);

    expect(heic.heicToJpeg).toHaveBeenCalledWith(photo);
    expect(createImageBitmap).toHaveBeenLastCalledWith(jpeg, { imageOrientation: 'from-image' });
    expect(decodedPhoto(canvas)?.blob).toBe(jpeg);
  });

  it.each([
    ['a photo that is not HEIC', false, null],
    ['a HEIC photo that libheif cannot read either', true, null],
  ])('gives up on %s with the browser error', async (_, isHeic, jpeg) => {
    const failure = new DOMException('bad', 'InvalidStateError');
    createImageBitmap.mockRejectedValue(failure);
    heic.looksLikeHeic.mockResolvedValue(isHeic);
    heic.heicToJpeg.mockResolvedValue(jpeg);

    await expect(decodeImageToCanvas(new Blob(['x']))).rejects.toBe(failure);
  });
});
