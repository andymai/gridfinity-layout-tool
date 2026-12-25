/**
 * Shared helpers for the bin designer store slices.
 *
 * These utilities are used across multiple slices to avoid code duplication:
 * - pushHistoryEntry: push current params (with pending mesh) to history
 * - dissolveSingletonGroups: auto-dissolve groups with only one member
 * - restoreHistoryEntry: restore params + optional cached mesh from a history entry
 */

import { castDraft, current, isDraft, type Draft } from 'immer';
import { parentGroups, unitTag } from '@/features/bin-designer/utils/cutoutHierarchy';
import type {
  BinParams,
  BodyTypeMemory,
  CachedMesh,
  Cutout,
  CutoutArrayConfig,
  DesignerState,
  HistoryEntry,
} from '../types';
import { groupArrayConfig } from '@/shared/utils/cutoutArray';
import { BIN_MAGNET_HOLE_LIMITS, DEFAULT_BIN_PARAMS, DESIGNER_CONSTRAINTS } from '../constants';
import { explicitMagnetHole } from '@/shared/utils/magnetFit';
import { LID_MAGNET_HOLE_LIMITS } from '../types/lid';
import type { LidMagnetConfig } from '../types/lid';
import { holeWithRememberedClearance } from '@/shared/utils/magnetClearanceMemory';
import { loadDefaultParams } from '../storage/defaultParamsStorage';
import { evictIfNeeded } from './meshCacheManager';
import { isFractional } from '@/core/constants';
import { heldCutoutFillMm, reanchorCutoutFill } from '@/shared/utils/cutoutFill';
import { hasHalfBinDetail, isPartialMask } from '@/shared/utils/cellMask';
import { trackToolActivated } from '@/shared/analytics/posthog/conversionEvents';
import { findAssemblyPart } from '@/features/bin-designer/utils/assemblyTree';
import { normalizeSlant } from '@/shared/utils/slantPlan';
import { withSyncedLidHeight } from '@/shared/utils/lidHeightUnits';
import { withResolvedCutoutDepths } from '@/shared/utils/cutoutDepth';
import { withSyncedWallDraft } from '@/shared/utils/wallDraft';

function withRetentionClearance(magnet: LidMagnetConfig): LidMagnetConfig {
  const next = holeWithRememberedClearance(
    magnet.diameter,
    magnet.clearance,
    LID_MAGNET_HOLE_LIMITS
  );
  return next === null ? magnet : { ...magnet, ...explicitMagnetHole(next) };
}

function withRememberedClearance(params: BinParams): BinParams {
  const { base, lid } = params;
  const { trayBottom } = base;
  const mounting = holeWithRememberedClearance(
    base.magnetDiameter,
    base.magnetClearance,
    BIN_MAGNET_HOLE_LIMITS
  );
  return {
    ...params,
    lid: { ...lid, retentionMagnet: withRetentionClearance(lid.retentionMagnet) },
    base: {
      ...base,
      ...(mounting !== null && {
        magnetDiameter: mounting.hole,
        magnetClearance: mounting.clearance,
      }),
      // A raised tray has a magnet size of its own, apart from the lid's.
      ...(trayBottom && {
        trayBottom: {
          ...trayBottom,
          retentionMagnet: withRetentionClearance(trayBottom.retentionMagnet),
        },
      }),
    },
  };
}

/**
 * The user's saved "default for new bins", or the factory defaults.
 *
 * Ignores the layout's half-grid mode on purpose: the app turns that on by
 * itself for any fractional drawer, so it says nothing about the feet a user
 * wants. Half sockets on every new bin come from a saved default instead.
 */
export function defaultsForNewDesign(): BinParams {
  return withRememberedClearance(loadDefaultParams() ?? DEFAULT_BIN_PARAMS);
}

/**
 * Module-level pending mesh cache: stores the mesh generated for the current
 * params, to be attached to the next history entry when params change.
 */
let pendingMeshCache: CachedMesh | null = null;

/**
 * Shared with `persistenceSlice.loadDesign`: `halfGridMode` must be on
 * whenever the params require 0.5u granularity (fractional dimensions or
 * a cellMask with mixed-detail 1u blocks). Kept here so both load paths
 * and history restore pick up the same rule.
 */
