import { box } from 'brepjs';
import type { DisposalScope, Shape3D } from 'brepjs';
import type { BinParams } from '@/shared/types/bin';
import type { CutoutCavity } from '@/shared/utils/wallCutoutPosition';
import { openCutoutCorners, sideWallEnd } from '@/shared/utils/wallCutoutCorners';
import type {
  OuterCutoutTool,
  OuterSide,
} from '@/features/generation/worker/generators/wallCutoutPaths';

interface SizedOuterTool extends OuterCutoutTool {
  readonly halfDepth: number;
}

export interface CornerCut {
  readonly x: number;
  readonly y: number;
  readonly halfX: number;
  readonly halfY: number;
  readonly zMin: number;
  readonly zMax: number;
}

export interface CornerCutPlan<T extends SizedOuterTool> {
  readonly tools: readonly T[];
  readonly corners: readonly CornerCut[];
}

const sillOf = (tool: OuterCutoutTool): number => tool.topZ - tool.cutHeight;

export function planCornerCuts<T extends SizedOuterTool>(
  params: BinParams,
  cavity: CutoutCavity,
  outerTools: readonly T[]
): CornerCutPlan<T> {
  const bySide = new Map<OuterSide, T>(outerTools.map((tool) => [tool.side, tool]));
  const corners: CornerCut[] = [];

  const roundBelow = (tool: T, end: 'left' | 'right', zMin: number): void => {
    const room = Math.min(tool.cornerSlack[end], zMin - sillOf(tool));
    bySide.set(tool.side, { ...tool, cornerSlack: { ...tool.cornerSlack, [end]: room } });
  };

  for (const { frontBack, leftRight } of openCutoutCorners(params, cavity)) {
    const along = bySide.get(frontBack);
    const across = bySide.get(leftRight);
    if (!along || !across) continue;
    const zMin = Math.max(sillOf(along), sillOf(across));
    roundBelow(along, leftRight, zMin);
    roundBelow(across, sideWallEnd(frontBack), zMin);
    corners.push({
      x: across.position.x,
      y: along.position.y,
      halfX: across.halfDepth,
      halfY: along.halfDepth,
      zMin,
      zMax: along.topZ + along.overshoot,
    });
  }
  return { tools: outerTools.map((tool) => bySide.get(tool.side) ?? tool), corners };
}

export function buildCornerCut(scope: DisposalScope, cut: CornerCut, padding: number): Shape3D {
  const { x, y, halfX, halfY, zMin, zMax } = cut;
  return scope.register(
    box(2 * (halfX + padding), 2 * (halfY + padding), zMax - zMin, {
      at: [x, y, (zMin + zMax) / 2],
    })
  );
}
