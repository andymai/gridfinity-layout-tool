/**
 * The pictures of the designs and the 3D models of the planner are built on one
 * bridge, where a new request cancels the one in flight. The bridge here keeps
 * that rule, and the storage and both queues are the real ones.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import type * as Three from 'three';
import type * as Bridge from '@/shared/generation/bridge';
import type { Bin } from '@/core/types';
import { binId } from '@/core/types';
import { isOk } from '@/core/result';
import { useLinkedDesignMeshes } from '@/shared/hooks/useLinkedDesignMeshes';
import { createTestBin, resetAllStores } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { deleteDesign, listDesigns, saveDesign } from '../storage';
import { registerDesign } from '../store';
import type { BinParams, SavedDesign } from '../types';
import { acquireBridgeLease } from '../utils/bridgeLease';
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
        const mesh = {
          vertices: new Float32Array(9),
          normals: new Float32Array(9),
          indices: new Uint32Array(3),
          edgeVertices: new Float32Array(0),
          triangleCount: 1,
        };
        resolve({ mesh });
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

async function store(
  ...sizes: Partial<BinParams>[]
): Promise<{ designs: SavedDesign[]; bins: Bin[] }> {
  const designs: SavedDesign[] = [];
  for (const size of sizes) {
    const params = { ...DEFAULT_BIN_PARAMS, ...size };
    const saved = await saveDesign({
      name: `Bin ${params.width}`,
      params,
      thumbnail: null,
      exportFileNameConfig: null,
    });
    if (!isOk(saved)) throw new Error('the design was not saved');
    designs.push(saved.value);
    registerDesign(saved.value);
  }
  const bins = designs.map(({ id }) => createTestBin({ id: binId(id), linkedDesignId: id }));
  return { designs, bins };
}

async function pictures(): Promise<number[]> {
  const listed = await listDesigns();
  if (!isOk(listed)) throw new Error('the designs were not listed');
  return listed.value.flatMap(({ thumbnail, params }) => (thumbnail && params ? params.width : []));
}

describe('pictures and 3D models at the same time', () => {
  beforeEach(() => {
    resetAllStores();
    Object.assign(engine, { asked: [], cancelled: [], failing: null, inFlight: null });
    HTMLCanvasElement.prototype.toDataURL = () => 'data:image/webp;base64,NEW';
  });

  afterEach(async () => {
    const listed = await listDesigns();
    if (isOk(listed)) for (const { id } of listed.value) await deleteDesign(id);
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
    expect((await pictures()).toSorted()).toEqual([2, 3, 4, 5]);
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
    const lease = await acquireBridgeLease('background');
    lease?.release();
    expect(lease).not.toBeNull();
  });
});
