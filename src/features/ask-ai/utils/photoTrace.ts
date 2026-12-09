import type { AskPhoto } from '@/agent/client/session';
import { PHOTO_OUTLINE_LIMITS, readPhotoOutlinesData } from '@/agent/contract';
import type { PhotoScale, PhotoTool, ReadPhotoOutlinesData } from '@/agent/contract';
import { isOk } from '@/core/result';
import { base64ToBytes } from '@/shared/generation/meshAsset';
import { DEFAULT_CARD_SIZE } from '@/shared/scanReview/cardSize';
import { cardOptions, toolSize, traceAll } from '@/shared/scanReview/scanFlow';
import { decodeImageToCanvas, imageDataFromCanvas, wideHoles } from '@/shared/scanTrace';
import type { Point, SceneReference, SceneTrace } from '@/shared/scanTrace';

/** The size of the picture that the trace's image points are in. */
export interface TraceFrame {
  readonly width: number;
  readonly height: number;
}

// The tracer's own model loads on the first trace, and a stalled download must not hold the answer.
const TRACE_LIMIT_MS = 60_000;

// A speck of the trace, of a few pixels, is no tool that a pocket can hold.
const MIN_SIDE_PX = 8;

const FAILED: ReadPhotoOutlinesData = { photo: null, missing: 'failed' };
const NO_TOOL: ReadPhotoOutlinesData = { photo: null, missing: 'noTool' };

const percent = (value: number, of: number): number =>
  Math.min(100, Math.max(0, Math.round((value / of) * 1000) / 10));

function boxOf(points: readonly Point[], frame: TraceFrame): PhotoTool['box'] {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  return [
    percent(Math.min(...xs), frame.width),
    percent(Math.min(...ys), frame.height),
    percent(Math.max(...xs), frame.width),
    percent(Math.max(...ys), frame.height),
  ];
}

const tenth = (value: number): number => Math.round(value * 10) / 10;
const withinMm = (value: number): number => Math.min(PHOTO_OUTLINE_LIMITS.SIZE_MM, tenth(value));

/** What gave the scale, with the place of a card or a sheet of paper, which the model can then check in the photo. */
function scaleOf(reference: SceneReference | null, frame: TraceFrame): PhotoScale | null {
  if (reference === null) return null;
  switch (reference.kind) {
    case 'card':
      return { kind: 'card', box: boxOf(reference.card.corners, frame) };
    case 'paper': {
      const { corners, widthMm, heightMm } = reference.paper;
      return {
        kind: 'paper',
        box: boxOf(corners, frame),
        paperMm: [withinMm(Math.max(widthMm, heightMm)), withinMm(Math.min(widthMm, heightMm))],
      };
    }
    default:
      return { kind: reference.kind };
  }
}

/** What the model reads of a trace: the largest tools, each with its size and its place in the photo. */
export function outlinesOf(scene: SceneTrace, frame: TraceFrame): ReadPhotoOutlinesData {
  const scaled = scene.units === 'mm';
  const sized = scene.shapes.flatMap((shape) => {
    const pixels = toolSize(shape.imagePoints);
    const real = scaled ? toolSize(shape.outputPoints) : null;
    const tool = pixels !== null && pixels.long >= MIN_SIDE_PX && (!scaled || real !== null);
    return tool ? [{ shape, pixels, real }] : [];
  });
  if (sized.length === 0) return NO_TOOL;
  const data = readPhotoOutlinesData.safeParse({
    photo: {
      widthPx: Math.round(frame.width),
      heightPx: Math.round(frame.height),
      scale: scaleOf(scene.reference, frame),
      tools: sized.slice(0, PHOTO_OUTLINE_LIMITS.TOOLS).map(({ shape, pixels, real }, index) => ({
        id: `t${index + 1}`,
        longPx: Math.round(pixels.long),
        shortPx: Math.round(pixels.short),
        ...(real === null ? {} : { longMm: withinMm(real.long), shortMm: withinMm(real.short) }),
        box: boxOf(shape.imagePoints, frame),
        holes: Math.min(PHOTO_OUTLINE_LIMITS.HOLES, wideHoles(shape, scene.units).length),
        ...(shape.offSheet ? { cutAtSheet: true } : {}),
      })),
      found: Math.min(PHOTO_OUTLINE_LIMITS.FOUND, sized.length),
    },
  });
  return data.success ? data.data : FAILED;
}

async function trace(photo: AskPhoto): Promise<ReadPhotoOutlinesData> {
  const bytes = new Uint8Array(base64ToBytes(photo.data));
  const canvas = await decodeImageToCanvas(new Blob([bytes], { type: 'image/jpeg' }));
  const traced = await traceAll(
    canvas,
    imageDataFromCanvas(canvas),
    cardOptions(DEFAULT_CARD_SIZE)
  );
  return isOk(traced) ? outlinesOf(traced.value.scene, canvas) : NO_TOOL;
}

function withLimit(work: Promise<ReadPhotoOutlinesData>): Promise<ReadPhotoOutlinesData> {
  let limit: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    work,
    new Promise<ReadPhotoOutlinesData>((resolve) => {
      limit = setTimeout(() => resolve(FAILED), TRACE_LIMIT_MS);
    }),
  ]).finally(() => clearTimeout(limit));
}

// The model can read the outlines again in a later round, and the trace is slow.
const traces = new WeakMap<AskPhoto, Promise<ReadPhotoOutlinesData>>();

/** The tools in a photo of the chat, traced on this device. */
export function readPhotoOutlines(photo: AskPhoto | null): Promise<ReadPhotoOutlinesData> {
  if (photo === null) return Promise.resolve({ photo: null, missing: 'noPhoto' });
  const kept = traces.get(photo);
  if (kept !== undefined) return kept;
  const reading = withLimit(trace(photo).catch(() => FAILED));
  traces.set(photo, reading);
  // A trace that did not run can run the next time, for example once the tracer's model loads.
  void reading.then((data) => {
    if (data.missing === 'failed') traces.delete(photo);
  });
  return reading;
}
