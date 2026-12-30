import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  isArchiveFormat,
  parseArchive,
  exportAllLayouts,
  importArchive,
  downloadArchive,
} from '@/core/storage/BulkArchiveService';
import type { LayoutArchive } from '@/core/storage/BulkArchiveService';
import { CONSTRAINTS } from '@/core/constants';
import { deliverExport } from '@/shared/exportDestination/deliverExport';
import type { Layout, LayoutLibrary, LayoutEntry } from '@/core/types';
import {
  layoutId,
  layerId,
  binId,
  categoryId,
  designId,
  gridUnits,
  heightUnits,
  mm,
} from '@/core/types';
import { ok, err, isErr, storageMeshMissing, unwrap } from '@/core/result';
import {
  registerDesignStorePort,
  resetDesignStorePort,
  type DesignStorePort,
} from '@/core/storage/designStorePort';
import {
  listNoDesignSummaries,
  portWithLateCheck,
  prepareBinParamsAsIs,
} from '@/test/mocks/designStorePort';

// === Mocks ===

vi.mock('@/shared/exportDestination/deliverExport', () => ({
  deliverExport: vi.fn(async () => true),
}));

const mockLoadLayoutAsync = vi.fn();
vi.mock('@/core/storage/LayoutService', () => ({
  loadLayoutAsync: (...args: unknown[]) => mockLoadLayoutAsync(...args),
}));

const mockCreateLayoutEntry = vi.fn();
vi.mock('@/core/storage/LayoutManager', () => ({
  createLayoutEntry: (...args: unknown[]) => mockCreateLayoutEntry(...args),
}));

const mockImportLayoutJSON = vi.fn();
vi.mock('@/core/storage/ShareService', () => ({
  importLayoutJSON: (...args: unknown[]) => mockImportLayoutJSON(...args),
}));

// Fake DesignStorePort — exportAllLayouts reads linked designs through it.
// Only loadDesign is exercised here; the rest are inert stubs.
const mockLoadDesign = vi.fn();
const fakePort: DesignStorePort = {
  loadDesign: (...args: unknown[]) => mockLoadDesign(...args),
  saveDesign: () => Promise.reject(new Error('saveDesign not used in BulkArchive tests')),
  prepareBinParams: prepareBinParamsAsIs,
  listDesignSummaries: listNoDesignSummaries,
};

// === Fixtures ===

function makeLayout(name = 'Test Layout'): Layout {
  return {
    version: '1.0',
    name,
    drawer: { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(12) },
    printBedSize: mm(256),
    gridUnitMm: mm(42),
    heightUnitMm: mm(7),
    categories: [],
    layers: [{ id: layerId('layer-1'), name: 'Layer 1', height: heightUnits(3) }],
    bins: [],
  };
}

function makeEntry(id: string, name: string): LayoutEntry {
  return {
    id: layoutId(id),
    name,
    createdAt: Date.now(),
    modifiedAt: Date.now(),
    preview: {
      drawerWidth: gridUnits(10),
      drawerDepth: gridUnits(8),
      drawerHeight: heightUnits(12),
      binCount: 0,
      layerCount: 1,
      binMap: [],
    },
  };
}

function makeLibrary(entries: LayoutEntry[]): LayoutLibrary {
  return { version: '1.0', activeLayoutId: entries[0]?.id ?? '', settings: {}, entries };
}

function makeLayoutWithLinkedDesign(remoteId: string, name = 'Linked'): Layout {
  const layout = makeLayout(name);
  layout.bins = [
    {
      id: binId('bin-1'),
      x: gridUnits(0),
      y: gridUnits(0),
      width: gridUnits(2),
      depth: gridUnits(2),
      height: heightUnits(3),
      layerId: layerId('layer-1'),
      category: categoryId('cat-1'),
      label: '',
      notes: '',
      linkedDesignId: designId(remoteId),
    },
  ];
  return layout;
}

// === isArchiveFormat ===

