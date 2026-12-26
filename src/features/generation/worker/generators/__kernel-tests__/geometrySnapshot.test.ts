// @vitest-environment node
/**
 * The geometry of the bin catalog, its extra parts and a list of baseplates,
 * one JSON row per mesh, to compare a branch with main. The CI snapshots pin
 * only the triangle count of a bin, so a face that moves can pass them.
 *
 * Run it in two clean worktrees on one machine, main at the merge base and the
 * branch, once per shard (1/4 to 4/4):
 *
 *   GEOM_OUT=$DIR/main-1.json GEOM_SHARD=1/4 \
 *     ./node_modules/.bin/vitest run --config vitest.profile.config.ts geometrySnapshot
 *   ./node_modules/.bin/tsx scripts/compare-kernel-parity.ts --strict \
 *     $DIR/main-*.json --against $DIR/branch-*.json
 *
 * GEOM_FILTER is a regular expression (any case) on the row name, which is
 * `category/name/mode/part`: `^baseplate/`, `/lid$` or `cutout|label|pocket`.
 * Use the same filter and shards on both sides.
 *
 * Not covered: normals, winding, edge lines and where a part rests; export
 * formats; the Manifold draft and the direct mesh; split bins; warm caches; and
 * the export profile of detachable feet. The stack plate, the slide tray and
 * the feet have one mesh, so they have a preview row only.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { mm } from '@/core/types';
import type { ScrewHoleParams } from '@/core/types/baseplate';
import type { MeshData } from '@/features/generation/bridge/types';
import { DEFAULT_LID_HINGE_CONFIG } from '@/features/bin-designer/types/lid';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { screwPadThicknessMm } from '@/shared/generation/screwHolePlan';
import { isWasmTrap } from '@/shared/generation/wasmTrap';
import { BASEPLATE_CONNECTOR_STYLES } from '@/shared/types/bin';
import type { BaseplateEdges, BinParams, ResolvedBaseplateParams } from '@/shared/types/bin';
import { withSyncedWallDraft } from '@/shared/utils/wallDraft';
import { loadTestFonts } from '@/test/loadTestFonts';
import { clearBaseplateCaches } from '../baseplateCaches';
import { generateDetachableFeetMesh } from '../detachableFeetOrchestrator';
import { FeatureTag } from '../featureTags';
import { generateKnifeRest } from '../knifeRestBuilder';
import { generateLid, generateStackPlate } from '../lidOrchestrator';
import { ALL_SCENARIOS } from '../scenarios';
import { knifeBlock } from '../scenarios/knifeBlock';
import { clearAllCaches, getLastExportShellCount, setLastExportShellCount } from '../shapeCache';
import { generateSlantSupport } from '../slantSupportBuilder';
import { generateSlideTray } from '../slideOrchestrator';
import { boundingBox, hasNoNaNOrInfinity, meshTopologyStats, meshVolume } from './meshAssertions';
import { buildParams } from './scenarioTypes';
import { getGenerateBaseplate, getGenerateBin, getKernelName, initBrepjs } from './wasmInit';

const OUT = process.env['GEOM_OUT'];
const FILTER = new RegExp(process.env['GEOM_FILTER'] ?? '', 'i');
const SHARD = process.env['GEOM_SHARD'] ?? '1/1';

interface Row {
  readonly name: string;
  readonly ok: boolean;
  readonly ms: number;
  readonly error?: string;
  readonly volume?: number;
  readonly bbox?: readonly number[];
  readonly triangles?: number;
  readonly vertexHash?: string;
  /** Triangles per feature tag. */
  readonly tags?: Record<string, number>;
  /** Separate closed surfaces in the mesh. */
  readonly shells?: number;
  /** Shells of the solid before an export drops all but the outer one. */
  readonly solidShells?: number | null;
  readonly boundaryEdges?: number;
}

/** `mode/part`, and its mesh, or null when the design has no such part. */
type Part = readonly [name: string, build: () => MeshData | null];

interface GeometryCase {
  readonly name: string;
  readonly parts: readonly Part[];
}

