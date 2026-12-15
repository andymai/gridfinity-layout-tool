// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { binId, layoutId } from '@/core/types';
import {
  claimDesignOrigin,
  clearDesignOrigin,
  setDesignOrigin,
  trackDesignOrigin,
  useDesignOriginStore,
} from './designOrigin';

const KEY = 'gridfinity-design-origin-v1';
const origin = { layoutId: layoutId('kitchen'), binId: binId('bin-1'), designId: 'deep' };

describe('designOrigin', () => {
  beforeEach(() => {
    sessionStorage.clear();
    clearDesignOrigin();
  });

  it('keeps the origin in the tab across a reload', async () => {
    setDesignOrigin(origin);
    expect(JSON.parse(sessionStorage.getItem(KEY) ?? 'null')).toEqual({ ...origin, opened: false });

    vi.resetModules();
    const reloaded = await import('./designOrigin');
    expect(reloaded.useDesignOriginStore.getState()).toEqual({ origin, opened: false });
  });

  it('remembers across a reload that the design opened', async () => {
    setDesignOrigin(origin);
    trackDesignOrigin('deep');

    vi.resetModules();
    const reloaded = await import('./designOrigin');
    expect(reloaded.useDesignOriginStore.getState()).toEqual({ origin, opened: true });

    reloaded.trackDesignOrigin(null);
    reloaded.trackDesignOrigin('deep');
    expect(reloaded.useDesignOriginStore.getState().origin).toEqual(origin);
    reloaded.trackDesignOrigin('other');
    expect(reloaded.useDesignOriginStore.getState().origin).toBeNull();
  });

  it.each([
    ['text that is not JSON', '{'],
    ['a value with no bin', JSON.stringify({ layoutId: 'kitchen', designId: 'deep' })],
    ['a design id that is a number', JSON.stringify({ ...origin, designId: 4 })],
  ])('reads %s as no origin', async (_case, raw) => {
    sessionStorage.setItem(KEY, raw);
    vi.resetModules();
    const reloaded = await import('./designOrigin');
    expect(reloaded.useDesignOriginStore.getState().origin).toBeNull();
  });

  it('lets a new design take the origin of the bin it was made for', () => {
    setDesignOrigin({ ...origin, designId: null });
    claimDesignOrigin(binId('bin-2'), 'other');
    expect(useDesignOriginStore.getState().origin?.designId).toBeNull();

    claimDesignOrigin(binId('bin-1'), 'made');
    expect(useDesignOriginStore.getState().origin?.designId).toBe('made');

    claimDesignOrigin(binId('bin-1'), 'again');
    expect(useDesignOriginStore.getState().origin?.designId).toBe('made');
  });

  it('keeps the origin while the designer still shows the design it had before', () => {
    setDesignOrigin(origin);
    trackDesignOrigin('earlier');
    expect(useDesignOriginStore.getState()).toEqual({ origin, opened: false });

    trackDesignOrigin('deep');
    expect(useDesignOriginStore.getState()).toEqual({ origin, opened: true });
  });

  it('ends the origin when another design opens after its own', () => {
    setDesignOrigin(origin);
    trackDesignOrigin('deep');
    trackDesignOrigin('deep');
    expect(useDesignOriginStore.getState().origin).toEqual(origin);

    trackDesignOrigin('other');
    expect(useDesignOriginStore.getState().origin).toBeNull();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('keeps the origin while the designer has no saved design', () => {
    setDesignOrigin(origin);
    trackDesignOrigin('deep');
    trackDesignOrigin(null);
    expect(useDesignOriginStore.getState()).toEqual({ origin, opened: true });
  });

  it('waits for a new design to get its id', () => {
    setDesignOrigin({ ...origin, designId: null });
    trackDesignOrigin(null);
    trackDesignOrigin('earlier');
    expect(useDesignOriginStore.getState().origin).not.toBeNull();
  });

  it('starts a new origin unopened', () => {
    setDesignOrigin(origin);
    trackDesignOrigin('deep');
    setDesignOrigin({ ...origin, binId: binId('bin-2') });
    expect(useDesignOriginStore.getState().opened).toBe(false);
  });
});
