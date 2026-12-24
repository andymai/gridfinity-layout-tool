import { CELL, FONT, planMapView } from '@/shared/plan/planMapView';
import type { PlanMapSource } from '@/shared/plan/planMapView';
import type { PlanView } from '@/agent/contract';
import type { BinCellMask } from '@/core/types';
import { cn } from '@/design-system';

export interface AskAiDrawerMapProps {
  readonly grid: PlanMapSource['grid'];
  readonly bins: readonly (PlanView['bins'][number] & {
    readonly changed?: boolean;
    readonly cellMask?: BinCellMask;
    readonly halfTurned?: boolean;
  })[];
  /** The shape of the drawer in grid units, front left first. It can go past the grid. */
  readonly outline?: readonly { readonly x: number; readonly y: number }[];
  /** Read by a screen reader in place of the drawing. */
  readonly label: string;
  /**
   * plan: bins in their category colors. change: the bins that a set adds or
   * changes, dashed in the accent, on dimmed bins that stay. mini: the change
   * colors without labels or grid lines, for a small map.
   */
  readonly tone?: 'plan' | 'change' | 'mini';
  readonly className?: string;
}

/** A drawer seen from above, front at the bottom, as in the layout editor. */
export function AskAiDrawerMap({
  grid,
  bins,
  outline,
  label,
  tone = 'plan',
  className,
}: AskAiDrawerMapProps) {
  const map = planMapView({ grid, bins });
  const lines = tone !== 'mini';
  const shape = (outline ?? []).map(({ x, y }) => ({ x: x * CELL, y: map.height - y * CELL }));
  const left = shape.reduce((low, { x }) => Math.min(low, x), 0);
  const right = shape.reduce((high, { x }) => Math.max(high, x), map.width);
  const top = shape.reduce((low, { y }) => Math.min(low, y), 0);
  const bottom = shape.reduce((high, { y }) => Math.max(high, y), map.height);
  const loop = shape
    .map(({ x, y }, i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`)
    .join(' ');
  return (
    <svg
      data-drawing=""
      className={cn('block w-full max-h-72', className)}
      viewBox={`${left - 2} ${top - 2} ${right - left + 4} ${bottom - top + 4}`}
      role="img"
      aria-label={label}
    >
      <rect
        width={map.width}
        height={map.height}
        rx={3}
        className="fill-surface-secondary stroke-stroke-subtle"
      />
      {lines &&
        map.columns.map((x) => (
          <line
            key={`x${x}`}
            x1={x}
            x2={x}
            y1={0}
            y2={map.height}
            className="stroke-stroke-subtle"
            strokeWidth={0.5}
          />
        ))}
      {lines &&
        map.rows.map((y) => (
          <line
            key={`y${y}`}
            x1={0}
            x2={map.width}
            y1={y}
            y2={y}
            className="stroke-stroke-subtle"
            strokeWidth={0.5}
          />
        ))}
      {shape.length > 0 && (
        <>
          <path
            d={`M${left} ${top}H${right}V${bottom}H${left}Z ${loop}Z`}
            fillRule="evenodd"
            className="fill-stroke-subtle"
            opacity={0.6}
          />
          <path
            data-drawer-shape=""
            d={`${loop}Z`}
            fill="none"
            className="stroke-content-tertiary"
            strokeWidth={1.5}
            strokeLinejoin="round"
          />
        </>
      )}
      {map.bins.map((bin) => {
        const changed = bins[bin.key]?.changed === true;
        const plan = tone === 'plan';
        const fill = plan || (tone === 'mini' && changed) ? bin.color : undefined;
        const outlined = changed && tone !== 'mini';
        return (
          <g key={bin.key} opacity={bin.upper ? 0.75 : 1}>
            {bin.shape === undefined ? (
              <rect
                x={bin.x + 1}
                y={bin.y + 1}
                width={bin.w - 2}
                height={bin.h - 2}
                rx={3}
                fill={fill}
                className={cn(
                  plan && changed && 'stroke-accent',
                  tone === 'change' &&
                    (changed ? 'fill-accent-muted stroke-accent' : 'fill-stroke-subtle'),
                  tone === 'mini' && !changed && 'fill-stroke'
                )}
                strokeWidth={outlined ? 2 : 0}
                strokeDasharray={outlined ? '4 2' : undefined}
              />
            ) : (
              // A stroke in the drawer's colour keeps the gap that a rectangle's inset leaves.
              <path
                d={bin.shape}
                fill={fill}
                className={cn(
                  plan && changed && 'stroke-accent',
                  tone === 'change' &&
                    (changed ? 'fill-accent-muted stroke-accent' : 'fill-stroke-subtle'),
                  tone === 'mini' && !changed && 'fill-stroke',
                  !outlined && 'stroke-surface-secondary'
                )}
                strokeWidth={2}
                strokeDasharray={outlined ? '4 2' : undefined}
                strokeLinejoin="round"
              />
            )}
            {tone !== 'mini' &&
              bin.lines.map((line) => (
                <text
                  key={line.y}
                  x={bin.cx}
                  y={line.y}
                  fontSize={FONT}
                  fill={plan ? bin.textColor : undefined}
                  stroke={plan ? bin.color : undefined}
                  strokeWidth={plan ? 2 : 0}
                  paintOrder="stroke"
                  className={cn(
                    tone === 'change' && (changed ? 'fill-content' : 'fill-content-tertiary')
                  )}
                  textAnchor="middle"
                  dominantBaseline="central"
                >
                  {line.text}
                </text>
              ))}
          </g>
        );
      })}
    </svg>
  );
}
