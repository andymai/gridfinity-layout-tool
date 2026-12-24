import { useEffect } from 'react';
import { useGetDisplayed } from '@/features/bin-designer/store/displayedDesign';

/**
 * Lets go of the selected part once a click no longer selects parts. The part
 * picker can't do it as it unmounts: an editor that opens beside the 3D view
 * builds a new canvas, and the part stays selected through that.
 */
export function useLetGoOfPart(pickingParts: boolean, isPreview: boolean): void {
  const getDisplayed = useGetDisplayed();
  useEffect(() => {
    if (pickingParts || isPreview) return;
    getDisplayed().setSelectedPartKey(null);
  }, [pickingParts, isPreview, getDisplayed]);
}
