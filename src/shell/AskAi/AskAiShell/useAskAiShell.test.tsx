import { useEffect, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { AskAiComposer } from '@/features/ask-ai/components/AskAiComposer';
import { useViewStore } from '@/core/store/view';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import type { AskAiMode } from '@/features/ask-ai/utils/askAiMode';
import type { AskAiSlots } from '@/shared/types/askAiSlots';
import { resetAllStores } from '@/test/testUtils';
import { askAiVariant, useAskAiShell } from './useAskAiShell';
import type { AskAiShellVariant } from './useAskAiShell';

// A stand-in panel with real state: a scroller, and the real composer with its menu.
function Panel({
  variant,
  mode,
  onOpen,
}: {
  readonly variant: string;
  readonly mode: string;
  readonly onOpen?: () => void;
}) {
  useEffect(() => {
    if (useAskAiStore.getState().open) onOpen?.();
  }, [onOpen]);
  const [draft, setDraft] = useState('');
  return (
    <div data-testid="mount" data-variant={variant} data-mode={mode}>
      <div data-testid="scroller" data-keep-scroll />
      <AskAiComposer
        value={draft}
        onChange={setDraft}
        onSubmit={vi.fn()}
        working={false}
        onStop={vi.fn()}
        placeholder="Ask"
        commands={draft === '/' ? [{ name: 'help', description: 'Help' }] : []}
      />
    </div>
  );
}
vi.mock('../AskAiMount', () => ({ LazyAskAiMount: Panel }));

function Page({ name, slots }: { readonly name: string; readonly slots: AskAiSlots }) {
  const { AskAiButton, askAiDock } = slots;
  return (
    <main>
      {name}
      {AskAiButton ? 'with button' : 'no button'}
      <div data-testid={`row-${name}`}>{askAiDock}</div>
    </main>
  );
}
// A tool switch mounts a new page, so each tool is its own component here.
const LayoutPage = (props: { readonly slots: AskAiSlots }) => <Page name="Layout" {...props} />;
const BinsPage = (props: { readonly slots: AskAiSlots }) => <Page name="Bins" {...props} />;

const width = vi.hoisted(() => ({ value: 1440, mobile: false, tablet: false }));
vi.mock('@/shared/hooks/useResponsive', () => ({
  useResponsive: () => ({
    isMobile: width.mobile,
    isTablet: width.tablet,
    viewportWidth: width.value,
  }),
}));

const closeRightPanel = vi.fn();
function App({ mode }: { readonly mode: AskAiMode | null }) {
  const askAi = useAskAiShell({
    isDesignerRoute: mode === 'designer',
    isBaseplateRoute: mode === 'baseplate',
    isNonLayoutRoute: mode !== 'layout',
    closeRightPanel,
  });
  const ToolPage = mode === 'designer' ? BinsPage : LayoutPage;
  return (
    <>
      <ToolPage slots={askAi.slots} />
      {askAi.mount}
    </>
  );
}

beforeEach(() => {
  resetAllStores();
  Object.assign(width, { value: 1440, mobile: false, tablet: false });
  useAskAiStore.setState({ available: true, open: false });
});

describe('useAskAiShell', () => {
  it('gives each tool the button and one panel that stays mounted as the tool changes', () => {
    const { rerender } = render(<App mode="layout" />);
    expect(screen.getByRole('main')).toHaveTextContent('with button');
    const mount = screen.getByTestId('mount');
    expect(screen.getByTestId('row-Layout')).toContainElement(mount);
    rerender(<App mode="designer" />);
    expect(screen.getByTestId('mount')).toBe(mount);
    expect(mount).toHaveAttribute('data-mode', 'designer');
    expect(screen.getByTestId('row-Bins')).toContainElement(mount);
  });

  it('keeps the node, the draft, the scroll, the open command menu and the focus across a mode switch', () => {
    const { rerender } = render(<App mode="layout" />);
    const mount = screen.getByTestId('mount');
    const field = screen.getByRole('textbox', { name: 'Your question' });
    fireEvent.change(field, { target: { value: '/' } });
    field.focus();
    const scroller = screen.getByTestId('scroller');
    scroller.scrollTop = 240;
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    rerender(<App mode="designer" />);
    expect(screen.getByTestId('row-Bins')).toContainElement(mount);
    expect(screen.getByTestId('mount')).toBe(mount);
    expect(screen.getByRole('textbox', { name: 'Your question' })).toBe(field);
    expect(field).toHaveValue('/');
    expect(field).toHaveFocus();
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(scroller.scrollTop).toBe(240);
  });

  it('holds the dock width from the moment it opens, before the panel loads', () => {
    useAskAiStore.getState().setOpen(true);
    render(<App mode="layout" />);
    expect(screen.getByTestId('mount').parentElement).toHaveClass('w-[392px]', 'flex-none');
  });

  it('moves toasts left of the open panel on a desktop and a tablet, and not on a phone', () => {
    const room = () => document.documentElement.style.getPropertyValue('--ask-ai-dock');
    useAskAiStore.getState().setOpen(true);
    const { rerender } = render(<App mode="layout" />);
    expect(room()).toBe('392px');
    Object.assign(width, { value: 820, tablet: true });
    rerender(<App mode="layout" />);
    expect(room()).toBe('400px');
    Object.assign(width, { value: 390, tablet: false, mobile: true });
    rerender(<App mode="layout" />);
    expect(room()).toBe('0px');
    act(() => useAskAiStore.getState().setOpen(false));
    Object.assign(width, { value: 1440, mobile: false });
    rerender(<App mode="layout" />);
    expect(room()).toBe('0px');
  });

  it('holds the place of the right panel in the layout editor while the dock is open', () => {
    const { rerender } = render(<App mode="layout" />);
    expect(useViewStore.getState().rightPanelYielded).toBe(false);
    act(() => useAskAiStore.getState().setOpen(true));
    expect(useViewStore.getState().rightPanelYielded).toBe(true);
    rerender(<App mode="designer" />);
    expect(useViewStore.getState().rightPanelYielded).toBe(false);
    rerender(<App mode="layout" />);
    act(() => useAskAiStore.getState().setOpen(false));
    expect(useViewStore.getState().rightPanelYielded).toBe(false);
  });

  it('closes the layout editor tablet panel for the overlay, and touches no panel setting elsewhere', () => {
    useAskAiStore.getState().setOpen(true);
    closeRightPanel.mockClear();
    const { rerender, unmount } = render(<App mode="layout" />);
    rerender(<App mode="designer" />);
    expect(closeRightPanel).not.toHaveBeenCalled();
    unmount();
    Object.assign(width, { value: 820, tablet: true });
    render(<App mode="baseplate" />);
    expect(closeRightPanel).not.toHaveBeenCalled();
    render(<App mode="layout" />);
    expect(closeRightPanel).toHaveBeenCalled();
  });

  it('picks a dock from 1280 px, a side sheet below it, then the overlay and the sheet', () => {
    const forms: AskAiShellVariant[] = [
      askAiVariant(false, false, 1280),
      askAiVariant(false, false, 1279),
      askAiVariant(false, true, 820),
      askAiVariant(true, false, 390),
    ];
    expect(forms).toEqual(['dock', 'side', 'tablet', 'phone']);
  });

  it('lays the open panel over the right edge below 1280 px, and outside the page on a tablet', () => {
    width.value = 1180;
    useAskAiStore.getState().setOpen(true);
    const { rerender } = render(<App mode="layout" />);
    const mount = screen.getByTestId('mount');
    expect(mount.parentElement).toHaveClass('absolute', 'right-0');
    expect(mount).toHaveAttribute('data-variant', 'side');
    Object.assign(width, { value: 820, tablet: true });
    rerender(<App mode="layout" />);
    expect(screen.getByTestId('row-Layout')).toBeEmptyDOMElement();
    expect(screen.getByTestId('mount')).toHaveAttribute('data-variant', 'tablet');
  });

  it('shows no Ask AI on a page that is not a tool', () => {
    render(<App mode={null} />);
    expect(screen.queryByTestId('mount')).not.toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveTextContent('no button');
  });

  it('fits the layout grid when a resize moves the open panel from the dock to the side sheet', () => {
    vi.useFakeTimers();
    const fit = vi.fn();
    window.addEventListener('fit-to-screen', fit);
    useAskAiStore.getState().setOpen(true);
    const { rerender } = render(<App mode="layout" />);
    vi.advanceTimersByTime(300);
    expect(fit).not.toHaveBeenCalled();
    width.value = 1180;
    rerender(<App mode="layout" />);
    vi.advanceTimersByTime(300);
    expect(fit).toHaveBeenCalledTimes(1);
    act(() => useAskAiStore.getState().setOpen(false));
    vi.advanceTimersByTime(300);
    expect(fit).toHaveBeenCalledTimes(1);
    window.removeEventListener('fit-to-screen', fit);
    vi.useRealTimers();
  });

  it('fits the layout grid again after the dock opens or Inspector comes back', () => {
    vi.useFakeTimers();
    const fit = vi.fn();
    window.addEventListener('fit-to-screen', fit);
    render(<App mode="layout" />);
    vi.advanceTimersByTime(1000);
    expect(fit).not.toHaveBeenCalled();
    act(() => useAskAiStore.getState().setOpen(true));
    vi.advanceTimersByTime(300);
    expect(fit).toHaveBeenCalledTimes(1);
    act(() => useViewStore.getState().toggleRightPanel());
    vi.advanceTimersByTime(300);
    expect(fit).toHaveBeenCalledTimes(2);
    window.removeEventListener('fit-to-screen', fit);
    vi.useRealTimers();
  });

  it('opens Ask AI and asks for the question field on Ctrl or Cmd with I, in a tool only', () => {
    const { rerender } = render(<App mode={null} />);
    fireEvent.keyDown(window, { key: 'i', ctrlKey: true });
    expect(useAskAiStore.getState().open).toBe(false);
    rerender(<App mode="baseplate" />);
    const press = createEvent.keyDown(window, { key: 'i', metaKey: true });
    fireEvent(window, press);
    expect(press.defaultPrevented).toBe(true);
    expect(useAskAiStore.getState()).toMatchObject({ open: true, focusTick: 1 });
  });
});
