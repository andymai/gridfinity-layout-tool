/**
 * Space-drag and middle-button pan for a 2D canvas. Pointer deltas move the
 * camera center in world mm (screen px ÷ zoom, Y inverted because world Y
 * points up).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { focusFromKeyboard } from '@/design-system/focusFromKeyboard';

export interface CanvasPanApi {
  readonly spaceHeld: boolean;
  readonly isPanning: boolean;
  /** Returns true when the event started a pan — the caller must then NOT
   *  hand the same event to the draw/move interaction. */
  readonly onPointerDown: (
    e: Pick<PointerEvent, 'button' | 'clientX' | 'clientY' | 'preventDefault'>
  ) => boolean;
}

/** Space belongs to a focused field, a switch or a radio. */
const focusOwnsSpace = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  !!target.closest(
    'input, textarea, [contenteditable="true"], [role="switch"], [role="radio"], [data-popover]'
  );

const pressesOnSpace = (target: EventTarget | null): boolean =>
  target instanceof HTMLButtonElement || target instanceof HTMLSelectElement;

export function useCanvasPan(
  setCameraCenter: React.Dispatch<React.SetStateAction<{ x: number; y: number }>>,
  zoom: number
): CanvasPanApi {
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const spaceHeldRef = useRef(false);
  const lastClientRef = useRef<{ x: number; y: number } | null>(null);
  const zoomRef = useRef(zoom);
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  useEffect(() => {
    const setSpace = (held: boolean): void => {
      spaceHeldRef.current = held;
      setSpaceHeld(held);
    };
    // A click leaves the focus on a tool button, and Space must still pan then.
    // Only the focus event tells the two apart: the key press itself makes the
    // browser match `:focus-visible`.
    let keyboardFocus: EventTarget | null = null;
    const noteFocus = (target: EventTarget | null): void => {
      keyboardFocus = target instanceof Element && focusFromKeyboard(target) ? target : null;
    };
    noteFocus(document.activeElement);
    const onFocusIn = (e: FocusEvent): void => noteFocus(e.target);
    // No focus event follows a click on the button that has the focus already.
    const onPress = (): void => {
      keyboardFocus = null;
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.code !== 'Space' || e.repeat || focusOwnsSpace(e.target)) return;
      if (e.target === keyboardFocus && pressesOnSpace(e.target)) return;
      e.preventDefault();
      setSpace(true);
    };
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.code === 'Space') setSpace(false);
    };
    // A missed keyup (tab switch mid-hold) must not leave pan mode stuck on.
    const onBlur = (): void => setSpace(false);
    window.addEventListener('focusin', onFocusIn);
    window.addEventListener('pointerdown', onPress, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('pointerdown', onPress, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useEffect(() => {
    if (!isPanning) return;
    const onEnd = (): void => {
      lastClientRef.current = null;
      setIsPanning(false);
    };
    const onMove = (e: PointerEvent): void => {
      const last = lastClientRef.current;
      if (!last) return;
      // No release arrives from a button that comes up outside the page.
      if (e.buttons === 0) {
        onEnd();
        return;
      }
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      lastClientRef.current = { x: e.clientX, y: e.clientY };
      const z = zoomRef.current;
      if (z <= 0) return;
      setCameraCenter((prev) => ({ x: prev.x - dx / z, y: prev.y + dy / z }));
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
    };
  }, [isPanning, setCameraCenter]);

  const onPointerDown = useCallback<CanvasPanApi['onPointerDown']>((e) => {
    const isPanStart = e.button === 1 || (e.button === 0 && spaceHeldRef.current);
    if (!isPanStart) return false;
    e.preventDefault();
    lastClientRef.current = { x: e.clientX, y: e.clientY };
    setIsPanning(true);
    return true;
  }, []);

  return { spaceHeld, isPanning, onPointerDown };
}
