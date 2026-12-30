import { describe, expect, it } from 'vitest';
import { PREPARE_FAILED, PREPARE_FAILED_GENERAL, isPrepareFailure } from './prepareFailure';

describe('isPrepareFailure', () => {
  it('knows either text, and no other reason', () => {
    expect(isPrepareFailure(PREPARE_FAILED)).toBe(true);
    expect(isPrepareFailure(PREPARE_FAILED_GENERAL)).toBe(true);
    expect(isPrepareFailure('Two bins overlap.')).toBe(false);
    expect(isPrepareFailure(undefined)).toBe(false);
  });
});
