import type { ReactElement } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  fireEvent,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastContainer } from '@/shared/components/Toast';
import { useSettingsStore } from '@/core/store/settings';
import { DesignListDialog } from '@/features/bin-designer/components/DesignListDialog';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { err, ok, storageUnavailable } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import { INITIAL_TOAST_STATE, useToastStore } from '@/core/store/toast';
import type { Toast } from '@/core/store/toast';
import type { SavedDesign } from '@/features/bin-designer/types';
import { designId } from '@/core/types';
import { loadRegistry, upsertRegistryEntry } from '@/features/bin-designer/store/customBinRegistry';
import {
  _resetDesignSaveGate,
  registerOpenDesignFlush,
  settleDesignSaves,
  trackDesignWrite,
} from '@/features/bin-designer/hooks/designSaveGate';
import { useAutoSave } from '@/features/bin-designer/hooks/useAutoSave';
import * as DesignerStorage from '@/features/bin-designer/storage/DesignerStorage';
import { exportDesignJSON } from '@/features/bin-designer/utils/designJson';
import { deleteDesignWithUndo } from '@/features/bin-designer/utils/undoableDelete';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@/features/bin-designer/storage/DesignerStorage');
vi.mock('@/features/bin-designer/utils/undoableDelete', () => ({ deleteDesignWithUndo: vi.fn() }));

const mockDesigns: SavedDesign[] = [
  {
    id: designId('design-1'),
    name: 'Tool Holder',
    params: { ...DEFAULT_BIN_PARAMS, width: 3, depth: 2 },
    thumbnail: null,
    exportFileNameConfig: null,
    createdAt: '2026-01-20T10:00:00.000Z',
    updatedAt: '2026-01-22T12:00:00.000Z',
  },
  {
    id: designId('design-2'),
    name: 'Screw Bin',
    params: { ...DEFAULT_BIN_PARAMS, width: 1, depth: 1, height: 6 },
    thumbnail: 'data:image/png;base64,abc',
    exportFileNameConfig: null,
    createdAt: '2026-01-19T08:00:00.000Z',
    updatedAt: '2026-01-21T15:00:00.000Z',
  },
];

const pressUndo = (toast: Toast): Promise<void> =>
  act(async () => {
    await Promise.resolve(toast.action?.onClick());
  });

