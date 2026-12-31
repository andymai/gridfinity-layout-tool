import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'gridfinity:server-trace';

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

afterEach(() => vi.unstubAllGlobals());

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

  it('reads a rest from the server, which holds the offer and the upload until it ends', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-20T12:00:00Z'), toFake: ['Date'] });
    try {
      const consent = await load({ [KEY]: 'allowed' });
      fetchMock.mockResolvedValue(
        new Response(
          JSON.stringify({
            enabled: false,
            rest: { reason: 'paused', until: '2027-01-01T00:00:00.000Z' },
          }),
          { status: 200 }
        )
      );
      const rest = { reason: 'paused', until: Date.parse('2027-01-01T00:00:00Z') };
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
      vi.setSystemTime(new Date('2027-01-01T00:00:01Z'));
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

  it('takes only a rest with a known reason and a time', async () => {
    const { restFrom } = await load();
    expect(restFrom({ reason: 'full', until: '2026-12-21T00:00:00.000Z' })).toEqual({
      reason: 'full',
      until: Date.parse('2026-12-21T00:00:00.000Z'),
    });
    for (const bad of [
      null,
      'paused',
      { reason: 'nap', until: '2026-12-21' },
      { reason: 'full' },
    ]) {
      expect(restFrom(bad)).toBeNull();
    }
    expect(restFrom({ reason: 'full', until: 'soon' })).toBeNull();
  });

  it('asks the server once a page, and reads a closed door or no answer as off', async () => {
    fetchMock.mockResolvedValue(door(false));
    const consent = await load();
    expect(await consent.checkServerTraceDoor()).toBe(false);
    expect(await consent.checkServerTraceDoor()).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/trace-token');
    expect(await consent.serverTraceUnasked()).toBe(false);

    expect(fetchMock.mock.calls[0][1]).toMatchObject({ signal: expect.any(AbortSignal) });

    fetchMock.mockRejectedValue(new TypeError('offline'));
    const offline = await load();
    expect(await offline.checkServerTraceDoor()).toBe(false);
    expect(offline.useServerTrace.getState().door).toBe(false);
  });
});

it('reads a server that never answers as off, so no scan waits on it', async () => {
  vi.useFakeTimers();
  try {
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
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await open).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

describe('with the AI trace on in Labs', () => {
  const LABS = 'gridfinity-labs-v1';
  const AI_KEY = 'gridfinity:ai-trace';
  const on = JSON.stringify({ enabledFeatures: { ai_trace: true } });

  it('lets a trace for credits past a rest that the credits of the account cover, and no other', async () => {
    fetchMock.mockResolvedValue(door(true));
    const consent = await load({ [LABS]: on, [AI_KEY]: 'allowed' });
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

  it('reads the answer of the trace that is on, also right after the switch changed', async () => {
    const consent = await load({ [KEY]: 'declined' });
    expect(consent.traceAnswer()).toBe('declined');
    globalThis.localStorage.setItem(LABS, on);
    expect(consent.traceAnswer()).toBeNull();
  });

  it('keeps no answer that was given under the name of the other trace', async () => {
    // Settings named the AI trace, and another tab turned it off before the click.
    const consent = await load();
    consent.useServerTrace.getState().setAnswer('allowed', true);
    expect(consent.useServerTrace.getState().answer).toBeNull();
    expect(globalThis.localStorage.getItem(KEY)).toBeNull();
    expect(globalThis.localStorage.getItem(AI_KEY)).toBeNull();

    const ai = await load({ [LABS]: on });
    ai.useServerTrace.getState().setAnswer('allowed', false);
    expect(ai.useServerTrace.getState().answer).toBeNull();
    expect(globalThis.localStorage.getItem(AI_KEY)).toBeNull();

    ai.useServerTrace.getState().setAnswer('allowed', true);
    expect(globalThis.localStorage.getItem(AI_KEY)).toBe('allowed');
  });

  it('keeps its own answer, apart from the yes to the GPU server', async () => {
    const consent = await load({ [LABS]: on, [KEY]: 'allowed' });
    expect(consent.aiTraceOn()).toBe(true);
    expect(consent.useServerTrace.getState().answer).toBeNull();

    consent.useServerTrace.getState().setAnswer('declined');
    expect(globalThis.localStorage.getItem(AI_KEY)).toBe('declined');
    expect(globalThis.localStorage.getItem(KEY)).toBe('allowed');
  });

  it('asks the AI trace of the site, and not the GPU server, whether it is on', async () => {
    fetchMock.mockResolvedValue(door(true));
    const consent = await load({ [LABS]: on });
    expect(await consent.checkServerTraceDoor()).toBe(true);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual(['/api/photo-trace']);
  });

  it('drops what it learned, and a yes to one photo, when the switch changes', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(door(true)));
    const consent = await load({ [KEY]: 'allowed' });
    expect(await consent.serverTraceAllowed()).toBe(true);
    consent.useServerTrace.getState().setAnswer(null);
    consent.allowThisPhoto();
    expect(await consent.serverTraceAllowed()).toBe(true);

    globalThis.localStorage.setItem(LABS, on);
    expect(await consent.serverTraceAllowed()).toBe(false);
    expect(await consent.serverTraceUnasked()).toBe(true);
  });

  it('is off without the switch, and for a broken record of it', async () => {
    expect((await load()).aiTraceOn()).toBe(false);
    expect((await load({ [LABS]: '{' })).aiTraceOn()).toBe(false);
  });
});
