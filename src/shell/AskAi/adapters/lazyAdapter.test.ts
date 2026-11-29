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

  it("prepares and applies a change through the tool's code once it loads", async () => {
    const prepared = {
      id: 'd',
      kind: 'change' as const,
      title: 'Taller',
      preview: null,
      data: null,
      unavailable: false,
    };
    const real = {
      place: () => 'app/designer/shape',
      openDesign: () => null,
      prepareChange: vi.fn(() => Promise.resolve(prepared)),
      applyChange: vi.fn(() => Promise.resolve({ outcome: 'applied' })),
    };
    const adapter = lazyAdapter(() => Promise.resolve(real), 'app/designer');
    const call = { id: 'd', name: 'propose_design_changes', input: {} };
    expect(await adapter.prepareChange?.(call)).toBe(prepared);
    expect(await adapter.applyChange?.(prepared, {} as never)).toEqual({ outcome: 'applied' });
  });

  it('fails a change when its code cannot load', async () => {
    const adapter = lazyAdapter(() => Promise.reject(new Error('offline')), 'app/designer');
    await expect(
      adapter.applyChange?.(
        { id: 'd', kind: 'change', title: '', preview: null, data: null, unavailable: false },
        {} as never
      )
    ).rejects.toThrow();
  });

  it('fails a check when its code cannot load, instead of finding nothing', async () => {
    const adapter = lazyAdapter(() => Promise.reject(new Error('offline')), 'app/designer');
    await expect(adapter.check?.()).rejects.toThrow();
  });
});
