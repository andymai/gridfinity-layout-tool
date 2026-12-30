import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import type { AskAiAdapter } from '../adapter';
import { useAskAiPhoto } from '../store/askAiPhoto';
import { useAskAiPrefs } from '../store/askAiPrefs';
import { useAskAiStore } from '../store/askAiStore';
import { levelToAsk } from '../utils/effort';
import { useEffort } from './useEffort';

const chat = { earlier: [], exchanges: [] };
const everyQuick = { share: 100, open: true, standardADay: 15 };
const open = { quick: false, standard: false, deep: true };
const credits = { onSale: true, left: 3, open: true };
const free = { price: 0, usedUp: open, standardFree: true, standardADay: 15, credits: null };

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
    useAskAiStore.setState({ quick: everyQuick, credits: null, creditsReturn: null });
  });

  it('is nothing while the server has no levels', () => {
    useAskAiStore.setState({ quick: null });
    expect(renderHook(() => useEffort(chat, null, false)).result.current).toBeNull();
  });

  it('gives the level of the next question, and follows a pick', () => {
    const { result } = renderHook(() => useEffort(chat, null, false));
    expect(result.current).toEqual({ ...free, on: 'quick', wanted: 'quick' });
    act(() => useAskAiPrefs.getState().pickEffort('standard'));
    expect(result.current).toEqual({ ...free, on: 'standard', wanted: 'standard' });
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

  it('gives the price that credits pay, and the next question agrees to it', () => {
    useAskAiStore.setState({ credits });
    useAskAiPrefs.getState().pickEffort('standard');
    const { result } = renderHook(() => useEffort(chat, null, true));
    expect(result.current).toMatchObject({
      on: 'standard',
      price: 1,
      standardFree: false,
      usedUp: { standard: false, deep: false },
    });
    const asked = () => levelToAsk({ page: 'app/layout' }, false, { chatId: 'c', exchanges: [] });
    expect(asked()).toMatchObject({ level: 'standard', credits: 1 });
    act(() => useAskAiPrefs.getState().pickEffort('deep'));
    expect(result.current).toMatchObject({ on: 'deep', price: 2 });
    expect(asked()).toMatchObject({ level: 'deep', credits: 2 });
    act(() => useAskAiStore.setState({ credits: { ...credits, left: 1 } }));
    expect(result.current).toMatchObject({ on: 'standard', wanted: 'deep', price: 1 });
  });

  it('is Standard for a chat on Deep when there are no credits to buy or to use', () => {
    useAskAiPrefs.getState().pickEffort('deep');
    const { result } = renderHook(() => useEffort(chat, null, false));
    expect(result.current).toMatchObject({ on: 'standard', wanted: 'standard', price: 0 });
  });

  it('sells nothing for Deep while the credits of a payment are on their way', () => {
    useAskAiStore.setState({
      credits: { ...credits, left: 0 },
      creditsReturn: { from: 'bought', had: 0, deep: false },
    });
    useAskAiPrefs.getState().pickEffort('deep');
    const { result } = renderHook(() => useEffort(chat, null, false));
    expect(result.current).toMatchObject({ on: 'standard', wanted: 'standard', price: 0 });
    act(() => useAskAiStore.setState({ credits: { ...credits, left: 25 } }));
    expect(result.current).toMatchObject({ on: 'deep', wanted: 'deep', price: 2 });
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
