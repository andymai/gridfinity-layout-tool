import { useDesignerStore } from '@/features/bin-designer/store/designer';
import {
  isOpenDesignStored,
  useOpenDesignUnsaved,
} from '@/features/bin-designer/hooks/openDesignSaveState';
import { useBeforeUnloadGuard } from '@/shared/hooks/useBeforeUnloadGuard';

function isSaved(): boolean {
  return useDesignerStore.getState().currentDesignId !== null && isOpenDesignStored();
}

export function useUnsavedWarning(): void {
  const untitledChanged = useDesignerStore(
    (s) => s.currentDesignId === null && s.history.past.length > 0
  );
  const savedDesignChanged = useOpenDesignUnsaved();

  useBeforeUnloadGuard(untitledChanged || savedDesignChanged, isSaved);
}
