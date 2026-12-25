import type { SplitPreviewResult } from '@/shared/generation/bridge';
import { binSplitCuts } from '@/shared/utils/splitFootCells';
import type { SplitMode } from '@/shared/utils/splitPositions';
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
  nozzleSizeMm: number,
  appSplitMode: SplitMode
): SplitInputs {
  const baseConfig = params.splitConnectors ?? DEFAULT_SPLIT_CONNECTOR_CONFIG;
  return {
    ...binSplitCuts(params, maxGrid, appSplitMode),
    // Stamp the shared print-setting nozzle onto the connector config so the
    // worker scales features/clearances to it — without persisting it per-design.
    splitConnectorConfig: { ...baseConfig, nozzleSizeMm },
  };
}

/** Convert a worker SplitPreviewResult into the store's mesh-entry shape. */
export function toMeshEntries(
  result: SplitPreviewResult,
  builtFrom: BinParams
): SplitPieceMeshEntry[] {
  return result.pieces.map(
    ({ vertices, normals, indices, edgeVertices, faceGroups, ...metadata }) => ({
      ...metadata,
      builtFrom,
      mesh: { vertices, normals, indices, edgeVertices, faceGroups },
    })
  );
}

/**
 * The params whose exact split pieces the live canvas shows, by identity, or
 * null while it shows draft pieces or none. A proposal that shows pieces holds
 * over the live canvas until this names the applied params.
 */
let liveExactSplit: BinParams | null = null;
const liveExactSplitListeners = new Set<() => void>();

export function setLiveExactSplit(params: BinParams | null): void {
  if (liveExactSplit === params) return;
  liveExactSplit = params;
  for (const listener of liveExactSplitListeners) listener();
}

export function liveExactSplitParams(): BinParams | null {
  return liveExactSplit;
}

export function subscribeLiveExactSplit(listener: () => void): () => void {
  liveExactSplitListeners.add(listener);
  return () => liveExactSplitListeners.delete(listener);
}
