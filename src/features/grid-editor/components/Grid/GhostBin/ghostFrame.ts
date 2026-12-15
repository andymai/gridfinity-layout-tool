import type { CSSProperties } from 'react';
import type { Drawer, GridUnits } from '@/core/types';
import { calculateBinLayout } from '../Bin/calculateBinLayout';
import type { BinLayoutResult } from '../Bin/calculateBinLayout';

interface Footprint {
  readonly x: GridUnits;
  readonly y: GridUnits;
  readonly width: GridUnits;
  readonly depth: GridUnits;
}

export interface Frame {
  readonly drawer: Drawer;
  readonly cellSize: number;
  readonly cellSizeY: number;
  readonly gap: number;
}

export function placed(
  at: Footprint,
  frame: Frame
): { layout: BinLayoutResult; style: CSSProperties } {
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
