import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useDestinationLabel, useEntryActivation } from './whatsNewShared';
import type { WhatsNewAction, WhatsNewEntry } from '@/features/whats-new';
import { useBinExampleGalleryStore } from '@/core/store/binExampleGallery';
import { useViewStore } from '@/core/store/view';
import { resetAllStores } from '@/test/testUtils';
import { useScanLaunchStore } from '@/core/store/scanLaunch';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';

function entry(overrides: Partial<WhatsNewEntry> = {}): WhatsNewEntry {
  return { id: 'e', date: '2026-08-24', title: { en: 'An entry' }, ...overrides };
}

function activateWith(subject: WhatsNewEntry): { closed: boolean } {
  const state = { closed: false };
  const { result } = renderHook(() =>
    useEntryActivation(() => {
      state.closed = true;
    })
  );
  act(() => result.current(subject));
  return state;
}

describe('useEntryActivation', () => {
  beforeEach(() => {
    resetAllStores();
    useScanLaunchStore.setState({ request: null });
    window.history.pushState(null, '', '/');
  });

  it('starts a new bin from a scan when opened outside the designer', () => {
    activateWith(entry({ action: { kind: 'scanTool' } }));
    expect(window.location.pathname).toBe('/designer');
    expect(useScanLaunchStore.getState().request).toMatchObject({
      source: 'whats_new',
      newBin: true,
    });
  });

  it('scans into the open bin when opened inside the designer', () => {
    window.history.pushState(null, '', '/designer');
    activateWith(entry({ action: { kind: 'scanTool' } }));
    expect(useScanLaunchStore.getState().request).toMatchObject({ newBin: false });
  });

  it.each([
    ['/designer', { kind: 'openTool', tool: 'designer' }],
    ['/baseplate', { kind: 'openTool', tool: 'baseplate' }],
    ['/', { kind: 'openTool', tool: 'layout' }],
  ] as [string, WhatsNewAction][])('routes %s in-app', (pathname, action) => {
    activateWith(entry({ action }));
    expect(window.location.pathname).toBe(pathname);
  });

  it('opens the baseplate library', () => {
    activateWith(entry({ action: { kind: 'openModal', modal: 'baseplateLibrary' } }));
    expect(useViewStore.getState().showBaseplateLibrary).toBe(true);
  });

  it('opens the print list', () => {
    activateWith(entry({ action: { kind: 'openModal', modal: 'print' } }));
    expect(useViewStore.getState().printModalOpen).toBe(true);
  });

  it('opens the design gallery', () => {
    activateWith(entry({ action: { kind: 'openModal', modal: 'designGallery' } }));
    expect(useBinExampleGalleryStore.getState()).toMatchObject({
      isOpen: true,
      requestedTab: null,
    });
  });

  it('opens the design gallery on the tab that the entry names', () => {
    activateWith(entry({ action: { kind: 'openModal', modal: 'designGallery', tab: 'examples' } }));
    expect(useBinExampleGalleryStore.getState()).toMatchObject({
      isOpen: true,
      requestedTab: 'examples',
    });
  });

  it('opens the labels dialog', () => {
    activateWith(entry({ action: { kind: 'openModal', modal: 'labels' } }));
    expect(useViewStore.getState().labelsOpen).toBe(true);
  });

  it('sends a Labs entry to the Labs settings tab, ignoring its own action', () => {
    // The feature the entry describes is unreachable until the flag is on, so
    // the switch outranks whatever destination the entry names.
    const opened = vi.fn();
    window.addEventListener('open-settings-modal', opened);
    activateWith(entry({ labs: 'places', action: { kind: 'openTool', tool: 'baseplate' } }));
    window.removeEventListener('open-settings-modal', opened);

    expect((opened.mock.calls[0][0] as CustomEvent).detail).toEqual({ tab: 'labs' });
    expect(window.location.pathname).toBe('/');
  });

  it('closes the modal even when an entry has nowhere to go', () => {
    expect(activateWith(entry()).closed).toBe(true);
  });

  it('opens Ask AI after the modal closes, and names the way in', async () => {
    const ask = vi.fn();
    useAskAiEntry.setState({ ask });
    const state = activateWith(entry({ action: { kind: 'askAi' } }));
    expect(state.closed).toBe(true);
    expect(ask).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(ask).toHaveBeenCalledWith({ way: 'whatsNew' }));
    useAskAiEntry.setState({ ask: null });
  });

  it('does nothing for an Ask AI entry while Ask AI does not show', async () => {
    useAskAiEntry.setState({ ask: null });
    expect(activateWith(entry({ action: { kind: 'askAi' } })).closed).toBe(true);
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
});

describe('useDestinationLabel', () => {
  it('has no label for an entry with no destination', () => {
    const { result } = renderHook(() => useDestinationLabel(entry()));
    expect(result.current).toBeNull();
  });

  it('labels a scan entry with the action it takes', () => {
    const { result } = renderHook(() =>
      useDestinationLabel(entry({ action: { kind: 'scanTool' } }))
    );
    expect(result.current).toBe('Scan a tool');
  });

  it('labels the labels entry with its own text, not a key', () => {
    const { result } = renderHook(() =>
      useDestinationLabel(entry({ action: { kind: 'openModal', modal: 'labels' } }))
    );
    expect(result.current).toBe('Open labels');
  });

  it('offers Ask AI when Ask AI shows after the entry is on screen', () => {
    const subject = entry({ action: { kind: 'askAi' } });
    const { result } = renderHook(() => useDestinationLabel(subject));
    expect(result.current).toBeNull();
    act(() => useAskAiEntry.setState({ ask: vi.fn() }));
    expect(result.current).toBe('Open Ask AI');
    act(() => useAskAiEntry.setState({ ask: null }));
    expect(result.current).toBeNull();
  });

  it('labels a Labs entry for Labs, not for its action', () => {
    const { result } = renderHook(() =>
      useDestinationLabel(entry({ labs: 'places', action: { kind: 'openTool', tool: 'layout' } }))
    );
    expect(result.current).toBe('Open Labs');
  });

  describe('Your 2026', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('offers Your 2026 while the year review is open', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 11, 1, 9));
      const { result } = renderHook(() =>
        useDestinationLabel(entry({ action: { kind: 'yearReview' } }))
      );
      expect(result.current).toBe('Play Your 2026');
    });

    it('offers nothing outside the window, where the route sends visitors home', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2027, 2, 1, 9));
      const { result } = renderHook(() =>
        useDestinationLabel(entry({ action: { kind: 'yearReview' } }))
      );
      expect(result.current).toBeNull();
    });
  });
});

describe('useEntryActivation, Your 2026', () => {
  beforeEach(() => {
    resetAllStores();
    window.history.pushState(null, '', '/');
  });

  it("opens Your 2026 and reports What's New as the way in", () => {
    activateWith(entry({ action: { kind: 'yearReview' } }));
    expect(window.location.pathname).toBe('/your-2026');
    expect(window.location.search).toBe('?from=whats_new');
  });
});
