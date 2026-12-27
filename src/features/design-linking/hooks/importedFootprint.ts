import { err, isErr, isOk, ok, storageCorrupted } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import type { BinId, DesignId } from '@/core/types';
import {
  designItem,
  inDesignOrder,
  isStoredOrGone,
  registerDesign,
  DESIGNER_CONSTRAINTS,
  maxBinSide,
  loadDesign,
  noteFootprint,
  queueDesignWrite,
  saveDesign,
  useDesignerStore,
} from '@/features/bin-designer';
import {
  MAX_IMPORTED_MESH_HEIGHT_UNITS,
  MAX_IMPORTED_MESH_SIDE_UNITS,
} from '@/shared/items/importedMesh/descriptor';
import { reloadAfter } from '@/shared/pwa/saveBeforeReload';
import { isSameValue } from '@/shared/utils/isSameValue';
import type { TFunction } from '@/i18n';
import {
  forgetResize,
  noteImportedStored,
  onTopOf,
  resizesIn,
  sizeAcross,
  standsTurned,
  turnedSize,
} from '../domain';
import type { Footprints } from '../domain/syncOperations';
import type { ResizeNotice } from '../domain/resizeWarnings';
import { emitSyncEvent } from '../events';
import { completeStep, leftLayout } from './resizeStep';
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

