import { PICTURE_MAX_EDGE_PX } from '@/agent/contract/previewPicture';
import type { LayoutShot } from '@/agent/contract/layoutPicture';
import { useLayoutStore } from '@/core/store';
import { useProposedBins } from '@/features/grid-editor/store/proposedBins';
import { gridPictureElement } from '@/features/grid-editor/utils/gridPicture';
import { drawElement } from './domPicture';
import { jpegHash, jpegOf } from './pictureJpeg';

/** The copy runs on the main thread, so a grid past this many elements gets no picture. */
export const MAX_GRID_ELEMENTS = 3000;

/** see_layout: the grid of the open layout with its axis labels, as the reader sees it. */
export async function takeLayoutShot(): Promise<LayoutShot> {
  const grid = gridPictureElement();
  // A grid that the page hides keeps its elements, which the reader does not see.
  if (grid?.isConnected !== true || grid.clientWidth === 0 || grid.clientHeight === 0) {
    return { data: { outcome: 'notShown' } };
  }
  if (grid.getElementsByTagName('*').length > MAX_GRID_ELEMENTS) {
    return { data: { outcome: 'tooLarge' } };
  }
  const name = useLayoutStore.getState().layout.name.slice(0, 100);
  const proposed = useProposedBins.getState().proposal !== null;
  // A grid on screen that gives no JPEG, such as in a browser that taints the canvas, throws: the
  // read goes back as unavailable, because notShown would tell the model that no grid shows.
  const canvas = await drawElement(grid, PICTURE_MAX_EDGE_PX);
  const jpeg = canvas === null ? null : jpegOf(canvas);
  if (jpeg === null) throw new Error('The grid gave no picture');
  return {
    data: {
      outcome: 'shown',
      layout: name,
      proposed,
      sha256: await jpegHash(jpeg.data),
      width: jpeg.width,
      height: jpeg.height,
    },
    picture: jpeg.data,
  };
}
