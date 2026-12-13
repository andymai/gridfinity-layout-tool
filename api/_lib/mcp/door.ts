import { createMcpHandler } from '@modelcontextprotocol/server';
import type { AuthInfo, McpServer } from '@modelcontextprotocol/server';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { DESIGN_BINS_MAX } from '../agent/index.js';
import { capFromEnv, countToday } from '../dailyCount.js';
import { appOrigin } from '../docsAsk/origin.js';
import { logger } from '../logger.js';
import { accountInstructions } from './accountInstructions.js';
import { sessionTokenFor, trackServer, withMcpAnalytics } from './analytics.js';
import { checkRateLimit, getClientIP } from '../rateLimit.js';
import { mcpCallsKey } from '../redisKeys.js';
import { captureServerEvent } from '../serverEvents.js';
import { accountOf, syncSource } from './accountSource.js';
import type { McpAccount } from './accountSource.js';
import { syncStore } from './accountStore.js';
import { ACCOUNT_READ_TOOL_NAMES, registerAccountTools } from './accountTools.js';
import {
  ACCOUNT_WRITE_TOOL_NAMES,
  CUTOUT_SAVE_TOOL_NAMES,
  cutoutSavesOn,
  registerAccountWriteTools,
} from './accountWriteTools.js';
import { ACCOUNT_EDIT_TOOL_NAMES, registerEditTools } from './editTools.js';
import { redisProposals } from './proposalStore.js';
import { ACCOUNT_PROPOSAL_TOOL_NAMES, registerProposalTools } from './proposalTools.js';
import { PHOTO_SCAN_TOOL_NAMES } from './photoScans.js';
import { createMcpServer, MCP_TOOL_NAMES } from './server.js';
import { attachSkills } from './skills.js';
import { callWeight, clientOf, outcomeOf, protocolVersion, toolCallIn } from './telemetry.js';

const MAX_BODY_BYTES = 256 * 1024;
const DEFAULT_DAILY_CAP = 20_000;
// Events stop after this many requests in a day, so abuse cannot spend the
// PostHog event budget.
const EVENT_CEILING = 2_000;

const TOOL_NAMES: ReadonlySet<string> = new Set([
  ...MCP_TOOL_NAMES,
  ...ACCOUNT_READ_TOOL_NAMES,
  ...ACCOUNT_WRITE_TOOL_NAMES,
  ...ACCOUNT_PROPOSAL_TOOL_NAMES,
  ...ACCOUNT_EDIT_TOOL_NAMES,
  ...PHOTO_SCAN_TOOL_NAMES,
  ...CUTOUT_SAVE_TOOL_NAMES,
]);

function serverFor(account: McpAccount | null): McpServer {
  const server = createMcpServer(
    appOrigin(),
    process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? 'dev',
    undefined,
    account !== null,
    account ? accountInstructions(account.scopes, cutoutSavesOn()) : ''
  );
  if (account) {
    registerAccountTools(server, account, syncSource);
    registerAccountWriteTools(server, account, syncStore, appOrigin());
    registerProposalTools(server, account, syncSource, redisProposals);
    registerEditTools(server, account, syncStore, syncSource);
  }
  return server;
}

// MCP clients read errors as JSON-RPC, so even an HTTP refusal carries one.
export function refuse(
  res: VercelResponse,
  status: number,
  message: string,
  headers: Record<string, string> = {}
): VercelResponse {
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  return res.status(status).json({ jsonrpc: '2.0', error: { code: -32000, message }, id: null });
}

// Vercel buffers and parses the body before this runs, under its own 4.5 MB
// cap. The SDK's work scales with the parsed message, so that is what counts:
// padding that parses away costs nothing past this point.
function bodyBytes(req: VercelRequest): number {
  const declared = Number(req.headers['content-length'] ?? 0);
  return Math.max(declared, Buffer.byteLength(JSON.stringify(req.body ?? null)));
}

// One JSON body for each request: a function has no stream to hold open, and
// the tools send no progress.
const mcp = createMcpHandler(
  (ctx) =>
    attachSkills(serverFor(accountOf(ctx.authInfo)), (error) =>
      logger.error('MCP skills not served', { error: error.message })
    ).then((server) => trackServer(server, TOOL_NAMES)),
  {
    responseMode: 'json',
    onerror: (error) => logger.error('MCP request rejected', { error: error.message }),
  }
);

