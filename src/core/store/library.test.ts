import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  isStoredSave,
  createDefaultLibrary,
  setStoredLibrary,
  useLibraryStore,
} from '@/core/store/library';
import { CONSTRAINTS } from '@/core/constants';
import { resetAllStores, expectOk, expectErr } from '@/test/testUtils';
import type { LayoutLibrary, LayoutEntry, LayoutPreview } from '@/core/types';
import { layoutId, gridUnits, heightUnits } from '@/core/types';

// Helper to create test library with multiple entries (uses testUtils createTestLibrary as base)
function createTestLibraryWithEntries(entryCount: number): LayoutLibrary {
  const entries: LayoutEntry[] = [];
  for (let i = 0; i < entryCount; i++) {
    entries.push({
      id: layoutId(`layout-${i}`),
      name: `Test Layout ${i}`,
      createdAt: Date.now() - (entryCount - i) * 1000, // Older layouts have older timestamps
      modifiedAt: Date.now() - (entryCount - i) * 1000,
      preview: {
        drawerWidth: gridUnits(10),
        drawerDepth: gridUnits(8),
        drawerHeight: heightUnits(12),
        binCount: i,
        layerCount: 1,
        binMap: [],
      },
    });
  }

  return {
    version: '1.0',
    activeLayoutId: entries[0]?.id || layoutId(''),
    settings: {},
    entries,
  };
}

