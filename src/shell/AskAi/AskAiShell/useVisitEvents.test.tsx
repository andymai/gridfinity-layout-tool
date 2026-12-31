import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useSettingsStore } from '@/core/store/settings';
import type { AskAiAdapter } from '@/features/ask-ai/adapter';
import { AskAiPanel } from '@/features/ask-ai/components/AskAiPanel';
import { useAskAiPhoto } from '@/features/ask-ai/store/askAiPhoto';
import { useAskAiPrefs } from '@/features/ask-ai/store/askAiPrefs';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import { askAiVisit } from '@/features/ask-ai/store/askAiVisit';
import { chatSession } from '@/features/ask-ai/utils/askAiChat';
import type { AskAiMode } from '@/features/ask-ai/utils/askAiMode';
import { trackEvent } from '@/shared/analytics/posthog/trackEvent';
import { resetAllStores } from '@/test/testUtils';
import { useAskAiShell } from '@/shell/AskAi/AskAiShell/useAskAiShell';

const env = vi.hoisted(() => ({ loaded: true, isMobile: false, isTablet: false }));

vi.mock('@/shared/analytics/posthog/trackEvent', () => ({
  trackEvent: vi.fn(),
  getDeviceType: () => 'desktop',
}));
vi.mock('@/shared/hooks/useResponsive', () => ({
  useResponsive: () => ({
    isMobile: env.isMobile,
    isTablet: env.isTablet,
    viewportWidth: 1440,
  }),
}));

const adapter: AskAiAdapter = {
  place: () => 'app/layout',
  openDesign: () => null,
  check: () => Promise.resolve([]),
};
function Mount({ mode }: { readonly mode: AskAiMode }) {
  const open = useAskAiStore((s) => s.open);
  if (!open || !env.loaded) return null;
  return <AskAiPanel variant="docked" mode={mode} onClose={() => undefined} adapter={adapter} />;
}
vi.mock('../AskAiMount', () => ({ LazyAskAiMount: Mount }));

function App({ mode }: { readonly mode: AskAiMode | null }) {
  const { slots, mount } = useAskAiShell({
    isDesignerRoute: mode === 'designer',
    isBaseplateRoute: mode === 'baseplate',
    isNonLayoutRoute: mode !== 'layout',
  });
  return (
    <>
      {slots.askAiDock}
      {mount}
    </>
  );
}

const ADD = 'Add a 1 × 1 bin for M3 screws to this layout.';
const photo = { data: '/9j/AAAA', width: 64, height: 48 };
const openPanel = () => act(() => useAskAiStore.getState().toggle());
const closePanel = () => act(() => useAskAiStore.getState().setOpen(false));
const wait = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
const leavePage = () => fireEvent(window, new Event('pagehide'));
const field = () => screen.getByRole('textbox', { name: 'Your question' });
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const send = () => fireEvent.keyDown(field(), { key: 'Enter' });
const closedEvents = () =>
  vi
    .mocked(trackEvent)
    .mock.calls.filter(([name]) => name === 'ask_ai_closed_unasked')
    .map(([, properties]) => properties);

