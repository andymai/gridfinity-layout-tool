/**
 * Raised shapes: pegs, spines and posts fused onto a hollow bin's floor.
 *
 * Measured by column probes in the interior frame, so a post that landed in
 * the wrong place, at the wrong height, or upside down (its round at the root
 * instead of the top) fails even when the mesh is watertight.
 */
import { expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams, Cutout } from '@/shared/types/bin';
import type { CellMask } from '@/shared/utils/cellMask';
import type { MeshData } from '@/features/generation/bridge/types';
import { defineScenario, makeCutout } from '../__kernel-tests__/scenarioTypes';
import type { ScenarioCase } from '../__kernel-tests__/scenarioTypes';
import { columnCrossings, meshVolume } from '../__kernel-tests__/meshAssertions';
import { deriveDimensions } from '../pipeline/context';

const BIN: Partial<BinParams> = { width: 2, depth: 2, height: 6 };

function peg(overrides: Partial<Cutout>): Cutout {
  return makeCutout({
    id: 'peg',
    shape: 'circle',
    width: 10,
    depth: 10,
    cutDepth: 20,
    ...overrides,
  });
}

/** Highest surface over a point given in mm from the interior's front-left corner. */
function topAt(mesh: MeshData, params: BinParams, ix: number, iy: number): number {
  const dim = deriveDimensions(params, false);
  const x = dim.innerOffsetX - dim.innerW / 2 + ix;
  const y = dim.innerOffsetY - dim.innerD / 2 + iy;
  return Math.max(...columnCrossings(mesh, x, y));
}

function floorTop(params: BinParams): number {
  const dim = deriveDimensions(params, false);
  return dim.baseOffsetZ + dim.floorThickness;
}

function expectSameVolume(a: MeshData, b: MeshData): void {
  expect(Math.abs(meshVolume(a) - meshVolume(b))).toBeLessThan(1);
}

/** 3×3 with the front-right grid cell missing, at half-cell resolution. */
const L_MASK: CellMask = {
  cols: 6,
  rows: 6,
  cells: [
    [1, 1, 1, 1, 0, 0],
    [1, 1, 1, 1, 0, 0],
    [1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1],
  ].flat() as (0 | 1)[],
};

