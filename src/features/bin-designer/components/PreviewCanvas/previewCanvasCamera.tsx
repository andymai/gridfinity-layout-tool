/* oxlint-disable react-refresh/only-export-components -- usePresetTransition (hook) is co-located with the camera components it's paired with */

/**
 * Auto-frame and preset transitions branch on the active camera type:
 * perspective animates `position`, orthographic animates `zoom`. Distance ↔
 * zoom conversion uses {@link distanceToOrthoZoom} so both projections share
 * the same "bin fills 65% of viewport" framing math.
 */

import { useRef, useCallback, useEffect, useMemo } from 'react';
import { useThree, useFrame } from '@react-three/fiber';
import { MathUtils, Vector3, Spherical, OrthographicCamera } from 'three';
import type { Box3, Camera } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import {
  distanceToOrthoZoom,
  orthoZoomTo,
  orthoZoomToDistance,
  viewDistance,
} from '@/shared/utils/cameraProjection';
import { ORBIT_LIMITS, sphereFramingDistance, viewDirection } from '@/shared/utils/cameraPresets';
import type { CameraDirection, CameraView } from '@/shared/utils/cameraPresets';
import { easeOutCubic } from '@/shared/utils/easing';
import { shortWay, turntableAngles, turntableOffset } from '@/shared/utils/turntable';
import type { Projection } from '../preview';
import type { CameraPose } from './canvasViews';
import { binFramingBox } from '@/features/bin-designer/components/PreviewCanvas/previewFraming';
import type { FramingBox } from '@/features/bin-designer/components/PreviewCanvas/previewFraming';

/** Mutation happens outside any hook closure to satisfy react-hooks immutability. */
function setOrthoZoom(ortho: OrthographicCamera, zoom: number): void {
  ortho.zoom = zoom;
  ortho.updateProjectionMatrix();
}

/** Animation duration for camera transitions (ms) */
const TRANSITION_DURATION = 500;
/** Animation duration for auto-framing (ms) */
const AUTO_FRAME_DURATION = 300;
/** Minimum change in distance to trigger auto-frame animation */
export const REFRAME_THRESHOLD = 0.1; // 10% change
/** Perspective FOV (degrees) used for framing math — shared by CameraController and usePresetTransition */
export const CAMERA_FOV = 45;

/** The most of the width that a framed bin takes in a narrow window. */
const NARROW_FILL = 0.9;

export function framingDistance({ min, max }: FramingBox, fov: number, aspect = 1): number {
  const halfW = (max[0] - min[0]) / 2;
  const halfD = (max[1] - min[1]) / 2;
  const halfH = (max[2] - min[2]) / 2;
  const radius = Math.hypot(halfW, halfD, halfH);
  const halfWidth = Math.atan(Math.tan((fov / 2) * (Math.PI / 180)) * aspect);
  return Math.max(sphereFramingDistance(radius, fov), radius / Math.sin(halfWidth) / NARROW_FILL);
}

export function framingCenter({ min, max }: FramingBox): Vector3 {
  return new Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
}

/** The pose of `controls`' camera, with an orthographic zoom folded into the eye distance. */
export function readCameraPose(controls: OrbitControlsType, viewportHeight: number): CameraPose {
  const camera = controls.object;
  const target = controls.target;
  const eye = camera.position.clone();
  if (camera instanceof OrthographicCamera && viewportHeight > 0 && camera.zoom > 0) {
    const offset = eye.clone().sub(target);
    const direction = offset.lengthSq() > 0 ? offset.normalize() : new Vector3(0, 0, 1);
    eye
      .copy(target)
      .add(direction.multiplyScalar(orthoZoomToDistance(camera.zoom, CAMERA_FOV, viewportHeight)));
  }
  return {
    position: [eye.x, eye.y, eye.z],
    target: [target.x, target.y, target.z],
    up: [camera.up.x, camera.up.y, camera.up.z],
    ...(camera instanceof OrthographicCamera
      ? { orthographicEye: [camera.position.x, camera.position.y, camera.position.z] }
      : {}),
  };
}

