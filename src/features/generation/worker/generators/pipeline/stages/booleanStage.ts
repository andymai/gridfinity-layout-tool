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

import { unwrap, fuse, cutAllBisect, translate, isErr, compound, getSolids } from 'brepjs';
import type { Shape3D, ValidSolid } from 'brepjs';
import type { PipelineContext, PipelineStage } from '../types';
import type { BooleanOpts } from '../../meshUtils';
import { createLogger } from '@/core/logger';
import { checkCancelled } from '../../utils/abort';
import {
  getBinBodyCache,
  getCarvedSocketCache,
  setBinBodyCache,
  setCarvedSocketCache,
} from '../../shapeCache';
import { compactKey } from '../../cacheKeyUtils';
import { materializeSocketPreview, type DeferredSocketPreview } from '../../socketPreviewMesh';
import { copyFaceOrigins } from '@/features/generation/worker/generators/pipeline/collectOrigins';
import type { FloorCut } from '@/features/generation/worker/generators/floorPatternBuilder';
import {
  buildFloorPlugs,
  carveCellsOnce,
  floorPlugPlanKey,
  openFloorWindows,
  planFloorPlugs,
  type FloorPlugPlan,
} from '@/features/generation/worker/generators/pipeline/floorPlugs';

const logger = createLogger('BooleanStage');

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

/**
 * Cuts each solid of `socket` with only the tools whose bounds touch it, and
 * gathers the results into a compound. A cut distributes over the cells' union,
 * so this is the whole cut, but each boolean sees one cell and its own hole
 * instead of every hole in the floor. A one-solid socket takes the whole cut.
 * The plugs of `plan` join the cells they sit on.
 */
function carveByCell(
  socket: Shape3D,
  tools: readonly Shape3D[],
  cuts: readonly FloorCut[],
  plan: FloorPlugPlan | null,
  opts: BooleanOpts
): { shape: Shape3D; complete: boolean } {
  const cells = getSolids(socket);
  const single = cells.length < 2;
  const carved: Shape3D[] = [];
  const loose: Shape3D[] = [];
  try {
    const result = carveCellsOnce(single ? [socket] : cells, tools, cuts, plan, socket, opts);
    carved.push(...result.carved);
    let complete = result.complete;
    if (result.unplaced.some((p) => p !== null)) {
      const extra = buildFloorPlugs(cuts, result.unplaced, opts);
      if (extra) loose.push(...extra);
      else complete = false;
    }
    if (single && loose.length === 0) {
      const [shape] = result.parts;
      const at = carved.indexOf(shape);
      if (at >= 0) carved.splice(at, 1);
      return { shape, complete };
    }
    return { shape: withPlugs(result.parts, loose, [...carved, socket]), complete };
  } finally {
    // The compound holds its own references to the carved solids.
    for (const s of carved) s.delete();
    for (const p of loose) p.delete();
  }
}

function withPlugs(
  parts: readonly Shape3D[],
  plugs: readonly Shape3D[],
  sources: readonly Shape3D[]
): Shape3D {
  const whole = compound([...parts, ...plugs]);
  copyFaceOrigins(whole, [...plugs, ...sources]);
  return whole;
}

const PLUG_PLANS_KEPT = 32;
const plugPlans = new Map<string, FloorPlugPlan | null>();

function rememberPlugPlan(key: string, plan: FloorPlugPlan | null): void {
  plugPlans.delete(key);
  plugPlans.set(key, plan);
  if (plugPlans.size > PLUG_PLANS_KEPT) {
    const oldest = plugPlans.keys().next();
    if (!oldest.done) plugPlans.delete(oldest.value);
  }
}

function hasSocket(ctx: PipelineContext): boolean {
  return ctx.deferredSolid !== null || ctx.deferredSocketPreview !== null;
}

/**
 * Open the body's floor where a plug can go. Returns the opened body and the
 * plan, or null when no window can take a plug.
 */
function plugFloor(
  bin: Shape3D,
  ctx: PipelineContext,
  opts: BooleanOpts
): { body: Shape3D; plan: FloorPlugPlan } | null {
  if (ctx.floorCuts.length === 0 || !hasSocket(ctx)) return null;
  const plan = planFloorPlugs(bin, ctx.floorCuts, {
    zMin: 0,
    zMax: ctx.dimensions.floorThickness,
  });
  if (!plan.some((p) => p !== null)) return null;
  const body = openFloorWindows(bin, ctx.floorCuts, plan, opts);
  return body ? { body, plan } : null;
}

/**
 * Carve the deferred base socket with the tools that must pass through it (the
 * floor pattern's drainage holes —).
 *
 * Runs while the tools are still alive; the body pass owns them and disposes
 * them at the end. A failure here degrades to an uncarved socket — the holes
 * then stop at the socket's top face instead of draining — rather than failing
 * the whole generation.
 *
 * `plan` names the windows whose holes the body left to a plug; the socket
 * carries those plugs. Returns null, having consumed nothing, when there is no
 * socket to carry them.
 */
