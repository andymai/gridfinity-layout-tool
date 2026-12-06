import { authorizeAccount } from '../lib/mcp/accountAuth.js';
import { mcpDoor } from '../lib/mcp/door.js';
import { accountAccessEnabled } from '../lib/oauth/metadata.js';
import { withRequestMetrics } from '../lib/serverEvents.js';

export default withRequestMetrics(
  'mcp_account',
  mcpDoor({
    path: '/api/mcp/account',
    enabled: () => process.env.MCP_SERVER_ENABLED === 'true' && accountAccessEnabled(),
    offMessage: 'Account access to the Gridfinity Layout Tool MCP server is off.',
    authorize: authorizeAccount,
  })
);
