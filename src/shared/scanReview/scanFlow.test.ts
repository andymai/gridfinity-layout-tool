import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type * as ScanTrace from '@/shared/scanTrace';
import { err, ok } from '@/core/result';
import type { SceneReference, SceneShape, SceneTrace } from '@/shared/scanTrace';
import { rulerReference, toolLengthReference } from '@/shared/scanTrace';
import {
  MAX_AUTO_REFINE,
  forgetModelAnswer,
  modelRefused,
  modelScaleFor,
  modelSceneFor,
  sharpenForQuestion,
  sharpenOnServer,
  svgFromCleaned,
  svgFromShapes,
  traceAll,
  traceTap,
  visibleShapes,
  withoutShape,
} from './scanFlow';

const mockSegment = vi.fn();
const mockTrace = vi.fn();
const mockTraceSegmented = vi.fn();
const mockServer = vi.fn();
const mockDetect = vi.fn();
const mockAllowed = vi.fn();
const consent = vi.hoisted(() => ({
  ai: false,
  setRest: vi.fn(),
  markUnreachable: vi.fn(),
  rest: null as { reason: string; until: number; pay?: { left: number; onSale: boolean } } | null,
}));
const mockModel = vi.hoisted(() => vi.fn());

vi.mock('./serverTraceConsent', () => ({
  serverTraceAllowed: (credits?: number) => mockAllowed(credits),
  aiTraceOn: () => consent.ai,
  setRest: consent.setRest,
  activeRest: () => consent.rest,
  markUnreachable: consent.markUnreachable,
}));
vi.mock('./modelTrace', () => ({ traceWithModel: mockModel }));

vi.mock('./serverTrace', () => ({
  outlinesFromServer: (...args: unknown[]) => mockServer(...args),
}));

vi.mock('@/shared/scanTrace', async (importOriginal) => ({
  ...(await importOriginal<typeof ScanTrace>()),
  segmentAt: (...args: unknown[]) => mockSegment(...args),
  traceScene: (...args: unknown[]) => mockTrace(...args),
  detectReference: (...args: unknown[]) => mockDetect(...args),
  traceSceneSegmented: (...args: unknown[]) => mockTraceSegmented(...args),
}));

const W = 100;
const H = 80;
const IMAGE = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) };
const CANVAS = {} as HTMLCanvasElement;
const EMPTY = { width: W, height: H, data: new Float32Array(W * H) };

const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

