import { STAGING_ID } from '@/core/constants';
import { hasSupportOutside } from '@/core/cqrs/v2/domain/drawer/displacement';
import { isErr } from '@/core/result';
import type { Result } from '@/core/result';
import type { Bin, BinId, Layout, OverhangConfig } from '@/core/types';
import { effectiveGridUnitMmY } from '@/core/types';
import type { Mutations } from '@/shared/contexts';
import { explicitBinOverhang } from './drawerMargin';
import { placedSlant, slantConflicts } from './placedSlant';

const EPS_MM = 1e-6;

type PlateLayout = Pick<
  Layout,
  'bins' | 'drawer' | 'baseplateParams' | 'gridUnitMm' | 'gridUnitMmY'
>;

interface TrimmedOverhang {
  readonly id: BinId;
  /** Null, which clears it, when no side of it is left. */
  readonly overhang: OverhangConfig | null;
}

/** How far a bin can reach on each side before it passes the padded plate, in mm. */
function roomAround(
  bin: Bin,
  layout: PlateLayout
): Record<'left' | 'right' | 'front' | 'back', number> {
  const { drawer, baseplateParams: plate, gridUnitMm } = layout;
  const pitchY = effectiveGridUnitMmY(layout);
  return {
    left: bin.x * gridUnitMm + (plate?.paddingLeft ?? 0),
    right: (drawer.width - bin.x - bin.width) * gridUnitMm + (plate?.paddingRight ?? 0),
    front: bin.y * pitchY + (plate?.paddingFront ?? 0),
    back: (drawer.depth - bin.y - bin.depth) * pitchY + (plate?.paddingBack ?? 0),
  };
}

/** The own overhang of each placed bin that reaches past the padded plate, cut back to its edge. */
export function trimmedOverhangs(layout: PlateLayout): TrimmedOverhang[] {
  return layout.bins.flatMap((bin) => {
    const own = bin.layerId === STAGING_ID ? null : explicitBinOverhang(bin);
    if (own === null) return [];
    const room = roomAround(bin, layout);
    const cut = (side: keyof typeof room): number =>
      own[side] > room[side] + EPS_MM ? Math.max(0, room[side]) : own[side];
    const sides = {
      left: cut('left'),
      right: cut('right'),
      front: cut('front'),
      back: cut('back'),
    };
    if ((['left', 'right', 'front', 'back'] as const).every((side) => sides[side] === own[side])) {
      return [];
    }
    const overhang = { ...own, ...sides };
    return [{ id: bin.id, overhang: explicitBinOverhang({ overhang }) }];
  });
}

/**
 * The new margins no longer hold the bin upright, and its slant has no room. The
 * placement check takes this for a problem that the bin had, as it reads the new margins alone.
 */
function leansWithoutRoom(was: Bin, before: Layout, now: Layout): boolean {
  const bin = now.bins.find((one) => one.id === was.id);
  if (bin === undefined || bin.layerId === STAGING_ID) return false;
  const slant = placedSlant(was, before) === null ? placedSlant(bin, now) : null;
  if (slant === null) return false;
  if (hasSupportOutside(bin, now)) return true;
  const had = slantConflicts(was, null, before);
  return slantConflicts(bin, slant, now).some(
    (conflict) => !had.some((old) => old.with.id === conflict.with.id && old.kind === conflict.kind)
  );
}

/**
 * Trims the bins that new margins or cells leave past the plate, and stashes
 * each one that has no room without its overhang. Run it in the batch that wrote them.
 */
export function fitBinsToPlate(
  before: Layout,
  now: () => Layout,
  updateBin: (...args: Parameters<Mutations['updateBin']>) => Result<void, unknown>
): void {
  const stash = (id: BinId): unknown => updateBin(id, { layerId: STAGING_ID });
  for (const { id, overhang } of trimmedOverhangs(now())) {
    if (isErr(updateBin(id, { overhang }))) stash(id);
  }
  for (const bin of before.bins) {
    if (leansWithoutRoom(bin, before, now())) stash(bin.id);
  }
}
