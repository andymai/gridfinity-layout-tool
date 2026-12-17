import { createHash } from 'crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLayoutStore, useSelectionStore, useViewStore } from '@/core/store';
import { heightUnits, layerId } from '@/core/types';
import { clearProposedBins, showProposedBins } from '@/features/grid-editor/store/proposedBins';
import { gridPictureRef } from '@/features/grid-editor/utils/gridPicture';
import { jpegFile } from '@/shared/photo/testing/photoFixtures';
import { createTestBin, resetAllStores } from '@/test/testUtils';
import { MAX_GRID_ELEMENTS, takeLayoutShot } from './layoutShot';

const jpeg = jpegFile(1024, 512);
const data = Buffer.from(jpeg).toString('base64');
const drawImage = vi.fn();
let encoded: () => string;
let decode: () => Promise<void>;
let unregister: (() => void) | undefined;
const original = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'decode');

function grid(width: number, height: number, shown = true): HTMLElement {
  const element = document.createElement('div');
  element.innerHTML = '<div>Screws</div>';
  element.getBoundingClientRect = () => ({ width, height }) as DOMRect;
  Object.defineProperty(element, 'clientWidth', { value: shown ? width : 0 });
  Object.defineProperty(element, 'clientHeight', { value: shown ? height : 0 });
  document.body.append(element);
  unregister = gridPictureRef(element);
  return element;
}

beforeEach(() => {
  resetAllStores();
  useLayoutStore.setState((state) => ({
    layout: {
      ...state.layout,
      name: 'Kitchen drawer',
      layers: [{ id: layerId('bottom'), name: 'Bottom', height: heightUnits(3) }],
      bins: [],
    },
  }));
  useSelectionStore.setState({ activeLayerId: layerId('bottom') });
  drawImage.mockReset();
  encoded = () => `data:image/jpeg;base64,${data}`;
  decode = () => Promise.resolve();
  Object.defineProperty(HTMLImageElement.prototype, 'decode', {
    configurable: true,
    value: () => decode(),
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => ({ drawImage, fillRect: vi.fn() }) as unknown as CanvasRenderingContext2D
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => encoded());
});

afterEach(() => {
  unregister?.();
  unregister = undefined;
  clearProposedBins();
  if (original === undefined) {
    Reflect.deleteProperty(HTMLImageElement.prototype, 'decode');
  } else {
    Object.defineProperty(HTMLImageElement.prototype, 'decode', original);
  }
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('takeLayoutShot', () => {
  it('takes the grid at most 1024 px on its longest edge, and names the bytes by their hash', async () => {
    grid(1600, 800);
    const shot = await takeLayoutShot();
    expect(shot).toEqual({
      data: {
        outcome: 'shown',
        layout: 'Kitchen drawer',
        layer: { name: 'Bottom', number: 1, count: 1 },
        lowerBins: false,
        proposed: false,
        sha256: createHash('sha256').update(jpeg).digest('hex'),
        width: 1024,
        height: 512,
      },
      picture: data,
    });
  });

  it('says when ghost bins of a proposed change show on the grid, and not for a proposal that shows none', async () => {
    const element = grid(800, 400);
    showProposedBins({ bins: [], leaving: [] });
    expect((await takeLayoutShot()).data).toMatchObject({ outcome: 'shown', proposed: false });
    const ghost = document.createElement('div');
    ghost.setAttribute('data-proposed-bin', 'b1');
    element.append(ghost);
    expect((await takeLayoutShot()).data).toMatchObject({ outcome: 'shown', proposed: true });
  });

  it('names the layer that the grid shows, and the bins of the layers below it', async () => {
    grid(800, 400);
    useLayoutStore.setState((state) => ({
      layout: {
        ...state.layout,
        layers: [
          { id: layerId('bottom'), name: 'Bottom', height: heightUnits(3) },
          { id: layerId('top'), name: 'Top', height: heightUnits(2) },
        ],
        bins: [createTestBin({ layerId: layerId('bottom') })],
      },
    }));
    useSelectionStore.setState({ activeLayerId: layerId('top') });
    useViewStore.setState({ showOtherLayers: true });
    expect((await takeLayoutShot()).data).toMatchObject({
      layer: { name: 'Top', number: 2, count: 2 },
      lowerBins: true,
    });
    useViewStore.setState({ showOtherLayers: false });
    expect((await takeLayoutShot()).data).toMatchObject({ lowerBins: false });
    useViewStore.setState({ showOtherLayers: true });
    useSelectionStore.setState({ activeLayerId: layerId('bottom') });
    expect((await takeLayoutShot()).data).toMatchObject({
      layer: { name: 'Bottom', number: 1, count: 2 },
      lowerBins: false,
    });
  });

  it('copies nothing after Stop', async () => {
    grid(800, 400);
    const stop = new AbortController();
    stop.abort();
    const styles = vi.spyOn(window, 'getComputedStyle');
    await expect(takeLayoutShot(stop.signal)).rejects.toThrow();
    expect(styles).not.toHaveBeenCalled();
    expect(drawImage).not.toHaveBeenCalled();
  });

  it('takes nothing when no grid shows', async () => {
    expect(await takeLayoutShot()).toEqual({ data: { outcome: 'notShown' } });
    grid(800, 400, false);
    expect(await takeLayoutShot()).toEqual({ data: { outcome: 'notShown' } });
    expect(drawImage).not.toHaveBeenCalled();
  });

  it('takes nothing of a grid past the element cap, before it copies anything', async () => {
    const big = grid(800, 400);
    big.append(...Array.from({ length: MAX_GRID_ELEMENTS }, () => document.createElement('i')));
    const styles = vi.spyOn(window, 'getComputedStyle');
    expect(await takeLayoutShot()).toEqual({ data: { outcome: 'tooLarge' } });
    expect(styles).not.toHaveBeenCalled();
  });

  it('fails when a grid on screen does not decode, or the browser taints the canvas', async () => {
    grid(800, 400);
    decode = () => Promise.reject(new Error('EncodingError'));
    await expect(takeLayoutShot()).rejects.toThrow('EncodingError');
    decode = () => Promise.resolve();
    encoded = () => {
      throw new DOMException('Tainted canvases may not be exported.', 'SecurityError');
    };
    await expect(takeLayoutShot()).rejects.toThrow('Tainted');
    encoded = () => 'data:image/png;base64,iVBORw0KGgo=';
    await expect(takeLayoutShot()).rejects.toThrow('The grid gave no picture');
  });
});
