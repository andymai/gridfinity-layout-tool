import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { err, ok } from '@/core/result';
import type * as ScanTrace from '@/shared/scanTrace';
import type { Point, SceneReference, SceneShape } from '@/shared/scanTrace';
import type * as Consent from './serverTraceConsent';
import type * as ServerTrace from './serverTrace';
import type { ServerStep } from './serverTrace';
import type { StreamEnd, StreamHandlers } from './traceStream';

const mocks = vi.hoisted(() => ({
  decodedPhoto: vi.fn(),
  fetch: vi.fn(),
  downscale: vi.fn(),
  post: vi.fn(),
  allowed: vi.fn(),
}));

vi.mock('@/shared/photo', () => ({ downscalePhoto: mocks.downscale }));

vi.mock('@/shared/scanTrace', async (importOriginal) => ({
  ...(await importOriginal<typeof ScanTrace>()),
  decodedPhoto: mocks.decodedPhoto,
}));

vi.mock('./traceStream', () => ({ postAndStream: mocks.post }));

vi.mock('./serverTraceConsent', async (importOriginal) => ({
  ...(await importOriginal<typeof Consent>()),
  serverTraceAllowed: mocks.allowed,
}));

// The kept token is module state, so each test gets a fresh copy.
let client: typeof ServerTrace;

// The canvas is the photo at half size.
const CANVAS = { width: 1000, height: 500 } as HTMLCanvasElement;
const PHOTO = { blob: new Blob(['jpeg']), width: 2000, height: 1000 };

const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

const shape = (points: Point[]): SceneShape => ({ imagePoints: points, outputPoints: points });

const corners = rect(100, 50, 900, 450) as [Point, Point, Point, Point];
const paper: SceneReference = {
  kind: 'paper',
  paper: { corners, widthMm: 297, heightMm: 210 },
};

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const granted = (expiresInSeconds = 300) =>
  json(201, { token: 'tok', url: 'https://trace.example/trace', expiresInSeconds });

const done = (tools: unknown, width = 2000, height = 1000) => ({
  type: 'done',
  width,
  height,
  tools,
  ms: 900,
  refiner_revision: 'r',
});

/** The service streams `events`, then the stream ends as `end` says. */
const streams = (events: unknown[], end: StreamEnd = 'done') =>
  mocks.post.mockImplementationOnce(
    async (_url: string, _token: string, _form: FormData, handlers: StreamHandlers) => {
      handlers.onUpload(50, 100);
      handlers.onUpload(100, 100);
      for (const event of events) handlers.onEvent(event);
      return end;
    }
  );

const posted = () => {
  const [url, token, form, , options] = mocks.post.mock.calls[0] as [
    string,
    string,
    FormData,
    StreamHandlers,
    { timeoutMs: number; signal?: AbortSignal },
  ];
  return { url, token, form, options };
};

/** A form field the client sent as JSON. */
const sent = (form: FormData, name: string): unknown => {
  const value = form.get(name);
  return typeof value === 'string' ? JSON.parse(value) : value;
};

const tool = (x0: number, y0: number, x1: number, y1: number) => ({
  outline: rect(x0, y0, x1, y1).map((p) => [p.x, p.y]),
  holes: [],
  source: 'detected',
});

/** The photo as the browser redraws it: upright, without metadata. */
const redrawn = (width = 2000, height = 1000) =>
  ok({ bytes: new Uint8Array([1, 2, 3]), size: 3, sha256: 'x', width, height, quality: 0.9 });

beforeEach(async () => {
  vi.clearAllMocks();
  mocks.decodedPhoto.mockReturnValue(PHOTO);
  mocks.downscale.mockResolvedValue(redrawn());
  mocks.allowed.mockResolvedValue(true);
  vi.stubGlobal('fetch', mocks.fetch);
  vi.resetModules();
  client = await import('./serverTrace');
  // The mocked consent module outlives resetModules, and with it a rest that a test left.
  (await import('./serverTraceConsent')).useServerTrace.setState({ rest: null });
});

afterEach(() => vi.unstubAllGlobals());

