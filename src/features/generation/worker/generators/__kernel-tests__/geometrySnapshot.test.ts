// @vitest-environment node
/**
 * The geometry of the bin catalog, its extra parts and a list of baseplates,
 * one JSON row per mesh, to compare a branch with main. The CI snapshots pin
 * only the triangle count of a bin, so a face that moves can pass them.
 *
 * Run it in two clean worktrees on one machine, main at the merge base and the
 * branch, once per shard (1/4 to 4/4). Start with an empty $DIR, and compare only
 * when every run exits 0:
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
 * A row where only `tags` differ can be noise: brepjs knows a face by its memory
 * address, so what the kernel built before can change the tag of a few faces.
 * Build such a row alone on both sides, and judge that result.
 *
 * Covered: the parts that `binCase` and `plateCase` list. The stack plate, the
 * slide tray, the feet and the label plates have a preview row only, and the
 * divider pieces, which have no preview mesh, an export row only.
 *
 * Not covered:
 * - pockets cut by an imported mesh, and captions on them;
 * - what a builder does when a boolean fails, such as to leave a caption out;
 * - icons on label plates, and patterns and windows in divider pieces;
 * - normals, winding, edge lines and where a part rests;
 * - export files, and the export profile of detachable feet;
 * - the Manifold draft, the direct mesh and warm caches;
 * - bins and parts that are split for the print bed;
 * - detached margin rails, loose dovetail keys, assemblies, tool racks, fit
 *   samples and the fit test.
 *
 * The list has the known gaps only. A line that no design reaches gives 0
 * differences however it changes, so look for each line that you changed in the
 * uncovered lines of a run with these flags:
 *
 *   --coverage.enabled --coverage.reporter=text \
 *     --coverage.include=src/features/generation/worker/generators/lidFill.ts
 *
 * A line can run and still change no row, like a turn that is 0 in each design.
 * So break each decision that you move, in a scratch copy, and see a row fail.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { getKernel, mesh } from 'brepjs';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { mm } from '@/core/types';
import type { MountMagnetParams, ScrewHoleParams } from '@/core/types/baseplate';
import type { MeshData } from '@/features/generation/bridge/types';
import { screwPadThicknessMm } from '@/shared/generation/screwHolePlan';
import { BASEPLATE_CONNECTOR_STYLES, TEXT_FONT_FAMILIES } from '@/shared/types/bin';
import type { BaseplateEdges, BinParams, ResolvedBaseplateParams } from '@/shared/types/bin';
import { dividerInterior } from '@/shared/utils/slotMath';
import { loadTestFonts } from '@/test/loadTestFonts';
import { clearBaseplateCaches } from '../baseplateCaches';
import { generateDetachableFeetMesh } from '../detachableFeetOrchestrator';
import { buildUniqueDividerPieces } from '../dividerBuilder';
import { generateKnifeRest } from '../knifeRestBuilder';
import { generateLabelPlates, planPlateSeats } from '../labelPlateGenerator';
import { generateLid, generateStackPlate } from '../lidOrchestrator';
import { deriveDimensions } from '../pipeline/context';
import { ALL_SCENARIOS } from '../scenarios';
import { clearAllCaches, getLastExportShellCount, setLastExportShellCount } from '../shapeCache';
import { generateSlantSupport } from '../slantSupportBuilder';
import { generateSlideTray } from '../slideOrchestrator';
import { toIndexedMeshData } from '../utils';
import { EXPORT_ANGULAR_TOLERANCE_RAD, EXPORT_TOLERANCE } from '../utils/tolerances';
import { EXTRA_BINS } from './geometryExtraBins';
import { createRowRecorder, watchTraps } from './geometryRows';
import type { BuiltPart, GeometryRow, RowRecorder } from './geometryRows';
import { buildParams } from './scenarioTypes';
import { getGenerateBaseplate, getGenerateBin, getKernelName, initBrepjs } from './wasmInit';

const OUT = process.env['GEOM_OUT'];
const FILTER = process.env['GEOM_FILTER'] ?? '';
const SHARD = process.env['GEOM_SHARD'] ?? '1/1';

/** `mode/part`, how to build it, and columns that only this part has. */
type Part = readonly [name: string, build: () => BuiltPart, extra?: () => Partial<GeometryRow>];

interface GeometryCase {
  readonly name: string;
  readonly parts: readonly Part[];
}

// ─── Rows ────────────────────────────────────────────────────────────────────

const withoutEdges = (part: Omit<MeshData, 'edgeVertices'>): MeshData => ({
  ...part,
  edgeVertices: new Float32Array(),
});

function labelPlates(params: BinParams): BuiltPart {
  const planned = planPlateSeats(params, deriveDimensions(params, false)).length;
  if (planned === 0) return null;
  // It leaves out a plate that fails to build, and those above its limit.
  const plates = generateLabelPlates(params)?.plates ?? [];
  if (plates.length < planned) {
    throw new Error(`${planned - plates.length} label plate(s) are not built`);
  }
  return plates.map(withoutEdges);
}

