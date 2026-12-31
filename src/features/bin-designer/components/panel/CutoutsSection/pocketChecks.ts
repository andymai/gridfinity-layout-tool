/**
 * Fast 2D checks on a solid bin's pockets as they are cut, clearance and entry
 * edge included: pockets that merge or leave a thin wall between them, pockets
 * that cut into the bin's wall or sit under its stacking lip, and floors too
 * thin to print well. Warnings only; nothing here stops an export.
 *
 * Pockets whose drawn outlines already overlap are left alone: a stepped pocket
 * or a finger cut over its pocket overlaps on purpose, and the overlap shows.
 *
 * A subtract, intersect or exclude group is read as the builder cuts it: one
 * opening against the other pockets and the wall, and a floor and islands only
 * under the members whose tools reach the print.
 *
 * Everything is measured at the surface. Two pockets leaning toward each other
 * can still meet below it, which these checks do not see.
 */

import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { resolveCutoutLeanDeg } from '@/features/bin-designer/types';
import { hasCutSize, subtractOrder } from '@/shared/utils/cutoutCutPlan';
import {
  cutoutDepthFrame,
  floorUnderCutout,
  isThroughCut,
  seatedDepthMm,
  splitSideB,
  type CutoutDepthFrame as Frame,
} from '@/shared/utils/cutoutDepth';
import { effectiveSplit } from '@/shared/utils/cutoutSplit';
import { clearedProfile, entryChamferWidth } from '@/shared/utils/cutoutFit';
import { isPartialMask } from '@/shared/utils/cellMask';
import { cutoutOutlineRing, rotateAbout, trapezoidRing } from '@/shared/utils/cutoutOutline';
import { cavityCornerRadiusMm } from '@/shared/utils/insideWallObstacles';
import { lipInnerReachMm } from '@/shared/utils/lipNotchPlan';
import { effectiveOpenSides } from '@/shared/utils/cutoutOpenSides';
import { offsetClosedPolygon } from '@/shared/utils/polygonOffset';
import { pathHoleCuts } from '@/shared/utils/pathCutoutOutline';
import { minAreaRect } from '@/shared/scanTrace/minAreaRect';
import { applyGroupOp, combineGroupPolygons, regionRings, type Ring } from './booleanGeometry';
import { placedMeshRings } from './meshOpeningRings';
import { isCutoutOffBoard, type CutoutBoard } from './offBoardCutouts';
import { placedCopies, shapedGroups, type PlacedCopy } from './placedCopies';
import { boxGap, boxOf, enclosed, pointToRings, ringsGap, type Box, type Pt } from './ringDistance';
import { pointInPolygon } from '@/shared/utils/polygon';

/** Three 0.4 mm perimeters: less than this between two cuts prints weak. */
export const MIN_MATERIAL_MM = 1.2;
/** Six 0.2 mm layers: a thinner floor flexes and can show light. */
export const MIN_FLOOR_MM = 1.2;

/** What the print checks find; the keep-apart rule adds its own kinds. */
export type PrintIssueKind = 'merge' | 'wall' | 'lip' | 'thin' | 'island' | 'floor';

export type PocketIssueKind = PrintIssueKind | 'apart' | 'apartWall';

export interface PocketIssue<K extends PocketIssueKind = PocketIssueKind> {
  readonly kind: K;
  /** The cutouts involved, as stored: a repeat by its master. */
  readonly ids: readonly string[];
  /** The placed copies involved, for highlighting on the board. */
  readonly instanceIds: readonly string[];
  /**
   * Plastic left, in mm: between the cuts for `merge` and `thin` (zero or
   * less once they merge), in the wall for `wall` (negative once the cut
   * breaks through), under the floor for `floor`, across the narrowest island's
   * top for `island`. For `lip`, how far the cut reaches under the lip. For
   * `apart` and `apartWall`, the gap the keep-apart rule measures, negative
   * where the outline reaches into its neighbour or past the wall line.
   */
  readonly mm: number;
  /**
   * The change to `ids[0]` that clears it: for `floor` the minimum floor, for
   * `island` the islands too thin to keep removed.
   */
  readonly fix?: Partial<Cutout>;
}

