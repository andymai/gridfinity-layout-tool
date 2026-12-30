import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { err, ok } from '@/core/result';
import type * as ScanTrace from '@/shared/scanTrace';
import { forgetModelTraceStatus, modelTraceEnabled, traceWithModel } from './modelTrace';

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

  it('sends the credits only when the maker agreed to them', async () => {
    fetchMock.mockResolvedValue(answer(200, REPLY));
    await traceWithModel(CANVAS, { analytics: false, credits: 1 });
    expect(sentBody()).toMatchObject({ credits: 1, analytics: false });
  });

  it.each([
    [503, { code: 'DISABLED' }, { code: 'off' }],
    [402, { code: 'NO_CREDITS' }, { code: 'noCredits' }],
    [
      429,
      { code: 'DAILY_LIMIT', backAt: '2027-01-01T00:00:00.000Z' },
      { code: 'dailyLimit', backAt: Date.parse('2027-01-01T00:00:00.000Z') },
    ],
    [429, { code: 'RESTING' }, { code: 'resting', backAt: null }],
    [429, { code: 'RATE_LIMITED' }, { code: 'failed' }],
    [500, null, { code: 'failed' }],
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
