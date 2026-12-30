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
    useSessionStore.setState({ refresh: originalRefresh, status: 'unknown', user: null });
    useSyncStatusStore.getState().reset();
  });

  function signIn(userId: string): void {
    useSessionStore.setState({
      status: 'authenticated',
      user: { userId, provider: 'google', email: `${userId}@example.com` },
    });
  }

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

  it('asks again after the account changes, and a late old answer does not end that question', async () => {
    const answers: (() => void)[] = [];
    const refresh = vi.fn(() => new Promise<void>((resolve) => answers.push(resolve)));
    useSessionStore.setState({ refresh });
    signIn('ann');

    askWhoIsSignedIn();
    askWhoIsSignedIn();
    expect(refresh).toHaveBeenCalledTimes(1);

    signIn('bob');
    askWhoIsSignedIn();
    askWhoIsSignedIn();
    expect(refresh).toHaveBeenCalledTimes(2);

    answers[0]();
    await new Promise((resolve) => setTimeout(resolve, 0));
    askWhoIsSignedIn();
    expect(refresh).toHaveBeenCalledTimes(2);

    answers[1]();
    await vi.waitFor(() => {
      askWhoIsSignedIn();
      expect(refresh).toHaveBeenCalledTimes(3);
    });
    answers[2]();
  });

  it('asks again when the page comes back to the account of a question with no answer', () => {
    const refresh = vi.fn(() => new Promise<void>(() => undefined));
    useSessionStore.setState({ refresh });
    signIn('ann');

    askWhoIsSignedIn();
    signIn('bob');
    signIn('ann');
    askWhoIsSignedIn();

    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
