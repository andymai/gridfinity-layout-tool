/**
 * Quick export hook for exporting linked designs to STL.
 *
 * Acquires the shared bridge via BridgeManager for export and releases it when done.
 * Shows loading state during the process.
 */

import { useCallback, useState } from 'react';
import type { Bin, DesignId } from '@/core/types';
import { bridgeManager } from '@/shared/generation/bridge';
import { captureExportFailure } from '@/shared/generation/captureExportFailure';
import { FORMAT_MIME_TYPES } from '@/shared/generation/exportUtils';
import { deliverExport } from '@/shared/exportDestination/deliverExport';
import { primeExportFolder } from '@/shared/exportDestination/exportFolder';
import { hasMeshFault } from '@/shared/generation/meshFault';
import { withSocketNozzle } from '@/shared/generation/socketNozzle';
import { packagePiecesAsZip } from '@/shared/generation/zipExport';
import { binBedFit, binNeedsSplit, wholeBinPartsBedFit } from '@/shared/utils/binSplitFit';
import { pairPartner } from '@/shared/utils/binPairs';
import { placedBinExport } from '@/shared/utils/placedBinExport';
import { floorTextBinName } from '@/shared/utils/placedCaption';
import { binSplitCuts } from '@/shared/utils/splitFootCells';
import { useLayoutStore } from '@/core/store/layout';
import {
  exportSplitParts,
  generateFileName,
  loadDesign,
  placedFileName,
  placedBuildProblem,
} from '@/features/bin-designer';
import type { PlacedBuildProblem } from '@/features/bin-designer';
import { assemblyDescriptor } from '@/shared/items/assembly/descriptor';
import { useSettingsStore, useToastStore } from '@/core/store';
import { isOk } from '@/core/result';
import { useTranslation } from '@/i18n';
import type { Translations } from '@/i18n';

const PROBLEM_MESSAGES: Readonly<Record<PlacedBuildProblem, keyof Translations>> = {
  compartments: 'designLinking.toast.exportTooSmall',
  feet: 'designLinking.toast.exportTooNarrow',
  height: 'designLinking.toast.exportTooShort',
};

interface UseQuickExportReturn {
  /** Whether an export is currently in progress */
  readonly isExporting: boolean;
  /** Export a design to STL as `bin` prints it, and trigger download */
  readonly exportToSTL: (id: DesignId, designName: string, bin: Bin) => Promise<void>;
}

/**
 * Hook for quick STL export from the inspector.
 * Loads design from storage and uses the shared bridge for generation.
 */
export function useQuickExport(): UseQuickExportReturn {
  const t = useTranslation();
  const addToast = useToastStore((s) => s.addToast);
  const [isExporting, setIsExporting] = useState(false);

  const exportToSTL = useCallback(
    async (id: DesignId, designName: string, selected: Bin) => {
      primeExportFolder();
      if (isExporting) return;

      setIsExporting(true);
      // Read before any await: the export must match the settings it began under.
      const { layout } = useLayoutStore.getState();
      // A handle rest prints with its block, as the block stands.
      const bin = (selected.pairRole === 'rest' && pairPartner(selected, layout.bins)) || selected;
      const { printSettings, splitMode } = useSettingsStore.getState().settings;
      const { nozzleSizeMm } = printSettings;
      let startingEngine = false;

      try {
        const designResult = await loadDesign(id);
        if (!isOk(designResult)) {
          addToast({
            message: t('designLinking.toast.exportFailed'),
            type: 'error',
            duration: 4000,
          });
          return;
        }
        const design = designResult.value;
        const assembly =
          design.structure?.kind === 'assembly' && design.envelope
            ? { envelope: design.envelope, structure: design.structure }
            : null;
        if (!design.params && !assembly) return;
        const placed = design.params && placedBinExport(bin, design.params, layout);
        const problem = placed ? placedBuildProblem(placed.params) : null;
        if (problem !== null) {
          addToast({
            message: t(PROBLEM_MESSAGES[problem]),
            type: 'error',
            duration: 6000,
          });
          return;
        }

        startingEngine = true;
        const bridge = await bridgeManager.acquire();
        startingEngine = false;
        try {
          let pieces: readonly { data: ArrayBuffer; label: string }[];
          let fileName: string;
          let zipSuffix = '';
          let floorTextOmitted = false;
          if (placed) {
            // Combined, so the lid, dividers and detachable feet ship with the
            // body as they do from the designer.
            const params = withSocketNozzle(placed.params, nozzleSizeMm);
            const { printBedSize: widthMm, printBedDepth: depthMm = widthMm } = layout;
            const fit = binBedFit(params, widthMm, depthMm);
            if (binNeedsSplit(params, fit)) {
              const cuts = binSplitCuts(params, fit.chunk, splitMode);
              const split = { ...cuts, printBed: { widthMm, depthMm } };
              const parts = await exportSplitParts(bridge, params, split, nozzleSizeMm, 'stl');
              pieces = [...parts.binPieces, ...parts.companionPieces];
              floorTextOmitted = parts.floorTextOmitted === true;
              zipSuffix = '_split';
            } else {
              const bedFit = wholeBinPartsBedFit(params, nozzleSizeMm, widthMm, depthMm);
              const combined = await bridge.exportCombined(params, 'stl', { bedFit });
              pieces = combined.pieces;
              floorTextOmitted = combined.floorTextOmitted === true;
            }
            fileName = placedFileName(
              generateFileName(
                placed.params,
                'stl',
                design.exportFileNameConfig ?? 'descriptive',
                design.name
              ),
              placed,
              { ...bin, layer: layout.layers.findIndex(({ id }) => id === bin.layerId) + 1 }
            );
          } else if (assembly) {
            pieces = [{ data: (await bridge.exportItem(assembly, 'stl')).data, label: 'item' }];
            fileName = `${assemblyDescriptor.exportFileName(assembly.envelope, assembly.structure)}.stl`;
          } else {
            return;
          }

          const single = pieces.length === 1;
          const baseName = fileName.replace(/\.stl$/, '');
          const file = single
            ? new Blob([pieces[0].data], { type: FORMAT_MIME_TYPES.stl })
            : packagePiecesAsZip(pieces, baseName, '.stl');
          const key = `quick-export-${bin.id}`;
          const deliver = (): void => {
            void deliverExport(file, single ? fileName : `${baseName}${zipSuffix}.zip`);
            const exported = t('designLinking.toast.exported', { name: designName });
            if (placed && floorTextOmitted) {
              const names = floorTextBinName(placed.params, bin.label, designName);
              const message = `${t('layoutExport.floorTextOmitted', { names })} ${exported}`;
              addToast({ message, type: 'info', duration: 0, key });
              return;
            }
            addToast({ message: exported, type: 'success', duration: 3000, key });
          };

          if (placed && pieces.some(({ data }) => hasMeshFault(data))) {
            addToast({
              message: `${designName}: ${t('binDesigner.export.meshFault.body')}`,
              type: 'error',
              duration: 0,
              key,
              action: {
                label: t('export.downloadAnyway'),
                onClick: () => {
                  primeExportFolder();
                  deliver();
                },
              },
            });
            return;
          }
          deliver();
        } finally {
          bridgeManager.release();
        }
      } catch (error) {
        captureExportFailure(error, {
          source: startingEngine ? 'quick_export_engine_start' : 'quick_export',
          export_format: 'stl',
        });
        addToast({
          message: t('designLinking.toast.exportFailed'),
          type: 'error',
          duration: 4000,
        });
      } finally {
        setIsExporting(false);
      }
    },
    [isExporting, addToast, t]
  );

  return {
    isExporting,
    exportToSTL,
  };
}
