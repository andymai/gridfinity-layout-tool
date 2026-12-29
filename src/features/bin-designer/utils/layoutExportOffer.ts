import { useDesignOriginStore } from '@/core/store/designOrigin';
import { useLayoutStore } from '@/core/store/layout';
import { designId } from '@/core/types';
import type { DesignId, LayoutId } from '@/core/types';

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
    // A record that is not JSON counts as no record.
    return [];
  }
}

function recordDownload(openDesignId: string | null): readonly DesignId[] {
  const { origin } = useDesignOriginStore.getState();
  if (origin === null || openDesignId === null || origin.designId !== openDesignId) return [];
  const { layoutId } = origin;
  if (layoutId !== useLayoutStore.getState().activeLayoutId) return [];
  try {
    const before = parseDesignIds(localStorage.getItem(STORAGE_KEY), layoutId);
    if (before.some((id) => id === openDesignId)) return [];
    const designIds = [...before, designId(openDesignId)];
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ layoutId, designIds }));
    return designIds;
  } catch {
    // Without storage no download counts, so the offer stays away.
    return [];
  }
}

export function claimLayoutExportOffer(openDesignId: string | null, canShow: boolean): number {
  const downloaded = recordDownload(openDesignId);
  const { bins } = useLayoutStore.getState().layout;
  const hasBinLeft = bins.some((bin) => !downloaded.some((id) => id === bin.linkedDesignId));
  if (!canShow || offered || downloaded.length < 2 || !hasBinLeft) return 0;
  offered = true;
  return bins.length;
}

export function resetLayoutExportOfferForTests(): void {
  offered = false;
}
