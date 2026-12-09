import { isOk } from '@/core/result';
import { downscalePhoto, type PhotoLimits } from '@/shared/photo';
import { timeoutSignal } from '@/shared/utils/timeoutSignal';
import {
  decodedPhoto,
  traceRegion,
  type FinishedOutline,
  type Point,
  type SceneReference,
  type SceneShape,
  type SceneTraceOptions,
} from '@/shared/scanTrace';
import { TRACE_TOKEN_ENDPOINT, serverTraceAllowed } from './serverTraceConsent';
import { postAndStream } from './traceStream';

/**
 * Longest wait for the outlines, from the token on. The device trace shows
 * meanwhile, so the server can take its time: the first start after a deploy
 * takes over a minute, and a busy GPU pool can add more.
 */
const SERVER_TRACE_TIMEOUT_MS = 150_000;

/** A kept token goes with the photo only while it has this long left. */
const ACCESS_MARGIN_MS = 60_000;

const TOKEN_TIMEOUT_MS = 10_000;

/** A GPU that starts cold can take most of a minute. */
const WARM_TIMEOUT_MS = 90_000;

/** A lost photo goes again only with at least this long left before the timeout. */
const RETRY_FLOOR_MS = 15_000;

/** How many times a lost photo goes again. */
const MAX_RESENDS = 3;

/** How often a lost photo asks whether the service is up yet. */
const READY_POLL_MS = 2_000;

const READY_TIMEOUT_MS = 5_000;

const warmUrl = (traceUrl: string): string => traceUrl.replace(/\/trace$/, '/warm');

const pause = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
  });

