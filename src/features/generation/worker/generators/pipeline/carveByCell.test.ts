// @vitest-environment node
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  box,
  compound,
  cut,
  cylinder,
  fuse,
  getBounds,
  getKernel,
  getSolids,
  measureVolume,
  translate,
  unwrap,
} from 'brepjs';
import type { Shape3D, ValidSolid } from 'brepjs';
import { initBrepjs } from '@/features/generation/worker/generators/__kernel-tests__/wasmInit';
import { carveByCell } from '@/features/generation/worker/generators/pipeline/carveByCell';
import { openFloorWindows } from '@/features/generation/worker/generators/pipeline/floorPlugs';
import type { DeferredCut } from '@/features/generation/worker/generators/pipeline/types';

const CELL = 8;
const HEIGHT = 4;
const PITCH = 10;
const RADIUS = 0.5;
const HOLE = Math.PI * RADIUS ** 2 * HEIGHT;

const cellAt = (x: number): Shape3D => translate(box(CELL, CELL, HEIGHT), [x, 0, 0]);

const holeAt = (x: number, localKey: string | null = 'hole'): DeferredCut => ({
  tool: translate(cylinder(RADIUS, 20), [x, 4, -5]),
  x,
  y: 4,
  localKey,
});

/** The volume and the left side of each carved cell, and how many cuts the kernel made. */
function carve(
  cells: Shape3D[],
  cuts: DeferredCut[]
): { cells: { x: number; volume: number }[]; kernelCuts: number } {
  const kernel = getKernel();
  const spies = [vi.spyOn(kernel, 'cutWithHistory'), vi.spyOn(kernel, 'cutAllWithHistory')];
  const volume = vi.spyOn(kernel, 'volume');
  const { shape, complete } = carveByCell(compound(cells), cuts, {});
  expect(volume, 'takes seconds on a cell with ribbed magnet holes').not.toHaveBeenCalled();
  expect(complete).toBe(true);
  return {
    cells: getSolids(shape).map((s) => ({
      x: getBounds(s).xMin,
      volume: unwrap(measureVolume(s)),
    })),
    kernelCuts: spies.reduce((n, spy) => n + spy.mock.calls.length, 0),
  };
}

describe('carveByCell', () => {
  beforeAll(async () => {
    await initBrepjs();
  }, 60_000);

  afterEach(() => vi.restoreAllMocks());

  it('cuts cells of one kind once and copies the result to each place', () => {
    const at = [0, 1, 2, 3].map((i) => i * PITCH);
    const { cells, kernelCuts } = carve(
      at.map(cellAt),
      at.map((x) => holeAt(x + 3.005))
    );
    expect(kernelCuts).toBe(1);
    expect(cells.map((c) => c.x)).toEqual(at.map((x) => expect.closeTo(x, 5)));
    for (const { volume } of cells) expect(volume).toBeCloseTo(CELL * CELL * HEIGHT - HOLE, 4);
  });

  it('cuts by itself a cell of another shape, or with its hole in another place', () => {
    const pocket = translate(box(2, 2, 1), [2 * PITCH + 5, 5, 0]);
    const pocketed = unwrap(cut(cellAt(2 * PITCH) as ValidSolid, pocket));
    const { cells, kernelCuts } = carve(
      [cellAt(0), cellAt(PITCH), pocketed],
      [holeAt(3), holeAt(PITCH + 4), holeAt(2 * PITCH + 3)]
    );
    expect(kernelCuts).toBe(3);
    const plain = CELL * CELL * HEIGHT - HOLE;
    expect(cells.map((c) => c.volume)).toEqual(
      [plain, plain, plain - 4].map((v) => expect.closeTo(v, 4))
    );
  });

  it('copies no cell under a tool that has no key', () => {
    const { kernelCuts } = carve(
      [cellAt(0), cellAt(PITCH)],
      [holeAt(3, null), holeAt(PITCH + 3, null)]
    );
    expect(kernelCuts).toBe(2);
  });

  it('cuts a cell with a plug by itself, and throws when not exactly one cell carries it', () => {
    const plug = { xMin: 2, xMax: 4, yMin: 3, yMax: 5, zMin: HEIGHT, zMax: HEIGHT + 1 };
    const plugged = { ...holeAt(3), plug };
    const { cells, kernelCuts } = carve([cellAt(0), cellAt(PITCH)], [plugged, holeAt(PITCH + 3)]);
    expect(kernelCuts).toBe(2);
    expect(cells[0].volume - cells[1].volume).toBeCloseTo(4 - HOLE / HEIGHT, 4);
    for (const at of [[PITCH], [0, 0]]) {
      expect(() => carveByCell(compound(at.map(cellAt)), [plugged], {})).toThrow('cannot carry');
    }
  });

  it('opens the floor only where no wall stands in the window and no text is cut in it', () => {
    const wall = translate(box(1, CELL, 3), [PITCH + 3, 0, HEIGHT]);
    const text = translate(box(1, 1, 1), [2 * PITCH + 3, 4, HEIGHT - 1]);
    const floor = unwrap(cut(unwrap(fuse(box(3 * PITCH, CELL, HEIGHT), wall)), text));
    const cuts = [holeAt(3), holeAt(PITCH + 3), holeAt(2 * PITCH + 3)];
    const opened = openFloorWindows(floor, cuts, HEIGHT, {});
    expect(opened?.cuts.map((c) => c.plug !== undefined)).toEqual([true, false, false]);
  });
});
