import { describe, it, expect, vi } from 'vitest';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { MIN_CUTOUT_SIZE, rotatePoint, type StartRect } from '../geometry';
import { spacingRule } from '../spacingLimit';
import { handleResizeMove } from './resizeHandler';
import type { InteractionMode, ResizeHandle } from '../useCutoutInteraction';
import type {
  BinBounds,
  PointerMoveEvent,
  PreviewSetters,
  DeadZoneRef,
  GuideOptions,
  SpacingResizeRef,
} from './types';

type ResizingMode = Extract<InteractionMode, { type: 'resizing' }>;

function makeCutout(overrides: Partial<Cutout> = {}): Cutout {
  return {
    id: 'c-1',
    shape: 'rectangle',
    x: 0,
    y: 0,
    width: 20,
    depth: 20,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
    ...overrides,
  };
}

function makeMode(
  startRect: StartRect,
  handle: ResizeHandle = 'se',
  cutoutId = 'c-1'
): ResizingMode {
  return { type: 'resizing', cutoutId, handle, startRect };
}

const noopSnap = (n: number): number => n;

function makeSetters(): {
  setPreview: ReturnType<typeof vi.fn>;
  setActiveGuides: ReturnType<typeof vi.fn>;
  preview: Map<string, Partial<Cutout>> | null;
} {
  let preview: Map<string, Partial<Cutout>> | null = null;
  const setPreview = vi.fn((map: Map<string, Partial<Cutout>>) => {
    preview = map;
  });
  return {
    setPreview,
    setActiveGuides: vi.fn(),
    get preview() {
      return preview;
    },
  };
}

const NO_SHAPE_SNAP: GuideOptions = { zoom: 1e6, snapToShapes: false };

const NO_DEAD_ZONE: DeadZoneRef = { current: true };

describe('handleResizeMove joint-constraint clamping', () => {
  it('keeps x + width within binWidth when snap rounds width past the bin edge', () => {
    // 30mm snap step in a 20mm bin: any non-zero `snap(width)` rounds up to 30
    // — exceeding binWidth. With the old independent snap-then-clamp, x landed
    // at 0 with width=30 (overflow); the joint constraint must cap width to
    // (binWidth - x). noopSnap doesn't reproduce this because the failure
    // mode is specifically about snap rounding past the bin edge.
    const snapTo30 = (n: number): number => Math.ceil(n / 30) * 30;
    const cutout = makeCutout({ x: 5, y: 5, width: 5, depth: 5 });
    const bounds: BinBounds = {
      binWidth: 20,
      binDepth: 20,
      cellMask: undefined,
      maskCellSize: undefined,
    };
    const mode = makeMode({ x: 5, y: 5, width: 5, depth: 5 }, 'se');
    const event: PointerMoveEvent = { mmX: 15, mmY: 15, shiftKey: false, altKey: false };
    const setters = makeSetters();

    handleResizeMove(
      mode,
      event,
      [cutout],
      bounds,
      snapTo30,
      NO_DEAD_ZONE,
      setters as unknown as PreviewSetters,
      NO_SHAPE_SNAP
    );

    expect(setters.setPreview).toHaveBeenCalled();
    const patch = setters.preview?.get('c-1');
    expect(patch).toBeDefined();
    const x = patch!.x as number;
    const w = patch!.width as number;
    const y = patch!.y as number;
    const d = patch!.depth as number;
    expect(x + w).toBeLessThanOrEqual(bounds.binWidth);
    expect(y + d).toBeLessThanOrEqual(bounds.binDepth);
  });

  it('does not allow width to fall below MIN_CUTOUT_SIZE even after joint clamping', () => {
    const cutout = makeCutout({ x: 49.9, y: 49.9, width: 0.1, depth: 0.1 });
    const bounds: BinBounds = {
      binWidth: 50,
      binDepth: 50,
      cellMask: undefined,
      maskCellSize: undefined,
    };
    const mode = makeMode({ x: 49.9, y: 49.9, width: 0.1, depth: 0.1 }, 'se');
    const event: PointerMoveEvent = { mmX: 49.95, mmY: 49.95, shiftKey: false, altKey: false };
    const setters = makeSetters();

    handleResizeMove(
      mode,
      event,
      [cutout],
      bounds,
      noopSnap,
      NO_DEAD_ZONE,
      setters as unknown as PreviewSetters,
      NO_SHAPE_SNAP
    );

    const patch = setters.preview?.get('c-1');
    if (patch) {
      expect(patch.width as number).toBeGreaterThanOrEqual(MIN_CUTOUT_SIZE);
      expect(patch.depth as number).toBeGreaterThanOrEqual(MIN_CUTOUT_SIZE);
    }
  });
});