describe('isArchiveFormat', () => {
  it('returns true for a valid archive object', () => {
    const archive = {
      _archive: { version: '1.0', exportedFrom: 'x', exportedAt: 'now', layoutCount: 1 },
      layouts: [],
    };
    expect(isArchiveFormat(archive)).toBe(true);
  });

  it('returns false for a single layout (no _archive key)', () => {
    expect(isArchiveFormat(makeLayout())).toBe(false);
  });

  it('returns false for null', () => {
    expect(isArchiveFormat(null)).toBe(false);
  });

  it('returns false for a plain string', () => {
    expect(isArchiveFormat('not an object')).toBe(false);
  });

  it('returns false when layouts is not an array', () => {
    expect(isArchiveFormat({ _archive: { version: '1.0' }, layouts: 'bad' })).toBe(false);
  });

  it('returns false for unknown version', () => {
    expect(
      isArchiveFormat({
        _archive: { version: '2.0', exportedFrom: 'x', exportedAt: 'now', layoutCount: 0 },
        layouts: [],
      })
    ).toBe(false);
  });

  it('returns false when _archive is not an object', () => {
    expect(isArchiveFormat({ _archive: 'bad', layouts: [] })).toBe(false);
  });
});

// === parseArchive ===

describe('parseArchive', () => {
  it('parses valid archive JSON', () => {
    const archive = {
      _archive: { version: '1.0', exportedFrom: 'x', exportedAt: 'now', layoutCount: 1 },
      layouts: [{ name: 'L1', layout: makeLayout('L1') }],
    };
    const result = parseArchive(JSON.stringify(archive));
    expect(result).not.toBeNull();
    expect(result?._archive.version).toBe('1.0');
    expect(result?.layouts).toHaveLength(1);
  });

  it('returns null for single-layout JSON (missing _archive)', () => {
    expect(parseArchive(JSON.stringify(makeLayout()))).toBeNull();
  });

  it('returns null for invalid JSON', () => {
    expect(parseArchive('{broken json')).toBeNull();
  });

  it('returns null for empty string', () => {
    expect(parseArchive('')).toBeNull();
  });
});

// === exportAllLayouts ===

