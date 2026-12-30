import { BREAKPOINTS } from '@/core/constants';
import { useDesignOriginStore } from '@/core/store/designOrigin';
import { useLayoutStore } from '@/core/store/layout';
import { designId } from '@/core/types';
import type { DesignId, Layout, LayoutId } from '@/core/types';
import { trackEvent } from '@/shared/analytics/posthog';
import { isDesignerPath } from '@/shared/hooks/useDesignerRouting';
import { isRecord } from '@/shared/utils/isRecord';

const STORAGE_KEY = 'gridfinity-designer-downloaded-bins-v1';

let offered = false;

export interface LayoutDownloads {
  readonly layoutId: LayoutId;
  readonly designIds: readonly DesignId[];
}

function readDesignIds(layoutId: LayoutId): readonly DesignId[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (!isRecord(value) || value.layoutId !== layoutId) return [];
    const ids: readonly unknown[] = Array.isArray(value.designIds) ? value.designIds : [];
    return ids.every((id) => typeof id === 'string') ? ids.map((id) => designId(id)) : [];
  } catch {
    // A damaged record counts as empty, so the count starts over.
    return [];
  }
}

/** The ZIP skips a bin with no linked design, so such a bin never counts. */
export function countOfferedBins(
  { layoutId, designIds }: LayoutDownloads,
  open: { readonly activeLayoutId: LayoutId | null; readonly layout: Pick<Layout, 'bins'> }
): number {
  if (open.activeLayoutId !== layoutId) return 0;
  const linked = open.layout.bins.flatMap((bin) => bin.linkedDesignId ?? []);
  return linked.every((id) => designIds.includes(id)) ? 0 : linked.length;
}

export function claimLayoutExportOffer(downloaded: DesignId | null): LayoutDownloads | null {
  const { origin } = useDesignOriginStore.getState();
  const open = useLayoutStore.getState();
  if (downloaded === null || origin?.designId !== downloaded) return null;
  const { layoutId } = origin;
  if (layoutId !== open.activeLayoutId) return null;
  const designIds = [...new Set([...readDesignIds(layoutId), downloaded])];
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ layoutId, designIds }));
  } catch {
    // Without storage no download counts, so the offer stays away.
    return null;
  }
  // The window or the page can change while a file downloads.
  const canShow = isDesignerPath() && window.innerWidth >= BREAKPOINTS.MD;
  const bins = countOfferedBins({ layoutId, designIds }, open);
  if (!canShow || offered || designIds.length < 2 || bins === 0) return null;
  offered = true;
  trackEvent('layout_export_offer', { action: 'shown', bins });
  return { layoutId, designIds };
}

export function resetLayoutExportOfferForTests(): void {
  offered = false;
}
