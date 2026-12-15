/**
 * Classifies the current stack-print job so the panel can warn when the user's
 * dimensions/gap would produce no real stacking (a single plate, an all-unique
 * split, or a build height that fits only one plate per tower) instead of
 * silently baking single-plate "towers".
 */

import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore } from '@/core/store/layout';
import { useSettingsStore } from '@/core/store/settings';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useBaseplatePageStore } from '../store/baseplatePageStore';
import { stackPrintStatusOf } from '../utils/plateWarnings';
import type { StackPrintStatus, PhysicalStack } from '../utils/stackPrint';

export interface StackPrintStatusInfo {
  readonly status: StackPrintStatus;
  readonly gapMm: number;
  readonly maxPrintHeightMm: number;
  readonly plan: readonly PhysicalStack[];
  readonly railCount: number;
}

export function useStackPrintStatus(gapMm: number): StackPrintStatusInfo {
  const { drawer, gridUnitMm, gridUnitMmY, lowProfileBase, printBedSize, printBedDepth, stored } =
    useLayoutStore(
      useShallow((s) => ({
        drawer: s.layout.drawer,
        gridUnitMm: s.layout.gridUnitMm,
        gridUnitMmY: s.layout.gridUnitMmY,
        lowProfileBase: s.layout.lowProfileBase,
        printBedSize: s.layout.printBedSize,
        printBedDepth: s.layout.printBedDepth,
        stored: s.layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS,
      }))
    );
  const nozzleSizeMm = useSettingsStore((s) => s.settings.printSettings.nozzleSizeMm);
  const maxPrintHeightMm = useSettingsStore((s) => s.settings.printSettings.maxPrintHeightMm);
  const tiling = useBaseplatePageStore((s) => s.tiling);

  const { status, plan } = useMemo(
    () =>
      stackPrintStatusOf({
        layout: { drawer, gridUnitMm, gridUnitMmY, lowProfileBase, printBedSize, printBedDepth },
        stored,
        tiling,
        nozzleSizeMm,
        maxPrintHeightMm,
        gapMm,
      }),
    [
      drawer,
      gridUnitMm,
      gridUnitMmY,
      lowProfileBase,
      printBedSize,
      printBedDepth,
      stored,
      tiling,
      nozzleSizeMm,
      maxPrintHeightMm,
      gapMm,
    ]
  );

  // Margins are emitted only when detachMargins resolves on, so the tiling
  // already gates the count.
  const railCount = tiling?.margins.length ?? 0;

  return { status, gapMm, maxPrintHeightMm, plan, railCount };
}