describe('exportAllLayouts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDesignStorePort();
  });

  it('builds archive JSON containing each layout entry', async () => {
    const layout1 = makeLayout('Alpha');
    const layout2 = makeLayout('Beta');
    mockLoadLayoutAsync.mockResolvedValueOnce(layout1).mockResolvedValueOnce(layout2);

    const library = makeLibrary([makeEntry('id-1', 'Alpha'), makeEntry('id-2', 'Beta')]);
    const result = unwrap(await exportAllLayouts(library));
    const parsed = JSON.parse(result.json);

    expect(result.exported).toBe(2);
    expect(result.skipped).toBe(0);
    expect(isArchiveFormat(parsed)).toBe(true);
    expect(parsed._archive.layoutCount).toBe(2);
    expect(parsed.layouts).toHaveLength(2);
    expect(parsed.layouts[0].name).toBe('Alpha');
    expect(parsed.layouts[1].name).toBe('Beta');
  });

  it('reports progress for each entry', async () => {
    mockLoadLayoutAsync.mockResolvedValue(makeLayout());
    const library = makeLibrary([makeEntry('id-1', 'L1'), makeEntry('id-2', 'L2')]);
    const progress: { current: number; total: number }[] = [];

    await exportAllLayouts(library, (p) => progress.push({ ...p }));

    expect(progress).toHaveLength(2);
    expect(progress[0]).toEqual({ current: 1, total: 2 });
    expect(progress[1]).toEqual({ current: 2, total: 2 });
  });

  it('skips layouts that throw during load and reports skipped count', async () => {
    mockLoadLayoutAsync
      .mockRejectedValueOnce(new Error('corrupt'))
      .mockResolvedValueOnce(makeLayout('Beta'));
    const library = makeLibrary([makeEntry('id-1', 'Alpha'), makeEntry('id-2', 'Beta')]);

    const result = unwrap(await exportAllLayouts(library));
    const parsed = JSON.parse(result.json);

    expect(result.exported).toBe(1);
    expect(result.skipped).toBe(1);
    expect(parsed.layouts[0].name).toBe('Beta');
  });

  it('skips layouts that fail to load and reports skipped count', async () => {
    mockLoadLayoutAsync.mockResolvedValueOnce(null).mockResolvedValueOnce(makeLayout('Beta'));
    const library = makeLibrary([makeEntry('id-1', 'Alpha'), makeEntry('id-2', 'Beta')]);

    const result = unwrap(await exportAllLayouts(library));
    const parsed = JSON.parse(result.json);

    expect(result.exported).toBe(1);
    expect(result.skipped).toBe(1);
    expect(parsed._archive.layoutCount).toBe(1);
    expect(parsed.layouts[0].name).toBe('Beta');
  });

  it('embeds linked designs resolved through the registered port', async () => {
    registerDesignStorePort(fakePort);
    mockLoadLayoutAsync.mockResolvedValueOnce(makeLayoutWithLinkedDesign('d1'));
    mockLoadDesign.mockResolvedValue(ok({ id: 'd1', name: 'Widget', params: { width: 2 } }));

    const result = unwrap(await exportAllLayouts(makeLibrary([makeEntry('id-1', 'L1')])));
    const parsed = JSON.parse(result.json);

    expect(mockLoadDesign).toHaveBeenCalledWith('d1');
    expect(parsed.layouts[0].linkedDesigns).toHaveLength(1);
    expect(parsed.layouts[0].linkedDesigns[0].id).toBe('d1');
  });

  it('fails the whole archive when a linked design names a missing mesh file', async () => {
    registerDesignStorePort(fakePort);
    mockLoadLayoutAsync.mockResolvedValueOnce(makeLayoutWithLinkedDesign('d1'));
    mockLoadDesign.mockResolvedValue(err(storageMeshMissing('a'.repeat(64))));

    const result = await exportAllLayouts(makeLibrary([makeEntry('id-1', 'L1')]));

    expect(isErr(result) && result.error.code).toBe('STORAGE_MESH_MISSING');
  });

  it('omits linked designs when no port is registered (null fallback)', async () => {
    resetDesignStorePort();
    mockLoadLayoutAsync.mockResolvedValueOnce(makeLayoutWithLinkedDesign('d1'));

    const result = unwrap(await exportAllLayouts(makeLibrary([makeEntry('id-1', 'L1')])));
    const parsed = JSON.parse(result.json);

    expect(result.exported).toBe(1);
    expect(mockLoadDesign).not.toHaveBeenCalled();
    expect(parsed.layouts[0].linkedDesigns).toBeUndefined();
  });
});

// === importArchive ===

describe('downloadArchive', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDesignStorePort();
  });

  it('hands the archive to the export destination', async () => {
    mockLoadLayoutAsync.mockResolvedValue(makeLayout('Alpha'));
    const library = makeLibrary([makeEntry('id-1', 'Alpha')]);

    unwrap(await downloadArchive(library));

    expect(deliverExport).toHaveBeenCalledTimes(1);
    const [blob, name] = vi.mocked(deliverExport).mock.calls[0];
    expect(name).toMatch(/^gridfinity-layouts-\d{4}-\d{2}-\d{2}\.json$/);
    expect(JSON.parse(await blob.text()).layouts[0].name).toBe('Alpha');
  });

  it('fails when the archive could be neither saved nor downloaded', async () => {
    mockLoadLayoutAsync.mockResolvedValue(makeLayout('Alpha'));
    vi.mocked(deliverExport).mockResolvedValueOnce(false);

    const result = await downloadArchive(makeLibrary([makeEntry('id-1', 'Alpha')]));

    expect(isErr(result) && result.error.code).toBe('STORAGE_NOT_SAVED');
  });
});

