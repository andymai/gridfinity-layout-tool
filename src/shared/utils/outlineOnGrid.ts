import { effectiveGridUnitMmY } from '@/core/types';
import type { Layout } from '@/core/types';
import { flattenOutline } from './drawerOutlineGeometry';
import type { OutlinePoint } from './drawerOutlineGeometry';
import { drawerFrameOutline } from './outlineFrame';

/**
 * The shape of the drawer in grid units from the front-left corner of the grid,
 * where the grid draws it and placement reads it, or undefined for a rectangle.
 * It can go past the grid, when the drawer is larger than its cells.
 */
export function outlineOnGrid(
  layout: Pick<Layout, 'drawer' | 'baseplateParams' | 'gridUnitMm' | 'gridUnitMmY'>
): readonly OutlinePoint[] | undefined {
  const pitchY = effectiveGridUnitMmY(layout);
  const framed = drawerFrameOutline(
    layout.drawer,
    layout.baseplateParams,
    layout.gridUnitMm,
    pitchY
  );
  return framed === undefined
    ? undefined
    : flattenOutline(framed).map(({ x, y }) => ({ x: x / layout.gridUnitMm, y: y / pitchY }));
}