beforeEach(() => {
  resetAllStores();
  vi.useFakeTimers();
  sessionStorage.clear();
  localStorage.clear();
  Object.assign(env, { loaded: true, isMobile: false, isTablet: false });
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
        )
    )
  );
  chatSession().newChat();
  useAskAiPhoto.getState().remove();
  useAskAiPrefs.setState({ photosAllowed: false, readsAlways: false, readsChat: false });
  useAskAiStore.setState({
    available: true,
    open: false,
    way: 'button',
    draft: '',
    outgoing: null,
    heldStarter: null,
    resting: false,
    rest: null,
    quick: null,
  });
  Object.assign(askAiVisit, { opened: null, asked: false, shown: 'loading' });
  vi.mocked(trackEvent).mockClear();
});
afterEach(async () => {
  chatSession().stop();
  await wait(0);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('useVisitEvents', () => {
  it('sends exactly the five properties when the panel closes after 12 seconds with no question', async () => {
    render(<App mode="designer" />);
    openPanel();
    await wait(12);
    closePanel();
    expect(closedEvents()).toEqual([
      { way: 'button', tool: 'designer', seconds: 12, end: 'closed', state: 'start' },
    ]);
  });

  it.each([
    ['typed', 'How tall can a bin be?'],
    ['clean check', '/check'],
  ])('sends nothing after a sent question: %s', async (_name, question) => {
    render(<App mode="layout" />);
    openPanel();
    type(question);
    send();
    await wait(1);
    closePanel();
    leavePage();
    expect(closedEvents()).toEqual([]);
  });

  it('sends nothing when a question from beside the work opens the panel', async () => {
    render(<App mode="designer" />);
    act(() => useAskAiStore.getState().send({ text: 'Left wall: Thinner', part: null }, 'part'));
    await wait(1);
    closePanel();
    expect(closedEvents()).toEqual([]);
  });

  it('sends one event when the page goes away, also when the page comes back', async () => {
    render(<App mode="baseplate" />);
    openPanel();
    await wait(3);
    leavePage();
    leavePage();
    closePanel();
    expect(closedEvents()).toEqual([
      { way: 'button', tool: 'baseplate', seconds: 3, end: 'left', state: 'start' },
    ]);
  });

  it('goes on through a move between tools and a hidden tab, and ends on another page', async () => {
    const { rerender } = render(<App mode="designer" />);
    openPanel();
    await wait(2);
    rerender(<App mode="layout" />);
    fireEvent(document, new Event('visibilitychange'));
    await wait(2);
    expect(closedEvents()).toEqual([]);
    rerender(<App mode={null} />);
    expect(closedEvents()).toEqual([
      { way: 'button', tool: 'designer', seconds: 4, end: 'left', state: 'start' },
    ]);
  });

  it('sends nothing for a second opening in the tab', async () => {
    render(<App mode="layout" />);
    openPanel();
    closePanel();
    openPanel();
    await wait(5);
    closePanel();
    expect(closedEvents()).toHaveLength(1);
  });

  it('says loading while the code of the panel is not there', () => {
    env.loaded = false;
    render(<App mode="layout" />);
    openPanel();
    act(() => useAskAiStore.setState({ draft: 'Kept from before' }));
    closePanel();
    expect(closedEvents()).toMatchObject([{ state: 'loading' }]);
  });

  it('says permission while an example waits for the reads', async () => {
    render(<App mode="layout" />);
    openPanel();
    await wait(2);
    fireEvent.click(screen.getByRole('button', { name: ADD }));
    closePanel();
    expect(closedEvents()).toMatchObject([{ state: 'permission' }]);
  });

  it('says permission while a photo question waits, before the text in the field', () => {
    render(<App mode="layout" />);
    openPanel();
    act(() => useAskAiPhoto.setState({ photo }));
    type('What is this tool?');
    send();
    closePanel();
    expect(closedEvents()).toMatchObject([{ state: 'permission' }]);
  });

  it('says resting before the text in the field', () => {
    useAskAiStore.setState({ resting: true, draft: 'How tall?' });
    render(<App mode="layout" />);
    openPanel();
    closePanel();
    expect(closedEvents()).toMatchObject([{ state: 'resting' }]);
  });

  it('does not say resting while Quick still answers', () => {
    const quick = { share: 100, open: true, standardADay: 5, quickADay: null, left: null };
    useAskAiStore.setState({ resting: true, quick });
    render(<App mode="layout" />);
    openPanel();
    closePanel();
    expect(closedEvents()).toMatchObject([{ state: 'start' }]);
  });

  it('says draft for text in the field, and sends none of it', () => {
    render(<App mode="layout" />);
    openPanel();
    type('My secret drawer');
    closePanel();
    expect(closedEvents()).toMatchObject([{ state: 'draft' }]);
    expect(JSON.stringify(closedEvents())).not.toContain('secret');
  });

  it.each([{ isTablet: true }, { isMobile: true }])('sends nothing for %o', (size) => {
    Object.assign(env, size);
    render(<App mode="layout" />);
    openPanel();
    closePanel();
    expect(trackEvent).toHaveBeenCalledWith('ask_ai_opened', { way: 'button', tool: 'layout' });
    expect(closedEvents()).toEqual([]);
  });

  it('sends nothing once the dock became the tablet overlay', () => {
    const { rerender } = render(<App mode="layout" />);
    openPanel();
    env.isTablet = true;
    rerender(<App mode="layout" />);
    closePanel();
    expect(closedEvents()).toEqual([]);
  });

  it('sends nothing when the session store is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    render(<App mode="layout" />);
    openPanel();
    closePanel();
    expect(trackEvent).not.toHaveBeenCalled();
  });

  it('sends nothing for a panel that opened with analytics off', () => {
    useSettingsStore.getState().updateSettings({ analyticsEnabled: false });
    render(<App mode="layout" />);
    openPanel();
    useSettingsStore.getState().updateSettings({ analyticsEnabled: true });
    closePanel();
    expect(closedEvents()).toEqual([]);
  });
});
