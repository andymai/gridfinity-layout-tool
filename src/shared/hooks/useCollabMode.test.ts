import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useCollabMode, getCollabMode, resolveCollabMode } from '@/shared/hooks/useCollabMode';
import { useLibraryStore } from '@/core/store';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import type { CloudShareInfo, LayoutLibrary, LayoutEntry, Layout } from '@/core/types';
import { gridUnits, heightUnits, layoutId } from '@/core/types';

const TEST_LAYOUT_ID = layoutId('test-layout-123');
const TEST_SHARE_ID = 'share-abc-123';

function createTestEntry(cloudShare?: CloudShareInfo): LayoutEntry {
  return {
    id: TEST_LAYOUT_ID,
    name: 'Test Layout',
    createdAt: Date.now(),
    modifiedAt: Date.now(),
    preview: {
      drawerWidth: gridUnits(10),
      drawerDepth: gridUnits(8),
      drawerHeight: heightUnits(12),
      binCount: 0,
      layerCount: 1,
    },
    cloudShare,
  };
}

function createTestLibrary(cloudShare?: CloudShareInfo): LayoutLibrary {
  return {
    version: '1.0',
    activeLayoutId: TEST_LAYOUT_ID,
    settings: {},
    entries: [createTestEntry(cloudShare)],
  };
}

function createCloudShare(permission: 'view' | 'edit'): CloudShareInfo {
  return {
    id: TEST_SHARE_ID,
    deleteToken: 'delete-token',
    permission,
    sharedAt: Date.now(),
  };
}