describe('outlinesFromServer', () => {
  it('sends the original photo with the region and hints in its pixels, and scales what comes back', async () => {
    mocks.fetch.mockResolvedValueOnce(granted());
    streams([done([tool(400, 300, 1200, 600)])]);

    const outlines = await client.outlinesFromServer(
      CANVAS,
      [shape(rect(210, 160, 590, 290))],
      paper,
      {}
    );

    const { url, token, form } = posted();
    expect(url).toBe('https://trace.example/trace');
    expect(token).toBe('tok');
    expect(form.get('photo')).toBeInstanceOf(Blob);
    expect(sent(form, 'hints')).toEqual([[420, 320, 1180, 580]]);
    const region = sent(form, 'region') as number[][];
    expect(region).toHaveLength(4);
    // The sheet's corners, pulled in a little, in photo pixels.
    expect(region[0][0]).toBeGreaterThan(200);
    expect(region[0][0]).toBeLessThan(230);

    expect(outlines).toEqual([{ contour: rect(200, 150, 600, 300), holes: [] }]);
  });

  it('reports each step as the server takes it, in canvas pixels', async () => {
    mocks.fetch.mockResolvedValueOnce(granted());
    const traced = { type: 'traced', index: 0, count: 2, tool: tool(400, 300, 1200, 600) };
    streams([
      { type: 'started' },
      {
        type: 'found',
        boxes: [
          [400, 300, 1200, 600],
          [0, 0, 200, 100],
        ],
      },
      traced,
      { type: 'traced', index: 1, count: 2, tool: null },
      done([tool(400, 300, 1200, 600)]),
    ]);
    const steps: ServerStep[] = [];

    await client.outlinesFromServer(CANVAS, [], paper, {}, (step) => steps.push(step));

    expect(steps).toEqual([
      { kind: 'sending', fraction: 0 },
      { kind: 'sending', fraction: 0.5 },
      { kind: 'sending', fraction: 1 },
      { kind: 'starting' },
      { kind: 'finding' },
      {
        kind: 'found',
        boxes: [
          { x0: 200, y0: 150, x1: 600, y1: 300 },
          { x0: 0, y0: 0, x1: 100, y1: 50 },
        ],
      },
      { kind: 'traced', index: 0, count: 2, outline: rect(200, 150, 600, 300) },
      { kind: 'traced', index: 1, count: 2, outline: null },
    ]);
  });

  it('sends the photo redrawn without its metadata, at most 4096 px on its long edge', async () => {
    mocks.fetch.mockResolvedValueOnce(granted());
    streams([done([])]);

    await client.outlinesFromServer(CANVAS, [], paper, {});

    expect(mocks.downscale).toHaveBeenCalledWith(PHOTO.blob, {
      maxEdge: 4096,
      maxBytes: 25_000_000,
    });
    expect((posted().form.get('photo') as Blob).size).toBe(3);
  });

  it('places the region, the hints and the reply in the redrawn photo', async () => {
    // A 48 MP original comes back at 4096 px: 4.096 photo pixels to a canvas pixel.
    mocks.downscale.mockResolvedValue(redrawn(4096, 2048));
    mocks.fetch.mockResolvedValueOnce(granted());
    streams([done([tool(819.2, 614.4, 2457.6, 1228.8)], 4096, 2048)]);

    const outlines = await client.outlinesFromServer(
      CANVAS,
      [shape(rect(200, 150, 600, 300))],
      null,
      {}
    );

    expect(sent(posted().form, 'hints')).toEqual([[819.2, 614.4, 2457.6, 1228.8]]);
    const xs = outlines?.[0].contour.map((p) => p.x) ?? [];
    expect(Math.min(...xs)).toBeCloseTo(200, 6);
    expect(Math.max(...xs)).toBeCloseTo(600, 6);
  });

  it('leaves a photo the browser cannot redraw to the device', async () => {
    mocks.downscale.mockResolvedValue(err({ code: 'UNREADABLE' }));
    expect(await client.outlinesFromServer(CANVAS, [], paper, {})).toBeNull();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it('sends at most 32 hints', async () => {
    mocks.fetch.mockResolvedValueOnce(granted());
    streams([done([])]);
    const many = Array.from({ length: 40 }, (_, i) => shape(rect(i * 20, 10, i * 20 + 10, 40)));

    await client.outlinesFromServer(CANVAS, many, null, {});

    expect(sent(posted().form, 'hints')).toHaveLength(32);
    expect(posted().form.get('region')).toBeNull();
  });

  it.each([['baseplate'], ['strip']])(
    'leaves a photo sized by a %s to the device',
    async (kind) => {
      const reference = { kind } as SceneReference;
      expect(await client.outlinesFromServer(CANVAS, [], reference, {})).toBeNull();
      expect(mocks.fetch).not.toHaveBeenCalled();
    }
  );

  it('leaves a canvas with no original to the device', async () => {
    mocks.decodedPhoto.mockReturnValue(undefined);
    expect(await client.outlinesFromServer(CANVAS, [], paper, {})).toBeNull();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it('stops at a refused token', async () => {
    mocks.fetch.mockResolvedValueOnce(json(503, { error: 'off' }));
    expect(await client.outlinesFromServer(CANVAS, [], paper, {})).toBeNull();
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it.each([
    ['a refusal', () => streams([], 'refused')],
    ['the timeout', () => streams([{ type: 'started' }], 'timeout')],
    [
      'a reply for the photo turned',
      () => streams([done([tool(400, 300, 1200, 600)], 1000, 2000)]),
    ],
    ['a reply it cannot read', () => streams([done([{}])])],
    ['a stream that ends early', () => streams([{ type: 'started' }])],
  ])('gives up on %s from the service', async (_, reply) => {
    mocks.fetch.mockResolvedValueOnce(granted());
    reply();
    expect(await client.outlinesFromServer(CANVAS, [], paper, {})).toBeNull();
  });

  it('gives no outline, but no failure, when the service found no tool', async () => {
    mocks.fetch.mockResolvedValueOnce(granted());
    streams([done([])]);
    expect(await client.outlinesFromServer(CANVAS, [], paper, {})).toEqual([]);
  });

  it('gives up when the token request fails or runs out of time', async () => {
    mocks.fetch.mockRejectedValueOnce(new DOMException('timed out', 'TimeoutError'));
    expect(await client.outlinesFromServer(CANVAS, [], paper, {})).toBeNull();
    expect((mocks.fetch.mock.calls[0][1] as RequestInit).signal).toBeInstanceOf(AbortSignal);
  });

  it('gives the photo 150 s from the token on, and passes the caller abort through', async () => {
    mocks.fetch.mockResolvedValueOnce(granted());
    const caller = new AbortController();
    mocks.post.mockImplementationOnce(
      (_url: string, _token: string, _form: FormData, handlers: StreamHandlers) => {
        handlers.onEvent({ type: 'started' });
        caller.abort();
        return Promise.resolve<StreamEnd>('aborted');
      }
    );

    await client.outlinesFromServer(CANVAS, [], paper, {}, () => {}, caller.signal);

    const { options } = posted();
    expect(options.signal?.aborted).toBe(true);
    expect(options.timeoutMs).toBeGreaterThan(149_000);
    expect(options.timeoutMs).toBeLessThanOrEqual(150_000);
  });

  it('sends a lost photo again once the service answers, on the same unspent token', async () => {
    mocks.fetch
      .mockResolvedValueOnce(granted())
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    streams([], 'lost');
    streams([done([tool(400, 300, 1200, 600)])]);

    expect(await client.outlinesFromServer(CANVAS, [], paper, {})).toHaveLength(1);
    expect(mocks.post).toHaveBeenCalledTimes(2);
    expect(mocks.post.mock.calls[1][1]).toBe('tok');
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(mocks.fetch.mock.calls[1][0]).toMatch(/\/warm$/);
  });

  it('waits out a cold start, asking every two seconds until the service answers', async () => {
    vi.useFakeTimers();
    try {
      const steps: unknown[] = [];
      mocks.fetch
        .mockResolvedValueOnce(granted())
        // Modal's proxy answers a cold service without CORS headers: a network error.
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValueOnce(new Response(null, { status: 204 }));
      streams([], 'lost');
      streams([done([tool(400, 300, 1200, 600)])]);

      const outlines = client.outlinesFromServer(CANVAS, [], paper, {}, (step) => steps.push(step));
      await vi.advanceTimersByTimeAsync(4_000);

      expect(await outlines).toHaveLength(1);
      expect(mocks.fetch).toHaveBeenCalledTimes(4);
      expect(mocks.post).toHaveBeenCalledTimes(2);
      expect(steps).toContainEqual({ kind: 'starting' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the device trace when no service answers before the timeout', async () => {
    vi.useFakeTimers();
    try {
      mocks.fetch.mockResolvedValueOnce(granted());
      mocks.fetch.mockRejectedValue(new TypeError('Failed to fetch'));
      streams([], 'lost');

      const outlines = client.outlinesFromServer(CANVAS, [], paper, {});
      await vi.advanceTimersByTimeAsync(150_000);

      expect(await outlines).toBeNull();
      expect(mocks.post).toHaveBeenCalledTimes(1);
    } finally {
      mocks.fetch.mockReset();
      vi.useRealTimers();
    }
  });

  it.each([
    ['once the service began', () => streams([{ type: 'started' }], 'lost')],
    ['after a refusal', () => streams([], 'refused')],
  ])('sends nothing more %s', async (_, first) => {
    mocks.fetch.mockResolvedValueOnce(granted());
    first();
    expect(await client.outlinesFromServer(CANVAS, [], paper, {})).toBeNull();
    expect(mocks.post).toHaveBeenCalledTimes(1);
  });

  it('keeps the rest that a refused token carries, so later photos stay on the device', async () => {
    const consent = await import('./serverTraceConsent');
    mocks.fetch.mockResolvedValueOnce(
      json(503, { rest: { reason: 'paused', until: '2027-01-01T00:00:00.000Z' } })
    );
    expect(await client.outlinesFromServer(CANVAS, [], paper, {})).toBeNull();
    expect(consent.useServerTrace.getState().rest).toEqual({
      reason: 'paused',
      until: Date.parse('2027-01-01T00:00:00.000Z'),
    });
  });

  it('stops waiting on a cold start after 45 s, and rests this tab', async () => {
    vi.useFakeTimers();
    try {
      const consent = await import('./serverTraceConsent');
      mocks.fetch.mockResolvedValueOnce(granted());
      mocks.fetch.mockRejectedValue(new TypeError('Failed to fetch'));
      streams([], 'lost');

      let settled = false;
      const outlines = client.outlinesFromServer(CANVAS, [], paper, {}).finally(() => {
        settled = true;
      });
      await vi.advanceTimersByTimeAsync(44_000);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(3_000);
      expect(settled).toBe(true);
      expect(await outlines).toBeNull();
      expect(consent.useServerTrace.getState().rest?.reason).toBe('unavailable');
    } finally {
      mocks.fetch.mockReset();
      vi.useRealTimers();
    }
  });

  /** A request that stays open, with no event, until its signal ends it. */
  const hangs = (upload?: (handlers: StreamHandlers) => void) =>
    mocks.post.mockImplementationOnce(
      (
        _url: string,
        _token: string,
        _form: FormData,
        handlers: StreamHandlers,
        options: { signal?: AbortSignal }
      ) =>
        new Promise<StreamEnd>((resolve) => {
          upload?.(handlers);
          options.signal?.addEventListener('abort', () => resolve('aborted'));
        })
    );

  it('ends a sent photo that the service does not take within 45 s, and rests this tab', async () => {
    vi.useFakeTimers();
    try {
      const consent = await import('./serverTraceConsent');
      mocks.fetch.mockResolvedValueOnce(granted());
      hangs((handlers) => handlers.onUpload(100, 100));

      let settled = false;
      const outlines = client.outlinesFromServer(CANVAS, [], paper, {}).finally(() => {
        settled = true;
      });
      await vi.advanceTimersByTimeAsync(44_000);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(settled).toBe(true);
      expect(await outlines).toBeNull();
      expect(consent.useServerTrace.getState().rest?.reason).toBe('unavailable');
    } finally {
      mocks.fetch.mockReset();
      vi.useRealTimers();
    }
  });

  it('lets an upload under way at 45 s finish, then gives the service 10 s to take it', async () => {
    vi.useFakeTimers();
    try {
      mocks.fetch.mockResolvedValueOnce(granted());
      let handlers: StreamHandlers | null = null;
      hangs((h) => {
        handlers = h;
        h.onUpload(50, 100);
      });

      let settled = false;
      const outlines = client.outlinesFromServer(CANVAS, [], paper, {}).finally(() => {
        settled = true;
      });
      await vi.advanceTimersByTimeAsync(50_000);
      expect(settled).toBe(false);
      (handlers as StreamHandlers | null)?.onUpload(100, 100);
      await vi.advanceTimersByTimeAsync(9_000);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(settled).toBe(true);
      expect(await outlines).toBeNull();
    } finally {
      mocks.fetch.mockReset();
      vi.useRealTimers();
    }
  });

  it('keeps a photo that the service took past 45 s, until its outlines come', async () => {
    vi.useFakeTimers();
    try {
      mocks.fetch.mockResolvedValueOnce(granted());
      mocks.post.mockImplementationOnce(
        async (_url: string, _token: string, _form: FormData, handlers: StreamHandlers) => {
          handlers.onUpload(100, 100);
          handlers.onEvent({ type: 'started' });
          await new Promise((resolve) => setTimeout(resolve, 80_000));
          handlers.onEvent(done([tool(400, 300, 1200, 600)]));
          return 'done' as StreamEnd;
        }
      );
      const outlines = client.outlinesFromServer(CANVAS, [], paper, {});
      await vi.advanceTimersByTimeAsync(81_000);
      expect(await outlines).toHaveLength(1);
    } finally {
      mocks.fetch.mockReset();
      vi.useRealTimers();
    }
  });

  it.each([
    ['a refusal from the service', () => streams([], 'refused')],
    ['a photo the service began', () => streams([{ type: 'started' }], 'lost')],
  ])('does not rest this tab after %s', async (_, reply) => {
    const consent = await import('./serverTraceConsent');
    mocks.fetch.mockResolvedValueOnce(granted());
    reply();
    expect(await client.outlinesFromServer(CANVAS, [], paper, {})).toBeNull();
    expect(consent.useServerTrace.getState().rest).toBeNull();
  });

  it('stops waiting when the token would run out before a resend', async () => {
    vi.useFakeTimers();
    try {
      // A minute of token left: the wait gives up with 15 s of it still to go.
      mocks.fetch.mockResolvedValueOnce(granted(60));
      mocks.fetch.mockRejectedValue(new TypeError('Failed to fetch'));
      streams([], 'lost');

      const outlines = client.outlinesFromServer(CANVAS, [], paper, {});
      await vi.advanceTimersByTimeAsync(50_000);

      expect(await outlines).toBeNull();
      expect(mocks.post).toHaveBeenCalledTimes(1);
      const polls = mocks.fetch.mock.calls.length - 1;
      expect(polls).toBeGreaterThan(10);
      expect(polls).toBeLessThan(25);
    } finally {
      mocks.fetch.mockReset();
      vi.useRealTimers();
    }
  });

  it('stops at once when the caller aborts while it waits', async () => {
    vi.useFakeTimers();
    try {
      const controller = new AbortController();
      mocks.fetch.mockResolvedValueOnce(granted());
      // A cold start that never ends, until the abort.
      mocks.fetch.mockImplementation(
        (_url: string, init?: RequestInit) =>
          new Promise((_, reject) =>
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('', 'AbortError'))
            )
          )
      );
      streams([], 'lost');

      const outlines = client.outlinesFromServer(
        CANVAS,
        [],
        paper,
        {},
        () => {},
        controller.signal
      );
      await vi.advanceTimersByTimeAsync(1_000);
      controller.abort();
      await vi.advanceTimersByTimeAsync(0);

      expect(await outlines).toBeNull();
      expect(mocks.post).toHaveBeenCalledTimes(1);
    } finally {
      mocks.fetch.mockReset();
      vi.useRealTimers();
    }
  });

  it('sends a lost photo again at most three times', async () => {
    const answers = () => new Response(null, { status: 204 });
    mocks.fetch
      .mockResolvedValueOnce(granted())
      .mockResolvedValueOnce(answers())
      .mockResolvedValueOnce(answers())
      .mockResolvedValueOnce(answers());
    // The first photo and three more.
    for (let i = 0; i < 4; i += 1) streams([], 'lost');
    expect(await client.outlinesFromServer(CANVAS, [], paper, {})).toBeNull();
    expect(mocks.post).toHaveBeenCalledTimes(4);
  });

  it('keeps an unspent token for the next photo when the caller aborts', async () => {
    const controller = new AbortController();
    mocks.fetch.mockImplementationOnce(async () => {
      controller.abort();
      return granted();
    });

    expect(
      await client.outlinesFromServer(CANVAS, [], paper, {}, () => {}, controller.signal)
    ).toBeNull();
    expect(mocks.post).not.toHaveBeenCalled();

    streams([done([tool(400, 300, 1200, 600)])]);
    expect(await client.outlinesFromServer(CANVAS, [], paper, {})).toHaveLength(1);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });
});

describe('keepServerWarm', () => {
  const warms = () => mocks.fetch.mock.calls.filter(([url]) => String(url).endsWith('/warm'));

  async function traced() {
    mocks.fetch.mockResolvedValueOnce(granted(600));
    streams([done([tool(400, 300, 1200, 600)])]);
    expect(await client.outlinesFromServer(CANVAS, [], paper, {})).toHaveLength(1);
    mocks.fetch.mockResolvedValue(new Response(null, { status: 204 }));
  }

  it('pings the GPU of the last photo about every 80 s, until its token runs out', async () => {
    vi.useFakeTimers();
    try {
      await traced();
      await vi.advanceTimersByTimeAsync(70_000);
      await client.keepServerWarm();
      expect(warms()).toHaveLength(0);

      await vi.advanceTimersByTimeAsync(15_000);
      await client.keepServerWarm();
      expect(warms()).toHaveLength(1);
      expect(warms()[0]).toEqual([
        'https://trace.example/warm',
        expect.objectContaining({ headers: { Authorization: 'Bearer tok' } }),
      ]);

      // Pings at 85 s apart reach 595 s, inside the token's 600 s.
      for (let i = 0; i < 10; i++) {
        await vi.advanceTimersByTimeAsync(85_000);
        await client.keepServerWarm();
      }
      expect(warms()).toHaveLength(7);
    } finally {
      mocks.fetch.mockReset();
      vi.useRealTimers();
    }
  });

  it('starts no GPU: nothing before a request, after the idle window, or while the server rests', async () => {
    vi.useFakeTimers();
    try {
      await client.keepServerWarm();
      expect(mocks.fetch).not.toHaveBeenCalled();

      await traced();
      await vi.advanceTimersByTimeAsync(125_000);
      await client.keepServerWarm();
      expect(warms()).toHaveLength(0);

      vi.resetModules();
      client = await import('./serverTrace');
      const consent = await import('./serverTraceConsent');
      await traced();
      consent.setRest({ reason: 'paused', until: Date.now() + 3_600_000 });
      await vi.advanceTimersByTimeAsync(85_000);
      await client.keepServerWarm();
      expect(warms()).toHaveLength(0);
    } finally {
      mocks.fetch.mockReset();
      vi.useRealTimers();
    }
  });

  it.each([
    [
      'a network failure',
      () => mocks.fetch.mockRejectedValueOnce(new TypeError('Failed to fetch')),
    ],
    ["Modal's 503", () => mocks.fetch.mockResolvedValueOnce(new Response(null, { status: 503 }))],
  ])('stops the pings after %s, so that a later ping starts no GPU', async (_, fail) => {
    vi.useFakeTimers();
    try {
      await traced();
      fail();
      await vi.advanceTimersByTimeAsync(85_000);
      await client.keepServerWarm();
      expect(warms()).toHaveLength(1);

      await vi.advanceTimersByTimeAsync(85_000);
      await client.keepServerWarm();
      expect(warms()).toHaveLength(1);
    } finally {
      mocks.fetch.mockReset();
      vi.useRealTimers();
    }
  });

  it('keeps pinging after a 401, which the service itself sent', async () => {
    vi.useFakeTimers();
    try {
      await traced();
      mocks.fetch.mockResolvedValueOnce(new Response(null, { status: 401 }));
      await vi.advanceTimersByTimeAsync(85_000);
      await client.keepServerWarm();
      await vi.advanceTimersByTimeAsync(85_000);
      await client.keepServerWarm();
      expect(warms()).toHaveLength(2);
    } finally {
      mocks.fetch.mockReset();
      vi.useRealTimers();
    }
  });

  it('sends no ping after the reader says Never', async () => {
    vi.useFakeTimers();
    const consent = await import('./serverTraceConsent');
    try {
      await traced();
      consent.useServerTrace.setState({ answer: 'declined' });
      await vi.advanceTimersByTimeAsync(85_000);
      await client.keepServerWarm();
      expect(warms()).toHaveLength(0);
    } finally {
      consent.useServerTrace.setState({ answer: null });
      mocks.fetch.mockReset();
      vi.useRealTimers();
    }
  });

  it('wakes the server again with the kept token when a scan opens after the idle window', async () => {
    vi.useFakeTimers();
    try {
      mocks.fetch
        .mockResolvedValueOnce(granted(600))
        .mockResolvedValue(new Response(null, { status: 204 }));
      await client.warmServerTrace();
      expect(warms()).toHaveLength(1);

      await vi.advanceTimersByTimeAsync(60_000);
      await client.warmServerTrace();
      expect(warms()).toHaveLength(1);

      await vi.advanceTimersByTimeAsync(120_000);
      await client.warmServerTrace();
      expect(warms()).toHaveLength(2);
      expect(warms()[1][1]).toMatchObject({ headers: { Authorization: 'Bearer tok' } });
      const tokens = mocks.fetch.mock.calls.filter(([url]) =>
        String(url).endsWith('/api/trace-token')
      );
      expect(tokens).toHaveLength(1);
    } finally {
      mocks.fetch.mockReset();
      vi.useRealTimers();
    }
  });

  it("keeps a wake-up's GPU up with its token until the photo comes", async () => {
    vi.useFakeTimers();
    try {
      mocks.fetch
        .mockResolvedValueOnce(granted(600))
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValue(new Response(null, { status: 204 }));
      await client.warmServerTrace();
      await vi.advanceTimersByTimeAsync(85_000);
      await client.keepServerWarm();
      expect(warms()).toHaveLength(2);
      expect(warms()[1][1]).toMatchObject({ headers: { Authorization: 'Bearer tok' } });
    } finally {
      mocks.fetch.mockReset();
      vi.useRealTimers();
    }
  });
});

describe('warmServerTrace', () => {
  it('wakes the server with a token that then carries the photo', async () => {
    mocks.fetch
      .mockResolvedValueOnce(granted())
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    await client.warmServerTrace();

    const [url, init] = mocks.fetch.mock.calls[1] as [string, RequestInit];
    expect(url).toBe('https://trace.example/warm');
    expect(init.headers).toEqual({ Authorization: 'Bearer tok' });

    streams([done([tool(400, 300, 1200, 600)])]);
    await client.outlinesFromServer(CANVAS, [], paper, {});
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(posted().token).toBe('tok');
  });

  it('does nothing unless the reader allowed the server', async () => {
    mocks.allowed.mockResolvedValue(false);
    await client.warmServerTrace();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it('never rejects, even when the consent check fails', async () => {
    mocks.allowed.mockRejectedValue(new Error('storage blocked'));
    await expect(client.warmServerTrace()).resolves.toBeUndefined();
  });

  it('lets a photo that comes while the wake-up asks for its token carry that token', async () => {
    let grant: (reply: Response) => void = () => {};
    mocks.fetch
      .mockImplementationOnce(() => new Promise<Response>((resolve) => (grant = resolve)))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const waking = client.warmServerTrace();
    streams([done([tool(400, 300, 1200, 600)])]);
    const outlines = client.outlinesFromServer(CANVAS, [], paper, {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mocks.post).not.toHaveBeenCalled();

    grant(granted());

    expect(await outlines).toHaveLength(1);
    await waking;
    expect(mocks.fetch.mock.calls.map(([url]) => String(url))).toEqual([
      '/api/trace-token',
      'https://trace.example/warm',
    ]);
  });

  it('wakes once for scans that open together', async () => {
    mocks.fetch
      .mockResolvedValueOnce(granted())
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    await Promise.all([client.warmServerTrace(), client.warmServerTrace()]);
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
  });

  it('takes a new token for a photo once the kept one is near its end', async () => {
    mocks.fetch
      .mockResolvedValueOnce(granted(30))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(granted());
    await client.warmServerTrace();

    streams([done([])]);
    await client.outlinesFromServer(CANVAS, [], paper, {});

    expect(mocks.fetch).toHaveBeenCalledTimes(3);
  });
});

describe('the GPU trace while the AI trace is on in Labs', () => {
  const LABS = 'gridfinity-labs-v1';
  beforeEach(() => {
    globalThis.localStorage.setItem(LABS, JSON.stringify({ enabledFeatures: { ai_trace: true } }));
  });
  afterEach(() => globalThis.localStorage.removeItem(LABS));

  it('starts no server and sends no photo, also for a reader who allowed it', async () => {
    mocks.allowed.mockResolvedValue(true);
    await client.warmServerTrace();
    await client.keepServerWarm();
    expect(await client.outlinesFromServer(CANVAS, [], null, {})).toBeNull();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});
