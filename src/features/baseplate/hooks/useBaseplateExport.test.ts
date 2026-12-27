import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import { useBaseplatePageStore } from '../store/baseplatePageStore';
import { useBaseplateExport } from './useBaseplateExport';
import type { BaseplateTiling } from '../types/tiling';

const h = vi.hoisted(() => ({ exportBaseplate: vi.fn(), deliverExport: vi.fn() }));

vi.mock('@/shared/exportDestination/deliverExport', () => ({ deliverExport: h.deliverExport }));
vi.mock('@/shared/generation/bridge', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getActiveBridge: () => ({ exportBaseplate: h.exportBaseplate }),
  workerPoolManager: { get: () => null },
  bridgeManager: {
    engineReady: true,
    subscribe: (listener: (ready: boolean) => void) => {
      listener(true);
      return () => {};
    },
  },
}));

const tiling = (bedOverages: BaseplateTiling['bedOverages']): BaseplateTiling => ({
  isSplit: true,
  pieces: [],
  margins: [],
  cols: 2,
  rows: 1,
  colSizes: [6, 6],
  rowSizes: [4],
  totalWidthUnits: 12,
  totalDepthUnits: 4,
  bedLoads: 2,
  stackCount: 1,
  stackSeparatorThickness: 0,
  paddingReductionHint: null,
  isCustomSplit: true,
  bedOverages,
});

describe('useBaseplateExport', () => {
  beforeEach(() => {
    resetAllStores();
    useBaseplatePageStore.getState().clearPreview();
    useBaseplatePageStore.setState({
      generation: {
        ...useBaseplatePageStore.getState().generation,
        mesh: { vertices: new Float32Array([0]), error: null } as never,
      },
    });
  });

  it('is defined', () => {
    expect(useBaseplateExport).toBeDefined();
  });

  it('allows export when every piece fits the bed', () => {
    useBaseplatePageStore.getState().setTiling(tiling([]));
    const { result } = renderHook(() => useBaseplateExport());
    expect(result.current.canExport).toBe(true);
  });

  // A user-drawn seam can leave a piece larger than the bed. The preview
  // keeps rendering it (mid-edit feedback is the point) but exporting would ship
  // an STL the slicer refuses, so the button goes dead until the plan is fixed.
  it('blocks export while a proposed change shows as a preview', () => {
    useBaseplatePageStore.getState().setTiling(tiling([]));
    useBaseplatePageStore
      .getState()
      .setPreviewParams({ ...DEFAULT_BASEPLATE_PARAMS, magnetHoles: true });
    const { result } = renderHook(() => useBaseplateExport());
    expect(result.current.canExport).toBe(false);
    expect(result.current.previewShowing).toBe(true);
  });

  it('blocks export while a proposed grid shift shows as a preview', () => {
    useBaseplatePageStore.getState().setTiling(tiling([]));
    useBaseplatePageStore.getState().setPreview(null, { x: 3, y: 0 });
    const { result } = renderHook(() => useBaseplateExport());
    expect(result.current.canExport).toBe(false);
    expect(result.current.previewShowing).toBe(true);
  });

  it('blocks export while any piece exceeds the bed', () => {
    useBaseplatePageStore
      .getState()
      .setTiling(tiling([{ label: 'A1', overWidthMm: 80, overDepthMm: 0 }]));
    const { result } = renderHook(() => useBaseplateExport());
    expect(result.current.canExport).toBe(false);
  });

  it('builds a plate once more when its worker crashed', async () => {
    const crash = Object.assign(new Error('Geometry kernel crashed'), { code: 'KERNEL_CRASHED' });
    h.exportBaseplate.mockResolvedValue({ data: new ArrayBuffer(84) }).mockRejectedValueOnce(crash);
    const { result } = renderHook(() => useBaseplateExport());

    await act(async () => {
      expect(await result.current.downloadBaseplate('stl', false)).toBe(true);
    });

    expect(h.exportBaseplate).toHaveBeenCalledTimes(2);
    expect(h.deliverExport).toHaveBeenCalledOnce();
  });
});
