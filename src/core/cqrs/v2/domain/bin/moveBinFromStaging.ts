/**
 * Move a bin out of staging into a layer. The bin keeps its own height; the
 * event payload still records one because events from before that rule
 * carry the target layer's height, and replay must reproduce them.
 */

import type { Result, ValidationError, LayoutError } from '@/core/result';
import { ok, err } from '@/core/result';
import { STAGING_ID } from '@/core/constants';
import { canPlaceBin } from '@/shared/utils/validation';
import { layoutInvalidOperation, toPlacementError, validationInvalidLayer } from '@/core/result';
import type { BinId, LayerId, GridUnits, HeightUnits, OverhangConfig } from '@/core/types';
import { binId as toBinId, layerId as toLayerId, gridUnits } from '@/core/types';
import { defineCommand } from '../../defineCommand';
import { moveOutdatesPrint } from '@/core/cqrs/v2/domain/bin/printedMark';
import { binMoveFromStagingSchema } from '@/core/cqrs/validation/schemas';

export const moveBinFromStaging = defineCommand({
  type: 'bin.moveFromStaging',
  aggregate: 'layout',
  aggregateId: () => 'layout',
  payload: binMoveFromStagingSchema,
  emitted: 'bin.movedFromStaging',
  schemaVersion: 1,
  middleware: { undoCapture: true, validate: true, analytics: true },
  handle: (
    payload,
    ctx
  ): Result<
    {
      value: undefined;
      event: {
        payload: {
          id: BinId;
          layerId: LayerId;
          x: GridUnits;
          y: GridUnits;
          height: HeightUnits;
          previousOverhang?: OverhangConfig;
        };
      };
    },
    ValidationError | LayoutError
  > => {
    const id = toBinId(payload.id);
    const layerId = toLayerId(payload.layerId);

    const bin = ctx.aggregate.bins.find((b) => b.id === id);
    if (!bin) {
      return err(layoutInvalidOperation('moveBinFromStaging', `Bin ${id} not found`));
    }

    if (bin.layerId !== STAGING_ID) {
      return err(
        layoutInvalidOperation(
          'moveBinFromStaging',
          `Bin ${id} is not in staging (layerId=${bin.layerId})`
        )
      );
    }

    const layer = ctx.aggregate.layers.find((l) => l.id === layerId);
    if (!layer) {
      return err(validationInvalidLayer(layerId));
    }

    const x = gridUnits(payload.x);
    const y = gridUnits(payload.y);

    const rect = { x, y, width: bin.width, depth: bin.depth };
    // A stashed bin keeps the position it left, and its explicit overhang is
    // only correct there.
    const overhang = x === bin.x && y === bin.y ? bin.overhang : undefined;
    const validationResult = canPlaceBin(
      { ...rect, height: bin.height, overhang },
      layerId,
      ctx.aggregate,
      id
    );
    if (!validationResult.valid) {
      return err(toPlacementError(validationResult.reason, rect));
    }

    return ok({
      value: undefined,
      event: {
        payload: {
          id,
          layerId,
          x,
          y,
          height: bin.height,
          ...(overhang === bin.overhang ? {} : { previousOverhang: bin.overhang }),
        },
      },
    });
  },
  apply: (event, draft) => {
    const bin = draft.bins.find((b) => b.id === event.payload.id);
    if (!bin) return;
    const before = { ...bin };
    bin.layerId = event.payload.layerId;
    bin.x = event.payload.x;
    bin.y = event.payload.y;
    // oxlint-disable-next-line @typescript-eslint/no-unnecessary-condition -- TECH-DEBT: stored events from older versions have no height
    if (event.payload.height !== undefined) {
      bin.height = event.payload.height;
    }
    if (event.payload.previousOverhang !== undefined) bin.overhang = undefined;
    if (bin.printed === true && moveOutdatesPrint(before, bin, draft)) bin.printed = undefined;
  },
});
