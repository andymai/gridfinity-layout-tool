/**
 * SVG `<path>` element → ParsedCutoutSpec[] conversion.
 *
 * Splits the path's command stream into contours (each `M` starts a new
 * sub-path) and converts each contour independently, then nests them by the
 * element's fill rule (see {@link nestContours}): a sub-path the rule leaves
 * unfilled becomes an island in the outline around it. Quadratic beziers are
 * elevated to cubic; arcs are converted via `arcToCubicBeziers`.
 *
 * There is no close-path case: `drawCommands` gives `Z` as an explicit line
 * back to the sub-path start, so a closed shape reaches us as a duplicate
 * anchor. `pathPointsToSpec` is what drops it, and what rescues the closing
 * curve's handle from it.
 */

import { SVGPathData as SVGPathDataEnum } from 'svg-pathdata';
import type { PathPoint } from '@/features/bin-designer/types';
import { MAX_CUTOUT_HOLES } from '@/features/bin-designer/types';
import type { ParsedCutoutSpec } from './types';
import { transformPoint, type Matrix } from '@/shared/utils/svg';
import { drawCommands, type DrawCommand } from '@/shared/utils/svg/drawCommands';
import { MAX_SVG_SHAPES, type ViewBox } from './types';
import { makeCornerPoint, pathPointsToSpec } from './svgConvertShapes';
import { DEFAULT_FLATTEN_TOLERANCE, flattenPath } from '@/shared/utils/pathGeometryBezier';
import { outlinesTouch } from '@/shared/utils/outlineSegments';
import { arcToCubicBeziers } from './svgArcToBezier';
import { contactGap, ringContacts, type RingContacts } from './touchingIslands';
import { pointInPolygon, polygonArea, signedArea } from '@/shared/utils/polygon';

export function convertPath(
  el: Element,
  matrix: Matrix,
  viewBox: ViewBox
): ParsedCutoutSpec[] | null {
  const d = el.getAttribute('d');
  if (!d) return null;
  return convertPathData(d, matrix, viewBox, fillRuleOf(el));
}

/** The pockets of one path's `d`, as `rule` paints its sub-paths. Bad path data throws. */
export function convertPathData(
  d: string,
  matrix: Matrix,
  viewBox: ViewBox,
  rule: 'nonzero' | 'evenodd'
): ParsedCutoutSpec[] | null {
  // Split into sub-paths (each M starts a new contour)
  const contours = splitContours(drawCommands(d));
  const specs: ParsedCutoutSpec[] = [];

  for (const contour of contours) {
    const spec = convertContour(contour, matrix, viewBox);
    if (spec) {
      specs.push(spec);
    }
  }

  const nested = nestContours(specs, rule);
  return nested.length > 0 ? nested : null;
}

/** The fill rule an element paints with, from itself or the nearest ancestor that sets one. */
function fillRuleOf(el: Element): 'nonzero' | 'evenodd' {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const styled = /(?:^|;)\s*fill-rule\s*:\s*(nonzero|evenodd)/i.exec(
      node.getAttribute('style') ?? ''
    );
    const rule = (styled?.[1] ?? node.getAttribute('fill-rule') ?? '').trim().toLowerCase();
    if (rule === 'evenodd' || rule === 'nonzero') return rule;
  }
  return 'nonzero';
}

/**
 * One element's sub-paths as the fill rule paints them.
 *
 * A sub-path counts as inside another only when its whole ring is; two that
 * cross are separate pockets, as they always were. One that touches the ring
 * around it is still inside, and as an island it notches that ring's edge
 * instead of standing in it. The fill just inside a ring is the winding of
 * every ring around it plus its own, and just outside the same without its
 * own: a ring with fill inside and none outside is a pocket's outline, the
 * reverse an island. A ring with fill on both sides is painted over and stays
 * a pocket of its own (a separate cut inside the first, as before). `evenodd`
 * reads parity instead of winding.
 *
 * An island belongs to every pocket around it that does not already leave it
 * inside one of its own islands, since each pocket cuts on its own and any one
 * of them would carve the island away. At most {@link MAX_CUTOUT_HOLES}
 * islands are kept per pocket, the largest, as a saved design keeps.
 */
