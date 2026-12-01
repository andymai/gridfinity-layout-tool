import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { appOrigin } from './lib/docsAsk/origin.js';
import { logger } from './lib/logger.js';
import { createMcpServer, MCP_TOOL_NAMES } from './lib/mcp/server.js';
import { clientToken, observeToolCalls, protocolVersion } from './lib/mcp/telemetry.js';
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

/**
 * The public MCP server: stateless Streamable HTTP, with compute tools that
 * run the app's own code and keep nothing. Each request gets its own server
 * and transport, so no state outlives it.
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
    const count = await countToday(mcpCallsKey, 'MCP');
    if (count > capFromEnv(process.env.MCP_DAILY_CALL_CAP, DEFAULT_DAILY_CAP)) {
      return refuse(res, 429, 'The server reached its calls for today. Try again tomorrow.');
    }
    const server = createMcpServer(
      appOrigin(),
      process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? 'dev'
    );
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    if (count <= EVENT_CEILING) {
      const client = clientToken(req.headers['user-agent']);
      const protocol = protocolVersion(req.headers['mcp-protocol-version']);
      const requestId = crypto.randomUUID();
      observeToolCalls(transport, req.body, MCP_TOOL_NAMES, (call) =>
        captureServerEvent('mcp_tool_called', requestId, {
          tool: call.tool,
          outcome: call.outcome,
          latency_ms: call.latencyMs,
          client,
          protocol,
        })
      );
    }
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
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

export default withRequestMetrics('mcp', handler);
