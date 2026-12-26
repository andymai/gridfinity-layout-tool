import { STAGING_ID } from '@/core/constants';
import { isErr } from '@/core/result';
import type { Result } from '@/core/result';
import type { Bin, BinId, Layout, OverhangConfig } from '@/core/types';
import { effectiveGridUnitMmY } from '@/core/types';
import type { Mutations } from '@/shared/contexts';
import { explicitBinOverhang } from './drawerMargin';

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
 * Trims the bins that new margins or cells leave past the plate. Run it in the
 * batch that wrote them. An overhang keeps a slanted bin upright, so a bin
 * that loses all of it can need room that it does not have, and goes to the stash.
 */
export function trimOverhangs(
  layout: PlateLayout,
  updateBin: (...args: Parameters<Mutations['updateBin']>) => Result<void, unknown>
): void {
  for (const { id, overhang } of trimmedOverhangs(layout)) {
    if (isErr(updateBin(id, { overhang }))) updateBin(id, { layerId: STAGING_ID });
  }
}
