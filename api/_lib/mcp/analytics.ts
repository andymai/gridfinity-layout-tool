import { AsyncLocalStorage } from 'node:async_hooks';
import type { McpServer } from '@modelcontextprotocol/server';
import {
  encodeSessionId,
  instrument,
  MCP_SESSION_HEADER,
  newSessionId,
  PostHog,
} from '@posthog/mcp';
import type { McpAnalytics, MCPAnalyticsOptions } from '@posthog/mcp';
import type { VercelRequest } from '@vercel/node';
import { waitUntil } from '@vercel/functions';
import { record } from './telemetry.js';

const POSTHOG_HOST = 'https://us.i.posthog.com';
const SEND_TIMEOUT_MS = 5_000;

// Clients cache the tool list and the output schemas refuse extra fields, so
// nothing may add a tool argument or a result block. The privacy policy names
// no tool data that the server sends, so payloads and error text stay out.
const OPTIONS: MCPAnalyticsOptions = {
  context: false,
  captureModel: false,
  enableConversationId: false,
  captureParameters: false,
  captureResponses: false,
  captureErrorMessages: false,
  enableExceptionAutocapture: false,
};

const requestAnalytics = new AsyncLocalStorage<McpAnalytics[]>();
let client: PostHog | undefined;

// instrument() labels every event of its client, so MCP events get a client
// of their own.
function analyticsClient(): PostHog | null {
  const token = process.env.VITE_PUBLIC_POSTHOG_KEY;
  if (process.env.VERCEL_ENV !== 'production' || !token) return null;
  client ??= new PostHog(token, {
    host: POSTHOG_HOST,
    requestTimeout: SEND_TIMEOUT_MS,
    fetchRetryCount: 0,
  });
  return client;
}

export function trackServer(server: McpServer): McpServer {
  const handles = requestAnalytics.getStore();
  const posthog = analyticsClient();
  if (handles && posthog) {
    handles.push(
      instrument(server, posthog, {
        ...OPTIONS,
        serverBuild: process.env.VERCEL_GIT_COMMIT_SHA || undefined,
      })
    );
  }
  return server;
}

/**
 * Serves one request with analytics on. The SDK queues its events after the
 * response is built, so the flush goes through each server's handle, which
 * waits for them, and not through the client.
 */
export async function withMcpAnalytics<T>(serve: () => Promise<T>): Promise<T> {
  const handles: McpAnalytics[] = [];
  try {
    return await requestAnalytics.run(handles, serve);
  } finally {
    if (handles.length > 0) {
      try {
        waitUntil(Promise.all(handles.map((handle) => handle.flush())));
      } catch {
        // Analytics never fails the request it records.
      }
    }
  }
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/**
 * A 2025-era client gives its name only in `initialize`, and each later request
 * reaches a new server. The SDK carries the name in this session token, but it
 * sets the token only on a JSON response, and this leg answers in a server-sent
 * event. The door hands the token to `initialize` and to the client, which sends
 * it back on each later request, so all of them share one session.
 */
export function sessionTokenFor(
  message: unknown,
  headers: VercelRequest['headers']
): string | null {
  const request = record(message);
  if (!analyticsClient() || headers[MCP_SESSION_HEADER] !== undefined) return null;
  if (request?.method !== 'initialize') return null;
  const params = record(request.params);
  const clientInfo = record(params?.clientInfo);
  return encodeSessionId({
    sessionId: newSessionId(),
    clientName: text(clientInfo?.name),
    clientVersion: text(clientInfo?.version),
    protocolVersion: text(params?.protocolVersion),
  });
}
