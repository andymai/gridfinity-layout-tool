import { isOk } from '@/core/result';
import { downscalePhoto, type PhotoLimits } from '@/shared/photo';
import { timeoutSignal } from '@/shared/utils/timeoutSignal';
import {
  decodedPhoto,
  type FinishedOutline,
  type Point,
  type SceneReference,
  type SceneShape,
  type SceneTraceOptions,
} from '@/shared/scanTrace';
import {
  activeRest,
  aiTraceOn,
  markUnreachable,
  restFrom,
  serverTraceAllowed,
  setRest,
  TRACE_TOKEN_ENDPOINT,
  useServerTrace,
} from './serverTraceConsent';
import { isRecord, replyFrom, ringFrom, serverAsk, serverTraces } from './serverTraceShapes';
import type { Reply } from './serverTraceShapes';
import { postAndStream } from './traceStream';

/**
 * Longest wait for the outlines, from the token on. The device trace shows
 * meanwhile, so the server can take its time: the first start after a deploy
 * takes over a minute, and a busy GPU pool can add more.
 */
const SERVER_TRACE_TIMEOUT_MS = 150_000;

/**
 * Longest wait for the service to take the photo. A cold start from the GPU
 * snapshot takes well under this; past it, the device's trace stands and the
 * tab sends no more photos for a while.
 */
const START_WAIT_MS = 45_000;

/** An upload that ends near or past the start wait gives the service this long to take it. */
const TAKE_GRACE_MS = 10_000;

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

/**
 * The service stops a container this long after its last request
 * (`scaledown_window` in services/trace/modal_app.py).
 */
export const SERVICE_IDLE_MS = 120_000;

/** An open scan pings its GPU this long after its last request, well inside the idle window. */
const KEEP_WARM_MS = 80_000;

let lastRequest: number | null = null;

