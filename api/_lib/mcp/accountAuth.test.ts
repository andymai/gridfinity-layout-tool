import { describe, expect, it } from 'vitest';
import { scopeChallenge, scopeOfCall } from './accountAuth.js';
import { ACCOUNT_READ_TOOL_NAMES } from './accountTools.js';
import { ACCOUNT_WRITE_TOOL_NAMES, CUTOUT_SAVE_TOOL_NAMES } from './accountWriteTools.js';
import { ACCOUNT_EDIT_TOOL_NAMES } from './editTools.js';
import { ACCOUNT_PROPOSAL_TOOL_NAMES } from './proposalTools.js';
import { MCP_TOOL_NAMES } from './server.js';

const call = (name: unknown) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name } });

describe('scopeOfCall', () => {
  it.each([
    ['library:read', ACCOUNT_READ_TOOL_NAMES],
    [
      'library:write',
      [...ACCOUNT_WRITE_TOOL_NAMES, ...CUTOUT_SAVE_TOOL_NAMES, ...ACCOUNT_PROPOSAL_TOOL_NAMES],
    ],
    ['library:edit', ACCOUNT_EDIT_TOOL_NAMES],
  ] as const)('gives %s for each of its tools', (scope, names) => {
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(scopeOfCall(call(name))).toBe(scope);
  });

  it('gives no scope for a planning tool', () => {
    for (const name of MCP_TOOL_NAMES) expect(scopeOfCall(call(name))).toBeNull();
  });

  it('reads the one message of a batch', () => {
    expect(scopeOfCall([call('apply_changes')])).toBe('library:edit');
  });

  it.each([
    [
      'another method',
      { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { name: 'apply_changes' } },
    ],
    ['a tool that the server does not have', call('no_such_tool')],
    ['a name that is not text', call(['apply_changes'])],
    ['a call with no params', { jsonrpc: '2.0', id: 1, method: 'tools/call' }],
    [
      'params that are not an object',
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: 'apply_changes' },
    ],
    ['no body', undefined],
    ['a body that is not an object', 'tools/call'],
    ['an empty batch', []],
  ])('gives no scope for %s', (_name, body) => {
    expect(scopeOfCall(body)).toBeNull();
  });
});

describe('scopeChallenge', () => {
  const ORIGIN = 'https://example.test';
  const scopeIn = (header: string): string => /scope="([^"]*)"/.exec(header)?.[1] ?? '';

  it('names the error, the scopes, the metadata document and the cause', () => {
    expect(scopeChallenge(ORIGIN, ['library:read'], 'library:edit')).toBe(
      'Bearer error="insufficient_scope", scope="library:read library:edit", resource_metadata="https://example.test/.well-known/oauth-protected-resource/api/mcp/account", error_description="This tool needs the scope library:edit"'
    );
  });

  it('asks for the scopes of the grant with the scope that the call needs, in one order', () => {
    expect(scopeIn(scopeChallenge(ORIGIN, ['library:edit', 'library:read'], 'library:write'))).toBe(
      'library:read library:write library:edit'
    );
    expect(scopeIn(scopeChallenge(ORIGIN, [], 'library:write'))).toBe('library:write');
  });

  it('leaves out a scope of the grant that the server does not know', () => {
    expect(scopeIn(scopeChallenge(ORIGIN, ['library:read', 'admin" x="'], 'library:edit'))).toBe(
      'library:read library:edit'
    );
  });
});
