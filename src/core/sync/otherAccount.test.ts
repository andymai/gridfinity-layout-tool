// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accountHeader, askWhoIsSignedIn, isForOtherAccount } from '@/core/sync/otherAccount';
import { useSessionStore } from '@/core/sync/session/useSession';
import { useSyncStatusStore } from '@/core/sync/status';
import { resetAllStores } from '@/test/testUtils';

describe('a request that names the account of the page', () => {
  it('has no header while no account is known', () => {
    expect(accountHeader(null)).toEqual({});
    expect(accountHeader('ann')).toEqual({ 'X-Sync-Account': 'ann' });
  });

  it.each([
    [true, Response.json({ code: 'ACCOUNT_MISMATCH' }, { status: 409 })],
    [false, Response.json({ code: 'VALIDATION_ERROR' }, { status: 409 })],
    [false, Response.json(null, { status: 409 })],
    [false, new Response('<html>', { status: 409 })],
    [false, Response.json({ code: 'ACCOUNT_MISMATCH' })],
  ])('tells the refusal from other answers: %s', async (isRefusal, res) => {
    expect(await isForOtherAccount(res)).toBe(isRefusal);
    expect(res.bodyUsed).toBe(false);
  });
});

describe('askWhoIsSignedIn', () => {
  const originalRefresh = useSessionStore.getState().refresh;

  beforeEach(() => {
    resetAllStores();
    useSyncStatusStore.getState().reset();
  });

  afterEach(() => {
    useSessionStore.setState({ refresh: originalRefresh });
    useSyncStatusStore.getState().reset();
  });

  it('asks once at a time, and again after an answer or an error', async () => {
    let fail = (): void => undefined;
    const refresh = vi.fn(
      () => new Promise<void>((_, reject) => (fail = () => reject(new Error('offline'))))
    );
    useSessionStore.setState({ refresh });

    askWhoIsSignedIn();
    askWhoIsSignedIn();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(useSyncStatusStore.getState().state).toBe('offline');

    fail();
    await vi.waitFor(() => {
      askWhoIsSignedIn();
      expect(refresh).toHaveBeenCalledTimes(2);
    });
    fail();
  });
});
