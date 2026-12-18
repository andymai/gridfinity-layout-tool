/**
 * Pure helpers behind the cutout slice: owner lookup, group expansion, asset
 * and group-name garbage collection, z-order and unit-landing planning.
 */

import type { Draft } from 'immer';
import type {
  BinParams,
  DesignerState,
  Cutout,
  CutoutTarget,
  CutoutToggleProperties,
} from '../../types';
import { MAX_LID_CUTOUTS, MAX_RAISED_SHAPES, isRaisedShapeKind } from '../../types';
import { dissolveSingletonGroups } from '../../utils/cutoutHierarchy';
import { releaseClonedParts } from '../../utils/toolSetMembership';
import { FINGER_SHAPES } from '@/shared/utils/fingerAccess';
import { splitBlockedReason } from '@/shared/utils/cutoutSplit';
import { normalizeCradle } from '@/shared/utils/cutoutCradle';
import { applyPathTransform } from '../../utils/pathTransforms';
import {
  groupChain,
  referencedGroupIds,
  unitTagGroupId,
  unitTagShapeId,
} from '../../utils/cutoutHierarchy';

/**
 * Read-only view of the target's cutouts, for guards that run BEFORE any write.
 * Unlike {@link cutoutOwner} it never materializes `lid.cutouts`, so an action
 * that bails early leaves no `[]` behind on a lid that has none.
 */
export function cutoutList(state: Draft<DesignerState>): readonly Cutout[] {
  if (state.ui.cutoutTarget === 'raised') return state.params.raisedShapes ?? [];
  if (state.ui.cutoutTarget !== 'lid') return state.params.cutouts;
  return state.params.lid.cutouts ?? [];
}

/**
 * The cutout array every action in this slice reads and writes, chosen by
 * `ui.cutoutTarget`.
 *
 * Returns the OWNER of the array (`params` or `params.lid`) rather than the array
 * itself, so a caller can both read `owner.cutouts` and assign to it — an immer
 * draft property assignment either way. That is what lets one editor serve the
 * bin's interior and the lid's plate without a target argument threaded through
 * twenty action signatures, and it means an action added later is retargetable by
 * construction instead of by remembering to be.
 *
 * Pair it with {@link cutoutList} for guards that run BEFORE any write: this one
 * materializes `lid.cutouts`, and an action that bails early would otherwise
 * leave `[]` behind on a lid that has none — enough to shift the design's
 * `communityParamsFingerprint` for a no-op.
 */
export function cutoutOwner(state: Draft<DesignerState>): { cutouts: Cutout[] } {
  if (state.ui.cutoutTarget === 'raised') return raisedOwner(state.params);
  if (state.ui.cutoutTarget !== 'lid') return state.params;
  const lid = state.params.lid;
  // `lid.cutouts` is absent rather than empty on a design that has none, so the
  // fingerprint of every design published before the feature is unchanged (see the
  // field's note). Materializing it here — inside a producer, so it is a real draft
  // mutation — is what lets the actions below read and write it unconditionally.
  // It only ever runs when a cutout action fires against the lid, which means the
  // user opened its editor.
  lid.cutouts ??= [];
  return lid as { cutouts: Cutout[] };
}

/**
 * Merge `updates` into `c`. A depth typed without a mode means a fixed depth:
 * `floor` and `through` re-derive `cutDepth` after every write, so leaving the
 * mode in place would quietly overwrite the number the user just entered.
 */
export function mergeCutoutUpdate(c: Cutout, updates: Partial<Cutout>): Cutout {
  const transformedRings = applyPathTransform(c, updates);
  const merged = withScaledSplit(
    c,
    normalizeCradle(
      withoutStrayFinger(
        transformedRings ? { ...c, ...updates, ...transformedRings } : { ...c, ...updates }
      )
    )
  );
  const typedDepth = updates.cutDepth !== undefined && !('depthMode' in updates);
  if (!typedDepth && merged.depthMode !== undefined) return merged;
  if (!('depthMode' in merged) && !('floorMm' in merged)) return merged;
  const { depthMode: _mode, floorMm: _floor, ...fixed } = merged;
  return fixed;
}

/**
 * Carry a split line through a resize, so it divides the pocket where it did.
 * A shape that cannot be split drops it; a group, a lean or a through cut only
 * pause it, so undoing them brings it back.
 */
function withScaledSplit(before: Cutout, c: Cutout): Cutout {
  const { split } = c;
  if (!split) return c;
  if (splitBlockedReason(c) === 'shape') {
    const { split: _split, ...rest } = c;
    return rest;
  }
  if (split !== before.split) return c;
  const sx = before.width !== 0 ? c.width / before.width : 1;
  const sy = before.depth !== 0 ? c.depth / before.depth : 1;
  if (sx === 1 && sy === 1) return c;
  return {
    ...c,
    split: {
      ...split,
      a: { x: split.a.x * sx, y: split.a.y * sy },
      b: { x: split.b.x * sx, y: split.b.y * sy },
    },
  };
}

