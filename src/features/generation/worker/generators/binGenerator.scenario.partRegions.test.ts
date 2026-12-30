// @vitest-environment node
/**
 * The parts that the preview picks and lights up, on real bins. Their places come
 * from the design, so only a generated mesh can say whether they are where it is.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS, DISABLED_WALL_CUTOUT } from '@/shared/constants/bin';
import type {
  BinParams,
  CompartmentConfig,
  CutoutArrayConfig,
  WallCutout,
  WallSide,
} from '@/shared/types/bin';
import { partUnderPlate } from '@/features/bin-designer/components/preview/LabelPlateMeshes/seatedPlate';
import type { BinPart } from '@/features/bin-designer/utils/partRegions';
import { binParts, partAt } from '@/features/bin-designer/utils/partRegions';
import type { TaggedMesh } from '@/features/bin-designer/utils/partSurface';
import { partSurface, tagOfTriangle } from '@/features/bin-designer/utils/partSurface';
import { surfaceOutline } from '@/shared/components/preview/parts/surfaceOutline';
import { binDimensions, cutoutInterior } from '@/shared/utils/binDimensions';
import { resolveSlant } from '@/shared/utils/slantPlan';
import { DEFAULT_PULL_TAB } from '@/shared/utils/pullTabPlan';
import { FeatureTag } from './featureTags';
import { makeCutout } from './__kernel-tests__/scenarioTypes';
import { getGenerateBin, initBrepjs } from './__kernel-tests__/wasmInit';

beforeAll(initBrepjs, 30_000);

type Vec = readonly [number, number, number];
const D = DEFAULT_BIN_PARAMS;

function design(over: Partial<BinParams> = {}, grid?: Partial<CompartmentConfig>): BinParams {
  const compartments = grid ? { ...D.compartments, ...grid } : D.compartments;
  return { ...D, width: 3, depth: 2, height: 6, compartments, ...over };
}

const ALL_WALLS = { front: true, back: true, left: true, right: true };
const SPARSE = { enabled: true, sides: ALL_WALLS, everyCells: 2 };
const SLOTTED_WALLS: Partial<BinParams> = {
  label: { ...D.label, enabled: true },
  wallLabelSlots: { enabled: true, sides: ALL_WALLS, everyCells: 1 },
};
/** A shadow board with a label plate beside its pocket, and label tabs left on from before. */
const BOARD = design({
  style: 'solid',
  base: { ...D.base, solid: true },
  label: { ...D.label, enabled: true },
  cutouts: [
    makeCutout({
      ...{ id: 'a', shape: 'rectangle', width: 40, depth: 20, cutDepth: 10, x: 10, y: 30 },
      ...{ label: 'Pliers', labelMode: 'socket' },
    }),
  ],
});

const GRID = { cols: 3, rows: 2, cells: [0, 1, 2, 0, 3, 4] };

interface Bin {
  readonly params: BinParams;
  readonly mesh: TaggedMesh;
  readonly parts: readonly BinPart[];
}

function build(params: BinParams): Bin {
  const { vertices, indices, faceGroups } = getGenerateBin()(params);
  return { params, mesh: { vertices, indices, faceGroups }, parts: binParts(params) };
}

/** The part that a ray meets first, as a click would find it. */
function pick({ mesh, parts }: Bin, from: Vec, towards: Vec): string | null {
  const { vertices, indices } = mesh;
  const dir = towards.map((v, i) => v - from[i]);
  let best = Infinity;
  let found: { triangle: number; point: number[]; normal: number[] } | null = null;
  for (let t = 0; t < indices.length / 3; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => {
      const i = indices[t * 3 + k] * 3;
      return [vertices[i], vertices[i + 1], vertices[i + 2]];
    });
    const sub = (p: readonly number[], q: readonly number[]) => p.map((v, i) => v - q[i]);
    const cross = (p: readonly number[], q: readonly number[]) => [
      p[1] * q[2] - p[2] * q[1],
      p[2] * q[0] - p[0] * q[2],
      p[0] * q[1] - p[1] * q[0],
    ];
    const dot = (p: readonly number[], q: readonly number[]) =>
      p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    const [e1, e2] = [sub(b, a), sub(c, a)];
    const h = cross(dir, e2);
    const det = dot(e1, h);
    if (Math.abs(det) < 1e-12) continue;
    const s = sub(from, a);
    const u = dot(s, h) / det;
    const q = cross(s, e1);
    const v = dot(dir, q) / det;
    const at = dot(e2, q) / det;
    if (u < 0 || v < 0 || u + v > 1 || at <= 0 || at >= best) continue;
    const n = cross(e1, e2);
    const size = Math.hypot(...n);
    best = at;
    found = {
      triangle: t,
      point: dir.map((d, i) => from[i] + d * at),
      normal: n.map((x) => x / size),
    };
  }
  if (!found) return 'nothing';
  const vec = ([x, y, z]: readonly number[]) => ({ x, y, z });
  const hit = { point: vec(found.point), normal: vec(found.normal) };
  return partAt(parts, hit, tagOfTriangle(mesh, found.triangle))?.key ?? null;
}

