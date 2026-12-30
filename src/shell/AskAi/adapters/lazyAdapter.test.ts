import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AskAiAdapter, AskAiSituation } from '@/features/ask-ai/adapter';
import type * as EventsErrors from '@/shared/analytics/posthog/eventsErrors';
import { lazyAdapter } from './lazyAdapter';

const captured = vi.hoisted(() => vi.fn());
vi.mock('@/shared/analytics/posthog/eventsErrors', async (importOriginal) => ({
  ...(await importOriginal<typeof EventsErrors>()),
  captureException: captured,
}));

beforeEach(() => captured.mockClear());

function situated(first: AskAiSituation) {
  const listeners = new Set<() => void>();
  const state = { now: first };
  const real: AskAiAdapter = {
    place: () => 'app/designer/shape',
    openDesign: () => null,
    situation: {
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      get: () => state.now,
    },
  };
  return { real, listeners, state };
}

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

  it('reports code that does not load once, however often a use loads it again', async () => {
    const error = new Error('offline');
    const real = { place: () => 'app/designer/shape', openDesign: () => null };
    const load = vi
      .fn<() => Promise<typeof real>>()
      .mockRejectedValueOnce(error)
      .mockRejectedValueOnce(new Error('offline again'))
      .mockResolvedValueOnce(real);
    const adapter = lazyAdapter(load, 'app/designer');
    await adapter.ready?.();
    await expect(adapter.check?.()).rejects.toThrow();
    await adapter.ready?.();
    expect(adapter.loaded?.()).toBe(real);
    expect(load).toHaveBeenCalledTimes(3);
    expect(captured.mock.calls).toEqual([
      [error, { source: 'ask_ai_load_tool', tool: 'app/designer' }],
    ]);
  });

  it("gives the tool's own adapter once its code loads, for its changes", async () => {
    const real = { place: () => 'app/designer/shape', openDesign: () => null };
    const adapter = lazyAdapter(() => Promise.resolve(real), 'app/designer');
    expect(adapter.loaded?.()).toBeNull();
    await adapter.ready?.();
    expect(adapter.loaded?.()).toBe(real);
    expect(captured).not.toHaveBeenCalled();
  });

  it("gives no screen hint until its code loads, then the tool's own", async () => {
    const real = {
      place: () => 'app/designer/shape',
      openDesign: () => null,
      onScreen: () => 'failedBuild' as const,
    };
    const adapter = lazyAdapter(() => Promise.resolve(real), 'app/designer');
    expect(adapter.onScreen?.()).toBeUndefined();
    await adapter.ready?.();
    expect(adapter.onScreen?.()).toBe('failedBuild');
  });

  it("reads no baseplate screen until its code loads, then the tool's own", async () => {
    const screen = { build: 'built' as const, proposal: false, failure: null, findings: [] };
    const baseplateScreen = vi.fn(() => screen);
    const real = {
      place: () => 'app/baseplate',
      openDesign: () => null,
      baseplateScreen,
    };
    const adapter = lazyAdapter(() => Promise.resolve(real), 'app/baseplate');
    expect(adapter.baseplateScreen?.()).toBeNull();
    await adapter.ready?.();
    expect(adapter.baseplateScreen?.()).toBe(screen);
    const askedAt = { session: 0, key: 'piece:A2' };
    adapter.baseplateScreen?.(askedAt);
    expect(baseplateScreen).toHaveBeenLastCalledWith(askedAt);
  });

  it("says default until its code loads, then follows the tool's situation", async () => {
    const { real, listeners, state } = situated('pockets');
    let finish: (adapter: AskAiAdapter) => void = () => undefined;
    const adapter = lazyAdapter(
      () =>
        new Promise<AskAiAdapter>((resolve) => {
          finish = resolve;
        }),
      'app/designer'
    );
    const heard = vi.fn();
    const stop = adapter.situation?.subscribe(heard);
    expect(adapter.situation?.get()).toBe('default');
    finish(real);
    await adapter.ready?.();
    await Promise.resolve();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(adapter.situation?.get()).toBe('pockets');
    state.now = 'failed';
    for (const listener of listeners) listener();
    expect(heard).toHaveBeenCalledTimes(2);
    expect(adapter.situation?.get()).toBe('failed');
    stop?.();
    expect(listeners.size).toBe(0);
  });

  it('follows the tool after a load that failed the first time', async () => {
    const { real, listeners, state } = situated('pockets');
    const load = vi
      .fn<() => Promise<AskAiAdapter>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(real);
    const adapter = lazyAdapter(load, 'app/designer');
    const heard = vi.fn();
    adapter.situation?.subscribe(heard);
    await adapter.ready?.();
    expect(heard).not.toHaveBeenCalled();
    expect(adapter.situation?.get()).toBe('default');
    adapter.place();
    await adapter.ready?.();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(adapter.situation?.get()).toBe('pockets');
    state.now = 'default';
    for (const listener of listeners) listener();
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('follows the tool at once when its code is there already', async () => {
    const { real, listeners } = situated('failed');
    const adapter = lazyAdapter(() => Promise.resolve(real), 'app/designer');
    await adapter.ready?.();
    const heard = vi.fn();
    const stop = adapter.situation?.subscribe(heard);
    expect(heard).not.toHaveBeenCalled();
    expect(listeners.size).toBe(1);
    stop?.();
    expect(listeners.size).toBe(0);
  });

  it('follows nothing for a listener that left before the code loaded', async () => {
    const { real, listeners } = situated('pockets');
    let finish: (adapter: AskAiAdapter) => void = () => undefined;
    const adapter = lazyAdapter(
      () =>
        new Promise<AskAiAdapter>((resolve) => {
          finish = resolve;
        }),
      'app/designer'
    );
    const heard = vi.fn();
    adapter.situation?.subscribe(heard)();
    finish(real);
    await adapter.ready?.();
    await Promise.resolve();
    expect(heard).not.toHaveBeenCalled();
    expect(listeners.size).toBe(0);
  });

  it('asks the loaded tool whether a pack gives a smaller bin, and a tool with no pockets says no', async () => {
    const tool = { place: () => 'app/designer', openDesign: () => null };
    const packs = lazyAdapter(
      () => Promise.resolve({ ...tool, packsSmaller: () => Promise.resolve(true) }),
      'app/designer'
    );
    await expect(packs.packsSmaller?.()).resolves.toBe(true);
    const plain = lazyAdapter(() => Promise.resolve(tool), 'app/baseplate');
    await expect(plain.packsSmaller?.()).resolves.toBe(false);
  });

  it('fails a check when its code cannot load, instead of finding nothing', async () => {
    const adapter = lazyAdapter(() => Promise.reject(new Error('offline')), 'app/designer');
    await expect(adapter.check?.()).rejects.toThrow();
  });
});

describe('a lazy adapter whose tool loads its work after it opens', () => {
  it('settles after its code loads and its tool settles', async () => {
    const order: string[] = [];
    let settle = (): void => {};
    const real: AskAiAdapter = {
      place: () => 'app/designer',
      openDesign: () => null,
      settled: () =>
        new Promise((resolve) => {
          order.push('settling');
          settle = resolve;
        }),
    };
    const adapter = lazyAdapter(() => Promise.resolve(real), 'app/designer');
    const done = adapter.settled?.().then(() => order.push('settled'));
    await vi.waitFor(() => expect(order).toEqual(['settling']));
    settle();
    await done;
    expect(order).toEqual(['settling', 'settled']);
  });

  it('settles with its code for a tool that has nothing to wait for', async () => {
    const real = { place: () => 'app/baseplate', openDesign: () => null };
    const adapter = lazyAdapter(() => Promise.resolve(real), 'app/baseplate');
    await expect(adapter.settled?.()).resolves.toBeUndefined();
    expect(adapter.loaded?.()).toBe(real);
  });
});
