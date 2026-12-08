import { describe, expect, it, vi } from 'vitest';
import { lazyCalls } from './lazyCalls';

interface Tool {
  readonly log: string[];
}

function deferred(): {
  load: () => Promise<Tool>;
  loads: () => number;
  arrive: () => Promise<void>;
  fail: () => Promise<void>;
} {
  const tool: Tool = { log: [] };
  let count = 0;
  let settle: { resolve: (tool: Tool) => void; reject: (error: Error) => void } | null = null;
  return {
    load: () => {
      count += 1;
      return new Promise<Tool>((resolve, reject) => {
        settle = { resolve, reject };
      });
    },
    loads: () => count,
    arrive: async () => {
      settle?.resolve(tool);
      await Promise.resolve();
    },
    fail: async () => {
      settle?.reject(new Error('offline'));
      await Promise.resolve();
    },
  };
}

const write =
  (text: string) =>
  (tool: Tool): void => {
    tool.log.push(text);
  };

describe('lazyCalls', () => {
  it('runs a call inside the call when the module is loaded', async () => {
    const source = deferred();
    const calls = lazyCalls(source.load);
    const seen: string[][] = [];
    calls.call((tool) => seen.push(tool.log));
    await source.arrive();

    calls.call(write('show'));
    expect(seen[0]).toEqual(['show']);
    calls.callIfStarted(write('clear'));
    expect(seen[0]).toEqual(['show', 'clear']);
    expect(source.loads()).toBe(1);
  });

  it('runs the calls made during the load after it, in the order called', async () => {
    const source = deferred();
    const calls = lazyCalls(source.load);
    const seen: string[][] = [];
    calls.call(write('show 1'));
    calls.callIfStarted(write('clear 1'));
    calls.call(write('show 2'));
    calls.callIfStarted(write('clear 2'));
    calls.call((tool) => seen.push([...tool.log]));
    expect(seen).toEqual([]);

    await source.arrive();
    expect(seen).toEqual([['show 1', 'clear 1', 'show 2', 'clear 2']]);
    expect(source.loads()).toBe(1);
  });

  it('starts no load for a call that only follows one', () => {
    const source = deferred();
    const calls = lazyCalls(source.load);
    const run = vi.fn();
    calls.callIfStarted(run);
    expect(source.loads()).toBe(0);
    expect(run).not.toHaveBeenCalled();
  });

  it('drops the calls of a load that failed, and loads again with the next call', async () => {
    const source = deferred();
    const calls = lazyCalls(source.load);
    const dropped = vi.fn();
    calls.call(dropped);
    await source.fail();
    calls.callIfStarted(dropped);
    expect(source.loads()).toBe(1);

    const seen: string[][] = [];
    calls.call((tool) => seen.push(tool.log));
    expect(source.loads()).toBe(2);
    await source.arrive();
    expect(seen).toHaveLength(1);
    expect(dropped).not.toHaveBeenCalled();
  });
});
