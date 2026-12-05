import { OAUTH_SCOPES } from './store.js';

export function accountAccessEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env
): boolean {
  return env.MCP_ACCOUNT_ACCESS_ENABLED === 'true';
}

/** The MCP endpoint that needs a token. The tokens of a grant work for this URL only. */
export function accountResource(origin: string): string {
  return `${origin}/api/mcp/account`;
}

/** RFC 9728: tells a client which server gives tokens for the account endpoint. */
export function protectedResourceMetadata(origin: string): Record<string, unknown> {
  return {
    resource: accountResource(origin),
    authorization_servers: [origin],
    scopes_supported: OAUTH_SCOPES,
    bearer_methods_supported: ['header'],
    resource_name: 'Gridfinity Layout Tool',
  };
}

/** RFC 8414: public clients only, with PKCE S256 and one-use refresh tokens. */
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
  };
}