const down = (bin: Bin, x: number, y: number): string | null =>
  pick(bin, [x, y, 200], [x + 0.001, y + 0.001, 0]);

const surfaceOf = (bin: Bin, key: string): Float32Array => {
  const part = bin.parts.find((p) => p.key === key);
  if (!part) throw new Error(`no part ${key} in ${bin.parts.map((p) => p.key).join()}`);
  return partSurface(bin.mesh, [part], bin.parts);
};

function extent(surface: Float32Array): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  surface.forEach((v, i) => {
    min[i % 3] = Math.min(min[i % 3], v);
    max[i % 3] = Math.max(max[i % 3], v);
  });
  return { min, max };
}

function area(surface: Float32Array): number {
  let sum = 0;
  for (let t = 0; t < surface.length; t += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = surface.subarray(t, t + 9);
    sum +=
      Math.hypot(
        (by - ay) * (cz - az) - (bz - az) * (cy - ay),
        (bz - az) * (cx - ax) - (bx - ax) * (cz - az),
        (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
      ) / 2;
  }
  return sum;
}

const CUT = { ...DISABLED_WALL_CUTOUT, enabled: true, width: 70, depth: 50 };
/** Only the walls named, whatever a new bin starts with. */
function cutIn(...sides: WallSide[]): BinParams['walls'] {
  const cutFor = (side: WallSide): WallCutout =>
    sides.includes(side) ? CUT : DISABLED_WALL_CUTOUT;
  return {
    ...{ ...D.walls, enabled: true, front: cutFor('front'), back: cutFor('back') },
    ...{ left: cutFor('left'), right: cutFor('right'), interior: cutFor('interior') },
  };
}
const EVERY_SIDE = cutIn('front', 'back', 'left', 'right', 'interior');
const everySide = (cut: Partial<WallCutout>): BinParams['walls'] => {
  const own = { ...CUT, ...cut };
  return { ...EVERY_SIDE, front: own, back: own, left: own, right: own, interior: own };
};

describe('a plain bin', () => {
  let bin: Bin;
  beforeAll(() => {
    bin = build(design());
  });

  it('tells its walls, lip, inside and base apart', () => {
    expect(pick(bin, [0, -200, 20], [0, 0, 20])).toBe('wall:front');
    expect(pick(bin, [0, 200, 20], [0, 0, 20])).toBe('wall:back');
    expect(pick(bin, [-200, 0, 20], [0, 0, 20])).toBe('wall:left');
    expect(pick(bin, [200, 0, 20], [0, 0, 20])).toBe('wall:right');
    // From above, over the rim, to the inner face of the wall.
    expect(pick(bin, [0, -60, 80], [0, 41, 20])).toBe('wall:back');
    expect(pick(bin, [0, -200, 45], [0, 0, 45])).toBe('lip');
    expect(down(bin, 5, 5)).toBe('inside');
    expect(pick(bin, [21, 21, -50], [21, 21, 0])).toBe('base');
    expect(pick(bin, [0, -200, 2], [10, 0, 2])).toBe('base');
  });

  it('leaves the rounded corners of the inside to the walls', () => {
    const { min, max } = extent(surfaceOf(bin, 'inside'));
    expect(max[2] - min[2]).toBeLessThan(1);
    const { innerW, innerD } = cutoutInterior(bin.params);
    const [x, y] = [innerW / 2 - 0.8, innerD / 2 - 0.8];
    expect(pick(bin, [x - 20, y - 21, 30], [x, y, 25])).toBe('wall:back');
    expect(pick(bin, [x - 21, y - 20, 30], [x, y, 25])).toBe('wall:right');
  });

  it('gives every face to exactly one part', () => {
    const whole = area(
      Float32Array.from(
        [...bin.mesh.indices].flatMap((i) => [...bin.mesh.vertices.subarray(i * 3, i * 3 + 3)])
      )
    );
    const shared = bin.parts.reduce((sum, { key }) => sum + area(surfaceOf(bin, key)), 0);
    expect(shared / whole).toBeCloseTo(1, 2);
  });
});

describe('dividers and compartments', () => {
  it.each([
    ['full height', {}],
    ['low', { dividerHeight: 20 }],
  ])('finds each one: %s', (_, more) => {
    const params = design({}, { ...GRID, ...more });
    const bin = build(params);
    const { innerW } = cutoutInterior(params);
    const line = innerW / 6;
    expect(down(bin, -line, -20)).toBe('divider:y:1:0');
    expect(down(bin, line, -20)).toBe('divider:y:2:0');
    expect(down(bin, 0, 0)).toBe('divider:x:1:1');
    expect(down(bin, -2 * line, 10)).toBe('compartment:0');
    expect(down(bin, 0, 20)).toBe('compartment:3');
    // The side of the divider, seen over the front wall.
    expect(pick(bin, [0, -60, 100], [0, 0, 15])).toBe('divider:x:1:1');
  });

  it('lights up one divider from the floor to its top, and no more', () => {
    const params = design({}, GRID);
    const bin = build(params);
    const { innerW, innerD } = cutoutInterior(params);
    const { totalH } = binDimensions(params);
    const { min, max } = extent(surfaceOf(bin, 'divider:y:1:0'));
    const t = params.compartments.thickness;
    expect(max[0] - min[0]).toBeCloseTo(t + 0.1, 1);
    expect((max[0] + min[0]) / 2).toBeCloseTo(-innerW / 6, 2);
    // From the front wall to the far side of the divider that it meets.
    expect(max[1] - min[1]).toBeCloseTo((innerD + t) / 2, 1);
    expect(max[2]).toBeCloseTo(totalH - 0.7, 1);
    expect(min[2]).toBeCloseTo(extent(surfaceOf(bin, 'compartment:0')).min[2], 1);
  });

  it('follows an angled and a leaning divider', () => {
    const two = { cols: 2, rows: 1, cells: [0, 1] };
    const override = { compartmentA: 0, compartmentB: 1 };
    const angled = build(
      design({}, { ...two, dividerOverrides: [{ ...override, offsetStart: -12, offsetEnd: 12 }] })
    );
    expect(down(angled, -9.5, -33)).toBe('divider:y:1:0');
    expect(down(angled, 9.5, 33)).toBe('divider:y:1:0');
    expect(down(angled, 9.5, -33)).toBe('compartment:1');
    const leaning = build(
      design(
        {},
        { ...two, dividerOverrides: [{ ...override, offsetStart: 0, offsetEnd: 0, rakeDeg: 20 }] }
      )
    );
    const { min, max } = extent(surfaceOf(leaning, 'divider:y:1:0'));
    const { floorZ, totalH } = binDimensions(leaning.params);
    expect(max[0] - min[0]).toBeGreaterThan(Math.tan(Math.PI / 9) * (totalH - floorZ) * 0.8);
    expect(max[2]).toBeGreaterThan(totalH - 6);
  });

  it('knows an L-shaped compartment as one', () => {
    const bin = build(design({}, { cols: 2, rows: 2, cells: [0, 1, 0, 0] }));
    expect(down(bin, -30, -20)).toBe('compartment:0');
    expect(down(bin, 30, 20)).toBe('compartment:0');
    expect(down(bin, 30, -20)).toBe('compartment:1');
  });
});

describe('shaped parts', () => {
  it('tells the scoop and the label tab from the compartments they are in', () => {
    const bin = build(
      design({ scoop: { ...D.scoop, enabled: true }, label: { ...D.label, enabled: true } }, GRID)
    );
    expect(down(bin, 0, -36)).toBe('scoop');
    expect(down(bin, 0, 34)).toBe('labelTab');
    expect(down(bin, 0, 22)).toBe('compartment:3');
    expect(area(surfaceOf(bin, 'scoop'))).toBeGreaterThan(500);
    expect(area(surfaceOf(bin, 'labelTab'))).toBeGreaterThan(500);
  });

  it('tells label slots in the walls from label tabs', () => {
    const bin = build(design(SLOTTED_WALLS, GRID));
    // The back of the slot in the front wall, its window, and the shelf at the back.
    expect(pick(bin, [0, -10, 60], [0, -38.5, 33])).toBe('labelSlot');
    expect(pick(bin, [0, -200, 33], [0, 0, 33])).toBe('labelSlot');
    expect(down(bin, 0, 30)).toBe('labelTab');
    expect(area(surfaceOf(bin, 'labelSlot'))).toBeGreaterThan(500);
    expect(area(surfaceOf(bin, 'labelTab'))).toBeGreaterThan(500);
  });

  it('leaves the shelf of a tab over a cell without a slot to the tab', () => {
    const bin = build(design({ ...SLOTTED_WALLS, wallLabelSlots: SPARSE }));
    expect(down(bin, 0, 38.5)).toBe('labelTab');
    expect(down(bin, 42, 38.5)).toBe('labelSlot');
  });

  it('leaves the label sockets of a shadow board to the cutouts that they are for', () => {
    const [first] = BOARD.cutouts;
    const second = { ...first, id: 'b', x: 70, label: 'Cutters' };
    const cutouts = [first, second, { ...first, id: 'c', x: 50, y: 2, width: 20, depth: 10 }];
    const plain = cutouts.map((cutout) => ({ ...cutout, labelMode: undefined }));
    const labeled = [first, second, plain[2]];
    const bin = build({ ...BOARD, cutouts: labeled });
    expect(bin.parts.some(({ kind }) => kind === 'labelTab')).toBe(false);
    const pockets = build({ ...BOARD, cutouts: plain });
    const [a, b, c] = ['cutout:a', 'cutout:b', 'cutout:c'].map((key) => {
      const [socketed, own] = [bin, pockets].map((board) => area(surfaceOf(board, key)));
      return socketed - own;
    });
    expect(a).toBeGreaterThan(100);
    expect(b).toBeCloseTo(a, 0);
    expect(c).toBeCloseTo(0, 5);
    // No face of a socket is left over.
    const all = (board: Bin) =>
      board.parts.filter(({ kind }) => kind === 'cutout').map(({ key }) => surfaceOf(board, key));
    const sockets = (bin.mesh.faceGroups ?? []).filter(({ tag }) => tag === FeatureTag.LABEL_TAB);
    const corners = sockets.flatMap(({ start, count }) =>
      Array.from(bin.mesh.indices.slice(start, start + count))
    );
    const whole = area(
      Float32Array.from(corners.flatMap((i) => [...bin.mesh.vertices.slice(i * 3, i * 3 + 3)]))
    );
    const sum = (surfaces: Float32Array[]) => surfaces.reduce((n, own) => n + area(own), 0);
    expect(sum(all(bin)) - sum(all(pockets))).toBeCloseTo(whole, 0);
  });

  it('leads from each label plate to its own cutout, also with an overhang on one side', async () => {
    const { generateLabelPlates } = await import('./labelPlateGenerator');
    const [first] = BOARD.cutouts;
    const overhang = { ...{ enabled: true, front: 0, back: 30, left: 0, right: 12 }, feet: false };
    const cutouts = [first, { ...first, id: 'b', x: 70, label: 'Cutters' }];
    const params = { ...BOARD, overhang, cutouts };
    const { plates } = generateLabelPlates(params) ?? { plates: [] };
    const parts = binParts(params);
    expect(plates.map((plate) => partUnderPlate(plate, parts)?.key)).toEqual([
      'cutout:a',
      'cutout:b',
    ]);
  });

  it('finds handles and a pull tab by their faces', () => {
    const handles = build(design({ handles: { ...D.handles, enabled: true } }));
    expect(area(surfaceOf(handles, 'handle'))).toBeGreaterThan(5);
    const tab = build(
      design({
        base: { ...D.base, stackingLip: false },
        pullTab: { ...DEFAULT_PULL_TAB, enabled: true },
      })
    );
    expect(area(surfaceOf(tab, 'pullTab'))).toBeGreaterThan(20);
    expect(pick(tab, [0, -200, 50], [0, 0, 50])).toBe('pullTab');
    expect(pick(tab, [0, -200, 12], [0, 0, 12])).toBe('wall:front');
  });
});

describe('wall cutouts', () => {
  it('tells the cutout of each wall and those of the dividers apart', () => {
    const bin = build(design({ walls: cutIn('front', 'left', 'interior') }, GRID));
    const keys = bin.parts.filter(({ kind }) => kind === 'wallCutout').map(({ key }) => key);
    expect(keys).toEqual(['wallCutout:front', 'wallCutout:left', 'wallCutout:interior']);
    const { innerW, innerD } = cutoutInterior(bin.params);
    const front = extent(surfaceOf(bin, 'wallCutout:front'));
    expect(front.max[1]).toBeLessThan(-innerD / 2 + 5);
    expect(front.max[0] - front.min[0]).toBeGreaterThan(innerW / 3);
    const left = extent(surfaceOf(bin, 'wallCutout:left'));
    expect(left.max[0]).toBeLessThan(-innerW / 2 + 5);
    expect(left.max[1] - left.min[1]).toBeGreaterThan(innerD / 3);
    const between = extent(surfaceOf(bin, 'wallCutout:interior'));
    expect(between.min[1]).toBeGreaterThan(-innerD / 2 - 0.1);
    expect(between.min[0]).toBeGreaterThan(-innerW / 2 - 0.1);
    expect(down(bin, 0, -innerD / 2 - 0.5)).toBe('wallCutout:front');
  });

  it('finds them in a bin whose dividers have none', () => {
    const bin = build(design({ walls: cutIn('front', 'left') }, GRID));
    const { innerW, innerD } = cutoutInterior(bin.params);
    expect(down(bin, 0, -innerD / 2 - 0.5)).toBe('wallCutout:front');
    expect(down(bin, -innerW / 2 - 0.5, 0)).toBe('wallCutout:left');
  });

  it('has none for a wall without one, or for dividers that are not there', () => {
    const named = (walls: BinParams['walls']): string[] =>
      binParts(design({ walls })).flatMap(({ kind, key }) => (kind === 'wallCutout' ? [key] : []));
    expect(named(cutIn('back', 'interior'))).toEqual(['wallCutout:back']);
    expect(named({ ...cutIn('back'), enabled: false })).toEqual([]);
  });

  it.each([
    ...([5, 15, 25, 26, 30] as const).map((depthMm) => [depthMm, 15] as const),
    ...([0.4, 0.6, 1, 1.3] as const).map((depthMm) => [depthMm, 'auto'] as const),
  ])(
    'has one for the dividers when a drop of %d mm cuts those of height %s',
    (depthMm, dividerHeight) => {
      const walls = cutIn('front', 'interior');
      const bin = build(
        design(
          { walls: { ...walls, front: { ...walls.front, depthMm } } },
          { ...GRID, dividerHeight }
        )
      );
      const { innerD } = cutoutInterior(bin.params);
      const { vertices, indices, faceGroups } = bin.mesh;
      const cutsDividers = (faceGroups ?? [])
        .filter(({ tag }) => tag === FeatureTag.WALL_CUTOUT)
        .flatMap(({ start, count }) => Array.from(indices.slice(start, start + count)))
        .some((i) => vertices[i * 3 + 1] > -innerD / 2 + 5);
      expect(bin.parts.some(({ key }) => key === 'wallCutout:interior')).toBe(cutsDividers);
    }
  );

  it('takes those of a custom shape as one', () => {
    const bin = build(design({ cellMask: L_SHAPE, walls: cutIn('front', 'back') }));
    expect(area(surfaceOf(bin, 'wallCutout'))).toBeGreaterThan(5);
  });
});

it('follows an interior that an overhang moves off the middle', () => {
  const params = design(
    { overhang: { enabled: true, left: 0, right: 12, front: 0, back: 0 } },
    { cols: 2, rows: 1, cells: [0, 1] }
  );
  const bin = build(params);
  expect(down(bin, 6, 0)).toBe('divider:y:1:0');
  expect(down(bin, 0, 0)).toBe('compartment:0');
  expect(pick(bin, [200, 0, 20], [0, 0, 20])).toBe('wall:right');
});

it('finds the lip above walls that are raised', () => {
  const bin = build(design({ extraWallHeightMm: 10 }));
  expect(pick(bin, [0, -200, 55], [0, 0, 55])).toBe('lip');
  expect(pick(bin, [0, -200, 47], [0, 0, 47])).toBe('wall:front');
});

it('takes every pocket of a solid bin as a cutout, floor and walls', () => {
  const pocket = { shape: 'rectangle', width: 20, depth: 20, cutDepth: 10 } as const;
  const bin = build(
    design({
      style: 'solid',
      base: { ...D.base, solid: true },
      cutouts: [
        makeCutout({ id: 'a', x: 10, y: 30, ...pocket }),
        makeCutout({ id: 'b', x: 80, y: 30, ...pocket }),
      ],
    })
  );
  const { innerW, innerD } = cutoutInterior(bin.params);
  const y = 40 - innerD / 2;
  expect(down(bin, 20 - innerW / 2, y)).toBe('cutout:a');
  expect(down(bin, 90 - innerW / 2, y)).toBe('cutout:b');
  expect(down(bin, 0, y)).toBe('inside');
  const { min, max } = extent(surfaceOf(bin, 'cutout:a'));
  expect(max[0] - min[0]).toBeCloseTo(20, 0);
  expect(max[2] - min[2]).toBeGreaterThan(8);
});

it('takes a group and all copies of a row as one cutout, and none for a hidden one', () => {
  const pocket = { shape: 'rectangle', width: 10, depth: 10, cutDepth: 10 } as const;
  const row: CutoutArrayConfig = {
    ...{ mode: 'grid', cols: 3, rows: 1, pitchX: 15, pitchY: 15, count: 3 },
    ...{ radius: 20, startAngle: 0, rotateToCenter: false },
  };
  const params = design({
    style: 'solid',
    base: { ...D.base, solid: true },
    cutouts: [
      makeCutout({ id: 'hidden', x: 100, y: 10, ...pocket, hidden: true }),
      makeCutout({ id: 'a', x: 10, y: 10, ...pocket, groupId: 'g' }),
      makeCutout({ id: 'b', x: 16, y: 10, ...pocket, groupId: 'g' }),
      makeCutout({ id: 'gone', x: 40, y: 10, ...pocket, groupId: 'g', hidden: true }),
      makeCutout({ id: 'row', x: 10, y: 50, ...pocket, array: row }),
      makeCutout({ id: 'hole', x: 80, y: 50, ...pocket, depthMode: 'through' }),
    ],
  });
  const bin = build(params);
  const drawn = bin.parts.flatMap((part) => (part.kind === 'cutout' ? [part] : []));
  expect(drawn.map(({ key, ids }) => [key, ids])).toEqual([
    ['cutout:g', ['a', 'b']],
    ['cutout:row', ['row']],
    ['cutout:hole', ['hole']],
  ]);
  const { innerW, innerD } = cutoutInterior(params);
  const at = (x: number, y: number) => down(bin, x - innerW / 2, y - innerD / 2);
  expect([at(13, 15), at(24, 15), at(105, 15)]).toEqual(['cutout:g', 'cutout:g', 'inside']);
  expect([at(15, 55), at(30, 55), at(45, 55)]).toEqual(Array(3).fill('cutout:row'));
  // It goes through the base too.
  const hole = extent(surfaceOf(bin, 'cutout:hole'));
  expect(hole.min[2]).toBeLessThan(1);
});

it('takes the walls of a custom shape as one part', () => {
  // An L in half units: the whole front, and only the left third behind it.
  const cells = Array.from({ length: 24 }, (_, i): 0 | 1 => (i < 12 || i % 6 < 2 ? 1 : 0));
  const cellMask = { cols: 6, rows: 4, cells };
  const bin = build(design({ cellMask }));
  expect(pick(bin, [0, -200, 20], [0, 0, 20])).toBe('body');
  expect(pick(bin, [-42, -21, -50], [-42, -21, 0])).toBe('base');
  expect(pick(bin, [0, -200, 45], [0, 0, 45])).toBe('lip');
  expect(bin.parts.some(({ kind }) => kind === 'wall')).toBe(false);
});

const TWO = { cols: 2, rows: 1, cells: [0, 1] };
const BETWEEN = { compartmentA: 0, compartmentB: 1 };
const FLARE = { enabled: true, left: 0, right: 12, front: 0, back: 0 } as const;
const taper = (profile: 'chamfer' | 'fillet') => ({
  ...FLARE,
  taper: { enabled: true, profile, bandHeight: 20, left: 0, right: 12, front: 0, back: 0 },
});
/** An L in half units: the whole front, and only the left third behind it. */
const L_SHAPE = {
  cols: 6,
  rows: 4,
  cells: Array.from({ length: 24 }, (_, i): 0 | 1 => (i < 12 || i % 6 < 2 ? 1 : 0)),
};
const movedDivider = { ...BETWEEN, offsetStart: 10, offsetEnd: 10 };
const angledDivider = { ...BETWEEN, offsetStart: -12, offsetEnd: 12 };

function checkShares(bin: Bin): void {
  const { vertices, indices } = bin.mesh;
  const whole = area(
    Float32Array.from([...indices].flatMap((i) => [...vertices.subarray(i * 3, i * 3 + 3)]))
  );
  const shared = bin.parts.reduce((sum, { key }) => sum + area(surfaceOf(bin, key)), 0);
  expect(shared / whole).toBeCloseTo(1, 2);

  const { innerW, innerD, offsetX, offsetY } = cutoutInterior(bin.params);
  const missed: string[] = [];
  for (let i = 1; i < 24; i++) {
    for (let j = 1; j < 16; j++) {
      const x = offsetX + (i / 24 - 0.5) * innerW;
      const y = offsetY + (j / 16 - 0.5) * innerD;
      if (down(bin, x, y) === null) missed.push(`${x.toFixed(1)}, ${y.toFixed(1)}`);
    }
  }
  expect(missed).toEqual([]);
}

describe('every face belongs to exactly one part', () => {
  it.each<[string, BinParams]>([
    ['a plain bin', design()],
    ['a divided bin', design({}, GRID)],
    ['low dividers', design({}, { ...GRID, dividerHeight: 20 })],
    ['a low label tab', design({ label: { ...D.label, enabled: true, height: 16 } })],
    ['a label tab in a short bin', design({ height: 3, label: { ...D.label, enabled: true } })],
    [
      'scoops and label tabs',
      design({ scoop: { ...D.scoop, enabled: true }, label: { ...D.label, enabled: true } }, GRID),
    ],
    ['label slots in every wall', design({ ...SLOTTED_WALLS, label: D.label })],
    ['label slots and label tabs', design(SLOTTED_WALLS, GRID)],
    ['label slots in every other cell', design({ wallLabelSlots: SPARSE })],
    ['label slots for a coarse nozzle', design({ ...SLOTTED_WALLS, nozzleSizeMm: 0.8 })],
    ['the same with label tabs', design({ ...SLOTTED_WALLS, wallLabelSlots: SPARSE })],
    [
      'label slots beside half a cell',
      design({ width: 2.5, wallLabelSlots: { ...SPARSE, everyCells: 1 }, fractionalEdgeX: 'end' }),
    ],
    ['a shadow board with label sockets', BOARD],
    ['walls with a chamfer', design({ overhang: taper('chamfer') }, TWO)],
    ['walls with a fillet', design({ overhang: taper('fillet') })],
    [
      'a moved divider',
      design({}, { cols: 2, rows: 2, cells: [0, 1, 2, 1], dividerOverrides: [movedDivider] }),
    ],
    ['an angled divider', design({}, { ...TWO, dividerOverrides: [angledDivider] })],
    [
      'an angled low divider',
      design({}, { ...TWO, dividerHeight: 20, dividerOverrides: [angledDivider] }),
    ],
    [
      'a leaning divider',
      design(
        {},
        { ...TWO, dividerOverrides: [{ ...BETWEEN, offsetStart: 0, offsetEnd: 0, rakeDeg: 20 }] }
      ),
    ],
    ['an L-shaped compartment', design({}, { cols: 2, rows: 2, cells: [0, 1, 0, 0] })],
    ['cutouts in every wall and divider', design({ walls: EVERY_SIDE }, GRID)],
    [
      'cutouts as wide and as deep as they go',
      design({ walls: everySide({ width: 100, depth: 100 }) }, GRID),
    ],
    [
      'one cutout as wide as it goes',
      design({ walls: { ...cutIn('front'), front: { ...CUT, width: 100, depth: 100 } } }, GRID),
    ],
    ['cutouts in dividers only', design({ walls: cutIn('interior') }, GRID)],
    ['cutouts in walls that lean', design({ walls: EVERY_SIDE, overhang: taper('fillet') }, TWO)],
    [
      'cutouts without a lip',
      design({ walls: EVERY_SIDE, base: { ...D.base, stackingLip: false } }, GRID),
    ],
    ['cutouts under raised walls', design({ walls: EVERY_SIDE, extraWallHeightMm: 10 }, GRID)],
    [
      'cutouts beside scoops and label tabs',
      design(
        {
          walls: EVERY_SIDE,
          scoop: { ...D.scoop, enabled: true },
          label: { ...D.label, enabled: true },
        },
        GRID
      ),
    ],
    [
      'one cutout beside a scoop',
      design({ walls: cutIn('front'), scoop: { ...D.scoop, enabled: true } }),
    ],
    [
      'cutouts in dividers thicker than the walls',
      design({ walls: EVERY_SIDE }, { ...GRID, thickness: 2.4 }),
    ],
    ['cutouts in a custom shape', design({ walls: EVERY_SIDE, cellMask: L_SHAPE })],
    ['lip notches', design({ height: 3, base: { ...D.base, lipNotches: true } })],
    ['a custom shape', design({ cellMask: L_SHAPE })],
    [
      'walls that flare on four sides',
      design(
        {
          overhang: {
            ...{ enabled: true, left: 8, right: 12, front: 6, back: 10 },
            taper: {
              ...{ enabled: true, profile: 'fillet', bandHeight: 18 },
              ...{ left: 8, right: 12, front: 6, back: 10 },
            },
          },
        },
        GRID
      ),
    ],
    [
      'two moved dividers that meet',
      design(
        {},
        {
          cols: 2,
          rows: 2,
          cells: [0, 1, 2, 3],
          dividerOverrides: [
            movedDivider,
            { compartmentA: 0, compartmentB: 2, offsetStart: 5, offsetEnd: 5 },
          ],
        }
      ),
    ],
    [
      'a custom shape with steps',
      design({
        width: 2,
        cellMask: { cols: 4, rows: 4, cells: [1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 0, 0, 1, 0, 0, 0] },
      }),
    ],
    ['a grid deeper than it is wide', design({ gridUnitMmY: 60 }, GRID)],
    ['a custom shape on such a grid', design({ gridUnitMmY: 60, cellMask: L_SHAPE })],
    ['a pull tab', design({ pullTab: { ...DEFAULT_PULL_TAB, enabled: true } }, GRID)],
    [
      'a pull tab and no lip',
      design({
        pullTab: { ...DEFAULT_PULL_TAB, enabled: true },
        base: { ...D.base, stackingLip: false },
      }),
    ],
  ])('%s', (_, params) => {
    const built = build(params);
    checkShares(built);
    // As a fast draft has it.
    checkShares({ ...built, mesh: { ...built.mesh, faceGroups: null } });
  });
});

it('follows walls that lean out below an overhang', () => {
  for (const profile of ['chamfer', 'fillet'] as const) {
    const bin = build(design({ overhang: taper(profile) }));
    for (const z of [6, 10, 15, 20, 30]) {
      expect(pick(bin, [200, 0, z], [0, 0, z])).toBe('wall:right');
    }
    expect(pick(bin, [0, 0, 60], [70, 0, 14])).toBe('wall:right');
  }
});

it('takes the short walls beside a moved divider as a part of it', () => {
  const bin = build(
    design({}, { cols: 2, rows: 2, cells: [0, 1, 2, 1], dividerOverrides: [movedDivider] })
  );
  for (const x of [2, 5, 8]) expect(down(bin, x, 0)).toBe('divider:y:1:0');
  expect(down(bin, 5, -20)).toBe('compartment:0');
  expect(down(bin, 5, 20)).toBe('compartment:1');
});

it.each(
  [
    { cells: [0, 1, 0, 2], alongX: true, side: 1 },
    { cells: [1, 0, 2, 0], alongX: true, side: -1 },
    { cells: [0, 0, 1, 2], alongX: false, side: 1 },
    { cells: [1, 2, 0, 0], alongX: false, side: -1 },
  ].flatMap((joint) => [-10, 10].flatMap((to) => [-8, 8].map((by) => ({ ...joint, to, by }))))
)('gives the floor round a joint of three walls to its compartments: %j', (joint) => {
  const { cells, alongX, side, to, by } = joint;
  const shift = (compartmentA: number, compartmentB: number, mm: number) => ({
    ...{ compartmentA, compartmentB, offsetStart: mm, offsetEnd: mm },
  });
  const dividerOverrides = [shift(0, 1, to), shift(0, 2, to), shift(1, 2, by)];
  const bin = build(design({}, { cols: 2, rows: 2, cells, dividerHeight: 20, dividerOverrides }));
  checkShares(bin);
  const at = (along: number, across: number): string | null =>
    alongX ? down(bin, along, across) : down(bin, across, along);
  for (const across of [by - 3, by, by + 3]) {
    expect(at(to - side * 3, across)).toBe('compartment:0');
  }
  expect(at(to + side * 3, by - 3)).toBe('compartment:1');
  expect(at(to + side * 3, by)).toBe(
    alongX ? `divider:x:1:${side > 0 ? 1 : 0}` : `divider:y:1:${side > 0 ? 1 : 0}`
  );
  expect(at(to + side * 3, by + 3)).toBe('compartment:2');
});

it('gives all of the floor beside an angled low divider to its compartments', () => {
  const bin = build(design({}, { ...TWO, dividerHeight: 20, dividerOverrides: [angledDivider] }));
  expect(down(bin, -14, -38)).toBe('compartment:0');
  expect(down(bin, -8, -38)).toBe('compartment:1');
  expect(down(bin, 14, 38)).toBe('compartment:1');
});

it('takes the notch ridges of the lip as the lip', () => {
  const bin = build(design({ height: 3, base: { ...D.base, lipNotches: true } }));
  for (const y of [-39, -38.6, -38.2]) expect(down(bin, 21, y)).toBe('lip');
});

it('finds a label tab however low it sits', () => {
  const bin = build(design({ label: { ...D.label, enabled: true, height: 16 } }));
  expect(down(bin, 0, 36)).toBe('labelTab');
});

it('names no divider or compartment that the bin is built without', () => {
  const shaped = build(design({ cellMask: L_SHAPE }, TWO));
  expect(down(shaped, 0, -20)).toBe('inside');
  const solid = binParts(design({ style: 'solid', base: { ...D.base, solid: true } }, TWO));
  for (const parts of [shaped.parts, solid]) {
    expect(parts.filter(({ kind }) => kind === 'divider' || kind === 'compartment')).toEqual([]);
  }
});

it('takes the walls round the notch of a custom shape as its walls', () => {
  const bin = build(design({ cellMask: L_SHAPE }));
  expect(pick(bin, [30, 200, 20], [30, -10, 20])).toBe('body');
  expect(pick(bin, [200, 21, 20], [-30, 21, 20])).toBe('body');
  expect(down(bin, -42, 21)).toBe('inside');
  expect(down(bin, 30, -21)).toBe('inside');
});

it('has no parts for a slanted bin, whose walls lean', () => {
  const params = design({
    base: { ...D.base, stackingLip: false },
    slant: { angleDeg: 15, side: 'back' },
  });
  expect(resolveSlant(params)).not.toBeNull();
  expect(binParts(params)).toEqual([]);
});

it('keeps to its places on a mesh without tags', () => {
  const bin = build(design({ scoop: { ...D.scoop, enabled: true } }, GRID));
  const draft: Bin = { ...bin, mesh: { ...bin.mesh, faceGroups: null } };
  expect(pick(draft, [0, -200, 45], [0, 0, 45])).toBe('lip');
  expect(down(draft, 0, 0)).toBe('divider:x:1:1');
  expect(surfaceOf(draft, 'scoop')).toHaveLength(0);
});

it('outlines the edge of a floor and not the seams between its pieces', () => {
  const length = (outline: Float32Array): number => {
    let sum = 0;
    for (let i = 0; i < outline.length; i += 6) {
      const [ax, ay, az, bx, by, bz] = outline.subarray(i, i + 6);
      sum += Math.hypot(bx - ax, by - ay, bz - az);
    }
    return sum;
  };
  const shaped = build(design({ cellMask: L_SHAPE }));
  const { innerW, innerD } = cutoutInterior(shaped.params);
  const round = 2 * (innerW + innerD);
  const inside = length(surfaceOutline(surfaceOf(shaped, 'inside')));
  expect(inside).toBeLessThan(round + 1);
  expect(inside).toBeGreaterThan(round - 25);

  const jogged = build(
    design({}, { cols: 2, rows: 2, cells: [0, 1, 2, 1], dividerOverrides: [movedDivider] })
  );
  const beside = length(surfaceOutline(surfaceOf(jogged, 'compartment:1')));
  expect(beside).toBeLessThan(innerW + 2 * innerD + 1);
  expect(beside).toBeGreaterThan(innerW + 2 * innerD - 15);
});

it('outlines a part where it ends and where it folds', () => {
  const bin = build(design({}, GRID));
  const outline = surfaceOutline(surfaceOf(bin, 'divider:y:1:0'));
  expect(outline.length % 6).toBe(0);
  expect(outline.length).toBeGreaterThan(0);
  expect(outline.every(Number.isFinite)).toBe(true);
});
