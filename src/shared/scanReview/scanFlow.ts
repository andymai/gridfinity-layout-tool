import { err, isOk, ok, type Result } from '@/core/result';
import { useSettingsStore } from '@/core/store';
import { SLOW, within } from '@/shared/utils/within';
import { traceWithModel, type ModelTraced } from './modelTrace';
import { outlinesFromServer, type ServerStep } from './serverTrace';
import {
  activeRest,
  aiTraceOn,
  markUnreachable,
  serverTraceAllowed,
  setRest,
} from './serverTraceConsent';
import {
  detectReference,
  interiorSeed,
  type ModelOutline,
  referenceBesideOutlines,
  sameReference,
  seededAgrees,
  segmentAt,
  sizedShape,
  traceRegion,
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
class SlowModel extends Error {}

/**
 * `limitMs` bounds the whole wait for the tracer's model, which downloads on
 * first use. Past it, the outlines found without the model stand. With none,
 * the error is `slow`.
 */
export async function traceAll(
  canvas: HTMLCanvasElement,
  image: ImageDataLike,
  options: SceneTraceOptions,
  reference?: SceneReference | null,
  limitMs?: number
): Promise<Result<TracedScene, 'noObject' | 'slow'>> {
  const deadline = limitMs === undefined ? undefined : Date.now() + limitMs;
  const segment = async (seed: { x: number; y: number }): Promise<SoftMask> => {
    if (deadline === undefined) return segmentAt(canvas, seed);
    const soft = await within(segmentAt(canvas, seed), Math.max(0, deadline - Date.now()));
    if (soft === SLOW) throw new SlowModel();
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
      return err(caught instanceof SlowModel ? 'slow' : 'noObject');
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
  signal?: AbortSignal,
  asked = false,
  latest?: () => Parameters<typeof sharpenOnServer>[0],
  credits = 0
): Promise<SceneTrace | 'none' | null> {
  if (!(await serverTraceAllowed(credits))) return null;
  const { canvas, image, hints, reference, foundByItself, options } = input;
  // The AI trace costs the reader a question, so it runs on their click (`asked`) and never by itself.
  if (aiTraceOn()) {
    return asked ? sharpenWithModel(input, onStep, signal, latest, credits) : null;
  }
  const outlines = await outlinesFromServer(canvas, hints, reference, options, onStep, signal);
  if (!outlines) return null;
  const beside = foundByItself
    ? referenceBesideOutlines(image, outlines, reference, options)
    : { reference, outlines };
  const scene = traceSceneFromOutlines(beside.outlines, image, beside.reference, options);
  return isOk(scene) ? scene.value : 'none';
}

const REST_WITHOUT_TIME_MS = 60 * 60_000;

const payOf = (credits: { readonly left: number; readonly onSale: boolean }) => ({
  left: credits.left,
  onSale: credits.onSale,
});

type SharpenAsk = Parameters<typeof sharpenOnServer>[0];

/**
 * The scene as an AI model outlines it, for the trace that `sharpenOnServer`
 * gives. A refusal that lasts is kept as the rest of the trace, so the window
 * can say when it ends. The request holds only the photo, so its answer is
 * still good after a new search: the scene is made with what `latest` gives
 * when the answer comes.
 */
const refused = new WeakSet<HTMLCanvasElement>();

/** The server refused the last AI trace of this photo, where a trace that failed was let in. */
export function modelRefused(canvas: HTMLCanvasElement): boolean {
  return refused.has(canvas);
}

/** Takes what the server charged from the balance that the band shows. */
function spent(credits: number): void {
  const held = credits > 0 ? activeRest() : null;
  if (held?.pay) {
    setRest({ ...held, pay: { ...held.pay, left: Math.max(0, held.pay.left - credits) } });
  }
}

async function sharpenWithModel(
  input: SharpenAsk,
  onStep: (step: ServerStep) => void,
  signal?: AbortSignal,
  latest: () => SharpenAsk = () => input,
  credits = 0
): Promise<SceneTrace | 'none' | null> {
  onStep({ kind: 'starting' });
  refused.delete(input.canvas);
  let traced: Awaited<ReturnType<typeof traceWithModel>>;
  try {
    traced = await traceWithModel(input.canvas, {
      analytics: useSettingsStore.getState().settings.analyticsEnabled,
      signal,
      ...(credits > 0 ? { credits } : {}),
    });
  } catch {
    // The reader stopped it.
    return null;
  }
  if (!isOk(traced)) {
    const refusal = traced.error;
    if (refusal.code !== 'failed' && refusal.code !== 'unreadable') refused.add(input.canvas);
    if (refusal.code === 'dailyLimit' || refusal.code === 'resting') {
      const pay = refusal.credits?.open ? payOf(refusal.credits) : null;
      setRest({
        reason: refusal.code === 'dailyLimit' ? 'own' : 'full',
        until: refusal.backAt ?? Date.now() + REST_WITHOUT_TIME_MS,
        ...(pay ? { pay } : {}),
      });
    } else if (refusal.code === 'noCredits') {
      const held = activeRest();
      const pay = refusal.credits?.open ? payOf(refusal.credits) : null;
      setRest({
        reason: held?.reason === 'full' ? 'full' : 'own',
        until: held?.until ?? Date.now() + REST_WITHOUT_TIME_MS,
        ...(pay ? { pay } : {}),
      });
    } else if (refusal.code === 'off') {
      markUnreachable();
    } else if (refusal.code === 'failed') {
      spent(refusal.charged ?? 0);
    }
    return null;
  }
  spent(traced.value.credits);
  answers.set(input.canvas, { outlines: traced.value.outlines, scale: traced.value.scale });
  return sceneOfAnswer(traced.value.outlines, latest());
}

/**
 * The scene of a photo that a question of Ask AI came with, as a model outlines it for that
 * question. `resting`: the budget rests. `used`: the question had its one trace. Null: no trace
 * came. The scan windows keep no answer and no rest from it, since no reader clicked for it there.
 */
export async function sharpenForQuestion(
  input: SharpenAsk,
  question: NonNullable<Parameters<typeof traceWithModel>[1]['question']>,
  signal?: AbortSignal
): Promise<SceneTrace | 'none' | 'resting' | 'used' | null> {
  let traced: Awaited<ReturnType<typeof traceWithModel>>;
  try {
    traced = await traceWithModel(input.canvas, {
      analytics: useSettingsStore.getState().settings.analyticsEnabled,
      signal,
      question,
    });
  } catch {
    return null;
  }
  if (isOk(traced)) return sceneOfAnswer(traced.value.outlines, input);
  const { code } = traced.error;
  if (code === 'used') return 'used';
  return code === 'resting' || code === 'dailyLimit' ? 'resting' : null;
}

// The request holds only the photo, so one answer serves every search of that photo.
const answers = new WeakMap<
  HTMLCanvasElement,
  { readonly outlines: readonly ModelOutline[]; readonly scale: ModelTraced['scale'] }
>();

function sceneOfAnswer(outlines: readonly ModelOutline[], ask: SharpenAsk): SceneTrace | 'none' {
  const { image, reference, foundByItself, options } = ask;
  const region = traceRegion(reference, options);
  const inside = region
    ? outlines.filter((outline) =>
        pointInPolygon(interiorSeed(outline.contour, 1, 1, outline.holes), region)
      )
    : outlines;
  if (inside.length === 0) return 'none';
  const beside = foundByItself
    ? referenceBesideOutlines(image, inside, reference, options)
    : { reference, outlines: inside };
  // The outlines lie on the edges in the photo, which a guess at the tool's symmetry would move.
  const scene = traceSceneFromOutlines(beside.outlines, image, beside.reference, {
    ...options,
    symmetrize: false,
  });
  return isOk(scene) ? scene.value : 'none';
}

/**
 * The scene of a search from the answer that an AI model already gave for its
 * photo; null when the photo has none. A new search of a traced photo costs
 * no second question.
 */
export function modelSceneFor(ask: SharpenAsk): SceneTrace | 'none' | null {
  const answer = aiTraceOn() ? answers.get(ask.canvas) : undefined;
  return answer ? sceneOfAnswer(answer.outlines, ask) : null;
}

/** Two marks of a tape or ruler that the AI read in the photo, with the length between them. */
export function modelScaleFor(canvas: HTMLCanvasElement): ModelTraced['scale'] {
  return (aiTraceOn() ? answers.get(canvas)?.scale : null) ?? null;
}

/** The reader keeps the trace of the device, so the next search does not bring the AI's back. */
export function forgetModelAnswer(ask: Pick<SharpenAsk, 'canvas'>): void {
  answers.delete(ask.canvas);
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
