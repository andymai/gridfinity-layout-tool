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

  it('sums the size edits of a page into one event, and counts the runs', async () => {
    const { trackSizeEdit } = await load();
    trackSizeEdit('designer', 'width', 'by_button');
    vi.advanceTimersByTime(4000);
    trackSizeEdit('designer', 'width', 'by_button');
    trackSizeEdit('designer', 'depth', 'in_field');
    vi.advanceTimersByTime(60_000);
    trackSizeEdit('designer', 'height', 'in_field');
    expect(sent).not.toHaveBeenCalled();
    hidePage();
    expect(sent.mock.calls).toEqual([
      [
        'size_edited',
        {
          surface: 'designer',
          fields: 'depth,height,width',
          fields_in_field: 'depth,height',
          fields_by_button: 'width',
          in_field: 2,
          by_button: 2,
          runs: 2,
        },
      ],
    ]);
  });

  it('keeps the two pages apart', async () => {
    const { trackSizeEdit } = await load();
    trackSizeEdit('designer', 'height', 'in_field');
    trackSizeEdit('baseplate', 'padding', 'in_field');
    hidePage();
    expect(sent.mock.calls.map(([, props]) => props?.surface)).toEqual(['designer', 'baseplate']);
  });

  it('sends the edits once, and starts again after the page was hidden', async () => {
    const { trackSizeEdit } = await load();
    trackSizeEdit('baseplate', 'padding', 'by_button');
    hidePage();
    hidePage();
    expect(sent).toHaveBeenCalledTimes(1);
    trackSizeEdit('baseplate', 'padding', 'by_button');
    closeTab();
    expect(sent).toHaveBeenCalledTimes(2);
    expect(sent.mock.lastCall?.[1]).toMatchObject({ by_button: 1, runs: 1 });
  });

  it('sends waiting edits before PostHog empties its queue on close', async () => {
    const { trackSizeEdit } = await load();
    trackSizeEdit('designer', 'width', 'in_field');
    expect(window.addEventListener).toHaveBeenCalledWith('pagehide', expect.any(Function), {
      capture: true,
    });
    closeTab();
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('drops waiting edits when analytics is turned off before they are sent', async () => {
    const { trackSizeEdit } = await load();
    const setAnalytics = await analyticsSwitch();
    trackSizeEdit('designer', 'width', 'in_field');
    setAnalytics(false);
    hidePage();
    expect(sent).not.toHaveBeenCalled();
  });

  it('drops waiting edits for good, even when analytics comes back on before they are sent', async () => {
    const { trackSizeEdit } = await load();
    const setAnalytics = await analyticsSwitch();
    trackSizeEdit('designer', 'width', 'in_field');
    setAnalytics(false);
    setAnalytics(true);
    hidePage();
    expect(sent).not.toHaveBeenCalled();
  });

  it('sends nothing that was done while analytics was off', async () => {
    const { trackPanelView, trackSizeEdit, trackViewToolUsed } = await load();
    const setAnalytics = await analyticsSwitch();
    trackSizeEdit('designer', 'width', 'in_field');
    setAnalytics(false);
    trackSizeEdit('designer', 'depth', 'in_field');
    trackViewToolUsed('designer', 'xray');
    trackPanelView('one', 'scroll');
    setAnalytics(true);
    hidePage();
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
});
