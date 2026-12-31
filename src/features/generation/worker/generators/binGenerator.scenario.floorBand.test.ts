// @vitest-environment node
/**
 * A band that follows the floor puts its plane exactly on the faces of the
 * floor, where a float32 mesh lands on either side of it. These read generated
 * meshes: the height against the floor that the kernel built, the color of that
 * floor, and the edges of the colored file.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import {
  computeActiveZones,
  getZoneColor,
  makeUniformLipCells,
} from '@/features/bin-designer/types/featureColors';
import { buildMultiColorGroups } from '@/features/bin-designer/utils/multiColorGroups';
import type { MeshData } from '@/features/generation/bridge/types';
import { DEFAULT_TRAY_BOTTOM } from '@/shared/types/bin';
import type { BinParams } from '@/shared/types/bin';
import { withStoreSyncs } from '@/shared/utils/derivedParams';
import { floorTopMm } from '@/shared/utils/floorBand';
import { columnCrossings, meshTopologyStats } from './__kernel-tests__/meshAssertions';
import { initMeshEngine } from './__kernel-tests__/meshEngine';
import { getGenerateBin, initBrepjs } from './__kernel-tests__/wasmInit';

const BODY = '#8a9a3a';
const BAND = '#222222';

beforeAll(async () => {
  await initBrepjs();
  await initMeshEngine();
}, 60_000);

const { base, compartments } = DEFAULT_BIN_PARAMS;

const banded = (over: Partial<BinParams>): BinParams =>
  withStoreSyncs({
    ...DEFAULT_BIN_PARAMS,
    width: 1,
    depth: 1,
    height: 4,
    ...over,
    featureColors: {
      ...DEFAULT_BIN_PARAMS.featureColors,
      enabled: true,
      body: BODY,
      base: BODY,
      lip: { corners: 1, bands: 1, cells: makeUniformLipCells(BODY) },
      bottomAccent: { enabled: true, heightMm: 2, color: BAND, heightMode: 'floor' },
    },
  });

const CASES: readonly (readonly [string, Partial<BinParams>])[] = [
  ['a standard base', {}],
  ['a low-profile base', { base: { ...base, lowProfile: true } }],
  ['a flat base', { base: { ...base, style: 'flat' } }],
  ['a lid base', { base: { ...base, style: 'lid' } }],
  [
    'a Nesting base',
    { base: { ...base, style: 'lid', trayBottom: { ...DEFAULT_TRAY_BOTTOM, floorAtBed: true } } },
  ],
  ['printed feet', { base: { ...base, feet: 'detachable' } }],
  ['a thin wall', { wallThickness: 0.8 }],
  ['a 1.6 mm wall', { wallThickness: 1.6 }],
  ['a thick wall', { wallThickness: 6 }],
  ['slots', { style: 'slotted' }],
  ['one raised floor', { compartments: { ...compartments, floorRaises: [6] } }],
];

interface Painted {
  readonly mesh: MeshData;
  readonly hexes: readonly string[];
}

function paint(params: BinParams, forExport: boolean): Painted {
  const mesh = getGenerateBin()(params, undefined, forExport);
  const result = buildMultiColorGroups(
    mesh.faceGroups ?? [],
    mesh.vertices,
    mesh.indices,
    params.featureColors,
    computeActiveZones(params)
  );
  if (!result?.meshOverride) throw new Error('a live band always re-tessellates');
  const { vertices, normals } = result.meshOverride;
  const indices = Uint32Array.from({ length: vertices.length / 3 }, (_, i) => i);
  return {
    mesh: { ...mesh, vertices, normals, indices },
    hexes: result.triZones.map((zone) => getZoneColor(params.featureColors, zone)),
  };
}

/** The surface under open sky at points spread over the middle of the bin. */
function floorHeights(mesh: MeshData): readonly number[] {
  return Array.from({ length: 81 }, (_, i) => {
    const hits = columnCrossings(mesh, -8.3 + (i % 9) * 2.07, -8.1 + Math.floor(i / 9) * 2.03);
    return hits[hits.length - 1];
  });
}

const zsOf = ({ vertices }: MeshData, tri: number): readonly number[] =>
  [2, 5, 8].map((k) => vertices[tri * 9 + k]);

describe('a bottom band that follows the floor', () => {
  it.each(CASES)('ends at the floor and colors it: %s', (_, over) => {
    const params = banded(over);
    const top = params.featureColors.bottomAccent?.heightMm ?? 0;
    expect(top).toBe(floorTopMm(params));

    const { mesh, hexes } = paint(params, true);
    expect(Math.max(...floorHeights(mesh))).toBeCloseTo(top, 3);
    const onFloor = hexes.filter((_hex, i) => zsOf(mesh, i).every((z) => Math.abs(z - top) < 1e-3));
    expect(onFloor.length).toBeGreaterThan(0);
    expect(new Set(onFloor)).toEqual(new Set([BAND]));
    const above = hexes.filter((_hex, i) => Math.max(...zsOf(mesh, i)) > top + 1e-3);
    expect(new Set(above)).toEqual(new Set([BODY]));
    expect(meshTopologyStats(mesh)).toMatchObject({ boundaryEdges: 0, nonManifoldEdges: 0 });
  });

  it.each(['diamond', 'ribs'] as const)('covers the whole %s texture', (pattern) => {
    const params = banded({ floorTexture: { pattern } });
    const top = params.featureColors.bottomAccent?.heightMm ?? 0;
    // The preview: an export adds the relief to the file it writes, not here.
    const { mesh } = paint(params, false);
    const highest = Math.max(...floorHeights(mesh));
    expect(highest).toBeLessThanOrEqual(top + 1e-3);
    expect(highest).toBeGreaterThan(top - 0.4);
  });

  it('keeps no height where no level floor closes the bin', () => {
    for (const over of [
      { style: 'solid', base: { ...base, solid: true } },
      { base: { ...base, lightweight: true } },
      { slant: { angleDeg: 15, side: 'front' } },
    ] satisfies Partial<BinParams>[]) {
      expect(floorTopMm(banded(over))).toBeNull();
    }
  });
});
