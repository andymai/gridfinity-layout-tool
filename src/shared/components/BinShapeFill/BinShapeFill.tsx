import { useId } from 'react';
import type { CSSProperties } from 'react';
import type { BinShapeOutline } from '@/shared/utils/binShapeOutline';

interface BinShapeFillProps {
  shape: BinShapeOutline;
  color: string;
  patternStyle?: Pick<CSSProperties, 'backgroundImage' | 'backgroundSize'> | null;
  /** The outline's colour and width: the plain bin's border, or its selection or focus ring. */
  stroke: string;
  strokeWidth: number;
  glow?: string;
  dashed?: boolean;
  /** Off while the bin is a ghost or is being dragged, as on a plain bin. */
  interactive: boolean;
  pulse?: boolean;
}

/**
 * The fill and outline of a bin with a custom shape. The bin's own box stays
 * the grid cell and takes no pointer events, so a click in a cell the shape
 * leaves empty reaches the bin that stands there. The clip limits the fill's
 * hit area to the shape.
 */
export function BinShapeFill({
  shape,
  color,
  patternStyle,
  stroke,
  strokeWidth,
  glow,
  dashed = false,
  interactive,
  pulse = false,
}: BinShapeFillProps) {
  const clipId = `bin-shape-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const fill: CSSProperties = {
    backgroundColor: color,
    ...(patternStyle ?? {}),
    clipPath: `url(#${clipId})`,
    pointerEvents: interactive ? 'auto' : 'none',
  };
  return (
    <>
      <svg width={0} height={0} className="absolute" aria-hidden="true" focusable="false">
        <defs>
          <clipPath id={clipId} clipPathUnits="objectBoundingBox">
            <path d={shape.clipPath} clipRule="evenodd" />
          </clipPath>
        </defs>
      </svg>
      <div data-testid="bin-shape-fill" className="absolute inset-0" style={fill} />
      {pulse && (
        <div
          data-bin-pulse
          className="pointer-events-none absolute inset-0 animate-bin-pulse"
          style={{ clipPath: fill.clipPath }}
        />
      )}
      <svg
        className="absolute inset-0 w-full h-full overflow-visible pointer-events-none"
        viewBox={shape.viewBox}
        preserveAspectRatio="none"
        aria-hidden="true"
        focusable="false"
        style={glow ? { filter: `drop-shadow(0 0 6px ${glow})` } : undefined}
      >
        <path
          d={shape.path}
          fill="none"
          fillRule="evenodd"
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
          strokeDasharray={dashed ? '6 4' : undefined}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </>
  );
}
