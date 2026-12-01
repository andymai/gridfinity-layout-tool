import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { err, ok } from '@/core/result';
import type * as ScanTrace from '@/shared/scanTrace';
import type { Point, SceneReference, SceneShape } from '@/shared/scanTrace';
import { outlinesFromServer } from './serverTrace';

const mocks = vi.hoisted(() => ({ decodedPhoto: vi.fn(), fetch: vi.fn(), downscale: vi.fn() }));

vi.mock('@/shared/photo', () => ({ downscalePhoto: mocks.downscale }));

vi.mock('@/shared/scanTrace', async (importOriginal) => ({
  ...(await importOriginal<typeof ScanTrace>()),
  decodedPhoto: mocks.decodedPhoto,
}));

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

const granted = () =>
  json(201, { token: 'tok', url: 'https://trace.example/trace', expiresInSeconds: 300 });

const traced = (tools: unknown, width = 2000, height = 1000) =>
  json(200, { width, height, tools, ms: 900, refiner_revision: 'r' });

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

beforeEach(() => {
  vi.clearAllMocks();
  mocks.decodedPhoto.mockReturnValue(PHOTO);
  mocks.downscale.mockResolvedValue(redrawn());
  vi.stubGlobal('fetch', mocks.fetch);
});

afterEach(() => vi.unstubAllGlobals());

describe('outlinesFromServer', () => {
  it('sends the original photo with the region and hints in its pixels, and scales what comes back', async () => {
    mocks.fetch
      .mockResolvedValueOnce(granted())
      .mockResolvedValueOnce(traced([tool(400, 300, 1200, 600)]));

    const outlines = await outlinesFromServer(CANVAS, [shape(rect(210, 160, 590, 290))], paper, {});

    const [, upload] = mocks.fetch.mock.calls[1] as [string, RequestInit];
    expect(mocks.fetch.mock.calls[1][0]).toBe('https://trace.example/trace');
    expect(upload.headers).toEqual({ Authorization: 'Bearer tok' });
    const form = upload.body as FormData;
    expect(form.get('photo')).toBeInstanceOf(Blob);
    expect(sent(form, 'hints')).toEqual([[420, 320, 1180, 580]]);
    const region = sent(form, 'region') as number[][];
    expect(region).toHaveLength(4);
    // The sheet's corners, pulled in a little, in photo pixels.
    expect(region[0][0]).toBeGreaterThan(200);
    expect(region[0][0]).toBeLessThan(230);

    expect(outlines).toEqual([{ contour: rect(200, 150, 600, 300), holes: [] }]);
  });

  it('sends the photo redrawn without its metadata, at most 4096 px on its long edge', async () => {
    mocks.fetch.mockResolvedValueOnce(granted()).mockResolvedValueOnce(traced([]));

    await outlinesFromServer(CANVAS, [], paper, {});

    expect(mocks.downscale).toHaveBeenCalledWith(PHOTO.blob, {
      maxEdge: 4096,
      maxBytes: 25_000_000,
    });
    const form = (mocks.fetch.mock.calls[1] as [string, RequestInit])[1].body as FormData;
    expect((form.get('photo') as Blob).size).toBe(3);
  });

  it('places the region, the hints and the reply in the redrawn photo', async () => {
    // A 48 MP original comes back at 4096 px: 4.096 photo pixels to a canvas pixel.
    mocks.downscale.mockResolvedValue(redrawn(4096, 2048));
    mocks.fetch
      .mockResolvedValueOnce(granted())
      .mockResolvedValueOnce(traced([tool(819.2, 614.4, 2457.6, 1228.8)], 4096, 2048));

    const outlines = await outlinesFromServer(CANVAS, [shape(rect(200, 150, 600, 300))], null, {});

    const form = (mocks.fetch.mock.calls[1] as [string, RequestInit])[1].body as FormData;
    expect(sent(form, 'hints')).toEqual([[819.2, 614.4, 2457.6, 1228.8]]);
    const xs = outlines?.[0].contour.map((p) => p.x) ?? [];
    expect(Math.min(...xs)).toBeCloseTo(200, 6);
    expect(Math.max(...xs)).toBeCloseTo(600, 6);
  });

  it('leaves a photo the browser cannot redraw to the device', async () => {
    mocks.downscale.mockResolvedValue(err({ code: 'UNREADABLE' }));
    expect(await outlinesFromServer(CANVAS, [], paper, {})).toBeNull();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it('sends at most 32 hints', async () => {
    mocks.fetch.mockResolvedValueOnce(granted()).mockResolvedValueOnce(traced([]));
    const many = Array.from({ length: 40 }, (_, i) => shape(rect(i * 20, 10, i * 20 + 10, 40)));

    await outlinesFromServer(CANVAS, many, null, {});

    const form = (mocks.fetch.mock.calls[1] as [string, RequestInit])[1].body as FormData;
    expect(sent(form, 'hints')).toHaveLength(32);
    expect(form.get('region')).toBeNull();
  });

  it.each([['baseplate'], ['strip']])(
    'leaves a photo sized by a %s to the device',
    async (kind) => {
      const reference = { kind } as SceneReference;
      expect(await outlinesFromServer(CANVAS, [], reference, {})).toBeNull();
      expect(mocks.fetch).not.toHaveBeenCalled();
    }
  );

  it('leaves a canvas with no original to the device', async () => {
    mocks.decodedPhoto.mockReturnValue(undefined);
    expect(await outlinesFromServer(CANVAS, [], paper, {})).toBeNull();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it('stops at a refused token', async () => {
    mocks.fetch.mockResolvedValueOnce(json(503, { error: 'off' }));
    expect(await outlinesFromServer(CANVAS, [], paper, {})).toBeNull();
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a refusal', () => json(401, { detail: 'expired' })],
    ['a reply for the photo turned', () => traced([tool(400, 300, 1200, 600)], 1000, 2000)],
    ['a reply it cannot read', () => json(200, { width: 2000, height: 1000, tools: [{}] })],
    ['no tool found', () => traced([])],
  ])('gives up on %s from the service', async (_, reply) => {
    mocks.fetch.mockResolvedValueOnce(granted()).mockResolvedValueOnce(reply());
    expect(await outlinesFromServer(CANVAS, [], paper, {})).toBeNull();
  });

  it('gives up when the network fails or the wait runs out', async () => {
    mocks.fetch.mockRejectedValueOnce(new DOMException('timed out', 'TimeoutError'));
    expect(await outlinesFromServer(CANVAS, [], paper, {})).toBeNull();
    mocks.fetch.mockResolvedValueOnce(granted()).mockRejectedValueOnce(new TypeError('offline'));
    expect(await outlinesFromServer(CANVAS, [], paper, {})).toBeNull();
  });

  it('bounds both requests by one deadline', async () => {
    mocks.fetch.mockResolvedValueOnce(granted()).mockResolvedValueOnce(traced([]));
    await outlinesFromServer(CANVAS, [], paper, {});
    const signals = mocks.fetch.mock.calls.map((call) => (call[1] as RequestInit).signal);
    expect(signals[0]).toBeInstanceOf(AbortSignal);
    expect(signals[1]).toBe(signals[0]);
  });
});
