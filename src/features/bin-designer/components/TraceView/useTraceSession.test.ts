import type * as Consent from '@/shared/scanReview/serverTraceConsent';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { err, isOk, ok } from '@/core/result';
import type * as ScanTrace from '@/shared/scanTrace';
import {
  paperReference,
  rulerReference,
  type SceneShape,
  type SceneTrace,
  type SoftMask,
} from '@/shared/scanTrace';
import type * as ScanFlow from '@/shared/scanReview/scanFlow';
import { useServerTrace } from '@/shared/scanReview/serverTraceConsent';
import type { SharpenInput } from '@/shared/scanReview';
import { useTraceSession } from './useTraceSession';

const W = 200;
const H = 100;
const IMAGE = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) };
const CANVAS = {} as HTMLCanvasElement;
const SOFT: SoftMask = { width: W, height: H, data: new Float32Array(W * H) };

const mockDecode = vi.fn();
const mockDetect = vi.fn();
const mockTrace = vi.fn();
const mockTraceSegmented = vi.fn();
const mockSegment = vi.fn();
const mockSharpen = vi.fn();
const mockKept = vi.fn();
const consent = vi.hoisted(() => ({ ai: false }));

vi.mock('@/shared/scanReview/scanFlow', async (importOriginal) => ({
  ...(await importOriginal<typeof ScanFlow>()),
  sharpenOnServer: (...args: unknown[]) => mockSharpen(...args),
  modelSceneFor: (...args: unknown[]) => mockKept(...args),
}));

vi.mock('@/shared/scanReview/serverTraceConsent', async (importOriginal) => {
  const real = await importOriginal<typeof Consent>();
  return {
    ...real,
    checkServerTraceDoor: () => {
      real.useServerTrace.setState({ door: consent.ai });
      return Promise.resolve(consent.ai);
    },
    serverTraceAllowed: () => Promise.resolve(consent.ai),
    serverTraceUnasked: () => Promise.resolve(false),
    serverTraceResting: () => Promise.resolve(null),
  };
});

vi.mock('@/shared/scanTrace', async (importOriginal) => ({
  ...(await importOriginal<typeof ScanTrace>()),
  decodeImageToCanvas: (...args: unknown[]) => mockDecode(...args),
  imageDataFromCanvas: () => IMAGE,
  detectReference: (...args: unknown[]) => mockDetect(...args),
  preloadSegmenter: () => {},
  traceScene: (...args: unknown[]) => mockTrace(...args),
  traceSceneSegmented: (...args: unknown[]) => mockTraceSegmented(...args),
  segmentAt: (...args: unknown[]) => mockSegment(...args),
}));

