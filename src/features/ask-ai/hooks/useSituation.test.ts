import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { AskAiAdapter, AskAiSituation } from '../adapter';
import { useSituation } from './useSituation';

describe('useSituation', () => {
  it('is default for a tool that says nothing, and with no tool', () => {
    const quiet: AskAiAdapter = { place: () => 'app/layout', openDesign: () => null };
    expect(renderHook(() => useSituation(null)).result.current).toBe('default');
    expect(renderHook(() => useSituation(quiet)).result.current).toBe('default');
  });

  it('follows the tool, and stops when the panel goes', () => {
    let now: AskAiSituation = 'empty';
    const listeners = new Set<() => void>();
    const adapter: AskAiAdapter = {
      place: () => 'app/layout',
      openDesign: () => null,
      situation: {
        subscribe: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        get: () => now,
      },
    };
    const { result, unmount } = renderHook(() => useSituation(adapter));
    expect(result.current).toBe('empty');
    act(() => {
      now = 'stash';
      for (const listener of listeners) listener();
    });
    expect(result.current).toBe('stash');
    unmount();
    expect(listeners.size).toBe(0);
  });
});
