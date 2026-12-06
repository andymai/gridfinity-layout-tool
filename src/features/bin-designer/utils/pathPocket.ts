import { SVGPathData } from 'svg-pathdata';
import { CUTOUT_CHANGE_LIMITS } from '@/agent/contract';
import type { NewPathPocket } from '@/agent/contract';
import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { islandsApart } from '@/shared/outlineCleanup';
import { flattenPath } from '@/shared/utils/pathGeometryBezier';
import { IDENTITY } from '@/shared/utils/svg';
import { drawnRegion } from '../components/OutlineCleanup/cleanupFrame';
import { translatePathPoints } from '../components/panel/CutoutsSection/pathGeometry';
import { isSelfIntersecting } from '../components/panel/CutoutsSection/pathGeometrySegments';
import {
  DEFAULT_CUT_DEPTH,
  specToCutout,
} from '../components/panel/CutoutsSection/svgImport/specToCutout';
import { convertPathData } from '../components/panel/CutoutsSection/svgImport/svgConvertPath';
import { pathPointsToSpec } from '../components/panel/CutoutsSection/svgImport/svgConvertShapes';
import type { ParsedCutoutSpec } from '../components/panel/CutoutsSection/svgImport/types';
import type { Cutout, PathPoint } from '../types';

const { PATH_POINTS, PATH_HOLES, POSITION_MM, SIZE_MIN_MM, SIZE_MM } = CUTOUT_CHANGE_LIMITS;

const corner = ([x, y]: readonly [number, number]): PathPoint => ({
  x,
  y,
  handleIn: null,
  handleOut: null,
  symmetric: false,
});

// SVG has y down and the floor has y up; a box of no height flips y about 0, and x and y then place the outline.
const FLIP = { minX: 0, minY: 0, width: 0, height: 0 };

// Above the rounding of a ring whose points lie on one line; a small pocket or island is the pocket checks' to name.
const AREA_MIN_MM2 = 1e-6;

function ringArea(ring: readonly PathPoint[]): number {
  const flat = flattenPath(ring);
  const twice = flat.reduce((sum, p, i) => {
    const q = flat[(i + 1) % flat.length];
    return sum + p.x * q.y - q.x * p.y;
  }, 0);
  return Math.abs(twice) / 2;
}

const LENGTHS = ['x', 'y', 'x1', 'y1', 'x2', 'y2', 'rX', 'rY'] as const;

// Path data is input from anyone: the converter nests each pair of sub-paths, and it
// flattens each curve at a fixed step, so both get their bound before it runs.
/** Why the converter does not take the path data, or null when it does. */
function pathDataProblem(d: string): string | null {
  let commands: SVGPathData['commands'];
  try {
    commands = new SVGPathData(d).toAbs().commands;
  } catch {
    return 'd is not SVG path data.';
  }
  const rings = commands.filter((command) => command.type === SVGPathData.MOVE_TO).length;
  if (rings > PATH_HOLES + 1) {
    return `d has ${rings} sub-paths. One outline and its islands have ${PATH_HOLES + 1} at most.`;
  }
  const far = commands.some((command) =>
    LENGTHS.some((key) => {
      const value = (command as Partial<Record<(typeof LENGTHS)[number], number>>)[key];
      return value !== undefined && !(Math.abs(value) <= POSITION_MM);
    })
  );
  return far ? `Each number of d is in mm, from ${-POSITION_MM} to ${POSITION_MM}.` : null;
}

function specOf(pocket: NewPathPocket): ParsedCutoutSpec | string {
  if (pocket.points !== undefined) {
    const spec = pathPointsToSpec(pocket.points.map(corner));
    if (spec === null) return 'The points give an outline with no area.';
    const holes = (pocket.holes ?? []).map((ring) => pathPointsToSpec(ring.map(corner))?.path);
    if (holes.some((ring) => ring === undefined)) return 'A ring of holes has no area.';
    return holes.length === 0 ? spec : { ...spec, holes: holes as PathPoint[][] };
  }
  const problem = pathDataProblem(pocket.d ?? '');
  if (problem !== null) return problem;
  let specs: ParsedCutoutSpec[] | null;
  try {
    specs = convertPathData(pocket.d ?? '', IDENTITY, FLIP, 'nonzero');
  } catch {
    return 'd is not SVG path data.';
  }
  if (specs === null) return 'd gives no outline with an area.';
  if (specs.length > 1) {
    return `d gives ${specs.length} outlines that are apart or cross. Give one outline for each pocket; a sub-path inside it is an island.`;
  }
  return specs[0];
}

/**
 * The pocket that the editor's SVG import makes from one outline, placed with
 * the lower-left corner of its box at the pocket's x and y. The reason, in
 * English, when the builder would not cut the outline as drawn.
 */
export function pathPocketCutout(pocket: NewPathPocket, id: string): Result<Cutout, string> {
  const spec = specOf(pocket);
  if (typeof spec === 'string') return err(spec);
  const drawn = specToCutout(spec, {
    cutDepth: pocket.cutDepth ?? DEFAULT_CUT_DEPTH,
    idFactory: () => id,
  });
  const rings = [drawn.path ?? [], ...(drawn.holes ?? [])];
  if (rings.some((ring) => ring.length < 3)) {
    return err('Each ring of the outline needs 3 points or more that are apart.');
  }
  if (rings.some((ring) => ring.length > PATH_POINTS)) {
    return err(`A ring of the outline has more than ${PATH_POINTS} points.`);
  }
  if (rings.length - 1 > PATH_HOLES) {
    return err(`The outline has more than ${PATH_HOLES} islands.`);
  }
  if (
    Math.min(drawn.width, drawn.depth) < SIZE_MIN_MM ||
    Math.max(drawn.width, drawn.depth) > SIZE_MM
  ) {
    return err(`The box of the outline is from ${SIZE_MIN_MM} to ${SIZE_MM} mm on each side.`);
  }
  if (rings.some(isSelfIntersecting)) {
    return err('A ring of the outline crosses itself, so the builder does not cut it as drawn.');
  }
  if (rings.some((ring) => ringArea(ring) < AREA_MIN_MM2)) {
    return err('A ring of the outline has no area, so it cuts no pocket.');
  }
  const region = drawnRegion(drawn);
  if (region === null || !islandsApart(region)) {
    return err(
      'The islands cross or touch the outline or each other, lie outside it, or lie inside another island.'
    );
  }
  const dx = pocket.x - drawn.x;
  const dy = pocket.y - drawn.y;
  return ok({
    ...drawn,
    x: pocket.x,
    y: pocket.y,
    path: translatePathPoints(drawn.path ?? [], dx, dy),
    ...(drawn.holes ? { holes: drawn.holes.map((ring) => translatePathPoints(ring, dx, dy)) } : {}),
  });
}