function cutDeferredSolid(
  ctx: PipelineContext,
  plan: FloorPlugPlan | null,
  opts: BooleanOpts
): {
  solid: Shape3D | null;
  key: string | null;
  preview: DeferredSocketPreview | null;
} | null {
  const { deferredCutTargets, deferredSocketPreview, deferredCutKey } = ctx;
  if (deferredCutTargets.length === 0 || !hasSocket(ctx)) {
    if (plan) return null;
    return { solid: ctx.deferredSolid, key: ctx.deferredSolidKey, preview: deferredSocketPreview };
  }
  const deferredSolidKey = ctx.deferredSolid
    ? ctx.deferredSolidKey
    : (deferredSocketPreview?.key ?? null);
  const carveKey =
    deferredSolidKey !== null && deferredCutKey !== null
      ? compactKey(
          JSON.stringify([
            'carved-socket-v2',
            deferredSolidKey,
            deferredCutKey,
            plan ? floorPlugPlanKey(plan) : '',
          ])
        )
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
  if (!deferredSolid) return plan ? null : { solid: null, key: null, preview: null };
  let carved: { shape: Shape3D; complete: boolean };
  try {
    carved = carveByCell(deferredSolid, deferredCutTargets, ctx.floorCuts, plan, opts);
  } catch {
    // The cut produced no shape, so this is the original socket untouched — its
    // key still describes it, and dropping it would only cost a re-tessellation.
    // The body's openings still need their plugs, so those stand beside it.
    if (!plan) return { solid: deferredSolid, key: deferredSolidKey, preview: null };
    const plugs = buildFloorPlugs(ctx.floorCuts, plan, opts) ?? [];
    const both = withPlugs([deferredSolid], plugs, [deferredSolid]);
    for (const p of plugs) p.delete();
    deferredSolid.delete();
    return { solid: both, key: null, preview: null };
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

    // A cached body was opened for the plugs its plan names, so it resumes only
    // while that plan is still known and the socket can carry them.
    const cachedPlan =
      resumeKey === null ? undefined : ctx.floorCuts.length > 0 ? plugPlans.get(resumeKey) : null;
    const cached =
      resumeKey !== null && cachedPlan !== undefined ? getBinBodyCache(resumeKey) : null;
    const resumed = cached ? cutDeferredSolid(ctx, cachedPlan ?? null, boolOpts) : null;
    if (cached && !resumed) cached.delete();
    if (cached && resumed) {
      // The cached body already has features fused/cut in and carries their
      // face-origin tags (preserved by the metadata clone). Drop the shell
      // and the now-unused feature tools; the socket from the carve above
      // flows through as-is.
      originalSolid.delete();
      for (const t of allTargets) t.delete();
      return {
        ...ctx,
        solid: cached,
        deferredSolid: resumed.solid,
        deferredSolidKey: resumed.key,
        deferredSocketPreview: resumed.preview,
        fuseTargets: [],
        cutTargets: [],
        patternCutTargets: [],
        deferredCutTargets: [],
        deferredCutKey: null,
      };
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
    const plugged = plugFloor(bin, ctx, boolOpts);
    if (plugged) {
      if (bin !== originalSolid) bin.delete();
      bin = plugged.body;
    }
    const plan = plugged?.plan ?? null;
    const deferred = cutDeferredSolid(ctx, plan, boolOpts) ?? {
      solid: ctx.deferredSolid,
      key: ctx.deferredSolidKey,
      preview: ctx.deferredSocketPreview,
    };
    const pluggedTools = new Set(ctx.floorCuts.filter((_, i) => plan?.[i]).map((c) => c.tool));
    const patternTargets = ctx.patternCutTargets.filter((t) => !pluggedTools.has(t));

    if (patternTargets.length > 0) {
      checkCancelled(signal);
      const pass = applyCutPass(bin, originalSolid, patternTargets, boolOpts);
      bin = pass.shape;
      dropped.patternCuts = pass.dropped;
    }

    const complete = dropped.fuses + dropped.cuts + dropped.patternCuts === 0;
    if (!complete) logger.warn('[booleanStage] body built without some of its features', dropped);

    if (bin !== originalSolid) originalSolid.delete();
    for (const t of allTargets) t.delete();

    // Populate the resume cache and hand the pipeline a metadata-preserving
    // clone — the cache owns `bin`, exactly like shellStage/getShellCache. An
    // incomplete body is not what the key describes, so the next run tries again.
    if (resumeKey !== null && complete) {
      setBinBodyCache(resumeKey, bin);
      rememberPlugPlan(resumeKey, plan);
      bin = translate(bin, [0, 0, 0]);
    }

    return {
      ...ctx,
      solid: bin,
      deferredSolid: deferred.solid,
      deferredSolidKey: deferred.key,
      deferredSocketPreview: deferred.preview,
      fuseTargets: [],
      cutTargets: [],
      patternCutTargets: [],
      deferredCutTargets: [],
      deferredCutKey: null,
    };
  },
};
