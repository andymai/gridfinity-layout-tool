import { useEffect } from 'react';
import {
  useDisplayedDesigner,
  useGetDisplayed,
} from '@/features/bin-designer/store/displayedDesign';
import type { HideablePart } from '@/features/bin-designer/types';

interface HiddenPartsArgs {
  /** Whether the design has it. */
  readonly canHide: Readonly<Record<HideablePart, boolean>>;
  /** The view bar, which brings a part back. */
  readonly barsShown: boolean;
  readonly isPreview: boolean;
}

/** The loose parts to leave out of the view. A part that goes from the design shows when it is back. */
export function useHiddenParts({
  canHide: { lid, feet, tray, rest },
  barsShown,
  isPreview,
}: HiddenPartsArgs): readonly HideablePart[] {
  const getDisplayed = useGetDisplayed();
  const hidden = useDisplayedDesigner((s) => s.ui.hiddenParts);
  useEffect(() => {
    if (isPreview) return;
    const can = { lid, feet, tray, rest };
    const { ui, setHiddenParts } = getDisplayed();
    const kept = ui.hiddenParts.filter((part) => barsShown && can[part]);
    if (kept.length < ui.hiddenParts.length) setHiddenParts(kept);
  }, [lid, feet, tray, rest, barsShown, isPreview, getDisplayed]);
  return hidden;
}