describe('handleResizeMove snapping onto shapes and the bin', () => {
  const SHAPES: GuideOptions = { zoom: 5, snapToShapes: true };
  const BIN: BinBounds = {
    binWidth: 100,
    binDepth: 80,
    cellMask: undefined,
    maskCellSize: undefined,
  };
  const toHalf = (n: number): number => Math.round(n * 2) / 2;
  const still = makeCutout({ id: 'still', x: 40.3, y: 10, width: 20, depth: 15 });

  function resize(
    rect: StartRect,
    handle: ResizeHandle,
    event: Partial<PointerMoveEvent> & { mmX: number; mmY: number },
    options: { guides?: GuideOptions; snap?: (n: number) => number; rotation?: number } = {}
  ) {
    const moving = makeCutout({ ...rect, rotation: options.rotation ?? 0 });
    const setters = makeSetters();
    handleResizeMove(
      makeMode(rect, handle),
      { shiftKey: false, altKey: false, ...event },
      [moving, still],
      BIN,
      options.snap ?? toHalf,
      NO_DEAD_ZONE,
      setters as unknown as PreviewSetters,
      options.guides ?? SHAPES
    );
    const guides = setters.setActiveGuides.mock.calls.at(-1)?.[0] as unknown;
    return { patch: setters.preview?.get('c-1'), guides };
  }

  const rect: StartRect = { x: 5, y: 30, width: 20, depth: 10 };

  it('pulls the edge it moves onto a shape edge, off the grid', () => {
    const { patch, guides } = resize(rect, 'e', { mmX: 39.6, mmY: 35 });
    expect(patch?.x).toBe(5);
    expect(patch?.width).toBeCloseTo(35.3, 9);
    expect(guides).toEqual([{ axis: 'x', position: 40.3, state: 'aligned' }]);
  });

  it('keeps to the grid with snapping off', () => {
    const { patch } = resize(rect, 'e', { mmX: 39.6, mmY: 35 }, { guides: NO_SHAPE_SNAP });
    expect(patch?.width).toBe(34.5);
  });

  it('skips the pull while Ctrl or Cmd is held', () => {
    const { patch } = resize(rect, 'e', { mmX: 39.6, mmY: 35, noSnap: true }, { snap: noopSnap });
    expect(patch?.width).toBeCloseTo(34.6, 9);
  });

  it('skips the pull while Shift keeps the aspect', () => {
    const { patch } = resize(rect, 'e', { mmX: 39.6, mmY: 35, shiftKey: true }, { snap: noopSnap });
    expect(patch?.width).toBeCloseTo(34.6, 9);
  });

  it('pulls a corner onto a target on each axis', () => {
    // The top edge comes 1 mm short of the bin's centre line at 40.
    const { patch, guides } = resize(rect, 'ne', { mmX: 39.6, mmY: 41 });
    expect(patch?.width).toBeCloseTo(35.3, 9);
    expect(patch?.depth).toBe(10);
    expect(guides).toEqual([
      { axis: 'x', position: 40.3, state: 'aligned' },
      { axis: 'y', position: 40, state: 'aligned' },
    ]);
  });

  it('marks a near line for the moving edge only', () => {
    // The left edge sits 1 mm from the wall but stays put, so it gets no line.
    const nearWall: StartRect = { x: 1, y: 30, width: 20, depth: 10 };
    const { patch, guides } = resize(nearWall, 'e', { mmX: 42, mmY: 35 });
    expect(patch?.width).toBe(41);
    expect(guides).toEqual([{ axis: 'x', position: 40.3, state: 'near' }]);
  });

  it('lines up both edges when Alt resizes about the centre', () => {
    // Centre at 20.15, so pulling the right edge onto 40.3 puts the left one on the wall.
    const centred: StartRect = { x: 10.15, y: 30, width: 20, depth: 10 };
    const { patch, guides } = resize(centred, 'e', { mmX: 39.6, mmY: 35, altKey: true });
    expect(patch?.x).toBeCloseTo(0, 9);
    expect(patch?.width).toBeCloseTo(40.3, 9);
    expect(guides).toEqual([
      { axis: 'x', position: 0, state: 'aligned' },
      { axis: 'x', position: 40.3, state: 'aligned' },
    ]);
  });

  it('neither pulls nor marks a turned shape', () => {
    const { guides } = resize(rect, 'e', { mmX: 39.6, mmY: 35 }, { rotation: 30 });
    expect(guides).toEqual([]);
  });
});

