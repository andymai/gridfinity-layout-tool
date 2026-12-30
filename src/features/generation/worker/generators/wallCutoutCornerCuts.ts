import { box } from 'brepjs';
import type { DisposalScope, Shape3D } from 'brepjs';
import type { OpenCutoutCorner } from '@/shared/utils/wallCutoutCorners';
import {
  sillOf,
  type OuterCutoutTool,
} from '@/features/generation/worker/generators/wallCutoutPaths';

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

export function planCornerCuts(
  openCorners: readonly OpenCutoutCorner[],
  outerTools: readonly SizedOuterTool[],
  depthPadding: number
): CornerCut[] {
  const bySide = new Map(outerTools.map((tool) => [tool.side, tool]));
  return openCorners.flatMap(({ frontBack, leftRight }) => {
    const along = bySide.get(frontBack);
    const across = bySide.get(leftRight);
    if (!along || !across) return [];
    const halfX = across.halfDepth + depthPadding;
    const halfY = along.halfDepth + depthPadding;
    return {
      xMin: across.position.x - halfX,
      xMax: across.position.x + halfX,
      yMin: along.position.y - halfY,
      yMax: along.position.y + halfY,
      zMin: Math.max(sillOf(along), sillOf(across)),
      zMax: along.topZ + along.overshoot,
    };
  });
}

export function buildCornerCut(scope: DisposalScope, c: CornerCut): Shape3D {
  const at: [number, number, number] = [
    (c.xMin + c.xMax) / 2,
    (c.yMin + c.yMax) / 2,
    (c.zMin + c.zMax) / 2,
  ];
  return scope.register(box(c.xMax - c.xMin, c.yMax - c.yMin, c.zMax - c.zMin, { at }));
}
