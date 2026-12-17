import { PICTURE_MAX_BYTES, PICTURE_MAX_EDGE_PX } from '@/agent/contract/previewPicture';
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
import { drawViewAtPreset, previewViewCanvas } from '@/features/bin-designer/utils/thumbnail';
import { base64ToBytes } from '@/shared/generation/meshAsset';
import { sha256Hex } from '@/shared/generation/sha256';

const QUALITIES = [0.85, 0.7, 0.5] as const;

const DIRECTIONS: Readonly<Record<PreviewView, CameraDirection>> = {
  top: TOP_DIRECTION,
  front: FRONT_DIRECTION,
  side: SIDE_DIRECTION,
  iso: ISOMETRIC_DIRECTION,
  underside: UNDERSIDE_DIRECTION,
};
const JPEG_PREFIX = 'data:image/jpeg;base64,';

/** The whole view at most PICTURE_MAX_EDGE_PX on its longest edge, as base64 JPEG within PICTURE_MAX_BYTES. */
function drawView(
  source: HTMLCanvasElement
): { data: string; width: number; height: number } | null {
  if (source.width < 1 || source.height < 1) return null;
  const scale = Math.min(1, PICTURE_MAX_EDGE_PX / Math.max(source.width, source.height));
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(source.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (context === null) return null;
  context.drawImage(source, 0, 0, width, height);
  for (const quality of QUALITIES) {
    const url = canvas.toDataURL('image/jpeg', quality);
    // A browser that cannot encode JPEG falls back to PNG.
    if (!url.startsWith(JPEG_PREFIX)) return null;
    const data = url.slice(JPEG_PREFIX.length);
    if ((data.length * 3) / 4 <= PICTURE_MAX_BYTES) return { data, width, height };
  }
  return null;
}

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
      ? drawView(source)
      : drawViewAtPreset(params, DIRECTIONS[named], (canvas) => drawView(canvas));
  if (view === null) throw new Error('The preview gave no picture');
  const bytes = base64ToBytes(view.data);
  return {
    data: {
      outcome: 'shown',
      ...(named === undefined ? {} : { view: named }),
      // A rebuild after a nozzle change or a mesh file keeps its epoch, so the status counts too.
      ...(generation.builtEpoch === generation.epoch && generation.status !== 'generating'
        ? {}
        : { building: true as const }),
      design: state.designName.slice(0, 100),
      sha256: await sha256Hex(new Uint8Array(bytes)),
      width: view.width,
      height: view.height,
    },
    picture: view.data,
  };
}