function nestContours(
  specs: readonly ParsedCutoutSpec[],
  rule: 'nonzero' | 'evenodd'
): ParsedCutoutSpec[] {
  // Past the import's own shape limit nesting is wasted work: the file is refused anyway.
  if (specs.length > MAX_SVG_SHAPES) return [...specs];
  const rings = specs.map((s) => flattenPath(s.path ?? []));
  // An open or self-overlapping curve can enclose no net area; it still counts one way.
  const signs = rings.map((r) => (signedArea(r) < 0 ? -1 : 1));
  const area = rings.map(polygonArea);
  const boxes = rings.map(boundsOf);
  const order = specs.map((_, i) => i).sort((a, b) => area[b] - area[a]);
  const gap = contactGap(
    Math.max(0, ...boxes.map((b) => Math.max(b.maxX - b.minX, b.maxY - b.minY)))
  );
  // A ring's box can miss the top of a curve by what its flattening leaves out.
  const slack = gap + DEFAULT_FLATTEN_TOLERANCE;
  const compared = new Map<number, boolean>();
  const touch = (i: number, j: number): boolean => {
    const key = i * specs.length + j;
    const known = compared.get(key) ?? outlinesTouch(rings[i], rings[j]);
    compared.set(key, known);
    return known;
  };
  const contacts = ringContacts(
    specs.map((s) => s.path ?? []),
    gap
  );
  // When no edges meet, inside when one point is: right for a concave outline
  // too, and near linear per pair, since the edge test runs on a grid.
  const nest = (within: RingContacts['liesWithin'], notch: RingContacts['notch']) =>
    nestRings(
      specs,
      order,
      signs,
      (i, j) =>
        area[j] > area[i] &&
        boxWithin(boxes[i], boxes[j], slack) &&
        rings[i].length > 0 &&
        (touch(i, j) ? within(i, j) : pointInPolygon(rings[i][0], rings[j])),
      notch,
      rule
    );
  const nested = nest(contacts.liesWithin, contacts.notch);
  // Without an answer for each contact, a ring that touches another is a pocket of its own.
  return contacts.gaveUp()
    ? nest(
        () => false,
        () => null
      )
    : nested;
}

function nestRings(
  specs: readonly ParsedCutoutSpec[],
  order: readonly number[],
  signs: readonly number[],
  inside: (i: number, j: number) => boolean,
  notch: RingContacts['notch'],
  rule: 'nonzero' | 'evenodd'
): ParsedCutoutSpec[] {
  const ancestors = new Map<number, number[]>();
  order.forEach((i, at) => {
    const around = new Set<number>();
    // From the closest in size: what is around a ring that holds this one holds this one too.
    for (const j of order.slice(0, at).reverse()) {
      if (around.has(j) || !inside(i, j)) continue;
      for (const k of [j, ...(ancestors.get(j) ?? [])]) around.add(k);
    }
    ancestors.set(
      i,
      order.filter((j) => around.has(j))
    );
  });
  const filled = (w: number): boolean => (rule === 'evenodd' ? w % 2 !== 0 : w !== 0);
  const role = new Map<number, 'pocket' | 'island'>();
  for (const i of order) {
    const anc = ancestors.get(i) ?? [];
    const outside = rule === 'evenodd' ? anc.length : anc.reduce((w, j) => w + signs[j], 0);
    const within = rule === 'evenodd' ? anc.length + 1 : outside + signs[i];
    const fin = filled(within);
    const fout = filled(outside);
    // Only a ring with fill outside and none in is an island; anything else imports as before.
    role.set(i, !fin && fout ? 'island' : 'pocket');
  }
  const holesOf = new Map<number, number[]>();
  for (const i of order) {
    if (role.get(i) !== 'island') continue;
    for (const j of ancestors.get(i) ?? []) {
      if (role.get(j) !== 'pocket') continue;
      const held = holesOf.get(j) ?? [];
      // Already inside one of this pocket's islands, so the pocket leaves it alone.
      if (held.some((h) => ancestors.get(i)?.includes(h))) continue;
      holesOf.set(j, [...held, i]);
    }
  }
  return specs.flatMap((spec, i) => {
    if (role.get(i) !== 'pocket') return [];
    const pathsOf = (islands: readonly number[]): PathPoint[][] =>
      islands.map((h) => specs[h].path).filter((path): path is PathPoint[] => path !== undefined);
    const islands = holesOf.get(i) ?? [];
    const notched = notch(i, islands);
    if (!notched) return [withIslands(spec, pathsOf(islands))];
    const clear = pathsOf(notched.clear);
    return notched.pieces.flatMap(({ path, holes }) => {
      const piece = pathPointsToSpec(path);
      if (!piece) return [];
      const ring = flattenPath(path);
      return [withIslands(piece, [...clear.filter((h) => pointInPolygon(h[0], ring)), ...holes])];
    });
  });
}

function withIslands(spec: ParsedCutoutSpec, islands: readonly PathPoint[][]): ParsedCutoutSpec {
  return islands.length > 0 ? { ...spec, holes: islands.slice(0, MAX_CUTOUT_HOLES) } : spec;
}

function boundsOf(ring: readonly { x: number; y: number }[]) {
  const xs = ring.map((p) => p.x);
  const ys = ring.map((p) => p.y);
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}

function boxWithin(
  a: ReturnType<typeof boundsOf>,
  b: ReturnType<typeof boundsOf>,
  gap: number
): boolean {
  return (
    a.minX >= b.minX - gap &&
    a.minY >= b.minY - gap &&
    a.maxX <= b.maxX + gap &&
    a.maxY <= b.maxY + gap
  );
}

