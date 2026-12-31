import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import type { Rest } from '@/agent/client/sessionTypes';
import type { AskAiAdapter } from '../adapter';
import { noteSupporter } from '@/shared/supporter';
import { useAskAiPhoto } from '../store/askAiPhoto';
import { useAskAiPrefs } from '../store/askAiPrefs';
import { noteLeft, useAskAiStore } from '../store/askAiStore';
import { levelToAsk } from '../utils/effort';
import { NO_ALLOWANCE } from './useAllowance';
import { countdown, hasEffortLine, offersQuick, standardOut, useEffort } from './useEffort';

const chat = { earlier: [], exchanges: [] };
const everyQuick = { share: 100, open: true, standardADay: 15, quickADay: 50, left: null };
const open = { quick: false, standard: false, deep: true };
const credits = { onSale: true, left: 3, open: true };
const BACK = Date.now() + 3_600_000;
const YESTERDAY = Date.now() - 3_600_000;
const own: Rest = { own: true, limit: 15, backAt: BACK };
const rests = (used: boolean) => ({ standardUsedUp: used, standardRest: used ? own : null });
const free = {
  price: 0,
  usedUp: open,
  standardFree: true,
  standardRest: null,
  quickForFree: false,
  standardADay: 15,
  quickADay: 50,
  left: null,
  credits: null,
  allowance: NO_ALLOWANCE,
};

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
    useAskAiPrefs.setState({ picked: null, effort: null, quickFreeUntil: null });
    useAskAiPhoto.setState({ photo: null });
    useAskAiStore.setState({ quick: everyQuick, credits: null, creditsReturn: null });
  });

  it('is nothing while the server has no levels', () => {
    useAskAiStore.setState({ quick: null });
    expect(renderHook(() => useEffort(chat, null, rests(false))).result.current).toBeNull();
  });

  it('gives the level of the next question, and follows a pick', () => {
    const { result } = renderHook(() => useEffort(chat, null, rests(false)));
    expect(result.current).toEqual({ ...free, on: 'quick', wanted: 'quick' });
    act(() => useAskAiPrefs.getState().pickEffort('standard'));
    expect(result.current).toEqual({ ...free, on: 'standard', wanted: 'standard' });
  });

  it('shows the other level when the wanted one is used up', () => {
    const { result, rerender } = renderHook(({ used }) => useEffort(chat, null, rests(used)), {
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
    const { result } = renderHook(() => useEffort(chat, null, rests(true)));
    expect(result.current).toMatchObject({ on: 'quick', usedUp: { quick: true, standard: true } });
  });

  it('gives the price that credits pay, and the next question agrees to it', () => {
    useAskAiStore.setState({ credits });
    useAskAiPrefs.getState().pickEffort('standard');
    const { result } = renderHook(() => useEffort(chat, null, rests(true)));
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
    const { result } = renderHook(() => useEffort(chat, null, rests(false)));
    expect(result.current).toMatchObject({ on: 'standard', wanted: 'standard', price: 0 });
  });

  describe('for a Supporter', () => {
    const until = '2999-01-01T00:00:00.000Z';
    const low = (left: number) =>
      noteSupporter({ supporter: { until, allowance: { usedPercent: 90, left } } }, 'questions');
    const left = { standard: 2, quick: 2, until: BACK };

    it('answers on Deep with no price, no count and no line', () => {
      noteSupporter({ supporter: { until } }, 'questions');
      useAskAiStore.setState({ quick: { ...everyQuick, left } });
      const { result } = renderHook(() => useEffort(chat, null, rests(false)));
      expect(result.current && hasEffortLine(result.current)).toBe(false);
      act(() => useAskAiPrefs.getState().pickEffort('deep'));
      expect(result.current).toMatchObject({
        on: 'deep',
        wanted: 'deep',
        price: 0,
        usedUp: { deep: false },
      });
      expect(result.current && hasEffortLine(result.current)).toBe(false);
      const asked = levelToAsk({ page: 'app/layout' }, false, { chatId: 'c', exchanges: [] });
      expect(asked).toMatchObject({ level: 'deep' });
      expect(asked).not.toHaveProperty('credits');
    });

    it('says what is left once it is low, and answers on Standard when that is too little for Deep', () => {
      low(3);
      useAskAiPrefs.getState().pickEffort('deep');
      const { result } = renderHook(() => useEffort(chat, null, rests(false)));
      expect(result.current).toMatchObject({ on: 'deep', allowance: { low: { left: 3 } } });
      expect(result.current && hasEffortLine(result.current)).toBe(true);
      act(() => low(2));
      expect(result.current).toMatchObject({ on: 'standard', wanted: 'deep', price: 0 });
    });

    it('keeps the count of the free questions from the notice on, because they are used first', () => {
      low(4);
      useAskAiStore.setState({ quick: { ...everyQuick, left } });
      const { result } = renderHook(() => useEffort(chat, null, rests(false)));
      expect(result.current).toMatchObject({ left, allowance: { low: { left: 4 } } });
    });

    it('counts the free questions again once nothing is left', () => {
      low(0);
      useAskAiStore.setState({ quick: { ...everyQuick, left } });
      const { result } = renderHook(() => useEffort(chat, null, rests(false)));
      expect(result.current && countdown(result.current)).toBe(2);
    });
  });

  it('keeps a chat on Deep there for a maker with no Supporter time, so the panel can say why', () => {
    noteSupporter({ supporter: null, supporterOnSale: true }, 'questions');
    useAskAiPrefs.getState().pickEffort('deep');
    const { result } = renderHook(() => useEffort(chat, null, rests(false)));
    expect(result.current).toMatchObject({ on: 'standard', wanted: 'deep', price: 0 });
    // With nothing on sale, the reason would lead nowhere.
    act(() => noteSupporter({ supporter: null, supporterOnSale: false }, 'questions'));
    expect(result.current).toMatchObject({ on: 'standard', wanted: 'standard', price: 0 });
  });

  it('sells nothing for Deep while the credits of a payment are on their way', () => {
    useAskAiStore.setState({
      credits: { ...credits, left: 0 },
      creditsReturn: { from: 'bought', had: 0, deep: false },
    });
    useAskAiPrefs.getState().pickEffort('deep');
    const { result } = renderHook(() => useEffort(chat, null, rests(false)));
    expect(result.current).toMatchObject({ on: 'standard', wanted: 'standard', price: 0 });
    act(() => useAskAiStore.setState({ credits: { ...credits, left: 25 } }));
    expect(result.current).toMatchObject({ on: 'deep', wanted: 'deep', price: 2 });
  });

  it('is Standard for a photo and in the cutout editor, and Quick again after them', () => {
    const { adapter, go } = placed('app/designer');
    const { result } = renderHook(() => useEffort(chat, adapter, rests(false)));
    expect(result.current?.on).toBe('quick');
    act(() => go('app/designer/cutouts'));
    expect(result.current?.on).toBe('standard');
    act(() => go('app/designer'));
    expect(result.current?.on).toBe('quick');
    act(() => useAskAiPhoto.setState({ photo: { data: '/9j/', width: 1, height: 1 } }));
    expect(result.current?.on).toBe('standard');
  });

  it('counts the last three free questions on the level that answers, until the next day', () => {
    const at = (standard: number, quick: number, until = BACK) =>
      act(() =>
        useAskAiStore.setState({ quick: { ...everyQuick, left: { standard, quick, until } } })
      );
    const { result } = renderHook(() => useEffort(chat, null, rests(false)));
    const few = (): number | null => result.current && countdown(result.current);
    expect(few()).toBeNull();
    at(2, 4);
    expect(few()).toBeNull();
    at(2, 3);
    expect(few()).toBe(3);
    act(() => useAskAiPrefs.getState().pickEffort('standard'));
    expect(few()).toBe(2);
    at(0, 3);
    expect(few()).toBeNull();
    at(2, 3, YESTERDAY);
    expect(few()).toBeNull();
  });

  it('uses Quick for free in place of credits until Standard has free questions, and keeps the level of the chat', () => {
    useAskAiStore.setState({ credits });
    useAskAiPrefs.getState().pickEffort('standard');
    const { result, rerender } = renderHook(({ used }) => useEffort(chat, null, rests(used)), {
      initialProps: { used: true },
    });
    expect(result.current).toMatchObject({ on: 'standard', price: 1 });
    expect(result.current && offersQuick(result.current)).toBe(true);

    act(() => useAskAiPrefs.getState().takeQuickFree(BACK));
    expect(result.current).toMatchObject({ on: 'quick', wanted: 'quick', price: 0 });
    expect(result.current && standardOut(result.current)).toBe(true);
    // The server still hears that the chat is on Standard, so a free question there goes first.
    expect(levelToAsk({ page: 'app/layout' }, false, { chatId: '0', exchanges: [] })).toMatchObject(
      { level: 'standard', told: true }
    );
    rerender({ used: false });
    expect(result.current).toMatchObject({ on: 'standard', price: 0 });

    rerender({ used: true });
    act(() => useAskAiStore.setState({ quick: { ...everyQuick, open: false } }));
    expect(result.current).toMatchObject({ on: 'standard', price: 1 });
    act(() => {
      useAskAiStore.setState({ quick: everyQuick });
      useAskAiPrefs.getState().pickEffort('standard');
    });
    expect(result.current).toMatchObject({ on: 'standard', price: 1 });
  });

  it('forgets that choice when the free questions are back', () => {
    useAskAiStore.setState({ credits });
    useAskAiPrefs.getState().pickEffort('standard');
    useAskAiPrefs.getState().takeQuickFree(Date.now() - 1);
    const { result } = renderHook(() => useEffort(chat, null, rests(true)));
    expect(result.current).toMatchObject({ on: 'standard', price: 1 });
  });

  it('goes on with Standard as soon as the last question on Quick is taken, until the next day', () => {
    const at = (quick: number, until: number) => act(() => noteLeft({ standard: 9, quick, until }));
    const { result } = renderHook(() => useEffort(chat, null, rests(false)));
    at(1, BACK);
    expect(result.current).toMatchObject({ on: 'quick', usedUp: { quick: false } });
    at(0, BACK);
    expect(result.current).toMatchObject({ on: 'standard', wanted: 'quick', price: 0 });
    expect(result.current && hasEffortLine(result.current)).toBe(true);
    // The count of yesterday does not hold today.
    at(0, YESTERDAY);
    expect(result.current).toMatchObject({ on: 'quick', usedUp: { quick: false } });
  });
});
