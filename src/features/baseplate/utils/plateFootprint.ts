import {
  baseplateCellClassifier,
  plateCenterMm,
  plateCornerRadii,
  plateFootprintMm,
} from '@/shared/generation/baseplateFrame';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import type { RegionClass } from '@/shared/utils/drawerOutlineGeometry';

/** How much of a rectangle has plate, in mm with the grid centered on the origin. */
export type PlateFootprint = (x0: number, y0: number, x1: number, y1: number) => RegionClass;

/** Open pockets count as plate. Without an outline, only the corners are judged. */
export function plateFootprint(params: ResolvedBaseplateParams): PlateFootprint {
  const { gridUnitMm, gridUnitMmY = gridUnitMm } = params;
  if (params.outline) {
    const classify = baseplateCellClassifier(params);
    return (x0, y0, x1, y1) =>
      classify({
        ...{ centerX: (x0 + x1) / 2, centerY: (y0 + y1) / 2 },
        ...{ widthUnits: (x1 - x0) / gridUnitMm, depthUnits: (y1 - y0) / gridUnitMmY },
      });
  }
  const { widthMm, depthMm } = plateFootprintMm(params);
  const [centerX, centerY] = plateCenterMm(params);
  const { tl, tr, bl, br } = plateCornerRadii(params);
  const corners = [
    [-1, 1, tl],
    [1, 1, tr],
    [-1, -1, bl],
    [1, -1, br],
  ].map(([sideX, sideY, r]) => ({
    ...{ sideX, sideY, r },
    x: centerX + sideX * (widthMm / 2 - r),
    y: centerY + sideY * (depthMm / 2 - r),
  }));
  return (x0, y0, x1, y1) => {
    let found: RegionClass = 'inside';
    for (const { sideX, sideY, r, x, y } of corners) {
      const alongX = [sideX * (x0 - x), sideX * (x1 - x)];
      const alongY = [sideY * (y0 - y), sideY * (y1 - y)];
      const isPast = (dx: number, dy: number): boolean =>
        dx > 0 && dy > 0 && Math.hypot(dx, dy) > r;
      if (isPast(Math.min(...alongX), Math.min(...alongY))) return 'outside';
      if (isPast(Math.max(...alongX), Math.max(...alongY))) found = 'partial';
    }
    return found;
  };
}
