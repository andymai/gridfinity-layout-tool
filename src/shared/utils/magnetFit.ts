/**
 * A design stores the hole a magnet goes into. The panels show it as two
 * numbers: the magnet, and the clearance added to its diameter.
 */

import { MAGNET_CLEARANCE_MAX_MM } from '@/core/baseplateDefaults';
import { MAGNET_CRUSH_RIB_DEPTH_MM } from '@/shared/generation/magnetHoleStyle';
import { MAGNET_DIAMETER_STEP_MM, snapMagnetDiameter } from './magnetDiameter';
import { clamp } from './math';

/** Below this, crush ribs take more of the hole than a pressed magnet can crush. */
export const RIBBED_CLEARANCE_MIN_MM = 0.3;

export interface MagnetFit {
  readonly magnet: number;
  readonly clearance: number;
}

export interface MagnetHole {
  readonly hole: number;
  /** Absent on a design saved without one, and wherever {@link splitMagnetHole} finds it alone. */
  readonly clearance: number | undefined;
}

export interface HoleLimits {
  readonly min: number;
  readonly max: number;
}

const hundredths = (mm: number): number => Math.round(mm * 100) / 100;

const impliedClearance = (hole: number): number => hundredths(hole - (Math.floor(hole) || hole));

/**
 * Magnets come in whole millimetres, so without a stored clearance the magnet
 * is the largest whole size that goes in: 6.5 is 6 + 0.5, and 6 is 6 + 0.
 */
export function splitMagnetHole(hole: number, clearance?: number): MagnetFit {
  const known = clearance !== undefined && clearance >= 0 && clearance < hole;
  const gap = known ? hundredths(clearance) : impliedClearance(hole);
  return { magnet: hundredths(hole - gap), clearance: gap };
}

/** Leaves out a clearance that the hole implies, so an untouched design hashes the same. */
export function joinMagnetFit({ magnet, clearance }: MagnetFit): MagnetHole {
  const hole = snapMagnetDiameter(magnet + clearance);
  return { hole, clearance: impliedClearance(hole) === clearance ? undefined : clearance };
}

const magnetRange = (clearance: number, hole: HoleLimits): HoleLimits => ({
  // A clearance as wide as the hole leaves no magnet, and does not split back.
  min: Math.max(MAGNET_DIAMETER_STEP_MM, hundredths(hole.min - clearance)),
  max: hundredths(hole.max - clearance),
});

export const clearanceRange = (magnet: number, hole: HoleLimits): HoleLimits => ({
  min: hundredths(Math.max(0, hole.min - magnet)),
  max: hundredths(clamp(hole.max - magnet, 0, MAGNET_CLEARANCE_MAX_MM)),
});

export function withMagnet(fit: MagnetFit, magnet: number, hole: HoleLimits): MagnetFit {
  const { min, max } = magnetRange(fit.clearance, hole);
  return { ...fit, magnet: clamp(snapMagnetDiameter(magnet), min, max) };
}

export function withClearance(fit: MagnetFit, clearance: number, hole: HoleLimits): MagnetFit {
  const { min, max } = clearanceRange(fit.magnet, hole);
  return { ...fit, clearance: clamp(snapMagnetDiameter(clearance), min, Math.max(min, max)) };
}

/** Diameter between two opposite crush ribs. */
export const diameterBetweenRibs = (hole: number): number =>
  hundredths(hole - 2 * MAGNET_CRUSH_RIB_DEPTH_MM);

/**
 * A lid or nesting magnet as it is stored. The clearance is always written, 0
 * included: a hole without one can predate the default clearance, and loading
 * the design then widens it.
 */
export function explicitMagnetHole({ hole, clearance }: MagnetHole): {
  diameter: number;
  clearance: number;
} {
  return { diameter: hole, clearance: splitMagnetHole(hole, clearance).clearance };
}
