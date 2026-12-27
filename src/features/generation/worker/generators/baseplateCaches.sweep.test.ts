// @vitest-environment node
/**
 * Every setting that reaches the slab with its pockets must reach
 * `slabPocketsCacheKey` or `pocketCacheKey` too. This moves one setting at a
 * time and compares a plate built on caches warmed by the unedited plate with
 * the same plate built cold.
 *
 * A setting that changes nothing on this plate is not judged. That holds for
 * `wholeCellsOnly`, which needs an outline, and for the edge kinds, which need
 * rounded corners or connectors. The slab is cached before those two, so its key
 * omits the edge kinds. `baseplateCacheKeys.test.ts` covers that.
 *
 * Nor are the slab key's own segments for the magnet holes, their depth and the
 * screw pad: its floor depth is the sum of the three and the solid floor, so
 * only two settings that trade places need them.
 *
 * Of the screw settings only the switch counts, with the screws off in `PLATE`.
 * The others reach the key as the hole positions that the pocket loop reads.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { mm } from '@/core/types';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import type { MeshData } from '../../bridge/types';
import { getGenerateBaseplate, initBrepjs } from './__kernel-tests__/wasmInit';
import { clearBaseplateCaches } from './baseplateCaches';
import { leafEdits, leafPaths, sweepWarmAgainstCold } from './pipeline/cacheKeySweep';

/** Optional settings applied after the slab is cached, or never read by the generator. */
type NotSwept =
  | 'connectorFilter'
  | 'cornerRadii'
  | 'fitCheckTag'
  | 'mountMagnets'
  | 'outline'
  | 'splitOverride'
  | 'stackPrint';

/**
 * `Required`, because the sweep cannot move an absent setting: a new optional
 * one, of the plate or of these groups, is a type error until it has a value
 * below or a line in `NotSwept`.
 */
type SweptPlate = Required<Omit<ResolvedBaseplateParams, NotSwept>> & {
  readonly [Group in 'edges' | 'outlineOverhang' | 'screwHoles']: Required<
    NonNullable<ResolvedBaseplateParams[Group]>
  >;
};

/**
 * The left margin holds a half cell and a clipped one, and the right one stays
 * solid. The screws are off, because the key holds their positions: with a screw
 * in the floor, a new width moves the key even when the key omits the width.
 */
const PLATE: SweptPlate = {
  width: 1.5,
  depth: 1.5,
  gridUnitMm: 42,
  gridUnitMmY: 40,
  magnetHoles: false,
  magnetDiameter: 6.5,
  magnetDepth: 2.4,
  magnetCrushRibs: false,
  magnetChamfer: false,
  magnetPopOutHoles: false,
  magnetAnchor: 'edge',
  lowProfileBase: false,
  stackSeamTrimMm: 0,
  paddingLeft: 30,
  paddingRight: 4,
  paddingFront: 0,
  paddingBack: 0,
  fractionalEdgeX: 'end',
  fractionalEdgeY: 'end',
  overTile: true,
  overTileHalfGrid: true,
  overTileHalfGridSolidLeftover: false,
  wholeCellsOnly: false,
  edges: { left: 'exterior', right: 'exterior', front: 'exterior', back: 'exterior' },
  outlineOverhang: { left: 0, right: 0, front: 0, back: 0 },
  outlineIsCornerRounding: false,
  connectorNubs: false,
  invertDovetails: false,
  preferIdenticalPieces: false,
  connectorStyle: 'dovetail',
  connectorSlotsAllEdges: false,
  connectorFitOffset: 0,
  nozzleSizeMm: 0.4,
  lightweight: true,
  ecoPlate: false,
  solidFloor: false,
  solidFloorThickness: 0.8,
  screwHoles: {
    enabled: false,
    diameter: mm(4),
    headStyle: 'countersink',
    headDiameter: mm(8),
    counterboreDepth: mm(3),
    screwsPerPiece: 1,
    edgeInsetCells: 0,
    cellCorner: 'outer',
  },
  screwPadThicknessMm: 3,
  cornerRadius: 0,
  detachMargins: false,
  detachMarginConnector: false,
};

