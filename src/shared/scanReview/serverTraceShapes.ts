import { traceRegion } from '@/shared/scanTrace/traceScene';
import type { SceneTraceOptions } from '@/shared/scanTrace/traceScene';
import type { FinishedOutline, Point, SceneReference, SceneShape } from '@/shared/scanTrace';

/** The service takes at most this many hint boxes. */
const MAX_HINTS = 32;

/**
 * A baseplate's sockets lie under the tools and a strip lies across one. Only
 * the on-device trace knows to look past them, so these stay on the device.
 */
const DEVICE_ONLY: ReadonlySet<SceneReference['kind']> = new Set(['baseplate', 'strip']);

export const serverTraces = (reference: SceneReference | null): boolean =>
  !(reference && DEVICE_ONLY.has(reference.kind));

export interface Reply {
  readonly width: number;
  readonly height: number;
  readonly outlines: FinishedOutline[];
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

export function ringFrom(value: unknown, scale: Point): Point[] | null {
  if (!Array.isArray(value)) return null;
  const ring: Point[] = [];
  for (const pair of value) {
    if (!Array.isArray(pair) || pair.length !== 2) return null;
    const [x, y] = pair as unknown[];
    if (typeof x !== 'number' || typeof y !== 'number') return null;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    ring.push({ x: x * scale.x, y: y * scale.y });
  }
  return ring;
}

/** The service's outlines, scaled from its photo pixels to the canvas's. */
export function replyFrom(body: unknown, canvas: { width: number; height: number }): Reply | null {
  if (!isRecord(body)) return null;
  const { width, height, tools } = body;
  if (typeof width !== 'number' || typeof height !== 'number' || !(width > 0 && height > 0)) {
    return null;
  }
  if (!Array.isArray(tools)) return null;
  const scale = { x: canvas.width / width, y: canvas.height / height };
  const outlines: FinishedOutline[] = [];
  for (const tool of tools) {
    if (!isRecord(tool) || !Array.isArray(tool.holes)) return null;
    const contour = ringFrom(tool.outline, scale);
    const holes = tool.holes.map((hole) => ringFrom(hole, scale));
    if (!contour || holes.some((hole) => hole === null)) return null;
    outlines.push({ contour, holes: holes.filter((hole): hole is Point[] => hole !== null) });
  }
  return { width, height, outlines };
}

/** The colour pass's tools as boxes in photo pixels, largest first, for the service to redraw any its detector misses. */
function hintBoxes(
  hints: readonly SceneShape[],
  up: Point,
  photo: { width: number; height: number }
): number[][] {
  const boxes: number[][] = [];
  for (const { imagePoints } of hints) {
    if (boxes.length === MAX_HINTS) break;
    const xs = imagePoints.map((p) => p.x * up.x);
    const ys = imagePoints.map((p) => p.y * up.y);
    const x0 = Math.max(0, Math.min(...xs));
    const y0 = Math.max(0, Math.min(...ys));
    const x1 = Math.min(photo.width, Math.max(...xs));
    const y1 = Math.min(photo.height, Math.max(...ys));
    if (x1 > x0 && y1 > y0) boxes.push([x0, y0, x1, y1]);
  }
  return boxes;
}

/** What a photo asks of the trace service: where to look and the colour pass's tools, in the sent photo's pixels. */
export function serverAsk(
  reference: SceneReference | null,
  hints: readonly SceneShape[],
  options: SceneTraceOptions,
  up: Point,
  sent: { width: number; height: number }
): { region: number[][] | null; hints: number[][] } {
  const region = traceRegion(reference, options);
  return {
    region: region ? region.map((p) => [p.x * up.x, p.y * up.y]) : null,
    hints: hintBoxes(hints, up, sent),
  };
}
