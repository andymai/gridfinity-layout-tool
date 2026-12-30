import { describe, it, expect, vi } from 'vitest';
import { mm } from '@gridfinity/branded-types';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import type { GenerationBridge } from '@/shared/generation/bridge';
import { gridUnits } from '@gridfinity/branded-types';
import { buildBaseplateExportPieces, BaseplateBedOverageError } from './buildBaseplateExportPieces';
import { baseplateDownload } from './layoutBaseplateExport';
import type { BuildBaseplateExportInput } from './buildBaseplateExportPieces';

function buf(byte: number, length = 8): ArrayBuffer {
  const b = new ArrayBuffer(length);
  new Uint8Array(b).fill(byte);
  return b;
}

/** One-triangle binary STL — enough for the stack path's parse + re-encode. */
function stlBuf(): ArrayBuffer {
  const b = new ArrayBuffer(84 + 50);
  const dv = new DataView(b);
  dv.setUint32(80, 1, true);
  const floats = [0, 0, 1, 0, 0, 0, 10, 0, 0, 0, 10, 0];
  floats.forEach((v, i) => dv.setFloat32(84 + i * 4, v, true));
  return b;
}

/** Minimal bridge stub — only the methods the tested branches touch. */
function makeBridge(): {
  bridge: GenerationBridge;
  exportBaseplate: ReturnType<typeof vi.fn>;
  exportMargin: ReturnType<typeof vi.fn>;
} {
  const exportBaseplate = vi.fn((_, format: string) =>
    Promise.resolve({
      data: format === 'stl' ? stlBuf() : buf(0xa1, 12),
      fileName: `plate.${format}`,
      format,
    })
  );
  const exportMargin = vi.fn((_params, _margin, format: string) =>
    Promise.resolve({ data: stlBuf(), fileName: `margin.${format}`, format })
  );
  const bridge = { exportBaseplate, exportMargin } as unknown as GenerationBridge;
  return { bridge, exportBaseplate, exportMargin };
}

const PRINT_SETTINGS = {
  nozzleSizeMm: 0.4,
  layerHeightMm: 0.2,
  infillPercent: 15,
  maxPrintHeightMm: 250,
};

function input(overrides: Partial<BuildBaseplateExportInput> = {}): BuildBaseplateExportInput {
  return {
    baseplateParams: DEFAULT_BASEPLATE_PARAMS,
    drawerWidth: 4,
    drawerDepth: 4,
    gridUnitMm: 42,
    fractionalEdgeX: 'end',
    fractionalEdgeY: 'end',
    // Bed far larger than the 4×4u (168mm) plate → single piece, no split.
    printBedWidthMm: 1000,
    printBedDepthMm: 1000,
    format: 'stl',
    fileNameConfig: { style: 'descriptive', customName: '', format: 'stl' },
    printSettings: PRINT_SETTINGS,
    ...overrides,
  };
}

