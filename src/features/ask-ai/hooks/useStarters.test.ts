import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { CheckFinding } from '@/agent/contract';
import type { AskAiAdapter } from '../adapter';
import { CheckUnavailable } from '../adapter';
import { useStarters } from './useStarters';

const overlap: CheckFinding = { code: 'binsOverlap', severity: 'problem', count: 2 };

function tool(check: AskAiAdapter['check'], isLoaded = true) {
  const listeners = new Set<() => void>();
  let subject: object | undefined = isLoaded ? {} : undefined;
  const unfit = new Set<string>();
  const adapter: AskAiAdapter = {
    place: () => 'app/layout',
    openDesign: () => null,
    check,
    situation: {
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      get: () => 'default',
      subject: () => subject,
      fits: (id) => !unfit.has(id),
    },
  };
  const edit = (): void =>
    act(() => {
      subject = {};
      for (const listener of listeners) listener();
    });
  return { adapter, edit, load: edit, unfit };
}

const pass = (ms: number): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const after = <T>(ms: number, value: T): Promise<T> =>
  new Promise((resolve) => setTimeout(() => resolve(value), ms));
const ids = (result: { current: ReturnType<typeof useStarters> }): string[] =>
  result.current.requests.map(({ id }) => id);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('useStarters', () => {
  it('runs the checks at once in a new chat, before a late fix can move a row under the pointer', async () => {
    const check = vi.fn(() => Promise.resolve([overlap]));
    const { adapter } = tool(check);
    const { result } = renderHook(() => useStarters('layout', adapter));
    await pass(0);
    expect(check).toHaveBeenCalledOnce();
    expect(ids(result)).toEqual(['fix', 'fillRest']);
  });

  it('runs the checks again after an edit, once the work is still', async () => {
    const check = vi.fn(() => Promise.resolve([overlap]));
    const { adapter, edit } = tool(check);
    const { result } = renderHook(() => useStarters('layout', adapter));
    await pass(0);
    check.mockResolvedValue([]);
    edit();
    await pass(300);
    edit();
    await pass(600);
    expect(check).toHaveBeenCalledOnce();
    await pass(400);
    expect(check).toHaveBeenCalledTimes(2);
    expect(ids(result)).toEqual(['fillRest', 'add']);
  });

  it('waits for a tool that still loads, then checks it at once', async () => {
    const check = vi.fn(() => Promise.resolve([overlap]));
    const { adapter, load } = tool(check, false);
    const { result } = renderHook(() => useStarters('layout', adapter));
    await pass(1000);
    expect(check).not.toHaveBeenCalled();
    load();
    await pass(0);
    expect(check).toHaveBeenCalledOnce();
    expect(ids(result)[0]).toBe('fix');
  });

  it('offers no fix when the checks fail or the tool has none', async () => {
    const { adapter } = tool(() => Promise.reject(new CheckUnavailable()));
    const { result } = renderHook(() => useStarters('layout', adapter));
    await pass(1000);
    expect(ids(result)).toEqual(['fillRest', 'add']);
    expect(renderHook(() => useStarters('layout', null)).result.current.requests).toHaveLength(2);
  });

  it('shows no fix of one tool in another', async () => {
    const found = tool(() => Promise.resolve([overlap]));
    const clean = tool(() => new Promise(() => undefined));
    const { result, rerender } = renderHook(({ adapter }) => useStarters('layout', adapter), {
      initialProps: { adapter: found.adapter },
    });
    await pass(1000);
    expect(ids(result)[0]).toBe('fix');
    rerender({ adapter: clean.adapter });
    expect(ids(result)).not.toContain('fix');
  });

  it('offers a pack only when the tool found a smaller bin, in the same step as the fix', async () => {
    let answer: (smaller: boolean) => void = () => undefined;
    const packsSmaller = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)));
    const { adapter } = tool(() => Promise.resolve([overlap]));
    const pockets: AskAiAdapter = {
      ...adapter,
      packsSmaller,
      situation: { subscribe: () => () => undefined, get: () => 'pockets', subject: () => adapter },
    };
    const { result } = renderHook(() => useStarters('designer', pockets));
    expect(result.current.isChecking).toBe(true);
    expect(ids(result)).toEqual(['fingerAccess', 'spacePockets']);
    await pass(0);
    // A fix that shows first would move the rows two times.
    expect(result.current.isChecking).toBe(true);
    expect(ids(result)).toEqual(['fingerAccess', 'spacePockets']);
    answer(true);
    await pass(0);
    expect(result.current.isChecking).toBe(false);
    expect(ids(result)).toEqual(['fix', 'pack']);
  });

  it('takes the pack away on an edit, until the search of the new work ends', async () => {
    const { adapter, edit } = tool(() => Promise.resolve([overlap]));
    const packsSmaller = vi.fn(() => Promise.resolve(true));
    const pockets: AskAiAdapter = {
      ...adapter,
      packsSmaller,
      situation: { ...adapter.situation, get: () => 'pockets' } as AskAiAdapter['situation'],
    };
    const { result } = renderHook(() => useStarters('designer', pockets));
    await pass(0);
    expect(ids(result)).toEqual(['fix', 'pack']);
    edit();
    expect(ids(result)).toEqual(['fix', 'fingerAccess']);
    await pass(1000);
    expect(ids(result)).toEqual(['fix', 'pack']);
  });

  it('offers no pack when the search finds none or fails, and keeps the fix', async () => {
    const { adapter, edit } = tool(() => Promise.resolve([overlap]));
    const packsSmaller = vi.fn(() => Promise.resolve(false));
    const pockets: AskAiAdapter = {
      ...adapter,
      packsSmaller,
      situation: { ...adapter.situation, get: () => 'pockets' } as AskAiAdapter['situation'],
    };
    const { result } = renderHook(() => useStarters('designer', pockets));
    await pass(0);
    expect(ids(result)).toEqual(['fix', 'fingerAccess']);
    packsSmaller.mockRejectedValue(new Error('offline'));
    edit();
    await pass(1000);
    expect(packsSmaller).toHaveBeenCalledTimes(2);
    expect(ids(result)).toEqual(['fix', 'fingerAccess']);
  });

  it('holds the rows until checks that end in time, and shows them with the result', async () => {
    const { adapter } = tool(() => after(900, [overlap]));
    const { result } = renderHook(() => useStarters('layout', adapter));
    expect(result.current.isChecking).toBe(true);
    await pass(800);
    expect(result.current.isChecking).toBe(true);
    await pass(150);
    expect(result.current.isChecking).toBe(false);
    expect(ids(result)).toEqual(['fix', 'fillRest']);
    await pass(5000);
    expect(ids(result)).toEqual(['fix', 'fillRest']);
  });

  it('shows the rows after 1 second, and a late result of the first checks changes nothing', async () => {
    const { adapter, edit } = tool(() => after(1500, [overlap]));
    const { result } = renderHook(() => useStarters('layout', adapter));
    await pass(990);
    expect(result.current.isChecking).toBe(true);
    await pass(10);
    expect(result.current.isChecking).toBe(false);
    expect(ids(result)).toEqual(['fillRest', 'add']);
    await pass(5000);
    expect(ids(result)).toEqual(['fillRest', 'add']);
    edit();
    expect(result.current.isChecking).toBe(false);
    await pass(2400);
    expect(result.current.isChecking).toBe(false);
    expect(ids(result)).toEqual(['fix', 'fillRest']);
  });

  it('keeps a fix that came in time when the search for a smaller bin is late', async () => {
    const { adapter } = tool(() => after(200, [overlap]));
    const pockets: AskAiAdapter = {
      ...adapter,
      packsSmaller: () => after(1500, true),
      situation: { ...adapter.situation, get: () => 'pockets' } as AskAiAdapter['situation'],
    };
    const { result } = renderHook(() => useStarters('designer', pockets));
    await pass(900);
    expect(result.current.isChecking).toBe(true);
    await pass(100);
    expect(result.current.isChecking).toBe(false);
    expect(ids(result)).toEqual(['fix', 'fingerAccess']);
    await pass(5000);
    expect(ids(result)).toEqual(['fix', 'fingerAccess']);
  });

  it('shows the rows without a result as soon as the checks fail', async () => {
    const { adapter } = tool(() =>
      after(300, []).then(() => Promise.reject(new CheckUnavailable()))
    );
    const { result } = renderHook(() => useStarters('layout', adapter));
    await pass(200);
    expect(result.current.isChecking).toBe(true);
    await pass(150);
    expect(result.current.isChecking).toBe(false);
    expect(ids(result)).toEqual(['fillRest', 'add']);
  });

  it('keeps the result of an edit that comes before the rows show', async () => {
    const { adapter, edit } = tool(() => after(100, [overlap]));
    const { result } = renderHook(() => useStarters('layout', adapter));
    await pass(50);
    edit();
    await pass(200);
    expect(result.current.isChecking).toBe(true);
    await pass(750);
    expect(ids(result)).toEqual(['fix', 'fillRest']);

    const late = tool(() => after(100, [overlap]));
    const second = renderHook(() => useStarters('layout', late.adapter)).result;
    await pass(50);
    late.edit();
    await pass(400);
    late.edit();
    await pass(600);
    expect(second.current.isChecking).toBe(false);
    expect(ids(second)).toEqual(['fillRest', 'add']);
    await pass(400);
    expect(ids(second)).toEqual(['fix', 'fillRest']);
  });

  it('shows the rows in the first render for a tool without checks', () => {
    const { adapter } = tool(undefined);
    const seen: boolean[] = [];
    renderHook(() => seen.push(useStarters('layout', null).isChecking));
    renderHook(() => seen.push(useStarters('layout', adapter).isChecking));
    expect(seen).toEqual([false, false]);
  });

  it('holds the rows again after each switch to a tool, also back to an old one', async () => {
    const first = tool(() => after(100, [overlap])).adapter;
    const slow = tool(() => after(1500, [overlap])).adapter;
    const { result, rerender } = renderHook(({ adapter }) => useStarters('layout', adapter), {
      initialProps: { adapter: first },
    });
    await pass(200);
    expect(ids(result)[0]).toBe('fix');
    rerender({ adapter: slow });
    expect(result.current.isChecking).toBe(true);
    await pass(500);
    rerender({ adapter: first });
    expect(result.current.isChecking).toBe(true);
    await pass(200);
    expect(result.current.isChecking).toBe(false);
    expect(ids(result)[0]).toBe('fix');
    rerender({ adapter: slow });
    await pass(1000);
    expect(result.current.isChecking).toBe(false);
    await pass(5000);
    expect(ids(result)).toEqual(['fillRest', 'add']);
  });

  it('drops a request that the work no longer needs', () => {
    const { adapter, edit, unfit } = tool(() => Promise.resolve([]));
    const { result } = renderHook(() => useStarters('layout', adapter));
    unfit.add('fillRest');
    edit();
    expect(ids(result)).toEqual(['add']);
  });
});
