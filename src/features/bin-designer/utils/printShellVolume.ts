import { GRIDFINITY } from '@/features/bin-designer/constants/gridfinity';
import type { TrayBottomConfig } from '@/features/bin-designer/types/base';
import {
  LID_CORNER_RADIUS,
  LID_FIT_CLEARANCE,
  LID_MAGNETIC_EXTRA_CLEARANCE,
  LID_MIN_RAIL_LENGTH,
  LID_SNAP_PLUG_CLEARANCE,
  lidAnchorZ,
  lidWallBottomZ,
  plugProfile,
} from '@/features/bin-designer/types/lid';
import {
  LIP_BIG_TAPER,
  LIP_HEIGHT,
  LIP_SUPPORT_DROP,
  LIP_TAPER_WIDTH,
  LIP_VERTICAL_PART,
  lipSeatDropMm,
  lipSupportDepthMm,
  supportFootInset,
  type TaperProfile,
} from '@/shared/generation/generatorConstants';
import { MAX_PLATE_THICKNESS_MM } from '@/shared/types/bin';
import { trayJoint } from '@/shared/utils/binDimensions';
import { sweptVolume, type ShellFootprint } from './printFootprint';

/** Simpson panels per straight run of the lid's mating profile. */
const SHELL_PANELS = 4;

/** A click rail's cross-section. */
const TRAY_RAIL_SECTION_MM2 = 7.345;

/**
 * A bin's opening as [depth below the lip's peak, inset from the outline]: the
 * lip's inner face, then its angled support where the wall is tall enough to
 * carry one, then the wall. A wall thicker than the lip steps back inside it.
 */
function lippedOpening(height: number, wall: number, seatRoomMm: number): TaperProfile {
  const face: TaperProfile = [
    [0, 0],
    [LIP_BIG_TAPER, LIP_BIG_TAPER],
    [LIP_BIG_TAPER + LIP_VERTICAL_PART, LIP_BIG_TAPER],
    [LIP_HEIGHT, LIP_TAPER_WIDTH],
  ];
  if (wall > MAX_PLATE_THICKNESS_MM) {
    const seat = LIP_HEIGHT + lipSeatDropMm(wall, seatRoomMm);
    return [...face, [seat, LIP_TAPER_WIDTH], [seat, wall], [LIP_HEIGHT + height, wall]];
  }
  const supported = height >= LIP_TAPER_WIDTH;
  const throat = supported ? Math.max(wall, LIP_TAPER_WIDTH) : wall;
  const foot = supported ? Math.max(wall, supportFootInset(lipSupportDepthMm(wall, height))) : wall;
  const throatEnd = LIP_HEIGHT + (supported ? LIP_SUPPORT_DROP : 0);
  const footEnd = throatEnd + throat - foot;
  return [
    ...face,
    [LIP_HEIGHT, throat],
    [throatEnd, throat],
    [footEnd, foot],
    [footEnd, wall],
    [LIP_HEIGHT + height, wall],
  ];
}

/** How far the opening of a bin with a lip stands in from its outline, `below` mm under the lip's peak. */
export function shellInsetAt(below: number, height: number, wall: number): number {
  const profile = lippedOpening(height, wall, height);
  const next = profile.findIndex(([depth]) => depth > below);
  if (next < 1) return wall;
  const [from, insetFrom] = profile[next - 1];
  const [to, insetTo] = profile[next];
  return insetFrom + ((insetTo - insetFrom) * (below - from)) / (to - from);
}

/**
 * The body (mm³): a flat bin's whole shell, and what stands on the feet or the
 * skirt of any other bin. It is the outline less the opening above the floor, so
 * a wall shorter than the floor leaves the floor standing above it. `seatRoomMm`
 * is the open wall under the lip, which a solid fill takes up.
 */
export function bodyShellVolume(
  footprint: ShellFootprint,
  height: number,
  wall: number,
  floor: number,
  stackingLip: boolean,
  seatRoomMm = height - floor
): number {
  const box = GRIDFINITY.BOX_CORNER_RADIUS;
  const section = (inset: number): number => footprint.section(inset, Math.max(box - inset, 0));
  if (!stackingLip) return section(0) * height - section(wall) * (height - floor);
  return (
    section(0) * (height + LIP_HEIGHT) -
    sweptVolume(section, lippedOpening(height, wall, seatRoomMm), LIP_HEIGHT + height - floor)
  );
}

/** A base-only bin's body (mm³), which is all floor. */
export function slabVolume(footprint: ShellFootprint, slab: number, stackingLip: boolean): number {
  return bodyShellVolume(footprint, slab, slab, slab, stackingLip);
}