describe('DesignListDialog', () => {
  const onClose = vi.fn();

  beforeEach(async () => {
    vi.clearAllMocks();
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      currentDesignId: 'design-1',
      designName: 'Tool Holder',
      itemKind: 'bin',
    });

    // Set up the mock for listDesigns
    const DesignerStorage = await import('@/features/bin-designer/storage/DesignerStorage');
    vi.mocked(DesignerStorage.listDesigns).mockResolvedValue(ok(mockDesigns));
    vi.mocked(DesignerStorage.loadDesign).mockImplementation((id) =>
      Promise.resolve(ok({ ...mockDesigns[0], id }))
    );
    vi.mocked(deleteDesignWithUndo).mockImplementation(async (id) =>
      ok(async () => ok({ ...mockDesigns[id === 'design-1' ? 0 : 1], updatedAt: 'later' }))
    );
    vi.mocked(DesignerStorage.duplicateDesign).mockResolvedValue(
      ok({ ...mockDesigns[0], id: designId('design-3'), name: 'Copy of Tool Holder' })
    );
    vi.mocked(DesignerStorage.updateDesignName).mockResolvedValue(
      ok({ ...mockDesigns[0], name: 'Renamed' })
    );
  });

  it('renders nothing when closed', () => {
    const { container } = render(<DesignListDialog open={false} onClose={onClose} />);
    expect(container.innerHTML).toBe('');
  });

  it('renders dialog with header when open', async () => {
    render(<DesignListDialog open={true} onClose={onClose} />);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Saved designs')).toBeInTheDocument();
    expect(screen.getByText('New design')).toBeInTheDocument();
  });

  it('loads and displays saved designs', async () => {
    render(<DesignListDialog open={true} onClose={onClose} />);

    await waitFor(() => {
      expect(screen.getByText('Tool Holder')).toBeInTheDocument();
      expect(screen.getByText('Screw Bin')).toBeInTheDocument();
    });
  });

  it('shows empty state when no designs exist', async () => {
    const DesignerStorage = await import('@/features/bin-designer/storage/DesignerStorage');
    vi.mocked(DesignerStorage.listDesigns).mockResolvedValue(ok([]));

    render(<DesignListDialog open={true} onClose={onClose} />);

    await waitFor(() => {
      expect(screen.getByText('No saved designs yet')).toBeInTheDocument();
    });
  });

  it('highlights the currently active design with badge', async () => {
    render(<DesignListDialog open={true} onClose={onClose} />);

    await waitFor(() => {
      expect(screen.getByText('Tool Holder')).toBeInTheDocument();
    });

    // The active design should have an "Active" badge
    expect(screen.getByText('Active')).toBeInTheDocument();
  });

  // The load itself belongs to useDesignerUrlSync, which waits for the open
  // design's edits to land before reading the one picked here.
  it('opens a design through its URL by clicking on the item', async () => {
    render(<DesignListDialog open={true} onClose={onClose} />);

    await waitFor(() => {
      expect(screen.getByText('Screw Bin')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Screw Bin'));

    expect(window.location.pathname).toBe('/designer');
    expect(window.location.search).toBe('?id=design-2');
    expect(useDesignerStore.getState().currentDesignId).toBe('design-1');
    expect(onClose).toHaveBeenCalled();
    window.history.replaceState(null, '', '/');
  });

  it('goes back to the active design when it is picked while another pick is loading', async () => {
    render(<DesignListDialog open={true} onClose={onClose} />);
    await waitFor(() => {
      expect(screen.getByText('Screw Bin')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Screw Bin'));
    fireEvent.click(screen.getByText('Tool Holder'));

    expect(window.location.search).toBe('?id=design-1');
    window.history.replaceState(null, '', '/');
  });

  it('closes dialog when clicking the active design', async () => {
    window.history.replaceState(null, '', '/designer?id=design-1');
    const pushState = vi.spyOn(window.history, 'pushState');
    render(<DesignListDialog open={true} onClose={onClose} />);

    await waitFor(() => {
      expect(screen.getByText('Tool Holder')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Tool Holder'));

    expect(pushState).not.toHaveBeenCalled();
    expect(useDesignerStore.getState().currentDesignId).toBe('design-1');
    expect(onClose).toHaveBeenCalled();
    pushState.mockRestore();
    window.history.replaceState(null, '', '/');
  });

  it('creates new design and closes dialog', async () => {
    render(<DesignListDialog open={true} onClose={onClose} />);

    await waitFor(() => {
      expect(screen.getByText('Tool Holder')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('New design'));

    await waitFor(() => {
      expect(useDesignerStore.getState().currentDesignId).toBeNull();
    });
    expect(useDesignerStore.getState().designName).toBe('Untitled Bin');
    expect(onClose).toHaveBeenCalled();
  });

  it('drops a new design asked for before the dialog was dismissed', async () => {
    let land = (): void => {};
    trackDesignWrite(
      new Promise<boolean>((resolve) => {
        land = () => resolve(true);
      })
    );
    const { rerender } = render(<DesignListDialog open={true} onClose={onClose} />);
    await waitFor(() => {
      expect(screen.getByText('Tool Holder')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('New design'));
    rerender(<DesignListDialog open={false} onClose={onClose} />);
    land();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(useDesignerStore.getState().currentDesignId).toBe('design-1');
  });

  it('keeps the open design when its edits could not be saved before a new one', async () => {
    const unregister = registerOpenDesignFlush(() => {
      trackDesignWrite(Promise.resolve(false));
    });
    render(<DesignListDialog open={true} onClose={onClose} />);

    await waitFor(() => {
      expect(screen.getByText('Tool Holder')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('New design'));

    await waitFor(() => {
      expect(useToastStore.getState().toasts.some((toast) => toast.message === 'Save failed')).toBe(
        true
      );
    });
    expect(useDesignerStore.getState().currentDesignId).toBe('design-1');
    unregister();
  });

  it('opens overflow menu and shows actions', async () => {
    render(<DesignListDialog open={true} onClose={onClose} />);

    await waitFor(() => {
      expect(screen.getByText('Screw Bin')).toBeInTheDocument();
    });

    // Find and click the overflow menu button for Screw Bin
    const moreButtons = screen.getAllByRole('button', { name: /more actions/i });
    expect(moreButtons.length).toBeGreaterThan(0);

    // Click the menu button for the second design (Screw Bin)
    fireEvent.click(moreButtons[1]); // Second design's menu

    // The menu should show Load, Download JSON, Rename, Duplicate, Delete options
    await waitFor(() => {
      expect(screen.getByRole('menuitem', { name: /^load$/i })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: /download json/i })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: /rename/i })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: /duplicate/i })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: /delete/i })).toBeInTheDocument();
    });
  });

  it('duplicates a design via overflow menu', async () => {
    const DesignerStorage = await import('@/features/bin-designer/storage/DesignerStorage');
    render(<DesignListDialog open={true} onClose={onClose} />);

    await waitFor(() => {
      expect(screen.getByText('Tool Holder')).toBeInTheDocument();
    });

    // Open overflow menu for first design
    const moreButtons = screen.getAllByRole('button', { name: /more actions/i });
    fireEvent.click(moreButtons[0]);

    // Click duplicate
    await waitFor(() => {
      expect(screen.getByRole('menuitem', { name: /duplicate/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('menuitem', { name: /duplicate/i }));

    await waitFor(() => {
      expect(DesignerStorage.duplicateDesign).toHaveBeenCalledWith('design-1');
    });
  });

  it('opens a new variant through its URL, after the parent has been saved', async () => {
    const DesignerStorage = await import('@/features/bin-designer/storage/DesignerStorage');
    const order: string[] = [];
    const unregister = registerOpenDesignFlush(() => {
      order.push('settle');
    });
    vi.mocked(DesignerStorage.createVariant).mockImplementation(() => {
      order.push('create');
      return Promise.resolve(
        ok({ ...mockDesigns[0], id: designId('design-variant'), name: 'Tool Holder (Variant)' })
      );
    });
    render(<DesignListDialog open={true} onClose={onClose} />);

    await waitFor(() => {
      expect(screen.getByText('Tool Holder')).toBeInTheDocument();
    });
    fireEvent.click(screen.getAllByRole('button', { name: /more actions/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('menuitem', { name: /create variant/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('menuitem', { name: /create variant/i }));

    await waitFor(() => {
      expect(window.location.search).toBe('?id=design-variant');
    });
    expect(order).toEqual(['settle', 'create']);
    expect(useDesignerStore.getState().currentDesignId).toBe('design-1');
    window.history.replaceState(null, '', '/');
    unregister();
  });

  it("does not create a variant while the parent's edits could not be saved", async () => {
    const DesignerStorage = await import('@/features/bin-designer/storage/DesignerStorage');
    const unregister = registerOpenDesignFlush(() => {
      trackDesignWrite(Promise.resolve(false));
    });
    render(<DesignListDialog open={true} onClose={onClose} />);

    await waitFor(() => {
      expect(screen.getByText('Tool Holder')).toBeInTheDocument();
    });
    fireEvent.click(screen.getAllByRole('button', { name: /more actions/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('menuitem', { name: /create variant/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('menuitem', { name: /create variant/i }));

    await waitFor(() => {
      expect(useToastStore.getState().toasts.some((toast) => toast.message === 'Save failed')).toBe(
        true
      );
    });
    expect(DesignerStorage.createVariant).not.toHaveBeenCalled();
    unregister();
  });

  it('deletes a design with two-click confirmation, and lists it again after Undo', async () => {
    useToastStore.setState(INITIAL_TOAST_STATE);
    render(<DesignListDialog open={true} onClose={onClose} />);

    await waitFor(() => {
      expect(screen.getByText('Screw Bin')).toBeInTheDocument();
    });

    // Open overflow menu for Screw Bin
    const moreButtons = screen.getAllByRole('button', { name: /more actions/i });
    fireEvent.click(moreButtons[1]);

    // First click - shows confirmation
    await waitFor(() => {
      expect(screen.getByRole('menuitem', { name: /delete/i })).toBeInTheDocument();
    });
    const deleteButton = screen.getByRole('menuitem', { name: /delete/i });
    fireEvent.click(deleteButton);

    // Second click - confirms deletion
    await waitFor(() => {
      expect(screen.getByText(/click again to delete/i)).toBeInTheDocument();
    });
    fireEvent.click(deleteButton);

    await waitFor(() => {
      expect(screen.queryByText('Screw Bin')).not.toBeInTheDocument();
    });
    expect(deleteDesignWithUndo).toHaveBeenCalledWith('design-2');
    const [toast] = useToastStore.getState().toasts;
    expect(toast).toMatchObject({ message: 'Deleted "Screw Bin"', duration: 10_000 });

    await pressUndo(toast);
    expect(await screen.findByText('Screw Bin')).toBeInTheDocument();
  });

  describe.each(['list', 'grid'] as const)('the arrow keys in the %s', (viewMode) => {
    beforeEach(() => {
      resetAllStores();
      useDesignerStore.setState({ currentDesignId: 'design-1' });
      useSettingsStore.getState().updateSetting('designListViewMode', viewMode);
    });

    it('stay in the open menu of a card', async () => {
      const user = userEvent.setup();
      render(<DesignListDialog open={true} onClose={onClose} />);
      (await screen.findByRole('button', { name: 'More actions for Tool Holder' })).focus();
      await user.keyboard('{Enter}');
      const items = screen.getAllByRole('menuitem');
      await waitFor(() => expect(items[0]).toHaveFocus());

      await user.keyboard('{ArrowDown}');
      expect(items[1]).toHaveFocus();
      await user.keyboard('{ArrowRight}');
      expect(items[1]).toHaveFocus();
      await user.keyboard('{ArrowLeft}');
      expect(items[1]).toHaveFocus();
      await user.keyboard('{End}');
      expect(items[items.length - 1]).toHaveFocus();
      await user.keyboard('{Home}');
      expect(items[0]).toHaveFocus();
      await user.keyboard('{ArrowUp}');
      expect(items[items.length - 1]).toHaveFocus();
    });

    it('move through the cards while no menu is open', async () => {
      const user = userEvent.setup();
      render(<DesignListDialog open={true} onClose={onClose} />);
      await screen.findByText('Screw Bin');
      const cards = within(screen.getByRole('listbox')).getAllByRole('option');
      cards[0].focus();

      await user.keyboard('{ArrowDown}');
      expect(cards[1]).toHaveFocus();
      await user.keyboard('{ArrowUp}');
      expect(cards[0]).toHaveFocus();
      await user.keyboard('{End}');
      expect(cards[1]).toHaveFocus();
      await user.keyboard('{Home}');
      expect(cards[0]).toHaveFocus();
    });
  });

  describe('where the focus goes after a delete', () => {
    beforeEach(() => {
      resetAllStores();
      useDesignerStore.setState({ currentDesignId: 'design-1' });
    });

    const focusedName = (): string | null => document.activeElement?.textContent ?? null;

    function expectFocusOnDesign(name: string): void {
      expect(document.activeElement).toHaveAttribute('role', 'option');
      expect(focusedName()).toContain(name);
    }

    async function deleteWithKeys(
      user: ReturnType<typeof userEvent.setup>,
      name: string
    ): Promise<void> {
      (await screen.findByRole('button', { name: `More actions for ${name}` })).focus();
      await user.keyboard('{Enter}');
      await waitFor(() => expect(document.activeElement).toHaveAttribute('role', 'menuitem'));
      await user.keyboard('{End}{Enter}{Enter}');
      await waitFor(() => expect(screen.queryByText(name)).not.toBeInTheDocument());
    }

    it.each(['list', 'grid'] as const)(
      'is on the next design in the %s, and the keyboard alone reaches Undo',
      async (viewMode) => {
        const user = userEvent.setup();
        useSettingsStore.getState().updateSetting('designListViewMode', viewMode);
        render(
          <>
            <ToastContainer />
            <DesignListDialog open={true} onClose={onClose} />
          </>
        );
        await deleteWithKeys(user, 'Tool Holder');
        expectFocusOnDesign('Screw Bin');

        for (let i = 0; i < 20 && focusedName() !== 'Undo'; i++) await user.tab();
        expect(screen.getByRole('button', { name: 'Undo' })).toHaveFocus();
        await user.keyboard('{Enter}');

        expect(await screen.findByText('Tool Holder')).toBeInTheDocument();
        await waitFor(() =>
          expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
        );
        await waitFor(() =>
          expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement)
        );
      }
    );

    it('is on a button of the window when no design is left', async () => {
      const DesignerStorage = await import('@/features/bin-designer/storage/DesignerStorage');
      vi.mocked(DesignerStorage.listDesigns).mockResolvedValueOnce(ok([mockDesigns[0]]));
      vi.mocked(DesignerStorage.listDesigns).mockResolvedValue(ok([]));
      render(<DesignListDialog open={true} onClose={onClose} />);
      await deleteWithKeys(userEvent.setup(), 'Tool Holder');
      expect(screen.getByRole('button', { name: 'Import' })).toHaveFocus();
    });

    it('is on a design after a delete of the selected ones', async () => {
      const user = userEvent.setup();
      render(<DesignListDialog open={true} onClose={onClose} />);
      await screen.findByText('Screw Bin');
      await user.click(screen.getByRole('button', { name: 'Select' }));
      await user.click(screen.getByText('Screw Bin'));
      await user.click(screen.getByRole('button', { name: 'Delete' }));
      const confirm = screen.getByRole('dialog', { name: 'Delete designs' });
      await user.click(within(confirm).getByRole('button', { name: 'Delete' }));
      await waitFor(() => expect(screen.queryByText('Screw Bin')).not.toBeInTheDocument());
      expectFocusOnDesign('Tool Holder');
    });
  });

  it('starts inline rename via overflow menu', async () => {
    render(<DesignListDialog open={true} onClose={onClose} />);

    await waitFor(() => {
      expect(screen.getByText('Tool Holder')).toBeInTheDocument();
    });

    // Open overflow menu
    const moreButtons = screen.getAllByRole('button', { name: /more actions/i });
    fireEvent.click(moreButtons[0]);

    // Click rename
    await waitFor(() => {
      expect(screen.getByRole('menuitem', { name: /rename/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('menuitem', { name: /rename/i }));

    // Check that an input appeared with the current name
    const input = screen.getByRole('textbox', { name: 'Design name' });
    expect(input).toBeInTheDocument();
    expect(input).toHaveValue('Tool Holder');
  });

  describe('renaming from the library', () => {
    const registryName = (): string | undefined =>
      loadRegistry().find((r) => r.id === 'design-1')?.name;

    async function renameFirstDesign(name: string): Promise<void> {
      render(<DesignListDialog open={true} onClose={onClose} />);
      await waitFor(() => {
        expect(screen.getByText('Tool Holder')).toBeInTheDocument();
      });
      fireEvent.click(screen.getAllByRole('button', { name: /more actions/i })[0]);
      await waitFor(() => {
        expect(screen.getByRole('menuitem', { name: /rename/i })).toBeInTheDocument();
      });
      fireEvent.click(screen.getByRole('menuitem', { name: /rename/i }));
      const input = screen.getByRole('textbox', { name: 'Design name' });
      fireEvent.change(input, { target: { value: name } });
      fireEvent.keyDown(input, { key: 'Enter' });
    }

    beforeEach(() => {
      localStorage.clear();
      useToastStore.setState(INITIAL_TOAST_STATE);
      upsertRegistryEntry({
        id: designId('design-1'),
        name: 'Tool Holder',
        width: 3,
        depth: 2,
        height: 6,
        updatedAt: '2026-01-22T12:00:00.000Z',
      });
    });

    it('renames the layout palette entry along with the design', async () => {
      await renameFirstDesign('Pliers');

      await waitFor(() => {
        expect(registryName()).toBe('Pliers');
      });
    });

    it('keeps the old name everywhere when the design cannot be saved', async () => {
      const DesignerStorage = await import('@/features/bin-designer/storage/DesignerStorage');
      vi.mocked(DesignerStorage.updateDesignName).mockResolvedValueOnce(
        err(storageUnavailable('indexedDB'))
      );

      await renameFirstDesign('Pliers');

      await waitFor(() => {
        expect(useToastStore.getState().toasts.map((toast) => toast.type)).toEqual(['error']);
      });
      expect(registryName()).toBe('Tool Holder');
      expect(screen.getByText('Tool Holder')).toBeInTheDocument();
      expect(screen.queryByText('Pliers')).not.toBeInTheDocument();
      expect(useDesignerStore.getState().designName).toBe('Tool Holder');
    });

    it('still renames the design when its palette entry cannot be written', async () => {
      const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError');
      });
      try {
        await renameFirstDesign('Pliers');

        await waitFor(() => {
          expect(useToastStore.getState().toasts.map((toast) => toast.type)).toEqual(['error']);
        });
        expect(screen.getByText('Pliers')).toBeInTheDocument();
        expect(useDesignerStore.getState().designName).toBe('Pliers');
      } finally {
        setItem.mockRestore();
      }
      expect(registryName()).toBe('Tool Holder');
    });
  });

  describe('when the designs cannot be read', () => {
    const LOAD_FAILED = 'Your designs could not load.';

    async function answerLoads(result: Result<SavedDesign[], StorageError>): Promise<void> {
      const { listDesigns } = await import('@/features/bin-designer/storage/DesignerStorage');
      vi.mocked(listDesigns).mockResolvedValue(result);
    }
    const unreadable = err(storageUnavailable('indexedDB'));

    it('says so in place of the empty state, and Try again loads the list', async () => {
      await answerLoads(unreadable);
      render(<DesignListDialog open={true} onClose={onClose} />);

      expect(await screen.findByRole('alert')).toHaveTextContent(LOAD_FAILED);
      expect(screen.queryByText('No saved designs yet')).not.toBeInTheDocument();

      await answerLoads(ok(mockDesigns));
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

      expect(await screen.findByText('Tool Holder')).toBeInTheDocument();
      expect(screen.getByText('Screw Bin')).toBeInTheDocument();
      expect(screen.queryByText(LOAD_FAILED)).not.toBeInTheDocument();
    });

    it('stays on the error while Try again fails too', async () => {
      await answerLoads(unreadable);
      render(<DesignListDialog open={true} onClose={onClose} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

      expect(screen.queryByText(LOAD_FAILED)).not.toBeInTheDocument();
      expect(await screen.findByText(LOAD_FAILED)).toBeInTheDocument();
      expect(screen.queryByText('No saved designs yet')).not.toBeInTheDocument();
    });

    describe('where the focus goes after Try again', () => {
      const tryAgain = (): HTMLElement => screen.getByRole('button', { name: 'Try again' });

      async function failFirstLoad(): Promise<void> {
        await answerLoads(unreadable);
        render(<DesignListDialog open={true} onClose={onClose} />);
        await screen.findByText(LOAD_FAILED);
      }

      function pressTryAgain(): void {
        tryAgain().focus();
        fireEvent.click(tryAgain());
      }

      it('stays in the dialog, and returns to Try again each time the read fails', async () => {
        await failFirstLoad();

        for (let press = 0; press < 2; press++) {
          pressTryAgain();
          expect(screen.queryByText(LOAD_FAILED)).not.toBeInTheDocument();
          expect(screen.getByRole('dialog')).toHaveFocus();

          await screen.findByText(LOAD_FAILED);
          expect(tryAgain()).toHaveFocus();
        }
      });

      it('is back on Try again in the moment that the message shows', async () => {
        await failFirstLoad();
        pressTryAgain();
        // An observer runs right after the change, before any effect that React defers.
        const focused = await new Promise<Element | null>((resolve) => {
          const observer = new MutationObserver(() => {
            if (!screen.queryByText(LOAD_FAILED)) return;
            observer.disconnect();
            resolve(document.activeElement);
          });
          observer.observe(document.body, { childList: true, subtree: true });
        });

        expect(focused).toBe(tryAgain());
      });

      it('moves to the first design when the read succeeds', async () => {
        await failFirstLoad();
        // The newest design is a branch, which its collapsed parent hides.
        const branch = {
          ...mockDesigns[1],
          id: designId('design-3'),
          name: 'Screw Bin 2',
          parentDesignId: designId('design-2'),
          updatedAt: '2026-01-23T12:00:00.000Z',
        };
        await answerLoads(ok([mockDesigns[1], branch]));
        pressTryAgain();

        await screen.findByText('Screw Bin');
        expect(screen.queryByText('Screw Bin 2')).not.toBeInTheDocument();
        expect(within(screen.getByRole('listbox')).getByRole('option')).toHaveFocus();
      });

      it('is left alone when it moved on during the read', async () => {
        await failFirstLoad();
        pressTryAgain();
        const importButton = screen.getByRole('button', { name: 'Import' });
        importButton.focus();

        await screen.findByText(LOAD_FAILED);
        expect(importButton).toHaveFocus();
      });
    });

    it('does not pass off the list from the last visit as the stored one', async () => {
      const { rerender } = render(<DesignListDialog open={true} onClose={onClose} />);
      await screen.findByText('Tool Holder');
      rerender(<DesignListDialog open={false} onClose={onClose} />);

      await answerLoads(unreadable);
      rerender(<DesignListDialog open={true} onClose={onClose} />);

      expect(await screen.findByText(LOAD_FAILED)).toBeInTheDocument();
      expect(screen.queryByText('Tool Holder')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Select' })).not.toBeInTheDocument();
    });
  });

  describe('when a change cannot be stored', () => {
    const toasts = (): { type: string; message: string }[] =>
      useToastStore.getState().toasts.map(({ type, message }) => ({ type, message }));

    const savedRows = (): HTMLElement[] =>
      within(screen.getByRole('listbox')).getAllByRole('option');

    async function selectBoth(): Promise<void> {
      render(<DesignListDialog open={true} onClose={onClose} />);
      await screen.findByText('Screw Bin');
      fireEvent.click(screen.getByRole('button', { name: 'Select' }));
      fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    }

    function deleteSelected(): void {
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
      const confirm = screen.getByRole('dialog', { name: 'Delete designs' });
      fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    }

    function addTag(dialogName: RegExp, tag: string, save: string): void {
      const dialog = screen.getByRole('dialog', { name: dialogName });
      const input = within(dialog).getByRole('textbox');
      fireEvent.change(input, { target: { value: tag } });
      fireEvent.keyDown(input, { key: 'Enter' });
      fireEvent.click(within(dialog).getByRole('button', { name: save }));
    }

    beforeEach(() => {
      useToastStore.setState(INITIAL_TOAST_STATE);
    });

    const failToDelete = (failing: string): void => {
      vi.mocked(deleteDesignWithUndo).mockImplementation(async (id) => {
        if (failing.includes(id)) return err(storageUnavailable('indexedDB'));
        return ok(async () => ok(mockDesigns[1]));
      });
    };

    it('keeps the one design that a bulk delete could not remove, still selected', async () => {
      failToDelete('design-1');
      await selectBoth();
      deleteSelected();

      await waitFor(() => {
        expect(screen.queryByText('Screw Bin')).not.toBeInTheDocument();
      });
      expect(toasts()).toEqual([
        { type: 'success', message: 'Deleted 1 design' },
        { type: 'error', message: 'Could not delete 1 design' },
      ]);
      expect(savedRows()).toHaveLength(1);
      expect(screen.getByText('Tool Holder')).toBeInTheDocument();
      expect(screen.getByText('1 selected')).toBeInTheDocument();

      await pressUndo(useToastStore.getState().toasts[0]);
      expect(await screen.findByText('Screw Bin')).toBeInTheDocument();
    });

    it('keeps the whole selection when a bulk delete removes nothing', async () => {
      failToDelete('design-1 design-2');
      await selectBoth();
      deleteSelected();

      await waitFor(() => {
        expect(toasts()).toEqual([{ type: 'error', message: 'Could not delete 2 designs' }]);
      });
      expect(savedRows()).toHaveLength(2);
      expect(screen.getByText('2 selected')).toBeInTheDocument();
    });

    it('ends the selection after a bulk delete that removes every design, and one Undo lists them all', async () => {
      await selectBoth();
      deleteSelected();

      await waitFor(() => {
        expect(toasts()).toEqual([{ type: 'success', message: 'Deleted 2 designs' }]);
      });
      expect(screen.queryByText(/ selected$/)).not.toBeInTheDocument();
      const both = new Set(['design-1', 'design-2']);
      expect(vi.mocked(deleteDesignWithUndo).mock.calls).toEqual([
        ['design-1', both],
        ['design-2', both],
      ]);

      await pressUndo(useToastStore.getState().toasts[0]);
      expect(await screen.findByText('Tool Holder')).toBeInTheDocument();
      expect(savedRows()).toHaveLength(2);
    });

    it('lists the new bin that a delete of every design opens, until Undo removes it', async () => {
      const { listDesigns } = await import('@/features/bin-designer/storage/DesignerStorage');
      const newBin = { ...mockDesigns[1], id: designId('design-9'), name: 'Untitled Bin' };
      await selectBoth();
      vi.mocked(listDesigns).mockResolvedValueOnce(ok([newBin]));
      deleteSelected();
      expect(await screen.findByText('Untitled Bin')).toBeInTheDocument();
      expect(savedRows()).toHaveLength(1);

      await pressUndo(useToastStore.getState().toasts[0]);
      await waitFor(() => expect(screen.queryByText('Untitled Bin')).not.toBeInTheDocument());
      expect(savedRows()).toHaveLength(2);
    });

    it('lists the new bin that opened when a bulk delete could not remove every design', async () => {
      const { listDesigns } = await import('@/features/bin-designer/storage/DesignerStorage');
      const newBin = { ...mockDesigns[1], id: designId('design-9'), name: 'Untitled Bin' };
      vi.mocked(deleteDesignWithUndo).mockImplementation(async (id) => {
        if (id === 'design-1') return err(storageUnavailable('indexedDB'));
        useDesignerStore.setState({ currentDesignId: newBin.id });
        return ok(async () => ok(mockDesigns[1]));
      });
      await selectBoth();
      vi.mocked(listDesigns).mockResolvedValueOnce(ok([newBin, mockDesigns[0]]));
      deleteSelected();
      expect(await screen.findByText('Untitled Bin')).toBeInTheDocument();
      expect(screen.getByText('Tool Holder')).toBeInTheDocument();
      expect(savedRows()).toHaveLength(2);
    });

    it('says that the tags of one design were not saved', async () => {
      const { updateDesignTags } = await import('@/features/bin-designer/storage/DesignerStorage');
      vi.mocked(updateDesignTags).mockResolvedValue(err(storageUnavailable('indexedDB')));
      render(<DesignListDialog open={true} onClose={onClose} />);
      await screen.findByText('Screw Bin');
      fireEvent.click(screen.getByRole('button', { name: 'More actions for Screw Bin' }));
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit tags' }));
      addTag(/Screw Bin/, 'kitchen', 'Save');

      await waitFor(() => {
        expect(toasts()).toEqual([
          { type: 'error', message: 'Could not save the tags of 1 design' },
        ]);
      });
      expect(screen.queryByText('kitchen')).not.toBeInTheDocument();
    });

    it('keeps selected only the design that a bulk tag could not save', async () => {
      const { updateDesignTags } = await import('@/features/bin-designer/storage/DesignerStorage');
      vi.mocked(updateDesignTags).mockImplementation((id, tags) =>
        Promise.resolve(
          id === 'design-1'
            ? err(storageUnavailable('indexedDB'))
            : ok({ ...mockDesigns[1], tags: [...tags] })
        )
      );
      await selectBoth();
      fireEvent.click(screen.getByRole('button', { name: 'Tag' }));
      addTag(/^Add tags to/, 'kitchen', 'Add tags');

      expect(await screen.findByText('1 selected')).toBeInTheDocument();
      expect(toasts()).toEqual([{ type: 'error', message: 'Could not save the tags of 1 design' }]);
      const tagged = savedRows().filter((row) => within(row).queryByText('kitchen'));
      expect(tagged).toHaveLength(1);
      expect(tagged[0]).toHaveTextContent('Screw Bin');

      vi.mocked(updateDesignTags).mockClear();
      fireEvent.click(screen.getByRole('button', { name: 'Tag' }));
      addTag(/^Add tags to/, 'garage', 'Add tags');
      await waitFor(() => {
        expect(updateDesignTags).toHaveBeenCalled();
      });
      expect(vi.mocked(updateDesignTags).mock.calls).toEqual([['design-1', ['garage']]]);
    });

    it('keeps the whole selection when a bulk tag saves nothing', async () => {
      const { updateDesignTags } = await import('@/features/bin-designer/storage/DesignerStorage');
      vi.mocked(updateDesignTags).mockResolvedValue(err(storageUnavailable('indexedDB')));
      await selectBoth();
      fireEvent.click(screen.getByRole('button', { name: 'Tag' }));
      addTag(/^Add tags to/, 'kitchen', 'Add tags');

      await waitFor(() => {
        expect(toasts()).toEqual([
          { type: 'error', message: 'Could not save the tags of 2 designs' },
        ]);
      });
      expect(screen.getByText('2 selected')).toBeInTheDocument();
    });
  });

  it('closes on backdrop click', async () => {
    render(<DesignListDialog open={true} onClose={onClose} />);

    fireEvent.click(screen.getByTestId('dialog-overlay'));

    expect(onClose).toHaveBeenCalled();
  });

  it('hands the selected bins to the copy of settings', async () => {
    render(<DesignListDialog open={true} onClose={onClose} />);
    await screen.findByText('Screw Bin');
    fireEvent.click(screen.getByRole('button', { name: 'Select' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    fireEvent.click(screen.getByRole('button', { name: 'Copy settings' }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(useDesignerStore.getState().ui.settingsSyncTargets?.toSorted()).toEqual(
      mockDesigns.map((design) => String(design.id)).toSorted()
    );
    useDesignerStore.getState().setSettingsSyncTargets(null);
  });

  it('copies the settings of the design whose menu is open', async () => {
    render(<DesignListDialog open={true} onClose={onClose} />);
    await screen.findByText('Screw Bin');
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Screw Bin' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy settings' }));
    expect(onClose).toHaveBeenCalledOnce();
    const { ui, setSettingsSyncTargets } = useDesignerStore.getState();
    expect(ui.settingsSyncTargets).toEqual([]);
    expect(ui.settingsSyncAsked).toEqual({
      sourceId: mockDesigns.find((design) => design.name === 'Screw Bin')?.id,
      ticked: null,
    });
    setSettingsSyncTargets(null);
  });

  describe('Reset this bin', () => {
    const openMenuOf = async (name: string): Promise<void> => {
      render(<DesignListDialog open={true} onClose={onClose} />);
      await screen.findByText('Screw Bin');
      fireEvent.click(screen.getByRole('button', { name: `More actions for ${name}` }));
      await screen.findByRole('menuitem', { name: 'Rename' });
    };
    const resetItem = () => screen.queryByRole('menuitem', { name: 'Reset this bin' });

    it('resets the open bin and closes the list', async () => {
      useDesignerStore.getState().setParam('width', 7);
      await openMenuOf('Tool Holder');
      fireEvent.click(screen.getByRole('menuitem', { name: 'Reset this bin' }));
      expect(onClose).toHaveBeenCalledOnce();
      expect(useDesignerStore.getState()).toMatchObject({
        params: { width: DEFAULT_BIN_PARAMS.width },
        currentDesignId: 'design-1',
        designName: 'Tool Holder',
      });
    });

    it('is not offered for a design that is not open', async () => {
      await openMenuOf('Screw Bin');
      expect(resetItem()).toBeNull();
    });

    it.each([
      ['a variant, which takes its settings from its parent', { variantOf: designId('design-2') }],
      ['a tool rack, which has no bin settings', { kind: 'toolRack' as const }],
    ])('is not offered for %s', async (_what, extra) => {
      vi.mocked(DesignerStorage.listDesigns).mockResolvedValue(
        ok([{ ...mockDesigns[0], ...extra }, mockDesigns[1]])
      );
      await openMenuOf('Tool Holder');
      expect(resetItem()).toBeNull();
    });
  });

  it('closes only the tag dialog on the first Escape', async () => {
    render(<DesignListDialog open={true} onClose={onClose} />);
    await screen.findByText('Screw Bin');
    fireEvent.click(screen.getByRole('button', { name: 'Select' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tag' }));
    expect(screen.getByRole('dialog', { name: /^Add tags to/ })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: /^Add tags to/ })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('saved designs export offers mesh formats for a multi-selection', async () => {
    render(<DesignListDialog open={true} onClose={onClose} />);
    await screen.findByText('Screw Bin');
    fireEvent.click(screen.getByRole('button', { name: 'Select' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));

    const dialog = screen.getByRole('dialog', { name: 'Export 2 designs' });
    expect(await within(dialog).findByText('Screw Bin')).toBeInTheDocument();
    const formats = within(dialog).getByRole('radiogroup', { name: 'Format' });
    const names = within(formats).getAllByRole('radio');
    expect(names.map(({ textContent }) => textContent)).toEqual(['3MF', 'STL', 'STEP', 'JSON']);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Export 2 designs' })).toBeNull();
    expect(screen.getByText('2 selected')).toBeInTheDocument();
  });

  it('closes on close button click', async () => {
    render(<DesignListDialog open={true} onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(onClose).toHaveBeenCalled();
  });

  it('renders isometric SVG thumbnails for designs', async () => {
    render(<DesignListDialog open={true} onClose={onClose} />);
    await screen.findByText('Screw Bin');

    const thumbnails = screen.getByRole('listbox').querySelectorAll('svg[aria-hidden="true"]');
    expect(thumbnails.length).toBeGreaterThan(0);
  });

  it('shows design dimensions in list', async () => {
    render(<DesignListDialog open={true} onClose={onClose} />);

    await waitFor(() => {
      expect(screen.getByText('Tool Holder')).toBeInTheDocument();
    });

    // Should show dimensions like "3×2×3u" (width×depth×height)
    // Tool Holder: width=3, depth=2, height=3 (from DEFAULT_BIN_PARAMS)
    expect(screen.getByText(/3×2×3u/)).toBeInTheDocument();
    // Screw Bin: width=1, depth=1, height=6
    expect(screen.getByText(/1×1×6u/)).toBeInTheDocument();
  });

  it('renders all designs when there are more than 9 saved', async () => {
    const manyDesigns: SavedDesign[] = Array.from({ length: 12 }, (_, i) => ({
      id: designId(`design-${i + 1}`),
      name: `Design ${i + 1}`,
      params: { ...DEFAULT_BIN_PARAMS, width: i + 1 },
      thumbnail: null,
      createdAt: '2026-01-20T10:00:00.000Z',
      updatedAt: new Date(2026, 0, 20 + i).toISOString(),
      exportFileNameConfig: null,
    }));

    const DesignerStorage = await import('@/features/bin-designer/storage/DesignerStorage');
    vi.mocked(DesignerStorage.listDesigns).mockResolvedValue(ok(manyDesigns));

    render(<DesignListDialog open={true} onClose={onClose} />);

    await waitFor(() => {
      expect(screen.getByText('Design 1')).toBeInTheDocument();
    });

    // All 12 designs should be in the DOM (scrollable, not clipped)
    for (let i = 1; i <= 12; i++) {
      expect(screen.getByText(`Design ${i}`)).toBeInTheDocument();
    }

    // The content wrapper must be a flex column (not overflow-hidden) to ensure the scroll chain works
    const dialog = screen.getByRole('dialog');
    const contentWrapper = dialog.querySelector('[aria-busy]');
    expect(contentWrapper).toHaveClass('flex', 'flex-col');
    expect(contentWrapper).not.toHaveClass('overflow-hidden');
  });

  it('offers set as default for new bins only while a bin is open', async () => {
    useDesignerStore.setState({ itemKind: 'toolRack' });
    const { unmount } = render(<DesignListDialog open={true} onClose={onClose} />);
    await waitFor(() => {
      expect(screen.getByText('Tool Holder')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /^More options/ }));
    expect(screen.getByRole('menuitem', { name: 'Set as default for new bins' })).toBeDisabled();
    unmount();

    useDesignerStore.setState({ itemKind: 'bin' });
    render(<DesignListDialog open={true} onClose={onClose} />);
    await waitFor(() => {
      expect(screen.getByText('Tool Holder')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /^More options/ }));
    expect(
      screen.getByRole('menuitem', { name: 'Set as default for new bins' })
    ).not.toBeDisabled();
  });

  describe('Import flow', () => {
    it('shows Import button in header', async () => {
      render(<DesignListDialog open={true} onClose={onClose} />);

      await waitFor(() => {
        expect(screen.getByText('Tool Holder')).toBeInTheDocument();
      });

      // Import button should be visible in the header
      expect(screen.getByRole('button', { name: 'Import' })).toBeInTheDocument();
    });

    it('shows import view when Import button is clicked', async () => {
      render(<DesignListDialog open={true} onClose={onClose} />);

      await waitFor(() => {
        expect(screen.getByText('Tool Holder')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: 'Import' }));

      // Import view should appear with paste prompt text
      await waitFor(() => {
        expect(screen.getByText('or paste design JSON')).toBeInTheDocument();
      });

      // Textarea should be present
      expect(screen.getByPlaceholderText('or paste design JSON')).toBeInTheDocument();

      // Design list should no longer be visible
      expect(screen.queryByText('Tool Holder')).not.toBeInTheDocument();
      expect(screen.queryByText('Screw Bin')).not.toBeInTheDocument();
    });

    it('returns to design list when cancel is clicked in import view', async () => {
      render(<DesignListDialog open={true} onClose={onClose} />);

      await waitFor(() => {
        expect(screen.getByText('Tool Holder')).toBeInTheDocument();
      });

      // Click Import button to show import view
      fireEvent.click(screen.getByRole('button', { name: 'Import' }));

      await waitFor(() => {
        expect(screen.getByText('or paste design JSON')).toBeInTheDocument();
      });

      // Click Cancel button in the import view
      const cancelButton = screen.getByRole('button', { name: 'Cancel' });
      fireEvent.click(cancelButton);

      // Design list should be visible again
      await waitFor(() => {
        expect(screen.getByText('Tool Holder')).toBeInTheDocument();
        expect(screen.getByText('Screw Bin')).toBeInTheDocument();
      });

      // Import view should be gone
      expect(screen.queryByPlaceholderText('or paste design JSON')).not.toBeInTheDocument();
    });

    describe('while the open design has an edit that is not stored yet', () => {
      const imported = { ...mockDesigns[1], id: designId('design-imported') };

      beforeEach(() => {
        resetAllStores();
        _resetDesignSaveGate();
        vi.mocked(DesignerStorage.saveDesign).mockResolvedValue(ok(imported));
      });

      afterEach(() => {
        cleanup();
        _resetDesignSaveGate();
        window.history.replaceState(null, '', '/');
      });

      async function importWithEdit() {
        renderHook(() => useAutoSave());
        act(() => useDesignerStore.getState().setParams({ height: 7 }));
        const view = render(<DesignListDialog open={true} onClose={onClose} />);
        await screen.findByText('Tool Holder');
        fireEvent.click(screen.getByRole('button', { name: 'Import' }));
        fireEvent.change(await screen.findByPlaceholderText('or paste design JSON'), {
          target: { value: exportDesignJSON('Screw Bin', DEFAULT_BIN_PARAMS) },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Import & load' }));
        return view;
      }

      it('stores the edit before it opens the file', async () => {
        const order: string[] = [];
        vi.mocked(DesignerStorage.updateDesignParams).mockImplementation((_id, params) => {
          order.push(`edit ${params.height}`);
          return Promise.resolve(ok({ ...mockDesigns[0], params }));
        });
        vi.mocked(DesignerStorage.saveDesign).mockImplementation(() => {
          order.push('file');
          return Promise.resolve(ok(imported));
        });
        await importWithEdit();
        await waitFor(() =>
          expect(useDesignerStore.getState().currentDesignId).toBe('design-imported')
        );
        expect(order).toEqual(['edit 7', 'file']);
        expect(onClose).toHaveBeenCalled();
      });

      it('keeps the open design and the import view when the edit cannot be stored', async () => {
        vi.mocked(DesignerStorage.updateDesignParams).mockResolvedValue(
          err(storageUnavailable('indexedDB', new Error('full')))
        );
        await importWithEdit();
        await waitFor(() =>
          expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual([
            'Save failed',
          ])
        );
        expect(DesignerStorage.saveDesign).not.toHaveBeenCalled();
        expect(useDesignerStore.getState()).toMatchObject({
          currentDesignId: 'design-1',
          params: { height: 7 },
        });
        expect(screen.getByRole('button', { name: 'Import & load' })).toBeEnabled();
        expect(onClose).not.toHaveBeenCalled();
      });

      const cancelImport = () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

      it.each<[string, (rerender: (ui: ReactElement) => void) => void]>([
        [
          'the dialog closes',
          (rerender) => rerender(<DesignListDialog open={false} onClose={onClose} />),
        ],
        ['the import is cancelled', cancelImport],
        [
          'the import is cancelled and the view opens again',
          () => {
            cancelImport();
            fireEvent.click(screen.getByRole('button', { name: 'Import' }));
          },
        ],
      ])('drops the file when %s before the edit is stored', async (_name, leave) => {
        let land = (): void => {};
        vi.mocked(DesignerStorage.updateDesignParams).mockImplementation(
          (_id, params) =>
            new Promise((resolve) => {
              land = () => resolve(ok({ ...mockDesigns[0], params }));
            })
        );
        const { rerender } = await importWithEdit();
        leave(rerender);
        await act(async () => {
          land();
          await settleDesignSaves();
        });
        expect(DesignerStorage.saveDesign).not.toHaveBeenCalled();
        expect(useDesignerStore.getState().currentDesignId).toBe('design-1');
      });
    });
  });
});
