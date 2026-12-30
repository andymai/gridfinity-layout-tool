import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import type { AskAiAdapter } from '../adapter';
import { useAskAiPhoto } from '../store/askAiPhoto';
import { useAskAiPrefs } from '../store/askAiPrefs';
import { useAskAiStore } from '../store/askAiStore';
import { useEffort } from './useEffort';

const chat = { earlier: [], exchanges: [] };
const everyQuick = { share: 100, open: true, standardADay: 15 };
const open = { quick: false, standard: false };

/** A tool whose place can change, as the designer's sections do. */
function placed(place: string): { adapter: AskAiAdapter; go: (next: string) => void } {
  const heard = new Set<() => void>();
  let now = place;
  const adapter = {
    place: () => now,
    situation: {
      subscribe: (listener: () => void) => {
        heard.add(listener);
        return () => heard.delete(listener);
      },
    },
  } as unknown as AskAiAdapter;
  const go = (next: string): void => {
    now = next;
    for (const listener of heard) listener();
  };
  return { adapter, go };
}

describe('useEffort', () => {
  beforeEach(() => {
    resetAllStores();
    useAskAiPrefs.setState({ picked: null, effort: null });
    useAskAiPhoto.setState({ photo: null });
    useAskAiStore.setState({ quick: everyQuick });
  });

  it('is nothing while the server has no levels', () => {
    useAskAiStore.setState({ quick: null });
    expect(renderHook(() => useEffort(chat, null, false)).result.current).toBeNull();
  });

  it('gives the level of the next question, and follows a pick', () => {
    const { result } = renderHook(() => useEffort(chat, null, false));
    expect(result.current).toEqual({ on: 'quick', usedUp: open, standardADay: 15 });
    act(() => useAskAiPrefs.getState().pickEffort('standard'));
    expect(result.current).toEqual({ on: 'standard', usedUp: open, standardADay: 15 });
  });

  it('shows the other level when the wanted one is used up', () => {
    const { result, rerender } = renderHook(({ used }) => useEffort(chat, null, used), {
      initialProps: { used: false },
    });
    act(() => useAskAiStore.setState({ quick: { ...everyQuick, open: false } }));
    expect(result.current).toMatchObject({
      on: 'standard',
      usedUp: { quick: true, standard: false },
    });
    act(() => {
      useAskAiStore.setState({ quick: everyQuick });
      useAskAiPrefs.getState().pickEffort('standard');
    });
    rerender({ used: true });
    expect(result.current).toMatchObject({ on: 'quick', usedUp: { quick: false, standard: true } });
  });

  it('stays on the wanted level when both are used up', () => {
    useAskAiStore.setState({ quick: { ...everyQuick, open: false } });
    const { result } = renderHook(() => useEffort(chat, null, true));
    expect(result.current).toMatchObject({ on: 'quick', usedUp: { quick: true, standard: true } });
  });

  it('is Standard for a photo and in the cutout editor, and Quick again after them', () => {
    const { adapter, go } = placed('app/designer');
    const { result } = renderHook(() => useEffort(chat, adapter, false));
    expect(result.current?.on).toBe('quick');
    act(() => go('app/designer/cutouts'));
    expect(result.current?.on).toBe('standard');
    act(() => go('app/designer'));
    expect(result.current?.on).toBe('quick');
    act(() => useAskAiPhoto.setState({ photo: { data: '/9j/', width: 1, height: 1 } }));
    expect(result.current?.on).toBe('standard');
  });
});
