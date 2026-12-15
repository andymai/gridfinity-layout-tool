import type { CSSProperties } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { getCellSizeY } from '@/core/constants';
import { useLayoutStore, useSelectionStore } from '@/core/store';
import { effectiveGridUnitMmY } from '@/core/types';
import type { Drawer, GridUnits } from '@/core/types';
import { useGridTemplate } from '@/shared/hooks';
import { useProposedBins } from '@/features/grid-editor/store/proposedBins';
import type { ProposedBin } from '@/features/grid-editor/store/proposedBins';
import { calculateBinLayout } from '../Bin/calculateBinLayout';
import type { BinLayoutResult } from '../Bin/calculateBinLayout';
import { calculateBinText } from '../Bin/calculateBinText';
import { BinShapeFill } from '@/shared/components/BinShapeFill';
import { binShapeOutline } from '@/shared/utils/binShapeOutline';
import type { BinShapeOutline } from '@/shared/utils/binShapeOutline';

interface Footprint {
  readonly x: GridUnits;
  readonly y: GridUnits;
  readonly width: GridUnits;
  readonly depth: GridUnits;
}

const VEIL = 'color-mix(in srgb, var(--grid-bg) 78%, transparent)';

interface Frame {
  readonly drawer: Drawer;
  readonly cellSize: number;
  readonly cellSizeY: number;
  readonly gap: number;
}

function placed(at: Footprint, frame: Frame): { layout: BinLayoutResult; style: CSSProperties } {
  const layout = calculateBinLayout({
    binX: at.x,
    binY: at.y,
    binWidth: at.width,
    binDepth: at.depth,
    drawerWidth: frame.drawer.width,
    drawerDepth: frame.drawer.depth,
    fractionalEdgeX: frame.drawer.fractionalEdgeX,
    fractionalEdgeY: frame.drawer.fractionalEdgeY,
    cellSize: frame.cellSize,
    cellSizeY: frame.cellSizeY,
    gap: frame.gap,
  });
  return {
    layout,
    style: {
      gridColumn: `${layout.gridCol} / span ${layout.gridColSpan}`,
      gridRow: `${layout.gridRowStart} / span ${layout.gridRowSpan}`,
      ...(layout.needsCustomSizing
        ? {
            width: layout.binPixelWidth,
            height: layout.binPixelHeight,
            marginLeft: layout.offsetX,
            marginTop: layout.offsetY,
          }
        : {}),
      borderRadius: 'var(--radius-sm)',
      pointerEvents: 'none',
      minWidth: 0,
      minHeight: 0,
    },
  };
}

function labelArea(bin: ProposedBin, layout: BinLayoutResult, shape: BinShapeOutline | null) {
  const share = {
    width: (shape?.content.width ?? 100) / 100,
    depth: (shape?.content.height ?? 100) / 100,
  };
  const width = layout.binPixelWidth * share.width;
  const height = layout.binPixelHeight * share.depth;
  return {
    binPixelWidth: width,
    binPixelHeight: height,
    binPixelMin: shape ? Math.min(width, height) : layout.binPixelMin,
    binWidth: bin.width * share.width,
    binDepth: bin.depth * share.depth,
  };
}

