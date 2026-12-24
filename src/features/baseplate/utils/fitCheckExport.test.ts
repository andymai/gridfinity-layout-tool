import { describe, it, expect, vi } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { gridUnits, mm } from '@gridfinity/branded-types';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { expectErr, expectOk } from '@/test/testUtils';
import { buildFitCheckExport, fitCheckExtension } from '@/features/baseplate/utils/fitCheckExport';
import type { FitCheckExportBridge } from '@/features/baseplate/utils/fitCheckExport';
import type { PlateLayout } from '@/features/baseplate/utils/layoutGenerationInput';
import { plateOrigin } from '@/shared/generation/platePacking';

function stlBuf(): ArrayBuffer {
  const b = new ArrayBuffer(84 + 50);
  const dv = new DataView(b);
  dv.setUint32(80, 1, true);
  const floats = [0, 0, 1, 0, 0, 0, 10, 0, 0, 0, 10, 0];
  floats.forEach((v, i) => dv.setFloat32(84 + i * 4, v, true));
  return b;
}

function makeBridge() {
  const exportBaseplate = vi.fn((_params: ResolvedBaseplateParams, format: string) =>
    Promise.resolve({ data: stlBuf(), fileName: `plate.${format}`, format })
  );
  const bridge = { exportBaseplate } as unknown as FitCheckExportBridge;
  return { bridge, exportBaseplate };
}

const PRINT_SETTINGS = {
  nozzleSizeMm: 0.4,
  layerHeightMm: 0.2,
  infillPercent: 15,
  maxPrintHeightMm: 250,
};

function layout(overrides: Partial<PlateLayout> = {}): PlateLayout {
  return {
    drawer: { width: gridUnits(6), depth: gridUnits(4) },
    gridUnitMm: mm(42),
    printBedSize: mm(400),
    baseplateParams: {
      ...DEFAULT_BASEPLATE_PARAMS,
      paddingLeft: mm(4),
      paddingRight: mm(4),
      magnetHoles: true,
    },
    ...overrides,
  };
}

async function unzipBlob(blob: Blob): Promise<Record<string, Uint8Array>> {
  return unzipSync(new Uint8Array(await blob.arrayBuffer()));
}

