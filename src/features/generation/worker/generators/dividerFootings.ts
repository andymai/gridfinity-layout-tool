/** The solid ground that a divider needs where a bin's floor opens under it. */

import { cut, draw, fuseAll, intersect, unwrap } from 'brepjs';
import type { DisposalScope, Drawing, Shape3D, ValidSolid } from 'brepjs';
import { dividerConstruction } from '@/shared/utils/compartmentCavities';
import { dividerFootprints } from '@/shared/utils/dividerRuns';
import { resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';
import { buildCompartmentCavityDrawings } from './compartmentCavities';
import type { PipelineContext } from './pipeline/types';

export interface DividerFootings {
  /** `between`: the cavities that leave the dividers standing. `under`: where the dividers stand. */
  readonly outlines: 'between' | 'under';
  readonly drawings: readonly Drawing[];
}

/** Null where no divider stands on the floor. */
export function dividerFootings({
  params,
  dimensions: dim,
}: Pick<PipelineContext, 'params' | 'dimensions'>): DividerFootings | null {
  const construction = dim.solid ? 'none' : dividerConstruction(params, dim);
  if (construction === 'none') return null;
  const { innerW, innerD, innerOffsetX, innerOffsetY } = dim;
  const drawings =
    construction === 'cut'
      ? buildCompartmentCavityDrawings(params, innerW, innerD)
      : dividerFootprints(
          params.compartments,
          innerW,
          innerD,
          resolveCompartmentDividerHeight(params.compartments.dividerHeight, dim.interiorHeight)
        ).map(([first, ...rest]) =>
          rest.reduce((pen, [x, y]) => pen.lineTo([x, y]), draw([...first])).close()
        );
  return {
    outlines: construction === 'cut' ? 'between' : 'under',
    drawings: drawings.map((drawing) => drawing.translate(innerOffsetX, innerOffsetY)),
  };
}

/** Gives a cut that narrows a tool which opens the floor, so that the ground under the dividers stays. */
export function footingClip(
  scope: DisposalScope,
  { outlines, drawings }: DividerFootings,
  bottom: number,
  height: number
): (tool: Shape3D) => Shape3D {
  const prisms = drawings.map(
    (drawing) => scope.register(drawing.sketchOnPlane('XY', bottom).extrude(height)) as ValidSolid
  );
  const region = scope.register(unwrap(fuseAll(prisms)));
  const narrow = outlines === 'between' ? intersect : cut;
  return (tool) => unwrap(narrow(tool as ValidSolid, region));
}
