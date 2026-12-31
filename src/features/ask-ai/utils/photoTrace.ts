import type { AskPhoto } from '@/agent/client/session';
import {
  LONGEST_TOOL,
  PHOTO_OUTLINE_LIMITS,
  coversPhoto,
  photoScaleWrong,
  readPhotoOutlinesData,
} from '@/agent/contract';
import type { KnownLength, PhotoScale, PhotoTool, ReadPhotoOutlinesData } from '@/agent/contract';
import type { TracedOutline } from '@/agent/reader/cutoutNew';
import { alignedOutline } from '@/agent/changes/pocketOutline';
import { isOk } from '@/core/result';
import { polygonArea } from '@/shared/utils/polygon';
import { DEFAULT_CARD_SIZE } from '@/shared/scanReview/cardSize';
import { cardOptions, toolSize, traceAll } from '@/shared/scanReview/scanFlow';
import { useServerTrace } from '@/shared/scanReview/serverTraceConsent';
import type { ServerTraceAnswer } from '@/shared/scanReview/serverTraceConsent';
import { decodeImageToCanvas, imageDataFromCanvas, wideHoles } from '@/shared/scanTrace';
import type {
  ImageDataLike,
  Point,
  SceneReference,
  SceneShape,
  SceneTrace,
  SceneTraceOptions,
} from '@/shared/scanTrace';
import { originalOf, sentFile } from './askAiPhoto';
import { keepPhotoOutlines } from './photoOutlineStore';
import { sharpened, wakeServer } from './photoServerTrace';

export interface TraceFrame {
  readonly width: number;
  readonly height: number;
}

// The tracer's own model loads on the first trace, and a stalled download must not hold the answer.
const TRACE_LIMIT_MS = 60_000;
// The trace of the device, then the wait for the server or the model (`photoServerTrace.ts`).
const READ_LIMIT_MS = TRACE_LIMIT_MS + 70_000;

// A speck of the trace, of a few pixels, is no tool that a pocket can hold.
const MIN_SIDE_PX = 8;

const FAILED: ReadPhotoOutlinesData = { photo: null, missing: 'failed' };
const NO_TOOL: ReadPhotoOutlinesData = { photo: null, missing: 'noTool' };
const UNKNOWN_TOOL: ReadPhotoOutlinesData = { photo: null, missing: 'unknownTool' };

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
      return {
        kind: 'card',
        box: boxOf(reference.card.corners, frame),
        area: percent(polygonArea(reference.card.corners), frame.width * frame.height),
      };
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

// More than one, since a ruler can be longer than the thin tool whose length the reader gave.
const LONG_PLACES = 3;

/**
 * The shapes that get an id. The tracer sorts them by area, so the last places
 * go to the longest tools of the rest: a known length can be that of a thin tool.
 */
function shownShapes(sized: readonly Sized[], frame: TraceFrame): readonly Sized[] {
  if (sized.length <= PHOTO_OUTLINE_LIMITS.TOOLS) return sized;
  const byArea = PHOTO_OUTLINE_LIMITS.TOOLS - LONG_PLACES;
  // A later read knows the size of the photo in whole pixels only, and it must pick the same shapes.
  const [width, height] = [Math.round(frame.width), Math.round(frame.height)];
  const isSurface = ({ shape, pixels }: Sized): boolean =>
    coversPhoto(
      {
        box: boxOf(shape.imagePoints, { width, height }),
        longPx: pixels.long,
        shortPx: pixels.short,
      },
      { widthPx: width, heightPx: height }
    );
  const rest = sized.slice(byArea).map((one) => ({ one, surface: isSurface(one) }));
  const long = new Set(
    [...rest]
      .sort(
        (a, b) => Number(a.surface) - Number(b.surface) || b.one.pixels.long - a.one.pixels.long
      )
      .slice(0, LONG_PLACES)
  );
  return [
    ...sized.slice(0, byArea),
    ...rest.filter((entry) => long.has(entry)).map(({ one }) => one),
  ];
}

