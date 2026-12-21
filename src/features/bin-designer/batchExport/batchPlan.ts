import type { BinParams, ExportFileFormat } from '@/shared/types/bin';
import type { GridfinityItem, ItemStructure } from '@/shared/types/item';
import { hasMeshImprints } from '@/shared/generation/meshAsset';
import type { MeshAssetEntry } from '@/shared/generation/meshAsset';
import { dedupeFileNames } from '@/shared/generation/dedupeFileNames';
import { binBedFit } from '@/shared/utils/binSplitFit';
import type { SplitMode } from '@/shared/utils/splitPositions';
import { planBinSplit } from '../utils/binSplitPlan';
import type { BinSplit } from '../utils/binSplitPlan';
import { sanitizeFileName } from '../utils/fileNaming';
import { placedBuildProblem } from '../utils/validation';
import type { PlacedBuildProblem } from '../utils/validation';

/** A bin and an imported mesh have a source of their own. */
type BatchItem = GridfinityItem & {
  readonly structure: Exclude<ItemStructure, { readonly kind: 'bin' | 'importedMesh' }>;
};

export type BatchSource =
  | { readonly kind: 'bin'; readonly params: BinParams }
  | { readonly kind: 'mesh'; readonly asset: MeshAssetEntry }
  | { readonly kind: 'item'; readonly item: BatchItem };

export interface BatchEntry {
  /** Two entries can share a name, so results name this. */
  readonly id: string;
  /** What the user calls it, for the progress and the errors. */
  readonly name: string;
  /** The file name without its extension. Two entries can ask for the same one. */
  readonly fileStem: string;
  /** Null for a design that did not load. */
  readonly source: BatchSource | null;
}

export interface BatchJob {
  readonly id: string;
  readonly name: string;
  readonly fileStem: string;
  readonly source: BatchSource;
  /** Null for a bin that prints whole. */
  readonly split: BinSplit | null;
}

/** `mesh` and `meshPocket`: STEP holds solids, and a mesh is none. */
export type BatchSkipReason = PlacedBuildProblem | 'missing' | 'mesh' | 'meshPocket';

export interface SkippedEntry {
  readonly id: string;
  readonly name: string;
  readonly reason: BatchSkipReason;
}

export interface BatchPlan {
  readonly jobs: readonly BatchJob[];
  readonly skipped: readonly SkippedEntry[];
}

export interface BatchPlanOptions {
  readonly format: ExportFileFormat;
  readonly printBed: BinSplit['printBed'];
  readonly splitMode: SplitMode;
}

function skipReason(source: BatchSource | null, format: ExportFileFormat): BatchSkipReason | null {
  if (source === null) return 'missing';
  if (source.kind === 'mesh') return format === 'step' ? 'mesh' : null;
  if (source.kind === 'item') return null;
  if (format === 'step' && hasMeshImprints(source.params)) return 'meshPocket';
  return placedBuildProblem(source.params);
}

/**
 * A stem is also the name of a folder. With the extension at its end it can
 * clash with the file of another model, and dots alone name a parent folder.
 */
function safeStem(stem: string, format: ExportFileFormat): string {
  const clean = sanitizeFileName(stem)
    .replace(new RegExp(`\\.${format}$`, 'i'), '')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  return clean || 'design';
}

/** Decides what an export of many models builds, and says why it leaves a model out. */
export function planBatchExport(
  entries: readonly BatchEntry[],
  { format, printBed, splitMode }: BatchPlanOptions
): BatchPlan {
  const kept: Omit<BatchJob, 'split'>[] = [];
  const skipped: SkippedEntry[] = [];
  for (const { id, name, fileStem, source } of entries) {
    const reason = skipReason(source, format);
    if (reason !== null) skipped.push({ id, name, reason });
    else if (source !== null) kept.push({ id, name, fileStem, source });
  }
  // With the extension on, or the helper takes the end of `gf_1.5x2x3` for one.
  const stems = dedupeFileNames(
    kept.map(({ fileStem }) => `${safeStem(fileStem, format)}.${format}`)
  ).map((name) => name.slice(0, -(format.length + 1)));
  const jobs = kept.map(({ id, name, source }, i) => ({
    id,
    name,
    fileStem: stems[i],
    source,
    split:
      source.kind === 'bin'
        ? planBinSplit(
            source.params,
            binBedFit(source.params, printBed.widthMm, printBed.depthMm),
            printBed,
            splitMode
          )
        : null,
  }));
  return { jobs, skipped };
}
