import type { Shape3D } from 'brepjs';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { baseplateFloorDepth } from '@/shared/printSettings/baseplateHeight';
import { plateProfileHeightMm, socketHeightMm } from './generatorTypes';
import { buildDovetailKey, buildSnapClipForPrint } from './baseplateConnectors';
import { cutAboveZ } from './baseplateSlab';

/**
 * The key or clip that joins the pieces of a plate, as it prints. A stacked
 * plate loses its top after it is built, so the key must too: built short, its
 * relief for the bin feet would sit too low.
 */
export function buildLooseConnector(params: ResolvedBaseplateParams): Shape3D {
  const fullHeight = plateProfileHeightMm(params.lowProfileBase) + baseplateFloorDepth(params);
  const full =
    params.connectorStyle === 'snapClip'
      ? buildSnapClipForPrint(fullHeight, params.gridUnitMm, params.nozzleSizeMm)
      : buildDovetailKey(fullHeight, params.gridUnitMm, socketHeightMm(params.lowProfileBase));
  const seamTrim = params.stackSeamTrimMm ?? 0;
  if (seamTrim <= 0) return full;
  try {
    return cutAboveZ(full, fullHeight - seamTrim);
  } finally {
    full.delete();
  }
}
