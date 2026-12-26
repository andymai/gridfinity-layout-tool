/**
 * Pure helpers for cutout interaction: cloning with group-id remapping,
 * the offset of a copy, and default cutout construction.
 */

import type { Cutout, CutoutShape } from '@/features/bin-designer/types';
import { stackBottomToTop } from '@/features/bin-designer/store/slices/cutoutSliceHelpers';
import {
  remapGroupChain,
  unitTag,
  unitTagGroupId,
} from '@/features/bin-designer/utils/cutoutHierarchy';
import {
  DEFAULT_POLYGON_SIDES,
  DEFAULT_TRAPEZOID_TAPER,
  DEFAULT_CUTOUT_CLEARANCE,
  CLEARANCE_SHAPES,
  defaultEntryChamfer,
} from '@/features/bin-designer/types';
import { polygonBoxFromAcrossFlats } from '@/shared/utils/cutoutPolygon';
import { DEFAULT_TEXT_ELEMENT_SIZE, textElementFootprint } from '@/shared/utils/cutoutLabel';
import { expandCutoutArray, expandCutoutGroup } from '@/shared/utils/cutoutArray';
import { cutoutHoleRings, cutoutOutlineRing } from '@/shared/utils/cutoutOutline';
import { DEFAULT_KNIFE_PRESET } from './knifeSlotPresets';
import { knifeSlotCutout, knifeSlotSize } from '@/features/bin-designer/utils/knifeSlotCutout';
import { translatePathPoints } from './pathGeometry';
import { applyPathTransform, mapPathRings } from '@/features/bin-designer/utils/pathTransforms';
import { constrainGroupDrag } from './geometry';
import { pointToRings, type Pt } from './ringDistance';
// Re-exported: the implementation moved to `shared/` so the variant resolver can
// reach it, and every existing caller keeps importing it from here.
export { resizeAroundCenter } from '@/shared/utils/cutoutResize';
import {
  DEFAULT_RECT_SIZE,
  DEFAULT_CIRCLE_SIZE,
  DEFAULT_POLYGON_ACROSS_FLATS,
  DEFAULT_SLOT_WIDTH,
  DEFAULT_SLOT_DEPTH,
  DEFAULT_TRAPEZOID_WIDTH,
  DEFAULT_TRAPEZOID_DEPTH,
  PASTE_OFFSET,
} from './cutoutInteractionTypes';
import { generateUUID } from '@/shared/utils/uuid';

export interface ClonedCutout extends Cutout {
  readonly originalId: string;
}

/**
 * Clone cutouts and remap their whole group ancestry so the clones form their
 * own independent tree (preserves "selected together" semantics for paste).
 * `offsetFn` lets callers reposition each clone relative to its source.
 */
export function cloneCutoutsWithGroups(
  originals: readonly Cutout[],
  offsetFn?: (original: Cutout) => { x: number; y: number }
): readonly ClonedCutout[] {
  const groupMap = new Map<string, string>();
  return originals.map((original) => {
    const pos = offsetFn ? offsetFn(original) : { x: original.x, y: original.y };
    // Through translateCutout, so a path's absolute points land with its box.
    const placed = translateCutout(original, pos.x - original.x, pos.y - original.y);
    return {
      ...remapGroupChain(placed, groupMap, generateUUID),
      id: generateUUID(),
      x: pos.x,
      y: pos.y,
      originalId: original.id,
    };
  });
}

/** Move a cutout by (dx, dy), carrying a path's absolute vertices along. */
export function translateCutout(cutout: Cutout, dx: number, dy: number): Cutout {
  const moved = { ...cutout, x: cutout.x + dx, y: cutout.y + dy };
  if (cutout.shape !== 'path' || !cutout.path || (dx === 0 && dy === 0)) return moved;
  return { ...moved, ...mapPathRings(cutout, (ring) => translatePathPoints(ring, dx, dy)) };
}

/**
 * Apply a transform preview patch the way the store commits it: a path's
 * absolute vertices, islands included, move and scale with its box. Validators
 * then test the geometry the commit produces, not the one the cutout leaves.
 */
export function applyCutoutPreview(cutout: Cutout, patch: Partial<Cutout>): Cutout {
  return { ...cutout, ...patch, ...applyPathTransform(cutout, patch) };
}

/** An offset between a shape and its copy (mm). */
export interface CopyStep {
  readonly dx: number;
  readonly dy: number;
}

/** Two equal shapes closer than this (mm) on both axes look like one. */
const HIDDEN_WITHIN = 0.5;

const centerOf = (c: Cutout): Pt => ({ x: c.x + c.width / 2, y: c.y + c.depth / 2 });

