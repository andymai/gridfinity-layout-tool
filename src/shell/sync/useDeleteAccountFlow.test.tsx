import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as SessionApi from '@/core/sync/session/sessionApi';

vi.mock('@/core/sync/deleteAccount', () => ({ runDeleteAccount: vi.fn() }));
vi.mock('@/core/sync/session/sessionApi', async (importOriginal) => ({
  ...(await importOriginal<typeof SessionApi>()),
  getMe: vi.fn(),
}));

import { runDeleteAccount } from '@/core/sync/deleteAccount';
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

    expect(await result.current.deleteAccount()).toEqual({
      status: 'error',
      message: 'failed (500)',
    });
    await waitFor(() => expect(useSessionStore.getState().status).toBe('anonymous'));
  });

  it('keeps the person signed in when the request never reached the server', async () => {
    vi.mocked(runDeleteAccount).mockResolvedValue({ status: 'error', message: 'offline' });
    vi.mocked(getMe).mockResolvedValue(USER);
    const { result } = renderHook(() => useDeleteAccountFlow());

    await result.current.deleteAccount();
    await waitFor(() => expect(getMe).toHaveBeenCalledTimes(1));
    expect(useSessionStore.getState().status).toBe('authenticated');
  });

  it.each(['deleted', 'cancelled'] as const)('does not ask again after "%s"', async (status) => {
    vi.mocked(runDeleteAccount).mockResolvedValue({ status });
    const { result } = renderHook(() => useDeleteAccountFlow());

    expect(await result.current.deleteAccount()).toEqual({ status });
    expect(getMe).not.toHaveBeenCalled();
  });
});
