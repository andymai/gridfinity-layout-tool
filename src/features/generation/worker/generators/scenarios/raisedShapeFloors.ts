/**
 * Raised shapes in compartments with raised floors: each post stands on the
 * lowest floor under its body, and its height stops at the divider ceiling.
 * The 2x1 bins here put the divider centre at x 40.55 of an 81.1 mm cavity.
 */
import { expect } from 'vitest';
import { defineScenario } from '../__kernel-tests__/scenarioTypes';
import type { ScenarioCase } from '../__kernel-tests__/scenarioTypes';
import { L_MASK, floorTop, peg, topAt } from '../__kernel-tests__/raisedShapeProbes';
import { deriveDimensions } from '../pipeline/context';

export const raisedShapeFloors: ScenarioCase[] = [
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
  defineScenario(
    'raised shapes',
    'a short peg with a deep flare beside a divider stands on its own floor',
    {
      params: {
        width: 2,
        depth: 1,
        height: 6,
        compartments: { cols: 2, rows: 1, cells: [0, 1], thickness: 1.2, floorRaises: [10, null] },
        raisedShapes: [
          peg({
            shape: 'rectangle',
            x: 34,
            y: 15,
            width: 6,
            depth: 6,
            cutDepth: 5,
            chamferWidth: 4,
          }),
        ],
      },
      assert: 'structural',
      customAssert: (mesh, params) => {
        expect(topAt(mesh, params, 37, 18)).toBeCloseTo(floorTop(params) + 15, 1);
      },
    }
  ),
  defineScenario(
    'raised shapes',
    'a flared peg grouped with a plain one beside a divider stands on its own floor',
    {
      params: {
        width: 2,
        depth: 1,
        height: 6,
        compartments: { cols: 2, rows: 1, cells: [0, 1], thickness: 1.2, floorRaises: [10, null] },
        raisedShapes: [
          peg({
            id: 'flared',
            shape: 'rectangle',
            x: 33.5,
            y: 15,
            width: 6,
            depth: 6,
            cutDepth: 5,
            chamferWidth: 2,
            groupId: 'pair',
            groupOp: 'union',
          }),
          peg({ id: 'plain', x: 10, y: 15, cutDepth: 5, groupId: 'pair', groupOp: 'union' }),
        ],
      },
      assert: 'structural',
      customAssert: (mesh, params) => {
        expect(topAt(mesh, params, 36.5, 18)).toBeCloseTo(floorTop(params) + 15, 1);
        expect(topAt(mesh, params, 15, 20)).toBeCloseTo(floorTop(params) + 15, 1);
      },
    }
  ),
  defineScenario(
    'raised shapes',
    'a short flared peg grouped with a deeper flare stands on its own floor',
    {
      // The tall peg's flare is deeper than the short peg is tall.
      params: {
        width: 2,
        depth: 1,
        height: 6,
        compartments: { cols: 2, rows: 1, cells: [0, 1], thickness: 1.2, floorRaises: [10, null] },
        raisedShapes: [
          peg({
            id: 'short',
            shape: 'rectangle',
            x: 33.5,
            y: 15,
            width: 6,
            depth: 6,
            cutDepth: 5,
            chamferWidth: 2,
            groupId: 'pair',
            groupOp: 'union',
          }),
          peg({
            id: 'tall',
            x: 5,
            y: 15,
            width: 10,
            depth: 10,
            cutDepth: 20,
            chamferWidth: 6,
            groupId: 'pair',
            groupOp: 'union',
          }),
        ],
      },
      assert: 'structural',
      customAssert: (mesh, params) => {
        expect(topAt(mesh, params, 36.5, 18)).toBeCloseTo(floorTop(params) + 15, 1);
        expect(topAt(mesh, params, 10, 20)).toBeCloseTo(floorTop(params) + 30, 1);
      },
    }
  ),
  defineScenario(
    'raised shapes',
    'a subtract that the cap cuts through is capped again on its higher floor',
    {
      // At full height the cut leaves a bridge over the divider at x 41.03. Capped
      // for the 10 mm floor, the cut goes through, and the left piece stands on 20.
      params: {
        width: 3,
        depth: 1,
        height: 6,
        compartments: {
          cols: 3,
          rows: 1,
          cells: [0, 1, 2],
          thickness: 1.2,
          floorRaises: [20, 10, null],
        },
        raisedShapes: [
          peg({
            id: 'bar',
            shape: 'rectangle',
            x: 30,
            y: 10,
            width: 25,
            depth: 20,
            cutDepth: 500,
            groupId: 'split',
            groupOp: 'subtract',
            zIndex: 0,
          }),
          peg({
            id: 'cut',
            shape: 'rectangle',
            x: 38,
            y: 5,
            width: 7,
            depth: 30,
            cutDepth: 30,
            groupId: 'split',
            groupOp: 'subtract',
            zIndex: 1,
          }),
        ],
      },
      assert: 'structural',
      customAssert: (mesh, params) => {
        const dim = deriveDimensions(params, false);
        const ceiling = dim.baseOffsetZ + dim.interiorHeight;
        expect(topAt(mesh, params, 34, 20)).toBeCloseTo(ceiling, 1);
        expect(topAt(mesh, params, 50, 20)).toBeCloseTo(ceiling - 10, 1);
      },
    }
  ),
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
];
