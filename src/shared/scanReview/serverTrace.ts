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
import { TRACE_TOKEN_ENDPOINT } from './serverTraceConsent';

/** Longest wait, from the token to the outlines; past it the device traces. */
const SERVER_TRACE_TIMEOUT_MS = 30_000;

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

interface Access {
  readonly token: string;
  readonly url: string;
}

interface Reply {
  readonly width: number;
  readonly height: number;
  readonly outlines: FinishedOutline[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

function accessFrom(body: unknown): Access | null {
  if (!isRecord(body)) return null;
  const { token, url } = body;
  return typeof token === 'string' && typeof url === 'string' ? { token, url } : null;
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

/**
 * The tools in the photo behind `canvas`, as the GPU trace service outlines
 * them from the full-resolution original, in the canvas's pixels.
 *
 * The photo goes upright, without the metadata that can tell where and when
 * it was taken. Null on any failure, and the caller traces on the device: no
 * original kept for the canvas, a reference the service is not used for, a
 * photo the browser cannot redraw, a refused token, an error or a timeout, no
 * tool found, or a reply for a photo of another size.
 *
 * `hints` are the colour pass's tools; `reference` sets the region searched.
 */
export async function outlinesFromServer(
  canvas: HTMLCanvasElement,
  hints: readonly SceneShape[],
  reference: SceneReference | null,
  options: SceneTraceOptions
): Promise<FinishedOutline[] | null> {
  if (reference && DEVICE_ONLY.has(reference.kind)) return null;
  const photo = decodedPhoto(canvas);
  if (!photo) return null;
  try {
    const upright = await downscalePhoto(photo.blob, UPLOAD_LIMITS);
    if (!isOk(upright)) return null;
    const sent = { width: upright.value.width, height: upright.value.height };
    const signal = timeoutSignal(SERVER_TRACE_TIMEOUT_MS);
    const granted = await fetch(TRACE_TOKEN_ENDPOINT, { method: 'POST', signal });
    if (granted.status !== 201) return null;
    const access = accessFrom(await granted.json());
    if (!access) return null;

    const up = { x: sent.width / canvas.width, y: sent.height / canvas.height };
    const form = new FormData();
    form.append('photo', new Blob([upright.value.bytes], { type: 'image/jpeg' }), 'photo.jpg');
    const region = traceRegion(reference, options);
    if (region) form.append('region', JSON.stringify(region.map((p) => [p.x * up.x, p.y * up.y])));
    const boxes = hintBoxes(hints, up, sent);
    if (boxes.length > 0) form.append('hints', JSON.stringify(boxes));

    const traced = await fetch(access.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${access.token}` },
      body: form,
      signal,
    });
    if (!traced.ok) return null;
    const reply = replyFrom(await traced.json(), canvas);
    if (!reply || reply.width !== sent.width || reply.height !== sent.height) return null;
    return reply.outlines.length > 0 ? reply.outlines : null;
  } catch {
    return null;
  }
}
