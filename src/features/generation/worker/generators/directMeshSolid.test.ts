import { describe, expect, it } from 'vitest';
import type { MeshData } from '@/features/generation/bridge/types';
import type { ScrewHoleParams } from '@/core/types/baseplate';
import { mm } from '@/core/types';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { screwPadThicknessMm } from '@/shared/generation/screwHolePlan';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { generateBaseplateDirect } from './baseplateDirectMesh';
import { generateBinDirect } from './binDirectMesh';
import { MeshBuilder } from './directMeshBuilder';
import { addConnectorHole, addConnectorNub } from './directMeshConnectors';

type Axis = 0 | 1 | 2;
type Point = readonly [number, number, number];

/**
 * How deep a line parallel to `axis` is inside the mesh after each surface it
 * crosses. A solid gives 0 or 1 all along, and ends at 0. Faces that touch count
 * as one surface.
 */
function depthsAlong(mesh: MeshData, axis: Axis, at: readonly [number, number]): number[] {
  const { vertices: v, indices } = mesh;
  const [u, w] = [(axis + 1) % 3, (axis + 2) % 3];
  const hits: { t: number; into: number }[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3];
    const area = (p: number, q: number): number =>
      (v[p + u] - at[0]) * (v[q + w] - at[1]) - (v[q + u] - at[0]) * (v[p + w] - at[1]);
    const [wc, wa, wb] = [area(a, b), area(b, c), area(c, a)];
    const same = wa > 0 && wb > 0 && wc > 0;
    if (!same && !(wa < 0 && wb < 0 && wc < 0)) continue;
    const t = (wa * v[a + axis] + wb * v[b + axis] + wc * v[c + axis]) / (wa + wb + wc);
    hits.push({ t, into: same ? -1 : 1 });
  }
  hits.sort((p, q) => p.t - q.t);
  let depth = 0;
  const depths: number[] = [];
  hits.forEach(({ t, into }, i) => {
    depth += into;
    if (i + 1 === hits.length || hits[i + 1].t - t > 1e-3) depths.push(depth);
  });
  return depths;
}

/** Lines through the mesh box that do not run into the solid and out again. */
function brokenLines(mesh: MeshData): string[] {
  const { vertices: v } = mesh;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < v.length; i++) {
    min[i % 3] = Math.min(min[i % 3], v[i]);
    max[i % 3] = Math.max(max[i % 3], v[i]);
  }
  const broken: string[] = [];
  for (const axis of [0, 1, 2] as const) {
    const [u, w] = [(axis + 1) % 3, (axis + 2) % 3];
    for (let i = 0; i < 37; i++) {
      for (let j = 0; j < 23; j++) {
        const at = [
          min[u] + ((max[u] - min[u]) * (i + 0.4871)) / 37,
          min[w] + ((max[w] - min[w]) * (j + 0.5133)) / 23,
        ] as const;
        const depths = depthsAlong(mesh, axis, at);
        if ((depths.at(-1) ?? 0) !== 0 || depths.some((d) => d !== 0 && d !== 1)) {
          broken.push(
            `${'xyz'[axis]} through ${at.map((n) => n.toFixed(1)).join()}: ${depths.join(' ')}`
          );
        }
      }
    }
  }
  return broken;
}

const PLATE: ResolvedBaseplateParams = {
  width: 3,
  depth: 2,
  gridUnitMm: 42,
  magnetHoles: false,
  magnetDiameter: 6.5,
  magnetDepth: 2,
  paddingLeft: 0,
  paddingRight: 0,
  paddingFront: 0,
  paddingBack: 0,
  fractionalEdgeX: 'end',
  fractionalEdgeY: 'end',
};

const SCREWS: ScrewHoleParams = {
  enabled: true,
  diameter: mm(3.4),
  headStyle: 'countersink',
};
const COUNTERBORES: ScrewHoleParams = { ...SCREWS, headStyle: 'counterbore', headDiameter: mm(6) };
const WIDE_SCREWS: ScrewHoleParams = { ...SCREWS, headDiameter: mm(12) };
const SCREWED = { screwHoles: SCREWS, screwPadThicknessMm: screwPadThicknessMm(SCREWS, 0) };
const UNDERSIDE_MAGNETS = { enabled: true, diameter: mm(6.5), depth: mm(2.5), chamfer: true };
const INNER_PIECE = { left: 'join', right: 'join', front: 'join', back: 'join' } as const;

