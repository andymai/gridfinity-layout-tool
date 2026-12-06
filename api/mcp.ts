import { createMcpHandler } from '@modelcontextprotocol/server';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { appOrigin } from './lib/docsAsk/origin.js';
import { logger } from './lib/logger.js';
import { DESIGN_BINS_MAX } from './lib/agent/index.js';
import { createMcpServer, MCP_TOOL_NAMES } from './lib/mcp/server.js';
import { attachSkills } from './lib/mcp/skills.js';
import {
  callWeight,
  clientOf,
  outcomeOf,
  protocolVersion,
  toolCallIn,
} from './lib/mcp/telemetry.js';
import { capFromEnv, countToday } from './lib/dailyCount.js';
import { checkRateLimit, getClientIP } from './lib/rateLimit.js';
import { mcpCallsKey } from './lib/redisKeys.js';
import { captureServerEvent, withRequestMetrics } from './lib/serverEvents.js';

const MAX_BODY_BYTES = 256 * 1024;
const DEFAULT_DAILY_CAP = 20_000;
// Events stop after this many requests in a day, so abuse cannot spend the
// PostHog event budget.
const EVENT_CEILING = 2_000;

function enabled(): boolean {
  return process.env.MCP_SERVER_ENABLED === 'true';
}

// MCP clients read errors as JSON-RPC, so even an HTTP refusal carries one.
function refuse(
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
  () =>
    attachSkills(
      createMcpServer(appOrigin(), process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? 'dev'),
      (error) => logger.error('MCP skills not served', { error: error.message })
    ),
  {
    responseMode: 'json',
    onerror: (error) => logger.error('MCP request rejected', { error: error.message }),
  }
);

// Vercel parsed the body already, and the SDK takes it as `parsedBody`, so the
// web request carries the headers only.
function webRequest(req: VercelRequest): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined || name === 'content-length') continue;
    headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  return new Request(`${appOrigin()}/api/mcp`, { method: 'POST', headers });
}

/**
 * The public MCP server: stateless Streamable HTTP, with compute tools that
 * run the app's own code and keep nothing. Each request gets its own server,
 * so no state outlives it. It speaks protocol 2026-07-28, and answers a
 * 2025-era client from the same tools.
 */
async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (!enabled()) return refuse(res, 503, 'The Gridfinity Layout Tool MCP server is off.');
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
    const body: unknown = req.body;
    const message = single(body);
    const count = await countToday(mcpCallsKey, 'MCP', callWeight(message, DESIGN_BINS_MAX));
    if (count > capFromEnv(process.env.MCP_DAILY_CALL_CAP, DEFAULT_DAILY_CAP)) {
      return refuse(res, 429, 'The server reached its calls for today. Try again tomorrow.');
    }
    const call = count <= EVENT_CEILING ? toolCallIn(message, MCP_TOOL_NAMES) : null;
    const start = performance.now();
    const response = await mcp.fetch(webRequest(req), { parsedBody: body });
    const text = await response.text();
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

export default withRequestMetrics('mcp', handler);
