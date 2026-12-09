import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLabsStore } from '@/core/store/labs';
import { useSettingsStore } from '@/core/store/settings';
import { resetAllStores } from '@/test/testUtils';
import { checkAskAiAvailability, resetAskAiAvailability, useAskAiStore } from './askAiStore';

const fetchMock = vi.fn<typeof fetch>();

function serverDoor(enabled: boolean): void {
  fetchMock.mockResolvedValue(Response.json({ enabled, resting: false }));
}

beforeEach(() => {
  resetAllStores();
  resetAskAiAvailability();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  resetAskAiAvailability();
  vi.unstubAllGlobals();
});

describe('Ask AI availability', () => {
  it('stays off with the door open while the Labs flag is off, and refuses to open', async () => {
    serverDoor(true);
    await checkAskAiAvailability();
    expect(useAskAiStore.getState().door).toBe(true);
    expect(useAskAiStore.getState().available).toBe(false);
    useAskAiStore.getState().setOpen(true);
    useAskAiStore.getState().focusQuestion();
    expect(useAskAiStore.getState().open).toBe(false);
  });

  it('shows with the door open and the Labs flag on', async () => {
    useLabsStore.getState().enableFeature('ask_ai');
    serverDoor(true);
    await checkAskAiAvailability();
    expect(useAskAiStore.getState().available).toBe(true);
    useAskAiStore.getState().setOpen(true);
    expect(useAskAiStore.getState().open).toBe(true);
  });

  it('hides each way in while Show Ask AI is off, closes an open panel, and shows again when it is on', async () => {
    const show = (on: boolean) => useSettingsStore.getState().updateSetting('showAskAi', on);
    useLabsStore.getState().enableFeature('ask_ai');
    serverDoor(true);
    await checkAskAiAvailability();
    useAskAiStore.getState().setOpen(true);
    show(false);
    expect(useAskAiStore.getState()).toMatchObject({ door: true, available: false, open: false });
    useAskAiStore.getState().focusQuestion();
    expect(useAskAiStore.getState().open).toBe(false);
    show(true);
    expect(useAskAiStore.getState().available).toBe(true);

    // Off before the page loads: the door can be open, and Ask AI still does not show.
    resetAskAiAvailability();
    show(false);
    serverDoor(true);
    await checkAskAiAvailability();
    expect(useAskAiStore.getState()).toMatchObject({ door: true, available: false });
  });

  it('keeps the way in: the button for a toggle, the shortcut by default, or the way that the caller names', () => {
    const state = () => useAskAiStore.getState();
    useAskAiStore.setState({ available: true });
    state().focusQuestion('palette');
    expect(state()).toMatchObject({ open: true, way: 'palette' });
    state().toggle();
    expect(state()).toMatchObject({ open: false, way: 'palette' });
    state().toggle();
    expect(state()).toMatchObject({ open: true, way: 'button' });
    state().setOpen(false);
    state().focusQuestion();
    expect(state()).toMatchObject({ open: true, way: 'shortcut' });
  });

  it('keeps why the door takes no question and until when, from the status', async () => {
    const backAt = '2026-12-09T00:00:00.000Z';
    fetchMock.mockResolvedValue(Response.json({ enabled: true, resting: true, backAt }));
    await checkAskAiAvailability();
    expect(useAskAiStore.getState()).toMatchObject({
      door: true,
      resting: true,
      rest: { own: false, limit: null, backAt: Date.parse(backAt) },
    });

    resetAskAiAvailability();
    fetchMock.mockResolvedValue(
      Response.json({ enabled: true, resting: false, limited: true, limit: 15, backAt })
    );
    await checkAskAiAvailability();
    expect(useAskAiStore.getState()).toMatchObject({
      resting: true,
      rest: { own: true, limit: 15, backAt: Date.parse(backAt) },
    });

    resetAskAiAvailability();
    expect(useAskAiStore.getState()).toMatchObject({ resting: false, rest: null });
    serverDoor(true);
    await checkAskAiAvailability();
    expect(useAskAiStore.getState()).toMatchObject({ resting: false, rest: null });
  });

  it('stays off with the Labs flag on while the door is closed', async () => {
    useLabsStore.getState().enableFeature('ask_ai');
    serverDoor(false);
    await checkAskAiAvailability();
    expect(useAskAiStore.getState().available).toBe(false);
    useAskAiStore.getState().setOpen(true);
    expect(useAskAiStore.getState().open).toBe(false);
  });

  it('follows the Labs flag after the check, and closes an open Ask AI when it goes off', async () => {
    serverDoor(true);
    await checkAskAiAvailability();
    useLabsStore.getState().enableFeature('ask_ai');
    expect(useAskAiStore.getState().available).toBe(true);
    useAskAiStore.getState().setOpen(true);
    useLabsStore.getState().disableFeature('ask_ai');
    expect(useAskAiStore.getState()).toMatchObject({ available: false, open: false });
  });

  it('drops a scan that waits for the question field when Ask AI goes off', async () => {
    serverDoor(true);
    await checkAskAiAvailability();
    useLabsStore.getState().enableFeature('ask_ai');
    const scan = {
      file: new Blob(['scan']),
      scene: { shapes: [], units: 'mm' as const, card: null, grid: null, reference: null },
      width: 1280,
      height: 960,
    };
    useAskAiStore.setState({ scan });
    useLabsStore.getState().disableFeature('ask_ai');
    expect(useAskAiStore.getState().scan).toBeNull();
  });

  it('follows a Labs switch that another tab made', async () => {
    serverDoor(true);
    await checkAskAiAvailability();
    const { preferences } = useLabsStore.getState();
    useLabsStore.getState().syncFromStorage({ ...preferences, enabledFeatures: { ask_ai: true } });
    expect(useAskAiStore.getState().available).toBe(true);
  });
});
