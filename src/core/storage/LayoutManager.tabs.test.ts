import { describe, it, expect, beforeEach } from 'vitest';
import { createLayoutEntry, saveLayoutWithMetadata } from './LayoutManager';
import { loadLayoutAsync, loadLibraryAsync } from './LayoutService';
import { clearAllData } from './backends/indexedDB';
import { createDefaultLayout } from '@/core/constants';
import { expectErr, expectOk } from '@/test/testUtils';
import type { Layout, LayoutLibrary } from '@/core/types';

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

/** Each tab holds its own library and layout, as two pages do. */
async function twoTabsOn(name: string) {
  const created = expectOk(await createLayoutEntry(named(name), EMPTY, { activate: true }));
  const id = created.layoutId;
  const opened = await loadLayoutAsync(id);
  if (!opened) throw new Error('the created layout is not in storage');
  return {
    id,
    a: { library: created.library, layout: opened },
    b: { library: created.library, layout: opened },
  };
}

describe('two tabs that save one layout', () => {
  beforeEach(async () => {
    await clearAllData();
  });

  it('refuses a save from a tab whose copy is older than the stored save', async () => {
    const { id, a, b } = await twoTabsOn('Drawer');

    const savedA = expectOk(
      await saveLayoutWithMetadata(id, { ...a.layout, name: 'Edited in A' }, a.library)
    );
    expect(savedA.entry.name).toBe('Edited in A');

    const refused = expectErr(
      await saveLayoutWithMetadata(id, { ...b.layout, name: 'Edited in B' }, b.library)
    );

    expect(refused.code).toBe('STORAGE_NEWER_COPY');
    expect((await loadLayoutAsync(id))?.name).toBe('Edited in A');
    const stored = await loadLibraryAsync();
    expect(stored?.entries.find((e) => e.id === id)?.modifiedAt).toBe(savedA.entry.modifiedAt);
  });

  it('saves from a tab that holds the stored save', async () => {
    const { id, a } = await twoTabsOn('Drawer');
    const first = expectOk(
      await saveLayoutWithMetadata(id, { ...a.layout, name: 'First' }, a.library)
    );

    const second = expectOk(
      await saveLayoutWithMetadata(id, { ...a.layout, name: 'Second' }, first.library)
    );

    expect(second.entry.modifiedAt).toBeGreaterThan(first.entry.modifiedAt);
    expect((await loadLayoutAsync(id))?.name).toBe('Second');
  });
});
