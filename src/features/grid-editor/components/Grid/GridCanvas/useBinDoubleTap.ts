import { useEffect, useRef } from 'react';
import type { MouseEvent, PointerEvent } from 'react';
import { useResponsive } from '@/shared/hooks';
import { useOpenInspector } from '@/shared/hooks/useOpenInspector';
import { LONG_PRESS_MS, TAP_SLOP_PX } from '../Bin/binConstants';

const DOUBLE_TAP_MS = 300;
const ACTION = '[data-selected-bin-action]';
/** What a browser sends after a tap. The mouse press would focus a field. */
const AFTER_TAP = ['mousedown', 'click', 'dblclick'] as const;

interface Press {
  readonly pointerId: number;
  /** Null for a press beside the bins: an empty cell, or a handle past its bin's edge. */
  readonly binId: string | null;
  readonly onAction: boolean;
  readonly x: number;
  readonly y: number;
  readonly at: number;
  /** It went past the slop at some point, so it is a drag, also when it comes back. */
  readonly moved: boolean;
}

export interface BinDoubleTapHandlers {
  readonly onPointerDownCapture: (e: PointerEvent) => void;
  readonly onClickCapture: (e: MouseEvent) => void;
}

/** The bin whose box holds the press. A resize handle also reaches over the bins beside its own. */
function pressedBin(e: PointerEvent): Pick<Press, 'binId' | 'onAction'> {
  const el = (e.target as Element).closest<HTMLElement>(`[data-bin-id], ${ACTION}`);
  if (!el) return { binId: null, onAction: false };
  const { left, right, top, bottom } = el.getBoundingClientRect();
  const isInside =
    e.clientX >= left && e.clientX <= right && e.clientY >= top && e.clientY <= bottom;
  const { binId, selectedBinAction } = el.dataset;
  return {
    binId: isInside ? (binId ?? selectedBinAction ?? null) : null,
    onAction: binId === undefined,
  };
}

/**
 * Opens the inspector on a double-tap on a bin. The first tap selects the bin,
 * which puts the resize handles and the action button over it. On a small bin
 * they leave no free spot, so the canvas watches the taps, not the bin.
 *
 * All times are event times: a slow device can take longer than a double-tap to
 * draw the inspector, and only then handles the click of the tap that opened it.
 */
export function useBinDoubleTap(): BinDoubleTapHandlers {
  const { isTouchDevice, isMobile } = useResponsive();
  const openInspector = useOpenInspector(isMobile);
  const pressRef = useRef<Press | null>(null);
  const lastTapRef = useRef<{ binId: string; at: number } | null>(null);
  const actionBlockedUntilRef = useRef(0);
  const openedUntilRef = useRef(0);
  const stoppedClickRef = useRef(false);

  // On the window: a resize captures the pointer on the body, past the canvas.
  useEffect(() => {
    if (!isTouchDevice) return;
    const handlePointerMove = (e: globalThis.PointerEvent): void => {
      const press = pressRef.current;
      if (press === null || press.pointerId !== e.pointerId || press.moved) return;
      const moved = Math.hypot(e.clientX - press.x, e.clientY - press.y) > TAP_SLOP_PX;
      if (moved) pressRef.current = { ...press, moved };
    };
    const handlePointerUp = (e: globalThis.PointerEvent): void => {
      handlePointerMove(e);
      const press = pressRef.current;
      if (press === null || press.pointerId !== e.pointerId) return;
      pressRef.current = null;

      const at = e.timeStamp;
      // A browser stamps the click with the time of the release, or with the time it sends it.
      const clickUntil = performance.now() + DOUBLE_TAP_MS;
      const lastTap = lastTapRef.current;
      lastTapRef.current = null;
      // A drag ends without a click on what is under the finger, so the next tap is a new one.
      if (!press.onAction && !press.moved) actionBlockedUntilRef.current = clickUntil;

      const { binId } = press;
      if (binId === null || press.moved || at - press.at >= LONG_PRESS_MS) return;
      if (lastTap?.binId !== binId || at - lastTap.at >= DOUBLE_TAP_MS) {
        lastTapRef.current = { binId, at };
        return;
      }
      actionBlockedUntilRef.current = clickUntil;
      if (openInspector() && e.pointerType !== 'mouse') openedUntilRef.current = clickUntil;
    };
    // The click of the opening tap goes to whatever the inspector put under the finger,
    // such as the tablet backdrop, which closes the panel again. That is outside the
    // canvas, and Safari sends the click also when the page prevents the touchend.
    const stopOpeningTap = (e: Event): void => {
      // A double-click has a time of its own, but always follows its click.
      const isOpeningTap =
        e.type === 'dblclick' ? stoppedClickRef.current : e.timeStamp < openedUntilRef.current;
      if (e.type === 'click') stoppedClickRef.current = isOpeningTap;
      if (!isOpeningTap) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    for (const type of AFTER_TAP) window.addEventListener(type, stopOpeningTap, true);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      for (const type of AFTER_TAP) window.removeEventListener(type, stopOpeningTap, true);
    };
  }, [isTouchDevice, openInspector]);

  return {
    onPointerDownCapture: (e) => {
      if (!isTouchDevice || !e.isPrimary) return;
      // On a wider screen a mouse double-click opens the label box.
      const taps = e.button === 0 && (isMobile || e.pointerType !== 'mouse');
      pressRef.current = taps
        ? {
            ...pressedBin(e),
            pointerId: e.pointerId,
            x: e.clientX,
            y: e.clientY,
            at: e.timeStamp,
            moved: false,
          }
        : null;
    },
    // The late click of a tap would press the action button that the tap itself brought.
    onClickCapture: (e) => {
      const onAction = (e.target as Element).closest(ACTION) !== null;
      if (onAction && e.timeStamp < actionBlockedUntilRef.current) e.stopPropagation();
    },
  };
}
