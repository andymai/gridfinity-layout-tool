import { gunzipSync } from 'node:zlib';
import { vi } from 'vitest';

export interface SentEvent {
  readonly event: string;
  readonly session_id?: string;
  readonly properties: Record<string, unknown>;
  readonly options?: Record<string, unknown>;
}

// posthog-node sends through the global fetch, so only its requests are held.
export function holdPostHogBatches(): SentEvent[] {
  const sent: SentEvent[] = [];
  const passThrough = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const target = new URL(input instanceof Request ? input.url : String(input));
    if (target.host !== 'us.i.posthog.com') return passThrough(input, init);
    const raw = Buffer.from(await new Response(init?.body).arrayBuffer());
    const gzipped = new Headers(init?.headers).get('content-encoding') === 'gzip';
    const { batch } = JSON.parse((gzipped ? gunzipSync(raw) : raw).toString()) as {
      batch: SentEvent[];
    };
    sent.push(...batch);
    return new Response('{"results":{}}');
  });
  return sent;
}
