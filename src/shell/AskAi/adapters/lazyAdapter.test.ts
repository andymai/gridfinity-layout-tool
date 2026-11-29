import { describe, expect, it, vi } from 'vitest';
import { lazyAdapter } from './lazyAdapter';

describe('lazyAdapter', () => {
  it('answers with the bare place until its code loads, and loads again after a failure', async () => {
    const real = { place: () => 'app/designer/shape', openDesign: () => null };
    const load = vi
      .fn<() => Promise<typeof real>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(real);
    const adapter = lazyAdapter(load, 'app/designer');
    expect(adapter.place()).toBe('app/designer');
    await adapter.ready?.();
    expect(adapter.place()).toBe('app/designer');
    expect(load).toHaveBeenCalledTimes(2);
    await adapter.ready?.();
    expect(adapter.place()).toBe('app/designer/shape');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("gives the tool's own adapter once its code loads, for its changes", async () => {
    const real = { place: () => 'app/designer/shape', openDesign: () => null };
    const adapter = lazyAdapter(() => Promise.resolve(real), 'app/designer');
    expect(adapter.loaded?.()).toBeNull();
    await adapter.ready?.();
    expect(adapter.loaded?.()).toBe(real);
  });

  it('fails a check when its code cannot load, instead of finding nothing', async () => {
    const adapter = lazyAdapter(() => Promise.reject(new Error('offline')), 'app/designer');
    await expect(adapter.check?.()).rejects.toThrow();
  });
});
