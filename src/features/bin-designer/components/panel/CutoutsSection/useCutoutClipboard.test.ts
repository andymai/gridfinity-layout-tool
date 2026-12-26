import { useState } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { Cutout } from '@/features/bin-designer/types';
import { MAX_RAISED_SHAPES } from '@/features/bin-designer/types';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useToastStore } from '@/core/store/toast';
import { useCutoutClipboard } from './useCutoutClipboard';
import { PASTE_OFFSET } from './cutoutInteractionTypes';
import { translateCutout } from './cutoutHelpers';

vi.mock('@/shared/analytics/posthog', () => ({ trackEvent: vi.fn() }));

function cutout(overrides: Partial<Cutout> = {}): Cutout {
  return {
    id: 'a',
    shape: 'rectangle',
    x: 0,
    y: 0,
    width: 10,
    depth: 10,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
    ...overrides,
  };
}

/**
 * Drives the hook the way the editor does: `cutouts` and `selection` are owned
 * outside it, so a duplicate has to be reflected back before the next call.
 */
function harness(
  initial: Cutout[],
  capacity = Infinity,
  board?: Pick<Parameters<typeof useCutoutClipboard>[0], 'cellMask' | 'maskCellSize'> & {
    readonly binWidth: number;
    readonly binDepth: number;
  }
) {
  let cutouts = initial;
  let selection = new Set(initial.map((c) => c.id));
  const added: Cutout[] = [];

  const rendered = renderHook(
    (props: { cutouts: Cutout[]; selection: Set<string> }) =>
      useCutoutClipboard({
        cutouts: props.cutouts,
        selection: props.selection,
        setSelection: (sel) => {
          selection = new Set(sel);
        },
        onAdd: (c) => {
          // Mirrors the store: a target at its cap refuses the write and says so.
          if (added.length >= capacity) return false;
          added.push(c);
          cutouts = [...cutouts, c];
          return true;
        },
        binWidth: board?.binWidth ?? 500,
        binDepth: board?.binDepth ?? 500,
        cellMask: board?.cellMask,
        maskCellSize: board?.maskCellSize,
      }),
    { initialProps: { cutouts, selection } }
  );

  return {
    added,
    selection: () => selection,
    duplicate: () => {
      act(() => rendered.result.current.duplicateSelected());
      rendered.rerender({ cutouts, selection });
    },
    copy: () => act(() => rendered.result.current.copySelected()),
    paste: () => {
      act(() => void rendered.result.current.pasteFromClipboard());
      rendered.rerender({ cutouts, selection });
    },
    /** Simulate the user dragging the current selection somewhere. */
    moveSelection: (dx: number, dy: number) => {
      cutouts = cutouts.map((c) => (selection.has(c.id) ? translateCutout(c, dx, dy) : c));
      rendered.rerender({ cutouts, selection });
    },
    last: () => added[added.length - 1],
  };
}

describe('duplicate', () => {
  beforeEach(() => vi.clearAllMocks());

  it('offsets the first copy by the standard nudge', () => {
    const h = harness([cutout()]);

    h.duplicate();

    expect(h.last()).toMatchObject({ x: PASTE_OFFSET, y: PASTE_OFFSET });
  });

  it('keeps nudging when the copy is left where it landed', () => {
    const h = harness([cutout()]);

    h.duplicate();
    h.duplicate();

    expect(h.last()).toMatchObject({ x: PASTE_OFFSET * 2, y: PASTE_OFFSET * 2 });
  });
});

