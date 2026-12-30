// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { isErr, unwrapOr } from '@/core/result';
import { mm } from '@/core/types';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import type { StoredBaseplateParams } from '@/core/types';
import type { MarginPiece, ResolvedBaseplateParams } from '@/shared/types/bin';
import { buildSTLBufferFromIndexed } from '@/shared/generation/export';
import { generateBaseplateDirect } from '@/shared/generation/directMesh';
import type { ProjectFileResult } from '@/shared/generation/buildProjectFile';
import { plateOrigin } from '@/shared/generation/platePacking';
import { buildBaseplateExportPieces } from '@/features/baseplate/utils/buildBaseplateExportPieces';
import type { BaseplateExportBridge } from '@/features/baseplate/utils/buildBaseplateExportPieces';
import { buildPlateProject } from '@/features/baseplate/utils/plateProject';
import type { PlateProjectPart } from '@/features/baseplate/utils/plateProject';

const PRINT_SETTINGS = {
  nozzleSizeMm: 0.4,
  layerHeightMm: 0.28,
  infillPercent: 15,
  maxPrintHeightMm: 250,
};

function slab(widthMm: number, depthMm: number): ArrayBuffer {
  const [w, d] = [widthMm / 2, depthMm / 2];
  const corners = new Float32Array([-w, -d, 0, w, -d, 0, w, d, 0, -w, d, 0]);
  return buildSTLBufferFromIndexed(
    corners,
    new Float32Array(12),
    new Uint32Array([0, 1, 2, 0, 2, 3])
  );
}

interface PlacedPart {
  readonly name: string;
  readonly plate: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

/** Each part of a project as a slicer reads it: where its transform puts it on the plate that owns it. */
function readProject(data: ArrayBuffer, bedMm: number): PlacedPart[] {
  const files = unzipSync(new Uint8Array(data));
  const model = strFromU8(files['3D/3dmodel.model']);
  const plates = [
    ...strFromU8(files['Metadata/model_settings.config']).matchAll(/<plate>.*?<\/plate>/gs),
  ].map(([xml]) => [...xml.matchAll(/object_id" value="(\d+)"/g)].map(([, id]) => id));
  const items = new Map(
    [...model.matchAll(/<item objectid="(\d+)" transform="([^"]+)"/g)].map(([, id, transform]) => [
      id,
      transform.split(' ').map(Number),
    ])
  );
  return [...model.matchAll(/<object id="(\d+)"[^>]*name="([^"]*)">.*?<\/object>/gs)].map(
    ([xml, id, name]) => {
      const plate = plates.findIndex((ids) => ids.includes(id));
      const origin = plateOrigin(plate, plates.length, bedMm, bedMm);
      const m = items.get(id) ?? [];
      const points = [...xml.matchAll(/<vertex x="([^"]+)" y="([^"]+)"/g)].map(([, x, y]) => ({
        x: Number(x) * m[0] + Number(y) * m[3] + m[9] - origin.x,
        y: Number(x) * m[1] + Number(y) * m[4] + m[10] - origin.y,
      }));
      return {
        name,
        plate,
        minX: Math.min(...points.map(({ x }) => x)),
        maxX: Math.max(...points.map(({ x }) => x)),
        minY: Math.min(...points.map(({ y }) => y)),
        maxY: Math.max(...points.map(({ y }) => y)),
      };
    }
  );
}

function expectOnBed(parts: readonly PlacedPart[], bedMm: number): void {
  for (const part of parts) {
    expect(part.plate).toBeGreaterThanOrEqual(0);
    expect(part.minX).toBeGreaterThanOrEqual(-1e-3);
    expect(part.minY).toBeGreaterThanOrEqual(-1e-3);
    expect(part.maxX).toBeLessThanOrEqual(bedMm + 1e-3);
    expect(part.maxY).toBeLessThanOrEqual(bedMm + 1e-3);
  }
  for (const [i, a] of parts.entries()) {
    for (const b of parts.slice(i + 1)) {
      if (a.plate !== b.plate) continue;
      const apart = a.maxX <= b.minX || b.maxX <= a.minX || a.maxY <= b.minY || b.maxY <= a.minY;
      expect(apart, `${a.name} and ${b.name} overlap`).toBe(true);
    }
  }
}

const request = (parts: readonly PlateProjectPart[], bedMm: number) =>
  buildPlateProject({
    name: 'plate',
    parts,
    bedWidthMm: bedMm,
    bedDepthMm: bedMm,
    printSettings: PRINT_SETTINGS,
  });

async function build(
  parts: readonly PlateProjectPart[],
  bedMm: number
): Promise<ProjectFileResult> {
  const project = unwrapOr(await request(parts, bedMm), null);
  if (project === null) throw new Error('No project');
  return project;
}

/** The pieces have the real footprint, tongues and all. The key and the strips are plain slabs. */
function bridge(): BaseplateExportBridge {
  const reply = (data: ArrayBuffer) => Promise.resolve({ data, fileName: '', format: 'stl' });
  return {
    exportBaseplate: vi.fn((params: ResolvedBaseplateParams) => {
      const { vertices, normals, indices } = generateBaseplateDirect(params, () => {});
      return reply(buildSTLBufferFromIndexed(vertices, normals, indices));
    }),
    exportConnectorKey: vi.fn(() => reply(slab(9, 5))),
    exportMargin: vi.fn((_params: ResolvedBaseplateParams, strip: MarginPiece) =>
      reply(
        strip.side === 'front' || strip.side === 'back'
          ? slab(strip.lengthMm, strip.bandThicknessMm)
          : slab(strip.bandThicknessMm, strip.lengthMm)
      )
    ),
  } as unknown as BaseplateExportBridge;
}

const splitPlate = (baseplateParams: Partial<StoredBaseplateParams>, bedMm: number) =>
  buildBaseplateExportPieces(bridge(), null, {
    baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, ...baseplateParams },
    drawerWidth: 10,
    drawerDepth: 7,
    gridUnitMm: 42,
    fractionalEdgeX: 'end',
    fractionalEdgeY: 'end',
    printBedWidthMm: bedMm,
    printBedDepthMm: bedMm,
    format: 'stl',
    fileNameConfig: { style: 'descriptive', customName: '', format: '3mf' },
    printSettings: PRINT_SETTINGS,
  });

