import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { Rest } from '@/agent/client/sessionTypes';
import { forgetSupporter, noteSupporter } from '@/shared/supporter';
import { useAskAiStore } from '../store/askAiStore';
import { useRest } from './useRest';

const NOW = Date.parse('2026-12-08T19:30:00Z');
const BACK = Date.parse('2026-12-09T00:00:00Z');
const all = (backAt: number | null): Rest => ({ own: false, limit: null, backAt });

describe('useRest', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    useAskAiStore.setState({
      resting: false,
      rest: null,
      quick: null,
      credits: null,
      allowanceRestsUntil: null,
    });
    forgetSupporter();
  });
  afterEach(() => vi.useRealTimers());

  it('says nothing while Ask AI takes questions', () => {
    const { result } = renderHook(() => useRest(false, null));
    expect(result.current).toEqual({
      resting: false,
      rest: null,
      standardUsedUp: false,
      standardRest: null,
    });
  });

  it('takes the rest from the status of the page load, and a newer one from the chat', () => {
    useAskAiStore.setState({ resting: true, rest: all(BACK) });
    const own: Rest = { own: true, limit: 15, backAt: BACK };
    const { result, rerender } = renderHook(
      ({ resting, rest }: { resting: boolean; rest: Rest | null }) => useRest(resting, rest),
      { initialProps: { resting: false, rest: null as Rest | null } }
    );
    expect(result.current).toEqual({
      resting: true,
      rest: all(BACK),
      standardUsedUp: false,
      standardRest: null,
    });
    rerender({ resting: true, rest: own });
    expect(result.current).toEqual({
      resting: true,
      rest: own,
      standardUsedUp: false,
      standardRest: null,
    });
  });

  it('ends at the time that the server gave, with no reload', () => {
    const { result } = renderHook(() => useRest(true, all(BACK)));
    expect(result.current.resting).toBe(true);
    act(() => {
      vi.advanceTimersByTime(BACK - NOW - 1000);
    });
    expect(result.current.resting).toBe(true);
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(result.current).toEqual({
      resting: false,
      rest: null,
      standardUsedUp: false,
      standardRest: null,
    });
    // The rest is over, so nothing waits for it: a timer here would fire and render in a loop.
    expect(vi.getTimerCount()).toBe(0);
  });

  it('goes on with Quick while only Standard rests, and rests when no level takes a question', () => {
    const quick = { share: 50, open: true, standardADay: 15, quickADay: 50, left: null };
    useAskAiStore.setState({ resting: true, rest: all(BACK), quick });
    const { result, rerender } = renderHook(({ chat }) => useRest(chat, chat ? all(BACK) : null), {
      initialProps: { chat: false },
    });
    expect(result.current).toEqual({
      resting: false,
      rest: null,
      standardUsedUp: true,
      standardRest: all(BACK),
    });
    // The chat's own refusal means both levels.
    rerender({ chat: true });
    expect(result.current).toEqual({
      resting: true,
      rest: all(BACK),
      standardUsedUp: false,
      standardRest: null,
    });
    rerender({ chat: false });
    act(() => useAskAiStore.setState({ quick: { ...quick, open: false } }));
    expect(result.current).toEqual({
      resting: true,
      rest: all(BACK),
      standardUsedUp: false,
      standardRest: null,
    });
    act(() => {
      useAskAiStore.setState({ quick });
      vi.advanceTimersByTime(BACK - NOW + 2000);
    });
    expect(result.current).toEqual({
      resting: false,
      rest: null,
      standardUsedUp: false,
      standardRest: null,
    });
  });

  it('does not rest while credits pay for Standard, also after a refusal in the chat', () => {
    const credits = { onSale: true, left: 1, open: true };
    useAskAiStore.setState({ resting: true, rest: all(BACK), credits });
    const { result, rerender } = renderHook(({ chat }) => useRest(chat, chat ? all(BACK) : null), {
      initialProps: { chat: false },
    });
    const goesOn = { resting: false, rest: null, standardUsedUp: true, standardRest: all(BACK) };
    expect(result.current).toEqual(goesOn);
    rerender({ chat: true });
    expect(result.current).toEqual(goesOn);
    act(() => useAskAiStore.setState({ credits: { ...credits, left: 0 } }));
    expect(result.current).toEqual({
      resting: true,
      rest: all(BACK),
      standardUsedUp: false,
      standardRest: null,
    });
  });

  it('does not rest for a Supporter whose allowance covers a question, and ends with the allowance', () => {
    const none = { resting: false, rest: null, standardUsedUp: false, standardRest: null };
    const until = '2027-01-08T00:00:00.000Z';
    const used = { usedPercent: 99, left: 0 };
    const quick = { share: 50, open: false, standardADay: 5, quickADay: 50 };
    // A payment in the middle of the day: the chat and the free questions were used up before it.
    useAskAiStore.setState({ quick: { ...quick, left: { standard: 0, quick: 0, until: BACK } } });
    const own: Rest = { own: true, limit: 5, backAt: BACK };
    const { result } = renderHook(() => useRest(true, own));
    expect(result.current).toMatchObject({ resting: true, rest: own });
    act(() => noteSupporter({ supporter: { until } }, 'questions'));
    expect(result.current).toEqual(none);
    act(() => noteSupporter({ supporter: { until, allowance: used } }, 'questions'));
    expect(result.current).toMatchObject({ resting: true, rest: own });
  });

  it('takes a question of a Supporter again when the refill comes, before the new day', () => {
    const refill = NOW + 60 * 60_000;
    const allowance = { usedPercent: 99, left: 0, moreAt: new Date(refill).toISOString() };
    noteSupporter({ supporter: { until: '2027-01-08T00:00:00.000Z', allowance } }, 'questions');
    const own: Rest = { own: true, limit: 5, backAt: BACK };
    const { result } = renderHook(() => useRest(true, own));
    expect(result.current).toMatchObject({ resting: true, rest: own });
    act(() => void vi.advanceTimersByTime(refill - NOW + 2_000));
    expect(result.current).toMatchObject({ resting: false, rest: null });
  });

  it('rests for a Supporter while the budget behind the allowance does', () => {
    noteSupporter({ supporter: { until: '2027-01-08T00:00:00.000Z' } }, 'questions');
    useAskAiStore.setState({ resting: true, rest: all(BACK), allowanceRestsUntil: Infinity });
    const { result } = renderHook(() => useRest(false, null));
    expect(result.current).toMatchObject({ resting: true, rest: all(BACK) });
  });

  it('stays until a reload when the server gave no time', () => {
    const { result } = renderHook(() => useRest(true, all(null)));
    act(() => {
      vi.advanceTimersByTime(48 * 60 * 60 * 1000);
    });
    expect(result.current.resting).toBe(true);
    // An old chat can hold a flag with no detail.
    expect(renderHook(() => useRest(true, null)).result.current).toEqual({
      resting: true,
      rest: null,
      standardUsedUp: false,
      standardRest: null,
    });
  });

  it('knows from the count of an answer that Standard is used up, before the status says it', () => {
    const quick = { share: 50, open: true, standardADay: 15, quickADay: 50 };
    const left = (standard: number, onQuick: number) => ({
      quick: { ...quick, left: { standard, quick: onQuick, until: BACK } },
    });
    const none = { resting: false, rest: null, standardUsedUp: false, standardRest: null };
    const own: Rest = { own: true, limit: 15, backAt: BACK };
    const out = { ...none, standardUsedUp: true, standardRest: own };
    useAskAiStore.setState(left(1, 9));
    const { result } = renderHook(() => useRest(false, null));
    expect(result.current).toEqual(none);
    act(() => useAskAiStore.setState(left(0, 9)));
    expect(result.current).toEqual(out);
    // With no question on any level, the field closes after the answer, when the status says so.
    act(() => useAskAiStore.setState(left(0, 0)));
    expect(result.current).toEqual(none);
    act(() => useAskAiStore.setState({ credits: { onSale: true, left: 1, open: true } }));
    expect(result.current).toEqual(out);
    act(() => {
      vi.advanceTimersByTime(BACK - NOW + 2000);
    });
    expect(result.current).toEqual(none);
  });
});
