import type { McpServer } from '@modelcontextprotocol/server';
import type { OAuthScope } from '../oauth/store.js';

const ACCESS: Record<OAuthScope, string> = {
  'library:read': 'to see the saved layouts and bin designs',
  'library:write': 'to save new layouts and bin designs, and to send changes for review',
  'library:edit': 'to change, rename and delete the saved layouts and bin designs',
};

export function needsAccess(scope: OAuthScope): string {
  return `This connection does not have access ${ACCESS[scope]}. Nothing changed. Only the maker can give the access: the maker connects this assistant again and allows it on the consent page.`;
}

type Handler = (...args: unknown[]) => unknown;

/**
 * Registers the tools of one scope. A grant without the scope gets the same
 * tools, and each of them only refuses. The account door answers such a call
 * with a scope challenge before a tool runs, so this refusal is the second lock.
 */
export function registerForScope(
  server: McpServer,
  scopes: readonly string[],
  scope: OAuthScope,
  register: () => void
): void {
  if (scopes.includes(scope)) {
    register();
    return;
  }
  const tools = server as unknown as {
    registerTool(name: string, config: unknown, handler: Handler): unknown;
  };
  const registerTool = tools.registerTool.bind(tools);
  tools.registerTool = (name, config) =>
    registerTool(name, config, () => ({
      content: [{ type: 'text', text: needsAccess(scope) }],
      isError: true,
    }));
  try {
    register();
  } finally {
    tools.registerTool = registerTool;
  }
}
