// @vitest-environment node
/**
 * Every setting that reaches the shell or the base socket must reach its cache
 * key too. `featureCacheKeyDiscipline.test.ts` holds each `FeatureBuilder` to
 * that; the shell and the socket write their keys by hand, outside the builder
 * protocol. This moves one setting at a time and compares a whole bin built on
 * caches warmed by the unedited bin with the same bin built cold.
 *
 * It runs in `generators-heavy`, so on main and NOT on a pull request. After a
 * change to `shellKey` (`context.ts`), `socketCacheKey` (`shapeCache.ts`) or
 * `overhangKey`, run it by hand:
 *
 *   pnpm exec vitest run --project=generators-heavy wholeBinCacheKeys
 *
 * Not judged here: a setting that changes nothing on these bins, a key segment
 * that repeats another one, the wall cutouts in the rim fillet part of the shell
 * key, and the parts that only a lightweight bin reads (its divider footings,
 * fractional edge and magnet anchor).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { DEFAULT_PULL_TAB } from '@/shared/utils/pullTabPlan';
import { getGenerateBin, initBrepjs } from '../__kernel-tests__/wasmInit';
import { clearAllCaches } from '../shapeCache';
import {
  leafEdits,
  leafPaths,
  recordingProxy,
  settle,
  sweepWarmAgainstCold,
  type ParamEdit,
} from './cacheKeySweep';
import { createInitialContext, deriveDimensions } from './context';
import { shellStage } from './stages/shellStage';

/** Optional settings that the shell and the socket never read, or that swap in another build. */
type NotSwept =
  | 'nozzleSizeMm'
  | 'raisedShapes'
  | 'meshAssets'
  | 'cutoutGroupNames'
  | 'cutoutToolSets'
  | 'labelList'
  | 'floorPattern'
  | 'splitConnectors'
  | 'splitToFitBed'
  | 'splitMode'
  | 'surfaceText'
  | 'knifeRest'
  | 'wallLabelSlots'
  | 'slant'
  | 'cellMask';

/**
 * `Required`, because the sweep cannot see an absent setting: a new optional
 * one is a type error here until it has a value below or a line in `NotSwept`.
 */
type SweptBin = Required<Omit<BinParams, NotSwept>> & {
  readonly base: Required<Omit<BinParams['base'], 'trayBottom'>>;
};

/** One compartment: a baked-in grid would move the shell key on most edits, and hide a gap. */
const PLAIN: SweptBin = {
  ...DEFAULT_BIN_PARAMS,
  width: 2,
  depth: 1,
  height: 2,
  gridUnitMmY: 42,
  magnetAnchor: 'edge',
  fractionalEdgeManualX: false,
  fractionalEdgeManualY: false,
  extraWallHeightMm: 0,
  interiorFilletMm: 0,
  pullTab: DEFAULT_PULL_TAB,
  overhang: {
    enabled: true,
    left: 0,
    right: 0,
    front: 0,
    back: 0,
    feet: false,
    customShape: false,
  },
  base: {
    ...DEFAULT_BIN_PARAMS.base,
    lowProfile: false,
    magnetClearance: 0.5,
    magnetCrushRibs: false,
    magnetChamfer: false,
    cornerHolesOnly: false,
    lipTip: 'sharp',
    lipNotches: false,
    rimFillet: false,
    rimFilletRadius: 0.4,
    footLatticeX: 'grid',
    footLatticeY: 'grid',
    lightweightMode: 'interior',
    feet: 'integral',
    feetPinDiameter: 3,
    tile: false,
  },
};

/** The pitch is over 42 mm because `magnetAnchor` does nothing at or below it. */
const OVERHANG: SweptBin = {
  ...PLAIN,
  width: 1.5,
  gridUnitMm: 50,
  gridUnitMmY: 46,
  compartments: { ...PLAIN.compartments, cols: 2, cells: [0, 1] },
  base: { ...PLAIN.base, style: 'magnet_and_screw' },
  overhang: { ...PLAIN.overhang, left: 9, right: 3, back: 2, feet: true },
};

/** Small and without a lip, because every loft of a tapered wall is slow. */
const TAPERED: SweptBin = {
  ...PLAIN,
  width: 1,
  base: { ...PLAIN.base, stackingLip: false },
  overhang: {
    ...PLAIN.overhang,
    left: 4,
    right: 3,
    front: 2,
    back: 2,
    taper: {
      enabled: true,
      profile: 'chamfer',
      bandHeight: 5,
      left: 2,
      right: 1,
      front: 1,
      back: 1,
    },
  },
};

const RIM: SweptBin = {
  ...PLAIN,
  width: 1,
  height: 3,
  wallThickness: 2,
  interiorFilletMm: 2,
  base: { ...PLAIN.base, stackingLip: false, rimFillet: true },
  pullTab: { ...DEFAULT_PULL_TAB, enabled: true, width: 25 },
};

