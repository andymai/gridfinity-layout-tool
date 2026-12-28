/**
 * Boolean stage — applies additive fuses and subtractive cuts.
 *
 * Cuts go through brepjs's `cutAllBisect`, which tries a single n-way batch op
 * first, then recursively bisects on failure down to pairwise ops.
 *
 * Fuses fold pairwise. The two-argument fuse carries face history, so each
 * feature keeps its face tags through the union. A kernel failure in a fuse
 * throws and fails the generation; a failed cut does not, so the pass reports
 * the tools it dropped.
 *
 * booleanPipeline() is still used by socketBuilder and baseplateGenerator
 * for simpler fuse→cut chains where bisect's recovery would be wasted.
 */

import { unwrap, fuse, cutAllBisect, translate, isErr, getKernelCapabilities } from 'brepjs';
import type { Shape3D, ValidSolid } from 'brepjs';
import type { DeferredCut, PipelineContext, PipelineStage } from '../types';
import type { BooleanOpts } from '../../meshUtils';
import { createLogger } from '@/core/logger';
import { checkCancelled, isAbortError } from '../../utils/abort';
import {
  getBinBodyCache,
  getCarvedSocketCache,
  setBinBodyCache,
  setCarvedSocketCache,
} from '../../shapeCache';
import { compactKey } from '../../cacheKeyUtils';
import { materializeSocketPreview, type DeferredSocketPreview } from '../../socketPreviewMesh';
import { carveByCell } from '@/features/generation/worker/generators/pipeline/carveByCell';
import { openFloorWindows } from '@/features/generation/worker/generators/pipeline/floorPlugs';
import { isWasmTrap } from '@/shared/generation/wasmTrap';

const logger = createLogger('BooleanStage');

type DeferredSocket = {
  solid: Shape3D | null;
  key: string | null;
  preview: DeferredSocketPreview | null;
};

function applyCutPass(
  bin: Shape3D,
  originalSolid: Shape3D,
  targets: readonly Shape3D[],
  opts: BooleanOpts
): { shape: Shape3D; dropped: number } {
  const prev = bin;
  const { shape, telemetry } = unwrap(
    cutAllBisect(bin as ValidSolid, [...targets] as ValidSolid[], opts)
  );
  if (prev !== originalSolid && prev !== shape) prev.delete();
  return { shape, dropped: telemetry.failedInputs.length };
}

const hasSocket = (ctx: PipelineContext): boolean =>
  ctx.deferredSolid !== null || ctx.deferredSocketPreview !== null;

/** The draft kernel has no faces to probe, and its cut does not slow down per hole. */
const canPlugFloor = (ctx: PipelineContext): boolean =>
  hasSocket(ctx) &&
  !ctx.dimensions.solid &&
  getKernelCapabilities().tessellationModel !== 'build-time';

/** What `build` returns, or null after an error that the plain floor cut can make good. */
function orPlainCut<T>(build: () => T): T | null {
  try {
    return build();
  } catch (e) {
    if (isWasmTrap(e) || isAbortError(e)) throw e;
    logger.warn('[booleanStage] floor pattern takes the plain cut', { error: e });
    return null;
  }
}

/**
 * Carve the deferred base socket with the tools that must pass through it (the
 * floor pattern's drainage holes —).
 *
 * Runs while the tools are still alive; the body pass owns them and disposes
 * them at the end. A failure here degrades to an uncarved socket — the holes
 * then stop at the socket's top face instead of draining — rather than failing
 * the whole generation. With a plug in `cuts` it throws instead, and leaves
 * `ctx.deferredSolid` alive, because the body then has an opening to fill.
 */
