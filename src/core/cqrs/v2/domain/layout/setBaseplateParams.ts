/**
 * Set baseplate params. handle() clamps padding (≥ 0), magnet diameter
 * ([0.5, 20] mm), magnet depth ([0.5, 10] mm), and optional baseplate
 * grid dims ([0.5, 50]). The normalized object goes into the event
 * alongside `previousParams` for undo.
 */

import { ok } from '@/core/result';
import { clamp } from '@/shared/utils/math';
import { STAGING_ID } from '@/core/constants';
import { SOLID_FLOOR_MIN_MM, SOLID_FLOOR_MAX_MM } from '@/core/baseplateDefaults';
import type { StoredBaseplateParams, GridUnits, Mm } from '@/core/types';
import { effectiveGridUnitMmY } from '@/core/types';
import { defineCommand } from '../../defineCommand';
import { layoutSetBaseplateParamsSchema } from '@/core/cqrs/validation/schemas';
import { computeDisplacedBins } from '../drawer/displacement';
import { storeGridShift } from '../drawer/gridShift';
import { resolveDrawerUpdate } from '../drawer/updateDrawer';
import { withoutMarksOutdatedByFrame } from '@/core/cqrs/v2/domain/bin/printedMark';
import type { BaseplateParamsSetEvent } from '../../../events/drawerEvents';

export const setBaseplateParams = defineCommand({
  type: 'layout.setBaseplateParams',
  aggregate: 'layout',
  aggregateId: () => 'layout',
  payload: layoutSetBaseplateParamsSchema,
  emitted: 'layout.baseplateParamsSet',
  schemaVersion: 1,
  middleware: { undoCapture: true, validate: true, analytics: true },
  handle: (payload, ctx) => {
    const previousParams = ctx.aggregate.baseplateParams
      ? { ...ctx.aggregate.baseplateParams }
      : undefined;

    const p = payload.params;
    const params: StoredBaseplateParams = {
      ...p,
      paddingLeft: Math.max(0, p.paddingLeft) as Mm,
      paddingRight: Math.max(0, p.paddingRight) as Mm,
      paddingFront: Math.max(0, p.paddingFront) as Mm,
      paddingBack: Math.max(0, p.paddingBack) as Mm,
      magnetDiameter: clamp(p.magnetDiameter, 0.5, 20) as Mm,
      magnetDepth: clamp(p.magnetDepth, 0.5, 10) as Mm,
      ...(p.solidFloorThickness !== undefined
        ? {
            solidFloorThickness: clamp(
              p.solidFloorThickness,
              SOLID_FLOOR_MIN_MM,
              SOLID_FLOOR_MAX_MM
            ) as Mm,
          }
        : {}),
      ...(p.baseplateWidth !== undefined
        ? { baseplateWidth: clamp(p.baseplateWidth, 0.5, 50) as GridUnits }
        : {}),
      ...(p.baseplateDepth !== undefined
        ? { baseplateDepth: clamp(p.baseplateDepth, 0.5, 50) as GridUnits }
        : {}),
    } as StoredBaseplateParams;

    // Padding (and sync mode) participates in the grid↔perimeter frame
    //: recompute displacement against the NEW params so bins whose
    // sockets the re-based plate loses move to staging, undoably, exactly
    // like a resize. A rectangle drawer has no frame, so this is a no-op.
    const layout = ctx.aggregate;
    // One write for both: the params on the old shift can stash a bin that the new shift keeps.
    const { gridShiftX, gridShiftY } = payload.gridShift ?? {};
    const shifted =
      payload.gridShift === undefined
        ? undefined
        : resolveDrawerUpdate(layout, { gridShiftX, gridShiftY }, params);
    const displacedBinIds =
      shifted?.displacedBinIds ??
      (layout.drawer.outline !== undefined
        ? computeDisplacedBins(
            layout.bins,
            layout.drawer,
            params,
            layout.gridUnitMm,
            effectiveGridUnitMmY(layout)
          )
        : []);

    // Typed as the declared event so apply() sees the same optional
    // `displacedBinIds` that persisted events predating the field carry.
    const eventPayload: BaseplateParamsSetEvent['payload'] = {
      params,
      previousParams,
      displacedBinIds,
      ...(shifted === undefined ? {} : { gridShift: shifted.changes }),
    };
    return ok({ value: undefined, event: { payload: eventPayload } });
  },
  apply: (event, draft) => {
    const { params, gridShift = {} } = event.payload;
    draft.bins = withoutMarksOutdatedByFrame(
      draft.bins,
      { drawer: draft.drawer, baseplateParams: draft.baseplateParams },
      { drawer: { ...draft.drawer, ...gridShift }, baseplateParams: params }
    );
    draft.baseplateParams = params;
    storeGridShift(draft.drawer, gridShift);
    const displaced = event.payload.displacedBinIds ?? [];
    if (displaced.length > 0) {
      const idSet = new Set(displaced);
      for (const bin of draft.bins) {
        if (idSet.has(bin.id)) bin.layerId = STAGING_ID;
      }
    }
  },
});
