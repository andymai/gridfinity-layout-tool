import type { BinParams } from '@/shared/types/bin';
import type { CutoutTarget } from '@/features/bin-designer/types/uiState';
import { floorPatternShutsRaisedShapes, raisedShapesFloor } from '@/shared/utils/raisedShapes';

/**
 * Whether the open cutout editor shows its board. An undo that removes the body
 * a board builds on, or brings back a floor pattern that shuts the raised
 * board, hides the board and keeps the open flag, so a redo brings the board
 * back. The lid's cutouts do not depend on the body.
 */
export function cutoutEditorShows(state: {
  readonly params: BinParams;
  readonly ui: { readonly cutoutEditorOpen: boolean; readonly cutoutTarget: CutoutTarget };
}): boolean {
  const { params, ui } = state;
  if (!ui.cutoutEditorOpen) return false;
  switch (ui.cutoutTarget) {
    case 'lid':
      return true;
    case 'raised':
      return raisedShapesFloor(params) && !floorPatternShutsRaisedShapes(params);
    case 'bin':
      return params.style === 'solid';
  }
}
