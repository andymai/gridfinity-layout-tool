import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type * as Storage from '@/core/storage';
import type * as SharedHooks from '@/shared/hooks';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { resetAllStores } from '@/test/testUtils';
import { LayoutManagerModal } from '@/features/layout-library/components/LayoutManagerModal';
import { useLibraryStore } from '@/core/store/library';
import { useLayoutStore } from '@/core/store/layout';
import { useInteractionStore } from '@/core/store/interaction';
import { useViewStore } from '@/core/store/view';
import { useSettingsStore } from '@/core/store/settings';
import { createDefaultLayout } from '@/core/constants';
import * as storage from '@/core/storage';
import { err, storageMeshMissing } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import { captureException } from '@/shared/analytics/posthog/eventsErrors';
import type { LayoutLibrary, LayoutEntry } from '@/core/types';
import { gridUnits, heightUnits, layoutId } from '@/core/types';

// Mock the storage module
let phone = false;
vi.mock('@/shared/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof SharedHooks>();
  return {
    ...actual,
    useResponsive: () =>
      phone
        ? {
            isMobile: true,
            isTablet: false,
            isDesktop: false,
            isTouchDevice: true,
            layoutMode: 'mobile' as const,
            viewportWidth: 375,
            viewportHeight: 667,
            isLandscape: false,
          }
        : actual.useResponsive(),
  };
});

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
    downloadLayoutAsFile: vi.fn(),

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
    createLayoutEntry: vi.fn().mockImplementation(
      (
        layout: {
          name: string;
          layers: Array<{ id: string }>;
          categories: Array<{ id: string }>;
        },
        library: { entries: unknown[] }
      ) => {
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
            library: { ...library, entries: [...library.entries, entry] },
            layout,
          },
        });
      }
    ),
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
                bins: [],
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
    downloadArchive: vi.fn(actual.downloadArchive),
    importArchive: vi.fn(actual.importArchive),
    getSharedLayoutFromURL: vi.fn(() => null),
    getCloudShareIdFromURL: vi.fn(() => null),
  };
});

vi.mock('@/shared/analytics/posthog/eventsErrors', { spy: true });

vi.mock('@/shared/utils/validation', async () => {
  const actual = await vi.importActual('@/shared/utils/validation');
  return {
    ...actual,
    validateLayoutIntegrity: vi.fn(() => ({ valid: true })),
  };
});

// Mock ML tracking
vi.mock('@/shared/analytics/useMLTracking', () => ({
  mlTracking: {
    trackSnapshot: vi.fn(),
    trackQuality: vi.fn(),
    trackPlacement: vi.fn(),
    trackLabel: vi.fn(),
    trackBulk: vi.fn(),
    trackPurpose: vi.fn(),
    trackSession: vi.fn(),
    incrementEdit: vi.fn(),
    markActivity: vi.fn(),
    recordAction: vi.fn(),
  },
}));

const TEST_LAYOUT_ID = 'test-layout-id';
const SECOND_LAYOUT_ID = 'second-layout-id';

function createTestEntry(id: string, name: string): LayoutEntry {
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
    },
  };
}

function createTestLibrary(entries: LayoutEntry[]): LayoutLibrary {
  return {
    version: '1.0',
    activeLayoutId: entries[0]?.id || layoutId(''),
    settings: {},
    entries,
  };
}