describe('importArchive', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('imports valid layouts and skips invalid ones', async () => {
    const layout1 = makeLayout('Valid');
    const regeneratedLayout1 = makeLayout('Valid');
    const layout2 = makeLayout('Invalid');
    const library = makeLibrary([makeEntry('existing', 'Existing')]);
    const updatedLibrary = makeLibrary([
      makeEntry('existing', 'Existing'),
      makeEntry('new-id', 'Valid'),
    ]);

    mockImportLayoutJSON
      .mockReturnValueOnce({ layout: regeneratedLayout1, errors: [] })
      .mockReturnValueOnce({ layout: null, errors: ['bad data'] });
    mockCreateLayoutEntry.mockResolvedValueOnce(
      ok({ library: updatedLibrary, layoutId: 'new-id' })
    );

    const archive = {
      _archive: { version: '1.0' as const, exportedFrom: 'x', exportedAt: 'now', layoutCount: 2 },
      layouts: [
        { name: 'Valid', layout: layout1 },
        { name: 'Invalid', layout: layout2 },
      ],
    };

    const { result } = await importArchive(archive, library);

    expect(result.imported).toBe(1);
    expect(result.skipped).toBe(1);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('Invalid');
  });

  it('stores no layout when its designs cannot be checked, and stores it on the next try', async () => {
    registerDesignStorePort(portWithLateCheck());
    const library = makeLibrary([]);
    const updated = makeLibrary([makeEntry('new-id', 'Pens')]);
    mockImportLayoutJSON.mockReturnValue({ layout: makeLayout('Pens'), errors: [] });
    mockCreateLayoutEntry.mockResolvedValue(ok({ library: updated, layoutId: 'new-id' }));
    const linkedDesigns = [{ id: designId('d1'), name: 'Tray', params: {} as never }];
    const archive = {
      _archive: { version: '1.0' as const, exportedFrom: 'x', exportedAt: 'now', layoutCount: 1 },
      layouts: [{ name: 'Pens', layout: makeLayout('Pens'), linkedDesigns }],
    };

    const first = await importArchive(archive, library);
    expect(first).toMatchObject({ result: { imported: 0, skipped: 1 }, library });
    expect(mockCreateLayoutEntry).not.toHaveBeenCalled();
    const { result } = await importArchive(archive, library);
    expect(result).toMatchObject({ imported: 1, leftOut: ['Tray'] });
    resetDesignStorePort();
  });

  it('waits for the check also when the archive has only assemblies', async () => {
    registerDesignStorePort(portWithLateCheck());
    mockImportLayoutJSON.mockReturnValue({ layout: makeLayout('Pens'), errors: [] });
    const linkedDesigns = [{ id: designId('d1'), name: 'Rack', kind: 'assembly' as const }];
    const archive = {
      _archive: { version: '1.0' as const, exportedFrom: 'x', exportedAt: 'now', layoutCount: 1 },
      layouts: [{ name: 'Pens', layout: makeLayout('Pens'), linkedDesigns }],
    };
    const { result } = await importArchive(archive, makeLibrary([]));
    expect(result).toMatchObject({ imported: 0, skipped: 1 });
    expect(mockCreateLayoutEntry).not.toHaveBeenCalled();
    resetDesignStorePort();
  });

  describe('with a damaged entry', () => {
    function archiveOf(layouts: readonly unknown[]): LayoutArchive {
      const _archive = { version: '1.0', exportedFrom: 'x', exportedAt: 'now', layoutCount: 1 };
      const archive = parseArchive(JSON.stringify({ _archive, layouts }));
      if (!archive) throw new Error('not an archive');
      return archive;
    }

    beforeEach(() => {
      resetDesignStorePort();
      mockImportLayoutJSON.mockImplementation((json: string) => ({
        layout: JSON.parse(json),
        errors: [],
      }));
      mockCreateLayoutEntry.mockImplementation(
        async (layout: Layout, library: LayoutLibrary, options: { name?: string }) => {
          const name = (options.name ?? layout.name).slice(0, CONSTRAINTS.NAME_MAX_LENGTH);
          const entry = makeEntry(`new-${library.entries.length}`, name);
          return ok({ library: makeLibrary([...library.entries, entry]), layoutId: entry.id });
        }
      );
    });

    afterEach(() => {
      mockImportLayoutJSON.mockReset();
      mockCreateLayoutEntry.mockReset();
    });

    it.each([
      ['null', null],
      ['a string', 'damaged'],
      ['a number', 7],
      ['a list', []],
    ])('skips %s between two good layouts', async (_label, damaged) => {
      const archive = archiveOf([
        { name: 'Pens', layout: makeLayout('Pens') },
        damaged,
        { name: 'Tools', layout: makeLayout('Tools') },
      ]);

      const { result, library } = await importArchive(archive, makeLibrary([]));

      expect(result).toEqual({
        imported: 2,
        skipped: 1,
        errors: ['Layout 2: the entry is damaged'],
        leftOut: [],
      });
      expect(library.entries.map((entry) => entry.name)).toEqual(['Pens', 'Tools']);
    });

    it('imports nothing when every entry is null', async () => {
      const library = makeLibrary([makeEntry('existing', 'Existing')]);

      const imported = await importArchive(archiveOf([null, null]), library);

      expect(imported.result).toMatchObject({
        imported: 0,
        skipped: 2,
        errors: ['Layout 1: the entry is damaged', 'Layout 2: the entry is damaged'],
      });
      expect(imported.library).toBe(library);
      expect(mockCreateLayoutEntry).not.toHaveBeenCalled();
    });

    it.each([
      ['missing', {}],
      ['empty', { name: '' }],
      ['blank', { name: '  ' }],
      ['not a string', { name: 5 }],
    ])('names the position in the error line when the name is %s', async (_label, named) => {
      const archive = archiveOf([{ ...named, layout: makeLayout() }]);
      mockImportLayoutJSON.mockReturnValueOnce({ layout: null, errors: ['Invalid bins'] });
      const invalid = await importArchive(archive, makeLibrary([]));
      expect(invalid.result.errors).toEqual(['Layout 1: Invalid bins']);

      mockCreateLayoutEntry.mockResolvedValueOnce(
        err({ code: 'STORAGE_QUOTA_EXCEEDED', message: 'full' })
      );
      const unsaved = await importArchive(archive, makeLibrary([]));
      expect(unsaved.result.errors).toEqual(['Layout 1: storage error']);
    });

    it('takes the name of the layout when the name of the entry is not a string', async () => {
      const archive = archiveOf([{ name: 5, layout: makeLayout('Pens') }]);

      const { result, library } = await importArchive(archive, makeLibrary([]));

      expect(result).toMatchObject({ imported: 1, skipped: 0, errors: [] });
      expect(library.entries[0].name).toBe('Pens');
    });
  });

  it('passes serialized layout JSON to importLayoutJSON for ID regeneration', async () => {
    const layout = makeLayout('My Layout');
    const regeneratedLayout = makeLayout('My Layout');
    const library = makeLibrary([makeEntry('existing', 'Existing')]);
    const updatedLibrary = makeLibrary([
      makeEntry('existing', 'Existing'),
      makeEntry('new-id', 'My Layout'),
    ]);

    mockImportLayoutJSON.mockReturnValueOnce({ layout: regeneratedLayout, errors: [] });
    mockCreateLayoutEntry.mockResolvedValueOnce(
      ok({ library: updatedLibrary, layoutId: 'new-id' })
    );

    const archive = {
      _archive: { version: '1.0' as const, exportedFrom: 'x', exportedAt: 'now', layoutCount: 1 },
      layouts: [{ name: 'My Layout', layout }],
    };

    await importArchive(archive, library);

    // Should pass serialized JSON (not the raw object) so importLayoutJSON can parse + regenerate IDs
    expect(mockImportLayoutJSON).toHaveBeenCalledWith(JSON.stringify(layout));
    // Should pass the regenerated layout (not original) to createLayoutEntry
    expect(mockCreateLayoutEntry).toHaveBeenCalledWith(
      regeneratedLayout,
      expect.anything(),
      expect.objectContaining({ name: 'My Layout' })
    );
  });

  it('returns updated library after successful imports', async () => {
    const layout = makeLayout('My Layout');
    const regeneratedLayout = makeLayout('My Layout');
    const library = makeLibrary([makeEntry('existing', 'Existing')]);
    const updatedLibrary = makeLibrary([
      makeEntry('existing', 'Existing'),
      makeEntry('new-id', 'My Layout'),
    ]);

    mockImportLayoutJSON.mockReturnValueOnce({ layout: regeneratedLayout, errors: [] });
    mockCreateLayoutEntry.mockResolvedValueOnce(
      ok({ library: updatedLibrary, layoutId: 'new-id' })
    );

    const archive = {
      _archive: { version: '1.0' as const, exportedFrom: 'x', exportedAt: 'now', layoutCount: 1 },
      layouts: [{ name: 'My Layout', layout }],
    };

    const { library: resultLibrary } = await importArchive(archive, library);

    expect(resultLibrary.entries).toHaveLength(2);
  });

  it('skips and records error when createLayoutEntry fails', async () => {
    const layout = makeLayout('Layout');
    const regeneratedLayout = makeLayout('Layout');
    const library = makeLibrary([makeEntry('existing', 'Existing')]);

    mockImportLayoutJSON.mockReturnValueOnce({ layout: regeneratedLayout, errors: [] });
    mockCreateLayoutEntry.mockResolvedValueOnce(
      err({ code: 'STORAGE_QUOTA_EXCEEDED', message: 'full' })
    );

    const archive = {
      _archive: { version: '1.0' as const, exportedFrom: 'x', exportedAt: 'now', layoutCount: 1 },
      layouts: [{ name: 'Layout', layout }],
    };

    const { result } = await importArchive(archive, library);

    expect(result.imported).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.errors[0]).toContain('storage error');
  });

  it('returns early when library is already at LAYOUTS_MAX', async () => {
    // Create a library with 500 entries (LAYOUTS_MAX)
    const entries = Array.from({ length: 500 }, (_, i) => makeEntry(`id-${i}`, `Layout ${i}`));
    const library = makeLibrary(entries);

    const archive = {
      _archive: { version: '1.0' as const, exportedFrom: 'x', exportedAt: 'now', layoutCount: 1 },
      layouts: [{ name: 'New', layout: makeLayout('New') }],
    };

    const { result } = await importArchive(archive, library);

    expect(result.imported).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.errors[0]).toContain('full');
    expect(mockCreateLayoutEntry).not.toHaveBeenCalled();
  });

  it('stops importing when library limit is reached mid-loop', async () => {
    // Start with 499 entries, try to import 3 => should import 1, skip 2
    const entries = Array.from({ length: 499 }, (_, i) => makeEntry(`id-${i}`, `L${i}`));
    const library = makeLibrary(entries);

    const regenerated = makeLayout('Import');
    mockImportLayoutJSON.mockReturnValue({ layout: regenerated, errors: [] });
    // After importing the first, the library has 500 entries (at the limit)
    const fullLibrary = makeLibrary([...entries, makeEntry('new-1', 'Import 1')]);
    mockCreateLayoutEntry.mockResolvedValueOnce(ok({ library: fullLibrary, layoutId: 'new-1' }));

    const archive = {
      _archive: {
        version: '1.0' as const,
        exportedFrom: 'x',
        exportedAt: 'now',
        layoutCount: 3,
      },
      layouts: [
        { name: 'Import 1', layout: makeLayout('I1') },
        { name: 'Import 2', layout: makeLayout('I2') },
        { name: 'Import 3', layout: makeLayout('I3') },
      ],
    };

    const { result } = await importArchive(archive, library);

    expect(result.imported).toBe(1);
    expect(result.skipped).toBe(2);
    expect(result.errors[0]).toContain('Library full');
    expect(mockCreateLayoutEntry).toHaveBeenCalledTimes(1);
  });

  it('calls onProgress for each layout entry', async () => {
    const layout = makeLayout();
    const regeneratedLayout = makeLayout();
    const library = makeLibrary([makeEntry('existing', 'Existing')]);
    const updatedLibrary = makeLibrary([
      makeEntry('existing', 'Existing'),
      makeEntry('new-id', 'New'),
    ]);

    mockImportLayoutJSON.mockReturnValue({ layout: regeneratedLayout, errors: [] });
    mockCreateLayoutEntry.mockResolvedValue(ok({ library: updatedLibrary, layoutId: 'new-id' }));

    const archive = {
      _archive: { version: '1.0' as const, exportedFrom: 'x', exportedAt: 'now', layoutCount: 2 },
      layouts: [
        { name: 'L1', layout },
        { name: 'L2', layout },
      ],
    };

    const progress: { current: number; total: number }[] = [];
    await importArchive(archive, library, (p) => progress.push({ ...p }));

    expect(progress).toHaveLength(2);
    expect(progress[0]).toEqual({ current: 1, total: 2 });
    expect(progress[1]).toEqual({ current: 2, total: 2 });
  });
});
