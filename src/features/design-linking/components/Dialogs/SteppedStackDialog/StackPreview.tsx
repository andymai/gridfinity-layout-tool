import type { BinParams } from '@/features/bin-designer';
import { useTranslation } from '@/i18n';
import { stackOutlines } from './stackOutlines';

interface StackPreviewProps {
  /** From the bottom of the stack up. */
  readonly bins: readonly BinParams[];
}

const PAD_MM = 4;

/** Side view of the stack, with the low fronts on the left. */
export function StackPreview({ bins }: StackPreviewProps) {
  const t = useTranslation();
  const { outlines, widthMm, heightMm } = stackOutlines(bins);
  const topMm = heightMm + PAD_MM;
  const flip = (z: number): number => topMm - z;

  return (
    <svg
      viewBox={`${-PAD_MM} 0 ${widthMm + 2 * PAD_MM} ${topMm + PAD_MM}`}
      className="h-52 w-full rounded-md bg-surface"
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={t('designLinking.steppedStack.previewAlt', { count: bins.length })}
    >
      {outlines.map(({ body, feet }, i) => (
        <g
          key={bins[i].depth * 100 + bins[i].width}
          className={i === 0 ? 'text-content-secondary' : 'text-accent'}
          fill="currentColor"
          stroke="currentColor"
          strokeLinejoin="round"
          strokeWidth={0.8}
        >
          {feet.map(({ x, z, width, height }) => (
            <rect
              key={x}
              x={x}
              y={flip(z + height)}
              width={width}
              height={height}
              fillOpacity={0.35}
              strokeOpacity={0.6}
            />
          ))}
          <polygon
            points={body.map(([x, z]) => `${x},${flip(z)}`).join(' ')}
            fillOpacity={0.2}
            strokeOpacity={0.9}
          />
        </g>
      ))}
    </svg>
  );
}