/** Split path commands into separate contours (each starting with M). */
function splitContours(commands: DrawCommand[]): DrawCommand[][] {
  const contours: DrawCommand[][] = [];
  let current: DrawCommand[] = [];

  for (const cmd of commands) {
    if (cmd.type === SVGPathDataEnum.MOVE_TO && current.length > 0) {
      contours.push(current);
      current = [];
    }
    current.push(cmd);
  }

  if (current.length > 0) {
    contours.push(current);
  }

  return contours;
}

/** Convert a single path contour to a cutout spec. */
function convertContour(
  commands: DrawCommand[],
  matrix: Matrix,
  viewBox: ViewBox
): ParsedCutoutSpec | null {
  if (commands.length < 2) return null;

  const pathPoints: PathPoint[] = [];
  let currentX = 0;
  let currentY = 0;

  for (let i = 0; i < commands.length; i++) {
    const cmd = commands[i];

    switch (cmd.type) {
      case SVGPathDataEnum.MOVE_TO:
      case SVGPathDataEnum.LINE_TO: {
        currentX = cmd.x;
        currentY = cmd.y;
        pathPoints.push(makeCornerPoint(currentX, currentY, matrix, viewBox));
        break;
      }

      case SVGPathDataEnum.CURVE_TO: {
        // Cubic bezier: C x1 y1 x2 y2 x y
        // cp1 = (cmd.x1, cmd.y1) — outgoing handle of PREVIOUS point
        // cp2 = (cmd.x2, cmd.y2) — incoming handle of THIS point
        const cp1 = transformPoint(cmd.x1, cmd.y1, matrix, viewBox);
        const cp2 = transformPoint(cmd.x2, cmd.y2, matrix, viewBox);
        const endPt = transformPoint(cmd.x, cmd.y, matrix, viewBox);

        if (pathPoints.length > 0) {
          const prev = pathPoints[pathPoints.length - 1];
          pathPoints[pathPoints.length - 1] = {
            ...prev,
            handleOut: { dx: cp1.x - prev.x, dy: cp1.y - prev.y },
            symmetric: false,
          };
        }

        pathPoints.push({
          x: endPt.x,
          y: endPt.y,
          handleIn: { dx: cp2.x - endPt.x, dy: cp2.y - endPt.y },
          handleOut: null,
          symmetric: false,
        });

        currentX = cmd.x;
        currentY = cmd.y;
        break;
      }

      case SVGPathDataEnum.QUAD_TO: {
        // Quadratic bezier: Q x1 y1 x y → elevate to cubic
        const qcp = { x: cmd.x1, y: cmd.y1 };
        const qend = { x: cmd.x, y: cmd.y };
        const cp1x = currentX + (2 / 3) * (qcp.x - currentX);
        const cp1y = currentY + (2 / 3) * (qcp.y - currentY);
        const cp2x = qend.x + (2 / 3) * (qcp.x - qend.x);
        const cp2y = qend.y + (2 / 3) * (qcp.y - qend.y);

        const tCp1 = transformPoint(cp1x, cp1y, matrix, viewBox);
        const tCp2 = transformPoint(cp2x, cp2y, matrix, viewBox);
        const tEnd = transformPoint(qend.x, qend.y, matrix, viewBox);

        if (pathPoints.length > 0) {
          const prev = pathPoints[pathPoints.length - 1];
          pathPoints[pathPoints.length - 1] = {
            ...prev,
            handleOut: { dx: tCp1.x - prev.x, dy: tCp1.y - prev.y },
            symmetric: false,
          };
        }

        pathPoints.push({
          x: tEnd.x,
          y: tEnd.y,
          handleIn: { dx: tCp2.x - tEnd.x, dy: tCp2.y - tEnd.y },
          handleOut: null,
          symmetric: false,
        });

        currentX = cmd.x;
        currentY = cmd.y;
        break;
      }

      case SVGPathDataEnum.ARC: {
        const arcBeziers = arcToCubicBeziers(
          currentX,
          currentY,
          cmd.rX,
          cmd.rY,
          cmd.xRot,
          cmd.lArcFlag ? 1 : 0,
          cmd.sweepFlag ? 1 : 0,
          cmd.x,
          cmd.y
        );

        for (const seg of arcBeziers) {
          const tCp1 = transformPoint(seg.cp1x, seg.cp1y, matrix, viewBox);
          const tCp2 = transformPoint(seg.cp2x, seg.cp2y, matrix, viewBox);
          const tEnd = transformPoint(seg.x, seg.y, matrix, viewBox);

          if (pathPoints.length > 0) {
            const prev = pathPoints[pathPoints.length - 1];
            pathPoints[pathPoints.length - 1] = {
              ...prev,
              handleOut: { dx: tCp1.x - prev.x, dy: tCp1.y - prev.y },
              symmetric: false,
            };
          }

          pathPoints.push({
            x: tEnd.x,
            y: tEnd.y,
            handleIn: { dx: tCp2.x - tEnd.x, dy: tCp2.y - tEnd.y },
            handleOut: null,
            symmetric: false,
          });
        }

        currentX = cmd.x;
        currentY = cmd.y;
        break;
      }
    }
  }

  if (pathPoints.length < 2) return null;

  return pathPointsToSpec(pathPoints);
}
