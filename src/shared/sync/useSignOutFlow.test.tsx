import { act, render, renderHook, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as DataCleared from '@/core/storage/dataCleared';

vi.mock('@/core/storage/dataCleared', async (importOriginal) => ({
  ...(await importOriginal<typeof DataCleared>()),
  restartApp: vi.fn(),
}));
vi.mock('@/core/sync/signOut', () => ({ runSignOut: vi.fn() }));

import { restartApp } from '@/core/storage/dataCleared';
import { runSignOut } from '@/core/sync/signOut';
import { useToastStore } from '@/core/store/toast';
import { resetAllStores } from '@/test/testUtils';
import { useSignOutFlow } from './useSignOutFlow';

beforeEach(() => {
  resetAllStores();
  vi.clearAllMocks();
});

describe('useSignOutFlow', () => {
  it('leaves the page that still shows the wiped layout, once the sign-out is done', async () => {
    let finish: () => void = () => undefined;
    vi.mocked(runSignOut).mockReturnValue(
      new Promise((resolve) => {
        finish = () => resolve({ status: 'wiped' });
      })
    );
    const { result } = renderHook(() => useSignOutFlow());
    const signingOut = result.current.signOut();
    expect(restartApp).not.toHaveBeenCalled();

    finish();
    await signingOut;
    expect(restartApp).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['was kept', 'kept'],
    ['was kept, and the session too', 'cancelled'],
    ['goes in another tab, which then starts this one again', 'interrupted'],
  ] as const)('keeps the page when the data %s', async (_title, status) => {
    vi.mocked(runSignOut).mockResolvedValue({ status });
    const { result } = renderHook(() => useSignOutFlow());
    await result.current.signOut();
    expect(restartApp).not.toHaveBeenCalled();
  });

  it('starts again to finish a wipe that failed halfway', async () => {
    vi.mocked(runSignOut).mockResolvedValue({ status: 'unfinished' });
    const { result } = renderHook(() => useSignOutFlow());
    await result.current.signOut();
    expect(restartApp).toHaveBeenCalledOnce();
  });

  it('says that the person is still signed in when the sign-out failed', async () => {
    vi.mocked(runSignOut).mockRejectedValue(new Error('no database'));
    const { result } = renderHook(() => useSignOutFlow());
    await result.current.signOut();
    expect(useToastStore.getState().toasts).toEqual([
      expect.objectContaining({
        type: 'error',
        message: expect.stringContaining('still signed in'),
      }),
    ]);
    expect(restartApp).not.toHaveBeenCalled();
  });

  it('passes the choice of the dialog on', async () => {
    const choices: unknown[] = [];
    vi.mocked(runSignOut).mockImplementation(async ({ promptKeepLocal }) => {
      choices.push(await promptKeepLocal({ localCount: 2 }));
      return { status: 'wiped' };
    });
    const { result } = renderHook(() => useSignOutFlow());
    let signingOut = Promise.resolve();
    act(() => {
      signingOut = result.current.signOut();
    });
    render(<>{result.current.dialog}</>);
    act(() => screen.getByRole('button', { name: 'Wipe & sign out' }).click());
    await act(() => signingOut);
    expect(choices).toEqual(['wipe']);
    expect(result.current.dialog).toBeNull();
  });
});
