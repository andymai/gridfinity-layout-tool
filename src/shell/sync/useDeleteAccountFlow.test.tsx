import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type * as Engine from '@/core/sync/engine';
import type * as Outbox from '@/core/sync/outbox';
import type * as SessionApi from '@/core/sync/session/sessionApi';
import { Button } from '@/design-system';

vi.mock('@/core/sync/deleteAccount', () => ({ runDeleteAccount: vi.fn() }));
vi.mock('@/core/sync/engine', async (importOriginal) => ({
  ...(await importOriginal<typeof Engine>()),
  start: vi.fn(),
}));
vi.mock('@/core/sync/outbox', async (importOriginal) => ({
  ...(await importOriginal<typeof Outbox>()),
  putBack: vi.fn(),
}));
vi.mock('@/core/sync/session/sessionApi', async (importOriginal) => ({
  ...(await importOriginal<typeof SessionApi>()),
  getMe: vi.fn(),
}));

import { runDeleteAccount, type DeleteAccountResult } from '@/core/sync/deleteAccount';
import { start } from '@/core/sync/engine';
import { putBack, type OutboxEntry } from '@/core/sync/outbox';
import { getMe, type SessionUser } from '@/core/sync/session/sessionApi';
import { useSessionStore } from '@/core/sync/session/useSession';
import { syncAdapters } from '@/shared/sync/syncAdapters';
import { forgetUnfinishedDeletion, useUnfinishedDeletion } from './unfinishedDeletion';
import { useDeleteAccountFlow } from './useDeleteAccountFlow';

const USER: SessionUser = { userId: 'u1', provider: 'google', email: 'a@x' };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(putBack).mockResolvedValue(undefined);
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

  describe('sync, which stops for a deletion', () => {
    const WAITING: OutboxEntry[] = [
      {
        key: 'layouts:a',
        kind: 'layouts',
        id: 'a',
        op: 'delete',
        modifiedAt: 1,
        enqueuedAt: 2,
        attempts: 0,
        nextAttemptAt: 3,
      },
    ];

    async function failWith(answer: () => Promise<SessionUser | null>): Promise<void> {
      vi.mocked(runDeleteAccount).mockResolvedValue({
        status: 'error',
        message: 'failed (429)',
        waiting: WAITING,
      });
      vi.mocked(getMe).mockImplementation(answer);
      const { result } = renderHook(() => useDeleteAccountFlow());
      await act(() => result.current.deleteAccount());
    }

    it('goes on with what waited when the account is still there', async () => {
      const order: string[] = [];
      vi.mocked(putBack).mockImplementationOnce(async () => {
        await new Promise((resolve) => setTimeout(resolve));
        order.push('queued again');
      });
      vi.mocked(start).mockImplementationOnce(() => void order.push('started'));
      await failWith(async () => {
        order.push('session checked');
        return { ...USER };
      });
      expect(order).toEqual(['session checked', 'queued again', 'started']);
      expect(putBack).toHaveBeenCalledExactlyOnceWith(WAITING);
      expect(start).toHaveBeenCalledExactlyOnceWith(syncAdapters);
    });

    it('goes on without an answer about the session, and with a queue that refuses', async () => {
      vi.mocked(putBack).mockRejectedValueOnce(new Error('QuotaExceededError'));
      await failWith(() => Promise.reject(new TypeError('Failed to fetch')));
      expect(start).toHaveBeenCalledOnce();
    });

    it.each([
      ['the session has ended', null],
      ['somebody else is signed in', { ...USER, userId: 'u2' }],
    ])('stays off when %s', async (_, user) => {
      await failWith(async () => user);
      expect(putBack).not.toHaveBeenCalled();
      expect(start).not.toHaveBeenCalled();
    });

    it('stays off when the person had signed out before the deletion failed', async () => {
      useSessionStore.setState({ status: 'anonymous', user: null });
      await failWith(async () => null);
      expect(start).not.toHaveBeenCalled();
    });

    describe('after the server refused because another session has the cookie', () => {
      beforeEach(() => {
        vi.mocked(runDeleteAccount).mockResolvedValue({
          status: 'error',
          message: 'failed (409)',
          isOtherSession: true,
          waiting: WAITING,
        });
      });

      it('goes on when the server names the same person, who signed in again', async () => {
        vi.mocked(getMe).mockResolvedValue({ ...USER, signedInAt: 99 });
        const { result } = renderHook(() => useDeleteAccountFlow());
        await act(() => result.current.deleteAccount());
        await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
        expect(putBack).toHaveBeenCalledExactlyOnceWith(WAITING);
      });

      it('queues nothing when nobody can say whose session it is', async () => {
        vi.mocked(getMe).mockRejectedValue(new TypeError('Failed to fetch'));
        const { result } = renderHook(() => useDeleteAccountFlow());
        await act(() => result.current.deleteAccount());
        await act(() => new Promise((resolve) => setTimeout(resolve)));
        expect(putBack).not.toHaveBeenCalled();
        expect(start).not.toHaveBeenCalled();
      });

      it('waits for an answer that takes longer than the dialog', async () => {
        vi.useFakeTimers();
        onTestFinished(() => void vi.useRealTimers());
        const late = Promise.withResolvers<SessionUser | null>();
        vi.mocked(getMe).mockReturnValue(late.promise);
        const { result } = renderHook(() => useDeleteAccountFlow());
        const done = act(() => result.current.deleteAccount());
        await vi.advanceTimersByTimeAsync(10_000);
        await done;
        expect(start).not.toHaveBeenCalled();

        late.resolve({ ...USER });
        await act(() => vi.advanceTimersByTimeAsync(0));
        expect(putBack).toHaveBeenCalledExactlyOnceWith(WAITING);
        expect(start).toHaveBeenCalledOnce();
      });
    });

    const OTHER: SessionUser = { ...USER, userId: 'u2' };
    const signInAsOther = (): void =>
      useSessionStore.setState({ status: 'authenticated', user: OTHER });

    it('queues nothing for somebody who signed in while the deletion ran', async () => {
      vi.mocked(runDeleteAccount).mockImplementation(async () => {
        signInAsOther();
        return { status: 'error', message: 'failed (409)', waiting: WAITING };
      });
      vi.mocked(getMe).mockResolvedValue(OTHER);
      const { result } = renderHook(() => useDeleteAccountFlow());
      await act(() => result.current.deleteAccount());
      expect(putBack).not.toHaveBeenCalled();
      expect(start).not.toHaveBeenCalled();
    });

    it('does not start for somebody who signs in while the queue is filled again', async () => {
      vi.mocked(putBack).mockImplementationOnce(async () => signInAsOther());
      await failWith(async () => ({ ...USER }));
      expect(putBack).toHaveBeenCalledOnce();
      expect(start).not.toHaveBeenCalled();
    });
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
