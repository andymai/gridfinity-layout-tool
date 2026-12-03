/**
 * The keep-apart rule: which cutouts a bin holds apart, by how much, and the
 * outline each is measured from. Measured at the surface, where the cut opens,
 * so a leaning cutout is measured by the longer hole it leaves there.
 */

import type { BinParams, Cutout, CutoutSpacing } from '@/features/bin-designer/types';
import { DEFAULT_CUTOUT_SPACING } from '@/features/bin-designer/types';
import { groupChain } from '@/features/bin-designer/utils/cutoutHierarchy';
import type { MeshAssetEntry } from '@/shared/generation/meshAsset';
import { cutoutDepthFrame, type CutoutDepthFrame } from '@/shared/utils/cutoutDepth';
import { cutoutOutlineRing } from '@/shared/utils/cutoutOutline';
import { isCutoutOffBoard, type CutoutBoard } from './offBoardCutouts';
import { placedCopies, type PlacedCopy } from './placedCopies';
import { interiorCornerRadius, type PocketIssue } from './pocketChecks';
import { boxGap, boxOf, nested, reachInto, ringsGap, type Box, type Pt } from './ringDistance';
import { cutoutSurfaceOpening } from './surfaceOpenings';

/** A flush edge passes: the gap is read to a hundredth, as the fields show it. */
const SLACK_MM = 0.005;

export function cutoutSpacing(params: Pick<BinParams, 'cutoutConfig'>): CutoutSpacing {
  return params.cutoutConfig.spacing ?? DEFAULT_CUTOUT_SPACING;
}

export function keepsApart(
  c: Pick<Cutout, 'keepApart' | 'shape'>,
  spacing: CutoutSpacing
): boolean {
  return c.shape !== 'text' && (c.keepApart ?? spacing.keepApart);
}

/**
 * Whether the rule holds two cutouts apart: one of them keeps apart and
 * neither may overlap. Cutouts that share a group overlap on purpose, as a
 * finger cut sits in a container with its pocket.
 */
export function limitsPair(a: Cutout, b: Cutout, spacing: CutoutSpacing): boolean {
  if (a.keepApart === false || b.keepApart === false) return false;
  if (!keepsApart(a, spacing) && !keepsApart(b, spacing)) return false;
  const groups = new Set(groupChain(a));
  return !groupChain(b).some((id) => groups.has(id));
}

/**
 * The outline the gap is measured from: the hole the cutout opens in the
 * surface, its entry edge included for `feature`. A shape that opens nothing
 * there, or a mesh whose file has not arrived, falls back to its drawn outline.
 */
export function spacingOutline(
  c: Cutout,
  spacing: CutoutSpacing,
  frame: CutoutDepthFrame,
  meshAssets?: Readonly<Record<string, MeshAssetEntry>>
): Pt[][] {
  const measured = spacing.measureFrom === 'hole' ? { ...c, chamferWidth: 0 } : c;
  const region = cutoutSurfaceOpening(measured, frame, meshAssets);
  if (region && region.length > 0) {
    return region.flatMap((polygon) => polygon.map((ring) => ring.map(([x, y]) => ({ x, y }))));
  }
  const ring = cutoutOutlineRing(c);
  return ring ? [ring.map(([x, y]) => ({ x, y }))] : [];
}

/**
 * The gap between two outlines, negative by as far as one reaches into the
 * other once they overlap. `reach` bounds the search: a gap past it reads as
 * Infinity.
 */
export function signedGap(
  a: readonly (readonly Pt[])[],
  aBox: Box,
  b: readonly (readonly Pt[])[],
  bBox: Box,
  reach: number
): number {
  const apart = ringsGap(a, aBox, b, bBox, Math.max(0, reach));
  if (apart > 0 && !nested(a, b)) return apart;
  return -Math.max(reachInto(a, b), reachInto(b, a));
}