describe('library store', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('initLibrary', () => {
    it('sets the library and marks as loaded', () => {
      const testLibrary = createTestLibraryWithEntries(3);

      useLibraryStore.getState().initLibrary(testLibrary);

      const state = useLibraryStore.getState();
      expect(state.library).toEqual(testLibrary);
      expect(state.isLoaded).toBe(true);
    });

    it('overwrites existing library', () => {
      const library1 = createTestLibraryWithEntries(2);
      const library2 = createTestLibraryWithEntries(5);

      useLibraryStore.getState().initLibrary(library1);
      useLibraryStore.getState().initLibrary(library2);

      expect(useLibraryStore.getState().library.entries).toHaveLength(5);
    });
  });

  describe('createEntry', () => {
    it('creates a new entry with correct fields', () => {
      const preview: LayoutPreview = {
        drawerWidth: gridUnits(15),
        drawerDepth: gridUnits(12),
        drawerHeight: heightUnits(10),
        binCount: 5,
        layerCount: 2,
      };

      const entry = useLibraryStore
        .getState()
        .createEntry('New layout', layoutId('new-layout-id'), preview, 'Test Author');

      expect(entry.id).toBe('new-layout-id');
      expect(entry.name).toBe('New layout');
      expect(entry.author).toBe('Test Author');
      expect(entry.preview).toEqual(preview);
      expect(entry.createdAt).toBeGreaterThan(0);
      expect(entry.modifiedAt).toBeGreaterThan(0);
    });

    it('handles empty name', () => {
      const entry = useLibraryStore.getState().createEntry('', layoutId('empty-name-id'), {
        drawerWidth: gridUnits(10),
        drawerDepth: gridUnits(8),
        drawerHeight: heightUnits(12),
        binCount: 0,
        layerCount: 1,
      });

      expect(entry.name).toBe('');
      expect(entry.id).toBe('empty-name-id');
    });

    it('handles name with only whitespace', () => {
      const entry = useLibraryStore.getState().createEntry('   ', layoutId('whitespace-id'), {
        drawerWidth: gridUnits(10),
        drawerDepth: gridUnits(8),
        drawerHeight: heightUnits(12),
        binCount: 0,
        layerCount: 1,
      });

      // Should preserve whitespace (truncated to max length)
      expect(entry.name).toBe('   ');
    });

    it('handles undefined author (uses settings author)', () => {
      useLibraryStore.getState().setAuthorName('Settings Author');

      const entry = useLibraryStore.getState().createEntry(
        'Layout',
        layoutId('id'),
        {
          drawerWidth: gridUnits(10),
          drawerDepth: gridUnits(8),
          drawerHeight: heightUnits(12),
          binCount: 0,
          layerCount: 1,
        },
        undefined
      );

      expect(entry.author).toBe('Settings Author');
    });

    it('adds entry to the library', () => {
      const initialCount = useLibraryStore.getState().library.entries.length;

      useLibraryStore.getState().createEntry('New layout', layoutId('new-id'), {
        drawerWidth: gridUnits(10),
        drawerDepth: gridUnits(8),
        drawerHeight: heightUnits(12),
        binCount: 0,
        layerCount: 1,
      });

      expect(useLibraryStore.getState().library.entries).toHaveLength(initialCount + 1);
    });

    it('truncates name to max length', () => {
      const longName = 'A'.repeat(CONSTRAINTS.NAME_MAX_LENGTH + 20);

      const entry = useLibraryStore.getState().createEntry(longName, layoutId('id'), {
        drawerWidth: gridUnits(10),
        drawerDepth: gridUnits(8),
        drawerHeight: heightUnits(12),
        binCount: 0,
        layerCount: 1,
      });

      expect(entry.name).toHaveLength(CONSTRAINTS.NAME_MAX_LENGTH);
    });

    it('uses library author name if not provided', () => {
      useLibraryStore.getState().setAuthorName('Default Author');

      const entry = useLibraryStore.getState().createEntry('Layout', layoutId('id'), {
        drawerWidth: gridUnits(10),
        drawerDepth: gridUnits(8),
        drawerHeight: heightUnits(12),
        binCount: 0,
        layerCount: 1,
      });

      expect(entry.author).toBe('Default Author');
    });
  });

  describe('deleteEntry', () => {
    beforeEach(() => {
      useLibraryStore.setState({
        library: createTestLibraryWithEntries(3),
        isLoaded: true,
      });
    });

    it('returns Ok when deleting an entry', () => {
      const result = useLibraryStore.getState().deleteEntry(layoutId('layout-1'));

      expectOk(result);
      expect(useLibraryStore.getState().library.entries).toHaveLength(2);
      expect(useLibraryStore.getState().getEntry(layoutId('layout-1'))).toBeUndefined();
    });

    it('returns Err with LAYOUT_LAST_ENTITY when deleting the only entry', () => {
      useLibraryStore.setState({
        library: createTestLibraryWithEntries(1),
        isLoaded: true,
      });

      const result = useLibraryStore.getState().deleteEntry(layoutId('layout-0'));

      const error = expectErr(result);
      expect(error.code).toBe('LAYOUT_LAST_ENTITY');
      expect(error.kind).toBe('LayoutError');
      if (error.code === 'LAYOUT_LAST_ENTITY') {
        expect(error.entityType).toBe('layout');
      } else {
        throw new Error('Expected LAYOUT_LAST_ENTITY error');
      }
      expect(useLibraryStore.getState().library.entries).toHaveLength(1);
    });

    it('switches activeLayoutId if deleting active layout', () => {
      useLibraryStore.setState((state) => {
        state.library.activeLayoutId = layoutId('layout-1');
      });

      const result = useLibraryStore.getState().deleteEntry(layoutId('layout-1'));

      expectOk(result);
      expect(useLibraryStore.getState().library.activeLayoutId).toBe('layout-0');
    });

    it('does not change activeLayoutId if deleting inactive layout', () => {
      useLibraryStore.setState((state) => {
        state.library.activeLayoutId = layoutId('layout-0');
      });

      const result = useLibraryStore.getState().deleteEntry(layoutId('layout-2'));

      expectOk(result);
      expect(useLibraryStore.getState().library.activeLayoutId).toBe('layout-0');
    });
  });

  describe('updateEntry', () => {
    beforeEach(() => {
      useLibraryStore.setState({
        library: createTestLibraryWithEntries(3),
        isLoaded: true,
      });
    });

    it('updates entry name', () => {
      useLibraryStore.getState().updateEntry(layoutId('layout-0'), { name: 'Updated Name' });

      expect(useLibraryStore.getState().getEntry(layoutId('layout-0'))?.name).toBe('Updated Name');
    });

    it('truncates updated name to max length', () => {
      const longName = 'B'.repeat(CONSTRAINTS.NAME_MAX_LENGTH + 10);

      useLibraryStore.getState().updateEntry(layoutId('layout-0'), { name: longName });

      expect(useLibraryStore.getState().getEntry(layoutId('layout-0'))?.name).toHaveLength(
        CONSTRAINTS.NAME_MAX_LENGTH
      );
    });

    it('updates modifiedAt', () => {
      const newTime = Date.now() + 10000;

      useLibraryStore.getState().updateEntry(layoutId('layout-0'), { modifiedAt: newTime });

      expect(useLibraryStore.getState().getEntry(layoutId('layout-0'))?.modifiedAt).toBe(newTime);
    });

    it('updates preview', () => {
      const newPreview: LayoutPreview = {
        drawerWidth: gridUnits(20),
        drawerDepth: gridUnits(15),
        drawerHeight: heightUnits(10),
        binCount: 50,
        layerCount: 5,
      };

      useLibraryStore.getState().updateEntry(layoutId('layout-0'), { preview: newPreview });

      expect(useLibraryStore.getState().getEntry(layoutId('layout-0'))?.preview).toEqual(
        newPreview
      );
    });

    it('updates author', () => {
      useLibraryStore.getState().updateEntry(layoutId('layout-0'), { author: 'New Author' });

      expect(useLibraryStore.getState().getEntry(layoutId('layout-0'))?.author).toBe('New Author');
    });

    it('updates forkedFrom', () => {
      useLibraryStore.getState().updateEntry(layoutId('layout-0'), {
        forkedFrom: { name: 'Original Layout', author: 'Original Author' },
      });

      const entry = useLibraryStore.getState().getEntry(layoutId('layout-0'));
      expect(entry?.forkedFrom).toEqual({ name: 'Original Layout', author: 'Original Author' });
    });

    it('does nothing for non-existent entry', () => {
      const entriesBefore = [...useLibraryStore.getState().library.entries];

      useLibraryStore.getState().updateEntry(layoutId('non-existent'), { name: 'Whatever' });

      expect(useLibraryStore.getState().library.entries).toEqual(entriesBefore);
    });
  });

  describe('duplicateEntry', () => {
    beforeEach(() => {
      useLibraryStore.setState({
        library: createTestLibraryWithEntries(3),
        isLoaded: true,
      });
    });

    it('creates a copy with (copy) suffix', () => {
      const source = useLibraryStore.getState().getEntry(layoutId('layout-0'))!;

      const duplicate = useLibraryStore.getState().duplicateEntry(source, layoutId('new-copy-id'));

      expect(duplicate.id).toBe('new-copy-id');
      expect(duplicate.name).toBe('Test Layout 0 (copy)');
    });

    it('copies preview data', () => {
      const source = useLibraryStore.getState().getEntry(layoutId('layout-0'))!;

      const duplicate = useLibraryStore.getState().duplicateEntry(source, layoutId('new-copy-id'));

      expect(duplicate.preview).toEqual(source.preview);
    });

    it('sets new timestamps', () => {
      const source = useLibraryStore.getState().getEntry(layoutId('layout-0'))!;
      const before = Date.now();

      const duplicate = useLibraryStore.getState().duplicateEntry(source, layoutId('new-copy-id'));

      expect(duplicate.createdAt).toBeGreaterThanOrEqual(before);
      expect(duplicate.modifiedAt).toBeGreaterThanOrEqual(before);
    });

    it('adds duplicate to library', () => {
      const source = useLibraryStore.getState().getEntry(layoutId('layout-0'))!;
      const countBefore = useLibraryStore.getState().library.entries.length;

      useLibraryStore.getState().duplicateEntry(source, layoutId('new-copy-id'));

      expect(useLibraryStore.getState().library.entries).toHaveLength(countBefore + 1);
    });

    it('truncates name if source name + (copy) exceeds max length', () => {
      // Set up a source with a very long name
      useLibraryStore.getState().updateEntry(layoutId('layout-0'), {
        name: 'A'.repeat(CONSTRAINTS.NAME_MAX_LENGTH - 2),
      });

      const source = useLibraryStore.getState().getEntry(layoutId('layout-0'))!;
      const duplicate = useLibraryStore.getState().duplicateEntry(source, layoutId('new-copy-id'));

      expect(duplicate.name.length).toBeLessThanOrEqual(CONSTRAINTS.NAME_MAX_LENGTH);
    });

    it('creates independent preview copy (not shared reference)', () => {
      const source = useLibraryStore.getState().getEntry(layoutId('layout-0'))!;

      const duplicate = useLibraryStore.getState().duplicateEntry(source, layoutId('copy-id'));

      // The duplicate preview should be a copy, not the same reference
      expect(duplicate.preview).not.toBe(source.preview);
      expect(duplicate.preview).toEqual(source.preview);

      // Verify preview data is correctly copied
      expect(duplicate.preview.binCount).toBe(source.preview.binCount);
      expect(duplicate.preview.drawerWidth).toBe(source.preview.drawerWidth);
    });

    it('does not copy forkedFrom from source', () => {
      useLibraryStore.getState().updateEntry(layoutId('layout-0'), {
        forkedFrom: { name: 'Original', author: 'Someone' },
      });

      const source = useLibraryStore.getState().getEntry(layoutId('layout-0'))!;
      const duplicate = useLibraryStore.getState().duplicateEntry(source, layoutId('copy-id'));

      expect(duplicate.forkedFrom).toBeUndefined();
    });
  });

  describe('getEntry', () => {
    beforeEach(() => {
      useLibraryStore.setState({
        library: createTestLibraryWithEntries(3),
        isLoaded: true,
      });
    });

    it('returns entry by id', () => {
      const entry = useLibraryStore.getState().getEntry(layoutId('layout-0'));

      expect(entry).toBeDefined();
      expect(entry?.id).toBe('layout-0');
    });

    it('returns undefined for non-existent id', () => {
      const entry = useLibraryStore.getState().getEntry(layoutId('non-existent'));

      expect(entry).toBeUndefined();
    });
  });

  describe('getRecentEntries', () => {
    beforeEach(() => {
      // Create library with known modification times
      const library = createTestLibraryWithEntries(5);
      library.entries[0].modifiedAt = 1000;
      library.entries[1].modifiedAt = 5000;
      library.entries[2].modifiedAt = 3000;
      library.entries[3].modifiedAt = 4000;
      library.entries[4].modifiedAt = 2000;

      useLibraryStore.setState({ library, isLoaded: true });
    });

    it('returns entries sorted by modifiedAt descending', () => {
      const recent = useLibraryStore.getState().getRecentEntries(5);

      expect(recent[0].modifiedAt).toBe(5000);
      expect(recent[1].modifiedAt).toBe(4000);
      expect(recent[2].modifiedAt).toBe(3000);
      expect(recent[3].modifiedAt).toBe(2000);
      expect(recent[4].modifiedAt).toBe(1000);
    });

    it('sorts a found layout by its creation', () => {
      const { library } = useLibraryStore.getState();
      const found = { ...library.entries[0], createdAt: 6000, modifiedAt: 1 };
      useLibraryStore.setState({
        library: { ...library, entries: [...library.entries.slice(1), found] },
      });

      expect(useLibraryStore.getState().getRecentEntries(1)).toEqual([found]);
    });

    it('limits to requested count', () => {
      const recent = useLibraryStore.getState().getRecentEntries(3);

      expect(recent).toHaveLength(3);
      expect(recent[0].modifiedAt).toBe(5000);
    });

    it('returns all if count exceeds entries', () => {
      const recent = useLibraryStore.getState().getRecentEntries(10);

      expect(recent).toHaveLength(5);
    });

    it('returns empty array when count is 0', () => {
      const recent = useLibraryStore.getState().getRecentEntries(0);

      expect(recent).toHaveLength(0);
    });

    it('returns empty array when no entries exist', () => {
      useLibraryStore.setState({
        library: { ...createTestLibraryWithEntries(0), entries: [] },
        isLoaded: true,
      });

      const recent = useLibraryStore.getState().getRecentEntries(5);

      expect(recent).toHaveLength(0);
    });
  });

  describe('setActiveLayoutId', () => {
    it('updates the active layout id', () => {
      useLibraryStore.setState({
        library: createTestLibraryWithEntries(3),
        isLoaded: true,
      });

      useLibraryStore.getState().setActiveLayoutId(layoutId('layout-2'));

      expect(useLibraryStore.getState().library.activeLayoutId).toBe('layout-2');
    });
  });

  describe('setAuthorName', () => {
    it('sets the author name in settings', () => {
      useLibraryStore.getState().setAuthorName('Test Author');

      expect(useLibraryStore.getState().library.settings.authorName).toBe('Test Author');
    });

    it('truncates author name to max length', () => {
      const longName = 'C'.repeat(CONSTRAINTS.NAME_MAX_LENGTH + 20);

      useLibraryStore.getState().setAuthorName(longName);

      expect(useLibraryStore.getState().library.settings.authorName).toHaveLength(
        CONSTRAINTS.NAME_MAX_LENGTH
      );
    });
  });
});

