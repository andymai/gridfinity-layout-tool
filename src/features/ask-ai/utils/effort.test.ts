import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnswerLevel, Exchange } from '@/agent/client/sessionTypes';
import { forgetSupporter, noteSupporter } from '@/shared/supporter';
import { useAskAiPrefs } from '../store/askAiPrefs';
import { refreshAskAiStatus, useAskAiStore } from '../store/askAiStore';
import type * as store from '../store/askAiStore';
import type { CreditStatus } from '../store/askAiStore';
import {
  answering,
  effortOfCall,
  levelToAsk,
  nextEffort,
  noteAnswered,
  sells,
  showPriced,
  startEffort,
} from './effort';
import type { ChatNow } from './effort';

vi.mock('../store/askAiStore', async (original) => ({
  ...(await original<typeof store>()),
  refreshAskAiStatus: vi.fn(() => Promise.resolve()),
}));

const QUICK_CHAT = '00000001-0000-4000-8000-000000000000';
const STANDARD_CHAT = '00000063-0000-4000-8000-000000000000';
const page = 'app/designer';
const photo = { data: '/9j/', width: 1, height: 1 };
const chat = (extra: Partial<ChatNow> = {}): ChatNow => ({
  chatId: QUICK_CHAT,
  exchanges: [],
  share: 50,
  picked: null,
  effort: null,
  ...extra,
});
const answered = (level?: AnswerLevel): Exchange => ({ level }) as Exchange;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.mocked(refreshAskAiStatus).mockClear();
  showPriced({ on: 'quick', price: 0 });
  useAskAiPrefs.setState({ picked: null, effort: null });
  useAskAiStore.setState({
    quick: { share: 50, open: true, standardADay: 15, quickADay: 50, left: null },
    resting: false,
  });
});

describe('the level that a chat starts on', () => {
  it('is Quick for the share of chats, and the same each time for one chat', () => {
    expect([QUICK_CHAT, QUICK_CHAT].map((id) => startEffort(id, 50))).toEqual(['quick', 'quick']);
    expect(startEffort(STANDARD_CHAT, 50)).toBe('standard');
    expect(startEffort(QUICK_CHAT, 0)).toBe('standard');
    expect(startEffort(STANDARD_CHAT, 100)).toBe('quick');
    const ids = Array.from({ length: 2000 }, () => crypto.randomUUID());
    const quick = ids.filter((id) => startEffort(id, 50) === 'quick').length;
    expect(quick).toBeGreaterThan(850);
    expect(quick).toBeLessThan(1150);
  });

  it('is the picked one, which leaves the comparison', () => {
    expect(nextEffort(chat({ picked: 'standard' }), { page })).toEqual({
      on: 'standard',
      start: 'picked',
    });
  });

  it('is the last one for a chat that was opened again, and Standard from before levels', () => {
    const opened = (last: Exchange) =>
      nextEffort(chat({ exchanges: [answered({ on: 'standard' }), last], picked: 'quick' }), {
        page,
      });
    expect(opened(answered({ on: 'quick' }))).toEqual({ on: 'quick' });
    expect(opened(answered())).toEqual({ on: 'standard' });
    // A lower level stood in for Deep one time, and the chat is still on Deep.
    expect(opened(answered({ on: 'standard', lowered: { from: 'deep' } }))).toEqual({ on: 'deep' });
  });

  it.each([
    ['a photo', { page, photo }],
    ['the cutout editor', { page: 'app/designer/cutouts/size' }],
  ])('is Standard for %s, but Quick for a maker who picked it', (_name, asked) => {
    expect(nextEffort(chat(), asked)).toEqual({ on: 'standard', start: 'quick' });
    expect(nextEffort(chat({ picked: 'quick' }), asked)).toEqual({ on: 'quick', start: 'picked' });
    expect(nextEffort(chat({ effort: { on: 'deep' } }), asked).on).toBe('deep');
  });
});

