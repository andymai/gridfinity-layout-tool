import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FORCED_SIGN_OUT_EVENT } from '@/core/sync/apiFetch';
import { useSessionStore } from '@/core/sync/session/useSession';
import { resetAllStores } from '@/test/testUtils';
import { useCanJoinWall } from './useCanJoinWall';

const fetchMock = vi.fn<(url: string) => Promise<Response>>();
const settle = () => act(() => new Promise((done) => setTimeout(done, 0)));
const signIn = (userId: string): void =>
  useSessionStore.setState({
    status: 'authenticated',
    user: { userId, provider: 'github', email: 'maker@example.com' },
  });
async function ask(): Promise<{ readonly current: boolean }> {
  const { result } = renderHook(() => useCanJoinWall());
  expect(result.current).toBe(false);
  await settle();
  return result;
}

beforeEach(() => {
  resetAllStores();
  signIn('u1');
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('useCanJoinWall', () => {
  it('is true when the server says that the account can join', async () => {
    fetchMock.mockResolvedValue(Response.json({ supporter: false, canJoin: true }));
    expect((await ask()).current).toBe(true);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/supporters/me']);
  });

  it.each([
    ['a bin that is there already', () => Promise.resolve(Response.json({ supporter: true }))],
    ['an account that can not join', () => Promise.resolve(Response.json({ supporter: false }))],
    [
      'an error of the server',
      () => Promise.resolve(Response.json({ canJoin: true }, { status: 500 })),
    ],
    ['an answer that is no JSON', () => Promise.resolve(new Response('<html>'))],
    ['a request that fails', () => Promise.reject(new TypeError('offline'))],
  ])('is false after %s', async (_what, answer) => {
    fetchMock.mockImplementation(answer);
    expect((await ask()).current).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('signs nobody out when the session ended', async () => {
    const signOut = vi.fn();
    window.addEventListener(FORCED_SIGN_OUT_EVENT, signOut);
    fetchMock.mockResolvedValue(new Response('{}', { status: 401 }));
    expect((await ask()).current).toBe(false);
    window.removeEventListener(FORCED_SIGN_OUT_EVENT, signOut);
    expect(signOut).not.toHaveBeenCalled();
  });

  it('keeps nothing of the account before', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ supporter: false, canJoin: true }));
    const result = await ask();
    expect(result.current).toBe(true);
    fetchMock.mockResolvedValueOnce(Response.json({ supporter: true }));
    act(() => signIn('u2'));
    expect(result.current).toBe(false);
    await settle();
    expect(result.current).toBe(false);
    act(() => useSessionStore.setState({ status: 'anonymous', user: null }));
    await settle();
    expect(result.current).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('asks again when the same account comes back, and shows nothing until the answer', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ supporter: false, canJoin: true }));
    const result = await ask();
    expect(result.current).toBe(true);
    act(() => useSessionStore.setState({ status: 'anonymous', user: null }));
    // The account added its bin in the tab of the wall by then.
    fetchMock.mockResolvedValueOnce(Response.json({ supporter: true }));
    act(() => signIn('u1'));
    expect(result.current).toBe(false);
    await settle();
    expect(result.current).toBe(false);
  });
});
