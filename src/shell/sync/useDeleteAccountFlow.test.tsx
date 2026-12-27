import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type * as SessionApi from '@/core/sync/session/sessionApi';
import { Button } from '@/design-system';

vi.mock('@/core/sync/deleteAccount', () => ({ runDeleteAccount: vi.fn() }));
vi.mock('@/core/sync/session/sessionApi', async (importOriginal) => ({
  ...(await importOriginal<typeof SessionApi>()),
  getMe: vi.fn(),
}));

import { runDeleteAccount, type DeleteAccountResult } from '@/core/sync/deleteAccount';
import { getMe, type SessionUser } from '@/core/sync/session/sessionApi';
import { useSessionStore } from '@/core/sync/session/useSession';
import {
  forgetUnfinishedDeletion,
  resetUnfinishedDeletion,
  useUnfinishedDeletion,
} from './unfinishedDeletion';
import { useDeleteAccountFlow } from './useDeleteAccountFlow';

const USER: SessionUser = { userId: 'u1', provider: 'google', email: 'a@x' };

beforeEach(() => {
  vi.clearAllMocks();
  useSessionStore.setState({ status: 'authenticated', user: USER });
  forgetUnfinishedDeletion();
});

describe('useDeleteAccountFlow', () => {
  it('shows the person signed out when a failed deletion has ended the session', async () => {
    vi.mocked(runDeleteAccount).mockResolvedValue({ status: 'error', message: 'failed (500)' });
    vi.mocked(getMe).mockResolvedValue(null);
    const { result } = renderHook(() => useDeleteAccountFlow());

    expect(await act(() => result.current.deleteAccount())).toEqual({
      status: 'error',
      message: 'failed (500)',
    });
    expect(useSessionStore.getState().status).toBe('anonymous');
    expect(useUnfinishedDeletion.getState().isUnfinished).toBe(true);
  });

  it('keeps the person signed in when the request never reached the server', async () => {
    vi.mocked(runDeleteAccount).mockResolvedValue({ status: 'error', message: 'offline' });
    vi.mocked(getMe).mockResolvedValue(USER);
    const { result } = renderHook(() => useDeleteAccountFlow());

    vi.mocked(getMe).mockImplementation(async () => ({ ...USER }));
    await act(() => result.current.deleteAccount());
    expect(getMe).toHaveBeenCalledTimes(1);
    expect(useSessionStore.getState().status).toBe('authenticated');
    expect(useUnfinishedDeletion.getState().isUnfinished).toBe(false);
  });

  it.each([
    ['the person who asked for it', USER, 1],
    ['nobody else', { ...USER, userId: 'u2' }, 0],
  ])('restarts sync after a refusal for %s', async (_, named, restarts) => {
    resetUnfinishedDeletion();
    vi.mocked(runDeleteAccount).mockImplementation(async () => {
      useSessionStore.setState({ user: named });
      return { status: 'error', message: 'failed (409)' };
    });
    vi.mocked(getMe).mockImplementation(async () => ({ ...named }));
    const { result } = renderHook(() => useDeleteAccountFlow());

    await act(() => result.current.deleteAccount());
    expect(useUnfinishedDeletion.getState().timesKept).toBe(restarts);
  });

  it('keeps the doubt about a request without an answer while the server can be at work', async () => {
    vi.mocked(runDeleteAccount).mockResolvedValue({
      status: 'error',
      message: 'Failed to fetch',
      mayRunUntil: Date.now() + 60_000,
    });
    vi.mocked(getMe).mockImplementation(async () => ({ ...USER }));
    const { result } = renderHook(() => useDeleteAccountFlow());

    await act(() => result.current.deleteAccount());
    expect(useSessionStore.getState().status).toBe('authenticated');
    expect(useUnfinishedDeletion.getState().isUnfinished).toBe(true);
  });

  it('forgets an unfinished deletion once a repeat has finished it', async () => {
    vi.mocked(getMe).mockRejectedValue(new TypeError('Failed to fetch'));
    vi.mocked(runDeleteAccount).mockResolvedValueOnce({ status: 'error', message: 'offline' });
    vi.mocked(runDeleteAccount).mockResolvedValueOnce({ status: 'cancelled' });
    vi.mocked(runDeleteAccount).mockResolvedValueOnce({ status: 'deleted' });
    const { result } = renderHook(() => useDeleteAccountFlow());
    const isUnfinishedAfterNext = async (): Promise<boolean> => {
      await act(() => result.current.deleteAccount());
      return useUnfinishedDeletion.getState().isUnfinished;
    };

    expect(await isUnfinishedAfterNext()).toBe(true);
    expect(await isUnfinishedAfterNext()).toBe(true);
    expect(await isUnfinishedAfterNext()).toBe(false);
  });

  it.each(['deleted', 'cancelled'] as const)('does not ask again after "%s"', async (status) => {
    vi.mocked(runDeleteAccount).mockResolvedValue({ status });
    const { result } = renderHook(() => useDeleteAccountFlow());

    expect(await act(() => result.current.deleteAccount())).toEqual({ status });
    expect(getMe).not.toHaveBeenCalled();
  });

  describe('the dialog', () => {
    let results: Promise<DeleteAccountResult>[];

    function Harness(): React.ReactNode {
      const { deleteAccount, dialog } = useDeleteAccountFlow();
      return (
        <>
          <Button onClick={() => results.push(deleteAccount())}>Start</Button>
          {dialog}
        </>
      );
    }

    async function confirmDeletion(): Promise<void> {
      render(<Harness />);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Start' }));
      });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
      });
    }

    const reloadIsHeld = (): boolean =>
      !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

    beforeEach(() => {
      results = [];
    });

    it('stays, and holds a reload, until the deletion and the session have an answer', async () => {
      const deletion = Promise.withResolvers<DeleteAccountResult>();
      const session = Promise.withResolvers<SessionUser | null>();
      vi.mocked(runDeleteAccount).mockImplementation(async ({ promptConfirm }) => {
        await promptConfirm({ localCount: 0 });
        return deletion.promise;
      });
      vi.mocked(getMe).mockReturnValue(session.promise);

      await confirmDeletion();
      expect(screen.getByText(/^Deleting your account/)).toBeTruthy();
      expect(reloadIsHeld()).toBe(true);

      await act(async () => deletion.resolve({ status: 'error', message: 'failed (500)' }));
      expect(screen.getByText(/^Deleting your account/)).toBeTruthy();

      await act(async () => session.resolve(null));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(reloadIsHeld()).toBe(false);
      expect(await results[0]).toMatchObject({ status: 'error' });
    });

    it('closes with an error when the deletion throws before it reaches the server', async () => {
      vi.mocked(runDeleteAccount).mockImplementation(async ({ promptConfirm }) => {
        await promptConfirm({ localCount: 0 });
        throw new Error('no IndexedDB');
      });
      vi.mocked(getMe).mockResolvedValue(USER);

      await confirmDeletion();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(await results[0]).toEqual({
        status: 'error',
        message: 'no IndexedDB',
      });
    });

    it('holds a reload also when the page that started the deletion is gone', async () => {
      const deletion = Promise.withResolvers<DeleteAccountResult>();
      vi.mocked(runDeleteAccount).mockImplementation(async ({ promptConfirm }) => {
        await promptConfirm({ localCount: 0 });
        return deletion.promise;
      });

      await confirmDeletion();
      cleanup();
      expect(reloadIsHeld()).toBe(true);

      await act(async () => deletion.resolve({ status: 'deleted' }));
      expect(reloadIsHeld()).toBe(false);
    });

    it('closes when the session check gets no answer, and still takes a late one', async () => {
      vi.useFakeTimers();
      onTestFinished(() => void vi.useRealTimers());
      const session = Promise.withResolvers<SessionUser | null>();
      vi.mocked(getMe).mockReturnValue(session.promise);
      vi.mocked(runDeleteAccount).mockImplementation(async ({ promptConfirm }) => {
        await promptConfirm({ localCount: 0 });
        return { status: 'error', message: 'failed (500)' };
      });

      await confirmDeletion();
      expect(screen.getByText(/^Deleting your account/)).toBeTruthy();

      await act(() => vi.advanceTimersByTimeAsync(10_000));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(reloadIsHeld()).toBe(false);
      expect(useSessionStore.getState().status).toBe('authenticated');

      await act(async () => session.resolve(null));
      expect(useSessionStore.getState().status).toBe('anonymous');
      expect(useUnfinishedDeletion.getState().isUnfinished).toBe(true);
    });

    it('closes without a deletion on Cancel', async () => {
      vi.mocked(runDeleteAccount).mockImplementation(async ({ promptConfirm }) => ({
        status: (await promptConfirm({ localCount: 0 })) === 'cancel' ? 'cancelled' : 'deleted',
      }));
      render(<Harness />);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Start' }));
      });
      expect(reloadIsHeld()).toBe(false);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(await results[0]).toEqual({ status: 'cancelled' });
    });
  });
});
