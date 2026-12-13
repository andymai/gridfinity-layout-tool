import { OK, isOk } from '@/core/result';
import { designId } from '@/core/types';
import type { DesignRenamer } from '@/features/ask-ai/adapter';
import { useDesignerStore } from '@/features/bin-designer/store';
import { updateDesignName } from '@/features/bin-designer/storage/DesignerStorage';
import {
  loadRegistry,
  renameRegistryEntry,
  subscribeToRegistry,
} from '@/features/bin-designer/store/customBinRegistry';

export const designRenamer: DesignRenamer = {
  rename: async (id, name) => {
    const saved = await updateDesignName(designId(id), name);
    if (!isOk(saved)) return saved;
    renameRegistryEntry(id, name);
    const designer = useDesignerStore.getState();
    if (designer.currentDesignId === id) designer.setDesignName(name);
    return OK;
  },
  nameOf: (id) => loadRegistry().find((ref) => ref.id === id)?.name ?? null,
  subscribe: (listener) => {
    const stop = subscribeToRegistry(listener);
    return () => {
      stop();
    };
  },
};
