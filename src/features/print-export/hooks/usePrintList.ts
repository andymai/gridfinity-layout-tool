/**
 * Central hook for print list functionality.
 * Encapsulates data generation, filtering, sorting, grouping, and selection.
 */

import { useMemo, useState, useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore, useSettingsStore } from '@/core/store';
import { useSelectionStore } from '@/core/store/selection';
import { calcMaxGridUnits } from '@/core/constants';
import { batch } from '@/core/cqrs';
import { isErr } from '@/core/result';
import { useMutations } from '@/shared/contexts';
import { generateEnhancedPrintList } from '@/features/print-export/utils/split';
import type { PrintSplitFit } from '@/features/print-export/utils/split';
import { resolveBinOverhang } from '@/shared/utils/drawerMargin';
import { placedSlant } from '@/shared/utils/placedSlant';
import { placementCaption } from '@/shared/utils/placedCaption';
import { effectiveGridUnitMmY } from '@/core/types';
import {
  applyFiltersAndSort,
  groupByCategory,
} from '@/features/print-export/utils/printListOperations';
import {
  calcFilamentCost,
  calcSpoolCount,
  calcSpoolPercentage,
  calcPrintTimeHours,
  estimatePrintJobs,
  DEFAULT_METERS_PER_KG,
} from '@/features/print-export/utils/printEstimates';
import type {
  EnhancedPrintRow,
  PrintListGroup,
  PrintListFilters,
  PrintListSortKey,
  PrintListConfig,
  CategoryId,
} from '@/core/types';
import { categoryId as toCategoryId } from '@/core/types';
import { useLabelPlateCounts } from '@/shared/hooks/useLabelPlateCounts';
import { useLinkedDesignOverhangs } from '@/shared/hooks/useLinkedDesignOverhangs';
import { useLinkedDesignKinds } from '@/shared/hooks/useLinkedDesignKinds';
import { useLinkedDesignsKeptWhole } from '@/shared/hooks/useLinkedDesignsKeptWhole';
import { useLinkedDesignSplitGrids } from '@/shared/hooks/useLinkedDesignSplitGrids';
import { placedBinSplitGrid } from '@/shared/utils/splitFootCells';
import { labelPlateWidthLabel } from '@/shared/constants/labelPlates';
import { useTranslation } from '@/i18n';
import { costPerKg } from '@/shared/printSettings/currency';

const DEFAULT_FILTERS: PrintListFilters = {
  hiddenCategoryIds: new Set<CategoryId>(),
  sortKey: 'default',
  sortOrder: 'desc',
  groupByCategory: false,
};

export interface UsePrintListReturn {
  // Data
  rows: EnhancedPrintRow[];
  groupedRows: PrintListGroup[] | null;

  // Aggregates
  totalBins: number;
  binsToPrint: number;
  totalPieces: number;
  totalFilament: number;
  totalCost: number;
  totalPrintTimeHours: number;
  spoolEstimate: number;
  spoolPercentage: number;
  hasAnySplits: boolean;
  totalLabelPlates: number;
  /** Preformatted width breakdown, e.g. "8× 1U, 4× 2U". Empty when no plates. */
  labelPlateWidthSummary: string;

  // Filter/sort state
  filters: PrintListFilters;
  setSort: (key: PrintListSortKey) => void;
  toggleSortOrder: () => void;
  toggleCategoryVisibility: (categoryId: string) => void;
  toggleGroupByCategory: () => void;
  resetFilters: () => void;

  config: PrintListConfig;
  setFilamentCostPerKg: (cost: number) => void;

  selectBinsByRow: (row: EnhancedPrintRow) => void;
  togglePrinted: (row: EnhancedPrintRow) => void;

  // Categories (for filter UI)
  categories: { id: string; name: string; color: string }[];
}

