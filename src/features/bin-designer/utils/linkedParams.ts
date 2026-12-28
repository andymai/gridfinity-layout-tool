import { isOk } from '@/core/result';
import { withoutLowProfileBase } from '@/shared/generation/lowProfileBase';
import { isMeshAssetRef } from '@/shared/generation/meshAsset';
import {
  GRID_PITCH_MM_MAX,
  GRID_PITCH_MM_MIN,
  HEIGHT_UNIT_MM_MAX,
  HEIGHT_UNIT_MM_MIN,
} from '@/shared/utils/drawerOutline';
import type { BinParams } from '../types';
import { isStorable } from './storableParams';
import { validateBinParams } from './validation';

const within = (value: number | undefined, min: number, max: number): boolean =>
  value === undefined || (Number.isFinite(value) && value >= min && value <= max);

// A file import checks structure only. A link is input from anyone, so it also
// takes the ranges of the designer's controls, which are wider than the layout sidebar's.
function inDesignerRange(params: BinParams): boolean {
  return (
    isOk(validateBinParams(params)) &&
    within(params.gridUnitMm, GRID_PITCH_MM_MIN, GRID_PITCH_MM_MAX) &&
    within(params.gridUnitMmY, GRID_PITCH_MM_MIN, GRID_PITCH_MM_MAX) &&
    within(params.heightUnitMm, HEIGHT_UNIT_MM_MIN, HEIGHT_UNIT_MM_MAX)
  );
}

/**
 * The migrated settings of a `#design=` link as the designer may keep them, or
 * null for a link that it refuses. A link leaves standard feet, as a design
 * file does, and it cannot carry a reference into the mesh store of the device
 * that wrote it. The browser's opener and the server's tools share this, so a
 * link that a tool takes is a link that the designer opens.
 */
export function linkedParams(migrated: BinParams): BinParams | null {
  try {
    const params = withoutLowProfileBase(migrated);
    const meshRef = Object.values(params.meshAssets ?? {}).some(isMeshAssetRef);
    return inDesignerRange(params) && !meshRef && isStorable(params) ? params : null;
  } catch {
    // The structure check passes an entry of the wrong kind, which the checks above cannot read.
    return null;
  }
}