// Vercel parsed the body already, and the SDK takes it as `parsedBody`, so the
// web request carries the headers only.
function webRequest(req: VercelRequest, path: string, sessionToken: string | null): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined || name === 'content-length') continue;
    headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  if (sessionToken) headers.set('mcp-session-id', sessionToken);
  return new Request(`${appOrigin()}${path}`, { method: 'POST', headers });
}

export interface McpDoor {
  readonly path: string;
  readonly enabled: () => boolean;
  readonly offMessage: string;
  /**
   * Who makes the call, for a door that needs a token. It sends the refusal
   * itself and returns null. A door without it is public.
   */
  readonly authorize?: (req: VercelRequest, res: VercelResponse) => Promise<AuthInfo | null>;
}

/**
 * The handler of one MCP endpoint. Each request builds its own server and
 * transport, so no state outlives it. It speaks protocol 2026-07-28, and
 * answers a 2025-era client from the same tools.
 */
export function mcpDoor(door: McpDoor) {
  return async function handler(req: VercelRequest, res: VercelResponse) {
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (!door.enabled()) return refuse(res, 503, door.offMessage);
    // Stateless: no server-sent stream to open and no session to end.
    if (req.method !== 'POST') return refuse(res, 405, 'Use POST.', { Allow: 'POST, OPTIONS' });
    if (bodyBytes(req) > MAX_BODY_BYTES) return refuse(res, 413, 'The request is too large.');
    // The limits, the cap and the event ceiling count requests, so one request
    // carries one message. Protocol 2025-06-18 dropped JSON-RPC batches.
    if (Array.isArray(req.body) && req.body.length > 1) {
      return refuse(res, 400, 'Send one JSON-RPC message in each request.');
    }
    try {
      const limit = await checkRateLimit(getClientIP(req), 'mcp.call');
      if (!limit.allowed) {
        return refuse(res, 429, 'Too many calls. Try again later.', {
          'Retry-After': String(limit.retryAfterSeconds ?? 60),
        });
      }
      let authInfo: AuthInfo | undefined;
      if (door.authorize) {
        const who = await door.authorize(req, res);
        if (who === null) return undefined;
        authInfo = who;
      }
      const body: unknown = req.body;
      const message = single(body);
      const count = await countToday(mcpCallsKey, 'MCP', callWeight(message, DESIGN_BINS_MAX));
      if (count > capFromEnv(process.env.MCP_DAILY_CALL_CAP, DEFAULT_DAILY_CAP)) {
        return refuse(res, 429, 'The server reached its calls for today. Try again tomorrow.');
      }
      const recorded = count <= EVENT_CEILING;
      const call = recorded ? toolCallIn(message, TOOL_NAMES) : null;
      const start = performance.now();
      const sessionHeader = req.headers['mcp-session-id'];
      const sessionToken = recorded ? sessionTokenFor(message, sessionHeader) : null;
      const serve = async () => {
        const response = await mcp.fetch(webRequest(req, door.path, sessionToken), {
          parsedBody: body,
          ...(authInfo ? { authInfo } : {}),
        });
        return { response, text: await response.text() };
      };
      const { response, text } = recorded
        ? await withMcpAnalytics(sessionToken ?? sessionHeader, serve)
        : await serve();
      if (call) {
        captureServerEvent('mcp_tool_called', crypto.randomUUID(), {
          tool: call.tool,
          outcome: outcomeOf(single(responseMessage(text))),
          latency_ms: Math.round(performance.now() - start),
          client: clientOf(message, req.headers['user-agent']),
          protocol: protocolVersion(message, req.headers['mcp-protocol-version']),
        });
      }
      res.statusCode = response.status;
      response.headers.forEach((value, name) => res.setHeader(name, value));
      if (sessionToken) res.setHeader('mcp-session-id', sessionToken);
      res.end(text);
      return undefined;
    } catch (error) {
      logger.error('MCP request failed', {
        error: error instanceof Error ? error.message : String(error),
      });
      if (!res.headersSent) return refuse(res, 500, 'The request failed.');
      res.end();
      return undefined;
    }
  };
}

// A 2025-03-26 client can wrap its one message in an array.
function single(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value;
}

// The 2026-07-28 leg answers in JSON. The 2025 leg answers one message as a
// server-sent event, whose last `data:` line holds it.
function responseMessage(text: string): unknown {
  const data = text
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .at(-1);
  try {
    return JSON.parse(data === undefined ? text : data.slice(5)) as unknown;
  } catch {
    return null;
  }
}
