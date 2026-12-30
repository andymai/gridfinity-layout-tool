import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { SharedLayoutBanner } from '@/features/cloud-share/components/SharedLayoutBanner';
import { isLinkClosed, rememberPreviewHash } from '@/features/cloud-share/utils/linkAtStart';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { useLayoutStore } from '@/core/store/layout';
import { useLibraryStore } from '@/core/store/library';
import { queueLibraryWrite } from '@/core/store/libraryWrites';
import { useToastStore } from '@/core/store/toast';
import type { Layout } from '@/core/types';
import { categoryId, gridUnits, heightUnits, layerId, layoutId, mm } from '@/core/types';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { err, storageUnavailable } from '@/core/result';
import { createLayoutEntry, initializeLayoutLibrary } from '@/core/storage';
import { findClassesWithoutCss } from '@/test/tailwindClasses';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const { mockComputePreview } = vi.hoisted(() => ({
  mockComputePreview: vi.fn(
    (layout: {
      drawer: { width: number; depth: number; height: number };
      bins: unknown[];
      layers: unknown[];
    }) => ({
      drawerWidth: layout.drawer.width,
      drawerDepth: layout.drawer.depth,
      drawerHeight: layout.drawer.height,
      binCount: layout.bins.length,
      layerCount: layout.layers.length,
      binMap: [],
    })
  ),
}));

// Mock storage functions
vi.mock('@/core/storage', () => ({
  createLayoutEntry: vi.fn(
    (_layout: unknown, _library: unknown, options?: { activate?: boolean }) =>
      Promise.resolve({
        ok: true,
        value: {
          layoutId: 'newid123test',
          entry: {
            id: 'newid123test',
            name: 'Original Name (imported)',
            createdAt: Date.now(),
            modifiedAt: Date.now(),
            preview: {
              drawerWidth: 10,
              drawerDepth: 8,
              drawerHeight: 12,
              binCount: 0,
              layerCount: 1,
            },
          },
          library: {
            version: '1.0',
            activeLayoutId: options?.activate ? 'newid123test' : 'existing-layout',
            entries: [
              { id: 'existing-layout', name: 'Existing Layout' },
              { id: 'newid123test', name: 'Original Name (imported)' },
            ],
            settings: { authorName: '' },
          },
          layout: {
            version: '1.0',
            name: 'Original Name (imported)',
            drawer: { width: 10, depth: 8, height: 12 },
            printBedSize: 256,
            gridUnitMm: 42,
            heightUnitMm: 7,
            categories: [{ id: 'cat1', name: 'Category', color: '#ff0000' }],
            layers: [{ id: 'layer1', name: 'Layer 1', height: 3 }],
            bins: [],
          },
        },
      })
  ),
  computePreview: mockComputePreview,
  initializeLayoutLibrary: vi.fn(() => ({
    ok: true,
    value: {
      library: {
        version: '1.0',
        activeLayoutId: 'previous-layout',
        entries: [{ id: 'previous-layout', name: 'Previous Layout' }],
        settings: { authorName: '' },
      },
      activeLayout: {
        version: '1.0',
        name: 'Previous Layout',
        drawer: { width: 10, depth: 8, height: 12 },
        printBedSize: 256,
        gridUnitMm: 42,
        heightUnitMm: 7,
        categories: [{ id: 'cat1', name: 'Category', color: '#ff0000' }],
        layers: [{ id: 'layer1', name: 'Layer 1', height: 3 }],
        bins: [],
      },
    },
  })),
  // Required by SharedLayoutImporter (imported via barrel export)
  getSharedLayoutFromURL: vi.fn(() => null),
  clearSharedLayoutFromURL: vi.fn(),
  getCloudShareIdFromURL: vi.fn(() => null),
  loadSharedWithMe: vi.fn(() => []),
}));

vi.mock('@/shared/utils/uuid', () => ({
  generateUUID: vi.fn(() => 'new-uuid-123'),
  generateLayoutId: vi.fn(() => 'newid123test'),
  isValidLayoutId: vi.fn(() => true),
  isLegacyUUID: vi.fn(() => false),
}));