function GhostBin({ bin, frame }: { readonly bin: ProposedBin; readonly frame: Frame }) {
  const { layout, style } = placed(bin, frame);
  const shape = binShapeOutline(bin);
  const area = labelArea(bin, layout, shape);
  const text = calculateBinText({
    ...area,
    label: bin.label,
    dimensionsText: layout.dimensionsText,
  });
  // Opaque, so a bin that changes in its place does not show through its ghost.
  const fill = `color-mix(in srgb, ${bin.color} 38%, var(--grid-cell))`;
  return (
    <div
      data-proposed-bin={bin.id}
      aria-hidden="true"
      className="relative flex items-center justify-center overflow-hidden motion-safe:animate-fade-in"
      style={{
        ...style,
        zIndex: 45,
        ...(shape ? {} : { border: '2px dashed var(--color-accent)', backgroundColor: fill }),
      }}
    >
      {shape && (
        <BinShapeFill
          shape={shape}
          color={fill}
          stroke="var(--color-accent)"
          strokeWidth={2}
          dashed
          interactive={false}
        />
      )}
      {area.binPixelMin >= 24 && (
        <div
          className="flex flex-col items-center justify-center px-1 text-center font-mono leading-tight whitespace-nowrap text-content select-none"
          style={{
            ...(shape ? shape.contentBox : {}),
            transform: text.shouldRotate ? 'rotate(-90deg)' : 'none',
          }}
        >
          <span
            style={{
              fontSize: text.primaryFontSize,
              fontWeight: text.showLabel ? 500 : 600,
              letterSpacing: text.letterSpacing,
            }}
          >
            {text.primaryText}
          </span>
          {text.secondaryText !== null && (
            <span className="text-content-secondary" style={{ fontSize: text.secondaryFontSize }}>
              {text.secondaryText}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

interface ProposedBinsProps {
  readonly cellSize: number;
  readonly gap: number;
}

/**
 * The proposal of the store on the layer that is open: a ghost for each bin as
 * it would end up, and a veil over each bin that would leave its place. A child
 * of the CSS grid, like the bins. It takes no pointer events, so the grid stays
 * live under it.
 */
export function ProposedBins({ cellSize, gap }: ProposedBinsProps) {
  const proposal = useProposedBins((s) => s.proposal);
  const { drawer, bins, gridUnitMm, gridUnitMmY } = useLayoutStore(
    useShallow((s) => ({
      drawer: s.layout.drawer,
      bins: s.layout.bins,
      gridUnitMm: s.layout.gridUnitMm,
      gridUnitMmY: effectiveGridUnitMmY(s.layout),
    }))
  );
  const activeLayerId = useSelectionStore((s) => s.activeLayerId);
  if (proposal === null) return null;

  const frame: Frame = {
    drawer,
    cellSize,
    cellSizeY: getCellSizeY(cellSize, gridUnitMm, gridUnitMmY),
    gap,
  };
  const leaves = new Set<string>(proposal.leaving);
  return (
    <>
      {bins
        .filter((bin) => bin.layerId === activeLayerId && leaves.has(bin.id))
        .map((bin) => {
          // A veil over a shape's empty cells would hide the bin that stands there.
          const shape = binShapeOutline(bin);
          return (
            <div
              key={`leaving:${bin.id}`}
              data-proposed-leaving={bin.id}
              aria-hidden="true"
              className="relative motion-safe:animate-fade-in"
              style={{
                ...placed(bin, frame).style,
                zIndex: 44,
                ...(shape ? {} : { backgroundColor: VEIL }),
              }}
            >
              {shape && (
                <BinShapeFill
                  shape={shape}
                  color={VEIL}
                  stroke="transparent"
                  strokeWidth={0}
                  interactive={false}
                />
              )}
            </div>
          );
        })}
      {proposal.grid === undefined &&
        proposal.bins
          .filter((bin) => bin.layerId === activeLayerId)
          .map((bin) => <GhostBin key={`ghost:${bin.id}`} bin={bin} frame={frame} />)}
    </>
  );
}

function gridPixels(
  width: number,
  depth: number,
  cellSize: number,
  cellSizeY: number,
  gap: number
): { readonly width: number; readonly height: number } {
  return { width: width * (cellSize + gap) + gap, height: depth * (cellSizeY + gap) + gap };
}

/**
 * The grid size that a proposal sets: a dashed outline from the front left
 * corner, where the grid starts, with the proposal's bins placed in that grid.
 * A sibling of the CSS grid, because a bin past the current grid has no track
 * in it.
 */
export function ProposedGrid({ cellSize, gap }: ProposedBinsProps) {
  const proposal = useProposedBins((s) => s.proposal);
  const { drawer, gridUnitMm, gridUnitMmY } = useLayoutStore(
    useShallow((s) => ({
      drawer: s.layout.drawer,
      gridUnitMm: s.layout.gridUnitMm,
      gridUnitMmY: effectiveGridUnitMmY(s.layout),
    }))
  );
  const activeLayerId = useSelectionStore((s) => s.activeLayerId);
  const grid = proposal?.grid;
  const proposed: Drawer = grid ? { ...drawer, width: grid.width, depth: grid.depth } : drawer;
  const cellSizeY = getCellSizeY(cellSize, gridUnitMm, gridUnitMmY);
  const { gridTemplateColumns, gridTemplateRows } = useGridTemplate({
    drawer: proposed,
    cellSize,
    cellSizeY,
    gap,
  });
  if (proposal === null || grid === undefined) return null;

  const size = gridPixels(grid.width, grid.depth, cellSize, cellSizeY, gap);
  const frame: Frame = { drawer: proposed, cellSize, cellSizeY, gap };
  return (
    <div
      data-proposed-grid={`${grid.width}x${grid.depth}`}
      aria-hidden="true"
      className="absolute motion-safe:animate-fade-in"
      style={{
        left: 0,
        bottom: 0,
        width: size.width,
        height: size.height,
        display: 'grid',
        gridTemplateColumns,
        gridTemplateRows,
        gap: `${gap}px`,
        padding: `${gap}px`,
        outline: '2px dashed var(--color-accent)',
        outlineOffset: -1,
        borderRadius: 'var(--radius-sm)',
        pointerEvents: 'none',
        zIndex: 46,
      }}
    >
      {proposal.bins
        .filter((bin) => bin.layerId === activeLayerId)
        .map((bin) => (
          <GhostBin key={`ghost:${bin.id}`} bin={bin} frame={frame} />
        ))}
    </div>
  );
}
