import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useRef } from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { STAGING_ID, createDefaultLayout } from '@/core/constants';
import {
  useInteractionStore,
  useLayoutStore,
  useSelectionStore,
  useToastStore,
} from '@/core/store';
import type { PlacementGhost } from '@/core/store/interaction';
import { binId, categoryId, designId, gridUnits, heightUnits, layerId } from '@/core/types';
import type { Bin } from '@/core/types';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { registerLinkedSlantResolver } from '@/shared/utils/linkedDesignFacts';
import { resetAllStores } from '@/test/testUtils';
import { PlacementLayer } from './PlacementLayer';

const mockGetGridCoords = vi.fn();
const collab = vi.hoisted(() => ({ value: false }));

vi.mock('@/shared/hooks/useCollabMode', () => ({
  getCollabMode: () => ({ isCollaborative: collab.value, canEdit: true, shareId: null }),
}));

vi.mock('@/features/grid-editor/hooks/useGridCoords', () => ({
  useGridCoords: () => ({ getGridCoords: mockGetGridCoords }),
}));

const captureException = vi.hoisted(() => vi.fn());
vi.mock('@/shared/analytics/posthog/eventsErrors', () => ({ captureException }));

const LAYER = layerId('layer-1');
const SENT = binId('sent');

function bin(id: string, x: number, y: number, layer = LAYER): Bin {
  return {
    id: binId(id),
    layerId: layer,
    x: gridUnits(x),
    y: gridUnits(y),
    width: gridUnits(1),
    depth: gridUnits(1),
    height: heightUnits(3),
    category: categoryId('cat'),
    label: 'Tray',
    notes: '',
    linkedDesignId: designId('d1'),
  };
}

function ghost(x: number, y: number, width = 1, depth = 1): PlacementGhost {
  return { x: gridUnits(x), y: gridUnits(y), width: gridUnits(width), depth: gridUnits(depth) };
}

function Harness({ onOuterDown }: { onOuterDown?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div data-testid="outer" onPointerDown={onOuterDown}>
      <div ref={ref} data-testid="grid" className="relative">
        <PlacementLayer gridRef={ref} cellSize={40} gap={1} />
      </div>
    </div>
  );
}

const layer = (root: HTMLElement) => {
  const el = root.querySelector('[data-placement-layer]');
  if (!(el instanceof HTMLElement)) throw new Error('no placement layer');
  return el;
};
const ghostEl = (root: HTMLElement) => root.querySelector('[data-placement-ghost]');
const bins = () => useLayoutStore.getState().layout.bins;
const placement = () => useInteractionStore.getState().placement;

function press(el: HTMLElement, at: { x: number; y: number }, pointerType = 'mouse') {
  mockGetGridCoords.mockReturnValue({ x: gridUnits(at.x), y: gridUnits(at.y) });
  fireEvent.pointerDown(el, { isPrimary: true, button: 0, pointerType, clientX: 1, clientY: 1 });
}

