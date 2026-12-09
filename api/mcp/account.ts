import { authorizeAccount } from '../_lib/mcp/accountAuth.js';
import { mcpDoor } from '../_lib/mcp/door.js';
import { accountAccessEnabled } from '../_lib/oauth/metadata.js';
import { withRequestMetrics } from '../_lib/serverEvents.js';

export default withRequestMetrics(
  'mcp_account',
  mcpDoor({
    path: '/api/mcp/account',
    enabled: () => process.env.MCP_SERVER_ENABLED === 'true' && accountAccessEnabled(),
    offMessage: 'Account access to the Gridfinity Layout Tool MCP server is off.',
    authorize: authorizeAccount,
  })
);
