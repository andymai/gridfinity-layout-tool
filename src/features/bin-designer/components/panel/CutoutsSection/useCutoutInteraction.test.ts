import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { Cutout } from '@/features/bin-designer/types';
import type { InteractionMode } from './cutoutInteractionTypes';
import { useCutoutInteraction } from './useCutoutInteraction';
import { useCutoutSelection } from '@/features/bin-designer/store';
import { showsEmptyBoardHint } from './cutoutSectionVisibility';

const createCutout = (id: string, overrides: Partial<Cutout> = {}): Cutout => ({
  id,
  shape: 'rectangle',
  x: 10,
  y: 10,
  width: 20,
  depth: 15,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
  ...overrides,
});

describe('useCutoutInteraction', () => {
  const onUpdate = vi.fn();
  const onRemove = vi.fn();
  const onAdd = vi.fn();
  const defaultCutouts = [createCutout('a'), createCutout('b'), createCutout('c')];

  const defaultOpts = {
    cutouts: defaultCutouts,
    onUpdate,
    onRemove,
    onAdd,
    binWidth: 100,
    binDepth: 100,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('starts on the pointer tool when the board already has cutouts', () => {
    const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
    expect(result.current.mode).toEqual({ type: 'idle' });
    expect(result.current.selection.size).toBe(0);
  });

  it('starts in rectangle placing mode on an empty board', () => {
    const { result } = renderHook(() => useCutoutInteraction({ ...defaultOpts, cutouts: [] }));
    expect(result.current.mode).toEqual({ type: 'placing', shape: 'rectangle' });
  });

  it('opens an empty board in a mode that shows the empty-board hint', () => {
    const { result } = renderHook(() => useCutoutInteraction({ ...defaultOpts, cutouts: [] }));
    expect(showsEmptyBoardHint(0, result.current.mode)).toBe(true);
  });

  it('keeps the pointer tool when cutouts arrive after mount', () => {
    // The tool choice is a mount-time decision; adding a shape mid-session must
    // not yank the tool out from under the user.
    const { result, rerender } = renderHook(
      (props: { cutouts: readonly Cutout[] }) =>
        useCutoutInteraction({ ...defaultOpts, cutouts: props.cutouts }),
      { initialProps: { cutouts: [] as readonly Cutout[] } }
    );
    act(() => result.current.setMode({ type: 'idle' }));
    rerender({ cutouts: defaultCutouts });
    expect(result.current.mode).toEqual({ type: 'idle' });
  });

  describe('a selection that the 3D view asks for', () => {
    it('is taken as the editor opens, and only once', () => {
      useCutoutSelection.getState().requestSelection(['b'], []);
      const first = renderHook(() => useCutoutInteraction(defaultOpts));
      expect([...first.result.current.selection]).toEqual(['b']);
      first.unmount();
      const second = renderHook(() => useCutoutInteraction(defaultOpts));
      expect(second.result.current.selection.size).toBe(0);
    });

    it('ends a tool in use, so that it works on nothing else', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      const tools: InteractionMode[] = [
        { type: 'vertex-editing', cutoutId: 'a', ring: 0, selectedPointIndex: 0, dragTarget: null },
        { type: 'placing', shape: 'circle' },
      ];
      for (const tool of tools) {
        act(() => result.current.setMode(tool));
        act(() => useCutoutSelection.getState().requestSelection(['b'], []));
        expect(result.current.mode).toEqual({ type: 'idle' });
        expect([...result.current.selection]).toEqual(['b']);
      }
    });

    it('replaces the selection of an open editor, inside the groups it is in', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));
      act(() => useCutoutSelection.getState().requestSelection(['b', 'c'], ['set']));
      expect([...result.current.selection]).toEqual(['b', 'c']);
      expect(useCutoutSelection.getState().groupContext).toEqual(['set']);
      act(() => useCutoutSelection.getState().setGroupContext([]));
    });
  });

  describe('selectCutout', () => {
    it('selects a single cutout', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));
      expect(result.current.selection.has('a')).toBe(true);
      expect(result.current.selection.size).toBe(1);
    });

    it('replaces selection when non-additive', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));
      act(() => result.current.selectCutout('b', false));
      expect(result.current.selection.has('a')).toBe(false);
      expect(result.current.selection.has('b')).toBe(true);
      expect(result.current.selection.size).toBe(1);
    });

    it('adds to selection when additive', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));
      act(() => result.current.selectCutout('b', true));
      expect(result.current.selection.has('a')).toBe(true);
      expect(result.current.selection.has('b')).toBe(true);
      expect(result.current.selection.size).toBe(2);
    });

    it('toggles off when additive and already selected', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));
      act(() => result.current.selectCutout('a', true));
      expect(result.current.selection.has('a')).toBe(false);
    });
  });

  describe('openCutout (double-click)', () => {
    const square = [
      { x: 0, y: 0, handleIn: null, handleOut: null, symmetric: false },
      { x: 10, y: 0, handleIn: null, handleOut: null, symmetric: false },
      { x: 10, y: 10, handleIn: null, handleOut: null, symmetric: false },
    ];
    const tool = (id: string) =>
      createCutout(id, { shape: 'path', path: square, parentGroups: ['scan'] });

    beforeEach(() => useCutoutSelection.getState().setGroupContext([]));

    it('opens the points of a loose path at once', () => {
      const loose = createCutout('p', { shape: 'path', path: square });
      const { result } = renderHook(() =>
        useCutoutInteraction({ ...defaultOpts, cutouts: [loose] })
      );
      act(() => result.current.openCutout('p'));
      expect(result.current.mode).toMatchObject({ type: 'vertex-editing', cutoutId: 'p' });
    });

    it('picks one tool out of a scan first, and opens its points on the next', () => {
      const { result } = renderHook(() =>
        useCutoutInteraction({ ...defaultOpts, cutouts: [tool('t1'), tool('t2')] })
      );
      act(() => result.current.openCutout('t1'));
      expect(result.current.mode.type).toBe('idle');
      expect([...result.current.selection]).toEqual(['t1']);

      act(() => result.current.openCutout('t1'));
      expect(result.current.mode).toMatchObject({ type: 'vertex-editing', cutoutId: 't1' });
    });

    it('steps into the group of a shape with no points', () => {
      const rects = [
        createCutout('r1', { parentGroups: ['g'] }),
        createCutout('r2', { parentGroups: ['g'] }),
      ];
      const { result } = renderHook(() => useCutoutInteraction({ ...defaultOpts, cutouts: rects }));
      act(() => result.current.openCutout('r1'));
      act(() => result.current.openCutout('r1'));
      expect(result.current.mode.type).toBe('idle');
      expect([...result.current.selection]).toEqual(['r1']);
    });
  });

  describe('deselectAll', () => {
    it('clears the selection', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));
      act(() => result.current.selectCutout('b', true));
      expect(result.current.selection.size).toBe(2);

      act(() => result.current.deselectAll());
      expect(result.current.selection.size).toBe(0);
    });
  });

  describe('selectAll', () => {
    it('selects all cutouts', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectAll());
      expect(result.current.selection.size).toBe(3);
      expect(result.current.selection.has('a')).toBe(true);
      expect(result.current.selection.has('b')).toBe(true);
      expect(result.current.selection.has('c')).toBe(true);
    });
  });

  describe('deleteSelected', () => {
    it('calls onRemove for each selected cutout and clears selection', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));
      act(() => result.current.selectCutout('b', true));
      act(() => result.current.deleteSelected());

      expect(onRemove).toHaveBeenCalledWith('a');
      expect(onRemove).toHaveBeenCalledWith('b');
      expect(onRemove).toHaveBeenCalledTimes(2);
      expect(result.current.selection.size).toBe(0);
    });
  });

  describe('canDelete', () => {
    it('is on while the selection holds a shape that is not locked', () => {
      const { result } = renderHook(() =>
        useCutoutInteraction({
          ...defaultOpts,
          cutouts: [createCutout('a', { locked: true }), createCutout('b')],
        })
      );
      expect(result.current.canDelete).toBe(false);
      act(() => result.current.selectCutout('a', false));
      expect(result.current.canDelete).toBe(false);
      act(() => result.current.selectCutout('b', true));
      expect(result.current.canDelete).toBe(true);
    });
  });

  describe('mode transitions', () => {
    it('can switch to placing mode', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.setMode({ type: 'placing', shape: 'circle' }));
      expect(result.current.mode).toEqual({ type: 'placing', shape: 'circle' });
    });

    it('returns to idle when setMode called with idle', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.setMode({ type: 'placing', shape: 'rectangle' }));
      act(() => result.current.setMode({ type: 'idle' }));
      expect(result.current.mode).toEqual({ type: 'idle' });
    });
  });

  describe('keyboard shortcuts', () => {
    it('deletes selected on Delete key', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' }));
      });

      expect(onRemove).toHaveBeenCalledWith('a');
    });

    it('deselects all and resets mode on Escape', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));
      act(() => result.current.setMode({ type: 'placing', shape: 'circle' }));

      // First Escape: exits placing mode but keeps selection
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      });

      expect(result.current.mode).toEqual({ type: 'idle' });
      expect(result.current.selection.size).toBe(1); // Selection persists

      // Second Escape: deselects when already idle
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      });

      expect(result.current.selection.size).toBe(0);
    });

    it('selects all on Ctrl+A', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true }));
      });

      expect(result.current.selection.size).toBe(3);
    });

    it('nudges selected left on ArrowLeft', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
      });

      expect(onUpdate).toHaveBeenCalledWith('a', expect.objectContaining({ x: 9.5 }));
    });

    it('nudges selected right on ArrowRight', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
      });

      expect(onUpdate).toHaveBeenCalledWith('a', expect.objectContaining({ x: 10.5 }));
    });

    // #4122: the arrow keys clamp against the same empty range the drag does,
    // so a shape deeper than the board lost its only fine-positioning control.
    it('nudges a cutout deeper than the board', () => {
      const tall = createCutout('tall', { y: 4, depth: 160 });
      const { result } = renderHook(() =>
        useCutoutInteraction({ ...defaultOpts, cutouts: [tall] })
      );
      act(() => result.current.selectCutout('tall', false));

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
      });

      expect(onUpdate).toHaveBeenCalledWith('tall', expect.objectContaining({ y: 4.5 }));
    });

    // The store carries a path's absolute points with its box on commit, so the
    // fit has to be tested on the moved outline.
    it('stops a nudge that would push a path into a notch of the board', () => {
      const square = [
        { x: 30, y: 60 },
        { x: 50, y: 60 },
        { x: 50, y: 80 },
        { x: 30, y: 80 },
      ].map((p) => ({ ...p, handleIn: null, handleOut: null, symmetric: false }));
      const path = createCutout('p', {
        shape: 'path',
        x: 30,
        y: 60,
        width: 20,
        depth: 20,
        path: square,
      });
      const { result } = renderHook(() =>
        useCutoutInteraction({
          ...defaultOpts,
          cutouts: [path],
          cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] },
          maskCellSize: { cellMmX: 50, cellMmY: 50 },
        })
      );
      act(() => result.current.selectCutout('p', false));

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
      });

      expect(onUpdate).not.toHaveBeenCalled();
    });

    it('nudges selected up on ArrowUp (increases model Y)', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
      });

      expect(onUpdate).toHaveBeenCalledWith('a', expect.objectContaining({ y: 10.5 }));
    });

    it('nudges selected down on ArrowDown (decreases model Y)', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
      });

      expect(onUpdate).toHaveBeenCalledWith('a', expect.objectContaining({ y: 9.5 }));
    });

    it('does not fire when typing in input', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));

      const input = document.createElement('input');
      document.body.appendChild(input);
      input.focus();

      act(() => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
      });

      expect(onRemove).not.toHaveBeenCalled();
      document.body.removeChild(input);
    });
  });

  describe('selection cleanup', () => {
    it('removes stale ids when cutouts are removed externally', () => {
      const { result, rerender } = renderHook((opts) => useCutoutInteraction(opts), {
        initialProps: defaultOpts,
      });

      act(() => result.current.selectCutout('a', false));
      act(() => result.current.selectCutout('b', true));
      expect(result.current.selection.size).toBe(2);

      // Simulate removing cutout 'a' externally
      rerender({
        ...defaultOpts,
        cutouts: [createCutout('b'), createCutout('c')],
      });

      expect(result.current.selection.has('a')).toBe(false);
      expect(result.current.selection.has('b')).toBe(true);
      expect(result.current.selection.size).toBe(1);
    });
  });

  describe('drag lifecycle', () => {
    it('starts drag and sets mode to dragging with offsets', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));
      act(() => result.current.startDrag('a', 15, 15));

      expect(result.current.mode.type).toBe('dragging');
      if (result.current.mode.type === 'dragging') {
        expect(result.current.mode.startX).toBe(15);
        expect(result.current.mode.startY).toBe(15);
        expect(result.current.mode.offsets.has('a')).toBe(true);
        expect(result.current.mode.anchorId).toBe('a');
      }
    });

    it('anchors an Alt-drag on the copy of the pressed cutout', () => {
      const cutouts = [createCutout('a', { x: 10 }), createCutout('b', { x: 50 })];
      const { result } = renderHook(() =>
        useCutoutInteraction({ ...defaultOpts, cutouts, onAdd: vi.fn(() => true) })
      );
      act(() => result.current.selectCutout('a', false));
      act(() => result.current.selectCutout('b', true));
      act(() => result.current.startDrag('b', 55, 15, true));

      const mode = result.current.mode;
      expect(mode.type).toBe('dragging');
      if (mode.type !== 'dragging') return;
      expect(['a', 'b']).not.toContain(mode.anchorId);
      expect(mode.offsets.get(mode.anchorId)?.dx).toBe(-5);
    });

    it('leaves the open group on an Alt-drag, and keeps it when no copy is made', () => {
      const cutouts = [createCutout('a', { groupId: 'g' }), createCutout('b', { groupId: 'g' })];
      const onAdd = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
      const { result } = renderHook(() => useCutoutInteraction({ ...defaultOpts, cutouts, onAdd }));
      act(() => useCutoutSelection.getState().requestSelection(['a'], ['g']));

      act(() => result.current.startDrag('a', 15, 15, true));
      expect(useCutoutSelection.getState().groupContext).toEqual(['g']);

      act(() => useCutoutSelection.getState().requestSelection(['a'], ['g']));
      act(() => result.current.startDrag('a', 15, 15, true));
      expect(useCutoutSelection.getState().groupContext).toEqual([]);
    });

    it('anchors on a kept copy when the pressed cutout cannot be copied', () => {
      const cutouts = [createCutout('a', { x: 10 }), createCutout('b', { x: 50 })];
      const onAdd = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
      const { result } = renderHook(() => useCutoutInteraction({ ...defaultOpts, cutouts, onAdd }));
      act(() => result.current.selectCutout('a', false));
      act(() => result.current.selectCutout('b', true));
      act(() => result.current.startDrag('b', 55, 15, true));

      const mode = result.current.mode;
      expect(mode.type).toBe('dragging');
      if (mode.type !== 'dragging') return;
      expect(mode.offsets.size).toBe(1);
      expect(mode.offsets.has(mode.anchorId)).toBe(true);
    });

    it('selects cutout if not already selected when starting drag', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      // Don't explicitly select — startDrag should auto-select
      act(() => result.current.startDrag('a', 15, 15));

      expect(result.current.selection.has('a')).toBe(true);
    });

    it('does not update preview within dead zone', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));
      act(() => result.current.startDrag('a', 15, 15));

      // Move very slightly (within dead zone)
      act(() => result.current.handlePointerMove(15.1, 15.1));
      expect(result.current.preview.size).toBe(0);
    });

    it('updates preview after exceeding dead zone', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));
      act(() => result.current.startDrag('a', 15, 15));

      // Move beyond dead zone
      act(() => result.current.handlePointerMove(20, 20));
      expect(result.current.preview.size).toBe(1);
      expect(result.current.preview.has('a')).toBe(true);
    });

    it('commits preview to store on pointer up', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));
      act(() => result.current.startDrag('a', 15, 15));

      // Drag beyond dead zone
      act(() => result.current.handlePointerMove(25, 25));
      act(() => result.current.handlePointerUp());

      expect(onUpdate).toHaveBeenCalledWith(
        'a',
        expect.objectContaining({ x: expect.any(Number) })
      );
      expect(result.current.mode.type).toBe('idle');
      expect(result.current.preview.size).toBe(0);
    });

    it('does not commit on pointer up if within dead zone', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));
      act(() => result.current.startDrag('a', 15, 15));

      // Release without moving
      act(() => result.current.handlePointerUp());

      expect(onUpdate).not.toHaveBeenCalled();
      expect(result.current.mode.type).toBe('idle');
    });

    it('clamps drag to bin bounds', () => {
      const opts = {
        ...defaultOpts,
        cutouts: [createCutout('a', { x: 5, y: 5, width: 20, depth: 15 })],
      };
      const { result } = renderHook(() => useCutoutInteraction(opts));
      act(() => result.current.selectCutout('a', false));
      act(() => result.current.startDrag('a', 15, 12));

      // Try to drag way beyond bounds
      act(() => result.current.handlePointerMove(200, 200));

      const previewA = result.current.preview.get('a');
      expect(previewA).toBeDefined();
      if (previewA?.x !== undefined) {
        expect(previewA.x).toBeLessThanOrEqual(80); // binWidth(100) - width(20)
      }
    });
  });

  describe('resize lifecycle', () => {
    it('starts resize and sets mode', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));
      act(() => result.current.startResize('a', 'se', 30, 25));

      expect(result.current.mode.type).toBe('resizing');
      if (result.current.mode.type === 'resizing') {
        expect(result.current.mode.cutoutId).toBe('a');
        expect(result.current.mode.handle).toBe('se');
        expect(result.current.mode.startRect).toEqual({ x: 10, y: 10, width: 20, depth: 15 });
      }
    });

    it('updates preview during resize', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));
      act(() => result.current.startResize('a', 'se', 30, 25));

      // Move to resize
      act(() => result.current.handlePointerMove(40, 5));
      expect(result.current.preview.has('a')).toBe(true);
    });

    it('commits resize on pointer up', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));
      act(() => result.current.startResize('a', 'se', 30, 25));

      act(() => result.current.handlePointerMove(40, 5));
      act(() => result.current.handlePointerUp());

      expect(onUpdate).toHaveBeenCalledWith(
        'a',
        expect.objectContaining({
          width: expect.any(Number),
        })
      );
      expect(result.current.mode.type).toBe('idle');
    });
  });

  describe('escape cancels drag/resize', () => {
    it('cancels in-progress drag without committing', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));
      act(() => result.current.startDrag('a', 15, 15));
      act(() => result.current.handlePointerMove(25, 25));

      expect(result.current.preview.size).toBe(1);

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      });

      expect(result.current.preview.size).toBe(0);
      expect(result.current.mode.type).toBe('idle');
      expect(onUpdate).not.toHaveBeenCalled();
    });

    it('cancels in-progress resize without committing', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));
      act(() => result.current.startResize('a', 'se', 30, 25));
      act(() => result.current.handlePointerMove(40, 5));

      expect(result.current.preview.size).toBe(1);

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      });

      expect(result.current.preview.size).toBe(0);
      expect(result.current.mode.type).toBe('idle');
      expect(onUpdate).not.toHaveBeenCalled();
    });
  });

  describe('preview', () => {
    it('starts with empty preview map', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      expect(result.current.preview.size).toBe(0);
    });
  });

  describe('group drag', () => {
    it('computes offsets for all group members when clicking a grouped cutout', () => {
      const groupedCutouts = [
        createCutout('a', { x: 10, y: 10, groupId: 'g1' }),
        createCutout('b', { x: 30, y: 30, groupId: 'g1' }),
        createCutout('c', { x: 50, y: 50 }),
      ];
      const opts = { ...defaultOpts, cutouts: groupedCutouts };
      const { result } = renderHook(() => useCutoutInteraction(opts));

      // Click cutout 'a' (non-additive), which should select both 'a' and 'b' (group)
      act(() => result.current.selectCutout('a', false));
      // Then start drag on 'a' — but selection state may be stale in the closure
      act(() => result.current.startDrag('a', 15, 15));

      expect(result.current.mode.type).toBe('dragging');
      if (result.current.mode.type === 'dragging') {
        // Both group members should have offsets
        expect(result.current.mode.offsets.has('a')).toBe(true);
        expect(result.current.mode.offsets.has('b')).toBe(true);
        // Non-group member should not
        expect(result.current.mode.offsets.has('c')).toBe(false);
      }
    });

    it('handles stale closure: startDrag computes group selection eagerly', () => {
      const groupedCutouts = [
        createCutout('a', { x: 10, y: 10, groupId: 'g1' }),
        createCutout('b', { x: 30, y: 30, groupId: 'g1' }),
      ];
      const opts = { ...defaultOpts, cutouts: groupedCutouts };
      const { result } = renderHook(() => useCutoutInteraction(opts));

      // Don't pre-select; startDrag should detect the group and include both members
      act(() => result.current.startDrag('a', 15, 15));

      expect(result.current.mode.type).toBe('dragging');
      if (result.current.mode.type === 'dragging') {
        expect(result.current.mode.offsets.has('a')).toBe(true);
        expect(result.current.mode.offsets.has('b')).toBe(true);
      }
    });
  });

  describe('drawing lifecycle', () => {
    it('creates cutout with required properties', () => {
      const mockOnAdd = vi.fn();
      const mockOnUpdate = vi.fn();
      const mockOnUpdateBatch = vi.fn();
      const mockOnRemove = vi.fn();
      const mockOnUndo = vi.fn();
      const mockOnRedo = vi.fn();

      const { result } = renderHook(() =>
        useCutoutInteraction({
          cutouts: [],
          binWidth: 100,
          binDepth: 80,
          onAdd: mockOnAdd,
          onUpdate: mockOnUpdate,
          onUpdateBatch: mockOnUpdateBatch,
          onRemove: mockOnRemove,
          onUndo: mockOnUndo,
          onRedo: mockOnRedo,
        })
      );

      // Set mode to pending-place (simulating pointer down in placing mode)
      act(() => {
        result.current.setMode({
          type: 'pending-place',
          shape: 'rectangle',
          startMmX: 10,
          startMmY: 10,
        });
      });

      // Move pointer far enough to exceed threshold and trigger drawing mode (> 2mm)
      act(() => {
        result.current.handlePointerMove(15, 15);
      });

      // Verify mode transitioned to drawing
      expect(result.current.mode.type).toBe('drawing');

      // Continue dragging to create larger shape
      act(() => {
        result.current.handlePointerMove(30, 25);
      });

      // Verify drawingPreview was created
      expect(result.current.drawingPreview).toBeDefined();
      expect(result.current.drawingPreview?.width).toBeGreaterThanOrEqual(2);
      expect(result.current.drawingPreview?.depth).toBeGreaterThanOrEqual(2);

      // Finish drawing
      act(() => {
        result.current.handlePointerUp();
      });

      expect(mockOnAdd).toHaveBeenCalledWith(
        expect.objectContaining({
          shape: 'rectangle',
          cutDepth: 5,
        })
      );
    });
  });

  describe('copy/paste/duplicate', () => {
    it('Ctrl+C copies selected cutouts to clipboard', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));
      act(() => result.current.selectCutout('b', true));

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true }));
      });

      expect(result.current.clipboard.length).toBe(2);
      expect(result.current.clipboard.map((c) => c.id)).toEqual(expect.arrayContaining(['a', 'b']));
    });

    it('Ctrl+V pastes from clipboard with offset', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));

      // Copy
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true }));
      });

      // Paste
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true }));
      });

      expect(onAdd).toHaveBeenCalledTimes(1);
      expect(onAdd).toHaveBeenCalledWith(
        expect.objectContaining({
          x: 12, // original 10 + 2mm offset
          y: 12,
          groupId: null, // Group membership should not be copied
        })
      );
    });

    it('Multiple pastes increment offset', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));

      // Copy
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true }));
      });

      // First paste
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true }));
      });

      // Second paste
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true }));
      });

      expect(onAdd).toHaveBeenCalledTimes(2);
      // First paste: offset = 2mm
      expect(onAdd).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          x: 12,
          y: 12,
        })
      );
      // Second paste: offset = 4mm
      expect(onAdd).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          x: 14,
          y: 14,
        })
      );
    });

    it('Ctrl+D duplicates selected cutouts', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));
      act(() => result.current.selectCutout('b', true));

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', ctrlKey: true }));
      });

      expect(onAdd).toHaveBeenCalledTimes(2);
      expect(onAdd).toHaveBeenCalledWith(
        expect.objectContaining({
          x: 12, // original 10 + 2mm offset
          y: 12,
          groupId: null,
        })
      );
    });

    it('puts the copies of one Ctrl+D or Ctrl+V in one transaction', () => {
      const calls: string[] = [];
      const { result } = renderHook(() =>
        useCutoutInteraction({
          ...defaultOpts,
          onAdd: () => {
            calls.push('add');
            return true;
          },
          transaction: { start: () => calls.push('start'), commit: () => calls.push('commit') },
        })
      );
      const press = (key: string) =>
        act(() => {
          window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true }));
        });
      act(() => result.current.selectAll());
      press('c');

      press('d');
      expect(calls).toEqual(['start', 'add', 'add', 'add', 'commit']);

      calls.length = 0;
      press('v');
      expect(calls).toEqual(['start', 'add', 'add', 'add', 'commit']);
    });

    it('Paste selects newly created cutouts', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));

      // Copy
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true }));
      });

      // Paste
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true }));
      });

      // After paste, onAdd was called but the cutouts array hasn't been updated in the test
      // So effectiveSelection will clean out the new IDs since they're not in the cutouts array
      // In real usage, the parent component would update cutouts and the selection would persist
      // For this test, we just verify that setSelection was called with new IDs
      expect(onAdd).toHaveBeenCalledTimes(1);
      // The selection is cleaned by effectiveSelection memo, so we can't test it directly
      // We can verify that a new ID was generated (not 'a', 'b', or 'c')
      const addedCutout = onAdd.mock.calls[0][0];
      expect(['a', 'b', 'c'].includes(addedCutout.id)).toBe(false);
    });

    it('Duplicate with no selection does nothing', () => {
      renderHook(() => useCutoutInteraction(defaultOpts));

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', ctrlKey: true }));
      });

      expect(onAdd).not.toHaveBeenCalled();
    });

    it('Paste with empty clipboard does nothing', () => {
      renderHook(() => useCutoutInteraction(defaultOpts));

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true }));
      });

      expect(onAdd).not.toHaveBeenCalled();
    });

    it('Copy resets paste count', () => {
      const { result } = renderHook(() => useCutoutInteraction(defaultOpts));
      act(() => result.current.selectCutout('a', false));

      // Copy and paste twice (creating cutouts at offset 2mm and 4mm)
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true }));
      });
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true }));
      });
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true }));
      });

      // After pasting twice, the selection has shifted to the most recently pasted cutouts
      // Re-select cutout 'a' to test that copying resets the paste count
      act(() => result.current.selectCutout('a', false));

      vi.clearAllMocks();

      // Copy again from cutout 'a' (should reset the paste count to 0)
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true }));
      });

      // First paste after new copy should have offset of 2mm (paste count = 1)
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true }));
      });

      // The clipboard now has cutout 'a' at original position (10, 10)
      // With paste count = 1, offset = 2mm, so position should be (12, 12)
      expect(onAdd).toHaveBeenCalledWith(
        expect.objectContaining({
          x: 12,
          y: 12,
        })
      );
    });
  });

  describe('split line tool', () => {
    const drawLine = (
      result: { current: ReturnType<typeof useCutoutInteraction> },
      to: { x: number; y: number }
    ) => {
      act(() =>
        result.current.setMode({
          type: 'measuring',
          startX: 20,
          startY: 0,
          sticky: true,
          splitId: 'a',
        })
      );
      act(() => result.current.handlePointerMove(to.x, to.y));
      act(() => result.current.handlePointerUp());
    };

    it('hands a drawn line to the split and returns to the pointer tool', () => {
      const onSplitLine = vi.fn();
      const { result } = renderHook(() => useCutoutInteraction({ ...defaultOpts, onSplitLine }));
      drawLine(result, { x: 20, y: 60 });
      expect(onSplitLine).toHaveBeenCalledWith(
        'a',
        expect.objectContaining({ startX: 20, startY: 0, endX: 20 })
      );
      expect(result.current.mode).toEqual({ type: 'idle' });
    });

    it('never commits a line from a drag that was cancelled', () => {
      const onSplitLine = vi.fn();
      const { result } = renderHook(() => useCutoutInteraction({ ...defaultOpts, onSplitLine }));
      act(() =>
        result.current.setMode({
          type: 'measuring',
          startX: 20,
          startY: 0,
          sticky: true,
          splitId: 'a',
        })
      );
      act(() => result.current.handlePointerMove(20, 60));
      act(() => result.current.setMode({ type: 'idle' }));
      act(() =>
        result.current.setMode({
          type: 'measuring',
          startX: 5,
          startY: 5,
          sticky: true,
          splitId: 'a',
        })
      );
      act(() => result.current.handlePointerUp());
      expect(onSplitLine).not.toHaveBeenCalled();
      expect(result.current.mode).toEqual({ type: 'ruler-ready', splitId: 'a' });
    });

    it('reads a click as no line and keeps waiting for one', () => {
      const onSplitLine = vi.fn();
      const { result } = renderHook(() => useCutoutInteraction({ ...defaultOpts, onSplitLine }));
      drawLine(result, { x: 20.2, y: 0.2 });
      expect(onSplitLine).not.toHaveBeenCalled();
      expect(result.current.mode).toEqual({ type: 'ruler-ready', splitId: 'a' });
    });
  });

  describe('a board that refuses the new shape', () => {
    const refusing = () => {
      const onAddRefused = vi.fn();
      const hook = renderHook(() =>
        useCutoutInteraction({
          ...defaultOpts,
          cutouts: [],
          onAdd: vi.fn(() => false),
          onAddRefused,
        })
      );
      return { result: hook.result, onAddRefused };
    };

    it('reports a refused click placement and selects nothing', () => {
      const { result, onAddRefused } = refusing();
      act(() =>
        result.current.setMode({
          type: 'pending-place',
          shape: 'circle',
          startMmX: 20,
          startMmY: 20,
        })
      );
      act(() => result.current.handlePointerUp());
      expect(onAddRefused).toHaveBeenCalledTimes(1);
      expect(result.current.selection.size).toBe(0);
      expect(result.current.mode).toEqual({ type: 'idle' });
    });

    it('reports a refused drag draw and selects nothing', () => {
      const { result, onAddRefused } = refusing();
      act(() =>
        result.current.setMode({
          type: 'pending-place',
          shape: 'rectangle',
          startMmX: 10,
          startMmY: 10,
        })
      );
      act(() => result.current.handlePointerMove(15, 15));
      act(() => result.current.handlePointerMove(30, 25));
      act(() => result.current.handlePointerUp());
      expect(onAddRefused).toHaveBeenCalledTimes(1);
      expect(result.current.selection.size).toBe(0);
    });
  });
});