describe('buildFitCheckExport', () => {
  it('fit check export produces a valid file with two parts', async () => {
    const { bridge, exportBaseplate } = makeBridge();
    const result = expectOk(
      await buildFitCheckExport(bridge, {
        layout: layout(),
        format: '3mf',
        baseName: 'fit-check',
        printSettings: PRINT_SETTINGS,
      })
    );

    expect(result.fileName).toBe('fit-check.3mf');
    expect(result.pieceCount).toBe(2);
    expect(exportBaseplate).toHaveBeenCalledTimes(2);

    const files = await unzipBlob(result.blob);
    expect(Object.keys(files)).toContain('3D/3dmodel.model');
    const model = strFromU8(files['3D/3dmodel.model']);
    expect(model.match(/<object /g)).toHaveLength(2);
    expect(model).toContain('name="fit-check_width_W"');
    expect(model).toContain('name="fit-check_length_L"');

    const [widthCall, lengthCall] = exportBaseplate.mock.calls;
    expect(widthCall[0].width).toBe(6);
    expect(widthCall[0].depth).toBe(1);
    expect(widthCall[0].magnetHoles).toBe(true);
    expect(lengthCall[0].width).toBe(1);
    expect(lengthCall[0].depth).toBe(4);
  });

  it('ships STL as a ZIP with one file per part', async () => {
    const { bridge } = makeBridge();
    const result = expectOk(
      await buildFitCheckExport(bridge, {
        layout: layout(),
        format: 'stl',
        baseName: 'fit-check',
        printSettings: PRINT_SETTINGS,
      })
    );

    expect(result.fileName).toBe('fit-check.zip');
    const files = await unzipBlob(result.blob);
    expect(Object.keys(files).sort()).toEqual(['fit-check_length_L.stl', 'fit-check_width_W.stl']);
  });

  it('asks the worker for STEP and ships it as a ZIP', async () => {
    const { bridge, exportBaseplate } = makeBridge();
    const result = expectOk(
      await buildFitCheckExport(bridge, {
        layout: layout(),
        format: 'step',
        baseName: 'fit-check',
        printSettings: PRINT_SETTINGS,
      })
    );
    expect(exportBaseplate.mock.calls.every((c) => c[1] === 'step')).toBe(true);
    const files = await unzipBlob(result.blob);
    expect(Object.keys(files).sort()).toEqual([
      'fit-check_length_L.step',
      'fit-check_width_W.step',
    ]);
  });

  it('splits both strips on the split lines of a plate larger than the bed', async () => {
    const { bridge, exportBaseplate } = makeBridge();
    const result = expectOk(
      await buildFitCheckExport(bridge, {
        layout: layout({
          drawer: { width: gridUnits(10), depth: gridUnits(8) },
          printBedSize: mm(180),
        }),
        format: 'stl',
        baseName: 'fit-check',
        printSettings: PRINT_SETTINGS,
      })
    );

    expect(result.split).toBe(true);
    const names = Object.keys(await unzipBlob(result.blob));
    expect(names).toEqual(
      expect.arrayContaining([
        'fit-check_width_W1.stl',
        'fit-check_width_W2.stl',
        'fit-check_length_L1.stl',
        'fit-check_length_L2.stl',
      ])
    );
    const tags = exportBaseplate.mock.calls.map(([params]) => params.fitCheckTag?.text);
    expect(names.map((n) => n.replace(/^.*_(.*)\.stl$/, '$1')).sort()).toEqual([...tags].sort());
    expect(result.pieceCount).toBe(names.length);
  });

  it('keeps each strip whole when splitting is off', async () => {
    const { bridge } = makeBridge();
    const result = expectOk(
      await buildFitCheckExport(bridge, {
        layout: layout({
          drawer: { width: gridUnits(10), depth: gridUnits(8) },
          printBedSize: mm(180),
        }),
        format: 'stl',
        baseName: 'fit-check',
        printSettings: PRINT_SETTINGS,
        splitEnabled: false,
      })
    );
    expect(result.split).toBe(false);
    expect(result.pieceCount).toBe(2);
  });

  it('returns a bed overage error for a user-drawn piece larger than the bed', async () => {
    const { bridge, exportBaseplate } = makeBridge();
    const error = expectErr(
      await buildFitCheckExport(bridge, {
        layout: layout({
          drawer: { width: gridUnits(12), depth: gridUnits(4) },
          printBedSize: mm(256),
          baseplateParams: {
            ...DEFAULT_BASEPLATE_PARAMS,
            splitOverride: { cols: [gridUnits(8), gridUnits(4)], rows: [gridUnits(4)] },
          },
        }),
        format: 'stl',
        baseName: 'fit-check',
        printSettings: PRINT_SETTINGS,
      })
    );
    expect(error.kind).toBe('bedOverage');
    if (error.kind !== 'bedOverage') return;
    expect(error.overages.map((o) => o.label)).toEqual(['A1']);
    expect(exportBaseplate).not.toHaveBeenCalled();
  });

  it('returns a generation error when the worker fails', async () => {
    const { bridge, exportBaseplate } = makeBridge();
    const failure = new Error('kernel crashed');
    exportBaseplate.mockRejectedValueOnce(failure);
    const error = expectErr(
      await buildFitCheckExport(bridge, {
        layout: layout(),
        format: 'stl',
        baseName: 'fit-check',
        printSettings: PRINT_SETTINGS,
      })
    );
    expect(error).toEqual({ kind: 'generationFailed', cause: failure });
  });
});

const BOX_HEIGHT_MM = 5;
const BOX_ORIGIN_MM = { x: -30, y: 12 };

function boxStl(widthMm: number, depthMm: number): ArrayBuffer {
  const { x: x0, y: y0 } = BOX_ORIGIN_MM;
  const [x1, y1, z1] = [x0 + widthMm, y0 + depthMm, BOX_HEIGHT_MM];
  const c = [
    [x0, y0, 0],
    [x1, y0, 0],
    [x1, y1, 0],
    [x0, y1, 0],
    [x0, y0, z1],
    [x1, y0, z1],
    [x1, y1, z1],
    [x0, y1, z1],
  ];
  const faces = [
    [0, 2, 1],
    [0, 3, 2],
    [4, 5, 6],
    [4, 6, 7],
    [0, 1, 5],
    [0, 5, 4],
    [1, 2, 6],
    [1, 6, 5],
    [2, 3, 7],
    [2, 7, 6],
    [3, 0, 4],
    [3, 4, 7],
  ];
  const b = new ArrayBuffer(84 + faces.length * 50);
  const dv = new DataView(b);
  dv.setUint32(80, faces.length, true);
  faces.forEach((face, f) => {
    const base = 84 + f * 50 + 12;
    face.forEach((vi, k) => {
      c[vi].forEach((v, a) => dv.setFloat32(base + k * 12 + a * 4, v, true));
    });
  });
  return b;
}

