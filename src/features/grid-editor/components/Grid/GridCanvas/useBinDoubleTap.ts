import { useEffect, useRef } from 'react';
import type { MouseEvent, PointerEvent, TouchEvent } from 'react';
import { useResponsive } from '@/shared/hooks';
import { useOpenInspector } from '@/shared/hooks/useOpenInspector';
import { LONG_PRESS_MS, TAP_SLOP_PX } from '../Bin/binConstants';

const DOUBLE_TAP_MS = 300;
const ACTION = '[data-selected-bin-action]';

interface Press {
  readonly pointerId: number;
  readonly binId: string;
  readonly onAction: boolean;
  readonly x: number;
  readonly y: number;
  readonly at: number;
  /** It went past the slop at some point, so it is a drag, also when it comes back. */
  readonly moved: boolean;
}

export interface BinDoubleTapHandlers {
  readonly onPointerDownCapture: (e: PointerEvent) => void;
  readonly onTouchEnd: (e: TouchEvent) => void;
  readonly onClickCapture: (e: MouseEvent) => void;
  readonly onDoubleClickCapture: (e: MouseEvent) => void;
}

/** The bin whose box holds the press. A resize handle also reaches over the bins beside its own. */
function pressedBin(e: PointerEvent): { binId: string; onAction: boolean } | null {
  const el = (e.target as Element).closest<HTMLElement>(`[data-bin-id], ${ACTION}`);
  if (!el) return null;
  const { left, right, top, bottom } = el.getBoundingClientRect();
  if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) return null;
  const { binId, selectedBinAction } = el.dataset;
  const id = binId ?? selectedBinAction;
  return id === undefined ? null : { binId: id, onAction: binId === undefined };
}

/**
 * Opens the inspector on a double-tap on a bin. The first tap selects the bin,
 * which puts the resize handles and the action button over it. On a small bin
 * they leave no free spot, so the canvas watches the taps, not the bin.
 */
export function useBinDoubleTap(): BinDoubleTapHandlers {
  const { isTouchDevice, isMobile } = useResponsive();
  const openInspector = useOpenInspector(isMobile);
  const pressRef = useRef<Press | null>(null);
  const lastTapRef = useRef<{ binId: string; at: number } | null>(null);
  const actionBlockedUntilRef = useRef(0);
  const openedUntilRef = useRef(0);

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

      const now = Date.now();
      const lastTap = lastTapRef.current;
      lastTapRef.current = null;
      if (!press.onAction) actionBlockedUntilRef.current = now + DOUBLE_TAP_MS;

      if (press.moved || now - press.at >= LONG_PRESS_MS) return;
      if (lastTap?.binId !== press.binId || now - lastTap.at >= DOUBLE_TAP_MS) {
        lastTapRef.current = { binId: press.binId, at: now };
        return;
      }
      actionBlockedUntilRef.current = now + DOUBLE_TAP_MS;
      if (openInspector() && e.pointerType !== 'mouse') {
        openedUntilRef.current = now + DOUBLE_TAP_MS;
      }
    };
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [isTouchDevice, openInspector]);

  return {
    onPointerDownCapture: (e) => {
      if (!isTouchDevice || !e.isPrimary) return;
      // On a wider screen a mouse double-click opens the label box.
      const taps = e.button === 0 && (isMobile || e.pointerType !== 'mouse');
      const bin = taps ? pressedBin(e) : null;
      pressRef.current = bin && {
        ...bin,
        pointerId: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        at: Date.now(),
        moved: false,
      };
    },
    // Chrome sends the tap's click after this, to whatever is under the finger by
    // then: the tablet backdrop, which closes the panel again, or a button.
    onTouchEnd: (e) => {
      if (Date.now() < openedUntilRef.current) e.preventDefault();
    },
    // The same late click would press the action button that the tap itself brought.
    onClickCapture: (e) => {
      const onAction = (e.target as Element).closest(ACTION) !== null;
      if (onAction && Date.now() < actionBlockedUntilRef.current) e.stopPropagation();
    },
    // A pen sends no touchend, so its double-click still comes.
    onDoubleClickCapture: (e) => {
      if (Date.now() < openedUntilRef.current) e.stopPropagation();
    },
  };
}
