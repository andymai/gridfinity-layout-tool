/**
 * Domain facade for the global baseplate design library.
 *
 * Mirrors useLayoutSwitcher: exposes a reactive `list` (from the lightweight
 * localStorage registry), the per-layout `activeBaseplateId`, and async
 * operations that talk to BaseplateStorage + the registry.
 */

import { useCallback, useSyncExternalStore } from 'react';
import { useLayoutStore } from '@/core/store/layout';
import { useMutations } from '@/shared/contexts';
import { reloadAfter } from '@/shared/pwa/saveBeforeReload';
import type { BaseplateDesignId, StoredBaseplateParams } from '@/core/types';
import type { Result, StorageError } from '@/core/result';
import { isOk } from '@/core/result';
import type { SavedBaseplateDesign } from '@/features/baseplate/types/library';
import {
  saveDesign,
  duplicateDesign as duplicateStorageDesign,
  deleteDesign as deleteStorageDesign,
  updateDesignName,
  setActiveDesignId,
} from '@/features/baseplate/storage/BaseplateStorage';
import {
  loadRegistry,
  subscribeToRegistry,
  upsertRegistryEntry,
  removeRegistryEntry,
  type BaseplateRef,
} from '@/features/baseplate/store/baseplateRegistry';
import { selectBaseplate } from '@/features/baseplate/utils/selectBaseplate';

// useSyncExternalStore requires referentially stable snapshots between
// notifications. `cachedRegistry` is only reassigned inside `notifyAll` (or on
// the 0→1 subscriber transition, when no consumer can observe the change yet).
let cachedRegistry: BaseplateRef[] = loadRegistry();
const subscribers = new Set<() => void>();

function notifyAll(): void {
  cachedRegistry = loadRegistry();
  subscribers.forEach((cb) => cb());
}

subscribeToRegistry(notifyAll);

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === 'gridfinity-baseplate-registry-v1' || e.key === null) {
      notifyAll();
    }
  });
}

function subscribe(callback: () => void): () => void {
  // Catches registry writes that landed while nothing was subscribed.
  if (subscribers.size === 0) {
    cachedRegistry = loadRegistry();
  }
  subscribers.add(callback);
  return () => {
    subscribers.delete(callback);
  };
}

function getSnapshot(): BaseplateRef[] {
  return cachedRegistry;
}

function refFromDesign(design: SavedBaseplateDesign): BaseplateRef {
  return { id: design.id, name: design.name, updatedAt: design.updatedAt };
}

export interface UseBaseplateLibrary {
  readonly list: BaseplateRef[];
  readonly activeBaseplateId: BaseplateDesignId | null;
  switchActive: (id: BaseplateDesignId) => Promise<Result<SavedBaseplateDesign, StorageError>>;
  saveCurrentAsNew: (
    name: string,
    params: StoredBaseplateParams
  ) => Promise<Result<SavedBaseplateDesign, StorageError>>;
  forkActive: () => void;
  renameDesign: (
    id: BaseplateDesignId,
    name: string
  ) => Promise<Result<SavedBaseplateDesign, StorageError>>;
  duplicateDesign: (id: BaseplateDesignId) => Promise<Result<SavedBaseplateDesign, StorageError>>;
  deleteDesign: (id: BaseplateDesignId) => Promise<Result<void, StorageError>>;
}

export function useBaseplateLibrary(): UseBaseplateLibrary {
  const list = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const activeBaseplateId = useLayoutStore((s) => s.layout.activeBaseplateId ?? null);
  const baseplateParams = useLayoutStore((s) => s.layout.baseplateParams);
  const mutations = useMutations();

  const saveCurrentAsNew = useCallback(
    async (
      name: string,
      params: StoredBaseplateParams
    ): Promise<Result<SavedBaseplateDesign, StorageError>> => {
      const result = await saveDesign({ name, params, thumbnail: null });
      if (isOk(result)) {
        upsertRegistryEntry(refFromDesign(result.value));
        setActiveDesignId(result.value.id);
      }
      return result;
    },
    []
  );

  const forkActive = useCallback((): void => {
    // Detach into an unsaved draft holding a copy of the current active design's
    // params (named only on Save, symmetric with New). Uses the undoable CQRS
    // path, matching how New resets the pointer to null.
    if (!baseplateParams) return;
    mutations.setActiveBaseplate(null, { ...baseplateParams });
  }, [baseplateParams, mutations]);

  const renameDesign = useCallback(
    async (
      id: BaseplateDesignId,
      name: string
    ): Promise<Result<SavedBaseplateDesign, StorageError>> => {
      const write = updateDesignName(id, name);
      reloadAfter(null, write.then(isOk));
      const result = await write;
      if (isOk(result)) {
        upsertRegistryEntry(refFromDesign(result.value));
      }
      return result;
    },
    []
  );

  const duplicateDesign = useCallback(
    async (id: BaseplateDesignId): Promise<Result<SavedBaseplateDesign, StorageError>> => {
      const result = await duplicateStorageDesign(id);
      if (isOk(result)) {
        upsertRegistryEntry(refFromDesign(result.value));
      }
      return result;
    },
    []
  );

  const deleteDesign = useCallback(
    async (id: BaseplateDesignId): Promise<Result<void, StorageError>> => {
      const result = await deleteStorageDesign(id);
      if (isOk(result)) {
        removeRegistryEntry(id);
      }
      return result;
    },
    []
  );

  const switchActive = useCallback(
    (id: BaseplateDesignId) => selectBaseplate(id, mutations),
    [mutations]
  );

  return {
    list,
    activeBaseplateId,
    switchActive,
    saveCurrentAsNew,
    forkActive,
    renameDesign,
    duplicateDesign,
    deleteDesign,
  };
}
