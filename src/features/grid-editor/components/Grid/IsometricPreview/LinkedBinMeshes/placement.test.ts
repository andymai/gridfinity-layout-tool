import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import type { BinId } from '@/core/types';
import { binId, designId, gridUnits } from '@/core/types';
import { createTestBin } from '@/test/testUtils';
import type { BinRenderData } from '@/shared/hooks/useExplodedLayerView';
import { quarterTurnUpdates } from '@/shared/utils/rotation';
import {
  designMeshTransform,
  placementTurnRadians,
  isRotatedPlacement,
  designEntryFor,
  partitionByDesignMesh,
} from './placement';
import type { DesignGeometryEntry } from './useDesignGeometries';

const D1 = designId('design-1');
const LINKED = binId('linked');

function makeBinData(overrides: Partial<BinRenderData> = {}): BinRenderData {
  return {
    bin: createTestBin(),
    x: 0,
    y: 0,
    z: 0,
    height: 1,
    clearanceHeight: 0,
    color: '#ff0000',
    opacity: 1,
    ...overrides,
  };
}

function makeEntry(): DesignGeometryEntry {
  return { sig: 'd1:t1', geometry: new THREE.BufferGeometry(), width: 2, depth: 1 };
}

describe('designMeshTransform', () => {
  const X = 42;
  const Y = 22;

  /** World size of a design's mm box, inside the scene's stretched bin group. */
  function worldSize(
    bin: { width: number; depth: number; halfTurned?: boolean },
    boxMm: readonly [number, number, number]
  ): THREE.Vector3 {
    const { turn, scale } = designMeshTransform(bin, { width: 2, depth: 1 }, X, Y);
    const scene = new THREE.Group();
    scene.scale.set(1, Y / X, 1);
    const placed = new THREE.Group();
    placed.rotation.z = turn;
    placed.scale.set(...scale);
    placed.add(new THREE.Mesh(new THREE.BoxGeometry(...boxMm)));
    scene.add(placed);
    scene.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(scene).getSize(new THREE.Vector3());
  }

  it.each([
    { name: 'as designed', bin: { width: 2, depth: 1 }, box: [2 * X, Y, 21] as const },
    {
      name: 'half a turn round',
      bin: { width: 2, depth: 1, halfTurned: true },
      box: [2 * X, Y, 21] as const,
    },
    // Turned, the design is built with the pitches swapped.
    { name: 'a quarter turn round', bin: { width: 1, depth: 2 }, box: [2 * Y, X, 21] as const },
  ])('fills the cells of a non-square grid $name', ({ bin, box }) => {
    const size = worldSize(bin, box);
    expect(size.x).toBeCloseTo(bin.width, 6);
    expect(size.y).toBeCloseTo((bin.depth * Y) / X, 6);
    expect(size.z).toBeCloseTo(21 / X, 6);
  });
});

describe('isRotatedPlacement', () => {
  it('is false when bin matches the design footprint', () => {
    expect(isRotatedPlacement(2, 1, 2, 1)).toBe(false);
  });

  it('is true when bin dimensions are swapped relative to the design', () => {
    expect(isRotatedPlacement(1, 2, 2, 1)).toBe(true);
  });

  it('is false for square designs (rotation is a no-op)', () => {
    expect(isRotatedPlacement(2, 2, 2, 2)).toBe(false);
  });

  it('is false when dimensions mismatch entirely (stale link)', () => {
    expect(isRotatedPlacement(3, 1, 2, 1)).toBe(false);
  });
});

describe('designEntryFor', () => {
  it('resolves the entry for a linked bin', () => {
    const entry = makeEntry();
    const geometries = new Map<BinId, DesignGeometryEntry>([[LINKED, entry]]);
    const binData = makeBinData({ bin: createTestBin({ id: LINKED, linkedDesignId: D1 }) });

    expect(designEntryFor(binData, geometries)).toBe(entry);
    entry.geometry.dispose();
  });

  it('returns undefined for unlinked bins', () => {
    const geometries = new Map<BinId, DesignGeometryEntry>([[LINKED, makeEntry()]]);
    const unlinked = makeBinData({ bin: createTestBin({ id: LINKED }) });
    expect(designEntryFor(unlinked, geometries)).toBeUndefined();
  });
});

