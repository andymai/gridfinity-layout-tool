/**
 * Predicts whether the high-fidelity BREP preview is worth running for a given
 * baseplate, or whether the live preview should stay on a draft and defer exact
 * geometry to export.
 *
 * Why this exists: the BREP magnet-hole boolean pipeline scales with cell count
 * and, on slower hardware, large magnet plates exceed the per-piece generation
 * budget — the user waits out the whole timeout only to fall back to the
 * direct-mesh anyway (production telemetry: ~150 users/30d hit baseplate preview
 * timeouts, mostly warm desktop, brep times 10-40x the success median). So for
 * plates predicted too expensive we skip the gamble and keep a draft on screen,
 * the Manifold one where the direct-mesh leaves out detail. Export always rebuilds at full BREP fidelity (separate path,
 * larger budget, deliberate user action).
 *
 * Split pieces are bed-bounded (≤ ~6 units/axis on a 256 mm bed), so the
 * dangerous cases are large single plates on big custom beds and many-piece
 * tilings whose total work is large — both captured below.
 */

import { baseplateFloorDepthBeforeScrews } from '@/shared/printSettings/baseplateHeight';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { groupPiecesByFingerprint } from './pieceFingerprint';
import type { BaseplateTiling } from '../types/tiling';

/**
 * Largest single unique piece (in whole grid cells) at or above which the live
 * BREP preview is deferred (the check is `>=`). The per-piece boolean cost
 * scales with cell count, and a single piece this large risks tripping its own
 * generation budget on slower hardware. 64 = an 8×8 plate. Below this,
 * draft-quality BREP previews land in a couple of seconds on reference hardware
 * (see baseplateGenerator bench).
 */
export const DEFER_MAX_PIECE_CELLS = 64;

/**
 * Total unique work (summed whole grid cells across deduped pieces) at or above
 * which the preview is deferred (the check is `>=`). Catches many-piece tilings
 * that are individually small but collectively long — especially when the
 * worker pool is unavailable and pieces generate sequentially. 200 ≈ six 6×6
 * pieces.
 */
export const DEFER_TOTAL_CELLS = 200;

/**
 * Last successful BREP wall-clock (ms) at or above which the preview is deferred
 * for the next magnet plate, regardless of its complexity (the check is `>=`).
 * Adapts to the user's hardware: once a real generation on this machine has run
 * this long, stop gambling the preview on the next one. 25 s is well inside the
 * per-piece budget but past the point where a live preview is a pleasant wait.
 */
export const DEFER_LAST_BREP_MS = 25_000;

/** Whole-cell footprint of a piece (fractional edges round up — they still carry edge work). */
function pieceCells(widthUnits: number, depthUnits: number): number {
  return Math.ceil(widthUnits) * Math.ceil(depthUnits);
}

/**
 * Per-plate BREP-preview cost proxy, in whole grid cells. Returns the largest
 * unique piece and the summed unique work — both keyed off the deduped piece
 * set so duplicates (cloned, not regenerated) don't inflate the estimate.
 */
export function estimatePreviewComplexity(
  tiling: BaseplateTiling,
  parentParams: ResolvedBaseplateParams
): { maxPieceCells: number; totalCells: number } {
  const groups = groupPiecesByFingerprint(tiling.pieces, parentParams);
  let maxPieceCells = 0;
  let totalCells = 0;
  for (const group of groups.values()) {
    const cells = pieceCells(group.params.width, group.params.depth);
    if (cells > maxPieceCells) maxPieceCells = cells;
    totalCells += cells;
  }
  return { maxPieceCells, totalCells };
}

/**
 * True when the live BREP preview should be skipped in favor of keeping a draft
 * on screen as the final preview (see {@link deferredPreviewSource}).
 *
 * Only magnet plates qualify — without magnets the BREP build is fast (through-
 * cut pockets, no per-cell hole booleans) and never the source of timeouts.
 */
