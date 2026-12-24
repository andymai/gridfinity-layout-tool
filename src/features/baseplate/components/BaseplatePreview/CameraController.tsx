import { useRef, useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { PerspectiveCamera, OrthographicCamera } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import type { RefObject } from 'react';
import { distanceToOrthoZoom, viewDistance } from '@/shared/utils/cameraProjection';
import { CAMERA_FOV, calculateMaxOrbitDistance, calculateFarPlane } from './cameraUtils';
import { CAMERA_PRESETS } from '@/shared/utils/cameraPresets';
import { followStack, shiftView } from './recenterView';
import type { WholeFrame } from './useBaseplatePresetTransition';

/** A change of the framing distance that is worth a move of the camera. */
const REFRAME_THRESHOLD = 0.1;

/** A camera this much closer than the framing distance looks at a part on purpose. */
const CLOSE_UP = 0.8;

const change = (from: number, to: number): number => Math.abs(to - from) / from;

function setCameraFar(camera: THREE.Camera, far: number): void {
  if (!(camera instanceof PerspectiveCamera)) return;
  camera.far = far;
  camera.updateProjectionMatrix();
}

/** Outside-of-hook helper to keep the react-hooks immutability rule satisfied. */
function setOrthoZoom(ortho: OrthographicCamera, zoom: number): void {
  ortho.zoom = zoom;
  ortho.updateProjectionMatrix();
}

/**
 * Camera controller that frames the baseplate on mount, and again when it needs
 * another distance. Also exposes invalidate to hooks outside Canvas context via
 * invalidateRef.
 */
export function CameraController({
  controlsRef,
  invalidateRef,
  whole,
  plateSize,
  copies,
  strideMm,
  topCutMm,
  cutOpen,
  reframe,
}: {
  readonly controlsRef: RefObject<OrbitControlsType | null>;
  readonly invalidateRef: RefObject<(() => void) | null>;
  readonly whole: WholeFrame;
  /** Differs when the plate itself does, and not for a stack that is pulled apart. */
  readonly plateSize: string;
  /** How many plates each tower of a stack has. Empty for a plate. */
  readonly copies: string;
  /** From one copy of a stack to the next, and 0 for a plate. */
  readonly strideMm: number;
  /** Where a cut from above is, or null without one. */
  readonly topCutMm: number | null;
  readonly cutOpen: boolean;
  readonly reframe: (sizeChanged: boolean) => void;
}) {
  const { camera, invalidate, size, get } = useThree();
  const initializedRef = useRef(false);

  // Expose invalidate to hooks outside Canvas context
  useEffect(() => {
    invalidateRef.current = invalidate;
  }, [invalidate, invalidateRef]);

  const aspect = size.width > 0 && size.height > 0 ? size.width / size.height : 1;
  const { center, distance: idealDistance } = useMemo(() => whole(aspect), [whole, aspect]);
  const [x, y, z] = center;
  const binCenter = useMemo(() => new THREE.Vector3(x, y, z), [x, y, z]);

  // Keep the far plane ahead of the user's zoom-out range. Without this,
  // the geometry's farthest corner clips off-screen at maximum zoom for
  // large baseplates (50×50 + 100mm padding pushes the corner past 21m).
  useEffect(() => {
    // Same live-camera read as the framing init below: on first mount the
    // `camera` closure is still R3F's throwaway default, so setting far on it
    // leaves the real camera at its seed far value (large baseplates clip for
    // one frame). `camera` stays in the deps so a projection swap re-runs this.
    const targetFar = calculateFarPlane(calculateMaxOrbitDistance(idealDistance));
    setCameraFar(get().camera, targetFar);
    invalidate();
  }, [camera, idealDistance, invalidate, get]);

  const shown = useMemo(
    () => ({ plateSize, copies, strideMm, topCutMm, heightMm: z * 2, x, y }),
    [plateSize, copies, strideMm, topCutMm, x, y, z]
  );
  const shownRef = useRef(shown);
  /** The plate that the distance to it is right for. */
  const fittedRef = useRef(whole);
  const framedDistanceRef = useRef(idealDistance);
  useEffect(() => {
    const before = shownRef.current;
    shownRef.current = shown;
    const framedDistance = framedDistanceRef.current;
    const controls = controlsRef.current;
    if (!initializedRef.current) {
      // Read the live default camera, not the closure value. drei's
      // makeDefault swaps the real camera in during a layout effect that only
      // takes hold on the *next* render, so the closure here still points at
      // R3F's throwaway initial camera. Framing that one would latch
      // initializedRef and leave the real camera stuck at its seed position.
      const activeCamera = get().camera;
      const direction = new THREE.Vector3(...CAMERA_PRESETS.top).normalize();
      activeCamera.position.copy(direction.multiplyScalar(idealDistance).add(binCenter));
      activeCamera.up.set(0, 0, 1);
      activeCamera.lookAt(binCenter);
      if (activeCamera instanceof OrthographicCamera && size.height > 0) {
        setOrthoZoom(activeCamera, distanceToOrthoZoom(idealDistance, CAMERA_FOV, size.height));
      }
      if (controls) {
        controls.target.copy(binCenter);
        controls.update();
      }
      framedDistanceRef.current = idealDistance;
      fittedRef.current = whole;
      // Until then these are the controls of the throwaway camera, and its own ones
      // would start on a target from before.
      initializedRef.current = controls?.object === activeCamera;
      return;
    }
    if (!controls) return;

    const closeUp = viewDistance(controls, CAMERA_FOV) < framedDistance * CLOSE_UP;
    const { x: atX, y: atY, z: atZ } = controls.target;
    const nextZ = followStack(atZ, before, shown, closeUp);
    // What a close-up or a cut shows stays at its place on the grid when the padding changes.
    const stays = closeUp || cutOpen;
    const nextX = stays ? atX : atX + shown.x - before.x;
    const nextY = stays ? atY : atY + shown.y - before.y;
    if (nextX !== atX || nextY !== atY || nextZ !== atZ) {
      shiftView(controls, [atX, atY, atZ], [nextX, nextY, nextZ]);
    }

    // A stack that is pulled apart asks for another distance too, and is no other plate.
    if (shown.plateSize === before.plateSize) fittedRef.current = whole;
    const newSize =
      shown.copies !== before.copies ||
      change(fittedRef.current(aspect).distance, idealDistance) > REFRAME_THRESHOLD;
    // Small changes add up: a window can get narrower one pixel at a time.
    if (!newSize && change(framedDistance, idealDistance) <= REFRAME_THRESHOLD) return;
    framedDistanceRef.current = idealDistance;
    fittedRef.current = whole;
    // The same plate in another window, or a stack pulled apart: a close-up stays there.
    if (newSize || !closeUp) reframe(newSize);
  }, [
    shown,
    whole,
    aspect,
    idealDistance,
    binCenter,
    camera,
    cutOpen,
    controlsRef,
    reframe,
    size.height,
    get,
  ]);

  return null;
}