describe('LayoutManagerModal Accessibility', () => {
  const mockOnClose = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();

    const defaultLayout = createDefaultLayout();
    useLayoutStore.setState({
      layout: defaultLayout,
      activeLayoutId: layoutId(TEST_LAYOUT_ID),
    });

    useLibraryStore.setState({
      library: createTestLibrary([
        createTestEntry(TEST_LAYOUT_ID, 'Test Layout'),
        createTestEntry(SECOND_LAYOUT_ID, 'Second Layout'),
      ]),
      isLoaded: true,
    });

    useViewStore.setState({
      showLayoutManager: false,
    });

    useInteractionStore.setState({
      liveMessage: null,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('ARIA attributes', () => {
    it('is a dialog named after its title', () => {
      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);
      expect(screen.getByRole('dialog', { name: 'Layouts' })).toBeInTheDocument();
    });

    it('layout list has role="listbox" with aria-label', () => {
      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);

      const listbox = screen.getByRole('listbox');
      expect(listbox).toHaveAttribute('aria-label', 'Available layouts');
    });

    it('layout items have role="option" with aria-selected', () => {
      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);

      // Scope query to the layouts listbox to avoid matching select options
      const listbox = screen.getByRole('listbox', { name: /available layouts/i });
      const options = within(listbox).getAllByRole('option');

      // In grid view: 1 "New layout" card + 2 layouts = 3 options
      // In list view: 2 layouts = 2 options
      expect(options.length).toBeGreaterThanOrEqual(2);

      // Active layout should have aria-selected="true"
      const activeOption = options.find((opt) => opt.getAttribute('aria-selected') === 'true');
      expect(activeOption).toBeInTheDocument();
    });

    it('action buttons are accessible via overflow menu', () => {
      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);

      // Each layout has an actions menu button (now labeled "More actions for X")
      const actionButtons = screen.getAllByLabelText(/^More actions for/);
      expect(actionButtons.length).toBe(2);

      // Open the menu for the first layout
      act(() => {
        fireEvent.click(actionButtons[0]);
      });

      // Menu items should be visible
      expect(screen.getByRole('menu')).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: /Rename/i })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: /Duplicate/i })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: /Delete/i })).toBeInTheDocument();
    });

    it('close button has accessible label', () => {
      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);

      expect(screen.getByLabelText('Close layouts dialog')).toBeInTheDocument();
    });
  });

  describe('keyboard navigation', () => {
    it('opens with the focus on the dialog, not on one of its actions', () => {
      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);
      expect(screen.getByRole('dialog')).toHaveFocus();
    });

    it('closes on Escape key', async () => {
      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);

      fireEvent.keyDown(document, { key: 'Escape' });

      expect(mockOnClose).toHaveBeenCalled();
    });

    it('closes on Escape pressed inside the dialog', async () => {
      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);

      fireEvent.keyDown(screen.getByRole('button', { name: 'Close layouts dialog' }), {
        key: 'Escape',
      });

      expect(mockOnClose).toHaveBeenCalledTimes(1);
    });

    it('keeps keys pressed inside the dialog away from document listeners', async () => {
      const documentListener = vi.fn();
      document.addEventListener('keydown', documentListener);
      try {
        render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);
        const close = screen.getByRole('button', { name: 'Close layouts dialog' });

        fireEvent.keyDown(close, { key: 'Delete' });

        expect(documentListener).not.toHaveBeenCalled();
      } finally {
        document.removeEventListener('keydown', documentListener);
      }
    });

    it('wraps Tab from the selected List button, the last stop, back into the dialog', async () => {
      // In list view the Grid button follows List in the DOM but is not a stop.
      const settings = useSettingsStore.getState();
      const before = settings.settings.layoutManagerViewMode;
      settings.updateSetting('layoutManagerViewMode', 'list');
      try {
        render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);
        const dialog = screen.getByRole('dialog');
        const pressed = within(dialog)
          .getAllByRole('radio')
          .find((r) => r.getAttribute('aria-checked') === 'true');
        if (!pressed) throw new Error('no selected view button');
        pressed.focus();

        fireEvent.keyDown(pressed, { key: 'Tab' });

        expect(pressed).not.toHaveFocus();
        expect(dialog.contains(document.activeElement)).toBe(true);
      } finally {
        useSettingsStore.getState().updateSetting('layoutManagerViewMode', before);
      }
    });

    it('wraps Tab from Sort by, the last stop on a phone, back into the dialog', async () => {
      phone = true;
      try {
        render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);
        const dialog = screen.getByRole('dialog');
        const sort = within(dialog).getByRole('combobox', { name: 'Sort by' });
        sort.focus();

        fireEvent.keyDown(sort, { key: 'Tab' });

        expect(sort).not.toHaveFocus();
        expect(dialog.contains(document.activeElement)).toBe(true);
      } finally {
        phone = false;
      }
    });

    it('arrow keys navigate layout list', async () => {
      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);

      // Get layout options (may include grid items)
      const options = screen.getAllByRole('option');
      const listbox = screen.getByRole('listbox');

      // Find a layout option that's focusable
      const firstLayoutOption = options.find(
        (opt) => opt.getAttribute('data-layout-card') !== null
      );
      expect(firstLayoutOption).toBeTruthy();

      act(() => {
        firstLayoutOption!.focus();
      });

      // Fire keydown on the listbox (where the keyboard handler is attached)
      act(() => {
        fireEvent.keyDown(listbox, { key: 'ArrowDown' });
      });

      // Should navigate to a different element (implementation detail of which one depends on view mode)
      await waitFor(() => {
        expect(document.activeElement).not.toBe(firstLayoutOption);
      });
    });

    it('Enter key activates focused layout', async () => {
      vi.mocked(storage.loadLayoutAsync).mockResolvedValue(createDefaultLayout());

      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);

      // Find a non-active layout option
      const options = screen.getAllByRole('option');
      const nonActiveOption = options.find(
        (opt) =>
          opt.getAttribute('aria-selected') !== 'true' &&
          opt.getAttribute('data-layout-card') !== null
      );
      expect(nonActiveOption).toBeTruthy();

      nonActiveOption!.focus();
      fireEvent.keyDown(nonActiveOption!, { key: 'Enter' });

      await waitFor(() => {
        expect(mockOnClose).toHaveBeenCalled();
      });
    });
  });

  describe('screen reader announcements', () => {
    it('announces when dialog opens', async () => {
      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);

      await waitFor(() => {
        const liveMessage = useInteractionStore.getState().liveMessage;
        expect(liveMessage).toContain('Layouts dialog opened');
      });
    });

    it('shows confirmation text when delete clicked', async () => {
      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);

      // Open menu for first layout
      const actionButtons = screen.getAllByLabelText(/^More actions for/);
      act(() => {
        fireEvent.click(actionButtons[0]);
      });

      // Click delete in menu
      const deleteButton = screen.getByRole('menuitem', { name: /Delete/i });
      act(() => {
        fireEvent.click(deleteButton);
      });

      await waitFor(() => {
        expect(screen.getByText(/Delete Layout/i)).toBeInTheDocument();
      });
    });
  });

  describe('rename accessibility', () => {
    it('input has aria-label', async () => {
      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);

      // Open menu for first layout
      const actionButtons = screen.getAllByLabelText(/^More actions for/);
      act(() => {
        fireEvent.click(actionButtons[0]);
      });

      const renameButton = screen.getByRole('menuitem', { name: /Rename/i });
      act(() => {
        fireEvent.click(renameButton);
      });

      await waitFor(() => {
        const input = screen.getByRole('textbox', { name: /Layout name/i });
        expect(input).toHaveAttribute('aria-label', 'Layout name');
      });
    });

    it('focuses input when rename starts', async () => {
      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);

      // Open menu for first layout
      const actionButtons = screen.getAllByLabelText(/^More actions for/);
      act(() => {
        fireEvent.click(actionButtons[0]);
      });

      const renameButton = screen.getByRole('menuitem', { name: /Rename/i });
      act(() => {
        fireEvent.click(renameButton);
      });

      await waitFor(() => {
        const input = screen.getByRole('textbox', { name: /Layout name/i });
        expect(document.activeElement).toBe(input);
      });
    });
  });

  describe('does not render when closed', () => {
    it('returns null when isOpen is false', () => {
      const { container } = render(<LayoutManagerModal isOpen={false} onClose={mockOnClose} />);

      expect(container.firstChild).toBeNull();
    });
  });

  describe('view navigation', () => {
    it('shows layouts view by default', () => {
      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);

      expect(screen.getByText('Layouts')).toBeInTheDocument();
      expect(screen.getByRole('listbox')).toBeInTheDocument();
    });

    it('switches to import view when Import button clicked', async () => {
      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);

      const importButton = screen.getByRole('button', { name: /Import/i });
      act(() => {
        fireEvent.click(importButton);
      });

      await waitFor(() => {
        expect(screen.getByText('Import')).toBeInTheDocument();
      });
    });

    it('switches back to layouts via back button', async () => {
      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);

      // Switch to import view
      const importButton = screen.getByRole('button', { name: /Import/i });
      act(() => {
        fireEvent.click(importButton);
      });

      // Click back button
      const backButton = screen.getByRole('button', { name: /Back to layouts/i });
      act(() => {
        fireEvent.click(backButton);
      });

      await waitFor(() => {
        expect(screen.getByRole('listbox')).toBeInTheDocument();
      });
    });
  });

  describe('layout actions', () => {
    it('switches layout when clicking a different layout', async () => {
      vi.mocked(storage.loadLayoutAsync).mockResolvedValue(createDefaultLayout());

      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);

      // Find a non-active layout option to click
      const options = screen.getAllByRole('option');
      const nonActiveOption = options.find(
        (opt) =>
          opt.getAttribute('aria-selected') !== 'true' &&
          opt.getAttribute('data-layout-card') !== null
      );
      expect(nonActiveOption).toBeTruthy();

      act(() => {
        fireEvent.click(nonActiveOption!);
      });

      await waitFor(() => {
        expect(mockOnClose).toHaveBeenCalled();
      });
    });

    it('creates new layout when clicking New Layout button', async () => {
      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);

      const newLayoutButton = screen.getByRole('button', { name: /New Layout/i });
      act(() => {
        fireEvent.click(newLayoutButton);
      });

      await waitFor(() => {
        expect(mockOnClose).toHaveBeenCalled();
      });
    });

    it('duplicates layout from menu', async () => {
      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);

      // Open menu for first layout
      const actionButtons = screen.getAllByLabelText(/^More actions for/);
      act(() => {
        fireEvent.click(actionButtons[0]);
      });

      // Click duplicate
      const duplicateButton = screen.getByRole('menuitem', { name: /Duplicate/i });
      act(() => {
        fireEvent.click(duplicateButton);
      });

      // Verify library has 3 entries now
      await waitFor(() => {
        const library = useLibraryStore.getState().library;
        expect(library.entries.length).toBe(3);
      });
    });

    it('renames layout', async () => {
      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);

      // Open menu for first layout
      const actionButtons = screen.getAllByLabelText(/^More actions for/);
      act(() => {
        fireEvent.click(actionButtons[0]);
      });

      // Click rename
      const renameButton = screen.getByRole('menuitem', { name: /Rename/i });
      act(() => {
        fireEvent.click(renameButton);
      });

      // Type new name
      const input = await screen.findByRole('textbox', { name: /Layout name/i });
      act(() => {
        fireEvent.change(input, { target: { value: 'New Name' } });
        fireEvent.keyDown(input, { key: 'Enter' });
      });

      await waitFor(() => {
        const library = useLibraryStore.getState().library;
        expect(library.entries[0].name).toBe('New Name');
      });
    });

    it('deletes layout after confirmation', async () => {
      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);

      // Open menu for second layout (can't delete the only/active layout)
      const actionButtons = screen.getAllByLabelText(/^More actions for/);
      act(() => {
        fireEvent.click(actionButtons[1]);
      });

      // First click on delete - enters confirmation
      const deleteButton = screen.getByRole('menuitem', { name: /Delete/i });
      act(() => {
        fireEvent.click(deleteButton);
      });

      // Click again to confirm
      await waitFor(() => {
        expect(screen.getByText(/Delete Layout/i)).toBeInTheDocument();
      });

      act(() => {
        fireEvent.click(screen.getByText(/Delete Layout/i));
      });

      await waitFor(() => {
        const library = useLibraryStore.getState().library;
        expect(library.entries.length).toBe(1);
      });
    });
  });

  describe('where the focus goes after a delete', () => {
    beforeEach(() => {
      const { library } = useLibraryStore.getState();
      const { layout, activeLayoutId } = useLayoutStore.getState();
      resetAllStores();
      useLibraryStore.setState({ library, isLoaded: true });
      useLayoutStore.setState({ layout, activeLayoutId });
    });

    it.each([
      ['Second Layout', 'Test Layout'],
      ['Test Layout', 'Second Layout'],
    ])('leaves the focus in the list after a delete of %s', async (name, next) => {
      const user = userEvent.setup();
      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);
      screen.getByRole('button', { name: `More actions for ${name}` }).focus();
      await user.keyboard('{Enter}');
      await waitFor(() => expect(document.activeElement).toHaveAttribute('role', 'menuitem'));
      await user.keyboard('{End}{Enter}{Enter}');

      await waitFor(() => expect(screen.queryByText(name)).not.toBeInTheDocument());
      expect(document.activeElement).toHaveAttribute('role', 'option');
      expect(document.activeElement).toHaveTextContent(next);
    });
  });

  describe('backdrop interaction', () => {
    it('closes when clicking backdrop', () => {
      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);

      fireEvent.click(screen.getByTestId('dialog-overlay'));

      expect(mockOnClose).toHaveBeenCalled();
    });

    it('does not close when clicking inside modal', () => {
      render(<LayoutManagerModal isOpen={true} onClose={mockOnClose} />);

      const dialog = screen.getByRole('dialog');
      act(() => {
        fireEvent.click(dialog);
      });

      expect(mockOnClose).not.toHaveBeenCalled();
    });
  });
});