export function paramsNeedHalfGridMode(params: BinParams): boolean {
  if (isFractional(params.width) || isFractional(params.depth)) return true;
  if (isPartialMask(params.cellMask) && hasHalfBinDetail(params.cellMask)) return true;
  return false;
}

/** Get the current pending mesh cache. */
/**
 * Re-derive `lid.extraHeightMm` from `lid.heightUnits`. Runs after every store
 * write, because a lid's rise moves with settings nowhere near the lid's height
 * control: the stack grid, the plate, the hinge, the height unit.
 */
export function syncLidHeightUnits(state: Draft<DesignerState>): void {
  const synced = withSyncedLidHeight(state.params);
  if (synced !== state.params) state.params.lid = castDraft(synced.lid);
}

/**
 * A slanted bin has no stacking lip. Runs after every store write, like the lid
 * height sync, so an edit that clears a slant's blocker drops the lip too.
 */
export function syncSlantLip(state: Draft<DesignerState>): void {
  const synced = normalizeSlant(state.params);
  if (synced !== state.params) state.params.base = castDraft(synced.base);
}

/** A draft keeps its angle when the wall height moves, so its mm flare is re-derived. */
export function syncWallDraft(state: Draft<DesignerState>): void {
  const synced = withSyncedWallDraft(state.params);
  if (synced !== state.params) state.params.overhang = castDraft(synced.overhang);
}

/**
 * Re-derive the depth of every cutout held to its floor or cut through. Runs
 * after every store write, like the lid height sync: the fill these depths
 * follow moves with the height, the base, the height unit and the top offset.
 */
export function syncCutoutDepths(state: Draft<DesignerState>): void {
  const synced = withResolvedCutoutDepths(state.params);
  if (synced !== state.params) state.params.cutouts = castDraft(synced.cutouts);
}

export function getPendingMeshCache(
  state: Pick<DesignerState, 'transactionDepth' | 'transactionSteps'>
): CachedMesh | null {
  // In the middle of a drag it can be the mesh of an earlier step.
  const isOfAnEarlierStep = state.transactionDepth > 0 && state.transactionSteps > 1;
  return isOfAnEarlierStep ? null : pendingMeshCache;
}

/** Set the pending mesh cache. */
export function setPendingMeshCache(mesh: CachedMesh | null): void {
  pendingMeshCache = mesh;
}

/**
 * Hold a floor-anchored cutout fill at its height across a param change (#3697).
 *
 * Two calls, around the mutation: {@link heldCutoutFillMm} first, then this.
 * Every action that can move the wall height has to bracket itself this way,
 * which is `setParam`, `setParams` and `updateBase`. The wall height is a
 * function of the height, the height unit and the base style at once, so
 * watching a field list would miss whichever one was added next.
 */
export function applyCutoutFillAnchor(state: Draft<DesignerState>, heldMm: number | null): void {
  const topOffset = reanchorCutoutFill(state.params, heldMm);
  if (topOffset === undefined) return;
  state.params.cutoutConfig = { ...state.params.cutoutConfig, topOffset };
}

/** Fill height to carry across a param change; null when nothing is anchored. */
export function captureCutoutFill(state: Draft<DesignerState>): number | null {
  return heldCutoutFillMm(state.params);
}

/**
 * Write the Workshop selection with its invariant intact: the anchor is a
 * member of the id list (callers pass a preferred anchor; a non-member or
 * null falls back to the last id). Every selection write in the store goes
 * through here so the two fields can never disagree.
 */
export function setAssemblySelection(
  state: Draft<DesignerState>,
  ids: readonly string[],
  anchor: string | null = null
): void {
  const unique = [...new Set(ids)];
  state.ui.selectedAssemblyPartIds = unique;
  state.ui.selectedAssemblyPartId =
    anchor !== null && unique.includes(anchor) ? anchor : (unique[unique.length - 1] ?? null);
}

