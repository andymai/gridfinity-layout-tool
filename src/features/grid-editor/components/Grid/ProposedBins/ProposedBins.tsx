import type { CSSProperties } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { getCellSizeY } from '@/core/constants';
import { useLayoutStore, useSelectionStore } from '@/core/store';
import { effectiveGridUnitMmY } from '@/core/types';
import type { Drawer, GridUnits } from '@/core/types';
import { useProposedBins } from '@/features/grid-editor/store/proposedBins';
import { calculateBinLayout } from '../Bin/calculateBinLayout';
import type { BinLayoutResult } from '../Bin/calculateBinLayout';
import { calculateBinText } from '../Bin/calculateBinText';

interface Footprint {
  readonly x: GridUnits;
  readonly y: GridUnits;
  readonly width: GridUnits;
  readonly depth: GridUnits;
}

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
        .map((bin) => (
          <div
            key={`leaving:${bin.id}`}
            data-proposed-leaving={bin.id}
            aria-hidden="true"
            className="motion-safe:animate-fade-in"
            style={{
              ...placed(bin, frame).style,
              zIndex: 44,
              backgroundColor: 'color-mix(in srgb, var(--grid-bg) 78%, transparent)',
            }}
          />
        ))}
      {proposal.bins
        .filter((bin) => bin.layerId === activeLayerId)
        .map((bin) => {
          const { layout, style } = placed(bin, frame);
          const text = calculateBinText({
            binPixelMin: layout.binPixelMin,
            binPixelWidth: layout.binPixelWidth,
            binPixelHeight: layout.binPixelHeight,
            binDepth: bin.depth,
            binWidth: bin.width,
            label: bin.label,
            dimensionsText: layout.dimensionsText,
          });
          return (
            <div
              key={`ghost:${bin.id}`}
              data-proposed-bin={bin.id}
              aria-hidden="true"
              className="flex items-center justify-center overflow-hidden motion-safe:animate-fade-in"
              style={{
                ...style,
                zIndex: 45,
                border: '2px dashed var(--color-accent)',
                // Opaque, so a bin that changes in its place does not show through its ghost.
                backgroundColor: `color-mix(in srgb, ${bin.color} 38%, var(--grid-cell))`,
              }}
            >
              {layout.binPixelMin >= 24 && (
                <div
                  className="flex flex-col items-center px-1 text-center font-mono leading-tight whitespace-nowrap text-content select-none"
                  style={{ transform: text.shouldRotate ? 'rotate(-90deg)' : 'none' }}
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
                    <span
                      className="text-content-secondary"
                      style={{ fontSize: text.secondaryFontSize }}
                    >
                      {text.secondaryText}
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
    </>
  );
}
