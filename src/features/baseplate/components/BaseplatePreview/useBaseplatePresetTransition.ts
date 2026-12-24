import { useRef, useEffect, useCallback } from 'react';
import type { RefObject } from 'react';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import { useLatestRef } from '@/shared/hooks/useLatestRef';
import type { CameraDirection, CameraView } from '@/shared/utils/cameraPresets';
import { viewDirection } from '@/shared/utils/cameraPresets';
import { distanceToOrthoZoom } from '@/shared/utils/cameraProjection';
import { easeOutCubic } from '@/shared/utils/easing';
import { CAMERA_FOV, REFRAME_DURATION, TRANSITION_DURATION } from './cameraUtils';

/** What fills the view: a place to look at, and how far away the camera stands. */
export interface CameraFrame {
  readonly center: CameraDirection;
  readonly distance: number;
}

/** The frame that shows the whole plate in a viewport of this aspect ratio. */
export type WholeFrame = (aspect: number) => CameraFrame;

export type MoveCamera = (view: CameraView, frame?: CameraFrame) => void;

interface CameraMoves {
  /** Turns to a view, of the whole plate unless the move asks for a frame of its own. */
  readonly moveCamera: MoveCamera;
  /** Shows the whole plate from the same angle, unless the camera is on its way to a view. */
  readonly reframe: () => void;
}

/**
 * Everything that moves the camera by itself, so that two moves never pull at it at
 * once. Each step closes a share of what is left from where the camera is now, so an
 * orbit, a resize, a new plate size or the other projection on the way still ends in
 * the right place. Turns follow an arc, not a line through the plate.
 */
export function useBaseplatePresetTransition(
  controlsRef: RefObject<OrbitControlsType | null>,
  invalidateRef: RefObject<(() => void) | null>,
  whole: WholeFrame
): CameraMoves {
  const animFrameRef = useRef<number | null>(null);
  const turningRef = useRef(false);
  const wholeRef = useLatestRef(whole);

  const move = useCallback(
    (duration: number, view: CameraView | null, frame?: CameraFrame) => {
      if (animFrameRef.current !== null) cancelAnimationFrame(animFrameRef.current);
      turningRef.current = view !== null;
      const end =
        view === null
          ? null
          : new THREE.Spherical().setFromVector3(new THREE.Vector3(...viewDirection(view)));
      const startTime = performance.now();
      let done = 0;

      const step = (): void => {
        const progress = Math.min((performance.now() - startTime) / duration, 1);
        const eased = easeOutCubic(progress);
        const share = progress < 1 ? (eased - done) / (1 - done) : 1;
        done = eased;
        const toward = (from: number, to: number): number => from + (to - from) * share;

        const controls = controlsRef.current;
        if (controls) {
          const { object: camera, target, domElement: viewport } = controls;
          const height = viewport?.clientHeight ?? 0;
          const aspect = viewport && height > 0 ? viewport.clientWidth / height : 1;
          const { center, distance } = frame ?? wholeRef.current(aspect);

          const eye = new THREE.Spherical().setFromVector3(camera.position.clone().sub(target));
          eye.radius = toward(eye.radius, distance);
          if (end) {
            eye.phi = toward(eye.phi, end.phi);
            eye.theta = toward(eye.theta, end.theta);
          }
          target.lerp(new THREE.Vector3(...center), share);
          camera.position.setFromSpherical(eye).add(target);
          camera.up.set(0, 0, 1);
          camera.lookAt(target);
          if (camera instanceof THREE.OrthographicCamera && height > 0) {
            camera.zoom = toward(camera.zoom, distanceToOrthoZoom(distance, CAMERA_FOV, height));
            camera.updateProjectionMatrix();
          }
          controls.update();
          invalidateRef.current?.();
        }

        animFrameRef.current = progress < 1 ? requestAnimationFrame(step) : null;
        if (progress >= 1) turningRef.current = false;
      };

      step();
    },
    [controlsRef, invalidateRef, wholeRef]
  );

  const moveCamera = useCallback<MoveCamera>(
    (view, frame) => move(TRANSITION_DURATION, view, frame),
    [move]
  );
  const reframe = useCallback(() => {
    if (!turningRef.current) move(REFRAME_DURATION, null);
  }, [move]);

  useEffect(() => {
    return () => {
      if (animFrameRef.current !== null) cancelAnimationFrame(animFrameRef.current);
    };
  }, []);

  return { moveCamera, reframe };
}