const idOf = (index: number): string => `t${index + 1}`;

function outlinesBy(
  scene: SceneTrace,
  frame: TraceFrame,
  pointsOf: (shape: SceneShape) => readonly Point[],
  units: TracedOutline['units']
): Map<string, TracedOutline> {
  const shown = shownShapes(sizedShapes(scene), frame);
  return new Map(
    shown.flatMap(({ shape }, index) => {
      const outline = alignedOutline(pointsOf(shape), units);
      return outline === null ? [] : [[idOf(index), outline] as const];
    })
  );
}

export function pocketOutlines(scene: SceneTrace, frame: TraceFrame): Map<string, TracedOutline> {
  return outlinesBy(scene, frame, (shape) => shape.outputPoints, scene.units);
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
      tools: shownShapes(sized, frame).map(({ shape, pixels, real }, index) => ({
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

// A read that calls its scale wrong gives px sizes, so its outlines are the photo's own pixels:
// the wrong scale's frame can warp them, and a pocket from them needs the real length too.
function keptOutlines(
  data: ReadPhotoOutlinesData,
  scene: SceneTrace,
  frame: TraceFrame,
  outlines: Map<string, TracedOutline>
): Map<string, TracedOutline> {
  if (!photoScaleWrong(data.photo)) return outlines;
  return outlinesBy(scene, frame, (shape) => shape.imagePoints, 'px');
}

interface Traced {
  readonly data: ReadPhotoOutlinesData;
  readonly outlines: ReadonlyMap<string, TracedOutline>;
  readonly scene: SceneTrace | null;
}

const untraced = (data: ReadPhotoOutlinesData): Traced => ({
  data,
  outlines: new Map(),
  scene: null,
});

export function photoKey(data: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < data.length; index++) {
    hash = Math.imul(hash ^ data.charCodeAt(index), 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0').slice(0, 6);
}

async function canvasOf(photo: AskPhoto): Promise<HTMLCanvasElement> {
  const sent = sentFile(photo);
  const original = originalOf(photo);
  if (original === undefined) return decodeImageToCanvas(sent);
  // The GPU server traces the file that the canvas came from, so the file at its full size goes first.
  return decodeImageToCanvas(original).catch(() => decodeImageToCanvas(sent));
}

function within<T, L>(work: Promise<T>, ms: number, late: L): Promise<T | L> {
  let limit: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    work,
    new Promise<L>((resolve) => {
      limit = setTimeout(() => resolve(late), ms);
    }),
  ]).finally(() => clearTimeout(limit));
}

type DeviceScene = SceneTrace | null | 'failed';

// Stop cannot end the device's trace, so a later read joins the one that runs, also past an earlier read's time limit.
const devices = new WeakMap<AskPhoto, Promise<DeviceScene>>();

/** The scene of the device's own tracer: null for no tool, 'failed' when it gave no answer in this read's time. */
function onDevice(
  photo: AskPhoto,
  canvas: HTMLCanvasElement,
  image: ImageDataLike,
  options: SceneTraceOptions
): Promise<DeviceScene> {
  let scene = devices.get(photo);
  if (scene === undefined) {
    const started = traceAll(canvas, image, options).then(
      (traced) => (isOk(traced) ? traced.value.scene : null),
      () => 'failed' as const
    );
    devices.set(photo, started);
    void started.then(() => {
      if (devices.get(photo) === started) devices.delete(photo);
    });
    scene = started;
  }
  return within(scene, TRACE_LIMIT_MS, 'failed' as const);
}

async function trace(photo: AskPhoto, gone?: AbortSignal, ticket?: unknown): Promise<Traced> {
  wakeServer();
  const canvas = await canvasOf(photo);
  const image = imageDataFromCanvas(canvas);
  const options = cardOptions(DEFAULT_CARD_SIZE);
  const device = await onDevice(photo, canvas, image, options);
  const { scene, server, by } = await sharpened(
    canvas,
    image,
    device === 'failed' ? null : device,
    options,
    gone,
    ticket === undefined ? undefined : { photo: photo.data, ticket }
  );
  const use = server === undefined ? {} : { server, ...(by === undefined ? {} : { by }) };
  if (scene === null) {
    return untraced({ ...(device === 'failed' && server !== 'noTool' ? FAILED : NO_TOOL), ...use });
  }
  const outlines = pocketOutlines(scene, canvas);
  // The two tracers number their outlines apart, so each trace of one photo has its own key.
  const named = server === 'used' ? `${photo.data}:server` : photo.data;
  const data = outlinesOf(scene, canvas, outlines.size > 0 ? photoKey(named) : undefined);
  return {
    data: { ...data, ...use },
    outlines: keptOutlines(data, scene, canvas, outlines),
    scene,
  };
}

interface Reading {
  /** The reader's answer for the GPU server at the trace. A scan that the reader reviewed stands with each answer. */
  readonly answer: ServerTraceAnswer | 'reviewed' | null;
  readonly traced: Promise<Traced>;
}

// The model can read the outlines again in a later round, and the trace is slow.
const traces = new WeakMap<AskPhoto, Reading>();

type FoundPhoto = NonNullable<ReadPhotoOutlinesData['photo']>;

function knownTool(
  traced: FoundPhoto,
  id: string,
  side: 'longMm' | 'longPx'
): PhotoTool | undefined {
  const lengthOf = (one: PhotoTool): number => one[side] ?? 0;
  if (id !== LONGEST_TOOL) return traced.tools.find((one) => one.id === id && lengthOf(one) > 0);
  return traced.tools
    .filter((one) => lengthOf(one) > 0 && !coversPhoto(one, traced))
    .sort((a, b) => lengthOf(b) - lengthOf(a))
    .at(0);
}

const scaledPoints = (points: readonly Point[], by: number): Point[] =>
  points.map(({ x, y }) => ({ x: x * by, y: y * by }));

interface GivenScale {
  readonly named: PhotoTool;
  readonly sizeOf: (one: PhotoTool) => { readonly long: number; readonly short: number };
  readonly pointsOf: (shape: SceneShape) => Point[];
}

const SCALE_AGREES = 0.1;

/**
 * The photo's own scale also undoes the slant of the camera, so its sizes stay when the given
 * length agrees with them. A false find, such as a card that is none, warps them instead, so a
 * length that disagrees scales the pixels.
 */
function givenScale(traced: FoundPhoto, { tool, longMm }: KnownLength): GivenScale | undefined {
  const straight = photoScaleWrong(traced) ? undefined : knownTool(traced, tool, 'longMm');
  const ratio = longMm / (straight?.longMm ?? 0);
  if (straight !== undefined && Math.abs(ratio - 1) <= SCALE_AGREES) {
    return {
      named: straight,
      sizeOf: (one) => ({ long: (one.longMm ?? 0) * ratio, short: (one.shortMm ?? 0) * ratio }),
      pointsOf: ({ outputPoints }) => scaledPoints(outputPoints, ratio),
    };
  }
  const named = knownTool(traced, tool, 'longPx');
  if (named === undefined) return undefined;
  const mmPerPx = longMm / named.longPx;
  return {
    named,
    sizeOf: ({ longPx, shortPx }) => ({ long: longPx * mmPerPx, short: shortPx * mmPerPx }),
    pointsOf: ({ imagePoints }) => scaledPoints(imagePoints, mmPerPx),
  };
}

function scaledBy({ data, scene }: Traced, known: KnownLength): ReadPhotoOutlinesData {
  const traced = data.photo;
  if (traced === null) return data;
  const given = givenScale(traced, known);
  if (given === undefined) {
    if (known.tool !== LONGEST_TOOL) return UNKNOWN_TOOL;
    if (data.server === undefined) return NO_TOOL;
    return { ...NO_TOOL, server: data.server, ...(data.by === undefined ? {} : { by: data.by }) };
  }
  const { named, sizeOf, pointsOf } = given;
  const frame = { width: traced.widthPx, height: traced.heightPx };
  const outlines = scene === null ? new Map() : outlinesBy(scene, frame, pointsOf, 'mm');
  const { key: _photoKey, ...rest } = traced;
  const key =
    traced.key === undefined || outlines.size === 0
      ? undefined
      : photoKey(`${traced.key}:given:${named.id}:${known.longMm}`);
  if (key !== undefined) keepPhotoOutlines(key, outlines);
  const scaled = readPhotoOutlinesData.safeParse({
    ...data,
    photo: {
      ...rest,
      ...(key === undefined ? {} : { key }),
      scale: { kind: 'given', tool: named.id, longMm: known.longMm },
      tools: traced.tools.map((one) => {
        const { long, short } = sizeOf(one);
        return { ...one, longMm: withinMm(long), shortMm: withinMm(short) };
      }),
    },
  });
  return scaled.success ? scaled.data : FAILED;
}

/**
 * `gone` fires when the photo leaves the chat, or when Stop or a new question
 * ends the read. The photo then stays off the GPU server, and a later read
 * traces it again.
 */
export async function readPhotoOutlines(
  photo: AskPhoto | null,
  gone?: AbortSignal,
  known?: KnownLength,
  ticket?: unknown
): Promise<ReadPhotoOutlinesData> {
  if (photo === null) return { photo: null, missing: 'noPhoto' };
  const { answer } = useServerTrace.getState();
  let reading = traces.get(photo);
  // A reader who changed the answer for the GPU server gets a trace by the new answer.
  if (reading === undefined || (reading.answer !== 'reviewed' && reading.answer !== answer)) {
    const traced = within(
      trace(photo, gone, ticket).catch(() => untraced(FAILED)),
      READ_LIMIT_MS,
      untraced(FAILED)
    );
    const started: Reading = { answer, traced };
    traces.set(photo, started);
    // A cut trace holds only what the device found, so no later read joins or keeps it.
    const drop = (): void => {
      if (traces.get(photo) === started) traces.delete(photo);
    };
    gone?.addEventListener('abort', drop, { once: true });
    if (gone?.aborted) drop();
    // Only a trace with tools stays. The tracer also finds no tool when its model did not load, and the next read can mend that.
    void started.traced.then(({ data }) => {
      gone?.removeEventListener('abort', drop);
      // A model that gave no trace can give one for the next question, which brings a new ticket.
      if (data.photo === null || (data.by === 'model' && data.server === 'failed')) drop();
    });
    reading = started;
  }
  const traced = await reading.traced;
  const { data, outlines } = traced;
  // Each read keeps the outlines again, so a pocket can name them when newer photos pushed them out.
  if (data.photo?.key !== undefined) keepPhotoOutlines(data.photo.key, outlines);
  return known === undefined ? data : scaledBy(traced, known);
}

/**
 * Gives the photo of a scan the trace that the reader left in the scan review, so no tracer runs
 * for it. A scan with no tool to keep leaves the photo to the tracers. Returns whether the photo
 * now has a scale that a read trusts.
 */
export function keepScanTrace(photo: AskPhoto, scene: SceneTrace, frame: TraceFrame): boolean {
  const outlines = pocketOutlines(scene, frame);
  // Two reviews of one photo can keep other tools, and a card names its outlines by this key.
  const kept = scene.shapes
    .map((shape) =>
      shape.outputPoints.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
    )
    .join('|');
  const key = outlines.size > 0 ? photoKey(`${photo.data}:scan:${kept}`) : undefined;
  const data = outlinesOf(scene, frame, key);
  if (data.photo === null) return false;
  const traced = Promise.resolve({
    data: { ...data, reviewed: true as const },
    outlines: keptOutlines(data, scene, frame, outlines),
    scene,
  });
  traces.set(photo, { answer: 'reviewed', traced });
  return data.photo.scale !== null && !photoScaleWrong(data.photo);
}
