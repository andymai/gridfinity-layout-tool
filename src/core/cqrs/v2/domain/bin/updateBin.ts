/**
 * Update bin fields. Validates merged placement against the layout when
 * spatial fields change; the event
 * carries both `changes` and `previous` so undo can revert in either
 * direction.
 */

import { produce } from 'immer';
import type { z } from 'zod';
import type { Result, ValidationError, LayoutError } from '@/core/result';
import { ok, err, isErr } from '@/core/result';
import { STAGING_ID } from '@/core/constants';
import { canPlaceBin } from '@/shared/utils/validation';
import { sanitizeBinItems } from '@/shared/utils/binItems';
import { layoutInvalidOperation, toPlacementError } from '@/core/result';
import type { Bin, BinCellMask, BinId, Layout } from '@/core/types';
import {
  binId as toBinId,
  layerId as toLayerId,
  categoryId as toCategoryId,
  designId as toDesignId,
  effectiveGridUnitMmY,
  gridUnits,
  heightUnits,
} from '@/core/types';
import { defineCommand } from '../../defineCommand';
import { moveOutdatesPrint, printedOverhang } from '@/core/cqrs/v2/domain/bin/printedMark';
import { binUpdateSchema } from '@/core/cqrs/validation/schemas';
import { sameCellMask, wellFormedCellMask } from '@/shared/utils/binShape';
import { sizedByLinkedDesign } from '@/shared/utils/binPairs';
import { placedWall } from '@/shared/utils/drawerMargin';
import { linkedCellMask } from '@/shared/utils/linkedDesignFacts';

/**
 * Cast the raw Zod-inferred update fields into branded types where the
 * `Bin` type requires them. Mirrors the brand-on-boundary pattern used in
 * addBin: payload arrives untyped, internal state is branded.
 */
function brandUpdates(updates: z.infer<typeof binUpdateSchema>['updates']): Partial<Bin> {
  const result: Partial<Bin> = {};
  if (updates.layerId !== undefined) result.layerId = toLayerId(updates.layerId);
  if (updates.x !== undefined) result.x = gridUnits(updates.x);
  if (updates.y !== undefined) result.y = gridUnits(updates.y);
  if (updates.width !== undefined) result.width = gridUnits(updates.width);
  if (updates.depth !== undefined) result.depth = gridUnits(updates.depth);
  if (updates.height !== undefined) result.height = heightUnits(updates.height);
  if (updates.clearanceHeight !== undefined)
    result.clearanceHeight = heightUnits(updates.clearanceHeight);
  if (updates.category !== undefined) result.category = toCategoryId(updates.category);
  if (updates.label !== undefined) result.label = updates.label;
  if (updates.notes !== undefined) result.notes = updates.notes;
  if (updates.customProperties !== undefined) result.customProperties = updates.customProperties;
  if (updates.items !== undefined) result.items = sanitizeBinItems(updates.items);
  if (updates.linkedDesignId !== undefined)
    result.linkedDesignId =
      updates.linkedDesignId === null ? undefined : toDesignId(updates.linkedDesignId);
  if (updates.extendToMargin !== undefined) result.extendToMargin = updates.extendToMargin;
  if (updates.marginTaper !== undefined) result.marginTaper = updates.marginTaper;
  // `null` is the wire form of "clear it"; the field itself is just optional.
  if (updates.overhang !== undefined) result.overhang = updates.overhang ?? undefined;
  if (updates.locked !== undefined) result.locked = updates.locked;
  if (updates.printed !== undefined) result.printed = updates.printed;
  if (updates.pairId !== undefined) result.pairId = updates.pairId ?? undefined;
  if (updates.pairRole !== undefined) result.pairRole = updates.pairRole ?? undefined;
  if (updates.slant !== undefined) result.slant = updates.slant ?? undefined;
  if (updates.halfTurned !== undefined) result.halfTurned = updates.halfTurned;
  if (updates.cellMask !== undefined) result.cellMask = wellFormedCellMask(updates.cellMask);
  return result;
}

