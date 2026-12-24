import { useCallback, useState } from 'react';
import type { RefCallback } from 'react';

/** Below this the sliders of the loose parts, in the middle of the edge, reach the cube. */
const MIN_PREVIEW_HEIGHT_PX = 480;

/** Whether the cube fits in the preview, and a ref for the element that the preview fills. */
export function useRoomForViewCube(isMobile: boolean): readonly [RefCallback<Element>, boolean] {
  const [isHigh, setIsHigh] = useState(false);
  const previewRef = useCallback((preview: Element | null) => {
    if (!preview) return;
    const observer = new ResizeObserver(([{ contentRect }]) =>
      setIsHigh(contentRect.height >= MIN_PREVIEW_HEIGHT_PX)
    );
    observer.observe(preview);
    return () => observer.disconnect();
  }, []);
  return [previewRef, isHigh && !isMobile];
}
