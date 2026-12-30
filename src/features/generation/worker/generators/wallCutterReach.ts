import type { BinParams } from '@/shared/types/bin';
import type { InteriorDividerSegment } from '@/features/generation/worker/generators/compartmentDividerSegments';
import type { WallCutoutTool } from '@/features/generation/worker/generators/wallCutoutPaths';
import { lipInnerReachMm } from '@/shared/utils/lipNotchPlan';
import { wallCutterDepthMm } from '@/shared/utils/wallCutoutPosition';

const CUTTER_CLEARANCE_MM = 0.5;

export function outerCutterHalfDepth(
  params: BinParams,
  hasLip: boolean,
  { x, y, rotateZ }: WallCutoutTool['position'],
  dividers: readonly InteriorDividerSegment[]
): number {
  const full = wallCutterDepthMm(params, hasLip) / 2;
  if (params.walls.interior.enabled) return full;

  const alongY = rotateZ !== 0;
  const wallAt = alongY ? x : y;
  const outward = Math.sign(wallAt);
  let gap = Infinity;
  for (const seg of dividers) {
    if ((seg.grid.between === 'columns') !== alongY) continue;
    const rad = (seg.rotateZ * Math.PI) / 180;
    const alongShare = Math.abs(alongY ? Math.cos(rad) : Math.sin(rad));
    const acrossShare = Math.abs(alongY ? Math.sin(rad) : Math.cos(rad));
    const halfExtent = (seg.wallLen * alongShare + params.compartments.thickness * acrossShare) / 2;
    const top = outward * (alongY ? seg.x : seg.y);
    const foot = outward * (alongY ? seg.footX : seg.footY);
    gap = Math.min(gap, Math.abs(wallAt) - Math.max(top, foot) - halfExtent);
  }
  const needed =
    Math.max(params.wallThickness, hasLip ? lipInnerReachMm(params) : 0) + CUTTER_CLEARANCE_MM;
  return Math.min(full, Math.max(needed, gap));
}
