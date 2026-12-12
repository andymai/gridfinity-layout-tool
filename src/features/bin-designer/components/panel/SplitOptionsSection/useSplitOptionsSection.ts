import { useMemo, useCallback } from 'react';
import { isSocketlessBase } from '@/features/bin-designer/types/base';
import { useShallow } from 'zustand/react/shallow';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useSettingsStore } from '@/core/store';
import { DEFAULT_SPLIT_CONNECTOR_CONFIG } from '@/features/bin-designer/constants/defaults';
import { binSplitCuts, resolveSplitMode } from '@/shared/utils/splitFootCells';
import type { SplitMode } from '@/shared/utils/splitPositions';
import { binBedFit } from '@/shared/utils/binSplitFit';
import { slantedBinFitsBed, slantedBinFitsOnlyDiagonally } from '@/shared/utils/slantPlan';
import { NOZZLE_BASELINE } from '@/shared/printSettings/connectorScaling';
import { useLayoutPrintBed } from '@/features/bin-designer/hooks/useLayoutPrintBed';

export type SplitAxis = 'width' | 'depth' | 'both';

/** The design's own split mode, or `'default'` to follow the app setting. */
export type SplitModeChoice = 'default' | SplitMode;

export function useSplitOptionsSection() {
  const {
    width,
    depth,
    base,
    splitConnectors,
    splitToFitBed,
    splitViewMode,
    setParam,
    setSplitToFitBed,
    setSplitViewMode,
  } = useDesignerStore(
    useShallow((s) => ({
      width: s.params.width,
      depth: s.params.depth,
      base: s.params.base,
      splitConnectors: s.params.splitConnectors,
      splitToFitBed: s.params.splitToFitBed !== false,
      splitViewMode: s.ui.splitViewMode,
      setParam: s.setParam,
      setSplitToFitBed: s.setSplitToFitBed,
      setSplitViewMode: s.setSplitViewMode,
    }))
  );

  const params = useDesignerStore((s) => s.params);
  const nozzleSizeMm = useSettingsStore((s) => s.settings.printSettings.nozzleSizeMm);
  const appSplitMode = useSettingsStore((s) => s.settings.splitMode);
  const { printBedSize, printBedDepth } = useLayoutPrintBed();

  // Uses the bin's actual grid unit rather than defaultGridUnitMm from settings,
  // and charges the bin's overhang against the bed: an overhang grows the outer
  // body in mm past its grid footprint, so a bin whose units fit can still be
  // far too wide to print.
  const bedFit = useMemo(
    () => binBedFit(params, printBedSize, printBedDepth),
    [params, printBedSize, printBedDepth]
  );
  const maxGrid = bedFit.chunk;
  const fitsDiagonally = useMemo(
    () => bedFit.diagonal || slantedBinFitsOnlyDiagonally(params, printBedSize, printBedDepth),
    [bedFit.diagonal, params, printBedSize, printBedDepth]
  );
  // A slanted bin never splits, so a lean too long for the bed has no remedy
  // here but a smaller angle or bin.
  const slantTooLarge = useMemo(
    () => !slantedBinFitsBed(params, printBedSize, printBedDepth),
    [params, printBedSize, printBedDepth]
  );

  const needsSplit = width > maxGrid.width || depth > maxGrid.depth;
  const keptWhole = bedFit.keptWhole;

  const cuts = useMemo(
    () => (needsSplit ? binSplitCuts(params, maxGrid, appSplitMode) : null),
    [appSplitMode, params, maxGrid, needsSplit]
  );
  const pieceCount = cuts?.totalPieceCount ?? 1;
  const gridLinesGaveWay = cuts?.gridLinesGaveWay ?? false;

  const splitAxis: SplitAxis = useMemo(() => {
    if (!needsSplit) return 'width';
    const splitW = width > maxGrid.width;
    const splitD = depth > maxGrid.depth;
    if (splitW && splitD) return 'both';
    if (splitD) return 'depth';
    return 'width';
  }, [needsSplit, width, depth, maxGrid.width, maxGrid.depth]);

  const config = splitConnectors ?? DEFAULT_SPLIT_CONNECTOR_CONFIG;

  // The alignment connector is a 45° floor scarf that needs a solid floor; a
  // lightweight base is shelled + hollow (cut planes land over the cup recesses),
  // so the worker force-disables it for lite bins. Surface that in the UI and
  // block the toggle so it doesn't look enabled-but-ignored. Wall connectors
  // live in the solid walls and stay available.
  const alignmentUnavailable = (base.lightweight || base.spacer) && !isSocketlessBase(base.style);

  const toggleEnabled = useCallback(() => {
    if (alignmentUnavailable) return;
    setParam('splitConnectors', { ...config, enabled: !config.enabled });
  }, [alignmentUnavailable, config, setParam]);

  const toggleWallConnector = useCallback(() => {
    const next = config.wallConnector === 'key' ? 'none' : 'key';
    setParam('splitConnectors', { ...config, wallConnector: next });
  }, [config, setParam]);

  // 'default' stores nothing, so the design keeps following the app setting.
  const splitModeChoice: SplitModeChoice = params.splitMode ?? 'default';
  const cutsAlongGridLines = resolveSplitMode(params.splitMode, appSplitMode) === 'gridLines';
  const chooseSplitMode = useCallback(
    (choice: SplitModeChoice) => setParam('splitMode', choice === 'default' ? undefined : choice),
    [setParam]
  );

  const toggleSplitToFitBed = useCallback(
    () => setSplitToFitBed(!splitToFitBed),
    [setSplitToFitBed, splitToFitBed]
  );

  const handlers = useMemo(
    () => ({
      toggleEnabled,
      toggleWallConnector,
      toggleSplitToFitBed,
      chooseSplitMode,
      setSplitViewMode,
    }),
    [toggleEnabled, toggleWallConnector, toggleSplitToFitBed, chooseSplitMode, setSplitViewMode]
  );

  // A wider nozzle enlarges connector/wall-lock features and clearances; the
  // worker drops a feature that no longer fits a narrow piece. Surface that as an
  // advisory only when it's relevant: a connector is on AND the nozzle is wider
  // than the 0.4mm baseline (at which geometry is unchanged).
  const connectorsOn = config.enabled || config.wallConnector === 'key';
  const showNozzleNotice = connectorsOn && nozzleSizeMm > NOZZLE_BASELINE;
  const bedFitShown = needsSplit || keptWhole || !splitToFitBed;

  return {
    needsSplit,
    keptWhole,
    splitToFitBed,
    cutsAlongGridLines,
    gridLinesGaveWay,
    splitModeChoice,
    appSplitMode,
    // The scroll panel shows the bed-fit section only when it has something to
    // say; a switch turned off stays in reach so it can be turned back on.
    bedFitShown,
    printFitShown: bedFitShown || slantTooLarge || fitsDiagonally,
    splitOptionsShown: bedFitShown && !slantTooLarge,
    slantTooLarge,
    fitsDiagonally,
    printBedSize: {
      width: printBedSize,
      depth: printBedDepth ?? printBedSize,
    },
    pieceCount,
    splitAxis,
    config,
    splitViewMode,
    handlers,
    nozzleSizeMm,
    showNozzleNotice,
    alignmentUnavailable,
  };
}