function withoutStrayFinger(c: Cutout): Cutout {
  if (!('finger' in c) || (c.finger !== undefined && FINGER_SHAPES.includes(c.shape))) return c;
  const { finger: _finger, ...rest } = c;
  return rest;
}

// Expand a target id set to include every member of any group those ids touch,
// so a per-group property (color) is written to the whole group at once.
export function expandIdsToGroups(
  cutouts: readonly Cutout[],
  ids: readonly string[]
): ReadonlySet<string> {
  const idSet = new Set(ids);
  const groupIds = new Set<string>();
  for (const c of cutouts) {
    if (idSet.has(c.id) && c.groupId !== null) groupIds.add(c.groupId);
  }
  if (groupIds.size > 0) {
    for (const c of cutouts) {
      if (c.groupId !== null && groupIds.has(c.groupId)) idSet.add(c.id);
    }
  }
  return idSet;
}

/**
 * Drop mesh assets no cutout references anymore. Runs after every deletion
 * path so a deleted mesh cutout doesn't strand its (100KB+) asset in the
 * design; undo restores both together because history snapshots full params.
 */
export function gcMeshAssets(state: Draft<DesignerState>): void {
  const assets = state.params.meshAssets;
  if (!assets) return;
  // `state.params.cutouts`, deliberately NOT `cutoutOwner(state)`: mesh imprints
  // exist only on the bin's interior array (an imprint is subtracted after
  // tessellation, in the bin's mesh frame, so a lid can never hold one). Counting
  // references through the retargeted array would find none while the lid is the
  // target and drop every asset the BIN still uses.
  const referenced = new Set(
    state.params.cutouts.map((c) => c.meshId).filter((id): id is string => id !== undefined)
  );
  const kept = Object.entries(assets).filter(([id]) => referenced.has(id));
  if (kept.length === Object.keys(assets).length) return;
  state.params.meshAssets = kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

/**
 * Drop the names and tool set specs of groups the design no longer has. Runs
 * after every path that can empty or dissolve a group, so a deleted assembly
 * doesn't leave its metadata behind to be re-adopted by a later group that
 * happens to reuse the id.
 *
 * Reads every cutout array, unlike {@link gcMeshAssets}: one name map serves
 * them all, so counting references through `cutoutOwner` alone would drop
 * every name another array still uses.
 */
export function gcCutoutGroupMetadata(state: Draft<DesignerState>): void {
  const { cutoutGroupNames: names, cutoutToolSets: sets } = state.params;
  if (!names && !sets) return;
  const referenced = referencedGroupIds(
    state.params.cutouts,
    state.params.lid.cutouts ?? [],
    state.params.raisedShapes ?? []
  );
  if (names) {
    const kept = Object.entries(names).filter(([id]) => referenced.has(id));
    if (kept.length !== Object.keys(names).length) {
      state.params.cutoutGroupNames = kept.length > 0 ? Object.fromEntries(kept) : undefined;
    }
  }
  if (sets) {
    const kept = Object.entries(sets).filter(([id]) => referenced.has(id));
    if (kept.length !== Object.keys(sets).length) {
      state.params.cutoutToolSets = kept.length > 0 ? Object.fromEntries(kept) : undefined;
    }
  }
}

/**
 * How many more cutouts a target will accept.
 *
 * Only the LID is capped: `MAX_LID_CUTOUTS` bounds the boolean work against a
 * single plate, where nothing else does (the bin's array is bounded in practice
 * by the cavity a shape has to fit in). The client refuses past it rather than
 * letting the write through, because the server rejects an oversized payload and
 * `migrateLidCutouts` truncates one on load — so without this an honest design
 * would be silently cut down somewhere the user never sees.
 * A server cap that rejects needs a client cap that refuses.
 *
 * Exported because a batch has to size its work BEFORE it starts. `addCutout`
 * refusing one at a time is enough to hold the cap, but not enough for a
 * flatten, whose first step destroys the master's repeat config: it needs to
 * know it can finish before it begins. One definition rather than a copy in the
 * UI, since a cap and a second reading of it are exactly what drift apart.
 */
export function remainingCutoutCapacity(
  target: CutoutTarget,
  params: Pick<BinParams, 'lid' | 'raisedShapes'>
): number {
  if (target === 'raised') {
    return Math.max(0, MAX_RAISED_SHAPES - (params.raisedShapes?.length ?? 0));
  }
  if (target !== 'lid') return Infinity;
  return Math.max(0, MAX_LID_CUTOUTS - (params.lid.cutouts?.length ?? 0));
}

export function remainingCapacity(state: Draft<DesignerState>): number {
  return remainingCutoutCapacity(state.ui.cutoutTarget, state.params);
}

/** Whether the target's array can hold every one of these shapes. */
export function targetTakesShapes(
  target: CutoutTarget,
  cutouts: readonly Pick<Cutout, 'shape'>[]
): boolean {
  return target !== 'raised' || cutouts.every((c) => isRaisedShapeKind(c.shape));
}

/**
 * The raised list behind the same `{ cutouts }` face as the other targets.
 * An empty list is stored as an absent key, as the loader writes it.
 */
function raisedOwner(params: Draft<BinParams>): { cutouts: Cutout[] } {
  return {
    get cutouts(): Cutout[] {
      return params.raisedShapes ?? [];
    },
    set cutouts(next: Cutout[]) {
      params.raisedShapes = next.length > 0 ? next.map(withoutPocketRoles) : undefined;
    },
  };
}

/**
 * A cradle or a finger describes a pocket, and the raised builder drops both.
 * Kept on a raised shape, a cradle would still square its corners on each edit.
 */
function withoutPocketRoles(c: Cutout): Cutout {
  if (!('cradle' in c) && !('finger' in c)) return c;
  const { cradle: _cradle, finger: _finger, ...rest } = c;
  return rest;
}

export type Set = (fn: (state: Draft<DesignerState>) => void) => void;

/**
 * Whether a toggle-property edit changes the generated part.
 *
 * Only `hidden` does: the worker drops hidden cutouts (`cutoutBuilder.ts`), so
 * toggling it changes the geometry. `locked` is editor state the worker
 * never reads.
 */
export function togglePropertyAffectsGeometry(partial: CutoutToggleProperties): boolean {
  return partial.hidden !== undefined;
}

/**
 * Whether a z-order change reaches the geometry.
 *
 * `zIndex`'s only geometry consumer is boolean-op ordering inside a group
 * (`cutoutGroupOps.ts`), so a design with nothing grouped can reorder purely
 * visually and skip the worker.
 */
export function zOrderAffectsGeometry(state: Draft<DesignerState>): boolean {
  return cutoutOwner(state).cutouts.some((c) => c.groupId !== null);
}

/**
 * Put a new cutout on its own layer at the top of the stack.
 *
 * Two purposes: a freshly drawn shape should land on top, and giving every
 * cutout a distinct `zIndex` keeps the renderer's stacking key strict. Two
 * shapes sharing a layer AND an area would otherwise have identical scene Z and
 * `renderOrder`, leaving the tie to be broken by raycast traversal order on one
 * side and object id on the other — which can disagree.
 *
 * An explicit `zIndex` on the incoming cutout is honoured (paste/duplicate
 * carry their own ordering).
 */
export function withTopZIndex(state: Draft<DesignerState>, cutout: Cutout): Cutout {
  if (cutout.zIndex !== undefined) return cutout;
  return { ...cutout, zIndex: nextTopZIndexIn(cutoutList(state)) };
}

/**
 * One past the highest occupied layer in `list`.
 *
 * Takes the list rather than the state so a caller writing to a specific array
 * ranks against THAT array. `addMeshCutout` is the one that needs it: its write
 * target is pinned to the bin, so ranking against the retargeted list would stamp
 * an imprint with the lid's next index — `0` on a lid with no cutouts, colliding
 * with every bin cutout at the default layer, which is the exact tie this helper
 * exists to prevent.
 */
export function nextTopZIndexIn(list: readonly Cutout[]): number {
  return list.reduce((m, c) => Math.max(m, c.zIndex ?? 0), -1) + 1;
}

/** Where one moving cutout lands: its new ancestry, and whether it keeps its own group. */
interface UnitLanding {
  readonly chain: readonly string[];
  readonly keepsGroup: boolean;
}

/**
 * Resolve dragged {@link unitTag}s into a per-cutout landing.
 *
 * A dragged GROUP arrives intact, so its members keep everything from that
 * group down. A dragged SHAPE row is one shape: it lands as a direct child and
 * leaves whatever boolean group it was in — which is reachable by dragging a
 * member out while drilled into its group.
 */
export function planUnitLandings(
  cutouts: readonly Cutout[],
  tags: readonly string[],
  destChain: readonly string[]
): Map<string, UnitLanding> {
  const landings = new Map<string, UnitLanding>();
  for (const tag of tags) {
    const groupId = unitTagGroupId(tag);
    if (groupId === null) {
      const id = unitTagShapeId(tag);
      if (id !== null && cutouts.some((c) => c.id === id)) {
        landings.set(id, { chain: destChain, keepsGroup: false });
      }
      continue;
    }
    for (const member of cutouts) {
      const chain = groupChain(member);
      const at = chain.indexOf(groupId);
      if (at === -1) continue;
      landings.set(member.id, {
        chain: [...destChain, ...chain.slice(at)],
        keepsGroup: member.groupId !== null,
      });
    }
  }
  return landings;
}

/**
 * Give a copied tool set its recipe under the copy's new container id, so the
 * copy keeps "Edit set". Only a bin set copied whole qualifies: a copy of some
 * of its pockets is not that set any more. Returns the new set ids.
 */
export function copyWholeToolSets(
  state: Draft<DesignerState>,
  copied: readonly Cutout[],
  groupMap: ReadonlyMap<string, string>
): ReadonlySet<string> {
  const copiedSets = new Set<string>();
  const sets = state.params.cutoutToolSets;
  if (!sets) return copiedSets;
  const copiedIds = new Set(copied.map((c) => c.id));
  const next = { ...sets };
  for (const [from, to] of groupMap) {
    if (!Object.hasOwn(sets, from)) continue;
    const members = state.params.cutouts.filter((c) => c.parentGroups?.includes(from) === true);
    if (members.length === 0 || !members.every((c) => copiedIds.has(c.id))) continue;
    next[to] = sets[from];
    copiedSets.add(to);
  }
  if (copiedSets.size > 0) state.params.cutoutToolSets = next;
  return copiedSets;
}

/** {@link copyWholeToolSets} for clones known only as `[originalId, cloneId]` pairs. */
export function copyToolSetsForClonePairs(
  state: Draft<DesignerState>,
  pairs: readonly (readonly [string, string])[]
): void {
  if (!state.params.cutoutToolSets) return;
  // Sets are bin-only: a lid paste keeps its pockets, without Edit set.
  const byId = new Map(state.params.cutouts.map((c) => [c.id, c]));
  const groupMap = new Map<string, string>();
  const originals: Cutout[] = [];
  for (const [from, to] of pairs) {
    const original = byId.get(from);
    const clone = byId.get(to);
    if (!original || !clone) continue;
    originals.push(original);
    (original.parentGroups ?? []).forEach((id, i) => {
      const copy = clone.parentGroups?.[i];
      if (copy !== undefined) groupMap.set(id, copy);
    });
  }
  const copiedSets = copyWholeToolSets(state, originals, groupMap);
  const released = releaseClonedParts(
    state.params.cutouts,
    new Set(pairs.map(([, to]) => to)),
    copiedSets,
    state.params.cutoutToolSets
  );
  if (released) state.params.cutouts = released;
}

/** Swap cutouts in the edited array in one draft; the added ones stack on top. */
export function replaceInOwner(
  state: Draft<DesignerState>,
  removeIds: readonly string[],
  add: readonly Cutout[]
): void {
  const owner = cutoutOwner(state);
  const gone = new Set(removeIds);
  const kept = owner.cutouts.filter((c) => !gone.has(c.id));
  const top = nextTopZIndexIn(kept);
  owner.cutouts = dissolveSingletonGroups([
    ...kept,
    ...add.map((c, i) => ({ ...c, zIndex: top + i })),
  ]);
  gcMeshAssets(state);
  gcCutoutGroupMetadata(state);
}

/**
 * Current stack, bottom to top.
 *
 * Ties break on array order so an all-default design (every `zIndex` absent,
 * i.e. 0) still has a stable, predictable starting stack rather than an
 * arbitrary one.
 */
export function stackBottomToTop(cutouts: readonly Cutout[]): Cutout[] {
  const indexById = new Map(cutouts.map((c, i) => [c.id, i]));
  return [...cutouts].sort(
    (a, b) =>
      (a.zIndex ?? 0) - (b.zIndex ?? 0) || (indexById.get(a.id) ?? 0) - (indexById.get(b.id) ?? 0)
  );
}

/**
 * Move the selection one slot through an ordered stack, as a block.
 *
 * Walks from the far end so a contiguous run of selected shapes shifts
 * together instead of collapsing onto itself, and a selection already at the
 * end simply stays put.
 */
export function shiftOneSlot(
  order: Cutout[],
  isSelected: (c: Cutout) => boolean,
  up: boolean
): void {
  if (up) {
    for (let i = order.length - 2; i >= 0; i--) {
      if (isSelected(order[i]) && !isSelected(order[i + 1])) {
        [order[i], order[i + 1]] = [order[i + 1], order[i]];
      }
    }
  } else {
    for (let i = 1; i < order.length; i++) {
      if (isSelected(order[i]) && !isSelected(order[i - 1])) {
        [order[i], order[i - 1]] = [order[i - 1], order[i]];
      }
    }
  }
}
