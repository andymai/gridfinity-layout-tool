import { useEffect, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { AskAiComposer } from '@/features/ask-ai/components/AskAiComposer';
import { useViewStore } from '@/core/store/view';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import { attachScan } from '@/features/ask-ai/utils/attachScan';
import type { AskAiMode } from '@/features/ask-ai/utils/askAiMode';
import type * as PosthogEvents from '@/shared/analytics/posthog/events';
import { trackAskAiOpened } from '@/shared/analytics/posthog/events';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import type { AskAiSlots } from '@/shared/types/askAiSlots';
import { resetAllStores } from '@/test/testUtils';
import { DOCK_WIDTH, useDockWidth } from './dockWidth';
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
vi.mock(import('@/features/ask-ai/utils/attachScan'), () => ({ attachScan: vi.fn() }));
vi.mock('@/shared/analytics/posthog/events', async (importOriginal) => ({
  ...(await importOriginal<typeof PosthogEvents>()),
  trackAskAiOpened: vi.fn(),
}));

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
  useAskAiStore.setState({ available: true, open: false, draft: '', focusTick: 0 });
  localStorage.clear();
  useDockWidth.setState({ width: DOCK_WIDTH.fallback });
  vi.mocked(trackAskAiOpened).mockClear();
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
    const frame = screen.getByTestId('mount').parentElement;
    expect(frame).toHaveClass('flex-none');
    expect(frame).toHaveStyle({ width: '392px' });
  });

  it('follows the width that the reader chose, for the dock and for the toasts beside it', () => {
    useAskAiStore.getState().setOpen(true);
    render(<App mode="layout" />);
    act(() => useDockWidth.getState().setWidth(500));
    expect(screen.getByTestId('mount').parentElement).toHaveStyle({ width: '500px' });
    expect(document.documentElement.style.getPropertyValue('--ask-ai-dock')).toBe('500px');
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

  it('picks a dock on a desktop, the overlay on a tablet and the sheet on a phone', () => {
    const forms: AskAiShellVariant[] = [
      askAiVariant(false, false),
      askAiVariant(false, true),
      askAiVariant(true, false),
    ];
    expect(forms).toEqual(['dock', 'tablet', 'phone']);
  });

  it('docks the open panel in the row at a narrow desktop width, and outside the page on a tablet', () => {
    width.value = 1180;
    useAskAiStore.getState().setOpen(true);
    const { rerender } = render(<App mode="layout" />);
    const mount = screen.getByTestId('mount');
    expect(screen.getByTestId('row-Layout')).toContainElement(mount);
    expect(mount.parentElement).toHaveStyle({ width: '392px' });
    expect(mount.parentElement).not.toHaveClass('absolute');
    expect(mount).toHaveAttribute('data-variant', 'desktop');
    Object.assign(width, { value: 820, tablet: true });
    rerender(<App mode="layout" />);
    expect(screen.getByTestId('row-Layout')).toBeEmptyDOMElement();
    expect(screen.getByTestId('mount')).toHaveAttribute('data-variant', 'tablet');
  });

  it('takes the room of the left panel while the open dock needs it, and gives it back', () => {
    const yielded = () => useViewStore.getState().leftPanelYielded;
    width.value = 1180;
    const { rerender } = render(<App mode="layout" />);
    expect(yielded()).toBe(false);
    act(() => useAskAiStore.getState().setOpen(true));
    expect(yielded()).toBe(true);
    expect(useViewStore.getState().leftPanelCollapsed).toBe(false);
    rerender(<App mode="designer" />);
    expect(yielded()).toBe(false);
    rerender(<App mode="layout" />);
    expect(yielded()).toBe(true);
    width.value = 1440;
    rerender(<App mode="layout" />);
    expect(yielded()).toBe(false);
    act(() => useDockWidth.getState().setWidth(560));
    width.value = 1366;
    rerender(<App mode="layout" />);
    expect(yielded()).toBe(true);
    act(() => useAskAiStore.getState().setOpen(false));
    expect(yielded()).toBe(false);
    Object.assign(width, { value: 820, tablet: true });
    act(() => useAskAiStore.getState().setOpen(true));
    rerender(<App mode="layout" />);
    expect(yielded()).toBe(false);
  });

  it('gives the rest of the app a way in while Ask AI shows in a tool, and none otherwise', () => {
    const ask = () => useAskAiEntry.getState().ask;
    const { rerender, unmount } = render(<App mode="layout" />);
    act(() => ask()?.({ way: 'palette', text: 'How tall can a bin be?' }));
    expect(useAskAiStore.getState()).toMatchObject({
      open: true,
      way: 'palette',
      draft: 'How tall can a bin be?',
    });
    const focusTick = useAskAiStore.getState().focusTick;
    act(() => ask()?.({ way: 'help' }));
    expect(useAskAiStore.getState()).toMatchObject({
      way: 'help',
      draft: 'How tall can a bin be?',
      focusTick: focusTick + 1,
    });
    rerender(<App mode={null} />);
    expect(ask()).toBeNull();
    rerender(<App mode="designer" />);
    expect(ask()).not.toBeNull();
    act(() => useAskAiStore.setState({ available: false, open: false }));
    expect(ask()).toBeNull();
    act(() => useAskAiStore.setState({ available: true }));
    expect(ask()).not.toBeNull();
    unmount();
    expect(ask()).toBeNull();
  });

  it('takes a scan with its question: the photo goes to the composer, and Ask AI opens', async () => {
    const scan = {
      file: new Blob(['scan']),
      scene: { shapes: [], units: 'mm' as const, card: null, grid: null, reference: null },
      width: 1280,
      height: 960,
    };
    render(<App mode="designer" />);

    act(() => useAskAiEntry.getState().ask?.({ way: 'scan', text: 'Cut a pocket', scan }));

    expect(useAskAiStore.getState()).toMatchObject({
      open: true,
      way: 'scan',
      draft: 'Cut a pocket',
    });
    await vi.waitFor(() => expect(attachScan).toHaveBeenCalledWith(scan));

    vi.mocked(attachScan).mockClear();
    act(() => useAskAiEntry.getState().ask?.({ way: 'warning', text: 'Why?' }));
    await Promise.resolve();
    expect(attachScan).not.toHaveBeenCalled();
  });

  it('opens with the question when the photo code of a scan does not load', async () => {
    vi.mocked(attachScan).mockRejectedValueOnce(new Error('no chunk'));
    const scan = {
      file: new Blob(['scan']),
      scene: { shapes: [], units: 'mm' as const, card: null, grid: null, reference: null },
      width: 1280,
      height: 960,
    };
    render(<App mode="designer" />);

    act(() => useAskAiEntry.getState().ask?.({ way: 'scan', text: 'Cut a pocket', scan }));
    await vi.waitFor(() => expect(attachScan).toHaveBeenCalled());

    expect(useAskAiStore.getState()).toMatchObject({ open: true, draft: 'Cut a pocket' });
  });

  it('reports an open with its way in and the tool on screen', () => {
    render(<App mode="designer" />);
    expect(trackAskAiOpened).not.toHaveBeenCalled();
    act(() => useAskAiStore.getState().focusQuestion('menu'));
    expect(trackAskAiOpened).toHaveBeenCalledWith('menu', 'designer');
  });

  it('tells the left panel how wide it can be beside the open dock', () => {
    const room = () => useViewStore.getState().leftPanelRoom;
    width.value = 1180;
    const { rerender } = render(<App mode="designer" />);
    expect(room()).toBeNull();
    act(() => useAskAiStore.getState().setOpen(true));
    expect(room()).toBe(388);
    width.value = 1100;
    rerender(<App mode="designer" />);
    expect(useViewStore.getState()).toMatchObject({ leftPanelYielded: true, leftPanelRoom: null });
    width.value = 1180;
    rerender(<App mode="designer" />);
    expect(room()).toBe(388);
    act(() => useAskAiStore.getState().setOpen(false));
    expect(room()).toBeNull();
  });

  it('keeps the left panel that the reader brought back while the dock stays open', () => {
    width.value = 1180;
    useAskAiStore.getState().setOpen(true);
    const { rerender } = render(<App mode="layout" />);
    act(() => useViewStore.getState().toggleLeftPanel());
    expect(useViewStore.getState()).toMatchObject({ leftPanelYielded: true, leftPanelPeek: true });
    act(() => useDockWidth.getState().setWidth(440));
    rerender(<App mode="layout" />);
    expect(useViewStore.getState().leftPanelPeek).toBe(true);
    act(() => useAskAiStore.getState().setOpen(false));
    expect(useViewStore.getState()).toMatchObject({
      leftPanelYielded: false,
      leftPanelPeek: false,
      leftPanelCollapsed: false,
    });
  });

  it('shows no Ask AI on a page that is not a tool', () => {
    render(<App mode={null} />);
    expect(screen.queryByTestId('mount')).not.toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveTextContent('no button');
  });

  it('fits the layout grid when the left panel gives way, when a drag ends and when the dock closes', () => {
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
    act(() => useDockWidth.getState().setWidth(440));
    vi.advanceTimersByTime(300);
    expect(fit).toHaveBeenCalledTimes(2);
    act(() => useAskAiStore.getState().setOpen(false));
    vi.advanceTimersByTime(300);
    expect(fit).toHaveBeenCalledTimes(3);
    window.removeEventListener('fit-to-screen', fit);
    vi.useRealTimers();
  });

  it('fits no grid for a dock beside the 3D tools', () => {
    vi.useFakeTimers();
    const fit = vi.fn();
    window.addEventListener('fit-to-screen', fit);
    render(<App mode="designer" />);
    act(() => useAskAiStore.getState().setOpen(true));
    act(() => useDockWidth.getState().setWidth(500));
    vi.advanceTimersByTime(300);
    expect(fit).not.toHaveBeenCalled();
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
    act(() => useViewStore.getState().setLeftPanelYielded(true));
    act(() => useViewStore.getState().toggleLeftPanel());
    vi.advanceTimersByTime(300);
    expect(fit).toHaveBeenCalledTimes(3);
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
