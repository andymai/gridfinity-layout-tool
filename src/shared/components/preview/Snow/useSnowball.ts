import type { RefObject } from 'react';
import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import type { Object3D, Ray } from 'three';
import { Plane, Vector2, Vector3 } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import { pickModel } from '../measure/measureModel';
import { isDrag } from '../pointerTravel';
import { isOnViewCube } from '../ViewCube/viewCubePlace';
import type { Scoop, SnowCover } from './snowCover';
import type { Snowballs } from './snowballs';

/** The speed of a throw comes from this last part of the drag. */
const THROW_MS = 100;
/** A pointer that stood still this long lets the ball drop. */
const STILL_MS = 80;

interface SnowballInput {
  readonly balls: Snowballs;
  readonly cover: SnowCover;
  readonly modelRef: RefObject<Object3D | null>;
  readonly enabled: boolean;
  readonly viewCube: boolean;
}

interface Hold {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly scoop: Scoop;
  readonly plane: Plane;
  isHeld: boolean;
  trail: { readonly at: number; readonly place: Vector3 }[];
}

/**
 * A drag that starts on settled snow throws some of it. All other drags turn the
 * view, and so does each touch: on a phone, the bin fills most of the preview.
 */
export function useSnowball({ balls, cover, modelRef, enabled, viewCube }: SnowballInput): void {
  const { camera, gl, raycaster, controls, invalidate } = useThree();

  useEffect(() => {
    if (!enabled) return;
    const el = gl.domElement;
    const orbit = controls as OrbitControlsType | null;
    let hold: Hold | null = null;
    let frame = 0;

    const aim = (x: number, y: number): Ray => {
      const rect = el.getBoundingClientRect();
      const across = ((x - rect.left) / rect.width) * 2 - 1;
      raycaster.setFromCamera(new Vector2(across, 1 - ((y - rect.top) / rect.height) * 2), camera);
      return raycaster.ray;
    };

    const scoopAt = ({ clientX: x, clientY: y }: PointerEvent): Scoop | null => {
      if (viewCube && isOnViewCube({ x, y }, el.getBoundingClientRect())) return null;
      const model = modelRef.current;
      const scoop = model && cover.scoop(aim(x, y));
      if (!scoop) return null;
      const seen = pickModel(model, aim(x, y), null);
      return seen && seen.hit.distance < scoop.distance ? null : scoop;
    };

    const showCursor = (cursor: 'grab' | 'grabbing' | ''): void => {
      const own = ['grab', 'grabbing'].includes(el.style.cursor);
      if (own || el.style.cursor === '') el.style.cursor = cursor;
    };

    const onPointerDown = (e: PointerEvent): void => {
      if (e.target !== el || hold || !e.isPrimary || e.pointerType === 'touch') return;
      if (e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey || !orbit?.enabled) return;
      const scoop = scoopAt(e);
      if (!scoop) return;
      const facing = camera.getWorldDirection(new Vector3());
      const plane = new Plane().setFromNormalAndCoplanarPoint(facing, scoop.at);
      const { pointerId: id, clientX: x, clientY: y } = e;
      hold = {
        id,
        x,
        y,
        scoop,
        plane,
        isHeld: false,
        trail: [{ at: performance.now(), place: scoop.at }],
      };
      orbit.enabled = false;
    };

    const onPointerMove = (e: PointerEvent): void => {
      if (!hold) {
        if (e.target !== el || e.buttons !== 0 || e.pointerType === 'touch' || frame !== 0) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          showCursor(scoopAt(e) ? 'grab' : '');
        });
        return;
      }
      if (hold.id !== e.pointerId) return;
      // The button came up where the page could not see it.
      if (e.buttons === 0) {
        letGo();
        return;
      }
      if (!hold.isHeld) {
        if (!isDrag(Math.hypot(e.clientX - hold.x, e.clientY - hold.y), false)) return;
        hold.isHeld = true;
        balls.pickUp(hold.scoop);
        showCursor('grabbing');
      }
      const place = aim(e.clientX, e.clientY).intersectPlane(hold.plane, new Vector3());
      if (!place) return;
      balls.carry(place);
      const at = performance.now();
      hold.trail = [...hold.trail.filter((step) => at - step.at < THROW_MS), { at, place }];
      invalidate();
    };

    const letGo = (): void => {
      if (!hold) return;
      const { isHeld, trail } = hold;
      hold = null;
      if (orbit) orbit.enabled = true;
      showCursor('');
      if (!isHeld) return;
      const speed = new Vector3();
      const [first, last] = [trail.at(0), trail.at(-1)];
      if (first && last && last.at > first.at && performance.now() - last.at < STILL_MS) {
        speed.subVectors(last.place, first.place).multiplyScalar(1000 / (last.at - first.at));
      }
      balls.letGo(speed);
      invalidate();
    };
    const onPointerUp = (e: PointerEvent): void => {
      if (hold?.id === e.pointerId) letGo();
    };

    // Before the orbit controls, which would take the drag.
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('blur', letGo);
    return () => {
      cancelAnimationFrame(frame);
      letGo();
      showCursor('');
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('blur', letGo);
    };
  }, [balls, camera, controls, cover, enabled, gl, invalidate, modelRef, raycaster, viewCube]);
}