describe('handleResizeMove on a turned shape', () => {
  // Turned a quarter about (45, 25), this 30 x 10 box covers 40 to 50 across
  // a 50 mm bin, though its stored box runs from 30 to 60. The editor draws a
  // turn clockwise-positive.
  const turn = (x: number, y: number, cx: number, cy: number) => rotatePoint(x, y, cx, cy, -90);
  const start: StartRect = { x: 30, y: 20, width: 30, depth: 10 };
  const bounds: BinBounds = {
    binWidth: 50,
    binDepth: 50,
    cellMask: undefined,
    maskCellSize: undefined,
  };
  const half = (n: number): number => Math.round(n * 2) / 2;

  it('sizes it on the grid and keeps its far edge where it was', () => {
    const cutout = makeCutout({ ...start, rotation: 90 });
    const anchor = turn(60, 25, 45, 25);
    const cursor = turn(34.3, 25, 45, 25);
    const setters = makeSetters();
    handleResizeMove(
      makeMode(start, 'w'),
      { mmX: cursor.x, mmY: cursor.y },
      [cutout],
      bounds,
      half,
      NO_DEAD_ZONE,
      setters as unknown as PreviewSetters,
      NO_SHAPE_SNAP
    );
    const next = setters.preview?.get('c-1');
    expect(next?.width).toBe(25.5);
    expect(next?.depth).toBe(10);
    const x = next?.x ?? NaN;
    const y = next?.y ?? NaN;
    const far = turn(x + 25.5, y + 5, x + 25.5 / 2, y + 5);
    expect(far.x).toBeCloseTo(anchor.x, 9);
    expect(far.y).toBeCloseTo(anchor.y, 9);
  });

  it('stops a turned path by its outline, which reaches the wall later than its box', () => {
    const corner = (x: number, y: number) => ({
      x,
      y,
      handleIn: null,
      handleOut: null,
      symmetric: false,
    });
    const box: StartRect = { x: 10, y: 10, width: 20, depth: 20 };
    const diamond = makeCutout({
      ...box,
      rotation: 45,
      shape: 'path',
      path: [corner(20, 10), corner(30, 20), corner(20, 30), corner(10, 20)],
    });
    const widthFor = (cutout: Cutout): number => {
      const setters = makeSetters();
      handleResizeMove(
        makeMode(box, 'e'),
        { mmX: 200, mmY: -180 },
        [cutout],
        { ...bounds, binWidth: 40, binDepth: 40 },
        noopSnap,
        NO_DEAD_ZONE,
        setters as unknown as PreviewSetters,
        NO_SHAPE_SNAP
      );
      return setters.preview?.get('c-1')?.width ?? NaN;
    };
    expect(widthFor(diamond)).toBeGreaterThan(widthFor({ ...diamond, shape: 'rectangle' }) + 1);
  });
});

describe('handleResizeMove polygon-mask rejection', () => {
  // 2×2 mask, top-right cell empty: the notch is x ≥ 50, y ≥ 50.
  const L_MASK: BinBounds = {
    binWidth: 100,
    binDepth: 100,
    cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] },
    maskCellSize: { cellMmX: 50, cellMmY: 50 },
  };

  const squarePath = (x: number, y: number, size: number) =>
    [
      { x, y },
      { x: x + size, y },
      { x: x + size, y: y + size },
      { x, y: y + size },
    ].map((p) => ({ ...p, handleIn: null, handleOut: null, symmetric: false }));

  // The store scales a path's absolute points to the new box on commit, so the
  // fit has to be tested on the scaled outline.
  it('stops a path cutout from growing into the notch', () => {
    const cutout = makeCutout({
      shape: 'path',
      x: 5,
      y: 5,
      width: 20,
      depth: 20,
      path: squarePath(5, 5, 20),
    });
    const setters = makeSetters();

    handleResizeMove(
      makeMode({ x: 5, y: 5, width: 20, depth: 20 }, 'ne'),
      { mmX: 70, mmY: 70, shiftKey: false, altKey: false },
      [cutout],
      L_MASK,
      noopSnap,
      NO_DEAD_ZONE,
      setters as unknown as PreviewSetters,
      NO_SHAPE_SNAP
    );

    expect(setters.setPreview).not.toHaveBeenCalled();
  });

  it('lets a path cutout grow while it stays on filled cells', () => {
    const cutout = makeCutout({
      shape: 'path',
      x: 5,
      y: 5,
      width: 20,
      depth: 20,
      path: squarePath(5, 5, 20),
    });
    const setters = makeSetters();

    handleResizeMove(
      makeMode({ x: 5, y: 5, width: 20, depth: 20 }, 'ne'),
      { mmX: 45, mmY: 45, shiftKey: false, altKey: false },
      [cutout],
      L_MASK,
      noopSnap,
      NO_DEAD_ZONE,
      setters as unknown as PreviewSetters,
      NO_SHAPE_SNAP
    );

    expect(setters.preview?.get('c-1')).toMatchObject({ width: 40, depth: 40 });
  });
});

