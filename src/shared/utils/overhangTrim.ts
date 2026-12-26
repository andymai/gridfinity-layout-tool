import { STAGING_ID } from '@/core/constants';
import { hasSupportOutside } from '@/core/cqrs/v2/domain/drawer/displacement';
import { isErr } from '@/core/result';
import type { Result } from '@/core/result';
import type { Bin, BinId, Layout, OverhangConfig } from '@/core/types';
import { effectiveGridUnitMmY } from '@/core/types';
import type { Mutations } from '@/shared/contexts';
import { footprintsOverlap } from './collision';
import { builtBinOverhang, resolveBinOverhang } from './drawerMargin';
import { placedSlant, slantConflicts, slantZone } from './placedSlant';
import type { SlantConflict } from './placedSlant';

const EPS_MM = 1e-6;

const SIDES = ['left', 'right', 'front', 'back'] as const;

type PlateLayout = Pick<
  Layout,
  | 'bins'
  | 'drawer'
  | 'baseplateParams'
  | 'gridUnitMm'
  | 'gridUnitMmY'
  | 'heightUnitMm'
  | 'lowProfileBase'
>;

/** The commands that a trim runs. A dry run passes its own. */
type BinWrites = {
  readonly [K in 'updateBin' | 'moveBinToStaging']: (
    ...args: Parameters<Mutations[K]>
  ) => Result<void, unknown>;
};

interface TrimmedOverhang {
  readonly id: BinId;
  /** Null, which clears it, when no side of it is left. */
  readonly overhang: OverhangConfig | null;
}

/** How far a bin can reach on each side before it passes the padded plate, in mm. */
function roomAround(bin: Bin, layout: PlateLayout): Record<(typeof SIDES)[number], number> {
  const { drawer, baseplateParams: plate, gridUnitMm } = layout;
  const pitchY = effectiveGridUnitMmY(layout);
  return {
    left: bin.x * gridUnitMm + (plate?.paddingLeft ?? 0),
    right: (drawer.width - bin.x - bin.width) * gridUnitMm + (plate?.paddingRight ?? 0),
    front: bin.y * pitchY + (plate?.paddingFront ?? 0),
    back: (drawer.depth - bin.y - bin.depth) * pitchY + (plate?.paddingBack ?? 0),
  };
}

/** The own overhang of each placed bin that prints past the padded plate, cut back to its edge. */
export function trimmedOverhangs(layout: PlateLayout): TrimmedOverhang[] {
  return layout.bins.flatMap((bin) => {
    const own = bin.layerId === STAGING_ID ? null : builtBinOverhang(bin, layout);
    const reach = own && resolveBinOverhang(bin, layout);
    if (!own || !reach) return [];
    const room = roomAround(bin, layout);
    // A custom shape prints less than its rim, so the cut is what passes the edge and not the room.
    const cut = (side: keyof typeof room): number => {
      const past = reach[side] - Math.max(0, room[side]);
      return past > EPS_MM ? Math.max(0, own[side] - past) : own[side];
    };
    const sides = {
      left: cut('left'),
      right: cut('right'),
      front: cut('front'),
      back: cut('back'),
    };
    if (SIDES.every((side) => sides[side] === own[side])) return [];
    const overhang = { ...own, ...sides };
    const keeps = resolveBinOverhang({ ...bin, overhang, extendToMargin: false }, layout) !== null;
    return [{ id: bin.id, overhang: keeps ? overhang : null }];
  });
}

type Zone = ReturnType<typeof slantZone>;
type ZoneOf = (bin: Bin) => Zone;

/** Every leaning bin asks for the zones of all the others, so each is worked out once. */
function zonesOn(layout: Layout): ZoneOf {
  const known = new Map<Bin, Zone>();
  return (bin) => {
    const zone = known.get(bin) ?? slantZone(bin, layout);
    known.set(bin, zone);
    return zone;
  };
}

/** Measured from the bin itself, since a new grid can move all bins alike. */
function takesSameRoom(a: Zone, b: Zone): boolean {
  const [fromA] = a.rects;
  const [fromB] = b.rects;
  return (
    a.slanted === b.slanted &&
    a.rects.length === b.rects.length &&
    a.rects.every((rect, i) => {
      const other = b.rects[i];
      return (
        rect.x - fromA.x === other.x - fromB.x &&
        rect.y - fromA.y === other.y - fromB.y &&
        rect.width === other.width &&
        rect.depth === other.depth
      );
    })
  );
}

const conflictsOf = (bin: Bin, layout: Layout, zoneOf: ZoneOf): SlantConflict[] =>
  slantConflicts(bin, placedSlant(bin, layout), layout, undefined, zoneOf);

/**
 * Stashes each bin that the new plate leaves no room to lean: its end support moves
 * outside or reaches another bin, or the margins no longer hold the bin upright. The
 * low-profile base makes a support longer. A problem that the bin had stays. The
 * placement check cannot tell the two apart, as it reads the new plate alone.
 */
export function stashBinsWithoutRoom(
  before: Layout,
  now: () => Layout,
  { moveBinToStaging }: Pick<BinWrites, 'moveBinToStaging'>
): void {
  const zoneBefore = zonesOn(before);
  // Nothing but the stash changes from here on. It changes no zone, and a bin only on its own turn.
  const written = now();
  const zoneNow = zonesOn(written);
  const binNow = new Map(written.bins.map((bin) => [bin.id, bin]));

  const supportReaches = (bin: Bin, other: Bin): boolean =>
    zoneNow(bin)
      .rects.slice(1)
      .some((support) => zoneNow(other).rects.some((rect) => footprintsOverlap(support, rect)));

  const meetsAnother = (was: Bin, bin: Bin): boolean => {
    // Both bins of a pair report their conflict. The one that leaves is the one whose room
    // changed and, on one layer, whose own support reaches the other.
    if (takesSameRoom(zoneBefore(was), zoneNow(bin))) return false;
    const had = conflictsOf(was, before, zoneBefore);
    return conflictsOf(bin, now(), zoneNow).some(
      ({ kind, with: other }) =>
        !had.some((old) => old.with.id === other.id && old.kind === kind) &&
        (kind === 'stacked' || supportReaches(bin, other))
    );
  };

  for (const was of before.bins) {
    const bin = binNow.get(was.id);
    if (bin === undefined || bin.layerId === STAGING_ID || !zoneNow(bin).slanted) continue;
    const leavesNoRoom =
      (hasSupportOutside(bin, written) && !hasSupportOutside(was, before)) ||
      meetsAnother(was, bin);
    if (leavesNoRoom) moveBinToStaging(bin.id);
  }
}

/**
 * Trims the bins that new margins or cells leave past the plate, and stashes
 * each one that has no room without its overhang. Run it in the batch that wrote them.
 */
export function fitBinsToPlate(
  before: Layout,
  now: () => Layout,
  { updateBin, moveBinToStaging }: BinWrites
): void {
  for (const { id, overhang } of trimmedOverhangs(now())) {
    if (isErr(updateBin(id, { overhang }))) moveBinToStaging(id);
  }
  stashBinsWithoutRoom(before, now, { moveBinToStaging });
}
