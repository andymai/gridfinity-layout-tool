import { describe, expect, it } from 'vitest';
import type { AssemblyPartNode, AssemblyStructure } from '@/shared/types/assembly';
import {
  createAssemblyPartNode,
  DEFAULT_ASSEMBLY_STRUCTURE,
  DEFAULT_PART_TRANSFORM,
} from '@/shared/items/assembly/descriptor';
import {
  assemblyHeightUnits,
  assemblyOverhangMm,
  assemblyRiseMm,
  countPlacedCopies,
  MAX_ASSEMBLY_COPIES,
  resolvePlacedParts,
} from './assemblyPlacement';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';

function part(
  type: AssemblyPartNode['type'],
  id: string,
  transform: Partial<AssemblyPartNode['transform']> = {},
  extra: Partial<AssemblyPartNode> = {}
): AssemblyPartNode {
  return {
    ...createAssemblyPartNode(type, id, { ...DEFAULT_PART_TRANSFORM, x: 84, y: 42, ...transform }),
    ...extra,
  } as AssemblyPartNode;
}

const structureWith = (parts: AssemblyPartNode[]): AssemblyStructure => ({
  ...DEFAULT_ASSEMBLY_STRUCTURE,
  parts,
});

const EXTENT = { w: 168, d: 84 };

const repeat = (count: number) => ({ array: { count, dx: 1, dy: 0 } });

describe('placed copies', () => {
  const leaves = [64, 64, 64, 63].map((count, i) => part('post', `leaf${i}`, {}, repeat(count)));
  const atCap = part('block', 'root', {}, { ...repeat(64), mirror: true, children: leaves });

  it('counts what resolvePlacedParts places', () => {
    const nestedMirror = part('post', 'child', {}, { ...repeat(3), mirror: true });
    const root = part('block', 'b', {}, { ...repeat(2), mirror: true, children: [nestedMirror] });
    for (const parts of [[], [root, part('post', 'p')], [atCap]]) {
      expect(resolvePlacedParts(structureWith(parts), EXTENT)).toHaveLength(
        countPlacedCopies(parts)
      );
    }
    expect(countPlacedCopies([atCap])).toBe(MAX_ASSEMBLY_COPIES);
  });

  it('stops placing at the copy cap', () => {
    const last = part('post', 'last');
    const chain = [1, 2, 3, 4].reduce<AssemblyPartNode[]>(
      (children, i) => [part('post', `p${i}`, {}, { ...repeat(32), children })],
      []
    );
    for (const parts of [[atCap, last], chain]) {
      expect(countPlacedCopies(parts)).toBeGreaterThan(MAX_ASSEMBLY_COPIES);
      expect(resolvePlacedParts(structureWith(parts), EXTENT).length).toBe(MAX_ASSEMBLY_COPIES);
    }
  });
});

describe('assemblyRiseMm', () => {
  it('is the tallest part top plus socket and floor', () => {
    const post = part('post', 'p', {}, {
      params: { diameter: 8, height: 40 },
    } as Partial<AssemblyPartNode>);
    expect(assemblyRiseMm(structureWith([post]), 10)).toBe(50);
  });

  it('is just socket and floor for an empty build', () => {
    expect(assemblyRiseMm(structureWith([]), 10)).toBe(10);
  });

  it('ignores cutters, whose seat plane is not material', () => {
    const lifted = part('cutter', 'c', { seatZ: 60 });
    expect(assemblyRiseMm(structureWith([lifted]), 10)).toBe(10);
  });

  it('measures a part on a cutter from the seat of the cutter', () => {
    const child = part('post', 'p', { seatZ: 5 });
    const cutter = part('cutter', 'c', { seatZ: 10 }, { children: [child] });
    expect(assemblyRiseMm(structureWith([cutter]), 10)).toBe(65);
  });

  it('is just socket and floor when every part is sunk below the floor', () => {
    expect(assemblyRiseMm(structureWith([part('post', 'p', { seatZ: -100 })]), 10)).toBe(10);
  });

  it('adds the wedge lift from the tilted base extent', () => {
    const post = part('post', 'p', {}, {
      params: { diameter: 8, height: 40 },
    } as Partial<AssemblyPartNode>);
    const structure: AssemblyStructure = {
      ...structureWith([post]),
      base: { ...DEFAULT_ASSEMBLY_STRUCTURE.base, wedge: { angleDeg: 10, lowEdge: 'front' } },
    };
    const rad = (10 * Math.PI) / 180;
    // The socket never tilts; only the height above it (flat 50 − socket) rotates.
    expect(assemblyRiseMm(structure, 10, EXTENT)).toBeCloseTo(
      GRIDFINITY_SPEC.SOCKET_HEIGHT +
        (50 - GRIDFINITY_SPEC.SOCKET_HEIGHT) * Math.cos(rad) +
        EXTENT.d * Math.sin(rad)
    );
  });

  it('tilts about the depth axis when the low edge is left or right', () => {
    const structure: AssemblyStructure = {
      ...structureWith([]),
      base: { ...DEFAULT_ASSEMBLY_STRUCTURE.base, wedge: { angleDeg: 15, lowEdge: 'left' } },
    };
    const rad = (15 * Math.PI) / 180;
    // The socket never tilts; only the height above it (flat 10 − socket) rotates.
    expect(assemblyRiseMm(structure, 10, EXTENT)).toBeCloseTo(
      GRIDFINITY_SPEC.SOCKET_HEIGHT +
        (10 - GRIDFINITY_SPEC.SOCKET_HEIGHT) * Math.cos(rad) +
        EXTENT.w * Math.sin(rad)
    );
  });

  it('ignores the wedge without a base extent to tilt over', () => {
    const structure: AssemblyStructure = {
      ...structureWith([]),
      base: { ...DEFAULT_ASSEMBLY_STRUCTURE.base, wedge: { angleDeg: 15, lowEdge: 'front' } },
    };
    expect(assemblyRiseMm(structure, 10)).toBe(10);
  });

  it('stays consistent with assemblyHeightUnits', () => {
    const post = part('post', 'p', {}, {
      params: { diameter: 8, height: 40 },
    } as Partial<AssemblyPartNode>);
    const structure = structureWith([post]);
    expect(assemblyHeightUnits(structure, 7, 10)).toBe(
      Math.ceil(assemblyRiseMm(structure, 10) / 7)
    );
  });
});

describe('assemblyOverhangMm', () => {
  const blockParams = { params: { width: 40, depth: 20, height: 20 } } as Partial<AssemblyPartNode>;

  it('is undefined when every part stays on the plate', () => {
    expect(assemblyOverhangMm(structureWith([part('block', 'b', {}, blockParams)]), EXTENT)).toBe(
      undefined
    );
  });

  it('reports per-side excess for a part past the edge', () => {
    const flush = part('block', 'b', { x: 0, y: 42 }, blockParams);
    expect(assemblyOverhangMm(structureWith([flush]), EXTENT)).toEqual({
      left: 20,
      right: 0,
      front: 0,
      back: 0,
    });
  });

  it('rotates the footprint before measuring', () => {
    const rotated = part('block', 'b', { x: 0, y: 42, rotZDeg: 90 }, blockParams);
    expect(assemblyOverhangMm(structureWith([rotated]), EXTENT)).toEqual({
      left: 10,
      right: 0,
      front: 0,
      back: 0,
    });
  });

  it('ignores cutters', () => {
    const cutter = part('cutter', 'c', { x: -10, y: 42 });
    expect(assemblyOverhangMm(structureWith([cutter]), EXTENT)).toBe(undefined);
  });
});
