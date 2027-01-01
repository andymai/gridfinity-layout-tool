// @vitest-environment node
/**
 * Every setting that reaches the shell or the base socket must reach its cache
 * key too. `featureCacheKeyDiscipline.test.ts` holds each `FeatureBuilder` to
 * that; the shell and the socket write their keys by hand, outside the builder
 * protocol. This moves one setting at a time and compares a whole bin built on
 * caches warmed by the unedited bin with the same bin built cold.
 *
 * It runs in `generators-heavy`, so on main and NOT on a pull request. After a
 * change to `shellKey` (`context.ts`), to `socketCacheKey` (`shapeCache.ts`) or
 * to a helper that writes a part of one, such as `overhangKey` or `hashMask`,
 * run it by hand:
 *
 *   pnpm exec vitest run --project=generators-heavy wholeBinCacheKeys
 *
 * Not judged here:
 *  - a setting that changes nothing on these bins, and a key segment that repeats
 *    another one;
 *  - what only a lightweight bin cuts into its shell: its magnet and screw pads,
 *    their anchor, and its divider footings;
 *  - in the rim fillet part of the shell key, each setting of the scoop, of the
 *    wall cutouts and of the label tab. Only the switch of each is moved.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type {
  BinParams,
  CompartmentConfig,
  CutoutConfig,
  OverhangConfig,
  PullTabConfig,
  WallTaperConfig,
} from '@/shared/types/bin';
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

/**
 * Optional settings that these bins leave out. One sweep adds a `cellMask`. The
 * shell and the socket do not read the others here, except to rule out a pull tab.
 */
type NotSwept =
  | 'nozzleSizeMm'
  | 'raisedShapes'
  | 'meshAssets'
  | 'cutoutGroupNames'
  | 'cutoutToolSets'
  | 'labelList'
  | 'floorPattern'
  | 'floorTexture'
  | 'wallTexture'
  | 'splitConnectors'
  | 'splitToFitBed'
  | 'splitMode'
  | 'surfaceText'
  | 'knifeRest'
  | 'wallLabelSlots'
  | 'lowFront'
  | 'slant'
  | 'cellMask';

/** Per-compartment texts, colors, label plates and tabs, and what only the editor reads. */
type NotSweptCompartments =
  | 'compartmentTexts'
  | 'compartmentColors'
  | 'compartmentColorScopes'
  | 'labelPlateWidths'
  | 'labelIcons'
  | 'labelTabsOff'
  | 'drawnUnitCells'
  | 'stash'
  | 'mergeBackground'
  | 'backgroundIds';

/**
 * `Required`, because the sweep cannot move an absent setting: a new optional
 * one of the bin, or of a group named here, is a type error until it has a value
 * below or is left out by name. The other groups keep their optional settings,
 * and `ABSENT_BY_DESIGN` guards those when the test runs.
 */
type SweptBin = Required<Omit<BinParams, NotSwept>> & {
  readonly base: Required<Omit<BinParams['base'], 'trayBottom'>>;
  readonly compartments: Required<Omit<CompartmentConfig, NotSweptCompartments>>;
  readonly cutoutConfig: Required<Omit<CutoutConfig, 'spacing'>>;
  readonly overhang: Required<Omit<OverhangConfig, 'taper'>> & {
    readonly taper?: Required<Omit<WallTaperConfig, 'angleDeg'>>;
  };
  readonly pullTab: Required<Omit<PullTabConfig, 'walls' | 'centerAxis'>>;
};

/** Settings that the shell stage may find absent on a bin. Any other one fails the test. */
const ABSENT_BY_DESIGN: readonly string[] = [
  // Swept, but only some of the bins have a value for it.
  'cellMask',
  'overhang.taper',
  'pullTab.walls',
  // Read only to find out whether a pull tab can stand on the walls.
  'surfaceText',
  'wallLabelSlots',
  'lowFront',
];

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
  compartments: {
    ...DEFAULT_BIN_PARAMS.compartments,
    dividerHeight: 'auto',
    dividerOverrides: [],
    floorRaises: [],
  },
  cutoutConfig: { topOffset: 0, fillReference: 'rim' },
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
    footWallThickness: 3,
    feet: 'integral',
    feetPinDiameter: 3,
    tile: false,
  },
};