/** `pose` with its eye moved along the view direction to `scale` times its distance. */
export function scaleCameraPose(pose: CameraPose, scale: number): CameraPose {
  const target = new Vector3(...pose.target);
  const eye = new Vector3(...pose.position).sub(target).multiplyScalar(scale).add(target);
  return { ...pose, position: [eye.x, eye.y, eye.z] };
}

/**
 * A pose from a design around `was`, for one around `center`. As after an edit,
 * the camera stays where it stands, and so does its zoom. A pan stays while the
 * middle does not move.
 */
export function poseAbout(
  center: CameraDirection,
  was: CameraDirection,
  pose: CameraPose
): CameraPose {
  if (center.every((mm, axis) => mm === was[axis])) return pose;
  if (!pose.orthographicEye) return { ...pose, target: center };
  const middle = new Vector3(...center);
  const zoomDistance = new Vector3(...pose.position).distanceTo(new Vector3(...pose.target));
  const eye = new Vector3(...pose.orthographicEye).sub(middle).setLength(zoomDistance).add(middle);
  return { ...pose, position: [eye.x, eye.y, eye.z], target: center };
}

export function applyCameraPose(
  camera: Camera,
  controls: OrbitControlsType | null,
  pose: CameraPose,
  viewportHeight: number
): void {
  const target = new Vector3(...pose.target);
  const isOrthographic = camera instanceof OrthographicCamera;
  camera.position.set(...((isOrthographic && pose.orthographicEye) || pose.position));
  camera.up.set(...pose.up);
  camera.lookAt(target);
  if (isOrthographic && viewportHeight > 0) {
    const distance = new Vector3(...pose.position).distanceTo(target);
    if (distance > 0)
      setOrthoZoom(camera, distanceToOrthoZoom(distance, CAMERA_FOV, viewportHeight));
  }
  if (controls) {
    controls.target.copy(target);
    controls.update();
  }
}

/**
 * Inner scene component that handles camera animation via useFrame.
 * Must be inside the Canvas to access Three.js context.
 */
