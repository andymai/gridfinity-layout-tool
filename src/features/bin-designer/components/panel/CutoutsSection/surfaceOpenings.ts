import type { Cutout } from '@/features/bin-designer/types';
import { DEFAULT_GROUP_OP, resolveCutoutLeanDeg } from '@/features/bin-designer/types';
import { mergeCutoutUpdate } from '@/features/bin-designer/store/slices/cutoutSliceHelpers';
import type { MeshAssetEntry, MeshOutlinePoint } from '@/shared/generation/meshAsset';
import { expandCutoutArray, expandCutoutGroup } from '@/shared/utils/cutoutArray';
import { cutterDepth, resolveCutoutDepth, type CutoutDepthFrame } from '@/shared/utils/cutoutDepth';
import { clearedProfile, entryChamferWidth, MIN_LOFTED_CHAMFER } from '@/shared/utils/cutoutFit';
import { rotateAbout } from '@/shared/utils/cutoutOutline';
import { effectiveSplit } from '@/shared/utils/cutoutSplit';
import { surfaceOpening } from '@/shared/utils/leanedOpening';
import { combineGroupPolygons, type MultiPolygon } from './booleanGeometry';
import type { PreviewMap } from './cutoutInteractionTypes';
import { meshCutDepth, meshOpeningRings } from './meshOpeningRings';
import { dilateRings } from './roundDilation';

interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface PlacedSurfaceOpening {
  readonly key: string;
  readonly ring: readonly Point2D[];
}

type MeshAssets = Readonly<Record<string, MeshAssetEntry>>;

/** Grown silhouettes by outline set, then by growth: a drag only moves them. */
const dilated = new WeakMap<MeshOutlinePoint[][], Map<number, MultiPolygon | null>>();

/** A silhouette grown round by `by`, in the asset's own frame. */
function dilateSilhouette(outlines: MeshOutlinePoint[][], by: number): MultiPolygon | null {
  const byGrowth = dilated.get(outlines) ?? new Map<number, MultiPolygon | null>();
  dilated.set(outlines, byGrowth);
  if (!byGrowth.has(by)) byGrowth.set(by, dilateRings(outlines, by));
  return byGrowth.get(by) ?? null;
}

/**
 * The entry edge the worker gives a mesh imprint: it cuts the imprint into the
 * base as well as the fill, and bevels as deep as that cut.
 */
function meshEntry(c: Cutout, frame: CutoutDepthFrame): number {
  return Math.min(Math.max(0, c.chamferWidth ?? 0), meshCutDepth(c, frame));
}

/** The outline a mesh imprint's tool opens in the surface, with the growth it still owes. */
function toolOpening(c: Cutout, frame: CutoutDepthFrame, asset: MeshAssetEntry | undefined) {
  return meshOpeningRings(asset, meshCutDepth(c, frame), clearedProfile(c).clearance);
}

/**
 * A mesh imprint's hole in the surface: the outline its tool opens there,
 * grown round by the entry edge and any clearance the outline does not carry
 * yet. Null while the mesh file has not reached this device.
 */
function meshOpening(
  c: Cutout,
  frame: CutoutDepthFrame,
  asset: MeshAssetEntry | undefined
): MultiPolygon | null {
  const opening = toolOpening(c, frame, asset);
  if (!asset || !opening) return null;
  const grown = dilateSilhouette(opening.rings, opening.pad + meshEntry(c, frame));
  if (!grown) return null;
  const cx = c.x + c.width / 2;
  const cy = c.y + c.depth / 2;
  const hx = asset.sizeMm.x / 2;
  const hy = asset.sizeMm.y / 2;
  return grown.map((polygon) =>
    polygon.map((ring) =>
      ring.map(([x, y]) => rotateAbout(cx + x - hx, cy + y - hy, cx, cy, c.rotation))
    )
  );
}

function depthOf(c: Cutout, frame: CutoutDepthFrame): number {
  return cutterDepth(c, resolveCutoutDepth(c, frame), frame.fillDepthMm);
}

