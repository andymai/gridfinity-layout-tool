import {
  MOUNT_MAGNET_DEFAULT_DEPTH_MM,
  MOUNT_MAGNET_DEFAULT_DIAMETER_MM,
  SCREW_HOLE_DEFAULT_DIAMETER_MM,
} from '@/core/baseplateDefaults';
import type { MountMagnetParams, ScrewHoleParams, StackPrintParams } from '@/core/types';
import { mm, STACK_PRINT_DEFAULT_COPIES, STACK_PRINT_DEFAULT_GAP_MM } from '@/core/types';
import { defaultScrewHeadDiameter } from '@/shared/generation/screwHolePlan';

// Only a config created here is given a head width. A saved one without it
// resolves to ø8, the width it was built with, and must keep resolving there.
export const screwHolesWith = (
  saved: ScrewHoleParams | undefined,
  patch: Partial<ScrewHoleParams>
): ScrewHoleParams => ({
  ...(saved ?? {
    enabled: true,
    diameter: mm(SCREW_HOLE_DEFAULT_DIAMETER_MM),
    headStyle: 'countersink',
    headDiameter: mm(defaultScrewHeadDiameter('countersink')),
  }),
  ...patch,
});

export const mountMagnetsWith = (
  saved: MountMagnetParams | undefined,
  patch: Partial<MountMagnetParams>
): MountMagnetParams => ({
  enabled: true,
  diameter: mm(MOUNT_MAGNET_DEFAULT_DIAMETER_MM),
  depth: mm(MOUNT_MAGNET_DEFAULT_DEPTH_MM),
  ...saved,
  ...patch,
});

export const DEFAULT_STACK_PRINT: StackPrintParams = {
  enabled: true,
  gapMm: mm(STACK_PRINT_DEFAULT_GAP_MM),
  copies: STACK_PRINT_DEFAULT_COPIES,
};
