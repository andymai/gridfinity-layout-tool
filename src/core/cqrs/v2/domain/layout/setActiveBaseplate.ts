/**
 * Point the layout at a baseplate library design. The caller resolves the
 * design's params (already materialized for this layout) and passes both the
 * pointer id and the materialized params, so apply() sets BOTH
 * `activeBaseplateId` and `baseplateParams`. `handle()` captures the previous
 * pointer + params for undo. `designId === null` = detached inline draft.
 */

import { ok } from '@/core/result';
import { baseplateDesignId, effectiveGridUnitMmY } from '@/core/types';
import type { BaseplateDesignId, StoredBaseplateParams } from '@/core/types';
import { STAGING_ID } from '@/core/constants';
import { defineCommand } from '../../defineCommand';
import { layoutSetActiveBaseplateSchema } from '@/core/cqrs/validation/schemas';
import { computeDisplacedBins } from '../drawer/displacement';
import { withoutMarksOutdatedByFrame } from '@/core/cqrs/v2/domain/bin/printedMark';
import type { ActiveBaseplateSetEvent } from '../../../events/drawerEvents';

export const setActiveBaseplate = defineCommand({
  type: 'layout.setActiveBaseplate',
  aggregate: 'layout',
  aggregateId: () => 'layout',
  payload: layoutSetActiveBaseplateSchema,
  emitted: 'layout.activeBaseplateSet',
  schemaVersion: 1,
  middleware: { undoCapture: true, validate: true, analytics: true },
  handle: (payload, ctx) => {
    const previousActiveBaseplateId: BaseplateDesignId | null =
      ctx.aggregate.activeBaseplateId ?? null;
    const previousParams = ctx.aggregate.baseplateParams
      ? { ...ctx.aggregate.baseplateParams }
      : undefined;

    const designId: BaseplateDesignId | null =
      payload.designId === null ? null : baseplateDesignId(payload.designId);
    const params = payload.params as StoredBaseplateParams;

    // The swapped design's padding participates in the grid↔perimeter frame
    // — same displacement rule as setBaseplateParams.
    const layout = ctx.aggregate;
    const displacedBinIds =
      layout.drawer.outline !== undefined
        ? computeDisplacedBins(
            layout.bins,
            layout.drawer,
            params,
            layout.gridUnitMm,
            effectiveGridUnitMmY(layout)
          )
        : [];

    // Typed as the declared event so apply() sees the same optional
    // `displacedBinIds` that persisted events predating the field carry.
    const eventPayload: ActiveBaseplateSetEvent['payload'] = {
      designId,
      params,
      previousActiveBaseplateId,
      previousParams,
      displacedBinIds,
    };
    return ok({ value: undefined, event: { payload: eventPayload } });
  },
  apply: (event, draft) => {
    draft.activeBaseplateId = event.payload.designId;
    draft.bins = withoutMarksOutdatedByFrame(
      draft.bins,
      { drawer: draft.drawer, baseplateParams: draft.baseplateParams },
      { drawer: draft.drawer, baseplateParams: event.payload.params }
    );
    draft.baseplateParams = event.payload.params;
    const displaced = event.payload.displacedBinIds ?? [];
    if (displaced.length > 0) {
      const idSet = new Set(displaced);
      for (const bin of draft.bins) {
        if (idSet.has(bin.id)) bin.layerId = STAGING_ID;
      }
    }
  },
});
