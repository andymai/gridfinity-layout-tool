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
import { exportLabelPlates } from '@/features/generation/worker/generators/labelPlateBuilder';
import { exportSplitBin } from '@/features/generation/worker/generators/splitBinBuilder';
import { isWasmTrap } from '@/shared/generation/wasmTrap';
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
      return { ...(await exportBin(params, format)), format };
    },
    exportCombined: async (params, format, options) => {
      await designFonts(params);
      return exportCombinedPieces({
        params,
        format,
        tolerance: options?.tolerance,
        angularTolerance: options?.angularTolerance,
        separatePieces: options?.separatePieces,
        bedFit: options?.bedFit,
        only: options?.only,
      });
    },
    exportSplitBin: async (params, cutPlanesX, cutPlanesY, options) => {
      await designFonts(params);
      return exportSplitBin(
        params,
        cutPlanesX,
        cutPlanesY,
        options?.tolerance,
        options?.angularTolerance,
        options?.splitConnectorConfig,
        options?.format
      );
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

export interface WatchedBridge {
  readonly bridge: LayoutExportBridge;
  /** Throws the first trap, after an export whose fallbacks caught it. */
  readonly rethrow: () => void;
}

/**
 * The layout export keeps a good archive when a label sheet or the baseplate fails, so a
 * trap there never reaches `queued`, which replaces the kernel. This keeps the first trap,
 * refuses each later call on the broken heap, and lets the caller raise the trap after.
 */
export function watchTraps(bridge: LayoutExportBridge): WatchedBridge {
  let trap: Error | null = null;
  const guard =
    <Args extends unknown[], Result>(call: (...args: Args) => Promise<Result>) =>
    async (...args: Args): Promise<Result> => {
      if (trap !== null) throw trap;
      try {
        return await call(...args);
      } catch (e) {
        if (isWasmTrap(e)) trap ??= new Error('The kernel trapped.', { cause: e });
        throw e;
      }
    };
  return {
    bridge: {
      exportBin: guard(bridge.exportBin.bind(bridge)),
      exportCombined: guard(bridge.exportCombined.bind(bridge)),
      exportItem: guard(bridge.exportItem.bind(bridge)),
      exportLabelPlates: guard(bridge.exportLabelPlates.bind(bridge)),
      exportSplitBin: guard(bridge.exportSplitBin.bind(bridge)),
      exportBaseplate: guard(bridge.exportBaseplate.bind(bridge)),
      exportMargin: guard(bridge.exportMargin.bind(bridge)),
      exportConnectorKey: guard(bridge.exportConnectorKey.bind(bridge)),
    },
    rethrow: () => {
      if (trap !== null) throw trap;
    },
  };
}