describe('the level of a question', () => {
  const now = { chatId: QUICK_CHAT, exchanges: [] };

  it('is absent while the server has no levels', () => {
    useAskAiStore.setState({ quick: null });
    expect(levelToAsk({ page }, false, now)).toBeNull();
    expect(useAskAiPrefs.getState().effort).toBeNull();
  });

  it('stays with the chat after its first question', () => {
    expect(levelToAsk({ page }, false, now)).toEqual({ level: 'quick', start: 'quick' });
    // The panel shows Standard as soon as the photo is there.
    showPriced({ on: 'standard', price: 0 });
    // The page left the cutout editor again, and the chat stays on Standard.
    expect(levelToAsk({ page, photo }, false, now)).toEqual({ level: 'standard', start: 'quick' });
    expect(levelToAsk({ page }, false, now)).toEqual({ level: 'standard', start: 'quick' });
  });

  it('asks Standard for more effort', () => {
    expect(levelToAsk({ page }, true, now)).toEqual({
      level: 'standard',
      stepUp: true,
      start: 'quick',
    });
  });
});

describe('the level that answers, and its price', () => {
  const credits = (left: number, open = true) => ({ onSale: true, left, open });
  const now = { quick: true, standard: true, credits: null };

  it.each([
    ['Quick, always free', 'quick', now, 'quick', 0],
    ['Standard for Quick when Quick is used up', 'quick', { ...now, quick: false }, 'standard', 0],
    [
      'Standard, free while it has room',
      'standard',
      { ...now, credits: credits(9) },
      'standard',
      0,
    ],
    [
      'Standard for a credit after that',
      'standard',
      { ...now, standard: false, credits: credits(1) },
      'standard',
      1,
    ],
    ['Quick for Standard without credits', 'standard', { ...now, standard: false }, 'quick', 0],
    ['Deep for two credits', 'deep', { ...now, credits: credits(2) }, 'deep', 2],
    [
      'Deep for no credits while the allowance pays, as the server takes from it first',
      'deep',
      { ...now, credits: credits(15), deep: true },
      'deep',
      0,
    ],
    ['Standard for Deep with one credit', 'deep', { ...now, credits: credits(1) }, 'standard', 0],
    [
      'Standard for Deep while credits pay for nothing',
      'deep',
      { ...now, credits: credits(9, false) },
      'standard',
      0,
    ],
    [
      'the wanted level when none takes a question',
      'standard',
      { ...now, quick: false, standard: false },
      'standard',
      0,
    ],
  ] as const)('is %s', (_name, wanted, open, on, price) => {
    expect(answering(wanted, open)).toEqual({ on, price });
  });

  it('sells only while credits pay for a question', () => {
    expect([credits(0), credits(0, false), null].map(sells)).toEqual([true, false, false]);
    expect(sells({ onSale: false, left: 5, open: true })).toBe(false);
  });

  it('agrees only to the price that the panel shows', () => {
    const question = { chatId: QUICK_CHAT, exchanges: [] };
    showPriced({ on: 'standard', price: 1 });
    expect(levelToAsk({ page }, false, question)).toEqual({
      level: 'standard',
      credits: 1,
      start: 'quick',
    });
    expect(levelToAsk({ page }, true, question)).not.toHaveProperty('credits');
    useAskAiPrefs.getState().pickEffort('deep');
    showPriced({ on: 'deep', price: 2 });
    expect(levelToAsk({ page }, false, question)).toMatchObject({ level: 'deep', credits: 2 });
    // The panel fell back to a free level, so the chat's own level does not go.
    showPriced({ on: 'standard', price: 0 });
    expect(levelToAsk({ page }, false, question)).toEqual({ level: 'standard', start: 'quick' });
  });

  describe('of a Supporter whose chat is on Deep', () => {
    const question = { chatId: QUICK_CHAT, exchanges: [] };
    const until = new Date(Date.now() + 86_400_000).toISOString();

    beforeEach(() => {
      useAskAiPrefs.getState().pickEffort('deep');
      showPriced({ on: 'standard', price: 0 });
    });
    afterEach(() => forgetSupporter());

    it('asks for Deep also when the panel expects a lower level, so the server says what answered', () => {
      noteSupporter({ supporter: { until, allowance: { usedPercent: 95, left: 1 } } }, 'questions');
      expect(levelToAsk({ page }, false, question)).toMatchObject({ level: 'deep' });
    });

    it('asks as the panel shows once the time is over, or with none', () => {
      expect(levelToAsk({ page }, false, question)).toMatchObject({ level: 'standard' });
      noteSupporter(
        { supporter: { until: new Date(Date.now() - 1000).toISOString() } },
        'questions'
      );
      expect(levelToAsk({ page }, false, question)).toMatchObject({ level: 'standard' });
    });

    it('agrees to the credits that the panel shows, as before', () => {
      noteSupporter({ supporter: { until } }, 'questions');
      showPriced({ on: 'deep', price: 2 });
      expect(levelToAsk({ page }, false, question)).toMatchObject({ level: 'deep', credits: 2 });
    });
  });
});