interface Placed extends PlacedCopy {
  /** As drawn: what decides whether two pockets overlap on purpose. */
  readonly drawn: readonly (readonly Pt[])[];
  readonly drawnBox: Box;
  /** As cut at the surface: clearance and the entry edge's flare included. */
  readonly rings: readonly (readonly Pt[])[];
  readonly box: Box;
  /**
   * Rounded growth still to add around {@link rings}: a mesh imprint's
   * dilation, which offsetting its outline would square off at the corners.
   */
  readonly pad: number;
  /**
   * The whole cut as the builder clips it to the interior: {@link rings} with
   * a drawn shape's rounded growth on. A mesh imprint is not clipped, so its
   * dilation stays in {@link pad}.
   */
  readonly clipped: readonly (readonly Pt[])[];
}

const KIND_ORDER: readonly PrintIssueKind[] = ['merge', 'wall', 'lip', 'thin', 'island', 'floor'];

function meshRingsOf(c: Cutout, board: CutoutBoard, frame?: Frame) {
  const placed = placedMeshRings(c, board.meshAssets?.[c.meshId ?? ''], frame);
  return { rings: placed.rings.map((ring) => ring.map(([x, y]) => ({ x, y }))), pad: placed.pad };
}

function ringsOf(c: Cutout, board: CutoutBoard): Pt[][] {
  if (c.shape === 'mesh') return meshRingsOf(c, board).rings;
  const ring = cutoutOutlineRing(c);
  return ring ? [ring.map(([x, y]) => ({ x, y }))] : [];
}

/**
 * The outline a cut takes at the surface, and any rounded growth still to add
 * around it. A drawn shape is cut at its cleared size (for a polygon a uniform
 * scale) and a path is offset by its clearance. The entry edge then flares
 * each the way the builder does: a rectangle, round or slot grows its corners
 * round with the flare, a polygon or path is offset and keeps them sharp. A
 * trapezoid is offset by both at once. A mesh imprint grows round by its
 * entry edge, from the outline its tool opens at the surface when the depth
 * frame is known; only a silhouette still grows by the clearance too.
 */
function cutRingsOf(
  c: Cutout,
  drawn: Pt[][],
  board: CutoutBoard,
  frame?: Frame
): { readonly rings: Pt[][]; readonly pad: number; readonly clipped: Pt[][] } {
  const { clearance, w, d } = clearedProfile(c);
  const entry = entryChamferWidth(c);
  const offsetBy = (rings: Pt[][], by: number) => {
    const grown = by > 0 ? rings.map((ring) => offsetClosedPolygon(ring, by)) : rings;
    return { rings: grown, pad: 0, clipped: grown };
  };
  if (c.shape === 'mesh') {
    const opening = frame ? meshRingsOf(c, board, frame) : { rings: drawn, pad: clearance };
    return { rings: opening.rings, pad: opening.pad + entry, clipped: opening.rings };
  }
  if (c.shape === 'path') return offsetBy(drawn, clearance + entry);
  if (c.shape === 'trapezoid') {
    // Each edge moves out by half the clearance, then by the entry edge.
    const ring = trapezoidRing(c, clearance / 2 + entry);
    const grown = ring ? [ring.map(([x, y]) => ({ x, y }))] : [];
    return { rings: grown, pad: 0, clipped: grown };
  }
  // The same shape at a size, about the same centre, its corners rounder by
  // whatever it grew: how the builder grows a rectangle, round or slot.
  const sized = (sw: number, sd: number, grow: number) =>
    ringsOf(
      {
        ...c,
        x: c.x - (sw - c.width) / 2,
        y: c.y - (sd - c.depth) / 2,
        width: sw,
        depth: sd,
        cornerRadius: c.cornerRadius + grow,
      },
      board
    );
  const cleared = clearance === 0 ? drawn : sized(w, d, 0);
  if (c.shape === 'polygon') return offsetBy(cleared, entry);
  return {
    rings: cleared,
    pad: entry,
    clipped: entry > 0 ? sized(w + 2 * entry, d + 2 * entry, entry) : cleared,
  };
}

