import { box } from 'brepjs';
import type { DisposalScope, Shape3D } from 'brepjs';
import { sideWallEnd, type OpenCutoutCorner } from '@/shared/utils/wallCutoutCorners';
import type { OuterCutoutTool } from '@/features/generation/worker/generators/wallCutoutPaths';

interface SizedOuterTool extends OuterCutoutTool {
  readonly halfDepth: number;
}

export interface CornerCut {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
  readonly zMin: number;
  readonly zMax: number;
}

const sillOf = (tool: OuterCutoutTool): number => tool.topZ - tool.cutHeight;

export function planCornerCuts(
  openCorners: readonly OpenCutoutCorner[],
  outerTools: readonly SizedOuterTool[],
  depthPadding: number
): { tools: SizedOuterTool[]; corners: CornerCut[] } {
  const bySide = new Map(outerTools.map((tool) => [tool.side, tool]));
  const corners: CornerCut[] = [];

  const roundBelow = (tool: SizedOuterTool, end: 'left' | 'right', zMin: number): void => {
    const room = Math.min(tool.cornerSlack[end], zMin - sillOf(tool));
    bySide.set(tool.side, { ...tool, cornerSlack: { ...tool.cornerSlack, [end]: room } });
  };

  for (const { frontBack, leftRight } of openCorners) {
    const along = bySide.get(frontBack);
    const across = bySide.get(leftRight);
    if (!along || !across) continue;
    const zMin = Math.max(sillOf(along), sillOf(across));
    roundBelow(along, leftRight, zMin);
    roundBelow(across, sideWallEnd(frontBack), zMin);
    const halfX = across.halfDepth + depthPadding;
    const halfY = along.halfDepth + depthPadding;
    corners.push({
      xMin: across.position.x - halfX,
      xMax: across.position.x + halfX,
      yMin: along.position.y - halfY,
      yMax: along.position.y + halfY,
      zMin,
      zMax: along.topZ + along.overshoot,
    });
  }
  return { tools: [...bySide.values()], corners };
}

export function buildCornerCut(scope: DisposalScope, c: CornerCut): Shape3D {
  const at: [number, number, number] = [
    (c.xMin + c.xMax) / 2,
    (c.yMin + c.yMax) / 2,
    (c.zMin + c.zMax) / 2,
  ];
  return scope.register(box(c.xMax - c.xMin, c.yMax - c.yMin, c.zMax - c.zMin, { at }));
}