describe('partitionByDesignMesh', () => {
  it('splits bins into mesh-backed and plain groups', () => {
    const entry = makeEntry();
    const geometries = new Map<BinId, DesignGeometryEntry>([[LINKED, entry]]);
    const linked = makeBinData({
      bin: createTestBin({ id: LINKED, linkedDesignId: D1 }),
    });
    const plain = makeBinData({ bin: createTestBin({ id: 'plain' } as never) });

    const { designMeshBins, plainBins } = partitionByDesignMesh([linked, plain], geometries);

    expect(designMeshBins).toHaveLength(1);
    expect(designMeshBins[0].binData).toBe(linked);
    expect(designMeshBins[0].entry).toBe(entry);
    expect(plainBins).toEqual([plain]);
    entry.geometry.dispose();
  });

  it('keeps linked bins plain while their mesh is unresolved', () => {
    const geometries = new Map<BinId, DesignGeometryEntry>();
    const linked = makeBinData({ bin: createTestBin({ linkedDesignId: D1 }) });

    const { designMeshBins, plainBins } = partitionByDesignMesh([linked], geometries);

    expect(designMeshBins).toHaveLength(0);
    expect(plainBins).toEqual([linked]);
  });

  it('draws a custom shape with no mesh as one box per rectangle of its cells', () => {
    // A 2u × 2u L: the back right grid unit is left out.
    const cellMask = {
      cols: 4,
      rows: 4,
      cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
    };
    const shaped = makeBinData({
      bin: createTestBin({
        x: gridUnits(1),
        y: gridUnits(1),
        width: gridUnits(2),
        depth: gridUnits(2),
        cellMask,
      }),
      x: 1,
      y: 1,
    });

    const { plainBins } = partitionByDesignMesh([shaped], new Map());

    const boxes = plainBins.map((b) => [b.x, b.y, b.bin.width, b.bin.depth]);
    expect(boxes).toEqual([
      [1, 1, 2, 1],
      [1, 2, 1, 1],
    ]);
  });
});

describe('placementTurnRadians', () => {
  it('is zero for a bin standing as its design was drawn', () => {
    expect(placementTurnRadians({ width: 2, depth: 1 }, 2, 1)).toBe(0);
  });

  it('adds a quarter for a swapped footprint', () => {
    expect(placementTurnRadians({ width: 1, depth: 2 }, 2, 1)).toBeCloseTo(Math.PI / 2);
  });

  it('adds a half for a half-turned bin', () => {
    expect(placementTurnRadians({ width: 2, depth: 1, halfTurned: true }, 2, 1)).toBeCloseTo(
      Math.PI
    );
    expect(placementTurnRadians({ width: 1, depth: 2, halfTurned: true }, 2, 1)).toBeCloseTo(
      (3 * Math.PI) / 2
    );
  });

  it('half turns a square design, which never takes a quarter', () => {
    expect(placementTurnRadians({ width: 2, depth: 2, halfTurned: true }, 2, 2)).toBeCloseTo(
      Math.PI
    );
  });
});

describe('pressing Rotate on a linked bin', () => {
  /** The mesh's turn in quarters after each of `presses` presses. */
  function walk(design: { width: number; depth: number }, presses: number): number[] {
    let bin = createTestBin({
      width: gridUnits(design.width),
      depth: gridUnits(design.depth),
      linkedDesignId: designId('d1'),
    });
    const turns: number[] = [];
    for (let i = 0; i < presses; i++) {
      bin = { ...bin, ...quarterTurnUpdates(bin) };
      turns.push(
        Math.round(placementTurnRadians(bin, design.width, design.depth) / (Math.PI / 2)) % 4
      );
    }
    return turns;
  }

  it('walks a wide design through all four orientations, turning one way', () => {
    expect(walk({ width: 2, depth: 1 }, 4)).toEqual([1, 2, 3, 0]);
  });

  it('walks a tall design through all four orientations, turning one way', () => {
    expect(walk({ width: 1, depth: 2 }, 4)).toEqual([3, 2, 1, 0]);
  });
});