/**
 * How far the cut of a pocket reaches past its drawn outline, at most. A
 * path or polygon keeps its corners sharp, so a narrow tip reaches farther
 * than the clearance and the entry edge.
 */
export function cutReach(c: Cutout, board: CutoutBoard): number {
  const drawn = ringsOf(c, board).filter((r) => r.length >= 3);
  if (drawn.length === 0) return 0;
  const cut = cutRingsOf(c, drawn, board);
  let reach = 0;
  cut.rings.forEach((ring, i) => {
    const twin = drawn.at(i);
    // An offset keeps one vertex per drawn vertex, in order, and a point on a cut
    // edge lies no farther from its drawn edge than the two ends do.
    const paired = twin !== undefined && twin.length === ring.length;
    ring.forEach((p, j) => {
      const moved = paired ? Math.hypot(p.x - twin[j].x, p.y - twin[j].y) : pointToRings(p, drawn);
      reach = Math.max(reach, moved);
    });
  });
  const total = reach + cut.pad;
  return Number.isFinite(total) ? total : 0;
}

function placeCopy(copy: PlacedCopy, board: CutoutBoard, frame?: Frame): Placed[] {
  const drawn = ringsOf(copy.cutout, board).filter((r) => r.length >= 3);
  if (drawn.length === 0) return [];
  const cut = cutRingsOf(copy.cutout, drawn, board, frame);
  const rings = cut.rings.filter((r) => r.length >= 3);
  if (rings.length === 0) return [];
  return [
    {
      ...copy,
      drawn,
      drawnBox: boxOf(drawn),
      rings,
      box: boxOf(rings),
      pad: cut.pad,
      clipped: cut.clipped.filter((r) => r.length >= 3),
    },
  ];
}

function placePockets(cutouts: readonly Cutout[], board: CutoutBoard, frame?: Frame): Placed[] {
  return placedCopies(cutouts).flatMap((copy) => placeCopy(copy, board, frame));
}

/** Maps a point of a ring centred on `cutout` and not yet turned to its place on the board. */
function onBoard(cutout: Cutout): (p: Pt) => [number, number] {
  const cx = cutout.x + cutout.width / 2;
  const cy = cutout.y + cutout.depth / 2;
  return ({ x, y }) => rotateAbout(x + cx, y + cy, cx, cy, cutout.rotation);
}

/** The top of each island of a path, on the board: shrunk by the clearance and the entry edge. */
function islandRims(cutout: Cutout): Ring[] {
  if (cutout.shape !== 'path' || !cutout.holes) return [];
  const { clearance } = clearedProfile(cutout);
  return pathHoleCuts(cutout, clearance, entryChamferWidth(cutout))
    .filter((cut) => cut.rim.length >= 3)
    .map((cut) => cut.rim.map(onBoard(cutout)));
}

/** A member whose islands are read, with the outer rings of its group's opening. */
interface IslandCopy extends PlacedCopy {
  readonly within?: readonly (readonly Pt[])[];
}

interface ShapedGroups {
  /** One opening for each copy of a group, and each mesh imprint in one. */
  readonly openings: Placed[];
  readonly floors: PlacedCopy[];
  readonly islands: IslandCopy[];
}

/**
 * Each copy of a subtract, intersect or exclude group. The front of a subtract
 * cuts nothing, the tools of an intersect reach only as deep as the shallowest,
 * and a mesh imprint cuts on its own, whatever its group.
 */
