import { afterEach, describe, expect, it, vi } from 'vitest';
import { readSpaceMouseCatalog, writeSpaceMouseCatalog } from './catalogSettings';
import { DEFAULT_SETTINGS, SPACEMOUSE_SETTINGS_STORAGE_KEY } from './constants';
import { useSpaceMouseStore } from './settingsStore';

describe('the SpaceMouse settings by catalog path', () => {
  afterEach(() => {
    useSpaceMouseStore.setState({ enabled: false, settings: DEFAULT_SETTINGS });
    localStorage.removeItem(SPACEMOUSE_SETTINGS_STORAGE_KEY);
  });

  it('reads the opt-in and each tuning value of the store', () => {
    useSpaceMouseStore.setState({
      enabled: true,
      settings: {
        ...DEFAULT_SETTINGS,
        sensitivity: 2,
        invert: { ...DEFAULT_SETTINGS.invert, zoom: true },
      },
    });
    expect(readSpaceMouseCatalog()).toEqual({
      'spaceMouse.enabled': true,
      'spaceMouse.sensitivity': 2,
      'spaceMouse.translateSpeed': 1,
      'spaceMouse.rotateSpeed': 1,
      'spaceMouse.invert.panX': false,
      'spaceMouse.invert.panY': false,
      'spaceMouse.invert.zoom': true,
      'spaceMouse.invert.orbitH': false,
      'spaceMouse.invert.orbitV': false,
    });
  });

  it('writes only the given values, in one store update that persists', () => {
    const listener = vi.fn();
    const stop = useSpaceMouseStore.subscribe(listener);
    writeSpaceMouseCatalog({
      'spaceMouse.enabled': true,
      'spaceMouse.rotateSpeed': 0,
      'spaceMouse.invert.panY': true,
    });
    stop();

    expect(listener).toHaveBeenCalledTimes(1);
    const state = useSpaceMouseStore.getState();
    expect(state.enabled).toBe(true);
    expect(state.settings).toEqual({
      ...DEFAULT_SETTINGS,
      rotateSpeed: 0,
      invert: { ...DEFAULT_SETTINGS.invert, panY: true },
    });
    const stored = JSON.parse(localStorage.getItem(SPACEMOUSE_SETTINGS_STORAGE_KEY) ?? '{}') as {
      state?: { enabled?: boolean; settings?: { rotateSpeed?: number } };
    };
    expect(stored.state).toMatchObject({ enabled: true, settings: { rotateSpeed: 0 } });
  });
});
