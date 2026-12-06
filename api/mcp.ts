import { mcpDoor } from './lib/mcp/door.js';
import { withRequestMetrics } from './lib/serverEvents.js';

export default withRequestMetrics(
  'mcp',
  mcpDoor({
    path: '/api/mcp',
    enabled: () => process.env.MCP_SERVER_ENABLED === 'true',
    offMessage: 'The Gridfinity Layout Tool MCP server is off.',
  })
);
