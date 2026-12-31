import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSessionStore } from '@/core/sync/session/useSession';
import { forgetSupporter, noteSupporter } from '@/shared/supporter';
import { claimAppSupportAsk, knownSession } from './appSupportAsk';

const ASK_KEY = 'gridfinity-kofi-ask-v1';

const supporterFetch = (supporter: boolean): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn().mockResolvedValue(Response.json({ supporter }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

const signIn = (): void => {
  useSessionStore.setState({
    status: 'authenticated',
    user: { userId: 'u1', provider: 'github', email: 'maker@example.com' },
  });
};

// A macrotask, so a claim that wrongly went ahead has time to write.
const tick = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  localStorage.clear();
  forgetSupporter();
  useSessionStore.setState({ status: 'unknown', user: null });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('claimAppSupportAsk', () => {
  it('takes the week only once the session is known, and reads nothing for a signed-out maker', async () => {
    const fetchMock = supporterFetch(false);
    const asked = claimAppSupportAsk();
    await tick();
    expect(localStorage.getItem(ASK_KEY)).toBeNull();

    useSessionStore.setState({ status: 'anonymous', user: null });
    await expect(asked).resolves.toBe(true);
    expect(localStorage.getItem(ASK_KEY)).not.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('asks no supporter whose sign-in was still loading', async () => {
    const fetchMock = supporterFetch(true);
    const asked = claimAppSupportAsk();
    await tick();
    signIn();
    await expect(asked).resolves.toBe(false);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('asks a signed-in maker who is not a supporter', async () => {
    supporterFetch(false);
    signIn();
    await expect(claimAppSupportAsk()).resolves.toBe(true);
  });

  it('asks no Supporter for a gift while their time runs, and reads nothing for that', async () => {
    const fetchMock = supporterFetch(false);
    signIn();
    noteSupporter({ supporter: { until: '2999-01-01T00:00:00.000Z' } }, 'questions');
    await expect(claimAppSupportAsk()).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(localStorage.getItem(ASK_KEY)).toBeNull();
  });

  it('takes no week and reads nothing while the session stays unknown', async () => {
    const fetchMock = supporterFetch(false);
    let settled = false;
    void claimAppSupportAsk().then(() => {
      settled = true;
    });
    await tick();
    expect(settled).toBe(false);
    expect(localStorage.getItem(ASK_KEY)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('knownSession', () => {
  it('resolves at once for a session that is already known', async () => {
    useSessionStore.setState({ status: 'anonymous', user: null });
    await expect(knownSession()).resolves.toBe('anonymous');
  });
});
