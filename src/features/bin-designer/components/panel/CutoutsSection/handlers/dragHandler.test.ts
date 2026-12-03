import { describe, it, expect, vi } from 'vitest';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { handleDragMove } from './dragHandler';
import { spacingRule } from '../spacingLimit';
import { getRotatedBounds, type AlignmentGuide } from '../geometry';
import { applyCutoutPreview } from '../cutoutHelpers';
import { getCutoutOutline } from '../cutoutOutline';
import { pointsBounds } from '@/shared/utils/pointsBounds';
import type { InteractionMode } from '../useCutoutInteraction';
import type {
  BinBounds,
  PointerMoveEvent,
  PreviewSetters,
  DeadZoneRef,
  GuideOptions,
  SpacingDragRef,
} from './types';

type DraggingMode = Extract<InteractionMode, { type: 'dragging' }>;

function makeCutout(overrides: Partial<Cutout> = {}): Cutout {
  return {
    id: 'c-1',
    shape: 'rectangle',
    x: 10,
    y: 10,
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

/** A 100 × 10 mm bar traced lying at 45°, centred on (cx, cy). */
function diagonalBar(cx: number, cy: number): Cutout {
  const s = Math.SQRT1_2;
  const corner = (along: number, across: number) => ({
    x: cx + along * s - across * s,
    y: cy + along * s + across * s,
    handleIn: null,
    handleOut: null,
    symmetric: false,
  });
  const path = [corner(-50, -5), corner(50, -5), corner(50, 5), corner(-50, 5)];
  const xs = path.map((p) => p.x);
  const ys = path.map((p) => p.y);
  return makeCutout({
    shape: 'path',
    path,
    x: Math.min(...xs),
    y: Math.min(...ys),
    width: Math.max(...xs) - Math.min(...xs),
    depth: Math.max(...ys) - Math.min(...ys),
  });
}

function makeMode(
  startX: number,
  startY: number,
  offsets: Array<[string, number, number]>,
  anchorId: string = offsets[0][0]
): DraggingMode {
  return {
    type: 'dragging',
    startX,
    startY,
    anchorId,
    offsets: new Map(offsets.map(([id, dx, dy]) => [id, { dx, dy }])),
  };
}

const noopSnap = (n: number): number => n;
const NO_DEAD_ZONE: DeadZoneRef = { current: true };
/** No pull onto shapes, and a reach so short that only exact lines show. */
const NO_SHAPE_SNAP: GuideOptions = { zoom: 1e6, snapToShapes: false };

/** The lines among the last guides shown, without the equal-gap brackets. */
const lineGuides = (setters: { setActiveGuides: ReturnType<typeof vi.fn> }): AlignmentGuide[] =>
  (setters.setActiveGuides.mock.calls.at(-1)?.[0] as AlignmentGuide[]).filter(
    (g) => g.state !== 'gap'
  );

function makeSetters() {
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

describe('handleDragMove rotation-aware clamping', () => {
  it('clamps a rotated cutout by its rotated AABB, not its unrotated width', () => {
    // 20×20 square rotated 45° has a rotated AABB of ≈28.28×28.28; the
    // unrotated-width clamp would let x reach binWidth - 20 = 80, where the
    // rotated corner extends to 80 + 24.14 = 104.14, well past the bin.
    const cutout = makeCutout({ x: 10, y: 10, width: 20, depth: 20, rotation: 45 });
    const rb = getRotatedBounds(cutout);
    const overhangX = (rb.maxX - rb.minX - cutout.width) / 2;
    expect(overhangX).toBeGreaterThan(0);

    const bounds: BinBounds = {
      binWidth: 100,
      binDepth: 100,
      cellMask: undefined,
      maskCellSize: undefined,
    };
    // Drag far past the right edge — pre-fix, x clamped to 80; post-fix to 80 - overhangX.
    const mode = makeMode(10, 10, [['c-1', 0, 0]]);
    const event: PointerMoveEvent = { mmX: 500, mmY: 10, shiftKey: false, altKey: false };
    const setters = makeSetters();

    handleDragMove(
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
    expect(patch).toBeDefined();
    const x = patch!.x as number;
    // Rotated AABB right edge must stay within the bin
    expect(x + cutout.width + overhangX).toBeLessThanOrEqual(bounds.binWidth + 1e-9);
  });

  it('lets a long shape turned 90° reach the wall its long edge faces', () => {
    const cutout = makeCutout({ x: 45, y: 20, width: 10, depth: 60, rotation: 90 });
    const bounds: BinBounds = {
      binWidth: 100,
      binDepth: 100,
      cellMask: undefined,
      maskCellSize: undefined,
    };
    const mode = makeMode(50, 50, [['c-1', -5, -30]]);
    const setters = makeSetters();

    handleDragMove(
      mode,
      { mmX: 50, mmY: -200, shiftKey: false, altKey: false },
      [cutout],
      bounds,
      noopSnap,
      NO_DEAD_ZONE,
      setters as unknown as PreviewSetters,
      NO_SHAPE_SNAP
    );

    const moved = { ...cutout, ...setters.preview?.get('c-1') };
    expect(getRotatedBounds(moved).minY).toBeCloseTo(0, 9);
  });

  it('lets a straightened diagonal trace reach the wall, not its turned box', () => {
    // Turned 45° the bar lies flat (100 × 10), but its stored box is a 77.8 mm
    // square whose turned corners span 110 mm: measured by that box, the drag
    // stopped 50 mm above the wall.
    const cutout = { ...diagonalBar(100, 100), rotation: 45 };
    const bounds: BinBounds = {
      binWidth: 200,
      binDepth: 200,
      cellMask: undefined,
      maskCellSize: undefined,
    };
    const mode = makeMode(100, 100, [['c-1', cutout.x - 100, cutout.y - 100]]);
    const setters = makeSetters();

    handleDragMove(
      mode,
      { mmX: 100, mmY: -300, shiftKey: false, altKey: false },
      [cutout],
      bounds,
      noopSnap,
      NO_DEAD_ZONE,
      setters as unknown as PreviewSetters,
      NO_SHAPE_SNAP
    );

    const moved = applyCutoutPreview(cutout, setters.preview?.get('c-1') ?? {});
    const outline = pointsBounds((getCutoutOutline(moved) ?? []).flat());
    expect(outline.minY).toBeCloseTo(0, 6);
  });

  it('draws alignment guides from the turned outline', () => {
    const stationary = makeCutout({ id: 'still', x: 85, y: 80, width: 10, depth: 20 });
    const cutout = makeCutout({ x: 45, y: 20, width: 10, depth: 60, rotation: 90 });
    const bounds: BinBounds = {
      binWidth: 100,
      binDepth: 100,
      cellMask: undefined,
      maskCellSize: undefined,
    };
    const mode = makeMode(50, 50, [['c-1', -5, -30]]);
    const setters = makeSetters();

    handleDragMove(
      mode,
      { mmX: 50, mmY: 75, shiftKey: false, altKey: false },
      [cutout, stationary],
      bounds,
      noopSnap,
      NO_DEAD_ZONE,
      setters as unknown as PreviewSetters,
      NO_SHAPE_SNAP
    );

    expect(lineGuides(setters)).toEqual([
      { axis: 'x', position: 50, state: 'aligned' },
      { axis: 'y', position: 80, state: 'aligned' },
    ]);
  });

  it('draws alignment guides from where a dragged path is, not where it began', () => {
    const stationary = makeCutout({ id: 'still', x: 85, y: 80, width: 10, depth: 20 });
    const square = [
      [45, 20],
      [55, 20],
      [55, 30],
      [45, 30],
    ].map(([x, y]) => ({ x, y, handleIn: null, handleOut: null, symmetric: false }));
    const cutout = makeCutout({ shape: 'path', path: square, x: 45, y: 20, width: 10, depth: 10 });
    const bounds: BinBounds = {
      binWidth: 100,
      binDepth: 100,
      cellMask: undefined,
      maskCellSize: undefined,
    };
    const mode = makeMode(50, 25, [['c-1', -5, -5]]);
    const setters = makeSetters();

    handleDragMove(
      mode,
      { mmX: 50, mmY: 75, shiftKey: false, altKey: false },
      [cutout, stationary],
      bounds,
      noopSnap,
      NO_DEAD_ZONE,
      setters as unknown as PreviewSetters,
      NO_SHAPE_SNAP
    );

    expect(lineGuides(setters)).toEqual([
      { axis: 'x', position: 50, state: 'aligned' },
      { axis: 'y', position: 80, state: 'aligned' },
    ]);
  });

  it('unrotated cutouts still clamp to the full bin width', () => {
    const cutout = makeCutout({ x: 0, y: 0, width: 30, depth: 30, rotation: 0 });
    const bounds: BinBounds = {
      binWidth: 50,
      binDepth: 50,
      cellMask: undefined,
      maskCellSize: undefined,
    };
    const mode = makeMode(0, 0, [['c-1', 0, 0]]);
    const event: PointerMoveEvent = { mmX: 200, mmY: 0, shiftKey: false, altKey: false };
    const setters = makeSetters();

    handleDragMove(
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
    expect(patch?.x).toBe(bounds.binWidth - cutout.width);
  });
});

describe('handleDragMove with snapping on', () => {
  const halfMm = (n: number): number => Math.round(n * 2) / 2;
  const board: BinBounds = {
    binWidth: 100,
    binDepth: 100,
    cellMask: undefined,
    maskCellSize: undefined,
  };
  const drag = (
    cutouts: Cutout[],
    mode: DraggingMode,
    to: { mmX: number; mmY: number }
  ): Map<string, Partial<Cutout>> => {
    const setters = makeSetters();
    handleDragMove(
      mode,
      { ...to, shiftKey: false, altKey: false },
      cutouts,
      board,
      halfMm,
      NO_DEAD_ZONE,
      setters as unknown as PreviewSetters,
      NO_SHAPE_SNAP
    );
    return setters.preview ?? new Map();
  };

  it('lands the pressed shape on the grid and moves the rest by the same amount', () => {
    const a = makeCutout({ id: 'a', x: 10.2, y: 10, width: 10, depth: 10 });
    const b = makeCutout({ id: 'b', x: 30, y: 10, width: 10, depth: 10 });
    const mode = makeMode(
      35,
      15,
      [
        ['a', -24.8, -5],
        ['b', -5, -5],
      ],
      'b'
    );
    const preview = drag([a, b], mode, { mmX: 40.3, mmY: 15 });
    expect(preview.get('b')?.x).toBeCloseTo(35.5, 9);
    expect(preview.get('a')?.x).toBeCloseTo(15.7, 9);
  });

  it('keeps the spacing of a selection stopped by a wall', () => {
    const a = makeCutout({ id: 'a', x: 40, y: 20, width: 10, depth: 60.5, rotation: 90 });
    const b = makeCutout({ id: 'b', x: 70, y: 40, width: 10, depth: 10.5, rotation: 90 });
    const mode = makeMode(50, 50, [
      ['a', -10, -30],
      ['b', 20, -10],
    ]);
    const preview = drag([a, b], mode, { mmX: 50, mmY: 300 });
    const ay = preview.get('a')?.y as number;
    const by = preview.get('b')?.y as number;
    expect(by - ay).toBeCloseTo(20, 9);
    expect(getRotatedBounds({ ...a, y: ay }).maxY).toBeCloseTo(100, 9);
  });
});

describe('handleDragMove polygon-mask rejection', () => {
  // 2×2 mask, top-right cell empty — the notch is x ≥ 50, y ≥ 50.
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

  it('sticks a path cutout at the polygon edge instead of letting it slide into the notch', () => {
    // Path vertices are absolute; the drag commit translates them along with
    // x/y, so the candidate has to be tested at the dragged-to position.
    const cutout = makeCutout({
      shape: 'path',
      x: 5,
      y: 60,
      width: 20,
      depth: 20,
      path: squarePath(5, 60, 20),
    });
    const setters = makeSetters();

    handleDragMove(
      makeMode(5, 60, [['c-1', 0, 0]]),
      { mmX: 70, mmY: 60 },
      [cutout],
      L_MASK,
      noopSnap,
      NO_DEAD_ZONE,
      setters as unknown as PreviewSetters,
      NO_SHAPE_SNAP
    );

    expect(setters.setPreview).not.toHaveBeenCalled();
  });

  it('allows a path drag that stays on filled cells', () => {
    const cutout = makeCutout({
      shape: 'path',
      x: 5,
      y: 60,
      width: 20,
      depth: 20,
      path: squarePath(5, 60, 20),
    });
    const setters = makeSetters();

    handleDragMove(
      makeMode(5, 60, [['c-1', 0, 0]]),
      { mmX: 25, mmY: 60 },
      [cutout],
      L_MASK,
      noopSnap,
      NO_DEAD_ZONE,
      setters as unknown as PreviewSetters,
      NO_SHAPE_SNAP
    );

    expect(setters.preview?.get('c-1')?.x).toBe(25);
  });
});

describe('handleDragMove on an axis with no room', () => {
  // #4122: an imported outline is routinely deeper than the bin it lands in.
  // The board's own controls keep that state — W/H are `softMax` and the
  // off-board banner offers to grow the bin — so the shape has to stay
  // draggable while it waits to be dealt with.
  const OVERSIZED = { x: 0, y: 0, width: 20, depth: 60 };

  function dragOversized(dx: number, dy: number) {
    const cutout = makeCutout(OVERSIZED);
    const bounds: BinBounds = {
      binWidth: 100,
      binDepth: 40,
      cellMask: undefined,
      maskCellSize: undefined,
      meshAssets: undefined,
    };
    const setters = makeSetters();
    handleDragMove(
      makeMode(cutout.x, cutout.y, [[cutout.id, 0, 0]]),
      { mmX: cutout.x + dx, mmY: cutout.y + dy, shiftKey: false },
      [cutout],
      bounds,
      noopSnap,
      NO_DEAD_ZONE,
      setters as unknown as PreviewSetters,
      NO_SHAPE_SNAP
    );
    return setters.preview?.get(cutout.id);
  }

  it('still moves a cutout deeper than the board', () => {
    expect(dragOversized(0, 12)?.y).toBeCloseTo(12, 6);
    expect(dragOversized(0, -8)?.y).toBeCloseTo(-8, 6);
  });

  it('keeps clamping the axis that does have room', () => {
    expect(dragOversized(500, 5)?.x).toBeCloseTo(80, 6);
  });
});

describe('handleDragMove snapping onto shapes and the bin', () => {
  // A 150 mm board: its centre lines (75) sit far from every edge in play.
  const bounds: BinBounds = {
    binWidth: 150,
    binDepth: 150,
    cellMask: undefined,
    maskCellSize: undefined,
  };
  const still = makeCutout({ id: 'still', x: 63, y: 100, width: 10, depth: 10 });
  const moving = makeCutout({ x: 10, y: 10, width: 20, depth: 20 });

  /** Drags `moving` so its right edge lands 1.5 mm short of `still`'s left edge (63). */
  function dragNearStill(
    guides: GuideOptions,
    event: Partial<PointerMoveEvent> = {},
    snap: (n: number) => number = noopSnap
  ) {
    const setters = makeSetters();
    handleDragMove(
      makeMode(20, 20, [['c-1', -10, -10]]),
      { mmX: 51.5, mmY: 20, shiftKey: false, altKey: false, ...event },
      [moving, still],
      bounds,
      snap,
      NO_DEAD_ZONE,
      setters as unknown as PreviewSetters,
      guides
    );
    const guidesShown = setters.setActiveGuides.mock.calls.at(-1)?.[0] as unknown[];
    return { patch: setters.preview?.get('c-1'), guidesShown };
  }

  it('pulls an edge onto a shape edge in reach and marks the line', () => {
    // At zoom 2 the pull reaches 3 mm.
    const { patch, guidesShown } = dragNearStill({ zoom: 2, snapToShapes: true });
    expect(patch?.x).toBeCloseTo(43, 9);
    expect(guidesShown).toContainEqual({ axis: 'x', position: 63, state: 'aligned' });
  });

  it('shows a near line past the pull reach and leaves the shape where it is', () => {
    // At zoom 5 the pull reaches 1.2 mm and the line shows within 2.4 mm.
    const { patch, guidesShown } = dragNearStill({ zoom: 5, snapToShapes: true });
    expect(patch?.x).toBeCloseTo(41.5, 9);
    expect(guidesShown).toContainEqual({ axis: 'x', position: 63, state: 'near' });
  });

  it('pulls nothing onto shapes while snapping is off', () => {
    const { patch } = dragNearStill({ zoom: 2, snapToShapes: false });
    expect(patch?.x).toBeCloseTo(41.5, 9);
  });

  it('skips the grid and the shapes while Ctrl or Cmd is held', () => {
    const { patch } = dragNearStill({ zoom: 2, snapToShapes: true }, { noSnap: true }, Math.round);
    expect(patch?.x).toBeCloseTo(41.5, 9);
  });

  it('wins over the grid on the axis it pulls', () => {
    // The grid alone would put x on 42.
    const { patch } = dragNearStill({ zoom: 2, snapToShapes: true }, {}, Math.round);
    expect(patch?.x).toBeCloseTo(43, 9);
  });

  it('holds a Shift-locked axis still', () => {
    // Moving mostly along X locks Y. Y is 1 mm from a line (31) it would
    // otherwise pull onto.
    const below = makeCutout({ id: 'below', x: 120, y: 31, width: 10, depth: 10 });
    const setters = makeSetters();
    handleDragMove(
      makeMode(20, 20, [['c-1', -10, -10]]),
      { mmX: 51.5, mmY: 20.4, shiftKey: true, altKey: false },
      [moving, still, below],
      bounds,
      noopSnap,
      NO_DEAD_ZONE,
      setters as unknown as PreviewSetters,
      { zoom: 2, snapToShapes: true }
    );
    expect(setters.preview?.get('c-1')?.y).toBe(10);
  });

  it('reaches a shape edge that the grid steps past', () => {
    // A 5 mm grid puts the right edge on 60 or 65, and at zoom 6 the pull
    // reaches 1 mm, so only the cursor's own position (62.4) is in reach of 63.
    const toFive = (n: number): number => Math.round(n / 5) * 5;
    const { patch } = dragNearStill({ zoom: 6, snapToShapes: true }, { mmX: 52.4 }, toFive);
    expect(patch?.x).toBeCloseTo(43, 9);
  });

  it('holds an off-grid shape on its Shift-locked axis', () => {
    const offGrid = makeCutout({ x: 10, y: 10.3, width: 20, depth: 20 });
    const setters = makeSetters();
    handleDragMove(
      makeMode(20, 20, [['c-1', -10, -9.7]]),
      { mmX: 51.5, mmY: 20.2, shiftKey: true, altKey: false },
      [offGrid],
      bounds,
      Math.round,
      NO_DEAD_ZONE,
      setters as unknown as PreviewSetters,
      { zoom: 2, snapToShapes: false }
    );
    expect(setters.preview?.get('c-1')?.y).toBeCloseTo(10.3, 9);
  });

  it('lines a shape up with the bin centre', () => {
    const setters = makeSetters();
    handleDragMove(
      makeMode(20, 20, [['c-1', -10, -10]]),
      { mmX: 74, mmY: 20, shiftKey: false, altKey: false },
      [moving],
      bounds,
      noopSnap,
      NO_DEAD_ZONE,
      setters as unknown as PreviewSetters,
      { zoom: 2, snapToShapes: true }
    );
    // The centre lands at 74 + 1 = 75.
    expect(setters.preview?.get('c-1')?.x).toBeCloseTo(65, 9);
  });
});

describe('handleDragMove equal gaps', () => {
  const bounds: BinBounds = {
    binWidth: 150,
    binDepth: 150,
    cellMask: undefined,
    maskCellSize: undefined,
  };
  // Neighbours end at 20 and start at 70, so a 20 mm shape centres at 35.
  const left = makeCutout({ id: 'left', x: 10, y: 10, width: 10, depth: 20 });
  const right = makeCutout({ id: 'right', x: 70, y: 10, width: 10, depth: 20 });
  const moving = makeCutout({ x: 10, y: 10, width: 20, depth: 20 });

  function dragTo(mmX: number, guides: GuideOptions) {
    const setters = makeSetters();
    handleDragMove(
      makeMode(20, 20, [['c-1', -10, -10]]),
      { mmX, mmY: 20, shiftKey: false, altKey: false },
      [moving, left, right],
      bounds,
      noopSnap,
      NO_DEAD_ZONE,
      setters as unknown as PreviewSetters,
      guides
    );
    const guidesShown = setters.setActiveGuides.mock.calls.at(-1)?.[0] as unknown[];
    return { patch: setters.preview?.get('c-1'), guidesShown };
  }

  it('centres a shape between its neighbours and brackets both spaces', () => {
    // At zoom 5 the pull reaches 1.2 mm, and the shape lands 1 mm short at 36.
    const { patch, guidesShown } = dragTo(46, { zoom: 5, snapToShapes: true });
    expect(patch?.x).toBeCloseTo(35, 9);
    expect(guidesShown).toEqual(
      expect.arrayContaining([
        { axis: 'x', state: 'gap', from: 20, to: 35, at: 20 },
        { axis: 'x', state: 'gap', from: 55, to: 70, at: 20 },
      ])
    );
  });

  it('leaves the shape where it is with snapping off', () => {
    const { patch } = dragTo(46, { zoom: 5, snapToShapes: false });
    expect(patch?.x).toBeCloseTo(36, 9);
  });
});

describe('handleDragMove keep-apart stop', () => {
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
  // A 1 mm wide neighbour, so a pointer that jumps past it lands clear on the far side.
  const cutouts = [
    makeCutout({ id: 'a', x: 20, y: 20, chamferWidth: 0 }),
    makeCutout({ id: 'b', x: 45, y: 20, width: 1, chamferWidth: 0 }),
  ];

  function drag() {
    const mode = makeMode(30, 30, [['a', -10, -10]]);
    const ref: SpacingDragRef = { current: null };
    const setters = makeSetters();
    const to = (mmX: number, noSnap = false): number | undefined => {
      handleDragMove(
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
      return setters.preview?.get('a')?.x;
    };
    return { to };
  }

  it('stops at the gap, and stays there when the pointer jumps past the neighbour', () => {
    const { to } = drag();
    expect(to(32)).toBeCloseTo(22, 6);
    expect(to(40)).toBeCloseTo(23, 6);
    expect(to(70)).toBeCloseTo(23, 6);
  });

  it('lets Ctrl free the drag, then holds the cutout until it is clear again', () => {
    const { to } = drag();
    expect(to(35, true)).toBeCloseTo(25, 6);
    expect(to(36)).toBeCloseTo(25, 6);
    expect(to(31)).toBeCloseTo(21, 6);
  });
});