describe('handleResizeMove keep-apart stop', () => {
  const params: BinParams = {
    ...DEFAULT_BIN_PARAMS,
    style: 'solid',
    base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat', solid: true, stackingLip: false },
    wallThickness: 1.2,
    cutoutConfig: {
      ...DEFAULT_BIN_PARAMS.cutoutConfig,
      spacing: { keepApart: true, gapMm: 2, measureFrom: 'hole' },
    },
  };
  const bounds: BinBounds = {
    binWidth: 100,
    binDepth: 100,
    spacing: spacingRule(params, { width: 100, depth: 100 }),
  };
  const start = { x: 20, y: 20, width: 20, depth: 20 };
  const cutouts = [
    makeCutout({ ...start, chamferWidth: 0 }),
    makeCutout({ id: 'b', x: 45, y: 20, width: 20, depth: 20, chamferWidth: 0 }),
  ];

  function resize() {
    const mode = makeMode(start, 'e');
    const ref: SpacingResizeRef = { current: null };
    const setters = makeSetters();
    const to = (mmX: number, noSnap = false): number | undefined => {
      handleResizeMove(
        mode,
        { mmX, mmY: 30, noSnap },
        cutouts,
        bounds,
        noopSnap,
        NO_DEAD_ZONE,
        setters as unknown as PreviewSetters,
        NO_SHAPE_SNAP,
        ref
      );
      return setters.preview?.get('c-1')?.width;
    };
    return { to };
  }

  it('stops the moving side at the gap from a neighbour', () => {
    const { to } = resize();
    expect(to(42)).toBeCloseTo(22, 6);
    expect(to(50)).toBeCloseTo(23, 6);
  });

  it('holds the start ratio when Shift comes on after one side stopped', () => {
    const tall = [cutouts[0], makeCutout({ id: 'b', x: 45, y: 0, depth: 80, chamferWidth: 0 })];
    const mode = makeMode(start, 'ne');
    const ref: SpacingResizeRef = { current: null };
    const setters = makeSetters();
    const size = (shiftKey: boolean): (number | undefined)[] => {
      handleResizeMove(
        mode,
        { mmX: 50, mmY: 50, shiftKey },
        tall,
        bounds,
        noopSnap,
        NO_DEAD_ZONE,
        setters as unknown as PreviewSetters,
        NO_SHAPE_SNAP,
        ref
      );
      const rect = setters.preview?.get('c-1');
      return [rect?.width, rect?.depth];
    };
    expect(size(false)).toEqual([expect.closeTo(23, 3), expect.closeTo(30, 3)]);
    expect(size(true)).toEqual([expect.closeTo(23, 3), expect.closeTo(23, 3)]);
  });

  it('resizes from the fixed edge again when Alt comes off after a stop', () => {
    const tall = [cutouts[0], makeCutout({ id: 'b', x: 45, y: 0, depth: 80, chamferWidth: 0 })];
    const mode = makeMode(start, 'e');
    const ref: SpacingResizeRef = { current: null };
    const setters = makeSetters();
    const box = (altKey: boolean): number[] => {
      handleResizeMove(
        mode,
        { mmX: 50, mmY: 30, altKey },
        tall,
        bounds,
        noopSnap,
        NO_DEAD_ZONE,
        setters as unknown as PreviewSetters,
        NO_SHAPE_SNAP,
        ref
      );
      const rect = setters.preview?.get('c-1');
      return [rect?.x ?? NaN, rect?.width ?? NaN];
    };
    expect(box(true)).toEqual([expect.closeTo(17, 3), expect.closeTo(26, 3)]);
    expect(box(false)).toEqual([expect.closeTo(20, 3), expect.closeTo(23, 3)]);
  });

  it('lets Ctrl free the resize, then holds the size until it is clear again', () => {
    const { to } = resize();
    expect(to(45, true)).toBeCloseTo(25, 6);
    expect(to(46)).toBeCloseTo(25, 6);
    expect(to(42)).toBeCloseTo(22, 6);
  });
});