export function shouldDeferBrepPreview(
  tiling: BaseplateTiling,
  parentParams: ResolvedBaseplateParams,
  lastBrepMs: number | null,
  hasPreviewBridge: boolean
): boolean {
  // Shaped plates need the exact clip; neither deferred draft can replace it.
  if (parentParams.outline !== undefined) return false;
  // The Manifold draft builds neither detached margin rails nor the padding-free
  // body they leave, so a plate with rails can only settle on the exact build.
  if (
    deferredPreviewSource(parentParams, tiling) === 'manifold' &&
    (!hasPreviewBridge || tiling.margins.length > 0)
  ) {
    return false;
  }
  if (!parentParams.magnetHoles) return false;

  if (lastBrepMs !== null && lastBrepMs >= DEFER_LAST_BREP_MS) return true;

  const { maxPieceCells, totalCells } = estimatePreviewComplexity(tiling, parentParams);
  return maxPieceCells >= DEFER_MAX_PIECE_CELLS || totalCells >= DEFER_TOTAL_CELLS;
}

/**
 * The draft a deferred plate keeps as its final preview.
 *
 * - `direct` — the procedural mesh, which draws all of this plate.
 * - `manifold` — the Manifold draft, which runs the real generator. The
 *   procedural mesh lacks the eco reliefs or the pop-out holes, so without the
 *   draft only the exact build will do.
 * - `manifold-if-ready` — the procedural mesh lacks only the open cells of the
 *   underside. It stays when the draft can't run, as an exact build this large
 *   may never finish.
 */
export type DeferredPreviewSource = 'direct' | 'manifold' | 'manifold-if-ready';

export function deferredPreviewSource(
  params: ResolvedBaseplateParams,
  tiling: BaseplateTiling
): DeferredPreviewSource {
  if (params.ecoPlate === true || (params.magnetHoles && params.magnetPopOutHoles === true)) {
    return 'manifold';
  }
  return hasOpenCells(params) && tiling.margins.length === 0 ? 'manifold-if-ready' : 'direct';
}

/** Whether the floor under the pockets is open between the magnets. */
function hasOpenCells(params: ResolvedBaseplateParams): boolean {
  return params.magnetHoles && params.lightweight !== false && params.solidFloor !== true;
}

/** Whether the procedural preview can show this plate without omitting geometry. */
export function canUseDirectMeshPreview(params: ResolvedBaseplateParams): boolean {
  return params.outline === undefined && !(params.magnetHoles && params.magnetPopOutHoles === true);
}

/** Whether the procedural mesh has as much material as the plate, down to its underside. */
export function directMeshWeighsRight(params: ResolvedBaseplateParams): boolean {
  // The plate has this floor only under pockets with a screw, the procedural mesh under all.
  const floorForScrewsOnly =
    (params.screwPadThicknessMm ?? 0) > 0 && baseplateFloorDepthBeforeScrews(params) === 0;
  return (
    canUseDirectMeshPreview(params) &&
    params.ecoPlate !== true &&
    !hasOpenCells(params) &&
    !floorForScrewsOnly
  );
}

/**
 * True when the deferral decision should wait for the draft kernel: the plate
 * would settle on a Manifold draft, and that kernel is still loading. Deciding
 * now would start an exact build the draft is about to make unnecessary.
 */
export function shouldAwaitPreviewBridge(
  tiling: BaseplateTiling,
  parentParams: ResolvedBaseplateParams,
  lastBrepMs: number | null,
  hasPreviewBridge: boolean
): boolean {
  return (
    !hasPreviewBridge &&
    deferredPreviewSource(parentParams, tiling) !== 'direct' &&
    shouldDeferBrepPreview(tiling, parentParams, lastBrepMs, true)
  );
}

