import { useCallback, useState } from 'react';
import type { RefCallback } from 'react';

/** Below this the sliders of the loose parts, in the middle of the edge, reach the cube. */
const MIN_PREVIEW_HEIGHT_PX = 480;

/** In a preview narrower than this, the toolbar of a part keeps to the bottom. */
export const NARROW_PREVIEW_PX = 480;

/**
 * Whether the cube fits in the preview, and a ref for the element that the
 * preview fills. The last one is whether the preview is narrow.
 */
export function useRoomForViewCube(
  isMobile: boolean
): readonly [RefCallback<Element>, boolean, boolean] {
  const [isHigh, setIsHigh] = useState(false);
  const [isNarrow, setIsNarrow] = useState(false);
  const previewRef = useCallback((preview: Element | null) => {
    if (!preview) return;
    const observer = new ResizeObserver(([{ contentRect }]) => {
      setIsHigh(contentRect.height >= MIN_PREVIEW_HEIGHT_PX);
      setIsNarrow(contentRect.width < NARROW_PREVIEW_PX);
    });
    observer.observe(preview);
    return () => observer.disconnect();
  }, []);
  return [previewRef, isHigh && !isMobile, isNarrow];
}