function dividerPieces(params: BinParams): BuiltPart {
  const { innerW, innerD } = dividerInterior(params);
  const { wallHeight } = deriveDimensions(params, true);
  const { stackingLip } = params.base;
  const pieces = buildUniqueDividerPieces(params, innerW, innerD, wallHeight, stackingLip);
  return pieces.map(({ shape }) => {
    try {
      return toIndexedMeshData(
        mesh(shape, { tolerance: EXPORT_TOLERANCE, angularTolerance: EXPORT_ANGULAR_TOLERANCE_RAD })
      );
    } finally {
      shape.delete();
    }
  });
}

function binCase(name: string, params: BinParams): GeometryCase {
  return {
    name,
    parts: [
      ['preview/bin', () => getGenerateBin()(params, undefined, false)],
      [
        'export/bin',
        () => getGenerateBin()(params, undefined, true),
        () => ({ solidShells: getLastExportShellCount() }),
      ],
      ['preview/lid', () => generateLid(params, undefined, false)],
      ['export/lid', () => generateLid(params, undefined, true)],
      ['preview/stack-plate', () => generateStackPlate(params)],
      ['preview/slide-tray', () => generateSlideTray(params)],
      ['preview/feet', () => generateDetachableFeetMesh(params)],
      ['preview/knife-rest', () => generateKnifeRest(params, undefined, false)],
      ['export/knife-rest', () => generateKnifeRest(params, undefined, true)],
      ['preview/slant-support', () => generateSlantSupport(params, undefined, false)],
      ['export/slant-support', () => generateSlantSupport(params, undefined, true)],
      ['preview/label-plate', () => labelPlates(params)],
      ['export/divider', () => dividerPieces(params)],
    ],
  };
}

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
const MOUNT_MAGNETS: MountMagnetParams = { enabled: true, diameter: mm(6.5), depth: mm(2.5) };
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
  [
    'magnets in clipped cells',
    { magnetHoles: true, overTile: true, paddingLeft: 25, paddingBack: 25 },
  ],
  ['magnets on a full floor', { magnetHoles: true, lightweight: false }],
  ['mount magnets', { mountMagnets: MOUNT_MAGNETS }],
  ['stacked with a fit tag', { stackSeamTrimMm: 0.2, fitCheckTag: { text: 'A1', side: 'back' } }],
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
    return key ? withoutEdges(key) : null;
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

// ─── Run ─────────────────────────────────────────────────────────────────────

function selectCases(): GeometryCase[] {
  const [index, total] = SHARD.split('/').map(Number);
  if (!(Number.isInteger(index) && Number.isInteger(total) && index >= 1 && index <= total)) {
    throw new Error(`GEOM_SHARD="${SHARD}" is not like 1/4`);
  }
  if (new Set(CASES.map((c) => c.name)).size !== CASES.length) {
    throw new Error('two geometry cases have the same name');
  }
  const filter = new RegExp(FILTER, 'i');
  return CASES.map(({ name, parts }) => ({
    name,
    parts: parts.filter(([part]) => filter.test(`${name}/${part}`)),
  }))
    .filter(({ parts }) => parts.length > 0)
    .filter((_, i) => i % total === index - 1);
}

describe.skipIf(!OUT)(`geometry snapshot (${getKernelName()}, shard ${SHARD})`, () => {
  let recorder: RowRecorder | undefined;
  let commit = '';

  beforeAll(async () => {
    const describeHead = ['describe', '--always', '--dirty', '--exclude=*', '--abbrev=12'];
    commit = execFileSync('git', describeHead, { encoding: 'utf8' }).trim();
    await initBrepjs();
    // Without its font a caption is left out with no error, on both sides.
    await loadTestFonts(TEXT_FONT_FAMILIES);
    recorder = createRowRecorder(() => {
      clearAllCaches();
      clearBaseplateCaches();
      setLastExportShellCount(null);
    }, watchTraps(getKernel()));
  }, 120_000);

  afterAll(() => {
    const rows = recorder?.rows();
    if (!OUT || !rows) return;
    mkdirSync(dirname(OUT), { recursive: true });
    writeFileSync(
      OUT,
      JSON.stringify(
        { kernel: getKernelName(), shard: SHARD, filter: FILTER, commit, rows },
        null,
        1
      )
    );
    console.log(`wrote ${rows.length} rows to ${OUT}`);
  });

  for (const { name, parts } of selectCases()) {
    it(name, (ctx) => {
      ctx.skip(!recorder?.rows(), 'an earlier row stopped the run');
      for (const [part, ...build] of parts) recorder?.record(`${name}/${part}`, ...build);
    });
  }
});
