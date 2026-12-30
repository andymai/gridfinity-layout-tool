/**
 * The bridge here cancels the request in flight for a new one, as the real one
 * does. The storage and both queues are the real ones.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import type * as Three from 'three';
import type * as Bridge from '@/shared/generation/bridge';
import { binId } from '@/core/types';
import { useLinkedDesignMeshes } from '@/shared/hooks/useLinkedDesignMeshes';
import { createTestBin, expectOk, resetAllStores } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { saveDesign } from '../storage';
import { registerDesign } from '../store';
import type { BinParams, SavedDesign } from '../types';
import { runThumbnailBatch } from './thumbnailBatch';

const engine = vi.hoisted(() => ({
  /** The width names a design. */
  asked: [] as number[],
  cancelled: [] as number[],
  failing: null as number | null,
  inFlight: null as { width: number; reject: (error: Error) => void } | null,
}));

vi.mock('@/shared/generation/bridge', async (importOriginal) => {
  const generateImmediate = ({ width }: BinParams): Promise<unknown> => {
    if (engine.inFlight) {
      engine.cancelled.push(engine.inFlight.width);
      engine.inFlight.reject(new Error('Generation cancelled'));
    }
    engine.asked.push(width);
    return new Promise((resolve, reject) => {
      const own = { width, reject };
      engine.inFlight = own;
      setTimeout(() => {
        if (engine.inFlight !== own) return;
        engine.inFlight = null;
        if (width === engine.failing) reject(new Error('Generation timed out'));
        const vertices = new Float32Array(9);
        resolve({ mesh: { vertices, normals: vertices, indices: [], edgeVertices: [] } });
      }, 5);
    });
  };
  return {
    ...(await importOriginal<typeof Bridge>()),
    bridgeManager: { acquire: () => Promise.resolve({ generateImmediate }), release: vi.fn() },
  };
});

vi.mock('three', async (importOriginal) => ({
  ...(await importOriginal<typeof Three>()),
  WebGLRenderer: vi.fn(function () {
    return { render: vi.fn(), setSize: vi.fn(), dispose: vi.fn(), forceContextLoss: vi.fn() };
  }),
}));

async function store(...sizes: Partial<BinParams>[]) {
  const designs: SavedDesign[] = [];
  for (const size of sizes) {
    const params = { ...DEFAULT_BIN_PARAMS, ...size };
    const unsaved = { name: 'Bin', params, thumbnail: null, exportFileNameConfig: null };
    const saved = expectOk(await saveDesign(unsaved));
    designs.push(saved);
    registerDesign(saved);
  }
  const bins = designs.map(({ id }) => createTestBin({ id: binId(id), linkedDesignId: id }));
  return { designs, bins };
}

describe('pictures and 3D models at the same time', () => {
  beforeEach(() => {
    resetAllStores();
    Object.assign(engine, { asked: [], cancelled: [], failing: null, inFlight: null });
    HTMLCanvasElement.prototype.toDataURL = () => 'data:image/webp;base64,NEW';
  });

  it('makes every picture and every model, the lowest time limit first', async () => {
    const floorPattern = { enabled: true, pattern: 'round', scale: 0.5 } as const;
    const { designs, bins } = await store(
      { width: 5, depth: 5, floorPattern },
      { width: 4, height: 6 },
      { width: 3, height: 3 },
      { width: 2, height: 3 }
    );

    const { result } = renderHook(() => useLinkedDesignMeshes(bins));
    const summary = await runThumbnailBatch(designs, new AbortController().signal);
    await waitFor(() => expect(result.current.size).toBe(4));

    expect(engine.cancelled).toEqual([]);
    expect(summary).toMatchObject({ regenerated: 4, failed: 0 });
    expect([...new Set(engine.asked)]).toEqual([3, 2, 4, 5]);
  });

  it('gives the bridge back after a time limit, and after the 3D view closes', async () => {
    engine.failing = 6;
    const { designs, bins } = await store({ width: 6, height: 2 }, { width: 7, height: 2 });

    const { unmount } = renderHook(() => useLinkedDesignMeshes(bins));
    await waitFor(() => expect(engine.asked).toContain(6));
    unmount();
    const summary = await runThumbnailBatch(designs, new AbortController().signal);

    expect(summary).toMatchObject({ regenerated: 1, failed: 1 });
    await waitFor(() => expect(engine.asked.toSorted()).toEqual([6, 6, 7, 7]));
    expect(engine.cancelled).toEqual([]);
  });
});
