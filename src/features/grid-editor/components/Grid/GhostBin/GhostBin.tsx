import type { CSSProperties } from 'react';
import type { BinCellMask, GridUnits } from '@/core/types';
import type { BinLayoutResult } from '../Bin/calculateBinLayout';
import { placed } from './ghostFrame';
import type { Frame } from './ghostFrame';
import { calculateBinText } from '../Bin/calculateBinText';
import { BinShapeFill } from '@/shared/components/BinShapeFill';
import { binShapeOutline } from '@/shared/utils/binShapeOutline';
import type { BinShapeOutline } from '@/shared/utils/binShapeOutline';

/** A bin that is not on the grid yet: where it would stand, and what it shows. */
export interface GhostBinShape {
  readonly id: string;
  readonly x: GridUnits;
  readonly y: GridUnits;
  readonly width: GridUnits;
  readonly depth: GridUnits;
  readonly label: string;
  readonly color: string;
  readonly cellMask?: BinCellMask;
  readonly halfTurned?: boolean;
}

function labelArea(bin: GhostBinShape, layout: BinLayoutResult, shape: BinShapeOutline | null) {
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

export type GhostTone = 'proposed' | 'ready' | 'blocked';

const STROKE: Record<GhostTone, string> = {
  proposed: 'var(--color-accent)',
  ready: 'var(--color-success)',
  blocked: 'var(--color-error)',
};

// The grid already draws blocked cells with stripes, so a blocked ghost reads as one in any category color.
const BLOCKED_STRIPES: CSSProperties = {
  backgroundImage:
    'repeating-linear-gradient(45deg, var(--color-error) 0, var(--color-error) 2px, transparent 2px, transparent 8px)',
};

interface GhostBinProps {
  readonly bin: GhostBinShape;
  readonly frame: Frame;
  readonly tone?: GhostTone;
  /** Where its id goes in the DOM, for tests and probes. */
  readonly marker?: 'data-proposed-bin' | 'data-placement-ghost';
}

export function GhostBin({
  bin,
  frame,
  tone = 'proposed',
  marker = 'data-proposed-bin',
}: GhostBinProps) {
  const { layout, style } = placed(bin, frame);
  const shape = binShapeOutline(bin);
  const area = labelArea(bin, layout, shape);
  const text = calculateBinText({
    ...area,
    label: bin.label,
    dimensionsText: layout.dimensionsText,
  });
  // Opaque, so a bin that changes in its place does not show through its ghost.
  const fill =
    tone === 'blocked'
      ? 'color-mix(in srgb, var(--color-error) 28%, var(--grid-cell))'
      : `color-mix(in srgb, ${bin.color} 38%, var(--grid-cell))`;
  const stroke = STROKE[tone];
  return (
    <div
      {...{ [marker]: bin.id }}
      data-tone={tone}
      aria-hidden="true"
      // A shape's outline is centered on its edge, so clipping would halve it on the outer edges.
      className={`relative flex items-center justify-center motion-safe:animate-fade-in ${shape ? 'overflow-visible' : 'overflow-hidden'}`}
      style={{
        ...style,
        zIndex: 45,
        ...(shape
          ? {}
          : {
              border: `2px dashed ${stroke}`,
              backgroundColor: fill,
              ...(tone === 'blocked' ? BLOCKED_STRIPES : {}),
            }),
      }}
    >
      {shape && (
        <BinShapeFill
          shape={shape}
          color={fill}
          {...(tone === 'blocked' ? { patternStyle: BLOCKED_STRIPES } : {})}
          stroke={stroke}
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
