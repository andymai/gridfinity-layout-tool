// Real storage end to end: an archive of every layout, read back in.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/analytics/posthog', () => ({ trackDesignCreated: vi.fn() }));

import { unwrap } from '@/core/result';
import { createLayoutEntry, loadLayoutAsync } from '@/core/storage';
import { exportAllLayouts, importArchive, parseArchive } from '@/core/storage/BulkArchiveService';
import { layoutId } from '@/core/types';
import type { LayoutLibrary } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { listDesigns, saveDesign } from '@/features/bin-designer/storage/DesignerStorage';
import '@/shell/registrations/DesignStoreRegistration';

beforeEach(() => {
  localStorage.clear();
});

const EMPTY: LayoutLibrary = {
  version: '1.0',
  activeLayoutId: layoutId('none'),
  settings: {},
  entries: [],
};

describe('importing an archive of layouts', () => {
  it('links the bins to one copy of the design that came with the archive', async () => {
    const original = unwrap(
      await saveDesign({
        name: 'Pen tray',
        params: { ...DEFAULT_BIN_PARAMS, width: 3 },
        thumbnail: null,
        exportFileNameConfig: null,
      })
    );
    const linked = () =>
      createTestLayout({ bins: [createTestBin({ linkedDesignId: original.id })] });
    const one = unwrap(await createLayoutEntry(linked(), EMPTY)).library;
    const { library } = unwrap(await createLayoutEntry(linked(), one));
    const archive = parseArchive(unwrap(await exportAllLayouts(library)).json);
    if (!archive) throw new Error('not an archive');

    const { library: after, result } = await importArchive(archive, library);

    expect(result).toMatchObject({ imported: 2, skipped: 0 });
    const copies = unwrap(await listDesigns()).filter((d) => d.id !== original.id);
    expect(copies.map((d) => d.name)).toEqual(['Pen tray']);
    const known = new Set(library.entries.map((entry) => entry.id));
    const imported = await Promise.all(
      after.entries
        .filter((entry) => !known.has(entry.id))
        .map((entry) => loadLayoutAsync(entry.id))
    );
    expect(imported.map((layout) => layout?.bins[0].linkedDesignId)).toEqual([
      copies[0].id,
      copies[0].id,
    ]);
  });
});