const asParts = (pieces: Awaited<ReturnType<typeof splitPlate>>['pieces']): PlateProjectPart[] =>
  pieces.map(({ label, data, copies }) => ({ name: label, stl: data, copies }));

describe('buildPlateProject', () => {
  it('has each piece once under its name on the page, and each key as often as it prints', async () => {
    const { pieces } = await splitPlate(
      {
        connectorNubs: true,
        connectorStyle: 'dovetailKey',
        paddingLeft: mm(10),
        detachMargins: true,
      },
      180
    );
    const keys = pieces.find(({ label }) => label === 'key')?.copies ?? 0;
    expect(keys).toBeGreaterThan(1);

    const project = await build(asParts(pieces), 180);
    const parts = readProject(project.data, 180);
    const names = parts.map(({ name }) => name);
    expect(names.filter((name) => /^[A-Z]\d$/.test(name)).sort()).toEqual([
      ...['A1', 'A2', 'B1', 'B2', 'C1', 'C2'],
    ]);
    expect(names.filter((name) => name === 'key')).toHaveLength(keys);
    expect(names.filter((name) => name.startsWith('margin-left-'))).toHaveLength(2);
    expect(project.partCount).toBe(6 + keys + 2);
    expect(project.oversizeNames).toEqual([]);
    expectOnBed(parts, 180);
  });

  it('keeps connector tongues on the bed', async () => {
    const { pieces } = await splitPlate({ connectorNubs: true, connectorStyle: 'dovetail' }, 180);
    const project = await build(asParts(pieces), 180);
    expect(project.oversizeNames).toEqual([]);
    expectOnBed(readProject(project.data, 180), 180);
  });

  it('puts a piece as large as the bed allows in the middle, and small parts away from the edge', async () => {
    const project = await build([{ name: 'A1', stl: slab(252, 252), copies: 1 }], 256);
    expect(project.oversizeNames).toEqual([]);
    expect(readProject(project.data, 256)[0]).toMatchObject({
      minX: 2,
      maxX: 254,
      minY: 2,
      maxY: 254,
    });

    const small = await build([{ name: 'key', stl: slab(10, 10), copies: 1 }], 256);
    expect(readProject(small.data, 256)[0]).toMatchObject({ minX: 5, minY: 5 });
  });

  it('carries the print settings that a file for one piece has', async () => {
    const project = await build([{ name: 'A1', stl: slab(100, 100), copies: 1 }], 256);
    const model = strFromU8(unzipSync(new Uint8Array(project.data))['3D/3dmodel.model']);
    expect(model).toContain('name="PrintSettings.LayerHeight" preserve="true">0.28<');
  });

  it.each([
    ['cannot be read', new ArrayBuffer(4)],
    ['has no triangles', new ArrayBuffer(84)],
  ])('fails when a part %s, instead of leaving it out', async (_case, stl) => {
    const parts = [
      { name: 'A1', stl: slab(100, 100), copies: 1 },
      { name: 'A2', stl, copies: 1 },
    ];
    expect(isErr(await request(parts, 256))).toBe(true);
  });

  it('fails when there is no part', async () => {
    expect(isErr(await request([], 256))).toBe(true);
  });
});
