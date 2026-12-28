// @vitest-environment node
import { afterEach, describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import type { Shape3D } from 'brepjs';
import type * as Brepjs from 'brepjs';
import { buildParams } from '../../__kernel-tests__/scenarioTypes';
import { createInitialContext } from '../context';
import { clearAllCaches, getAllShapeCacheStats, resetAllShapeCacheStats } from '../../shapeCache';
import type { PipelineStage } from '../types';

let booleanStage: PipelineStage;
let brepjs: typeof Brepjs;

beforeAll(async () => {
  const { initBrepjs } = await import('../../__kernel-tests__/wasmInit');
  await initBrepjs();
  booleanStage = (await import('./booleanStage')).booleanStage;
  brepjs = await import('brepjs');
}, 60_000);

beforeEach(() => {
  clearAllCaches();
  resetAllShapeCacheStats();
});

const HOLE_RADIUS = 0.5;
const SOCKET_HEIGHT = 4;

function carveHits(): number {
  return getAllShapeCacheStats().find((s) => s.name === 'carved-socket')?.hits ?? 0;
}

function carve(size: number, socketKey: string): { volume: number; key: string | null } {
  const { box, cylinder, translate, measureVolume, unwrap } = brepjs;
  const ctx = createInitialContext(buildParams({ width: 1, depth: 1, height: 3 }));
  const hole = translate(cylinder(HOLE_RADIUS, 20), [1, 1, -5]) as Shape3D;
  const out = booleanStage.execute({
    ...ctx,
    solid: box(10, 10, 10),
    deferredSolid: box(size, size, SOCKET_HEIGHT),
    deferredSolidKey: socketKey,
    patternCutTargets: [hole],
    deferredCutTargets: [{ tool: hole, x: 1, y: 1, localKey: null }],
    deferredCutKey: 'floor-honeycomb',
  });
  if (!out.solid || !out.deferredSolid) throw new Error('expected a body and a socket');
  const volume = unwrap(measureVolume(out.deferredSolid));
  out.solid.delete();
  out.deferredSolid.delete();
  return { volume, key: out.deferredSolidKey };
}

function carveCells(): Shape3D {
  const { box, cylinder, translate, compound, setShapeOrigin } = brepjs;
  const ctx = createInitialContext(buildParams({ width: 1, depth: 1, height: 3 }));
  const cells = [0, 10, 20].map((x) => translate(box(8, 8, SOCKET_HEIGHT), [x, 0, 0]));
  const socket = compound(cells) as Shape3D;
  for (const c of cells) c.delete();
  setShapeOrigin(socket, SOCKET_ORIGIN);
  const holes = [4, 14].map((x) => {
    const hole = translate(cylinder(HOLE_RADIUS, 20), [x, 4, -5]) as Shape3D;
    setShapeOrigin(hole, HOLE_ORIGIN);
    return hole;
  });
  const out = booleanStage.execute({
    ...ctx,
    solid: box(10, 10, 10),
    deferredSolid: socket,
    deferredSolidKey: 'cells',
    patternCutTargets: holes,
    deferredCutTargets: holes.map((tool, i) => ({ tool, x: 4 + 10 * i, y: 4, localKey: 'hole' })),
    deferredCutKey: 'floor-honeycomb',
  });
  if (!out.solid || !out.deferredSolid) throw new Error('expected a body and a socket');
  out.solid.delete();
  return out.deferredSolid;
}

const SOCKET_ORIGIN = 3;
const HOLE_ORIGIN = 7;

describe('booleanStage per-cell carve', () => {
  it('carves each cell by the holes over it and leaves the bare cell whole', () => {
    const { getSolids, measureVolume, unwrap } = brepjs;
    const carved = carveCells();
    const hole = Math.PI * HOLE_RADIUS ** 2 * SOCKET_HEIGHT;
    const cell = 8 * 8 * SOCKET_HEIGHT;
    expect(getSolids(carved)).toHaveLength(3);
    expect(unwrap(measureVolume(carved))).toBeCloseTo(3 * cell - 2 * hole, 3);
    carved.delete();
  });

  it('keeps the socket and hole face origins on the carved compound', () => {
    const { mesh } = brepjs;
    const carved = carveCells();
    const origins = new Set(
      mesh(carved, { tolerance: 0.1, angularTolerance: 0.5 }).faceGroups.map((g) => g.origin)
    );
    carved.delete();
    expect([...origins].sort()).toEqual([SOCKET_ORIGIN, HOLE_ORIGIN]);
  });
});

describe('booleanStage failed carve', () => {
  afterEach(() => vi.restoreAllMocks());

  const failWith = (error: Error): void => {
    vi.spyOn(brepjs.getKernel(), 'pointOnSurface').mockImplementationOnce(() => {
      throw error;
    });
  };

  it.each([
    ['a kernel trap', new WebAssembly.RuntimeError('memory access out of bounds')],
    ['a cancel', new DOMException('Generation cancelled', 'AbortError')],
  ])('hands %s to the caller', (_, error) => {
    failWith(error);
    expect(() => carveCells()).toThrow(error);
  });

  it('keeps the whole socket after another error, and reports it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    failWith(new Error('no point'));
    const { measureVolume, unwrap } = brepjs;
    expect(unwrap(measureVolume(carveCells()))).toBeCloseTo(3 * 8 * 8 * SOCKET_HEIGHT, 3);
    expect(warn.mock.calls.flat().map(String).join(' ')).toContain('without its floor holes');
  });
});

