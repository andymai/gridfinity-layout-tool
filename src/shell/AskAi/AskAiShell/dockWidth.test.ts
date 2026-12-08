import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DOCK_WIDTH, dockLayout, useDockWidth } from './dockWidth';

const KEY = 'gridfinity-ask-ai-dock-width';

beforeEach(() => {
  localStorage.clear();
  useDockWidth.setState({ width: DOCK_WIDTH.fallback });
});

describe('dockLayout', () => {
  it('keeps the left panel while the work area has its room', () => {
    expect(dockLayout(1440, 392, 'layout')).toEqual({
      width: 392,
      maxWidth: 560,
      leftRoom: 520,
      yieldLeft: false,
    });
    expect(dockLayout(1280, 392, 'layout').yieldLeft).toBe(false);
    expect(dockLayout(1280, 392, 'designer').yieldLeft).toBe(false);
    expect(dockLayout(1180, 392, 'baseplate').yieldLeft).toBe(false);
  });

  it('takes the room of the left panel in a narrow window, and sooner for a grid than for a 3D view', () => {
    expect(dockLayout(1180, 392, 'layout').yieldLeft).toBe(true);
    expect(dockLayout(1180, 392, 'designer').yieldLeft).toBe(false);
    expect(dockLayout(1100, 392, 'designer').yieldLeft).toBe(true);
    expect(dockLayout(1024, 392, 'baseplate').yieldLeft).toBe(true);
  });

  it('takes the room of the left panel when a wide dock needs it', () => {
    expect(dockLayout(1366, 392, 'layout').yieldLeft).toBe(false);
    expect(dockLayout(1366, 560, 'layout')).toEqual({
      width: 560,
      maxWidth: 560,
      leftRoom: 278,
      yieldLeft: true,
    });
  });

  it('leaves the left panel the room that the work area does not need', () => {
    expect(dockLayout(1180, 392, 'designer')).toMatchObject({ leftRoom: 388, yieldLeft: false });
    expect(dockLayout(1280, 392, 'designer').leftRoom).toBe(488);
    expect(dockLayout(1180, 392, 'baseplate')).toMatchObject({ leftRoom: 388, yieldLeft: false });
  });

  it('cuts the dock in a window that is too narrow for the chosen width, down to its least width', () => {
    expect(dockLayout(1000, 560, 'layout')).toMatchObject({ width: 424, maxWidth: 424 });
    expect(dockLayout(900, 392, 'layout')).toMatchObject({ width: 360, maxWidth: 360 });
    expect(dockLayout(900, 392, 'designer')).toMatchObject({ width: 392, maxWidth: 452 });
  });

  it.each(['layout', 'designer', 'baseplate'] as const)(
    'leaves the %s work area its room at each desktop width once the left panel gives way',
    (mode) => {
      const rails = mode === 'layout' ? 96 : 48;
      const least = mode === 'layout' ? 480 : 400;
      for (let viewport = 960; viewport <= 2560; viewport += 20) {
        for (const chosen of [360, 392, 480, 560]) {
          const { width, yieldLeft } = dockLayout(viewport, chosen, mode);
          const left = mode === 'designer' ? 320 : 288;
          const work = yieldLeft
            ? viewport - rails - width
            : viewport - left - (rails - 48) - width;
          expect(work).toBeGreaterThanOrEqual(least);
          expect(width).toBeLessThanOrEqual(chosen);
        }
      }
    }
  );
});

describe('useDockWidth', () => {
  it('saves a width inside its limits, and reset removes the saved width', () => {
    useDockWidth.getState().setWidth(700);
    expect(useDockWidth.getState().width).toBe(560);
    expect(localStorage.getItem(KEY)).toBe('560');
    useDockWidth.getState().setWidth(120.4);
    expect(useDockWidth.getState().width).toBe(360);
    useDockWidth.getState().reset();
    expect(useDockWidth.getState().width).toBe(392);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('starts from the saved width, and from the default when the saved value is not a width', async () => {
    localStorage.setItem(KEY, '480');
    vi.resetModules();
    expect((await import('./dockWidth')).useDockWidth.getState().width).toBe(480);
    localStorage.setItem(KEY, 'wide');
    vi.resetModules();
    expect((await import('./dockWidth')).useDockWidth.getState().width).toBe(392);
    localStorage.setItem(KEY, '9000');
    vi.resetModules();
    expect((await import('./dockWidth')).useDockWidth.getState().width).toBe(560);
  });

  it('keeps the width for the page when the store is blocked', () => {
    const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    useDockWidth.getState().setWidth(440);
    expect(useDockWidth.getState().width).toBe(440);
    blocked.mockRestore();
  });
});
