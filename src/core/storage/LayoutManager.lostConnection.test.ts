import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createLayoutEntry, saveLayoutWithMetadata } from './LayoutManager';
import { loadLayoutAsync } from './LayoutService';
import { clearAllData, openLayoutDatabase } from './backends/indexedDB';
import { LAYOUT_DB_NAME, LAYOUTS_STORE } from './storageKeys';
import { createDefaultLayout } from '@/core/constants';
import { captureException } from '@/shared/analytics/posthog/eventsErrors';
import { breakConnection, breakDatabase, installIndexedDbFaults } from '@/test/indexedDbFaults';
import { expectErr, expectOk } from '@/test/testUtils';
import type { Layout, LayoutLibrary } from '@/core/types';

vi.mock('@/shared/analytics/posthog/eventsErrors', () => ({ captureException: vi.fn() }));

const EMPTY: LayoutLibrary = {
  version: '1.0',
  activeLayoutId: '' as LayoutLibrary['activeLayoutId'],
  settings: {},
  entries: [],
};

function named(name: string): Layout {
  const layout = createDefaultLayout();
  layout.name = name;
  return layout;
}

describe('a layout save on a lost IndexedDB connection', () => {
  let uninstallFaults: () => void = () => undefined;
  const unhandled = vi.fn();

  beforeEach(async () => {
    await clearAllData();
    uninstallFaults = installIndexedDbFaults();
    vi.mocked(captureException).mockClear();
    unhandled.mockClear();
    process.on('unhandledRejection', unhandled);
  });

  afterEach(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    process.off('unhandledRejection', unhandled);
    uninstallFaults();
  });

  it('saves on a new connection', async () => {
    const created = expectOk(await createLayoutEntry(named('Drawer'), EMPTY, { activate: true }));
    breakConnection(await openLayoutDatabase(), LAYOUTS_STORE);

    const saved = expectOk(
      await saveLayoutWithMetadata(
        created.layoutId,
        { ...created.layout, name: 'Edited' },
        created.library
      )
    );

    expect(saved.entry.name).toBe('Edited');
    expect((await loadLayoutAsync(created.layoutId))?.name).toBe('Edited');
    await vi.waitFor(() =>
      expect(captureException).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'UnknownError' }),
        expect.objectContaining({ idb_database: LAYOUT_DB_NAME, idb_retry: 'recovered' })
      )
    );
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('returns a storage error when the new connection fails too', async () => {
    const created = expectOk(await createLayoutEntry(named('Drawer'), EMPTY, { activate: true }));
    breakDatabase(LAYOUT_DB_NAME);

    const failed = expectErr(
      await saveLayoutWithMetadata(
        created.layoutId,
        { ...created.layout, name: 'Edited' },
        created.library
      )
    );

    expect(failed.code).toBe('STORAGE_UNAVAILABLE');
    await vi.waitFor(() =>
      expect(captureException).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'UnknownError' }),
        expect.objectContaining({ idb_database: LAYOUT_DB_NAME, idb_retry: 'failed' })
      )
    );
    uninstallFaults();
    expect((await loadLayoutAsync(created.layoutId))?.name).toBe('Drawer');
    expect(unhandled).not.toHaveBeenCalled();
  });
});