function placeShapedGroups(
  cutouts: readonly Cutout[],
  board: CutoutBoard,
  frame: Frame
): ShapedGroups {
  const found: ShapedGroups = { openings: [], floors: [], islands: [] };
  for (const { op, members: placed } of shapedGroups(cutouts)) {
    for (const m of placed) {
      if (m.cutout.shape === 'mesh') found.openings.push(...placeCopy(m, board, frame));
    }
    const tools = placed.filter((m) => m.cutout.shape !== 'mesh' && hasCutSize(m.cutout));
    const region = combineGroupPolygons(
      tools.flatMap(({ cutout }) => {
        const drawn = ringsOf(cutout, board).filter((r) => r.length >= 3);
        const outer =
          drawn.length > 0 ? cutRingsOf(cutout, drawn, board, frame).clipped.at(0) : undefined;
        if (outer === undefined || outer.length < 3) return [];
        const ring: Ring = outer.map((p) => [p.x, p.y]);
        return [{ cutout, polygon: [ring, ...islandRims(cutout)] }];
      }),
      op
    );
    const rings = regionRings(region).filter((r) => r.length >= 3);
    const front =
      op === 'subtract' && tools.length > 1
        ? tools[subtractOrder(tools.map((m) => m.cutout))[0]]
        : null;
    const cutting = tools.filter((m) => m !== front);
    const floorOf = (m: PlacedCopy): number => floorUnderCutout(m.cutout, frame);
    const shallowest = (of: readonly PlacedCopy[]): PlacedCopy =>
      of.reduce((a, b) => (floorOf(b) > floorOf(a) ? b : a));
    if (rings.length === 0) {
      // The tools are solids: one that reaches below the tool that covers it still cuts there.
      const cover = front ?? (op === 'exclude' && tools.length > 1 ? shallowest(tools) : null);
      if (cover) {
        found.floors.push(...cutting.filter((m) => floorOf(m) < floorOf(cover) - 1e-6));
      }
      continue;
    }
    const drawnRegion = applyGroupOp(
      tools.map((m) => m.cutout),
      op
    );
    const drawn = regionRings(drawnRegion).filter((r) => r.length >= 3);
    const shown = drawn.length > 0 ? drawn : rings;
    found.openings.push({
      ...cutting[0],
      drawn: shown,
      drawnBox: boxOf(shown),
      rings,
      box: boxOf(rings),
      pad: 0,
      clipped: rings,
    });
    found.floors.push(...(op === 'intersect' ? [shallowest(cutting)] : cutting));
    const within = regionRings((region ?? []).map((polygon) => [polygon[0]]));
    found.islands.push(...cutting.map((m) => ({ ...m, within })));
  }
  return found;
}

export function interiorCornerRadius(params: BinParams, board: CutoutBoard): number {
  return Math.max(0, Math.min(cavityCornerRadiusMm(params), board.width / 2, board.depth / 2));
}

/** Which of two readings of the same issue is worse: less plastic, or deeper under the lip. */
function worse(kind: PrintIssueKind, mm: number, than: number): boolean {
  return kind === 'lip' ? mm > than : mm < than;
}

/** One issue per kind and set of cutouts, holding the worst copy's reading. */
class IssueBook {
  private readonly byKey = new Map<
    string,
    { issue: PocketIssue<PrintIssueKind>; copies: Set<string> }
  >();

  note(
    kind: PrintIssueKind,
    ids: readonly string[],
    copies: readonly string[],
    mm: number,
    fix?: Partial<Cutout>
  ): void {
    const key = `${kind}|${ids.join('|')}`;
    const held = this.byKey.get(key);
    const issue: PocketIssue<PrintIssueKind> = {
      kind,
      ids,
      instanceIds: [],
      mm,
      ...(fix ? { fix } : {}),
    };
    if (!held) {
      this.byKey.set(key, { issue, copies: new Set(copies) });
      return;
    }
    for (const id of copies) held.copies.add(id);
    if (worse(kind, mm, held.issue.mm)) held.issue = issue;
  }

  all(): PocketIssue<PrintIssueKind>[] {
    return [...this.byKey.values()]
      .map(({ issue, copies }) => ({ ...issue, instanceIds: [...copies] }))
      .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.mm - b.mm);
  }
}