/** Drop selected ids that no longer resolve in the tree (undo, load, remove). */
export function pruneAssemblySelection(state: Draft<DesignerState>): void {
  const ids = state.ui.selectedAssemblyPartIds;
  if (ids.length === 0) return;
  const structure = state.structure;
  const surviving =
    structure?.kind === 'assembly' ? ids.filter((id) => findAssemblyPart(structure.parts, id)) : [];
  if (surviving.length !== ids.length) {
    setAssemblySelection(state, surviving, state.ui.selectedAssemblyPartId);
  }
}

export function snapshotBodyTypeMemory(state: Draft<DesignerState>): BodyTypeMemory | null {
  const memory = state.ui.bodyTypeMemory;
  return memory && isDraft(memory) ? current(memory) : memory;
}

/** Regenerate the mesh, and keep the one on screen out of the cache of the new params. */
export function requestBuild(state: Draft<DesignerState>): void {
  state.generation.epoch += 1;
  pendingMeshCache = null;
}

/**
 * Push current params (with pending mesh) to history past array.
 * Inside a transaction it adds no entry (the start pushed one), and only the
 * first geometry change requests a build.
 * Evicts old caches if memory budget exceeded.
 *
 * Pass `{ affectsGeometry: false }` for cosmetic mutations (lock, hide,
 * z-reorder, etc.) — the entry is still captured for undo, but the
 * generation epoch isn't bumped, so the worker doesn't re-run on every
 * lock/hide click.
 */
export function pushHistoryEntry(
  state: Draft<DesignerState>,
  options: { affectsGeometry?: boolean } = {}
): void {
  const affectsGeometry = options.affectsGeometry ?? true;
  if (state.transactionDepth > 0) {
    if (!affectsGeometry) return;
    state.transactionSteps += 1;
    if (state.transactionSteps === 1) requestBuild(state);
    return;
  }

  const entry: HistoryEntry = {
    params: current(state.params),
    mesh: pendingMeshCache,
    bodyTypeMemory: snapshotBodyTypeMemory(state),
    ...(state.itemKind !== 'bin'
      ? {
          itemKind: state.itemKind,
          structure: state.structure ? current(state.structure) : null,
          envelope: state.envelope ? current(state.envelope) : null,
        }
      : {}),
  };

  // Snapshot past as plain objects to avoid leaking draft proxies into
  // the new array — Immer proxies from the old draft array would be revoked
  // during finalization, causing "Cannot perform 'get' on a proxy that has
  // been revoked" errors in evictIfNeeded.
  const pastSnapshot = current(state.history).past;
  const newPast: HistoryEntry[] = [
    ...pastSnapshot.slice(-(DESIGNER_CONSTRAINTS.MAX_HISTORY - 1)),
    entry,
  ];

  // Evict old meshes if over memory budget (all entries are plain objects)
  const evicted = evictIfNeeded(newPast, []);
  state.history.past = evicted.past as HistoryEntry[];
  state.history.future = evicted.future as HistoryEntry[];
  if (affectsGeometry) requestBuild(state);
  trackToolActivated('designer', 'param_edit');
}

export { dissolveSingletonGroups } from '@/features/bin-designer/utils/cutoutHierarchy';

/**
 * Restore a history entry's params and optional cached mesh into state.
 *
 * When the entry has a cached mesh, the mesh is restored directly and no
 * regeneration is triggered (epoch unchanged). When there is no cache,
 * the epoch is incremented to trigger regeneration.
 */
/**
 * Set or remove a cutout's repeat. An absent config DELETES the key rather than
 * storing `undefined`, so a design that never carried a repeat serializes
 * exactly as it did before the field existed and its fingerprint holds.
 */
export function withCutoutArray(cutout: Cutout, config: CutoutArrayConfig | undefined): Cutout {
  if (config === undefined) {
    const { array: _drop, ...rest } = cutout;
    return rest;
  }
  return { ...cutout, array: config };
}

/**
 * The repeat a newly formed group adopts, or undefined for none.
 *
 * Taken from the group's own members first and then from whatever is being
 * added, the same precedence the cavity color uses, so extending a repeating
 * group with a loose shape does not swap the group's pattern for the newcomer's.
 * This is also what makes "repeat first, then group" land in the same state as
 * "group first, then repeat".
 */
