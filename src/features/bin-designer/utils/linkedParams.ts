import { CONSTRAINTS } from '@/core/constants';
import { isOk } from '@/core/result';
import { withoutLowProfileBase } from '@/shared/generation/lowProfileBase';
import { isMeshAssetRef } from '@/shared/generation/meshAsset';
import type { BinParams } from '../types';
import { validateBinParams } from './validation';

const within = (value: number | undefined, min: number, max: number): boolean =>
  value === undefined || (Number.isFinite(value) && value >= min && value <= max);

// A file import checks structure only. A link is input from anyone, so it also
// takes the designer's own ranges: a size that the controls cannot set never opens.
function inDesignerRange(params: BinParams): boolean {
  const { GRID_UNIT_MM_MIN, GRID_UNIT_MM_MAX, HEIGHT_UNIT_MM_MIN, HEIGHT_UNIT_MM_MAX } =
    CONSTRAINTS;
  return (
    isOk(validateBinParams(params)) &&
    within(params.gridUnitMm, GRID_UNIT_MM_MIN, GRID_UNIT_MM_MAX) &&
    within(params.gridUnitMmY, GRID_UNIT_MM_MIN, GRID_UNIT_MM_MAX) &&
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
  const params = withoutLowProfileBase(migrated);
  const meshRef = Object.values(params.meshAssets ?? {}).some(isMeshAssetRef);
  return inDesignerRange(params) && !meshRef ? params : null;
}