/** The outline and its islands, around the cutout's own center. */
function centeredRings(c: Cutout): Pt[][] {
  const outer = cutoutOutlineRing(c);
  if (!outer) return [];
  const center = centerOf(c);
  return [outer, ...cutoutHoleRings(c)].map((ring) =>
    ring.map(([x, y]) => ({ x: x - center.x, y: y - center.y }))
  );
}

/**
 * Whether two cutouts look the same once their centers meet. The drawn outline
 * decides, because a turned circle looks the same and a rounded rectangle has
 * the size of a sharp one. A text or a mesh has no outline here.
 */
function looksSame(a: Cutout, b: Cutout): boolean {
  if (a === b) return true;
  const ringsA = centeredRings(a);
  const ringsB = centeredRings(b);
  if (ringsA.length === 0 || ringsB.length === 0) {
    return (
      a.shape === b.shape &&
      a.width === b.width &&
      a.depth === b.depth &&
      a.rotation === b.rotation &&
      a.label === b.label &&
      a.meshId === b.meshId
    );
  }
  const follows = (from: readonly Pt[][], to: readonly Pt[][]): boolean =>
    from.every((ring) => ring.every((p) => pointToRings(p, to) < HIDDEN_WITHIN));
  return follows(ringsA, ringsB) && follows(ringsB, ringsA);
}

/**
 * The one offset that every copy of a selection moves by. A clamp per shape
 * would stop only the shape at the wall, and the copy of a group would be
 * smaller than the group.
 *
 * At a wall, `step` can shrink until a copy hides on an equal shape. The copies
 * then go to the nearest free step on the diagonal, down and left first. Null
 * when no step is free.
 */
export function copyOffset(
  originals: readonly Cutout[],
  step: CopyStep,
  cutouts: readonly Cutout[],
  binWidth: number,
  binDepth: number
): CopyStep | null {
  // A chain can repeat a step this small on purpose.
  const hiddenWithin = Math.min(HIDDEN_WITHIN, Math.hypot(step.dx, step.dy) / 2);
  // A traced outline has hundreds of points, and near a full board most steps
  // clamp to the same few offsets, so each pair and each offset is judged once.
  const judged = new Map<Cutout, Map<Cutout, boolean>>();
  const equal = (original: Cutout, c: Cutout): boolean => {
    const known = judged.get(original) ?? new Map<Cutout, boolean>();
    judged.set(original, known);
    const same = known.get(c) ?? looksSame(original, c);
    known.set(c, same);
    return same;
  };
  const taken = new Set<string>();
  const freeStep = (dx: number, dy: number): CopyStep | null => {
    const offset = constrainGroupDrag(originals, dx, dy, binWidth, binDepth);
    const key = `${offset.dx},${offset.dy}`;
    if (taken.has(key)) return null;
    taken.add(key);
    const hidden = originals.some((original) => {
      const from = centerOf(original);
      return cutouts.some((c) => {
        const at = centerOf(c);
        return (
          Math.abs(from.x + offset.dx - at.x) < hiddenWithin &&
          Math.abs(from.y + offset.dy - at.y) < hiddenWithin &&
          equal(original, c)
        );
      });
    });
    return hidden ? null : offset;
  };

  const asked = freeStep(step.dx, step.dy);
  if (asked) return asked;
  const reach = Math.max(binWidth, binDepth);
  for (let far = PASTE_OFFSET; far <= reach; far += PASTE_OFFSET) {
    const free = freeStep(-far, -far) ?? freeStep(far, far);
    if (free) return free;
  }
  return null;
}

/**
 * Clone cutouts, add each to the layout, and select the new set.
 *
 * Returns only the clones that were actually stored (with originalId). A lid at
 * its cap refuses the tail of the batch, and selecting ids that were never added
 * leaves the editor holding a selection of shapes that do not exist — which the
 * step-and-repeat chain then measures its next offset against.
 *
 * The clones go to `onAdd` bottom to top and without a layer, so the store
 * stacks them above everything in the order of their sources. On the layer of
 * its source, a clone that overlaps it could not be pressed.
 */
export function addClonedCutouts(
  originals: readonly Cutout[],
  onAdd: (cutout: Cutout) => boolean,
  setSelection: (sel: ReadonlySet<string>) => void,
  offsetFn?: (original: Cutout) => { x: number; y: number },
  onClipped?: (landed: number, requested: number) => void
): readonly ClonedCutout[] {
  const clones = cloneCutoutsWithGroups(stackBottomToTop(originals), offsetFn);
  const landed = clones.filter(({ originalId: _id, zIndex: _layer, ...cutout }) => onAdd(cutout));
  setSelection(new Set(landed.map((c) => c.id)));
  // A cap refusal that only clears the selection reads as the command doing
  // nothing — the same silent truncation the SVG import already reports.
  if (landed.length < originals.length) onClipped?.(landed.length, originals.length);
  return landed;
}

