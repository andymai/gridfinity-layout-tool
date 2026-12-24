import { useRef, useEffect, useMemo } from 'react';
import { useThree, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PerspectiveCamera, OrthographicCamera } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import type { RefObject } from 'react';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { distanceToOrthoZoom } from '@/shared/utils/cameraProjection';
import {
  CAMERA_FOV,
  calculateIdealDistance,
  calculateStackIdealDistance,
  calculateMaxOrbitDistance,
  calculateFarPlane,
} from './cameraUtils';
import { CAMERA_PRESETS } from '@/shared/utils/cameraPresets';
import { easeOutCubic } from '@/shared/utils/easing';
import { isCentered, recenterView } from './recenterView';

function setCameraFar(camera: THREE.Camera, far: number): void {
  if (!(camera instanceof PerspectiveCamera)) return;
  camera.far = far;
  camera.updateProjectionMatrix();
}

const REFIT_DURATION = 300;

/** Outside-of-hook helper to keep the react-hooks immutability rule satisfied. */
function setOrthoZoom(ortho: OrthographicCamera, zoom: number): void {
  ortho.zoom = zoom;
  ortho.updateProjectionMatrix();
}

/**
 * Camera controller that frames the baseplate on mount.
 * Also exposes invalidate to hooks outside Canvas context via invalidateRef.
 */
export function CameraController({
  controlsRef,
  invalidateRef,
  width,
  depth,
  gridUnitMm,
  gridUnitMmY,
  paddingLeft,
  paddingRight,
  paddingFront,
  paddingBack,
  stackEnabled = false,
  stackBounds = null,
}: {
  controlsRef: RefObject<OrbitControlsType | null>;
  invalidateRef: RefObject<(() => void) | null>;
  width: number;
  depth: number;
  gridUnitMm: number;
  gridUnitMmY: number;
  paddingLeft: number;
  paddingRight: number;
  paddingFront: number;
  paddingBack: number;
  stackEnabled?: boolean;
  stackBounds?: { widthMm: number; depthMm: number; heightMm: number } | null;
}) {
  const { camera, invalidate, size, get } = useThree();
  const initializedRef = useRef(false);

  // Expose invalidate to hooks outside Canvas context
  useEffect(() => {
    invalidateRef.current = invalidate;
  }, [invalidate, invalidateRef]);

  const aspect = size.width > 0 && size.height > 0 ? size.width / size.height : 1;

  const stackActive = stackEnabled && stackBounds !== null && stackBounds.heightMm > 0;
  const totalH = stackActive ? stackBounds.heightMm : GRIDFINITY_SPEC.BASEPLATE_HEIGHT;
  const binCenter = useMemo(() => new THREE.Vector3(0, 0, totalH / 2), [totalH]);
  const idealDistance = useMemo(() => {
    if (stackActive) {
      return calculateStackIdealDistance(
        stackBounds.widthMm,
        stackBounds.depthMm,
        stackBounds.heightMm,
        CAMERA_FOV
      );
    }
    return calculateIdealDistance(
      width,
      depth,
      gridUnitMm,
      paddingLeft,
      paddingRight,
      paddingFront,
      paddingBack,
      CAMERA_FOV,
      aspect,
      gridUnitMmY
    );
  }, [
    width,
    depth,
    gridUnitMm,
    gridUnitMmY,
    paddingLeft,
    paddingRight,
    paddingFront,
    paddingBack,
    aspect,
    stackActive,
    stackBounds,
  ]);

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

  /** A move that frames the plate again, and how much of it is done. */
  const refitRef = useRef<{ readonly startTime: number; done: number } | null>(null);
  const prevAspectRef = useRef(aspect);
  const prevDistanceRef = useRef<number | null>(null);

  useEffect(() => {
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
      if (controlsRef.current) {
        controlsRef.current.target.copy(binCenter);
        controlsRef.current.update();
      }
      prevDistanceRef.current = idealDistance;
      initializedRef.current = true;
      return;
    }

    const prevDistance = prevDistanceRef.current ?? idealDistance;
    const distanceChange = Math.abs(idealDistance - prevDistance) / prevDistance;

    const target = controlsRef.current?.target;
    const resized = prevAspectRef.current !== aspect;
    const closeUp = target !== undefined && !isCentered(target, binCenter);
    if (distanceChange > 0.1 && !(resized && closeUp)) {
      refitRef.current = { startTime: performance.now(), done: 0 };
    }

    prevAspectRef.current = aspect;
    prevDistanceRef.current = idealDistance;
  }, [aspect, idealDistance, binCenter, controlsRef, size.height, get]);

  const centeredOnRef = useRef(binCenter);
  useEffect(() => {
    if (controlsRef.current && initializedRef.current) {
      recenterView(controlsRef.current, centeredOnRef.current, binCenter);
    }
    centeredOnRef.current = binCenter;
  }, [binCenter, controlsRef]);

  // Each frame takes a share of what is left from where the camera is now, so a
  // turn, a resize or another projection on the way still ends on the plate.
  useFrame(() => {
    const refit = refitRef.current;
    const controls = controlsRef.current;
    if (!refit || !controls) return;
    const progress = Math.min((performance.now() - refit.startTime) / REFIT_DURATION, 1);
    const done = easeOutCubic(progress);
    const share = progress < 1 ? (done - refit.done) / (1 - refit.done) : 1;
    refit.done = done;

    const eye = camera.position.clone().sub(controls.target);
    controls.target.lerp(binCenter, share);
    if (camera instanceof OrthographicCamera) {
      const zoom = distanceToOrthoZoom(idealDistance, CAMERA_FOV, Math.max(1, size.height));
      setOrthoZoom(camera, THREE.MathUtils.lerp(camera.zoom, zoom, share));
    } else {
      eye.setLength(THREE.MathUtils.lerp(eye.length(), idealDistance, share));
    }
    camera.position.copy(controls.target).add(eye);
    controls.update();
    invalidate();
    if (progress >= 1) refitRef.current = null;
  });

  return null;
}
