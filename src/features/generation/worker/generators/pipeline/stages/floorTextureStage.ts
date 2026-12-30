/**
 * Floor texture stage: lays the relief on the tessellated body of a preview. It
 * runs before the merge of the deferred socket, so the body is still one closed
 * surface.
 *
 * An export build leaves the texture out. Its solid is what counts, and each
 * exporter joins the texture to the mesh or the solid that it writes.
 */

import type { PipelineContext, PipelineStage } from '../types';
import { hasFloorTexture, textureBinPreview } from '../../floorTexture';
import { checkCancelled } from '../../utils/abort';

export const floorTextureStage: PipelineStage = {
  name: 'floorTexture',
  progressValue: 0.985,

  shouldRun(ctx: PipelineContext): boolean {
    return !ctx.forExport && ctx.mesh !== null && hasFloorTexture(ctx.params);
  },

  execute(ctx: PipelineContext): PipelineContext {
    const { mesh, params, dimensions: dim } = ctx;
    if (!mesh) return ctx;
    checkCancelled(ctx.signal);
    return { ...ctx, mesh: textureBinPreview(mesh, { params, dim }) };
  },
};