/**
 * The lid's mating shell under a tray (mm³): the outer loft less the cavity
 * cut, integrated section by section over the profile `buildMatingShell`
 * lofts. Sections rather than a rate per mm of perimeter, because on a
 * footprint narrower than the shell is thick the opposite walls merge, and a
 * capped corner rounds less than the lid's full radius. A nesting tray's plug
 * goes down to `bedZ`.
 */
function matingShellVolume(
  footprint: ShellFootprint,
  heightUnitMm: number,
  cavityExtraMm: number,
  mateRelief: number,
  bedZ: number
): number {
  const cavityInset = LID_CORNER_RADIUS - LID_FIT_CLEARANCE;
  const anchorZ = lidAnchorZ(heightUnitMm, LID_FIT_CLEARANCE, cavityExtraMm);
  const wallBottomZ = lidWallBottomZ(heightUnitMm, LID_FIT_CLEARANCE, cavityExtraMm);
  const plugInset = GRIDFINITY.LIP_BIG_TAPER + mateRelief;
  const chamferTopZ = anchorZ + mateRelief * Math.SQRT2;
  const profile: ReadonlyArray<readonly [z: number, inset: number]> = [
    ...plugProfile(wallBottomZ, mateRelief, Math.min(wallBottomZ, bedZ)),
    [chamferTopZ - plugInset, plugInset],
    [chamferTopZ, 0],
    [0, 0],
  ];
  const lidSection = (inset: number): number =>
    footprint.outerSection(inset, Math.max(0, cavityInset - inset));
  const cavity = lidSection(cavityInset);
  const ring = (inset: number): number => Math.max(0, lidSection(inset) - cavity);

  let volume = 0;
  for (let i = 1; i < profile.length; i++) {
    const [z0, from] = profile[i - 1];
    const [z1, to] = profile[i];
    if (z1 <= z0) continue;
    let sum = ring(from) + ring(to);
    for (let k = 1; k < SHELL_PANELS; k++) {
      sum += (k % 2 === 1 ? 4 : 2) * ring(from + ((to - from) * k) / SHELL_PANELS);
    }
    volume += ((z1 - z0) / SHELL_PANELS / 3) * sum;
  }
  return volume;
}

/**
 * What a tray bin's lid skirt adds under its {@link bodyShellVolume} body (mm³),
 * for a `tray` already through `resolveTrayBottomConfig`.
 *
 * A rail shorter than the minimum is one the lid builder drops, but the relief
 * follows the rail toggles, so a wall too short for its rail is still relieved.
 * `floorZ` is how far the body's floor stands above the bed.
 */
export function traySkirtVolume(
  footprint: ShellFootprint,
  tray: TrayBottomConfig,
  heightUnitMm: number,
  floorZ: number
): number {
  const railed = tray.attachment === 'clickRails';
  let railLength = 0;
  if (railed) {
    for (const edge of footprint.railEdges) {
      if (!tray.clickRails[edge.side]) continue;
      const rail =
        (tray.clickRailCoverage / 100) * Math.max(0, edge.length - 2 * LID_CORNER_RADIUS);
      if (rail >= LID_MIN_RAIL_LENGTH) railLength += rail;
    }
  }
  const rails = tray.clickRails;
  const anyRail = railed && (rails.front || rails.back || rails.left || rails.right);
  const magnetic = tray.attachment === 'magnetic';
  const mateRelief = footprint.polygon
    ? 0
    : magnetic
      ? LID_MAGNETIC_EXTRA_CLEARANCE
      : anyRail
        ? LID_SNAP_PLUG_CLEARANCE
        : 0;
  const { cavityExtraMm } = trayJoint(tray, heightUnitMm);
  const shell = matingShellVolume(
    footprint,
    heightUnitMm,
    cavityExtraMm,
    mateRelief,
    tray.floorAtBed === true ? -floorZ : 0
  );
  return shell + TRAY_RAIL_SECTION_MM2 * railLength;
}

/**
 * The plug interior a solid nesting tray keeps (mm³). `addNestingFloor` fills
 * the plug, then a hollow tray cuts the lid cavity's section back out of it
 * from its bed floor up through the body's floor; a solid one keeps it, all the
 * way up to the body's floor at `floorZ`. A nesting joint has no click rails.
 */
export function nestingPlugFillVolume(footprint: ShellFootprint, floorZ: number): number {
  return footprint.outerSection(LID_CORNER_RADIUS - LID_FIT_CLEARANCE, 0) * floorZ;
}