/**
 * A size-locked bin refuses dimension changes. Compared against the existing
 * values rather than merely present-in-payload, so a caller that re-sends the
 * bin's current width isn't rejected for a no-op. An update that unlocks in the
 * same call resizes freely — `changes.locked` wins over the stored flag.
 */
export function violatesLock(
  existing: Pick<Bin, 'width' | 'depth' | 'height' | 'locked'>,
  changes: {
    readonly width?: number;
    readonly depth?: number;
    readonly height?: number;
    readonly locked?: boolean;
  }
): boolean {
  if (!(changes.locked ?? existing.locked)) return false;
  return (
    (changes.width !== undefined && changes.width !== existing.width) ||
    (changes.depth !== undefined && changes.depth !== existing.depth) ||
    (changes.height !== undefined && changes.height !== existing.height)
  );
}

function outdatesPrint(existing: Bin, next: Bin, layout: Layout): boolean {
  // With another pitch in Y, a turned bin has another size in mm. A bin with
  // an overhang does not turn its walls with it.
  const turnsWhole =
    effectiveGridUnitMmY(layout) === layout.gridUnitMm && printedOverhang(next, layout) === null;
  const footprint = (bin: Bin): string => {
    const sides = [bin.width, bin.depth];
    return (turnsWhole ? sides.sort((a, b) => a - b) : sides).join('x');
  };
  const walls = (bin: Bin): string => JSON.stringify([bin.slant, bin.cellMask]);
  return (
    next.height !== existing.height ||
    footprint(next) !== footprint(existing) ||
    next.linkedDesignId !== existing.linkedDesignId ||
    walls(next) !== walls(existing) ||
    moveOutdatesPrint(existing, next, layout, layout, placedWall(existing, layout))
  );
}

function placement(bin: Bin): Parameters<typeof canPlaceBin>[0] {
  return {
    x: bin.x,
    y: bin.y,
    width: bin.width,
    depth: bin.depth,
    height: bin.height,
    clearanceHeight: bin.clearanceHeight,
    linkedDesignId: bin.linkedDesignId,
    slant: bin.slant,
    halfTurned: bin.halfTurned,
    cellMask: bin.cellMask,
    extendToMargin: bin.extendToMargin,
    marginTaper: bin.marginTaper,
    overhang: bin.overhang,
  };
}

/**
 * A link, or a resize of a linked bin, gives the bin its design's shape, unless
 * the same update sets one. The shape stays as it was where the registry does
 * not know the design, or where the design's shape does not fit, so a link is
 * never refused for it.
 */
function linkedShape(
  existing: Bin,
  changes: Partial<Bin>,
  setsShape: boolean,
  layout: Layout
): BinCellMask | null | undefined {
  const shape = designShape(existing, changes, setsShape);
  if (shape === undefined) return undefined;
  const next: Bin = { ...existing, ...changes, cellMask: shape ?? undefined };
  if (next.layerId === STAGING_ID) return shape;
  return canPlaceBin(placement(next), next.layerId, layout, existing.id).valid ? shape : undefined;
}

/** The shape that a link or a resize asks for, before its placement is checked. */
export function designShape(
  existing: Bin,
  changes: Partial<Bin>,
  setsShape: boolean
): BinCellMask | null | undefined {
  if (setsShape) return undefined;
  const changed: Bin = { ...existing, ...changes };
  const resizes = 'width' in changes || 'depth' in changes;
  if (!sizedByLinkedDesign(changed)) return undefined;
  if (changes.linkedDesignId === undefined && !resizes) return undefined;
  const known = linkedCellMask(changed.linkedDesignId);
  if (known === undefined) return undefined;
  const shape = wellFormedCellMask(known) ?? null;
  return sameCellMask(shape, existing.cellMask) ? undefined : shape;
}

function capturePrevious(bin: Bin, changes: Partial<Bin>): Partial<Bin> {
  const previous: Partial<Bin> = {};
  for (const key of Object.keys(changes) as Array<keyof Bin>) {
    (previous as Record<string, unknown>)[key as string] = bin[key];
  }
  return previous;
}

