import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { CheckFinding } from '@/agent/contract';
import type { AskAiAdapter } from '../adapter';
import { CheckUnavailable } from '../adapter';
import { useStarters } from './useStarters';

const overlap: CheckFinding = { code: 'binsOverlap', severity: 'problem', count: 2 };

function tool(check: AskAiAdapter['check']) {
  const listeners = new Set<() => void>();
  let subject: object = {};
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
  return { adapter, edit, unfit };
}

const pass = (ms: number): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const ids = (result: { current: ReturnType<typeof useStarters> }): string[] =>
  result.current.requests.map(({ id }) => id);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('useStarters', () => {
  it('runs the checks once the work is still, and again after an edit', async () => {
    const check = vi.fn(() => Promise.resolve([overlap]));
    const { adapter, edit } = tool(check);
    const { result } = renderHook(() => useStarters('layout', adapter));
    expect(ids(result)).toEqual(['fillRest', 'add']);
    await pass(300);
    edit();
    await pass(300);
    expect(check).not.toHaveBeenCalled();
    await pass(700);
    expect(check).toHaveBeenCalledOnce();
    expect(ids(result)).toEqual(['fix', 'fillRest']);
    check.mockResolvedValue([]);
    edit();
    await pass(1000);
    expect(ids(result)).toEqual(['fillRest', 'add']);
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

  it('drops a request that the work no longer needs', () => {
    const { adapter, edit, unfit } = tool(() => Promise.resolve([]));
    const { result } = renderHook(() => useStarters('layout', adapter));
    unfit.add('fillRest');
    edit();
    expect(ids(result)).toEqual(['add']);
  });
});