export function CameraController({
  controlsRef,
  invalidateRef,
  projection,
  width,
  depth,
  height,
  gridUnitMm,
  gridUnitMmY,
  heightUnitMm,
  initialView,
  stopFramingRef,
  earlyViewRef,
  framingBox,
}: {
  controlsRef: React.RefObject<OrbitControlsType | null>;
  invalidateRef: React.RefObject<(() => void) | null>;
  projection: Projection;
  width: number;
  depth: number;
  height: number;
  gridUnitMm: number;
  gridUnitMmY?: number;
  heightUnitMm: number;
  /**
   * Open on this pose instead of the isometric framing. A design whose framing
   * differs from `framedDistance` past the reframe threshold then reframes from
   * it, as the live canvas does after an edit.
   */
  initialView?: { readonly pose: CameraPose; readonly framedDistance: number };
  /**
   * Receives a call that drops any auto-frame animation in flight. A pose
   * written from outside (the view a preview hands back) must not be dragged
   * on toward a framing computed before it.
   */
  stopFramingRef?: React.RefObject<(() => void) | null>;
  earlyViewRef?: CanvasMoves['earlyViewRef'];
  framingBox?: FramingBox;
}) {
  const { camera, invalidate, size } = useThree();

  // Expose invalidate to hooks outside Canvas context
  useEffect(() => {
    invalidateRef.current = invalidate;
  }, [invalidate, invalidateRef]);
  const posAnimRef = useRef<{
    startPos: Vector3;
    targetPos: Vector3;
    startTime: number;
    duration: number;
  } | null>(null);
  const zoomAnimRef = useRef<{
    zoomTo: (progress: number) => void;
    startTime: number;
    duration: number;
  } | null>(null);
  useEffect(() => {
    if (!stopFramingRef) return;
    stopFramingRef.current = () => {
      posAnimRef.current = null;
      zoomAnimRef.current = null;
    };
    return () => {
      stopFramingRef.current = null;
    };
  }, [stopFramingRef]);
  const prevDistanceRef = useRef<number | null>(null);
  // Identity of the camera we last auto-framed. R3F mounts a transient default
  // camera before drei's `makeDefault` swaps in the real one (and a projection
  // toggle swaps it again); a boolean one-shot would burn its single framing on
  // the throwaway camera and leave the real one un-framed. Tracking identity
  // lets us re-frame whenever the *active* camera changes — except across a
  // projection swap, which CameraRig already pose-copies.
  const framedCameraRef = useRef<Camera | null>(null);
  const framedProjectionRef = useRef<Projection>(projection);

  const fov = CAMERA_FOV;
  const box = useMemo(
    () => framingBox ?? binFramingBox(width, depth, height, gridUnitMm, heightUnitMm, gridUnitMmY),
    [framingBox, width, depth, height, gridUnitMm, heightUnitMm, gridUnitMmY]
  );
  const binCenter = useMemo(() => framingCenter(box), [box]);
  const idealDistance = useMemo(() => framingDistance(box, fov), [box, fov]);

  // Auto-frame: when bin dimensions change, smoothly adjust framing.
  // Perspective animates position along the current direction; ortho animates
  // zoom toward the value that yields the same on-screen scale.
  useEffect(() => {
    const projectionChanged = framedProjectionRef.current !== projection;
    const cameraChanged = framedCameraRef.current !== camera;
    // drei swaps the camera one render after the projection.
    if (projectionChanged && !cameraChanged) return;
    framedProjectionRef.current = projection;

    if (cameraChanged && projectionChanged) {
      // Projection toggle swapped the active camera; CameraRig copies the pose
      // across, so adopt the new camera without re-framing to preserve the
      // user's current orbit and zoom. Any in-flight auto-frame animation was
      // computed in the previous camera's basis — dropping it stops useFrame
      // from dragging the adopted camera toward that stale target.
      posAnimRef.current = null;
      zoomAnimRef.current = null;
      framedCameraRef.current = camera;
      prevDistanceRef.current = idealDistance;
      return;
    }

    const earlyView = earlyViewRef?.current;
    if (cameraChanged && initialView && !earlyView) {
      posAnimRef.current = null;
      zoomAnimRef.current = null;
      applyCameraPose(camera, controlsRef.current, initialView.pose, size.height);
      framedCameraRef.current = camera;
      prevDistanceRef.current = initialView.framedDistance;
      invalidate();
    } else if (cameraChanged) {
      // First framing of this camera (initial mount, or R3F replacing its
      // transient default with the real makeDefault camera). Frame to the
      // ideal distance so the bin fits the viewport at any size.
      posAnimRef.current = null;
      zoomAnimRef.current = null;
      camera.position.copy(
        eyeOf(earlyView ?? 'isometric', { center: binCenter, distance: idealDistance })
      );
      camera.up.set(0, 0, 1);
      camera.lookAt(binCenter);
      if (camera instanceof OrthographicCamera && size.height > 0) {
        setOrthoZoom(camera, distanceToOrthoZoom(idealDistance, fov, size.height));
      }
      if (controlsRef.current) {
        controlsRef.current.target.copy(binCenter);
        controlsRef.current.update();
      }
      framedCameraRef.current = camera;
      prevDistanceRef.current = idealDistance;
      invalidate();
      return;
    }

    const prevDistance = prevDistanceRef.current ?? idealDistance;
    const distanceChange = Math.abs(idealDistance - prevDistance) / prevDistance;

    if (distanceChange > REFRAME_THRESHOLD) {
      if (camera instanceof OrthographicCamera && size.height > 0) {
        // Significant size change in ortho: animate zoom toward new ideal
        zoomAnimRef.current = {
          zoomTo: orthoZoomTo(camera, distanceToOrthoZoom(idealDistance, fov, size.height)),
          startTime: performance.now(),
          duration: AUTO_FRAME_DURATION,
        };
      } else {
        // Perspective: animate camera position along the current direction
        const currentPos = camera.position.clone();
        const currentDir = currentPos.clone().sub(binCenter).normalize();
        const targetPos = currentDir.multiplyScalar(idealDistance).add(binCenter);

        posAnimRef.current = {
          startPos: currentPos,
          targetPos,
          startTime: performance.now(),
          duration: AUTO_FRAME_DURATION,
        };
      }
    }

    prevDistanceRef.current = idealDistance;
  }, [
    idealDistance,
    binCenter,
    camera,
    controlsRef,
    fov,
    size.height,
    projection,
    invalidate,
    initialView,
    earlyViewRef,
  ]);

  // Update target when bin center changes. An inherited view keeps its own
  // target (and the pan in it) until the design's centre actually moves.
  const centeredOnRef = useRef<Vector3 | null>(initialView ? binCenter : null);
  useEffect(() => {
    if (centeredOnRef.current?.equals(binCenter)) return;
    centeredOnRef.current = binCenter;
    if (controlsRef.current && framedCameraRef.current) {
      controlsRef.current.target.copy(binCenter);
      controlsRef.current.update();
    }
  }, [binCenter, controlsRef]);

  // Animate camera position / zoom each frame
  useFrame(() => {
    const posAnim = posAnimRef.current;
    if (posAnim) {
      const elapsed = performance.now() - posAnim.startTime;
      const progress = Math.min(elapsed / posAnim.duration, 1);
      const eased = easeOutCubic(progress);

      camera.position.lerpVectors(posAnim.startPos, posAnim.targetPos, eased);
      camera.lookAt(binCenter);
      invalidate();

      if (progress >= 1) {
        posAnimRef.current = null;
        controlsRef.current?.update();
      }
    }

    const zoomAnim = zoomAnimRef.current;
    if (zoomAnim) {
      const elapsed = performance.now() - zoomAnim.startTime;
      const progress = Math.min(elapsed / zoomAnim.duration, 1);
      const eased = easeOutCubic(progress);

      zoomAnim.zoomTo(eased);
      invalidate();

      if (progress >= 1) {
        zoomAnimRef.current = null;
        controlsRef.current?.update();
      }
    }
  });

  return null;
}