export function adoptedGroupArray(
  cutouts: readonly Cutout[],
  idsToGroup: ReadonlySet<string>,
  existingGroupId: string | null
): CutoutArrayConfig | undefined {
  const source =
    (existingGroupId === null
      ? undefined
      : cutouts.find((c) => c.groupId === existingGroupId && c.array !== undefined)) ??
    cutouts.find((c) => idsToGroup.has(c.id) && c.array !== undefined);
  return source?.array ? groupArrayConfig(source.array) : undefined;
}

/**
 * Which cutouts a repeat write lands on, and the config they take.
 *
 * A group repeats as ONE unit, so the config goes to every member: they
 * describe a single cavity, and two members repeating differently would
 * describe a pattern the boolean cannot be built from. Null when the write
 * cannot apply at all, which today means a group holding a path (the worker
 * rebuilds a path from its master and cannot place its vertices per copy).
 */
export function planCutoutArrayWrite(
  cutouts: readonly Cutout[],
  cutoutId: string,
  config: CutoutArrayConfig | undefined,
  context?: readonly string[]
): { readonly ids: ReadonlySet<string>; readonly config: CutoutArrayConfig | undefined } | null {
  const target = cutouts.find((c) => c.id === cutoutId);
  if (!target) return null;
  // Default to the target's OWN level, where a loose shape is its own unit and
  // a boolean member's unit is its group. A caller arraying a whole container
  // passes that container's level instead, or the write would land on whichever
  // subgroup the first selected member happened to belong to.
  const at = context ?? parentGroups(target);
  const tag = unitTag(target, at);
  if (tag === null) return null;
  const members = cutouts.filter((c) => unitTag(c, at) === tag);
  if (members.some((m) => m.shape === 'path')) return null;
  return {
    ids: new Set(members.map((m) => m.id)),
    config: members.length === 1 || !config ? config : groupArrayConfig(config),
  };
}

export function keepGoodBuild(state: Draft<DesignerState>, params: BinParams = state.params): void {
  const { mesh, status } = state.generation;
  if (state.itemKind !== 'bin' || status !== 'complete' || !mesh?.vertices?.length) return;
  if (mesh.pendingCutouts?.length) return;
  state.generation.lastGood = {
    params: isDraft(params) ? current(params) : params,
    mesh: isDraft(mesh) ? current(mesh) : mesh,
    isDraft: state.generation.isDraft,
    session: state.designSession,
  };
}

export function restoreHistoryEntry(state: Draft<DesignerState>, entry: HistoryEntry): void {
  state.params = entry.params;
  state.ui.bodyTypeMemory = castDraft(entry.bodyTypeMemory ?? null);
  if (entry.itemKind !== undefined) {
    state.itemKind = entry.itemKind;
    state.structure = entry.structure ?? null;
    state.envelope = entry.envelope ?? null;
    pruneAssemblySelection(state);
  }
  // Keep UI toggles consistent with the restored params. Without this,
  // undoing across a custom-shape paint leaves `shapeEditorOpen` stuck on
  // after the mask is gone, and undoing across a dimension change can
  // leave `halfGridMode` out of sync with the new dimensions. Mirrors the
  // normalisation in `loadDesign`.
  state.ui.halfGridMode = paramsNeedHalfGridMode(entry.params);
  state.ui.shapeEditorOpen = isPartialMask(entry.params.cellMask);

  if (entry.mesh) {
    // Cache hit: restore mesh directly, no regeneration needed
    state.generation.mesh = {
      ...entry.mesh.result,
      vertices: entry.mesh.vertices,
      normals: entry.mesh.normals,
      indices: entry.mesh.indices,
      edgeVertices: entry.mesh.edgeVertices,
      error: null,
      timingMs: 0,
    };
    state.generation.status = 'complete';
    state.generation.isDraft = false;
    pendingMeshCache = entry.mesh;
    keepGoodBuild(state);
    // epoch unchanged -- no regeneration needed
    state.generation.builtEpoch = state.generation.epoch;
    state.generation.meshRestores += 1;
  } else {
    // No cache: increment epoch to trigger regeneration
    state.generation.epoch += 1;
    pendingMeshCache = null;
  }
}

/**
 * Reset the pending mesh cache (used in tests).
 * @internal
 */
export function _resetPendingMeshCache(): void {
  pendingMeshCache = null;
}