describe('LayoutManagerModal folders', () => {
  const study = {
    id: 'folder_1_study',
    name: 'Study',
    parentId: null,
    createdAt: 1,
    modifiedAt: 1,
  };
  const desk = {
    id: 'folder_2_desk',
    name: 'Desk',
    parentId: study.id,
    createdAt: 1,
    modifiedAt: 1,
  };

  function seed(): void {
    const entries = [
      createTestEntry(layoutId('layout-1'), 'Kitchen'),
      { ...createTestEntry(layoutId('layout-2'), 'Top drawer'), folderId: desk.id },
      { ...createTestEntry(layoutId('layout-3'), 'Pens'), folderId: study.id },
    ];
    useLibraryStore.setState({
      library: { ...createTestLibrary(entries), folders: [study, desk] },
      isLoaded: true,
    });
    useLayoutStore.setState({
      layout: createDefaultLayout(),
      activeLayoutId: layoutId('layout-1'),
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    seed();
  });

  it('shows every layout at the root and filters to a folder from the tree', () => {
    render(<LayoutManagerModal isOpen onClose={() => {}} />);
    const list = screen.getByRole('listbox', { name: 'Available layouts' });
    expect(within(list).getAllByRole('option')).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: 'Open folder Study' }));
    expect(
      within(screen.getByRole('listbox', { name: 'Available layouts' })).getAllByRole('option')
    ).toHaveLength(1);
    expect(screen.getByText('Pens')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Folder path' })).toHaveTextContent('Study');
  });

  it('searches across every folder while inside one', () => {
    seed();
    const more = Array.from({ length: 4 }, (_, i) =>
      createTestEntry(layoutId(`extra-${i}`), `Extra ${i}`)
    );
    const { library } = useLibraryStore.getState();
    useLibraryStore.setState({ library: { ...library, entries: [...library.entries, ...more] } });
    render(<LayoutManagerModal isOpen onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open folder Study' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Search layouts' }), {
      target: { value: 'Top' },
    });
    expect(screen.getByText('Top drawer')).toBeInTheDocument();
  });

  it('moves a layout into a folder from its menu', async () => {
    render(<LayoutManagerModal isOpen onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Kitchen' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to folder' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Desk' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    await waitFor(() => {
      const moved = useLibraryStore.getState().library.entries.find((e) => e.id === 'layout-1');
      expect(moved?.folderId).toBe(desk.id);
    });
    expect(storage.changeStoredLibrary).toHaveBeenCalled();
  });

  it('stays open while a destination is picked and the move is made', async () => {
    // The move dialog portals out of the manager's DOM but not out of its React
    // tree, so its clicks bubble to the manager's backdrop.
    const onClose = vi.fn();
    render(<LayoutManagerModal isOpen onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Kitchen' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to folder' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Desk' }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    await waitFor(() => {
      const moved = useLibraryStore.getState().library.entries.find((e) => e.id === 'layout-1');
      expect(moved?.folderId).toBe(desk.id);
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('leaves Enter on a row’s buttons and menu items to them, not to the row', async () => {
    // A cancelled keydown is what stops the browser turning Enter into a click.
    const onClose = vi.fn();
    render(<LayoutManagerModal isOpen onClose={onClose} />);
    const trigger = screen.getByRole('button', { name: 'More actions for Kitchen' });
    expect(fireEvent.keyDown(trigger, { key: 'Enter' })).toBe(true);
    fireEvent.click(trigger);
    const item = screen.getByRole('menuitem', { name: 'Move to folder' });
    expect(fireEvent.keyDown(item, { key: 'Enter' })).toBe(true);
    await act(async () => {});
    expect(onClose).not.toHaveBeenCalled();
    expect(storage.loadLayoutAsync).not.toHaveBeenCalled();
  });

  it('keeps the move dialog inert until the move has saved', async () => {
    let finish: (() => void) | undefined;
    vi.mocked(storage.changeStoredLibrary).mockImplementationOnce(
      (library, change) =>
        new Promise((resolve) => {
          finish = () => resolve(change(library, library));
        })
    );
    render(<LayoutManagerModal isOpen onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Kitchen' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to folder' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Desk' }));
    const move = screen.getByRole('button', { name: 'Move' });
    fireEvent.click(move);
    await act(async () => {});
    expect(move).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    fireEvent.click(move);
    expect(storage.changeStoredLibrary).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish?.();
    });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Move' })).toBeNull());
  });

  it('creates a folder under the selection and falls back to all layouts when the selection is deleted', async () => {
    render(<LayoutManagerModal isOpen onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open folder Study' }));
    fireEvent.click(screen.getByRole('button', { name: 'New folder' }));
    const input = screen.getByRole('textbox', { name: 'Folder name' });
    fireEvent.change(input, { target: { value: 'Cupboard' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => {
      expect(useLibraryStore.getState().library.folders?.map((f) => f.name)).toContain('Cupboard');
    });
    expect(screen.getByRole('button', { name: 'Open folder Cupboard' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delete folder: Study' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete?: Study' }));
    await waitFor(() => {
      expect(useLibraryStore.getState().library.folders?.map((f) => f.name)).not.toContain('Study');
    });
    expect(
      within(screen.getByRole('listbox', { name: 'Available layouts' })).getAllByRole('option')
    ).toHaveLength(3);
  });
});

describe('LayoutManagerModal archives', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useToastStore.setState({ toasts: [] });
    const entries = [createTestEntry(TEST_LAYOUT_ID, 'Test Layout')];
    useLibraryStore.setState({ library: createTestLibrary(entries), isLoaded: true });
    useLayoutStore.setState({
      layout: createDefaultLayout(),
      activeLayoutId: layoutId(TEST_LAYOUT_ID),
    });
  });

  const reports = () => vi.mocked(captureException).mock.calls;

  /** Resolves to the message that the action ends with. */
  async function toastAfter(click: () => void): Promise<string> {
    click();
    await waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1));
    return useToastStore.getState().toasts[0].message;
  }

  const exportAll = (): Promise<string> => {
    render(<LayoutManagerModal isOpen onClose={() => {}} />);
    return toastAfter(() => fireEvent.click(screen.getByRole('button', { name: 'Export all' })));
  };

  const importLayouts = (layouts: readonly unknown[]): Promise<string> => {
    render(<LayoutManagerModal isOpen onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    fireEvent.change(screen.getByLabelText('Layout JSON'), {
      target: { value: JSON.stringify({ _archive: { version: '1.0' }, layouts }) },
    });
    return toastAfter(() =>
      fireEvent.click(screen.getByRole('button', { name: 'Import All (1 layout)' }))
    );
  };

  it('reports an archive export that throws once', async () => {
    const failure = new RangeError('Invalid string length');
    vi.mocked(storage.downloadArchive).mockRejectedValueOnce(failure);

    expect(await exportAll()).toBe('Failed to export layouts');

    expect(reports()).toEqual([
      [failure, { source: 'layout_archive_export', export_format: 'json' }],
    ]);
  });

  it('does not report an archive export that lacks a mesh file', async () => {
    vi.mocked(storage.downloadArchive).mockResolvedValueOnce(err(storageMeshMissing('ab12')));

    expect(await exportAll()).toMatch(/^An imported STL used here is missing/);

    expect(reports()).toEqual([]);
  });

  it('reports an archive import that throws once', async () => {
    const failure = new Error('Connection is closing');
    vi.mocked(storage.importArchive).mockRejectedValueOnce(failure);

    expect(await importLayouts([{ name: 'Desk', layout: createDefaultLayout() }])).toBe(
      'Failed to import archive'
    );

    expect(reports()).toEqual([[failure, { source: 'layout_archive_import' }]]);
  });

  it('does not report an archive whose layouts are not valid', async () => {
    expect(await importLayouts([{ name: 'Desk', layout: { bins: 'none' } }])).toBe(
      'Failed to import archive'
    );

    expect(reports()).toEqual([]);
  });
});
