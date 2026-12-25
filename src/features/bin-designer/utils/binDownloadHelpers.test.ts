import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildBinDownloadPayload,
  buildSinglePiece3MF,
  buildMultiObject3MF,
  buildReportIssueUrl,
  formatPieceDisplayName,
} from './binDownloadHelpers';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams } from '@/features/bin-designer/types';
import type { CombinedExportResult } from '@/shared/generation/bridge';
import type { ThreeMFPrintSettings } from '@/shared/generation/export';
import { ok } from '@/core/result';

const export3MFSpy = vi.fn((..._args: unknown[]) => new Blob([], { type: 'model/3mf' }));
const export3MFMultiObjectSpy = vi.fn((..._args: unknown[]) => new Blob([], { type: 'model/3mf' }));

vi.mock('@/shared/generation/export', () => ({
  export3MF: (...args: unknown[]) => export3MFSpy(...args),
  export3MFMultiObject: (...args: unknown[]) => export3MFMultiObjectSpy(...args),
}));

vi.mock('@/features/bin-designer/utils/stlParser', () => ({
  parseSTLBinary: () =>
    ok({
      vertices: new Float32Array(9), // 1 triangle = 3 vertices × 3 components
      normals: new Float32Array(9),
    }),
}));

vi.mock('@/features/bin-designer/utils/materialMapping', () => ({
  // New return shape: `{ config, vertices?, normals? }`. No split geometry here.
  buildTriangleMaterialIndices: () => ({
    config: { materials: [{ color: '#ffffff' }], triangleMaterialIndices: [0] },
  }),
}));

const PRINT_SETTINGS: ThreeMFPrintSettings = {
  layerHeight: 0.2,
  infillPercent: 20,
  material: 'PLA',
  supportRequired: false,
  estimatedMinutes: 30,
  estimatedGrams: 15,
};

const FAKE_FACE_GROUPS: CombinedExportResult['faceGroups'] = [{ tag: 0, start: 0, count: 1 }];

function paramsWithMultiColor(enabled: boolean): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    featureColors: {
      ...DEFAULT_BIN_PARAMS.featureColors,
      enabled,
      // Diverged zone colors so divergence isn't what gates the export.
      body: '#3b82f6',
      labelTab: '#22c55e',
    },
  };
}