// Cut view fills the faces that its plane makes, which needs a solid to count on.
describe('a baseplate draft is a solid', () => {
  it.each<[string, Partial<ResolvedBaseplateParams>]>([
    ['open pockets', {}],
    ['magnet holes', { magnetHoles: true }],
    ['a solid floor', { solidFloor: true }],
    ['padding', { paddingLeft: 15, paddingBack: 14 }],
    ['a half cell', { width: 2.5, fractionalEdgeX: 'start' }],
    ['a low profile', { lowProfileBase: true }],
    ['chamfered magnet holes', { magnetHoles: true, solidFloor: true, magnetChamfer: true }],
    ['screws in the padding', { ...SCREWED, paddingLeft: 15, paddingRight: 15 }],
    ['screws where cells meet', { screwHoles: { ...SCREWS, headDiameter: mm(6) } }],
    ['screws in the floor', { ...SCREWED, solidFloor: true }],
    ['screws in magnet holes', { ...SCREWED, magnetHoles: true }],
    [
      'countersinks wider than the magnets they go through',
      { ...SCREWED, magnetHoles: true, magnetDiameter: 5, magnetDepth: 1 },
    ],
    [
      'screws in ribbed magnet holes with a chamfer',
      {
        ...SCREWED,
        magnetHoles: true,
        magnetCrushRibs: true,
        magnetChamfer: true,
        solidFloor: true,
      },
    ],
    [
      'a wide screw between two magnet holes',
      {
        width: 0.5,
        depth: 1,
        gridUnitMm: 60,
        magnetHoles: true,
        solidFloor: true,
        screwHoles: WIDE_SCREWS,
        screwPadThicknessMm: screwPadThicknessMm(WIDE_SCREWS, 0),
      },
    ],
    [
      'counterbores in wider and deeper magnet holes',
      {
        screwHoles: COUNTERBORES,
        screwPadThicknessMm: screwPadThicknessMm(COUNTERBORES, 0),
        magnetHoles: true,
        magnetDiameter: 8,
        magnetDepth: 3,
      },
    ],
    ['magnets under the plate', { mountMagnets: UNDERSIDE_MAGNETS }],
    ['round connectors', { connectorNubs: true, edges: INNER_PIECE, magnetHoles: true }],
    ['crush ribs', { magnetHoles: true, magnetCrushRibs: true }],
    ['tiled padding', { overTile: true, paddingLeft: 21, paddingBack: 14 }],
  ])('with %s', (_, params) => {
    const mesh = generateBaseplateDirect({ ...PLATE, ...params }, () => {});
    expect(brokenLines(mesh).slice(0, 5)).toEqual([]);
  });
});

it.each([undefined, 6, 8])(
  'keeps the ribs and the chamfer of a magnet hole with a %s mm screw head in it',
  (head) => {
    const screws = head ? { ...SCREWS, headDiameter: mm(head) } : SCREWS;
    const { vertices: v } = generateBaseplateDirect(
      {
        ...PLATE,
        magnetHoles: true,
        magnetCrushRibs: true,
        magnetChamfer: true,
        solidFloor: true,
        screwHoles: screws,
        screwPadThicknessMm: screwPadThicknessMm(screws, 0),
      },
      () => {}
    );
    const rings: { depth: number; radius: number }[] = [];
    for (let i = 0; i < v.length; i += 3) {
      rings.push({ depth: -v[i + 2], radius: Math.hypot(v[i] + 55, v[i + 1] + 34) });
    }
    const near = rings.filter(({ radius }) => radius < 5.5);
    const floor = Math.min(...near.map(({ depth }) => depth));
    const radii = (depth: number): number[] =>
      near
        .filter((ring) => Math.abs(ring.depth - floor - depth) < 1e-3)
        .map(({ radius }) => +radius.toFixed(2));
    expect(Math.max(...radii(0))).toBe(4.05);
    expect(radii(2)).toEqual(expect.arrayContaining([2.95, 3.25]));
  }
);

describe('a round connector is a solid', () => {
  const [RADIUS, DEPTH] = [1.5, 2];

  it('as a nub on the wall', () => {
    const mb = new MeshBuilder();
    addConnectorNub(mb, 0, 0, 0, 1, 0, 0, RADIUS, DEPTH);
    expect(brokenLines(mb.build()).slice(0, 5)).toEqual([]);
  });

  it('as a hole in it', () => {
    const mb = new MeshBuilder();
    const corner = (x: number, y: number, z: number) => [x, y, z] as const;
    const side = (n: Point, ...corners: Point[]): void => {
      const [a, b, c, d] = corners.map((at) => mb.pushVertex(...at, ...n));
      mb.pushQuad(a, b, c, d);
    };
    const [L, R] = [-6, 0];
    side([1, 0, 0], corner(R, -3, -3), corner(R, 3, -3), corner(R, 3, 3), corner(R, -3, 3));
    side([-1, 0, 0], corner(L, 3, -3), corner(L, -3, -3), corner(L, -3, 3), corner(L, 3, 3));
    side([0, 1, 0], corner(R, 3, -3), corner(L, 3, -3), corner(L, 3, 3), corner(R, 3, 3));
    side([0, -1, 0], corner(L, -3, -3), corner(R, -3, -3), corner(R, -3, 3), corner(L, -3, 3));
    side([0, 0, 1], corner(L, -3, 3), corner(R, -3, 3), corner(R, 3, 3), corner(L, 3, 3));
    side([0, 0, -1], corner(L, 3, -3), corner(R, 3, -3), corner(R, -3, -3), corner(L, -3, -3));
    expect(brokenLines(mb.build())).toEqual([]);
    addConnectorHole(mb, 0, 0, 0, 1, 0, 0, RADIUS, DEPTH);
    expect(brokenLines(mb.build()).slice(0, 5)).toEqual([]);
  });
});

describe('a bin draft is a solid', () => {
  const { base } = DEFAULT_BIN_PARAMS;
  it.each([
    ['a stacking lip', {}],
    ['a plain rim', { base: { ...base, stackingLip: false } }],
    ['half sockets', { base: { ...base, halfSockets: true } }],
    ['walls as thick as the lip', { wallThickness: 2.6 }],
  ])('with %s', (_, params) => {
    const mesh = generateBinDirect({ ...DEFAULT_BIN_PARAMS, width: 2, depth: 1, ...params });
    expect(brokenLines(mesh).slice(0, 5)).toEqual([]);
  });
});
