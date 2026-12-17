import { createHash } from 'crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PICTURE_MAX_BYTES } from '@/agent/contract/previewPicture';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import { clearPreviewCanvas, setPreviewCanvas } from '@/features/bin-designer/utils/thumbnail';
import { jpegFile } from '@/shared/photo/testing/photoFixtures';
import { resetAllStores } from '@/test/testUtils';
import { takePreviewShot } from './previewShot';

const jpeg = jpegFile(1024, 640);
const data = Buffer.from(jpeg).toString('base64');
const drawImage = vi.fn();
let encoded: (type?: string, quality?: unknown) => string;

function screen(width: number, height: number, shown = true): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  Object.defineProperty(canvas, 'clientWidth', { value: shown ? width : 0 });
  Object.defineProperty(canvas, 'clientHeight', { value: shown ? height : 0 });
  document.body.append(canvas);
  return canvas;
}

beforeEach(() => {
  resetAllStores();
  useDesignerStore.setState({ itemKind: 'bin', designName: 'Screw bin' });
  drawImage.mockReset();
  encoded = () => `data:image/jpeg;base64,${data}`;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => ({ drawImage }) as unknown as CanvasRenderingContext2D
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(
    (type?: string, quality?: unknown) => encoded(type, quality)
  );
});

afterEach(() => {
  clearPreviewCanvas();
  document.body.replaceChildren();
  useDesignPreviewStore.setState({ session: null });
  vi.restoreAllMocks();
});

describe('takePreviewShot', () => {
  it('takes the whole view at most 1024 px on its longest edge, and names the bytes by their hash', async () => {
    const view = screen(1600, 1000);
    setPreviewCanvas(view);
    const shot = await takePreviewShot();
    expect(drawImage).toHaveBeenCalledWith(view, 0, 0, 1024, 640);
    expect(shot).toEqual({
      data: {
        outcome: 'shown',
        design: 'Screw bin',
        sha256: createHash('sha256').update(jpeg).digest('hex'),
        width: 1024,
        height: 640,
      },
      picture: data,
    });
  });

  it('keeps a small view at its own size', async () => {
    setPreviewCanvas(screen(640, 400));
    const shot = await takePreviewShot();
    expect(shot.data).toMatchObject({ outcome: 'shown', width: 640, height: 400 });
  });

  it('lowers the quality to fit the size cap, and takes nothing past it', async () => {
    setPreviewCanvas(screen(1600, 1000));
    const big = 'A'.repeat(Math.ceil((PICTURE_MAX_BYTES * 4) / 3) + 4);
    const qualities: unknown[] = [];
    encoded = (_type, quality) => {
      qualities.push(quality);
      return `data:image/jpeg;base64,${quality === 0.5 ? data : big}`;
    };
    expect((await takePreviewShot()).data).toMatchObject({ outcome: 'shown' });
    expect(qualities).toEqual([0.85, 0.7, 0.5]);
    encoded = () => `data:image/jpeg;base64,${big}`;
    expect(await takePreviewShot()).toEqual({ data: { outcome: 'notShown' } });
  });

  it('takes nothing where no view shows, or where the browser gives no JPEG', async () => {
    expect(await takePreviewShot()).toEqual({ data: { outcome: 'notShown' } });
    // A hidden canvas keeps its last frame, which the reader does not see.
    setPreviewCanvas(screen(800, 500, false));
    expect(await takePreviewShot()).toEqual({ data: { outcome: 'notShown' } });
    setPreviewCanvas(document.createElement('canvas'));
    expect(await takePreviewShot()).toEqual({ data: { outcome: 'notShown' } });
    setPreviewCanvas(screen(0, 0));
    expect(await takePreviewShot()).toEqual({ data: { outcome: 'notShown' } });
    setPreviewCanvas(screen(800, 500));
    encoded = () => 'data:image/png;base64,iVBORw0KGgo=';
    expect(await takePreviewShot()).toEqual({ data: { outcome: 'notShown' } });
    encoded = () => {
      throw new Error('The canvas has been tainted by cross-origin data.');
    };
    expect(await takePreviewShot()).toEqual({ data: { outcome: 'notShown' } });
  });

  it('takes nothing while a proposal shows, or outside a bin design', async () => {
    setPreviewCanvas(screen(800, 500));
    useDesignPreviewStore.setState({ session: {} as never });
    expect(await takePreviewShot()).toEqual({ data: { outcome: 'previewing' } });
    useDesignPreviewStore.setState({ session: null });
    useDesignerStore.setState({ itemKind: 'toolRack' });
    expect(await takePreviewShot()).toEqual({ data: { outcome: 'noDesign' } });
    expect(drawImage).not.toHaveBeenCalled();
  });
});