describe('useCollabMode', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Reset stores to default state

    useLibraryStore.setState({
      library: createTestLibrary(),
      isLoaded: true,
    });

    useSharedPreviewStore.setState({
      sharedPreview: null,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('share modes', () => {
    it('returns non-collaborative mode for a local layout with no share', () => {
      const { result } = renderHook(() => useCollabMode());

      expect(result.current).toEqual({
        isCollaborative: false,
        canEdit: true,
        shareId: null,
      });
    });

    it('is collaborative with an edit share', () => {
      useLibraryStore.setState({
        library: createTestLibrary(createCloudShare('edit')),
      });

      const { result } = renderHook(() => useCollabMode());

      expect(result.current.isCollaborative).toBe(true);
      expect(result.current.canEdit).toBe(true);
    });
  });

  describe('shared preview mode', () => {
    it('returns collaborative mode when viewing shared layout with edit permission', () => {
      useSharedPreviewStore.setState({
        sharedPreview: {
          layout: {} as Layout,
          originalName: 'Test',
          authorName: null,
          cloudShareId: TEST_SHARE_ID,
          permission: 'edit',
        },
      });

      const { result } = renderHook(() => useCollabMode());

      expect(result.current).toEqual({
        isCollaborative: true,
        canEdit: true,
        shareId: TEST_SHARE_ID,
      });
    });

    it('returns non-collaborative mode when viewing shared layout with view permission', () => {
      useSharedPreviewStore.setState({
        sharedPreview: {
          layout: {} as Layout,
          originalName: 'Test',
          authorName: null,
          cloudShareId: TEST_SHARE_ID,
          permission: 'view',
        },
      });

      const { result } = renderHook(() => useCollabMode());

      expect(result.current).toEqual({
        isCollaborative: false,
        canEdit: false,
        shareId: TEST_SHARE_ID,
      });
    });

    it('shared preview takes precedence over local cloud share', () => {
      // Local layout has view permission cloud share
      useLibraryStore.setState({
        library: createTestLibrary(createCloudShare('view')),
      });

      // But shared preview has edit permission
      useSharedPreviewStore.setState({
        sharedPreview: {
          layout: {} as Layout,
          originalName: 'Test',
          authorName: null,
          cloudShareId: 'different-share-id',
          permission: 'edit',
        },
      });

      const { result } = renderHook(() => useCollabMode());

      // Should use shared preview's share ID, not local
      expect(result.current.shareId).toBe('different-share-id');
      expect(result.current.isCollaborative).toBe(true);
    });
  });

  describe('local cloud share', () => {
    it('returns collaborative mode when local layout has edit cloud share', () => {
      useLibraryStore.setState({
        library: createTestLibrary(createCloudShare('edit')),
      });

      const { result } = renderHook(() => useCollabMode());

      expect(result.current).toEqual({
        isCollaborative: true,
        canEdit: true,
        shareId: TEST_SHARE_ID,
      });
    });

    it('returns non-collaborative mode when local layout has view cloud share', () => {
      useLibraryStore.setState({
        library: createTestLibrary(createCloudShare('view')),
      });

      const { result } = renderHook(() => useCollabMode());

      expect(result.current).toEqual({
        isCollaborative: false,
        canEdit: false,
        shareId: TEST_SHARE_ID,
      });
    });

    it('returns non-collaborative when no cloud share exists', () => {
      useLibraryStore.setState({
        library: createTestLibrary(), // No cloud share
      });

      const { result } = renderHook(() => useCollabMode());

      expect(result.current).toEqual({
        isCollaborative: false,
        canEdit: true,
        shareId: null,
      });
    });
  });

  describe('reactivity', () => {
    beforeEach(() => {});

    it('updates when cloud share changes', () => {
      const { result, rerender } = renderHook(() => useCollabMode());

      // Initially no cloud share
      expect(result.current.isCollaborative).toBe(false);

      // Add cloud share
      useLibraryStore.setState({
        library: createTestLibrary(createCloudShare('edit')),
      });

      rerender();

      expect(result.current.isCollaborative).toBe(true);
    });

    it('updates when shared preview changes', () => {
      const { result, rerender } = renderHook(() => useCollabMode());

      // Initially no shared preview
      expect(result.current.isCollaborative).toBe(false);

      // Enter shared preview mode
      useSharedPreviewStore.setState({
        sharedPreview: {
          layout: {} as Layout,
          originalName: 'Test',
          authorName: null,
          cloudShareId: TEST_SHARE_ID,
          permission: 'edit',
        },
      });

      rerender();

      expect(result.current.isCollaborative).toBe(true);
      expect(result.current.shareId).toBe(TEST_SHARE_ID);
    });
  });
});

describe('getCollabMode', () => {
  beforeEach(() => {
    useLibraryStore.setState({
      library: createTestLibrary(),
      isLoaded: true,
    });

    useSharedPreviewStore.setState({
      sharedPreview: null,
    });
  });

  it('returns same result as hook for non-collaborative mode', () => {
    const result = getCollabMode();

    expect(result).toEqual({
      isCollaborative: false,
      canEdit: true,
      shareId: null,
    });
  });

  it('returns collaborative mode with an edit share', () => {
    useLibraryStore.setState({
      library: createTestLibrary(createCloudShare('edit')),
    });

    const result = getCollabMode();

    expect(result.isCollaborative).toBe(true);
    expect(result.canEdit).toBe(true);
    expect(result.shareId).toBe(TEST_SHARE_ID);
  });

  it('handles shared preview mode', () => {
    useSharedPreviewStore.setState({
      sharedPreview: {
        layout: {} as Layout,
        originalName: 'Test',
        authorName: null,
        cloudShareId: 'preview-share-id',
        permission: 'edit',
      },
    });

    const result = getCollabMode();

    expect(result.isCollaborative).toBe(true);
    expect(result.shareId).toBe('preview-share-id');
  });

  it('returns view-only mode for view permission', () => {
    useLibraryStore.setState({
      library: createTestLibrary(createCloudShare('view')),
    });

    const result = getCollabMode();

    expect(result.isCollaborative).toBe(false);
    expect(result.canEdit).toBe(false);
    expect(result.shareId).toBe(TEST_SHARE_ID);
  });
});

describe('resolveCollabMode', () => {
  it('lets a shared preview outrank the owner cloud share', () => {
    expect(
      resolveCollabMode(
        { cloudShareId: 'shared', permission: 'view' },
        { id: 'own', permission: 'edit' }
      )
    ).toEqual({ isCollaborative: false, canEdit: false, shareId: 'shared' });
  });

  it('connects only for edit permission on either source', () => {
    expect(resolveCollabMode({ cloudShareId: 's', permission: 'edit' }, null)).toEqual({
      isCollaborative: true,
      canEdit: true,
      shareId: 's',
    });
    expect(resolveCollabMode(null, { id: 'own', permission: 'view' })).toEqual({
      isCollaborative: false,
      canEdit: false,
      shareId: 'own',
    });
  });

  it('keeps a preview without a cloud share local, off the owner share of the layout behind it', () => {
    expect(resolveCollabMode({ cloudShareId: null }, { id: 'own', permission: 'edit' })).toEqual({
      isCollaborative: false,
      canEdit: true,
      shareId: null,
    });
  });

  it('is local and editable with neither', () => {
    expect(resolveCollabMode(null, undefined)).toEqual({
      isCollaborative: false,
      canEdit: true,
      shareId: null,
    });
  });
});
