import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as limitEvents from './limitEvents';

const track = vi.hoisted(() => ({ trackAskAiLimit: vi.fn(), trackAskAiAfterLimit: vi.fn() }));
vi.mock('@/shared/analytics/posthog/events', () => track);

let events: typeof limitEvents;

describe('the events of the free questions', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-12-08T19:30:00Z'));
    vi.clearAllMocks();
    vi.resetModules();
    events = await import('./limitEvents');
  });
  afterEach(() => vi.useRealTimers());

  it('tells each limit once a day', () => {
    const few = { stage: 'countdown', level: 'standard' } as const;
    events.noteLimit(few);
    events.noteLimit(few);
    events.noteLimit({ stage: 'countdown', level: 'quick' });
    expect(track.trackAskAiLimit).toHaveBeenCalledTimes(2);
    vi.setSystemTime(Date.parse('2026-12-09T00:00:01Z'));
    events.noteLimit(few);
    expect(track.trackAskAiLimit).toHaveBeenCalledTimes(3);
  });

  it('tells only the first thing that the reader did after Standard was used up', () => {
    events.noteAfterLimit('quick');
    events.noteLimit({ stage: 'usedUp', level: 'standard', reason: 'own' });
    events.noteAfterLimit('getCredits');
    events.noteAfterLimit('credit');
    expect(track.trackAskAiAfterLimit.mock.calls).toEqual([['getCredits']]);
  });
});
