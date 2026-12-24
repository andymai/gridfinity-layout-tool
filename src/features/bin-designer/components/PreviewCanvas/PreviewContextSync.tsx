import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { PerspectiveCamera } from 'three';
import { setPreviewContext, setPreviewViewCamera } from '@/features/bin-designer/utils/thumbnail';

/**
 * Canvas `onCreated` fires against R3F's transient default camera, which
 * CameraRig immediately replaces via `makeDefault`. Capturing the camera
 * there leaves the thumbnail pipeline holding a dangling reference, so we
 * resync via `useThree().camera` (which also re-fires on projection swap).
 *
 * Only republish when the active camera is perspective: the thumbnail
 * pipeline reads `camera.fov` for its preset-framing math, which is
 * `undefined` on `OrthographicCamera` and would silently yield NaN-positioned
 * captures (blank PNGs). Drei's `<PerspectiveCamera>` stays mounted across
 * projection toggles, so the last-published reference remains valid while
 * the user is in ortho mode. A capture of the current view draws with the
 * active camera, which `setPreviewViewCamera` keeps.
 */
export function PreviewContextSync() {
  const { gl, scene, camera, invalidate } = useThree();
  useEffect(() => {
    setPreviewViewCamera(camera);
    if (camera instanceof PerspectiveCamera) {
      setPreviewContext(gl, scene, camera, invalidate);
    }
  }, [gl, scene, camera, invalidate]);
  return null;
}