export function usePrintList(): UsePrintListReturn {
  const t = useTranslation();
  const [filters, setFilters] = useState(DEFAULT_FILTERS);

  const printSettings = useSettingsStore((s) => s.settings.printSettings);
  const appSplitMode = useSettingsStore((s) => s.settings.splitMode);

  // Derive config from global print settings
  const [configOverrides, setConfigOverrides] = useState<Partial<PrintListConfig>>({});
  const config: PrintListConfig = useMemo(
    () => ({
      filamentCostPerKg: configOverrides.filamentCostPerKg ?? costPerKg(printSettings),
      metersPerKg: configOverrides.metersPerKg ?? DEFAULT_METERS_PER_KG,
    }),
    [printSettings, configOverrides]
  );

  const { layout } = useLayoutStore(
    useShallow((state) => ({
      layout: state.layout,
    }))
  );

  const setSelectedBins = useSelectionStore((state) => state.setSelectedBins);
  const { updateBin } = useMutations();

  // Bed capacity in whole grid units, for the per-plate job estimate below.
  // NOT the split limit — that is per bin, because an overhang is charged
  // against the bed before the capacity is derived (see `splitFit`).
  const maxGridUnits = calcMaxGridUnits(
    layout.printBedSize,
    layout.gridUnitMm,
    layout.printBedDepth
  );

  // The bed in mm plus the same per-bin overhang the exporter resolves, so the
  // listed pieces are the pieces the export actually writes. Memoized on
  // primitives: `baseRows` keys off this object, and a fresh identity every
  // render would rebuild the whole list on every render.
  const designOverhangs = useLinkedDesignOverhangs();
  const designKinds = useLinkedDesignKinds();
  const designsKeptWhole = useLinkedDesignsKeptWhole();
  const designSplitGrids = useLinkedDesignSplitGrids();
  const gridUnitMmY = effectiveGridUnitMmY(layout);
  const { printBedSize, printBedDepth, gridUnitMm, baseplateParams } = layout;
  const { drawer: layoutDrawer, heightUnitMm, lowProfileBase } = layout;
  const drawerWidth = layout.drawer.width;
  const drawerDepth = layout.drawer.depth;
  const splitFit = useMemo(
    (): PrintSplitFit => ({
      bedWidthMm: printBedSize,
      bedDepthMm: printBedDepth ?? printBedSize,
      gridUnitMm,
      gridUnitMmY,
      // A placed bin's own overhang wins; the design's is the fallback tier
      // `resolveBinOverhang` leaves to its caller.
      overhangFor: (bin) => {
        const linkedId = bin.linkedDesignId;
        const linkedKind = linkedId === undefined ? undefined : designKinds.get(linkedId);
        const drawer = { width: drawerWidth, depth: drawerDepth };
        const placement = { drawer, baseplateParams, heightUnitMm, lowProfileBase };
        return (
          resolveBinOverhang(bin, placement, linkedKind) ??
          (linkedId === undefined ? undefined : designOverhangs.get(linkedId))
        );
      },
      // `placedSlant` reads the same registry `designOverhangs` follows, so a
      // re-saved design's slant refreshes this through that dependency.
      slantFor: (bin) =>
        placedSlant(bin, {
          drawer: layoutDrawer,
          baseplateParams,
          gridUnitMm,
          gridUnitMmY,
          heightUnitMm,
          lowProfileBase,
        }),
      splitsFor: (bin) =>
        bin.linkedDesignId === undefined || !designsKeptWhole.has(bin.linkedDesignId),
      splitGridFor: (bin) => placedBinSplitGrid(bin, designSplitGrids, layoutDrawer),
      appSplitMode,
    }),
    [
      printBedSize,
      printBedDepth,
      gridUnitMm,
      gridUnitMmY,
      drawerWidth,
      drawerDepth,
      layoutDrawer,
      heightUnitMm,
      lowProfileBase,
      baseplateParams,
      designOverhangs,
      designKinds,
      designsKeptWhole,
      designSplitGrids,
      appSplitMode,
    ]
  );

  // Base enhanced rows (memoized - expensive operation)
  const baseRows = useMemo(
    () =>
      generateEnhancedPrintList(layout.bins, splitFit, printSettings, config, {
        gridUnitMm: layout.gridUnitMm,
        heightUnitMm: layout.heightUnitMm,
      }),
    [layout.bins, splitFit, printSettings, config, layout.gridUnitMm, layout.heightUnitMm]
  );

  // Label facts per linked bin (async design loads; rows gain them as the
  // designs resolve): swappable plate counts, and whether the tabs will print
  // with nothing on them.
  const labelInfos = useLabelPlateCounts(layout.bins);
  const platedRows = useMemo(() => {
    if (labelInfos.size === 0) return baseRows;
    return baseRows.map((row) => {
      // A row's bins share one design and label, but can stand where they need other plates.
      const infos = row.binIds.flatMap((id) => labelInfos.get(id) ?? []);
      const plateSets = infos.flatMap(({ plateSet }) => plateSet ?? []);
      const caption = placementCaption(row.labels[0] ?? '');
      const hasBlankTabs = infos.some(
        ({ tabsWithoutText, blankCaptionTakesBinLabel, binLabelFits }) =>
          tabsWithoutText &&
          !(blankCaptionTakesBinLabel && caption !== null && (binLabelFits?.(caption) ?? true))
      );
      return {
        ...row,
        ...(plateSets.length > 0
          ? { labelPlateCount: plateSets.reduce((sum, { perBin }) => sum + perBin, 0) }
          : {}),
        ...(hasBlankTabs ? { labelTabsWithoutText: true } : {}),
      };
    });
  }, [baseRows, labelInfos]);

  const markedRows = useMemo(() => {
    const printedIds = new Set(layout.bins.filter((b) => b.printed === true).map((b) => b.id));
    if (printedIds.size === 0) return platedRows;
    return platedRows.map((row) => ({
      ...row,
      printedCount: row.binIds.filter((id) => printedIds.has(id)).length,
    }));
  }, [platedRows, layout.bins]);

  // Filtered and sorted rows
  const rows = useMemo(
    () =>
      applyFiltersAndSort(
        markedRows,
        filters.hiddenCategoryIds,
        filters.sortKey,
        filters.sortOrder
      ),
    [markedRows, filters.hiddenCategoryIds, filters.sortKey, filters.sortOrder]
  );

  // Grouped rows (only computed when grouping is enabled)
  const groupedRows = useMemo(() => {
    if (!filters.groupByCategory) return null;
    return groupByCategory(rows, layout.categories, t('print.uncategorized'));
  }, [rows, filters.groupByCategory, layout.categories, t]);

  // Compute all aggregates in a single memo to reduce memoization overhead
  const aggregates = useMemo(() => {
    const totalBins = rows.reduce((sum, r) => sum + r.binCount, 0);
    const binsToPrint = totalBins - rows.reduce((sum, r) => sum + (r.printedCount ?? 0), 0);
    const totalPieces = rows.reduce((sum, r) => sum + r.totalPieces, 0);
    const totalFilament = Math.round(rows.reduce((sum, r) => sum + r.filament, 0) * 10) / 10;
    const hasAnySplits = rows.some((r) => r.needsSplit);

    // Overhead is per-plate, not per distinct bin type. Estimate plate count
    // from total bin footprint vs. how many grid cells fit on the bed.
    const totalFootprintUnits = rows.reduce((sum, r) => sum + r.area * r.binCount, 0);
    const bedCapacityUnits = maxGridUnits.width * maxGridUnits.depth;
    const numPrintJobs = estimatePrintJobs(totalFootprintUnits, bedCapacityUnits);

    const totalLabelPlates = rows.reduce((sum, r) => sum + (r.labelPlateCount ?? 0), 0);
    const plateWidthCounts = new Map<number, number>();
    for (const id of rows.flatMap((r) => r.binIds)) {
      for (const u of labelInfos.get(id)?.plateSet?.widthsU ?? []) {
        plateWidthCounts.set(u, (plateWidthCounts.get(u) ?? 0) + 1);
      }
    }
    const labelPlateWidthSummary = [...plateWidthCounts.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([u, n]) => `${n}× ${labelPlateWidthLabel(u)}`)
      .join(', ');

    return {
      totalBins,
      binsToPrint,
      totalPieces,
      totalFilament,
      totalCost: calcFilamentCost(totalFilament, config.filamentCostPerKg, config.metersPerKg),
      totalPrintTimeHours: calcPrintTimeHours(totalFilament, numPrintJobs, printSettings),
      spoolEstimate: calcSpoolCount(totalFilament, config.metersPerKg),
      spoolPercentage: calcSpoolPercentage(totalFilament, config.metersPerKg),
      hasAnySplits,
      totalLabelPlates,
      labelPlateWidthSummary,
    };
  }, [
    rows,
    labelInfos,
    config.filamentCostPerKg,
    config.metersPerKg,
    printSettings,
    maxGridUnits.width,
    maxGridUnits.depth,
  ]);

  const setSort = useCallback((key: PrintListSortKey) => {
    setFilters((f) => ({
      ...f,
      sortKey: key,
      // Toggle order if same key clicked again
      sortOrder: f.sortKey === key && f.sortOrder === 'desc' ? 'asc' : 'desc',
    }));
  }, []);

  const toggleSortOrder = useCallback(() => {
    setFilters((f) => ({ ...f, sortOrder: f.sortOrder === 'asc' ? 'desc' : 'asc' }));
  }, []);

  const toggleCategoryVisibility = useCallback((rawCategoryId: string) => {
    const catId: CategoryId = toCategoryId(rawCategoryId);
    setFilters((f) => {
      const next = new Set(f.hiddenCategoryIds);
      if (next.has(catId)) {
        next.delete(catId);
      } else {
        next.add(catId);
      }
      return { ...f, hiddenCategoryIds: next };
    });
  }, []);

  const toggleGroupByCategory = useCallback(() => {
    setFilters((f) => ({ ...f, groupByCategory: !f.groupByCategory }));
  }, []);

  const resetFilters = useCallback(() => {
    setFilters(DEFAULT_FILTERS);
  }, []);

  const setFilamentCostPerKg = useCallback((cost: number) => {
    setConfigOverrides((c) => ({ ...c, filamentCostPerKg: Math.max(0, cost) }));
  }, []);

  const selectBinsByRow = useCallback(
    (row: EnhancedPrintRow) => {
      setSelectedBins(row.binIds);
    },
    [setSelectedBins]
  );

  const togglePrinted = useCallback(
    (row: EnhancedPrintRow) => {
      const printed = (row.printedCount ?? 0) < row.binCount;
      const ids = new Set(row.binIds);
      const changing = layout.bins.filter((b) => ids.has(b.id) && (b.printed === true) !== printed);
      batch(() => {
        for (const bin of changing) {
          if (isErr(updateBin(bin.id, { printed }))) break;
        }
      });
    },
    [layout.bins, updateBin]
  );

  return {
    rows,
    groupedRows,
    ...aggregates,
    filters,
    setSort,
    toggleSortOrder,
    toggleCategoryVisibility,
    toggleGroupByCategory,
    resetFilters,
    config,
    setFilamentCostPerKg,
    selectBinsByRow,
    togglePrinted,
    categories: layout.categories,
  };
}
