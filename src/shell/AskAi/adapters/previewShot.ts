import { PICTURE_MAX_BYTES, PICTURE_MAX_EDGE_PX } from '@/agent/contract/previewPicture';
import type { PreviewShot } from '@/agent/contract/previewPicture';
import { useDesignerStore } from '@/features/bin-designer/store';
import { isDesignPreviewActive } from '@/features/bin-designer/store/designPreview';
import { previewViewCanvas } from '@/features/bin-designer/utils/thumbnail';
import { base64ToBytes } from '@/shared/generation/meshAsset';
import { sha256Hex } from '@/shared/generation/sha256';

const QUALITIES = [0.85, 0.7, 0.5] as const;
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

/** see_preview: the 3D view of the open bin design, from the reader's camera, in the reader's colors. */
export async function takePreviewShot(): Promise<PreviewShot> {
  const state = useDesignerStore.getState();
  if (state.itemKind !== 'bin') return { data: { outcome: 'noDesign' } };
  // A proposal draws on another canvas; this one would show the design under it.
  if (isDesignPreviewActive()) return { data: { outcome: 'previewing' } };
  const source = previewViewCanvas();
  // A canvas that the page hides still holds its last frame, which the reader does not see.
  const onScreen =
    source?.isConnected === true && source.clientWidth > 0 && source.clientHeight > 0;
  let view: ReturnType<typeof drawView> = null;
  try {
    view = source === null || !onScreen ? null : drawView(source);
  } catch {
    // A tainted or lost canvas shows nothing that the app can take.
  }
  if (view === null) return { data: { outcome: 'notShown' } };
  const bytes = base64ToBytes(view.data);
  return {
    data: {
      outcome: 'shown',
      design: state.designName.slice(0, 100),
      sha256: await sha256Hex(new Uint8Array(bytes)),
      width: view.width,
      height: view.height,
    },
    picture: view.data,
  };
}