const TWO_COMPARTMENTS: SweptBin['compartments'] = {
  ...PLAIN.compartments,
  cols: 2,
  cells: [0, 1],
  dividerOverrides: [
    { compartmentA: 0, compartmentB: 1, offsetStart: 0, offsetEnd: 2, rakeDeg: 0 },
  ],
};

/** The pitch is over 42 mm because `magnetAnchor` does nothing at or below it. */
const OVERHANG: SweptBin = {
  ...PLAIN,
  width: 1.5,
  gridUnitMm: 50,
  gridUnitMmY: 46,
  compartments: TWO_COMPARTMENTS,
  base: { ...PLAIN.base, style: 'magnet_and_screw' },
  overhang: { ...PLAIN.overhang, left: 9, right: 3, back: 2, feet: true },
};

/** Three, because a merge has to leave a divider: one compartment drops the grid from the key. */
const THREE_COMPARTMENTS: SweptBin = {
  ...PLAIN,
  width: 1,
  compartments: { ...PLAIN.compartments, cols: 3, cells: [0, 1, 2] },
};

/** Each edit takes one tab away, so that only the inset of that wall moves the key. */
const FOUR_TABS: SweptBin = {
  ...PLAIN,
  width: 1,
  pullTab: {
    ...DEFAULT_PULL_TAB,
    enabled: true,
    recessDepth: 0,
    walls: ['front', 'back', 'left', 'right'],
  },
};

/** Of the solid feet, only low ones cut their layout into the shell. */
const LOW_FEET: SweptBin = {
  ...OVERHANG,
  compartments: PLAIN.compartments,
  base: { ...PLAIN.base, stackingLip: false, lowProfile: true },
};

/** `fractionalEdgeY` does nothing on a whole depth, which every other bin has. */
const LOW_FEET_HALF_DEPTH: SweptBin = { ...LOW_FEET, depth: 1.5 };

