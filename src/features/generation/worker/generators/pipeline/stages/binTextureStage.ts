/**
 * Texture stage: puts the relief on the tessellated body of a preview. It
 * runs before the merge of the deferred socket, so the body is still one closed
 * surface.
 *
 * An export build leaves the texture out. Its solid is what counts, and each
 * exporter puts the texture on the mesh or the solid that it writes.
 */

import type { PipelineContext, PipelineStage } from '../types';
import { hasBinTexture, textureBinPreview } from '../../binTexture';
import { checkCancelled } from '../../utils/abort';

export const binTextureStage: PipelineStage = {
  name: 'binTexture',
  progressValue: 0.985,

  shouldRun(ctx: PipelineContext): boolean {
    return !ctx.forExport && ctx.mesh !== null && hasBinTexture(ctx.params);
  },

  execute(ctx: PipelineContext): PipelineContext {
    const { mesh, params, dimensions: dim } = ctx;
    if (!mesh) return ctx;
    checkCancelled(ctx.signal);
    return { ...ctx, mesh: textureBinPreview(mesh, { params, dim }) };
  },
};
