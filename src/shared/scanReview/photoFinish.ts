/**
 * A photo traced away from the scan page, as the page traces it: the colour
 * pass finds the reference and the tools, the GPU service redraws them, and
 * the outlines leave as the SVG the page sends. The trace service runs this
 * in Node, around its own model pass (scripts/trace-finish.ts).
 */

import { isOk } from '@/core/result';
import { referenceBesideOutlines, traceSceneFromOutlines } from '@/shared/scanTrace/traceOutlines';
import { detectReference, traceScene, withCardSize } from '@/shared/scanTrace/traceScene';
import type { SceneReference, SceneTrace, SceneTraceOptions } from '@/shared/scanTrace/traceScene';
import type { ImageDataLike } from '@/shared/scanTrace/types';
import { DEFAULT_CARD_SIZE, cardOptions } from './cardSize';
import type { CardSizeMm } from './cardSize';
import { svgFromShapes, toolSize, visibleShapes } from './scanShapes';
import { replyFrom, serverAsk, serverTraces } from './serverTraceShapes';

export interface PhotoSettings {
  readonly card?: CardSizeMm;
  readonly keepHoles?: boolean;
  /** Passed to each trace step after the card's own options. */
  readonly trace?: SceneTraceOptions;
}

export interface PreparedPhoto {
  /** What to send the GPU service, in the sent photo's pixels; null when the photo stays with the colour pass. */
  readonly ask: { readonly region: number[][] | null; readonly hints: number[][] } | null;
  readonly reference: SceneReference | null;
  readonly device: SceneTrace | null;
  readonly settings: PhotoSettings;
}

export interface FinishedPhoto {
  readonly svg: string;
  readonly units: 'mm' | 'px';
  /** What in the photo sized it; null for a photo in its own pixels. */
  readonly scale: SceneReference['kind'] | null;
  /** In the order of the SVG's paths, so the first is trace 1. `points` are in the traced image's pixels. */
  readonly tools: readonly {
    readonly points: readonly (readonly [number, number])[];
    readonly long: number;
    readonly short: number;
  }[];
}

const optionsOf = (settings: PhotoSettings): SceneTraceOptions => ({
  ...cardOptions(settings.card ?? DEFAULT_CARD_SIZE),
  ...settings.trace,
});

/** The reference and the colour pass of `image`, and what to ask of a service sent a `sent`-sized copy. */
export function preparePhoto(
  image: ImageDataLike,
  sent: { readonly width: number; readonly height: number },
  settings: PhotoSettings = {}
): PreparedPhoto {
  const options = optionsOf(settings);
  const found = detectReference(image, options);
  const traced = traceScene(image, options, found);
  const device = isOk(traced) ? traced.value : null;
  const reference = device ? device.reference : found;
  const up = { x: sent.width / image.width, y: sent.height / image.height };
  return {
    ask: serverTraces(reference)
      ? serverAsk(reference, device?.shapes ?? [], options, up, sent)
      : null,
    reference,
    device,
    settings,
  };
}

/**
 * The tools of the service's `reply`, or of the colour pass when the reply is
 * null or holds no tool. Null for a reply that is not the service's shape.
 */
export function finishPhoto(
  image: ImageDataLike,
  prepared: PreparedPhoto,
  reply: unknown
): FinishedPhoto | 'none' | null {
  const { settings } = prepared;
  const options = optionsOf(settings);
  let scene = prepared.device;
  if (reply !== null) {
    const answered = replyFrom(reply, image);
    if (answered === null) return null;
    const beside = referenceBesideOutlines(image, answered.outlines, prepared.reference, options);
    const traced = traceSceneFromOutlines(beside.outlines, image, beside.reference, options);
    if (isOk(traced)) scene = traced.value;
  }
  if (scene === null) return 'none';
  const card = settings.card ?? DEFAULT_CARD_SIZE;
  const shown = withCardSize(scene, card.longMm, card.shortMm);
  const keepHoles = settings.keepHoles ?? false;
  const sending = visibleShapes(shown.shapes, keepHoles, shown.units);
  if (sending.length === 0) return 'none';
  return {
    svg: svgFromShapes(sending, shown.units, keepHoles, shown.reference),
    units: shown.units,
    scale: shown.units === 'mm' && shown.reference ? shown.reference.kind : null,
    tools: sending.map((shape) => {
      const size = toolSize(shape.outputPoints);
      return {
        points: shape.imagePoints.map((p) => [p.x, p.y] as const),
        long: size?.long ?? 0,
        short: size?.short ?? 0,
      };
    }),
  };
}