const eyeAngles = ({ object, target }: OrbitControlsType): Spherical =>
  turntableAngles(...object.position.clone().sub(target).toArray());

/** A parallel view shows its size by zoom, not by distance. */
function zoomAsFrom(camera: Camera, distance: number): void {
  if (!(camera instanceof OrthographicCamera)) return;
  const height = camera.top - camera.bottom;
  if (height > 0) setOrthoZoom(camera, distanceToOrthoZoom(distance, CAMERA_FOV, height));
}

function aspectOf({ domElement }: OrbitControlsType): number {
  const { clientWidth = 0, clientHeight = 0 } = domElement ?? {};
  return clientWidth > 0 && clientHeight > 0 ? clientWidth / clientHeight : 1;
}

/** What a view shows: the middle of it, and how far the camera stands from there. */
interface Frame {
  readonly center: Vector3;
  readonly distance: number;
}

/** Where the camera stands. The controls hold a top view back from straight down. */
function eyeOf(view: CameraView, { center, distance }: Frame): Vector3 {
  const eye = turntableAngles(...viewDirection(view));
  eye.radius = distance;
  eye.phi = MathUtils.clamp(eye.phi, ORBIT_LIMITS.minPolarAngle, ORBIT_LIMITS.maxPolarAngle);
  return turntableOffset(eye).add(center);
}

export interface CanvasMoves {
  /** Picked while the scene had no camera yet, so the scene opens on it. */
  readonly earlyViewRef: React.RefObject<CameraView | null>;
  /** Turns to a view of the whole bin, or of all that is in `shown`. */
  readonly moveToView: (view: CameraView, shown?: Box3) => void;
  /** Turns around what the camera looks at, from as close by. */
  readonly turnToView: (view: CameraView) => void;
  /** Shows the whole bin from the same angle, or all that is in `shown`. */
  readonly zoomToFit: (shown?: Box3) => void;
  /** The direction of the view that a move ends with, while one is going on. */
  readonly heading: () => CameraDirection | null;
  /** Where the camera stands when that move ends. */
  readonly landing: () => Vector3 | null;
}

/**
 * Manages smooth camera transitions, around the vertical axis like a turntable.
 *
 * The distance is kept in sync for a parallel view too, where it is invisible, so a
 * later projection swap reads the correct direction.
 */
