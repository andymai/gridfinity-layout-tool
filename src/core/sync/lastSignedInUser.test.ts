import { beforeEach, describe, expect, it } from 'vitest';
import { _resetAppDataCleared, beginDataClear, endDataClear } from '@/core/storage/dataCleared';
import { persistLastSignedInUserId, readLastSignedInUserId } from './lastSignedInUser';

describe('persistLastSignedInUserId', () => {
  beforeEach(() => {
    localStorage.clear();
    _resetAppDataCleared();
  });

  it('keeps the account', () => {
    persistLastSignedInUserId('u1');
    expect(readLastSignedInUserId()).toBe('u1');
  });

  it('does not put the account back on a page whose data was cleared', () => {
    beginDataClear(false);
    persistLastSignedInUserId('u1');
    endDataClear(true);
    persistLastSignedInUserId('u1');
    expect(readLastSignedInUserId()).toBeNull();
    _resetAppDataCleared();
  });
});
