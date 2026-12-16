import { describe, it, expect } from 'vitest';
import { expectOk, expectErr } from '@/test/testUtils';
import { findLibraryEntry, updateLibraryEntryAtIndex } from './libraryUtils';
import type { LayoutEntry, LayoutLibrary } from '@/core/types';
import { layoutId, gridUnits, heightUnits } from '@/core/types';

const createMockEntry = (id: string, name: string): LayoutEntry => ({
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
});

const createMockLibrary = (entries: LayoutEntry[]): LayoutLibrary => ({
  version: '1.0',
  activeLayoutId: entries[0]?.id ?? layoutId('none'),
  settings: {},
  entries,
});

describe('libraryUtils', () => {
  describe('findLibraryEntry', () => {
    it('finds existing entry', () => {
      const entries = [
        createMockEntry('layout-1', 'First'),
        createMockEntry('layout-2', 'Second'),
        createMockEntry('layout-3', 'Third'),
      ];
      const library = createMockLibrary(entries);

      const result = findLibraryEntry(library, 'layout-2');

      expect(result).not.toBeNull();
      expect(result?.entry.id).toBe('layout-2');
      expect(result?.entry.name).toBe('Second');
      expect(result?.index).toBe(1);
    });

    it('returns null for non-existent entry', () => {
      const library = createMockLibrary([createMockEntry('layout-1', 'First')]);

      const result = findLibraryEntry(library, 'layout-999');

      expect(result).toBeNull();
    });

    it('returns null for empty library', () => {
      const library = createMockLibrary([]);

      const result = findLibraryEntry(library, 'any-id');

      expect(result).toBeNull();
    });
  });

  describe('updateLibraryEntryAtIndex', () => {
    it('updates entry at specified index', () => {
      const entries = [createMockEntry('layout-1', 'First'), createMockEntry('layout-2', 'Second')];
      const library = createMockLibrary(entries);

      const result = updateLibraryEntryAtIndex(library, 1, { name: 'Updated' });

      expect(result.entries[0].name).toBe('First');
      expect(result.entries[1].name).toBe('Updated');
      expect(result.entries[1].id).toBe('layout-2'); // ID preserved
    });

    it('does not mutate original library', () => {
      const entries = [createMockEntry('layout-1', 'Original')];
      const library = createMockLibrary(entries);

      const result = updateLibraryEntryAtIndex(library, 0, { name: 'Updated' });

      expect(library.entries[0].name).toBe('Original');
      expect(result.entries[0].name).toBe('Updated');
    });

    it('can update multiple fields', () => {
      const entries = [createMockEntry('layout-1', 'First')];
      const library = createMockLibrary(entries);
      const now = Date.now();

      const result = updateLibraryEntryAtIndex(library, 0, {
        name: 'Updated',
        modifiedAt: now,
      });

      expect(result.entries[0].name).toBe('Updated');
      expect(result.entries[0].modifiedAt).toBe(now);
    });
  });
});
