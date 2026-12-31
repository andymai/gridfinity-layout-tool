import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { TraceRest } from './serverTraceConsent';

const KEY = 'gridfinity:ai-trace';
const GPU_KEY = 'gridfinity:server-trace';

function memoryStorage(seed: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(seed));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

/** A fresh module over `seed`: it reads the answer, and asks the server, once a page. */
async function load(seed?: Record<string, string>) {
  vi.resetModules();
  vi.stubGlobal('localStorage', memoryStorage(seed));
  return import('./serverTraceConsent');
}

const door = (enabled: boolean) =>
  new Response(JSON.stringify({ enabled }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('server trace consent', () => {
  it('keeps the answer in this browser', async () => {
    const consent = await load();
    expect(consent.useServerTrace.getState().answer).toBeNull();
    consent.useServerTrace.getState().setAnswer('allowed');
    expect(globalThis.localStorage.getItem(KEY)).toBe('allowed');

    const later = await load({ [KEY]: 'declined' });
    expect(later.useServerTrace.getState().answer).toBe('declined');
  });

  it('sends a scan to the server only with a yes and the server on', async () => {
    fetchMock.mockResolvedValue(door(true));
    const consent = await load({ [KEY]: 'allowed' });
    expect(await consent.serverTraceAllowed()).toBe(true);
    consent.useServerTrace.getState().setAnswer('declined');
    expect(await consent.serverTraceAllowed()).toBe(false);
    expect(globalThis.localStorage.getItem(KEY)).toBe('declined');

    fetchMock.mockResolvedValue(door(false));
    const closed = await load({ [KEY]: 'allowed' });
    expect(await closed.serverTraceAllowed()).toBe(false);
  });

  it('lets the photo on screen through after Just this one, until it ends', async () => {
    fetchMock.mockResolvedValue(door(true));
    const consent = await load();
    expect(await consent.serverTraceAllowed()).toBe(false);

    consent.allowThisPhoto();
    expect(await consent.serverTraceAllowed()).toBe(true);
    // Never, picked in Settings while the photo shows, wins over it.
    consent.useServerTrace.getState().setAnswer('declined');
    expect(await consent.serverTraceAllowed()).toBe(false);
    consent.useServerTrace.getState().setAnswer(null);

    consent.endThisPhoto();
    expect(await consent.serverTraceAllowed()).toBe(false);
  });

  it('asks while the server is up and no answer is kept', async () => {
    fetchMock.mockResolvedValue(door(true));
    const consent = await load();
    expect(await consent.serverTraceUnasked()).toBe(true);
    consent.useServerTrace.getState().setAnswer('declined');
    expect(await consent.serverTraceUnasked()).toBe(false);
  });

  it('asks the server nothing for a reader who already answered', async () => {
    const consent = await load({ [KEY]: 'declined' });
    expect(await consent.serverTraceUnasked()).toBe(false);
    expect(await consent.serverTraceAllowed()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('holds the offer and the upload through a rest, until it ends', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-20T12:00:00Z'), toFake: ['Date'] });
    try {
      fetchMock.mockResolvedValue(door(true));
      const consent = await load({ [KEY]: 'allowed' });
      const rest = { reason: 'full', until: Date.parse('2026-12-21T00:00:00Z') } as const;
      consent.setRest(rest);
      expect(await consent.serverTraceAllowed()).toBe(false);
      expect(await consent.serverTraceResting()).toEqual(rest);
      expect(consent.useServerTrace.getState().door).toBe(true);

      expect(await consent.serverTraceInPlay()).toBe(true);

      consent.useServerTrace.getState().setAnswer(null);
      expect(await consent.serverTraceUnasked()).toBe(false);
      expect(await consent.serverTraceResting()).toEqual(rest);
      expect(await consent.serverTraceInPlay()).toBe(true);
      consent.useServerTrace.getState().setAnswer('declined');
      expect(await consent.serverTraceResting()).toBeNull();
      expect(await consent.serverTraceInPlay()).toBe(false);

      consent.useServerTrace.getState().setAnswer('allowed');
      vi.setSystemTime(new Date('2026-12-21T00:00:01Z'));
      expect(await consent.serverTraceAllowed()).toBe(true);
      expect(consent.useServerTrace.getState().rest).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('rests this tab for a while after a photo that the server never took', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-20T12:00:00Z'), toFake: ['Date'] });
    try {
      const consent = await load({ [KEY]: 'allowed' });
      fetchMock.mockResolvedValue(door(true));
      consent.markUnreachable();
      expect(await consent.serverTraceAllowed()).toBe(false);
      expect((await consent.serverTraceResting())?.reason).toBe('unavailable');
      vi.setSystemTime(new Date('2026-12-20T12:10:01Z'));
      expect(await consent.serverTraceAllowed()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks the server once a page, and reads a closed door or no answer as off', async () => {
    fetchMock.mockResolvedValue(door(false));
    const consent = await load();
    expect(await consent.checkServerTraceDoor()).toBe(false);
    expect(await consent.checkServerTraceDoor()).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ signal: expect.any(AbortSignal) });
    expect(await consent.serverTraceUnasked()).toBe(false);

    fetchMock.mockRejectedValue(new TypeError('offline'));
    const offline = await load();
    expect(await offline.checkServerTraceDoor()).toBe(false);
    expect(offline.useServerTrace.getState().door).toBe(false);
  });

  it('reads a server that never answers as off, so no scan waits on it', async () => {
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);
    onTestFinished(() => timeout.mockRestore());
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new DOMException('timed out', 'TimeoutError'))
          );
        })
    );
    const consent = await load();
    const open = consent.checkServerTraceDoor();
    limit.abort();
    expect(await open).toBe(false);
  });
});

