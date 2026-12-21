import type { JSX } from 'react';
import type { BinParams, CompartmentConfig } from '../../types';

interface BinDesignThumbnailProps {
  params: BinParams;
  /** Width and height in pixels. The bin fills the longer way. */
  size?: number;
  className?: string;
}

const ISO_X = Math.cos(Math.PI / 6);
const ISO_Y = Math.sin(Math.PI / 6);
const MARGIN_PX = 1;
/** In grid units, thick enough to read at list size. */
const RIM = 0.08;

const EDGE = '#334155'; // slate-700
const FRONT = '#64748b'; // slate-500
const SIDE = '#475569'; // slate-600
const RIM_FILL = '#94a3b8'; // slate-400
const FLOOR = '#cbd5e1'; // slate-300
const INSIDE = '#52617a'; // between slate-500 and slate-600

interface Divider {
  readonly from: readonly [number, number];
  readonly to: readonly [number, number];
}

function dividersOf({ cols, rows, cells }: CompartmentConfig): Divider[] {
  const dividers: Divider[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const id = cells[row * cols + col];
      if (col + 1 < cols && cells[row * cols + col + 1] !== id) {
        dividers.push({ from: [col + 1, row], to: [col + 1, row + 1] });
      }
      if (row + 1 < rows && cells[(row + 1) * cols + col] !== id) {
        dividers.push({ from: [col, row + 1], to: [col + 1, row + 1] });
      }
    }
  }
  return dividers;
}

/** A small drawing of a bin and its compartments, to scale, seen from its front right corner. */
export function BinDesignThumbnail({
  params,
  size = 48,
  className,
}: BinDesignThumbnailProps): JSX.Element {
  const { width: w, gridUnitMm, heightUnitMm, compartments } = params;
  const d = (params.depth * (params.gridUnitMmY ?? gridUnitMm)) / gridUnitMm;
  const h = (params.height * heightUnitMm) / gridUnitMm;

  const spanX = (w + d) * ISO_X;
  const spanY = (w + d) * ISO_Y + h;
  const scale = (size - 2 * MARGIN_PX) / Math.max(spanX, spanY);
  const left = (size - spanX * scale) / 2 + d * ISO_X * scale;
  const top = (size - spanY * scale) / 2 + h * scale;
  const at = (x: number, y: number, z: number): string => {
    const near = d - y;
    const px = left + (x - near) * ISO_X * scale;
    const py = top + ((x + near) * ISO_Y - z) * scale;
    return `${px.toFixed(2)},${py.toFixed(2)}`;
  };
  const wall = (x1: number, y1: number, x2: number, y2: number): string =>
    [at(x1, y1, 0), at(x2, y2, 0), at(x2, y2, h), at(x1, y1, h)].join(' ');
  const level = (inset: number, z: number): string[] => [
    at(inset, inset, z),
    at(w - inset, inset, z),
    at(w - inset, d - inset, z),
    at(inset, d - inset, z),
  ];

  const cellW = w / compartments.cols;
  const cellD = d / compartments.rows;
  // Painted from the far corner to the near one, so each wall covers what is behind it.
  const dividers = dividersOf(compartments).toSorted(
    (a, b) => a.from[0] * cellW - a.from[1] * cellD - (b.from[0] * cellW - b.from[1] * cellD)
  );

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className={className}
      aria-hidden="true"
      stroke={EDGE}
      strokeWidth={0.5}
      strokeLinejoin="round"
    >
      <polygon points={wall(0, 0, 0, d)} fill={INSIDE} />
      <polygon points={wall(0, d, w, d)} fill={SIDE} />
      <polygon points={level(0, 0).join(' ')} fill={FLOOR} stroke="none" />
      {dividers.map(({ from, to }) => (
        <polygon
          key={`${from.join()}-${to.join()}`}
          points={wall(from[0] * cellW, from[1] * cellD, to[0] * cellW, to[1] * cellD)}
          fill={FRONT}
          strokeWidth={0.3}
        />
      ))}
      <polygon points={wall(0, 0, w, 0)} fill={FRONT} />
      <polygon points={wall(w, 0, w, d)} fill={SIDE} />
      <path
        d={`M${level(0, h).join('L')}ZM${level(RIM, h).join('L')}Z`}
        fill={RIM_FILL}
        fillRule="evenodd"
        strokeWidth={0.3}
      />
    </svg>
  );
}
