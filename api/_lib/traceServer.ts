import { capFromEnv, countToday } from './dailyCount.js';
import { assistantTraceTokensKey, traceTokensKey } from './redisKeys.js';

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

/** Counts one trace token against `TRACE_DAILY_CAP`: false once today is past it. */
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