describe('booleanStage carved-socket cache', () => {
  it('reuses the carve for the same socket and floor pattern', () => {
    const first = carve(8, 'socket-a');
    const second = carve(8, 'socket-a');
    expect(carveHits()).toBe(1);
    expect(second.volume).toBeCloseTo(first.volume, 6);
    expect(second.key).toBe(first.key);
  });

  it('re-carves a different socket under the same floor pattern', () => {
    const a = carve(8, 'socket-a');
    const b = carve(6, 'socket-b');
    expect(carveHits()).toBe(0);
    expect(b.key).not.toBe(a.key);
    const hole = Math.PI * HOLE_RADIUS ** 2 * SOCKET_HEIGHT;
    expect(b.volume).toBeCloseTo(6 * 6 * SOCKET_HEIGHT - hole, 3);
  });
});

describe('booleanStage body cache', () => {
  const FEATURES_KEY = 'two-cuts';

  afterEach(() => vi.restoreAllMocks());

  function bodyCacheHits(): number {
    return getAllShapeCacheStats().find((s) => s.name === 'bin-body')?.hits ?? 0;
  }

  /** A 10 mm cube minus a good hole, and minus `extra` when one is given. */
  function cutBody(extra?: () => Shape3D): number {
    const { box, cylinder, translate, measureVolume, unwrap } = brepjs;
    const ctx = createInitialContext(buildParams({ width: 1, depth: 1, height: 3 }));
    const hole = translate(cylinder(HOLE_RADIUS, 20), [5, 5, -5]) as Shape3D;
    const out = booleanStage.execute({
      ...ctx,
      solid: box(10, 10, 10),
      featuresKey: FEATURES_KEY,
      cutTargets: extra ? [hole, extra()] : [hole],
    });
    if (!out.solid) throw new Error('expected a body');
    const volume = unwrap(measureVolume(out.solid));
    out.solid.delete();
    return volume;
  }

  const notASolid = (): Shape3D => brepjs.getFaces(brepjs.box(2, 2, 2))[0] as unknown as Shape3D;

  it('reuses a body whose cuts all applied', () => {
    const first = cutBody();
    const second = cutBody();
    expect(bodyCacheHits()).toBe(1);
    expect(second).toBeCloseTo(first, 6);
  });

  it('reports a cut that failed and does not keep the incomplete body', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const volume = cutBody(notASolid);
    expect(volume).toBeCloseTo(1000 - Math.PI * HOLE_RADIUS ** 2 * 10, 3);
    expect(warn.mock.calls.flat().map(String).join(' ')).toContain('[booleanStage]');

    cutBody();
    expect(bodyCacheHits()).toBe(0);
  });
});
