import { err, isErr, ok, storageCorrupted } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import type { DesignId } from '@/core/types';
import {
  designItem,
  inDesignOrder,
  isStoredOrGone,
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
import { reloadAfter } from '@/shared/pwa/saveBeforeReload';
import { isTurnedPlacement } from '@/shared/utils/placementTurn';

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

interface StoredFootprint {
  readonly footprint: Footprint;
  readonly turned: boolean;
  readonly before: Area;
}

/**
 * Keep a layout resize of a linked imported model as the design's footprint,
 * the same field the designer's footprint steppers edit; the mesh keeps its
 * size. Without it, the next mount reconciliation sizes the bin back, so a
 * reload waits for it.
 *
 * Returns the footprint as stored, in the design's own axes, and the turn it
 * used. The caller announces it with `design-saved`, which moves the siblings.
 */
export function saveImportedFootprint(
  id: DesignId,
  size: Footprint,
  orientation: Orientation
): Promise<Result<StoredFootprint, StorageError>> {
  const item = designItem(id);
  const write = inDesignOrder(item, () => storeFootprint(id, size, orientation));
  reloadAfter(item, write.then(isStoredOrGone));
  return write;
}

async function storeFootprint(
  id: DesignId,
  size: Footprint,
  orientation: Orientation
): Promise<Result<StoredFootprint, StorageError>> {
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
  const { MIN_DIMENSION } = DESIGNER_CONSTRAINTS;
  const side = MAX_IMPORTED_MESH_SIDE_UNITS;
  // Sync refuses an imported footprint outside these (api/_lib/importedMeshValidation.ts).
  const width = clamp(turned ? size.depth : size.width, MIN_DIMENSION, side);
  const depth = clamp(turned ? size.width : size.depth, MIN_DIMENSION, maxBinSide(width, side));
  const heightUnits = clamp(Math.round(size.height), 1, MAX_IMPORTED_MESH_HEIGHT_UNITS);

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