/**
 * True when the fast Manifold DRAFT preview should be skipped in favor of going
 * straight to the exact BREP.
 *
 * A shaped (outlined) plate clips the slab against its outline with the same
 * expensive coplanar boolean the exact BREP runs, so drafting one does that
 * heavy work twice per edit for a result indistinguishable from the exact. The
 * caller keeps the last good mesh on screen until the single exact build lands
 * instead. Rectangular plates keep the draft — there it is a cheap early fill,
 * not a duplicate of the exact.
 */
export function shouldSkipManifoldDraft(params: ResolvedBaseplateParams): boolean {
  return params.outline !== undefined;
}

/**
 * Which drafts to paint on the leading edge of an edit, before the exact BREP.
 *
 * - `none` — leave the last good mesh on screen.
 * - `clear` — blank the canvas until the exact build lands.
 * - `direct` — the synchronous procedural mesh only.
 * - `manifold` — leave the last good mesh on screen until the Manifold draft lands.
 * - `direct-then-manifold` — procedural first, then refine with the Manifold draft.
 */
export type PreviewDraftPlan = 'none' | 'clear' | 'direct' | 'manifold' | 'direct-then-manifold';

/**
 * Pick the draft ladder for one edit.
 *
 * The two drafts are complements, not alternatives: the procedural mesh is
 * synchronous and lands in ~11 ms, while the Manifold draft is a WASM round-trip
 * (~350 ms typical, seconds on a cold kernel) that runs the real generator and so
 * shows magnet holes and chamfers the procedural one approximates. Running only
 * the faithful one leaves the previous, wrong-size plate on screen for that whole
 * window — the lag users actually perceive — so a bridge-backed edit paints the
 * cheap one first and lets Manifold, then BREP, refine it.
 */
export function planPreviewDrafts(options: {
  params: ResolvedBaseplateParams;
  hasPreviewBridge: boolean;
  /** Wall-clock of the last successful exact build; null until one completes. */
  lastBrepMs: number | null;
  /** Below this predicted exact time a draft is pure flicker (see draftPolicy). */
  skipBelowMs: number;
  /** Whether the previous edit's plate had an outline, which the mesh on screen then shares. */
  previousHadOutline: boolean;
  /** Nothing is on screen for this tiling, so there is no last good mesh to leave there. */
  isBlank: boolean;
}): PreviewDraftPlan {
  const { params, hasPreviewBridge, lastBrepMs, skipBelowMs, previousHadOutline, isBlank } =
    options;

  // Shaped plate: the procedural mesh draws rectangles only, so it would show
  // the wrong outline, and a Manifold draft would repeat the exact build's own
  // expensive coplanar outline clip for an indistinguishable result. On the
  // first edit with an outline, the last good mesh is the rectangle from before
  // it, and a wrong-shape plate is worse than none.
  if (shouldSkipManifoldDraft(params)) return previousHadOutline ? 'none' : 'clear';

  // The rules below trade a missing or approximate draft against the mesh it
  // would replace. With no mesh, an approximate plate beats an empty canvas.
  if (isBlank) return hasPreviewBridge ? 'direct-then-manifold' : 'direct';

  if (!canUseDirectMeshPreview(params)) {
    if (!hasPreviewBridge || (lastBrepMs !== null && lastBrepMs < skipBelowMs)) return 'none';
    return 'manifold';
  }

  // No draft kernel — the procedural mesh is the only fill available, and it is
  // cheap enough to paint even when the exact is predicted fast. An eco plate
  // shows its joints unrelieved until the exact build lands.
  if (!hasPreviewBridge) return 'direct';

  // A quick exact crossfades in on its own; a draft replaced almost immediately
  // is just an intermediate jump.
  if (lastBrepMs !== null && lastBrepMs < skipBelowMs) return 'none';

  // The procedural mesh draws no eco reliefs: painting it first would flash the
  // joints solid on every edit before the Manifold draft relieves them again.
  return params.ecoPlate === true ? 'manifold' : 'direct-then-manifold';
}