describe('binDownloadHelpers — multi-color export gate', () => {
  beforeEach(() => {
    export3MFSpy.mockClear();
    export3MFMultiObjectSpy.mockClear();
  });

  describe('buildSinglePiece3MF', () => {
    it('omits colorConfig when featureColors.enabled is false', () => {
      buildSinglePiece3MF(
        new ArrayBuffer(0),
        FAKE_FACE_GROUPS,
        paramsWithMultiColor(false),
        'bin',
        PRINT_SETTINGS,
        true // applyMultiColor — caller asks for it, but the per-design gate overrides
      );
      const opts = export3MFSpy.mock.calls[0][2] as { colorConfig?: unknown };
      expect(opts.colorConfig).toBeUndefined();
    });

    it('includes colorConfig when featureColors.enabled is true', () => {
      buildSinglePiece3MF(
        new ArrayBuffer(0),
        FAKE_FACE_GROUPS,
        paramsWithMultiColor(true),
        'bin',
        PRINT_SETTINGS,
        true
      );
      const opts = export3MFSpy.mock.calls[0][2] as { colorConfig?: unknown };
      expect(opts.colorConfig).toBeDefined();
    });

    it('omits colorConfig when applyMultiColor is false (e.g. ancillary piece)', () => {
      // applyMultiColor=false simulates calling for a divider or lid where
      // multi-color material indices should always be skipped.
      buildSinglePiece3MF(
        new ArrayBuffer(0),
        FAKE_FACE_GROUPS,
        paramsWithMultiColor(true),
        'divider',
        PRINT_SETTINGS,
        false
      );
      const opts = export3MFSpy.mock.calls[0][2] as { colorConfig?: unknown };
      expect(opts.colorConfig).toBeUndefined();
    });
  });

  describe('buildMultiObject3MF', () => {
    const pieces: CombinedExportResult['pieces'] = [
      { label: 'bin', data: new ArrayBuffer(0) },
      { label: 'lid', data: new ArrayBuffer(0) },
    ];

    it('omits colorConfig on the bin piece when featureColors.enabled is false', () => {
      buildMultiObject3MF(
        pieces,
        FAKE_FACE_GROUPS,
        paramsWithMultiColor(false),
        'assembly',
        PRINT_SETTINGS
      );
      const objects = export3MFMultiObjectSpy.mock.calls[0][0] as Array<{
        colorConfig?: unknown;
      }>;
      expect(objects[0].colorConfig).toBeUndefined();
      expect(objects[1].colorConfig).toBeUndefined();
    });

    it('includes colorConfig on bin (per-triangle) and lid (uniform) when featureColors.enabled is true', () => {
      buildMultiObject3MF(
        pieces,
        FAKE_FACE_GROUPS,
        paramsWithMultiColor(true),
        'assembly',
        PRINT_SETTINGS
      );
      const objects = export3MFMultiObjectSpy.mock.calls[0][0] as Array<{
        colorConfig?: unknown;
      }>;
      expect(objects[0].colorConfig).toBeDefined();
      // Lid carries a uniform colorConfig referencing featureColors.lid so a
      // multi-color print actually swaps filaments between body and lid.
      expect(objects[1].colorConfig).toBeDefined();
    });

    // discussion: a distinct lid color must resolve to a non-body slot,
    // otherwise the lid silently exports body-colored. The earlier test only
    // checked the lid had *a* config, not that it referenced the lid filament.
    it('lid resolves to a distinct (non-body) material slot when its color diverges', () => {
      const params: BinParams = {
        ...paramsWithMultiColor(true),
        lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
        base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
        featureColors: {
          ...paramsWithMultiColor(true).featureColors,
          lid: '#ff0000', // distinct from body (#3b82f6)
        },
      };
      buildMultiObject3MF(pieces, FAKE_FACE_GROUPS, params, 'assembly', PRINT_SETTINGS);
      const objects = export3MFMultiObjectSpy.mock.calls[0][0] as Array<{
        colorConfig?: { triangleMaterialIndices: readonly number[] };
      }>;
      const lidSlots = objects[1].colorConfig?.triangleMaterialIndices ?? [];
      expect(lidSlots.length).toBeGreaterThan(0);
      expect(lidSlots.every((s) => s !== 0)).toBe(true);
    });

    it('emits a named, lid-colored object for a separate lid-baseplate piece', () => {
      const withPlate: CombinedExportResult['pieces'] = [
        { label: 'bin', data: new ArrayBuffer(0) },
        { label: 'lid', data: new ArrayBuffer(0) },
        { label: 'lid-baseplate', data: new ArrayBuffer(0) },
      ];
      const params: BinParams = {
        ...paramsWithMultiColor(true),
        lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, separateStackPlate: true },
        base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
        featureColors: {
          ...paramsWithMultiColor(true).featureColors,
          lid: '#ff0000', // distinct from body so the slot check is meaningful
        },
      };
      buildMultiObject3MF(withPlate, FAKE_FACE_GROUPS, params, 'assembly', PRINT_SETTINGS);
      const objects = export3MFMultiObjectSpy.mock.calls[0][0] as Array<{
        name: string;
        colorConfig?: { triangleMaterialIndices: readonly number[] };
      }>;
      expect(objects).toHaveLength(3);
      // Baseplate is the third object, named and painted the lid filament (non-body slot).
      expect(objects[2].name).toMatch(/baseplate/i);
      const plateSlots = objects[2].colorConfig?.triangleMaterialIndices ?? [];
      expect(plateSlots.length).toBeGreaterThan(0);
      expect(plateSlots.every((s) => s !== 0)).toBe(true);
    });
  });
});

