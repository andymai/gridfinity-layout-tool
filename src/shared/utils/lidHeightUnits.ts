import {
  hasSeatedLid,
  lidTopAboveRimMm,
  type AssembledHeightSource,
} from '@/shared/printSettings/assembledHeight';
import {
  LID_EXTRA_HEIGHT_MAX_MM,
  LID_EXTRA_HEIGHT_MIN_MM,
  LID_HEIGHT_UNITS_MAX,
  LID_HEIGHT_UNITS_MIN,
} from '@/shared/types/bin';

export interface LidUnitRange {
  readonly min: number;
  readonly max: number;
}

export interface SyncedLidHeight {
  /** The stored units pulled into reach; the stored value itself is kept. */
  readonly effectiveUnits: number;
  readonly extraHeightMm: number;
}

const EPS = 1e-6;

function topAtMm(params: AssembledHeightSource, extraHeightMm: number): number {
  return lidTopAboveRimMm({ ...params, lid: { ...params.lid, extraHeightMm } });
}

/**
 * The whole-unit lid heights the extra-height knob can reach, or null when no
 * lid seats on the rim. The low end is the stock lid rounded up: a thick plate
 * under a stack grid already stands more than one unit tall. Under a short
 * height unit the stock lid can sit below the rim, so its rise may be negative.
 */
export function lidHeightUnitRange(params: AssembledHeightSource): LidUnitRange | null {
  if (!hasSeatedLid(params)) return null;
  return unitRangeBetween(
    topAtMm(params, LID_EXTRA_HEIGHT_MIN_MM),
    topAtMm(params, LID_EXTRA_HEIGHT_MAX_MM),
    params.heightUnitMm
  );
}

function unitRangeBetween(lowestMm: number, highestMm: number, unit: number): LidUnitRange | null {
  if (!(unit > 0)) return null;
  const min = Math.max(LID_HEIGHT_UNITS_MIN, Math.ceil(lowestMm / unit - EPS));
  const max = Math.min(LID_HEIGHT_UNITS_MAX, Math.floor(highestMm / unit + EPS));
  return min <= max ? { min, max } : null;
}

const unitsWithin = (units: number, { min, max }: LidUnitRange): number =>
  Math.min(Math.max(Math.round(units), min), max);

/**
 * Where the top of a lid sized as `units` stands above the rim, from its top
 * with no extra height. Null when no whole unit is in reach. For a caller
 * without the design's settings; {@link syncedLidHeight} is the rule itself.
 */
export function lidTopForUnitsMm(
  units: number,
  stockTopMm: number,
  heightUnitMm: number
): number | null {
  const range = unitRangeBetween(
    stockTopMm + LID_EXTRA_HEIGHT_MIN_MM,
    stockTopMm + LID_EXTRA_HEIGHT_MAX_MM,
    heightUnitMm
  );
  return range && unitsWithin(units, range) * heightUnitMm;
}

/**
 * The smallest `extraHeightMm` that lifts the lid's top `units` height units
 * above the rim. The top climbs one-for-one with the knob, except on a hinged
 * lid under a height unit shorter than 7 mm, where the plate floor thickens in
 * steps as the knob rises. No knob value lands exactly across a step, so this
 * takes the one just over it.
 */
export function extraHeightForLidUnits(params: AssembledHeightSource, units: number): number {
  const target = units * params.heightUnitMm;
  const guess = Math.min(target - topAtMm(params, 0), LID_EXTRA_HEIGHT_MAX_MM);
  if (guess <= LID_EXTRA_HEIGHT_MIN_MM) return LID_EXTRA_HEIGHT_MIN_MM;
  if (Math.abs(topAtMm(params, guess) - target) < EPS) return guess;
  let lo = LID_EXTRA_HEIGHT_MIN_MM;
  let hi = LID_EXTRA_HEIGHT_MAX_MM;
  if (topAtMm(params, hi) < target) return hi;
  while (hi - lo > 1e-9) {
    const mid = (lo + hi) / 2;
    if (topAtMm(params, mid) >= target) hi = mid;
    else lo = mid;
  }
  return hi;
}

/**
 * The stored `heightUnits` pulled into reach, and the `extraHeightMm` it
 * implies. Null when units are off, or when no lid seats on the rim: the knob is
 * then left alone and the units apply again once a lid seats.
 *
 * Only the millimetres are ever written back. Keeping the stored units as
 * chosen makes the result independent of the order settings change in: a lid
 * pushed to 2u by a thick plate returns to 1u when the plate does.
 */
export function syncedLidHeight(params: AssembledHeightSource): SyncedLidHeight | null {
  const units = params.lid.heightUnits;
  if (units === undefined) return null;
  const range = lidHeightUnitRange(params);
  if (!range) return null;
  const effectiveUnits = unitsWithin(units, range);
  return { effectiveUnits, extraHeightMm: extraHeightForLidUnits(params, effectiveUnits) };
}

/**
 * The smallest whole-unit height at or above the lid as it stands, so
 * switching a lid to units never shrinks the space it encloses. Null when no
 * reachable unit covers it: a lid near the millimetre cap stays in millimetres.
 */
export function lidUnitsCovering(params: AssembledHeightSource): number | null {
  const range = lidHeightUnitRange(params);
  if (!range) return null;
  const units = Math.ceil(lidTopAboveRimMm(params) / params.heightUnitMm - EPS);
  return units > range.max ? null : Math.max(units, range.min);
}

/**
 * `params` with its lid height re-derived, or the same object when nothing
 * moved. For writers that bypass the designer store's `set`, which syncs on
 * its own.
 */
export function withSyncedLidHeight<P extends AssembledHeightSource>(params: P): P {
  const synced = syncedLidHeight(params);
  if (!synced || synced.extraHeightMm === params.lid.extraHeightMm) return params;
  return { ...params, lid: { ...params.lid, extraHeightMm: synced.extraHeightMm } };
}
