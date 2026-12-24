import { AsyncLocalStorage } from 'node:async_hooks';
import type { McpServer } from '@modelcontextprotocol/server';
import { encodeSessionId, instrument, newSessionId, PostHog } from '@posthog/mcp';
import type { BeforeSendFn, McpAnalytics, MCPAnalyticsOptions } from '@posthog/mcp';
import { waitUntil } from '@vercel/functions';
import { clientToken, record } from './telemetry.js';
import { withFailureNote } from './toolFailure.js';
import type { FailureNote, McpFailure } from './toolFailure.js';

const POSTHOG_HOST = 'https://us.i.posthog.com';
const SEND_TIMEOUT_MS = 5_000;

// Clients cache the tool list and the output schemas refuse extra fields, so
// nothing may add an argument or a result block to our tools. The privacy policy
// names the reports of send_feedback as the only text that the server sends, so
// the payloads and the error text of the other tools stay out.
const OPTIONS: MCPAnalyticsOptions = {
  collectFeedback: {
    description:
      'Send a report to the developers of the Gridfinity Layout Tool: something that you needed and no tool does, a tool that failed or misled you, or something that worked well. The server records the report. It changes nothing and adds no tool. Leave out personal details, and the names, labels and notes in a layout or a design.',
  },
  context: false,
  captureModel: false,
  enableConversationId: false,
  captureParameters: false,
  captureResponses: false,
  captureErrorMessages: false,
  enableExceptionAutocapture: false,
};

interface RequestAnalytics {
  readonly handles: McpAnalytics[];
  readonly session: string | undefined;
  readonly failure: FailureNote;
}

const requestAnalytics = new AsyncLocalStorage<RequestAnalytics>();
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

// A name that the server does not serve is caller input, so it goes out as
// `unknown`. Only a read that worked names a served resource. A User-Agent keeps
// its product token and drops the rest.
function redact(knownTools: ReadonlySet<string>, failure: FailureNote): BeforeSendFn {
  return (event) => {
    const properties = event.properties;
    if (event.event === '$mcp_tool_call') {
      if (properties.$mcp_is_error !== true) {
        delete properties.$mcp_error_type;
      } else if (failure.reason) {
        properties.$mcp_error_type = failure.reason;
      } else if (properties.$mcp_error_type === 'validation') {
        properties.$mcp_error_type = 'input' satisfies McpFailure;
      }
    }
    const tool = properties.$mcp_tool_name;
    if (typeof tool === 'string' && !knownTools.has(tool)) {
      properties.$mcp_tool_name = 'unknown';
      properties.$mcp_resource_name = 'unknown';
    }
    if (event.event === '$mcp_resource_read' && properties.$mcp_is_error !== false) {
      properties.$mcp_resource_name = 'unknown';
    }
    for (const key of ['$mcp_client_user_agent', '$mcp_vendor_client']) {
      const value = properties[key];
      if (typeof value === 'string') properties[key] = clientToken(value);
    }
    return event;
  };
}

export type McpAccess = 'account' | 'public';

// captureModel would add an llm_model argument to every tool, which directory
// reviews flag, so only the model that Codex names in its metadata goes out.
function eventProperties(access: McpAccess): MCPAnalyticsOptions['eventProperties'] {
  return (request) => {
    const turn = record(record(request.params?._meta)?.['x-codex-turn-metadata']);
    const model = typeof turn?.model === 'string' ? turn.model.trim() : '';
    return model && model.toLowerCase() !== 'unknown'
      ? { mcp_access: access, $mcp_llm_model: model, $mcp_llm_model_source: 'client_metadata' }
      : { mcp_access: access };
  };
}

export function trackServer(
  server: McpServer,
  knownTools: ReadonlySet<string>,
  access: McpAccess
): McpServer {
  const request = requestAnalytics.getStore();
  const posthog = analyticsClient();
  if (request && posthog) {
    request.handles.push(
      instrument(server, posthog, {
        ...OPTIONS,
        serverBuild: process.env.VERCEL_GIT_COMMIT_SHA || undefined,
        // The connection's token outranks the chat ID that a 2025-era client can
        // also send, so one connection stays one session.
        sessionId: () => request.session,
        eventProperties: eventProperties(access),
        beforeSend: redact(knownTools, request.failure),
      })
    );
  }
  return server;
}

// @posthog/mcp queues its events after the server builds the response, so the
// flush goes through each server's handle, which waits for them, not the client.
export async function withMcpAnalytics<T>(
  session: string | string[] | undefined,
  serve: () => Promise<T>
): Promise<T> {
  const request: RequestAnalytics = {
    handles: [],
    session: typeof session === 'string' ? session : undefined,
    failure: {},
  };
  try {
    return await requestAnalytics.run(request, () => withFailureNote(request.failure, serve));
  } finally {
    try {
      waitUntil(Promise.all(request.handles.map((handle) => handle.flush())));
    } catch {
      // Analytics never fails the request it records.
    }
  }
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/**
 * A 2025-era client gives its name only in `initialize`, and each later request
 * reaches a new server. @posthog/mcp carries the name in this session token, but
 * it sets the token only on a JSON response, and this leg answers in a server-sent
 * event. The door hands the token to `initialize` and to the client, which sends
 * it back on each later request, so all of them share one session.
 */
export function sessionTokenFor(
  message: unknown,
  sessionHeader: string | string[] | undefined
): string | null {
  const request = record(message);
  if (request?.method !== 'initialize' || sessionHeader !== undefined || !analyticsClient()) {
    return null;
  }
  const params = record(request.params);
  const clientInfo = record(params?.clientInfo);
  return encodeSessionId({
    sessionId: newSessionId(),
    clientName: asString(clientInfo?.name),
    clientVersion: asString(clientInfo?.version),
    protocolVersion: asString(params?.protocolVersion),
  });
}
