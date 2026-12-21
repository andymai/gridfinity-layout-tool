import type { ExportFormat, GenerationBridge } from '@/shared/generation/bridge';
import { hasDetachableFeet } from '@/shared/types/bin';
import type { BinParams } from '@/shared/types/bin';
import type { BinBedFit } from '@/shared/utils/binSplitFit';
import { shouldGenerateKnifeRest } from '@/shared/utils/knifeRestPlan';
import { shouldGenerateLid } from '@/shared/utils/lidCompatibility';
import { planSlantSupport } from '@/shared/utils/slantPlan';
import { slottedHasDividers } from '@/shared/utils/slotMath';
import { binSplitCuts } from '@/shared/utils/splitFootCells';
import type { SplitMode } from '@/shared/utils/splitPositions';
import { DEFAULT_SPLIT_CONNECTOR_CONFIG } from '../constants/defaults';
import type { SplitExportParts } from './binDownloadHelpers';

/** Printable companion parts (lid, dividers, feet, handle rest) a bin design ships beyond its body. */
export function binCompanions(params: BinParams): string[] {
  const companions: string[] = [];
  if (shouldGenerateLid(params)) companions.push('lid');
  // The simple path exports one body through `exportBin`, so a bin listing no
  // companion here ships without its feet.
  if (hasDetachableFeet(params.base)) companions.push('feet');
  // Same for a knife block's handle rest: a second solid the body-only path
  // cannot produce.
  if (shouldGenerateKnifeRest(params)) companions.push('knife-rest');
  if (planSlantSupport(params)) companions.push('slant-support');
  // Whether the tray exists needs the worker's dimensions, so a design that
  // asks for one takes the combined export, which leaves it out if not.
  if (params.slide.enabled) companions.push('slide-tray');
  if (params.style === 'slotted' && slottedHasDividers(params.slotConfig)) {
    companions.push('dividers');
  }
  return companions;
}

/** Cut planes for a bin too large to print in one piece. */
export interface BinSplit {
  readonly cutPlanesX: number[];
  readonly cutPlanesY: number[];
  readonly totalPieceCount: number;
  /** The bed the bin is split for, so a removable divider is cut to fit too. */
  readonly printBed: { readonly widthMm: number; readonly depthMm: number };
}

/**
 * Cut planes for `params` against the print bed, or null when the bin prints
 * whole. Mirrors the bin designer's `downloadSplit`, so a bin in a ZIP of many
 * arrives in the same pieces as it would alone.
 *
 * `fit` is `binBedFit` against that bed: it charges the bin's overhang and
 * reads the design's split switch.
 */
export function planBinSplit(
  params: BinParams,
  fit: BinBedFit,
  printBed: BinSplit['printBed'],
  appSplitMode: SplitMode
): BinSplit | null {
  const maxGrid = fit.chunk;
  if (params.width <= maxGrid.width && params.depth <= maxGrid.depth) return null;
  return { ...binSplitCuts(params, maxGrid, appSplitMode), printBed };
}

/**
 * Cuts a bin for the print bed. The split export writes the body only, so the
 * bin's other parts come from a second, combined export.
 */
export async function exportSplitParts(
  bridge: Pick<GenerationBridge, 'exportSplitBin' | 'exportCombined'>,
  params: BinParams,
  { cutPlanesX, cutPlanesY, printBed }: Omit<BinSplit, 'totalPieceCount'>,
  nozzleSizeMm: number,
  format: ExportFormat
): Promise<SplitExportParts> {
  const body = await bridge.exportSplitBin(params, cutPlanesX, cutPlanesY, {
    splitConnectorConfig: {
      ...(params.splitConnectors ?? DEFAULT_SPLIT_CONNECTOR_CONFIG),
      nozzleSizeMm,
    },
    format,
  });
  if (binCompanions(params).length === 0) return { binPieces: body.pieces, companionPieces: [] };

  // Without `separatePieces`, a STEP export is one compound with the body in it.
  const combined = await bridge.exportCombined(params, format, {
    separatePieces: true,
    bedFit: { printBed, nozzleSizeMm },
  });
  return {
    binPieces: body.pieces,
    companionPieces: combined.pieces.filter(({ label }) => label !== 'bin'),
    lidFaceGroups: combined.lidFaceGroups,
  };
}
