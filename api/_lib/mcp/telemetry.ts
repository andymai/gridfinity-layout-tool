export type ToolCallOutcome = 'ok' | 'input_error' | 'tool_error' | 'protocol_error';

export interface ToolCall {
  readonly tool: string;
}

// The SDK's text for a schema failure, after its `MCP error -32602: ` prefix.
const INPUT_ERROR = /^(?:MCP error -?\d+: )?Input validation error/;

const CLIENT_INFO_KEY = 'io.modelcontextprotocol/clientInfo';
const PROTOCOL_VERSION_KEY = 'io.modelcontextprotocol/protocolVersion';

export function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function requestMeta(body: unknown): Record<string, unknown> | null {
  return record(record(record(body)?.params)?._meta);
}

/**
 * The tool call that a request body holds, if it is one. A tool name outside
 * `knownTools` is reported as `unknown`, because the name is caller input.
 */
export function toolCallIn(body: unknown, knownTools: ReadonlySet<string>): ToolCall | null {
  const message = record(body);
  if (message?.jsonrpc !== '2.0' || message.method !== 'tools/call' || message.id === undefined)
    return null;
  const name = record(message.params)?.name;
  return { tool: typeof name === 'string' && knownTools.has(name) ? name : 'unknown' };
}

/**
 * How many calls a request counts as against the daily cap. A design_bins call
 * does the work of one design_bin call for each design.
 */
export function callWeight(body: unknown, most: number): number {
  const message = record(body);
  const params = record(message?.params);
  if (message?.method !== 'tools/call' || params?.name !== 'design_bins') return 1;
  const designs = record(params.arguments)?.designs;
  return Array.isArray(designs) ? Math.min(Math.max(designs.length, 1), most) : 1;
}

/** How a tool call ended, from the JSON-RPC response that went out. */
export function outcomeOf(response: unknown): ToolCallOutcome {
  const message = record(response);
  const result = record(message?.result);
  if (!result) return 'protocol_error';
  if (result.isError !== true) return 'ok';
  const first = Array.isArray(result.content) ? record(result.content[0]) : null;
  return typeof first?.text === 'string' && INPUT_ERROR.test(first.text)
    ? 'input_error'
    : 'tool_error';
}

/** The product token of a User-Agent, such as `python-httpx/0.28.1`, or `other`. */
export function clientToken(userAgent: string | undefined): string {
  const match = /^[A-Za-z][\w.-]{0,39}(?:\/[\w.-]{1,20})?/.exec(userAgent ?? '');
  return match ? match[0] : 'other';
}

/**
 * The client's own name and version when the request carries them, as each
 * 2026-07-28 request does, and the User-Agent token otherwise.
 */
export function clientOf(body: unknown, userAgent: string | undefined): string {
  const info = record(requestMeta(body)?.[CLIENT_INFO_KEY]);
  if (typeof info?.name !== 'string') return clientToken(userAgent);
  const version = typeof info.version === 'string' ? `/${info.version}` : '';
  const named = clientToken(`${info.name}${version}`);
  return named === 'other' ? clientToken(userAgent) : named;
}

/** The protocol version of a request, when it has the date form. */
export function protocolVersion(
  body: unknown,
  header: string | string[] | undefined
): string | null {
  const fromBody = requestMeta(body)?.[PROTOCOL_VERSION_KEY];
  const isDate = (value: unknown): value is string =>
    typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
  const fromHeader = Array.isArray(header) ? header[0] : header;
  if (isDate(fromBody)) return fromBody;
  return isDate(fromHeader) ? fromHeader : null;
}
