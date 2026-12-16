import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { err, ok } from '@/core/result';
import { baseplateDesignId } from '@/core/types';
import { BaseplateLibraryModal } from './BaseplateLibraryModal';
import userEvent from '@testing-library/user-event';

const designs = [
  {
    id: baseplateDesignId('bp-1'),
    name: 'One',
    params: { magnetHoles: false },
    thumbnail: null,
    createdAt: '2024-01-01',
    updatedAt: '2024-01-01',
  },
  {
    id: baseplateDesignId('bp-2'),
    name: 'Two',
    params: { magnetHoles: false },
    thumbnail: null,
    createdAt: '2024-01-02',
    updatedAt: '2024-01-02',
  },
];

const mocks = vi.hoisted(() => ({
  switchActive: vi.fn(),
  saveCurrentAsNew: vi.fn(),
  addToast: vi.fn(),
  renameDesign: vi.fn(() => Promise.resolve(ok({}))),
  duplicateDesign: vi.fn(() => Promise.resolve(ok({}))),
  deleteDesign: vi.fn(() => Promise.resolve(ok(undefined))),
  setActiveBaseplate: vi.fn(),
  listDesigns: vi.fn(() => Promise.resolve(ok(designs))),
  designUsage: vi.fn(() => Promise.resolve(new Map([['bp-1', ['Kitchen', 'Garage']]]))),
}));

vi.mock('@/features/baseplate/utils/designUsers', () => ({
  designUsage: () => mocks.designUsage(),
}));

vi.mock('@/features/baseplate/storage/BaseplateStorage', () => ({
  listDesigns: () => mocks.listDesigns(),
}));

vi.mock('@/features/baseplate/hooks/useBaseplateLibrary', () => ({
  useBaseplateLibrary: () => ({
    list: [],
    activeBaseplateId: baseplateDesignId('bp-1'),
    switchActive: mocks.switchActive,
    saveCurrentAsNew: mocks.saveCurrentAsNew,
    forkActive: vi.fn(),
    renameDesign: mocks.renameDesign,
    duplicateDesign: mocks.duplicateDesign,
    deleteDesign: mocks.deleteDesign,
  }),
}));

vi.mock('@/core/store/layout', () => {
  const state = {
    activeLayoutId: 'layout-1',
    layout: {
      activeBaseplateId: baseplateDesignId('bp-1'),
      baseplateParams: { magnetHoles: false },
    },
  };
  return {
    useLayoutStore: Object.assign((selector: (s: unknown) => unknown) => selector(state), {
      getState: () => state,
    }),
  };
});

vi.mock('@/shared/contexts', () => ({
  useMutations: () => ({ setActiveBaseplate: mocks.setActiveBaseplate }),
}));

vi.mock('@/core/store/toast', () => ({
  useToastStore: (selector: (s: unknown) => unknown) => selector({ addToast: mocks.addToast }),
}));

vi.mock('@/i18n', () => ({
  useTranslation: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
  useLocale: () => ({ locale: 'en' }),
}));

