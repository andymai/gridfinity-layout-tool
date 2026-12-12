import { capFromEnv, countToday } from './dailyCount.js';
import { logger } from './logger.js';
import { getRedis } from './rateLimit.js';
import {
  TRACE_COLD_KEY,
  TRACE_DOWN_KEY,
  assistantTraceTokensKey,
  traceTokensKey,
} from './redisKeys.js';

const DEFAULT_DAILY_CAP = 2_000;

export interface TraceServer {
  readonly url: string;
  readonly secret: string;
}

/** The GPU trace service, or null while it is switched off or not configured. */
export function traceServer(): TraceServer | null {
  const url = process.env.TRACE_SERVER_URL;
  const secret = process.env.TRACE_TOKEN_SECRET;
  if (process.env.TRACE_SERVER_ENABLED !== 'true' || !url || !secret) return null;
  return { url: url.replace(/\/+$/, ''), secret };
}

const dailyCap = (): number => capFromEnv(process.env.TRACE_DAILY_CAP, DEFAULT_DAILY_CAP);

export async function traceTokenAllowed(): Promise<boolean> {
  return (await countToday(traceTokensKey, 'Trace')) <= dailyCap();
}

/**
 * Counts one trace token for an assistant's upload. Assistants get half of the
 * day's cap, so that their calls cannot spend the traces of the app's own scans.
 */
export async function assistantTraceTokenAllowed(): Promise<boolean> {
  const share = Math.floor(dailyCap() / 2);
  if ((await countToday(assistantTraceTokensKey, 'Assistant trace')) > share) return false;
  return traceTokenAllowed();
}

/** Why the GPU trace takes no photo now, and when it is back, as an ISO time. */
export interface TraceRest {
  readonly reason: 'paused' | 'full' | 'unavailable';
  readonly until: string;
}

/** The end of a pause that `TRACE_PAUSED_UNTIL` sets, as an ISO time; null when no pause holds. */
export function tracePausedUntil(now = Date.now()): string | null {
  const raw = process.env.TRACE_PAUSED_UNTIL?.trim();
  if (!raw) return null;
  const until = Date.parse(raw);
  return Number.isFinite(until) && until > now ? new Date(until).toISOString() : null;
}

/** The daily cap counts a UTC day, so it opens again at the next UTC midnight. */
function nextUtcDay(now: number): string {
  const day = new Date(now);
  return new Date(
    Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() + 1)
  ).toISOString();
}

/** The rest that a refused token gives when the day's cap is spent. */
export const fullRest = (now = Date.now()): TraceRest => ({
  reason: 'full',
  until: nextUtcDay(now),
});

/**
 * Why the GPU trace takes no photo now: a pause, a service that refused
 * photos a short time ago, or the day's cap spent. It only reads, so a page
 * can ask before it offers the trace and spend no token. Null when tracing is
 * open, or when Redis cannot say: the token request then decides.
 */
export async function traceRest(now = Date.now()): Promise<TraceRest | null> {
  const paused = tracePausedUntil(now);
  if (paused !== null) return { reason: 'paused', until: paused };
  const redis = getRedis();
  if (!redis) return null;
  try {
    const day = new Date(now).toISOString().slice(0, 10);
    const [down, used] = await Promise.all([
      redis.pttl(TRACE_DOWN_KEY),
      redis.get(traceTokensKey(day)),
    ]);
    if (down > 0) return { reason: 'unavailable', until: new Date(now + down).toISOString() };
    if (Number(used) >= dailyCap()) return fullRest(now);
    return null;
  } catch {
    return null;
  }
}

const PROBE_MS = 3_000;

/** How long a refusal holds before the next token request asks Modal again. */
export const DOWN_SECONDS = 300;

/** A container that Modal started this long ago and that still does not answer is not coming. */
const STUCK_MS = 60_000;

/**
 * Shorter than a container's start plus its idle window, so a container that
 * started and stopped since the first sighting cannot look stuck.
 */
const COLD_SECONDS = 120;

/**
 * Whether the GPU trace service takes a photo now. Any request starts a
 * container, so this runs only as a token goes out, when a photo or a
 * wake-up follows anyway.
 *
 * The service answers a request without a token with 401, and Modal answers
 * 503 while it starts a container. Another 4xx is Modal refusing the app (a
 * stopped app, a limit), and a 503 a minute after the first is a start that
 * does not come: both mark the service down for {@link DOWN_SECONDS}. A probe
 * that gets no answer in time says nothing, and the photo tries.
 */
export async function traceServiceUp(server: TraceServer, now = Date.now()): Promise<boolean> {
  let status: number;
  try {
    status = (await fetch(`${server.url}/warm`, { signal: AbortSignal.timeout(PROBE_MS) })).status;
  } catch {
    return true;
  }
  const up = status < 400 || status === 401;
  const refused = !up && status < 500;
  const redis = getRedis();
  if (!redis) return !refused;
  try {
    if (up) {
      await redis.del(TRACE_COLD_KEY);
      return true;
    }
    if (status === 503) {
      if (await redis.set(TRACE_COLD_KEY, String(now), 'EX', COLD_SECONDS, 'NX')) return true;
      const since = Number((await redis.get(TRACE_COLD_KEY)) ?? now);
      if (now - since < STUCK_MS) return true;
    } else if (!refused) {
      return true;
    }
    await redis.set(TRACE_DOWN_KEY, String(status), 'EX', DOWN_SECONDS);
    logger.warn('Trace service refused photos', { status });
    return false;
  } catch {
    return !refused;
  }
}
