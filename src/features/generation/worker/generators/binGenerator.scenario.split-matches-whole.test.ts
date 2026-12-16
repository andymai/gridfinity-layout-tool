// @vitest-environment node
/**
 * A split piece must be the same shape as the region of the unsplit bin it
 * came from.
 *
 * Asserted as a delta against the same bin unsplit, because a scenario snapshot
 * is a triangle count and every shape involved has a plausible one.
 *
 * The probes differ because the features do. A rim-anchored one moves the top
 * surface over the cavity; a wall pattern is a hole inside the wall's own
 * thickness, which a ray over the cavity never touches.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { DEFAULT_SPLIT_CONNECTOR_CONFIG } from '@/features/bin-designer/constants/defaults';
import { DEFAULT_LID_HINGE_CONFIG, DEFAULT_LID_SLIDE_CONFIG } from '@/shared/types/bin';
import type { BinParams, SplitConnectorConfig } from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';
import { isOk } from '@/core/result';
import { parseSTLBinary } from '@/shared/generation/stlParser';
import {
  getExportSplitBin,
  getGenerateBin,
  getGenerateSplitPreview,
  initBrepjs,
} from './__kernel-tests__/wasmInit';

import { columnCrossings, meshVolume } from './__kernel-tests__/meshAssertions';
import { buildParams } from './__kernel-tests__/scenarioTypes';
import { cradle } from './scenarios/cradle';
import { knifeBlock } from './scenarios/knifeBlock';
import { slideTray } from './scenarios/slideTray';
import { spacer } from './scenarios/spacer';
import { wallLabelSlots } from './scenarios/wallLabelSlots';
import { SEAM_GAP } from './splitBinBuilder';
import { EXPORT_ANGULAR_TOLERANCE_RAD, EXPORT_TOLERANCE } from './utils/tolerances';

beforeAll(async () => {
  await initBrepjs();
}, 30000);

const NO_CONNECTORS: SplitConnectorConfig = {
  ...DEFAULT_SPLIT_CONNECTOR_CONFIG,
  enabled: false,
};

/**
 * A piece is meshed at preview tolerance and the whole bin at export tolerance,
 * so a ray grazing a curved feature lands on a different facet in each. Both
 * figures below fall to 0.03mm when the piece is re-meshed at export tolerance,
 * which is what makes them meshing rather than shape.
 *
 * Two numbers because the two sweeps cross different surfaces. Over the cavity
 * the ray meets the scoop's ramp and the label shelf's rounded lip, worth
 * 0.045mm, against defects of 0.70mm and 2.40mm. Through the wall it meets only
 * planar stamp faces and measures 0.000mm, so the bound is tight enough for the
 * 0.265mm plug: at 0.3mm this test passed with that fix reverted.
 */
const RIM_TOLERANCE = 0.3;
const WALL_TOLERANCE = 0.1;

const GRID_UNIT = 42;
const WALL_THICKNESS = DEFAULT_BIN_PARAMS.wallThickness;

const BASE: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  width: 3,
  depth: 4,
  height: 5,
  base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
};

/** A split piece read as a mesh, in the bin's own frame rather than its own. */
interface PieceFrame {
  readonly mesh: MeshData;
  readonly centerX: number;
  readonly centerY: number;
  readonly halfW: number;
  readonly halfD: number;
}

function pieceFrames(
  pieces: ReturnType<ReturnType<typeof getGenerateSplitPreview>>['pieces'],
  params: BinParams
): PieceFrame[] {
  const outerW = params.width * GRID_UNIT - 0.5;
  const outerD = params.depth * GRID_UNIT - 0.5;
  return pieces.map((p) => {
    const widthMm = p.widthUnits * GRID_UNIT;
    const depthMm = p.depthUnits * GRID_UNIT;
    return {
      mesh: { ...p, triangleCount: p.indices.length / 3 },
      // tessellatePiece re-centres each piece on its own footprint; undo it.
      centerX: p.offsetX * GRID_UNIT - outerW / 2 + widthMm / 2,
      centerY: p.offsetY * GRID_UNIT - outerD / 2 + depthMm / 2,
      halfW: widthMm / 2,
      halfD: depthMm / 2,
    };
  });
}

interface Sweep {
  readonly worst: number;
  readonly worstAt: string;
  readonly sampled: number;
}

/**
 * Compare the surfaces a vertical ray crosses, whole bin against the piece that
 * owns the column, over every sample point.
 */
