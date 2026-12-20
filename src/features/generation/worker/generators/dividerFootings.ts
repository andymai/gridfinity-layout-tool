/**
 * The solid ground that the walls inside a bin need where its floor opens under
 * them: its dividers, and a divider or an outer wall that is thicker for a pull tab.
 */

import { cut, draw, fuseAll, intersect, unwrap } from 'brepjs';
import type { DisposalScope, Drawing, Shape3D, ValidSolid } from 'brepjs';
import {
  dividerConstruction,
  dividersRiseIntoLip,
  interiorOutline,
} from '@/shared/utils/compartmentCavities';
import type { ConvexRegion } from '@/shared/utils/convexRegion';
import { dividerFootprints } from '@/shared/utils/dividerRuns';
import { centerTabFoot, hasPullTabInset } from '@/shared/utils/pullTabPlan';
import { resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';
import { convexHull } from '@/shared/scanTrace/minAreaRect';
import { buildCompartmentCavityDrawings } from './compartmentCavities';
import type { PipelineContext } from './pipeline/types';

export interface DividerFootings {
  /** Where the floor may open. Empty is everywhere. */
  readonly within: readonly Drawing[];
  /** Where it may not. */
  readonly around: readonly Drawing[];
}

function drawingOf([first, ...rest]: ConvexRegion): Drawing {
  return rest.reduce((pen, [x, y]) => pen.lineTo([x, y]), draw([first[0], first[1]])).close();
}

/**
 * Null where no such wall stands on the floor. `reach` is how far up a tool cuts
 * the dividers themselves: a leaning one moves sideways within that height.
 */
export function dividerFootings(
  { params, dimensions: dim }: Pick<PipelineContext, 'params' | 'dimensions'>,
  reach = 0
): DividerFootings | null {
  if (dim.solid) return null;
  const { innerW, innerD, innerOffsetX, innerOffsetY } = dim;
  const footprints = (above: number) => {
    const height = resolveCompartmentDividerHeight(
      params.compartments.dividerHeight,
      dim.interiorHeight,
      dividersRiseIntoLip(params, dim)
    );
    return dividerFootprints(params.compartments, innerW, innerD, Math.max(0, height - above));
  };
  const grounds = (): ConvexRegion[] => {
    const higher = footprints(reach);
    return footprints(0).map((foot, i) =>
      convexHull([...foot, ...higher[i]].map(([x, y]) => ({ x, y }))).map(({ x, y }) => [x, y])
    );
  };
  const place = (drawings: readonly Drawing[]): readonly Drawing[] =>
    drawings.map((drawing) => drawing.translate(innerOffsetX, innerOffsetY));

  const tab = centerTabFoot(params, {
    ...dim,
    rimZ: dim.wallHeight + dim.collarHeight,
    floorZ: dim.floorThickness,
  });
  const tabs = tab ? [drawingOf(tab)] : [];
  const construction = dividerConstruction(params, dim);
  if (construction === 'cut') {
    const cavities = buildCompartmentCavityDrawings(params, innerW, innerD);
    return { within: place(cavities), around: place(tabs) };
  }
  const within = hasPullTabInset(params) ? [drawingOf(interiorOutline(dim))] : [];
  const around = construction === 'walls' ? [...grounds().map(drawingOf), ...tabs] : [];
  if (within.length === 0 && around.length === 0) return null;
  return { within: place(within), around: place(around) };
}

/** Gives a cut that narrows a tool which opens the floor, so that the ground under the walls stays. */
export function footingClip(
  scope: DisposalScope,
  { within, around }: DividerFootings,
  bottom: number,
  height: number
): (tool: Shape3D) => Shape3D {
  const regionOf = (drawings: readonly Drawing[]): ValidSolid | null => {
    if (drawings.length === 0) return null;
    const prisms = drawings.map(
      (drawing) => scope.register(drawing.sketchOnPlane('XY', bottom).extrude(height)) as ValidSolid
    );
    return scope.register(unwrap(fuseAll(prisms)));
  };
  const inside = regionOf(within);
  const outside = regionOf(around);
  return (tool) => {
    if (!inside) return outside ? unwrap(cut(tool as ValidSolid, outside)) : tool;
    const narrowed = unwrap(intersect(tool as ValidSolid, inside));
    if (!outside) return narrowed;
    const clipped = unwrap(cut(narrowed, outside));
    if (clipped !== narrowed) narrowed.delete();
    return clipped;
  };
}
