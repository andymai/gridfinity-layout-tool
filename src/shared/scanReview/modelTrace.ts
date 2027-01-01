import { err, isOk, ok, type Result } from '@/core/result';
import { downscalePhoto } from '@/shared/photo';
import { toBase64 } from '@/shared/photo/base64';
import { TRACE_GRID, readModelTrace } from '@/shared/photo/modelTrace';
import type { TracePoint } from '@/shared/photo/modelTrace';
import {
  decodedPhoto,
  imageDataFromCanvas,
  outlinesOfModelTrace,
  type ModelOutline,
  type Point,
} from '@/shared/scanTrace';
import { supporterNoteFor } from '@/shared/supporter';
import { eitherSignal } from '@/shared/utils/eitherSignal';
import { timeoutSignal } from '@/shared/utils/timeoutSignal';

const ENDPOINT = '/api/photo-trace';
// The server gives each of two accounts a minute, and then answers.
const TRACE_LIMIT_MS = 140_000;
const STATUS_LIMIT_MS = 8_000;

/**
 * Why no trace came. `dailyLimit`: the maker's free questions of the day are
 * used. `resting`: the day's budget is, or the allowance that pays for the question of the photo. `noCredits`: the maker agreed to pay
 * and has too few. `off`: this site has no AI trace.
 */
export type ModelTraceRefusal =
  | { readonly code: 'off' | 'unreadable' }
  /** The question whose ticket came with the photo had its one trace. */
  | { readonly code: 'used' }
  /** `charged`: the credits that the trace cost all the same. */
  | { readonly code: 'failed'; readonly charged?: number }
  | { readonly code: 'noCredits'; readonly credits: AccountCredits | null }
  | {
      readonly code: 'resting' | 'dailyLimit';
      readonly backAt: number | null;
      readonly credits: AccountCredits | null;
    };

/** What a trace costs past the free ones. The server charges it, and this is what the button names. */
export const AI_TRACE_CREDITS = 1;

/** The credits of the reader's account, as a refusal reports them. */
export interface AccountCredits {
  readonly left: number;
  /** The account can buy more. */
  readonly onSale: boolean;
  /** Credits pay for a trace now. */
  readonly open: boolean;
}

function creditsOf(body: unknown): AccountCredits | null {
  const { credits } = (body ?? {}) as { credits?: Partial<Record<keyof AccountCredits, unknown>> };
  const left = credits?.left;
  if (typeof left !== 'number' || !Number.isInteger(left) || left < 0) return null;
  return { left, onSale: credits?.onSale === true, open: credits?.open === true };
}

export interface ModelTraced {
  /** Names the trace in a thumbs-down report, and the credits to give back for it. */
  readonly traceId: string;
  /** In the pixels of the canvas. */
  readonly outlines: readonly ModelOutline[];
  /** Two marks of a tape or ruler in the photo, in the pixels of the canvas. */
  readonly scale: { readonly a: Point; readonly b: Point; readonly lengthMm: number } | null;
  /** The credits that the trace used. */
  readonly credits: number;
}

export interface ModelTraceAsk {
  /** The credits that the maker agreed to spend, after the price showed. */
  readonly credits?: number;
  /** The maker allows analytics, so the server may record the call's cost. */
  readonly analytics: boolean;
  readonly signal?: AbortSignal;
  /**
   * A question of Ask AI that waits for its photo's outlines: the photo as it was asked, in
   * base64, and the server's ticket for it. The trace is part of that question, and takes no
   * question or credit of its own.
   */
  readonly question?: { readonly photo: string; readonly ticket: unknown };
}

export interface ModelTraceStatus {
  /** This site traces with a model. */
  readonly enabled: boolean;
  /** The credits that the account holds. Null: none, or the first refusal names them. */
  readonly credits: AccountCredits | null;
}

const NO_STATUS: ModelTraceStatus = { enabled: false, credits: null };

let status: { readonly read: Promise<ModelTraceStatus>; readonly at: number } | null = null;