function footprintMm(params: ResolvedBaseplateParams): { w: number; d: number } {
  const pitchY = params.gridUnitMmY ?? params.gridUnitMm;
  return {
    w: params.width * params.gridUnitMm + params.paddingLeft + params.paddingRight,
    d: params.depth * pitchY + params.paddingFront + params.paddingBack,
  };
}

function makeBoxBridge() {
  const exportBaseplate = vi.fn((params: ResolvedBaseplateParams, format: string) => {
    const { w, d } = footprintMm(params);
    return Promise.resolve({ data: boxStl(w, d), fileName: `plate.${format}`, format });
  });
  const bridge = { exportBaseplate } as unknown as FitCheckExportBridge;
  return { bridge, exportBaseplate };
}

interface PlacedPiece {
  readonly name: string;
  readonly plate: number;
  readonly matrix: readonly number[];
  readonly localVertices: readonly (readonly [number, number, number])[];
  readonly triangleCount: number;
  readonly min: { x: number; y: number; z: number };
  readonly max: { x: number; y: number; z: number };
  readonly lengthMm: number;
}

function readPlacedPieces(files: Record<string, Uint8Array>): PlacedPiece[] {
  const model = strFromU8(files['3D/3dmodel.model']);
  const settings = strFromU8(files['Metadata/model_settings.config']);
  const plateOf = new Map<string, number>();
  for (const plate of settings.matchAll(/<plate>([\s\S]*?)<\/plate>/g)) {
    const id = Number(/key="plater_id" value="(\d+)"/.exec(plate[1])?.[1]) - 1;
    for (const obj of plate[1].matchAll(/key="object_id" value="(\d+)"/g)) {
      plateOf.set(obj[1], id);
    }
  }
  const matrices = new Map<string, number[]>();
  for (const item of model.matchAll(/<item objectid="(\d+)" transform="([^"]+)"/g)) {
    matrices.set(item[1], item[2].split(' ').map(Number));
  }
  return [
    ...model.matchAll(/<object id="(\d+)" type="model" name="([^"]+)">([\s\S]*?)<\/object>/g),
  ].map(([, id, name, body]) => {
    const matrix = matrices.get(id) ?? [];
    const localVertices = [...body.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"/g)].map(
      (v): [number, number, number] => [Number(v[1]), Number(v[2]), Number(v[3])]
    );
    const world = localVertices.map(([x, y, z]) => ({
      x: x * matrix[0] + y * matrix[3] + z * matrix[6] + matrix[9],
      y: x * matrix[1] + y * matrix[4] + z * matrix[7] + matrix[10],
      z: x * matrix[2] + y * matrix[5] + z * matrix[8] + matrix[11],
    }));
    const min = {
      x: Math.min(...world.map((p) => p.x)),
      y: Math.min(...world.map((p) => p.y)),
      z: Math.min(...world.map((p) => p.z)),
    };
    const max = {
      x: Math.max(...world.map((p) => p.x)),
      y: Math.max(...world.map((p) => p.y)),
      z: Math.max(...world.map((p) => p.z)),
    };
    return {
      name,
      plate: plateOf.get(id) ?? -1,
      matrix,
      localVertices,
      triangleCount: body.match(/<triangle /g)?.length ?? 0,
      min,
      max,
      lengthMm: Math.max(max.x - min.x, max.y - min.y),
    };
  });
}

