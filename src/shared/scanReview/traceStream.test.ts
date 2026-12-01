import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { postAndStream } from './traceStream';

/** A scripted XMLHttpRequest: a test pushes upload progress, body chunks and the end. */
class FakeXhr {
  static last: FakeXhr | null = null;
  readonly upload: { onprogress: ((e: ProgressEvent) => void) | null } = { onprogress: null };
  readonly headers: Record<string, string> = {};
  status = 0;
  responseText = '';
  timeout = 0;
  method = '';
  url = '';
  body: unknown = null;
  aborted = false;
  onprogress: (() => void) | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  onabort: (() => void) | null = null;

  constructor() {
    FakeXhr.last = this;
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  send(body: unknown) {
    this.body = body;
  }
  abort() {
    this.aborted = true;
    this.onabort?.();
  }
  /** The service's reply so far. */
  chunk(text: string, status = 200) {
    this.status = status;
    this.responseText += text;
    this.onprogress?.();
  }
}

const event = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;

beforeEach(() => {
  FakeXhr.last = null;
  vi.stubGlobal('XMLHttpRequest', FakeXhr);
});

afterEach(() => vi.unstubAllGlobals());

const start = (signal?: AbortSignal) => {
  const events: unknown[] = [];
  const uploads: [number, number][] = [];
  const done = postAndStream(
    'https://trace.example/trace',
    'tok',
    new FormData(),
    { onUpload: (loaded, total) => uploads.push([loaded, total]), onEvent: (e) => events.push(e) },
    { timeoutMs: 90_000, signal }
  );
  const xhr = FakeXhr.last as FakeXhr;
  return { done, xhr, events, uploads };
};

describe('postAndStream', () => {
  it('sends the token and asks for events', () => {
    const { xhr } = start();
    expect(xhr.method).toBe('POST');
    expect(xhr.url).toBe('https://trace.example/trace');
    expect(xhr.headers).toEqual({ Authorization: 'Bearer tok', Accept: 'text/event-stream' });
    expect(xhr.timeout).toBe(90_000);
  });

  it('reports the upload and each event as it arrives, even split across chunks', async () => {
    const { done, xhr, events, uploads } = start();
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 40, total: 100 } as ProgressEvent);
    xhr.chunk(event({ type: 'started' }));
    expect(events).toEqual([{ type: 'started' }]);
    const found = event({ type: 'found', boxes: [[1, 2, 3, 4]] });
    xhr.chunk(found.slice(0, 10));
    expect(events).toHaveLength(1);
    xhr.chunk(found.slice(10) + event({ type: 'done' }));
    xhr.onload?.();

    expect(await done).toBe('done');
    expect(uploads).toEqual([[40, 100]]);
    expect(events).toEqual([
      { type: 'started' },
      { type: 'found', boxes: [[1, 2, 3, 4]] },
      { type: 'done' },
    ]);
  });

  it('skips a block that is not JSON', async () => {
    const { done, xhr, events } = start();
    xhr.chunk('data: {broken\n\n' + event({ type: 'done' }));
    xhr.onload?.();
    expect(await done).toBe('done');
    expect(events).toEqual([{ type: 'done' }]);
  });

  it.each([
    [
      'refused',
      (xhr: FakeXhr) => {
        xhr.status = 401;
        xhr.onload?.();
      },
    ],
    ['lost', (xhr: FakeXhr) => xhr.onerror?.()],
    ['timeout', (xhr: FakeXhr) => xhr.ontimeout?.()],
  ])('ends %s, with no events read from it', async (how, end) => {
    const { done, xhr, events } = start();
    xhr.status = 401;
    xhr.responseText = event({ detail: 'expired' });
    end(xhr);
    expect(await done).toBe(how);
    expect(events).toEqual([]);
  });

  it('stops when the caller aborts', async () => {
    const controller = new AbortController();
    const { done, xhr } = start(controller.signal);
    controller.abort();
    expect(xhr.aborted).toBe(true);
    expect(await done).toBe('aborted');
  });
});