describe('buildBaseplateExportPieces', () => {
  it('exports every distinct padded connector tile in one printable tower', async () => {
    const { bridge } = makeBridge();
    const result = await buildBaseplateExportPieces(
      bridge,
      null,
      input({
        drawerWidth: 8,
        drawerDepth: 8,
        printBedWidthMm: 180,
        printBedDepthMm: 180,
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          paddingLeft: mm(10),
          paddingRight: mm(10),
          paddingFront: mm(10),
          paddingBack: mm(10),
          connectorNubs: true,
          stackPrint: { enabled: true, gapMm: mm(0.2), mixedSizes: true },
        },
      })
    );
    expect(result.splitStats).toEqual({ uniqueCount: 4, totalPieces: 4, stackEnabled: true });
    expect(result.pieces).toHaveLength(1);
    expect(new DataView(result.pieces[0].data).getUint32(80, true)).toBe(4);
    for (const label of ['A1', 'A2', 'B1', 'B2']) {
      expect(result.guideText).toContain(label);
    }
  });

  it('exports mixed Eco towers with a matching bottom-to-top print guide', async () => {
    const { bridge } = makeBridge();
    const result = await buildBaseplateExportPieces(
      bridge,
      null,
      input({
        drawerWidth: 14,
        drawerDepth: 14,
        printBedWidthMm: 180,
        printBedDepthMm: 180,
        printSettings: { ...PRINT_SETTINGS, maxPrintHeightMm: 250 },
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          ecoPlate: true,
          stackPrint: { enabled: true, gapMm: mm(0.2), mixedSizes: true },
        },
      })
    );
    expect(result.splitStats?.totalPieces).toBe(16);
    expect(result.pieces).toHaveLength(1);
    expect(new Set(result.pieces.map((piece) => piece.label)).size).toBe(result.pieces.length);
    let plateCount = 0;
    for (const piece of result.pieces) {
      expect(result.guideText).toContain(`${result.baseNameNoExt}_${piece.label}.stl`);
      const triangles = new DataView(piece.data).getUint32(80, true);
      plateCount += triangles;
    }
    expect(plateCount).toBe(16);
    expect(result.guideText).toContain('Print towers (bottom to top)');
  });
  it('returns a single un-split plate as one labelless piece with no guide', async () => {
    const { bridge, exportBaseplate } = makeBridge();
    const result = await buildBaseplateExportPieces(bridge, null, input());

    expect(result.pieces).toHaveLength(1);
    expect(result.pieces[0].label).toBe('');
    expect(result.guideText).toBe('');
    expect(result.extension).toBe('.stl');
    expect(result.baseNameNoExt.length).toBeGreaterThan(0);
    expect(result.splitStats).toBeUndefined();
    expect(exportBaseplate).toHaveBeenCalledWith(expect.anything(), 'stl');
  });

  it('uses the STEP format and extension for a single STEP plate', async () => {
    const { bridge, exportBaseplate } = makeBridge();
    const result = await buildBaseplateExportPieces(
      bridge,
      null,
      input({
        format: 'step',
        fileNameConfig: { style: 'descriptive', customName: '', format: 'step' },
      })
    );

    expect(result.extension).toBe('.step');
    expect(result.pieces).toHaveLength(1);
    expect(exportBaseplate).toHaveBeenCalledWith(expect.anything(), 'step');
  });

  it('splits a large plate into one labelled piece per slot with a print guide', async () => {
    const { bridge } = makeBridge();
    // 8×8u (336mm) plate on a 256mm bed forces a 2×2 split.
    const result = await buildBaseplateExportPieces(
      bridge,
      null,
      input({ drawerWidth: 8, drawerDepth: 8, printBedWidthMm: 256, printBedDepthMm: 256 })
    );

    expect(result.splitStats).toBeDefined();
    expect(result.pieces.length).toBe(result.splitStats?.totalPieces);
    expect(result.pieces.length).toBeGreaterThan(1);
    expect(result.pieces.every((p) => p.label.length > 0)).toBe(true);
    expect(result.guideText).toContain('Gridfinity Baseplate Print Guide');
  });

  it('splits a large STEP plate into labelled pieces, same as STL/3MF (#3088)', async () => {
    const { bridge, exportBaseplate } = makeBridge();
    // 8×8u (336mm) plate on a 256mm bed forces a 2×2 split.
    const result = await buildBaseplateExportPieces(
      bridge,
      null,
      input({
        format: 'step',
        fileNameConfig: { style: 'descriptive', customName: '', format: 'step' },
        drawerWidth: 8,
        drawerDepth: 8,
        printBedWidthMm: 256,
        printBedDepthMm: 256,
      })
    );

    expect(result.extension).toBe('.step');
    expect(result.splitStats).toBeDefined();
    expect(result.pieces.length).toBe(result.splitStats?.totalPieces);
    expect(result.pieces.length).toBeGreaterThan(1);
    expect(result.pieces.every((p) => p.label.length > 0)).toBe(true);
    // Each unique tile is exported as a native STEP solid — never rerouted to STL.
    expect(exportBaseplate).toHaveBeenCalledWith(expect.anything(), 'step');
    expect(exportBaseplate).not.toHaveBeenCalledWith(expect.anything(), 'stl');
  });

  it('ships rail pieces and a combined guide alongside a stacked tower (#2641)', async () => {
    const { bridge, exportMargin } = makeBridge();
    const result = await buildBaseplateExportPieces(
      bridge,
      null,
      input({
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          paddingLeft: mm(10),
          paddingRight: mm(10),
          detachMargins: true,
          stackPrint: { enabled: true, gapMm: mm(0.2), copies: 3 },
        },
      })
    );

    expect(exportMargin).toHaveBeenCalled();
    const labels = result.pieces.map((p) => p.label);
    expect(labels).toContain('body');
    const railLabels = labels.filter((l) => l.startsWith('margin-'));
    // One file per rail; the guide (not file duplication) carries the ×copies
    // instruction, so each rail id must appear exactly once.
    expect(railLabels.length).toBeGreaterThan(0);
    expect(new Set(railLabels).size).toBe(railLabels.length);
    expect(result.guideText).toContain('Stack printing');
    expect(result.guideText).toContain('Detached margins');
    expect(result.guideText).toContain('Print each rail file 3 times');
  });

  it.each(['stl', '3mf', 'step'] as const)(
    'exports only the margin strips as %s, without building the plate',
    async (format) => {
      const { bridge, exportBaseplate } = makeBridge();
      const result = await buildBaseplateExportPieces(
        bridge,
        null,
        input({
          format,
          marginsOnly: true,
          printBedWidthMm: 100,
          printBedDepthMm: 100,
          baseplateParams: {
            ...DEFAULT_BASEPLATE_PARAMS,
            paddingLeft: mm(10),
            paddingRight: mm(10),
            detachMargins: true,
          },
        })
      );

      expect(exportBaseplate).not.toHaveBeenCalled();
      expect(result.pieces.length).toBeGreaterThan(1);
      expect(result.pieces.every((p) => p.label.startsWith('margin-'))).toBe(true);
      expect(result.guideText).toContain('Detached margins');
      expect(baseplateDownload(result, format).fileName).toBe(
        `${result.baseNameNoExt}_margins.zip`
      );
    }
  );

  it('counts only the keys that join strips to the plate in a strips-only export', async () => {
    const { exportBaseplate, exportMargin } = makeBridge();
    const exportConnectorKey = vi.fn(() =>
      Promise.resolve({ data: stlBuf(), fileName: 'key.stl', format: 'stl' })
    );
    const keyed = {
      exportBaseplate,
      exportMargin,
      exportConnectorKey,
    } as unknown as GenerationBridge;
    const base = input({
      printBedWidthMm: 100,
      printBedDepthMm: 100,
      baseplateParams: {
        ...DEFAULT_BASEPLATE_PARAMS,
        connectorNubs: true,
        connectorStyle: 'dovetailKey',
        paddingLeft: mm(10),
        paddingRight: mm(10),
        detachMargins: true,
      },
    });

    const loose = await buildBaseplateExportPieces(keyed, null, { ...base, marginsOnly: true });
    expect(loose.pieces.map((p) => p.label)).not.toContain('key');

    const joined = await buildBaseplateExportPieces(keyed, null, {
      ...base,
      marginsOnly: true,
      baseplateParams: { ...base.baseplateParams, detachMarginConnector: true },
    });
    expect(joined.pieces.map((p) => p.label)).toContain('key');
  });

  it('gives each piece the number of copies to print', async () => {
    const { exportBaseplate, exportMargin } = makeBridge();
    const exportConnectorKey = vi.fn(() =>
      Promise.resolve({ data: stlBuf(), fileName: 'key.stl', format: 'stl' })
    );
    const keyed = {
      exportBaseplate,
      exportMargin,
      exportConnectorKey,
    } as unknown as GenerationBridge;
    const split = await buildBaseplateExportPieces(
      keyed,
      null,
      input({
        drawerWidth: 8,
        drawerDepth: 8,
        printBedWidthMm: 180,
        printBedDepthMm: 180,
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          connectorNubs: true,
          connectorStyle: 'dovetailKey',
        },
      })
    );
    const key = split.pieces.find((p) => p.label === 'key');
    expect(key?.copies).toBeGreaterThan(1);
    expect(split.guideText).toContain(`Print ${key?.copies} copies`);
    expect(split.pieces.filter((p) => p.label !== 'key').every((p) => p.copies === 1)).toBe(true);

    const { bridge } = makeBridge();
    const stacked = await buildBaseplateExportPieces(
      bridge,
      null,
      input({
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          paddingLeft: mm(10),
          detachMargins: true,
          stackPrint: { enabled: true, gapMm: mm(0.2), copies: 3 },
        },
      })
    );
    const rails = stacked.pieces.filter((p) => p.label.startsWith('margin-'));
    expect(rails.length).toBeGreaterThan(0);
    expect(rails.every((p) => p.copies === 3)).toBe(true);
    expect(stacked.pieces.find((p) => p.label === 'body')?.copies).toBe(1);
  });

  it.each([
    ['snapClip', 'clip'],
    ['dovetailKey', 'key'],
  ] as const)(
    'names the connector part of the style %s "%s", in the guide too',
    async (connectorStyle, label) => {
      const { exportBaseplate, exportMargin } = makeBridge();
      const exportConnectorKey = vi.fn(() =>
        Promise.resolve({ data: stlBuf(), fileName: '', format: 'stl' })
      );
      const split = await buildBaseplateExportPieces(
        { exportBaseplate, exportMargin, exportConnectorKey } as unknown as GenerationBridge,
        null,
        input({
          printBedWidthMm: 180,
          printBedDepthMm: 180,
          drawerWidth: 8,
          drawerDepth: 8,
          baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, connectorNubs: true, connectorStyle },
        })
      );
      const labels = split.pieces.map((p) => p.label);
      expect(labels.filter((l) => l === 'clip' || l === 'key')).toEqual([label]);
      expect(split.guideText).toContain(`${split.baseNameNoExt}_${label}.stl)`);
    }
  );

  it('prints the connector keys once per stacked plate', async () => {
    const { exportBaseplate, exportMargin } = makeBridge();
    const exportConnectorKey = vi.fn(() =>
      Promise.resolve({ data: stlBuf(), fileName: 'key.stl', format: 'stl' })
    );
    const keyed = {
      exportBaseplate,
      exportMargin,
      exportConnectorKey,
    } as unknown as GenerationBridge;
    const keyedParams = {
      ...DEFAULT_BASEPLATE_PARAMS,
      connectorNubs: true,
      connectorStyle: 'dovetailKey' as const,
    };
    const splitInput = input({
      drawerWidth: 8,
      drawerDepth: 8,
      printBedWidthMm: 180,
      printBedDepthMm: 180,
      baseplateParams: keyedParams,
    });
    const flat = await buildBaseplateExportPieces(keyed, null, splitInput);
    const perPlate = flat.pieces.find((p) => p.label === 'key')?.copies ?? 0;
    expect(perPlate).toBeGreaterThan(0);

    const stackedSplit = await buildBaseplateExportPieces(keyed, null, {
      ...splitInput,
      baseplateParams: {
        ...keyedParams,
        stackPrint: { enabled: true, gapMm: mm(0.2), copies: 3 },
      },
    });
    const splitKey = stackedSplit.pieces.find((p) => p.label === 'key');
    expect(splitKey?.copies).toBe(perPlate * 3);
    expect(stackedSplit.guideText).toContain(`Print ${perPlate * 3} copies`);

    const railedParams = {
      ...keyedParams,
      paddingLeft: mm(10),
      paddingRight: mm(10),
      detachMargins: true,
      detachMarginConnector: true,
    };
    const flatBody = await buildBaseplateExportPieces(
      keyed,
      null,
      input({ baseplateParams: railedParams })
    );
    const bodyPerPlate = flatBody.pieces.find((p) => p.label === 'key')?.copies ?? 0;
    expect(bodyPerPlate).toBeGreaterThan(0);

    const stackedBody = await buildBaseplateExportPieces(
      keyed,
      null,
      input({
        baseplateParams: {
          ...railedParams,
          stackPrint: { enabled: true, gapMm: mm(0.2), copies: 3 },
        },
      })
    );
    expect(stackedBody.pieces.find((p) => p.label === 'key')?.copies).toBe(bodyPerPlate * 3);
    expect(stackedBody.guideText).toContain(`Print ${bodyPerPlate * 3} copies`);
  });

  it('keeps the print count of the strips for a stack of plates', async () => {
    const { bridge } = makeBridge();
    const result = await buildBaseplateExportPieces(
      bridge,
      null,
      input({
        marginsOnly: true,
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          paddingLeft: mm(10),
          detachMargins: true,
          stackPrint: { enabled: true, gapMm: mm(0.2), copies: 3 },
        },
      })
    );
    expect(result.guideText).toContain('Print each rail file 3 times');
  });

  it('refuses a strips-only export of a plate that detaches nothing', async () => {
    const { bridge } = makeBridge();
    await expect(
      buildBaseplateExportPieces(bridge, null, input({ marginsOnly: true }))
    ).rejects.toThrow('no detached margins');
  });

  it('keeps the stacked single-file export labelless when nothing detaches', async () => {
    const { bridge, exportMargin } = makeBridge();
    const result = await buildBaseplateExportPieces(
      bridge,
      null,
      input({
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          stackPrint: { enabled: true, gapMm: mm(0.2), copies: 3 },
        },
      })
    );

    expect(exportMargin).not.toHaveBeenCalled();
    expect(result.pieces).toHaveLength(1);
    expect(result.pieces[0].label).toBe('');
    expect(result.guideText).toBe('');
  });

  it('stacks a shaped split plate: identical tiles tower, the notched tile prints singly (#3113)', async () => {
    const { bridge } = makeBridge();
    const U = 42;
    // 8×8 plate with the top-right 2×2 corner notched out, on a 4u bed → a 2×2
    // grid of 4u tiles. Three tiles stay full squares (one dedup group, stacked
    // into a tower); the notched tile is unique (its own single-plate tower).
    // Before the outline was dropped under stacking, collapsing this into
    // one rectangular tower (uniqueCount 1) — the confusing "nothing to stack".
    const notched = {
      vertices: [
        { x: 0, y: 0 },
        { x: 8 * U, y: 0 },
        { x: 8 * U, y: 6 * U },
        { x: 6 * U, y: 6 * U },
        { x: 6 * U, y: 8 * U },
        { x: 0, y: 8 * U },
      ],
    };
    const result = await buildBaseplateExportPieces(
      bridge,
      null,
      input({
        drawerWidth: 8,
        drawerDepth: 8,
        drawerOutline: notched,
        printBedWidthMm: 4 * U,
        printBedDepthMm: 4 * U,
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          stackPrint: { enabled: true, gapMm: mm(0.2), copies: 1 },
        },
      })
    );

    // The shape kept all four tiles, deduped to two unique tiles (3 full + 1 notched).
    expect(result.splitStats).toEqual({ uniqueCount: 2, totalPieces: 4, stackEnabled: true });
    // One tower per unique tile: the three full tiles collapse into a single tower.
    expect(result.pieces).toHaveLength(2);
  });

  it('reports progress during a split export', async () => {
    const { bridge } = makeBridge();
    const onProgress = vi.fn();
    await buildBaseplateExportPieces(
      bridge,
      null,
      input({
        drawerWidth: 8,
        drawerDepth: 8,
        printBedWidthMm: 256,
        printBedDepthMm: 256,
        onProgress,
      })
    );
    expect(onProgress).toHaveBeenCalled();
    const lastCall = onProgress.mock.calls.at(-1)?.[0];
    expect(lastCall).toMatchObject({ total: expect.any(Number) });
  });
});