function sweep(
  whole: MeshData,
  frames: readonly PieceFrame[],
  points: ReadonlyArray<readonly [number, number]>,
  crossings: (mesh: MeshData, x: number, y: number) => number[]
): Sweep {
  let worst = 0;
  let worstAt = '';
  let sampled = 0;

  for (const [x, y] of points) {
    // Whichever piece owns the column, to its own edges. Keeping a margin off
    // those edges instead would drop every sample on the front and back outer
    // walls, since those walls ARE the edge: the callers exclude the seam by
    // where they put their points, which is the only place a piece legitimately
    // differs.
    const frame = frames.find(
      (f) => Math.abs(x - f.centerX) <= f.halfW + 0.2 && Math.abs(y - f.centerY) <= f.halfD + 0.2
    );
    if (!frame) continue;

    const a = crossings(whole, x, y);
    const b = crossings(frame.mesh, x - frame.centerX, y - frame.centerY);
    if (a.length === 0 && b.length === 0) continue;
    sampled++;

    // A missing surface pair is a hole that one of them does not have at all.
    expect(
      b.length,
      `(${x.toFixed(1)}, ${y.toFixed(1)}): whole bin crosses ${a.length} surfaces, piece crosses ${b.length}`
    ).toBe(a.length);

    for (let i = 0; i < a.length; i++) {
      const delta = Math.abs(a[i] - b[i]);
      if (delta > worst) {
        worst = delta;
        worstAt = `(${x.toFixed(1)}, ${y.toFixed(1)}) surface ${i}: whole=${a[i].toFixed(3)} piece=${b[i].toFixed(3)}`;
      }
    }
  }
  return { worst, worstAt, sampled };
}

/** Height of the topmost surface over `(x, y)`, as a one-entry list. */
function topSurface(mesh: MeshData, x: number, y: number): number[] {
  const all = columnCrossings(mesh, x, y);
  return all.length > 0 ? [all[all.length - 1]] : [];
}

/**
 * Every surface above the socket.
 *
 * The feet are rounded and meshed at preview tolerance in a piece and export
 * tolerance in the whole bin, so a ray grazing a foot's corner arc lands on a
 * different facet in each, worth ~1.8mm. That is meshing, and it is the same on
 * a bin with no features at all.
 */
function bodySurfaces(mesh: MeshData, x: number, y: number): number[] {
  return columnCrossings(mesh, x, y).filter((z) => z > 5.5);
}

describe('rim-anchored features sit where the unsplit bin puts them', () => {
  const CASES: ReadonlyArray<{ readonly name: string; readonly params: BinParams }> = [
    {
      name: 'scoop ramp',
      params: { ...BASE, scoop: { ...BASE.scoop, enabled: true } },
    },
    {
      name: 'label shelf',
      params: { ...BASE, label: { ...BASE.label, enabled: true } },
    },
  ];

  it.each(CASES)(
    '$name',
    ({ params }) => {
      const whole = getGenerateBin()(params, undefined, true);
      const split = getGenerateSplitPreview()(params, [], [0], NO_CONNECTORS);
      expect(split.pieces).toHaveLength(2);

      const outerW = params.width * GRID_UNIT - 0.5;
      const outerD = params.depth * GRID_UNIT - 0.5;
      const points: Array<readonly [number, number]> = [];
      for (let x = -outerW / 2 + 1; x <= outerW / 2 - 1; x += 1.5) {
        for (let y = -outerD / 2 + 1; y <= outerD / 2 - 1; y += 1.5) {
          if (Math.abs(y) < 4) continue;
          points.push([x, y] as const);
        }
      }

      const result = sweep(whole, pieceFrames(split.pieces, params), points, topSurface);
      expect(result.sampled).toBeGreaterThan(1000);
      expect(result.worst, `worst column at ${result.worstAt}`).toBeLessThanOrEqual(RIM_TOLERANCE);
    },
    120000
  );
});

