import type { Bin, Layout, OverhangConfig } from '@/core/types';
import { clampDraftAngle } from '@/shared/utils/wallDraft';
import { overhangInDesign } from '@/shared/utils/placementTurn';
import { abuttingEdges, binMarginSides, explicitBinOverhang } from '@/shared/utils/drawerMargin';

const SIDE_EPS_MM = 1e-6;

function overhangSides(o: OverhangConfig | undefined): readonly number[] {
  if (!o) return [0, 0, 0, 0];
  const sides = [o.left, o.right, o.front, o.back];
  const enabled = o.enabled ?? sides.some((s) => s !== 0);
  return enabled ? sides : [0, 0, 0, 0];
}

function overhangOutdatesPrint(
  before: OverhangConfig | undefined,
  after: OverhangConfig | undefined
): boolean {
  const a = overhangSides(before);
  const b = overhangSides(after);
  if (a.some((side, i) => Math.abs(side - b[i]) > SIDE_EPS_MM)) return true;
  return (
    (before?.feet === true) !== (after?.feet === true) ||
    (before?.customShape === true) !== (after?.customShape === true) ||
    JSON.stringify(before?.taper ?? null) !== JSON.stringify(after?.taper ?? null)
  );
}

export function withoutPrintedMarks<T extends Pick<Bin, 'printed'>>(bins: readonly T[]): T[] {
  return bins.map((bin) => (bin.printed === true ? { ...bin, printed: undefined } : bin));
}

/** What decides how far a bin that extends to the margin reaches. */
export type MarginFrame = Pick<Layout, 'drawer' | 'baseplateParams'>;

function flares(taper: Bin['marginTaper']): boolean {
  if (taper?.enabled !== true) return false;
  return taper.profile === 'draft'
    ? clampDraftAngle(taper.angleDeg ?? 0) > 0
    : (taper.flare ?? 0) > SIDE_EPS_MM;
}

/** Sides that face the drawer, as they face the printed part: a half turn swaps them. */
function onPart<T>(bin: Bin, sides: Record<'left' | 'right' | 'front' | 'back', T>): readonly T[] {
  const { left, right, front, back } = sides;
  return bin.halfTurned === true ? [right, left, back, front] : [left, right, front, back];
}

/** The margin that the bin's walls reach into, or null when they stay on its cells. */
export function marginReach(bin: Bin, { drawer, baseplateParams }: MarginFrame): string | null {
  if (bin.extendToMargin !== true || explicitBinOverhang(bin) !== null) return null;
  const padding = onPart(bin, binMarginSides(bin, drawer, baseplateParams));
  const flared = flares(bin.marginTaper) ? onPart(bin, abuttingEdges(bin, drawer)) : [];
  if (!flared.includes(true) && padding.every((mm) => mm <= SIDE_EPS_MM)) return null;
  return JSON.stringify([padding, flared, baseplateParams?.overTile === true]);
}

const overhangOnPart = (bin: Bin): OverhangConfig | undefined =>
  bin.overhang && overhangInDesign(bin.overhang, bin, bin);

/**
 * Whether a move, or a new frame around the bin, changes its walls. It reads
 * the layout alone, not the linked design, so a replay gives the same marks.
 */
export function moveOutdatesPrint(
  before: Bin,
  after: Bin,
  frameBefore: MarginFrame,
  frameAfter: MarginFrame = frameBefore
): boolean {
  return (
    overhangOutdatesPrint(overhangOnPart(before), overhangOnPart(after)) ||
    marginReach(before, frameBefore) !== marginReach(after, frameAfter)
  );
}

export function withoutMarksOutdatedByFrame<T extends Bin>(
  bins: readonly T[],
  before: MarginFrame,
  after: MarginFrame
): T[] {
  return bins.map((bin) =>
    bin.printed === true && moveOutdatesPrint(bin, bin, before, after)
      ? { ...bin, printed: undefined }
      : bin
  );
}