/** Width × depth of a click-to-placed cutout, per shape (mm). */
export function defaultPlaceSize(shape: CutoutShape): { width: number; depth: number } {
  switch (shape) {
    case 'circle':
      return { width: DEFAULT_CIRCLE_SIZE, depth: DEFAULT_CIRCLE_SIZE };
    case 'polygon':
      return polygonBoxFromAcrossFlats(DEFAULT_POLYGON_SIDES, DEFAULT_POLYGON_ACROSS_FLATS);
    case 'slot':
      return { width: DEFAULT_SLOT_WIDTH, depth: DEFAULT_SLOT_DEPTH };
    case 'trapezoid':
      return { width: DEFAULT_TRAPEZOID_WIDTH, depth: DEFAULT_TRAPEZOID_DEPTH };
    case 'knifeSlot': {
      const size = knifeSlotSize(DEFAULT_KNIFE_PRESET.knife);
      return { width: size.width, depth: size.depth };
    }
    case 'text':
      return textElementFootprint(DEFAULT_TEXT_ELEMENT_LABEL, DEFAULT_TEXT_ELEMENT_SIZE);
    default:
      return { width: DEFAULT_RECT_SIZE, depth: DEFAULT_RECT_SIZE };
  }
}

/**
 * Resize a cutout to `newWidth × newDepth` while keeping its center fixed, then
 * clamp the origin into `[0, max]`. Used when polygon side-count / across-flats
 * edits change the bounding box and we don't want the shape to jump.
 */
export function resizeKeepingCenter(
  cutout: Pick<Cutout, 'x' | 'y' | 'width' | 'depth'>,
  newWidth: number,
  newDepth: number,
  maxWidth: number,
  maxDepth: number
): { x: number; y: number; width: number; depth: number } {
  const cx = cutout.x + cutout.width / 2;
  const cy = cutout.y + cutout.depth / 2;
  const width = Math.min(newWidth, maxWidth);
  const depth = Math.min(newDepth, maxDepth);
  const x = Math.max(0, Math.min(cx - width / 2, maxWidth - width));
  const y = Math.max(0, Math.min(cy - depth / 2, maxDepth - depth));
  return { x, y, width, depth };
}

/**
 * Bake an array master into independent cutouts. The master keeps its id (array
 * stripped, still at instance-0 position); the other instances become new
 * cutouts with fresh ids. Returns the patch for the master plus the cutouts to
 * add. No-op shape when there's no array.
 */
export function flattenCutoutArray(master: Cutout): {
  masterPatch: Partial<Cutout>;
  added: Cutout[];
} {
  if (!master.array) return { masterPatch: {}, added: [] };
  const instances = expandCutoutArray(master);
  const added = instances.slice(1).map((inst) => ({ ...inst, id: generateUUID() }));
  // The master's own label comes out of the list like every other instance's.
  // It is rarely list entry 0 (a grid's master is the BOTTOM-left hole while
  // the list is written top row first), so carrying the stored `label` through
  // would hand the master a label meant for a different hole.
  return { masterPatch: { array: undefined, label: instances[0].label }, added };
}

/**
 * Look up an array master by id and bake it into independent cutouts via the
 * store callbacks. Shared by the full-screen workspace and the sidebar editor so
 * both flatten identically.
 *
 * Returns `'flattened'`, `'not-an-array'` when the id has no repeat, or
 * `'no-room'` when `capacity` cannot take every instance.
 *
 * The capacity check has to happen HERE, before the first write. `masterPatch`
 * strips the master's repeat config, so a run that fills the lid part way
 * through leaves the design with neither the array nor the instances it stood
 * for: at the cap it would lose the repeat and gain nothing. Declining whole is
 * the only outcome the user can undo by not having done it.
 */
export function applyFlattenArray(
  id: string,
  cutouts: readonly Cutout[],
  updateCutout: (id: string, patch: Partial<Cutout>) => void,
  addCutout: (cutout: Cutout) => boolean,
  capacity: number,
  transaction: { readonly start: () => void; readonly commit: () => void }
): 'flattened' | 'not-an-array' | 'no-room' {
  const master = cutouts.find((c) => c.id === id);
  if (!master?.array) return 'not-an-array';
  const { masterPatch, added } = flattenCutoutArray(master);
  if (added.length > capacity) return 'no-room';
  // One undo step for the whole flatten: outside a transaction each addCutout
  // pushes its own history entry, so reversing a 4x4 repeat took 17 presses
  // where the SVG import of the same shapes takes one.
  transaction.start();
  try {
    updateCutout(id, masterPatch);
    for (const cutout of added) addCutout(cutout);
  } finally {
    transaction.commit();
  }
  return 'flattened';
}

