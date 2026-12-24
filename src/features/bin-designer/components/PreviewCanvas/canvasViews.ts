/**
 * The view state of the designer's two canvases: the live one, and the one a
 * proposed design shows in on top of it. The proposal opens with the live
 * canvas's view and hands its view back before it goes, so the camera never
 * jumps between them.
 */

import { Vector3 } from 'three';
import type { Projection } from '@/shared/components/preview/CameraRig';
import type { CutViewState } from '@/shared/components/preview/cutView/cutViewState';
import type { CameraPreset } from '@/shared/utils/cameraPresets';

export type CanvasRole = 'live' | 'preview';

/**
 * A camera pose for either projection. An orthographic camera's zoom is folded
 * into the eye distance, the way `CameraRig` converts it on a projection swap,
 * so one pose reads the same on both cameras.
 */
export interface CameraPose {
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly up: readonly [number, number, number];
  /** Where an orthographic camera stands, which its zoom does not move. */
  readonly orthographicEye?: readonly [number, number, number];
}

export interface CanvasView {
  readonly pose: CameraPose | null;
  /** The middle of the design that `pose` turns about, apart from a pan. */
  readonly center: readonly [number, number, number];
  /** The eye distance that frames the canvas's own design. */
  readonly framedDistance: number;
  readonly projection: Projection;
  readonly wireframe: boolean;
  readonly xray: boolean;
  readonly supportsShown: boolean;
  readonly activePreset: CameraPreset | null;
  /** The camera is where a new page puts it. */
  readonly atStart: boolean;
  readonly lidOffsetMm: number;
  readonly feetOffsetMm: number;
  readonly restOffsetMm: number;
  readonly cutView: CutViewState;
}

type Point = CanvasView['center'];

/**
 * A pose from a design around `was`, for one around `center`. As after an edit,
 * the camera stays where it stands, and so does its zoom. A pan stays while the
 * middle does not move.
 */
export function poseAbout(center: Point, was: Point, pose: CameraPose): CameraPose {
  if (center.every((mm, axis) => mm === was[axis])) return pose;
  if (!pose.orthographicEye) return { ...pose, target: center };
  const middle = new Vector3(...center);
  const zoomDistance = new Vector3(...pose.position).distanceTo(new Vector3(...pose.target));
  const eye = new Vector3(...pose.orthographicEye).sub(middle).setLength(zoomDistance).add(middle);
  return { ...pose, position: [eye.x, eye.y, eye.z], target: center };
}

export interface CanvasViewCommands {
  readonly setCameraPreset: (preset: CameraPreset) => void;
  readonly resetView: () => void;
  readonly fitView: () => void;
  readonly toggleWireframe: () => void;
  readonly toggleXray: () => void;
  readonly toggleCut: () => void;
  readonly toggleProjection: () => void;
}

export interface CanvasViewHandle {
  readonly read: () => CanvasView;
  readonly write: (view: CanvasView) => void;
  readonly commands: CanvasViewCommands;
}

const handles = new Map<CanvasRole, CanvasViewHandle>();

export function registerCanvasView(role: CanvasRole, handle: CanvasViewHandle): () => void {
  handles.set(role, handle);
  return () => {
    if (handles.get(role) === handle) handles.delete(role);
  };
}

export function canvasView(role: CanvasRole): CanvasViewHandle | null {
  return handles.get(role) ?? null;
}

/** The canvas the user sees, which is the one view keys act on. */
export function visibleCanvasView(): CanvasViewHandle | null {
  return handles.get('preview') ?? handles.get('live') ?? null;
}

export function isCanvasOnTop(role: CanvasRole): boolean {
  return role === 'preview' || !handles.has('preview');
}

export function copyPreviewViewToLive(): void {
  const preview = handles.get('preview');
  const live = handles.get('live');
  if (preview && live) live.write(preview.read());
}
