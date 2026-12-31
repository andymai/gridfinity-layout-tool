import { describe, expect, it, vi } from 'vitest';
import { levelOf, noteLevel } from './level';
import type { Exchange } from './sessionTypes';

const lowered = { from: 'deep', until: '2027-01-01T08:00:00.000Z' } as const;

describe('the level of an answer', () => {
  it('reads that a Deep question went lower, with the time or without one', () => {
    expect(levelOf({ on: 'standard', lowered })).toEqual({ on: 'standard', lowered });
    expect(levelOf({ on: 'quick', lowered: { from: 'deep' } })).toEqual({
      on: 'quick',
      lowered: { from: 'deep' },
    });
    expect(levelOf({ on: 'standard', stepUp: 'refused', lowered })).toEqual({
      on: 'standard',
      stepUp: 'refused',
      lowered,
    });
  });

  it.each([
    ['another level', { from: 'standard' }],
    ['no level', {}],
    ['no object', 'deep'],
    ['nothing', null],
  ])('reads a level that went lower from %s as one that did not', (_name, value) => {
    expect(levelOf({ on: 'standard', lowered: value })).toEqual({ on: 'standard' });
  });

  it('drops a time that is none, and keeps the fact', () => {
    for (const until of ['soon', 7, null]) {
      expect(levelOf({ on: 'standard', lowered: { from: 'deep', until } })).toEqual({
        on: 'standard',
        lowered: { from: 'deep' },
      });
    }
  });

  it('keeps the fact on the exchange from the event that names it', () => {
    const target = { asked: { level: 'deep' } } as Exchange;
    const host = { leveled: vi.fn() };
    noteLevel(target, 'start', { level: { on: 'standard', lowered } }, host);
    expect(target.level).toEqual({ on: 'standard', lowered });
    expect(host.leveled).toHaveBeenCalledWith(target.asked, { on: 'standard', lowered });
    noteLevel(target, 'done', { level: { on: 'quick', lowered } }, host);
    expect(target.level).toEqual({ on: 'quick', lowered });
  });
});