const box = (x0: number, y0: number, x1: number, y1: number): SceneShape => {
  const points = [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  return { imagePoints: points, outputPoints: points };
};

const card = (x: number) => ({
  corners: [
    { x, y: 60 },
    { x: x + 20, y: 60 },
    { x: x + 20, y: 75 },
    { x, y: 75 },
  ] as const,
  fitness: 1,
});

const scene = (shapes: SceneShape[], cardAt = 0): SceneTrace => ({
  shapes,
  units: 'mm',
  card: card(cardAt),
  grid: null,
  reference: { kind: 'card', card: card(cardAt) },
});

beforeEach(() => {
  vi.clearAllMocks();
  mockSegment.mockResolvedValue(EMPTY);
  mockServer.mockResolvedValue(null);
  mockAllowed.mockResolvedValue(true);
  mockDetect.mockReturnValue(null);
});

describe('sharpenForQuestion', () => {
  const canvas = { width: 60, height: 60 } as HTMLCanvasElement;
  const image = { width: 60, height: 60, data: new Uint8ClampedArray(60 * 60 * 4) };
  const ask = { canvas, image, hints: [], reference: null, foundByItself: true, options: {} };
  const question = { photo: 'QVNLRUQ=', ticket: { turn: 'turn-1' } };
  const contour = [
    { x: 4, y: 4 },
    { x: 31, y: 4 },
    { x: 31, y: 41 },
    { x: 4, y: 41 },
  ];

  beforeEach(() => {
    mockModel.mockReset();
    consent.setRest.mockClear();
  });

  it('makes the scene of what the model drew for the question, and sends its ticket', async () => {
    mockModel.mockResolvedValue(
      ok({
        traceId: 't',
        outlines: [{ name: 'Chisel', contour, holes: [] }],
        scale: null,
        credits: 0,
      })
    );
    const stop = new AbortController().signal;
    const scene = await sharpenForQuestion(ask, question, stop);
    expect(typeof scene === 'object' && scene?.shapes).toHaveLength(1);
    expect(mockModel).toHaveBeenCalledWith(
      canvas,
      expect.objectContaining({ question, signal: stop })
    );
    expect(mockModel.mock.calls[0][1]).not.toHaveProperty('credits');
  });

  it('says none for a photo with no tool, and nothing for a trace that failed or was stopped', async () => {
    mockModel.mockResolvedValue(ok({ traceId: 't', outlines: [], scale: null, credits: 0 }));
    expect(await sharpenForQuestion(ask, question)).toBe('none');
    mockModel.mockResolvedValue(err({ code: 'failed' }));
    expect(await sharpenForQuestion(ask, question)).toBeNull();
    mockModel.mockRejectedValue(new DOMException('Aborted', 'AbortError'));
    expect(await sharpenForQuestion(ask, question)).toBeNull();
  });

  it('says that the budget rests, and leaves the scan window with no rest of its own', async () => {
    for (const code of ['resting', 'dailyLimit'] as const) {
      mockModel.mockResolvedValue(err({ code, backAt: 5_000, credits: null }));
      expect(await sharpenForQuestion(ask, question)).toBe('resting');
    }
    expect(consent.setRest).not.toHaveBeenCalled();
  });

  it('says so when the question had its trace already', async () => {
    mockModel.mockResolvedValue(err({ code: 'used' }));
    expect(await sharpenForQuestion(ask, question)).toBe('used');
  });
});

describe('sharpenOnServer with the AI trace', () => {
  const input = {
    canvas: CANVAS,
    image: IMAGE,
    hints: [],
    reference: null,
    foundByItself: false,
    options: {},
  };
  const tool = { name: 'Chisel', contour: rect(4, 4, 31, 41), holes: [] };

  beforeEach(() => {
    consent.ai = true;
    consent.setRest.mockClear();
    consent.markUnreachable.mockClear();
    mockModel.mockReset();
    consent.rest = null;
    consent.setRest.mockClear();
  });
  afterEach(() => {
    consent.ai = false;
  });

  it('sends no photo that the reader did not click for', async () => {
    expect(await sharpenOnServer(input)).toBeNull();
    expect(mockModel).not.toHaveBeenCalled();
    expect(mockServer).not.toHaveBeenCalled();
  });

  it("makes the scene of the model's outlines on a click", async () => {
    mockModel.mockResolvedValue(ok({ traceId: 't', outlines: [tool], scale: null, credits: 0 }));
    const onStep = vi.fn();
    const signal = new AbortController().signal;

    const scene = await sharpenOnServer(input, onStep, signal, true);

    expect(mockModel).toHaveBeenCalledWith(CANVAS, expect.objectContaining({ signal }));
    expect(onStep).toHaveBeenCalledWith({ kind: 'starting' });
    expect(scene === 'none' || scene === null ? 0 : scene.shapes.length).toBe(1);
    expect(mockServer).not.toHaveBeenCalled();
  });

  it('keeps only the tools inside the region that the reader drew', async () => {
    const far = { name: 'Far', contour: rect(49, 4, 91, 41), holes: [] };
    mockModel.mockResolvedValue(
      ok({ traceId: 't', outlines: [tool, far], scale: null, credits: 0 })
    );
    const region = rect(0, 0, 40, 45);

    const scene = await sharpenOnServer(
      { ...input, options: { region } },
      undefined,
      undefined,
      true
    );

    expect(scene === 'none' || scene === null ? 0 : scene.shapes.length).toBe(1);
  });

  it('makes the scene with the search that is on screen when the answer comes', async () => {
    const far = { name: 'Far', contour: rect(49, 4, 91, 41), holes: [] };
    mockModel.mockResolvedValue(
      ok({ traceId: 't', outlines: [tool, far], scale: null, credits: 0 })
    );
    const latest = () => ({ ...input, options: { region: rect(45, 0, 95, 45) } });

    const scene = await sharpenOnServer(input, undefined, undefined, true, latest);

    expect(scene === 'none' || scene === null ? 0 : scene.shapes.length).toBe(1);
  });

  it('keeps the answer of a photo for its later searches, and of no other photo', async () => {
    const far = { name: 'Far', contour: rect(49, 4, 91, 41), holes: [] };
    mockModel.mockResolvedValue(
      ok({ traceId: 't', outlines: [tool, far], scale: null, credits: 0 })
    );
    const sized = (): HTMLCanvasElement => ({ width: 100, height: 50 }) as HTMLCanvasElement;
    const photo = { ...input, canvas: sized() };
    expect(modelSceneFor(photo)).toBeNull();
    await sharpenOnServer(photo, undefined, undefined, true);
    mockModel.mockClear();

    const both = modelSceneFor(photo);
    expect(both === 'none' || both === null ? 0 : both.shapes.length).toBe(2);
    const one = modelSceneFor({ ...photo, options: { region: rect(45, 0, 95, 45) } });
    expect(one === 'none' || one === null ? 0 : one.shapes.length).toBe(1);
    expect(modelSceneFor({ ...photo, options: { region: rect(0, 46, 10, 49) } })).toBe('none');
    expect(mockModel).not.toHaveBeenCalled();

    expect(modelSceneFor({ ...photo, canvas: sized() })).toBeNull();

    forgetModelAnswer(photo);
    expect(modelSceneFor(photo)).toBeNull();
  });

  it('keeps with the rest what a credit can do: the account has some and they pay now', async () => {
    const credits = { onSale: true, left: 4, open: true };
    mockModel.mockResolvedValue(err({ code: 'dailyLimit', backAt: 5_000, credits }));
    await sharpenOnServer(input, undefined, undefined, true);
    expect(consent.setRest).toHaveBeenLastCalledWith({
      reason: 'own',
      until: 5_000,
      pay: { left: 4, onSale: true },
    });

    const closed = { ...credits, open: false };
    mockModel.mockResolvedValue(err({ code: 'resting', backAt: 7_000, credits: closed }));
    await sharpenOnServer(input, undefined, undefined, true);
    expect(consent.setRest).toHaveBeenLastCalledWith({ reason: 'full', until: 7_000 });
  });

  it('sends the credits that the reader agreed to, and takes them from what the rest shows', async () => {
    consent.rest = { reason: 'own', until: 5_000, pay: { left: 4, onSale: true } };
    mockModel.mockResolvedValue(ok({ traceId: 't', outlines: [tool], scale: null, credits: 1 }));

    await sharpenOnServer(input, undefined, undefined, true, undefined, 1);

    // The rest holds a free trace, so the check must know that this one is paid for.
    expect(mockAllowed).toHaveBeenLastCalledWith(1);
    expect(mockModel).toHaveBeenCalledWith(input.canvas, expect.objectContaining({ credits: 1 }));
    expect(consent.setRest).toHaveBeenLastCalledWith({
      reason: 'own',
      until: 5_000,
      pay: { left: 3, onSale: true },
    });
  });

  it('sends no credits for a trace that the reader did not agree to pay for', async () => {
    mockModel.mockResolvedValue(ok({ traceId: 't', outlines: [tool], scale: null, credits: 0 }));
    await sharpenOnServer(input, undefined, undefined, true);
    expect(mockModel.mock.calls[0][1]).not.toHaveProperty('credits');
    expect(consent.setRest).not.toHaveBeenCalled();
  });

  it('takes what the server charged from the balance, and not the price agreed', async () => {
    consent.rest = { reason: 'own', until: 5_000, pay: { left: 4, onSale: true } };
    mockModel.mockResolvedValue(ok({ traceId: 't', outlines: [tool], scale: null, credits: 0 }));
    await sharpenOnServer(input, undefined, undefined, true, undefined, 1);
    expect(consent.setRest).not.toHaveBeenCalled();

    mockModel.mockResolvedValue(ok({ traceId: 't', outlines: [tool], scale: null, credits: 2 }));
    await sharpenOnServer(input, undefined, undefined, true, undefined, 1);
    expect(consent.setRest).toHaveBeenLastCalledWith(
      expect.objectContaining({ pay: { left: 2, onSale: true } })
    );
  });

  it('takes the credit of a trace that failed after its charge from the balance', async () => {
    consent.rest = { reason: 'own', until: 5_000, pay: { left: 3, onSale: true } };
    mockModel.mockResolvedValue(err({ code: 'failed', charged: 1 }));
    expect(await sharpenOnServer(input, undefined, undefined, true, undefined, 1)).toBeNull();
    expect(consent.setRest).toHaveBeenLastCalledWith(
      expect.objectContaining({ pay: { left: 2, onSale: true } })
    );

    consent.setRest.mockClear();
    mockModel.mockResolvedValue(err({ code: 'failed' }));
    await sharpenOnServer(input, undefined, undefined, true, undefined, 1);
    expect(consent.setRest).not.toHaveBeenCalled();
  });

  it('offers nothing about credits after a refusal that says they do not pay, or says nothing', async () => {
    consent.rest = { reason: 'own', until: 5_000, pay: { left: 1, onSale: true } };
    const closed = { onSale: true, left: 0, open: false };
    mockModel.mockResolvedValue(err({ code: 'noCredits', credits: closed }));
    await sharpenOnServer(input, undefined, undefined, true, undefined, 1);
    expect(consent.setRest).toHaveBeenLastCalledWith({ reason: 'own', until: 5_000 });

    mockModel.mockResolvedValue(err({ code: 'noCredits', credits: null }));
    await sharpenOnServer(input, undefined, undefined, true, undefined, 1);
    expect(consent.setRest).toHaveBeenLastCalledWith({ reason: 'own', until: 5_000 });
  });

  it('says whether the server refused the trace of a photo, or the trace failed', async () => {
    mockModel.mockResolvedValue(err({ code: 'noCredits', credits: null }));
    await sharpenOnServer(input, undefined, undefined, true, undefined, 1);
    expect(modelRefused(input.canvas)).toBe(true);

    mockModel.mockResolvedValue(err({ code: 'failed', charged: 1 }));
    await sharpenOnServer(input, undefined, undefined, true, undefined, 1);
    expect(modelRefused(input.canvas)).toBe(false);

    mockModel.mockResolvedValue(err({ code: 'dailyLimit', backAt: null, credits: null }));
    await sharpenOnServer(input, undefined, undefined, true);
    expect(modelRefused(input.canvas)).toBe(true);
  });

  it('shows an account with too few credits what it has', async () => {
    consent.rest = { reason: 'own', until: 5_000, pay: { left: 1, onSale: true } };
    const credits = { onSale: true, left: 0, open: true };
    mockModel.mockResolvedValue(err({ code: 'noCredits', credits }));

    expect(await sharpenOnServer(input, undefined, undefined, true, undefined, 1)).toBeNull();

    expect(consent.setRest).toHaveBeenLastCalledWith({
      reason: 'own',
      until: 5_000,
      pay: { left: 0, onSale: true },
    });
  });

  it('keeps the tape that the model read with the answer of its photo', async () => {
    const scale = { a: { x: 1, y: 2 }, b: { x: 80, y: 2 }, lengthMm: 100 };
    const sized = (): HTMLCanvasElement => ({ width: 100, height: 50 }) as HTMLCanvasElement;
    const photo = { ...input, canvas: sized() };
    expect(modelScaleFor(photo.canvas)).toBeNull();
    mockModel.mockResolvedValue(ok({ traceId: 't', outlines: [tool], scale, credits: 0 }));
    await sharpenOnServer(photo, undefined, undefined, true);

    expect(modelScaleFor(photo.canvas)).toEqual(scale);
    expect(modelScaleFor(sized())).toBeNull();
    forgetModelAnswer(photo);
    expect(modelScaleFor(photo.canvas)).toBeNull();
  });

  it('keeps the name that the model gave a tool on its shape', async () => {
    mockModel.mockResolvedValue(ok({ traceId: 't', outlines: [tool], scale: null, credits: 0 }));
    const scene = await sharpenOnServer(input, undefined, undefined, true);
    expect(scene === 'none' || scene === null ? [] : scene.shapes.map((s) => s.name)).toEqual([
      'Chisel',
    ]);
    const found = await sharpenOnServer(
      { ...input, foundByItself: true },
      undefined,
      undefined,
      true
    );
    expect(found === 'none' || found === null ? [] : found.shapes.map((s) => s.name)).toEqual([
      'Chisel',
    ]);
  });

  it('leaves an outline of the model where it lies, and does not even it out with its mirror', async () => {
    // A bar with one notch in its upper edge. Evened out with its mirror, the notch
    // gets shallower and the lower edge gets a bump under it.
    const bar = [
      ...[0, 40, 80, 120, 140].map((x) => ({ x: 40 + x, y: 100 })),
      { x: 180, y: 114 },
      { x: 200, y: 114 },
      ...[160, 200, 240, 280, 320].map((x) => ({ x: 60 + x, y: 100 })),
      ...[320, 280, 240, 200, 160, 120, 80, 40, 0].map((x) => ({ x: 40 + x, y: 160 })),
    ];
    const image = { width: 420, height: 260, data: new Uint8ClampedArray(420 * 260 * 4) };
    mockModel.mockResolvedValue(
      ok({
        traceId: 't',
        outlines: [{ name: '', contour: bar, holes: [] }],
        scale: null,
        credits: 0,
      })
    );
    const scene = await sharpenOnServer({ ...input, image }, undefined, undefined, true);
    const points = scene === 'none' || scene === null ? [] : scene.shapes[0].imagePoints;
    const lower = points.filter((p) => p.y > 150 && p.x > 60 && p.x < 340);
    expect(lower.length).toBeGreaterThan(0);
    const upper = points.filter((p) => p.y < 130).map((p) => p.y);
    expect(Math.max(...upper)).toBeGreaterThan(113);
    expect(Math.min(...lower.map((p) => p.y))).toBeGreaterThan(159);
  });

  it('says none for a photo the model found no tool in', async () => {
    mockModel.mockResolvedValue(ok({ traceId: 't', outlines: [], scale: null, credits: 0 }));
    expect(await sharpenOnServer(input, undefined, undefined, true)).toBe('none');
  });

  it('keeps a refusal that lasts as the rest of the trace', async () => {
    mockModel.mockResolvedValue(err({ code: 'dailyLimit', backAt: 5_000, credits: null }));
    expect(await sharpenOnServer(input, undefined, undefined, true)).toBeNull();
    expect(consent.setRest).toHaveBeenCalledWith({ reason: 'own', until: 5_000 });

    mockModel.mockResolvedValue(err({ code: 'resting', backAt: 7_000, credits: null }));
    await sharpenOnServer(input, undefined, undefined, true);
    expect(consent.setRest).toHaveBeenLastCalledWith({ reason: 'full', until: 7_000 });

    mockModel.mockResolvedValue(err({ code: 'off' }));
    await sharpenOnServer(input, undefined, undefined, true);
    expect(consent.markUnreachable).toHaveBeenCalledTimes(1);
  });

  it('gives null, and keeps no rest, for a trace that failed or that the reader stopped', async () => {
    mockModel.mockResolvedValue(err({ code: 'failed' }));
    expect(await sharpenOnServer(input, undefined, undefined, true)).toBeNull();
    mockModel.mockRejectedValue(new DOMException('Aborted', 'AbortError'));
    expect(await sharpenOnServer(input, undefined, undefined, true)).toBeNull();
    expect(consent.setRest).not.toHaveBeenCalled();
  });
});

describe('sharpenOnServer', () => {
  const sceneOf = (result: SceneTrace | 'none' | null): SceneTrace | null =>
    result === 'none' ? null : result;
  const served = [{ contour: rect(4, 4, 31, 41) }, { contour: rect(49, 4, 91, 41) }];
  const input = (
    reference: SceneReference | null,
    foundByItself: boolean,
    hints: SceneShape[] = []
  ) => ({ canvas: CANVAS, image: IMAGE, hints, reference, foundByItself, options: {} });

  it("sends the device's tools as hints and takes the service's in their place", async () => {
    const hints = [box(5, 5, 30, 40), box(50, 5, 90, 40)];
    const onStep = vi.fn();
    const signal = new AbortController().signal;
    mockServer.mockResolvedValue(served);

    const sharpened = sceneOf(await sharpenOnServer(input(null, false, hints), onStep, signal));

    expect(mockServer).toHaveBeenCalledWith(CANVAS, hints, null, {}, onStep, signal);
    expect(mockSegment).not.toHaveBeenCalled();
    expect(sharpened?.shapes).toHaveLength(2);
  });

  it('keeps a reference the reader set, and a card found by itself beside the tools', async () => {
    mockServer.mockResolvedValue(served);
    const settled: SceneReference = { kind: 'card', card: card(40) };
    expect(sceneOf(await sharpenOnServer(input(settled, false)))?.reference).toBe(settled);

    const own: SceneReference = { kind: 'card', card: card(0) };
    expect(sceneOf(await sharpenOnServer(input(own, true)))?.reference).toBe(own);
  });

  it('looks again for a card found by itself that a tool lies on', async () => {
    // A tool over the card; the blank test image holds no other card.
    mockServer.mockResolvedValue([{ contour: rect(0, 45, 60, 79) }]);

    const sharpened = sceneOf(await sharpenOnServer(input({ kind: 'card', card: card(0) }, true)));

    expect(sharpened?.reference).toBeNull();
    expect(sharpened?.shapes).toHaveLength(1);
  });

  it('gives null when the service cannot trace the photo', async () => {
    expect(await sharpenOnServer(input(null, true))).toBeNull();
  });

  it('says so when the service found no tool', async () => {
    mockServer.mockResolvedValue([]);
    expect(await sharpenOnServer(input(null, true))).toBe('none');
  });

  it('sends nothing without the reader allowing it', async () => {
    mockAllowed.mockResolvedValue(false);
    mockServer.mockResolvedValue([{ contour: rect(4, 4, 31, 41) }]);
    expect(await sharpenOnServer(input(null, true))).toBeNull();
    expect(mockServer).not.toHaveBeenCalled();
  });
});

describe('traceAll on the device', () => {
  it('never asks the service', async () => {
    mockTrace.mockReturnValue(ok(scene([box(5, 5, 30, 40)])));
    mockTraceSegmented.mockReturnValue(ok(scene([box(6, 6, 29, 39)])));

    const traced = await traceAll(CANVAS, IMAGE, {});

    expect(mockServer).not.toHaveBeenCalled();
    expect(mockSegment).toHaveBeenCalledTimes(1);
    expect(traced.ok && traced.value.canRefine).toBe(true);
  });
});

describe('traceAll', () => {
  it('stops asking the model once it fails, keeping the colour outlines', async () => {
    const found = scene([box(5, 5, 30, 40), box(50, 5, 90, 40)]);
    mockTrace.mockReturnValue(ok(found));
    mockSegment.mockRejectedValue(new Error('no model'));

    const traced = await traceAll(CANVAS, IMAGE, {});

    expect(traced).toEqual(ok({ scene: found, canRefine: false }));
    expect(mockSegment).toHaveBeenCalledTimes(1);
  });

  it('keeps the colour outlines when the model outlasts the limit', async () => {
    vi.useFakeTimers();
    try {
      const found = scene([box(5, 5, 30, 40)]);
      mockTrace.mockReturnValue(ok(found));
      mockSegment.mockReturnValue(new Promise(() => {}));

      const traced = traceAll(CANVAS, IMAGE, {}, undefined, 1000);
      await vi.advanceTimersByTimeAsync(1000);

      expect(await traced).toEqual(ok({ scene: found, canRefine: false }));
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives one limit to the whole trace, not one to each tool', async () => {
    vi.useFakeTimers();
    try {
      const found = scene([box(5, 5, 30, 40), box(50, 5, 90, 40), box(100, 5, 130, 40)]);
      mockTrace.mockReturnValue(ok(found));
      mockTraceSegmented.mockReturnValue(err({ code: 'NO_OBJECT', detail: '' }));
      // Each tool's answer takes 600 of the 1000 ms.
      mockSegment.mockImplementation(
        () => new Promise((resolve) => setTimeout(() => resolve({}), 600))
      );

      const traced = traceAll(CANVAS, IMAGE, {}, undefined, 1000);
      await vi.advanceTimersByTimeAsync(1000);

      expect(await traced).toEqual(ok({ scene: found, canRefine: false }));
      expect(mockSegment).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('says slow when the model outlasts the limit and nothing else found an outline', async () => {
    vi.useFakeTimers();
    try {
      mockTrace.mockReturnValue(err({ code: 'NO_OBJECT', detail: '' }));
      mockSegment.mockReturnValue(new Promise(() => {}));

      const traced = traceAll(CANVAS, IMAGE, {}, undefined, 1000);
      await vi.advanceTimersByTimeAsync(1000);

      expect(await traced).toEqual(err('slow'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks the model about at most a handful of tools', async () => {
    const many = Array.from({ length: MAX_AUTO_REFINE + 4 }, (_, i) =>
      box(i * 8, 5, i * 8 + 6, 40)
    );
    mockTrace.mockReturnValue(ok(scene(many)));
    mockTraceSegmented.mockReturnValue(ok(scene([box(0, 0, 1, 1)])));

    await traceAll(CANVAS, IMAGE, {});

    expect(mockSegment).toHaveBeenCalledTimes(MAX_AUTO_REFINE);
  });

  it('asks the model about the middle of a drawn region, and takes nothing outside it', async () => {
    const region = [
      { x: 60, y: 40 },
      { x: 100, y: 40 },
      { x: 100, y: 80 },
      { x: 60, y: 80 },
    ];
    mockTrace.mockReturnValue(err({ code: 'NO_OBJECT', detail: '' }));
    mockTraceSegmented.mockReturnValue(ok(scene([box(5, 5, 30, 30)])));

    const outside = await traceAll(CANVAS, IMAGE, { region }, null);

    expect(mockSegment).toHaveBeenCalledWith(CANVAS, { x: 0.8, y: 0.75 });
    expect(outside).toEqual(err('noObject'));

    mockTraceSegmented.mockReturnValue(ok(scene([box(65, 45, 95, 75)])));
    const inside = await traceAll(CANVAS, IMAGE, { region }, null);
    expect(inside.ok && inside.value.scene.shapes).toHaveLength(1);
  });

  it('keeps a thin shaft that the model left out of a handle it redrew', async () => {
    // The colour pass finds a screwdriver: a handle and a long thin shaft.
    const screwdriver = [
      { x: 10, y: 25 },
      { x: 45, y: 25 },
      { x: 45, y: 38 },
      { x: 95, y: 38 },
      { x: 95, y: 42 },
      { x: 45, y: 42 },
      { x: 45, y: 55 },
      { x: 10, y: 55 },
    ];
    mockTrace.mockReturnValue(ok(scene([{ imagePoints: screwdriver, outputPoints: screwdriver }])));
    // Seeded in the handle, the model draws the handle alone, a little inside.
    mockTraceSegmented.mockReturnValue(ok(scene([box(11, 26, 44, 54)])));

    const traced = await traceAll(CANVAS, IMAGE, {});

    expect(traced.ok).toBe(true);
    if (!traced.ok) return;
    const [tool] = traced.value.scene.shapes;
    const xs = tool.imagePoints.map((p) => p.x);
    // The shaft stays, and the handle keeps the model's edge.
    expect(Math.max(...xs)).toBeCloseTo(95, 0);
    expect(Math.min(...xs)).toBeCloseTo(11, 0);
    expect(traced.value.scene.shapes).toHaveLength(1);
  });

  it('keeps the shaft of a tool lying on a baseplate, over the reference itself', async () => {
    const screwdriver = [
      { x: 10, y: 25 },
      { x: 45, y: 25 },
      { x: 45, y: 38 },
      { x: 95, y: 38 },
      { x: 95, y: 42 },
      { x: 45, y: 42 },
      { x: 45, y: 55 },
      { x: 10, y: 55 },
    ];
    // One baseplate cell under the whole frame, so every tool lies over it.
    const cell = [
      { x: 0, y: 0 },
      { x: W, y: 0 },
      { x: W, y: H },
      { x: 0, y: H },
    ];
    const baseplate = {
      kind: 'baseplate',
      fit: { cells: [{ outline: cell }], homography: [1, 0, 0, 0, 1, 0, 0, 0, 1], rmsMm: 0 },
    } as unknown as SceneReference;
    const onPlate = (shapes: SceneShape[]): SceneTrace => ({
      shapes,
      units: 'mm',
      card: null,
      grid: null,
      reference: baseplate,
    });
    mockTrace.mockReturnValue(
      ok(onPlate([{ imagePoints: screwdriver, outputPoints: screwdriver }]))
    );
    mockTraceSegmented.mockReturnValue(ok(onPlate([box(11, 26, 44, 54)])));

    const traced = await traceAll(CANVAS, IMAGE, {});

    expect(traced.ok).toBe(true);
    if (!traced.ok) return;
    const [tool] = traced.value.scene.shapes;
    expect(Math.max(...tool.imagePoints.map((p) => p.x))).toBeCloseTo(95, 0);
    expect(Math.max(...tool.outputPoints.map((p) => p.x))).toBeCloseTo(95, 0);
  });

  it('joins nothing onto a redraw that grabbed a neighbour, which it still leaves out', async () => {
    // A long thin tool, and a redraw that crosses only its top.
    const found = scene([box(10, 10, 20, 75)]);
    mockTrace.mockReturnValue(ok(found));
    mockTraceSegmented.mockReturnValue(ok(scene([box(15, 10, 40, 30)])));

    const traced = await traceAll(CANVAS, IMAGE, {});

    expect(traced).toEqual(ok({ scene: found, canRefine: true }));
  });

  it('sizes the photo by a settled reference instead of looking for one', async () => {
    const ruler: SceneReference = {
      kind: 'ruler',
      ruler: { a: { x: 0, y: 0 }, b: { x: 50, y: 0 }, lengthMm: 20 },
    };
    mockTrace.mockReturnValue(err({ code: 'NO_OBJECT', detail: '' }));
    mockTraceSegmented.mockReturnValue(ok(scene([box(0, 0, 1, 1)])));

    await traceAll(CANVAS, IMAGE, {}, ruler);

    expect(mockTrace).toHaveBeenCalledWith(IMAGE, {}, ruler);
    expect(mockTraceSegmented).toHaveBeenCalledWith(IMAGE, EMPTY, {}, ruler);
  });
});

describe('traceTap', () => {
  it('re-sizes the kept outlines, not the photo, when the tap moves the card', async () => {
    // The colour pass took a card-shaped tool for the card, and traced the
    // real card as a tool; the user had already removed something else.
    const tool = box(50, 5, 90, 40);
    const realCard = box(71, 61, 89, 74);
    const before = scene([tool, realCard], 0);
    const tapped = scene([box(2, 58, 24, 77)], 70);
    mockTraceSegmented.mockReturnValue(ok(tapped));

    const next = await traceTap(CANVAS, IMAGE, before, { x: 0.1, y: 0.85 }, {});
    if (!next.ok) throw new Error('tap failed');

    expect(mockTrace).not.toHaveBeenCalled();
    expect(next.value.reference).toEqual(tapped.reference);
    expect(next.value.shapes.map((s) => s.imagePoints)).toEqual([
      tool.imagePoints,
      tapped.shapes[0].imagePoints,
    ]);
  });

  it('reports a model that cannot run instead of throwing', async () => {
    mockSegment.mockRejectedValue(new Error('no model'));
    const next = await traceTap(CANVAS, IMAGE, scene([box(5, 5, 30, 40)]), { x: 0.2, y: 0.2 }, {});
    expect(next).toEqual(err('modelFailed'));
  });

  it('keeps a reference the user set, whatever the tapped tool lies near', async () => {
    const ruler: SceneReference = {
      kind: 'ruler',
      ruler: { a: { x: 0, y: 0 }, b: { x: 50, y: 0 }, lengthMm: 20 },
    };
    const before = { ...scene([box(50, 5, 90, 40)]), card: null, reference: ruler };
    mockTraceSegmented.mockReturnValue(ok({ ...before, shapes: [box(5, 5, 30, 40)] }));

    const next = await traceTap(CANVAS, IMAGE, before, { x: 0.15, y: 0.25 }, {}, true);

    expect(mockTraceSegmented).toHaveBeenCalledWith(IMAGE, EMPTY, {}, ruler);
    expect(next.ok && next.value.reference).toBe(ruler);
  });

  it('keeps the scene’s reference when the tap agrees with it', async () => {
    const before = scene([box(50, 5, 90, 40)]);
    mockTraceSegmented.mockReturnValue(ok(scene([box(5, 5, 30, 40)])));

    const next = await traceTap(CANVAS, IMAGE, before, { x: 0.15, y: 0.25 }, {});

    expect(mockTrace).not.toHaveBeenCalled();
    expect(next.ok && next.value.shapes).toHaveLength(2);
  });
});

describe('svgFromCleaned', () => {
  const corner = (x: number, y: number) => ({
    x,
    y,
    handleIn: null,
    handleOut: null,
    symmetric: false,
  });

  it('writes a curved step as a cubic and a straight one as a line', () => {
    const path = [
      { ...corner(0, 0), handleOut: { dx: 5, dy: 0 } },
      { ...corner(10, 10), handleIn: { dx: 0, dy: -5 } },
      corner(0, 10),
    ];
    const svg = svgFromCleaned([{ path, holes: [] }]);
    expect(svg).toContain('d="M 0 0 C 5 0 10 5 10 10 L 0 10 Z"');
    expect(svg).toContain('data-scan-units="mm"');
  });

  it('writes islands as even-odd subpaths', () => {
    const square = (x0: number, x1: number) => [
      corner(x0, x0),
      corner(x1, x0),
      corner(x1, x1),
      corner(x0, x1),
    ];
    const svg = svgFromCleaned([{ path: square(0, 30), holes: [square(10, 20)] }]);
    expect(svg).toContain('fill-rule="evenodd"');
    expect(svg.match(/M /g)).toHaveLength(2);
  });
});

describe('svgFromCleaned names', () => {
  it('writes the name of a cleaned tool on its path', () => {
    const corner = (x: number, y: number) => ({
      x,
      y,
      handleIn: null,
      handleOut: null,
      symmetric: false,
    });
    const path = [corner(0, 0), corner(10, 0), corner(10, 10)];
    expect(
      svgFromCleaned([
        { path, holes: [], name: 'Pliers' },
        { path, holes: [] },
      ])
    ).toContain('<path data-scan-name="Pliers" d="');
  });
});

describe('svgFromShapes', () => {
  it('writes one path per tool in a shared frame', () => {
    const svg = svgFromShapes([box(10, 20, 40, 30), box(60, 20, 70, 50)], 'mm');
    expect(svg.match(/<path /g)).toHaveLength(2);
    expect(svg).toContain('viewBox="0 0 60 30"');
    expect(svg).toContain('data-scan-units="mm"');
  });

  it('writes the name of a tool on its path, and none on a tool without one', () => {
    const svg = svgFromShapes(
      [{ ...box(10, 20, 40, 30), name: 'Ice cream scoop' }, box(60, 20, 70, 50)],
      'mm'
    );
    expect(svg.match(/data-scan-name=/g)).toHaveLength(1);
    expect(svg).toContain('<path data-scan-name="Ice cream scoop" d="');
  });

  it('writes a name as plain words, so it can end no attribute and start none', () => {
    const svg = svgFromShapes(
      [{ ...box(0, 0, 5, 5), name: 'Clip" onload="x <b>&amp; javascript:1 href=y 8\u2033 wrench' }],
      'mm'
    );
    const name = /data-scan-name="([^"]*)"/.exec(svg)?.[1];
    expect(name).toBe('Clip onload x b amp javascript 1 href y 8 wrench');
    expect(svg.match(/"/g)).toHaveLength(
      (svgFromShapes([box(0, 0, 5, 5)], 'mm').match(/"/g) ?? []).length + 2
    );
  });

  it('writes no name that holds no letter or digit', () => {
    expect(svgFromShapes([{ ...box(0, 0, 5, 5), name: ' "<>= ' }], 'mm')).not.toContain(
      'data-scan-name'
    );
  });

  it('leaves an unscaled outline untagged', () => {
    expect(svgFromShapes([box(0, 0, 5, 5)], 'px')).not.toContain('data-scan-units');
  });

  it('names what in the photo sized a scaled outline', () => {
    const ruler = rulerReference({ x: 0, y: 0 }, { x: 200, y: 0 }, 100);
    expect(svgFromShapes([box(0, 0, 5, 5)], 'mm', false, ruler)).toContain(
      'data-scan-units="mm" data-scan-scale="ruler"'
    );
    expect(svgFromShapes([box(0, 0, 5, 5)], 'mm')).not.toContain('data-scan-scale');
    expect(svgFromShapes([box(0, 0, 5, 5)], 'px', false, ruler)).not.toContain('data-scan-scale');
  });

  it('names no scale for a length that the reader typed, which is not in the photo', () => {
    const typed = toolLengthReference(box(0, 0, 200, 40).imagePoints, 150);
    expect(typed?.kind).toBe('ruler');
    const svg = svgFromShapes([box(0, 0, 5, 5)], 'mm', false, typed);
    expect(svg).toContain('data-scan-units="mm"');
    expect(svg).not.toContain('data-scan-scale');
  });
});

describe('holes', () => {
  const ring: SceneShape = { ...box(0, 0, 40, 40), holes: [box(10, 10, 30, 30)] };
  const nut: SceneShape = { ...box(15, 15, 25, 25), inHole: true };

  it('leaves a tool lying in a hole out unless holes are kept', () => {
    expect(visibleShapes([ring, nut], false, 'px')).toEqual([ring]);
    expect(visibleShapes([ring, nut], true, 'px')).toEqual([ring, nut]);
  });

  // In millimetres a 20 mm hole stays and a 2 mm one goes.
  it('keeps only the holes wide enough to leave an island standing', () => {
    const withSlit: SceneShape = { ...ring, holes: [box(10, 10, 30, 30), box(32, 5, 34, 35)] };
    const [shown] = visibleShapes([withSlit], true, 'mm');
    expect(shown.holes).toEqual([box(10, 10, 30, 30)]);
  });

  // 1 mm across in a millimetre scene: too narrow to keep, so the tool in it
  // would be a pocket inside the pocket.
  it('hides a tool whose hole was too narrow to keep', () => {
    const slotted: SceneShape = { ...box(0, 0, 40, 40), holes: [box(10, 10, 11, 30)] };
    const pin: SceneShape = { ...box(10.2, 15, 10.8, 25), inHole: true };
    expect(visibleShapes([slotted, pin], true, 'mm')).toEqual([box(0, 0, 40, 40)]);
  });

  // A ring's wide hole holds a slotted tool, and a pin lies in the 1 mm slot.
  // Once the slot is filled in, the pin sits on the slotted tool's material,
  // however wide the ring's hole around both.
  it('hides a tool in a narrow hole of a tool that lies in a kept hole', () => {
    const outer: SceneShape = { ...box(0, 0, 80, 80), holes: [box(5, 5, 75, 75)] };
    const slotted: SceneShape = {
      ...box(10, 10, 50, 50),
      holes: [box(20, 20, 21, 40)],
      inHole: true,
    };
    const pin: SceneShape = { ...box(20.2, 25, 20.8, 35), inHole: true };
    const shown = visibleShapes([outer, slotted, pin], true, 'mm');
    expect(shown).toEqual([outer, { ...box(10, 10, 50, 50), inHole: true }]);
  });

  it('frees a tool from a hole once the ring around it is removed', () => {
    const other = box(50, 0, 60, 10);
    expect(withoutShape([ring, nut, other], ring)).toEqual([box(15, 15, 25, 25), other]);
    expect(withoutShape([ring, nut, other], other)).toEqual([ring, nut]);
  });

  it('writes a kept hole as an even-odd subpath of its tool', () => {
    const svg = svgFromShapes([ring], 'mm', true);
    expect(svg).toContain('fill-rule="evenodd"');
    expect(svg.match(/M/g)).toHaveLength(2);
  });

  it('leaves holes out of the outline when they are not kept', () => {
    const svg = svgFromShapes([ring], 'mm', false);
    expect(svg).not.toContain('fill-rule');
    expect(svg.match(/M/g)).toHaveLength(1);
  });
});
