import { use } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useToastStore } from '@/core/store/toast';
import { useSessionStore } from '@/core/sync/session/useSession';
import { useViewStore } from '@/core/store/view';
import { ConfirmDialog } from '@/design-system';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import type { AskAiChangePreviewProps } from '@/features/ask-ai/components/AskAiChangePreview';
import { useDesignerStore } from '@/features/bin-designer/store';
import type * as HelpJump from '@/shared/help/helpJumpDispatcher';
import { jumpToHelpTarget, markJumpReady } from '@/shared/help/helpJumpDispatcher';
import { useProposalReviewStore } from '@/shared/changes/proposalReview';
import { noteSupporter } from '@/shared/supporter';
import { resetAllStores } from '@/test/testUtils';
import type * as Loader from '../askAiPanelLoader';
import { askAiPanel, preloadAskAiPanel, reloadAskAiPanel } from '@/shell/AskAi/askAiPanelLoader';
import { useAskAiShell } from '../AskAiShell';
import { AskAiMount } from './AskAiMount';

const screenSize = vi.hoisted(() => ({ isMobile: false, isTablet: false, viewportWidth: 1440 }));
vi.mock('@/shared/hooks/useResponsive', () => ({ useResponsive: () => screenSize }));

vi.mock('../askAiPanelLoader', async (importOriginal) => {
  const real = await importOriginal<typeof Loader>();
  return {
    askAiPanel: vi.fn(real.askAiPanel),
    reloadAskAiPanel: vi.fn(real.reloadAskAiPanel),
    preloadAskAiPanel: vi.fn(),
  };
});
vi.mock('@/shared/help/helpJumpDispatcher', async (importOriginal) => ({
  ...(await importOriginal<typeof HelpJump>()),
  jumpToHelpTarget: vi.fn(() => Promise.resolve(true)),
}));
vi.mock('@/shared/pwa/staleRecovery', () => ({
  isChunkLoadError: (error: unknown) =>
    error instanceof Error && error.message.includes('dynamically imported module'),
  recoverStaleBundle: vi.fn(() => Promise.resolve(false)),
}));

vi.mock('@/features/ask-ai/components/AskAiProposalReview', () => ({
  AskAiProposalReview: () => <div data-testid="proposal-review" />,
}));
vi.mock('../DesignProposalReview', () => ({
  DesignProposalReview: () => <div data-testid="design-review" />,
}));
const opened = vi.hoisted(() => ({
  tool: (() => Promise.resolve(null)) as (tool: string) => Promise<unknown>,
  settled: [] as string[],
}));
vi.mock('../adapters', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  adapterOf: (mode: string) => ({
    place: () => `app/${mode}`,
    openDesign: () => null,
    settled: () => {
      opened.settled.push(`${mode} at ${window.location.pathname}`);
      return Promise.resolve();
    },
  }),
}));
vi.mock('@/features/ask-ai/components/AskAiPanel', () => ({
  AskAiChangePreview: ({ mode, panelOpen, paused }: AskAiChangePreviewProps) => (
    <output data-testid="change-preview">
      {[mode, panelOpen ? 'open' : 'closed', ...(paused ? ['paused'] : [])].join(' ')}
    </output>
  ),
  AskAiPanel: ({
    variant,
    mode,
    findControl,
    onLeave,
    openTool,
  }: {
    variant: string;
    mode: string;
    findControl?: (label: string) => (() => void) | null;
    onLeave: (to: 'control' | 'plan') => void;
    openTool: (tool: string) => Promise<unknown>;
  }) => {
    opened.tool = openTool;
    return (
      <div
        id="ask-ai-panel"
        data-testid="panel"
        data-variant={variant}
        data-mode={mode}
        data-dividers={findControl?.('Grid dividers') ? 'jumps' : 'plain'}
      >
        <textarea aria-label="Your question" ref={(field) => field?.focus()} />
        {findControl?.('Layers') ? 'jumps' : 'plain'}
        <button type="button" onClick={() => onLeave('control')}>
          Show me
        </button>
        <button type="button" onClick={() => findControl?.('Layers')?.()}>
          Point at it
        </button>
        <button type="button" onClick={() => findControl?.('Grid dividers')?.()}>
          Point at the dividers
        </button>
        <button type="button" onClick={() => onLeave('plan')}>
          Open as preview
        </button>
      </div>
    );
  },
}));

