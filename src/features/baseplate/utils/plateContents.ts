import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import type { BaseplateTiling } from '@/features/baseplate/types/tiling';
import { countConnectorKeys } from '@/features/baseplate/utils/connectorKeys';

export interface PlateContents {
  readonly pieces: number;
  readonly stacks: number;
  readonly keys: number;
  readonly clips: number;
  readonly strips: number;
}

/** How many of each part `buildBaseplateExportPieces` gives for a split plate. */
export function plateContents(
  tiling: BaseplateTiling,
  params: ResolvedBaseplateParams,
  stacks: { readonly count: number; readonly copies: number } | null
): PlateContents {
  const sets = stacks ? Math.max(1, Math.floor(stacks.copies)) : 1;
  const connectors = countConnectorKeys(tiling, params) * sets;
  const isClip = params.connectorStyle === 'snapClip';
  return {
    pieces: stacks ? 0 : tiling.pieces.length,
    stacks: stacks?.count ?? 0,
    keys: isClip ? 0 : connectors,
    clips: isClip ? connectors : 0,
    strips: params.detachMargins ? tiling.margins.length * sets : 0,
  };
}
