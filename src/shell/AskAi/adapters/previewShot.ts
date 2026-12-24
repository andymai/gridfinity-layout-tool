import type { PreviewShot, PreviewView } from '@/agent/contract/previewPicture';
import { BREAKPOINTS } from '@/core/constants';
import { useDesignerStore } from '@/features/bin-designer/store';
import { isDesignPreviewActive } from '@/features/bin-designer/store/designPreview';
import {
  FRONT_DIRECTION,
  ISOMETRIC_DIRECTION,
  SIDE_DIRECTION,
  TOP_DIRECTION,
  UNDERSIDE_DIRECTION,
} from '@/features/bin-designer/utils/cameraFraming';
import type { CameraDirection } from '@/features/bin-designer/utils/cameraFraming';
import {
  drawCurrentView,
  drawViewAtPreset,
  previewViewCanvas,
} from '@/features/bin-designer/utils/thumbnail';
import { jpegHash, jpegOf } from './pictureJpeg';

const DIRECTIONS: Readonly<Record<PreviewView, CameraDirection>> = {
  top: TOP_DIRECTION,
  front: FRONT_DIRECTION,
  side: SIDE_DIRECTION,
  iso: ISOMETRIC_DIRECTION,
  underside: UNDERSIDE_DIRECTION,
};
/**
 * see_preview: the 3D view of the open bin design in the reader's colors, from
 * the reader's camera, or with `named` from a fixed camera framed on the bin.
 */
export async function takePreviewShot(named?: PreviewView): Promise<PreviewShot> {
  const state = useDesignerStore.getState();
  if (state.itemKind !== 'bin') return { data: { outcome: 'noDesign' } };
  // A proposal draws on another canvas; this one would show the design under it.
  if (isDesignPreviewActive()) return { data: { outcome: 'previewing' } };
  if (named !== undefined && window.innerWidth < BREAKPOINTS.MD) {
    return { data: { outcome: 'noView' } };
  }
  const source = previewViewCanvas();
  // A canvas that the page hides still holds its last frame, which the reader does not see.
  const onScreen =
    source?.isConnected === true && source.clientWidth > 0 && source.clientHeight > 0;
  if (source === null || !onScreen) return { data: { outcome: 'notShown' } };
  const { params, generation } = state;
  // A preview on screen that gives no JPEG, such as a tainted canvas, throws: the read goes back
  // as unavailable, because notShown would tell the model that no preview shows.
  const view =
    named === undefined
      ? drawCurrentView((canvas) => jpegOf(canvas))
      : drawViewAtPreset(params, DIRECTIONS[named], (canvas) => jpegOf(canvas));
  if (view === null) throw new Error('The preview gave no picture');
  return {
    data: {
      outcome: 'shown',
      ...(named === undefined ? {} : { view: named }),
      // A rebuild after a nozzle change or a mesh file keeps its epoch, so the status counts too.
      ...(generation.builtEpoch === generation.epoch && generation.status !== 'generating'
        ? {}
        : { building: true as const }),
      design: state.designName.slice(0, 100),
      sha256: await jpegHash(view.data),
      width: view.width,
      height: view.height,
    },
    picture: view.data,
  };
}
