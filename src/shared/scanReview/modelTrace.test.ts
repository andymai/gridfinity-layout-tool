import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { err, ok } from '@/core/result';
import type * as ScanTrace from '@/shared/scanTrace';
import {
  AI_TRACE_CREDITS,
  forgetModelTraceStatus,
  modelTraceEnabled,
  traceWithModel,
} from './modelTrace';
import { CREDIT_PRICES, CREDIT_PRICES_V2 } from '@/agent/contract/credits';

const mocks = vi.hoisted(() => ({
  downscale: vi.fn(),
  decodedPhoto: vi.fn(),
  imageData: vi.fn(),
}));

vi.mock('@/shared/photo', () => ({ downscalePhoto: mocks.downscale }));
vi.mock('@/shared/scanTrace', async (importOriginal) => ({
  ...(await importOriginal<typeof ScanTrace>()),
  decodedPhoto: mocks.decodedPhoto,
  imageDataFromCanvas: mocks.imageData,
}));

const W = 400;
const H = 200;
const CANVAS = { width: W, height: H } as HTMLCanvasElement;
const SQUARE: [number, number][] = [
  [250, 250],
  [750, 250],
  [750, 750],
  [250, 750],
];
const REPLY = {
  traceId: 'trace-1',
  tools: [{ name: 'Chisel', outline: SQUARE, holes: [] }],
  scale: { a: [100, 900], b: [600, 900], lengthMm: 127 },
  credits: 1,
};

