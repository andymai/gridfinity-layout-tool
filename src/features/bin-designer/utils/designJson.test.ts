// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { exportDesignJSON, downloadDesignAsFile, parseDesignJSON } from './designJson';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import type { BinParams } from '../types';
import { testT as t } from '@/test/i18nTestUtils';
import type { MeshAsset } from '@/shared/generation/meshAsset';
import { storeMeshAsset } from '@/shared/generation/meshRefs';
import { isErr } from '@/core/result';
import { deliverExport } from '@/shared/exportDestination/deliverExport';

vi.mock('@/shared/exportDestination/deliverExport', () => ({
  deliverExport: vi.fn(async () => true),
}));

function makeParams(overrides: Partial<BinParams> = {}): BinParams {
  return { ...DEFAULT_BIN_PARAMS, ...overrides };
}

describe('exportDesignJSON', () => {
  it('should export valid JSON with correct schema', () => {
    const json = exportDesignJSON('Test Bin', DEFAULT_BIN_PARAMS);
    const parsed = JSON.parse(json);

    expect(parsed.type).toBe('gridfinity-bin-design');
    expect(parsed.version).toBe('1.0');
    expect(parsed.name).toBe('Test Bin');
    expect(parsed.params).toEqual(DEFAULT_BIN_PARAMS);
    expect(parsed._meta.exportedFrom).toBe('https://gridfinitylayouttool.com');
    expect(parsed._meta.exportedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('should format JSON with indentation', () => {
    const json = exportDesignJSON('Test', DEFAULT_BIN_PARAMS);
    expect(json).toContain('\n');
    expect(json).toContain('  ');
  });

  it('should handle custom parameters', () => {
    const customParams = makeParams({
      width: 3,
      depth: 4,
      height: 5,
      style: 'slotted',
    });
    const json = exportDesignJSON('Custom Bin', customParams);
    const parsed = JSON.parse(json);

    expect(parsed.params.width).toBe(3);
    expect(parsed.params.depth).toBe(4);
    expect(parsed.params.height).toBe(5);
    expect(parsed.params.style).toBe('slotted');
  });
});

describe('downloadDesignAsFile', () => {
  const savedName = (): unknown => vi.mocked(deliverExport).mock.calls[0]?.[1];

  beforeEach(() => {
    vi.mocked(deliverExport).mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('hands the file to the export destination with a sanitized name', async () => {
    await downloadDesignAsFile('Test Bin', DEFAULT_BIN_PARAMS);

    expect(deliverExport).toHaveBeenCalledWith(expect.any(Blob), 'Test Bin.json');
  });

  it('should sanitize filename with unsafe characters', async () => {
    await downloadDesignAsFile('My/Bin<test>', DEFAULT_BIN_PARAMS);
    expect(savedName()).toBe('My_Bin_test_.json');
  });

  it('should use fallback name for empty design name', async () => {
    await downloadDesignAsFile('', DEFAULT_BIN_PARAMS);
    expect(savedName()).toBe('gridfinity-bin.json');
  });

  it('should use fallback name for only unsafe characters', async () => {
    await downloadDesignAsFile('<<<>>>', DEFAULT_BIN_PARAMS);
    expect(savedName()).toBe('gridfinity-bin.json');
  });

  it('writes a mesh ref out as the inline asset it names', async () => {
    const asset: MeshAsset = {
      name: 'wrench',
      data: 'AAAA',
      triangleCount: 1,
      sizeMm: { x: 20, y: 10, z: 5 },
      outlines: [
        [
          { x: 0, y: 0 },
          { x: 20, y: 0 },
          { x: 0, y: 10 },
        ],
      ],
    };
    const ref = await storeMeshAsset(asset);
    expect(ref).not.toBeNull();
    const blobSpy = vi.spyOn(global, 'Blob');

    await downloadDesignAsFile('Test', makeParams({ meshAssets: ref ? { m1: ref } : {} }));

    const [parts] = blobSpy.mock.calls[0] as [string[]];
    const written = JSON.parse(parts[0]) as { params: BinParams };
    expect(written.params.meshAssets).toEqual({ m1: asset });
  });

  it('downloads nothing when a mesh file is missing', async () => {
    const missing = {
      name: 'gone',
      hash: '3'.repeat(64),
      triangleCount: 1,
      sizeMm: { x: 1, y: 1, z: 1 },
      bytes: 1,
    };
    const result = await downloadDesignAsFile('Test', makeParams({ meshAssets: { m1: missing } }));
    expect(isErr(result) && result.error.code).toBe('STORAGE_MESH_MISSING');
    expect(deliverExport).not.toHaveBeenCalled();
  });

  it('should create blob with correct content type', async () => {
    const blobSpy = vi.spyOn(global, 'Blob');
    await downloadDesignAsFile('Test', DEFAULT_BIN_PARAMS);

    expect(blobSpy).toHaveBeenCalledWith(
      expect.any(Array),
      expect.objectContaining({ type: 'application/json' })
    );
  });
});

describe('parseDesignJSON', () => {
  it('should parse valid design JSON', () => {
    const json = exportDesignJSON('Test Bin', DEFAULT_BIN_PARAMS);
    const result = parseDesignJSON(json, t);

    expect(result.design).not.toBeNull();
    expect(result.design?.name).toBe('Test Bin');
    expect(result.design?.params).toEqual(DEFAULT_BIN_PARAMS);
    expect(result.errors).toHaveLength(0);
  });

  it('keeps a design that turns splitting off through export and import', () => {
    const json = exportDesignJSON('Long', makeParams({ width: 8, splitToFitBed: false }));
    const result = parseDesignJSON(json, t);

    expect(result.errors).toHaveLength(0);
    expect(result.design?.params.splitToFitBed).toBe(false);
  });

  it('should return errors for invalid JSON', () => {
    const result = parseDesignJSON('invalid json', t);

    expect(result.design).toBeNull();
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0]).toContain('Invalid JSON');
  });

  it('should return errors for non-object root', () => {
    const result = parseDesignJSON('"string"', t);

    expect(result.design).toBeNull();
    expect(result.errors).toContain('Invalid design file: root must be an object');
  });

  it('should validate type field', () => {
    const data = {
      type: 'wrong-type',
      version: '1.0',
      name: 'Test',
      params: DEFAULT_BIN_PARAMS,
    };
    const result = parseDesignJSON(JSON.stringify(data), t);

    expect(result.design).toBeNull();
    expect(result.errors.some((e) => e.includes('Invalid design type'))).toBe(true);
  });

  it('should validate version field', () => {
    const data = {
      type: 'gridfinity-bin-design',
      name: 'Test',
      params: DEFAULT_BIN_PARAMS,
    };
    const result = parseDesignJSON(JSON.stringify(data), t);

    expect(result.design).toBeNull();
    expect(result.errors.some((e) => e.includes('version'))).toBe(true);
  });

  it('should validate name field', () => {
    const data = {
      type: 'gridfinity-bin-design',
      version: '1.0',
      params: DEFAULT_BIN_PARAMS,
    };
    const result = parseDesignJSON(JSON.stringify(data), t);

    expect(result.design).toBeNull();
    expect(result.errors.some((e) => e.includes('name'))).toBe(true);
  });

  it('should validate params field', () => {
    const data = {
      type: 'gridfinity-bin-design',
      version: '1.0',
      name: 'Test',
      params: 'not-an-object',
    };
    const result = parseDesignJSON(JSON.stringify(data), t);

    expect(result.design).toBeNull();
    expect(result.errors.some((e) => e.includes('params'))).toBe(true);
  });

  it('should apply migration for backward compatibility', () => {
    const data = {
      type: 'gridfinity-bin-design',
      version: '1.0',
      name: 'Test',
      params: {
        ...DEFAULT_BIN_PARAMS,
        // Legacy boolean scoop format
        scoop: true,
      },
    };
    const result = parseDesignJSON(JSON.stringify(data), t);

    expect(result.design).not.toBeNull();
    expect(result.design?.params.scoop).toEqual({
      ...DEFAULT_BIN_PARAMS.scoop,
      enabled: true,
      radius: 'auto',
    });
    expect(result.errors).toHaveLength(0);
  });

  it('should handle missing metadata gracefully', () => {
    const data = {
      type: 'gridfinity-bin-design',
      version: '1.0',
      name: 'Test',
      params: DEFAULT_BIN_PARAMS,
      // No _meta field
    };
    const result = parseDesignJSON(JSON.stringify(data), t);

    expect(result.design).not.toBeNull();
    expect(result.errors).toHaveLength(0);
  });

  describe('a params field that migration cannot read', () => {
    const minimalParams = {
      width: 2,
      depth: 2,
      height: 3,
      gridUnitMm: 42,
      heightUnitMm: 7,
      wallThickness: 1.2,
      style: 'standard',
      base: { style: 'standard', stackingLip: true },
      compartments: { cols: 1, rows: 1, thickness: 1.2, cells: [0] },
    };

    it.each([
      ['a null cutout', { cutouts: [null] }],
      ['a number color', { featureColors: { body: 7 } }],
      ['an unknown name for the label edges', { label: { edges: 'x' } }],
    ])('returns the missing params error for %s', (_label, broken) => {
      const data = {
        type: 'gridfinity-bin-design',
        version: '1.0',
        name: 'Broken',
        params: { ...minimalParams, ...broken },
      };

      const result = parseDesignJSON(JSON.stringify(data), t);

      expect(result.design).toBeNull();
      expect(result.errors).toEqual([t('binDesigner.designJson.error.missingParams')]);
    });

    it('returns an error for an unknown part of many levels', () => {
      const levels = 200_000;
      const extra = `{"extra":${'{"a":'.repeat(levels)}1${'}'.repeat(levels)},`;
      const params = JSON.stringify(DEFAULT_BIN_PARAMS).replace('{', extra);
      const text = JSON.stringify({ type: 'gridfinity-bin-design', version: '1.0', name: 'x' });
      expect(parseDesignJSON(text.replace('{', `{"params":${params},`), t).design).toBeNull();
    });
  });
});
