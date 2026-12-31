import type { PathPoint } from '@/shared/types/bin';
import { flattenPath } from '@/shared/utils/pathGeometryBezier';
import { minAreaRect } from '@/shared/scanTrace/minAreaRect';
import { nestShapes } from '@/shared/scanTrace/refineScene';
import { pointsToSvgPath } from '@/shared/scanTrace/traceImage';
import { wideHoles } from '@/shared/scanTrace/traceScene';
import type { Point, SceneReference, SceneShape } from '@/shared/scanTrace';

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** A tool's size as it lands: the long and short sides of the smallest box around it. */
export function toolSize(points: readonly Point[]): { long: number; short: number } | null {
  const box = minAreaRect(points);
  return box ? { long: box.width, short: box.height } : null;
}

export function bounds(points: readonly Point[]): {
  minX: number;
  minY: number;
  w: number;
  h: number;
} {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return { minX, minY, w: Math.max(...xs) - minX, h: Math.max(...ys) - minY };
}

export interface ShownShape {
  readonly shape: SceneShape;
  /** Where the tool sits in the scene, for acting on the one the list shows. */
  readonly index: number;
}

/**
 * The tools the review shows: all of them while holes are kept, each with
 * only the holes wide enough to keep, otherwise not one lying in another's
 * hole, which would be a pocket inside a pocket.
 */
export function shownShapes(
  shapes: readonly SceneShape[],
  keepHoles: boolean,
  units: 'mm' | 'px'
): ShownShape[] {
  const indexed = shapes.map((shape, index) => ({ shape, index }));
  if (!keepHoles) return indexed.filter(({ shape }) => shape.inHole !== true);
  const trimmed = shapes.map((shape) => {
    if (!shape.holes) return shape;
    const { holes: _all, ...rest } = shape;
    const holes = wideHoles(shape, units);
    return holes.length > 0 ? { ...rest, holes } : rest;
  });
  // A tool whose hole was too narrow to keep now lies on its ring's material,
  // a pocket inside a pocket, so it goes with the hole.
  return nestShapes(trimmed)
    .map((shape, index) => ({ shape, index }))
    .filter(({ shape, index }) => !(shapes[index].inHole === true && shape.inHole !== true));
}

export function visibleShapes(
  shapes: readonly SceneShape[],
  keepHoles: boolean,
  units: 'mm' | 'px'
): SceneShape[] {
  return shownShapes(shapes, keepHoles, units).map(({ shape }) => shape);
}

/** `shapes` without `gone`, each still marked in a hole only while one holds it. */
export function withoutShape(shapes: readonly SceneShape[], gone: SceneShape): SceneShape[] {
  return nestShapes(shapes.filter((s) => s !== gone));
}

/**
 * A tool's name as an attribute of its path. Only letters, digits and a few
 * marks stay: the value can then close no attribute, and it holds nothing that
 * the server's checks on an outline refuse (`=`, `:`, a tag).
 */
function nameAttr(name: string | undefined): string {
  const plain = (name ?? '')
    .replace(/[^\p{L}\p{M}\p{N}\-.,'()/]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return /[\p{L}\p{N}]/u.test(plain) ? ` data-scan-name="${plain}"` : '';
}

/**
 * One path per tool in a shared 0-origin viewBox, so the outlines import at
 * their true size and keep their places relative to each other.
 */
export function svgFromShapes(
  shapes: readonly SceneShape[],
  units: 'mm' | 'px',
  keepHoles = false,
  reference?: SceneReference | null
): string {
  const { minX, minY, w, h } = bounds(shapes.flatMap((s) => s.outputPoints));
  const local = (points: readonly Point[]) =>
    pointsToSvgPath(points.map((p) => ({ x: p.x - minX, y: p.y - minY })));
  const paths = shapes.map((s) => {
    const holes = keepHoles ? (s.holes ?? []) : [];
    const name = nameAttr(s.name);
    if (holes.length === 0) return `<path${name} d="${local(s.outputPoints)}"/>`;
    // Even-odd, so the desktop reads each hole as an island whichever way it winds.
    const d = [s.outputPoints, ...holes.map((hole) => hole.outputPoints)].map(local).join(' ');
    return `<path${name} d="${d}" fill-rule="evenodd"/>`;
  });
  // Tag mm output so the desktop can skip its scale-confirm step. An assistant
  // reads what in the photo sized it, and a length the reader typed is not in it.
  const typed = reference?.kind === 'ruler' && reference.ruler.fromTool === true;
  const scale = reference && !typed ? ` data-scan-scale="${reference.kind}"` : '';
  const unitsAttr = units === 'mm' ? ` data-scan-units="mm"${scale}` : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${round1(w)} ${round1(h)}"${unitsAttr}>` +
    `${paths.join('')}</svg>`
  );
}

/** A tool's cleaned outline and islands, in millimetres. */
export interface CleanedTool {
  readonly path: readonly PathPoint[];
  readonly holes: readonly (readonly PathPoint[])[];
  /** What an AI trace called the tool. */
  readonly name?: string;
}

const mm = (n: number): string => String(Math.round(n * 1000) / 1000);

function ringData(ring: readonly PathPoint[], dx: number, dy: number): string {
  const at = (x: number, y: number) => `${mm(x - dx)} ${mm(y - dy)}`;
  let d = `M ${at(ring[0].x, ring[0].y)}`;
  for (let i = 1; i <= ring.length; i++) {
    const a = ring[i - 1];
    const b = ring[i % ring.length];
    if (a.handleOut || b.handleIn) {
      const c1 = a.handleOut ? at(a.x + a.handleOut.dx, a.y + a.handleOut.dy) : at(a.x, a.y);
      const c2 = b.handleIn ? at(b.x + b.handleIn.dx, b.y + b.handleIn.dy) : at(b.x, b.y);
      d += ` C ${c1} ${c2} ${at(b.x, b.y)}`;
    } else if (i < ring.length) {
      d += ` L ${at(b.x, b.y)}`;
    }
  }
  return `${d} Z`;
}

/**
 * Cleaned tools as the millimetre SVG a scan uploads, curves kept as cubic
 * steps so they arrive as handles rather than as many short lines.
 */
export function svgFromCleaned(tools: readonly CleanedTool[]): string {
  const { minX, minY, w, h } = bounds(tools.flatMap((tool) => flattenPath(tool.path)));
  const paths = tools.map((tool) => {
    const d = [tool.path, ...tool.holes].map((ring) => ringData(ring, minX, minY)).join(' ');
    const name = nameAttr(tool.name);
    return tool.holes.length > 0
      ? `<path${name} d="${d}" fill-rule="evenodd"/>`
      : `<path${name} d="${d}"/>`;
  });
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${round1(w)} ${round1(h)}" data-scan-units="mm">` +
    `${paths.join('')}</svg>`
  );
}
