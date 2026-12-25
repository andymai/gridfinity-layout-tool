/**
 * Visual extension of a bin past its grid footprint.
 *
 * Covers both sources of overhang (see `@/shared/utils/drawerMargin`): the
 * drawer-fit margin a bin claims on padded drawer edges, and an explicit
 * per-placement overhang authored by "Expand to Fit". Rendered as a
 * `pointer-events: none` child behind the bin's own background (negative insets
 * + `zIndex: -1`): the portion over the bin is hidden by its background (same
 * color), only the extension slice shows, and the bin's label/badges stay on
 * top. Purely visual — it never changes the interactive box, so drag/resize/
 * hit-testing are untouched.
 *
 * The extension is deliberately seamless: an expanded bin should read as its
 * true outer footprint, because that is what gets printed. `showSocketEdge`
 * (driven by selection/hover) reveals a dashed outline at the footprint
 * boundary so the user can still see where the feet actually end — the
 * mechanics stay discoverable without cluttering the resting view.
 */

import { useId } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore } from '@/core/store';
import { useLinkedDesignKinds } from '@/shared/hooks/useLinkedDesignKinds';
import { grownShapeClipPath } from '@/shared/utils/binShapeOutline';
import { binOverhangSides } from '@/shared/utils/drawerMargin';
import { effectiveGridUnitMmY } from '@/core/types';
import type { Bin, Drawer } from '@/core/types';
import type { CategoryPatternStyle } from './categoryPatterns';
import { BinSlantExtension } from './BinSlantExtension';

interface BinOverhangExtensionProps {
  bin: Bin;
  drawer: Drawer;
  cellSize: number;
  /** Row height in px. Differs from `cellSize` only on a non-square grid. */
  cellSizeY: number;
  gap: number;
  /** The bin's category color — the extension paints the same so it reads as one bin. */
  color: string;
  /** Category pattern overlay, when enabled — kept in sync with the bin's fill
   * so the accessibility texture covers the whole visible footprint, not just
   * the interactive box. */
  patternStyle?: CategoryPatternStyle | null;
  /** Outline the grid footprint so the feet position is visible (selection/hover). */
  showSocketEdge?: boolean;
  /** Contrast-safe color for that outline — the bin's own secondary text color. */
  socketEdgeColor?: string;
}

export function BinOverhangExtension({
  bin,
  drawer,
  cellSize,
  cellSizeY,
  gap,
  color,
  patternStyle,
  showSocketEdge,
  socketEdgeColor,
}: BinOverhangExtensionProps) {
  const { baseplateParams, heightUnitMm, lowProfileBase, gridUnitMm, gridUnitMmY } = useLayoutStore(
    useShallow((s) => ({
      baseplateParams: s.layout.baseplateParams,
      heightUnitMm: s.layout.heightUnitMm,
      lowProfileBase: s.layout.lowProfileBase,
      gridUnitMm: s.layout.gridUnitMm,
      gridUnitMmY: effectiveGridUnitMmY(s.layout),
    }))
  );
  const designKinds = useLinkedDesignKinds();
  const clipId = `bin-overhang-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const linkedId = bin.linkedDesignId;
  const sides = binOverhangSides(
    bin,
    { drawer, baseplateParams, heightUnitMm, lowProfileBase },
    linkedId === undefined ? undefined : designKinds.get(linkedId)
  );
  // An overhang keeps a bin upright, so a bin reaches past its footprint one
  // way or the other, never both.
  if (sides.left + sides.right + sides.front + sides.back <= 0) {
    return (
      <BinSlantExtension
        bin={bin}
        cellSize={cellSize}
        cellSizeY={cellSizeY}
        gap={gap}
        color={color}
      />
    );
  }

  // One grid unit spans `cellSize + gap` px across and `cellSizeY + gap` down;
  // overhang is a fraction of a unit. The two axes need separate conversions —
  // on a non-square grid (e.g. 42×21) a depth overhang in mm is a different
  // fraction of its cell than the same mm across the width.
  const toPxX = (mm: number): number => (mm / gridUnitMm) * (cellSize + gap);
  const toPxY = (mm: number): number => (mm / gridUnitMmY) * (cellSizeY + gap);

  const clipPath = grownShapeClipPath(bin, {
    left: sides.left / gridUnitMm,
    right: sides.right / gridUnitMm,
    front: sides.front / gridUnitMmY,
    back: sides.back / gridUnitMmY,
  });

  return (
    <>
      {clipPath !== null && (
        <svg width={0} height={0} className="absolute" aria-hidden="true" focusable="false">
          <defs>
            <clipPath id={clipId} clipPathUnits="objectBoundingBox">
              <path d={clipPath} clipRule="evenodd" />
            </clipPath>
          </defs>
        </svg>
      )}
      <div
        aria-hidden="true"
        data-testid="bin-overhang-extension"
        className={`pointer-events-none absolute ${clipPath === null ? 'rounded-sm' : ''}`}
        style={{
          // Screen orientation: back (+Y) is up, front (-Y) is down.
          left: -toPxX(sides.left),
          right: -toPxX(sides.right),
          top: -toPxY(sides.back),
          bottom: -toPxY(sides.front),
          backgroundColor: color,
          ...(patternStyle ?? {}),
          zIndex: -1,
          ...(clipPath === null ? {} : { clipPath: `url(#${clipId})` }),
        }}
      />
      {/* A custom shape already outlines its own cells. */}
      {showSocketEdge === true && clipPath === null && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-sm"
          style={{ border: `1px dashed ${socketEdgeColor ?? 'currentColor'}`, opacity: 0.7 }}
        />
      )}
    </>
  );
}