export function usePresetTransition(
  controlsRef: React.RefObject<OrbitControlsType | null>,
  invalidateRef: React.RefObject<(() => void) | null>,
  width: number,
  depth: number,
  height: number,
  gridUnitMm: number,
  heightUnitMm: number,
  gridUnitMmY?: number,
  framingBox?: FramingBox
): CanvasMoves {
  const animFrameRef = useRef<number | null>(null);

  const endRef = useRef<{ readonly view: CameraView; readonly frame: Frame } | null>(null);
  const destination = useCallback(
    () => (animFrameRef.current === null ? null : endRef.current),
    []
  );

  const heading = useCallback(() => {
    const end = destination();
    return end && viewDirection(end.view);
  }, [destination]);

  const landing = useCallback(() => {
    const end = destination();
    return end && eyeOf(end.view, end.frame);
  }, [destination]);

  const move = useCallback(
    (controls: OrbitControlsType, view: CameraView, frame: Frame) => {
      const start = eyeAngles(controls);
      // Where a parallel view stands does not show, and another projection can take over.
      start.radius = viewDistance(controls, CAMERA_FOV);
      const end = turntableAngles(...viewDirection(view));
      const turn = shortWay(end.theta - start.theta);
      const startTarget = controls.target.clone();
      const startTime = performance.now();
      endRef.current = { view, frame };

      if (animFrameRef.current !== null) cancelAnimationFrame(animFrameRef.current);

      const animate = () => {
        const elapsed = performance.now() - startTime;
        const progress = Math.min(elapsed / TRANSITION_DURATION, 1);
        // Ease-out cubic for natural deceleration
        const eased = easeOutCubic(progress);
        const eye = new Spherical(
          start.radius + (frame.distance - start.radius) * eased,
          start.phi + (end.phi - start.phi) * eased,
          start.theta + turn * eased
        );

        // The other projection brings its own camera and controls, also on the way.
        const live = controlsRef.current;
        if (live) {
          const { object: camera, target } = live;
          target.lerpVectors(startTarget, frame.center, eased);
          camera.position.copy(target).add(turntableOffset(eye));
          camera.up.set(0, 0, 1);
          camera.lookAt(target);
          zoomAsFrom(camera, eye.radius);
          live.update();
          invalidateRef.current?.();
        }

        if (progress < 1) {
          animFrameRef.current = requestAnimationFrame(animate);
        } else {
          animFrameRef.current = null;
        }
      };

      animate();
    },
    [controlsRef, invalidateRef]
  );

  const wholeFrame = useCallback(
    (controls: OrbitControlsType, shown?: Box3): Frame => {
      const box: FramingBox =
        shown && !shown.isEmpty()
          ? { min: shown.min.toArray(), max: shown.max.toArray() }
          : (framingBox ??
            binFramingBox(width, depth, height, gridUnitMm, heightUnitMm, gridUnitMmY));
      return {
        center: framingCenter(box),
        distance: framingDistance(box, CAMERA_FOV, aspectOf(controls)),
      };
    },
    [width, depth, height, gridUnitMm, heightUnitMm, gridUnitMmY, framingBox]
  );

  useEffect(
    () => () => {
      if (animFrameRef.current !== null) cancelAnimationFrame(animFrameRef.current);
    },
    []
  );

  const earlyViewRef = useRef<CameraView | null>(null);
  const moveToView = useCallback(
    (view: CameraView, shown?: Box3) => {
      const controls = controlsRef.current;
      earlyViewRef.current = controls ? null : view;
      if (controls) move(controls, view, wholeFrame(controls, shown));
    },
    [controlsRef, move, wholeFrame]
  );

  const turnToView = useCallback(
    (view: CameraView) => {
      const controls = controlsRef.current;
      if (!controls) return;
      const here = {
        center: controls.target.clone(),
        distance: viewDistance(controls, CAMERA_FOV),
      };
      move(controls, view, destination()?.frame ?? here);
    },
    [controlsRef, destination, move]
  );

  const zoomToFit = useCallback(
    (shown?: Box3) => {
      const controls = controlsRef.current;
      if (!controls) return;
      const [x, y, z] = controls.object.position.clone().sub(controls.target).toArray();
      move(controls, destination()?.view ?? [x, y, z], wholeFrame(controls, shown));
    },
    [controlsRef, destination, move, wholeFrame]
  );

  return { earlyViewRef, moveToView, turnToView, zoomToFit, heading, landing };
}
