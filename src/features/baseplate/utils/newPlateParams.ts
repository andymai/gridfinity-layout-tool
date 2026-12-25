import {
  DEFAULT_BASEPLATE_PARAMS,
  MOUNT_MAGNET_DEFAULT_DEPTH_MM,
  MOUNT_MAGNET_DEFAULT_DIAMETER_MM,
  MOUNT_MAGNET_MAX_DIAMETER_MM,
  MOUNT_MAGNET_MIN_DIAMETER_MM,
} from '@/core/baseplateDefaults';
import { mm } from '@/core/types';
import type { Mm, MountMagnetParams, StoredBaseplateParams } from '@/core/types';
import { holeWithRememberedClearance } from '@/shared/utils/magnetClearanceMemory';
import type { HoleLimits, MagnetHole } from '@/shared/utils/magnetFit';

export const PLATE_MAGNET_HOLE_LIMITS: HoleLimits = { min: 1, max: 20 };
export const MOUNT_MAGNET_HOLE_LIMITS: HoleLimits = {
  min: MOUNT_MAGNET_MIN_DIAMETER_MM,
  max: MOUNT_MAGNET_MAX_DIAMETER_MM,
};

const optionalMm = (value: number | undefined): Mm | undefined =>
  value === undefined ? undefined : mm(value);

export const plateMagnetPatch = ({
  hole,
  clearance,
}: MagnetHole): Pick<StoredBaseplateParams, 'magnetDiameter' | 'magnetClearance'> => ({
  magnetDiameter: mm(hole),
  magnetClearance: optionalMm(clearance),
});

export const mountMagnetPatch = ({
  hole,
  clearance,
}: MagnetHole): Pick<MountMagnetParams, 'diameter' | 'clearance'> => ({
  diameter: mm(hole),
  clearance: optionalMm(clearance),
});

/** The defaults, with the magnet clearance that the person set last. */
export function newPlateParams(): StoredBaseplateParams {
  const hole = holeWithRememberedClearance(
    DEFAULT_BASEPLATE_PARAMS.magnetDiameter,
    undefined,
    PLATE_MAGNET_HOLE_LIMITS
  );
  return hole === null
    ? DEFAULT_BASEPLATE_PARAMS
    : { ...DEFAULT_BASEPLATE_PARAMS, ...plateMagnetPatch(hole) };
}

export function newMountMagnets(): MountMagnetParams {
  const hole = holeWithRememberedClearance(
    MOUNT_MAGNET_DEFAULT_DIAMETER_MM,
    undefined,
    MOUNT_MAGNET_HOLE_LIMITS
  );
  return {
    enabled: true,
    diameter: mm(MOUNT_MAGNET_DEFAULT_DIAMETER_MM),
    depth: mm(MOUNT_MAGNET_DEFAULT_DEPTH_MM),
    ...(hole === null ? {} : mountMagnetPatch(hole)),
  };
}
