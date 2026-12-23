import { isErr, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { effectiveGridUnitMmY } from '@/core/types';
import type { DrawerOutline, Layout, MeasuredDrawerMm } from '@/core/types';
import { OUTLINE_SNAP_EPS, outlineExtentMm } from '@/shared/utils/drawerOutline';
import { outlineBounds } from '@/shared/utils/drawerOutlineGeometry';
import { outlineFromPoints } from '@/shared/utils/outlinePoints';
import type { OutlinePointSpec } from '@/shared/utils/outlinePoints';

export interface OutlinePlan {
  readonly outline: DrawerOutline | null;
  /** The drawer size to record first, for a shape that goes past the drawer of the layout. */
  readonly measuredMm?: MeasuredDrawerMm;
}

const round = (mm: number): number => Math.round(mm * 100) / 100;

/**
 * What setDrawerOutline writes. A drawer is seldom a whole number of grid units,
 * so a shape past the grid records its own size as the measured drawer, and the
 * grid stays the lattice inside it.
 */
export function planOutline(
  layout: Layout,
  points: readonly OutlinePointSpec[] | null
): Result<OutlinePlan, string> {
  if (points === null) return ok({ outline: null });
  const drawn = outlineFromPoints(points);
  if (isErr(drawn)) return drawn;
  const outline = drawn.value;
  const { drawer } = layout;
  const extent = outlineExtentMm(drawer, layout.gridUnitMm, effectiveGridUnitMmY(layout));
  const { maxX, maxY } = outlineBounds(outline);
  if (maxX <= extent.widthMm + OUTLINE_SNAP_EPS && maxY <= extent.depthMm + OUTLINE_SNAP_EPS) {
    return ok({ outline });
  }
  const old = drawer.measuredMm;
  return ok({
    outline,
    measuredMm: {
      ...old,
      width: Math.max(old?.width ?? 0, round(maxX)),
      depth: Math.max(old?.depth ?? 0, round(maxY)),
    },
  });
}

const cornersOf = (layout: Layout): string =>
  JSON.stringify(layout.drawer.outline?.vertices ?? null);

export function sameOutline(a: Layout, b: Layout): boolean {
  return cornersOf(a) === cornersOf(b);
}