function checkPairs(pockets: readonly Placed[], book: IssueBook): void {
  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  // Pockets that overlap on purpose, by whole pocket: a union is one cavity,
  // so overlapping any member exempts the pocket from all of them.
  const overlapping = new Set<string>();
  const near: (readonly [Placed, Placed])[] = [];
  for (let i = 0; i < pockets.length; i++) {
    for (let j = i + 1; j < pockets.length; j++) {
      const a = pockets[i];
      const b = pockets[j];
      if (a.unit === b.unit || boxGap(a.box, b.box) >= MIN_MATERIAL_MM + a.pad + b.pad) continue;
      // Crossing edges meet inside each other's box, so no reach is needed.
      if (
        ringsGap(a.drawn, a.drawnBox, b.drawn, b.drawnBox, 0) === 0 ||
        enclosed(a.drawn, b.drawn)
      ) {
        overlapping.add(pairKey(a.unit, b.unit));
      } else {
        near.push([a, b]);
      }
    }
  }
  for (const [a, b] of near) {
    if (overlapping.has(pairKey(a.unit, b.unit))) continue;
    const ids = a.owner === b.owner ? [a.owner] : [a.owner, b.owner].sort();
    // A cut that swallows the other whole is a merge, however far apart
    // their outlines run.
    if (enclosed(a.rings, b.rings)) {
      book.note('merge', ids, [a.cutout.id, b.cutout.id], 0);
      continue;
    }
    const pads = a.pad + b.pad;
    const left = ringsGap(a.rings, a.box, b.rings, b.box, MIN_MATERIAL_MM + pads) - pads;
    if (left >= MIN_MATERIAL_MM) continue;
    book.note(left <= 0 ? 'merge' : 'thin', ids, [a.cutout.id, b.cutout.id], left);
  }
}

/**
 * How far a point inside the bin's outer outline is from it: a rounded
 * rectangle one wall out from the interior, its corners one wall rounder.
 */
function toOuterFace(p: Pt, w: number, d: number, wall: number, radius: number): number {
  const qx = Math.abs(p.x - w / 2) - (w / 2 + wall - radius);
  const qy = Math.abs(p.y - d / 2) - (d / 2 + wall - radius);
  return radius - Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - Math.min(Math.max(qx, qy), 0);
}

/**
 * The corners of what is left of the rings once clipped to the interior box,
 * as the builder clips every pocket tool. The distance to the outer face is
 * least at one of them, since it falls toward that face in a straight line.
 */
function clippedCorners(rings: readonly (readonly Pt[])[], w: number, d: number): Pt[] {
  const eps = 1e-9;
  const inBox = (q: Pt) => q.x >= -eps && q.x <= w + eps && q.y >= -eps && q.y <= d + eps;
  const out: Pt[] = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      if (inBox(a)) out.push(a);
      for (const [axis, at] of [
        ['x', 0],
        ['x', w],
        ['y', 0],
        ['y', d],
      ] as const) {
        const da = a[axis] - at;
        const db = b[axis] - at;
        if (da < 0 === db < 0 || da === db) continue;
        const t = da / (da - db);
        const q = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        if (inBox(q)) out.push(q);
      }
    }
  }
  for (const corner of [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: d },
    { x: 0, y: d },
  ]) {
    if (rings.some((ring) => pointInPolygon(corner, ring))) out.push(corner);
  }
  return out;
}

function nearestSide(p: Pt, w: number, d: number): 'left' | 'right' | 'front' | 'back' {
  const sides = [
    ['left', p.x],
    ['right', w - p.x],
    ['front', p.y],
    ['back', d - p.y],
  ] as const;
  return sides.reduce((best, side) => (side[1] < best[1] ? side : best))[0];
}

/**
 * Whether the cut opens through that wall to the top the full width of the
 * pocket, taking the lip with it there: by the generator's own rule, since a
 * leaning pocket keeps no exit. The generator holds an exit to the pocket's
 * span, so a width at least that wide is the whole span; a narrower keyhole
 * leaves the lip either side.
 */
function opensThrough(p: Placed, side: string, params: BinParams): boolean {
  const span =
    side === 'left' || side === 'right'
      ? p.drawnBox.maxY - p.drawnBox.minY
      : p.drawnBox.maxX - p.drawnBox.minX;
  // A group's exit is centred on the whole group, not this member, so only
  // one with no width of its own is sure to cover the member.
  const covers = (widthMm: number | undefined) =>
    widthMm === undefined || (p.cutout.groupId === null && widthMm >= span - 1e-6);
  return effectiveOpenSides(p.cutout, params).some(
    (s) => s.side === side && !s.tunnel && covers(s.widthMm)
  );
}

