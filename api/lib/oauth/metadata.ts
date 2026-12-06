import { OAUTH_SCOPES } from './store.js';

type Env = Readonly<Record<string, string | undefined>>;

function staffIds(env: Env): ReadonlySet<string> {
  const listed = (env.MCP_ACCOUNT_ACCESS_STAFF ?? '').split(',').map((id) => id.trim());
  return new Set(listed.filter((id) => id !== ''));
}

/** The endpoints answer. With `staff`, they answer only while the staff list names an account. */
export function accountAccessEnabled(env: Env = process.env): boolean {
  const flag = env.MCP_ACCOUNT_ACCESS_ENABLED;
  return flag === 'true' || (flag === 'staff' && staffIds(env).size > 0);
}

/**
 * `MCP_ACCOUNT_ACCESS_ENABLED=staff` gives account access only to the accounts in
 * `MCP_ACCOUNT_ACCESS_STAFF`. The two callers take the account from a verified session or
 * from a token's grant, never from the request.
 */
export function accountAccessFor(userId: string, env: Env = process.env): boolean {
  const flag = env.MCP_ACCOUNT_ACCESS_ENABLED;
  return flag === 'true' || (flag === 'staff' && staffIds(env).has(userId));
}

export function accountResource(origin: string): string {
  return `${origin}/api/mcp/account`;
}

/** RFC 9728. */
export function protectedResourceMetadata(origin: string): Record<string, unknown> {
  return {
    resource: accountResource(origin),
    authorization_servers: [origin],
    scopes_supported: OAUTH_SCOPES,
    bearer_methods_supported: ['header'],
    resource_name: 'Gridfinity Layout Tool',
  };
}

/** RFC 8414. */
export function authorizationServerMetadata(origin: string): Record<string, unknown> {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/api/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    scopes_supported: OAUTH_SCOPES,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  };
}
