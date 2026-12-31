// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noteSupporter } from '@/shared/supporter';
import { restTime } from '@/shared/utils/restTime';
import { speakEnglishInThisTest } from '@/test/mocks/i18nEcho';
import { resetAllStores } from '@/test/testUtils';
import { useTraceHint } from './useTraceHint';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const NOW = Date.parse('2027-01-10T12:00:00Z');
const UNTIL = '2027-02-01T00:00:00.000Z';
const BACK = '2027-01-11T00:00:00.000Z';

const hint = () => renderHook(() => useTraceHint()).result.current;
const supporter = (left?: number, moreAt?: string) => ({
  until: UNTIL,
  ...(left === undefined ? {} : { allowance: { usedPercent: 90, left, moreAt } }),
});

describe('useTraceHint', () => {
  beforeEach(() => {
    resetAllStores();
    vi.useFakeTimers({ now: NOW });
  });
  afterEach(() => vi.useRealTimers());

  it('says what the button does while the server sells credits', () => {
    expect(hint()).toEqual({ text: 'scan.aiTrace.askHint', inOffer: null });
  });

  it('counts the free traces, also in the offer', () => {
    noteSupporter({ supporter: null, freeTraces: { left: 2, backAt: null } }, 'traces');
    expect(hint()).toEqual({ text: 'scan.aiTrace.free_other', inOffer: 'scan.aiTrace.free_other' });
  });

  it('says when the next free trace comes, until it is there', () => {
    noteSupporter({ supporter: null, freeTraces: { left: 0, backAt: BACK } }, 'traces');
    expect(hint().text).toBe('scan.aiTrace.rest.own');
    vi.setSystemTime(Date.parse(BACK) + 1);
    expect(hint()).toEqual({ text: null, inOffer: null });
  });

  it('counts nothing for a Supporter, and says only until when they are one', () => {
    const free = { freeTraces: { left: 1, backAt: null } };
    noteSupporter({ supporter: supporter(), ...free }, 'traces');
    expect(hint()).toEqual({ text: 'supporter.until', inOffer: null });
  });

  it('counts from the notice on', () => {
    noteSupporter({ supporter: supporter(5) }, 'traces');
    expect(hint().inOffer).toBe('scan.aiTrace.low_other');
  });

  it.each([
    ['a Supporter who gets more', BACK],
    ['a member, who gets no more', undefined],
  ])('says only that a free trace is left to %s, when the allowance is used', (_name, moreAt) => {
    const free = { freeTraces: { left: 1, backAt: null } };
    noteSupporter({ supporter: supporter(0, moreAt), ...free }, 'traces');
    expect(hint()).toEqual({ text: 'scan.aiTrace.free_one', inOffer: 'scan.aiTrace.free_one' });
  });

  it.each([
    ['the free trace, when it is back first', '2027-01-11T06:00:00.000Z', BACK],
    ['the allowance, when it pays first', '2027-01-10T18:00:00.000Z', '2027-01-10T18:00:00.000Z'],
    ['the free trace of a member, whose allowance gets no more', undefined, BACK],
  ])('says the time of %s', (_name, moreAt, time) => {
    speakEnglishInThisTest();
    const free = { freeTraces: { left: 0, backAt: BACK } };
    noteSupporter({ supporter: supporter(0, moreAt), ...free }, 'traces');
    expect(hint().text).toBe(
      `You have used all of your AI for now. More comes at ${restTime('en', Date.parse(time))}.`
    );
  });

  it('counts the traces of a server that could not read the Supporter time', () => {
    noteSupporter({ freeTraces: { left: 2, backAt: null } }, 'traces');
    expect(hint().text).toBe('scan.aiTrace.free_other');
  });

  it('says nothing when nothing counts the traces', () => {
    noteSupporter({ supporter: null }, 'traces');
    expect(hint()).toEqual({ text: null, inOffer: null });
  });
});
