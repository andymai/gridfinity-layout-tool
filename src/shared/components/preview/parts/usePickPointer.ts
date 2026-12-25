import { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import type { Ray } from 'three';
import { Vector2 } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import { isTextEntryTarget } from '@/shared/utils/formControlTarget';
import { isOnCutHandle } from '../cutView/cutHandle';
import { isDrag } from '../pointerTravel';
import { isOnViewCube } from '../ViewCube';

/** From the camera through a point of the window. */
export type Aim = (x: number, y: number) => Ray;

export interface Picks {
  readonly hover: (key: string | null) => void;
  readonly selected: () => string | null;
  readonly select: (key: string | null) => void;
  /** A click that found no key. The model can be under it all the same. */
  readonly missed?: (e: PointerEvent, aim: Aim) => void;
}

interface PickPointerInput {
  /** What is under the pointer. A new function means a new model, so nothing is hovered then. */
  readonly keyAt: (e: PointerEvent, aim: Aim) => string | null;
  /** The same object from one render to the next. */
  readonly picks: Picks;
  /** The cube is in its corner, and clicks there are its own. */
  readonly viewCube: boolean;
  /** Where the pointer is, in px of the window. */
  readonly onPoint: (x: number, y: number) => void;
  /** Whether something else on the page acts on a key. */
  readonly ownsKey?: (e: KeyboardEvent) => boolean;
}

/**
 * Hovers what is under the pointer, and selects it on a click. Like the measuring
 * tool, it casts its own ray, so it works on meshes that the scene's events skip.
 */
export function usePickPointer({ keyAt, picks, viewCube, onPoint, ownsKey }: PickPointerInput) {
  const { camera, gl, raycaster, controls, scene } = useThree();
  const press = useRef({ id: -1, x: 0, y: 0, moved: false });
  const frame = useRef(0);
  const lastHovered = useRef<string | null>(null);

  useEffect(() => {
    const el = gl.domElement;
    const down = press.current;

    const onCube = (x: number, y: number): boolean =>
      viewCube && isOnViewCube({ x, y }, el.getBoundingClientRect());

    const aim = (x: number, y: number): Ray => {
      const rect = el.getBoundingClientRect();
      const ndc = new Vector2(
        ((x - rect.left) / rect.width) * 2 - 1,
        -((y - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, camera);
      return raycaster.ray;
    };

    /** On something that shows in front of the model and has clicks of its own. */
    const onControl = ({ clientX: x, clientY: y }: PointerEvent): boolean => {
      if (onCube(x, y)) return true;
      aim(x, y);
      return isOnCutHandle(scene, raycaster);
    };

    const keyUnder = (e: PointerEvent): string | null => (onControl(e) ? null : keyAt(e, aim));

    const hover = (key: string | null): void => {
      // Something else on the page may have a part hovered now.
      if (key === null && lastHovered.current === null) return;
      picks.hover(key);
      lastHovered.current = key;
      if (key !== null) el.style.cursor = 'pointer';
      // The handle of a cut sets a cursor of its own.
      else if (el.style.cursor === 'pointer') el.style.cursor = '';
    };

    const stop = (): void => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };

    const onPointerDown = (e: PointerEvent): void => {
      // A second finger makes it a pinch, however little either of them moves.
      if (!e.isPrimary) {
        down.moved = true;
        return;
      }
      // Shift and drag measures, and the other buttons move the view.
      if (e.button !== 0 || e.shiftKey || onControl(e)) return;
      Object.assign(down, { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false });
    };

    const onPointerMove = (e: PointerEvent): void => {
      const touch = e.pointerType === 'touch';
      if (
        down.id === e.pointerId &&
        isDrag(Math.hypot(e.clientX - down.x, e.clientY - down.y), touch)
      ) {
        down.moved = true;
      }
      if (touch) return;
      if (e.buttons !== 0) {
        if (down.moved) hover(null);
        return;
      }
      onPoint(e.clientX, e.clientY);
      // The ray walks every triangle, so one a frame at most.
      if (frame.current !== 0) return;
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;
        hover(keyUnder(e));
      });
    };

    const onPointerUp = (e: PointerEvent): void => {
      if (down.id !== e.pointerId) return;
      down.id = -1;
      if (down.moved) return;
      const key = keyUnder(e);
      picks.select(key === picks.selected() ? null : key);
      if (key === null && !onControl(e)) picks.missed?.(e, aim);
    };

    // React tells a list that the pointer came in before `pointerleave` gets here.
    const onPointerOut = (): void => {
      stop();
      hover(null);
    };

    // The model turned, or below another one landed, under a pointer that did not move.
    const onTurn = (): void => hover(null);
    const turning = controls as OrbitControlsType | null;

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (isTextEntryTarget(e.target) || ownsKey?.(e)) return;
      if (picks.selected() !== null) picks.select(null);
    };

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerout', onPointerOut);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onKeyDown);
    turning?.addEventListener('change', onTurn);
    return () => {
      turning?.removeEventListener('change', onTurn);
      stop();
      hover(null);
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerout', onPointerOut);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [camera, controls, gl, keyAt, onPoint, ownsKey, picks, raycaster, scene, viewCube]);
}
