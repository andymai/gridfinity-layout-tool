// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { initBrepjs, getGenerateBin } from './__kernel-tests__/wasmInit';
import { buildParams, makeCutout, makeInsert } from './__kernel-tests__/scenarioTypes';
import {
  assertWatertight,
  isSolidThrough,
  meshVolume,
  verticalSolidSpans,
} from './__kernel-tests__/meshAssertions';
import { floorTop } from './__kernel-tests__/raisedShapeProbes';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import type { BinParams, Cutout, PathPoint } from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';
import { SOCKET_HEIGHT } from './generatorConstants';

beforeAll(async () => {
  await initBrepjs();
}, 30_000);

const THIN = 0.8;
const RADIUS = GRIDFINITY_SPEC.BOX_CORNER_RADIUS;
const HALF = (DEFAULT_BIN_PARAMS.gridUnitMm - 0.5) / 2;

const build = (over: Partial<BinParams>): MeshData =>
  getGenerateBin()(buildParams({ width: 1, depth: 1, ...over }), undefined, true);

/** The middle of the front-left corner wall, on its diagonal. */
function cornerWall(wall: number): [number, number] {
  const centre = -HALF + RADIUS;
  const reach = (RADIUS - wall / 2) / Math.SQRT2;
  return [centre - reach, centre - reach];
}

/** The middle of the corner pocket, where the cut must reach. */
const pocketMiddle = (wall: number): [number, number] => [-HALF + wall + 5, -HALF + wall + 5];

describe('an insert keeps the wall beside it', () => {
  it('keeps a thin corner beside an insert', () => {
    const plain = build({ wallThickness: THIN });
    const cut = build({
      wallThickness: THIN,
      inserts: [makeInsert({ shape: 'rectangle', x: 0, y: 0, width: 10, depth: 10, cutDepth: 3 })],
    });
    const band = [SOCKET_HEIGHT + 0.2, SOCKET_HEIGHT + 1.5] as const;
    expect(isSolidThrough(plain, ...cornerWall(THIN), ...band)).toBe(true);
    expect(isSolidThrough(cut, ...pocketMiddle(THIN), ...band)).toBe(false);
    expect(isSolidThrough(cut, ...cornerWall(THIN), ...band)).toBe(true);
  });

  it('keeps a wall that leans in beside an insert', () => {
    const wall = DEFAULT_BIN_PARAMS.wallThickness;
    const lean = { profile: 'chamfer' as const, bandHeight: 20, right: 0, front: 0, back: 0 };
    const overhang = { right: 0, front: 0, back: 0, left: 10, taper: { ...lean, left: 10 } };
    const plain = build({ overhang });
    const cut = build({
      overhang,
      inserts: [makeInsert({ shape: 'rectangle', x: 6, y: 15, width: 4, depth: 4, cutDepth: 3 })],
    });
    // A chamfer moves the inner face in by 10 * (1 - z / 20) at height z over the body bottom. A
    // column through the middle of the wall at z = 0.85 stays inside the wall from 0.35 to 1.35.
    const rimEdge = -HALF - 10 + wall;
    const x = rimEdge + 10 * (1 - 0.85 / 20) - wall / 2;
    const y = -HALF + wall + 17;
    const band = [SOCKET_HEIGHT + 0.35, SOCKET_HEIGHT + 1.35] as const;
    expect(isSolidThrough(plain, x, y, ...band)).toBe(true);
    expect(isSolidThrough(cut, x, y, ...band)).toBe(true);
  });
});

