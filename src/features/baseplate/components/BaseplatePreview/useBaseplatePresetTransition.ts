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

/** `frame` is read at every step, because what it shows can move on the way. */
export type MoveCamera = (view: CameraView, frame?: () => CameraFrame) => void;

export interface CameraMoves {
  /** Turns to a view, of the whole plate unless the move asks for a frame of its own. */
  readonly moveCamera: MoveCamera;
  /** The direction of the view at the end of the move that is going on, if there is one. */
  readonly heading: () => CameraDirection | null;
  /**
   * Shows the whole plate from the same angle. A move to a part of the plate goes on
   * first, and is all there is when only the window has changed.
   */
  readonly reframe: (sizeChanged: boolean) => void;
}

/** The angles from a target to an eye. */
const angles = (x: number, y: number, z: number): THREE.Spherical =>
  new THREE.Spherical().setFromCartesianCoords(x, y, z);

/** The same turn, by the short way around. */
const shortWay = (theta: number): number => Math.atan2(Math.sin(theta), Math.cos(theta));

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
  const turnRef = useRef<'whole' | 'part' | null>(null);
  const reframeNextRef = useRef(false);
  const endRef = useRef<CameraView | null>(null);
  const wholeRef = useLatestRef(whole);

  const move = useCallback(
    function run(duration: number, view: CameraView | null, frame?: () => CameraFrame): void {
      if (animFrameRef.current !== null) cancelAnimationFrame(animFrameRef.current);
      turnRef.current = view && (frame ? 'part' : 'whole');
      reframeNextRef.current = false;
      endRef.current = view;
      const end = view && angles(...viewDirection(view));
      // The controls push an eye off the pole, so a turn over the top keeps its own
      // angles. It adds what an orbit changes between two steps.
      let turn: { aim: THREE.Spherical; left: THREE.Spherical } | null = null;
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
          const { clientWidth = 0, clientHeight = 0 } = viewport ?? {};
          const aspect = clientWidth > 0 && clientHeight > 0 ? clientWidth / clientHeight : 1;
          const all = wholeRef.current(aspect);
          const { center, distance: wanted } = frame?.() ?? all;
          const distance = Math.min(wanted, all.distance);

          const eyeAngles = (): THREE.Spherical =>
            angles(...camera.position.clone().sub(target).toArray());
          const eye = eyeAngles();
          eye.radius = toward(eye.radius, distance);
          const aim = turn?.aim ?? eye.clone();
          if (end) {
            const left = turn?.left ?? eye;
            aim.phi = toward(aim.phi + eye.phi - left.phi, end.phi);
            aim.theta = toward(aim.theta + shortWay(eye.theta - left.theta), end.theta);
            eye.phi = aim.phi;
            eye.theta = aim.theta;
          }
          target.lerp(new THREE.Vector3(...center), share);
          camera.position.setFromSpherical(eye).add(target);
          camera.up.set(0, 0, 1);
          camera.lookAt(target);
          if (camera instanceof THREE.OrthographicCamera) {
            // Its own height: a new one of the canvas scales the zoom when it gets here.
            const height = camera.top - camera.bottom;
            camera.zoom = toward(camera.zoom, distanceToOrthoZoom(distance, CAMERA_FOV, height));
            camera.updateProjectionMatrix();
          }
          controls.update();
          turn = { aim, left: eyeAngles() };
          invalidateRef.current?.();
        }

        if (progress < 1) {
          animFrameRef.current = requestAnimationFrame(step);
          return;
        }
        animFrameRef.current = null;
        turnRef.current = null;
        if (reframeNextRef.current) run(REFRAME_DURATION, null);
      };

      step();
    },
    [controlsRef, invalidateRef, wholeRef]
  );

  const moveCamera = useCallback<MoveCamera>(
    (view, frame) => move(TRANSITION_DURATION, view, frame),
    [move]
  );
  const reframe = useCallback(
    (sizeChanged: boolean) => {
      if (turnRef.current === null) move(REFRAME_DURATION, null);
      // A turn to the whole plate looks at its size at every step.
      else if (turnRef.current === 'part' && sizeChanged) reframeNextRef.current = true;
    },
    [move]
  );

  const heading = useCallback((): CameraDirection | null => {
    const controls = controlsRef.current;
    if (animFrameRef.current === null || !controls) return null;
    if (endRef.current) return viewDirection(endRef.current);
    return controls.object.position.clone().sub(controls.target).toArray();
  }, [controlsRef]);

  useEffect(() => {
    return () => {
      if (animFrameRef.current !== null) cancelAnimationFrame(animFrameRef.current);
    };
  }, []);

  return { moveCamera, heading, reframe };
}
