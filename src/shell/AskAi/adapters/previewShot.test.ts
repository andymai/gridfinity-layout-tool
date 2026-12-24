import { createHash } from 'crypto';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import type { WebGLRenderer } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PICTURE_MAX_BYTES } from '@/agent/contract/previewPicture';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import {
  clearPreviewCanvas,
  setPreviewCanvas,
  setPreviewContext,
} from '@/features/bin-designer/utils/thumbnail';
import { jpegFile } from '@/shared/photo/testing/photoFixtures';
import { resetAllStores } from '@/test/testUtils';
import { markModelCut } from '@/shared/components/preview/cutView/viewAids';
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
  const { generation } = useDesignerStore.getState();
  useDesignerStore.setState({
    itemKind: 'bin',
    designName: 'Screw bin',
    generation: { ...generation, epoch: 1, builtEpoch: 1 },
  });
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

  it('shows the assistant the whole model while the view is cut', async () => {
    const seen: string[] = [];
    drawImage.mockImplementation(() => seen.push('picture'));
    const renderer = {
      localClippingEnabled: true,
      render: () => seen.push(renderer.localClippingEnabled ? 'cut' : 'whole'),
    } as unknown as WebGLRenderer;
    markModelCut(renderer, true);
    setPreviewCanvas(screen(640, 400));
    setPreviewContext(renderer, new Scene(), new PerspectiveCamera(45));
    expect((await takePreviewShot()).data).toMatchObject({ outcome: 'shown' });
    expect(seen).toEqual(['whole', 'picture', 'cut']);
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
    await expect(takePreviewShot()).rejects.toThrow('The preview gave no picture');
  });

  it('takes nothing where no view shows, and fails where a view shows but gives no JPEG', async () => {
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
    await expect(takePreviewShot()).rejects.toThrow('The preview gave no picture');
    encoded = () => {
      throw new Error('The canvas has been tainted by cross-origin data.');
    };
    await expect(takePreviewShot()).rejects.toThrow('tainted');
  });

  it('says when a build of the design has not landed', async () => {
    setPreviewCanvas(screen(800, 500));
    const { generation } = useDesignerStore.getState();
    useDesignerStore.setState({ generation: { ...generation, epoch: 3, builtEpoch: 2 } });
    expect((await takePreviewShot()).data).toMatchObject({ outcome: 'shown', building: true });
    useDesignerStore.setState({ generation: { ...generation, epoch: 3, builtEpoch: 3 } });
    expect((await takePreviewShot()).data).not.toHaveProperty('building');
    const rebuild = { ...generation, epoch: 3, builtEpoch: 3, status: 'generating' as const };
    useDesignerStore.setState({ generation: rebuild });
    expect((await takePreviewShot()).data).toMatchObject({ building: true });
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

  describe('a named view', () => {
    const camera = new PerspectiveCamera(45);
    const poses: Vector3[] = [];
    const render = vi.fn((_scene: unknown, used: PerspectiveCamera) => {
      poses.push(used.position.clone());
    });

    beforeEach(() => {
      poses.length = 0;
      render.mockClear();
      camera.position.set(100, -100, 80);
      setPreviewCanvas(screen(1600, 1000));
      setPreviewContext({ render } as unknown as WebGLRenderer, new Scene(), camera);
    });

    it("draws the bin from that camera, then puts the reader's camera back", async () => {
      const shot = await takePreviewShot('underside');
      expect(shot.data).toMatchObject({ outcome: 'shown', view: 'underside', width: 1024 });
      expect(poses[0]?.z).toBeLessThan(0);
      expect(drawImage).toHaveBeenCalledOnce();
      expect(camera.position.toArray()).toEqual([100, -100, 80]);
      expect(poses.at(-1)?.toArray()).toEqual([100, -100, 80]);
      expect((await takePreviewShot()).data).not.toHaveProperty('view');
    });

    it('holds the whole bin in a canvas narrower than tall, then puts the far plane back', async () => {
      const { params } = useDesignerStore.getState();
      useDesignerStore.setState({ params: { ...params, width: 4, depth: 1, height: 3 } });
      const { gridUnitMm, heightUnitMm } = useDesignerStore.getState().params;
      const drawn: PerspectiveCamera[] = [];
      render.mockImplementation((_scene: unknown, used: PerspectiveCamera) => {
        const copy = used.clone();
        copy.updateMatrixWorld();
        drawn.push(copy);
      });
      camera.aspect = 0.4;
      camera.far = 300;
      try {
        for (const view of ['front', 'top', 'side', 'iso', 'underside'] as const) {
          drawn.length = 0;
          expect((await takePreviewShot(view)).data).toMatchObject({ view });
          const [shot] = drawn;
          if (shot === undefined) throw new Error('no draw');
          const halfW = (4 * gridUnitMm) / 2;
          const halfD = (1 * gridUnitMm) / 2;
          for (const x of [-halfW, halfW]) {
            for (const y of [-halfD, halfD]) {
              for (const z of [0, 3 * heightUnitMm]) {
                const seen = new Vector3(x, y, z).project(shot);
                expect(Math.abs(seen.x)).toBeLessThanOrEqual(1);
                expect(Math.abs(seen.y)).toBeLessThanOrEqual(1);
                expect(Math.abs(seen.z)).toBeLessThanOrEqual(1);
              }
            }
          }
        }
        expect(camera.far).toBe(300);
      } finally {
        camera.aspect = 1;
        camera.far = 2000;
        render.mockImplementation((_scene: unknown, used: PerspectiveCamera) => {
          poses.push(used.position.clone());
        });
      }
    });

    it('puts the camera back when the draw fails', async () => {
      encoded = () => {
        throw new Error('The canvas has been tainted by cross-origin data.');
      };
      await expect(takePreviewShot('top')).rejects.toThrow('tainted');
      expect(camera.position.toArray()).toEqual([100, -100, 80]);
    });

    it('takes no named view on a phone, and the view as shown there', async () => {
      const width = window.innerWidth;
      try {
        Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
        expect(await takePreviewShot('front')).toEqual({ data: { outcome: 'noView' } });
        expect(render).not.toHaveBeenCalled();
        expect((await takePreviewShot()).data).toMatchObject({ outcome: 'shown' });
      } finally {
        Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
      }
    });
  });
});
