// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isWipePending, noteWipe, settleWipes, withdrawWipe } from './pendingWipe';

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