function cutDeferredSolid(
  ctx: PipelineContext,
  cuts: readonly DeferredCut[],
  opts: BooleanOpts
): DeferredSocket {
  const { deferredSocketPreview, deferredCutKey } = ctx;
  const plugged = cuts.map((c) => c.plug !== undefined);
  if (cuts.length === 0 || !hasSocket(ctx)) {
    if (plugged.includes(true)) throw new Error('no socket to carry the floor');
    return { solid: ctx.deferredSolid, key: ctx.deferredSolidKey, preview: deferredSocketPreview };
  }
  const deferredSolidKey = ctx.deferredSolid
    ? ctx.deferredSolidKey
    : (deferredSocketPreview?.key ?? null);
  const carveKey =
    deferredSolidKey !== null && deferredCutKey !== null
      ? compactKey(JSON.stringify(['carved-socket-v2', deferredSolidKey, deferredCutKey, plugged]))
      : null;
  if (carveKey !== null) {
    const cached = getCarvedSocketCache(carveKey);
    if (cached) {
      ctx.deferredSolid?.delete();
      return { solid: cached, key: carveKey, preview: null };
    }
  }
  const deferredSolid =
    ctx.deferredSolid ??
    (deferredSocketPreview ? materializeSocketPreview(deferredSocketPreview) : null);
  if (!deferredSolid) return { solid: null, key: null, preview: null };
  let carved: { shape: Shape3D; complete: boolean };
  try {
    carved = carveByCell(deferredSolid, cuts, opts);
  } catch (e) {
    if (isWasmTrap(e) || isAbortError(e)) throw e;
    if (plugged.includes(true)) {
      if (deferredSolid !== ctx.deferredSolid) deferredSolid.delete();
      throw e;
    }
    logger.warn('[booleanStage] base socket kept without its floor holes', { error: e });
    // The cut produced no shape, so this is the original socket untouched — its
    // key still describes it, and dropping it would only cost a re-tessellation.
    return { solid: deferredSolid, key: deferredSolidKey, preview: null };
  }
  const { shape, complete } = carved;
  if (shape !== deferredSolid) deferredSolid.delete();
  // A tool the bisect had to drop leaves a carve the key does not describe.
  if (carveKey === null || !complete) return { solid: shape, key: null, preview: null };
  setCarvedSocketCache(carveKey, shape);
  return { solid: translate(shape, [0, 0, 0]), key: carveKey, preview: null };
}

