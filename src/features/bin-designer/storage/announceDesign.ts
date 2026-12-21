import { registerDesign } from '@/features/bin-designer/store/customBinRegistry';
import type { SavedDesign } from '@/features/bin-designer/types';
import { isBinDesign } from '@/features/bin-designer/utils/designKind';
import { emitSyncEvent } from '@/shared/events/syncEventBus';

export function announceSavedDesign(design: SavedDesign): void {
  if (!isBinDesign(design)) return;
  registerDesign(design);
  const { width, depth, height } = design.params;
  emitSyncEvent({
    type: 'design-saved',
    designId: design.id,
    dimensions: { width, depth, height },
  });
}
