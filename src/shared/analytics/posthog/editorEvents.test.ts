import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trackEvent } from './trackEvent';

vi.mock('./trackEvent', () => ({ trackEvent: vi.fn() }));

const sent = vi.mocked(trackEvent);

async function load() {
  vi.resetModules();
  return import('./editorEvents');
}

/** The settings store that the freshly loaded module reads. */
async function analyticsSwitch(): Promise<(analyticsEnabled: boolean) => void> {
  const { useSettingsStore } = await import('@/core/store/settings');
  return (analyticsEnabled) =>
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, analyticsEnabled } }));
}

function closeTab(): void {
  for (const [name, listener] of vi.mocked(window.addEventListener).mock.calls) {
    if (name === 'pagehide' && typeof listener === 'function') listener(new Event('pagehide'));
  }
}

function hidePage(): void {
  const listeners = vi.mocked(document.addEventListener).mock.calls;
  for (const [name, listener] of listeners) {
    if (name === 'visibilitychange' && typeof listener === 'function') {
      listener(new Event('visibilitychange'));
    }
  }
}

describe('editorEvents', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sent.mockClear();
    vi.stubGlobal('document', {
      visibilityState: 'hidden',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('sends each view tool once per page', async () => {
    const { trackViewToolUsed } = await load();
    trackViewToolUsed('designer', 'xray');
    trackViewToolUsed('designer', 'xray');
    trackViewToolUsed('designer', 'measure');
    trackViewToolUsed('baseplate', 'xray');
    expect(sent.mock.calls).toEqual([
      ['view_tool_used', { surface: 'designer', tool: 'xray' }],
      ['view_tool_used', { surface: 'designer', tool: 'measure' }],
      ['view_tool_used', { surface: 'baseplate', tool: 'xray' }],
    ]);
  });

  it('says which way the pieces were switched, and ignores the button already on', async () => {
    const { trackSplitView } = await load();
    trackSplitView('designer', 'exploded', 'exploded');
    expect(sent).not.toHaveBeenCalled();
    trackSplitView('designer', 'exploded', 'assembled');
    expect(sent.mock.calls).toEqual([
      ['view_tool_used', { surface: 'designer', tool: 'split_assembled' }],
    ]);
  });

  it('sums a run of size edits into one event', async () => {
    const { trackSizeEdit } = await load();
    trackSizeEdit('designer', 'width', 'by_button');
    trackSizeEdit('designer', 'width', 'by_button');
    vi.advanceTimersByTime(4000);
    trackSizeEdit('designer', 'depth', 'in_field');
    vi.advanceTimersByTime(4000);
    expect(sent).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(sent.mock.calls).toEqual([
      ['size_edited', { surface: 'designer', fields: 'depth,width', in_field: 1, by_button: 2 }],
    ]);
  });

  it('keeps the two pages apart', async () => {
    const { trackSizeEdit } = await load();
    trackSizeEdit('designer', 'height', 'in_field');
    trackSizeEdit('baseplate', 'padding', 'in_field');
    vi.advanceTimersByTime(5000);
    expect(sent.mock.calls.map(([, props]) => props?.surface)).toEqual(['designer', 'baseplate']);
  });

  it('sends a pending run when the page is hidden, and only once', async () => {
    const { trackSizeEdit } = await load();
    trackSizeEdit('baseplate', 'padding', 'by_button');
    hidePage();
    expect(sent).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('sends a pending run before PostHog empties its queue on close', async () => {
    const { trackSizeEdit } = await load();
    trackSizeEdit('designer', 'width', 'in_field');
    expect(window.addEventListener).toHaveBeenCalledWith('pagehide', expect.any(Function), {
      capture: true,
    });
    closeTab();
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('drops a waiting run when analytics is turned off before it is sent', async () => {
    const { trackSizeEdit } = await load();
    const setAnalytics = await analyticsSwitch();
    trackSizeEdit('designer', 'width', 'in_field');
    setAnalytics(false);
    vi.advanceTimersByTime(5000);
    expect(sent).not.toHaveBeenCalled();
  });

  it('drops a waiting run for good, even when analytics comes back on before it is sent', async () => {
    const { trackSizeEdit } = await load();
    const setAnalytics = await analyticsSwitch();
    trackSizeEdit('designer', 'width', 'in_field');
    setAnalytics(false);
    setAnalytics(true);
    vi.advanceTimersByTime(60_000);
    expect(sent).not.toHaveBeenCalled();
  });

  it('sends nothing that was done while analytics was off', async () => {
    const { trackSizeEdit, trackViewToolUsed } = await load();
    const setAnalytics = await analyticsSwitch();
    trackSizeEdit('designer', 'width', 'in_field');
    setAnalytics(false);
    trackSizeEdit('designer', 'depth', 'in_field');
    trackViewToolUsed('designer', 'xray');
    setAnalytics(true);
    vi.advanceTimersByTime(5000);
    expect(sent).not.toHaveBeenCalled();

    trackViewToolUsed('designer', 'xray');
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('sends each switch between the views of the settings, and no click on the same view', async () => {
    const { trackPanelView } = await load();
    trackPanelView('one', 'one');
    expect(sent).not.toHaveBeenCalled();
    trackPanelView('one', 'scroll');
    expect(sent).toHaveBeenCalledWith('designer_panel_view', { from: 'one', to: 'scroll' });
  });

  it('sends no view with analytics off', async () => {
    const { trackPanelView } = await load();
    (await analyticsSwitch())(false);
    trackPanelView('one', 'scroll');
    expect(sent).not.toHaveBeenCalled();
  });
});
