import { useShallow } from 'zustand/react/shallow';
import { getCellSizeY } from '@/core/constants';
import { useLayoutStore, useSelectionStore } from '@/core/store';
import { effectiveGridUnitMmY } from '@/core/types';
import type { Drawer } from '@/core/types';
import { useGridTemplate } from '@/shared/hooks';
import { useProposedBins } from '@/features/grid-editor/store/proposedBins';
import { BinShapeFill } from '@/shared/components/BinShapeFill';
import { binShapeOutline } from '@/shared/utils/binShapeOutline';
import { GhostBin, placed } from '../GhostBin';
import type { Frame } from '../GhostBin';

const SHAPE_STROKE = 2;
const VEIL = 'color-mix(in srgb, var(--grid-bg) 78%, transparent)';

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

/** The scroll container reaches a box past the grid, but not a drawing that overflows its box. */
function ProposedShape({
  points,
}: {
  readonly points: readonly { readonly x: number; readonly y: number }[];
}) {
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  const left = Math.min(...xs) - SHAPE_STROKE;
  const top = Math.min(...ys) - SHAPE_STROKE;
  const width = Math.max(...xs) + SHAPE_STROKE - left;
  const height = Math.max(...ys) + SHAPE_STROKE - top;
  return (
    <svg
      data-proposed-shape=""
      className="absolute max-w-none"
      style={{ left, top }}
      width={width}
      height={height}
      viewBox={`${left} ${top} ${width} ${height}`}
    >
      <polygon
        points={points.map(({ x, y }) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ')}
        className="fill-accent/10 stroke-accent"
        strokeWidth={SHAPE_STROKE}
        strokeDasharray="6 4"
        strokeLinejoin="round"
      />
    </svg>
  );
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
  const shape = proposal.outline?.map(({ x, y }) => ({
    x: gap + x * (cellSize + gap),
    y: size.height - gap - y * (cellSizeY + gap),
  }));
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
      {shape !== undefined && <ProposedShape points={shape} />}
      {proposal.bins
        .filter((bin) => bin.layerId === activeLayerId)
        .map((bin) => (
          <GhostBin key={`ghost:${bin.id}`} bin={bin} frame={frame} />
        ))}
    </div>
  );
}
