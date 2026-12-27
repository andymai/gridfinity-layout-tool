import { describe, expect, it } from 'vitest';
import { syncDeclineKey } from './syncDeclineKey';

describe('syncDeclineKey', () => {
  it('is stable for the same dimensions', () => {
    expect(syncDeclineKey({ width: 1.5, depth: 11.5, height: 7 })).toBe(
      syncDeclineKey({ width: 1.5, depth: 11.5, height: 7 })
    );
  });

  it('changes when any dimension changes, so a re-edit asks again', () => {
    expect(syncDeclineKey({ width: 1.5, depth: 11.5, height: 7 })).not.toBe(
      syncDeclineKey({ width: 1.5, depth: 11.5, height: 8 })
    );
  });

  it('distinguishes a footprint from its transpose', () => {
    expect(syncDeclineKey({ width: 2, depth: 5, height: 6 })).not.toBe(
      syncDeclineKey({ width: 5, depth: 2, height: 6 })
    );
  });
});