const box = (x0: number, y0: number, x1: number, y1: number): SceneShape => {
  const points = [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  return { imagePoints: points, outputPoints: points };
};

const TOOLS = [box(10, 10, 50, 40), box(100, 20, 150, 80)];
const SCENE: SceneTrace = { shapes: TOOLS, units: 'px', card: null, grid: null, reference: null };
const RULER = rulerReference({ x: 0, y: 0 }, { x: 100, y: 0 }, 50);
const MARKED = paperReference(
  [
    { x: 5, y: 5 },
    { x: 195, y: 5 },
    { x: 195, y: 95 },
    { x: 5, y: 95 },
  ],
  'a4',
  { width: W, height: H }
);
const PAPER = isOk(MARKED) ? MARKED.value : null;

const photo = () => new File(['x'], 'tools.jpg', { type: 'image/jpeg' });

async function loaded() {
  const hook = renderHook(() => useTraceSession());
  await act(() => hook.result.current.load(photo()));
  return hook;
}

const width = (shape: SceneShape) => {
  const xs = shape.outputPoints.map((p) => p.x);
  return Math.max(...xs) - Math.min(...xs);
};

beforeEach(() => {
  vi.clearAllMocks();
  URL.createObjectURL = vi.fn(() => 'blob:photo');
  URL.revokeObjectURL = vi.fn();
  mockDecode.mockResolvedValue(CANVAS);
  mockDetect.mockReturnValue(null);
  mockTrace.mockReturnValue(ok(SCENE));
  mockSegment.mockResolvedValue(SOFT);
  mockTraceSegmented.mockReturnValue(err({ code: 'NO_OBJECT', detail: '' }));
  consent.ai = false;
  useServerTrace.setState({ answer: null, door: null });
  mockKept.mockReturnValue(null);
  mockSharpen.mockResolvedValue(null);
});

describe('useTraceSession', () => {
  it('traces again by the sheet the user names, and by none when it is not paper', async () => {
    mockDetect.mockReturnValue(PAPER);
    const { result } = await loaded();
    expect(result.current.paper).toBeNull();

    mockDetect.mockReturnValue(null);
    act(() => result.current.setPaper('off'));
    await waitFor(() => expect(result.current.working).toBe(false));

    expect(mockDetect).toHaveBeenLastCalledWith(IMAGE, expect.objectContaining({ paper: 'off' }));
    expect(mockTrace).toHaveBeenLastCalledWith(
      IMAGE,
      expect.objectContaining({ paper: 'off' }),
      null
    );
    expect(result.current.paper).toBe('off');
    expect(result.current.manual).toBe(false);

    act(() => result.current.undo());
    expect(result.current.paper).toBeNull();
  });

  it('looks again without a card the reader rules out, and undo takes the card back', async () => {
    const corners = [
      { x: 60, y: 10 },
      { x: 146, y: 10 },
      { x: 146, y: 64 },
      { x: 60, y: 64 },
    ] as const;
    const card = { corners, fitness: 1 };
    const sizedByCard = { kind: 'card', card } as const;
    mockDetect.mockReturnValue(sizedByCard);
    mockTrace.mockReturnValue(ok({ ...SCENE, units: 'mm', card, reference: sizedByCard }));
    const { result } = await loaded();
    expect(mockDetect).toHaveBeenLastCalledWith(IMAGE, expect.objectContaining({ notCard: [] }));

    mockDetect.mockReturnValue(null);
    mockTrace.mockReturnValue(ok(SCENE));
    act(() => result.current.rejectCard());
    await waitFor(() => expect(result.current.working).toBe(false));
    expect(mockDetect).toHaveBeenLastCalledWith(
      IMAGE,
      expect.objectContaining({ notCard: [corners] })
    );
    expect(mockTrace).toHaveBeenLastCalledWith(
      IMAGE,
      expect.objectContaining({ notCard: [corners] }),
      null
    );
    expect(result.current.scene?.reference).toBeNull();

    act(() => result.current.undo());
    expect(result.current.scene?.reference).toEqual(sizedByCard);
    // The undone search forgets the card it ruled out, so the next one passes over it once.
    mockDetect.mockClear();
    act(() => result.current.rejectCard());
    await waitFor(() => expect(result.current.working).toBe(false));
    expect(mockDetect).toHaveBeenCalledWith(IMAGE, expect.objectContaining({ notCard: [corners] }));
  });

  it('forgets the word on the sheet when a new photo loads', async () => {
    const { result } = await loaded();
    act(() => result.current.setPaper('letter'));
    await waitFor(() => expect(result.current.working).toBe(false));
    expect(result.current.paper).toBe('letter');

    await act(() => result.current.load(photo()));
    expect(result.current.paper).toBeNull();
  });

  it('traces every tool against the photo’s own reference', async () => {
    mockDetect.mockReturnValue(RULER);
    const { result } = await loaded();

    expect(mockTrace).toHaveBeenCalledWith(IMAGE, expect.any(Object), RULER);
    expect(result.current.shapes).toHaveLength(2);
    expect(result.current.photo?.url).toBe('blob:photo');
  });

  it('adds nothing until the photo has a scale', async () => {
    const { result } = await loaded();
    expect(result.current.scene?.units).toBe('px');
    expect(result.current.traced()).toBeNull();
  });

  it('sizes the tools by a ruler without tracing them again', async () => {
    const { result } = await loaded();
    act(() => result.current.setScale(RULER));

    expect(mockTrace).toHaveBeenCalledTimes(1);
    expect(result.current.manual).toBe(true);
    expect(width(result.current.shapes[0])).toBeCloseTo(20);
    expect(result.current.traced()).toContain('data-scan-units="mm"');
  });

  it('keeps a removal through a ruler, and back to the photo’s reference', async () => {
    const { result } = await loaded();
    act(() => result.current.remove(0));
    act(() => result.current.setScale(RULER));
    act(() => result.current.setScale(null));

    expect(result.current.manual).toBe(false);
    expect(result.current.scene?.units).toBe('px');
    expect(result.current.shapes).toHaveLength(1);
  });

  it('looks for the tools again on marked paper', async () => {
    const { result } = await loaded();
    act(() => result.current.setScale(PAPER));

    await waitFor(() => expect(result.current.working).toBe(false));
    expect(mockTrace).toHaveBeenCalledTimes(2);
    expect(mockTrace).toHaveBeenLastCalledWith(IMAGE, expect.any(Object), PAPER);
    expect(result.current.manual).toBe(true);
  });

  it('looks only inside a drawn region', async () => {
    const { result } = await loaded();
    const region = [
      { x: 0, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 50 },
      { x: 0, y: 50 },
    ];
    mockTrace.mockReturnValue(ok({ ...SCENE, shapes: [TOOLS[0]] }));
    act(() => result.current.setRegion(region));

    await waitFor(() => expect(result.current.shapes).toHaveLength(1));
    expect(mockTrace).toHaveBeenLastCalledWith(IMAGE, expect.objectContaining({ region }), null);
    expect(result.current.canUndo).toBe(true);
  });

  it('removes the tool asked, and undoes it', async () => {
    const { result } = await loaded();
    act(() => result.current.remove(1));
    expect(result.current.shapes.map((s) => s.imagePoints)).toEqual([TOOLS[0].imagePoints]);

    act(() => result.current.undo());
    expect(result.current.shapes).toHaveLength(2);
  });

  it('drops a redraw that a newer trace overtook', async () => {
    const { result } = await loaded();
    let land: (mask: SoftMask) => void = () => {};
    mockSegment.mockReturnValueOnce(new Promise<SoftMask>((resolve) => (land = resolve)));
    mockTraceSegmented.mockReturnValue(ok({ ...SCENE, shapes: [box(0, 0, 190, 90)] }));

    act(() => result.current.tap({ x: 0.5, y: 0.5 }));
    mockTrace.mockReturnValue(ok({ ...SCENE, shapes: [TOOLS[1]] }));
    mockSegment.mockRejectedValue(new Error('no model'));
    act(() => result.current.commitSensitivity(30));
    await waitFor(() => expect(result.current.working).toBe(false));
    await act(async () => land(SOFT));

    expect(result.current.shapes.map((s) => s.imagePoints)).toEqual([TOOLS[1].imagePoints]);
    expect(result.current.sensitivity).toBe(30);
  });

  it('turns tapping off once the model cannot run', async () => {
    const { result } = await loaded();
    mockSegment.mockRejectedValue(new Error('no model'));
    act(() => result.current.tap({ x: 0.2, y: 0.2 }));

    await waitFor(() => expect(result.current.canRefine).toBe(false));
  });

  it('undoes a cleared ruler back to a scale a tap keeps', async () => {
    const { result } = await loaded();
    act(() => result.current.setScale(RULER));
    act(() => result.current.setScale(null));
    act(() => result.current.undo());
    expect(result.current.manual).toBe(true);

    act(() => result.current.tap({ x: 0.5, y: 0.5 }));
    await waitFor(() => expect(result.current.working).toBe(false));
    expect(mockTraceSegmented).toHaveBeenLastCalledWith(IMAGE, SOFT, expect.any(Object), RULER);
  });

  it('undoes a sensitivity change along with what it traced', async () => {
    const { result } = await loaded();
    act(() => result.current.setSensitivity(30));
    expect(result.current.sensitivity).toBe(30);
    act(() => result.current.commitSensitivity(30));
    await waitFor(() => expect(result.current.working).toBe(false));

    act(() => result.current.undo());
    expect(result.current.sensitivity).toBe(0);
  });

  it('frees the old photo when a replacement fails mid-redraw', async () => {
    const { result } = await loaded();
    mockSegment.mockReturnValueOnce(new Promise<SoftMask>(() => {}));
    act(() => result.current.tap({ x: 0.5, y: 0.5 }));
    expect(result.current.working).toBe(true);

    mockDecode.mockRejectedValueOnce(new Error('not an image'));
    await act(() => result.current.load(photo()));

    expect(result.current.failed).toBe(true);
    expect(result.current.working).toBe(false);
    expect(result.current.photo).not.toBeNull();
  });

  it('adds nothing while another photo loads', async () => {
    const { result } = await loaded();
    act(() => result.current.setScale(RULER));
    expect(result.current.traced()).not.toBeNull();

    let decoded: (canvas: HTMLCanvasElement) => void = () => {};
    mockDecode.mockReturnValueOnce(new Promise((resolve) => (decoded = resolve)));
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = result.current.load(photo());
    });
    expect(result.current.traced()).toBeNull();
    await act(async () => {
      decoded(CANVAS);
      await pending;
    });
  });

  it('makes no photo URL for a view closed mid-load', async () => {
    const { result, unmount } = renderHook(() => useTraceSession());
    let decoded: (canvas: HTMLCanvasElement) => void = () => {};
    mockDecode.mockReturnValueOnce(new Promise((resolve) => (decoded = resolve)));
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = result.current.load(photo());
    });
    unmount();
    decoded(CANVAS);
    await pending;

    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it('says so when the photo cannot be read', async () => {
    mockDecode.mockRejectedValue(new Error('not an image'));
    const { result } = renderHook(() => useTraceSession());
    await act(() => result.current.load(photo()));

    expect(result.current.failed).toBe(true);
    expect(result.current.photo).toBeNull();
  });
});

