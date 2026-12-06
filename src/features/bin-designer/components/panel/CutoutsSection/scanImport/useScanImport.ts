/**
 * Store hook that commits scanned outline specs as cutouts.
 *
 * Mirrors the SVG-import store wiring: each spec is hydrated and added inside a
 * single undo transaction. Kept separate from parsing/scaling (scanIngest) so
 * the geometry is testable without the store.
 */

import { useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDesignerStore, remainingCutoutCapacity } from '@/features/bin-designer/store';
import { specToCutout, DEFAULT_CUT_DEPTH } from '../svgImport/specToCutout';
import type { ParsedCutoutSpec } from '../svgImport/types';
import { byDescendingArea } from '../importStackOrder';
import { generateUUID } from '@/shared/utils/uuid';
import { packIntoBin } from '../packIntoBin';
import { landingNeighbours, planScanLanding, withScanFit } from './scanLanding';
import { prepareScanCutouts } from './scanOutline';

export interface UseScanImportReturn {
  /**
   * Hydrate and add scan specs as cutouts in one undo transaction. Returns the
   * count added. `pack` lays every cutout out on the floor afterwards, growing
   * the bin to fit, for a phone, which has no editor to place them in. `grow`
   * grows the bin for a scan that does not fit; left out, the editor's own
   * setting decides.
   */
  readonly addScanCutouts: (
    specs: readonly ParsedCutoutSpec[],
    cutDepth?: number,
    options?: { readonly pack?: boolean; readonly grow?: boolean }
  ) => number;
}

export function useScanImport(): UseScanImportReturn {
  const {
    addCutout,
    setParams,
    updateCutoutsBatch,
    startTransaction,
    commitTransaction,
    queueDepthPrompt,
  } = useDesignerStore(
    useShallow((s) => ({
      addCutout: s.addCutout,
      setParams: s.setParams,
      updateCutoutsBatch: s.updateCutoutsBatch,
      startTransaction: s.startTransaction,
      commitTransaction: s.commitTransaction,
      queueDepthPrompt: s.queueDepthPrompt,
    }))
  );

  const addScanCutouts = useCallback(
    (
      specs: readonly ParsedCutoutSpec[],
      cutDepth: number = DEFAULT_CUT_DEPTH,
      { pack = false, grow }: { readonly pack?: boolean; readonly grow?: boolean } = {}
    ): number => {
      // Checked before the history push, the same rule the store's own batch
      // paths state: a batch that cannot land a single shape must not spend an
      // undo slot or bump the generation epoch for unchanged geometry.
      const { ui, params } = useDesignerStore.getState();
      if (remainingCutoutCapacity(ui.cutoutTarget, params.lid.cutouts) < 1) return 0;

      const addedIds: string[] = [];
      startTransaction();
      try {
        if (pack) {
          // Packed tools are laid out one by one, so they get no container.
          const traced = byDescendingArea(specs).map((spec) =>
            specToCutout(spec, { cutDepth, idFactory: generateUUID })
          );
          const cutouts = prepareScanCutouts(traced, {
            finish: (cutout) => withScanFit(cutout, cutDepth),
          });
          for (const cutout of cutouts) {
            if (addCutout(cutout)) addedIds.push(cutout.id);
          }
          const after = useDesignerStore.getState();
          const packing = packIntoBin(after.params, after.ui.halfGridMode);
          if (packing.size) setParams(packing.size);
          updateCutoutsBatch(new Map(Object.entries(packing.placements)));
        } else {
          const landing = planScanLanding(params, specs, {
            cutDepth,
            grow: grow ?? ui.growBinForScan,
            halfGridMode: ui.halfGridMode,
            beside: landingNeighbours(params, ui.cutoutTarget),
          });
          if (landing.size) setParams(landing.size);
          for (const cutout of landing.cutouts) {
            if (addCutout(cutout)) addedIds.push(cutout.id);
          }
        }
      } finally {
        commitTransaction();
      }
      // A traced outline says nothing about how thick the tool is. A lid plate
      // is cut clean through, so only a bin has a depth to ask for.
      if (ui.cutoutTarget === 'bin') queueDepthPrompt(addedIds);
      const added = addedIds.length;

      // The count STORED, not the count asked for. The scan entry point is
      // hidden while the lid is the target, so nothing refuses today, but a
      // caller that toasts this number must not be the thing that has to
      // remember why it happened to be right.
      return added;
    },
    [
      addCutout,
      setParams,
      updateCutoutsBatch,
      startTransaction,
      commitTransaction,
      queueDepthPrompt,
    ]
  );

  return { addScanCutouts };
}