// ─── Rows ────────────────────────────────────────────────────────────────────

function binCase(name: string, params: BinParams): GeometryCase {
  return {
    name,
    parts: [
      ['preview/bin', () => getGenerateBin()(params, undefined, false)],
      ['export/bin', () => getGenerateBin()(params, undefined, true)],
      ['preview/lid', () => generateLid(params, undefined, false)],
      ['export/lid', () => generateLid(params, undefined, true)],
      ['preview/stack-plate', () => generateStackPlate(params)],
      ['preview/slide-tray', () => generateSlideTray(params)],
      ['preview/feet', () => generateDetachableFeetMesh(params)],
      ['preview/knife-rest', () => generateKnifeRest(params, undefined, false)],
      ['export/knife-rest', () => generateKnifeRest(params, undefined, true)],
      ['preview/slant-support', () => generateSlantSupport(params, undefined, false)],
      ['export/slant-support', () => generateSlantSupport(params, undefined, true)],
    ],
  };
}

const lid = (over: Partial<BinParams['lid']>): BinParams['lid'] => ({
  ...DEFAULT_BIN_PARAMS.lid,
  enabled: true,
  ...over,
});

const NO_SIDES = { left: 0, right: 0, front: 0, back: 0 };

/** The parts and body shapes that no catalog scenario has. */
const EXTRA_BINS: ReadonlyArray<readonly [string, BinParams]> = [
  [
    'click lid with a stack plate',
    buildParams({
      width: 3,
      lid: lid({ attachment: 'clickRails', stackableTop: true, separateStackPlate: true }),
    }),
  ],
  ['magnetic lid', buildParams({ width: 2, depth: 2, lid: lid({ attachment: 'magnetic' }) })],
  [
    'magnetic lid on a flat base',
    buildParams({
      width: 2,
      depth: 2,
      base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat' },
      lid: lid({ attachment: 'magnetic' }),
    }),
  ],
  [
    'hinged lid',
    buildParams({
      width: 3,
      depth: 2,
      height: 6,
      lid: lid({ attachment: 'hinge', relieveInterior: true, hinge: DEFAULT_LID_HINGE_CONFIG }),
    }),
  ],
  ['knife rest', buildParams({ ...knifeBlock[1].params, knifeRest: { enabled: true } })],
  [
    'slanted with an end support',
    buildParams({
      width: 1,
      depth: 2,
      height: 6,
      base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false },
      slant: { angleDeg: 45, side: 'back', endSupport: true },
    }),
  ],
  [
    'drafted wall',
    withSyncedWallDraft(
      buildParams({
        width: 2,
        depth: 2,
        overhang: {
          ...NO_SIDES,
          enabled: true,
          taper: {
            ...NO_SIDES,
            enabled: true,
            profile: 'draft',
            bandHeight: 0,
            angleDeg: { ...NO_SIDES, right: 8 },
          },
        },
      })
    ),
  ],
];

const PLATE: ResolvedBaseplateParams = {
  width: 3,
  depth: 2,
  gridUnitMm: 42,
  magnetHoles: false,
  magnetDiameter: 6.5,
  magnetDepth: 2.4,
  paddingLeft: 0,
  paddingRight: 0,
  paddingFront: 0,
  paddingBack: 0,
  fractionalEdgeX: 'end',
  fractionalEdgeY: 'end',
  lightweight: true,
};
const SCREWS: ScrewHoleParams = { enabled: true, diameter: mm(3.4), headStyle: 'countersink' };
const MARGINS = { paddingLeft: 12, paddingRight: 5, paddingFront: 9 };
const ALL_JOINED: BaseplateEdges = { left: 'join', right: 'join', front: 'join', back: 'join' };
const CORNER_PIECE: BaseplateEdges = { ...ALL_JOINED, left: 'exterior', front: 'exterior' };
const L_OUTLINE = {
  vertices: [
    { x: 0, y: 0 },
    { x: 168, y: 0 },
    { x: 168, y: 84 },
    { x: 84, y: 84 },
    { x: 84, y: 168 },
    { x: 0, y: 168 },
  ],
};

