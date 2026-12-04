import { expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams, Cutout, CutoutEntryProfile } from '@/shared/types/bin';
import { entryEdgeStations } from '@/shared/utils/cutoutFit';
import { cutoutDepthFrame } from '@/shared/utils/cutoutDepth';
import { defineScenario, makeCutout } from '../__kernel-tests__/scenarioTypes';
import type { ScenarioCase } from '../__kernel-tests__/scenarioTypes';
import { boundingBox, columnCrossings, isSolidThrough } from '../__kernel-tests__/meshAssertions';
import type { MeshData } from '@/features/generation/bridge/types';

/**
 * Solid host with no stacking lip, so `boundingBox().maxZ` IS the fill surface
 * (topOffset 0) and every probe band can be anchored on it without restating
 * the height chain. Height 6u leaves solidSurfaceZ well past the deepest
 * cutDepth used here, so no scenario silently clamps. The flat base matters:
 * a socketed bin's coincident socket-top/floor-bottom faces break
 * `verticalSolidSpans` parity (see its docstring), which reads every probe
 * column as void — the flat slab has no such seam.
 */
const SOLID_BASE = {
  ...DEFAULT_BIN_PARAMS.base,
  style: 'flat',
  solid: true,
  stackingLip: false,
} as const;
const HOST = { style: 'solid', base: SOLID_BASE, height: 6 } as const;

const mustCut: NonNullable<ScenarioCase['compareWith']> = {
  params: { ...HOST, cutouts: [] },
  assert: (withCut, noCut) => expect(withCut.triangleCount).toBeGreaterThan(noCut.triangleCount),
};

/** World XY of a cutout's mouth center, derived from the mesh's own outer box
 *  the same way `buildCutoutCuts` derives its origin (interior bottom-left =
 *  −innerW/2), so the probes cannot drift from the placement math. */
function mouthCenter(
  result: MeshData,
  params: BinParams,
  cutout: Pick<Cutout, 'x' | 'y' | 'width' | 'depth'>
): { cx: number; cy: number; topZ: number } {
  const bb = boundingBox(result.vertices);
  const innerW = bb.maxX - bb.minX - 2 * params.wallThickness;
  const innerD = bb.maxY - bb.minY - 2 * params.wallThickness;
  return {
    cx: -innerW / 2 + cutout.x + cutout.width / 2,
    cy: -innerD / 2 + cutout.y + cutout.depth / 2,
    topZ: bb.maxZ,
  };
}

/**
 * The three probes that pin the leaned-pocket geometry, all on the axis the
 * foot travels along (`sign` = which way):
 * 1. mouth fully open at the surface on the hood side — catches a missing
 *    top extension, whose overhang would roof the drawn footprint's far edge;
 * 2. void beyond the drawn footprint at depth on the travel side — the tilt
 *    actually moved the pocket;
 * 3. solid at the mirrored probe — the travel is directional, not a bulge.
 * Probes assume the scenario's 15-ish/18-deep/25–30° proportions; the mid
 * band [top−16, top−12] sits inside the pocket's travel zone for those.
 */
function assertLeanTravel(
  result: MeshData,
  params: BinParams,
  cutout: Pick<Cutout, 'x' | 'y' | 'width' | 'depth'>,
  axis: 'x' | 'y',
  sign: 1 | -1
): void {
  const { cx, cy, topZ } = mouthCenter(result, params, cutout);
  const probe = (off: number): [number, number] => (axis === 'y' ? [cx, cy + off] : [cx + off, cy]);
  const [hx, hy] = probe(sign * -7);
  expect(isSolidThrough(result, hx, hy, topZ - 1, topZ), 'mouth hooded on the high side').toBe(
    false
  );
  const [vx, vy] = probe(sign * 10);
  expect(
    isSolidThrough(result, vx, vy, topZ - 16, topZ - 12),
    'no void where the leaned pocket should reach'
  ).toBe(false);
  const [sx, sy] = probe(sign * -10);
  expect(
    isSolidThrough(result, sx, sy, topZ - 16, topZ - 12),
    'void opposite the lean direction'
  ).toBe(true);
}

const LEANED_RECT = makeCutout({
  shape: 'rectangle',
  x: 20,
  y: 20,
  width: 15,
  depth: 15,
  cutDepth: 18,
  leanDeg: 30,
});

const STEEP_SLOT = makeCutout({
  shape: 'rectangle',
  x: 20,
  y: 22,
  width: 12,
  depth: 6,
  cutDepth: 45,
  leanDeg: 80,
});

const corner = (x: number, y: number) =>
  ({ x, y, handleIn: null, handleOut: null, symmetric: false }) as const;

