import { useRef, useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { PerspectiveCamera, OrthographicCamera } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import type { RefObject } from 'react';
import { distanceToOrthoZoom } from '@/shared/utils/cameraProjection';
import {
  CAMERA_FOV,
  calculateMaxOrbitDistance,
  calculateFarPlane,
  viewDistance,
} from './cameraUtils';
import { CAMERA_PRESETS } from '@/shared/utils/cameraPresets';
import { recenterView } from './recenterView';
import type { WholeFrame } from './useBaseplatePresetTransition';

/** A change of the framing distance that is worth a move of the camera. */
const REFRAME_THRESHOLD = 0.1;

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
  reframe,
}: {
  readonly controlsRef: RefObject<OrbitControlsType | null>;
  readonly invalidateRef: RefObject<(() => void) | null>;
  readonly whole: WholeFrame;
  /** Differs when the plate itself does, and not for a stack that is pulled apart. */
  readonly plateSize: string;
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

  const centeredOnRef = useRef(binCenter);
  useEffect(() => {
    const before = centeredOnRef.current;
    centeredOnRef.current = binCenter;
    const controls = controlsRef.current;
    if (controls && initializedRef.current) recenterView(controls, before, binCenter);
  }, [binCenter, controlsRef]);

  const framedRef = useRef({ distance: idealDistance, plateSize });
  useEffect(() => {
    const framed = framedRef.current;
    const change = Math.abs(idealDistance - framed.distance) / framed.distance;
    const matters = !initializedRef.current || change > REFRAME_THRESHOLD;
    // Small changes add up: a window can get narrower one pixel at a time.
    framedRef.current = { distance: matters ? idealDistance : framed.distance, plateSize };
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
      initializedRef.current = true;
      return;
    }
    if (!controls || !matters) return;

    // The same plate in another window, or a stack pulled apart: a close-up stays there.
    const sizeChanged = plateSize !== framed.plateSize;
    const near = viewDistance(controls) < framed.distance * (1 - REFRAME_THRESHOLD);
    if (!sizeChanged && near) return;
    reframe(sizeChanged);
  }, [plateSize, idealDistance, binCenter, controlsRef, reframe, size.height, get]);

  return null;
}