describe('step and repeat', () => {
  beforeEach(() => vi.clearAllMocks());

  it('repeats the placement once a copy has been moved deliberately', () => {
    const h = harness([cutout()]);

    h.duplicate(); // copy lands at (2, 2)
    h.moveSelection(28, -2); // user drags it to (30, 0)
    h.duplicate();

    expect(h.last()).toMatchObject({ x: 60, y: 0 });
  });

  it('keeps stepping for as long as the chain continues', () => {
    const h = harness([cutout()]);

    h.duplicate();
    h.moveSelection(28, -2); // step becomes (30, 0)
    h.duplicate();
    h.duplicate();

    expect(h.last()).toMatchObject({ x: 90, y: 0 });
  });

  it('re-aims from the newest copy, not from the original', () => {
    const h = harness([cutout()]);

    h.duplicate();
    h.moveSelection(28, -2); // first copy sits at (30, 0)
    h.duplicate(); // second copy lands at (60, 0)
    // Dragging the second copy to (20, 20) makes the placement delta from its
    // own source at (30, 0) equal to (-10, 20) — which is what repeats next.
    h.moveSelection(-40, 20);
    h.duplicate();

    expect(h.last()).toMatchObject({ x: 10, y: 40 });
  });

  it('starts over when the chain is broken by selecting something else', () => {
    const other = cutout({ id: 'other', x: 200, y: 200 });
    const h = harness([cutout(), other]);

    h.duplicate();
    h.moveSelection(28, -2);
    h.duplicate();

    // Both originals were selected the whole time, so this was never a
    // single-shape chain; the offset stays the plain nudge.
    expect(h.added).toHaveLength(4);
  });
});

describe('a copy at a wall', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useToastStore.setState({ toasts: [] });
  });

  const board = { binWidth: 81.1, binDepth: 81.1 };
  type Board = ReturnType<typeof harness>;
  const doors: [string, (h: Board) => void][] = [
    ['a duplicate', (h) => h.duplicate()],
    ['a paste', (h) => h.paste()],
  ];
  const messages = () => useToastStore.getState().toasts.map((toast) => toast.message);
  const span = (shapes: readonly Cutout[]) =>
    Math.max(...shapes.map((c) => c.x + c.width)) - Math.min(...shapes.map((c) => c.x));

  it.each(doors)('%s of a group flush with the wall keeps its size', (_name, add) => {
    const h = harness(
      [
        cutout({ id: 'handle', groupId: 'g', x: 25.1, y: 24, width: 44, depth: 8 }),
        cutout({ id: 'head', groupId: 'g', x: 67.1, y: 18, width: 14, depth: 20 }),
      ],
      Infinity,
      board
    );
    h.copy();

    add(h);

    expect(h.added).toHaveLength(2);
    expect(span(h.added)).toBeCloseTo(56, 9);
    expect(h.added.map((c) => c.y)).toEqual([26, 20]);
  });

  it('keeps the size of a group when step and repeat reaches the wall', () => {
    const h = harness(
      [
        cutout({ id: 'left', groupId: 'g', x: 1, y: 10 }),
        cutout({ id: 'right', groupId: 'g', x: 11, y: 10 }),
      ],
      Infinity,
      board
    );

    h.duplicate();
    h.moveSelection(25, -2);
    h.duplicate();
    h.duplicate();

    const copies = [0, 2, 4].map((i) => h.added.slice(i, i + 2));
    expect(copies.map(span)).toEqual([20, 20, 20].map((mm) => expect.closeTo(mm, 9)));
    expect(copies[2][0]).toMatchObject({ x: expect.closeTo(61.1, 9), y: 10 });
  });

  it.each(doors)('%s in the corner goes the other way', (_name, add) => {
    const h = harness([cutout({ x: 71.1, y: 71.1 })], Infinity, board);
    h.copy();

    add(h);
    add(h);

    const places = h.added.map((c) => c.x);
    expect(places).toEqual([expect.closeTo(69.1, 9), expect.closeTo(67.1, 9)]);
    expect(h.added.map((c) => c.y)).toEqual(places);
  });

  it.each(doors)('%s never hides under or over a copy that is there', (_name, add) => {
    const h = harness([cutout({ x: 66, y: 66 })], Infinity, board);
    h.copy();

    for (let i = 0; i < 12; i++) add(h);

    const places = [66, ...h.added.map((c) => c.x)].sort((a, b) => a - b);
    expect(places).toHaveLength(13);
    for (const [i, x] of places.slice(1).entries()) expect(x - places[i]).toBeGreaterThan(0.5);
  });

  it('pastes a shape in the corner where it was once the original is gone', () => {
    const onAdd = vi.fn(() => true);
    const { result, rerender } = renderHook(
      (props: { cutouts: Cutout[] }) =>
        useCutoutClipboard({
          cutouts: props.cutouts,
          selection: new Set(['a']),
          setSelection: () => {},
          onAdd,
          ...board,
        }),
      { initialProps: { cutouts: [cutout({ x: 71.1, y: 71.1 })] } }
    );
    act(() => result.current.copySelected());
    rerender({ cutouts: [] });

    act(() => void result.current.pasteFromClipboard());

    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ x: 71.1, y: 71.1 }));
  });

  it.each(doors)('%s of a shape that fills the board adds nothing and says so', (_name, add) => {
    const h = harness([cutout({ width: 81.1, depth: 81.1 })], Infinity, board);
    h.copy();
    useToastStore.setState({ toasts: [] });

    add(h);
    add(h);

    expect(h.added).toHaveLength(0);
    expect([...h.selection()]).toEqual(['a']);
    expect(messages()).toEqual([
      'No room for a copy here. Move or resize a shape, then try again.',
    ]);
  });
});

