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

/** Movement past this many pixels turns a press on a card into a drag. */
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
  ended: boolean;
}

const overGrid = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('[data-placement-layer]') !== null;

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
  const stop = useRef<() => void>(() => {});

  useEffect(
    () => () => {
      const g = gesture.current;
      stop.current();
      // An unmount mid-drag leaves placement open for clicks, with no release to wait for.
      if (g?.placing === true) useInteractionStore.getState().endPlacementDrag();
    },
    []
  );

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>, design: TrayDesign) => {
    clickAfterDrag.current = false;
    if (!design.fits || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    stop.current();
    const card = e.currentTarget;
    const g: Gesture = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      design,
      card,
      // Read at the press, so a drag rarely waits for it. A plain click reads it again.
      loaded: readPlaceable(design.id),
      started: false,
      placing: false,
      ended: false,
    };
    gesture.current = g;

    const finish = () => {
      g.ended = true;
      stop.current();
      gesture.current = null;
      setDrag(null);
    };
    const cancelPlacement = () => {
      if (g.placing && useInteractionStore.getState().placement?.drag === true) {
        useInteractionStore.getState().endPlacement();
      }
    };

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== g.pointerId) return;
      // A touch press captures its pointer to the element under the finger, so the grid
      // would never see it. Chrome applies that capture after the pointerdown handlers run.
      const holder = ev.target;
      if (holder instanceof Element && holder.hasPointerCapture(ev.pointerId)) {
        holder.releasePointerCapture(ev.pointerId);
      }
      if (g.placing && useInteractionStore.getState().placement === null) {
        // Esc ended placement during the drag.
        finish();
        return;
      }
      if (!g.started) {
        if (Math.hypot(ev.clientX - g.startX, ev.clientY - g.startY) < DRAG_THRESHOLD_PX) return;
        g.started = true;
        void g.loaded.then((design) => {
          if (g.ended) return;
          if (design === null) loadFailed(t);
          g.placing = design !== null && startTrayPlacement(design, t, { drag: true });
          if (!g.placing) finish();
        });
      }
      setDrag({
        id: g.design.id,
        name: g.design.name,
        x: ev.clientX,
        y: ev.clientY,
        overGrid: overGrid(ev.target),
      });
    };
    // The placement layer takes a release over the grid first: React handles it at the root.
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== g.pointerId) return;
      clickAfterDrag.current = g.started && ev.target instanceof Node && g.card.contains(ev.target);
      cancelPlacement();
      finish();
    };
    const onCancel = (ev: PointerEvent) => {
      if (ev.pointerId !== g.pointerId) return;
      cancelPlacement();
      finish();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    stop.current = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      stop.current = () => {};
    };
  };

  const takeClick = () => {
    const taken = clickAfterDrag.current;
    clickAfterDrag.current = false;
    return taken;
  };

  return { drag, onPointerDown, takeClick };
}
