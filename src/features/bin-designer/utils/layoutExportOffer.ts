import { useDesignOriginStore } from '@/core/store/designOrigin';
import { useLayoutStore } from '@/core/store/layout';
import { designId } from '@/core/types';
import type { DesignId, Layout, LayoutId } from '@/core/types';

const STORAGE_KEY = 'gridfinity-designer-downloaded-bins-v1';

let offered = false;

function parseDesignIds(raw: string | null, layoutId: LayoutId): readonly DesignId[] {
  if (raw === null) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return [];
    const record = value as Record<string, unknown>;
    if (record.layoutId !== layoutId || !Array.isArray(record.designIds)) return [];
    const ids: readonly unknown[] = record.designIds;
    return ids.every((id) => typeof id === 'string') ? ids.map((id) => designId(id)) : [];
  } catch {
    // A damaged record counts as empty, so the count starts over.
    return [];
  }
}

function recordDownload(openDesignId: DesignId | null): readonly DesignId[] {
  const { origin } = useDesignOriginStore.getState();
  if (origin === null || openDesignId === null || origin.designId !== openDesignId) return [];
  const { layoutId } = origin;
  if (layoutId !== useLayoutStore.getState().activeLayoutId) return [];
  try {
    const before = parseDesignIds(localStorage.getItem(STORAGE_KEY), layoutId);
    if (before.includes(openDesignId)) return [];
    const designIds = [...before, openDesignId];
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ layoutId, designIds }));
    return designIds;
  } catch {
    // Without storage no download counts, so the offer stays away.
    return [];
  }
}

export interface ClaimedLayoutExport {
  readonly layoutId: LayoutId;
  readonly downloaded: readonly DesignId[];
}

interface OpenLayout {
  readonly activeLayoutId: LayoutId | null;
  readonly layout: Pick<Layout, 'bins'>;
}

export function countOfferedBins(
  { layoutId, downloaded }: ClaimedLayoutExport,
  { activeLayoutId, layout: { bins } }: OpenLayout
): number {
  if (activeLayoutId !== layoutId) return 0;
  const hasBinLeft = bins.some((bin) => !downloaded.some((id) => id === bin.linkedDesignId));
  return hasBinLeft ? bins.length : 0;
}

export function claimLayoutExportOffer(
  openDesignId: DesignId | null,
  canShow: boolean
): ClaimedLayoutExport | null {
  const downloaded = recordDownload(openDesignId);
  const open = useLayoutStore.getState();
  if (!canShow || offered || downloaded.length < 2 || open.activeLayoutId === null) return null;
  const claimed = { layoutId: open.activeLayoutId, downloaded };
  if (countOfferedBins(claimed, open) === 0) return null;
  offered = true;
  return claimed;
}

export function resetLayoutExportOfferForTests(): void {
  offered = false;
}