const PLATES: ReadonlyArray<readonly [string, Partial<ResolvedBaseplateParams>]> = [
  ['plain', {}],
  ['half cells', { width: 2.5, depth: 1.5, fractionalEdgeX: 'start' }],
  ['low profile', { lowProfileBase: true }],
  ['magnets', { magnetHoles: true }],
  ['magnets on a full floor', { magnetHoles: true, lightweight: false }],
  ['eco', { ecoPlate: true }],
  ['eco with magnets', { ecoPlate: true, magnetHoles: true }],
  [
    'screws in the floor',
    { screwHoles: SCREWS, screwPadThicknessMm: screwPadThicknessMm(SCREWS, 0) },
  ],
  ['screws in the margins', { ...MARGINS, paddingBack: 12, screwHoles: SCREWS }],
  ['margins', MARGINS],
  ['margins with clipped cells', { ...MARGINS, overTile: true }],
  ['L outline', { width: 4, depth: 4, outline: L_OUTLINE }],
  ...BASEPLATE_CONNECTOR_STYLES.flatMap((connectorStyle) => {
    const joined = { connectorNubs: true, connectorStyle };
    return [
      [`${connectorStyle} on four edges`, { ...joined, edges: ALL_JOINED }],
      [`${connectorStyle} on a corner piece`, { ...joined, edges: CORNER_PIECE }],
    ] as const;
  }),
  [
    'margin seam',
    {
      paddingFront: 12,
      connectorStyle: 'dovetail',
      detachMargins: true,
      detachMarginConnector: true,
      edges: { left: 'exterior', right: 'exterior', front: 'marginSeam', back: 'exterior' },
    },
  ],
];

function plateCase(name: string, params: ResolvedBaseplateParams): GeometryCase {
  const build = (forExport: boolean): MeshData =>
    getGenerateBaseplate()(params, () => {}, forExport);
  const clip = (): MeshData | null => {
    const key = build(false).connectorKeyMesh;
    return key ? { ...key, edgeVertices: new Float32Array() } : null;
  };
  return {
    name,
    parts: [
      ['preview/plate', () => build(false)],
      ['export/plate', () => build(true)],
      ...(params.connectorStyle === 'snapClip' ? [['preview/clip', clip] as const] : []),
    ],
  };
}

const CASES: readonly GeometryCase[] = [
  ...ALL_SCENARIOS.map((s) => binCase(`${s.category}/${s.name}`, buildParams(s.params))),
  ...EXTRA_BINS.map(([name, params]) => binCase(`extra bins/${name}`, params)),
  ...PLATES.map(([name, over]) => plateCase(`baseplate/${name}`, { ...PLATE, ...over })),
];

// ─── Columns ─────────────────────────────────────────────────────────────────

const TAG_NAMES = new Map<number, string>(
  Object.entries(FeatureTag).map(([name, tag]) => [tag, name])
);

