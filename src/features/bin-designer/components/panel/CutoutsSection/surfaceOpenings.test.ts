// @vitest-environment node
import { afterEach, describe, it, expect } from 'vitest';
import type { Cutout } from '@/features/bin-designer/types';
import type { MeshAsset } from '@/shared/generation/meshAsset';
import {
  __clearMeshToolShapesForTests,
  loadMeshToolShapes,
} from '@/shared/generation/meshToolShapes';
import { squareFrustumAsset } from '@/test/meshFixtures';
import type { CutoutDepthFrame } from '@/shared/utils/cutoutDepth';
import { placeSurfaceOpenings } from './surfaceOpenings';

const FRAME: CutoutDepthFrame = { fillDepthMm: 30, baseMm: 0, solidTopMm: 30, seatMm: 0 };

const rect = (overrides: Partial<Cutout> = {}): Cutout => ({
  id: 'r',
  shape: 'rectangle',
  x: 0,
  y: 0,
  width: 10,
  depth: 20,
  cutDepth: 30,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
  leanDeg: 60,
  ...overrides,
});

const upright = (overrides: Partial<Cutout> = {}): Cutout =>
  rect({ leanDeg: undefined, ...overrides });

interface Box {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

const boxOf = (ring: readonly { x: number; y: number }[]): Box => ({
  minX: Math.min(...ring.map((p) => p.x)),
  minY: Math.min(...ring.map((p) => p.y)),
  maxX: Math.max(...ring.map((p) => p.x)),
  maxY: Math.max(...ring.map((p) => p.y)),
});

const expectBox = (actual: Box, expected: Box): void => {
  expect(actual.minX).toBeCloseTo(expected.minX, 6);
  expect(actual.minY).toBeCloseTo(expected.minY, 6);
  expect(actual.maxX).toBeCloseTo(expected.maxX, 6);
  expect(actual.maxY).toBeCloseTo(expected.maxY, 6);
};

describe('placeSurfaceOpenings on leaned pockets', () => {
  it('follows a live drag and skips hidden pockets', () => {
    const moving = rect({ id: 'm' });
    const hidden = rect({ id: 'h', hidden: true });
    const placed = placeSurfaceOpenings([moving, hidden], new Map([['m', { x: 50 }]]), FRAME);
    expect(placed).toHaveLength(1);
    expect(boxOf(placed[0].ring).minX).toBeCloseTo(50, 6);
  });

  it('draws one opening per repeat copy', () => {
    const repeated = rect({
      array: {
        mode: 'grid',
        cols: 3,
        rows: 1,
        pitchX: 15,
        pitchY: 15,
        count: 3,
        radius: 20,
        startAngle: 0,
        rotateToCenter: false,
      },
    });
    expect(placeSurfaceOpenings([repeated], new Map(), FRAME)).toHaveLength(3);
  });

  it('shows no hole for an intersect group whose members never meet', () => {
    const a = rect({ id: 'a', groupId: 'g', groupOp: 'intersect' });
    const b = rect({ id: 'b', x: 60, groupId: 'g', groupOp: 'intersect' });
    expect(placeSurfaceOpenings([a, b], new Map(), FRAME)).toEqual([]);
  });

  it('shows one hole for a union group that overlaps', () => {
    const a = rect({ id: 'a', groupId: 'g' });
    const b = rect({ id: 'b', x: 5, groupId: 'g', leanDeg: undefined });
    expect(placeSurfaceOpenings([a, b], new Map(), FRAME)).toHaveLength(1);
  });

  it('opens as far along the lean as the whole cutter reaches, past the fill', () => {
    // At 80° the end of the opening lies depth / sin 80° from the axis, well
    // inside the stretched wall, so a cutter held to the 30mm fill opens shorter.
    const [placed] = placeSurfaceOpenings([rect({ leanDeg: 80, cutDepth: 45 })], new Map(), FRAME);
    expect(boxOf(placed.ring).maxY).toBeCloseTo(10 + 45 / Math.sin((80 * Math.PI) / 180), 6);
  });
});

describe('placeSurfaceOpenings on upright pockets', () => {
  it('has nothing to draw when the drawn shape is the opening', () => {
    expect(placeSurfaceOpenings([upright()], new Map(), FRAME)).toEqual([]);
  });

  it('draws the rim an entry edge flares the opening to', () => {
    const placed = placeSurfaceOpenings([upright({ chamferWidth: 1 })], new Map(), FRAME);
    expect(placed).toHaveLength(1);
    expectBox(boxOf(placed[0].ring), { minX: -1, minY: -1, maxX: 11, maxY: 21 });
  });

  it('draws a round entry edge at the same reach as a chamfer', () => {
    const ring = (c: Cutout) => placeSurfaceOpenings([c], new Map(), FRAME)[0].ring;
    expect(ring(upright({ chamferWidth: 1, entryProfile: 'round' }))).toEqual(
      ring(upright({ chamferWidth: 1 }))
    );
  });

  it('grows the rim by the clearance as well', () => {
    const circle = upright({ shape: 'circle', width: 10, depth: 10, clearance: 0.4 });
    const placed = placeSurfaceOpenings([{ ...circle, chamferWidth: 0.6 }], new Map(), FRAME);
    expectBox(boxOf(placed[0].ring), { minX: -0.8, minY: -0.8, maxX: 10.8, maxY: 10.8 });
  });

  it('leaves out an edge too narrow for the worker to flare', () => {
    expect(placeSurfaceOpenings([upright({ chamferWidth: 0.04 })], new Map(), FRAME)).toEqual([]);
  });

  it('leaves out an edge the cut is too shallow to take', () => {
    const shallow = upright({ cutDepth: 0.2, chamferWidth: 1 });
    expect(placeSurfaceOpenings([shallow], new Map(), FRAME)).toEqual([]);
  });

  it('leaves out clearance alone, which the outline already stands for', () => {
    const circle = upright({ shape: 'circle', width: 10, depth: 10, clearance: 0.4 });
    expect(placeSurfaceOpenings([circle], new Map(), FRAME)).toEqual([]);
  });

  it('turns the rim with the shape', () => {
    const turned = upright({ width: 20, depth: 10, rotation: 90, chamferWidth: 1 });
    const placed = placeSurfaceOpenings([turned], new Map(), FRAME);
    expectBox(boxOf(placed[0].ring), { minX: 4, minY: -6, maxX: 16, maxY: 16 });
  });

  it('flares both sides of a split by the edge its shallow side has wall for', () => {
    const split = upright({
      cutDepth: 5,
      chamferWidth: 0.8,
      split: { a: { x: 0, y: -10 }, b: { x: 0, y: 10 }, cutDepth: 0.5 },
    });
    const placed = placeSurfaceOpenings([split], new Map(), FRAME);
    expect(placed).toHaveLength(1);
    expectBox(boxOf(placed[0].ring), { minX: -0.3, minY: -0.3, maxX: 10.3, maxY: 20.3 });
  });

  it('shows a group with a flared member as the group hole', () => {
    const a = upright({ id: 'a', groupId: 'g', chamferWidth: 1 });
    const b = upright({ id: 'b', x: 5, groupId: 'g' });
    const placed = placeSurfaceOpenings([a, b], new Map(), FRAME);
    expect(placed).toHaveLength(1);
    expectBox(boxOf(placed[0].ring), { minX: -1, minY: -1, maxX: 15, maxY: 21 });
  });
});

describe('placeSurfaceOpenings on mesh imprints', () => {
  const square: MeshAsset = {
    name: 'tool',
    data: '',
    triangleCount: 12,
    sizeMm: { x: 20, y: 20, z: 5 },
    outlines: [
      [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 20 },
        { x: 0, y: 20 },
      ],
    ],
  };
  const assets = { m: square };
  const imprint = (overrides: Partial<Cutout> = {}): Cutout =>
    upright({
      id: 'i',
      shape: 'mesh',
      meshId: 'm',
      x: 30,
      y: 40,
      width: 20,
      depth: 20,
      cutDepth: 5,
      chamferWidth: 0.6,
      clearance: 0.4,
      ...overrides,
    });

  it('grows the silhouette by the clearance and the entry edge', () => {
    const placed = placeSurfaceOpenings([imprint()], new Map(), FRAME, assets);
    expect(placed).toHaveLength(1);
    expectBox(boxOf(placed[0].ring), { minX: 29, minY: 39, maxX: 51, maxY: 61 });
  });

  // The worker dilates an imprint round, so a corner keeps its distance too.
  it('rounds the corners it grows', () => {
    const [opening] = placeSurfaceOpenings([imprint()], new Map(), FRAME, assets);
    const pastCorner = opening.ring.filter((p) => p.x > 50 + 1e-6 && p.y > 60 + 1e-6);
    expect(pastCorner.length).toBeGreaterThan(0);
    for (const p of pastCorner) {
      expect(Math.hypot(p.x - 50, p.y - 60)).toBeCloseTo(1, 5);
    }
  });

  it('follows a live drag', () => {
    const placed = placeSurfaceOpenings(
      [imprint()],
      new Map([['i', { x: 0, y: 0 }]]),
      FRAME,
      assets
    );
    expectBox(boxOf(placed[0].ring), { minX: -1, minY: -1, maxX: 21, maxY: 21 });
  });

  it('keeps its own opening inside a group, outside the group boolean', () => {
    const member = imprint({ groupId: 'g' });
    const other = upright({ id: 'o', x: 0, y: 0, groupId: 'g' });
    const placed = placeSurfaceOpenings([member, other], new Map(), FRAME, assets);
    expect(placed).toHaveLength(1);
    expectBox(boxOf(placed[0].ring), { minX: 29, minY: 39, maxX: 51, maxY: 61 });
  });

  // The worker cuts an imprint into the base as well, and takes the entry
  // edge as deep as the cut.
  it('cuts as deep as the base and the fill allow, as the worker does', () => {
    const overBase: CutoutDepthFrame = { fillDepthMm: 3, baseMm: 5, solidTopMm: 8, seatMm: 0 };
    const placed = placeSurfaceOpenings(
      [imprint({ cutDepth: 5, chamferWidth: 4 })],
      new Map(),
      overBase,
      assets
    );
    expectBox(boxOf(placed[0].ring), { minX: 25.6, minY: 35.6, maxX: 54.4, maxY: 64.4 });
  });

  it('takes no more entry edge than the cut the worker can make', () => {
    const shallow: CutoutDepthFrame = { fillDepthMm: 3, baseMm: 0, solidTopMm: 3, seatMm: 0 };
    const placed = placeSurfaceOpenings(
      [imprint({ cutDepth: 20, chamferWidth: 4 })],
      new Map(),
      shallow,
      assets
    );
    expectBox(boxOf(placed[0].ring), { minX: 26.6, minY: 36.6, maxX: 53.4, maxY: 63.4 });
  });

  it('draws nothing while the mesh file has not arrived', () => {
    expect(placeSurfaceOpenings([imprint()], new Map(), FRAME, {})).toEqual([]);
  });

  describe('once its tool is decoded', () => {
    afterEach(() => __clearMeshToolShapesForTests());

    // The tool is 10 mm across at the bottom and 20 mm at its 10 mm top. A
    // 4 mm cut opens where the tool crosses 3.99 mm up: 13.99 mm across.
    it('opens a shallow cut where its tool crosses the surface', async () => {
      const flared = await squareFrustumAsset(10, 20, 10);
      await loadMeshToolShapes([flared]);
      const cut = (cutDepth: number) =>
        placeSurfaceOpenings(
          [imprint({ cutDepth, chamferWidth: 1, clearance: 0 })],
          new Map(),
          FRAME,
          { m: flared }
        );
      const [shallow] = cut(4);
      const box = boxOf(shallow.ring);
      expect(box.minX).toBeCloseTo(32.005, 2);
      expect(box.maxX).toBeCloseTo(47.995, 2);
      expectBox(boxOf(cut(9.5)[0].ring), { minX: 29, minY: 39, maxX: 51, maxY: 61 });
    });

    // The drawn shape is the silhouette, so the narrower opening needs a rim
    // of its own even with no entry edge to flare it.
    it('draws the opening of a shallow cut without an entry edge', async () => {
      const flared = await squareFrustumAsset(10, 20, 10);
      await loadMeshToolShapes([flared]);
      const cut = (cutDepth: number) =>
        placeSurfaceOpenings(
          [imprint({ cutDepth, chamferWidth: 0, clearance: 0 })],
          new Map(),
          FRAME,
          { m: flared }
        );
      const [shallow] = cut(4);
      expect(boxOf(shallow.ring).maxX - boxOf(shallow.ring).minX).toBeCloseTo(13.99, 2);
      expect(cut(9.5)).toEqual([]);
    });
  });
});