/** With no pad under it, a new floor reaches the pocket key through `throughCut` alone. */
const PLATE_WITHOUT_PAD: SweptPlate = {
  ...PLATE,
  overTile: false,
  paddingLeft: 0,
  paddingRight: 0,
  screwPadThicknessMm: 0,
};

/** Settings of the slab key that must change this plate, so that a sweep gone blind fails. */
const MUST_MOVE = [
  'width',
  'depth',
  'gridUnitMm',
  'gridUnitMmY',
  'magnetHoles',
  'solidFloor',
  'lowProfileBase',
  'screwPadThicknessMm',
  'paddingLeft',
  'paddingRight',
  'paddingFront',
  'paddingBack',
  'outlineOverhang.left',
  'outlineOverhang.right',
  'outlineOverhang.front',
  'outlineOverhang.back',
  'fractionalEdgeX',
  'fractionalEdgeY',
  'overTile',
  'overTileHalfGrid',
  'overTileHalfGridSolidLeftover',
  'screwHoles.enabled',
  'outline',
];

/** Drops the half cell and the clipped cell of the left margin. */
const OUTLINE_WITHOUT_LEFT_MARGIN: ResolvedBaseplateParams['outline'] = {
  vertices: [
    { x: 30, y: 0 },
    { x: 97, y: 0 },
    { x: 97, y: 60 },
    { x: 30, y: 60 },
  ],
};

const buildDraft = (params: ResolvedBaseplateParams): MeshData =>
  getGenerateBaseplate()(params, () => undefined, false, undefined, true);

beforeAll(async () => {
  await initBrepjs();
}, 60_000);

describe('slab and pocket cache keys', () => {
  it('separate every setting that moves the plate', () => {
    const { edits, undeclared } = leafEdits(PLATE, leafPaths(PLATE));
    expect(undeclared, 'Give each an alternative value in PERTURBATIONS.').toEqual([]);

    const { stale, moved } = sweepWarmAgainstCold<ResolvedBaseplateParams>({
      base: PLATE,
      edits: [
        ...edits,
        { path: 'outline', next: OUTLINE_WITHOUT_LEFT_MARGIN },
        // A pocket cutter reaches 1 mm below the slab, which hides a smaller step.
        { path: 'screwPadThicknessMm', next: 6 },
      ],
      build: buildDraft,
      clearCaches: clearBaseplateCaches,
    });

    expect(
      stale,
      'A warm cache served the geometry of other settings. The slab key or the pocket key omits this setting.'
    ).toEqual([]);
    expect(moved).toEqual(expect.arrayContaining(MUST_MOVE));
  }, 240_000);

  it('separate a pocket with a floor from a through-cut one', () => {
    const { stale, moved } = sweepWarmAgainstCold<ResolvedBaseplateParams>({
      base: PLATE_WITHOUT_PAD,
      edits: [
        { path: 'magnetHoles', next: true },
        { path: 'solidFloor', next: true },
      ],
      build: buildDraft,
      clearCaches: clearBaseplateCaches,
    });
    expect(stale, 'A warm cache served the pocket of the other floor.').toEqual([]);
    expect(moved).toEqual(['magnetHoles', 'solidFloor']);
  }, 60_000);
});

describe('the sweep itself', () => {
  it('reports the edits that a short key cannot tell apart, a mirror image included', () => {
    const byWidth = new Map<number, MeshData>();
    const { stale } = sweepWarmAgainstCold<ResolvedBaseplateParams>({
      base: PLATE_WITHOUT_PAD,
      edits: [
        { path: 'width', next: 2 },
        { path: 'depth', next: 2 },
        { path: 'fractionalEdgeX', next: 'start' },
      ],
      build: (params) => {
        const mesh = byWidth.get(params.width) ?? buildDraft(params);
        byWidth.set(params.width, mesh);
        return mesh;
      },
      clearCaches: () => {
        byWidth.clear();
        clearBaseplateCaches();
      },
    });
    expect(stale).toEqual(['depth: 1.5 -> 2', 'fractionalEdgeX: "end" -> "start"']);
  }, 60_000);
});