describe('a wall pattern is open through the lip', () => {
  // Bold enough that the top row of stamps reaches above
  // `wallHeight - LIP_TAPER_WIDTH`, which is where the lip's
  // angled support reaches DOWN to. At the default scale the row stops short and
  // nothing is plugged, which is why this needs a scale of its own.
  const params: BinParams = {
    ...BASE,
    wallPattern: { ...BASE.wallPattern, enabled: true, scale: 0.85 },
  };

  it('keeps the top row of stamps open through the wall', () => {
    const whole = getGenerateBin()(params, undefined, true);
    const split = getGenerateSplitPreview()(params, [], [0], NO_CONNECTORS);
    expect(split.pieces).toHaveLength(2);

    const outerW = params.width * GRID_UNIT - 0.5;
    const outerD = params.depth * GRID_UNIT - 0.5;

    // Mid-thickness of each outer wall, which is the only place a stamp is:
    // a ray over the cavity passes beside every one of them.
    const points: Array<readonly [number, number]> = [];
    for (let x = -outerW / 2 + 6; x <= outerW / 2 - 6; x += 0.4) {
      points.push([x, -outerD / 2 + WALL_THICKNESS / 2] as const);
      points.push([x, outerD / 2 - WALL_THICKNESS / 2] as const);
    }
    for (let y = -outerD / 2 + 6; y <= outerD / 2 - 6; y += 0.4) {
      if (Math.abs(y) < 5) continue;
      points.push([-outerW / 2 + WALL_THICKNESS / 2, y] as const);
      points.push([outerW / 2 - WALL_THICKNESS / 2, y] as const);
    }

    const result = sweep(whole, pieceFrames(split.pieces, params), points, bodySurfaces);
    // Both axes' walls, or the sweep is only looking at half the bin.
    expect(result.sampled).toBeGreaterThan(1200);
    expect(result.worst, `worst column at ${result.worstAt}`).toBeLessThanOrEqual(WALL_TOLERANCE);
  }, 120000);
});

describe('an open-side channel is open through the lip', () => {
  // A solid 3x4 with a pocket that leaves through the +X wall, split along
  // Y=0 so the channel lands on one piece's freshly built lip.
  const params: BinParams = {
    ...BASE,
    style: 'solid',
    base: { ...BASE.base, solid: true },
    cutouts: [
      {
        id: 'ruler',
        shape: 'rectangle',
        x: 60,
        y: 100,
        width: 40,
        depth: 20,
        cutDepth: 8,
        rotation: 0,
        cornerRadius: 0,
        label: '',
        groupId: null,
        openSides: [{ side: 'right' }],
      },
    ],
  };

  it('keeps the channel open through the split piece', () => {
    const whole = getGenerateBin()(params, undefined, true);
    const split = getGenerateSplitPreview()(params, [], [0], NO_CONNECTORS);
    expect(split.pieces).toHaveLength(2);

    const outerW = params.width * GRID_UNIT - 0.5;
    const outerD = params.depth * GRID_UNIT - 0.5;
    const innerD = outerD - 2 * WALL_THICKNESS;
    // The channel spans y = 100..120 in the interior frame; walk its centre
    // line along the wall's thickness.
    const points: Array<readonly [number, number]> = [];
    for (let y = 100 + 2; y <= 120 - 2; y += 1) {
      const wy = y - innerD / 2;
      points.push([outerW / 2 - WALL_THICKNESS / 2, wy] as const);
      points.push([outerW / 2 - WALL_THICKNESS - 2, wy] as const);
    }
    const result = sweep(whole, pieceFrames(split.pieces, params), points, topSurface);
    expect(result.sampled).toBeGreaterThan(20);
    expect(result.worst, `worst column at ${result.worstAt}`).toBeLessThanOrEqual(RIM_TOLERANCE);
  }, 120000);
});

const withLid = (lid: Partial<BinParams['lid']>): BinParams => ({
  ...BASE,
  lid: { ...BASE.lid, enabled: true, ...lid },
});

const LID_CASES: ReadonlyArray<{ readonly name: string; readonly params: BinParams }> = [
  {
    name: 'hinge knuckles and their pockets',
    params: withLid({ attachment: 'hinge', hinge: DEFAULT_LID_HINGE_CONFIG }),
  },
  {
    name: 'grip dip',
    params: withLid({
      grip: {
        ...BASE.lid.grip,
        mode: 'scallop',
        binDip: true,
        sides: { front: true, back: true, left: false, right: false },
      },
    }),
  },
  {
    name: 'sliding lid finger catch',
    params: withLid({
      attachment: 'slide',
      relieveInterior: true,
      slide: { ...DEFAULT_LID_SLIDE_CONFIG, pull: 'catch' },
    }),
  },
];

