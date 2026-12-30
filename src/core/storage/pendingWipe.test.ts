// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isOnlyDatabaseLeftToWipe,
  isWipePending,
  leaveDatabaseToWipe,
  noteWipe,
  settleWipes,
  withdrawWipe,
} from './pendingWipe';

beforeEach(() => localStorage.clear());

afterEach(() => vi.restoreAllMocks());

/** Another tab runs `act` right after this tab's next use of the storage. */
function afterNextUse(act: () => void): void {
  let done = false;
  const then = <T>(result: T): T => {
    if (!done) {
      done = true;
      act();
    }
    return result;
  };
  const { getItem, setItem, removeItem } = Storage.prototype;
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key) {
    return then(getItem.call(this, key));
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    then(setItem.call(this, key, value));
  });
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (this: Storage, key) {
    then(removeItem.call(this, key));
  });
}

describe('a wipe that several tabs ask for', () => {
  it('stays noted when one of them asks while another takes its request back', () => {
    const mine = noteWipe();
    afterNextUse(() => void noteWipe());
    withdrawWipe(mine);
    expect(isWipePending()).toBe(true);
  });

  it('stays noted until each of them has taken its request back', () => {
    const theirs: string[] = [];
    afterNextUse(() => void theirs.push(noteWipe()));
    const mine = noteWipe();
    withdrawWipe(mine);
    expect(isWipePending()).toBe(true);
    for (const request of theirs) withdrawWipe(request);
    expect(isWipePending()).toBe(false);
  });

  it('is settled for all of them at once', () => {
    noteWipe();
    noteWipe();
    localStorage.setItem('gridfinity-settings-v1', '{}');
    settleWipes();
    expect(isWipePending()).toBe(false);
    expect(localStorage).toHaveLength(1);
  });
});

describe('a wipe that is done except for the database', () => {
  beforeEach(() => vi.stubGlobal('indexedDB', undefined));

  afterEach(() => vi.unstubAllGlobals());

  it('waits for a page with a database, until the person asks for another wipe', () => {
    noteWipe();
    noteWipe();
    expect(isWipePending()).toBe(true);
    leaveDatabaseToWipe();
    expect([isWipePending(), isOnlyDatabaseLeftToWipe()]).toEqual([false, true]);

    const later = noteWipe();
    expect([isWipePending(), isOnlyDatabaseLeftToWipe()]).toEqual([true, false]);
    withdrawWipe(later);
    expect(isWipePending()).toBe(false);

    vi.unstubAllGlobals();
    expect(isWipePending()).toBe(true);
    settleWipes();
    expect([isWipePending(), isOnlyDatabaseLeftToWipe()]).toEqual([false, false]);
  });

  it('stays noted when the tab that asked for it takes its request back afterwards', () => {
    const asked = noteWipe();
    leaveDatabaseToWipe();
    withdrawWipe(asked);
    vi.unstubAllGlobals();
    expect(isWipePending()).toBe(true);
  });

  it('is noted at its end when the storage was too full for the request', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('QuotaExceededError');
    });
    noteWipe();
    expect(localStorage).toHaveLength(0);
    leaveDatabaseToWipe();
    vi.unstubAllGlobals();
    expect(isWipePending()).toBe(true);
  });
});
