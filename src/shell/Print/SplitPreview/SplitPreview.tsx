import type { PrintPiece, PrintRow } from '@/core/types';
import { formatPieceSize } from '@/features/print-export/utils/split';

const STYLES = {
  splitPiece: {
    backgroundColor: 'var(--color-primary-muted)',
    border: '1px solid var(--color-primary)',
    borderRadius: '2px',
    fontSize: '9px',
    color: 'var(--text-secondary)',
  },
} as const;

type PieceLayout = NonNullable<PrintRow['pieceLayout']>;

interface SplitPreviewProps {
  width: number;
  depth: number;
  pieces: PrintPiece[];
  /** Where each piece sits; without it the pieces are taken to be equal. */
  layout?: PieceLayout;
  /** Cell size in pixels - 14 for mobile, 16 for desktop */
  cellSize?: number;
  gap?: number;
}

/** Pixel span of `units` grid units, laid out on the cell+gap pitch. */
function span(units: number, cellSize: number, gap: number): number {
  return units * cellSize + (units - 1) * gap;
}

/** Where each piece starts along an axis, in grid units. */
function starts(sizes: readonly number[]): number[] {
  let at = 0;
  return sizes.map((size) => {
    const start = at;
    at += size;
    return start;
  });
}

/**
 * The equal grid a row without a layout was cut into, recovered from one
 * piece: the pieces tile the bin exactly, so the grid is implied by one piece's
 * size and cannot disagree with the row's count.
 */
function equalLayout(width: number, depth: number, piece: PrintPiece): PieceLayout {
  const cols = Math.max(1, Math.round(width / piece.width));
  const rows = Math.max(1, Math.round(depth / piece.depth));
  return {
    widths: Array.from({ length: cols }, () => piece.width),
    depths: Array.from({ length: rows }, () => piece.depth),
  };
}

/**
 * Visual preview of how a bin will be split for printing.
 *
 * Pieces are laid out from their sizes along each axis rather than packed into
 * whole cells. Packing could not draw every split: an even split into 3 gives
 * pieces of 3.33 units, and a scan that only ever tried whole-cell origins ran
 * out of room before placing the last one, dropping a piece from the diagram
 * while the count beside it still said three.
 */
export function SplitPreview({
  width,
  depth,
  pieces,
  layout,
  cellSize = 16,
  gap = 2,
}: SplitPreviewProps) {
  const piece = pieces.at(0);
  if (!piece || piece.width <= 0 || piece.depth <= 0) return null;

  const { widths, depths } = layout ?? equalLayout(width, depth, piece);
  const pitch = cellSize + gap;
  const lefts = starts(widths);
  const bottoms = starts(depths);

  return (
    <div
      className="relative"
      style={{ width: span(width, cellSize, gap), height: span(depth, cellSize, gap) }}
    >
      {depths.map((pieceDepth, row) =>
        widths.map((pieceWidth, col) => (
          <div
            key={`${col}-${row}`}
            className="absolute flex items-center justify-center overflow-hidden"
            style={{
              left: lefts[col] * pitch,
              bottom: bottoms[row] * pitch,
              width: span(pieceWidth, cellSize, gap),
              height: span(pieceDepth, cellSize, gap),
              ...STYLES.splitPiece,
            }}
          >
            {formatPieceSize(pieceWidth)}×{formatPieceSize(pieceDepth)}
          </div>
        ))
      )}
    </div>
  );
}