describe('a target at its cap', () => {
  beforeEach(() => vi.clearAllMocks());

  it('selects only the clones that were stored', () => {
    // Three shapes duplicated with room for two: the third is refused, and
    // selecting its id would leave the editor holding a shape that does not
    // exist — which the step chain then measures its next offset against.
    const h = harness([cutout({ id: 'a' }), cutout({ id: 'b' }), cutout({ id: 'c' })], 2);

    h.duplicate();

    expect(h.added).toHaveLength(2);
    expect(h.selection().size).toBe(2);
    expect([...h.selection()]).toEqual(h.added.map((c) => c.id));
  });

  it('selects nothing when there is no room at all', () => {
    const h = harness([cutout()], 0);

    h.duplicate();

    expect(h.added).toHaveLength(0);
    expect(h.selection().size).toBe(0);
  });
});

describe('the clip notice', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useToastStore.setState({ toasts: [] });
  });
  afterEach(() => {
    useDesignerStore.setState((s) => ({ ui: { ...s.ui, cutoutTarget: 'bin' } }));
  });

  it('names the raised cap when the raised board is full', () => {
    useDesignerStore.setState((s) => ({ ui: { ...s.ui, cutoutTarget: 'raised' } }));
    const h = harness([cutout()], 0);

    h.duplicate();

    const messages = useToastStore.getState().toasts.map((toast) => toast.message);
    expect(messages).toEqual([expect.stringContaining(String(MAX_RAISED_SHAPES))]);
    expect(messages[0]).toContain('raised shapes');
  });
});

describe('a masked board', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useToastStore.setState({ toasts: [] });
  });
  const errors = () =>
    useToastStore
      .getState()
      .toasts.filter((toast) => toast.type === 'error')
      .map((toast) => toast.message);

  // Three 20mm cells, the last one cut away.
  const mask = {
    cellMask: { cols: 3, rows: 1, cells: [1, 1, 0] as (0 | 1)[] },
    maskCellSize: { cellMmX: 20, cellMmY: 20 },
    binWidth: 60,
    binDepth: 20,
  };
  const at = (x: number, y: number) => ({
    x,
    y,
    handleIn: null,
    handleOut: null,
    symmetric: false,
  });

  // A path's points are absolute, so the check has to look at the copy where
  // it lands, not at the shape it was copied from.
  it('refuses a path copy that would land over a missing cell', () => {
    const square = cutout({
      shape: 'path',
      x: 2,
      y: 4,
      width: 6,
      depth: 6,
      path: [at(2, 4), at(8, 4), at(8, 10), at(2, 10)],
    });
    const h = harness([square], Infinity, mask);
    h.duplicate();
    h.moveSelection(20, 0);
    const before = h.added.length;

    // The chain repeats the 22mm step, onto the missing third cell.
    h.duplicate();

    expect(h.added).toHaveLength(before);
  });

  // The right edge of `edge` touches the missing cell, so a copy 2mm on is over it.
  const edge = cutout({ id: 'edge', x: 30, y: 4 });
  const inside = cutout({ id: 'inside', x: 4, y: 4 });
  type Board = ReturnType<typeof harness>;
  const doors: [string, (h: Board) => void][] = [
    ['a duplicate', (h) => h.duplicate()],
    ['a paste', (h) => h.paste()],
  ];

  it.each(doors)('%s with no room says so and keeps the selection', (_name, add) => {
    const h = harness([edge], Infinity, mask);
    h.copy();

    add(h);
    add(h);

    expect(h.added).toHaveLength(0);
    expect([...h.selection()]).toEqual(['edge']);
    expect(errors()).toEqual(['No room for a copy here. It would land outside the bin shape.']);
  });

  it.each(doors)('%s that drops one shape of two says how many it added', (_name, add) => {
    const h = harness([inside, edge], Infinity, mask);
    h.copy();

    add(h);

    expect(h.added.map((c) => c.x)).toEqual([6]);
    expect(errors()).toEqual(['Added 1 of 2 copies. The rest would land outside the bin shape.']);
  });

  it('counts every shape once when the cap drops copies too', () => {
    const h = harness([inside, cutout({ id: 'other', x: 15, y: 4 }), edge], 1, mask);

    h.duplicate();

    expect(errors()).toEqual([expect.stringContaining('Added 1 of 3 shapes.')]);
  });

  it('says nothing when every copy fits', () => {
    const h = harness([inside], Infinity, mask);

    h.duplicate();

    expect(h.added).toHaveLength(1);
    expect(errors()).toEqual([]);
  });
});

