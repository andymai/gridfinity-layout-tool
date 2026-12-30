import { describe, expect, it } from 'vitest';
import { leftOf, restOf } from './rest';

const BACK = '2026-12-09T00:00:00.000Z';

describe('restOf', () => {
  it('reads no rest from an answer that reports none', () => {
    for (const body of [
      null,
      undefined,
      'RESTING',
      {},
      { enabled: true, resting: false },
      { code: 'RATE_LIMITED' },
    ]) {
      expect(restOf(body)).toBeNull();
    }
  });

  it('reads the rest of all readers from a refusal, a stream notice and the status', () => {
    const all = { own: false, limit: null, backAt: Date.parse(BACK) };
    expect(restOf({ code: 'RESTING', backAt: BACK })).toEqual(all);
    expect(restOf({ code: 'resting', backAt: BACK })).toEqual(all);
    expect(restOf({ enabled: true, resting: true, backAt: BACK })).toEqual(all);
  });

  it("reads one reader's limit, with its count", () => {
    const own = { own: true, limit: 15, backAt: Date.parse(BACK) };
    expect(restOf({ code: 'DAILY_LIMIT', limit: 15, backAt: BACK })).toEqual(own);
    expect(
      restOf({ enabled: true, resting: false, limited: true, limit: 15, backAt: BACK })
    ).toEqual(own);
    expect(restOf({ code: 'DAILY_LIMIT', limit: '15' })).toEqual({
      own: true,
      limit: null,
      backAt: null,
    });
  });

  it('keeps no time that it cannot read', () => {
    for (const backAt of [undefined, 7, 'tomorrow', '']) {
      expect(restOf({ code: 'RESTING', backAt })?.backAt).toBeNull();
    }
  });
});

describe('leftOf', () => {
  it('reads what is left on both levels, and until when', () => {
    expect(leftOf({ standard: 2, quick: 0, until: BACK })).toEqual({
      standard: 2,
      quick: 0,
      until: Date.parse(BACK),
    });
    expect(leftOf({ standard: 0, quick: 1, until: BACK, network: true })).toEqual({
      standard: 0,
      quick: 1,
      until: Date.parse(BACK),
      network: true,
    });
  });

  it('reads nothing from a server that names no count, or from another shape', () => {
    for (const value of [
      null,
      undefined,
      {},
      { standard: 2, until: BACK },
      { standard: '2', quick: 1, until: BACK },
      { standard: 2, quick: 1 },
      { standard: 2, quick: 1, until: 'soon' },
    ]) {
      expect(leftOf(value)).toBeNull();
    }
  });
});
