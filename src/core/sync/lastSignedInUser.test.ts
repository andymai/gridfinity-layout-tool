import { beforeEach, describe, expect, it, vi } from 'vitest';
import { _resetAppDataCleared, beginDataClear, endDataClear } from '@/core/storage/dataCleared';
import {
  accountOfLocalData,
  accountOfPage,
  clearLastSignedInUserId,
  forgetDeletedUser,
  isForgottenUser,
  persistLastSignedInUserId,
  readLastSignedInUserId,
} from './lastSignedInUser';

describe('persistLastSignedInUserId', () => {
  beforeEach(() => {
    localStorage.clear();
    _resetAppDataCleared();
  });

  it('keeps the account', () => {
    persistLastSignedInUserId('u1');
    expect(readLastSignedInUserId()).toBe('u1');
  });

  function persistInFullStorage(userId: string): void {
    const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    persistLastSignedInUserId(userId);
    setItem.mockRestore();
  }

  it('names the account also while storage keeps the one before it', () => {
    persistLastSignedInUserId('u1');
    persistInFullStorage('u2');
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBe('u1');
    expect(readLastSignedInUserId()).toBe('u2');

    persistLastSignedInUserId('u3');
    expect(readLastSignedInUserId()).toBe('u3');
  });

  it('names nobody after a clear, also when storage did not take the account', () => {
    persistInFullStorage('u1');
    clearLastSignedInUserId();
    expect(readLastSignedInUserId()).toBeNull();
    expect(accountOfPage()).toBeNull();
  });

  it('forgets a deleted account and keeps the note of a later one', () => {
    persistLastSignedInUserId('u1');
    localStorage.setItem('gflt-last-signed-in-user', 'u2');
    expect(isForgottenUser('u1')).toBe(false);
    forgetDeletedUser('u1');
    expect(accountOfPage()).toBe('u2');
    expect([isForgottenUser('u1'), isForgottenUser('u2')]).toEqual([true, false]);

    persistLastSignedInUserId('u1');
    expect(isForgottenUser('u1')).toBe(false);
    forgetDeletedUser('u1');
    expect(readLastSignedInUserId()).toBeNull();
  });

  it('keeps the data linked to a deleted account until storage names the next one', () => {
    persistLastSignedInUserId('u1');
    forgetDeletedUser('u1');
    expect([accountOfLocalData(), accountOfPage()]).toEqual(['u1', null]);
    expect(isForgottenUser('u1')).toBe(true);

    persistInFullStorage('u2');
    expect(accountOfLocalData()).toBe('u2');
    expect(localStorage.getItem('gflt-deleted-account')).toBe('u1');
    persistLastSignedInUserId('u2');
    expect(localStorage.getItem('gflt-deleted-account')).toBeNull();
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