// `useBaseplateExport.canExport` only greys out the baseplate page's own
// button. The whole-layout ZIP calls this builder directly, so the bed-fit gate
// has to live here or that path ships pieces the slicer will refuse.
describe('buildBaseplateExportPieces — outer slots', () => {
  const build = (
    params: Partial<BuildBaseplateExportInput['baseplateParams']> = {},
    overrides: Partial<BuildBaseplateExportInput> = {}
  ) => {
    const exportConnectorKey = vi.fn((_params, format: string) =>
      Promise.resolve({ data: stlBuf(), fileName: `key.${format}`, format })
    );
    const { exportBaseplate, exportMargin } = makeBridge();
    const bridge = {
      exportBaseplate,
      exportMargin,
      exportConnectorKey,
    } as unknown as GenerationBridge;
    return buildBaseplateExportPieces(
      bridge,
      null,
      input({
        drawerWidth: 5,
        drawerDepth: 4,
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          connectorNubs: true,
          connectorStyle: 'dovetailKey',
          connectorSlotsAllEdges: true,
          ...params,
        },
        ...overrides,
      })
    );
  };
  const parts = ({ pieces }: Awaited<ReturnType<typeof build>>): [string, number][] =>
    pieces.map(({ label, copies }) => [label, copies]);

  it.each(['stl', '3mf', 'step'] as const)(
    'gives a %s plate in one piece its keys and a guide in a ZIP',
    async (format) => {
      const result = await build({}, { format });
      expect(parts(result)).toEqual([
        ['body', 1],
        ['key', 7],
      ]);
      expect(result.guideText).toContain('Print 7 copies');
      expect(result.guideText).toContain('Edges with slots: left, right, front, back.');
      expect(baseplateDownload(result, format).fileName).toBe(`${result.baseNameNoExt}.zip`);
    }
  );

  it('names the clip, and only the edges without a margin', async () => {
    const result = await build({ connectorStyle: 'snapClip', paddingLeft: mm(10) });
    expect(parts(result)).toEqual([
      ['body', 1],
      ['clip', 6],
    ]);
    expect(result.guideText).toContain('Each clip joins this plate to another plate.');
    expect(result.guideText).toContain("this plate's share");
    expect(result.guideText).toContain('Edges with slots: right, front, back.');
    expect(result.guideText).toContain('each pair of facing slots where two plates meet');
    expect(result.guideText).not.toContain('seam junction');
    expect(result.guideText).not.toContain('Detached margins');
  });

  it('gives a stack the keys of each of its plates', async () => {
    const result = await build({ stackPrint: { enabled: true, gapMm: mm(0.2), copies: 3 } });
    expect(parts(result)).toEqual([
      ['body', 1],
      ['key', 21],
    ]);
    expect(result.guideText).toContain('Stack printing');
    expect(result.guideText).toContain('Print 21 copies');
    expect(result.guideText).toContain("7 is one plate's share");

    const single = await build({ stackPrint: { enabled: true, gapMm: mm(0.2), copies: 1 } });
    expect(parts(single)).toEqual([
      ['body', 1],
      ['key', 7],
    ]);
    expect(single.guideText).toContain('Print 7 copies');
    expect(single.guideText).not.toContain('Stack printing');
  });

  it('adds the outer keys to the keys of detached margins', async () => {
    const margins = {
      paddingLeft: mm(10),
      detachMargins: true,
      detachMarginConnector: true,
    } as const;
    const whole = await build(margins);
    expect(parts(whole)).toEqual([
      ['body', 1],
      ['key', 9],
      ['margin-left-1', 1],
    ]);
    expect(whole.guideText).toContain('6 of them join this plate to another plate.');
    expect(whole.guideText).toContain('each seam junction and each pair of facing slots');

    const declined = await build(margins, {
      printBedWidthMm: 130,
      printBedDepthMm: 130,
      splitEnabled: false,
    });
    expect(parts(declined)).toEqual([
      ['body', 1],
      ['key', 8],
      ['margin-left-1', 1],
      ['margin-left-2', 1],
    ]);

    const strips = await build(margins, { marginsOnly: true });
    expect(parts(strips)).toEqual([
      ['key', 3],
      ['margin-left-1', 1],
    ]);
    expect(strips.guideText).not.toContain('another plate');
  });

  it('leaves out an edge that a loose margin strip covers', async () => {
    const result = await build({ paddingLeft: mm(10), detachMargins: true });
    expect(parts(result)).toEqual([
      ['body', 1],
      ['key', 6],
      ['margin-left-1', 1],
    ]);
    expect(result.guideText).toContain('Edges with slots: right, front, back.');
  });

  it('counts a plate that exports whole by its outer slots, not by its seams', async () => {
    const bed = { printBedWidthMm: 130, printBedDepthMm: 130 };
    const whole = await build({}, { ...bed, splitEnabled: false });
    expect(whole.splitStats).toBeUndefined();
    expect(parts(whole)).toEqual([
      ['body', 1],
      ['key', 7],
    ]);

    const seamKeys = parts(await build({ connectorSlotsAllEdges: false }, bed)).at(-1);
    expect(seamKeys?.[0]).toBe('key');
    const split = await build({}, bed);
    expect(split.splitStats?.totalPieces).toBe(4);
    expect(parts(split).at(-1)).toEqual(seamKeys);
    expect(split.guideText).not.toContain('another plate');
  });
});