describe('fit check plate arrangement', () => {
  const EPS = 1e-3;

  async function exportPieces(drawer: { width: number; depth: number }, bedMm: number) {
    const { bridge, exportBaseplate } = makeBoxBridge();
    const result = expectOk(
      await buildFitCheckExport(bridge, {
        layout: layout({
          drawer: { width: gridUnits(drawer.width), depth: gridUnits(drawer.depth) },
          printBedSize: mm(bedMm),
        }),
        format: '3mf',
        baseName: 'fit-check',
        printSettings: PRINT_SETTINGS,
      })
    );
    return { pieces: readPlacedPieces(await unzipBlob(result.blob)), exportBaseplate };
  }

  function expectArrangedOnBed(pieces: readonly PlacedPiece[], bedMm: number): void {
    const plateCount = Math.max(...pieces.map((p) => p.plate)) + 1;
    for (const piece of pieces) {
      expect(piece.plate).toBeGreaterThanOrEqual(0);
      const origin = plateOrigin(piece.plate, plateCount, bedMm, bedMm);
      expect(piece.min.x - origin.x).toBeGreaterThanOrEqual(-EPS);
      expect(piece.min.y - origin.y).toBeGreaterThanOrEqual(-EPS);
      expect(piece.max.x - origin.x).toBeLessThanOrEqual(bedMm + EPS);
      expect(piece.max.y - origin.y).toBeLessThanOrEqual(bedMm + EPS);
    }
    for (let i = 0; i < pieces.length; i++) {
      for (let j = i + 1; j < pieces.length; j++) {
        const [a, b] = [pieces[i], pieces[j]];
        const apart =
          a.plate !== b.plate ||
          a.max.x <= b.min.x + EPS ||
          b.max.x <= a.min.x + EPS ||
          a.max.y <= b.min.y + EPS ||
          b.max.y <= a.min.y + EPS;
        expect(apart, `${a.name} overlaps ${b.name}`).toBe(true);
      }
    }
    const byBedOrder = [...pieces].sort(
      (a, b) => a.plate - b.plate || a.min.y - b.min.y || a.min.x - b.min.x
    );
    const lengths = byBedOrder.map((p) => Math.round(p.lengthMm));
    expect(lengths).toEqual([...lengths].sort((a, b) => b - a));
  }

  it('arranges split baseplate pieces by length inside the print bed', async () => {
    const { pieces } = await exportPieces({ width: 14, depth: 10 }, 256);

    const lengths = pieces.map((p) => Math.round(p.lengthMm));
    expect(new Set(lengths).size).toBeGreaterThan(1);
    expect(lengths.length).toBeGreaterThan(new Set(lengths).size);
    expect(lengths).toEqual([...lengths].sort((a, b) => b - a));
    expectArrangedOnBed(pieces, 256);

    const smaller = await exportPieces({ width: 14, depth: 10 }, 180);
    expect(Math.max(...smaller.pieces.map((p) => p.plate))).toBeGreaterThan(0);
    expectArrangedOnBed(smaller.pieces, 180);
  });

  it('keeps piece geometry unchanged when arranging', async () => {
    const { pieces, exportBaseplate } = await exportPieces({ width: 14, depth: 10 }, 180);
    expect(pieces).toHaveLength(exportBaseplate.mock.calls.length);

    const byName = new Map(pieces.map((p) => [p.name, p]));
    for (const [params] of exportBaseplate.mock.calls) {
      const tag = params.fitCheckTag?.text ?? '';
      const piece = [...byName.values()].find((p) => p.name.endsWith(`_${tag}`));
      if (piece === undefined) throw new Error(`No exported piece for ${tag}`);
      const { w, d } = footprintMm(params);

      expect(piece.triangleCount).toBe(12);
      const xs = piece.localVertices.map((v) => v[0]);
      const ys = piece.localVertices.map((v) => v[1]);
      const zs = piece.localVertices.map((v) => v[2]);
      expect(Math.min(...xs)).toBeCloseTo(BOX_ORIGIN_MM.x, 4);
      expect(Math.max(...xs)).toBeCloseTo(BOX_ORIGIN_MM.x + w, 4);
      expect(Math.min(...ys)).toBeCloseTo(BOX_ORIGIN_MM.y, 4);
      expect(Math.max(...ys)).toBeCloseTo(BOX_ORIGIN_MM.y + d, 4);
      expect(Math.min(...zs)).toBeCloseTo(0, 4);
      expect(Math.max(...zs)).toBeCloseTo(BOX_HEIGHT_MM, 4);

      const linear = piece.matrix.slice(0, 9);
      const upright = [1, 0, 0, 0, 1, 0, 0, 0, 1];
      const quarterTurn = [0, 1, 0, -1, 0, 0, 0, 0, 1];
      expect([upright, quarterTurn]).toContainEqual(linear);
      expect(piece.min.z).toBeCloseTo(0, 4);
      expect(piece.max.z).toBeCloseTo(BOX_HEIGHT_MM, 4);
    }
  });
});

describe('fitCheckExtension', () => {
  it('names the file the export actually delivers', () => {
    expect(fitCheckExtension('3mf')).toBe('.3mf');
    expect(fitCheckExtension('stl')).toBe('.zip');
    expect(fitCheckExtension('step')).toBe('.zip');
  });
});
