import { SVGPathData, SVGPathDataTransformer } from 'svg-pathdata';
import type { SVGCommand } from 'svg-pathdata';

export type DrawCommand = Extract<
  SVGCommand,
  {
    type:
      | typeof SVGPathData.MOVE_TO
      | typeof SVGPathData.LINE_TO
      | typeof SVGPathData.CURVE_TO
      | typeof SVGPathData.QUAD_TO
      | typeof SVGPathData.ARC;
  }
>;

function isDrawCommand(command: SVGCommand): command is DrawCommand {
  switch (command.type) {
    case SVGPathData.MOVE_TO:
    case SVGPathData.LINE_TO:
    case SVGPathData.CURVE_TO:
    case SVGPathData.QUAD_TO:
    case SVGPathData.ARC:
      return true;
    default:
      return false;
  }
}

/**
 * Path data as absolute M, L, C, Q and A commands. H, V and Z come back as
 * lines, and S and T as the curves they stand for, so a closed shape ends on a
 * repeat of its first point. Throws on bad path data.
 */
export function drawCommands(d: string): DrawCommand[] {
  return new SVGPathData(d)
    .transform(SVGPathDataTransformer.NORMALIZE_HVZ())
    .transform(SVGPathDataTransformer.NORMALIZE_ST())
    .toAbs()
    .commands.filter(isDrawCommand);
}
