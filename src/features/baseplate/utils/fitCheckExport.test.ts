import { describe, it, expect, vi } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { gridUnits, mm } from '@gridfinity/branded-types';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { expectErr, expectOk } from '@/test/testUtils';
import { buildFitCheckExport, fitCheckExtension } from '@/features/baseplate/utils/fitCheckExport';
import type { FitCheckExportBridge } from '@/features/baseplate/utils/fitCheckExport';
import type { PlateLayout } from '@/features/baseplate/utils/layoutGenerationInput';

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

describe('fitCheckExtension', () => {
  it('names the file the export actually delivers', () => {
    expect(fitCheckExtension('3mf')).toBe('.3mf');
    expect(fitCheckExtension('stl')).toBe('.zip');
    expect(fitCheckExtension('step')).toBe('.zip');
  });
});