function tagTriangles(groups: NonNullable<MeshData['faceGroups']>): Record<string, number> {
  const totals = new Map<string, number>();
  for (const { tag, count } of groups) {
    const name = TAG_NAMES.get(tag) ?? String(tag);
    totals.set(name, (totals.get(name) ?? 0) + count / 3);
  }
  return Object.fromEntries([...totals].sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** Each vertex, rounded to 1e-4 mm. */
function roundedPoints({ vertices }: MeshData): string[] {
  const points: string[] = [];
  for (let i = 0; i < vertices.length; i += 3) {
    points.push(
      `${Math.round(vertices[i] * 1e4)},${Math.round(vertices[i + 1] * 1e4)},${Math.round(vertices[i + 2] * 1e4)}`
    );
  }
  return points;
}

/** Groups of triangles that share no point with another group. */
function countShells({ indices }: MeshData, points: readonly string[]): number {
  const firstWithPoint = new Map<string, number>();
  const parent = points.map((point, i) => {
    const first = firstWithPoint.get(point) ?? i;
    firstWithPoint.set(point, first);
    return first;
  });
  const root = (i: number): number => {
    let at = i;
    while (parent[at] !== at) {
      parent[at] = parent[parent[at]];
      at = parent[at];
    }
    return at;
  };
  for (let i = 0; i < indices.length; i += 3) {
    const a = root(indices[i]);
    parent[root(indices[i + 1])] = a;
    parent[root(indices[i + 2])] = a;
  }
  return new Set(Array.from(indices, root)).size;
}

function measure(mesh: MeshData): Partial<Row> {
  if (mesh.triangleCount === 0) throw new Error('the mesh is empty');
  if (!hasNoNaNOrInfinity(mesh.vertices)) throw new Error('the mesh has a NaN or infinite vertex');
  const box = boundingBox(mesh.vertices);
  const points = roundedPoints(mesh);
  return {
    volume: meshVolume(mesh),
    bbox: [box.minX, box.minY, box.minZ, box.maxX, box.maxY, box.maxZ],
    triangles: mesh.triangleCount,
    ...(mesh.faceGroups ? { tags: tagTriangles(mesh.faceGroups) } : {}),
    shells: countShells(mesh, points),
    boundaryEdges: meshTopologyStats(mesh).boundaryEdges,
    vertexHash: createHash('sha256').update(points.sort().join('\n')).digest('hex').slice(0, 16),
  };
}

// ─── Run ─────────────────────────────────────────────────────────────────────

/** The cases of this shard with the parts that the filter keeps. */
function selectCases(): GeometryCase[] {
  const [index, total] = SHARD.split('/').map(Number);
  if (!(Number.isInteger(index) && Number.isInteger(total) && index >= 1 && index <= total)) {
    throw new Error(`GEOM_SHARD="${SHARD}" is not like 1/4`);
  }
  if (new Set(CASES.map((c) => c.name)).size !== CASES.length) {
    throw new Error('two geometry cases have the same name');
  }
  return CASES.map(({ name, parts }) => ({
    name,
    parts: parts.filter(([part]) => FILTER.test(`${name}/${part}`)),
  }))
    .filter(({ parts }) => parts.length > 0)
    .filter((_, i) => i % total === index - 1);
}

describe.skipIf(!OUT)(`geometry snapshot (${getKernelName()}, shard ${SHARD})`, () => {
  const rows: Row[] = [];
  let trapped = false;

  function record(name: string, build: () => MeshData | null): void {
    // Per row, so that neither the order nor the shard can change a result.
    clearAllCaches();
    clearBaseplateCaches();
    setLastExportShellCount(null);
    const start = performance.now();
    let ms: number | undefined;
    const elapsed = (): number => Math.round(performance.now() - start);
    try {
      const mesh = build();
      ms = elapsed();
      if (!mesh) return;
      const solidShells = name.endsWith('/export/bin')
        ? { solidShells: getLastExportShellCount() }
        : {};
      rows.push({ name, ok: true, ms, ...measure(mesh), ...solidShells });
    } catch (e) {
      if (isWasmTrap(e)) {
        trapped = true;
        throw e;
      }
      const error = e instanceof Error ? e.message : String(e);
      rows.push({ name, ok: false, ms: ms ?? elapsed(), error });
    }
  }

  beforeAll(async () => {
    // A run that dies must not leave the file of an older run to compare with.
    if (OUT) rmSync(OUT, { force: true });
    await initBrepjs();
    // Without its font a caption is left out with no error, on both sides.
    await loadTestFonts();
  }, 120_000);

  afterAll(() => {
    // After a trap each later row fails the same way on both sides, which would
    // compare as equal, so such a run gives no file.
    if (!OUT || trapped) return;
    mkdirSync(dirname(OUT), { recursive: true });
    writeFileSync(OUT, JSON.stringify({ kernel: getKernelName(), shard: SHARD, rows }, null, 1));
    console.log(`wrote ${rows.length} rows to ${OUT}`);
  });

  for (const { name, parts } of selectCases()) {
    it(name, (ctx) => {
      ctx.skip(trapped, 'an earlier row trapped the kernel');
      for (const [part, build] of parts) record(`${name}/${part}`, build);
    });
  }
});