describe('clearCloudShare', () => {
  beforeEach(() => {
    const library = createTestLibraryWithEntries(2);
    library.entries[0].cloudShare = {
      id: 'share-123',
      deleteToken: 'token-456',
      permission: 'edit',
      sharedAt: Date.now(),
    };
    useLibraryStore.setState({ library, isLoaded: true });
  });

  it('clears cloud share from entry', () => {
    expect(useLibraryStore.getState().getEntry(layoutId('layout-0'))?.cloudShare).toBeDefined();

    useLibraryStore.getState().clearCloudShare(layoutId('layout-0'));

    expect(useLibraryStore.getState().getEntry(layoutId('layout-0'))?.cloudShare).toBeUndefined();
  });

  it('does nothing for non-existent entry', () => {
    const entriesBefore = useLibraryStore.getState().library.entries.length;

    useLibraryStore.getState().clearCloudShare(layoutId('non-existent'));

    expect(useLibraryStore.getState().library.entries.length).toBe(entriesBefore);
  });

  it('does nothing for entry without cloud share', () => {
    // layout-1 has no cloud share
    useLibraryStore.getState().clearCloudShare(layoutId('layout-1'));

    // Should not throw or change anything
    expect(useLibraryStore.getState().getEntry(layoutId('layout-1'))?.cloudShare).toBeUndefined();
  });
});