/** Whether the service answers this once; a caller's abort ends the request at once. */
async function answers(access: Access, signal?: AbortSignal): Promise<boolean> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  const timer = setTimeout(stop, READY_TIMEOUT_MS);
  signal?.addEventListener('abort', stop, { once: true });
  try {
    const reply = await fetch(warmUrl(access.url), {
      headers: { Authorization: `Bearer ${access.token}` },
      signal: controller.signal,
    });
    return reply.status !== 503;
  } catch {
    // No container yet.
    return false;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

/** A resend needs this long before the trace's timeout, and before its token runs out. */
const timeLeft = (access: Access, deadline: number): number =>
  Math.min(deadline, access.expiresAt) - Date.now();

/**
 * Whether the service answers in time to send the photo again. A cold service
 * has no container yet: Modal's proxy answers 503 without CORS headers, which
 * the browser reports as a network error, and the request starts a container.
 * Any answer from the service itself, a refusal too, means one is up.
 */
async function untilReady(
  access: Access,
  deadline: number,
  signal?: AbortSignal
): Promise<boolean> {
  while (timeLeft(access, deadline) > RETRY_FLOOR_MS && !signal?.aborted) {
    if (await answers(access, signal)) return true;
    await pause(READY_POLL_MS, signal);
  }
  return false;
}

/**
 * A phone photo goes at its own size; a larger one comes down to an edge that
 * every phone's canvas can draw. Well under the service's 30 MB limit.
 */
const UPLOAD_LIMITS: PhotoLimits = { maxEdge: 4096, maxBytes: 25_000_000 };

/** The service takes at most this many hint boxes. */
const MAX_HINTS = 32;

/**
 * A baseplate's sockets lie under the tools and a strip lies across one. Only
 * the on-device trace knows to look past them, so these stay on the device.
 */
const DEVICE_ONLY: ReadonlySet<SceneReference['kind']> = new Set(['baseplate', 'strip']);

export const serverTraces = (reference: SceneReference | null): boolean =>
  !(reference && DEVICE_ONLY.has(reference.kind));

interface Access {
  readonly token: string;
  readonly url: string;
  readonly expiresAt: number;
}

/** A box in the canvas's pixels. */
export interface TraceBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** What the server is doing, for the scan to show as it happens. */
export type ServerStep =
  | { readonly kind: 'sending'; readonly fraction: number }
  | { readonly kind: 'starting' }
  | { readonly kind: 'finding' }
  | { readonly kind: 'found'; readonly boxes: readonly TraceBox[] }
  | {
      readonly kind: 'traced';
      readonly index: number;
      readonly count: number;
      readonly outline: readonly Point[] | null;
    };

interface Reply {
  readonly width: number;
  readonly height: number;
  readonly outlines: FinishedOutline[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** The token kept from waking the server, for the next photo. */
let kept: Access | null = null;

const fresh = (access: Access | null): access is Access =>
  access !== null && access.expiresAt - Date.now() > ACCESS_MARGIN_MS;

async function requestAccess(): Promise<Access | null> {
  const granted = await fetch(TRACE_TOKEN_ENDPOINT, {
    method: 'POST',
    signal: timeoutSignal(TOKEN_TIMEOUT_MS),
  });
  if (granted.status !== 201) return null;
  const body: unknown = await granted.json();
  if (!isRecord(body)) return null;
  const { token, url, expiresInSeconds } = body;
  if (typeof token !== 'string' || typeof url !== 'string') return null;
  const seconds = typeof expiresInSeconds === 'number' ? expiresInSeconds : 0;
  return { token, url, expiresAt: Date.now() + seconds * 1000 };
}

/** A token that has not carried a photo: the one kept from waking, or a new one. */
/** A wake-up's token on its way; set from the start of the wake-up. */
let arriving: Promise<Access | null> | null = null;

async function takeAccess(): Promise<Access | null> {
  // A photo that comes while a wake-up asks for its token carries that token.
  if (arriving) await arriving;
  const access = kept;
  kept = null;
  return fresh(access) ? access : requestAccess();
}

let warming: Promise<void> | null = null;

/**
 * Wakes the trace server when a scan opens, if the reader allowed it, so a
 * GPU is up by the time the photo comes. The token it takes carries that
 * photo, so a scan still costs one token.
 */
export function warmServerTrace(): Promise<void> {
  warming ??= wake().finally(() => {
    warming = null;
  });
  return warming;
}

async function wake(): Promise<void> {
  arriving = wakeToken();
  const access = await arriving;
  arriving = null;
  if (!access) return;
  try {
    await fetch(warmUrl(access.url), {
      headers: { Authorization: `Bearer ${access.token}` },
      signal: timeoutSignal(WARM_TIMEOUT_MS),
    });
  } catch {
    // A server that does not wake is woken by the photo, or the device traces.
  }
}

/** The token a wake-up keeps for the next photo; null when it takes none. Never rejects. */
async function wakeToken(): Promise<Access | null> {
  try {
    if (fresh(kept) || !(await serverTraceAllowed())) return null;
    const access = await requestAccess();
    if (access) kept = access;
    return access;
  } catch {
    return null;
  }
}

function ringFrom(value: unknown, scale: Point): Point[] | null {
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
function replyFrom(body: unknown, canvas: { width: number; height: number }): Reply | null {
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

/** One streamed event as a step for the scan, in the canvas's pixels; null for one it does not show. */
function stepFrom(event: Record<string, unknown>, down: Point): ServerStep | null {
  switch (event.type) {
    case 'started':
      return { kind: 'finding' };
    case 'found': {
      if (!Array.isArray(event.boxes)) return null;
      const boxes: TraceBox[] = [];
      for (const box of event.boxes) {
        if (!Array.isArray(box) || box.length !== 4) return null;
        const [x0, y0, x1, y1] = box as unknown[];
        if (![x0, y0, x1, y1].every((v) => typeof v === 'number' && Number.isFinite(v)))
          return null;
        boxes.push({
          x0: (x0 as number) * down.x,
          y0: (y0 as number) * down.y,
          x1: (x1 as number) * down.x,
          y1: (y1 as number) * down.y,
        });
      }
      return { kind: 'found', boxes };
    }
    case 'traced': {
      const { index, count, tool } = event;
      if (typeof index !== 'number' || typeof count !== 'number') return null;
      const outline = isRecord(tool) ? ringFrom(tool.outline, down) : null;
      return { kind: 'traced', index, count, outline };
    }
    default:
      return null;
  }
}

/**
 * The tools in the photo behind `canvas`, as the GPU trace service outlines
 * them from the full-resolution original, in the canvas's pixels. `onStep`
 * hears each step as the server takes it.
 *
 * The photo goes upright, without the metadata that can tell where and when
 * it was taken. Empty when the service found no tool. Null on any failure, and
 * the device's trace stands: no original kept for the canvas, a reference the
 * service is not used for, a photo the browser cannot redraw, a refused token,
 * an error, an abort or the timeout, or a reply for a photo of another size.
 *
 * `hints` are the device trace's tools; `reference` sets the region searched.
 */
export async function outlinesFromServer(
  canvas: HTMLCanvasElement,
  hints: readonly SceneShape[],
  reference: SceneReference | null,
  options: SceneTraceOptions,
  onStep: (step: ServerStep) => void = () => {},
  signal?: AbortSignal
): Promise<FinishedOutline[] | null> {
  if (!serverTraces(reference)) return null;
  const photo = decodedPhoto(canvas);
  if (!photo) return null;
  try {
    const upright = await downscalePhoto(photo.blob, UPLOAD_LIMITS);
    if (!isOk(upright) || signal?.aborted) return null;
    const sent = { width: upright.value.width, height: upright.value.height };
    const access = await takeAccess();
    if (!access) return null;
    if (signal?.aborted) {
      // Not spent, so the next photo can carry it.
      kept ??= access;
      return null;
    }

    const up = { x: sent.width / canvas.width, y: sent.height / canvas.height };
    const down = { x: 1 / up.x, y: 1 / up.y };
    const form = new FormData();
    form.append('photo', new Blob([upright.value.bytes], { type: 'image/jpeg' }), 'photo.jpg');
    const region = traceRegion(reference, options);
    if (region) form.append('region', JSON.stringify(region.map((p) => [p.x * up.x, p.y * up.y])));
    const boxes = hintBoxes(hints, up, sent);
    if (boxes.length > 0) form.append('hints', JSON.stringify(boxes));

    let reply: Reply | null = null;
    // An object, so the check after the await sees what the callbacks set.
    const seen = { started: false };
    const deadline = Date.now() + SERVER_TRACE_TIMEOUT_MS;
    const send = () => {
      onStep({ kind: 'sending', fraction: 0 });
      return postAndStream(
        access.url,
        access.token,
        form,
        {
          onUpload: (loaded, total) => {
            if (seen.started) return;
            onStep({ kind: 'sending', fraction: total > 0 ? loaded / total : 0 });
            if (loaded >= total) onStep({ kind: 'starting' });
          },
          onEvent: (event) => {
            if (!isRecord(event)) return;
            if (event.type === 'started') seen.started = true;
            if (event.type === 'done') {
              reply = replyFrom(event, canvas);
              return;
            }
            const step = stepFrom(event, down);
            if (step) onStep(step);
          },
        },
        { timeoutMs: Math.max(0, deadline - Date.now()), signal }
      );
    };
    let end = await send();
    // A photo the network lost before the service took it left the token
    // unspent, so it goes again once the service answers: a cold service had
    // no container to take it, and a GPU taking its snapshot can drop one.
    for (let resends = 0; resends < MAX_RESENDS; resends += 1) {
      if (end !== 'lost' || seen.started || timeLeft(access, deadline) <= RETRY_FLOOR_MS) break;
      onStep({ kind: 'starting' });
      if (!(await untilReady(access, deadline, signal))) break;
      end = await send();
    }
    const result = reply as Reply | null;
    if (end !== 'done' || !result || result.width !== sent.width) return null;
    if (result.height !== sent.height) return null;
    return result.outlines;
  } catch {
    return null;
  }
}
