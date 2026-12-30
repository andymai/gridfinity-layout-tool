import { err, isOk, ok, type Result } from '@/core/result';
import { SLOW, within } from '@/shared/utils/within';
import { outlinesFromServer, type ServerStep } from './serverTrace';
import { serverTraceAllowed } from './serverTraceConsent';
import {
  detectReference,
  interiorSeed,
  referenceBesideOutlines,
  sameReference,
  seededAgrees,
  segmentAt,
  sizedShape,
  traceScene,
  traceSceneFromOutlines,
  traceSceneSegmented,
  withLostReach,
  withReference,
  withRefinedShape,
  type ImageDataLike,
  type Point,
  type SceneReference,
  type SceneShape,
  type SceneTrace,
  type SceneTraceOptions,
  type SoftMask,
} from '@/shared/scanTrace';
import { pointInPolygon } from '@/shared/utils/polygon';

export { cardOptions } from './cardSize';
export {
  bounds,
  shownShapes,
  svgFromCleaned,
  svgFromShapes,
  toolSize,
  visibleShapes,
  withoutShape,
} from './scanShapes';
export type { CleanedTool, ShownShape } from './scanShapes';

/**
 * The model redraws at most this many tools on its own. A busy surface can
 * turn up dozens of pieces, and each pass takes a noticeable moment on a phone.
 */
export const MAX_AUTO_REFINE = 8;

/** Nothing traced; or, for a tap, the model could not run. */
export type TraceFlowError = 'noObject' | 'modelFailed';

export interface TracedScene {
  readonly scene: SceneTrace;
  /** False when the model could not run, so a tap would do nothing. */
  readonly canRefine: boolean;
}

/**
 * Every tool in the photo. The colour pass finds them and the model redraws
 * each, keeping a redraw only where it agrees; when the colour pass finds
 * nothing, the model tries the middle of the region searched, or of the
 * frame, and a tool it finds outside that region is not taken.
 *
 * `reference` sizes the photo when one is already settled, such as a ruler
 * the user drew; left out, the photo's own reference is found.
 *
 * The GPU trace service sharpens the result afterwards, beside it
 * (`sharpenOnServer`), so the reader never waits on the server.
 */
/** Thrown by `traceAll` when the tracer's model did not answer in `limitMs` and no outline exists without it. */
export class SlowTraceError extends Error {}

/**
 * `limitMs` bounds each wait for the tracer's model, which downloads on first
 * use. Past it, the outlines found without the model stand. With none,
 * `SlowTraceError` is thrown.
 */
export async function traceAll(
  canvas: HTMLCanvasElement,
  image: ImageDataLike,
  options: SceneTraceOptions,
  reference?: SceneReference | null,
  limitMs?: number
): Promise<Result<TracedScene, 'noObject'>> {
  const segment = async (seed: { x: number; y: number }): Promise<SoftMask> => {
    if (limitMs === undefined) return segmentAt(canvas, seed);
    const soft = await within(segmentAt(canvas, seed), limitMs);
    if (soft === SLOW) throw new SlowTraceError();
    return soft;
  };
  const found = reference === undefined ? detectReference(image, options) : reference;
  const classical = traceScene(image, options, found);
  if (!isOk(classical)) {
    const { region } = options;
    const seed = region
      ? {
          x: region.reduce((sum, p) => sum + p.x, 0) / region.length / image.width,
          y: region.reduce((sum, p) => sum + p.y, 0) / region.length / image.height,
        }
      : { x: 0.5, y: 0.5 };
    try {
      const soft = await segment(seed);
      const traced =
        reference === undefined
          ? traceSceneSegmented(image, soft, options)
          : traceSceneSegmented(image, soft, options, reference);
      if (!isOk(traced)) return err('noObject');
      const [shape] = traced.value.shapes;
      const holes = (shape.holes ?? []).map((h) => h.imagePoints);
      if (region && !pointInPolygon(interiorSeed(shape.imagePoints, 1, 1, holes), region)) {
        return err('noObject');
      }
      return ok({ scene: traced.value, canRefine: true });
    } catch (caught) {
      if (caught instanceof SlowTraceError) throw caught;
      return err('noObject');
    }
  }
  let scene = classical.value;
  for (const shape of scene.shapes.slice(0, MAX_AUTO_REFINE)) {
    const index = scene.shapes.indexOf(shape);
    // Already folded into an earlier redraw of the same tool.
    if (index === -1) continue;
    let soft: SoftMask;
    try {
      const holes = (shape.holes ?? []).map((h) => h.imagePoints);
      soft = await segment(interiorSeed(shape.imagePoints, image.width, image.height, holes));
    } catch {
      return ok({ scene, canRefine: false });
    }
    const refined = traceSceneSegmented(image, soft, options, scene.reference);
    if (isOk(refined)) {
      scene = withRefinedShape(scene, withReach(shape, refined.value, options), {
        kind: 'seeded',
        index,
      });
    }
  }
  return ok({ scene, canRefine: true });
}