describe('setCloudShare', () => {
  it('sets cloudShare on the entry', () => {
    const store = useLibraryStore.getState();
    const preview: LayoutPreview = {
      drawerWidth: gridUnits(10),
      drawerDepth: gridUnits(8),
      drawerHeight: heightUnits(12),
      binCount: 0,
      layerCount: 1,
    };
    const entry = store.createEntry('Test', layoutId('layout-1'), preview);
    const share = {
      id: 'share-1',
      deleteToken: 'token-1',
      permission: 'view' as const,
      sharedAt: Date.now(),
    };

    store.setCloudShare(entry.id, share);

    expect(useLibraryStore.getState().getEntry(entry.id)?.cloudShare).toEqual(share);
  });
});

describe('createDefaultLibrary', () => {
  it('creates a library with single entry', () => {
    const library = createDefaultLibrary(layoutId('test-id'), 'Test Layout');

    expect(library.version).toBe('1.0');
    expect(library.activeLayoutId).toBe('test-id');
    expect(library.entries).toHaveLength(1);
    expect(library.entries[0].id).toBe('test-id');
    expect(library.entries[0].name).toBe('Test Layout');
  });

  it('includes default preview', () => {
    const library = createDefaultLibrary(layoutId('test-id'), 'Test Layout');

    expect(library.entries[0].preview).toEqual({
      drawerWidth: gridUnits(10),
      drawerDepth: gridUnits(8),
      drawerHeight: heightUnits(12),
      binCount: 0,
      layerCount: 1,
    });
  });

  it('sets timestamps', () => {
    const before = Date.now();
    const library = createDefaultLibrary(layoutId('test-id'), 'Test Layout');
    const after = Date.now();

    expect(library.entries[0].createdAt).toBeGreaterThanOrEqual(before);
    expect(library.entries[0].createdAt).toBeLessThanOrEqual(after);
  });
});

describe('setStoredLibrary', () => {
  it('names what comes from storage to the subscribers of that call only', () => {
    const seen: boolean[][] = [];
    const changes = [
      { kind: 'put', id: 'layout-0' },
      { kind: 'put', id: 'layout-1' },
      { kind: 'delete', id: 'layout-1' },
    ] as const;
    const stop = useLibraryStore.subscribe(() => {
      seen.push(changes.map(isStoredSave));
    });
    const library = createTestLibraryWithEntries(2);

    setStoredLibrary(library);
    setStoredLibrary({ ...library }, (id) => id === 'layout-0');
    useLibraryStore.getState().setLibrary({ ...library });
    stop();

    expect(seen).toEqual([
      [true, true, false],
      [false, true, false],
      [false, false, false],
    ]);
    expect(isStoredSave(changes[0])).toBe(false);
  });

  it('ends with the call also when a subscriber throws', () => {
    const stop = useLibraryStore.subscribe(() => {
      throw new Error('subscriber');
    });

    expect(() => setStoredLibrary(createTestLibraryWithEntries(1))).toThrow('subscriber');
    stop();

    expect(isStoredSave({ kind: 'put', id: 'layout-0' })).toBe(false);
  });
});
