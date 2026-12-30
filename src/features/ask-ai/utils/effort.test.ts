import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnswerLevel, Exchange } from '@/agent/client/sessionTypes';
import { useAskAiPrefs } from '../store/askAiPrefs';
import { refreshAskAiStatus, useAskAiStore } from '../store/askAiStore';
import type * as store from '../store/askAiStore';
import { effortOfCall, levelToAsk, nextEffort, noteAnswered, startEffort } from './effort';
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
  useAskAiPrefs.setState({ picked: null, effort: null });
  useAskAiStore.setState({
    quick: { share: 50, open: true, standardADay: 15 },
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
  });

  it.each([
    ['a photo', { page, photo }],
    ['the cutout editor', { page: 'app/designer/cutouts/size' }],
  ])('is Standard for %s, but Quick for a maker who picked it', (_name, asked) => {
    expect(nextEffort(chat(), asked)).toEqual({ on: 'standard', start: 'quick' });
    expect(nextEffort(chat({ picked: 'quick' }), asked)).toEqual({ on: 'quick', start: 'picked' });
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
    useAskAiStore.setState({ quick: { share: 50, open: false, standardADay: 15 } });
    noteAnswered(quick, { on: 'quick' });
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
