import { loadLayoutAsync } from '@/core/storage';
import { useLayoutStore } from '@/core/store/layout';
import { useLibraryStore } from '@/core/store/library';
import type { DesignId, Layout } from '@/core/types';
import { isDesignPreviewActive } from '@/features/bin-designer/store/designPreview';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import type { SavedDesign } from '@/features/bin-designer/types';
import { DEFAULT_EXPORT_FILE_NAME_CONFIG } from '@/features/bin-designer/utils/fileNaming';
import { newBinParams } from '@/features/bin-designer/utils/resetOpenBin';
import { isUntouchedSince } from '@/features/bin-designer/utils/untouchedDesign';
import { sameJson } from '@/shared/utils/stableJson';

export function isNewAndUntouched({ tags, variantOf }: SavedDesign): boolean {
  const { itemKind, designName, params, exportFileNameConfig } = useDesignerStore.getState();
  return (
    itemKind === 'bin' &&
    designName === 'Untitled Bin' &&
    !tags?.length &&
    variantOf === undefined &&
    sameJson(exportFileNameConfig, DEFAULT_EXPORT_FILE_NAME_CONFIG) &&
    isUntouchedSince(newBinParams(), params) &&
    !isDesignPreviewActive()
  );
}

export async function isInALayout(id: DesignId): Promise<boolean> {
  const { activeLayoutId, layout } = useLayoutStore.getState();
  const hasIt = ({ bins }: Layout): boolean => bins.some((bin) => bin.linkedDesignId === id);
  if (hasIt(layout)) return true;
  for (const entry of useLibraryStore.getState().library.entries) {
    if (entry.id === activeLayoutId) continue;
    const stored = await loadLayoutAsync(entry.id);
    if (stored !== null && hasIt(stored)) return true;
  }
  return false;
}
