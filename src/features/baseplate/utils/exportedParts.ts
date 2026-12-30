import type { BaseplateTiling, MarginPiece } from '@/features/baseplate/types/tiling';
import { countConnectorKeys, countOuterSlotKeys } from '@/features/baseplate/utils/connectorKeys';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';

type ExportScope = 'split' | 'whole' | 'strips';

interface ExtraParts {
  readonly strips: readonly MarginPiece[];
  readonly seamKeys: number;
  readonly outerKeys: number;
}

export function extraParts(
  tiling: BaseplateTiling,
  params: ResolvedBaseplateParams,
  scope: ExportScope
): ExtraParts {
  const seams = scope === 'split' ? tiling : { ...tiling, pieces: [] };
  return {
    strips: params.detachMargins ? tiling.margins : [],
    seamKeys: countConnectorKeys(seams, params),
    outerKeys: scope === 'whole' ? countOuterSlotKeys(params) : 0,
  };
}

export function isZipDownload(fileCount: number, hasGuide: boolean): boolean {
  return fileCount > 1 || hasGuide;
}

export function exportsAsZip(plate: {
  readonly tiling: BaseplateTiling;
  readonly params: ResolvedBaseplateParams;
  readonly split: boolean;
  readonly stacks: number;
}): boolean {
  if (plate.split) return isZipDownload(plate.tiling.pieces.length, true);
  const { strips, seamKeys, outerKeys } = extraParts(plate.tiling, plate.params, 'whole');
  const keyFiles = seamKeys + outerKeys > 0 ? 1 : 0;
  return isZipDownload(Math.max(1, plate.stacks) + keyFiles + strips.length, false);
}