describe('undo steps', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  const store = () => useDesignerStore.getState();
  const steps = () => store().history.past.length;
  const NONE: readonly Cutout[] = [];
  const trio = ['a', 'b', 'c'].map((id, i) => cutout({ id, x: i * 20 }));

  /** The hook on the real store, with every shape of `board` selected. */
  const onStore = (board: () => readonly Cutout[]) =>
    renderHook(() => {
      const addCutout = useDesignerStore((s) => s.addCutout);
      const start = useDesignerStore((s) => s.startTransaction);
      const commit = useDesignerStore((s) => s.commitTransaction);
      const cutouts = useDesignerStore(board);
      const [selection, setSelection] = useState<ReadonlySet<string>>(
        () => new Set(cutouts.map((c) => c.id))
      );
      return useCutoutClipboard({
        cutouts,
        selection,
        setSelection,
        onAdd: addCutout,
        transaction: { start, commit },
        binWidth: 500,
        binDepth: 500,
      });
    });

  it('takes one step to duplicate three shapes', () => {
    for (const c of trio) store().addCutout(c);
    const before = steps();
    const { result } = onStore(() => store().params.cutouts);

    act(() => result.current.duplicateSelected());

    expect(store().params.cutouts).toHaveLength(6);
    expect(steps()).toBe(before + 1);
    act(() => store().undo());
    expect(store().params.cutouts.map((c) => c.id)).toEqual(['a', 'b', 'c']);
  });

  it('takes one step to paste three shapes', () => {
    for (const c of trio) store().addCutout(c);
    const before = steps();
    const { result } = onStore(() => store().params.cutouts);

    act(() => result.current.copySelected());
    act(() => void result.current.pasteFromClipboard());

    expect(store().params.cutouts).toHaveLength(6);
    expect(steps()).toBe(before + 1);
    act(() => store().undo());
    expect(store().params.cutouts.map((c) => c.id)).toEqual(['a', 'b', 'c']);
  });

  it('gives each pasted copy its own layer on top, in the order of its sources', () => {
    for (const [i, zIndex] of [1, 0, 0].entries()) store().addCutout({ ...trio[i], zIndex });
    const { result } = onStore(() => store().params.cutouts);

    act(() => result.current.copySelected());
    act(() => void result.current.pasteFromClipboard());

    const copies = store().params.cutouts.slice(3);
    expect(copies.map((c) => [c.x - PASTE_OFFSET, c.zIndex])).toEqual([
      [20, 2],
      [40, 3],
      [0, 4],
    ]);
  });

  it('takes no step and keeps redo when the board is full', () => {
    store().setCutoutEditorOpen(true, 'raised');
    for (let i = 0; i < MAX_RAISED_SHAPES; i++) store().addCutout(cutout({ id: `r${i}` }));
    store().updateCutout('r0', { x: 30 });
    store().undo();
    const before = steps();
    const { result } = onStore(() => store().params.raisedShapes ?? NONE);

    act(() => result.current.duplicateSelected());
    act(() => result.current.copySelected());
    act(() => void result.current.pasteFromClipboard());

    expect(steps()).toBe(before);
    expect(store().history.future).toHaveLength(1);
  });
});