beforeEach(() => {
  resetAllStores();
  Object.assign(screenSize, { isMobile: false, isTablet: false, viewportWidth: 1440 });
  vi.restoreAllMocks();
  useAskAiStore.setState({ available: true, open: false });
  useProposalReviewStore.setState({ review: null });
});

const REVIEW = {
  kind: 'layout' as const,
  changeSet: { v: 1 as const, layoutId: 'desk', baseRev: '0', summary: 'Add a bin', ops: [] },
  onApplied: () => undefined,
};

describe('AskAiMount', () => {
  it('thanks for a Ko-fi gift that landed, also while Ask AI is closed', () => {
    localStorage.clear();
    useSessionStore.setState({
      status: 'authenticated',
      user: { userId: 'u1', provider: 'google', email: 'maker@example.com' },
    });
    render(<AskAiMount variant="desktop" mode="layout" />);
    const supporter = {
      until: new Date(Date.now() + 86_400_000).toISOString(),
      kofiAt: new Date().toISOString(),
    };
    act(() => noteSupporter({ supporter }, 'questions'));
    expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual([
      expect.stringContaining('Thank you for your gift on Ko-fi!'),
    ]);
  });

  it('docks the panel at the right edge on a desktop, once it is open', async () => {
    render(<AskAiMount variant="desktop" mode="layout" />);
    expect(screen.queryByTestId('panel')).not.toBeInTheDocument();
    act(() => useAskAiStore.getState().setOpen(true));
    const panel = await screen.findByTestId('panel');
    expect(panel).toHaveAttribute('data-variant', 'docked');
    expect(panel).toHaveTextContent('jumps');
  });

  it('shows the header with a Close that works while the panel loads in the dock', async () => {
    const never = new Promise<null>(() => undefined);
    const Pending = () => use(never);
    vi.mocked(askAiPanel).mockImplementationOnce(() => Pending as never);
    render(<AskAiMount variant="desktop" mode="layout" />);
    await act(async () => useAskAiStore.getState().setOpen(true));
    expect(screen.getByRole('heading', { name: 'Ask AI' })).toBeInTheDocument();
    expect(screen.getByText('Beta')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close Ask AI' }));
    expect(useAskAiStore.getState().open).toBe(false);
    expect(screen.queryByRole('heading', { name: 'Ask AI' })).not.toBeInTheDocument();
  });

  it('fades the dock in once, not again as the panel takes the place of the loading state', async () => {
    let finish = (): void => undefined;
    const loaded = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const Late = () => {
      use(loaded);
      return <div data-testid="late" />;
    };
    vi.mocked(askAiPanel).mockImplementationOnce(() => Late as never);
    render(<AskAiMount variant="desktop" mode="layout" />);
    await act(async () => useAskAiStore.getState().setOpen(true));
    const fading = screen.getByRole('heading', { name: 'Ask AI' }).closest('.animate-fade-in');
    expect(fading).not.toBeNull();
    await act(async () => finish());
    expect((await screen.findByTestId('late')).closest('.animate-fade-in')).toBe(fading);
  });

  it.each([
    ['the pointer', fireEvent.pointerOver],
    ['the keyboard focus', fireEvent.focusIn],
  ])('loads the panel early when %s gets to the Ask AI button only', (_name, reach) => {
    vi.mocked(preloadAskAiPanel).mockClear();
    render(
      <>
        <button type="button">Other</button>
        <button type="button" data-ask-ai-button>
          <span>Sparkle</span>
        </button>
        <AskAiMount variant="desktop" mode="layout" />
      </>
    );
    reach(screen.getByText('Other'));
    expect(preloadAskAiPanel).not.toHaveBeenCalled();
    reach(screen.getByText('Sparkle'));
    expect(preloadAskAiPanel).toHaveBeenCalledOnce();
    expect(useAskAiStore.getState().open).toBe(false);
  });

  it.each(['desktop', 'tablet', 'phone'] as const)(
    'keeps one host for the preview of a change when the panel closes, on a %s',
    async (variant) => {
      render(<AskAiMount variant={variant} mode="designer" />);
      expect(screen.queryByTestId('change-preview')).not.toBeInTheDocument();
      act(() => useAskAiStore.getState().setOpen(true));
      const host = await screen.findByTestId('change-preview');
      expect(host).toHaveTextContent('designer open');
      act(() => useAskAiStore.getState().setOpen(false));
      expect(screen.queryByTestId('panel')).not.toBeInTheDocument();
      expect(screen.getByTestId('change-preview')).toBe(host);
      expect(host).toHaveTextContent('designer closed');
      act(() => useProposalReviewStore.getState().startReview(REVIEW));
      expect(host).toHaveTextContent('designer closed paused');
    }
  );

  it('points at the control that a label names, and the panel that holds it shows itself', async () => {
    useViewStore.setState({ leftPanelYielded: true });
    render(<AskAiMount variant="desktop" mode="layout" />);
    act(() => useAskAiStore.getState().setOpen(true));
    await screen.findByTestId('panel');
    fireEvent.click(screen.getByRole('button', { name: 'Point at it' }));
    expect(jumpToHelpTarget).toHaveBeenCalledOnce();
    expect(useViewStore.getState().leftPanelPeek).toBe(false);
  });

  it('links a control of another tool, opens that tool before it points, and stays open after Show me', async () => {
    opened.settled = [];
    render(<AskAiMount variant="desktop" mode="designer" />);
    act(() => useAskAiStore.getState().setOpen(true));
    const panel = await screen.findByTestId('panel');
    expect(panel).toHaveAttribute('data-mode', 'designer');
    expect(panel).toHaveTextContent('jumps');

    const stop = markJumpReady('layout');
    fireEvent.click(screen.getByRole('button', { name: 'Point at it' }));
    await waitFor(() => expect(jumpToHelpTarget).toHaveBeenCalledOnce());
    expect(opened.settled).toHaveLength(1);
    expect(opened.settled[0]).toMatch(/^layout at /);
    stop();

    fireEvent.click(screen.getByRole('button', { name: 'Show me' }));
    expect(useAskAiStore.getState().open).toBe(true);
  });

  it('shows the settings panel of the designer before it opens it for a link', async () => {
    opened.settled = [];
    useDesignerStore.getState().setCutoutEditorOpen(true);
    localStorage.setItem('gridfinity-designer-panel-collapsed', '1');
    render(<AskAiMount variant="desktop" mode="layout" />);
    act(() => useAskAiStore.getState().setOpen(true));
    await screen.findByTestId('panel');
    fireEvent.click(screen.getByRole('button', { name: 'Point at the dividers' }));
    await waitFor(() => expect(opened.settled).toHaveLength(1));
    expect(opened.settled[0]).toMatch(/^designer at /);
    expect(useDesignerStore.getState().ui.cutoutEditorOpen).toBe(false);
    expect(localStorage.getItem('gridfinity-designer-panel-collapsed')).toBe('0');
  });

  it('drops a link whose tool the reader leaves before its panel shows', async () => {
    const { rerender } = render(<AskAiMount variant="desktop" mode="layout" />);
    act(() => useAskAiStore.getState().setOpen(true));
    await screen.findByTestId('panel');
    fireEvent.click(screen.getByRole('button', { name: 'Point at the dividers' }));
    rerender(<AskAiMount variant="desktop" mode="designer" />);
    rerender(<AskAiMount variant="desktop" mode="layout" />);
    const stop = markJumpReady('designer');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(jumpToHelpTarget).not.toHaveBeenCalled();
    stop();
  });

  it('drops a link whose tool the reader leaves for a page without Ask AI', async () => {
    const { rerender, unmount } = render(<AskAiMount variant="desktop" mode="layout" />);
    act(() => useAskAiStore.getState().setOpen(true));
    await screen.findByTestId('panel');
    fireEvent.click(screen.getByRole('button', { name: 'Point at the dividers' }));
    rerender(<AskAiMount variant="desktop" mode="designer" />);
    unmount();
    const stop = markJumpReady('designer');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(jumpToHelpTarget).not.toHaveBeenCalled();
    stop();
  });

  it('links a control of another tool only on a desktop, where its panel shows', async () => {
    const { unmount } = render(<AskAiMount variant="desktop" mode="layout" />);
    act(() => useAskAiStore.getState().setOpen(true));
    expect(await screen.findByTestId('panel')).toHaveAttribute('data-dividers', 'jumps');
    unmount();
    Object.assign(screenSize, { isTablet: true, viewportWidth: 1024 });
    render(<AskAiMount variant="tablet" mode="layout" />);
    expect(await screen.findByTestId('panel')).toHaveAttribute('data-dividers', 'plain');
  });

  it('makes the overlay a modal dialog that keeps Tab inside, and gives focus back on close', async () => {
    render(
      <>
        <button type="button">Opener</button>
        <AskAiMount variant="tablet" mode="layout" />
      </>
    );
    const opener = screen.getByRole('button', { name: 'Opener' });
    opener.focus();
    act(() => useAskAiStore.getState().setOpen(true));
    const dialog = await screen.findByRole('dialog', { name: 'Ask AI' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    // The panel's own focus stays; Shift+Tab from the dialog itself wraps to its end.
    expect(within(dialog).getByRole('textbox', { name: 'Your question' })).toHaveFocus();
    const last = within(dialog).getByRole('button', { name: 'Open as preview' });
    dialog.focus();
    const back = createEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    fireEvent(dialog, back);
    expect(back.defaultPrevented).toBe(true);
    expect(last).toHaveFocus();
    last.focus();
    const tab = createEvent.keyDown(last, { key: 'Tab' });
    fireEvent(last, tab);
    expect(tab.defaultPrevented).toBe(true);
    // A focused card that goes away leaves the focus on the page: Tab comes back in.
    const question = within(dialog).getByRole('textbox', { name: 'Your question' });
    expect(question).toHaveFocus();
    question.blur();
    const lost = createEvent.keyDown(document.body, { key: 'Tab' });
    fireEvent(document.body, lost);
    expect(lost.defaultPrevented).toBe(true);
    expect(question).toHaveFocus();
    act(() => useAskAiStore.getState().setOpen(false));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('gives focus back on close when Ask AI opened before this mount loaded', async () => {
    function Page({ mounted }: { readonly mounted: boolean }) {
      return (
        <>
          <button type="button">Opener</button>
          {mounted && <AskAiMount variant="tablet" mode="layout" />}
        </>
      );
    }
    const { rerender } = render(<Page mounted={false} />);
    const opener = screen.getByRole('button', { name: 'Opener' });
    opener.focus();
    act(() => useAskAiStore.getState().setOpen(true));
    rerender(<Page mounted />);
    await screen.findByRole('dialog', { name: 'Ask AI' });
    act(() => useAskAiStore.getState().setOpen(false));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('keeps keys in the overlay from the editor shortcuts behind it, and Escape still closes it', async () => {
    const editor = vi.fn();
    window.addEventListener('keydown', editor);
    render(<AskAiMount variant="tablet" mode="layout" />);
    act(() => useAskAiStore.getState().setOpen(true));
    const dialog = await screen.findByRole('dialog', { name: 'Ask AI' });
    fireEvent.keyDown(within(dialog).getByRole('button', { name: 'Show me' }), { key: 'Delete' });
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(editor).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await vi.waitFor(() => expect(useAskAiStore.getState().open).toBe(false));
    window.removeEventListener('keydown', editor);
  });

  it('closes the inspector when it opens on a tablet', async () => {
    const onOpen = vi.fn();
    render(<AskAiMount variant="tablet" mode="layout" onOpen={onOpen} />);
    act(() => useAskAiStore.getState().setOpen(true));
    expect(await screen.findByTestId('panel')).toHaveAttribute('data-variant', 'overlay');
    expect(onOpen).toHaveBeenCalled();
  });

  it('opens as a sheet on a phone, where labels stay plain', async () => {
    render(<AskAiMount variant="phone" mode="layout" />);
    act(() => useAskAiStore.getState().setOpen(true));
    const panel = await screen.findByTestId('panel');
    expect(panel).toHaveAttribute('data-variant', 'sheet');
    expect(panel).toHaveTextContent('plain');
    expect(screen.getByRole('dialog', { name: 'Ask AI' })).toBeInTheDocument();
  });

  it('loads the panel again after an offline miss, once the reader is back online', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const missing = () => {
      throw new Error('Failed to fetch dynamically imported module: /assets/AskAiPanel.js');
    };
    vi.mocked(askAiPanel).mockImplementationOnce(() => missing as never);
    render(<AskAiMount variant="desktop" mode="layout" />);
    act(() => useAskAiStore.getState().setOpen(true));
    expect(await screen.findByText(/Ask AI needs a connection/)).toBeInTheDocument();
    act(() => useAskAiStore.getState().setOpen(false));
    online.mockReturnValue(true);
    act(() => useAskAiStore.getState().setOpen(true));
    expect(await screen.findByTestId('panel')).toBeInTheDocument();
    expect(reloadAskAiPanel).toHaveBeenCalledOnce();
  });

  it.each([
    ['designer', '/designer'],
    ['baseplate', '/baseplate'],
  ] as const)(
    'opens a plan from %s in the layout editor, and keeps the dock open',
    async (mode, path) => {
      window.history.pushState(null, '', path);
      render(<AskAiMount variant="desktop" mode={mode} />);
      act(() => useAskAiStore.getState().setOpen(true));
      fireEvent.click(await screen.findByRole('button', { name: 'Open as preview' }));
      expect(window.location.pathname).toBe('/');
      expect(useAskAiStore.getState().open).toBe(true);
    }
  );

  // The shell's shortcut with each real presentation of the panel around a focused button.
  function Shell() {
    const askAi = useAskAiShell({
      isDesignerRoute: false,
      isBaseplateRoute: false,
      isNonLayoutRoute: false,
    });
    return <>{askAi.mount}</>;
  }

  it.each([
    ['the tablet overlay', { isTablet: true, viewportWidth: 820 }],
    ['the phone sheet', { isMobile: true, viewportWidth: 390 }],
  ])('takes Ctrl or Cmd with I from a button inside %s', async (_name, size) => {
    Object.assign(screenSize, size);
    render(<Shell />);
    act(() => useAskAiStore.getState().setOpen(true));
    const button = await screen.findByRole('button', { name: 'Show me' });
    button.focus();
    const before = useAskAiStore.getState().focusTick;
    fireEvent.keyDown(button, { key: 'i', ctrlKey: true });
    expect(useAskAiStore.getState().focusTick).toBe(before + 1);
  });

  it('leaves Ctrl or Cmd with I to another dialog', () => {
    render(
      <>
        <Shell />
        <div role="dialog" aria-modal="true" aria-label="Settings">
          <button type="button">Theme</button>
        </div>
      </>
    );
    fireEvent.keyDown(screen.getByRole('button', { name: 'Theme' }), { key: 'i', ctrlKey: true });
    expect(useAskAiStore.getState().open).toBe(false);
  });

  it('keeps the offline message when the reader comes back online with Ask AI open, and loads on Retry', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const missing = () => {
      throw new Error('Failed to fetch dynamically imported module: /assets/AskAiPanel.js');
    };
    vi.mocked(askAiPanel).mockImplementationOnce(() => missing as never);
    const { rerender } = render(<AskAiMount variant="desktop" mode="layout" />);
    act(() => useAskAiStore.getState().setOpen(true));
    expect(await screen.findByText(/Ask AI needs a connection/)).toBeInTheDocument();
    online.mockReturnValue(true);
    rerender(<AskAiMount variant="desktop" mode="designer" />);
    expect(screen.getByText(/Ask AI needs a connection/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByTestId('panel')).toBeInTheDocument();
  });

  it('shows a proposal that the maker reviews in the layout editor, with Ask AI closed', async () => {
    render(<AskAiMount variant="desktop" mode="layout" />);
    expect(screen.queryByTestId('proposal-review')).not.toBeInTheDocument();
    act(() =>
      useProposalReviewStore.getState().startReview({
        kind: 'layout' as const,
        changeSet: { v: 1, layoutId: 'desk', baseRev: '0', summary: 'Add a bin', ops: [] },
        onApplied: () => undefined,
      })
    );
    expect(await screen.findByTestId('proposal-review')).toBeInTheDocument();
    act(() => useProposalReviewStore.getState().endReview());
    expect(screen.queryByTestId('proposal-review')).not.toBeInTheDocument();
  });

  it.each(['designer', 'baseplate'] as const)('shows no review in the %s', (mode) => {
    render(<AskAiMount variant="desktop" mode={mode} />);
    act(() => useProposalReviewStore.getState().startReview(REVIEW));
    expect(screen.queryByTestId('proposal-review')).not.toBeInTheDocument();
  });

  it('leaves the keys to the review while the tablet overlay is open', async () => {
    const editor = vi.fn();
    window.addEventListener('keydown', editor);
    render(<AskAiMount variant="tablet" mode="layout" />);
    act(() => useAskAiStore.getState().setOpen(true));
    await screen.findByRole('dialog', { name: 'Ask AI' });
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(editor).not.toHaveBeenCalled();
    act(() => useProposalReviewStore.getState().startReview(REVIEW));
    fireEvent.keyDown(await screen.findByTestId('proposal-review'), { key: 'Enter' });
    expect(editor).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', editor);
  });

  it('leaves Tab and Escape to a confirmation that the tablet overlay opens', async () => {
    const onCancel = vi.fn();
    const { rerender } = render(<AskAiMount variant="tablet" mode="layout" />);
    act(() => useAskAiStore.getState().setOpen(true));
    await screen.findByRole('dialog', { name: 'Ask AI' });
    rerender(
      <>
        <AskAiMount variant="tablet" mode="layout" />
        <ConfirmDialog
          isOpen
          title="Replace the edited plan?"
          message="Your edits are lost."
          confirmText="Replace"
          cancelText="Keep"
          onConfirm={() => undefined}
          onCancel={onCancel}
        />
      </>
    );
    const keep = screen.getByRole('button', { name: 'Keep' });
    keep.focus();
    const tab = createEvent.keyDown(keep, { key: 'Tab', shiftKey: true });
    fireEvent(keep, tab);
    expect(screen.getByRole('dialog', { name: 'Replace the edited plan?' })).toContainElement(
      document.activeElement as HTMLElement
    );
    fireEvent.keyDown(keep, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledOnce();
    expect(useAskAiStore.getState().open).toBe(true);
  });

  it('opens the tool of a change as the tool switcher does, and gives its adapter once the tool settles', async () => {
    window.history.pushState(null, '', '/');
    opened.settled = [];
    useAskAiStore.setState({ open: true });
    render(<AskAiMount variant="desktop" mode="layout" />);
    await screen.findByTestId('panel');

    const place = async (tool: string): Promise<string> => {
      let there: { place: () => string } | null = null;
      await act(async () => {
        there = (await opened.tool(tool)) as { place: () => string };
      });
      return (there as { place: () => string } | null)?.place() ?? '';
    };
    expect(await place('designer')).toBe('app/designer');
    expect(await place('baseplate')).toBe('app/baseplate');
    expect(await place('layout')).toBe('app/layout');
    // Each tool is on screen before the wait for its work starts.
    expect(opened.settled).toEqual([
      'designer at /designer',
      'baseplate at /baseplate',
      'layout at /',
    ]);
  });

  it('shows the review of a bin design in the bin designer only', async () => {
    const design = {
      kind: 'design' as const,
      designId: 'd1',
      name: 'Screw bin',
      summary: 'Make it wider',
      set: [],
      pockets: [],
      onApplied: () => undefined,
    };
    const { unmount } = render(<AskAiMount variant="desktop" mode="layout" />);
    act(() => useProposalReviewStore.getState().startReview(design));
    await act(async () => {});
    expect(screen.queryByTestId('design-review')).not.toBeInTheDocument();
    expect(screen.queryByTestId('proposal-review')).not.toBeInTheDocument();
    unmount();
    render(<AskAiMount variant="desktop" mode="designer" />);
    expect(await screen.findByTestId('design-review')).toBeInTheDocument();
  });
});
