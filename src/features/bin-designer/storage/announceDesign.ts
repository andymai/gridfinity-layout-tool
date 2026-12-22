import { isOk } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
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

/** The planner's registry lists each saved design, and a copy comes from no save in the editor. */
export async function registeredCopy(
  saving: Promise<Result<SavedDesign, StorageError>>
): Promise<Result<SavedDesign, StorageError>> {
  const saved = await saving;
  if (isOk(saved)) registerDesign(saved.value);
  return saved;
}
