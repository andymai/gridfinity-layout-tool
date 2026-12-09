import type { McpServer } from '@modelcontextprotocol/server';
import { logger } from '../logger.js';

export const TOOL_FAILED = 'The server failed during this call. Try again later.';
export const WRITE_FAILED =
  'The server failed during this call, so a change is there or it is not. Read the item again before the next change.';

const reads = (config: unknown): boolean =>
  (config as { annotations?: { readOnlyHint?: boolean } } | null)?.annotations?.readOnlyHint ===
  true;

type Handler = (...args: unknown[]) => unknown;

/**
 * Catches the throw of each tool that the server registers from now on. The
 * SDK gives the raw text of a throw to the model, which can name a host of the
 * store, and the door then logs nothing.
 */
export function guardTools(server: McpServer): void {
  const tools = server as unknown as {
    registerTool(name: string, config: unknown, handler: Handler): unknown;
  };
  const register = tools.registerTool.bind(server);
  tools.registerTool = (name, config, handler) =>
    register(name, config, async (...args: unknown[]) => {
      try {
        return await handler(...args);
      } catch (error) {
        logger.error('MCP tool failed', {
          tool: name,
          error: error instanceof Error ? error.message : String(error),
        });
        const text = reads(config) ? TOOL_FAILED : WRITE_FAILED;
        return { content: [{ type: 'text', text }], isError: true };
      }
    });
}
