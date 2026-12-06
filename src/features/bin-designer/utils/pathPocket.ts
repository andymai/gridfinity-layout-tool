import { CUTOUT_CHANGE_LIMITS } from '@/agent/contract';
import type { NewPathPocket } from '@/agent/contract';
import { islandsApart } from '@/shared/outlineCleanup';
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

const { PATH_POINTS, PATH_HOLES, SIZE_MIN_MM, SIZE_MM } = CUTOUT_CHANGE_LIMITS;

const corner = ([x, y]: readonly [number, number]): PathPoint => ({
  x,
  y,
  handleIn: null,
  handleOut: null,
  symmetric: false,
});

// SVG has y down and the floor has y up; a box of no height flips y about 0, and x and y then place the outline.
const FLIP = { minX: 0, minY: 0, width: 0, height: 0 };

function specOf(pocket: NewPathPocket): ParsedCutoutSpec | string {
  if (pocket.points !== undefined) {
    const spec = pathPointsToSpec(pocket.points.map(corner));
    if (spec === null) return 'The points give an outline with no area.';
    const holes = (pocket.holes ?? []).map((ring) => pathPointsToSpec(ring.map(corner))?.path);
    if (holes.some((ring) => ring === undefined)) return 'A ring of holes has no area.';
    return holes.length === 0 ? spec : { ...spec, holes: holes as PathPoint[][] };
  }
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
export function pathPocketCutout(pocket: NewPathPocket, id: string): Cutout | { reason: string } {
  const spec = specOf(pocket);
  if (typeof spec === 'string') return { reason: spec };
  const drawn = specToCutout(spec, {
    cutDepth: pocket.cutDepth ?? DEFAULT_CUT_DEPTH,
    idFactory: () => id,
  });
  const rings = [drawn.path ?? [], ...(drawn.holes ?? [])];
  if (rings.some((ring) => ring.length < 3)) {
    return { reason: 'Each ring of the outline needs 3 points or more that are apart.' };
  }
  if (rings.some((ring) => ring.length > PATH_POINTS)) {
    return { reason: `A ring of the outline has more than ${PATH_POINTS} points.` };
  }
  if (rings.length - 1 > PATH_HOLES) {
    return { reason: `The outline has more than ${PATH_HOLES} islands.` };
  }
  if (
    Math.min(drawn.width, drawn.depth) < SIZE_MIN_MM ||
    Math.max(drawn.width, drawn.depth) > SIZE_MM
  ) {
    return {
      reason: `The box of the outline is from ${SIZE_MIN_MM} to ${SIZE_MM} mm on each side.`,
    };
  }
  if (rings.some(isSelfIntersecting)) {
    return {
      reason: 'A ring of the outline crosses itself, so the builder does not cut it as drawn.',
    };
  }
  const region = drawnRegion(drawn);
  if (region === null || !islandsApart(region)) {
    return {
      reason:
        'The islands cross or touch the outline or each other, lie outside it, or lie inside another island.',
    };
  }
  const dx = pocket.x - drawn.x;
  const dy = pocket.y - drawn.y;
  return {
    ...drawn,
    x: pocket.x,
    y: pocket.y,
    path: translatePathPoints(drawn.path ?? [], dx, dy),
    ...(drawn.holes ? { holes: drawn.holes.map((ring) => translatePathPoints(ring, dx, dy)) } : {}),
  };
}