/**
 * How far an outline stays inside the interior wall, negative past it: the
 * interior is a rectangle with rounded corners. Along a straight stretch the
 * distance is linear and about a corner it is convex, so the least is at a
 * vertex or where an edge crosses into a corner's quarter.
 */
export function wallGap(
  rings: readonly (readonly Pt[])[],
  width: number,
  depth: number,
  radius: number
): number {
  const inside = (p: Pt): number => {
    const qx = Math.abs(p.x - width / 2) - (width / 2 - radius);
    const qy = Math.abs(p.y - depth / 2) - (depth / 2 - radius);
    return radius - Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - Math.min(Math.max(qx, qy), 0);
  };
  const lines = [
    ['x', radius],
    ['x', width - radius],
    ['y', radius],
    ['y', depth - radius],
  ] as const;
  let least = Infinity;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      least = Math.min(least, inside(a));
      for (const [axis, at] of lines) {
        const da = a[axis] - at;
        const db = b[axis] - at;
        if (da < 0 === db < 0 || da === db) continue;
        const t = da / (da - db);
        least = Math.min(least, inside({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }));
      }
    }
  }
  return least;
}

interface Measured extends PlacedCopy {
  readonly rings: Pt[][];
  readonly box: Box;
}

/**
 * Every kept-apart pair and wall closer than the gap, one issue each, holding
 * the closest copy's reading. Repeat copies of one cutout are spaced by its
 * pitch, so they never limit each other. A shaped board's walls are left
 * unchecked, as the pocket checks leave them.
 */
export function checkSpacing(
  cutouts: readonly Cutout[],
  params: BinParams,
  board: CutoutBoard
): PocketIssue[] {
  const spacing = cutoutSpacing(params);
  if (!cutouts.some((c) => keepsApart(c, spacing))) return [];
  const frame = cutoutDepthFrame(params);
  const measured: Measured[] = placedCopies(cutouts).flatMap((copy) => {
    const rings = spacingOutline(copy.cutout, spacing, frame, board.meshAssets);
    return rings.length > 0 ? [{ ...copy, rings, box: boxOf(rings) }] : [];
  });
  const issues = new Map<string, PocketIssue>();
  const note = (issue: PocketIssue): void => {
    const key = `${issue.kind}|${issue.ids.join('|')}`;
    const held = issues.get(key);
    const copies = new Set([...(held?.instanceIds ?? []), ...issue.instanceIds]);
    const worst = held && held.mm <= issue.mm ? held : issue;
    issues.set(key, { ...worst, instanceIds: [...copies] });
  };
  const limit = spacing.gapMm - SLACK_MM;

  for (let i = 0; i < measured.length; i++) {
    for (let j = i + 1; j < measured.length; j++) {
      const a = measured[i];
      const b = measured[j];
      if (a.owner === b.owner || a.unit === b.unit) continue;
      const boxes = boxGap(a.box, b.box);
      if (spacing.gapMm > 0 ? boxes >= spacing.gapMm : boxes > 0) continue;
      if (!limitsPair(a.cutout, b.cutout, spacing)) continue;
      const gap = signedGap(a.rings, a.box, b.rings, b.box, spacing.gapMm);
      if (gap >= limit) continue;
      const ids = [a.owner, b.owner].sort();
      note({ kind: 'apart', ids, instanceIds: [a.cutout.id, b.cutout.id], mm: gap });
    }
  }

  if (!board.mask) {
    const radius = interiorCornerRadius(params, board);
    for (const p of measured) {
      if (!keepsApart(p.cutout, spacing) || isCutoutOffBoard(p.cutout, board)) continue;
      const gap = wallGap(p.rings, board.width, board.depth, radius);
      if (gap >= limit) continue;
      note({ kind: 'apartWall', ids: [p.owner], instanceIds: [p.cutout.id], mm: gap });
    }
  }
  return [...issues.values()].sort((a, b) => a.mm - b.mm);
}