export const booleanStage: PipelineStage = {
  name: 'boolean',
  progressValue: 0.6,

  shouldRun(ctx: PipelineContext): boolean {
    return (
      ctx.fuseTargets.length > 0 || ctx.cutTargets.length > 0 || ctx.patternCutTargets.length > 0
    );
  },

  execute(ctx: PipelineContext): PipelineContext {
    const { signal, featuresKey } = ctx;
    const originalSolid = ctx.solid;
    if (!originalSolid) return ctx;
    let bin: Shape3D = originalSolid;

    checkCancelled(signal);

    // `signal` threads cancellation through the fuse and cut passes. No
    // `simplify`: merging same-domain faces folds flat label text into the
    // tab top it sits flush with, dropping its colour, and opens the exported
    // mesh of some kumiko patterns.
    const boolOpts = { signal } as BooleanOpts;

    const allTargets = [...ctx.fuseTargets, ...ctx.cutTargets, ...ctx.patternCutTargets];

    // Resume cache: a metadata-only edit (label text, notes, category) leaves
    // the shell and every feature's geometry key unchanged, so the post-boolean
    // body is identical — skip the whole boolean stage. The key composes the
    // shell identity, what the shell stage cut into it since (`shellCutsKey`)
    // and the feature geometry (`featuresKey`). It leaves out `forExport`: no
    // input to this stage depends on it, so preview and export share one body.
    // Disabled when `featuresKey` is null (solid mode / wall
    // patterns, whose tools aren't captured by the key — see featuresStage).
    // JSON.stringify keeps the composition injective end-to-end: `shellKey` and
    // `featuresKey` can both contain any delimiter.
    // `compactKey` then hashes long keys, the same as every other cache here.
    const resumeKey =
      featuresKey !== null
        ? compactKey(
            JSON.stringify(['binbody-v2', ctx.dimensions.shellKey, ctx.shellCutsKey, featuresKey])
          )
        : null;

    const finish = (
      solid: Shape3D,
      cuts: readonly DeferredCut[],
      deferred: DeferredSocket
    ): PipelineContext => {
      for (const t of allTargets) t.delete();
      return {
        ...ctx,
        solid,
        deferredSolid: deferred.solid,
        deferredSolidKey: deferred.key,
        deferredSocketPreview: deferred.preview,
        floorPlugs: cuts.flatMap((c) => c.plug ?? []),
        fuseTargets: [],
        cutTargets: [],
        patternCutTargets: [],
        deferredCutTargets: [],
        deferredCutKey: null,
      };
    };

    const cached = resumeKey !== null ? getBinBodyCache(resumeKey) : null;
    if (cached) {
      const cuts = ctx.deferredCutTargets.map((cut, i) => ({ ...cut, plug: cached.plugs[i] }));
      const deferred = orPlainCut(() => cutDeferredSolid(ctx, cuts, boolOpts));
      if (deferred) {
        // The cached body already has features fused/cut in and carries their
        // face-origin tags (preserved by the metadata clone). Drop the shell
        // and the now-unused feature tools.
        originalSolid.delete();
        return finish(cached.body, cuts, deferred);
      }
      cached.body.delete();
    }

    const dropped = { fuses: 0, cuts: 0, patternCuts: 0 };

    for (const target of ctx.fuseTargets) {
      checkCancelled(signal);
      const fused = fuse(bin as ValidSolid, target as ValidSolid, boolOpts);
      if (isErr(fused)) {
        dropped.fuses++;
        continue;
      }
      if (fused.value === bin) continue;
      if (bin !== originalSolid) bin.delete();
      bin = fused.value;
    }

    if (ctx.cutTargets.length > 0) {
      checkCancelled(signal);
      const pass = applyCutPass(bin, originalSolid, ctx.cutTargets, boolOpts);
      bin = pass.shape;
      dropped.cuts = pass.dropped;
    }

    checkCancelled(signal);
    const { floorThickness } = ctx.dimensions;
    const opened = canPlugFloor(ctx)
      ? orPlainCut(() => openFloorWindows(bin, ctx.deferredCutTargets, floorThickness, boolOpts))
      : null;
    const carried = opened && orPlainCut(() => cutDeferredSolid(ctx, opened.cuts, boolOpts));
    const cuts = opened && carried ? opened.cuts : ctx.deferredCutTargets;
    const deferred = carried ?? cutDeferredSolid(ctx, cuts, boolOpts);
    if (opened && carried) {
      if (bin !== originalSolid) bin.delete();
      bin = opened.body;
    } else {
      opened?.body.delete();
    }

    const plugged = new Set(cuts.flatMap((c) => (c.plug ? [c.tool] : [])));
    const patternTargets = ctx.patternCutTargets.filter((tool) => !plugged.has(tool));
    if (patternTargets.length > 0) {
      checkCancelled(signal);
      const pass = applyCutPass(bin, originalSolid, patternTargets, boolOpts);
      bin = pass.shape;
      dropped.patternCuts = pass.dropped;
    }

    const complete = dropped.fuses + dropped.cuts + dropped.patternCuts === 0;
    if (!complete) logger.warn('[booleanStage] body built without some of its features', dropped);

    if (bin !== originalSolid) originalSolid.delete();

    // Populate the resume cache and hand the pipeline a metadata-preserving
    // clone — the cache owns `bin`, exactly like shellStage/getShellCache. An
    // incomplete body is not what the key describes, so the next run tries again.
    if (resumeKey !== null && complete) {
      setBinBodyCache(resumeKey, { body: bin, plugs: cuts.map((c) => c.plug) });
      bin = translate(bin, [0, 0, 0]);
    }

    return finish(bin, cuts, deferred);
  },
};
