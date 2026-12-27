import { act, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/core/store';
import type * as SessionApi from '@/core/sync/session/sessionApi';
import { AccountTab } from '@/shell/Modals/SettingsModal/tabs/AccountTab/AccountTab';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@/core/sync/session/sessionApi', async (importOriginal) => ({
  ...(await importOriginal<typeof SessionApi>()),
  getMe: vi.fn(),
}));

import { getMe, type SessionUser } from '@/core/sync/session/sessionApi';
import { useSessionStore } from '@/core/sync/session/useSession';
import {
  forgetUnfinishedDeletion,
  noteFailedDeletion,
  useUnfinishedDeletion,
} from './unfinishedDeletion';
import { useUnfinishedDeletionToast } from './useUnfinishedDeletionToast';

const USER: SessionUser = { userId: 'u1', provider: 'google', email: 'a@x' };
const MAY_RUN_MS = 60_000;

const isUnfinished = (): boolean => useUnfinishedDeletion.getState().isUnfinished;
const namePerson = (): void => useSessionStore.getState().setAuthenticated({ ...USER });
const endSession = (): void => useSessionStore.getState().setAnonymous();

beforeEach(() => {
  vi.useFakeTimers();
  resetAllStores();
  vi.mocked(getMe).mockReset();
  useSessionStore.setState({ status: 'authenticated', user: USER });
});

afterEach(() => {
  forgetUnfinishedDeletion();
  vi.useRealTimers();
});

describe('noteFailedDeletion', () => {
  it('takes no answer about the person for an end while the deletion can run', async () => {
    vi.mocked(getMe).mockResolvedValue(null);
    namePerson();
    noteFailedDeletion(USER, Date.now() + MAY_RUN_MS);
    namePerson();
    expect(isUnfinished()).toBe(true);

    await vi.advanceTimersByTimeAsync(MAY_RUN_MS);
    expect(useSessionStore.getState().status).toBe('anonymous');
    expect(isUnfinished()).toBe(true);
  });

  it('asks once after that, and ends the doubt when the person is still signed in', async () => {
    vi.mocked(getMe).mockImplementation(async () => ({ ...USER }));
    noteFailedDeletion(USER, Date.now() + MAY_RUN_MS);
    await vi.advanceTimersByTimeAsync(MAY_RUN_MS - 1);
    expect(getMe).not.toHaveBeenCalled();
    expect(isUnfinished()).toBe(true);

    await vi.advanceTimersByTimeAsync(1);
    expect(isUnfinished()).toBe(false);
    await vi.advanceTimersByTimeAsync(10 * MAY_RUN_MS);
    expect(getMe).toHaveBeenCalledTimes(1);
  });

  it('does not take the person named before that for a new answer', async () => {
    vi.mocked(getMe).mockRejectedValue(new TypeError('Failed to fetch'));
    noteFailedDeletion(USER, Date.now() + MAY_RUN_MS);
    namePerson();
    await vi.advanceTimersByTimeAsync(MAY_RUN_MS);
    useSessionStore.setState({ status: 'authenticated' });
    expect(isUnfinished()).toBe(true);
  });

  describe('the restart of sync', () => {
    const OTHER: SessionUser = { userId: 'u2', provider: 'github', email: 'b@x' };
    const timesKept = (): number => useUnfinishedDeletion.getState().timesKept;

    it('comes at once when the server has named the owner again already', () => {
      namePerson();
      noteFailedDeletion(USER);
      expect(timesKept()).toBe(1);
    });

    it('waits for the server to name the owner, and comes once', () => {
      noteFailedDeletion(USER);
      expect(timesKept()).toBe(0);
      namePerson();
      namePerson();
      expect(timesKept()).toBe(1);
    });

    it('waits until the deletion cannot run any more', async () => {
      vi.mocked(getMe).mockImplementation(async () => ({ ...USER }));
      noteFailedDeletion(USER, Date.now() + MAY_RUN_MS);
      namePerson();
      expect(timesKept()).toBe(0);
      await vi.advanceTimersByTimeAsync(MAY_RUN_MS);
      expect(timesKept()).toBe(1);
    });

    it('waits for a deletion without an answer also after a refused retry', async () => {
      vi.mocked(getMe).mockImplementation(async () => ({ ...USER }));
      noteFailedDeletion(USER, Date.now() + MAY_RUN_MS);
      namePerson();
      noteFailedDeletion(USER);
      expect(isUnfinished()).toBe(true);
      expect(timesKept()).toBe(0);
      await vi.advanceTimersByTimeAsync(MAY_RUN_MS);
      expect(timesKept()).toBe(1);
    });

    it.each([
      ['after the deadline', MAY_RUN_MS],
      ['after a refusal', 0],
    ])('comes with the connection when the check failed offline %s', async (_when, mayRunMs) => {
      vi.mocked(getMe).mockRejectedValue(new TypeError('Failed to fetch'));
      noteFailedDeletion(USER, mayRunMs && Date.now() + mayRunMs);
      await vi.advanceTimersByTimeAsync(3 * MAY_RUN_MS);
      expect(getMe).toHaveBeenCalled();
      expect(timesKept()).toBe(0);

      vi.mocked(getMe).mockImplementation(async () => ({ ...USER }));
      await vi.advanceTimersByTimeAsync(MAY_RUN_MS);
      expect(timesKept()).toBe(1);
    });

    it('asks nothing more once the session has ended', async () => {
      noteFailedDeletion(USER);
      endSession();
      await vi.advanceTimersByTimeAsync(3 * MAY_RUN_MS);
      expect(getMe).not.toHaveBeenCalled();
    });

    it('does not come for somebody else who signed in since', () => {
      useSessionStore.setState({ user: OTHER });
      noteFailedDeletion(OTHER, 0, USER);
      useSessionStore.getState().setAuthenticated({ ...OTHER });
      expect(isUnfinished()).toBe(false);
      expect(timesKept()).toBe(0);
    });
  });

  it.each([
    ['the deletion is forgotten', forgetUnfinishedDeletion],
    ['the stores are reset for the next test', resetAllStores],
  ])('asks nothing more once %s', async (_when, end) => {
    noteFailedDeletion(USER, Date.now() + MAY_RUN_MS);
    end();
    expect(isUnfinished()).toBe(false);
    await vi.advanceTimersByTimeAsync(MAY_RUN_MS);
    expect(getMe).not.toHaveBeenCalled();
  });
});

