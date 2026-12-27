/**
 * Auto-save for Workshop assemblies.
 *
 * `useAutoSave` is bin-params-only, and unlike imported meshes (saved
 * eagerly at import) a fresh assembly has no record at all — so this hook
 * owns the whole lifecycle: it CREATES the design on the first part placed,
 * then persists structure/envelope edits debounced, refreshing the
 * thumbnail from the live scene whenever a save lands while the sharp
 * mesh is up. Saves merge over the loaded record (load → spread → save) so
 * createdAt, tags, and sync lineage survive.
 */
import { useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { isOk } from '@/core/result';
import { designId as toDesignId } from '@/core/types';
import type { DesignId } from '@/core/types';
import type { ItemEnvelope, ItemStructure } from '@/shared/types/item';
import { assemblyHeightUnits } from '@/shared/types/assemblyPlacement';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { loadDesign, saveDesign } from '@/features/bin-designer/storage/DesignerStorage';
import { useDesignerStore } from '../store';
import { registerDesign, renameRegistryEntry } from '../store/customBinRegistry';
import { captureThumbnailAtPreset } from '../utils/thumbnail';
import { designItem, designNameItem, isStoredOrGone, renameOpenDesign } from './designSaveGate';
import { useDebouncedDesignWrite } from './useDebouncedDesignWrite';

const AUTO_SAVE_DELAY_MS = 1000;

function assemblyThumbnail(envelope: ItemEnvelope, structure: ItemStructure): string | null {
  if (structure.kind !== 'assembly') return null;
  return captureThumbnailAtPreset({
    width: envelope.width,
    depth: envelope.depth,
    height: assemblyHeightUnits(
      structure,
      envelope.heightUnitMm,
      GRIDFINITY_SPEC.SOCKET_HEIGHT + structure.base.floorThickness,
      { w: envelope.width * envelope.gridUnitMm, d: envelope.depth * envelope.gridUnitMm }
    ),
    gridUnitMm: envelope.gridUnitMm,
    heightUnitMm: envelope.heightUnitMm,
  });
}

async function persistExisting(
  id: string,
  name: string | null,
  envelope: ItemEnvelope,
  structure: ItemStructure,
  thumbnail: string | null
): Promise<boolean> {
  const existing = await loadDesign(toDesignId(id));
  if (!isOk(existing)) return isStoredOrGone(existing);
  // A rename in the design list or in Ask AI can have come between this edit and its turn.
  const open = useDesignerStore.getState();
  const shownName = open.currentDesignId === id ? open.designName : name;
  const result = await saveDesign({
    ...existing.value,
    ...(shownName ? { name: shownName } : {}),
    kind: 'assembly',
    envelope,
    structure,
    ...(thumbnail ? { thumbnail } : {}),
  });
  if (!isOk(result)) return false;
  if (structure.kind !== 'assembly') return true;
  registerDesign(result.value);
  return true;
}

async function persistName(id: DesignId, name: string): Promise<void> {
  const result = await renameOpenDesign(id, name);
  if (isOk(result)) renameRegistryEntry(result.value.id, result.value.name);
}

export function useWorkshopAutoSave(): void {
  const { itemKind, envelope, structure, currentDesignId, designName, generationStatus } =
    useDesignerStore(
      useShallow((s) => ({
        itemKind: s.itemKind,
        envelope: s.envelope,
        structure: s.structure,
        currentDesignId: s.currentDesignId,
        designName: s.designName,
        generationStatus: s.generation.status,
      }))
    );

  const write = useDebouncedDesignWrite(AUTO_SAVE_DELAY_MS);
  const lastSavedRef = useRef<{ envelope: ItemEnvelope | null; structure: ItemStructure | null }>({
    envelope: null,
    structure: null,
  });
  const lastDesignIdRef = useRef<string | null>(null);
  const creatingRef = useRef(false);

  useEffect(() => {
    // A waiting edit keeps the id of the design it was made to, so it still lands there.
    if (itemKind !== 'assembly' || !envelope || structure?.kind !== 'assembly') {
      write.flush();
      return;
    }

    // First save: a build exists but no record does. Create it once.
    if (!currentDesignId) {
      if (structure.parts.length === 0) {
        write.cancel();
        return;
      }
      if (creatingRef.current) return;
      // Each unsaved build has its own session, so the save of one does not vouch for another.
      const draft = useDesignerStore.getState().designSession;
      write.schedule(`design:new-assembly-${draft}`, () => {
        creatingRef.current = true;
        const thumbnail =
          generationStatus === 'complete' ? assemblyThumbnail(envelope, structure) : null;
        return saveDesign({
          name: designName,
          kind: 'assembly',
          envelope,
          structure,
          thumbnail: thumbnail ?? null,
          exportFileNameConfig: null,
        }).then((result) => {
          creatingRef.current = false;
          if (!isOk(result)) return false;
          lastDesignIdRef.current = result.value.id;
          lastSavedRef.current = { envelope, structure };
          const store = useDesignerStore.getState();
          // Only adopt the id if the user is still on this same build.
          if (store.itemKind === 'assembly' && store.currentDesignId === null) {
            store.setCurrentDesignId(result.value.id);
            // A rename while this save was in flight had no id to write to,
            // and the edit check below compares geometry only.
            if (store.designName !== result.value.name) {
              void persistName(result.value.id, store.designName);
            }
          }
          return true;
        });
      });
      return;
    }

    // Design switch: reset tracking.
    if (currentDesignId !== lastDesignIdRef.current) {
      write.flush();
      lastDesignIdRef.current = currentDesignId;
      lastSavedRef.current = { envelope, structure };
      return;
    }

    if (
      lastSavedRef.current.envelope === envelope &&
      lastSavedRef.current.structure === structure
    ) {
      write.cancel();
      return;
    }

    const id = currentDesignId;
    const name = designName;
    let thumbnail: string | null = null;
    write.schedule(
      designItem(id),
      () => persistExisting(id, name, envelope, structure, thumbnail),
      {
        ...(name ? { alsoStores: designNameItem(id) } : {}),
        onQueued: () => {
          lastSavedRef.current = { envelope, structure };
          // Taken now: when the write starts, the canvas can show something else.
          if (useDesignerStore.getState().generation.status === 'complete') {
            thumbnail = assemblyThumbnail(envelope, structure);
          }
        },
      }
    );
  }, [itemKind, envelope, structure, currentDesignId, designName, generationStatus, write]);
}
