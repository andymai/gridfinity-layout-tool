import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type * as Storage from '@/core/storage';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MobileLayoutsPanel } from '@/shell/Mobile/MobileLayoutsPanel';
import { useLibraryStore } from '@/core/store/library';
import { useLabsStore } from '@/core/store';
import { useLayoutStore } from '@/core/store/layout';
import { useMobileStore } from '@/core/store/mobile';
import { useInteractionStore } from '@/core/store/interaction';
import { createDefaultLayout } from '@/core/constants';
import * as storage from '@/core/storage';
import * as cloudShareHook from '@/features/cloud-share/hooks/useCloudShare';
import type { LayoutLibrary, LayoutEntry, LayoutId } from '@/core/types';
import { gridUnits, heightUnits, layoutId as toLayoutId } from '@/core/types';

// Mock the storage module
vi.mock('@/core/storage', async (importOriginal) => {
  // The folder helpers are pure and run for real; everything that touches
  // storage stays mocked below.
  const actual = await importOriginal<typeof Storage>();
  const mockPreview = {
    drawerWidth: 10,
    drawerDepth: 8,
    drawerHeight: 12,
    binCount: 0,
    layerCount: 1,
    binMap: [],
  };

  return {
    ...actual,
    // Storage functions
    saveLayoutSync: vi.fn(),
    saveLayoutAsync: vi.fn().mockResolvedValue(undefined),
    loadLayoutSync: vi.fn(),
    loadLayoutAsync: vi.fn(),
    deleteLayoutSync: vi.fn(),
    saveLibrary: vi.fn().mockResolvedValue({ ok: true, value: undefined }),
    saveLibraryOverStored: vi.fn(
      (library: LayoutLibrary, change: (current: LayoutLibrary) => LayoutLibrary = (c) => c) =>
        Promise.resolve({ ok: true, value: change(library) })
    ),
    changeStoredLibrary: vi.fn(
      (library: LayoutLibrary, change: (current: LayoutLibrary) => unknown) =>
        Promise.resolve(change(library))
    ),
    computeLayoutPreview: vi.fn(() => mockPreview),
    getLayoutStorageKey: vi.fn((id: string) => `gridfinity-layout-${id}`),
    generateShareableURL: vi.fn(() => 'https://example.com/share'),
    copyToClipboard: vi.fn().mockResolvedValue(true),
    downloadLayoutAsFile: vi.fn(() => Promise.resolve({ ok: true as const, value: undefined })),

    // Atomic functions used by useLayoutSwitcher
    saveLayoutWithMetadata: vi
      .fn()
      .mockImplementation(
        (layoutId: string, _layout: unknown, library: { entries: Array<{ id: string }> }) => {
          const entry = library.entries.find((e: { id: string }) => e.id === layoutId);
          if (!entry) {
            return Promise.resolve({ ok: false, error: { code: 'STORAGE_NOT_FOUND' } });
          }
          return Promise.resolve({
            ok: true,
            value: {
              layoutId,
              entry: { ...entry, modifiedAt: Date.now(), preview: mockPreview },
              library,
            },
          });
        }
      ),
    createLayoutEntry: vi
      .fn()
      .mockImplementation((layout: { name: string }, library: { entries: unknown[] }) => {
        const layoutId = 'new-layout-id';
        const entry = {
          id: layoutId,
          name: layout.name,
          createdAt: Date.now(),
          modifiedAt: Date.now(),
          preview: mockPreview,
        };
        return Promise.resolve({
          ok: true,
          value: {
            layoutId,
            entry,
            library: { ...library, entries: [...library.entries, entry], activeLayoutId: layoutId },
            layout,
          },
        });
      }),
    deleteLayoutWithEntry: vi
      .fn()
      .mockImplementation(
        (layoutId: string, library: { entries: Array<{ id: string }>; activeLayoutId: string }) => {
          const remainingEntries = library.entries.filter((e: { id: string }) => e.id !== layoutId);
          const newActiveId =
            library.activeLayoutId === layoutId ? remainingEntries[0]?.id : undefined;
          return Promise.resolve({
            ok: true,
            value: {
              library: { ...library, entries: remainingEntries },
              newActiveId,
            },
          });
        }
      ),
    duplicateLayoutEntry: vi
      .fn()
      .mockImplementation(
        (sourceId: string, library: { entries: Array<{ id: string; name: string }> }) => {
          const sourceEntry = library.entries.find((e: { id: string }) => e.id === sourceId);
          if (!sourceEntry) {
            return Promise.resolve({ ok: false, error: { code: 'STORAGE_NOT_FOUND' } });
          }
          const layoutId = 'duplicated-layout-id';
          const newEntry = {
            id: layoutId,
            name: `${sourceEntry.name} (copy)`,
            createdAt: Date.now(),
            modifiedAt: Date.now(),
            preview: mockPreview,
          };
          return Promise.resolve({
            ok: true,
            value: {
              layoutId,
              entry: newEntry,
              library: { ...library, entries: [...library.entries, newEntry] },
              layout: {
                name: newEntry.name,
                layers: [{ id: 'layer-1' }],
                categories: [{ id: 'cat-1' }],
              },
            },
          });
        }
      ),
    switchActiveLayout: vi
      .fn()
      .mockImplementation(
        (_unsaved: unknown, toId: string, library: { entries: Array<{ id: string }> }) => {
          const targetEntry = library.entries.find((e: { id: string }) => e.id === toId);
          if (!targetEntry) {
            return Promise.resolve({ ok: false, error: { code: 'STORAGE_NOT_FOUND' } });
          }
          return Promise.resolve({
            ok: true,
            value: {
              library: { ...library, activeLayoutId: toId },
              targetLayout: {
                name: 'Target Layout',
                layers: [{ id: 'layer-1' }],
                categories: [{ id: 'cat-1' }],
              },
              targetEntry,
            },
          });
        }
      ),
    renameLayoutEntry: vi
      .fn()
      .mockImplementation(
        (
          layoutId: string,
          newName: string,
          library: { entries: Array<{ id: string; name: string }> }
        ) => {
          const updatedEntries = library.entries.map((e: { id: string; name: string }) =>
            e.id === layoutId ? { ...e, name: newName, modifiedAt: Date.now() } : e
          );
          return {
            ok: true,
            value: { library: { ...library, entries: updatedEntries }, renamed: true },
          };
        }
      ),
    computePreview: vi.fn(() => mockPreview),
    getSharedLayoutFromURL: vi.fn(() => null),
    getCloudShareIdFromURL: vi.fn(() => null),
  };
});