interface Fixture {
  readonly name: string;
  readonly params: SweptBin;
  /** Settings to move, each with everything under it. Absent: all that the shell stage reads. */
  readonly only?: readonly string[];
  /** Values the one entry per path in `PERTURBATIONS` does not reach. */
  readonly extra?: readonly ParamEdit[];
  /** Settings that must change this bin, so that a sweep gone blind fails. */
  readonly mustMove: readonly string[];
}

const FIXTURES: readonly Fixture[] = [
  {
    name: 'plain',
    params: PLAIN,
    extra: [
      { path: 'style', next: 'solid' },
      { path: 'base.style', next: 'magnet' },
      { path: 'base.style', next: 'screw' },
      { path: 'cellMask', next: { cols: 4, rows: 2, cells: [1, 1, 1, 1, 1, 1, 0, 0] } },
    ],
    mustMove: [
      'width',
      'depth',
      'height',
      'gridUnitMm',
      'gridUnitMmY',
      'heightUnitMm',
      'wallThickness',
      'extraWallHeightMm',
      'cellMask',
      'overhang.left',
      'base.stackingLip',
      'base.lipTip',
      'base.lipNotches',
      'base.halfSockets',
      'base.footLatticeX',
      'base.lowProfile',
      'base.lightweight',
      'base.spacer',
      'base.tile',
    ],
  },
  {
    name: 'overhang with magnets',
    params: OVERHANG,
    only: [
      'width',
      'depth',
      'gridUnitMm',
      'gridUnitMmY',
      'fractionalEdgeX',
      'fractionalEdgeY',
      'magnetAnchor',
      'compartments',
      'base',
      'overhang',
    ],
    mustMove: [
      'fractionalEdgeX',
      'magnetAnchor',
      'compartments.cells',
      'compartments.thickness',
      'base.magnetDiameter',
      'base.magnetDepth',
      'base.screwDiameter',
      'base.magnetCrushRibs',
      'base.magnetChamfer',
      'base.cornerHolesOnly',
      'overhang.feet',
    ],
  },
  {
    name: 'overhang with a wall taper',
    params: TAPERED,
    only: ['overhang.taper'],
    mustMove: [
      'overhang.taper.enabled',
      'overhang.taper.profile',
      'overhang.taper.bandHeight',
      'overhang.taper.left',
      'overhang.taper.right',
      'overhang.taper.front',
      'overhang.taper.back',
    ],
  },
  {
    name: 'rim fillet with a pull tab',
    params: RIM,
    only: [
      'style',
      'wallThickness',
      'interiorFilletMm',
      'compartments',
      'pullTab',
      'scoop.enabled',
      'walls.enabled',
      'label.enabled',
      'base.stackingLip',
      'base.rimFillet',
      'base.rimFilletRadius',
    ],
    extra: [{ path: 'pullTab.walls', next: ['back', 'left'] }],
    mustMove: [
      'interiorFilletMm',
      'scoop.enabled',
      'walls.enabled',
      'base.rimFillet',
      'base.rimFilletRadius',
      'pullTab.enabled',
      'pullTab.walls',
      'pullTab.thickness',
      'pullTab.width',
      'pullTab.height',
      'pullTab.topRadius',
      'pullTab.rootRadius',
    ],
  },
];

/**
 * Leaves the shell stage can read. Every top-level leaf counts, because a guard
 * can hide the read of one on this bin.
 */
function shellLeaves(params: BinParams): string[] {
  clearAllCaches();
  const read = new Set<string>();
  const recorded = recordingProxy(params, read);
  const { solid, deferredSolid } = shellStage.execute({
    ...createInitialContext(params),
    params: recorded,
    dimensions: deriveDimensions(recorded, false),
  });
  solid?.delete();
  deferredSolid?.delete();
  return leafPaths(params).filter((leaf) => !leaf.includes('.') || isUnder(leaf, [...read]));
}

function isUnder(leaf: string, paths: readonly string[]): boolean {
  return paths.some((path) => leaf === path || leaf.startsWith(`${path}.`));
}

beforeAll(async () => {
  await initBrepjs();
}, 60_000);

describe('shell and socket cache keys', () => {
  it.each(FIXTURES)(
    'separate every setting that moves the bin: $name',
    ({ params, only, extra = [], mustMove }) => {
      const leaves = only
        ? leafPaths(params).filter((leaf) => isUnder(leaf, only))
        : shellLeaves(params);
      const { edits, undeclared } = leafEdits(params, leaves);
      expect(undeclared, 'Give each an alternative value in PERTURBATIONS.').toEqual([]);

      const { stale, moved } = sweepWarmAgainstCold<BinParams>({
        base: params,
        edits: [...edits, ...extra],
        settle,
        build: (edited) => getGenerateBin()(edited),
        clearCaches: clearAllCaches,
      });

      expect(
        stale,
        'A warm cache served the geometry of other settings. The shell key, the socket key or one below them omits this setting.'
      ).toEqual([]);
      expect(moved).toEqual(expect.arrayContaining([...mustMove]));
    },
    240_000
  );
});