describe('BaseplateLibraryModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = '';
  });

  it('does not render when closed', () => {
    render(<BaseplateLibraryModal isOpen={false} onClose={vi.fn()} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('loads and lists saved designs when open', async () => {
    render(<BaseplateLibraryModal isOpen onClose={vi.fn()} />);
    expect(await screen.findByText('One')).toBeInTheDocument();
    expect(screen.getByText('Two')).toBeInTheDocument();
  });

  it('names the layouts using each design', async () => {
    render(<BaseplateLibraryModal isOpen onClose={vi.fn()} />);
    expect(
      await screen.findByText('baseplate.library.usedBy:{"names":"Kitchen and Garage"}')
    ).toBeInTheDocument();
    expect(screen.getByText('baseplate.library.unused')).toBeInTheDocument();
  });

  it('closes via the close button', async () => {
    const onClose = vi.fn();
    render(<BaseplateLibraryModal isOpen onClose={onClose} />);
    await screen.findByText('One');
    fireEvent.click(screen.getByLabelText('baseplate.library.closeDialog'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape from a focused child despite the container stopPropagation', async () => {
    const onClose = vi.fn();
    render(<BaseplateLibraryModal isOpen onClose={onClose} />);
    await screen.findByText('One');
    // Dispatch a native event on the focused child so it propagates through the
    // container's stopPropagation. Only a capture-phase document listener fires
    // before that stop; a bubble-phase one would be starved (see the container's
    // onKeyDown). fireEvent.keyDown wouldn't exercise this — it invokes React
    // handlers directly rather than dispatching through the DOM.
    act(() => {
      screen
        .getByText('One')
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('opens the rename input from the overflow menu', async () => {
    render(<BaseplateLibraryModal isOpen onClose={vi.fn()} />);
    await screen.findByText('One');
    fireEvent.click(screen.getAllByRole('button', { name: /moreActions/ })[0]);
    fireEvent.click(screen.getByText('common.rename'));
    expect(screen.getByLabelText('baseplate.library.designName')).toBeInTheDocument();
  });

  // Wiring guard: the menu role advertises arrow traversal, so the shared
  // keyboard hook must stay attached.
  it('focuses the first item on open and traverses with the arrow keys', async () => {
    render(<BaseplateLibraryModal isOpen onClose={vi.fn()} />);
    await screen.findByText('One');
    fireEvent.click(screen.getAllByRole('button', { name: /moreActions/ })[0]);

    const items = screen.getAllByRole('menuitem');
    await waitFor(() => expect(items[0]).toHaveFocus());
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowDown' });
    expect(items[1]).toHaveFocus();
  });

  it('delete opens the warning dialog and confirming orphans the current layout', async () => {
    render(<BaseplateLibraryModal isOpen onClose={vi.fn()} />);
    await screen.findByText('One');

    fireEvent.click(screen.getAllByRole('button', { name: /moreActions/ })[0]);
    fireEvent.click(screen.getByText('common.delete'));

    // Warning dialog notes the active layout uses the design being deleted.
    expect(
      await screen.findByRole('dialog', { name: 'baseplate.library.deleteWarning.title' })
    ).toBeInTheDocument();
    expect(screen.getByText('baseplate.library.deleteWarning.usedByCurrent')).toBeInTheDocument();

    fireEvent.click(screen.getByText('baseplate.library.deleteWarning.confirm'));

    await waitFor(() => expect(mocks.deleteDesign).toHaveBeenCalledWith(baseplateDesignId('bp-1')));
    await waitFor(() =>
      expect(mocks.setActiveBaseplate).toHaveBeenCalledWith(null, { magnetHoles: false })
    );
  });

  it('dismissing the delete warning by its backdrop leaves the library open', async () => {
    // The warning portals out of the library's DOM but not out of its React
    // tree, so a click on the warning's backdrop bubbles to the library's.
    const onClose = vi.fn();
    render(<BaseplateLibraryModal isOpen onClose={onClose} />);
    await screen.findByText('One');
    fireEvent.click(screen.getAllByRole('button', { name: /moreActions/ })[0]);
    fireEvent.click(screen.getByText('common.delete'));
    const name = 'baseplate.library.deleteWarning.title';
    await screen.findByRole('dialog', { name });
    const backdrop = screen.getAllByTestId('dialog-overlay').at(-1);
    if (!backdrop) throw new Error('expected the warning backdrop');
    fireEvent.click(backdrop);
    expect(screen.queryByRole('dialog', { name })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes the delete warning only on the first Escape', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<BaseplateLibraryModal isOpen onClose={onClose} />);
    await screen.findByText('One');
    fireEvent.click(screen.getAllByRole('button', { name: /moreActions/ })[0]);
    fireEvent.click(screen.getByText('common.delete'));
    const name = 'baseplate.library.deleteWarning.title';
    await screen.findByRole('dialog', { name });

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('gives up a rename on Escape and stays open', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<BaseplateLibraryModal isOpen onClose={onClose} />);
    await screen.findByText('One');
    fireEvent.click(screen.getAllByRole('button', { name: /moreActions/ })[0]);
    fireEvent.click(screen.getByText('common.rename'));

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('opens a card menu above the library', async () => {
    render(<BaseplateLibraryModal isOpen onClose={vi.fn()} />);
    await screen.findByText('One');
    fireEvent.click(screen.getAllByRole('button', { name: /moreActions/ })[0]);
    expect(Number(screen.getByRole('menu').style.zIndex)).toBeGreaterThan(
      Number(screen.getByRole('dialog').style.zIndex)
    );
  });

  it('leaves Enter on a card’s menu button to the button', async () => {
    const onClose = vi.fn();
    render(<BaseplateLibraryModal isOpen onClose={onClose} />);
    await screen.findByText('One');
    const trigger = screen.getAllByRole('button', { name: /moreActions/ })[0];
    expect(fireEvent.keyDown(trigger, { key: 'Enter' })).toBe(true);
    await act(async () => {});
    expect(onClose).not.toHaveBeenCalled();
  });

  describe('New baseplate', () => {
    it('offers the action in the empty state instead of sending people to another tool', async () => {
      mocks.listDesigns.mockResolvedValueOnce(ok([]));
      mocks.saveCurrentAsNew.mockResolvedValue(
        ok({ id: baseplateDesignId('bp-new'), params: { magnetHoles: false } })
      );
      render(<BaseplateLibraryModal isOpen onClose={vi.fn()} />);

      expect(await screen.findByText('baseplate.library.empty')).toBeInTheDocument();
      const actions = screen.getAllByRole('button', { name: /baseplate\.library\.newBaseplate/ });
      expect(actions).toHaveLength(2);
      fireEvent.click(actions[1]);

      await waitFor(() => expect(mocks.saveCurrentAsNew).toHaveBeenCalled());
    });

    it('creates a design, activates it, and closes', async () => {
      mocks.saveCurrentAsNew.mockResolvedValue(
        ok({ id: baseplateDesignId('bp-new'), params: { magnetHoles: false } })
      );
      const onClose = vi.fn();
      render(<BaseplateLibraryModal isOpen onClose={onClose} />);

      fireEvent.click(await screen.findByText('baseplate.library.newBaseplate'));

      await waitFor(() =>
        expect(mocks.setActiveBaseplate).toHaveBeenCalledWith(baseplateDesignId('bp-new'), {
          magnetHoles: false,
        })
      );
      expect(onClose).toHaveBeenCalled();
    });

    // The failure used to be silent: the button re-enabled and the modal sat
    // there with no explanation — the same class of bug as.
    it('reports a failed create instead of silently doing nothing', async () => {
      mocks.saveCurrentAsNew.mockResolvedValue(err({ type: 'STORAGE_ERROR' }));
      const onClose = vi.fn();
      render(<BaseplateLibraryModal isOpen onClose={onClose} />);

      fireEvent.click(await screen.findByText('baseplate.library.newBaseplate'));

      await waitFor(() =>
        expect(mocks.addToast).toHaveBeenCalledWith('toast.baseplateSaveFailed', 'error')
      );
      expect(mocks.setActiveBaseplate).not.toHaveBeenCalled();
      // Stays open so the click can be retried.
      expect(onClose).not.toHaveBeenCalled();
    });
  });
});