describe("a lid's half of the rim survives the split", () => {
  it.each(LID_CASES)(
    '$name',
    ({ params }) => {
      const whole = getGenerateBin()(params, undefined, true);
      const plain = getGenerateBin()(BASE, undefined, true);
      const split = getGenerateSplitPreview()(params, [], [0], NO_CONNECTORS);
      expect(split.pieces).toHaveLength(2);

      const halfW = (params.width * GRID_UNIT - 0.5) / 2;
      const halfD = (params.depth * GRID_UNIT - 0.5) / 2;
      const points: Array<readonly [number, number]> = [];
      for (const inset of [0.4, 1, 2.2, 3]) {
        for (let x = -halfW + 6; x <= halfW - 6; x += 0.7) {
          points.push([x, -halfD + inset] as const, [x, halfD - inset] as const);
        }
        for (let y = -halfD + 6; y <= halfD - 6; y += 0.7) {
          if (Math.abs(y) < 4) continue;
          points.push([-halfW + inset, y] as const, [halfW - inset, y] as const);
        }
      }

      const lidShape = points.filter(
        ([x, y]) => Math.abs(topSurface(whole, x, y)[0] - topSurface(plain, x, y)[0]) > 1
      );
      expect(lidShape.length).toBeGreaterThan(20);

      const result = sweep(whole, pieceFrames(split.pieces, params), points, topSurface);
      expect(result.sampled).toBeGreaterThan(1000);
      expect(result.worst, `worst column at ${result.worstAt}`).toBeLessThanOrEqual(RIM_TOLERANCE);
    },
    120000
  );
});

function stlMesh(data: ArrayBuffer): MeshData {
  const parsed = parseSTLBinary(data);
  if (!isOk(parsed)) throw new Error('STL parse failed');
  const { vertices, normals } = parsed.value;
  return {
    vertices,
    normals,
    indices: Uint32Array.from({ length: vertices.length / 3 }, (_, i) => i),
    edgeVertices: new Float32Array(),
    triangleCount: vertices.length / 9,
  };
}

describe('the pieces add up to the whole bin', () => {
  // Holds only with both sides meshed at export tolerance: the preview facets curves more coarsely.
  const TOLERANCE_MM3 = 1;

  /** Area of the face that the cut left on one side of a piece (mm²). */
  function cutFaceArea({ vertices, indices }: MeshData, axis: 0 | 1, side: 'min' | 'max'): number {
    const other = axis === 0 ? 1 : 0;
    let plane = side === 'min' ? Infinity : -Infinity;
    for (let i = axis; i < vertices.length; i += 3) plane = Math[side](plane, vertices[i]);
    let area = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3];
      if ([a, b, c].some((v) => Math.abs(vertices[v + axis] - plane) > 1e-3)) continue;
      const [u1, v1] = [
        vertices[b + other] - vertices[a + other],
        vertices[b + 2] - vertices[a + 2],
      ];
      const [u2, v2] = [
        vertices[c + other] - vertices[a + other],
        vertices[c + 2] - vertices[a + 2],
      ];
      area += Math.abs(u1 * v2 - u2 * v1) / 2;
    }
    return area;
  }

  const CASES = [
    ...[...spacer, ...cradle, ...wallLabelSlots, ...slideTray, ...knifeBlock].map((scenario) => ({
      name: `${scenario.category}: ${scenario.name}`,
      params: buildParams(scenario.params),
      timeout: scenario.timeout,
    })),
    ...LID_CASES.map(({ name, params }) => ({ name: `lid: ${name}`, params, timeout: undefined })),
  ].filter(({ params }) => params.base.stackingLip);

  for (const { name, params, timeout } of CASES) {
    it(
      name,
      async () => {
        const axis = params.width >= 2 ? 0 : 1;
        const whole = meshVolume(getGenerateBin()(params, undefined, true));
        const cut = await getExportSplitBin()(
          params,
          axis === 0 ? [5] : [],
          axis === 0 ? [] : [5],
          EXPORT_TOLERANCE,
          EXPORT_ANGULAR_TOLERANCE_RAD,
          NO_CONNECTORS
        );
        expect(cut.pieces).toHaveLength(2);
        const pieces = cut.pieces.map(({ data }) => stlMesh(data));
        const split = meshVolume(pieces[0]) + meshVolume(pieces[1]);
        const faces = [cutFaceArea(pieces[0], axis, 'max'), cutFaceArea(pieces[1], axis, 'min')];
        const seam = (SEAM_GAP * (faces[0] + faces[1])) / 2;
        expect(seam).toBeGreaterThan(0);
        expect(Math.abs(whole - split - seam)).toBeLessThan(TOLERANCE_MM3);
      },
      2 * (timeout ?? 60_000)
    );
  }
});
