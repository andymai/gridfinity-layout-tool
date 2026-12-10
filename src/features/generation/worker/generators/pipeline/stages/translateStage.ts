/**
 * Translate stage — offsets bin so Z=0 = absolute bottom.
 *
 * Bins are built with Z=0 at the floor bottom, so anything that sits UNDER the
 * floor — a Gridfinity socket, or a tray bin's lid skirt — would hang
 * below the bed. This stage lifts by `dimensions.baseOffsetZ`, the depth of
 * whatever that is. Flat bins have nothing underneath and skip the stage.
 */

import { locate, translate } from 'brepjs';
import type { PipelineContext, PipelineStage } from '../types';

export const translateStage: PipelineStage = {
  name: 'merge',
  progressValue: 0.8,

  shouldRun(ctx: PipelineContext): boolean {
    return ctx.dimensions.baseOffsetZ > 0;
  },

  execute(ctx: PipelineContext): PipelineContext {
    if (!ctx.solid) return ctx;
    const offset = ctx.dimensions.baseOffsetZ;
    const newSolid = translate(ctx.solid, [0, 0, offset]);
    ctx.solid.delete();
    // Shift the deferred socket (preview path) by the same offset so it stays
    // aligned with the body. `locate`, because a copying `translate` would undo
    // the export socket's shared foot geometry (see `buildSocketExportSolid`).
    let newDeferred = ctx.deferredSolid;
    if (ctx.deferredSolid) {
      newDeferred = locate(ctx.deferredSolid, { type: 'translate', v: [0, 0, offset] });
      ctx.deferredSolid.delete();
    }
    const preview = ctx.deferredSocketPreview;
    return {
      ...ctx,
      solid: newSolid,
      deferredSolid: newDeferred,
      deferredSocketPreview: preview ? { ...preview, zOffset: preview.zOffset + offset } : null,
    };
  },
};