/**
 * A rectangular interior: the builder clips every pocket tool to its box, so a
 * straight wall keeps its full thickness and only a rounded corner, which
 * that box overhangs, can be cut thin. Material is read to the outer face.
 */
function checkBoxWalls(
  pockets: readonly Placed[],
  params: BinParams,
  board: CutoutBoard,
  book: IssueBook
): void {
  const { width: w, depth: d } = board;
  const wall = params.wallThickness;
  const inner = interiorCornerRadius(params, board);
  const radius = inner + wall;
  const lipReach = params.base.stackingLip ? lipInnerReachMm(params) : 0;
  const needed = Math.max(lipReach, MIN_MATERIAL_MM);
  // A rounded corner stands in from its bounding box by up to r(√2 − 1).
  const cornerSlack = inner * (Math.SQRT2 - 1);
  for (const p of pockets) {
    if (isCutoutOffBoard(p.cutout, board)) continue;
    const inset = Math.min(p.box.minX, p.box.minY, w - p.box.maxX, d - p.box.maxY);
    if (wall + inset - p.pad - cornerSlack >= needed) continue;
    let least = Infinity;
    let at: Pt | null = null;
    // A mesh imprint is subtracted whole: the wall stops neither its outline
    // nor the growth still to come.
    const whole = p.cutout.shape === 'mesh';
    const after = whole ? p.pad : 0;
    for (const q of whole ? p.clipped.flat() : clippedCorners(p.clipped, w, d)) {
      const m = toOuterFace(q, w, d, wall, radius) - after;
      if (m < least) {
        least = m;
        at = q;
      }
    }
    if (!at) continue;
    if (least < MIN_MATERIAL_MM) {
      book.note('wall', [p.owner], [p.cutout.id], least);
    } else if (least < lipReach && !opensThrough(p, nearestSide(at, w, d), params)) {
      book.note('lip', [p.owner], [p.cutout.id], lipReach - least);
    }
  }
}

/**
 * A custom footprint's walls follow the generator's tolerance-inset perimeter,
 * not the placement grid the editor holds, so they are left unchecked rather
 * than read wrongly; its pockets still get the pair and floor checks.
 */
function checkWalls(
  pockets: readonly Placed[],
  params: BinParams,
  board: CutoutBoard,
  book: IssueBook
): void {
  if (!isPartialMask(board.mask)) checkBoxWalls(pockets, params, board, book);
}

function floorFix(c: Cutout, floor: number, frame: Frame): Partial<Cutout> {
  if (c.depthMode === 'floor') return { floorMm: MIN_FLOOR_MM };
  const tilt = (resolveCutoutLeanDeg(c) * Math.PI) / 180;
  const shallower = (MIN_FLOOR_MM - floor) / Math.cos(tilt);
  const built = seatedDepthMm(c, c.cutDepth, frame);
  // Rounded down, to the hundredths the field shows, so the fix clears its own warning.
  return { cutDepth: Math.floor(Math.max(0.5, built - shallower) * 100 + 1e-6) / 100 };
}

/** The same fix for side B of a split, written back into the split. */
function splitFloorFix(c: Cutout, floor: number, frame: Frame): Partial<Cutout> | undefined {
  const { split } = c;
  if (!split) return undefined;
  if (split.depthMode === 'floor') return { split: { ...split, floorMm: MIN_FLOOR_MM } };
  const built = seatedDepthMm(splitSideB(c), split.cutDepth, frame);
  const cutDepth = Math.floor(Math.max(0.5, built - (MIN_FLOOR_MM - floor)) * 100 + 1e-6);
  return { split: { ...split, cutDepth: cutDepth / 100 } };
}

const thinFloor = (floor: number): boolean => floor > 0.01 && floor < MIN_FLOOR_MM - 1e-6;