describe('useUnfinishedDeletionToast', () => {
  const messages = () => useToastStore.getState().toasts;
  const UNFINISHED = {
    type: 'error',
    duration: 0,
    message: expect.stringMatching(/isn't completely deleted.*Sign in again/),
  };

  it('tells it once the session ends, also long after the deletion', () => {
    renderHook(() => useUnfinishedDeletionToast());
    act(() => noteFailedDeletion(USER));
    expect(messages()).toEqual([]);

    act(endSession);
    expect(messages()).toMatchObject([UNFINISHED]);
  });

  it('says nothing after a normal sign-out', () => {
    renderHook(() => useUnfinishedDeletionToast());
    act(endSession);
    expect(messages()).toEqual([]);
  });

  it('leaves it to the Account tab while that is open', () => {
    const tab = render(<AccountTab />);
    renderHook(() => useUnfinishedDeletionToast());
    act(() => noteFailedDeletion(USER));
    act(endSession);
    expect(tab.getByRole('alert')).toHaveTextContent(/isn't completely deleted/);
    expect(messages()).toEqual([]);

    tab.unmount();
    expect(messages()).toMatchObject([UNFINISHED]);
  });

  it('takes it back when the Account tab opens, and when nothing is left to say', () => {
    renderHook(() => useUnfinishedDeletionToast());
    act(() => noteFailedDeletion(USER));
    act(endSession);
    expect(messages()).toHaveLength(1);

    const tab = render(<AccountTab />);
    expect(messages()).toEqual([]);
    tab.unmount();
    expect(messages()).toHaveLength(1);

    act(namePerson);
    expect(messages()).toEqual([]);
    act(endSession);
    expect(messages()).toEqual([]);
  });
});
