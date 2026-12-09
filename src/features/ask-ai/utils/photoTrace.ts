import type { AskPhoto } from '@/agent/client/session';
import { PHOTO_OUTLINE_LIMITS, readPhotoOutlinesData } from '@/agent/contract';
import type { PhotoScale, PhotoTool, ReadPhotoOutlinesData } from '@/agent/contract';
import type { TracedOutline } from '@/agent/reader/cutoutNew';
import { isOk } from '@/core/result';
import { base64ToBytes } from '@/shared/generation/meshAsset';
import { DEFAULT_CARD_SIZE } from '@/shared/scanReview/cardSize';
import { cardOptions, toolSize, traceAll } from '@/shared/scanReview/scanFlow';
import { decodeImageToCanvas, imageDataFromCanvas, wideHoles } from '@/shared/scanTrace';
import type { Point, SceneReference, SceneShape, SceneTrace } from '@/shared/scanTrace';
import { keepPhotoOutlines } from './photoOutlineStore';
import { alignedOutline } from './pocketOutline';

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

interface Sized {
  readonly shape: SceneShape;
  readonly pixels: { long: number; short: number };
  readonly real: { long: number; short: number } | null;
}

function sizedShapes(scene: SceneTrace): Sized[] {
  const scaled = scene.units === 'mm';
  return scene.shapes.flatMap((shape) => {
    const pixels = toolSize(shape.imagePoints);
    const real = scaled ? toolSize(shape.outputPoints) : null;
    const tool = pixels !== null && pixels.long >= MIN_SIDE_PX && (!scaled || real !== null);
    return tool ? [{ shape, pixels, real }] : [];
  });
}

const idOf = (index: number): string => `t${index + 1}`;

export function pocketOutlines(scene: SceneTrace): Map<string, TracedOutline> {
  const shown = sizedShapes(scene).slice(0, PHOTO_OUTLINE_LIMITS.TOOLS);
  return new Map(
    shown.flatMap(({ shape }, index) => {
      const outline = alignedOutline(shape.outputPoints, scene.units);
      return outline === null ? [] : [[idOf(index), outline] as const];
    })
  );
}

export function outlinesOf(
  scene: SceneTrace,
  frame: TraceFrame,
  key?: string
): ReadPhotoOutlinesData {
  const sized = sizedShapes(scene);
  if (sized.length === 0) return NO_TOOL;
  const data = readPhotoOutlinesData.safeParse({
    photo: {
      widthPx: Math.round(frame.width),
      heightPx: Math.round(frame.height),
      ...(key === undefined ? {} : { key }),
      scale: scaleOf(scene.reference, frame),
      tools: sized.slice(0, PHOTO_OUTLINE_LIMITS.TOOLS).map(({ shape, pixels, real }, index) => ({
        id: idOf(index),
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

interface Traced {
  readonly data: ReadPhotoOutlinesData;
  readonly outlines: ReadonlyMap<string, TracedOutline>;
}

const untraced = (data: ReadPhotoOutlinesData): Traced => ({ data, outlines: new Map() });

export function photoKey(data: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < data.length; index++) {
    hash = Math.imul(hash ^ data.charCodeAt(index), 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0').slice(0, 6);
}

async function trace(photo: AskPhoto): Promise<Traced> {
  const bytes = new Uint8Array(base64ToBytes(photo.data));
  const canvas = await decodeImageToCanvas(new Blob([bytes], { type: 'image/jpeg' }));
  const traced = await traceAll(
    canvas,
    imageDataFromCanvas(canvas),
    cardOptions(DEFAULT_CARD_SIZE)
  );
  if (!isOk(traced)) return untraced(NO_TOOL);
  const { scene } = traced.value;
  const outlines = pocketOutlines(scene);
  return {
    data: outlinesOf(scene, canvas, outlines.size > 0 ? photoKey(photo.data) : undefined),
    outlines,
  };
}

function withLimit(work: Promise<Traced>): Promise<Traced> {
  let limit: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    work,
    new Promise<Traced>((resolve) => {
      limit = setTimeout(() => resolve(untraced(FAILED)), TRACE_LIMIT_MS);
    }),
  ]).finally(() => clearTimeout(limit));
}

// The model can read the outlines again in a later round, and the trace is slow.
const traces = new WeakMap<AskPhoto, Promise<Traced>>();

export async function readPhotoOutlines(photo: AskPhoto | null): Promise<ReadPhotoOutlinesData> {
  if (photo === null) return { photo: null, missing: 'noPhoto' };
  let reading = traces.get(photo);
  if (reading === undefined) {
    const started = withLimit(trace(photo).catch(() => untraced(FAILED)));
    traces.set(photo, started);
    // Only a trace with tools stays. The tracer also finds no tool when its model did not load, and the next read can mend that.
    void started.then(({ data }) => {
      if (data.photo === null) traces.delete(photo);
    });
    reading = started;
  }
  const { data, outlines } = await reading;
  // Each read keeps the outlines again, so a pocket can name them when newer photos pushed them out.
  if (data.photo?.key !== undefined) keepPhotoOutlines(data.photo.key, outlines);
  return data;
}
