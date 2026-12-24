import { useRef, useEffect, useCallback } from 'react';
import type { RefObject } from 'react';
import type { OrthographicCamera } from 'three';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import type { CameraDirection, CameraView } from '@/shared/utils/cameraPresets';
import { viewDirection } from '@/shared/utils/cameraPresets';
import { distanceToOrthoZoom } from '@/shared/utils/cameraProjection';
import { easeOutCubic } from '@/shared/utils/easing';
import { CAMERA_FOV, TRANSITION_DURATION } from './cameraUtils';

/** What fills the view: a place to look at, and how far away the camera stands. */
export interface CameraFrame {
  readonly center: CameraDirection;
  readonly distance: number;
}

export type MoveCamera = (view: CameraView, frame?: CameraFrame) => void;

function setZoom(camera: OrthographicCamera, zoom: number): void {
  camera.zoom = zoom;
  camera.updateProjectionMatrix();
}

/**
 * Turns the camera to a view along an arc, not through the plate. It ends at
 * `whole`, for the viewport's aspect ratio, unless the move asks for a frame of
 * its own.
 */
export function useBaseplatePresetTransition(
  controlsRef: RefObject<OrbitControlsType | null>,
  invalidateRef: RefObject<(() => void) | null>,
  whole: (aspect: number) => CameraFrame
): MoveCamera {
  const animFrameRef = useRef<number | null>(null);

  const moveCamera = useCallback<MoveCamera>(
    (view, frame) => {
      const controls = controlsRef.current;
      if (!controls) return;

      const camera = controls.object;
      const viewport = controls.domElement;
      const aspect = viewport?.clientHeight ? viewport.clientWidth / viewport.clientHeight : 1;
      const { center, distance } = frame ?? whole(aspect);
      const startTarget = controls.target.clone();
      const endTarget = new THREE.Vector3(...center);

      // Angles are taken about the target of the same moment, since it can move too.
      const start = new THREE.Spherical().setFromVector3(camera.position.clone().sub(startTarget));
      const end = new THREE.Spherical().setFromVector3(
        new THREE.Vector3(...viewDirection(view)).normalize().multiplyScalar(distance)
      );
      const ortho = camera instanceof THREE.OrthographicCamera ? camera : null;
      const startZoom = ortho?.zoom ?? 1;
      const endZoom = viewport?.clientHeight
        ? distanceToOrthoZoom(distance, CAMERA_FOV, viewport.clientHeight)
        : startZoom;

      const startTime = performance.now();
      if (animFrameRef.current !== null) cancelAnimationFrame(animFrameRef.current);

      const animate = () => {
        const progress = Math.min((performance.now() - startTime) / TRANSITION_DURATION, 1);
        const eased = easeOutCubic(progress);
        const between = (from: number, to: number): number => from + (to - from) * eased;

        const target = startTarget.clone().lerp(endTarget, eased);
        const eye = new THREE.Spherical(
          between(start.radius, end.radius),
          between(start.phi, end.phi),
          between(start.theta, end.theta)
        );
        camera.position.setFromSpherical(eye).add(target);
        camera.up.set(0, 0, 1);
        camera.lookAt(target);
        if (ortho) setZoom(ortho, between(startZoom, endZoom));
        controls.target.copy(target);
        controls.update();
        invalidateRef.current?.();

        animFrameRef.current = progress < 1 ? requestAnimationFrame(animate) : null;
      };

      animate();
    },
    [controlsRef, invalidateRef, whole]
  );

  useEffect(() => {
    return () => {
      if (animFrameRef.current !== null) cancelAnimationFrame(animFrameRef.current);
    };
  }, []);

  return moveCamera;
}