describe('buildBinDownloadPayload — parts', () => {
  const lidParams: BinParams = {
    ...paramsWithMultiColor(true),
    lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, separateStackPlate: true },
    base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
    featureColors: { ...paramsWithMultiColor(true).featureColors, lid: '#ff0000' },
  };
  const context = { modelName: 'box', threeMFPrintSettings: PRINT_SETTINGS };
  const piece = (label: string) => ({ label, data: new ArrayBuffer(0) });

  beforeEach(() => {
    export3MFSpy.mockClear();
    export3MFMultiObjectSpy.mockClear();
  });

  it('packs only the lid pieces, lid-colored, into a 3MF named for the lid', () => {
    const { downloadName } = buildBinDownloadPayload(
      '3mf',
      { format: 'stl', pieces: [piece('lid'), piece('lid-baseplate')] },
      lidParams,
      'box.3mf',
      context,
      'lid'
    );

    expect(downloadName).toBe('box_lid.3mf');
    const objects = export3MFMultiObjectSpy.mock.calls[0][0] as Array<{
      name: string;
      colorConfig?: { triangleMaterialIndices: readonly number[] };
    }>;
    expect(objects.map((o) => o.name)).toEqual([
      expect.stringMatching(/^Lid/),
      expect.stringMatching(/^Lid Baseplate/),
    ]);
    for (const object of objects) {
      const slots = object.colorConfig?.triangleMaterialIndices ?? [];
      expect(slots.length).toBeGreaterThan(0);
      expect(slots.every((s) => s !== 0)).toBe(true);
    }
  });

  it('writes a lone lid STL under the lid name', () => {
    const { blob, downloadName } = buildBinDownloadPayload(
      'stl',
      { format: 'stl', pieces: [piece('lid')] },
      lidParams,
      'box.stl',
      null,
      'lid'
    );

    expect(downloadName).toBe('box_lid.stl');
    expect(blob.type).toBe('application/sla');
  });

  it('leaves the lid out of a bin-only export', () => {
    const stl = buildBinDownloadPayload(
      'stl',
      { format: 'stl', pieces: [piece('bin'), piece('lid'), piece('lid-baseplate')] },
      lidParams,
      'box.stl',
      null,
      'bin'
    );
    expect(stl.downloadName).toBe('box.stl');
    expect(stl.blob.type).toBe('application/sla');

    const step = buildBinDownloadPayload(
      'step',
      { format: 'step', pieces: [piece('bin'), piece('lid')] },
      lidParams,
      'box.step',
      null,
      'bin'
    );
    expect(step.downloadName).toBe('box.step');
    expect(step.blob.type).toBe('application/step');

    buildBinDownloadPayload(
      '3mf',
      { format: 'stl', pieces: [piece('bin'), piece('lid')] },
      lidParams,
      'box.3mf',
      context,
      'bin'
    );
    expect(export3MFSpy).toHaveBeenCalledTimes(1);
    expect(export3MFMultiObjectSpy).not.toHaveBeenCalled();
  });
});

describe('formatPieceDisplayName', () => {
  const dims = { width: 2, depth: 3, height: 4 };
  it('names the separate baseplate piece', () => {
    expect(formatPieceDisplayName('lid-baseplate', dims)).toBe('Lid Baseplate 2x3x4');
  });
  it('falls back to the raw label for unknown pieces', () => {
    expect(formatPieceDisplayName('mystery', dims)).toBe('mystery');
  });

  it('names each part of a piece that is cut for the bed', () => {
    expect(formatPieceDisplayName('lid-part-2', dims)).toBe('Lid 2x3x4 Part 2');
    expect(formatPieceDisplayName('divider-horizontal-part-1', dims)).toBe(
      'Divider Horizontal Part 1'
    );
  });
});

describe('buildReportIssueUrl', () => {
  function extractBody(url: string): string {
    return new URL(url).searchParams.get('body') ?? '';
  }

  function extractParams(url: string): Record<string, unknown> {
    const body = extractBody(url);
    const match = body.match(/```json\n([\s\S]*?)\n```/);
    if (!match) throw new Error('no JSON block in body');
    return JSON.parse(match[1]) as Record<string, unknown>;
  }

  it('includes scoop config when scoop is enabled (issue #1757 — scoop was previously omitted)', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      width: 3.5,
      depth: 11,
      height: 9,
      scoop: { enabled: true, radius: 'auto' },
    };
    const url = buildReportIssueUrl(params, new Error('test'), 'stl');
    const json = extractParams(url);
    expect(json.scoop).toEqual({ enabled: true, radius: 'auto' });
  });

  it('marks scoop as `false` when disabled (so its state is unambiguous)', () => {
    const url = buildReportIssueUrl(DEFAULT_BIN_PARAMS, new Error('test'), 'stl');
    const json = extractParams(url);
    expect(json.scoop).toBe(false);
  });

  it('captures compartments + walls + label + lid + featureColors flags', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      compartments: { cols: 2, rows: 2, thickness: 1.2, cells: [0, 0, 1, 1] }, // merged cells
      label: { enabled: true, support: 'bracket', depth: 12, width: 100, alignment: 'left' },
    };
    const url = buildReportIssueUrl(params, new Error('test'), 'stl');
    const json = extractParams(url);
    expect(json.compartments).toEqual({ cols: 2, rows: 2, merged: true });
    expect(json.label).toMatchObject({ enabled: true, support: 'bracket', depth: 12 });
    expect(json).toHaveProperty('lid');
    expect(json).toHaveProperty('featureColors');
    expect(json).toHaveProperty('wallThickness', params.wallThickness);
  });

  it('does not flag renumbered-but-unmerged compartments as merged', () => {
    // Each cell has a unique ID — these are 4 distinct compartments, not
    // merged, even though the IDs aren't in `0..N-1` order. A positional
    // `id !== i` check would false-positive here.
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      compartments: { cols: 2, rows: 2, thickness: 1.2, cells: [3, 2, 1, 0] },
    };
    const url = buildReportIssueUrl(params, new Error('test'), 'stl');
    const json = extractParams(url);
    expect((json.compartments as { merged: boolean }).merged).toBe(false);
  });
});