describe('PlacementLayer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    collab.value = false;
    resetAllStores();
    window.history.replaceState(null, '', '/');
    const base = createDefaultLayout();
    useLayoutStore.setState({
      layout: {
        ...base,
        drawer: { ...base.drawer, width: gridUnits(5), depth: gridUnits(3) },
        layers: [{ id: LAYER, name: 'Layer 1', height: heightUnits(3) }],
        bins: [bin('blocker', 0, 0), bin('sent', 0, 0, STAGING_ID)],
      },
    });
    useSelectionStore.setState({ activeLayerId: LAYER, selectedBinIds: [] });
    useInteractionStore.getState().startPlacement(
      {
        source: 'designer',
        layoutId: null,
        name: 'Tray',
        height: heightUnits(3),
        designId: designId('d1'),
        stashedBinId: SENT,
      },
      ghost(1, 0)
    );
  });

  it('draws the ghost at its spot, green where it fits and red over a bin', () => {
    const { container } = render(<Harness />);
    expect(ghostEl(container)?.getAttribute('data-tone')).toBe('ready');
    act(() => useInteractionStore.getState().setPlacementGhost(ghost(0, 0)));
    expect(ghostEl(container)?.getAttribute('data-tone')).toBe('blocked');
  });

  it('keeps the ghost on its cell while a drawer edge is dragged', () => {
    const { container } = render(<Harness />);
    const row = () => (ghostEl(container) as HTMLElement).style.gridRow;
    expect(row()).toBe('3 / span 1');

    act(() =>
      useInteractionStore
        .getState()
        .setDrawerSizePreview({ width: gridUnits(5), depth: gridUnits(2) })
    );
    expect(row()).toBe('2 / span 1');
  });

  it('hides the ghost while the dragged edge is inside it', () => {
    const { container } = render(<Harness />);
    act(() => useInteractionStore.getState().setPlacementGhost(ghost(0, 2)));
    act(() => useInteractionStore.getState().setDrawerSizePreview({ depth: gridUnits(2) }));
    expect(ghostEl(container)).toBeNull();

    act(() => useInteractionStore.getState().setDrawerSizePreview(null));
    expect(ghostEl(container)).not.toBeNull();
  });

  it('moves the sent bin out of the stash on the first click, then adds linked copies', () => {
    const { container } = render(<Harness />);
    press(layer(container), { x: 2, y: 1 });
    expect(bins().find((b) => b.id === SENT)).toMatchObject({ layerId: LAYER, x: 2, y: 1 });

    press(layer(container), { x: 4, y: 0 });
    const copy = bins().find((b) => b.id !== SENT && b.id !== 'blocker');
    expect(copy).toMatchObject({ layerId: LAYER, x: 4, y: 0, label: 'Tray', linkedDesignId: 'd1' });
    expect(placement()?.placedIds).toEqual([SENT, copy?.id]);
    expect(useSelectionStore.getState().selectedBinIds).toEqual([copy?.id]);
  });

  it('places a design whose name is longer than a bin label, with the label cut to fit', () => {
    const name = '1X6 for 2x large scissors';
    useInteractionStore.getState().startPlacement(
      {
        source: 'tray',
        layoutId: null,
        name,
        height: heightUnits(3),
        designId: designId('d1'),
      },
      ghost(1, 0)
    );
    const { container } = render(<Harness />);
    press(layer(container), { x: 2, y: 1 });
    const placed = bins().find((b) => b.id !== SENT && b.id !== 'blocker');
    expect(placed).toMatchObject({ layerId: LAYER, x: 2, y: 1, label: '1X6 for 2x large scisso…' });
    expect(placement()?.placedIds).toEqual([placed?.id]);
  });

  it('reports a drop that the store refuses after the ghost showed it as free', () => {
    useInteractionStore
      .getState()
      .startPlacement(
        {
          source: 'tray',
          layoutId: null,
          name: 'Flat',
          height: heightUnits(1),
          designId: designId('d1'),
        },
        ghost(1, 0)
      );
    const { container } = render(<Harness />);
    expect(ghostEl(container)?.getAttribute('data-tone')).toBe('ready');
    press(layer(container), { x: 2, y: 1 });
    expect(bins().map((b) => b.id)).toEqual(['blocker', SENT]);
    expect(captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ source: 'placement_drop_refused' })
    );
  });

  it('hides the ghost on the bin a click just placed, until the pointer moves on', () => {
    const { container } = render(<Harness />);
    press(layer(container), { x: 2, y: 1 });
    expect(ghostEl(container)).toBeNull();

    mockGetGridCoords.mockReturnValue({ x: gridUnits(3), y: gridUnits(1) });
    fireEvent.pointerMove(layer(container), { isPrimary: true, pointerType: 'mouse' });
    expect(ghostEl(container)?.getAttribute('data-tone')).toBe('ready');
  });

  it('links nothing in click mode', () => {
    const { linkedDesignId: _linked, ...plain } = bin('plain', 3, 1);
    useLayoutStore.setState((s) => ({ layout: { ...s.layout, bins: [...s.layout.bins, plain] } }));
    const { container } = render(<Harness />);
    mockGetGridCoords.mockReturnValue({ x: gridUnits(3), y: gridUnits(1) });
    fireEvent.pointerMove(layer(container), { isPrimary: true, pointerType: 'mouse' });
    expect(placement()?.link).toBeUndefined();
    expect(ghostEl(container)?.getAttribute('data-tone')).toBe('blocked');
  });

  it('adds nothing for a release when no drag is on', () => {
    const { container } = render(<Harness />);
    mockGetGridCoords.mockReturnValue({ x: gridUnits(2), y: gridUnits(1) });
    fireEvent.pointerUp(layer(container), { isPrimary: true, pointerType: 'mouse' });
    expect(bins()).toHaveLength(2);
    expect(placement()?.placedIds).toEqual([]);
  });

  it('adds nothing for a click on a blocked spot', () => {
    const { container } = render(<Harness />);
    press(layer(container), { x: 0, y: 0 });
    expect(bins()).toHaveLength(2);
    expect(bins().find((b) => b.id === SENT)?.layerId).toBe(STAGING_ID);
    expect(ghostEl(container)?.getAttribute('data-tone')).toBe('blocked');
  });

  it('keeps the press from the scroll container, which would clear the selection', () => {
    const outer = vi.fn();
    const { container } = render(<Harness onOuterDown={outer} />);
    press(layer(container), { x: 2, y: 1 });
    expect(outer).not.toHaveBeenCalled();
  });

  it('leaves the sent bin in the stash when Esc ends placement before a drop', () => {
    render(<Harness />);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(placement()).toBeNull();
    expect(bins().find((b) => b.id === SENT)?.layerId).toBe(STAGING_ID);
    const toast = useToastStore.getState().toasts.at(-1);
    expect(toast?.message).toContain('Tray');
    expect(toast?.action).toBeUndefined();
  });

  it('names one placed bin with no count', () => {
    const { container } = render(<Harness />);
    press(layer(container), { x: 2, y: 1 });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(useToastStore.getState().toasts.at(-1)?.message).toBe('Placed "Tray"');
  });

  it('offers the way back to the design when Esc ends placement after drops', () => {
    const { container } = render(<Harness />);
    press(layer(container), { x: 2, y: 1 });
    press(layer(container), { x: 4, y: 2 });
    fireEvent.keyDown(document.body, { key: 'Escape' });

    const toast = useToastStore.getState().toasts.at(-1);
    expect(toast?.message).toContain('× 2');
    expect(toast?.action?.label).toBe('Back to Tray');
    act(() => void toast?.action?.onClick());
    expect(window.location.pathname + window.location.search).toBe('/designer?id=d1');
  });

  it('rotates with R, moves with the arrows, and drops with Enter onto the next free spot', () => {
    useInteractionStore.getState().setPlacementGhost(ghost(1, 0, 2, 1));
    render(<Harness />);
    fireEvent.keyDown(document.body, { key: 'r' });
    expect(placement()?.ghost).toMatchObject({ width: 1, depth: 2 });
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    fireEvent.keyDown(document.body, { key: 'ArrowUp' });
    expect(placement()?.ghost).toMatchObject({ x: 2, y: 1 });

    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(bins().find((b) => b.id === SENT)).toMatchObject({ x: 2, y: 1, width: 1, depth: 2 });
    expect(placement()?.ghost).toMatchObject({ x: 1, y: 0, width: 1, depth: 2 });
  });

  it('leaves keys alone while the focus is in a text field', () => {
    render(
      <>
        <Harness />
        <input data-testid="field" />
      </>
    );
    const field = document.querySelector('[data-testid="field"]');
    if (!(field instanceof HTMLElement)) throw new Error('no field');
    fireEvent.keyDown(field, { key: 'r' });
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(placement()?.ghost).toMatchObject({ width: 1, depth: 1 });
  });

  it('takes focus out of a text field on a press, so R then rotates', () => {
    const { container, getByTestId } = render(
      <>
        <Harness />
        <input data-testid="field" />
      </>
    );
    useInteractionStore.getState().setPlacementGhost(ghost(3, 0, 2, 1));
    getByTestId('field').focus();
    press(layer(container), { x: 3, y: 2 }, 'touch');
    expect(document.activeElement).toBe(document.body);
    fireEvent.keyDown(document.body, { key: 'r' });
    expect(placement()?.ghost).toMatchObject({ width: 1, depth: 2 });
  });

  it('moves the ghost to a touch without placing a bin', () => {
    const { container } = render(<Harness />);
    press(layer(container), { x: 3, y: 2 }, 'touch');
    expect(placement()?.ghost).toMatchObject({ x: 3, y: 2 });
    expect(bins().find((b) => b.id === SENT)?.layerId).toBe(STAGING_ID);
  });

  it('ends placement when the layer unmounts for good', async () => {
    const { unmount } = render(<Harness />);
    unmount();
    expect(placement()).not.toBeNull();
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(placement()).toBeNull();
  });

  describe('a drag from the Designs tab', () => {
    beforeEach(() => {
      useInteractionStore.getState().startPlacement(
        {
          source: 'tray',
          layoutId: null,
          name: 'Tray',
          height: heightUnits(3),
          designId: designId('d1'),
        },
        ghost(1, 0),
        { drag: true }
      );
    });

    const pointer = (
      type: 'pointerMove' | 'pointerUp' | 'pointerLeave',
      el: HTMLElement,
      at: { x: number; y: number } | null,
      pointerType = 'mouse'
    ) => {
      mockGetGridCoords.mockReturnValue(at && { x: gridUnits(at.x), y: gridUnits(at.y) });
      fireEvent[type](el, { isPrimary: true, pointerType, clientX: 1, clientY: 1 });
    };

    it('shows the ghost only while the pointer is on the grid', () => {
      const { container } = render(<Harness />);
      expect(ghostEl(container)).toBeNull();
      pointer('pointerMove', layer(container), { x: 3, y: 1 });
      expect(ghostEl(container)?.getAttribute('data-tone')).toBe('ready');
      expect(placement()?.ghost).toMatchObject({ x: 3, y: 1 });
      pointer('pointerLeave', layer(container), null);
      expect(ghostEl(container)).toBeNull();
    });

    it('drops one linked bin where the drag is released, and ends placement', () => {
      const { container } = render(<Harness />);
      pointer('pointerMove', layer(container), { x: 3, y: 1 });
      pointer('pointerUp', layer(container), { x: 3, y: 1 });
      expect(bins().filter((b) => b.layerId === LAYER && b.id !== 'blocker')).toEqual([
        expect.objectContaining({ x: 3, y: 1, linkedDesignId: 'd1' }),
      ]);
      expect(placement()).toBeNull();
    });

    it('keeps placement open for clicks after a release on a blocked spot', () => {
      const { container } = render(<Harness />);
      pointer('pointerMove', layer(container), { x: 0, y: 0 });
      pointer('pointerUp', layer(container), { x: 0, y: 0 });
      expect(bins()).toHaveLength(2);
      expect(placement()).toMatchObject({ ghost: { x: 0, y: 0 } });
      expect(placement()?.drag).toBeUndefined();
      expect(ghostEl(container)?.getAttribute('data-tone')).toBe('blocked');
    });

    it('takes a release that came before the layer loaded, where the grid stands now', () => {
      const box = vi
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockReturnValue({ left: 100, top: 50, width: 600, height: 400 } as DOMRect);
      mockGetGridCoords.mockReturnValue({ x: gridUnits(3), y: gridUnits(1) });
      useInteractionStore.getState().holdPlacementRelease({ x: 0.5, y: 0.25 });
      render(<Harness />);
      expect(mockGetGridCoords).toHaveBeenCalledWith(400, 150);
      box.mockRestore();
      expect(bins().filter((b) => b.layerId === LAYER && b.id !== 'blocker')).toEqual([
        expect.objectContaining({ x: 3, y: 1, linkedDesignId: 'd1' }),
      ]);
      expect(placement()).toBeNull();
    });

    it('keeps placement open for clicks when a held release lands on a blocked spot', () => {
      mockGetGridCoords.mockReturnValue({ x: gridUnits(0), y: gridUnits(0) });
      useInteractionStore.getState().holdPlacementRelease({ x: 0.1, y: 0.9 });
      const { container } = render(<Harness />);
      expect(bins()).toHaveLength(2);
      expect(placement()).toMatchObject({ ghost: { x: 0, y: 0 } });
      expect(placement()?.drag).toBeUndefined();
      expect(placement()?.release).toBeUndefined();
      expect(ghostEl(container)?.getAttribute('data-tone')).toBe('blocked');
    });

    const addPlain = (id: string, x: number, y: number, width = 1) => {
      const { linkedDesignId: _linked, ...plain } = bin(id, x, y);
      useLayoutStore.setState((s) => ({
        layout: { ...s.layout, bins: [...s.layout.bins, { ...plain, width: gridUnits(width) }] },
      }));
    };
    const linkOf = (id: string) => bins().find((b) => b.id === id)?.linkedDesignId;

    it('links a bin with no design of its size, with an undoable toast', () => {
      addPlain('plain', 3, 1);
      const { container } = render(<Harness />);
      pointer('pointerMove', layer(container), { x: 3, y: 1 });
      expect(placement()?.link).toEqual({ binId: 'plain', fits: true });
      expect(ghostEl(container)?.getAttribute('data-tone')).toBe('proposed');
      pointer('pointerUp', layer(container), { x: 3, y: 1 });
      expect(linkOf('plain')).toBe('d1');
      expect(bins()).toHaveLength(3);
      expect(placement()).toBeNull();
      expect(useSelectionStore.getState().selectedBinIds).toEqual(['plain']);
      const toast = useToastStore.getState().toasts.at(-1);
      expect(toast?.message).toBe('Linked to "Tray"');
      act(() => void toast?.action?.onClick());
      expect(linkOf('plain')).toBeUndefined();
    });

    it('undoes nothing from the toast once a later change is on top', () => {
      addPlain('plain', 3, 1);
      const { container } = render(<Harness />);
      pointer('pointerMove', layer(container), { x: 3, y: 1 });
      pointer('pointerUp', layer(container), { x: 3, y: 1 });
      const top = useHistoryStore.getState().past.at(-1);
      if (top === undefined) throw new Error('the link made no history step');
      useHistoryStore.setState((h) => ({
        past: [...h.past, { ...top, layout: { ...useLayoutStore.getState().layout } }],
      }));
      const steps = useHistoryStore.getState().past.length;
      act(() => void useToastStore.getState().toasts.at(-1)?.action?.onClick());
      expect(useHistoryStore.getState().past).toHaveLength(steps);
      expect(linkOf('plain')).toBe('d1');
    });

    it('offers no Undo button in a shared layout', () => {
      collab.value = true;
      addPlain('plain', 3, 1);
      const { container } = render(<Harness />);
      pointer('pointerMove', layer(container), { x: 3, y: 1 });
      pointer('pointerUp', layer(container), { x: 3, y: 1 });
      expect(linkOf('plain')).toBe('d1');
      expect(useToastStore.getState().toasts.at(-1)?.action).toBeUndefined();
    });

    it('links nothing on a bin of another size, and keeps placement open for clicks', () => {
      addPlain('wide', 2, 2, 2);
      const { container } = render(<Harness />);
      pointer('pointerMove', layer(container), { x: 2, y: 2 });
      expect(placement()?.link).toEqual({ binId: 'wide', fits: false });
      expect(ghostEl(container)?.getAttribute('data-tone')).toBe('blocked');
      pointer('pointerUp', layer(container), { x: 2, y: 2 });
      expect(linkOf('wide')).toBeUndefined();
      expect(placement()).toMatchObject({ ghost: { x: 2, y: 2 } });
      expect(placement()?.drag).toBeUndefined();
      expect(placement()?.link).toBeUndefined();
    });

    // A 2×2 L whose front-left unit is empty: half-unit cells, row 0 at the front.
    const L_MASK = {
      cols: 4,
      rows: 4,
      cells: [0, 0, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] as (0 | 1)[],
    };
    const dragShaped = () =>
      useInteractionStore.getState().startPlacement(
        {
          source: 'tray',
          layoutId: null,
          name: 'Tray',
          height: heightUnits(3),
          designId: designId('d1'),
          cellMask: L_MASK,
        },
        ghost(2, 0, 2, 2),
        { drag: true }
      );

    it('drops nothing on a bin that cannot take the design, even under an empty cell', () => {
      addPlain('plain', 1, 1);
      // The tray registers the design, so a placed bin takes its shape.
      registerLinkedSlantResolver((id) => (id === 'd1' ? { cellMask: L_MASK } : undefined));
      try {
        dragShaped();
        const { container } = render(<Harness />);
        pointer('pointerMove', layer(container), { x: 1, y: 1 });
        expect(placement()?.link).toEqual({ binId: 'plain', fits: false });
        expect(ghostEl(container)?.getAttribute('data-tone')).toBe('blocked');
        pointer('pointerUp', layer(container), { x: 1, y: 1 });
        expect(bins()).toHaveLength(3);
        expect(linkOf('plain')).toBeUndefined();
        expect(placement()).toMatchObject({ ghost: { x: 1, y: 1 } });
      } finally {
        registerLinkedSlantResolver(null);
      }
    });

    it('shows the design on a bin turned the way the bin stands', () => {
      const square = (id: string, x: number, halfTurned: boolean) => {
        const { linkedDesignId: _linked, ...plain } = bin(id, x, 1);
        return {
          ...plain,
          width: gridUnits(2),
          depth: gridUnits(2),
          ...(halfTurned ? { halfTurned: true } : {}),
        };
      };
      useLayoutStore.setState((s) => ({
        layout: {
          ...s.layout,
          bins: [...s.layout.bins, square('upright', 1, false), square('turned', 3, true)],
        },
      }));
      dragShaped();
      const { container } = render(<Harness />);
      const outline = () => ghostEl(container)?.querySelector('path')?.getAttribute('d');
      pointer('pointerMove', layer(container), { x: 1, y: 1 });
      expect(placement()?.link).toEqual({ binId: 'upright', fits: true });
      const upright = outline();
      pointer('pointerMove', layer(container), { x: 3, y: 1 });
      expect(placement()?.link).toEqual({ binId: 'turned', fits: true });
      expect(upright).toBeTruthy();
      expect(outline()).toBeTruthy();
      expect(outline()).not.toBe(upright);
    });

    it('leaves a linked bin alone, and forgets the target off the grid', () => {
      addPlain('plain', 3, 1);
      const { container } = render(<Harness />);
      pointer('pointerMove', layer(container), { x: 0, y: 0 });
      expect(placement()?.link).toBeUndefined();
      pointer('pointerMove', layer(container), { x: 3, y: 1 });
      expect(placement()?.link?.binId).toBe('plain');
      pointer('pointerLeave', layer(container), null);
      expect(placement()?.link).toBeUndefined();
    });

    it('links on a release that came before the layer loaded', () => {
      addPlain('plain', 3, 1);
      mockGetGridCoords.mockReturnValue({ x: gridUnits(3), y: gridUnits(1) });
      useInteractionStore.getState().holdPlacementRelease({ x: 0.7, y: 0.5 });
      render(<Harness />);
      expect(linkOf('plain')).toBe('d1');
      expect(placement()).toBeNull();
    });

    it('keeps the ghost where a held release over a refused bin let go', () => {
      addPlain('narrow', 3, 1);
      mockGetGridCoords.mockReturnValue({ x: gridUnits(3), y: gridUnits(1) });
      useInteractionStore.getState().holdPlacementRelease({ x: 0.7, y: 0.5 });
      useInteractionStore.getState().setPlacementGhost({ ...ghost(0, 2), width: gridUnits(2) });
      render(<Harness />);
      expect(linkOf('narrow')).toBeUndefined();
      expect(bins()).toHaveLength(3);
      expect(placement()).toMatchObject({ ghost: { x: 3, y: 1 } });
      expect(placement()?.drag).toBeUndefined();
    });

    it('follows a finger that drags from the tab', () => {
      const { container } = render(<Harness />);
      pointer('pointerMove', layer(container), { x: 2, y: 2 }, 'touch');
      expect(placement()?.ghost).toMatchObject({ x: 2, y: 2 });
      pointer('pointerUp', layer(container), { x: 2, y: 2 }, 'touch');
      expect(bins().some((b) => b.x === 2 && b.y === 2 && b.layerId === LAYER)).toBe(true);
    });
  });
});
