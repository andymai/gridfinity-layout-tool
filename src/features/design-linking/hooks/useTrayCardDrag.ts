import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { isOk } from '@/core/result';
import { useInteractionStore } from '@/core/store/interaction';
import { useToastStore } from '@/core/store/toast';
import type { DesignId } from '@/core/types';
import {
  isLayoutPlaceableDesign,
  loadDesign,
  startTrayPlacement,
  type SavedDesign,
} from '@/features/bin-designer';
import { useTranslation, type TFunction } from '@/i18n';
import type { TrayDesign } from './useTrayDesigns';

const DRAG_THRESHOLD_PX = 6;

async function readPlaceable(id: DesignId): Promise<SavedDesign | null> {
  const loaded = await loadDesign(id);
  return isOk(loaded) && isLayoutPlaceableDesign(loaded.value) ? loaded.value : null;
}

const loadFailed = (t: TFunction) =>
  useToastStore.getState().addToast(t('binDesigner.addToLayout.failed'), 'error');

/** The stored design behind a card, or null with a toast when a layout cannot hold it. */
export async function loadPlaceable(id: DesignId, t: TFunction): Promise<SavedDesign | null> {
  const design = await readPlaceable(id);
  if (design === null) loadFailed(t);
  return design;
}

export interface TrayCardDrag {
  readonly id: DesignId;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  /** The pointer is over the grid, where the ghost takes the place of the chip. */
  readonly overGrid: boolean;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Gesture {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly design: TrayDesign;
  readonly card: HTMLElement;
  readonly loaded: Promise<SavedDesign | null>;
  started: boolean;
  /** Placement started for this drag; it ends when placement ends. */
  placing: boolean;
  /** A release over the grid that waits for the design to load. */
  release: Point | null;
  ended: boolean;
  stop: () => void;
}

const gridUnder = (target: EventTarget | null): Element | null =>
  target instanceof Element ? target.closest('[data-placement-area]') : null;

/**
 * Where a release landed on the grid, as a fraction of its size. The placement
 * bar opens above the grid when placement starts and moves it down, so a
 * screen point would miss by the bar's height.
 */
function pointOnGrid(grid: Element, ev: PointerEvent): Point | null {
  const box = grid.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0) return null;
  return { x: (ev.clientX - box.left) / box.width, y: (ev.clientY - box.top) / box.height };
}

/** Placement stays open for clicks, with no release to wait for. */
function abandon(g: Gesture) {
  g.stop();
  g.ended = true;
  if (g.placing) useInteractionStore.getState().endPlacementDrag();
}

/**
 * Drags a card from the Designs tab onto the grid. A press that moves past
 * the threshold starts placement in drag mode: the placement layer drops one
 * bin where the pointer is released over the grid. A release anywhere else
 * cancels it.
 */
export function useTrayCardDrag(): {
  readonly drag: TrayCardDrag | null;
  readonly onPointerDown: (e: ReactPointerEvent<HTMLElement>, design: TrayDesign) => void;
  /** True once for the click that ends a drag on its own card. */
  readonly takeClick: () => boolean;
} {
  const t = useTranslation();
  const [drag, setDrag] = useState<TrayCardDrag | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const clickAfterDrag = useRef(false);

  useEffect(
    () => () => {
      if (gesture.current !== null) abandon(gesture.current);
    },
    []
  );

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>, design: TrayDesign) => {
    clickAfterDrag.current = false;
    if (!design.fits || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (gesture.current !== null) abandon(gesture.current);
    const g: Gesture = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      design,
      card: e.currentTarget,
      // Read at the press, so a drag rarely waits for it. A plain click reads it again.
      loaded: readPlaceable(design.id),
      started: false,
      placing: false,
      release: null,
      ended: false,
      stop: () => {},
    };
    gesture.current = g;

    const settle = () => {
      g.stop();
      g.ended = true;
      if (gesture.current !== g) return;
      gesture.current = null;
      setDrag(null);
    };
    const cancel = () => {
      settle();
      if (g.placing && useInteractionStore.getState().placement?.drag === true) {
        useInteractionStore.getState().endPlacement();
      }
    };

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== g.pointerId) return;
      // A release outside the window can go unseen: the next move has no button down.
      if (ev.pointerType === 'mouse' && (ev.buttons & 1) === 0) {
        cancel();
        return;
      }
      // A touch press captures its pointer to the element under the finger, so the grid
      // would never see it. Chrome applies that capture after the pointerdown handlers run.
      const holder = ev.target;
      if (holder instanceof Element && holder.hasPointerCapture(ev.pointerId)) {
        holder.releasePointerCapture(ev.pointerId);
      }
      if (g.placing && useInteractionStore.getState().placement === null) {
        // Esc ended placement during the drag.
        settle();
        return;
      }
      if (!g.started) {
        if (Math.hypot(ev.clientX - g.startX, ev.clientY - g.startY) < DRAG_THRESHOLD_PX) return;
        g.started = true;
        void g.loaded.then((loaded) => {
          if (g.ended) return;
          if (loaded === null) loadFailed(t);
          g.placing = loaded !== null && startTrayPlacement(loaded, t, { drag: true });
          if (g.placing && g.release !== null) {
            useInteractionStore.getState().holdPlacementRelease(g.release);
          }
          if (!g.placing || g.release !== null) settle();
        });
      }
      setDrag({
        id: g.design.id,
        name: g.design.name,
        x: ev.clientX,
        y: ev.clientY,
        overGrid: gridUnder(ev.target) !== null,
      });
    };
    // React runs the placement layer's handler at its root, before this one on window.
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== g.pointerId) return;
      clickAfterDrag.current = g.started && ev.target instanceof Node && g.card.contains(ev.target);
      if (!g.started) {
        settle();
        return;
      }
      // The layer took the release, or Esc ended placement.
      if (g.placing && useInteractionStore.getState().placement?.drag !== true) {
        settle();
        return;
      }
      const grid = gridUnder(ev.target);
      const at = grid && pointOnGrid(grid, ev);
      if (at === null) {
        cancel();
        return;
      }
      // The placement layer or the design is still on its way, so the drop waits for it.
      if (g.placing) {
        useInteractionStore.getState().holdPlacementRelease(at);
        settle();
        return;
      }
      g.stop();
      setDrag(null);
      g.release = at;
    };
    const onCancel = (ev: PointerEvent) => {
      if (ev.pointerId === g.pointerId) cancel();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    g.stop = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
  };

  const takeClick = () => {
    const taken = clickAfterDrag.current;
    clickAfterDrag.current = false;
    return taken;
  };

  return { drag, onPointerDown, takeClick };
}
