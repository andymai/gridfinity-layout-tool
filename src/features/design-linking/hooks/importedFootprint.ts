import { err, isErr, isOk, ok, storageCorrupted } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import type { BinId, DesignId } from '@/core/types';
import {
  registerDesign,
  DESIGNER_CONSTRAINTS,
  maxBinSide,
  loadDesign,
  saveDesign,
  useDesignerStore,
} from '@/features/bin-designer';
import {
  MAX_IMPORTED_MESH_HEIGHT_UNITS,
  MAX_IMPORTED_MESH_SIDE_UNITS,
} from '@/shared/items/importedMesh/descriptor';
import { isTurnedPlacement } from '@/shared/utils/placementTurn';
import type { TFunction } from '@/i18n';
import { forgetResize, noteImportedStored } from '../domain';
import type { ResizeNotice } from '../domain/resizeWarnings';
import { emitSyncEvent } from '../events';
import { completeStep } from './resizeStep';
import type { Resize } from './resizeStep';

interface Area {
  readonly width: number;
  readonly depth: number;
}

interface Footprint extends Area {
  readonly height: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/**
 * Whether the placement is turned a quarter: given as `previous`, the bin
 * before the resize, which is compared with `designBefore` (the stored design
 * when left out); or as the `turned` answer of an earlier save for the same
 * bin, whose `previous` size was never stored.
 */
export type Orientation =
  | { readonly previous: Footprint; readonly designBefore?: Area }
  | { readonly turned: boolean };

/** A bin's size as the design stores it: in its own axes, and within what sync accepts. */
export function footprintOf(size: Footprint, turned: boolean): Footprint {
  const { MIN_DIMENSION } = DESIGNER_CONSTRAINTS;
  const side = MAX_IMPORTED_MESH_SIDE_UNITS;
  // Sync refuses an imported footprint outside these (api/_lib/importedMeshValidation.ts).
  const width = clamp(turned ? size.depth : size.width, MIN_DIMENSION, side);
  return {
    width,
    depth: clamp(turned ? size.width : size.depth, MIN_DIMENSION, maxBinSide(width, side)),
    height: clamp(Math.round(size.height), 1, MAX_IMPORTED_MESH_HEIGHT_UNITS),
  };
}

/**
 * Keep a layout resize of a linked imported model as the design's footprint,
 * the same field the designer's footprint steppers edit; the mesh keeps its
 * size. Without it, the next mount reconciliation sizes the bin back.
 *
 * Returns the footprint as stored, in the design's own axes, and the turn it
 * used. The caller announces it with `design-saved`, which moves the siblings.
 */
export async function saveImportedFootprint(
  id: DesignId,
  size: Footprint,
  orientation: Orientation
): Promise<Result<{ footprint: Footprint; turned: boolean; before: Area }, StorageError>> {
  const loaded = await loadDesign(id);
  if (isErr(loaded)) return loaded;
  const design = loaded.value;
  if (!design.envelope || design.structure?.kind !== 'importedMesh') {
    return err(storageCorrupted(id, ['not an imported model']));
  }

  // The layout shows a mesh turned a quarter when the bin's footprint is the
  // design's transposed, so a turned bin's size goes back across the axes;
  // saved as placed, the model would stop turning.
  const before = { width: design.envelope.width, depth: design.envelope.depth };
  const turned =
    'turned' in orientation
      ? orientation.turned
      : isTurnedPlacement(orientation.previous, orientation.designBefore ?? before);
  const { width, depth, height: heightUnits } = footprintOf(size, turned);

  const saved = await saveDesign({
    ...design,
    envelope: { ...design.envelope, width, depth },
    structure: { ...design.structure, heightUnits },
  });
  if (isErr(saved)) return saved;

  registerDesign(saved.value);

  // The designer keeps the last design in memory; its next footprint edit
  // would otherwise save the old size back.
  const designer = useDesignerStore.getState();
  if (designer.currentDesignId === id && designer.itemKind === 'importedMesh') {
    designer.updateEnvelope({ width, depth });
    designer.updateStructure({ heightUnits });
  }

  return ok({ footprint: { width, depth, height: heightUnits }, turned, before });
}

interface ResizerDeps {
  readonly t: TFunction;
  readonly addToast: (toast: ResizeNotice) => void;
  readonly updateBin: Parameters<typeof completeStep>[3];
}

/**
 * Saves the resizes of imported models, one design at a time. A resize that
 * lands during a save waits for it, and only the newest is saved: announcing
 * each save in turn would size the bin back to the older footprint before the
 * newer one lands.
 */
export function importedResizer({ t, addToast, updateBin }: ResizerDeps): {
  resize: (event: Resize, name: string) => Promise<void>;
  isSaving: (id: DesignId) => boolean;
} {
  const waiting = new Map<DesignId, Resize[]>();

  async function resize(event: Resize, name: string): Promise<void> {
    const id = event.linkedDesignId;
    const others = waiting.get(id);
    if (others) {
      others.push(event);
      return;
    }
    waiting.set(id, []);
    let saved: Awaited<ReturnType<typeof saveImportedFootprint>> | undefined;
    // Each bin's turn is decided once per run, against the design as the
    // run found it: siblings move only when the run ends, so their previous
    // sizes still match it, and a bin's own later sizes were never stored.
    const turns = new Map<BinId, boolean>();
    let designBefore: Area | undefined;
    let last = event;
    try {
      for (let next: Resize | undefined = event; next;) {
        last = next;
        const turned = turns.get(next.binId);
        saved = await saveImportedFootprint(
          id,
          next.newDimensions,
          turned === undefined ? { previous: next.previousDimensions, designBefore } : { turned }
        );
        const later: readonly Resize[] = waiting.get(id) ?? [];
        waiting.set(id, []);
        const newest = later.at(-1);
        if (isOk(saved)) {
          turns.set(next.binId, saved.value.turned);
          designBefore ??= saved.value.before;
          if (newest) {
            const design = { id, size: saved.value.footprint, before: [designBefore] };
            completeStep(next, design, newest, updateBin);
          }
        }
        if (next.step !== undefined && !next.restored) {
          (isOk(saved) ? noteImportedStored : forgetResize)(next.step, id);
        }
        // Never saved, but undo can stop at each of them.
        for (const passed of later.slice(0, -1)) {
          if (!designBefore) break;
          const across =
            turns.get(passed.binId) ?? isTurnedPlacement(passed.previousDimensions, designBefore);
          turns.set(passed.binId, across);
          const size = footprintOf(passed.newDimensions, across);
          completeStep(passed, { id, size, before: [designBefore] }, newest, updateBin);
        }
        next = newest;
      }
    } finally {
      waiting.delete(id);
    }
    if (!saved || isErr(saved)) {
      addToast({
        message: t('designLinking.toast.designUpdateFailed'),
        type: 'error',
        duration: 3000,
      });
      return;
    }
    emitSyncEvent({
      type: 'design-saved',
      designId: id,
      dimensions: saved.value.footprint,
      fromResize: { step: last.step, restored: last.restored !== undefined },
    });
    if (last.restored) return;
    addToast({
      message: t('designLinking.toast.designUpdated', { name }),
      type: 'success',
      duration: 2000,
    });
  }

  return { resize, isSaving: (id) => waiting.has(id) };
}
