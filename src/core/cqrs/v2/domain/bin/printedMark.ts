import type { Bin, Layout, OverhangConfig, StoredBaseplateParams } from '@/core/types';
import { binMarginSides, explicitBinOverhang } from '@/shared/utils/drawerMargin';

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
  const reach = (bin: Bin, params: StoredBaseplateParams | undefined): string => {
    const { left, right, front, back } = binMarginSides(bin, drawer, params);
    const reaches = left + right + front + back > SIDE_EPS_MM;
    return JSON.stringify([left, right, front, back, reaches && params?.overTile === true]);
  };
  return bins.map((bin) =>
    bin.printed === true &&
    bin.extendToMargin === true &&
    explicitBinOverhang(bin) === null &&
    reach(bin, before) !== reach(bin, after)
      ? { ...bin, printed: undefined }
      : bin
  );
}
