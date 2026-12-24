/**
 * Renders dashed blue split lines on the 3D preview of oversized bins.
 *
 * Uses the same greedy halving algorithm as the Grid Planner's SplitLineOverlay
 * to show where the bin will be cut for printing. Lines are drawn on the top face
 * and down the vertical edges at cut positions.
 *
 * Coordinate system: mesh is centered at (0, 0) in XY, Z=0 at bottom.
 */

import { memo, useMemo } from 'react';
import { Line } from '@react-three/drei';
import { useShallow } from 'zustand/react/shallow';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import { useLayoutPrintBed } from '@/features/bin-designer/hooks/useLayoutPrintBed';
import { binSplitChunkUnits } from '@/shared/utils/binSplitFit';
import { binSplitCuts } from '@/shared/utils/splitFootCells';
import { useSettingsStore } from '@/core/store';
import { GRIDFINITY } from '@/features/bin-designer/constants/gridfinity';
import { resolveSlant } from '@/shared/utils/slantPlan';
import { useSceneHighlight } from '@/features/bin-designer/hooks/useSceneHighlight';

const NO_CUTS: number[] = [];

const DASHED_LINE_SHARED = {
  dashed: true,
  dashScale: 8,
  dashSize: 0.5,
  gapSize: 0.3,
  transparent: true,
} as const;

export const BinSplitLines = memo(function BinSplitLines() {
  const lineColor = useSceneHighlight('lip');
  const {
    width,
    depth,
    height,
    heightUnitMm,
    gridUnitMm,
    gridUnitMmY,
    overhang,
    cellMask,
    splitToFitBed,
    leans,
  } = useDisplayedDesigner(
    useShallow((s) => ({
      leans: resolveSlant(s.params) !== null,
      width: s.params.width,
      depth: s.params.depth,
      height: s.params.height,
      heightUnitMm: s.params.heightUnitMm,
      gridUnitMm: s.params.gridUnitMm,
      gridUnitMmY: s.params.gridUnitMmY,
      overhang: s.params.overhang,
      cellMask: s.params.cellMask,
      splitToFitBed: s.params.splitToFitBed,
    }))
  );
  const splitParams = useDisplayedDesigner(
    useShallow((s) => ({
      width: s.params.width,
      depth: s.params.depth,
      gridUnitMm: s.params.gridUnitMm,
      gridUnitMmY: s.params.gridUnitMmY,
      base: s.params.base,
      cellMask: s.params.cellMask,
      fractionalEdgeX: s.params.fractionalEdgeX,
      fractionalEdgeY: s.params.fractionalEdgeY,
      splitMode: s.params.splitMode,
    }))
  );

  // Y axis uses gridUnitMmY when set (non-square grid); equals X for square.
  const gridUnitMmYEff = gridUnitMmY ?? gridUnitMm;

  const { printBedSize, printBedDepth } = useLayoutPrintBed();

  // Built here rather than by selecting the whole `params`: this draws inside
  // the R3F scene, and a subscription to every parameter would re-render it on
  // edits that cannot move a split line.
  const maxGrid = useMemo(
    () =>
      binSplitChunkUnits(
        { width, depth, gridUnitMm, gridUnitMmY, overhang, cellMask, splitToFitBed },
        printBedSize,
        printBedDepth
      ),
    [
      width,
      depth,
      gridUnitMm,
      gridUnitMmY,
      overhang,
      cellMask,
      splitToFitBed,
      printBedSize,
      printBedDepth,
    ]
  );

  const needsSplit = !leans && (width > maxGrid.width || depth > maxGrid.depth);

  const appSplitMode = useSettingsStore((s) => s.settings.splitMode);
  const cuts = useMemo(
    () => (needsSplit ? binSplitCuts(splitParams, maxGrid, appSplitMode) : null),
    [splitParams, maxGrid, needsSplit, appSplitMode]
  );
  const xSplits = cuts?.cutPlanesX ?? NO_CUTS;
  const ySplits = cuts?.cutPlanesY ?? NO_CUTS;

  if (!needsSplit) return null;

  const totalH = height * heightUnitMm;
  const halfW = (width * gridUnitMm - GRIDFINITY.TOLERANCE) / 2;
  const halfD = (depth * gridUnitMmYEff - GRIDFINITY.TOLERANCE) / 2;

  return (
    <group>
      {/* Split lines — always shown */}
      {xSplits.map((splitX, i) => (
        <group key={`x-${i}`}>
          <Line
            points={[
              [splitX, -halfD, totalH],
              [splitX, halfD, totalH],
            ]}
            {...DASHED_LINE_SHARED}
            color={lineColor}
            lineWidth={2}
            opacity={0.9}
          />
          <Line
            points={[
              [splitX, -halfD, 0],
              [splitX, -halfD, totalH],
            ]}
            {...DASHED_LINE_SHARED}
            color={lineColor}
            lineWidth={1.5}
            opacity={0.5}
          />
          <Line
            points={[
              [splitX, halfD, 0],
              [splitX, halfD, totalH],
            ]}
            {...DASHED_LINE_SHARED}
            color={lineColor}
            lineWidth={1.5}
            opacity={0.5}
          />
        </group>
      ))}

      {ySplits.map((splitY, i) => (
        <group key={`y-${i}`}>
          <Line
            points={[
              [-halfW, splitY, totalH],
              [halfW, splitY, totalH],
            ]}
            {...DASHED_LINE_SHARED}
            color={lineColor}
            lineWidth={2}
            opacity={0.9}
          />
          <Line
            points={[
              [-halfW, splitY, 0],
              [-halfW, splitY, totalH],
            ]}
            {...DASHED_LINE_SHARED}
            color={lineColor}
            lineWidth={1.5}
            opacity={0.5}
          />
          <Line
            points={[
              [halfW, splitY, 0],
              [halfW, splitY, totalH],
            ]}
            {...DASHED_LINE_SHARED}
            color={lineColor}
            lineWidth={1.5}
            opacity={0.5}
          />
        </group>
      ))}
    </group>
  );
});