describe('a cutout and a raised shape keep a thin corner', () => {
  const solid = { style: 'solid' as const, base: { ...DEFAULT_BIN_PARAMS.base, solid: true } };

  it('keeps a thin corner beside a cutout', () => {
    const plain = build({ ...solid, wallThickness: THIN });
    const cut = build({
      ...solid,
      wallThickness: THIN,
      cutouts: [makeCutout({ x: 0, y: 0, width: 10, depth: 10, cutDepth: 3 })],
    });
    const top = Math.max(...verticalSolidSpans(plain, 0, 0).map(([, to]) => to));
    const band = [top - 2.5, top - 0.5] as const;
    expect(isSolidThrough(plain, ...cornerWall(THIN), ...band)).toBe(true);
    expect(isSolidThrough(cut, ...pocketMiddle(THIN), ...band)).toBe(false);
    expect(isSolidThrough(cut, ...cornerWall(THIN), ...band)).toBe(true);
  });

  it('keeps a thin corner that a pocket leans into below its mouth', () => {
    const tall = { ...solid, wallThickness: THIN, height: 6 };
    const plain = build(tall);
    // The mouth stands clear of the corner; a 45 degree lean carries the floor 12 mm to the front.
    const leaned = makeCutout({ x: 0, y: 12, width: 4, depth: 4, cutDepth: 20, leanDeg: -45 });
    const cut = build({ ...tall, cutouts: [leaned] });
    const top = Math.max(...verticalSolidSpans(plain, 0, 0).map(([, to]) => to));
    const band = [top - 18, top - 10] as const;
    expect(isSolidThrough(plain, ...cornerWall(THIN), ...band)).toBe(true);
    expect(isSolidThrough(cut, -HALF + THIN + 2, -HALF + THIN + 9, top - 6, top - 4)).toBe(false);
    expect(isSolidThrough(cut, ...cornerWall(THIN), ...band)).toBe(true);
  });

  it('keeps a thin corner beside the entry edge of a pocket in a shallower pocket', () => {
    const plain = build({ ...solid, wallThickness: THIN });
    const cut = build({
      ...solid,
      wallThickness: THIN,
      cutouts: [
        makeCutout({ id: 'shallow', x: 0, y: 0, width: 20, depth: 20, cutDepth: 3 }),
        makeCutout({
          id: 'deep',
          x: 0,
          y: 0,
          width: 10,
          depth: 10,
          cutDepth: 8,
          chamferWidth: 1.5,
        }),
      ],
    });
    const top = Math.max(...verticalSolidSpans(plain, 0, 0).map(([, to]) => to));
    const band = [top - 4.4, top - 3.1] as const;
    expect(isSolidThrough(plain, ...cornerWall(THIN), ...band)).toBe(true);
    expect(isSolidThrough(cut, ...pocketMiddle(THIN), ...band)).toBe(false);
    expect(isSolidThrough(cut, ...cornerWall(THIN), ...band)).toBe(true);
    assertWatertight(cut);
  });

  it('cuts no more in a thin corner than in the middle of the bin', () => {
    const pocket = { width: 22, depth: 16, chamferWidth: 1.5, scoopRadius: 2 };
    const volume = (cutouts: Cutout[]): number =>
      meshVolume(build({ ...solid, width: 2, depth: 2, wallThickness: THIN, cutouts }));
    const plain = volume([]);
    const corner = plain - volume([makeCutout(pocket)]);
    const middle = plain - volume([makeCutout({ ...pocket, x: 30, y: 30 })]);
    expect(corner).toBeGreaterThan(0);
    expect(corner).toBeLessThanOrEqual(middle);
  });

  const square = (at: number): PathPoint[] =>
    [
      [at, at],
      [at + 22, at],
      [at + 22, at + 16],
      [at, at + 16],
    ].map(([x, y]) => ({ x, y, handleIn: null, handleOut: null, symmetric: true }));

  const scooped = { width: 22, depth: 16, cutDepth: 10, scoopRadius: 5 };
  // The group's second member lies inside the first, so the group cuts the same pocket.
  const member = { ...scooped, groupId: 'g', groupOp: 'union' as const };
  it.each([
    ['rectangle', (at: number) => [makeCutout({ ...scooped, x: at, y: at })]],
    [
      'path',
      (at: number) => [makeCutout({ ...scooped, shape: 'path', path: square(at), x: at, y: at })],
    ],
    [
      'group',
      (at: number) => [
        makeCutout({ ...member, id: 'a', x: at, y: at }),
        makeCutout({ ...member, id: 'b', x: at + 8, y: at + 5, width: 6, depth: 6 }),
      ],
    ],
  ])(
    'keeps the whole scoop of a %s in a corner, where the scoop is wider than the curve',
    (_, place) => {
      const volume = (cutouts: Cutout[]): number =>
        meshVolume(build({ ...solid, width: 2, depth: 2, wallThickness: 1.2, cutouts }));
      const plain = volume([]);
      const corner = plain - volume(place(0));
      const middle = plain - volume(place(30));
      expect(corner).toBeGreaterThan(0);
      expect(corner).toBeLessThanOrEqual(middle);
    }
  );

  it('keeps a flat floor up to a straight wall that a scooped pocket crosses away from the corners', () => {
    const plain = build({ ...solid, wallThickness: 1.2 });
    const cut = build({
      ...solid,
      wallThickness: 1.2,
      cutouts: [makeCutout({ x: -10, y: 8, width: 40, depth: 8, cutDepth: 5, scoopRadius: 3 })],
    });
    const floor = Math.max(...verticalSolidSpans(plain, 0, 0).map(([, to]) => to)) - 5;
    const y = -HALF + 1.2 + 12;
    for (const dx of [0.3, 0.6, 1]) {
      expect(isSolidThrough(cut, -HALF + 1.2 + dx, y, floor + 0.2, floor + 0.6)).toBe(false);
    }
  });

  it.each([
    { by: 'clearance', at: 8.5, clearance: 3, chamferWidth: 0 },
    { by: 'entry edge', at: 7, clearance: 0, chamferWidth: 3 },
  ])(
    'keeps a thin corner beside the sharp tip of a path, which its $by carries past its box',
    ({ at, clearance, chamferWidth }) => {
      const plain = build({ ...solid, wallThickness: THIN });
      const tip = [
        [at, at],
        [at + 24, at + 16],
        [at + 16, at + 24],
      ].map(([x, y]) => ({ x, y, handleIn: null, handleOut: null, symmetric: true }));
      const cut = build({
        ...solid,
        wallThickness: THIN,
        cutouts: [
          makeCutout({
            shape: 'path',
            path: tip,
            x: at,
            y: at,
            width: 24,
            depth: 24,
            clearance,
            chamferWidth,
          }),
        ],
      });
      const top = Math.max(...verticalSolidSpans(plain, 0, 0).map(([, to]) => to));
      const band = [top - 4, top - 0.5] as const;
      expect(isSolidThrough(cut, -HALF + THIN + 20, -HALF + THIN + 20, ...band)).toBe(false);
      expect(isSolidThrough(cut, ...cornerWall(THIN), ...band)).toBe(true);
    }
  );

  it('cuts nothing with a pocket that lies wholly past the curve of a corner', () => {
    const plain = build({ ...solid, wallThickness: THIN });
    const cut = build({
      ...solid,
      wallThickness: THIN,
      cutouts: [makeCutout({ x: -1.5, y: -1.5, width: 2, depth: 2 })],
    });
    const top = Math.max(...verticalSolidSpans(plain, 0, 0).map(([, to]) => to));
    // On the diagonal, the corner wall runs from 0.3 mm to 0.86 mm inside the interior's corner.
    const inSliver = -HALF + THIN + 0.4;
    expect(isSolidThrough(plain, inSliver, inSliver, top - 4, top - 0.5)).toBe(true);
    expect(isSolidThrough(cut, inSliver, inSliver, top - 4, top - 0.5)).toBe(true);
  });

  // The scoop runs on along each edge that meets its edge tangent, and the trimmed corner meets both walls so.
  describe('a scoop on the side walls alone, in a corner', () => {
    const sides = {
      x: 0,
      y: 0,
      width: 25,
      depth: 10,
      cutDepth: 5,
      scoopRadiusW: 3,
      scoopRadiusD: 0,
    };
    const scoopedBeside = (cutouts: Cutout[]) => {
      const plain = build({ ...solid, wallThickness: 1.2 });
      const floor = Math.max(...verticalSolidSpans(plain, 0, 0).map(([, to]) => to)) - 5;
      const cut = build({ ...solid, wallThickness: 1.2, cutouts });
      const at = -HALF + 1.2;
      return (x: number, y: number): boolean =>
        isSolidThrough(cut, at + x, at + y, floor + 0.2, floor + 0.6);
    };

    it('keeps the front wall of the pocket flat', () => {
      const scooped = scoopedBeside([makeCutout(sides)]);
      expect(scooped(0.3, 6)).toBe(true);
      expect(scooped(5, 0.3)).toBe(false);
      expect(scooped(12.5, 0.3)).toBe(false);
    });

    it('keeps the front wall of a group member flat', () => {
      const member = { groupId: 'g', groupOp: 'union' as const };
      const scooped = scoopedBeside([
        makeCutout({ ...sides, ...member, id: 'a' }),
        makeCutout({ ...member, id: 'b', x: 30, y: 28, width: 6, depth: 6, cutDepth: 5 }),
      ]);
      expect(scooped(0.3, 6)).toBe(true);
      expect(scooped(5, 0.3)).toBe(false);
      expect(scooped(12.5, 0.3)).toBe(false);
    });
  });

  it('keeps both thin corners beside a scooped group and its copy', () => {
    const plain = build({ ...solid, wallThickness: THIN });
    const span = 2 * HALF - 2 * THIN;
    const repeat = {
      mode: 'grid' as const,
      cols: 2,
      rows: 1,
      pitchX: span - 12,
      pitchY: 0,
      count: 0,
      radius: 0,
      startAngle: 0,
      rotateToCenter: false,
    };
    const member = { cutDepth: 5, chamferWidth: 1.5, scoopRadius: 2, groupId: 'g', array: repeat };
    const cut = build({
      ...solid,
      wallThickness: THIN,
      cutouts: [
        makeCutout({ ...member, id: 'a', width: 12, depth: 8 }),
        makeCutout({ ...member, id: 'b', width: 8, depth: 12 }),
      ],
    });
    const top = Math.max(...verticalSolidSpans(plain, 0, 0).map(([, to]) => to));
    const band = [top - 4, top - 0.5] as const;
    const [x, y] = cornerWall(THIN);
    const [px, py] = pocketMiddle(THIN);
    for (const side of [1, -1]) {
      expect(isSolidThrough(cut, side * px, py, ...band)).toBe(false);
      expect(isSolidThrough(cut, side * x, y, ...band)).toBe(true);
    }
    assertWatertight(cut);
  });

  it('keeps a raised shape inside a thin corner', () => {
    const params = { wallThickness: THIN, height: 4 };
    const post = makeCutout({ id: 'post', x: 0, y: 0, width: 10, depth: 10, cutDepth: 5 });
    const raised = build({ ...params, raisedShapes: [post] });
    const floor = floorTop(buildParams({ width: 1, depth: 1, ...params }));
    const band = [floor + 1, floor + 4] as const;
    // Past the outer corner's curve, but inside the square that the interior's straight walls span.
    const outside = -HALF + THIN + 0.1;
    expect(isSolidThrough(raised, ...pocketMiddle(THIN), ...band)).toBe(true);
    expect(verticalSolidSpans(raised, outside, outside)).toEqual([]);
  });
});
