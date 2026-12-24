/**
 * Add a bin: validate against the layout snapshot, generate a BinId, emit
 * the full Bin in the event so apply() is a deterministic push.
 */

import { ok, err } from '@/core/result';
import { generateBinId, STAGING_ID } from '@/core/constants';
import { canPlaceBin } from '@/shared/utils/validation';
import { sanitizeBinItems } from '@/shared/utils/binItems';
import { toPlacementError, validationInvalidLayer } from '@/core/result';
import type { Bin } from '@/core/types';
import {
  layerId as toLayerId,
  categoryId as toCategoryId,
  designId as toDesignId,
  gridUnits,
  heightUnits,
} from '@/core/types';
import { defineCommand } from '../../defineCommand';
import { binAddSchema } from '@/core/cqrs/validation/schemas';
import { wellFormedCellMask } from '@/shared/utils/binShape';
import { sizedByLinkedDesign } from '@/shared/utils/binPairs';
import { linkedCellMask } from '@/shared/utils/linkedDesignFacts';

export const addBin = defineCommand({
  type: 'bin.add',
  aggregate: 'layout',
  aggregateId: () => 'layout',
  payload: binAddSchema,
  emitted: 'bin.added',
  schemaVersion: 1,
  middleware: { undoCapture: true, validate: true, analytics: true },
  handle: (payload, ctx) => {
    // Brand at the CQRS boundary (codebase convention: brand on
    // deserialization). Payload arrives as plain strings/numbers from Zod;
    // Bin and downstream APIs require branded LayerId/CategoryId/GridUnits/
    // HeightUnits. Brand once up front so the rest of the handler is type-
    // safe end-to-end.
    const layerId = toLayerId(payload.layerId);
    const category = toCategoryId(payload.category);
    const x = gridUnits(payload.x);
    const y = gridUnits(payload.y);
    const width = gridUnits(payload.width);
    const depth = gridUnits(payload.depth);
    const height = heightUnits(payload.height);
    const clearanceHeight =
      payload.clearanceHeight !== undefined ? heightUnits(payload.clearanceHeight) : undefined;
    const linkedDesignId =
      payload.linkedDesignId !== undefined ? toDesignId(payload.linkedDesignId) : undefined;
    // A link takes the design's shape, which only frees cells of the rectangle.
    const link = { linkedDesignId, pairRole: payload.pairRole };
    const cellMask = wellFormedCellMask(
      payload.cellMask === undefined && sizedByLinkedDesign(link)
        ? linkedCellMask(link.linkedDesignId)
        : payload.cellMask
    );

    const { items: rawItems, cellMask: _rawMask, ...fields } = payload;
    const items = sanitizeBinItems(rawItems);
    const placed: Omit<Bin, 'id'> = {
      ...fields,
      ...(items ? { items } : {}),
      ...(cellMask ? { cellMask } : {}),
      layerId,
      category,
      x,
      y,
      width,
      depth,
      height,
      clearanceHeight,
      linkedDesignId,
    };

    if (layerId !== STAGING_ID) {
      const layer = ctx.aggregate.layers.find((l) => l.id === layerId);
      if (!layer) {
        return err(validationInvalidLayer(layerId));
      }

      const validationResult = canPlaceBin(placed, layerId, ctx.aggregate);
      if (!validationResult.valid) {
        return err(toPlacementError(validationResult.reason, { x, y, width, depth }));
      }
    }

    // Generate the BinId only after validation passes so rejected commands
    // don't burn an id.
    const bin: Bin = { ...placed, id: generateBinId() };

    return ok({
      value: bin.id,
      event: { payload: { bin } },
    });
  },
  apply: (event, draft) => {
    draft.bins.push(event.payload.bin);
  },
});
