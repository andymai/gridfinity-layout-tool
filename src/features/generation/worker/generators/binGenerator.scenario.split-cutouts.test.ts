// @vitest-environment node
/**
 * Cutouts on solid bins must survive the boolean-intersection split path.
 * featuresStage hands each cutout shape to booleanStage's cutAllBisect as
 * an independent cutTarget so a single bad tool no longer drops the whole
 * set, and export passes pick up `simplify` topology cleanup.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { DEFAULT_SPLIT_CONNECTOR_CONFIG } from '@/features/bin-designer/constants/defaults';
import type { BinParams, Cutout, SplitConnectorConfig } from '@/shared/types/bin';
import { initBrepjs, getGenerateBin, getGenerateSplitPreview } from './__kernel-tests__/wasmInit';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import {
  cutoutDepthFrame,
  floorUnderCutout,
  splitSideB,
  withResolvedCutoutDepths,
} from '@/shared/utils/cutoutDepth';

beforeAll(async () => {
  await initBrepjs();
}, 30000);

const NO_CONNECTORS: SplitConnectorConfig = {
  ...DEFAULT_SPLIT_CONNECTOR_CONFIG,
  enabled: false,
};

const SOLID_LIPPED_BIN: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  width: 6,
  depth: 2,
  height: 3,
  base: { ...DEFAULT_BIN_PARAMS.base, solid: true, stackingLip: true },
};

function makeRectCutout(overrides: Partial<Cutout> = {}): Cutout {
  return {
    id: 'cutout-1',
    shape: 'rectangle',
    x: 30,
    y: 20,
    width: 40,
    depth: 40,
    cutDepth: 10,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
    ...overrides,
  };
}

// Buckets the mesh's z values to 0.5mm precision. A carved cavity introduces
// a new internal floor surface at z = rim − cutDepth, so the bucket set
// gains an entry the no-cutout baseline doesn't have.
function zLevels(...meshes: readonly Float32Array[]): Set<number> {
  const levels = new Set<number>();
  for (const verts of meshes) {
    for (let i = 2; i < verts.length; i += 3) {
      levels.add(Math.round(verts[i] * 2) / 2);
    }
  }
  return levels;
}

function pieceZLevels(pieces: readonly { vertices: Float32Array }[]): Set<number> {
  return zLevels(...pieces.map((p) => p.vertices));
}

describe('split + top-down cutouts', () => {
  it('carves a cavity floor that the no-cutout baseline lacks (unsplit and split)', () => {
    const generateBin = getGenerateBin();
    const generateSplitPreview = getGenerateSplitPreview();
    const cutout = makeRectCutout();

    const unsplitBase = zLevels(
      generateBin({ ...SOLID_LIPPED_BIN, cutouts: [] }, undefined, true).vertices
    );
    const unsplitCut = zLevels(
      generateBin({ ...SOLID_LIPPED_BIN, cutouts: [cutout] }, undefined, true).vertices
    );
    expect(
      [...unsplitCut].filter((z) => !unsplitBase.has(z)),
      'unsplit: cavity should introduce a z level the no-cutout baseline lacks'
    ).not.toHaveLength(0);

    const splitBase = pieceZLevels(
      generateSplitPreview({ ...SOLID_LIPPED_BIN, cutouts: [] }, [0], [], NO_CONNECTORS).pieces
    );
    const splitCut = pieceZLevels(
      generateSplitPreview({ ...SOLID_LIPPED_BIN, cutouts: [cutout] }, [0], [], NO_CONNECTORS)
        .pieces
    );
    expect(
      [...splitCut].filter((z) => !splitBase.has(z)),
      'split: cavity should introduce a z level the no-cutout split baseline lacks'
    ).not.toHaveLength(0);
  }, 120000);

  it('straddling cutout leaves a cavity floor in both split pieces', () => {
    const generateSplitPreview = getGenerateSplitPreview();
    const straddler = makeRectCutout({ x: 95, width: 60, cutDepth: 12 });

    const baselinePieces = generateSplitPreview(
      { ...SOLID_LIPPED_BIN, cutouts: [] },
      [0],
      [],
      NO_CONNECTORS
    ).pieces;
    const withCutPieces = generateSplitPreview(
      { ...SOLID_LIPPED_BIN, cutouts: [straddler] },
      [0],
      [],
      NO_CONNECTORS
    ).pieces;

    for (let i = 0; i < 2; i++) {
      const base = zLevels(baselinePieces[i].vertices);
      const newLevels = [...zLevels(withCutPieces[i].vertices)].filter((z) => !base.has(z));
      expect(
        newLevels,
        `piece ${withCutPieces[i].label}: straddling cavity should add a z level`
      ).not.toHaveLength(0);
    }
  }, 120000);

  it('a degenerate cutout in the set is skipped without dropping the others', () => {
    // Zero-size cutouts are filtered before they reach the boolean (the
    // shape builder returns null for non-positive dimensions), so this
    // pins the filter behaviour rather than cutAllBisect's bisect path.
    // A real bisect-recovery regression test needs a tool that builds
    // successfully but fails inside cut() — none of our 20+ permutations
    // surface one consistently, so we cover the architecture via this
    // weaker but realistic property.
    const generateBin = getGenerateBin();
    const bad: Cutout = makeRectCutout({ id: 'bad', x: 100, width: 0, depth: 0 });
    const good = makeRectCutout({ id: 'good', x: 20, y: 20, width: 30, depth: 30, cutDepth: 8 });

    const base = zLevels(
      generateBin({ ...SOLID_LIPPED_BIN, cutouts: [] }, undefined, true).vertices
    );
    const mixed = zLevels(
      generateBin({ ...SOLID_LIPPED_BIN, cutouts: [bad, good] }, undefined, true).vertices
    );
    expect(
      [...mixed].filter((z) => !base.has(z)),
      'the good cutout should still carve a cavity alongside a filtered-out degenerate tool'
    ).not.toHaveLength(0);
  }, 120000);
});

describe('split + a pocket that opens the floor at the seam', () => {
  const CONNECTORS: SplitConnectorConfig = { ...DEFAULT_SPLIT_CONNECTOR_CONFIG, enabled: true };
  const { innerW, innerD } = cutoutInterior(SOLID_LIPPED_BIN);

  // Centred on the seam and across nearly all of the floor's depth, so the
  // whole floor scarf falls inside it.
  function onSeam(overrides: Partial<Cutout>): BinParams {
    return withResolvedCutoutDepths({
      ...SOLID_LIPPED_BIN,
      cutouts: [
        makeRectCutout({ x: innerW / 2 - 30, y: 4, width: 60, depth: innerD - 8, ...overrides }),
      ],
    });
  }

  /** How far the left piece reaches toward its right neighbour. */
  function leftPieceReach(params: BinParams, connectors: SplitConnectorConfig): number {
    const left = getGenerateSplitPreview()(params, [0], [], connectors).pieces[0];
    let reach = -Infinity;
    for (let i = 0; i < left.vertices.length; i += 3) {
      reach = Math.max(reach, left.vertices[i] ?? reach);
    }
    return reach;
  }

  it('leaves no scarf in the hole of a through pocket', () => {
    const params = onSeam({ depthMode: 'through' });
    expect(leftPieceReach(params, CONNECTORS)).toBeCloseTo(
      leftPieceReach(params, NO_CONNECTORS),
      2
    );
  }, 120000);

  /** The top of the left piece's scarf tongue, past the seam. */
  function tongueTop(params: BinParams): number {
    const seam = leftPieceReach(params, NO_CONNECTORS);
    const left = getGenerateSplitPreview()(params, [0], [], CONNECTORS).pieces[0];
    let top = -Infinity;
    for (let i = 0; i + 2 < left.vertices.length; i += 3) {
      if ((left.vertices[i] ?? seam) > seam + 0.05) {
        top = Math.max(top, left.vertices[i + 2] ?? top);
      }
    }
    expect(top).toBeGreaterThan(-Infinity);
    return top;
  }

  /** Whether a pocket floor at `floorZ` lies within the scarf's height. */
  function inScarf(params: BinParams, floorZ: number): boolean {
    return floorZ - params.wallThickness < cutoutDepthFrame(params).baseMm;
  }

  it('keeps the scarf below the floor of a pocket that keeps a thin one', () => {
    const params = onSeam({ depthMode: 'floor', floorMm: 0 });
    const pocket = params.cutouts[0];
    if (!pocket) throw new Error('no pocket');
    const pocketFloorZ = floorUnderCutout(pocket, cutoutDepthFrame(params));
    expect(inScarf(params, pocketFloorZ)).toBe(true);
    expect(tongueTop(params)).toBeLessThanOrEqual(pocketFloorZ + 0.01);
  }, 120000);

  it('reads the depth of a floor-mode pocket before its stored depth is resolved', () => {
    const stale: BinParams = {
      ...SOLID_LIPPED_BIN,
      cutouts: [
        makeRectCutout({
          x: innerW / 2 - 30,
          y: 4,
          width: 60,
          depth: innerD - 8,
          cutDepth: 8,
          depthMode: 'floor',
          floorMm: 0,
        }),
      ],
    };
    const resolved = withResolvedCutoutDepths(stale).cutouts[0];
    if (!resolved) throw new Error('no pocket');
    expect(resolved.cutDepth).not.toBe(8);
    const pocketFloorZ = floorUnderCutout(resolved, cutoutDepthFrame(stale));
    expect(tongueTop(stale)).toBeLessThanOrEqual(pocketFloorZ + 0.01);
  }, 120000);

  it('keeps the scarf below side B of a pocket cut to two depths', () => {
    // Side B is the half right of the line, where the left piece's tongue lies.
    const params = onSeam({
      cutDepth: 8,
      split: {
        a: { x: 0, y: -10 },
        b: { x: 0, y: 10 },
        cutDepth: 8,
        depthMode: 'floor',
        floorMm: 0,
      },
    });
    const pocket = params.cutouts[0];
    if (!pocket) throw new Error('no pocket');
    const frame = cutoutDepthFrame(params);
    expect(inScarf(params, floorUnderCutout(pocket, frame))).toBe(false);
    const sideBFloorZ = floorUnderCutout(splitSideB(pocket), frame);
    expect(inScarf(params, sideBFloorZ)).toBe(true);
    expect(tongueTop(params)).toBeLessThanOrEqual(sideBFloorZ + 0.01);
  }, 120000);

  /** Loose parts of a mesh, its vertices welded by position. */
  function partCount(vertices: Float32Array, indices: Uint32Array): number {
    const ids = new Map<string, number>();
    const parent: number[] = [];
    const find = (i: number): number => {
      let r = i;
      while (parent[r] !== r) r = parent[r] ?? r;
      return r;
    };
    const weld = (v: number): number => {
      const key = [0, 1, 2].map((k) => Math.round((vertices[v * 3 + k] ?? 0) * 1e3)).join(',');
      let id = ids.get(key);
      if (id === undefined) {
        id = parent.length;
        ids.set(key, id);
        parent.push(id);
      }
      return id;
    };
    for (let t = 0; t + 2 < indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => find(weld(indices[t + k] ?? 0)));
      parent[b ?? 0] = a ?? 0;
      parent[find(c ?? 0)] = a ?? 0;
    }
    return new Set(parent.map((_, i) => find(i))).size;
  }

  it('drops a scarf that a narrow pocket across the tongue would leave loose', () => {
    const params = onSeam({ x: innerW / 2 + 0.2, width: 0.6, depthMode: 'through' });
    const left = getGenerateSplitPreview()(params, [0], [], CONNECTORS).pieces[0];
    expect(partCount(left.vertices, left.indices)).toBe(1);
  }, 120000);

  it('keeps the scarf under a pocket that keeps its floor', () => {
    const params = onSeam({ cutDepth: 8 });
    expect(leftPieceReach(params, CONNECTORS)).toBeGreaterThan(
      leftPieceReach(params, NO_CONNECTORS) + 0.5
    );
  }, 120000);
});
