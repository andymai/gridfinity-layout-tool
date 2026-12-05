import { OAUTH_SCOPES } from './store.js';

export function accountAccessEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env
): boolean {
  return env.MCP_ACCOUNT_ACCESS_ENABLED === 'true';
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