/**
 * The scene as the GPU trace service draws it: `none` when it found no tool,
 * null when it cannot trace the photo or the reader did not allow it. The
 * device's tools, when it found any, go as hints. A reference found in the
 * photo is checked against the tools the server drew; one the reader set is
 * kept. `onStep` hears each step as the server takes it.
 */
export async function sharpenOnServer(
  input: {
    readonly canvas: HTMLCanvasElement;
    readonly image: ImageDataLike;
    readonly hints: readonly SceneShape[];
    readonly reference: SceneReference | null;
    readonly foundByItself: boolean;
    readonly options: SceneTraceOptions;
  },
  onStep: (step: ServerStep) => void = () => {},
  signal?: AbortSignal
): Promise<SceneTrace | 'none' | null> {
  if (!(await serverTraceAllowed())) return null;
  const { canvas, image, hints, reference, foundByItself, options } = input;
  const outlines = await outlinesFromServer(canvas, hints, reference, options, onStep, signal);
  if (!outlines) return null;
  const beside = foundByItself
    ? referenceBesideOutlines(image, outlines, reference, options)
    : { reference, outlines };
  const scene = traceSceneFromOutlines(beside.outlines, image, beside.reference, options);
  return isOk(scene) ? scene.value : 'none';
}

/**
 * The model's redraw of `colour`, with any long thin part it left out, such as
 * a shaft, joined back on and sized like the rest of the scene. Only a redraw
 * that agrees on its own gets the parts: joined, a wrong one could pass.
 */
function withReach(
  colour: SceneShape,
  redrawn: SceneTrace,
  options: SceneTraceOptions
): SceneShape {
  const [shape] = redrawn.shapes;
  if (!seededAgrees(colour, shape)) return shape;
  const joined = withLostReach(colour.imagePoints, shape.imagePoints);
  if (!joined) return shape;
  return sizedShape({ ...shape, imagePoints: joined }, redrawn.reference, options);
}

/**
 * `scene` with the tool at `seed` (0 to 1) redrawn by the model, or added if
 * the colour pass missed it.
 *
 * The tap re-solves the reference with the tapped tool left out, so a
 * card-shaped tool taken for the card gives way to the real one. When that
 * moves the reference, the other outlines are re-sized against it, not
 * traced again, so a tool the user removed stays removed. A `locked`
 * reference, one the user set by hand, is kept as it is.
 */
export async function traceTap(
  canvas: HTMLCanvasElement,
  image: ImageDataLike,
  scene: SceneTrace,
  seed: Point,
  options: SceneTraceOptions,
  locked = false
): Promise<Result<SceneTrace, TraceFlowError>> {
  let soft: SoftMask;
  try {
    soft = await segmentAt(canvas, seed);
  } catch {
    return err('modelFailed');
  }
  const tapped = locked
    ? traceSceneSegmented(image, soft, options, scene.reference)
    : traceSceneSegmented(image, soft, options);
  if (!isOk(tapped)) return err('noObject');
  const base = sameReference(tapped.value.reference, scene.reference)
    ? scene
    : withReference(scene, tapped.value.reference, options);
  const next = withRefinedShape(base, tapped.value.shapes[0], {
    kind: 'tapped',
    at: { x: seed.x * image.width, y: seed.y * image.height },
  });
  return ok(next);
}