describe('useTraceSession with the AI trace', () => {
  const SERVED: SceneTrace = { ...SCENE, shapes: [box(12, 12, 48, 38)] };

  /** The server's run, held until the test lets it finish. */
  const held = () => {
    let finish: (scene: SceneTrace | null) => void = () => {};
    mockSharpen.mockImplementationOnce(
      () => new Promise<SceneTrace | null>((resolve) => (finish = resolve))
    );
    return (scene: SceneTrace | null) => act(async () => finish(scene));
  };

  beforeEach(() => {
    consent.ai = true;
    useServerTrace.setState({ answer: 'allowed' });
  });

  /** A loaded photo that the reader sent to the AI with a click. */
  const asked = async () => {
    const hook = await loaded();
    await act(async () => hook.result.current.askSharpen());
    expect(mockSharpen).toHaveBeenCalledTimes(1);
    return hook;
  };

  it("puts the server's trace in place of the device's, with the device's tools as hints", async () => {
    mockSharpen.mockResolvedValue(SERVED);
    const { result } = await asked();

    await waitFor(() => expect(result.current.fromServer).toBe(true));
    expect(result.current.scene?.shapes).toHaveLength(1);
    expect(mockSharpen).toHaveBeenCalledWith(
      expect.objectContaining({ hints: TOOLS, reference: null, foundByItself: true }),
      expect.any(Function),
      expect.any(AbortSignal),
      true,
      expect.any(Function),
      0
    );
    expect(result.current.canSwitch).toBe(true);
    expect(result.current.gained).toBe(-1);
  });

  it("keeps an edit made before the server's trace comes, with that trace on the other side", async () => {
    const finish = held();
    const { result } = await asked();
    act(() => result.current.remove(0));

    await finish(SERVED);

    expect(result.current.fromServer).toBe(false);
    expect(result.current.scene?.shapes).toHaveLength(1);
    expect(result.current.scene?.shapes[0]).toBe(TOOLS[1]);
    expect(result.current.canSwitch).toBe(true);
  });

  it("keeps each side's edits through a switch", async () => {
    const finish = held();
    const { result } = await asked();
    act(() => result.current.remove(0));
    await finish(SERVED);

    act(() => result.current.switchSide());
    expect(result.current.fromServer).toBe(true);
    expect(result.current.scene?.shapes).toEqual(SERVED.shapes);
    act(() => result.current.remove(0));
    expect(result.current.scene?.shapes).toHaveLength(0);

    act(() => result.current.switchSide());
    expect(result.current.fromServer).toBe(false);
    expect(result.current.scene?.shapes).toEqual([TOOLS[1]]);
    act(() => result.current.switchSide());
    expect(result.current.scene?.shapes).toHaveLength(0);
  });

  it('takes a sensitivity change as an edit on the device, which undo takes back', async () => {
    mockSharpen.mockResolvedValue(SERVED);
    const { result } = await asked();
    await waitFor(() => expect(result.current.fromServer).toBe(true));

    act(() => result.current.commitSensitivity(3));
    await waitFor(() => expect(result.current.working).toBe(false));

    expect(mockSharpen).toHaveBeenCalledTimes(1);
    expect(result.current.fromServer).toBe(false);
    expect(result.current.canSwitch).toBe(true);

    act(() => result.current.undo());
    expect(result.current.fromServer).toBe(true);
  });

  it('puts a server trace that waited on a failed tap in place once the tap ends', async () => {
    const finish = held();
    let segmented: (mask: unknown) => void = () => {};
    const { result } = await asked();
    mockSegment.mockImplementationOnce(() => new Promise((resolve) => (segmented = resolve)));
    act(() => result.current.tap({ x: 0.5, y: 0.5 }));
    expect(result.current.working).toBe(true);

    await finish(SERVED);
    expect(result.current.fromServer).toBe(false);

    // The model's redraw finds nothing, so the tap changes no tool.
    await act(async () => segmented(SOFT));
    await waitFor(() => expect(result.current.working).toBe(false));
    expect(result.current.fromServer).toBe(true);
    expect(result.current.scene?.shapes).toHaveLength(1);
  });

  it('undoes a new region back to the traces it replaced, the server trace too', async () => {
    mockSharpen.mockResolvedValueOnce(SERVED);
    const { result } = await asked();
    await waitFor(() => expect(result.current.fromServer).toBe(true));

    // A new search traces a new scene, as the device does.
    mockTrace.mockReturnValue(ok({ ...SCENE }));
    act(() =>
      result.current.setRegion([
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
      ])
    );
    await waitFor(() => expect(result.current.working).toBe(false));
    expect(result.current.fromServer).toBe(false);

    act(() => result.current.undo());

    expect(result.current.fromServer).toBe(true);
    expect(result.current.scene?.shapes).toHaveLength(1);
    expect(result.current.canSwitch).toBe(true);
    act(() => result.current.switchSide());
    expect(result.current.scene?.shapes).toEqual(TOOLS);
    act(() => result.current.switchSide());
    expect(result.current.fromServer).toBe(true);
    expect(result.current.scene?.shapes).toEqual(SERVED.shapes);
    // The status line shows that trace again, with the switch.
    expect(result.current.sharpen.stage).toBe('done');
  });

  it('keeps the server run through an undone scale', async () => {
    const finish = held();
    const { result } = await asked();

    act(() => result.current.setScale(RULER));
    act(() => result.current.undo());
    await finish(SERVED);

    expect(mockSharpen).toHaveBeenCalledTimes(1);
    expect(result.current.fromServer).toBe(true);
  });

  it('keeps the AI run through an undone region, for the search on screen again', async () => {
    const finish = held();
    const { result } = await asked();
    const latest = () => ((mockSharpen.mock.calls[0] as unknown[])[4] as () => SharpenInput)();
    mockTrace.mockReturnValue(ok({ ...SCENE }));
    const region = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ];
    act(() => result.current.setRegion(region));
    await waitFor(() => expect(result.current.working).toBe(false));
    expect(latest().options).toMatchObject({ region });

    act(() => result.current.undo());
    expect(latest()).toMatchObject({
      hints: TOOLS,
      options: expect.not.objectContaining({ region: expect.anything() }),
    });

    await finish(SERVED);
    expect(mockSharpen).toHaveBeenCalledTimes(1);
    expect(result.current.fromServer).toBe(true);
  });

  it('gives a drawn region the answer that the photo already has', async () => {
    mockSharpen.mockResolvedValue(SERVED);
    const { result } = await asked();
    await waitFor(() => expect(result.current.fromServer).toBe(true));

    const region = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ];
    const inside: SceneTrace = { ...SERVED, shapes: [box(14, 14, 46, 36)] };
    mockKept.mockReturnValue(inside);
    act(() => result.current.setRegion(region));

    await waitFor(() => expect(result.current.scene?.shapes).toEqual(inside.shapes));
    expect(result.current.fromServer).toBe(true);
    expect(mockKept).toHaveBeenLastCalledWith(
      expect.objectContaining({ options: expect.objectContaining({ region }) })
    );
    expect(mockSharpen).toHaveBeenCalledTimes(1);
  });
});