describe('after an answer', () => {
  const quick = { level: 'quick', start: 'quick' } as const;

  it('keeps the chat on Standard when Standard took over, but not after a failure', () => {
    useAskAiPrefs.getState().setChatEffort({ on: 'quick', start: 'quick' });
    noteAnswered(quick, { on: 'standard', stepUp: 'failed' });
    expect(useAskAiPrefs.getState().effort?.on).toBe('quick');
    noteAnswered(quick, { on: 'standard', stepUp: 'refused' });
    expect(useAskAiPrefs.getState().effort).toEqual({ on: 'standard', start: 'quick' });
    expect(useAskAiPrefs.getState().picked).toBeNull();
    expect(refreshAskAiStatus).not.toHaveBeenCalled();
  });

  it('reads the status again when the answer does not fit it', () => {
    noteAnswered(quick, { on: 'quick' });
    expect(refreshAskAiStatus).not.toHaveBeenCalled();
    noteAnswered(quick, { on: 'standard' });
    expect(refreshAskAiStatus).toHaveBeenCalledTimes(1);
    useAskAiStore.setState({
      quick: { share: 50, open: false, standardADay: 15, quickADay: 50, left: null },
    });
    noteAnswered(quick, { on: 'quick' });
    expect(refreshAskAiStatus).toHaveBeenCalledTimes(2);
    // The panel reads the status itself after each paid question.
    noteAnswered({ level: 'deep', credits: 2 }, { on: 'deep' });
    expect(refreshAskAiStatus).toHaveBeenCalledTimes(2);
  });
});

it('names how the chat of a change started, and the level that proposed it', () => {
  const step = (id: string) => ({ steps: [{ id }] }) as unknown as Exchange;
  const exchanges = [
    step('a'),
    { ...step('b'), asked: { level: 'quick', start: 'quick' }, level: { on: 'standard' } },
  ] as Exchange[];
  expect(effortOfCall(exchanges, 'b')).toEqual({ started: 'quick', level: 'standard' });
  expect(effortOfCall(exchanges, 'a')).toEqual({});
  expect(effortOfCall(exchanges, undefined)).toEqual({});
});

describe('the free question on Deep', () => {
  const open = (credits: Partial<CreditStatus>) => ({
    quick: true,
    standard: true,
    credits: { onSale: true, left: 0, open: true, ...credits },
  });

  it('goes before the credits, and only for an account', () => {
    expect(answering('deep', open({ trial: 'now' }))).toEqual({ on: 'deep', price: 0 });
    expect(answering('deep', open({ trial: 'now', left: 9 }))).toEqual({ on: 'deep', price: 0 });
    expect(answering('deep', open({ trial: 'now', open: false }))).toMatchObject({ on: 'deep' });
    expect(answering('deep', open({ trial: 'signIn' }))).toEqual({ on: 'standard', price: 0 });
    expect(answering('deep', open({ left: 9 }))).toEqual({ on: 'deep', price: 2 });
  });

  it('asks on Deep and agrees to no price, so a second one uses no credits by surprise', () => {
    useAskAiPrefs.getState().pickEffort('deep');
    showPriced({ on: 'deep', price: 0 });
    const asked = levelToAsk({ page }, false, { chatId: QUICK_CHAT, exchanges: [] });
    expect(asked).toMatchObject({ level: 'deep' });
    expect(asked).not.toHaveProperty('credits');
  });
});