/** Its offset grows each side by the full clearance, past the cleared box. */
const STEEP_PATH = makeCutout({
  ...STEEP_SLOT,
  shape: 'path',
  y: 40,
  clearance: 2,
  path: [corner(20, 40), corner(32, 40), corner(32, 46), corner(20, 46)],
});

/** Each probe sits where a pocket held at 45° would leave solid. */
function assertSteepLean(result: MeshData, params: BinParams): void {
  const { cx, cy, topZ } = mouthCenter(result, params, STEEP_SLOT);
  for (const off of [-14, 14]) {
    expect(isSolidThrough(result, cx, cy + off, topZ - 1, topZ), `mouth open at ${off}`).toBe(
      false
    );
  }
  expect(
    isSolidThrough(result, cx, cy + 35, topZ - 8, topZ - 4.5),
    'pocket under the far end'
  ).toBe(false);
  expect(isSolidThrough(result, cx, cy - 20, topZ - 8, topZ - 4.5), 'solid behind the mouth').toBe(
    true
  );
}

/** 45°, and longer than the 42 mm fill holds: the floor ends it 42 mm out along the lean. */
const PAST_THE_FLOOR = makeCutout({
  shape: 'rectangle',
  x: 20,
  y: 10,
  width: 12,
  depth: 8,
  cutDepth: 80,
  leanDeg: 45,
});

/**
 * The cutter keeps its length, so its axis reaches the floor `fill` mm out, where
 * one cut to the fill depth along the lean ends about 30 mm down. Probed just
 * above the floor, so the floor's own clip is not what the probe reads.
 */
function assertRunsToFloor(result: MeshData, params: BinParams): void {
  const { cx, cy, topZ } = mouthCenter(result, params, PAST_THE_FLOOR);
  const floorZ = topZ - cutoutDepthFrame(params).fillDepthMm;
  expect(isSolidThrough(result, cx, cy + 40, floorZ + 1, floorZ + 3), 'pocket at the floor').toBe(
    false
  );
  expect(isSolidThrough(result, cx, cy + 20, floorZ + 1, floorZ + 3), 'solid under the slope').toBe(
    true
  );
}

function surfaceDrop(result: MeshData, topZ: number, x: number, y: number): number {
  const crossings = columnCrossings(result, x, y);
  return topZ - (crossings.length > 0 ? crossings[crossings.length - 1] : topZ);
}

function rimDrop(profile: CutoutEntryProfile, flare: number, out: number): number {
  const stations = entryEdgeStations(profile).map(({ grow, rise }) => ({
    out: grow * flare,
    drop: flare * (1 - rise),
  }));
  for (let i = 1; i < stations.length; i += 1) {
    const [a, b] = [stations[i - 1], stations[i]];
    if (out <= b.out) return a.drop + ((b.drop - a.drop) * (out - a.out)) / (b.out - a.out);
  }
  return 0;
}

/**
 * A 45° entry chamfer of `chamfer` mm follows the whole rim of a leaned
 * pocket's opening, not the band the tilted rim happens to cross. Probed along
 * the vertical side walls, where the chamfer is `chamfer - s` deep at `s` mm
 * out, and `s` past the rim the fill top is untouched. `ys` stay clear of the
 * corners, and the opening is wall-bounded at them (the floor ends it further
 * out), so every probe sits on a stretch of rim.
 */
function assertRimFollowsOpening(
  result: MeshData,
  params: BinParams,
  cutout: Pick<Cutout, 'x' | 'y' | 'width' | 'depth'>,
  chamfer: number,
  ys: readonly number[],
  profile: CutoutEntryProfile = 'chamfer',
  turned = false
): void {
  const { cx, cy, topZ } = mouthCenter(result, params, cutout);
  const half = cutout.width / 2;
  const inside = 0.6;
  for (const side of [-1, 1]) {
    for (const y of ys) {
      const at = (out: number): number =>
        turned
          ? surfaceDrop(result, topZ, cx + y + 0.017, cy + side * (half + out) + 0.013)
          : surfaceDrop(result, topZ, cx + side * (half + out) + 0.013, cy + y + 0.017);
      expect(at(inside), `entry edge ${inside}mm out of the wall at y=${y}`).toBeCloseTo(
        rimDrop(profile, chamfer, inside),
        1
      );
      expect(at(chamfer + 0.6), `fill top 0.6mm past the rim at y=${y}`).toBeCloseTo(0, 1);
    }
  }
}

