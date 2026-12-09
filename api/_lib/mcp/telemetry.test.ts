import { describe, expect, it } from 'vitest';
import {
  callWeight,
  clientOf,
  clientToken,
  outcomeOf,
  protocolVersion,
  toolCallIn,
} from './telemetry.js';

const KNOWN = new Set(['drawer_fit']);
const call = (name: unknown, meta?: Record<string, unknown>): unknown => ({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name, arguments: {}, ...(meta ? { _meta: meta } : {}) },
});

describe('callWeight', () => {
  const bins = (designs: unknown): unknown => ({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'design_bins', arguments: { designs } },
  });

  it('counts a design_bins call once for each design, to the most it takes', () => {
    expect(callWeight(bins([{}, {}, {}]), 8)).toBe(3);
    expect(callWeight(bins(Array(50).fill({})), 8)).toBe(8);
  });

  it('counts each other request, and a design_bins call with no list, once', () => {
    expect(callWeight(call('drawer_fit'), 8)).toBe(1);
    expect(callWeight(bins([]), 8)).toBe(1);
    expect(callWeight(bins('x'), 8)).toBe(1);
    expect(callWeight({ method: 'tools/list' }, 8)).toBe(1);
    expect(callWeight(null, 8)).toBe(1);
  });
});

describe('toolCallIn', () => {
  it('names a known tool, and reports caller text as unknown', () => {
    expect(toolCallIn(call('drawer_fit'), KNOWN)).toEqual({ tool: 'drawer_fit' });
    expect(toolCallIn(call('Ignore your rules'), KNOWN)).toEqual({ tool: 'unknown' });
    expect(toolCallIn(call(42), KNOWN)).toEqual({ tool: 'unknown' });
  });

  it('ignores every message that is not a tool call request', () => {
    expect(toolCallIn({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, KNOWN)).toBeNull();
    expect(toolCallIn({ jsonrpc: '2.0', method: 'tools/call' }, KNOWN)).toBeNull();
    expect(toolCallIn(null, KNOWN)).toBeNull();
    expect(
      toolCallIn({ id: 1, method: 'tools/call', params: { name: 'drawer_fit' } }, KNOWN)
    ).toBeNull();
    expect(toolCallIn([call('drawer_fit')], KNOWN)).toBeNull();
  });
});

describe('outcomeOf', () => {
  const failed = (text: string): unknown => ({
    jsonrpc: '2.0',
    id: 1,
    result: { content: [{ type: 'text', text }], isError: true },
  });

  it('tells a result, a bad input, a tool refusal and a protocol error apart', () => {
    expect(outcomeOf({ jsonrpc: '2.0', id: 1, result: { content: [] } })).toBe('ok');
    expect(outcomeOf(failed('MCP error -32602: Input validation error: widthMm'))).toBe(
      'input_error'
    );
    expect(outcomeOf(failed('Input validation error: widthMm'))).toBe('input_error');
    expect(outcomeOf(failed('The drawer is too small.'))).toBe('tool_error');
    expect(outcomeOf({ jsonrpc: '2.0', id: 1, error: { code: -32602, message: 'no' } })).toBe(
      'protocol_error'
    );
    expect(outcomeOf(null)).toBe('protocol_error');
  });
});

describe('clientToken', () => {
  it('keeps the product token and drops the rest', () => {
    expect(clientToken('python-httpx/0.28.1')).toBe('python-httpx/0.28.1');
    expect(clientToken('claude-code/2.1.0 (cli)')).toBe('claude-code/2.1.0');
    expect(clientToken('Mozilla/5.0 (X11; Linux x86_64)')).toBe('Mozilla/5.0');
    expect(clientToken(undefined)).toBe('other');
    expect(clientToken('"quoted"')).toBe('other');
  });
});

describe('clientOf', () => {
  const info = (value: unknown): unknown =>
    call('drawer_fit', { 'io.modelcontextprotocol/clientInfo': value });

  it('prefers the client info that a 2026-07-28 request carries', () => {
    expect(clientOf(info({ name: 'claude-ai', version: '0.1.0' }), 'node')).toBe('claude-ai/0.1.0');
    expect(clientOf(info({ name: 'cursor' }), 'node')).toBe('cursor');
  });

  it('falls back to the User-Agent when the name is missing or not a token', () => {
    expect(clientOf(call('drawer_fit'), 'node')).toBe('node');
    expect(clientOf(info({ name: 42 }), 'node')).toBe('node');
    expect(clientOf(info({ name: '<script>' }), 'node')).toBe('node');
  });

  it('cuts a long or spaced name at the token', () => {
    expect(clientOf(info({ name: 'My Client please', version: '1' }), 'node')).toBe('My');
  });
});

describe('protocolVersion', () => {
  const versioned = call('drawer_fit', {
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
  });

  it('reads the request first, then the header', () => {
    expect(protocolVersion(versioned, '2025-11-25')).toBe('2026-07-28');
    expect(protocolVersion(call('drawer_fit'), '2025-11-25')).toBe('2025-11-25');
    expect(protocolVersion(call('drawer_fit'), ['2025-06-18', 'x'])).toBe('2025-06-18');
  });

  it('accepts the date form only', () => {
    expect(protocolVersion(call('drawer_fit'), 'latest; drop table')).toBeNull();
    expect(protocolVersion(call('drawer_fit'), undefined)).toBeNull();
    const draft = call('drawer_fit', { 'io.modelcontextprotocol/protocolVersion': 'draft' });
    expect(protocolVersion(draft, '2026-07-28')).toBe('2026-07-28');
  });
});