/** The token of the last photo that this tab sent, for the pings that keep its GPU up. */
let sentWith: Access | null = null;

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
  startBy: number,
  signal?: AbortSignal
): Promise<boolean> {
  while (timeLeft(access, deadline) > RETRY_FLOOR_MS && Date.now() < startBy && !signal?.aborted) {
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

export { serverTraces } from './serverTraceShapes';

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

/** The token kept from waking the server, for the next photo. */
let kept: Access | null = null;

const fresh = (access: Access | null): access is Access =>
  access !== null && access.expiresAt - Date.now() > ACCESS_MARGIN_MS;

async function requestAccess(): Promise<Access | null> {
  const granted = await fetch(TRACE_TOKEN_ENDPOINT, {
    method: 'POST',
    signal: timeoutSignal(TOKEN_TIMEOUT_MS),
  });
  if (granted.status === 503) {
    const refusal: unknown = await granted.json().catch(() => null);
    const rest = restFrom(isRecord(refusal) ? refusal.rest : null);
    if (rest) setRest(rest);
    return null;
  }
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
  // The AI trace has no server to start, and its yes is no yes to this one.
  if (aiTraceOn()) return Promise.resolve();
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
  // A cold service fails this request in the browser, but Modal still starts a container for it.
  lastRequest = Date.now();
  try {
    await fetch(warmUrl(access.url), {
      headers: { Authorization: `Bearer ${access.token}` },
      signal: timeoutSignal(WARM_TIMEOUT_MS),
    });
  } catch {
    // A server that does not wake is woken by the photo, or the device traces.
  }
}

/**
 * Keeps the GPU that this tab woke or used up while its scan stays open, so
 * the next photo finds it warm. It pings only a container that is still up,
 * and only with a token that this tab holds, so it starts no GPU and lasts no
 * longer than that token. A ping that no container answers ends the pings
 * until the next request. Never rejects.
 */
export async function keepServerWarm(): Promise<void> {
  const now = Date.now();
  if (aiTraceOn() || lastRequest === null || activeRest() !== null) return;
  if (useServerTrace.getState().answer === 'declined') return;
  const idle = now - lastRequest;
  if (idle < KEEP_WARM_MS || idle >= SERVICE_IDLE_MS) return;
  const access = [kept, sentWith]
    .filter((held): held is Access => held !== null && held.expiresAt > now)
    .sort((a, b) => b.expiresAt - a.expiresAt)
    .at(0);
  if (!access) return;
  lastRequest = now;
  try {
    const response = await fetch(warmUrl(access.url), {
      headers: { Authorization: `Bearer ${access.token}` },
      signal: timeoutSignal(READY_TIMEOUT_MS),
    });
    // Modal's own 503 says that no container took the ping. A 401 came from the service.
    if (response.status >= 500) lastRequest = null;
  } catch {
    lastRequest = null;
  }
}

/**
 * The token a wake-up sends and keeps for the next photo; null when it takes
 * none. A kept token wakes the service again once its container may be gone.
 * Never rejects.
 */
async function wakeToken(): Promise<Access | null> {
  try {
    if (!(await serverTraceAllowed())) return null;
    if (fresh(kept)) {
      const up = lastRequest !== null && Date.now() - lastRequest < SERVICE_IDLE_MS;
      return up ? null : kept;
    }
    const access = await requestAccess();
    if (access) kept = access;
    return access;
  } catch {
    return null;
  }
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
  if (aiTraceOn() || !serverTraces(reference)) return null;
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
    const ask = serverAsk(reference, hints, options, up, sent);
    if (ask.region) form.append('region', JSON.stringify(ask.region));
    if (ask.hints.length > 0) form.append('hints', JSON.stringify(ask.hints));

    let reply: Reply | null = null;
    // An object, so the check after the await sees what the callbacks set.
    const seen = { started: false };
    const deadline = Date.now() + SERVER_TRACE_TIMEOUT_MS;
    const startBy = Date.now() + START_WAIT_MS;
    const send = async () => {
      onStep({ kind: 'sending', fraction: 0 });
      // A request that the service has not taken by the start wait ends. An
      // upload still under way past it gets the grace from its last byte.
      const late = new AbortController();
      const upload = { moving: false };
      let timer: ReturnType<typeof setTimeout> | undefined;
      const takeBy = (at: number) => {
        clearTimeout(timer);
        timer = setTimeout(
          () => {
            if (!seen.started && !upload.moving) late.abort();
          },
          Math.max(0, at - Date.now())
        );
      };
      const stop = () => late.abort();
      signal?.addEventListener('abort', stop, { once: true });
      if (signal?.aborted) late.abort();
      takeBy(startBy);
      const end = await postAndStream(
        access.url,
        access.token,
        form,
        {
          onUpload: (loaded, total) => {
            if (seen.started) return;
            onStep({ kind: 'sending', fraction: total > 0 ? loaded / total : 0 });
            upload.moving = loaded < total;
            if (loaded >= total) {
              onStep({ kind: 'starting' });
              takeBy(Math.max(startBy, Date.now() + TAKE_GRACE_MS));
            }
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
        { timeoutMs: Math.max(0, deadline - Date.now()), signal: late.signal }
      );
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      return end === 'aborted' && !signal?.aborted ? 'timeout' : end;
    };
    sentWith = access;
    let end = await send();
    // A photo the network lost before the service took it left the token
    // unspent, so it goes again once the service answers: a cold service had
    // no container to take it, and a GPU taking its snapshot can drop one.
    for (let resends = 0; resends < MAX_RESENDS; resends += 1) {
      if (end !== 'lost' || seen.started || timeLeft(access, deadline) <= RETRY_FLOOR_MS) break;
      onStep({ kind: 'starting' });
      if (!(await untilReady(access, deadline, startBy, signal))) break;
      end = await send();
    }
    lastRequest = Date.now();
    if ((end === 'lost' || end === 'timeout') && !seen.started && !signal?.aborted) {
      markUnreachable();
    }
    const result = reply as Reply | null;
    if (end !== 'done' || !result || result.width !== sent.width) return null;
    if (result.height !== sent.height) return null;
    return result.outlines;
  } catch {
    return null;
  }
}
