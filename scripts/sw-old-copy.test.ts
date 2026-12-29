import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { oldCopyScript, SERVER_WAIT_MS, STORED_COPY_MAX_AGE_MS } from './sw-old-copy';

const BUILD_TIME = Date.parse('2026-01-01T00:00:00Z');
const NEWEST = { ok: true, page: 'newest' };
const STORED = { ok: true, page: 'stored' };

type Handler = (event: unknown) => void;

function startWorker(gitSha = 'sha-1'): Map<string, Handler> {
  const handlers = new Map<string, Handler>();
  const source = oldCopyScript({ buildTime: BUILD_TIME, gitSha, denylist: [/^\/api\//] });
  runInNewContext(source, {
    self: { addEventListener: (type: string, handler: Handler) => handlers.set(type, handler) },
    fetch: fetchPage,
    caches: { match: matchCache },
    setTimeout,
    Date,
    URL,
  });
  return handlers;
}

const fetchPage = vi.fn();
const matchCache = vi.fn();

function open(path = '/designer', init: { mode?: string; method?: string } = {}) {
  const event = {
    request: { url: `https://host.test${path}`, mode: 'navigate', method: 'GET', ...init },
    respondWith: vi.fn<(answer: Promise<unknown>) => void>(),
    stopImmediatePropagation: vi.fn(),
  };
  startWorker().get('fetch')?.(event);
  return { event, answer: event.respondWith.mock.calls[0]?.[0] };
}

beforeEach(() => {
  vi.useFakeTimers({ now: BUILD_TIME + STORED_COPY_MAX_AGE_MS + 1 });
  fetchPage.mockReset().mockResolvedValue(NEWEST);
  matchCache.mockReset().mockResolvedValue(STORED);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('a young copy', () => {
  it('leaves the page to Workbox until it is 7 days old', () => {
    vi.setSystemTime(BUILD_TIME + 7 * 24 * 60 * 60 * 1000);
    const { event } = open();
    expect(event.respondWith).not.toHaveBeenCalled();
    expect(event.stopImmediatePropagation).not.toHaveBeenCalled();
    expect(fetchPage).not.toHaveBeenCalled();
  });
});

describe('an old copy', () => {
  it('opens the page of the server, and keeps Workbox from a second answer', async () => {
    const { event, answer } = open();
    expect(await answer).toBe(NEWEST);
    expect(event.stopImmediatePropagation).toHaveBeenCalledTimes(1);
    expect(fetchPage).toHaveBeenCalledExactlyOnceWith(event.request);
  });

  it('opens the stored page when the server does not answer in time', async () => {
    fetchPage.mockReturnValue(new Promise(() => undefined));
    const settled = vi.fn();
    void open().answer?.then(settled);
    await vi.advanceTimersByTimeAsync(SERVER_WAIT_MS - 1);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledExactlyOnceWith(STORED);
    expect(matchCache.mock.calls[0]?.[0]).toBe('/index.html');
  });

  it('opens the stored page at once when the request fails', async () => {
    fetchPage.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await open().answer).toBe(STORED);
  });

  it('opens the stored page when the server answers with an error or a redirect', async () => {
    fetchPage.mockResolvedValue({ ok: false });
    expect(await open().answer).toBe(STORED);
  });

  it('waits for the server when the browser dropped the stored page', async () => {
    matchCache.mockResolvedValue(undefined);
    fetchPage.mockReturnValue(
      new Promise((resolve) => setTimeout(resolve, SERVER_WAIT_MS * 2, NEWEST))
    );
    const { answer } = open();
    await vi.advanceTimersByTimeAsync(SERVER_WAIT_MS * 2);
    expect(await answer).toBe(NEWEST);
  });

  it.each([
    ['a file', '/assets/main-abc.js', { mode: 'cors' }],
    ['a form post', '/designer', { method: 'POST' }],
    ['a path outside the app', '/api/share', {}],
  ])('leaves %s alone', (_name, path, init) => {
    expect(open(path, init).event.respondWith).not.toHaveBeenCalled();
  });
});

it('tells a page its version, and ignores other messages', () => {
  const answer = vi.fn();
  const send = startWorker().get('message');
  send?.({ data: { type: 'SKIP_WAITING' }, ports: [{ postMessage: answer }] });
  send?.({ data: null, ports: [] });
  expect(answer).not.toHaveBeenCalled();
  send?.({ data: { type: 'GET_VERSION' }, ports: [{ postMessage: answer }] });
  expect(answer).toHaveBeenCalledExactlyOnceWith('sha-1');
});

it('gives no version when the build does not know its commit', () => {
  const answer = vi.fn();
  startWorker('unknown').get('message')?.({
    data: { type: 'GET_VERSION' },
    ports: [{ postMessage: answer }],
  });
  expect(answer).not.toHaveBeenCalled();
});
