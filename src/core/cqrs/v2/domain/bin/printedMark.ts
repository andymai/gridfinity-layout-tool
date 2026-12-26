import type { Bin, Layout, WallTaperSides } from '@/core/types';
import { SLANT_SIDES } from '@/core/types';
import { resolveBinOverhang } from '@/shared/utils/drawerMargin';
import { hasOverhang, resolveOverhang } from '@/shared/utils/overhang';
import type { ResolvedOverhang } from '@/shared/utils/overhang';
import { overhangInDesign } from '@/shared/utils/placementTurn';
import type { DraftWallInputs } from '@/shared/utils/wallDraft';

const SIDE_EPS_MM = 1e-6;

export function withoutPrintedMarks<T extends Pick<Bin, 'printed'>>(bins: readonly T[]): T[] {
  return bins.map((bin) => (bin.printed === true ? { ...bin, printed: undefined } : bin));
}

/** What decides how far a bin that extends to the margin reaches. */
export type MarginFrame = Pick<Layout, 'drawer' | 'baseplateParams'>;

// Any fixed wall serves: it only scales a draft's flare, on both sides of a
// comparison. Without it the resolver reads the design registry, which a
// replay does not have.
const FIXED_WALL: DraftWallInputs = {
  height: 3,
  heightUnitMm: 7,
  base: { style: 'standard', tile: false },
};

/**
 * A draft resolves to a chamfer, and the two can match at the fixed wall only,
 * so `draft` keeps them apart.
 */
type PrintedOverhang = ResolvedOverhang & { readonly draft: boolean };

/** The overhang that the bin prints with, turned as the part faces. Null when its walls stay on its cells. */
export function printedOverhang(
  bin: Bin,
  frame: MarginFrame,
  wall: DraftWallInputs = FIXED_WALL
): PrintedOverhang | null {
  const placed = resolveBinOverhang(
    bin,
    { ...frame, heightUnitMm: wall.heightUnitMm },
    undefined,
    wall
  );
  if (!placed) return null;
  const overhang = resolveOverhang(overhangInDesign(placed, bin, bin));
  if (!hasOverhang(overhang)) return null;
  return { ...overhang, draft: overhang.taper !== null && placed.taper?.profile === 'draft' };
}

function sameOverhang(a: PrintedOverhang | null, b: PrintedOverhang | null): boolean {
  if (!a || !b) return a === b;
  const sameSides = (p: WallTaperSides, q: WallTaperSides): boolean =>
    SLANT_SIDES.every((side) => Math.abs(p[side] - q[side]) <= SIDE_EPS_MM);
  if (!sameSides(a, b) || a.feet !== b.feet || a.draft !== b.draft) return false;
  if (!a.taper || !b.taper) return a.taper === b.taper;
  return (
    a.taper.profile === b.taper.profile &&
    a.taper.bandHeight === b.taper.bandHeight &&
    sameSides(a.taper, b.taper)
  );
}

/**
 * Whether a move, or a new frame around the bin, changes its walls. It reads
 * the layout alone, not the linked design, so a replay gives the same marks.
 * A command whose event carries the mark can pass the bin's own `wall`, where
 * two rims narrower than their lean differ.
 */
export function moveOutdatesPrint(
  before: Bin,
  after: Bin,
  frameBefore: MarginFrame,
  frameAfter: MarginFrame = frameBefore,
  wall?: DraftWallInputs
): boolean {
  return !sameOverhang(
    printedOverhang(before, frameBefore, wall),
    printedOverhang(after, frameAfter, wall)
  );
}

/** `settled` holds the same bins in the same order, where the change puts them. */
export function withoutMarksOutdatedByFrame<T extends Bin>(
  bins: readonly T[],
  before: MarginFrame,
  after: MarginFrame,
  settled: readonly T[] = bins
): T[] {
  return settled.map((bin, i) =>
    bin.printed === true && moveOutdatesPrint(bins[i], bin, before, after)
      ? { ...bin, printed: undefined }
      : bin
  );
}