/**
 * The surface rim at the two ends of the opening along the lean, where the wall
 * stretches by 1/cos: it lies exactly the edge's width past the wall's end, the
 * fill top is whole just beyond it and cut just inside it. On the end the lean
 * travels toward, the wall stands upright under the edge, `chamfer * tan(lean)`
 * past that end. Centred on the cutout, so `halfDepth` is the wall's half length
 * before the stretch.
 */
function assertEndsFollowRim(
  result: MeshData,
  params: BinParams,
  cutout: Pick<Cutout, 'x' | 'y' | 'width' | 'depth' | 'leanDeg'>,
  edge: { chamfer: number; halfDepth: number; margin?: number; inside?: number }
): void {
  const { cx, cy, topZ } = mouthCenter(result, params, cutout);
  const lean = ((cutout.leanDeg ?? 0) * Math.PI) / 180;
  const end = edge.halfDepth / Math.cos(lean);
  for (const side of [-1, 1]) {
    const stand = side === Math.sign(lean) ? edge.chamfer * Math.tan(Math.abs(lean)) : 0;
    const at = (out: number): number =>
      surfaceDrop(result, topZ, cx + 0.013, cy + side * (end + stand + out) + 0.017);
    expect(
      at(edge.chamfer + (edge.margin ?? 0.08)),
      `fill top past the rim, side ${side}`
    ).toBeCloseTo(0, 1);
    expect(
      at(edge.chamfer - (edge.inside ?? 0.25)),
      `entry edge cuts just inside the rim, side ${side}`
    ).toBeGreaterThan(0.05);
  }
}

const ROUND_CIRCLE = makeCutout({
  shape: 'circle',
  x: 20,
  y: 20,
  width: 16,
  depth: 16,
  cutDepth: 18,
  leanDeg: 35,
  chamferWidth: 1.5,
  entryProfile: 'round',
});

const LEANED_TRAPEZOID = makeCutout({
  shape: 'trapezoid',
  x: 20,
  y: 15,
  width: 20,
  depth: 30,
  taper: 0.4,
  cornerRadius: 2,
  cutDepth: 16,
  leanDeg: -30,
  chamferWidth: 1.5,
});

const LEANED_FREEFORM = makeCutout({
  shape: 'path',
  x: 20,
  y: 20,
  width: 16,
  depth: 14,
  cutDepth: 15,
  leanDeg: 25,
  clearance: 0.4,
  chamferWidth: 1,
  path: [corner(20, 20), corner(36, 20), corner(32, 34), corner(24, 34)],
});

const GROUP_LEANED_MEMBER = {
  ...makeCutout({
    x: 15,
    y: 20,
    width: 14,
    depth: 14,
    cutDepth: 15,
    leanDeg: 25,
    chamferWidth: 1.5,
  }),
  id: 'a',
  groupId: 'g1',
};

