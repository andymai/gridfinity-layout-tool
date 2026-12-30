/**
 * The worker's exports, run in this process for the server's print files. The
 * callers run them one at a time, as the app's bridge has one export slot.
 */

import { exportBin } from '@/features/generation/worker/generators/binExporter';
import {
  exportBaseplate,
  exportConnectorKey,
} from '@/features/generation/worker/generators/baseplateGenerator';
import { exportMargin } from '@/features/generation/worker/generators/baseplateMargin';
import { exportCombinedPieces } from '@/features/generation/worker/generators/combinedExport';
import { floorTextReport } from '@/features/generation/worker/generators/floorTextReport';
import { exportLabelPlates } from '@/features/generation/worker/generators/labelPlateBuilder';
import { exportSplitBin } from '@/features/generation/worker/generators/splitBinBuilder';
import type { LayoutExportBridge } from '@/shell/layoutExport/exportLayoutFiles';
import type { BinParams, TextFontFamily } from '@/shared/types/bin';
import { collectTextFontFamilies } from '@/shared/utils/textFonts';

/** Loads the fonts that a design's text or a label plate uses before its export. */
export type EnsureFonts = (families: readonly TextFontFamily[]) => Promise<void>;

export function inProcessBridge(ensureFonts: EnsureFonts): LayoutExportBridge {
  const designFonts = (params: BinParams): Promise<void> =>
    ensureFonts([...new Set(collectTextFontFamilies(params))]);
  return {
    exportBin: async (params, format) => {
      await designFonts(params);
      return { ...(await exportBin(params, format)), format, ...floorTextReport(params) };
    },
    exportCombined: async (params, format, options) => {
      await designFonts(params);
      const result = await exportCombinedPieces({
        params,
        format,
        tolerance: options?.tolerance,
        angularTolerance: options?.angularTolerance,
        separatePieces: options?.separatePieces,
        bedFit: options?.bedFit,
        only: options?.only,
      });
      return { ...result, ...floorTextReport(params) };
    },
    exportSplitBin: async (params, cutPlanesX, cutPlanesY, options) => {
      await designFonts(params);
      const result = await exportSplitBin(
        params,
        cutPlanesX,
        cutPlanesY,
        options?.tolerance,
        options?.angularTolerance,
        options?.splitConnectorConfig,
        options?.format
      );
      return { ...result, ...floorTextReport(params) };
    },
    exportLabelPlates: async (plates, options, format) => {
      await ensureFonts([options.textDefaults.font]);
      return { ...(await exportLabelPlates(plates, options, format)), format };
    },
    exportItem: () => Promise.reject(new Error('The server does not make assemblies.')),
    exportBaseplate: async (params, format, options) => ({
      ...(await exportBaseplate(params, format, options?.tolerance, options?.angularTolerance)),
      format,
    }),
    exportMargin: async (params, margin, format, options) => ({
      ...(await exportMargin(
        params,
        margin,
        format,
        options?.tolerance,
        options?.angularTolerance
      )),
      format,
    }),
    exportConnectorKey: async (params, format, options) => ({
      ...(await exportConnectorKey(params, format, options?.tolerance, options?.angularTolerance)),
      format,
    }),
  };
}