/** On a custom shape the keys hold the overhang only as the shift that `hashMask` adds. */
const CUSTOM_SHAPE: SweptBin & Pick<Required<BinParams>, 'cellMask'> = {
  ...PLAIN,
  cellMask: { cols: 4, rows: 2, cells: [1, 1, 1, 1, 1, 1, 0, 0] },
  overhang: { ...PLAIN.overhang, left: 4, right: 3, front: 2, back: 2, customShape: true },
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

/** The label tab is off, but its lip makes it cut into the fillet once it is on. */
const RIM: SweptBin = {
  ...PLAIN,
  width: 1,
  height: 3,
  wallThickness: 2,
  interiorFilletMm: 2,
  base: { ...PLAIN.base, stackingLip: false, rimFillet: true },
  compartments: { ...PLAIN.compartments, floorRaises: [4] },
  label: { ...PLAIN.label, lip: true },
  pullTab: { ...DEFAULT_PULL_TAB, enabled: true, width: 25 },
};

/** A tab thinner than the wall does not grow the wall, so only the rim part of the key holds it. */
const RIM_THIN_TAB: SweptBin = {
  ...RIM,
  pullTab: { ...RIM.pullTab, thickness: 1.5, widthMode: 'percent', widthPercent: 60 },
};

/**
 * No pull tab, because a wall cutout removes it, which moves the key. The low
 * divider is a wall of its own, so only the rim part of the key holds the grid.
 * The cutout is off, but deep enough to cut into the fillet once it is on.
 */
const RIM_DIVIDED: SweptBin = {
  ...RIM,
  pullTab: DEFAULT_PULL_TAB,
  compartments: { ...TWO_COMPARTMENTS, dividerHeight: 8 },
  walls: { ...PLAIN.walls, left: { ...PLAIN.walls.left, depth: 100 } },
};

/** Flat, because only a flat floor grows with the groove under the dividers. */
const RIM_SLOTTED: SweptBin = {
  ...RIM,
  style: 'slotted',
  interiorFilletMm: 6,
  base: { ...RIM.base, style: 'flat' },
  pullTab: DEFAULT_PULL_TAB,
};

/** The shelf hangs below the rim, so the shell cuts the divider down to it. */
const SPANNING_LABEL: SweptBin = {
  ...PLAIN,
  width: 1,
  height: 4,
  compartments: { ...PLAIN.compartments, cols: 2, cells: [0, 1] },
  label: {
    ...PLAIN.label,
    enabled: true,
    span: true,
    height: 14,
    mode: 'text',
    lip: false,
    rowTexts: [],
    followsExtraWallHeight: false,
  },
};

/**
 * The scoop sends the body through the boolean stage, which keys on the shell and
 * its pin holes. Two cells each way, because only a corner foot's holes move with
 * the pin diameter, and a bin one cell wide stands on bars.
 */
const SCOOPED: SweptBin = {
  ...PLAIN,
  depth: 2,
  height: 3,
  scoop: { ...PLAIN.scoop, enabled: true },
};

const SCOOPED_ON_FEET: SweptBin = {
  ...SCOOPED,
  base: { ...SCOOPED.base, feet: 'detachable' },
};

/** The scoop sends the body through the boolean stage, and the pads end at the feet that the wall changes. */
const UNDERSIDE: SweptBin = {
  ...SCOOPED,
  width: 1,
  depth: 1,
  base: {
    ...PLAIN.base,
    style: 'magnet_and_screw',
    lightweight: true,
    lightweightMode: 'underside',
    footWallThickness: 2,
  },
};

const SOLID: SweptBin = {
  ...PLAIN,
  width: 1,
  style: 'solid',
  base: { ...PLAIN.base, solid: true },
  cutoutConfig: { ...PLAIN.cutoutConfig, topOffset: 2 },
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
    name: 'pull tabs on four walls',
    params: FOUR_TABS,
    only: [],
    extra: [
      { path: 'pullTab.walls', next: ['back', 'left', 'right'] },
      { path: 'pullTab.walls', next: ['front', 'left', 'right'] },
      { path: 'pullTab.walls', next: ['front', 'back', 'right'] },
      { path: 'pullTab.walls', next: ['front', 'back', 'left'] },
    ],
    mustMove: ['pullTab.walls'],
  },
  {
    name: 'three compartments',
    params: THREE_COMPARTMENTS,
    only: [],
    extra: [
      { path: 'compartments.cells', next: [0, 0, 1] },
      { path: 'compartments', next: { ...THREE_COMPARTMENTS.compartments, cols: 1, rows: 3 } },
    ],
    mustMove: ['compartments.cells', 'compartments'],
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
    extra: [{ path: 'compartments.dividerHeight', next: 5 }],
    mustMove: [
      'fractionalEdgeX',
      'magnetAnchor',
      'compartments.cells',
      'compartments.thickness',
      'compartments.dividerHeight',
      'compartments.dividerOverrides',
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
    name: 'overhang with low feet',
    params: LOW_FEET,
    only: ['fractionalEdgeX', 'base.halfSockets', 'base.footLatticeY', 'overhang.feet'],
    mustMove: ['fractionalEdgeX', 'base.halfSockets', 'base.footLatticeY', 'overhang.feet'],
  },
  {
    name: 'low feet on a half depth',
    params: LOW_FEET_HALF_DEPTH,
    only: ['fractionalEdgeY'],
    mustMove: ['fractionalEdgeY'],
  },
  {
    name: 'overhang on a custom shape',
    params: CUSTOM_SHAPE,
    only: ['overhang'],
    mustMove: [
      'overhang.enabled',
      'overhang.left',
      'overhang.right',
      'overhang.front',
      'overhang.back',
      'overhang.customShape',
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
      'compartments.floorRaises',
      'pullTab',
      'scoop.enabled',
      'label.enabled',
      'base.stackingLip',
      'base.rimFillet',
      'base.rimFilletRadius',
    ],
    extra: [{ path: 'pullTab.walls', next: ['back', 'left'] }],
    mustMove: [
      'interiorFilletMm',
      'compartments.floorRaises',
      'scoop.enabled',
      'label.enabled',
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
  {
    name: 'rim fillet with a thin pull tab',
    params: RIM_THIN_TAB,
    only: ['pullTab.wall', 'pullTab.widthPercent'],
    extra: [{ path: 'pullTab.walls', next: ['back'] }],
    mustMove: ['pullTab.wall', 'pullTab.walls', 'pullTab.widthPercent'],
  },
  {
    name: 'rim fillet with a divider',
    params: RIM_DIVIDED,
    only: ['compartments', 'walls.enabled'],
    mustMove: [
      'compartments.thickness',
      'compartments.cells',
      'compartments.dividerHeight',
      'compartments.dividerOverrides',
      'walls.enabled',
    ],
  },
  {
    name: 'rim fillet with removable dividers',
    params: RIM_SLOTTED,
    only: ['dividerPieces.floorGroove'],
    extra: [{ path: 'dividerPieces.height', next: 5 }],
    mustMove: ['dividerPieces.floorGroove', 'dividerPieces.height'],
  },
  {
    name: 'label shelf over a divider',
    params: SPANNING_LABEL,
    only: ['label.enabled', 'label.span', 'label.depth', 'label.height'],
    mustMove: ['label.enabled', 'label.span', 'label.depth', 'label.height'],
  },
  {
    name: 'scoop over integral feet',
    params: SCOOPED,
    only: ['base.feet'],
    mustMove: ['base.feet'],
  },
  {
    name: 'scoop over detachable feet',
    params: SCOOPED_ON_FEET,
    only: ['base.feetPinDiameter'],
    extra: [
      { path: 'base.feet', next: 'integral' },
      { path: 'base.style', next: 'screw' },
    ],
    mustMove: ['base.feet', 'base.feetPinDiameter', 'base.style'],
  },
  {
    name: 'scoop over an underside relief',
    params: UNDERSIDE,
    only: ['base.footWallThickness'],
    extra: [
      { path: 'base.footWallThickness', next: 1.2 },
      { path: 'base.footWallThickness', next: 3 },
      { path: 'base.lightweightMode', next: 'interior' },
    ],
    mustMove: ['base.footWallThickness', 'base.lightweightMode'],
  },
  {
    name: 'solid with a lowered fill',
    params: SOLID,
    only: ['cutoutConfig'],
    mustMove: ['cutoutConfig.topOffset'],
  },
];

/** The settings the shell stage reads on a bin, and those of them the bin leaves out. */
function shellReads(params: BinParams): { read: string[]; absent: string[] } {
  clearAllCaches();
  const read = new Set<string>();
  const absent = new Set<string>();
  const recorded = recordingProxy(params, read, '', absent);
  const { solid, deferredSolid } = shellStage.execute({
    ...createInitialContext(params),
    params: recorded,
    dimensions: deriveDimensions(recorded, false),
  });
  solid?.delete();
  deferredSolid?.delete();
  return { read: [...read], absent: [...absent] };
}

/**
 * Leaves the shell stage can read. Every top-level leaf counts, because a guard
 * can hide the read of one on this bin.
 */
function shellLeaves(params: BinParams, read: readonly string[]): string[] {
  return leafPaths(params).filter((leaf) => !leaf.includes('.') || isUnder(leaf, read));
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
      const { read, absent } = shellReads(params);
      expect(
        absent.filter((path) => !ABSENT_BY_DESIGN.includes(path)),
        'The shell stage reads a setting that this bin leaves out, so the sweep cannot move it. Give the bin a value, or name the setting in ABSENT_BY_DESIGN.'
      ).toEqual([]);

      const leaves = only
        ? leafPaths(params).filter((leaf) => isUnder(leaf, only))
        : shellLeaves(params, read);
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

  it('reports a setting that the shell stage reads and the bin leaves out', () => {
    const { floorRaises: _floorRaises, ...compartments } = RIM.compartments;
    expect(shellReads({ ...RIM, compartments }).absent).toContain('compartments.floorRaises');
  });
});