export const updateBin = defineCommand({
  type: 'bin.update',
  aggregate: 'layout',
  aggregateId: () => 'layout',
  payload: binUpdateSchema,
  emitted: 'bin.updated',
  schemaVersion: 1,
  middleware: { undoCapture: true, validate: true, analytics: true },
  handle: (
    payload,
    ctx
  ): Result<
    {
      value: undefined;
      event: { payload: { id: BinId; changes: Partial<Bin>; previous: Partial<Bin> } };
    },
    ValidationError | LayoutError
  > => {
    const id = toBinId(payload.id);
    const existing = ctx.aggregate.bins.find((b) => b.id === id);
    if (!existing) {
      return err(layoutInvalidOperation('updateBin', `Bin ${id} not found`));
    }

    const changes = brandUpdates(payload.updates);

    if (violatesLock(existing, changes)) {
      return err(layoutInvalidOperation('updateBin', `Bin ${id} is size-locked`));
    }

    const spatial =
      changes.x !== undefined ||
      changes.y !== undefined ||
      changes.width !== undefined ||
      changes.depth !== undefined ||
      changes.layerId !== undefined;

    // An explicit overhang is only correct for the position it was computed
    // for, so moving or resizing the bin drops it — otherwise a dragged bin
    // keeps extending into space it no longer borders, and footprint
    // validation would still read as legal. Skipped when the same update sets
    // an overhang itself (`'overhang' in changes`), which is how a caller
    // repositions and re-extends atomically.
    if (spatial && !('overhang' in changes) && existing.overhang !== undefined) {
      changes.overhang = undefined;
    }

    const shape = linkedShape(existing, changes, 'cellMask' in payload.updates, ctx.aggregate);
    if (shape !== undefined) changes.cellMask = shape ?? undefined;

    const merged: Bin = { ...existing, ...changes };

    if (
      existing.printed === true &&
      !('printed' in changes) &&
      outdatesPrint(existing, merged, ctx.aggregate)
    ) {
      changes.printed = undefined;
    }

    // A new height or clearance moves every bin resting on this one, and a
    // change to the slant, or to the overhang or taper that keeps a bin
    // upright, can bring an end support back, so each is validated like a
    // move. Linking is not: the rise it brings is derived from the design, and
    // unlinking a deleted design must never be refused.
    const restacks = changes.height !== undefined || 'clearanceHeight' in changes;
    const reslants =
      'slant' in changes ||
      'overhang' in changes ||
      'extendToMargin' in changes ||
      'marginTaper' in changes ||
      'halfTurned' in changes ||
      'cellMask' in changes;

    if ((spatial || restacks || reslants) && merged.layerId !== STAGING_ID) {
      const validationResult = canPlaceBin(placement(merged), merged.layerId, ctx.aggregate, id);
      if (!validationResult.valid) {
        const rect = { x: merged.x, y: merged.y, width: merged.width, depth: merged.depth };
        return err(toPlacementError(validationResult.reason, rect));
      }
    }

    const previous = capturePrevious(existing, changes);

    return ok({
      value: undefined,
      event: { payload: { id, changes, previous } },
    });
  },
  apply: (event, draft) => {
    const bin = draft.bins.find((b) => b.id === event.payload.id);
    if (bin) Object.assign(bin, event.payload.changes);
  },
});

/** A resize on a copy of a layout, such as one of the undo history, with the checks and effects of an edit. */
export function resizedCopy(
  layout: Layout,
  id: BinId,
  size: Partial<Pick<Bin, 'width' | 'depth' | 'height'>>
): Result<Layout, ValidationError | LayoutError> {
  const handled = updateBin.handle({ id, updates: size }, { aggregate: layout });
  if (isErr(handled)) return handled;
  const event = { type: updateBin.emitted, payload: handled.value.event.payload };
  return ok(produce(layout, (draft) => updateBin.apply(event, draft)));
}