export const cutoutLean: ScenarioCase[] = [
  defineScenario('cutout lean', '2×2 solid, leaned rectangle pocket travels with the lean', {
    params: { ...HOST, cutouts: [LEANED_RECT] },
    compareWith: mustCut,
    customAssert: (result, params) => assertLeanTravel(result, params, LEANED_RECT, 'y', 1),
  }),
  defineScenario('cutout lean', '2×2 solid, negative lean mirrors the travel', {
    params: { ...HOST, cutouts: [{ ...LEANED_RECT, leanDeg: -30 }] },
    compareWith: mustCut,
    customAssert: (result, params) => assertLeanTravel(result, params, LEANED_RECT, 'y', -1),
  }),
  defineScenario('cutout lean', '2×2 solid, rotation carries the lean direction', {
    // rotate(-90°) maps the local +Y travel onto world +X.
    params: { ...HOST, cutouts: [{ ...LEANED_RECT, rotation: 90 }] },
    compareWith: mustCut,
    customAssert: (result, params) => assertLeanTravel(result, params, LEANED_RECT, 'x', 1),
  }),
  defineScenario('cutout lean', '2×2 solid, leaned circle pocket', {
    params: {
      ...HOST,
      cutouts: [
        makeCutout({
          shape: 'circle',
          x: 20,
          y: 20,
          width: 18,
          depth: 18,
          cutDepth: 18,
          leanDeg: 30,
        }),
      ],
    },
    compareWith: mustCut,
    customAssert: (result, params) =>
      assertLeanTravel(result, params, { x: 20, y: 20, width: 18, depth: 18 }, 'y', 1),
  }),
  defineScenario('cutout lean', '2×2 solid, lean composes with entry chamfer', {
    // The chamfer must stay at the mouth (fourth loft section carries the
    // flared rim up through the extension), so the hood probe still passes.
    params: { ...HOST, cutouts: [{ ...LEANED_RECT, leanDeg: 25, chamferWidth: 1.5 }] },
    compareWith: mustCut,
    customAssert: (result, params) => assertLeanTravel(result, params, LEANED_RECT, 'y', 1),
  }),
  defineScenario('cutout lean', '2×2 solid, lean composes with scoop fillet', {
    params: {
      ...HOST,
      cutouts: [{ ...LEANED_RECT, leanDeg: 25, scoopRadiusW: 4, scoopRadiusD: 4 }],
    },
    compareWith: mustCut,
  }),
  defineScenario('cutout lean', '2×2 solid, leaned grid array', {
    params: {
      ...HOST,
      cutouts: [
        makeCutout({
          shape: 'rectangle',
          x: 8,
          y: 8,
          width: 12,
          depth: 12,
          cutDepth: 15,
          leanDeg: 25,
          array: {
            mode: 'grid',
            cols: 2,
            rows: 2,
            pitchX: 30,
            pitchY: 30,
            count: 4,
            radius: 0,
            startAngle: 0,
            rotateToCenter: false,
          },
        }),
      ],
    },
    compareWith: mustCut,
  }),
  defineScenario('cutout lean', '2×2 solid, leaned freeform path pocket', {
    params: {
      ...HOST,
      cutouts: [
        makeCutout({
          shape: 'path',
          x: 20,
          y: 20,
          width: 16,
          depth: 14,
          cutDepth: 15,
          leanDeg: 25,
          path: [
            { x: 20, y: 20, handleIn: null, handleOut: null, symmetric: false },
            { x: 36, y: 20, handleIn: null, handleOut: null, symmetric: false },
            { x: 32, y: 34, handleIn: null, handleOut: null, symmetric: false },
            { x: 24, y: 34, handleIn: null, handleOut: null, symmetric: false },
          ],
        }),
      ],
    },
    compareWith: mustCut,
  }),
  defineScenario('cutout lean', '2×2 solid, leaned union group', {
    params: {
      ...HOST,
      cutouts: [
        {
          ...makeCutout({ x: 15, y: 20, width: 14, depth: 14, cutDepth: 15, leanDeg: 25 }),
          id: 'a',
          groupId: 'g1',
        },
        {
          ...makeCutout({ x: 27, y: 20, width: 14, depth: 14, cutDepth: 15 }),
          id: 'b',
          groupId: 'g1',
        },
      ],
    },
    compareWith: mustCut,
  }),
  defineScenario('cutout lean', '2×2 solid, an 80° slot runs long and shallow', {
    params: { ...HOST, cutouts: [STEEP_SLOT] },
    compareWith: mustCut,
    customAssert: assertSteepLean,
  }),
  defineScenario('cutout lean', '2×2 solid, a pocket longer than the fill runs on to the floor', {
    params: { ...HOST, cutouts: [PAST_THE_FLOOR] },
    compareWith: mustCut,
    customAssert: assertRunsToFloor,
  }),
  defineScenario(
    'cutout lean',
    '2×2 solid, a group member longer than the fill runs on to the floor',
    {
      params: {
        ...HOST,
        cutouts: [
          { ...PAST_THE_FLOOR, id: 'a', groupId: 'g1' },
          {
            ...makeCutout({ x: 28, y: 10, width: 10, depth: 8, cutDepth: 5 }),
            id: 'b',
            groupId: 'g1',
          },
        ],
      },
      compareWith: mustCut,
      customAssert: assertRunsToFloor,
    }
  ),
  defineScenario('cutout lean', '2×2 solid, an 80° slot with an entry edge opens at its rim', {
    params: { ...HOST, cutouts: [{ ...STEEP_SLOT, chamferWidth: 1 }] },
    compareWith: mustCut,
    customAssert: (result, params) => {
      const { cx, cy, topZ } = mouthCenter(result, params, STEEP_SLOT);
      expect(isSolidThrough(result, cx, cy - 15, topZ - 1, topZ), 'rim roofed over').toBe(false);
    },
  }),
  defineScenario('cutout lean', '2×2 solid, an 80° path with clearance opens at its offset', {
    params: { ...HOST, cutouts: [STEEP_PATH] },
    compareWith: mustCut,
    customAssert: (result, params) => {
      const { cx, cy, topZ } = mouthCenter(result, params, STEEP_PATH);
      expect(isSolidThrough(result, cx, cy - 26, topZ - 1, topZ), 'offset roofed over').toBe(false);
    },
  }),
  defineScenario('cutout lean', '2×2 solid, a 30° pocket chamfers its whole opening', {
    assert: 'structural',
    params: { ...HOST, cutouts: [{ ...LEANED_RECT, depth: 10, leanDeg: 30, chamferWidth: 2 }] },
    compareWith: {
      params: { ...HOST, cutouts: [{ ...LEANED_RECT, depth: 10, leanDeg: 30 }] },
      assert: (chamfered, plain) => {
        const cutout = { ...LEANED_RECT, depth: 10 };
        const { cx, cy, topZ } = mouthCenter(plain, DEFAULT_BIN_PARAMS, cutout);
        for (const [x, y] of [
          [-3, -3],
          [0, 0],
          [3, 3],
          [-2, 4],
        ]) {
          expect(
            surfaceDrop(chamfered, topZ, cx + x + 0.013, cy + y + 0.017),
            `pocket floor at (${x}, ${y})`
          ).toBeCloseTo(surfaceDrop(plain, topZ, cx + x + 0.013, cy + y + 0.017), 1);
        }
      },
    },
    customAssert: (result, params) =>
      assertRimFollowsOpening(result, params, { ...LEANED_RECT, depth: 10 }, 2, [-4, 0, 4]),
  }),
  defineScenario('cutout lean', '2×2 solid, a 60° pocket chamfers its whole opening', {
    assert: 'structural',
    params: { ...HOST, cutouts: [{ ...LEANED_RECT, depth: 10, leanDeg: 60, chamferWidth: 2 }] },
    compareWith: mustCut,
    customAssert: (result, params) =>
      assertRimFollowsOpening(result, params, { ...LEANED_RECT, depth: 10 }, 2, [-3, 0, 4, 8]),
  }),
  defineScenario('cutout lean', '2×2 solid, a leaned circle with a round entry', {
    params: { ...HOST, cutouts: [ROUND_CIRCLE] },
    compareWith: mustCut,
    customAssert: (result, params) => {
      assertRimFollowsOpening(result, params, ROUND_CIRCLE, 1.5, [0], 'round');
      assertEndsFollowRim(result, params, ROUND_CIRCLE, {
        chamfer: 1.5,
        halfDepth: 8,
        margin: 0.25,
        inside: 0.75,
      });
    },
  }),
  defineScenario('cutout lean', '2×2 solid, a leaned trapezoid with an entry chamfer', {
    params: { ...HOST, cutouts: [LEANED_TRAPEZOID] },
    compareWith: mustCut,
    customAssert: (result, params) =>
      assertEndsFollowRim(result, params, LEANED_TRAPEZOID, { chamfer: 1.5, halfDepth: 15 }),
  }),
  defineScenario('cutout lean', '2×2 solid, a leaned freeform path with an entry chamfer', {
    params: { ...HOST, cutouts: [LEANED_FREEFORM] },
    compareWith: mustCut,
    customAssert: (result, params) =>
      assertEndsFollowRim(result, params, LEANED_FREEFORM, { chamfer: 1, halfDepth: 7.4 }),
  }),
  defineScenario('cutout lean', '2×2 solid, a turned negative lean with a round entry', {
    params: {
      ...HOST,
      cutouts: [
        {
          ...LEANED_RECT,
          depth: 10,
          leanDeg: -40,
          rotation: 90,
          chamferWidth: 2,
          entryProfile: 'round',
        },
      ],
    },
    compareWith: mustCut,
    customAssert: (result, params) => {
      const turnedRect = { ...LEANED_RECT, depth: 10 };
      assertLeanTravel(result, params, turnedRect, 'x', -1);
      assertRimFollowsOpening(result, params, turnedRect, 2, [-4, 0, 4], 'round', true);
    },
  }),
  defineScenario('cutout lean', '2×2 solid, a leaned group member with an entry chamfer', {
    params: {
      ...HOST,
      cutouts: [
        GROUP_LEANED_MEMBER,
        {
          ...makeCutout({ x: 27, y: 20, width: 14, depth: 14, cutDepth: 15 }),
          id: 'b',
          groupId: 'g1',
        },
      ],
    },
    compareWith: mustCut,
    customAssert: (result, params) =>
      assertEndsFollowRim(result, params, GROUP_LEANED_MEMBER, { chamfer: 1.5, halfDepth: 7 }),
  }),
  defineScenario('cutout lean', '2×2 solid, max lean at full depth clips at the floor', {
    // cutDepth past solidSurfaceZ clamps, and the 45° floor corner would dip
    // below z=0 — the interior clip must truncate it instead of breaching.
    assert: 'structural',
    params: {
      ...HOST,
      height: 4,
      cutouts: [{ ...LEANED_RECT, cutDepth: 40, leanDeg: 45 }],
    },
  }),
];