/** A bin's size as the design stores it: in its own axes, and within what sync accepts. */
function footprintOf(size: Footprint, turned: boolean): Footprint {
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

interface Saved {
  readonly footprint: Footprint;
  readonly before: Footprint;
}

/**
 * Keep a layout resize of a linked imported model as the design's footprint,
 * the same field the designer's footprint steppers edit; the mesh keeps its
 * size. Without it, the next mount reconciliation sizes the bin back, so a
 * reload waits for it.
 *
 * The caller announces it with `design-saved`, which moves the siblings.
 */
function saveImportedFootprint(
  id: DesignId,
  footprintFrom: (before: Footprint) => Footprint
): Promise<Result<Saved, StorageError>> {
  const item = designItem(id);
  const write = inDesignOrder(item, () => storeFootprint(id, footprintFrom));
  reloadAfter(item, write.then(isStoredOrGone));
  return write;
}

async function storeFootprint(
  id: DesignId,
  footprintFrom: (before: Footprint) => Footprint
): Promise<Result<Saved, StorageError>> {
  const loaded = await loadDesign(id);
  if (isErr(loaded)) return loaded;
  const design = loaded.value;
  if (!design.envelope || design.structure?.kind !== 'importedMesh') {
    return err(storageCorrupted(id, ['not an imported model']));
  }

  const before = {
    width: design.envelope.width,
    depth: design.envelope.depth,
    height: design.structure.heightUnits,
  };
  const footprint = footprintFrom(before);
  if (isSameValue(footprint, before)) return ok({ footprint, before });
  const { width, depth, height: heightUnits } = footprint;

  const other = { saved: false };
  const saved = await saveDesign(
    {
      ...design,
      envelope: { ...design.envelope, width, depth },
      structure: { ...design.structure, heightUnits },
    },
    {
      readAt: design.updatedAt,
      tell: () => {
        other.saved = true;
      },
    }
  );
  if (isErr(saved)) return saved;
  if (other.saved) return storeFootprint(id, footprintFrom);

  registerDesign(saved.value);

  // The designer keeps the last design in memory; its next footprint edit
  // would otherwise save the old size back. It can also hold an edit of a side
  // that this resize left alone.
  const designer = useDesignerStore.getState();
  if (designer.currentDesignId === id && designer.itemKind === 'importedMesh') {
    designer.updateEnvelope({
      ...(width === before.width ? {} : { width }),
      ...(depth === before.depth ? {} : { depth }),
    });
    if (heightUnits !== before.height) designer.updateStructure({ heightUnits });
  }

  return ok({ footprint, before });
}

interface ResizerDeps {
  readonly t: TFunction;
  readonly addToast: (toast: ResizeNotice) => void;
  readonly updateBin: Parameters<typeof completeStep>[3];
}

interface Shown extends Footprint {
  readonly name: string;
}

interface Run {
  readonly waiting: Resize[];
  readonly ended: Promise<void>;
}

/**
 * Saves the resizes of imported models, one design at a time. A resize that
 * lands during a save waits for it, and only the newest is saved: announcing
 * each save in turn would size the bin back to the older footprint before the
 * newer one lands.
 */
export function importedResizer({ t, addToast, updateBin }: ResizerDeps): {
  /** `shown` is the design as the layout had it at the resize. */
  resize: (event: Resize, shown: Shown) => Promise<void>;
} {
  const runs = new Map<DesignId, Run>();

  function resize(event: Resize, shown: Shown): Promise<void> {
    const id = event.linkedDesignId;
    const under = runs.get(id);
    if (under) {
      under.waiting.push(event);
      return under.ended;
    }
    const waiting: Resize[] = [];
    const ended = run(event, shown, waiting);
    runs.set(id, { waiting, ended });
    return ended;
  }

  async function run(event: Resize, shown: Shown, waiting: Resize[]): Promise<void> {
    const id = event.linkedDesignId;
    let saved: Result<Saved, StorageError> | undefined;
    // Each bin's turn is decided once per run, against the design as the
    // layout had it: siblings move only when the run ends, so their previous
    // sizes still match it, and a bin's own later sizes were never stored.
    // An undo or redo has every bin in place, so it starts both anew.
    const turns = new Map<BinId, boolean>();
    /** Where each resized bin stands, in the design's axes. */
    const standsOn = new Map<BinId, Footprint>();
    let designBefore: Footprints = [shown];
    /** The design at the last resize, also when that one was never stored. */
    let reached: Footprint | undefined;
    /** The design as this run last stored it. Another save can come before the next write. */
    let kept: Footprint | undefined;
    let last = event;

    const footprintAt = (
      resized: Resize,
      design: Footprints,
      now: Footprint
    ): Footprint | undefined => {
      const { binId, restored, previousDimensions, newDimensions } = resized;
      if (restored) {
        const known = resizesIn(restored.step).get(id)?.importedStored;
        if (!known) return undefined;
        const { from, to } = known;
        const isUndo = restored.direction === 'undo';
        return footprintOf(isUndo ? sizeAcross(now, to, from) : sizeAcross(now, from, to), false);
      }
      // The layout shows a mesh turned a quarter when the bin's footprint is the
      // design's transposed, so a turned bin's size goes back across the axes;
      // saved as placed, the model would stop turning.
      const turned = turns.get(binId) ?? standsTurned(previousDimensions, design);
      turns.set(binId, turned);
      const asked = footprintOf(newDimensions, turned);
      const was = footprintOf(previousDimensions, turned);
      standsOn.set(binId, asked);
      // Another bin can have changed the other side in this run, or the design has it from
      // before a resize that waited for the listener. Within the limits of the design, two
      // sizes of the bin can be the same, so the bin's own sizes show what changed.
      if (resized !== event || resized.heldFrom) {
        const inAxes = (size: Footprint): Footprint => (turned ? turnedSize(size) : size);
        return footprintOf(onTopOf(now, inAxes(previousDimensions), inAxes(newDimensions)), false);
      }
      // A side that the design got since stays. Without one, the bin can have a size of its own.
      const side = (of: keyof Footprint): number =>
        asked[of] === was[of] && now[of] !== shown[of] ? now[of] : asked[of];
      return footprintOf(
        { width: side('width'), depth: side('depth'), height: side('height') },
        false
      );
    };
    const reach = (resized: Resize, size: Footprint, from: Footprint, newest?: Resize): void => {
      reached = size;
      if (resized.restored) {
        turns.clear();
        designBefore = [size];
        return;
      }
      if (resized.step !== undefined) noteImportedStored(resized.step, id, from, size);
      if (newest) completeStep(resized, { id, size, before: designBefore }, newest, updateBin);
    };

    try {
      for (let next: Resize | undefined = event; next;) {
        const resized: Resize = next;
        last = resized;
        const earlier = reached;
        const write = queueDesignWrite(async () => {
          saved = await saveImportedFootprint(id, (before) => {
            if (!earlier) designBefore = [shown, before];
            reached = earlier && kept ? onTopOf(before, kept, earlier) : (earlier ?? before);
            return footprintAt(resized, designBefore, reached) ?? before;
          });
          return true;
        });
        await write;
        const later = waiting.splice(0);
        const newest = later.at(-1);
        const isStored = saved !== undefined && isOk(saved);
        if (saved && isOk(saved)) kept = saved.value.footprint;
        if (!isStored && !newest && resized.step !== undefined && !resized.restored) {
          forgetResize(resized.step, id);
        }
        // Undo can stop at each of them, also at one that was never saved.
        for (const passed of isStored || newest ? [resized, ...later.slice(0, -1)] : []) {
          if (!reached) break;
          const size = footprintAt(passed, designBefore, reached);
          if (!size) continue;
          reach(passed, passed === resized && isStored && kept ? kept : size, reached, newest);
        }
        next = newest;
      }
    } finally {
      runs.delete(id);
    }
    if (!saved || isErr(saved)) {
      addToast({
        message: t('designLinking.toast.designUpdateFailed'),
        type: 'error',
        duration: 3000,
      });
      return;
    }
    const { footprint } = saved.value;
    // The design may never have had such a footprint, and the turn of the bin shows only there.
    for (const own of standsOn.values()) noteFootprint(id, own, footprint);
    emitSyncEvent({
      type: 'design-saved',
      designId: id,
      dimensions: footprint,
      fromResize: { step: last.step, restored: last.restored !== undefined && !leftLayout(last) },
    });
    if (last.restored) return;
    addToast({
      message: t('designLinking.toast.designUpdated', { name: shown.name }),
      type: 'success',
      duration: 2000,
    });
  }

  return { resize };
}