describe('buildBaseplateExportPieces — bed-fit gate', () => {
  it('refuses a custom split whose piece exceeds the bed, naming the pieces', async () => {
    const { bridge } = makeBridge();
    await expect(
      buildBaseplateExportPieces(
        bridge,
        null,
        input({
          baseplateParams: {
            ...DEFAULT_BASEPLATE_PARAMS,
            splitOverride: { cols: [4].map(gridUnits), rows: [4].map(gridUnits) },
          },
          // 4 units = 168mm against a 100mm bed.
          printBedWidthMm: 100,
          printBedDepthMm: 100,
        })
      )
    ).rejects.toThrow(BaseplateBedOverageError);
  });

  it('carries the offending labels so a caller can report them', async () => {
    const { bridge } = makeBridge();
    const error = await buildBaseplateExportPieces(
      bridge,
      null,
      input({
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          splitOverride: { cols: [4].map(gridUnits), rows: [4].map(gridUnits) },
        },
        printBedWidthMm: 100,
        printBedDepthMm: 100,
      })
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BaseplateBedOverageError);
    expect((error as BaseplateBedOverageError).pieceLabels).toEqual(['A1']);
  });

  it('exports normally when the custom split fits', async () => {
    const { bridge } = makeBridge();
    const result = await buildBaseplateExportPieces(
      bridge,
      null,
      input({
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          splitOverride: { cols: [2, 2].map(gridUnits), rows: [4].map(gridUnits) },
        },
      })
    );
    expect(result.pieces.map((p) => p.label)).toEqual(['A1', 'B1']);
  });

  // The automatic planner guarantees fit, so the gate must be invisible to
  // every plate that predates this feature.
  it('leaves an automatic plan untouched', async () => {
    const { bridge } = makeBridge();
    const result = await buildBaseplateExportPieces(bridge, null, input());
    expect(result.pieces.length).toBeGreaterThan(0);
  });
});