describe('the AI trace', () => {
  it('lets a trace for credits past a rest that the credits of the account cover, and no other', async () => {
    fetchMock.mockResolvedValue(door(true));
    const consent = await load({ [KEY]: 'allowed' });
    const until = Date.now() + 60_000;
    consent.setRest({ reason: 'own', until, pay: { left: 1, onSale: true } });
    expect(await consent.serverTraceAllowed()).toBe(false);
    expect(await consent.serverTraceAllowed(1)).toBe(true);
    expect(await consent.serverTraceAllowed(2)).toBe(false);

    consent.setRest({ reason: 'own', until });
    expect(await consent.serverTraceAllowed(1)).toBe(false);

    consent.setRest(null);
    consent.useServerTrace.getState().setAnswer('declined');
    expect(await consent.serverTraceAllowed(1)).toBe(false);
  });

  describe('with free traces and Supporters', () => {
    const NOW = Date.parse('2027-01-10T12:00:00Z');
    const BACK = '2027-01-11T00:00:00.000Z';
    const MORE = '2027-01-10T14:00:00.000Z';
    const UNTIL = '2027-02-01T00:00:00.000Z';
    const own = { reason: 'own', until: Date.parse(BACK) };
    const status = (body: Record<string, unknown>) =>
      fetchMock.mockImplementation(() =>
        Promise.resolve(Response.json({ enabled: true, supporter: null, ...body }))
      );
    const used = { freeTraces: { left: 0, backAt: BACK } };

    beforeEach(() => {
      vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    });
    afterEach(() => vi.useRealTimers());

    it('rests until the next free trace, and says so before a photo goes out', async () => {
      status({ freeTraces: { left: 1, backAt: null } });
      expect(await (await load({ [KEY]: 'allowed' })).serverTraceResting()).toBeNull();
      status(used);
      const consent = await load({ [KEY]: 'allowed' });
      expect(await consent.serverTraceResting()).toEqual(own);
      expect(await consent.serverTraceAllowed()).toBe(false);
      vi.setSystemTime(Date.parse(BACK) + 1);
      expect(await consent.serverTraceAllowed()).toBe(true);
    });

    it('offers the credits that the account still holds', async () => {
      status({ ...used, credits: { onSale: false, left: 2, open: true } });
      const consent = await load({ [KEY]: 'allowed' });
      const pay = { left: 2, onSale: false };
      expect(await consent.serverTraceResting()).toEqual({ ...own, pay });
      expect(await consent.serverTraceAllowed(1)).toBe(true);
    });

    it('never rests for a Supporter whose allowance covers a trace, also right after a payment', async () => {
      status(used);
      const consent = await load({ [KEY]: 'allowed' });
      const { noteSupporter } = await import('@/shared/supporter');
      expect(await consent.serverTraceAllowed()).toBe(false);
      consent.setRest({ reason: 'full', until: Date.parse(BACK) });
      noteSupporter({ supporter: { until: UNTIL } }, 'traces');
      expect(await consent.serverTraceAllowed()).toBe(true);
      expect(consent.activeRest()).toBeNull();
      // The server still refused, so the budget behind the Supporters rests too.
      consent.setRest({ reason: 'full', until: Date.parse(BACK) });
      expect(await consent.serverTraceAllowed()).toBe(false);
    });

    it('ends with the refill of a Supporter when that comes first', async () => {
      const allowance = { usedPercent: 99, left: 0, moreAt: MORE };
      status({ ...used, supporter: { until: UNTIL, allowance } });
      const consent = await load({ [KEY]: 'allowed' });
      expect(await consent.serverTraceResting()).toEqual({ ...own, until: Date.parse(MORE) });
      consent.setRest({ reason: 'full', until: Date.parse(BACK) });
      expect(consent.activeRest()?.until).toBe(Date.parse(MORE));
      vi.setSystemTime(Date.parse(MORE) + 1);
      expect(await consent.serverTraceAllowed()).toBe(true);
    });

    it('forgets the rest and the credits of another account, and reads its own', async () => {
      status({ ...used, credits: { onSale: false, left: 2, open: true } });
      const consent = await load({ [KEY]: 'allowed' });
      const { useSessionStore } = await import('@/core/sync/session/useSession');
      useSessionStore.setState({ status: 'anonymous', user: null });
      expect(await consent.serverTraceAllowed(1)).toBe(true);
      consent.setRest({ reason: 'own', until: Date.parse(BACK), pay: { left: 2, onSale: false } });

      status({ freeTraces: { left: 1, backAt: null } });
      const user = { userId: 'u2', provider: 'github', email: 'maker@example.com' } as const;
      useSessionStore.setState({ status: 'authenticated', user });
      expect(consent.activeRest()).toBeNull();
      expect(consent.useServerTrace.getState().credits).toBeNull();
      fetchMock.mockClear();
      await consent.refreshTraceCounts();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('keeps the rest of a server that sells credits when the account changes', async () => {
      fetchMock.mockImplementation(() => Promise.resolve(door(true)));
      const consent = await load({ [KEY]: 'allowed' });
      const { useSessionStore } = await import('@/core/sync/session/useSession');
      useSessionStore.setState({ status: 'anonymous', user: null });
      await consent.checkServerTraceDoor();
      consent.setRest(own as TraceRest);
      const user = { userId: 'u2', provider: 'github', email: 'maker@example.com' } as const;
      useSessionStore.setState({ status: 'authenticated', user });
      expect(consent.activeRest()).toEqual(own);
    });

    it('reads the counts again for a later photo, and nothing from a server that sells credits', async () => {
      status({ freeTraces: { left: 1, backAt: null } });
      const consent = await load({ [KEY]: 'allowed' });
      await consent.checkServerTraceDoor();
      await consent.refreshTraceCounts();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      status(used);
      vi.setSystemTime(NOW + 61_000);
      await consent.refreshTraceCounts();
      expect(consent.activeRest()).toEqual(own);

      fetchMock.mockClear();
      fetchMock.mockResolvedValue(door(true));
      const old = await load({ [KEY]: 'allowed' });
      await old.checkServerTraceDoor();
      vi.setSystemTime(NOW + 200_000);
      await old.refreshTraceCounts();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  it('keeps its own answer, apart from the yes to the GPU server', async () => {
    const consent = await load({ [GPU_KEY]: 'allowed' });
    expect(consent.useServerTrace.getState().answer).toBeNull();

    consent.useServerTrace.getState().setAnswer('declined');
    expect(globalThis.localStorage.getItem(KEY)).toBe('declined');
    expect(globalThis.localStorage.getItem(GPU_KEY)).toBe('allowed');
  });

  it('asks the AI trace of the site, and not the GPU server, whether it is on', async () => {
    fetchMock.mockResolvedValue(door(true));
    const consent = await load();
    expect(await consent.checkServerTraceDoor()).toBe(true);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual(['/api/photo-trace']);
  });

  it('asks a site that does not answer one time for a scan, and again for the next', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    const consent = await load();

    expect(await consent.serverTraceInPlay()).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValue(door(true));
    expect(await consent.serverTraceInPlay()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('closes the door of a self-hosted copy, and asks no server', async () => {
    vi.stubEnv('VITE_SELF_HOSTED', '1');
    fetchMock.mockResolvedValue(door(true));
    const consent = await load({ [KEY]: 'allowed' });
    consent.allowThisPhoto();
    expect(await consent.serverTraceAllowed()).toBe(false);
    expect(await consent.serverTraceInPlay()).toBe(false);
    consent.useServerTrace.getState().setAnswer(null);
    expect(await consent.serverTraceUnasked()).toBe(false);
    expect(consent.useServerTrace.getState().door).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