vi.mock('@/shared/utils/validation', async () => {
  const actual = await vi.importActual('@/shared/utils/validation');
  return {
    ...actual,
    validateLayoutIntegrity: vi.fn(() => ({ valid: true })),
  };
});

const TEST_LAYOUT_ID = toLayoutId('test-layout-id');
const SECOND_LAYOUT_ID = toLayoutId('second-layout-id');

function createTestEntry(id: LayoutId, name: string, modifiedAt?: number): LayoutEntry {
  return {
    id,
    name,
    createdAt: Date.now() - 10000,
    modifiedAt: modifiedAt || Date.now(),
    preview: {
      drawerWidth: gridUnits(10),
      drawerDepth: gridUnits(8),
      drawerHeight: heightUnits(12),
      binCount: 5,
      layerCount: 2,
    },
  };
}

function createTestLibrary(entries: LayoutEntry[]): LayoutLibrary {
  return {
    version: '1.0',
    activeLayoutId: entries[0]?.id ?? toLayoutId(''),
    settings: {},
    entries,
  };
}

describe('MobileLayoutsPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    const defaultLayout = createDefaultLayout();
    useLayoutStore.setState({
      layout: defaultLayout,
      activeLayoutId: TEST_LAYOUT_ID,
    });

    useLibraryStore.setState({
      library: createTestLibrary([
        createTestEntry(TEST_LAYOUT_ID, 'Test Layout'),
        createTestEntry(SECOND_LAYOUT_ID, 'Second Layout'),
      ]),
      isLoaded: true,
    });

    useMobileStore.setState({
      activeMobilePanel: 'layouts',
    });
    useInteractionStore.setState({
      liveMessage: null,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('rendering', () => {
    it('renders layout count', () => {
      render(<MobileLayoutsPanel />);
      expect(screen.getByText('2 layouts')).toBeInTheDocument();
    });

    it('tracks the finger from where it touched down and snaps open on release', () => {
      render(<MobileLayoutsPanel />);
      const row = screen.getByText('Second Layout').closest('button')?.parentElement;
      if (!row) throw new Error('row not rendered');
      const offset = () => Number(/translateX\((-?\d+)px\)/.exec(row.style.transform)?.[1]);
      fireEvent.touchStart(row, { touches: [{ clientX: 300 }] });
      fireEvent.touchMove(row, { touches: [{ clientX: 180 }] });
      expect(offset()).toBe(-120);
      fireEvent.touchEnd(row);
      expect(offset()).toBeLessThan(-120);
    });

    it('renders all layouts', () => {
      render(<MobileLayoutsPanel />);
      expect(screen.getByText('Test Layout')).toBeInTheDocument();
      expect(screen.getByText('Second Layout')).toBeInTheDocument();
    });

    it('sorts a found layout by the date that it shows', () => {
      useLibraryStore.setState({
        library: createTestLibrary([
          createTestEntry(TEST_LAYOUT_ID, 'Test Layout'),
          createTestEntry(SECOND_LAYOUT_ID, 'Older drawer', Date.now() - 60_000),
          createTestEntry(toLayoutId('found'), 'Found drawer', 1),
        ]),
      });
      render(<MobileLayoutsPanel />);
      const names = screen.getAllByText(/^(Found|Older) drawer$/).map((name) => name.textContent);
      expect(names).toEqual(['Found drawer', 'Older drawer']);
    });

    it('shows active badge on current layout', () => {
      render(<MobileLayoutsPanel />);
      expect(screen.getByText('Active')).toBeInTheDocument();
    });

    it('renders preview info for each layout', () => {
      render(<MobileLayoutsPanel />);
      // Should show dimensions
      expect(screen.getAllByText('10×8').length).toBeGreaterThan(0);
      // Should show bin count
      expect(screen.getAllByText('5 bins').length).toBeGreaterThan(0);
    });

    it('renders create new button', () => {
      render(<MobileLayoutsPanel />);
      expect(screen.getByRole('button', { name: /new layout/i })).toBeInTheDocument();
    });
  });

  describe('layout selection', () => {
    it('switches to selected layout', async () => {
      vi.mocked(storage.loadLayoutAsync).mockResolvedValue(createDefaultLayout());

      render(<MobileLayoutsPanel />);

      const secondLayout = screen.getByText('Second Layout');
      act(() => {
        fireEvent.click(secondLayout);
      });

      await waitFor(() => {
        expect(useLayoutStore.getState().activeLayoutId).toBe(SECOND_LAYOUT_ID);
      });
    });

    it('closes panel after switching', async () => {
      vi.mocked(storage.loadLayoutAsync).mockResolvedValue(createDefaultLayout());

      render(<MobileLayoutsPanel />);

      act(() => {
        fireEvent.click(screen.getByText('Second Layout'));
      });

      await waitFor(() => {
        expect(useMobileStore.getState().activeMobilePanel).toBeNull();
      });
    });

    it('does not switch when clicking active layout', () => {
      render(<MobileLayoutsPanel />);

      const closePanelBefore = useMobileStore.getState().activeMobilePanel;

      act(() => {
        fireEvent.click(screen.getByText('Test Layout'));
      });

      // Panel should still be open (not closed by switch)
      expect(useMobileStore.getState().activeMobilePanel).toBe(closePanelBefore);
    });
  });

  describe('create new layout', () => {
    it('creates new layout when clicking button', async () => {
      const entriesBefore = useLibraryStore.getState().library.entries.length;

      render(<MobileLayoutsPanel />);

      act(() => {
        fireEvent.click(screen.getByRole('button', { name: /new layout/i }));
      });

      await waitFor(() => {
        expect(useLibraryStore.getState().library.entries.length).toBe(entriesBefore + 1);
      });
    });

    it('closes panel after creating', async () => {
      render(<MobileLayoutsPanel />);

      act(() => {
        fireEvent.click(screen.getByRole('button', { name: /new layout/i }));
      });

      await waitFor(() => {
        expect(useMobileStore.getState().activeMobilePanel).toBeNull();
      });
    });
  });

  describe('duplicate layout', () => {
    it('shows visible duplicate button for active layout', () => {
      render(<MobileLayoutsPanel />);

      // Active layout should have visible duplicate button with text "Duplicate"
      expect(screen.getByRole('button', { name: 'Duplicate' })).toBeInTheDocument();
    });

    it('duplicates layout when clicking visible duplicate button', async () => {
      vi.mocked(storage.loadLayoutAsync).mockResolvedValue(createDefaultLayout());
      const entriesBefore = useLibraryStore.getState().library.entries.length;

      render(<MobileLayoutsPanel />);

      // Click the visible duplicate button (has text "Duplicate")
      act(() => {
        fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
      });

      await waitFor(() => {
        expect(useLibraryStore.getState().library.entries.length).toBe(entriesBefore + 1);
      });
    });
  });

  describe('delete layout', () => {
    it('shows confirmation dialog when deleting', async () => {
      render(<MobileLayoutsPanel />);

      // Find and click a delete button (from swipe action area)
      const deleteButtons = screen.getAllByLabelText(/delete/i);
      act(() => {
        fireEvent.click(deleteButtons[deleteButtons.length - 1]);
      });

      await waitFor(() => {
        expect(screen.getByRole('heading', { name: /delete layout/i })).toBeInTheDocument();
      });
    });

    it('deletes layout on confirmation', async () => {
      render(<MobileLayoutsPanel />);

      // Open delete dialog
      const deleteButtons = screen.getAllByLabelText(/delete/i);
      act(() => {
        fireEvent.click(deleteButtons[deleteButtons.length - 1]);
      });

      await waitFor(() => {
        expect(screen.getByRole('heading', { name: /delete layout/i })).toBeInTheDocument();
      });

      // Confirm deletion
      const confirmButton = screen.getByRole('button', { name: /delete layout/i });
      act(() => {
        fireEvent.click(confirmButton);
      });

      await waitFor(() => {
        expect(useLibraryStore.getState().library.entries.length).toBe(1);
      });
    });

    it('cancels deletion on cancel', async () => {
      const entriesBefore = useLibraryStore.getState().library.entries.length;

      render(<MobileLayoutsPanel />);

      // Open delete dialog
      const deleteButtons = screen.getAllByLabelText(/delete/i);
      act(() => {
        fireEvent.click(deleteButtons[deleteButtons.length - 1]);
      });

      await waitFor(() => {
        expect(screen.getByRole('heading', { name: /delete layout/i })).toBeInTheDocument();
      });

      // Cancel deletion
      const cancelButton = screen.getByRole('button', { name: /cancel/i });
      act(() => {
        fireEvent.click(cancelButton);
      });

      expect(useLibraryStore.getState().library.entries.length).toBe(entriesBefore);
    });
  });

  describe('single layout', () => {
    beforeEach(() => {
      useLibraryStore.setState({
        library: createTestLibrary([createTestEntry(TEST_LAYOUT_ID, 'Only Layout')]),
        isLoaded: true,
      });
    });

    it('renders singular layout count', () => {
      render(<MobileLayoutsPanel />);
      expect(screen.getByText('1 layout')).toBeInTheDocument();
    });

    it('disables delete button for only layout', () => {
      render(<MobileLayoutsPanel />);

      const deleteButtons = screen.getAllByLabelText(/delete/i);
      deleteButtons.forEach((button) => {
        expect(button).toBeDisabled();
      });
    });
  });

  describe('forked layout info', () => {
    beforeEach(() => {
      const entryWithFork = createTestEntry(TEST_LAYOUT_ID, 'Forked Layout');
      entryWithFork.forkedFrom = { name: 'Original', author: 'Someone' };

      useLibraryStore.setState({
        library: createTestLibrary([entryWithFork]),
        isLoaded: true,
      });
    });

    it('shows forked from info', () => {
      render(<MobileLayoutsPanel />);
      expect(screen.getByText(/forked from/i)).toBeInTheDocument();
    });
  });

  describe('screen reader announcements', () => {
    it('announces when layout is created', async () => {
      render(<MobileLayoutsPanel />);

      act(() => {
        fireEvent.click(screen.getByRole('button', { name: /new layout/i }));
      });

      await waitFor(() => {
        const liveMessage = useInteractionStore.getState().liveMessage;
        expect(liveMessage).toContain('created');
      });
    });
  });

  describe('cloud share panel', () => {
    const mockShare = vi.fn();
    const mockUpdate = vi.fn();
    const mockRemove = vi.fn();
    const mockCopyUrl = vi.fn();
    const mockReset = vi.fn();

    const mockCloudShareIdle = {
      status: 'idle' as const,
      result: null,
      error: null,
      existingShare: null,
      hasActiveShare: false,
      share: mockShare,
      update: mockUpdate,
      updatePermission: vi.fn().mockResolvedValue(true),
      remove: mockRemove,
      copyUrl: mockCopyUrl,
      reset: mockReset,
    };

    /** Opens the cloud share dialog via Share menu → Share to Cloud */
    async function openCloudSharePanel() {
      act(() => {
        fireEvent.click(screen.getByRole('button', { name: 'Share' }));
      });

      await waitFor(() => {
        expect(screen.getByText('Share to cloud')).toBeInTheDocument();
      });

      act(() => {
        fireEvent.click(screen.getByText('Share to cloud'));
      });

      await waitFor(() => {
        expect(screen.getByRole('dialog')).toBeInTheDocument();
      });
    }

    beforeEach(() => {
      vi.spyOn(cloudShareHook, 'useCloudShare').mockReturnValue(mockCloudShareIdle);
      mockShare.mockResolvedValue(true);
      mockUpdate.mockResolvedValue(true);
      mockRemove.mockResolvedValue(true);
      mockCopyUrl.mockResolvedValue(true);
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('opens cloud share panel from share menu', async () => {
      render(<MobileLayoutsPanel />);

      // Click share button to open share menu
      act(() => {
        fireEvent.click(screen.getByRole('button', { name: 'Share' }));
      });

      await waitFor(() => {
        expect(screen.getByText('Share layout')).toBeInTheDocument();
      });

      // Click cloud share option
      act(() => {
        fireEvent.click(screen.getByText('Share to cloud'));
      });

      await waitFor(() => {
        expect(screen.getByRole('dialog')).toBeInTheDocument();
        expect(screen.getByText('Cloud share')).toBeInTheDocument();
      });
    });

    it('has proper accessibility attributes on dialog', async () => {
      render(<MobileLayoutsPanel />);
      await openCloudSharePanel();

      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveAttribute('aria-modal', 'true');
      expect(dialog).toHaveAttribute('aria-labelledby', 'mobile-cloud-share-title');
      expect(screen.getByText('Cloud share')).toHaveAttribute('id', 'mobile-cloud-share-title');
    });

    it('creates a share with default permission', async () => {
      render(<MobileLayoutsPanel />);
      await openCloudSharePanel();

      act(() => {
        fireEvent.click(screen.getByRole('button', { name: /share to cloud/i }));
      });

      await waitFor(() => {
        expect(mockShare).toHaveBeenCalledWith('view');
      });
    });

    it('creates a share with edit permission', async () => {
      render(<MobileLayoutsPanel />);
      await openCloudSharePanel();

      // Change permission to edit
      const select = screen.getByLabelText(/permission/i);
      act(() => {
        fireEvent.change(select, { target: { value: 'edit' } });
      });

      // Click share button
      act(() => {
        fireEvent.click(screen.getByRole('button', { name: /share to cloud/i }));
      });

      await waitFor(() => {
        expect(mockShare).toHaveBeenCalledWith('edit');
      });
    }, 15000);

    it('shows existing share info when hasActiveShare', async () => {
      const existingShareInfo = {
        id: 'test-share-id',
        deleteToken: 'test-token',
        sharedAt: Date.now() - 86400000, // 1 day ago
        permission: 'view' as const,
      };

      vi.spyOn(cloudShareHook, 'useCloudShare').mockReturnValue({
        ...mockCloudShareIdle,
        existingShare: existingShareInfo,
        hasActiveShare: true,
      });

      render(<MobileLayoutsPanel />);
      await openCloudSharePanel();

      expect(screen.getByText(/shared on/i)).toBeInTheDocument();
      // Look for permission display - use more specific selector to avoid matching option element
      const paragraphs = screen.getAllByText(/Anyone can view/i);
      expect(paragraphs.length).toBeGreaterThan(0);
      expect(paragraphs[0].tagName).toBe('P');
    });

    it('copies link for existing share', async () => {
      const existingShareInfo = {
        id: 'test-share-id',
        deleteToken: 'test-token',
        sharedAt: Date.now() - 86400000,
        permission: 'view' as const,
      };

      vi.spyOn(cloudShareHook, 'useCloudShare').mockReturnValue({
        ...mockCloudShareIdle,
        existingShare: existingShareInfo,
        hasActiveShare: true,
      });

      render(<MobileLayoutsPanel />);
      await openCloudSharePanel();

      act(() => {
        fireEvent.click(screen.getByRole('button', { name: /copy link/i }));
      });

      await waitFor(() => {
        expect(mockCopyUrl).toHaveBeenCalled();
      });
    }, 15000);

    it('updates permission for existing share', async () => {
      const existingShareInfo = {
        id: 'test-share-id',
        deleteToken: 'test-token',
        sharedAt: Date.now() - 86400000,
        permission: 'view' as const,
      };

      const mockUpdatePermission = vi.fn().mockResolvedValue(true);
      vi.spyOn(cloudShareHook, 'useCloudShare').mockReturnValue({
        ...mockCloudShareIdle,
        existingShare: existingShareInfo,
        hasActiveShare: true,
        updatePermission: mockUpdatePermission,
      });

      render(<MobileLayoutsPanel />);
      await openCloudSharePanel();

      // Change permission to edit
      const select = screen.getByLabelText(/permission/i);
      act(() => {
        fireEvent.change(select, { target: { value: 'edit' } });
      });

      await waitFor(() => {
        expect(mockUpdatePermission).toHaveBeenCalledWith('edit');
      });
    });

    it('deletes existing share', async () => {
      const existingShareInfo = {
        id: 'test-share-id',
        deleteToken: 'test-token',
        sharedAt: Date.now() - 86400000,
        permission: 'view' as const,
      };

      vi.spyOn(cloudShareHook, 'useCloudShare').mockReturnValue({
        ...mockCloudShareIdle,
        existingShare: existingShareInfo,
        hasActiveShare: true,
      });

      render(<MobileLayoutsPanel />);
      await openCloudSharePanel();

      act(() => {
        fireEvent.click(screen.getByText(/delete share/i));
      });

      await waitFor(() => {
        expect(mockRemove).toHaveBeenCalled();
      });
    });

    it('shows loading state during share operation', async () => {
      vi.spyOn(cloudShareHook, 'useCloudShare').mockReturnValue({
        ...mockCloudShareIdle,
        status: 'sharing',
      });

      render(<MobileLayoutsPanel />);
      await openCloudSharePanel();

      expect(screen.getByText(/uploading layout/i)).toBeInTheDocument();
    });

    it('shows success state after share', async () => {
      vi.spyOn(cloudShareHook, 'useCloudShare').mockReturnValue({
        ...mockCloudShareIdle,
        status: 'success',
        result: {
          id: 'new-share-id',
          url: 'https://example.com/s/new-share-id',
          deleteToken: 'new-token',
          permission: 'view' as const,
        },
      });

      render(<MobileLayoutsPanel />);
      await openCloudSharePanel();

      expect(screen.getByText(/shared successfully/i)).toBeInTheDocument();
    });

    it('shows error state on failure', async () => {
      vi.spyOn(cloudShareHook, 'useCloudShare').mockReturnValue({
        ...mockCloudShareIdle,
        status: 'error',
        error: {
          message: 'Network error',
          code: 'NETWORK_ERROR',
        },
      });

      render(<MobileLayoutsPanel />);
      await openCloudSharePanel();

      expect(screen.getByText(/failed to share/i)).toBeInTheDocument();
      expect(screen.getByText('Network error')).toBeInTheDocument();
    });

    it('closes panel on Escape key', async () => {
      render(<MobileLayoutsPanel />);
      await openCloudSharePanel();

      act(() => {
        fireEvent.keyDown(window, { key: 'Escape' });
      });

      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
    });

    it('closes panel on backdrop click', async () => {
      render(<MobileLayoutsPanel />);
      await openCloudSharePanel();

      const dialog = screen.getByRole('dialog');
      // Click backdrop (the fixed overlay)
      const backdrop = dialog.parentElement;
      if (backdrop) {
        act(() => {
          fireEvent.click(backdrop);
        });
      }

      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
    });
  });
});

describe('MobileLayoutsPanel folders', () => {
  const study = {
    id: 'folder_1_study',
    name: 'Study',
    parentId: null,
    createdAt: 1,
    modifiedAt: 1,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useLayoutStore.setState({ layout: createDefaultLayout(), activeLayoutId: TEST_LAYOUT_ID });
    useLibraryStore.setState({
      library: {
        ...createTestLibrary([
          createTestEntry(TEST_LAYOUT_ID, 'Test Layout'),
          { ...createTestEntry(SECOND_LAYOUT_ID, 'Second Layout'), folderId: study.id },
        ]),
        folders: [study],
      },
      isLoaded: true,
    });
    useMobileStore.setState({ activeMobilePanel: 'layouts' });
  });

  it('shows folders at the root and drills into one', () => {
    render(<MobileLayoutsPanel />);
    expect(screen.getByText('Test Layout')).toBeInTheDocument();
    expect(screen.queryByText('Second Layout')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open folder Study' }));
    expect(screen.getByText('Second Layout')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Folder path' })).toHaveTextContent('Study');
    fireEvent.click(screen.getByRole('button', { name: 'All layouts' }));
    expect(screen.getByText('Test Layout')).toBeInTheDocument();
  });

  it('creates a folder from the sheet', async () => {
    render(<MobileLayoutsPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'New folder' }));
    const input = screen.getByRole('textbox', { name: 'Folder name' });
    fireEvent.change(input, { target: { value: 'Kitchen' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open folder Kitchen' })).toBeInTheDocument();
    });
  });

  it('moves a layout into a folder from its swipe action', async () => {
    render(<MobileLayoutsPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Move Test Layout' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Study' }));
    await waitFor(() => {
      expect(
        useLibraryStore.getState().library.entries.find((e) => e.id === TEST_LAYOUT_ID)?.folderId
      ).toBe(study.id);
    });
  });

  it('renames and deletes a folder from its menu, lifting its layouts out', async () => {
    render(<MobileLayoutsPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Folder actions for Study' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rename folder' }));
    const input = screen.getByRole('textbox', { name: 'Folder name' });
    fireEvent.change(input, { target: { value: 'Office' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Rename' }).at(-1) as HTMLElement);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open folder Office' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Folder actions for Office' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete folder' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete folder' }).at(-1) as HTMLElement);
    await waitFor(() => {
      expect(useLibraryStore.getState().library.folders).toHaveLength(0);
    });
    expect(screen.getByText('Second Layout')).toBeInTheDocument();
  });

  describe('with places on', () => {
    beforeEach(() => useLabsStore.getState().enableFeature('places'));
    afterEach(() => useLabsStore.getState().disableFeature('places'));

    it('creates a place at the top from the sheet', async () => {
      render(<MobileLayoutsPanel />);
      fireEvent.click(screen.getByRole('button', { name: 'New place' }));
      const input = screen.getByRole('textbox', { name: 'Place name, like Home or Shop' });
      fireEvent.change(input, { target: { value: 'Shop' } });
      fireEvent.click(screen.getByRole('button', { name: 'Create' }));
      await waitFor(() => {
        const shop = useLibraryStore.getState().library.folders?.find((f) => f.name === 'Shop');
        expect(shop).toMatchObject({ kind: 'place', parentId: null });
      });
    });

    it('changes a folder’s kind from its menu', async () => {
      render(<MobileLayoutsPanel />);
      fireEvent.click(screen.getByRole('button', { name: 'Folder actions for Study' }));
      fireEvent.click(screen.getByRole('button', { name: 'Make it a storage unit' }));
      await waitFor(() => {
        expect(useLibraryStore.getState().library.folders?.[0]?.kind).toBe('unit');
      });
    });

    it('offers no new place inside a folder', () => {
      render(<MobileLayoutsPanel />);
      expect(screen.getByRole('button', { name: 'New place' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Open folder Study, Area' }));
      expect(screen.queryByRole('button', { name: 'New place' })).toBeNull();
    });
  });
});
