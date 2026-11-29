import { waitUntil } from '@vercel/functions';
import { PostHog } from 'posthog-node';
import type { SyncResourceKind } from '../sync/lib/resourceHandler.js';

const POSTHOG_HOST = 'https://us.i.posthog.com';
const CAPTURE_URL = `${POSTHOG_HOST}/i/v0/e/`;
const SEND_TIMEOUT_MS = 5_000;

export type EventProperties = Record<string, unknown>;

type ServerMetrics = PostHog['metrics'];
type HttpMetricRoute = 'mcp' | 'sync_resource';

interface ObservedResponse {
  readonly statusCode: number;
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

function statusClass(statusCode: number): string {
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
 * Counts the request and records its latency when the response closes, then
 * flushes. A waitUntil registered from a response event can run after the
 * platform stops collecting them, so the flush promise is registered now.
 * Telemetry never fails the request it measures.
 */
export function observeHttpRequest(
  res: ObservedResponse,
  route: HttpMetricRoute,
  method: string | undefined,
  resource?: SyncResourceKind
): void {
  const metrics = productionMetrics();
  if (!metrics || !res.once) return;
  const startedAt = performance.now();
  try {
    waitUntil(
      new Promise<void>((resolve) => {
        res.once?.('close', () => {
          try {
            const attributes = {
              route,
              method: methodLabel(method),
              status: statusClass(res.statusCode),
              ...(resource ? { resource } : {}),
            };
            metrics.count('http.requests', 1, { attributes });
            metrics.histogram('http.request.duration', performance.now() - startedAt, {
              unit: 'ms',
              attributes,
            });
          } catch {
            // Fall through to the flush, which settles the waitUntil promise.
          }
          void flushWithin(metrics, SEND_TIMEOUT_MS).then(resolve);
        });
      })
    );
  } catch {
    // Telemetry never fails the request it measures.
  }
}

/** Counts a durable sync write. The request's observeHttpRequest flush sends it. */
export function recordSyncCommit(resource: SyncResourceKind, operation: 'put' | 'delete'): void {
  try {
    productionMetrics()?.count('sync.commits', 1, { attributes: { resource, operation } });
  } catch {
    // Telemetry never fails the write it measures.
  }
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
  const token = process.env.VITE_PUBLIC_POSTHOG_KEY;
  if (process.env.VERCEL_ENV !== 'production' || !token) return;
  waitUntil(
    fetch(CAPTURE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: token,
        event,
        properties: { distinct_id: distinctId, $process_person_profile: false, ...properties },
      }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    }).then(
      () => undefined,
      () => undefined
    )
  );
}