/** What the site says of the AI trace. One answer serves each ask for `maxAgeMs`. */
export function modelTraceStatus(maxAgeMs = Infinity): Promise<ModelTraceStatus> {
  if (status !== null && Date.now() - status.at <= maxAgeMs) return status.read;
  const note = supporterNoteFor('traces', Date.now());
  const read = fetch(ENDPOINT, { signal: timeoutSignal(STATUS_LIMIT_MS) })
    .then(async (response) => {
      // A server in trouble says nothing about the switch, so the next ask goes out again.
      if (response.status >= 500) status = null;
      const body: unknown = response.ok ? await response.json() : null;
      note(body);
      const enabled = (body as { enabled?: unknown } | null)?.enabled === true;
      return { enabled, credits: creditsOf(body) };
    })
    .catch(() => {
      // A page that was offline for the first ask can ask again.
      status = null;
      return NO_STATUS;
    });
  status = { read, at: Date.now() };
  return read;
}

export function forgetModelTraceStatus(): void {
  status = null;
}

function refusalOf(status: number, body: unknown): ModelTraceRefusal {
  const said = (body ?? {}) as { code?: unknown; backAt?: unknown };
  const time = typeof said.backAt === 'string' ? Date.parse(said.backAt) : Number.NaN;
  const backAt = Number.isFinite(time) ? time : null;
  if (status === 503) return { code: 'off' };
  if (status === 409) return { code: 'used' };
  const credits = creditsOf(body);
  if (status === 402) return { code: 'noCredits', credits };
  if (status === 429 && said.code === 'DAILY_LIMIT') return { code: 'dailyLimit', backAt, credits };
  if (status === 429 && (said.code === 'RESTING' || said.code === 'ALLOWANCE_USED'))
    return { code: 'resting', backAt, credits };
  const charged = (body as { charged?: unknown } | null)?.charged;
  return typeof charged === 'number' && Number.isInteger(charged) && charged > 0
    ? { code: 'failed', charged }
    : { code: 'failed' };
}

/**
 * The tools in the photo of `canvas`, outlined by a model and moved onto
 * their edges in the canvas. The photo goes to the server at the size a model
 * reads, so the outlines come back on a grid and not in pixels.
 */
export async function traceWithModel(
  canvas: HTMLCanvasElement,
  ask: ModelTraceAsk
): Promise<Result<ModelTraced, ModelTraceRefusal>> {
  let data = ask.question?.photo;
  if (data === undefined) {
    const photo = decodedPhoto(canvas);
    const sent = photo && (await downscalePhoto(photo.blob));
    if (!sent || !isOk(sent)) return err({ code: 'unreadable' });
    data = toBase64(sent.value.bytes);
  }
  const paying = ask.question === undefined && ask.credits !== undefined;
  let response: Response;
  let body: unknown;
  try {
    const limit = timeoutSignal(TRACE_LIMIT_MS);
    const note = supporterNoteFor('traces');
    response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        photo: { mediaType: 'image/jpeg', data },
        ...(paying ? { credits: ask.credits } : {}),
        ...(ask.question === undefined ? {} : { ticket: ask.question.ticket }),
        analytics: ask.analytics,
      }),
      signal: ask.signal ? eitherSignal(ask.signal, limit) : limit,
    });
    body = await response.json().catch(() => null);
    note(body);
    if (ask.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  } catch (caught) {
    // The maker's own stop is theirs to handle, and not a failure to show.
    if (ask.signal?.aborted) throw caught;
    return err({ code: 'failed' });
  }
  if (!response.ok) return err(refusalOf(response.status, body));
  const trace = readModelTrace(body);
  const { traceId, credits } = (body ?? {}) as { traceId?: unknown; credits?: unknown };
  if (trace === null || typeof traceId !== 'string') return err({ code: 'failed' });
  const size = { width: canvas.width, height: canvas.height };
  const inPixels = ([x, y]: TracePoint): Point => ({
    x: (x / TRACE_GRID) * size.width,
    y: (y / TRACE_GRID) * size.height,
  });
  return ok({
    traceId,
    outlines: outlinesOfModelTrace(trace, size, imageDataFromCanvas(canvas)),
    scale: trace.scale && {
      a: inPixels(trace.scale.a),
      b: inPixels(trace.scale.b),
      lengthMm: trace.scale.lengthMm,
    },
    credits: typeof credits === 'number' && credits > 0 ? credits : 0,
  });
}