const fetchMock = vi.fn<typeof fetch>();
const answer = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const sentBody = (): Record<string, unknown> => {
  const init = fetchMock.mock.calls.at(-1)?.[1];
  return JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<string, unknown>;
};

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  forgetModelTraceStatus();
  mocks.decodedPhoto.mockReturnValue({ blob: new Blob(['x']), width: W, height: H });
  mocks.downscale.mockResolvedValue(
    ok({ bytes: new Uint8Array([65, 66, 67]), width: W, height: H })
  );
  mocks.imageData.mockReturnValue({
    width: W,
    height: H,
    data: new Uint8ClampedArray(W * H * 4).fill(128),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe('modelTraceEnabled', () => {
  it('asks the site one time', async () => {
    fetchMock.mockResolvedValue(answer(200, { enabled: true }));
    expect(await modelTraceEnabled()).toBe(true);
    expect(await modelTraceEnabled()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('is off for a site that says so, or that has no such endpoint', async () => {
    fetchMock.mockResolvedValueOnce(answer(200, { enabled: false }));
    expect(await modelTraceEnabled()).toBe(false);
    forgetModelTraceStatus();
    fetchMock.mockResolvedValueOnce(answer(404, {}));
    expect(await modelTraceEnabled()).toBe(false);
  });

  it('asks again after an answer of a server in trouble', async () => {
    fetchMock.mockResolvedValueOnce(answer(500, {}));
    expect(await modelTraceEnabled()).toBe(false);
    fetchMock.mockResolvedValueOnce(answer(200, { enabled: true }));
    expect(await modelTraceEnabled()).toBe(true);
  });

  it('asks again after a request that did not arrive', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    expect(await modelTraceEnabled()).toBe(false);
    fetchMock.mockResolvedValueOnce(answer(200, { enabled: true }));
    expect(await modelTraceEnabled()).toBe(true);
  });
});

describe('traceWithModel', () => {
  it('sends the downscaled photo and gives the outlines in the pixels of the canvas', async () => {
    fetchMock.mockResolvedValue(answer(200, REPLY));

    const traced = await traceWithModel(CANVAS, { analytics: true });

    expect(sentBody()).toEqual({
      photo: { mediaType: 'image/jpeg', data: 'QUJD' },
      analytics: true,
    });
    if (!traced.ok) throw new Error('refused');
    expect(traced.value.traceId).toBe('trace-1');
    expect(traced.value.credits).toBe(1);
    expect(traced.value.scale).toEqual({
      a: { x: 40, y: 180 },
      b: { x: 240, y: 180 },
      lengthMm: 127,
    });
    const [tool] = traced.value.outlines;
    expect(tool.name).toBe('Chisel');
    const xs = tool.contour.map((p) => p.x);
    const ys = tool.contour.map((p) => p.y);
    expect(Math.min(...xs)).toBeGreaterThan(95);
    expect(Math.max(...xs)).toBeLessThan(305);
    expect(Math.min(...ys)).toBeGreaterThan(45);
    expect(Math.max(...ys)).toBeLessThan(155);
  });

  it('sends the photo of a question as it was asked, with the ticket of the question and no credits', async () => {
    fetchMock.mockResolvedValue(answer(200, { ...REPLY, credits: 0 }));
    const ticket = { turn: 'turn-1' };

    const traced = await traceWithModel(CANVAS, {
      analytics: false,
      credits: 1,
      question: { photo: 'QVNLRUQ=', ticket },
    });

    expect(sentBody()).toEqual({
      photo: { mediaType: 'image/jpeg', data: 'QVNLRUQ=' },
      ticket,
      analytics: false,
    });
    expect(traced.ok && traced.value.outlines[0].name).toBe('Chisel');
  });

  it('says that the ticket of a question was used', async () => {
    fetchMock.mockResolvedValue(answer(409, { code: 'USED' }));
    const traced = await traceWithModel(CANVAS, {
      analytics: false,
      question: { photo: 'QVNLRUQ=', ticket: {} },
    });
    expect(traced.ok ? null : traced.error).toEqual({ code: 'used' });
  });

  it('sends the credits only when the maker agreed to them', async () => {
    fetchMock.mockResolvedValue(answer(200, REPLY));
    await traceWithModel(CANVAS, { analytics: false, credits: 1 });
    expect(sentBody()).toMatchObject({ credits: 1, analytics: false });
  });

  it.each([
    [503, { code: 'DISABLED' }, { code: 'off' }],
    [402, { code: 'NO_CREDITS' }, { code: 'noCredits', credits: null }],
    [
      402,
      { code: 'NO_CREDITS', credits: { onSale: true, left: 0, open: true } },
      { code: 'noCredits', credits: { onSale: true, left: 0, open: true } },
    ],
    [
      429,
      { code: 'DAILY_LIMIT', backAt: '2027-01-01T00:00:00.000Z' },
      { code: 'dailyLimit', backAt: Date.parse('2027-01-01T00:00:00.000Z'), credits: null },
    ],
    [
      429,
      { code: 'DAILY_LIMIT', credits: { onSale: false, left: 4, open: true, trial: 'now' } },
      { code: 'dailyLimit', backAt: null, credits: { onSale: false, left: 4, open: true } },
    ],
    [
      429,
      { code: 'RESTING', credits: { onSale: true, left: -2, open: true } },
      { code: 'resting', backAt: null, credits: null },
    ],
    [429, { code: 'RESTING' }, { code: 'resting', backAt: null, credits: null }],
    [429, { code: 'RATE_LIMITED' }, { code: 'failed' }],
    [500, null, { code: 'failed' }],
    [502, { code: 'SERVER_ERROR', charged: 1 }, { code: 'failed', charged: 1 }],
    [502, { code: 'SERVER_ERROR', charged: -1 }, { code: 'failed' }],
    [502, { code: 'SERVER_ERROR', charged: 1.5 }, { code: 'failed' }],
  ])('names the refusal of a %i answer', async (status, body, refusal) => {
    fetchMock.mockResolvedValue(answer(status, body));
    expect(await traceWithModel(CANVAS, { analytics: false })).toEqual(err(refusal));
  });

  it('fails on an answer that holds no trace', async () => {
    fetchMock.mockResolvedValue(answer(200, { traceId: 'trace-1', tools: 'none' }));
    expect(await traceWithModel(CANVAS, { analytics: false })).toEqual(err({ code: 'failed' }));
    fetchMock.mockResolvedValue(answer(200, { tools: REPLY.tools, scale: null }));
    expect(await traceWithModel(CANVAS, { analytics: false })).toEqual(err({ code: 'failed' }));
  });

  it('fails when the request does not arrive', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'));
    expect(await traceWithModel(CANVAS, { analytics: false })).toEqual(err({ code: 'failed' }));
  });

  it('sends nothing for a photo it cannot read', async () => {
    mocks.decodedPhoto.mockReturnValue(undefined);
    expect(await traceWithModel(CANVAS, { analytics: false })).toEqual(err({ code: 'unreadable' }));
    mocks.decodedPhoto.mockReturnValue({ blob: new Blob(['x']), width: W, height: H });
    mocks.downscale.mockResolvedValue(err({ code: 'UNREADABLE' }));
    expect(await traceWithModel(CANVAS, { analytics: false })).toEqual(err({ code: 'unreadable' }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('stops the request when the maker stops', async () => {
    const stop = new AbortController();
    fetchMock.mockImplementation((_url, init) => {
      const signal = init?.signal;
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    });
    const traced = traceWithModel(CANVAS, { analytics: false, signal: stop.signal });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    stop.abort();
    await expect(traced).rejects.toThrow('Aborted');
  });

  it('throws for a stop that comes while the answer is read', async () => {
    const stop = new AbortController();
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: () => {
        stop.abort();
        return Promise.reject(new DOMException('Aborted', 'AbortError'));
      },
    } as unknown as Response);
    await expect(traceWithModel(CANVAS, { analytics: false, signal: stop.signal })).rejects.toThrow(
      'Aborted'
    );
  });

  it('moves the outline onto the edge that the canvas shows', async () => {
    const [w, h] = [1568, 784];
    const data = new Uint8ClampedArray(w * h * 4).fill(255);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dark = x >= 396 && x < 1172 && y >= 200 && y < 584;
        data.set(dark ? [30, 30, 30] : [230, 230, 230], (y * w + x) * 4);
      }
    }
    mocks.imageData.mockReturnValue({ width: w, height: h, data });
    fetchMock.mockResolvedValue(answer(200, REPLY));
    const canvas = { width: w, height: h } as HTMLCanvasElement;
    const traced = await traceWithModel(canvas, { analytics: false });
    if (!traced.ok) throw new Error('refused');
    const xs = traced.value.outlines[0].contour.map((p) => p.x);
    // Drawn at 392 to 1176, and the edge is at 396 to 1172.
    expect(Math.min(...xs)).toBeGreaterThan(394.5);
    expect(Math.max(...xs)).toBeLessThan(1173.5);
  });

  it('leaves the stop of the maker to the caller', async () => {
    const stop = new AbortController();
    fetchMock.mockImplementation(() => {
      stop.abort();
      return Promise.reject(new DOMException('Aborted', 'AbortError'));
    });
    await expect(traceWithModel(CANVAS, { analytics: false, signal: stop.signal })).rejects.toThrow(
      'Aborted'
    );
  });
});

describe('the price of an AI trace', () => {
  it('is what the server charges, in each economy', () => {
    expect(AI_TRACE_CREDITS).toBe(CREDIT_PRICES.standard);
    expect(AI_TRACE_CREDITS).toBe(CREDIT_PRICES_V2.trace);
  });
});
