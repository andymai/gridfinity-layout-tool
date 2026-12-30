import { describe, expect, it } from 'vitest';
import { isFailedChange } from '@/agent/client/failedChange';
import { PREPARE_FAILED } from '@/agent/contract/prepareFailure';

describe('isFailedChange', () => {
  it.each([
    [{ status: 'unavailable' }, true],
    [{ status: 'failed' }, true],
    [{ status: 'shared', data: { outcome: 'refused', reason: PREPARE_FAILED } }, true],
    [{ status: 'shared', data: { outcome: 'refused', reason: 'No room' } }, false],
    [{ status: 'shared', data: null }, false],
    [{ status: 'declined' }, false],
    [{}, false],
  ])('reads %o as %s', (result, failed) => {
    expect(isFailedChange(result)).toBe(failed);
  });
});
