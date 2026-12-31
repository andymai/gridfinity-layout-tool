import type { Result } from '@/core/result';
import { err } from '@/core/result';
import type { ImageDataLike, Point, TraceError } from './types';
import { fillPolygon } from './colorSegment';
import { interiorSeed } from './toolBlobs';
import {
  SNAPPED_TOLERANCE,
  defaultMinArea,
  defaultTolerance,
  detectReference,
  finishTrace,
  type SceneReference,
  type SceneTrace,
  type SceneTraceOptions,
} from './traceScene';
import { pointInPolygon, polygonArea } from '@/shared/utils/polygon';

/**
 * Reference objects that are not tools: the card, and a sheet's markers. A
 * baseplate lies under the tools and a strip across one, so neither counts.
 */
function notToolQuads(reference: SceneReference | null): readonly (readonly Point[])[] {
  switch (reference?.kind) {
    case 'card':
      return [reference.card.corners];
    case 'sheet':
      return reference.fit.cells.map((cell) => cell.outline);
    case 'strip':
      return reference.sheet?.cells.map((cell) => cell.outline) ?? [];
    default:
      return [];
  }
}

/**
 * `ring` with a point at least every `step` pixels. The curve fit scores its
 * error only at the points it is given, so on a simplified ring a cubic could
 * bow far off a long straight edge that is left as its two ends.
 */
function filledIn(ring: readonly Point[], step = 1): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (let k = 0; k < n; k++) {
      out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
    }
  }
  return out;
}

export interface FinishedOutline {
  readonly contour: readonly Point[];
  readonly holes?: readonly (readonly Point[])[];
  /** What the tool is, where the trace says: an AI model's does. */
  readonly name?: string;
}

const seedOf = ({ contour, holes = [] }: FinishedOutline): Point =>
  interiorSeed(contour, 1, 1, holes);

const covers = ({ contour, holes = [] }: FinishedOutline, p: Point): boolean =>
  pointInPolygon(p, contour) && !holes.some((hole) => pointInPolygon(p, hole));

/**
 * Outlines traced elsewhere, at a finer scale than this image and already on
 * their edges, such as the GPU trace service's, given in this image's pixels
 * and perhaps simplified. They take the tail a fresh trace takes (curve fit,
 * symmetry, sizing by `reference`) without the edge snap, and at a snapped
 * outline's tolerance: this image is coarser than they are. An outline on the
 * card or on a sheet's marker goes, and one in another's hole is marked as such.
 */
export function traceSceneFromOutlines(
  outlines: readonly FinishedOutline[],
  size: { readonly width: number; readonly height: number },
  reference: SceneReference | null,
  options: SceneTraceOptions = {}
): Result<SceneTrace, TraceError> {
  const { width, height } = size;
  const minArea = options.minToolAreaPx ?? defaultMinArea(width, height);
  const quads = notToolQuads(reference);
  const kept = outlines
    .filter(
      (outline) =>
        outline.contour.length >= 3 &&
        polygonArea(outline.contour) >= minArea &&
        !quads.some((quad) => pointInPolygon(seedOf(outline), quad))
    )
    .sort((a, b) => polygonArea(b.contour) - polygonArea(a.contour));
  if (kept.length === 0) return err({ code: 'NO_OBJECT', detail: 'No tool found' });
  const raw = kept.map((outline) => {
    const seed = seedOf(outline);
    const inHole = kept.some(
      (other) => other !== outline && (other.holes ?? []).some((hole) => pointInPolygon(seed, hole))
    );
    return {
      contour: filledIn(outline.contour),
      holes: (outline.holes ?? []).map((hole) => filledIn(hole)),
      inHole,
      ...(outline.name ? { name: outline.name } : {}),
    };
  });
  return finishTrace(raw, width, height, reference, {
    ...options,
    simplifyTolerance:
      options.simplifyTolerance ?? Math.min(SNAPPED_TOLERANCE, defaultTolerance(width, height)),
  });
}

/** An outline centred on a card, with an area within this factor of its area, is that card. */
const CARD_LIKE_AREA = 1.5;

export interface OutlinesBeside {
  readonly reference: SceneReference | null;
  readonly outlines: readonly FinishedOutline[];
}

/**
 * The reference to size `outlines` traced elsewhere by, given the one found by
 * itself before they came, and the outlines that are tools.
 *
 * A card lies beside the tools. A found card with a tool on it, or lying on a
 * tool, is something else: in hard light a sheet of paper reads as a card,
 * and so can a tool's straight part. It is looked for again with that quad
 * ruled out and the tools left out, as a tap does, and an outline that is
 * that card goes with it. A tool that only touches a card's edge leaves it be.
 */
export function referenceBesideOutlines(
  image: ImageDataLike,
  outlines: readonly FinishedOutline[],
  reference: SceneReference | null,
  options: SceneTraceOptions = {}
): OutlinesBeside {
  if (reference?.kind !== 'card') return { reference, outlines };
  const { width, height } = image;
  const quad = reference.card.corners;
  const cardArea = polygonArea(quad);
  const centre = {
    x: quad.reduce((sum, p) => sum + p.x, 0) / quad.length,
    y: quad.reduce((sum, p) => sum + p.y, 0) / quad.length,
  };
  const minArea = options.minToolAreaPx ?? defaultMinArea(width, height);
  const tools: FinishedOutline[] = [];
  let overlapped = false;
  for (const outline of outlines) {
    const area = polygonArea(outline.contour);
    const ratio = area / cardArea;
    const onCard = pointInPolygon(seedOf(outline), quad);
    // The card itself, traced as a tool too.
    if (onCard && ratio >= 1 / CARD_LIKE_AREA && ratio <= CARD_LIKE_AREA) continue;
    tools.push(outline);
    // A speck too small to be a tool is no sign the card is something else.
    if (area >= minArea && (onCard || covers(outline, centre))) overlapped = true;
  }
  if (!overlapped) return { reference, outlines };
  const data = new Uint8Array(width * height);
  for (const tool of tools) {
    const inside = fillPolygon(tool.contour, width, height);
    for (const hole of tool.holes ?? []) {
      const open = fillPolygon(hole, width, height);
      for (let i = 0; i < inside.length; i++) if (open[i]) inside[i] = 0;
    }
    for (let i = 0; i < inside.length; i++) if (inside[i]) data[i] = 1;
  }
  const notCard = [...(options.notCard ?? []), quad];
  return {
    reference: detectReference(image, { ...options, notCard }, { width, height, data }),
    outlines: tools,
  };
}