function checkFloors(
  pockets: readonly PlacedCopy[],
  cutouts: readonly Cutout[],
  params: BinParams,
  book: IssueBook
): void {
  const frame = cutoutDepthFrame(params);
  const stored = new Map(cutouts.map((c) => [c.id, c]));
  for (const p of pockets) {
    if (p.cutout.shape === 'mesh' || isThroughCut(p.cutout, params)) continue;
    const owner = stored.get(p.owner);
    const floor = floorUnderCutout(p.cutout, frame);
    const floorB = effectiveSplit(p.cutout)
      ? floorUnderCutout(splitSideB(p.cutout), frame)
      : Infinity;
    const thinA = thinFloor(floor);
    const thinB = thinFloor(floorB);
    if (!thinA && !thinB) continue;
    // One issue per pocket, its fix leaving both sides of a split whole.
    const fix = owner && {
      ...(thinA ? floorFix(owner, floor, frame) : {}),
      ...(thinB ? splitFloorFix(owner, floorB, frame) : {}),
    };
    const worst = Math.min(thinA ? floor : Infinity, thinB ? floorB : Infinity);
    book.note('floor', [p.owner], [p.cutout.id], worst, fix);
  }
}

/**
 * The pockets whose drawn outlines cross or nest, which the checks leave alone
 * as an overlap on purpose: by stored id, with the copies that meet.
 */
export function drawnOverlaps(
  cutouts: readonly Cutout[],
  board: CutoutBoard
): { readonly ids: readonly string[]; readonly copies: string }[] {
  const pockets = placePockets(cutouts, board);
  const pairs = new Map<string, { readonly ids: readonly string[]; readonly copies: string }>();
  for (let i = 0; i < pockets.length; i++) {
    for (let j = i + 1; j < pockets.length; j++) {
      const a = pockets[i];
      const b = pockets[j];
      if (a.unit === b.unit || boxGap(a.drawnBox, b.drawnBox) > 0) continue;
      if (
        ringsGap(a.drawn, a.drawnBox, b.drawn, b.drawnBox, 0) === 0 ||
        enclosed(a.drawn, b.drawn)
      ) {
        const ids = a.owner === b.owner ? [a.owner] : [a.owner, b.owner].sort();
        const copies = [a.cutout.id, b.cutout.id].sort().join('|');
        pairs.set(copies, { ids, copies });
      }
    }
  }
  return [...pairs.values()];
}

/** Everything worth a warning about how a solid bin's pockets will print. */
export function checkPockets(
  cutouts: readonly Cutout[],
  params: BinParams,
  board: CutoutBoard
): PocketIssue<PrintIssueKind>[] {
  const frame = cutoutDepthFrame(params);
  const pockets = placePockets(cutouts, board, frame);
  const shaped = placeShapedGroups(cutouts, board, frame);
  const openings = [...pockets, ...shaped.openings];
  const book = new IssueBook();
  checkPairs(openings, book);
  checkWalls(openings, params, board, book);
  checkFloors([...pockets, ...shaped.floors], cutouts, params, book);
  checkIslands([...pockets, ...shaped.islands], book);
  return book.all();
}

/**
 * An island's top is its narrowest part, shrunk by the clearance and the
 * entry edge both, so that is where it is measured: across its own short
 * axis, whatever way it lies.
 */
function checkIslands(pockets: readonly IslandCopy[], book: IssueBook): void {
  for (const { cutout, owner, within } of pockets) {
    if (cutout.shape !== 'path' || !cutout.holes) continue;
    const { clearance } = clearedProfile(cutout);
    const place = onBoard(cutout);
    const printed = (p: Pt): boolean => {
      const [x, y] = place(p);
      return within === undefined || within.some((ring) => pointInPolygon({ x, y }, ring));
    };
    const thin = pathHoleCuts(cutout, clearance, entryChamferWidth(cutout))
      .filter((cut) => cut.rim.length > 0 && printed(cut.rim[0]))
      .map((cut) => ({ index: cut.index, mm: minAreaRect(cut.rim)?.height ?? 0 }))
      .filter(({ mm }) => mm < MIN_MATERIAL_MM - 1e-6);
    if (thin.length === 0) continue;
    const gone = new Set(thin.map((t) => t.index));
    const kept = cutout.holes.filter((_, i) => !gone.has(i));
    book.note('island', [owner], [cutout.id], Math.min(...thin.map((t) => t.mm)), {
      holes: kept.length > 0 ? kept : undefined,
    });
  }
}
