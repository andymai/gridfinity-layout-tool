import { decodedPhoto } from '@/shared/scanTrace';
import type { SceneShape, SceneTrace } from '@/shared/scanTrace';

/** A scan as the reader left it in the review: the file of its photo, and the tools on screen. */
export interface ReviewedScan {
  readonly file: Blob;
  readonly scene: SceneTrace;
  /** The size of the canvas that the points of the scene lie in. */
  readonly width: number;
  readonly height: number;
}

/** The scan on screen. Null with no tool on screen, or when the page holds no file for the photo. */
export function reviewedScan(
  canvas: HTMLCanvasElement,
  scene: SceneTrace,
  shown: readonly SceneShape[]
): ReviewedScan | null {
  const photo = decodedPhoto(canvas);
  if (!photo || shown.length === 0) return null;
  return {
    file: photo.blob,
    scene: { ...scene, shapes: shown },
    width: canvas.width,
    height: canvas.height,
  };
}
