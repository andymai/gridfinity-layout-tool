import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import { resetAllStores } from '@/test/testUtils';
import { AskAiMount } from './AskAiMount';

vi.mock('@/features/ask-ai/components/AskAiPanel', () => ({
  AskAiPanel: ({
    variant,
    findControl,
    onLeave,
  }: {
    variant: string;
    findControl?: (label: string) => (() => void) | null;
    onLeave: (to: 'control' | 'plan') => void;
  }) => (
    <div data-testid="panel" data-variant={variant}>
      <textarea aria-label="Your question" ref={(field) => field?.focus()} />
      {findControl?.('Half-grid mode') ? 'jumps' : 'plain'}
      <button type="button" onClick={() => onLeave('control')}>
        Show me
      </button>
    </div>
  ),
}));

// The test window matches no media query unless a test says so.
function wideWindow(): void {
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    matches: query === '(min-width: 1280px)',
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: () => false,
  }));
}

beforeEach(() => {
  resetAllStores();
  vi.restoreAllMocks();
  useAskAiStore.setState({ available: true, open: false });
});

describe('AskAiMount', () => {
  it('docks the panel beside the editor on a wide desktop, once it is open', async () => {
    wideWindow();
    render(<AskAiMount variant="desktop" />);
    expect(screen.queryByTestId('panel')).not.toBeInTheDocument();
    act(() => useAskAiStore.getState().setOpen(true));
    const panel = await screen.findByTestId('panel');
    expect(panel).toHaveAttribute('data-variant', 'docked');
    expect(panel).toHaveTextContent('jumps');
  });

  it('opens over the editor on a narrow desktop, where a dock leaves no room, and Show me closes it', async () => {
    const onShowSidebar = vi.fn();
    render(<AskAiMount variant="desktop" onShowSidebar={onShowSidebar} />);
    act(() => useAskAiStore.getState().setOpen(true));
    const panel = await screen.findByTestId('panel');
    expect(panel).toHaveAttribute('data-variant', 'overlay');
    expect(panel).toHaveTextContent('jumps');
    fireEvent.click(screen.getByRole('button', { name: 'Show me' }));
    expect(useAskAiStore.getState().open).toBe(false);
    expect(onShowSidebar).not.toHaveBeenCalled();
  });

  it('makes the overlay a modal dialog that keeps Tab inside, and gives focus back on close', async () => {
    render(
      <>
        <button type="button">Opener</button>
        <AskAiMount variant="tablet" />
      </>
    );
    const opener = screen.getByRole('button', { name: 'Opener' });
    opener.focus();
    act(() => useAskAiStore.getState().setOpen(true));
    const dialog = await screen.findByRole('dialog', { name: 'Ask AI' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    // The panel's own focus stays; Shift+Tab from the dialog itself wraps to its end.
    expect(within(dialog).getByRole('textbox', { name: 'Your question' })).toHaveFocus();
    const last = within(dialog).getByRole('button', { name: 'Show me' });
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

  it('keeps keys in the overlay from the editor shortcuts behind it, and Escape still closes it', async () => {
    const editor = vi.fn();
    window.addEventListener('keydown', editor);
    render(<AskAiMount variant="tablet" />);
    act(() => useAskAiStore.getState().setOpen(true));
    const dialog = await screen.findByRole('dialog', { name: 'Ask AI' });
    fireEvent.keyDown(within(dialog).getByRole('button', { name: 'Show me' }), { key: 'Delete' });
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(editor).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(useAskAiStore.getState().open).toBe(false);
    window.removeEventListener('keydown', editor);
  });

  it('closes the inspector when it opens on a tablet', async () => {
    const onOpen = vi.fn();
    render(<AskAiMount variant="tablet" onOpen={onOpen} />);
    act(() => useAskAiStore.getState().setOpen(true));
    expect(await screen.findByTestId('panel')).toHaveAttribute('data-variant', 'overlay');
    expect(onOpen).toHaveBeenCalled();
  });

  it('opens as a sheet on a phone, where labels stay plain', async () => {
    render(<AskAiMount variant="phone" />);
    act(() => useAskAiStore.getState().setOpen(true));
    const panel = await screen.findByTestId('panel');
    expect(panel).toHaveAttribute('data-variant', 'sheet');
    expect(panel).toHaveTextContent('plain');
    expect(screen.getByRole('dialog', { name: 'Ask AI' })).toBeInTheDocument();
  });
});