// Both halves of a split take the entry edge its shallower side has wall for,
// as the worker cuts them.
function asCut(c: Cutout, frame: CutoutDepthFrame): Cutout {
  const split = effectiveSplit(c);
  if (!split) return c;
  const shallow = Math.min(depthOf(c, frame), split.cutDepth, frame.fillDepthMm);
  return { ...c, chamferWidth: entryChamferWidth({ ...c, cutDepth: shallow }) };
}

function openingOf(c: Cutout, frame: CutoutDepthFrame, asset: MeshAssetEntry | undefined) {
  return c.shape === 'mesh' ? meshOpening(c, frame, asset) : surfaceOpening(c, depthOf(c, frame));
}

/**
 * The hole one placed cutout leaves in the surface, its lean and entry edge
 * included, or null when nothing reaches the surface or a mesh file has not
 * reached this device.
 */
export function cutoutSurfaceOpening(
  c: Cutout,
  frame: CutoutDepthFrame,
  meshAssets?: MeshAssets
): MultiPolygon | null {
  const asset = c.meshId === undefined ? undefined : meshAssets?.[c.meshId];
  return openingOf(asCut(c, frame), frame, asset);
}

/**
 * Every ring of the hole a pocket leaves in the surface wherever the drawn
 * shape does not show it: a pocket that leans, or one whose entry edge flares
 * its rim. One set per repeat copy. A group's members combine by the group's
 * own boolean first, so a group with such a member shows the group's hole, not
 * each member's. A mesh imprint is cut outside group booleans, so it always
 * shows its own.
 */
export function placeSurfaceOpenings(
  cutouts: readonly Cutout[],
  preview: PreviewMap,
  frame: CutoutDepthFrame,
  meshAssets?: MeshAssets
): PlacedSurfaceOpening[] {
  const live = cutouts
    .map((c) => {
      const patch = preview.get(c.id);
      return asCut(patch ? mergeCutoutUpdate(c, patch) : c, frame);
    })
    .filter((c) => c.hidden !== true);
  const assetOf = (c: Cutout) => (c.meshId === undefined ? undefined : meshAssets?.[c.meshId]);
  // A shallow imprint opens where its tool crosses the surface, which the
  // drawn silhouette does not show even without an entry edge.
  const widens = (c: Cutout): boolean =>
    c.shape === 'mesh'
      ? meshEntry(c, frame) > 0 || toolOpening(c, frame, assetOf(c))?.sliced === true
      : resolveCutoutLeanDeg(c) !== 0 ||
        entryChamferWidth({ ...c, cutDepth: depthOf(c, frame) }) > MIN_LOFTED_CHAMFER;

  const placed: PlacedSurfaceOpening[] = [];
  const add = (key: string, region: MultiPolygon | null): void => {
    region?.forEach((polygon, i) =>
      polygon.forEach((ring, j) =>
        placed.push({ key: `${key}:${i}:${j}`, ring: ring.map(([x, y]) => ({ x, y })) })
      )
    );
  };

  const groups = new Map<string, Cutout[]>();
  for (const c of live) {
    if (c.groupId !== null && c.shape !== 'mesh') {
      groups.set(c.groupId, [...(groups.get(c.groupId) ?? []), c]);
      continue;
    }
    if (!widens(c)) continue;
    for (const copy of c.array ? expandCutoutArray(c) : [c]) {
      add(copy.id, openingOf(copy, frame, assetOf(copy)));
    }
  }
  for (const [groupId, members] of groups) {
    if (!members.some(widens)) continue;
    expandCutoutGroup(members).forEach((copy, k) => {
      const polygons = copy.flatMap((m) => {
        const polygon = surfaceOpening(m, depthOf(m, frame));
        return polygon ? [{ cutout: m, polygon }] : [];
      });
      add(
        `${groupId}:${k}`,
        combineGroupPolygons(polygons, members[0].groupOp ?? DEFAULT_GROUP_OP)
      );
    });
  }
  return placed;
}