export const raisedShapes: ScenarioCase[] = [
  defineScenario('raised shapes', 'a peg stands at its height and leaves the floor clear', {
    params: { ...BIN, raisedShapes: [peg({ x: 20, y: 20 })] },
    assert: 'structural',
    customAssert: (mesh, params) => {
      expect(topAt(mesh, params, 25, 25)).toBeCloseTo(floorTop(params) + 20, 1);
      expect(topAt(mesh, params, 60, 60)).toBeCloseTo(floorTop(params), 1);
    },
    compareWith: {
      params: BIN,
      assert: (raised, plain) => {
        const cylinder = Math.PI * 5 * 5 * 20;
        const added = meshVolume(raised) - meshVolume(plain);
        expect(added).toBeGreaterThan(cylinder * 0.95);
        expect(added).toBeLessThan(cylinder * 1.03);
      },
    },
  }),
  defineScenario('raised shapes', 'a peg taller than the bin stops at the divider ceiling', {
    params: { ...BIN, height: 3, raisedShapes: [peg({ x: 20, y: 20, cutDepth: 500 })] },
    assert: 'structural',
    customAssert: (mesh, params) => {
      const dim = deriveDimensions(params, false);
      expect(topAt(mesh, params, 25, 25)).toBeCloseTo(dim.baseOffsetZ + dim.interiorHeight, 1);
    },
  }),
  defineScenario('raised shapes', 'the top round softens the rim and keeps the full height', {
    params: {
      ...BIN,
      raisedShapes: [
        peg({ x: 20, y: 20, width: 12, depth: 12, cutDepth: 15, scoopRadiusW: 3, scoopRadiusD: 3 }),
      ],
    },
    assert: 'structural',
    customAssert: (mesh, params) => {
      const top = floorTop(params) + 15;
      expect(topAt(mesh, params, 26, 26)).toBeCloseTo(top, 1);
      // 0.5 mm in from the edge, a 3 mm round has dropped about 1.3 mm.
      const nearEdge = topAt(mesh, params, 31.5, 26);
      expect(nearEdge).toBeLessThan(top - 0.8);
      expect(nearEdge).toBeGreaterThan(top - 2);
    },
  }),
  defineScenario('raised shapes', 'the root flare widens a post where it meets the floor', {
    params: {
      ...BIN,
      raisedShapes: [
        peg({
          shape: 'rectangle',
          x: 30,
          y: 30,
          cutDepth: 15,
          chamferWidth: 2,
          entryProfile: 'chamfer',
        }),
      ],
    },
    assert: 'structural',
    customAssert: (mesh, params) => {
      const floor = floorTop(params);
      expect(topAt(mesh, params, 35, 35)).toBeCloseTo(floor + 15, 1);
      // Halfway across a 2 mm 45° flare, it stands 1 mm off the floor.
      const flare = topAt(mesh, params, 29, 35);
      expect(flare).toBeGreaterThan(floor + 0.6);
      expect(flare).toBeLessThan(floor + 1.4);
      expect(topAt(mesh, params, 27.5, 35)).toBeCloseTo(floor, 1);
    },
  }),
  defineScenario('raised shapes', 'a subtract group stands as a tube', {
    params: {
      ...BIN,
      raisedShapes: [
        peg({
          id: 'outer',
          x: 20,
          y: 20,
          width: 20,
          depth: 20,
          groupId: 'tube',
          groupOp: 'subtract',
          zIndex: 0,
        }),
        peg({ id: 'bore', x: 25, y: 25, groupId: 'tube', groupOp: 'subtract', zIndex: 1 }),
      ],
    },
    assert: 'structural',
    customAssert: (mesh, params) => {
      expect(topAt(mesh, params, 30, 30)).toBeCloseTo(floorTop(params), 1);
      expect(topAt(mesh, params, 37.5, 30)).toBeCloseTo(floorTop(params) + 20, 1);
    },
  }),
  defineScenario('raised shapes', 'a repeat stands every copy', {
    params: {
      ...BIN,
      raisedShapes: [
        peg({
          x: 10,
          y: 10,
          width: 6,
          depth: 6,
          cutDepth: 10,
          array: {
            mode: 'grid',
            cols: 3,
            rows: 1,
            pitchX: 20,
            pitchY: 20,
            count: 1,
            radius: 0,
            startAngle: 0,
            rotateToCenter: false,
          },
        }),
      ],
    },
    assert: 'structural',
    customAssert: (mesh, params) => {
      const floor = floorTop(params);
      for (const ix of [13, 33, 53]) expect(topAt(mesh, params, ix, 13)).toBeCloseTo(floor + 10, 1);
      expect(topAt(mesh, params, 23, 13)).toBeCloseTo(floor, 1);
    },
  }),
  defineScenario('raised shapes', 'honeycomb walls keep their posts', {
    params: {
      ...BIN,
      wallPattern: { ...DEFAULT_BIN_PARAMS.wallPattern, enabled: true, pattern: 'honeycomb' },
      raisedShapes: [
        peg({ x: 20, y: 20 }),
        peg({ id: 'spine', shape: 'rectangle', x: 40, y: 10, width: 2, depth: 50, cutDepth: 25 }),
      ],
    },
    assert: 'structural',
    customAssert: (mesh, params) => {
      expect(topAt(mesh, params, 25, 25)).toBeCloseTo(floorTop(params) + 20, 1);
      expect(topAt(mesh, params, 41, 35)).toBeCloseTo(floorTop(params) + 25, 1);
    },
  }),
  defineScenario('raised shapes', 'a custom footprint trims a post to its floor', {
    params: {
      width: 3,
      depth: 3,
      height: 6,
      cellMask: L_MASK,
      raisedShapes: [peg({ shape: 'rectangle', x: 60, y: 10, width: 30, depth: 10, cutDepth: 12 })],
    },
    assert: 'structural',
    customAssert: (mesh, params) => {
      expect(topAt(mesh, params, 70, 15)).toBeCloseTo(floorTop(params) + 12, 1);
      // Past the missing cell's wall: nothing stands there, not even the post.
      const dim = deriveDimensions(params, false);
      const x = dim.innerOffsetX - dim.innerW / 2 + 88;
      const y = dim.innerOffsetY - dim.innerD / 2 + 15;
      expect(columnCrossings(mesh, x, y)).toEqual([]);
    },
  }),
  defineScenario('raised shapes', 'a peg stands on the raised floor of its compartment', {
    params: {
      width: 2,
      depth: 1,
      height: 6,
      compartments: { cols: 2, rows: 1, cells: [0, 1], thickness: 1.2, floorRaises: [10, null] },
      raisedShapes: [
        peg({ id: 'high', x: 15, y: 15, cutDepth: 5, chamferWidth: 1, entryProfile: 'chamfer' }),
        peg({ id: 'low', x: 55, y: 15, cutDepth: 5 }),
        // Across the divider: its root reaches the lower floor.
        peg({ id: 'spine', shape: 'rectangle', x: 30, y: 30, width: 24, depth: 2, cutDepth: 15 }),
        peg({ id: 'tall', x: 5, y: 30, width: 6, depth: 6, cutDepth: 500 }),
      ],
    },
    assert: 'structural',
    customAssert: (mesh, params) => {
      const floor = floorTop(params);
      expect(topAt(mesh, params, 20, 20)).toBeCloseTo(floor + 15, 1);
      expect(topAt(mesh, params, 60, 20)).toBeCloseTo(floor + 5, 1);
      // The flare sits on the raised floor, not under it.
      const flare = topAt(mesh, params, 14.5, 20);
      expect(flare).toBeGreaterThan(floor + 10.2);
      expect(flare).toBeLessThan(floor + 10.8);
      expect(topAt(mesh, params, 35, 31)).toBeCloseTo(floor + 15, 1);
      expect(topAt(mesh, params, 50, 31)).toBeCloseTo(floor + 15, 1);
      const dim = deriveDimensions(params, false);
      expect(topAt(mesh, params, 8, 33)).toBeCloseTo(dim.baseOffsetZ + dim.interiorHeight, 1);
    },
  }),
  defineScenario('raised shapes', 'grouped pegs each stand on their own compartment floor', {
    params: {
      width: 2,
      depth: 1,
      height: 6,
      compartments: { cols: 2, rows: 1, cells: [0, 1], thickness: 1.2, floorRaises: [10, null] },
      raisedShapes: [
        peg({ id: 'high', x: 15, y: 15, cutDepth: 5, groupId: 'pair' }),
        peg({ id: 'low', x: 55, y: 15, cutDepth: 5, groupId: 'pair' }),
      ],
    },
    assert: 'structural',
    customAssert: (mesh, params) => {
      const floor = floorTop(params);
      expect(topAt(mesh, params, 20, 20)).toBeCloseTo(floor + 15, 1);
      expect(topAt(mesh, params, 60, 20)).toBeCloseTo(floor + 5, 1);
    },
  }),
  defineScenario(
    'raised shapes',
    'a piece a subtract leaves on a raised floor stops at the ceiling',
    {
      // Both shapes span the divider, but the piece left of the cut stands on the raised floor.
      params: {
        width: 2,
        depth: 1,
        height: 6,
        compartments: { cols: 2, rows: 1, cells: [0, 1], thickness: 1.2, floorRaises: [10, null] },
        raisedShapes: [
          peg({
            id: 'base',
            shape: 'rectangle',
            x: 30,
            y: 10,
            width: 30,
            depth: 20,
            cutDepth: 500,
            groupId: 'cut',
            groupOp: 'subtract',
            zIndex: 0,
          }),
          peg({
            id: 'hole',
            shape: 'rectangle',
            x: 35,
            y: 5,
            width: 35,
            depth: 30,
            cutDepth: 500,
            groupId: 'cut',
            groupOp: 'subtract',
            zIndex: 1,
          }),
        ],
      },
      assert: 'structural',
      customAssert: (mesh, params) => {
        const dim = deriveDimensions(params, false);
        expect(topAt(mesh, params, 32.5, 20)).toBeCloseTo(dim.baseOffsetZ + dim.interiorHeight, 1);
      },
    }
  ),
  defineScenario('raised shapes', 'a flared peg beside a divider stands on its own floor', {
    // The root flare reaches over the divider at x 40.55, but the peg does not.
    params: {
      width: 2,
      depth: 1,
      height: 6,
      compartments: { cols: 2, rows: 1, cells: [0, 1], thickness: 1.2, floorRaises: [10, null] },
      raisedShapes: [
        peg({
          shape: 'rectangle',
          x: 33.5,
          y: 15,
          width: 6,
          depth: 6,
          cutDepth: 5,
          chamferWidth: 2,
        }),
      ],
    },
    assert: 'structural',
    customAssert: (mesh, params) => {
      expect(topAt(mesh, params, 36.5, 18)).toBeCloseTo(floorTop(params) + 15, 1);
    },
  }),
  defineScenario('raised shapes', 'a subtract that ends past a divider stands on the lower floor', {
    // The cut face at x 42 has no flare, and the divider's far face is at x 41.15.
    params: {
      width: 2,
      depth: 1,
      height: 6,
      compartments: { cols: 2, rows: 1, cells: [0, 1], thickness: 1.2, floorRaises: [10, null] },
      raisedShapes: [
        peg({
          id: 'base',
          shape: 'rectangle',
          x: 30,
          y: 10,
          width: 30,
          depth: 20,
          cutDepth: 5,
          chamferWidth: 2,
          groupId: 'cut',
          groupOp: 'subtract',
          zIndex: 0,
        }),
        peg({
          id: 'hole',
          shape: 'rectangle',
          x: 42,
          y: 5,
          width: 30,
          depth: 30,
          cutDepth: 5,
          chamferWidth: 2,
          groupId: 'cut',
          groupOp: 'subtract',
          zIndex: 1,
        }),
      ],
    },
    assert: 'structural',
    customAssert: (mesh, params) => {
      expect(topAt(mesh, params, 41.6, 20)).toBeCloseTo(floorTop(params) + 5, 1);
    },
  }),
  defineScenario('raised shapes', 'a union across a divider reaches the ceiling on both floors', {
    params: {
      width: 2,
      depth: 1,
      height: 6,
      compartments: { cols: 2, rows: 1, cells: [0, 1], thickness: 1.2, floorRaises: [10, null] },
      raisedShapes: [
        peg({
          id: 'left',
          shape: 'rectangle',
          x: 20,
          y: 10,
          width: 15,
          depth: 20,
          cutDepth: 500,
          groupId: 'wall',
          groupOp: 'union',
        }),
        peg({
          id: 'across',
          shape: 'rectangle',
          x: 30,
          y: 10,
          width: 30,
          depth: 20,
          cutDepth: 500,
          groupId: 'wall',
          groupOp: 'union',
        }),
      ],
    },
    assert: 'structural',
    customAssert: (mesh, params) => {
      const dim = deriveDimensions(params, false);
      const ceiling = dim.baseOffsetZ + dim.interiorHeight;
      expect(topAt(mesh, params, 25, 20)).toBeCloseTo(ceiling, 1);
      expect(topAt(mesh, params, 50, 20)).toBeCloseTo(ceiling, 1);
    },
  }),
  defineScenario(
    'raised shapes',
    'a repeated tube keeps one height and an open bore on each floor',
    {
      // The repeat sits on the bore only; its second copy lands on the raised floor.
      params: {
        width: 2,
        depth: 1,
        height: 6,
        compartments: { cols: 2, rows: 1, cells: [0, 1], thickness: 1.2, floorRaises: [10, null] },
        raisedShapes: [
          peg({
            id: 'outer',
            shape: 'rectangle',
            x: 50,
            y: 10,
            width: 20,
            depth: 20,
            cutDepth: 500,
            groupId: 'tube',
            groupOp: 'subtract',
            zIndex: 0,
          }),
          peg({
            id: 'bore',
            shape: 'rectangle',
            x: 55,
            y: 15,
            width: 10,
            depth: 10,
            cutDepth: 500,
            groupId: 'tube',
            groupOp: 'subtract',
            zIndex: 1,
            array: {
              mode: 'grid',
              cols: 2,
              rows: 1,
              pitchX: -40,
              pitchY: 0,
              count: 1,
              radius: 0,
              startAngle: 0,
              rotateToCenter: false,
            },
          }),
        ],
      },
      assert: 'structural',
      customAssert: (mesh, params) => {
        const dim = deriveDimensions(params, false);
        const ceiling = dim.baseOffsetZ + dim.interiorHeight;
        const floor = floorTop(params);
        expect(topAt(mesh, params, 12, 20)).toBeCloseTo(ceiling, 1);
        expect(topAt(mesh, params, 52, 20)).toBeCloseTo(ceiling - 10, 1);
        expect(topAt(mesh, params, 20, 20)).toBeCloseTo(floor + 10, 1);
        expect(topAt(mesh, params, 60, 20)).toBeCloseTo(floor, 1);
      },
    }
  ),
  defineScenario('raised shapes', 'a custom footprint keeps its posts on the floor it builds', {
    params: {
      width: 3,
      depth: 3,
      height: 6,
      cellMask: L_MASK,
      compartments: { cols: 1, rows: 1, cells: [0], thickness: 1.2, floorRaises: [10] },
      raisedShapes: [peg({ x: 20, y: 60, cutDepth: 5 })],
    },
    assert: 'structural',
    customAssert: (mesh, params) => {
      expect(topAt(mesh, params, 25, 65)).toBeCloseTo(floorTop(params) + 5, 1);
    },
  }),
  defineScenario('raised shapes', 'a hidden shape builds nothing', {
    params: { ...BIN, raisedShapes: [peg({ x: 20, y: 20, hidden: true })] },
    assert: 'structural',
    compareWith: { params: BIN, assert: expectSameVolume },
  }),
  defineScenario('raised shapes', 'a solid bin leaves its raised shapes as inert data', {
    params: {
      ...BIN,
      style: 'solid',
      base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
      raisedShapes: [peg({ x: 20, y: 20 })],
    },
    assert: 'structural',
    compareWith: {
      params: { ...BIN, style: 'solid', base: { ...DEFAULT_BIN_PARAMS.base, solid: true } },
      assert: expectSameVolume,
    },
  }),
];