/**
 * Bake a repeated GROUP into independent groups: the members keep their ids and
 * their arrangement at copy 0, and every further copy becomes a fresh group of
 * clones with its own groupId.
 *
 * A fresh groupId per copy is the whole point. Flattening into loose shapes
 * would drop the boolean the copies exist to repeat, which is the tedium a
 * grouped repeat removes in the first place.
 */
export function flattenCutoutGroupArray(members: readonly Cutout[]): {
  memberPatches: Map<string, Partial<Cutout>>;
  added: Cutout[];
} {
  const memberPatches = new Map<string, Partial<Cutout>>();
  const copies = expandCutoutGroup(members);
  for (const member of members) memberPatches.set(member.id, { array: undefined });
  const added: Cutout[] = [];
  for (const copy of copies.slice(1)) {
    // `cloneCutoutsWithGroups` mints one new groupId for the whole set, which
    // is exactly one copy's worth of members.
    for (const clone of cloneCutoutsWithGroups(copy)) {
      const { originalId: _drop, array: _array, ...cutout } = clone;
      added.push(cutout);
    }
  }
  return { memberPatches, added };
}

/**
 * Look up a repeated group by any member id and bake it into independent
 * groups through the store callbacks, in one history entry.
 *
 * Declines whole when the host cannot take every clone, for the same reason
 * {@link applyFlattenArray} does: a run that stops part way strips the repeat
 * and leaves the copies it stood for unbuilt.
 */
export function applyFlattenGroupArray(
  id: string,
  cutouts: readonly Cutout[],
  updateCutout: (id: string, patch: Partial<Cutout>) => void,
  addCutout: (cutout: Cutout) => boolean,
  capacity: number,
  transaction: { readonly start: () => void; readonly commit: () => void },
  context: readonly string[] = []
): 'flattened' | 'not-an-array' | 'no-room' {
  const target = cutouts.find((c) => c.id === id);
  if (!target) return 'not-an-array';
  // Resolved by unit, not by `groupId`: a container's repeat spans loose
  // children whose `groupId` is null, and matching on that would collect every
  // loose cutout in the design instead.
  const tag = unitTag(target, context);
  if (tag === null || unitTagGroupId(tag) === null) return 'not-an-array';
  const members = cutouts.filter((c) => unitTag(c, context) === tag);
  if (!members.some((m) => m.array !== undefined)) return 'not-an-array';
  const { memberPatches, added } = flattenCutoutGroupArray(members);
  if (added.length > capacity) return 'no-room';
  transaction.start();
  try {
    for (const [memberId, patch] of memberPatches) updateCutout(memberId, patch);
    for (const cutout of added) addCutout(cutout);
  } finally {
    transaction.commit();
  }
  return 'flattened';
}

/**
 * Caption a new text element starts with. Deliberately literal, not i18n'd:
 * it is content that would be engraved as-is, and a short Latin word previews
 * the design's typeface predictably in every locale.
 */
export const DEFAULT_TEXT_ELEMENT_LABEL = 'Text';

/** Default cutout properties shared by click-to-place and draw-to-place. */
export function createDefaultCutout(
  id: string,
  shape: CutoutShape,
  x: number,
  y: number,
  width: number,
  depth: number
): Cutout {
  if (shape === 'knifeSlot') {
    const slot = knifeSlotCutout({
      id,
      presetId: DEFAULT_KNIFE_PRESET.id,
      handleSide: 'end',
      x,
      y,
      quarterTurns: 0,
    });
    if (slot) return { ...slot, width, depth };
  }
  const cutDepth = 5;
  return {
    id,
    shape,
    x,
    y,
    width,
    depth,
    cutDepth,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
    // Hexagon by default — the bit-organizer staple. Ignored for other shapes.
    ...(shape === 'polygon' ? { sides: DEFAULT_POLYGON_SIDES } : {}),
    ...(shape === 'trapezoid' ? { taper: DEFAULT_TRAPEZOID_TAPER } : {}),
    // Insert shapes get a small fit allowance plus a self-centering entry
    // chamfer so spec-sized parts drop in cleanly and the top rim looks finished.
    ...(CLEARANCE_SHAPES.includes(shape)
      ? {
          clearance: DEFAULT_CUTOUT_CLEARANCE,
          chamferWidth: defaultEntryChamfer(Math.min(width, depth), cutDepth),
        }
      : {}),
    // A text element is its caption: engraved on its own footprint at an
    // explicit size (a text block has no band to auto-fit into).
    ...(shape === 'text'
      ? {
          label: DEFAULT_TEXT_ELEMENT_LABEL,
          engraveLabel: true,
          textAnchor: 'center' as const,
          textStyle: { sizeMode: 'fixed' as const, fixedSize: DEFAULT_TEXT_ELEMENT_SIZE },
        }
      : {}),
  };
}
