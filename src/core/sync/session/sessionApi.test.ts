import { describe, it, expect, beforeEach, afterEach, onTestFinished, vi } from 'vitest';
import { deleteAccount, getMe, signInUrl, signOut, UnansweredDeletionError } from './sessionApi';

describe('sessionApi', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('getMe', () => {
    it('returns the session user when authenticated', async () => {
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            authenticated: true,
            user: {
              userId: 'u1',
              provider: 'google',
              email: 'a@example.com',
              displayName: 'Alice',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
      const user = await getMe();
      expect(user?.userId).toBe('u1');
    });

    it('says when it asked for the Supporter time that the answer names', async () => {
      vi.useFakeTimers({ now: 1_000 });
      onTestFinished(() => void vi.useRealTimers());
      const answer = (supporter?: unknown): Response =>
        Response.json({
          authenticated: true,
          user: { userId: 'u1', provider: 'google', email: 'a@example.com', supporter },
        });
      const late = answer(null);
      const body = late.json.bind(late);
      late.json = () => {
        vi.setSystemTime(5_000);
        return body();
      };
      fetchMock.mockResolvedValueOnce(late);
      expect(await getMe()).toMatchObject({ supporter: null, supporterAskedAt: 1_000 });
      fetchMock.mockResolvedValueOnce(answer());
      expect(await getMe()).not.toHaveProperty('supporterAskedAt');
    });

    it('says when it asked for the sale too, when the answer names no Supporter time', async () => {
      vi.useFakeTimers({ now: 1_000 });
      onTestFinished(() => void vi.useRealTimers());
      fetchMock.mockResolvedValueOnce(
        Response.json({
          authenticated: true,
          user: { userId: 'u1', provider: 'google', email: 'a@example.com', supporterOnSale: true },
        })
      );
      expect(await getMe()).toMatchObject({ supporterOnSale: true, supporterAskedAt: 1_000 });
    });

    it('returns null on anonymous 200 response', async () => {
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ authenticated: false, user: null }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );
      expect(await getMe()).toBe(null);
    });

    it('throws on a server error', async () => {
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
      await expect(getMe()).rejects.toThrow('500');
    });
  });

  describe('signOut', () => {
    it('resolves on 204', async () => {
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
      await expect(signOut()).resolves.toBeUndefined();
    });

    it('names the one session that it ends, when it is given', async () => {
      fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
      await signOut({ userId: 'u1', provider: 'google', email: 'a@example.com', signedInAt: 100 });
      await signOut();
      const [named, any] = fetchMock.mock.calls.map(([, init]) => init as RequestInit);
      expect(new Headers(named.headers).get('Content-Type')).toBe('application/json');
      expect(named.body).toBe('{"userId":"u1","signedInAt":100}');
      expect(any.body).toBeUndefined();
    });

    it('treats 401 as already-signed-out (idempotent)', async () => {
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
      await expect(signOut()).resolves.toBeUndefined();
    });

    it('throws on other failures', async () => {
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
      await expect(signOut()).rejects.toThrow('500');
    });
  });

  describe('deleteAccount', () => {
    it('resolves on 204', async () => {
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
      await expect(deleteAccount()).resolves.toBeUndefined();
    });

    it('names the account, because the cookie can belong to another one by now', async () => {
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
      await deleteAccount({ userId: 'u1', provider: 'google', email: 'a@x', signedInAt: 5 });
      expect(fetchMock.mock.calls[0][1]).toMatchObject({
        method: 'DELETE',
        body: JSON.stringify({ userId: 'u1', signedInAt: 5 }),
      });
    });

    it('gives up when no answer comes, because the dialog cannot be closed meanwhile', async () => {
      const limit = new AbortController();
      const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);
      onTestFinished(() => void timeout.mockRestore());
      const { promise, reject } = Promise.withResolvers<Response>();
      limit.signal.addEventListener('abort', () => reject(new Error('timed out')));
      fetchMock.mockReturnValueOnce(promise);
      const answer = deleteAccount();
      expect(fetchMock.mock.calls[0][1]).toMatchObject({ signal: limit.signal });
      limit.abort();
      await expect(answer).rejects.toThrow('timed out');
    });

    it('tells a request without an answer from a refused one', async () => {
      const before = Date.now();
      fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      const lost: unknown = await deleteAccount().catch((error: unknown) => error);
      expect(lost).toBeInstanceOf(UnansweredDeletionError);
      // The function on the server has 60 seconds.
      expect((lost as UnansweredDeletionError).mayRunUntil).toBeGreaterThanOrEqual(before + 60_000);

      fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
      const refused: unknown = await deleteAccount().catch((error: unknown) => error);
      expect(refused).not.toBeInstanceOf(UnansweredDeletionError);
    });

    it('sends the request in a browser without AbortSignal.timeout', async () => {
      const native = Object.getOwnPropertyDescriptor(AbortSignal, 'timeout');
      if (!native) throw new Error('jsdom has no AbortSignal.timeout to take away');
      Reflect.deleteProperty(AbortSignal, 'timeout');
      onTestFinished(() => void Object.defineProperty(AbortSignal, 'timeout', native));
      vi.useFakeTimers();
      onTestFinished(() => void vi.useRealTimers());
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));

      await expect(deleteAccount()).resolves.toBeUndefined();
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    it.each([401, 429, 500])(
      'throws on %i, because the account can still be there',
      async (status) => {
        fetchMock.mockResolvedValueOnce(new Response(null, { status }));
        await expect(deleteAccount()).rejects.toThrow(String(status));
      }
    );
  });

  it('signInUrl returns the provider login path', () => {
    expect(signInUrl('google')).toBe('/api/auth/login/google');
    expect(signInUrl('github')).toBe('/api/auth/login/github');
  });
});