// Mock hooks (required by SharedLayoutImporter)
vi.mock('@/shared/hooks/useCollabMode', () => ({
  useCollabMode: vi.fn(() => ({ isCollaborative: false })),
}));

// Mock api/share (required by SharedLayoutImporter)
vi.mock('@/core/api/share', () => ({
  fetchShare: vi.fn(),
}));

// Mock result helpers (used by SharedLayoutBanner for atomic API)
vi.mock('@/core/result', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...(actual as Record<string, unknown>),
    isOk: vi.fn((result) => result?.ok === true),
    isErr: vi.fn((result) => result?.ok !== true),
    getUserMessage: vi.fn(() => 'An error occurred'),
  };
});

const mockLayout: Layout = {
  version: '1.0',
  name: 'Shared Layout',
  drawer: { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(12) },
  printBedSize: mm(256),
  gridUnitMm: mm(42),
  heightUnitMm: mm(7),
  categories: [{ id: categoryId('cat1'), name: 'Category', color: '#ff0000' }],
  layers: [{ id: layerId('layer1'), name: 'Layer 1', height: heightUnits(3) }],
  bins: [],
};

describe('SharedLayoutBanner', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAllStores();

    useSharedPreviewStore.getState().clearSharedLayoutPreview();

    useLayoutStore.setState({
      layout: mockLayout,
      activeLayoutId: SHARED_PREVIEW_ID,
    });

    useLibraryStore.setState({
      library: {
        version: '1.0',
        activeLayoutId: layoutId('existing-layout'),
        entries: [
          {
            id: layoutId('existing-layout'),
            name: 'Existing Layout',
            createdAt: Date.now(),
            modifiedAt: Date.now(),
            preview: {
              drawerWidth: gridUnits(10),
              drawerDepth: gridUnits(8),
              drawerHeight: heightUnits(12),
              binCount: 0,
              layerCount: 1,
            },
          },
        ],
        settings: { authorName: '' },
      },
      isLoaded: true,
    });

    useToastStore.setState({
      toasts: [],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('visibility', () => {
    it('does not render when sharedLayoutPreview is null', () => {
      useSharedPreviewStore.getState().clearSharedLayoutPreview();

      const { container } = render(<SharedLayoutBanner />);

      expect(container.firstChild).toBeNull();
    });

    it('renders when sharedLayoutPreview is set', () => {
      useSharedPreviewStore.getState().setSharedLayoutPreview(mockLayout, 'Shared Layout');

      render(<SharedLayoutBanner />);

      expect(screen.getByText('share.banner.viewingLayout')).toBeInTheDocument();
    });
  });

  it('keeps the toasts of a phone below it while it shows', () => {
    const resize: (() => void)[] = [];
    class Observer {
      constructor(measure: () => void) {
        resize.push(measure);
      }
      observe = vi.fn();
      disconnect = vi.fn();
    }
    vi.stubGlobal('ResizeObserver', Observer);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      bottom: 76,
    } as DOMRect);
    const room = () => document.documentElement.style.getPropertyValue('--preview-bar');
    useSharedPreviewStore.getState().setSharedLayoutPreview(mockLayout, 'Original Name');

    const { unmount } = render(<SharedLayoutBanner />);
    resize.forEach((measure) => measure());
    expect(room()).toBe('76px');

    unmount();
    expect(room()).toBe('');
    vi.unstubAllGlobals();
  });

  describe('content', () => {
    beforeEach(() => {
      useSharedPreviewStore.getState().setSharedLayoutPreview(mockLayout, 'Original Name');
    });

    it('displays the original layout name', () => {
      render(<SharedLayoutBanner />);

      expect(screen.getByText('share.banner.viewingLayout')).toBeInTheDocument();
    });

    it('has Save to My Layouts button', () => {
      render(<SharedLayoutBanner />);

      expect(
        screen.getByRole('button', { name: 'share.banner.saveToMyLayouts' })
      ).toBeInTheDocument();
    });

    it('has Discard button', () => {
      render(<SharedLayoutBanner />);

      expect(
        screen.getByRole('button', { name: 'share.banner.discardConfirm' })
      ).toBeInTheDocument();
    });
  });

  describe('accessibility', () => {
    beforeEach(() => {
      useSharedPreviewStore.getState().setSharedLayoutPreview(mockLayout, 'Shared Layout');
    });

    it('has role="alert" for screen readers', () => {
      render(<SharedLayoutBanner />);

      expect(screen.getByRole('alert')).toBeInTheDocument();
    });

    it('has aria-live="polite" for announcements', () => {
      render(<SharedLayoutBanner />);

      const banner = screen.getByRole('alert');
      expect(banner).toHaveAttribute('aria-live', 'polite');
    });
  });

  describe('styling', () => {
    beforeEach(() => {
      useSharedPreviewStore.getState().setSharedLayoutPreview(mockLayout, 'Shared Layout');
    });

    it('draws its on-accent text on the accent surface', () => {
      render(<SharedLayoutBanner />);

      expect(screen.getByRole('alert')).toHaveClass('bg-accent', 'text-on-accent');
    });

    it('draws both buttons on the surface pair, whose contrast does not depend on the accent', () => {
      render(<SharedLayoutBanner />);

      for (const name of ['share.banner.saveToMyLayouts', 'share.banner.discardConfirm']) {
        expect(screen.getByRole('button', { name })).toHaveClass(
          'bg-surface',
          'text-content',
          'hover:bg-surface-hover',
          'hover:text-content'
        );
      }
    });

    it('gives every class it renders a CSS rule', async () => {
      const { container } = render(<SharedLayoutBanner />);

      const classNames = [...container.querySelectorAll('[class]')].flatMap((element) =>
        (element.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
      );
      expect(classNames.length).toBeGreaterThan(0);
      expect(await findClassesWithoutCss(classNames)).toEqual([]);
    });
  });

  describe('save action', () => {
    beforeEach(() => {
      useSharedPreviewStore.getState().setSharedLayoutPreview(mockLayout, 'Original Name');
    });

    it('clears shared preview state after saving', async () => {
      render(<SharedLayoutBanner />);

      fireEvent.click(screen.getByRole('button', { name: 'share.banner.saveToMyLayouts' }));

      await waitFor(() => {
        expect(useSharedPreviewStore.getState().sharedPreview).toBeNull();
      });
    });

    it('creates entry in library store', async () => {
      render(<SharedLayoutBanner />);

      const initialCount = useLibraryStore.getState().library.entries.length;

      fireEvent.click(screen.getByRole('button', { name: 'share.banner.saveToMyLayouts' }));

      await waitFor(() => {
        const newCount = useLibraryStore.getState().library.entries.length;
        expect(newCount).toBe(initialCount + 1);
      });
    });

    it("makes the saved layout the library's active layout", async () => {
      render(<SharedLayoutBanner />);

      fireEvent.click(screen.getByRole('button', { name: 'share.banner.saveToMyLayouts' }));

      await waitFor(() => {
        expect(useLibraryStore.getState().library.activeLayoutId).toBe('newid123test');
      });
    });

    it('names the saved copy with the translated imported suffix', async () => {
      render(<SharedLayoutBanner />);

      fireEvent.click(screen.getByRole('button', { name: 'share.banner.saveToMyLayouts' }));

      await waitFor(() => {
        expect(createLayoutEntry).toHaveBeenCalledWith(
          expect.objectContaining({ name: 'layouts.importedName' }),
          expect.anything(),
          expect.objectContaining({
            name: 'layouts.importedName',
            forkedFrom: { name: 'Original Name' },
          })
        );
      });
    });

    it('shows success toast after saving', async () => {
      render(<SharedLayoutBanner />);

      fireEvent.click(screen.getByRole('button', { name: 'share.banner.saveToMyLayouts' }));

      await waitFor(() => {
        const toasts = useToastStore.getState().toasts;
        expect(toasts.length).toBeGreaterThan(0);
        expect(toasts[0].type).toBe('success');
      });
    });
  });

  describe('discard action', () => {
    beforeEach(() => {
      useSharedPreviewStore.getState().setSharedLayoutPreview(mockLayout, 'Shared Layout');
    });

    it('shows confirmation dialog when clicking Discard', () => {
      render(<SharedLayoutBanner />);

      fireEvent.click(screen.getByRole('button', { name: 'share.banner.discardConfirm' }));

      // Confirmation dialog should appear
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByText('share.banner.discardTitle')).toBeInTheDocument();
    });

    it('clears shared preview state after confirming discard', async () => {
      render(<SharedLayoutBanner />);

      // Click discard to show dialog
      fireEvent.click(screen.getByRole('button', { name: 'share.banner.discardConfirm' }));
      // Confirm in dialog (the danger-variant button inside the dialog)
      const dialog = screen.getByRole('dialog');
      const confirmButton = dialog.querySelector('.to-danger') as HTMLElement;
      fireEvent.click(confirmButton);

      await waitFor(() => {
        expect(useSharedPreviewStore.getState().sharedPreview).toBeNull();
      });
    });

    it('shows info toast after confirming discard', async () => {
      render(<SharedLayoutBanner />);

      // Click discard to show dialog
      fireEvent.click(screen.getByRole('button', { name: 'share.banner.discardConfirm' }));
      // Confirm in dialog
      const dialog = screen.getByRole('dialog');
      const confirmButton = dialog.querySelector('.to-danger') as HTMLElement;
      fireEvent.click(confirmButton);

      await waitFor(() => {
        const toasts = useToastStore.getState().toasts;
        expect(toasts.length).toBeGreaterThan(0);
        expect(toasts[0].type).toBe('info');
      });
    });

    it('restores previous layout after confirming discard', async () => {
      render(<SharedLayoutBanner />);

      // Click discard to show dialog
      fireEvent.click(screen.getByRole('button', { name: 'share.banner.discardConfirm' }));
      // Confirm in dialog
      const dialog = screen.getByRole('dialog');
      const confirmButton = dialog.querySelector('.to-danger') as HTMLElement;
      fireEvent.click(confirmButton);

      // Check that layout store was updated (handleDiscard is async)
      await waitFor(() => {
        const layoutState = useLayoutStore.getState();
        expect(layoutState.activeLayoutId).toBe('previous-layout');
      });
    });

    it('keeps the preview and shows an error when storage refuses the previous layout', async () => {
      vi.mocked(initializeLayoutLibrary).mockResolvedValueOnce(
        err(storageUnavailable('indexedDB'))
      );
      render(<SharedLayoutBanner />);

      fireEvent.click(screen.getByRole('button', { name: 'share.banner.discardConfirm' }));
      const dialog = screen.getByRole('dialog');
      fireEvent.click(dialog.querySelector('.to-danger') as HTMLElement);

      await waitFor(() => {
        expect(useToastStore.getState().toasts.map(({ type }) => type)).toEqual(['error']);
      });
      expect(useSharedPreviewStore.getState().sharedPreview).not.toBeNull();
      expect(useLayoutStore.getState().activeLayoutId).toBe(SHARED_PREVIEW_ID);
    });

    it('keeps the restored layout active when a library write is in flight', async () => {
      let release = (): void => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      // This write read the library before the discard, and adds a copy to it.
      const held = queueLibraryWrite(async (library) => {
        await gate;
        useLibraryStore.getState().setLibrary({
          ...library,
          entries: [...library.entries, { ...library.entries[0], id: layoutId('copy') }],
        });
      });
      render(<SharedLayoutBanner />);

      fireEvent.click(screen.getByRole('button', { name: 'share.banner.discardConfirm' }));
      const dialog = screen.getByRole('dialog');
      fireEvent.click(dialog.querySelector('.to-danger') as HTMLElement);
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
        release();
        await held;
      });

      await waitFor(() => {
        expect(useSharedPreviewStore.getState().sharedPreview).toBeNull();
      });
      const { library } = useLibraryStore.getState();
      expect(library.activeLayoutId).toBe('previous-layout');
      expect(library.entries.map((entry) => entry.id)).toEqual(['existing-layout', 'copy']);
    });

    it('does not discard when clicking the translated keep-viewing button', () => {
      render(<SharedLayoutBanner />);

      // Click discard to show dialog
      fireEvent.click(screen.getByRole('button', { name: 'share.banner.discardConfirm' }));
      // Cancel in dialog
      fireEvent.click(screen.getByRole('button', { name: 'share.banner.keepViewing' }));

      // State should remain unchanged
      expect(useSharedPreviewStore.getState().sharedPreview).not.toBeNull();
      expect(useSharedPreviewStore.getState().sharedPreview?.originalName).toBe('Shared Layout');
    });
  });

  describe('while the storage is slow', () => {
    const secondLayout: Layout = { ...mockLayout, name: 'Second' };
    const editedLayout: Layout = { ...mockLayout, name: 'First, edited' };

    const openSecond = (): void => {
      useLayoutStore.getState().importLayout(secondLayout, SHARED_PREVIEW_ID, 'init');
      useSharedPreviewStore.getState().setSharedLayoutPreview(secondLayout, 'Second');
    };

    const leaveToOwnLayout = (): void => {
      useLayoutStore.getState().importLayout(mockLayout, layoutId('existing-layout'), 'init');
      useSharedPreviewStore.getState().clearSharedLayoutPreview();
    };

    const pressSave = (): void => {
      fireEvent.click(screen.getByRole('button', { name: 'share.banner.saveToMyLayouts' }));
    };

    const confirmDiscard = (): void => {
      fireEvent.click(screen.getByRole('button', { name: 'share.banner.discardConfirm' }));
      const dialog = screen.getByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: 'share.banner.discardConfirm' }));
    };

    async function pressWhileWaiting(waiting: () => void, press: () => void): Promise<void> {
      const storage = Promise.withResolvers<undefined>();
      void queueLibraryWrite(() => storage.promise);
      void queueLibraryWrite(waiting);
      render(<SharedLayoutBanner />);
      press();
      await act(async () => {
        storage.resolve(undefined);
        await queueLibraryWrite(() => undefined);
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }

    const toastTypes = () => useToastStore.getState().toasts.map(({ type }) => type);

    beforeEach(() => {
      useSharedPreviewStore.getState().setSharedLayoutPreview(mockLayout, 'First');
      useLayoutStore.setState({ layout: editedLayout });
    });

    it('saves the first layout with its edits, and keeps the second one open', async () => {
      const edited = { ...editedLayout, printBedSize: mm(200) };
      useLayoutStore.setState({ layout: edited });

      await pressWhileWaiting(openSecond, pressSave);

      expect(createLayoutEntry).toHaveBeenCalledExactlyOnceWith(
        { ...edited, name: 'layouts.importedName' },
        expect.anything(),
        { name: 'layouts.importedName', forkedFrom: { name: 'First' }, activate: false }
      );
      const { library } = useLibraryStore.getState();
      expect(library.entries.map(({ id }) => id)).toEqual(['existing-layout', 'newid123test']);
      expect(library.activeLayoutId).toBe('existing-layout');
      expect(toastTypes()).toEqual(['success']);
      expect(useSharedPreviewStore.getState().sharedPreview?.originalName).toBe('Second');
      expect(useLayoutStore.getState().activeLayoutId).toBe(SHARED_PREVIEW_ID);
      expect(useLayoutStore.getState().layout.name).toBe('Second');
      expect(
        screen.getByRole('button', { name: 'share.banner.saveToMyLayouts' })
      ).not.toBeDisabled();
    });

    it('says that the save failed when an own layout opened before it', async () => {
      await pressWhileWaiting(leaveToOwnLayout, pressSave);

      expect(createLayoutEntry).not.toHaveBeenCalled();
      expect(toastTypes()).toEqual(['error']);
      expect(useLayoutStore.getState().activeLayoutId).toBe('existing-layout');
    });

    it('keeps the second layout open when the person discards the first one', async () => {
      await pressWhileWaiting(openSecond, confirmDiscard);

      expect(initializeLayoutLibrary).not.toHaveBeenCalled();
      expect(useSharedPreviewStore.getState().sharedPreview?.originalName).toBe('Second');
      expect(useLayoutStore.getState().activeLayoutId).toBe(SHARED_PREVIEW_ID);
      expect(useLayoutStore.getState().layout.name).toBe('Second');
      expect(toastTypes()).toEqual([]);
    });

    it.each([
      ['save', 'share-saved', pressSave],
      ['discard', 'share-discarded', confirmDiscard],
    ])('closes only the link of the first layout on a %s', async (_name, shareId, press) => {
      useSharedPreviewStore
        .getState()
        .setSharedLayoutPreview(mockLayout, 'First', undefined, shareId, 'view');
      const openOther = (): void => {
        openSecond();
        useSharedPreviewStore
          .getState()
          .setSharedLayoutPreview(secondLayout, 'Second', undefined, `${shareId}-2`, 'view');
      };

      await pressWhileWaiting(openOther, press);

      expect(isLinkClosed(shareId)).toBe(true);
      expect(isLinkClosed(`${shareId}-2`)).toBe(false);
    });

    it.each([
      ['save', pressSave, 'newid123test'],
      ['discard', confirmDiscard, 'previous-layout'],
    ])(
      'closes the preview on a %s when the waiting link is the same one',
      async (_name, press, openId) => {
        const reopened = { ...mockLayout };
        rememberPreviewHash(mockLayout, '#share=first');
        rememberPreviewHash(reopened, '#share=first');
        const openAgain = (): void => {
          useLayoutStore.getState().importLayout(reopened, SHARED_PREVIEW_ID, 'init');
          useSharedPreviewStore.getState().setSharedLayoutPreview(reopened, 'First');
        };

        await pressWhileWaiting(openAgain, press);

        expect(useSharedPreviewStore.getState().sharedPreview).toBeNull();
        expect(useLayoutStore.getState().activeLayoutId).toBe(openId);
      }
    );

    it('keeps the edits in the saved copy when the waiting link is the same one', async () => {
      const edited = { ...editedLayout, printBedSize: mm(200) };
      const reopened = { ...mockLayout };
      rememberPreviewHash(mockLayout, '#share=first');
      rememberPreviewHash(reopened, '#share=first');
      useLayoutStore.setState({ layout: edited });

      await pressWhileWaiting(() => {
        useLayoutStore.getState().importLayout(reopened, SHARED_PREVIEW_ID, 'init');
        useSharedPreviewStore.getState().setSharedLayoutPreview(reopened, 'First');
      }, pressSave);

      expect(createLayoutEntry).toHaveBeenCalledExactlyOnceWith(
        { ...edited, name: 'layouts.importedName' },
        expect.anything(),
        expect.objectContaining({ activate: true })
      );
    });

    it('saves and opens the first layout when no second link waits', async () => {
      await pressWhileWaiting(() => undefined, pressSave);

      expect(useLibraryStore.getState().library.activeLayoutId).toBe('newid123test');
      expect(useLayoutStore.getState().activeLayoutId).toBe('newid123test');
      expect(useSharedPreviewStore.getState().sharedPreview).toBeNull();
      expect(toastTypes()).toEqual(['success']);
    });

    it('returns to the previous layout on a discard when no second link waits', async () => {
      await pressWhileWaiting(() => undefined, confirmDiscard);

      expect(useLayoutStore.getState().activeLayoutId).toBe('previous-layout');
      expect(useSharedPreviewStore.getState().sharedPreview).toBeNull();
      expect(toastTypes()).toEqual(['info']);
    });
  });

  describe('edge cases', () => {
    it('handles missing sharedLayoutOriginalName gracefully', () => {
      useSharedPreviewStore.getState().setSharedLayoutPreview(mockLayout);

      render(<SharedLayoutBanner />);

      // Should render without crashing - the translation doesn't show the name
      expect(screen.getByText('share.banner.viewingLayout')).toBeInTheDocument();
    });

    it('handles empty layout name', () => {
      const emptyNameLayout = { ...mockLayout, name: '' };
      useSharedPreviewStore.getState().setSharedLayoutPreview(emptyNameLayout, '');
      useLayoutStore.setState({ layout: emptyNameLayout });

      render(<SharedLayoutBanner />);

      // Should still render without crashing
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });
  });
});
