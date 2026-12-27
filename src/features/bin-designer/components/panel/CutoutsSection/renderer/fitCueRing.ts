import type { Cutout } from '@/features/bin-designer/types';
import { trapezoidRing } from '@/shared/utils/cutoutOutline';
import type { OutlineRing } from '@/shared/utils/cutoutOutline';
import { cutoutToPolygon } from '../booleanGeometry';
import type { FitCue } from '../cutoutSectionVisibility';

/**
 * The outline that the worker cuts at the top of `cutout` when only the fit
 * field in `cue` is applied. Null when the field adds nothing, and for a path.
 */
export function fitCueRing(cutout: Cutout, cue: Exclude<FitCue, null>): OutlineRing | null {
  // Clearance adds `clearance` to each bbox dimension; the chamfer's top rim
  // flares by `2·chamfer`. Expand about the cutout center so the cue is
  // concentric with the drawn nominal outline.
  const isClearance = cue === 'clearance';
  const expand = isClearance ? (cutout.clearance ?? 0) : 2 * (cutout.chamferWidth ?? 0);
  if (expand <= 0.001 || cutout.shape === 'path') return null;

  // A trapezoid's edges each move out by half the expansion, which changes
  // its taper, so it is not its box scaled.
  if (cutout.shape === 'trapezoid') return trapezoidRing(cutout, expand / 2);

  // Polygon clearance scales width proportionally with depth so the shape
  // stays regular, matching the generator (cutoutBuilder). Other cases add
  // `expand` to both axes.
  const depth = cutout.depth + expand;
  const width =
    isClearance && cutout.shape === 'polygon' && cutout.depth > 0
      ? cutout.width * (depth / cutout.depth)
      : cutout.width + expand;

  const expanded: Cutout = {
    ...cutout,
    x: cutout.x - (width - cutout.width) / 2,
    y: cutout.y - (depth - cutout.depth) / 2,
    width,
    depth,
  };
  return cutoutToPolygon(expanded)?.[0] ?? null;
}
