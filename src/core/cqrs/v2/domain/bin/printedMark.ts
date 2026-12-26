import { STAGING_ID } from '@/core/constants';
import type { Bin, BinId, Layout, OverhangConfig, StoredBaseplateParams } from '@/core/types';
import { binMarginSides, explicitBinOverhang, taperedEdges } from '@/shared/utils/drawerMargin';

const SIDE_EPS_MM = 1e-6;

function overhangSides(o: OverhangConfig | undefined): readonly number[] {
  if (!o) return [0, 0, 0, 0];
  const sides = [o.left, o.right, o.front, o.back];
  const enabled = o.enabled ?? sides.some((s) => s !== 0);
  return enabled ? sides : [0, 0, 0, 0];
}

export function overhangOutdatesPrint(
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

const followsMargin = (bin: Bin): boolean =>
  bin.printed === true && bin.extendToMargin === true && explicitBinOverhang(bin) === null;

function marginReach(
  bin: Bin,
  drawer: Layout['drawer'],
  params: StoredBaseplateParams | undefined
): string {
  const { left, right, front, back } = binMarginSides(bin, drawer, params);
  const reaches = left + right + front + back > SIDE_EPS_MM;
  const feet = reaches && params?.overTile === true;
  return JSON.stringify([left, right, front, back, feet, taperedEdges(bin, drawer)]);
}

/**
 * Clears the mark of each bin whose walls a new padding moves. It reads the
 * layout alone, not the linked design, so a replay gives the same marks.
 */
export function withoutMarksOutdatedByPadding<T extends Bin>(
  bins: readonly T[],
  drawer: Layout['drawer'],
  before: StoredBaseplateParams | undefined,
  after: StoredBaseplateParams | undefined
): T[] {
  return bins.map((bin) =>
    followsMargin(bin) && marginReach(bin, drawer, before) !== marginReach(bin, drawer, after)
      ? { ...bin, printed: undefined }
      : bin
  );
}

type PlacedBins = Pick<Layout, 'bins' | 'drawer' | 'baseplateParams'>;

/** Take it before a resize, for {@link clearMarksOutdatedByResize} after it. */
export const printedReaches = ({
  bins,
  drawer,
  baseplateParams,
}: PlacedBins): ReadonlyMap<BinId, string> =>
  new Map(
    bins.filter(followsMargin).map((bin) => [bin.id, marginReach(bin, drawer, baseplateParams)])
  );

export function clearMarksOutdatedByResize(
  { bins, drawer, baseplateParams }: PlacedBins,
  before: ReadonlyMap<BinId, string>
): void {
  for (const bin of bins) {
    const reach = before.get(bin.id);
    if (reach === undefined || bin.layerId === STAGING_ID) continue;
    if (marginReach(bin, drawer, baseplateParams) !== reach) bin.printed = undefined;
  }
}
