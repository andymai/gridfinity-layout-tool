import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
import { useDeleteAccountFlow } from './useDeleteAccountFlow';

const USER: SessionUser = { userId: 'u1', provider: 'google', email: 'a@x' };

beforeEach(() => {
  vi.clearAllMocks();
  useSessionStore.setState({ status: 'authenticated', user: USER });
});

describe('useDeleteAccountFlow', () => {
  it('shows the person signed out when a failed deletion has ended the session', async () => {
    vi.mocked(runDeleteAccount).mockResolvedValue({ status: 'error', message: 'failed (500)' });
    vi.mocked(getMe).mockResolvedValue(null);
    const { result } = renderHook(() => useDeleteAccountFlow());

    expect(await act(() => result.current.deleteAccount())).toEqual({
      status: 'error',
      message: 'failed (500)',
      userBefore: USER,
    });
    expect(useSessionStore.getState().status).toBe('anonymous');
  });

  it('keeps the person signed in when the request never reached the server', async () => {
    vi.mocked(runDeleteAccount).mockResolvedValue({ status: 'error', message: 'offline' });
    vi.mocked(getMe).mockResolvedValue(USER);
    const { result } = renderHook(() => useDeleteAccountFlow());

    await act(() => result.current.deleteAccount());
    expect(getMe).toHaveBeenCalledTimes(1);
    expect(useSessionStore.getState().status).toBe('authenticated');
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
        userBefore: USER,
      });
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
