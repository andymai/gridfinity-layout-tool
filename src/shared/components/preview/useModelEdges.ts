import { useMemo } from 'react';
import { edgesInPictures } from './cutView/viewAids';
import { edgeColorOn, seenThrough } from './modelLook';
import { usePreviewColors } from './usePreviewColors';

/** The color on screen and the `userData` of a model's edge lines. */
export function useModelEdges(modelColor: string, xray: boolean) {
  const { canvasBg } = usePreviewColors();
  const color = edgeColorOn(xray ? seenThrough(modelColor, canvasBg) : modelColor);
  const solidColor = edgeColorOn(modelColor);
  const userData = useMemo(() => edgesInPictures(solidColor), [solidColor]);
  return { color, userData };
}
