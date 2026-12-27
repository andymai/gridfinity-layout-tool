import { isOk, ok } from '@/core/result';
import { designId } from '@/core/types';
import type { DesignRenamer } from '@/features/ask-ai/adapter';
import { useDesignerStore } from '@/features/bin-designer/store';
import { designItem, inDesignOrder } from '@/features/bin-designer/hooks/designSaveGate';
import { updateDesignName } from '@/features/bin-designer/storage/DesignerStorage';
import {
  loadRegistry,
  registerDesign,
  renameRegistryEntry,
  subscribeToRegistry,
} from '@/features/bin-designer/store/customBinRegistry';

export const designRenamer: DesignRenamer = {
  rename: async (id, name, from) => {
    const saved = await inDesignOrder(designItem(id), () =>
      updateDesignName(designId(id), name, from)
    );
    if (!isOk(saved)) return saved;
    if (saved.value.name !== name) return ok(false);
    // Undo reads the name back from the registry, so a design that it does not hold joins it.
    // A listed design keeps its updatedAt: the linked meshes are cached on it.
    if (loadRegistry().some((ref) => ref.id === id)) renameRegistryEntry(id, name);
    else registerDesign(saved.value);
    const designer = useDesignerStore.getState();
    if (designer.currentDesignId === id) designer.setDesignName(name);
    return ok(true);
  },
  nameOf: (id) => loadRegistry().find((ref) => ref.id === id)?.name ?? null,
  subscribe: (listener) => {
    const stop = subscribeToRegistry(listener);
    return () => {
      stop();
    };
  },
};
