import type { SplitPreviewResult } from '@/shared/generation/bridge';
import { getSplitPieceCount, getSplitPlanePositionsMm } from '@/shared/utils/splitPositions';
import { DEFAULT_SPLIT_CONNECTOR_CONFIG } from '@/features/bin-designer/constants/defaults';
import type { BinParams } from '@/shared/types/bin';
import type { SplitPieceMeshEntry } from '../types';

interface SplitInputs {
  readonly cutPlanesX: number[];
  readonly cutPlanesY: number[];
  readonly totalPieceCount: number;
  readonly splitConnectorConfig: BinParams['splitConnectors'];
}

export function computeSplitInputs(
  params: BinParams,
  maxGrid: { width: number; depth: number },
  nozzleSizeMm: number
): SplitInputs {
  const baseConfig = params.splitConnectors ?? DEFAULT_SPLIT_CONNECTOR_CONFIG;
  return {
    cutPlanesX: getSplitPlanePositionsMm(params.width, maxGrid.width, params.gridUnitMm),
    cutPlanesY: getSplitPlanePositionsMm(
      params.depth,
      maxGrid.depth,
      params.gridUnitMmY ?? params.gridUnitMm
    ),
    totalPieceCount: getSplitPieceCount(params.width, params.depth, maxGrid.width, maxGrid.depth),
    // Stamp the shared print-setting nozzle onto the connector config so the
    // worker scales features/clearances to it — without persisting it per-design.
    splitConnectorConfig: { ...baseConfig, nozzleSizeMm },
  };
}

/** Convert a worker SplitPreviewResult into the store's mesh-entry shape. */
export function toMeshEntries(result: SplitPreviewResult): SplitPieceMeshEntry[] {
  return result.pieces.map(
    ({ vertices, normals, indices, edgeVertices, faceGroups, ...metadata }) => ({
      ...metadata,
      mesh: { vertices, normals, indices, edgeVertices, faceGroups },
    })
  );
}
