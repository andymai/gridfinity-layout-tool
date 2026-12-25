import { useEffect } from 'react';
import {
  useDisplayedDesigner,
  useGetDisplayed,
} from '@/features/bin-designer/store/displayedDesign';

interface LetGoOfPart {
  readonly pickingParts: boolean;
  readonly isPreview: boolean;
  /** What the design has. The model on screen can still show a part that is gone. */
  readonly parts: readonly { readonly key: string }[];
  /** By key. The list can select one of them, and shows it first. */
  readonly hiddenParts: readonly string[];
}

/**
 * Lets go of the selected part once a click no longer selects parts, or once
 * the design no longer has it. The part picker can't do it as it unmounts: an
 * editor that opens beside the 3D view builds a new canvas, and the part stays
 * selected through that.
 */
export function useLetGoOfPart({ pickingParts, isPreview, parts, hiddenParts }: LetGoOfPart): void {
  const getDisplayed = useGetDisplayed();
  const selectedKey = useDisplayedDesigner((s) => s.ui.selectedPartKey);
  const isThere = parts.some(({ key }) => key === selectedKey && !hiddenParts.includes(key));
  useEffect(() => {
    if (isPreview || selectedKey === null || (pickingParts && isThere)) return;
    getDisplayed().setSelectedPartKey(null);
  }, [pickingParts, isPreview, selectedKey, isThere, getDisplayed]);
}
