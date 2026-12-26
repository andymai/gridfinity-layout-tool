import { waitUntil } from '@vercel/functions';
import { PostHog } from 'posthog-node';
import type { SyncItemKind } from './redisKeys.js';

const POSTHOG_HOST = 'https://us.i.posthog.com';
const CAPTURE_URL = `${POSTHOG_HOST}/i/v0/e/`;
const SEND_TIMEOUT_MS = 5_000;

export type EventProperties = Record<string, unknown>;

type ServerMetrics = PostHog['metrics'];
type HttpMetricRoute = 'mcp' | 'mcp_account' | 'sync_resource';

interface ObservedRequest {
  readonly method?: string;
}

interface ObservedResponse {
  readonly statusCode: number;
  readonly writableFinished?: boolean;
  once?: (event: 'close', listener: () => void) => unknown;
}

let serverMetrics: ServerMetrics | null | undefined;

// Production only, like events: preview and local runs would write into the
// same series.
function productionMetrics(): ServerMetrics | null {
  if (serverMetrics !== undefined) return serverMetrics;
  const token = process.env.VITE_PUBLIC_POSTHOG_KEY;
  try {
    serverMetrics =
      process.env.VERCEL_ENV === 'production' && token
        ? new PostHog(token, { host: POSTHOG_HOST, metrics: { serviceName: 'gridfinity-api' } })
            .metrics
        : null;
  } catch {
    serverMetrics = null;
  }
  return serverMetrics;
}

function methodLabel(method: string | undefined): string {
  switch (method) {
    case 'GET':
    case 'PUT':
    case 'POST':
    case 'DELETE':
    case 'OPTIONS':
      return method;
    default:
      return 'other';
  }
}

function statusLabel(res: ObservedResponse): string {
  // A client that disconnects first leaves the default 200 in statusCode.
  if (res.writableFinished === false) return 'aborted';
  const { statusCode } = res;
  return statusCode >= 100 && statusCode < 600 ? `${Math.floor(statusCode / 100)}xx` : 'other';
}

function flushWithin(metrics: ServerMetrics, timeoutMs: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    void metrics
      .flush()
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(timer);
        resolve();
      });
  });
}

/**
 * Counts the request and records its latency when the response closes, and
 * returns the call that says the handler finished. The flush waits for both,
 * so a write that ends after a client disconnect still goes out. A waitUntil
 * registered from a response event can run after the platform stops
 * collecting them, so the flush promise is registered now.
 */
function observeRequest(
  res: ObservedResponse,
  route: HttpMetricRoute,
  method: string | undefined,
  resource: SyncItemKind | undefined
): () => void {
  const metrics = productionMetrics();
  if (!metrics || !res.once) return () => {};
  const startedAt = performance.now();
  let handlerFinished: () => void = () => {};
  try {
    const finished = new Promise<void>((resolve) => {
      handlerFinished = resolve;
    });
    const closed = new Promise<void>((resolve) => {
      res.once?.('close', () => {
        try {
          const attributes = {
            route,
            method: methodLabel(method),
            status: statusLabel(res),
            ...(resource ? { resource } : {}),
          };
          metrics.count('http.requests', 1, { attributes });
          metrics.histogram('http.request.duration', performance.now() - startedAt, {
            unit: 'ms',
            attributes,
          });
        } catch {
          // The flush still runs and settles the waitUntil promise.
        }
        resolve();
      });
    });
    waitUntil(Promise.all([closed, finished]).then(() => flushWithin(metrics, SEND_TIMEOUT_MS)));
  } catch {
    // Telemetry never fails the request it measures.
  }
  return () => handlerFinished();
}

/** Wraps an API handler to record its request metrics. Telemetry never fails the request. */
export function withRequestMetrics<Req extends ObservedRequest, Res extends ObservedResponse, R>(
  route: HttpMetricRoute,
  handler: (req: Req, res: Res) => Promise<R>,
  resource?: SyncItemKind
): (req: Req, res: Res) => Promise<R> {
  return async (req, res) => {
    const handlerFinished = observeRequest(res, route, req.method, resource);
    try {
      return await handler(req, res);
    } finally {
      handlerFinished();
    }
  };
}

/** Counts a durable sync write. The request's withRequestMetrics flush sends it. */
export function recordSyncCommit(resource: SyncItemKind, operation: 'put' | 'delete'): void {
  try {
    productionMetrics()?.count('sync.commits', 1, { attributes: { resource, operation } });
  } catch {
    // Telemetry never fails the write it measures.
  }
}

/** Null outside production, where nothing goes out. */
function postEvent(
  event: string,
  distinctId: string,
  properties: EventProperties
): Promise<boolean> | null {
  const token = process.env.VITE_PUBLIC_POSTHOG_KEY;
  if (process.env.VERCEL_ENV !== 'production' || !token) return null;
  return fetch(CAPTURE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: token,
      event,
      properties: { distinct_id: distinctId, $process_person_profile: false, ...properties },
    }),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  }).then(
    (response) => response.ok,
    () => false
  );
}

/**
 * Sends one PostHog event from a function, in production only, after the
 * response. A failed send is dropped: analytics never fails a request.
 */
export function captureServerEvent(
  event: string,
  distinctId: string,
  properties: EventProperties
): void {
  const sent = postEvent(event, distinctId, properties);
  if (sent) waitUntil(sent);
}

/** For an event that the app tells its sender about: resolves true once PostHog took it. */
export const deliverServerEvent = async (
  event: string,
  distinctId: string,
  properties: EventProperties
): Promise<boolean> => (await postEvent(event, distinctId, properties)) ?? false;
